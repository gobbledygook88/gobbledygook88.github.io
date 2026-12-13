/**
 * Traces a city's layout from the operator's own map (a PDF; see
 * reference.ts): each line is the runs the map draws in that line's ink,
 * and each station the tick or ring the map marks it with, so ours lies
 * exactly over theirs. Nothing is moved or straightened.
 *
 * Which marker is which station: each line's markers are shared out among
 * its stations, each to the station whose name the map prints nearest (or,
 * on a map without words, the station's place in the city's layout so far,
 * or in a file of hints), then any station left over takes the one marker
 * left between its neighbours. Whatever doesn't fit (a station with no
 * marker, a marker with no station, a line running past another station's
 * marker between two neighbours) is reported, to fix by hand.
 */
import { type Badge, type Layout, LineCourse, type Point, type StationMarks, type Tick, markPoints, stationPlaces, wayBetween } from "./layout.ts";
import type { Network } from "./network.ts";
import type { Drawing, Reference, Words } from "./reference.ts";
import { comparable } from "./travelled.ts";

export interface TraceRecipe {
	/** Names the map traced from, for the layout */
	reference: string;
	/** Strokes between these widths, in points, are lines */
	lineWidths: Point;
	/** Each line's ink on the map (as reference.ts names inks) */
	lines: Record<string, string[]>;
	/** How the map marks stations: TfL's ticks and black rings, or the MTR's outlined dots and pills (their outline's ink, its widths, and how big they are) */
	stations: "tfl" | OutlinedStations;
	/** How far, in points, a marker may be from where a station's name or hint says it is */
	within: number;
	/** Stations whose names the map prints otherwise, as it prints them */
	printed?: Record<string, string>;
}

export interface OutlinedStations {
	outline: string;
	widths: Point;
	sizes: Point;
	/** A route's numbered badge in its ink, this long and high, where it ends */
	badges?: Point;
}

/** A place a station's marker is expected: its name's box on the map, or a point */
type Hint = { box: [number, number, number, number] } | { point: Point };

interface Marker {
	kind: "tick" | "ring" | "badge";
	/** Where it sits: a tick's tip, a ring's centre (the middle of a pill or of rings joined) */
	at: Point;
	tick?: Tick;
	badge?: Badge;
	rings?: Point[];
	/** Rings joined by a bar, by their place in `rings` */
	links?: [number, number][];
	lines: Set<string>;
	/** The markers of one interchange the map joins with bars, this one among them */
	group?: Marker[];
}

/** A bar joining an interchange's rings, from one end to the other */
type Bar = [Point, Point];

export interface Traced {
	layout: Layout;
	problems: string[];
}

export function traceLayout(
	network: Network,
	reference: Reference,
	recipe: TraceRecipe,
	given: Map<string, Point[]> = new Map(),
): Traced {
	const problems: string[] = [];
	const names = new Map(network.stations.map(({ id, name }) => [id, name]));
	const lineWidth = median(reference.drawings.filter((drawing) => isLine(drawing, recipe)).map(({ width }) => width!));
	// Runs of a line meet within this (a line is often broken where an interchange's ring covers it)
	const joinWithin = lineWidth * 1.6;

	// Only the lines the network has (a city's recipe can name more than a test's small network)
	const traced = Object.entries(recipe.lines).filter(([line]) => network.lines.some(({ id }) => id === line));
	const drawn: Record<string, Point[][]> = {};
	for (const [line, inks] of traced) {
		drawn[line] = reference.drawings
			.filter((drawing) => isLine(drawing, recipe) && inks.includes(drawing.ink))
			.flatMap(({ paths }) => paths.map(withoutRepeats).filter((run) => run.length > 1));
		if (drawn[line].length === 0) problems.push(`The map has no line in ${inks.join(" or ")} for the ${line} line`);
	}
	const drawnCourses = coursesOf(drawn, joinWithin);
	const { markers, bars } =
		recipe.stations === "tfl"
			? tflMarkers(reference, recipe, drawnCourses, lineWidth)
			: { markers: outlinedMarkers(reference, recipe, drawnCourses, lineWidth, recipe.stations), bars: [] };
	const hints = hintsFor(network, reference.words, given, recipe.printed ?? {});

	const assignments = new Map<string, Map<string, Marker[]>>();
	for (const [line] of traced) {
		const lineInfo = network.lines.find(({ id }) => id === line)!;
		// Stations the line runs past take a marker too, where the map marks them on it (Turnham Green on the Piccadilly line)
		const stops = stationsOf(network, line);
		const onLine = markers.filter((marker) => marker.lines.has(line));
		// A marker joined by bars to others is as near a name as the nearest of them, as one label names a whole interchange
		const cost = (id: string, marker: Marker) =>
			Math.min(
				distanceToHints(hints.get(id), marker.at) + facingAway(hints.get(id), marker),
				...(marker.group ?? []).map((other) => distanceToHints(hints.get(id), other.at) + 6),
			);
		const assigned = shareOut(stops, onLine, cost, recipe.within);
		fillGaps(network, line, stops, onLine, assigned, drawnCourses.get(line)!);
		inOrderAlongChains(network, line, onLine, assigned, drawnCourses.get(line)!);
		const withBoth = withSecondCalls(network, line, stops, onLine, assigned, cost, recipe.within);
		assignments.set(line, withBadges(onLine, withBoth));
	}

	// What's drawn in a line's ink but joined to none of its stations isn't the line (London's cable car is in the Central line's red)
	const runs: Record<string, Point[][]> = {};
	for (const [line, lineRuns] of Object.entries(drawn)) {
		const stationMarkers = [...(assignments.get(line)?.values() ?? [])].flat();
		runs[line] = lineRuns.filter((run) =>
			stationMarkers.some((marker) => drawnCourses.get(line)!.between(marker.at, run[0]) !== null),
		);
	}
	const courses = coursesOf(runs, joinWithin);

	const marks = new Map<string, StationMarks>();
	for (const [line, assigned] of assignments) {
		for (const [id, stationMarkers] of assigned) {
			for (const marker of stationMarkers) marks.set(id, withMarker(marks.get(id) ?? {}, marker, line));
		}
	}
	const marked = [...marks.values()].flatMap(markPoints);
	for (const [line, assigned] of assignments) {
		const lineInfo = network.lines.find(({ id }) => id === line)!;
		const stops = stationsOf(network, line).filter((id) => !lineInfo.passes?.includes(id));
		for (const id of stops) {
			// A station the map doesn't name, with no marker, is beyond the map's edge (Thameslink runs on to Bedford)
			if (!assigned.has(id) && hints.has(id)) problems.push(`${names.get(id)} (${lineInfo.name}): no marker on the line near it`);
		}
		const used = new Set([...assigned.values()].flat());
		for (const marker of markers) {
			if (used.has(marker) || !marker.lines.has(line)) continue;
			if ((courses.get(line)!.nearestTo(marker.at)?.distance ?? Infinity) > lineWidth * 4) continue;
			// What another line has given a station already (rings joined as one shape and drawn again on their own, a badge drawn twice)
			const points = marker.rings ?? [marker.badge?.at ?? marker.tick!.from];
			if (points.every((point) => marked.some((other) => distance(other, point) < 0.5))) continue;
			const label = nearestWords(reference.words, marker.at);
			problems.push(
				`${lineInfo.name}: a station marked at ${marker.at.map((value) => value.toFixed(1)).join(", ")}${label ? ` (by "${label}")` : ""} isn't in the network`,
			);
		}
	}

	for (const [id, station] of marks) marks.set(id, withBars(station, bars));
	const layout: Layout = { reference: recipe.reference, size: reference.size, lineWidth, lines: runs, stations: Object.fromEntries(marks) };
	problems.push(...outOfOrder(network, layout, courses, names));
	return { layout, problems };
}

function coursesOf(runs: Record<string, Point[][]>, joinWithin: number) {
	return new Map(Object.entries(runs).map(([line, lineRuns]) => [line, new LineCourse(lineRuns, joinWithin)]));
}

/** A station's marks with another line's marker added: its tick, or its rings (and the bars between them) */
function withMarker(station: StationMarks, marker: Marker, line: string): StationMarks {
	if (marker.tick) return { ...station, ticks: [...(station.ticks ?? []), { ...marker.tick, line }] };
	if (marker.badge) return { ...station, badges: [...(station.badges ?? []), marker.badge] };
	const rings = [...(station.rings ?? [])];
	const indexOf = (ring: Point) => {
		const found = rings.findIndex(([x, y]) => x === ring[0] && y === ring[1]);
		return found >= 0 ? found : rings.push(ring) - 1;
	};
	const indices = (marker.rings ?? []).map(indexOf);
	const links = [...(station.links ?? [])];
	for (const [a, b] of marker.links ?? []) {
		const link: [number, number] = [indices[a], indices[b]];
		if (!links.some(([x, y]) => (x === link[0] && y === link[1]) || (x === link[1] && y === link[0]))) links.push(link);
	}
	return { ...station, rings, ...(links.length > 0 ? { links } : {}) };
}

function isLine(drawing: Drawing, recipe: TraceRecipe) {
	const [min, max] = recipe.lineWidths;
	return drawing.kind === "stroke" && drawing.width! >= min && drawing.width! <= max;
}

const RING_INK = "cmyk:0,0,0,1";
const STEP_FREE_INK = "cmyk:1,0.97,0.03,0.03";

/**
 * TfL's markers: a tick in its line's ink; a black ring, or rings joined by
 * bars drawn as one shape (each ring found from the arcs of its outline); or
 * a step-free station's navy disc, in place of its tick or ring
 */
function tflMarkers(reference: Reference, recipe: TraceRecipe, courses: Map<string, LineCourse>, lineWidth: number) {
	const markers: Marker[] = [];
	const bars: Bar[] = [];
	const linesOfInk = new Map<string, string[]>();
	for (const [line, inks] of Object.entries(recipe.lines)) {
		for (const ink of inks) linesOfInk.set(ink, [...(linesOfInk.get(ink) ?? []), line]);
	}
	const linesThrough = (centres: Point[], radius: number) =>
		new Set(
			[...courses]
				.filter(([, course]) => centres.some((centre) => (course.nearestTo(centre)?.distance ?? Infinity) <= radius + 0.3))
				.map(([line]) => line),
		);

	for (const drawing of reference.drawings) {
		if (drawing.kind !== "fill") continue;
		const [x0, y0, x1, y1] = bounds(drawing.paths.flat());
		const [width, height] = [x1 - x0, y1 - y0];

		if (drawing.ink === RING_INK && drawing.paths.length === 2 && width >= 4.5 && height >= 4.5 && width < 40 && height < 40) {
			const outer = drawing.paths.reduce((a, b) => (area(bounds(a)) >= area(bounds(b)) ? a : b));
			const { centres, radius } = arcCentres(outer, 2.4, 4.5);
			const lines = linesThrough(centres, radius);
			if (centres.length === 0 || lines.size === 0) continue;
			markers.push({ kind: "ring", at: middleOf(centres), rings: centres.map(round), links: chained(centres), lines });
			continue;
		}

		if (drawing.ink === STEP_FREE_INK && drawing.paths.length === 1 && drawing.paths[0].length > 20) {
			if (width < 4.5 || width > 8 || Math.abs(width - height) > 0.6) continue;
			const centre: Point = [(x0 + x1) / 2, (y0 + y1) / 2];
			const lines = linesThrough([centre], width / 2);
			if (lines.size > 0) markers.push({ kind: "ring", at: centre, rings: [round(centre)], lines });
			continue;
		}

		const corners = drawing.paths.length === 1 ? withoutRepeats(drawing.paths[0]) : [];
		const sides = corners.map((point, index) => distance(point, corners[(index + 1) % corners.length])).filter((side) => side > 0.01);
		if (drawing.ink === RING_INK && corners.length >= 4 && corners.length <= 5) {
			const [short, long] = [Math.min(...sides), Math.max(...sides)];
			if (short >= 1.5 && short <= 3.6 && long > 3) {
				const { centre, axis, length } = shapeOf(corners.slice(0, 4));
				bars.push([-1, 1].map((side) => [centre[0] + (axis[0] * side * length) / 2, centre[1] + (axis[1] * side * length) / 2]) as Bar);
			}
		}
		const lines = linesOfInk.get(drawing.ink);
		if (!lines || corners.length < 4 || corners.length > 5) continue;
		// Ticks and bars are long and thin (the dots of a walk between stations are square)
		if (Math.max(...sides) > 7 || Math.min(...sides) > 2.2 || Math.max(...sides) < Math.min(...sides) * 1.4) continue;
		const centre: Point = [(x0 + x1) / 2, (y0 + y1) / 2];
		for (const line of lines) {
			const foot = courses.get(line)!.nearestTo(centre);
			if (!foot || foot.distance > lineWidth * 1.6) continue;
			if (foot.distance < 0.3) {
				// A bar across the end of a line: a terminus
				const { axis, length } = shapeOf(corners.slice(0, 4));
				const [from, to]: Point[] = [-1, 1].map((side) => [centre[0] + (axis[0] * side * length) / 2, centre[1] + (axis[1] * side * length) / 2]);
				markers.push({ kind: "tick", at: centre, tick: { line, from: round(from), to: round(to) }, lines: new Set([line]) });
				continue;
			}
			if (Math.max(...sides) > 3.6) continue;
			const normal: Point = [(centre[0] - foot.point[0]) / foot.distance, (centre[1] - foot.point[1]) / foot.distance];
			const reach = Math.max(...corners.map(([x, y]) => (x - foot.point[0]) * normal[0] + (y - foot.point[1]) * normal[1]));
			const tip: Point = [foot.point[0] + normal[0] * reach, foot.point[1] + normal[1] * reach];
			markers.push({ kind: "tick", at: tip, tick: { line, from: round(foot.point), to: round(tip) }, lines: new Set([line]) });
		}
	}
	const kept = withoutDuplicates(markers).filter(
		// A tick under a step-free disc or ring isn't seen
		(marker) => marker.kind !== "tick" || !markers.some((ring) => ring.kind === "ring" && ring.lines.has(marker.tick!.line) && ring.rings!.some((centre) => distance(centre, marker.tick!.from) < 3.5)),
	);
	return { markers: grouped(kept, bars), bars };
}

const RING_REACH = 4.5;

/** Rings along the same bar are one interchange */
function grouped(markers: Marker[], bars: Bar[]) {
	const rings = markers.filter(({ kind }) => kind === "ring");
	for (const bar of bars) {
		const along = rings.filter((marker) => marker.rings!.some((centre) => distanceToSegment(centre, bar) <= RING_REACH));
		if (along.length < 2) continue;
		const group = [...new Set(along.flatMap((marker) => marker.group ?? [marker]))];
		for (const marker of group) marker.group = group;
	}
	return markers;
}

/** A station's rings joined where the map draws a bar between them */
function withBars(station: StationMarks, bars: Bar[]): StationMarks {
	const rings = station.rings ?? [];
	if (rings.length < 2) return station;
	const links = [...(station.links ?? [])];
	for (const bar of bars) {
		const along = rings
			.map((centre, index) => ({ index, at: distanceToSegment(centre, bar), t: (centre[0] - bar[0][0]) * (bar[1][0] - bar[0][0]) + (centre[1] - bar[0][1]) * (bar[1][1] - bar[0][1]) }))
			.filter(({ at }) => at <= RING_REACH)
			.sort((a, b) => a.t - b.t);
		for (let index = 1; index < along.length; index++) {
			const link: [number, number] = [along[index - 1].index, along[index].index];
			if (!links.some(([a, b]) => (a === link[0] && b === link[1]) || (a === link[1] && b === link[0]))) links.push(link);
		}
	}
	return links.length > 0 ? { ...station, links } : station;
}

function distanceToSegment(point: Point, [p, q]: [Point, Point]) {
	const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
	const lengthSquared = dx * dx + dy * dy;
	const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point[0] - p[0]) * dx + (point[1] - p[1]) * dy) / lengthSquared));
	return distance(point, [p[0] + dx * t, p[1] + dy * t]);
}

/** Markers drawn twice over, as some step-free discs are, as one */
function withoutDuplicates(markers: Marker[]) {
	const kept: Marker[] = [];
	for (const marker of markers) {
		const same = kept.find((other) => other.kind === marker.kind && distance(other.at, marker.at) < 0.5);
		if (same) for (const line of marker.lines) same.lines.add(line);
		else kept.push(marker);
	}
	return kept;
}

/** The centres of the circles an outline is made of, from the circle through each three points in a row along it */
function arcCentres(outline: Point[], minRadius: number, maxRadius: number) {
	const points = withoutRepeats(outline);
	const clusters: { centre: Point; radius: number; count: number }[] = [];
	for (let index = 1; index < points.length - 1; index++) {
		const circle = circleThrough(points[index - 1], points[index], points[index + 1]);
		if (!circle || circle.radius < minRadius || circle.radius > maxRadius) continue;
		const cluster = clusters.find(({ centre }) => distance(centre, circle.centre) < 0.4);
		if (!cluster) {
			clusters.push({ ...circle, count: 1 });
			continue;
		}
		const count = cluster.count + 1;
		cluster.centre = [(cluster.centre[0] * cluster.count + circle.centre[0]) / count, (cluster.centre[1] * cluster.count + circle.centre[1]) / count];
		cluster.radius = (cluster.radius * cluster.count + circle.radius) / count;
		cluster.count = count;
	}
	const rings: typeof clusters = [];
	for (const cluster of clusters.filter(({ count }) => count >= 4).sort((a, b) => b.count - a.count)) {
		// The same circle found twice, a little apart
		if (!rings.some(({ centre, radius }) => distance(centre, cluster.centre) < radius / 2)) rings.push(cluster);
	}
	return { centres: rings.map(({ centre }) => centre), radius: rings.length ? Math.max(...rings.map(({ radius }) => radius)) : 0 };
}

function circleThrough(a: Point, b: Point, c: Point) {
	const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
	if (Math.abs(d) < 1e-9) return null;
	const [a2, b2, c2] = [a[0] ** 2 + a[1] ** 2, b[0] ** 2 + b[1] ** 2, c[0] ** 2 + c[1] ** 2];
	const centre: Point = [(a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d, (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d];
	return { centre, radius: distance(centre, a) };
}

/** Rings joined one to the next nearest, as the map's bars join them */
function chained(centres: Point[]): [number, number][] {
	const links: [number, number][] = [];
	const joined = new Set([0]);
	while (joined.size < centres.length) {
		let best: [number, number] | null = null;
		for (const a of joined) {
			for (let b = 0; b < centres.length; b++) {
				if (joined.has(b)) continue;
				if (!best || distance(centres[a], centres[b]) < distance(centres[best[0]], centres[best[1]])) best = [a, b];
			}
		}
		links.push(best!);
		joined.add(best![1]);
	}
	return links;
}

const middleOf = (points: Point[]): Point => [points.reduce((sum, [x]) => sum + x, 0) / points.length, points.reduce((sum, [, y]) => sum + y, 0) / points.length];

const area = ([x0, y0, x1, y1]: number[]) => (x1 - x0) * (y1 - y0);

/** The MTR's markers: an outlined white dot, or a pill of them across lines side by side */
function outlinedMarkers(reference: Reference, recipe: TraceRecipe, courses: Map<string, LineCourse>, lineWidth: number, spec: OutlinedStations) {
	const markers: Marker[] = spec.badges ? routeBadges(reference, recipe, courses, lineWidth, spec.badges) : [];
	const [minWidth, maxWidth] = spec.widths;
	const [smallest, biggest] = spec.sizes;
	for (const drawing of reference.drawings) {
		if (drawing.kind !== "stroke" || drawing.ink !== spec.outline || drawing.width! < minWidth || drawing.width! > maxWidth) continue;
		for (const outline of drawing.paths) {
			const [x0, y0, x1, y1] = bounds(outline);
			if (x1 - x0 < smallest || y1 - y0 < smallest || x1 - x0 > biggest || y1 - y0 > biggest) continue;
			if (distance(outline[0], outline.at(-1)!) > 1) continue;
			const { centre, axis, length, breadth } = shapeOf(outline);
			const reach = Math.max(0, (length - breadth) / 2);
			const rings: Point[] =
				reach < 2
					? [round(centre)]
					: [round([centre[0] - axis[0] * reach, centre[1] - axis[1] * reach]), round([centre[0] + axis[0] * reach, centre[1] + axis[1] * reach])];
			const samples = rings.length === 1 ? rings : [0, 0.25, 0.5, 0.75, 1].map((t): Point => [rings[0][0] + (rings[1][0] - rings[0][0]) * t, rings[0][1] + (rings[1][1] - rings[0][1]) * t]);
			const lines = new Set(
				[...courses]
					.filter(([, course]) => Math.min(...samples.map((point) => course.nearestTo(point)?.distance ?? Infinity)) <= breadth / 2 + lineWidth * 0.1)
					.map(([line]) => line),
			);
			if (lines.size > 0) markers.push({ kind: "ring", at: centre, rings, ...(rings.length > 1 ? { links: [[0, 1]] as [number, number][] } : {}), lines });
		}
	}
	return withoutDuplicates(markers);
}

/** Each route's numbered badge, filled in its ink, on its line where it ends */
function routeBadges(reference: Reference, recipe: TraceRecipe, courses: Map<string, LineCourse>, lineWidth: number, [long, high]: Point) {
	const markers: Marker[] = [];
	for (const drawing of reference.drawings) {
		if (drawing.kind !== "fill" || drawing.paths.length !== 1) continue;
		const [x0, y0, x1, y1] = bounds(drawing.paths[0]);
		if (Math.abs(x1 - x0 - long) > 2 || Math.abs(y1 - y0 - high) > 2) continue;
		const at: Point = round([(x0 + x1) / 2, (y0 + y1) / 2]);
		for (const [line, inks] of Object.entries(recipe.lines)) {
			if (!inks.includes(drawing.ink) || !courses.has(line)) continue;
			if ((courses.get(line)!.nearestTo(at)?.distance ?? Infinity) > long / 2 + lineWidth * 2) continue;
			markers.push({ kind: "badge", at, badge: { line, at, size: [round([x1 - x0, y1 - y0])[0], round([x1 - x0, y1 - y0])[1]] }, lines: new Set([line]) });
		}
	}
	return markers;
}

/** Where each station's marker should be: its name on the map, where the map prints names; else what's given */
function hintsFor(network: Network, words: Words[], given: Map<string, Point[]>, printed: Record<string, string>) {
	const named = new Map<string, Hint[]>();
	const wanted = new Map<string, string[]>();
	for (const { id, name } of network.stations) {
		const keys = nameKeys(name);
		if (printed[name]) keys.add(comparable(printed[name]));
		for (const key of keys) wanted.set(key, [...(wanted.get(key) ?? []), id]);
	}
	// "Towards Sevenoaks", where a line runs on beyond the map, names no station on it
	const towards = words.filter(({ text }) => /^towards$/i.test(text));
	const beyond = (box: Words["box"]) =>
		towards.some(({ box: [x, y, w, h] }) => Math.abs(box[1] - (y + h)) < h && box[0] < x + w + 2 && box[0] + box[2] > x - 2);
	const name = (block: { box: Words["box"] }, ids: string[]) => {
		if (beyond(block.box)) return;
		for (const id of ids) named.set(id, [...(named.get(id) ?? []), { box: block.box }]);
	};
	for (const block of wordBlocks(words)) name(block, wanted.get(comparable(block.text)) ?? []);
	// Along a line read off a picture, only the longest runs naming a station ("Tin Shui Wai", not the "Tin Shui" in it)
	const runs = runsOfWords(words).map((run) => ({ ...run, ids: wanted.get(comparable(run.text)) ?? [] })).filter(({ ids }) => ids.length > 0);
	for (const run of runs) {
		const within = runs.some((other) => other !== run && other.line === run.line && other.first <= run.first && other.last >= run.last);
		if (!within) name(run, run.ids);
	}
	const hints = new Map(named);
	for (const [id, points] of given) if (!hints.has(id)) hints.set(id, points.map((point) => ({ point })));
	return hints;
}

/** How a station's name might be printed: in full, or without a bracketed part or "for …" */
function nameKeys(name: string) {
	return new Set([name, name.replace(/\s*\(.*\)$/, ""), name.replace(/\s+for\s+.*$/i, ""), name.replace(/^(.*)\s+\((.*)\)$/, "$1 $2")].map(comparable));
}

/** Lines of words joined into the labels they make: up to four lines, one under another */
function wordBlocks(words: Words[]) {
	const sorted = [...words].sort((a, b) => a.box[1] - b.box[1]);
	const blocks: { text: string; box: [number, number, number, number] }[] = [];
	for (let first = 0; first < sorted.length; first++) {
		let block = [sorted[first]];
		blocks.push(joined(block));
		for (let next = first + 1; next < sorted.length && block.length < 4; next++) {
			const [above, below] = [block.at(-1)!, sorted[next]];
			const gap = below.box[1] - (above.box[1] + above.box[3]);
			if (gap > above.box[3] * 0.8) break;
			if (gap < -above.box[3] * 0.5 || !alignedUnder(above, below)) continue;
			block = [...block, below];
			blocks.push(joined(block));
		}
	}
	return blocks;
}

/** Every run of words along a line read off a picture of the map (where names printed side by side ran together) */
function runsOfWords(lines: Words[]) {
	const runs: { text: string; box: [number, number, number, number]; line: number; first: number; last: number }[] = [];
	lines.forEach(({ words = [] }, line) => {
		for (let first = 0; first < words.length; first++) {
			for (let last = first; last < Math.min(words.length, first + 6); last++) {
				const run = words.slice(first, last + 1);
				const [x0, y0, x1, y1] = bounds(run.flatMap(({ box: [x, y, w, h] }) => [[x, y], [x + w, y + h]] as Point[]));
				runs.push({ text: run.map(({ text }) => text).join(" "), box: [x0, y0, x1 - x0, y1 - y0], line, first, last });
			}
		}
	});
	return runs;
}

function alignedUnder(above: Words, below: Words) {
	const [a, b] = [above.box, below.box];
	const left = Math.abs(a[0] - b[0]) < 1.5;
	const right = Math.abs(a[0] + a[2] - (b[0] + b[2])) < 1.5;
	const centred = Math.abs(a[0] + a[2] / 2 - (b[0] + b[2] / 2)) < 2;
	return left || right || centred;
}

function joined(block: Words[]) {
	const text = block.map(({ text }) => text).join(" ");
	const [x0, y0, x1, y1] = bounds(block.flatMap(({ box: [x, y, w, h] }) => [[x, y], [x + w, y + h]] as Point[]));
	return { text, box: [x0, y0, x1 - x0, y1 - y0] as [number, number, number, number] };
}

function distanceToHints(hints: Hint[] | undefined, [x, y]: Point) {
	if (!hints) return Infinity;
	return Math.min(
		...hints.map((hint) => {
			if ("point" in hint) return distance(hint.point, [x, y]);
			const [bx, by, bw, bh] = hint.box;
			return Math.hypot(Math.max(bx - x, 0, x - bx - bw), Math.max(by - y, 0, y - by - bh));
		}),
	);
}

/** A tick points to its station's name: a name behind it is unlikely to be its station's */
function facingAway(hints: Hint[] | undefined, marker: Marker) {
	if (!marker.tick || !hints) return 0;
	const { from, to } = marker.tick;
	const behind = hints.every((hint) => {
		const [x, y] = "point" in hint ? hint.point : [hint.box[0] + hint.box[2] / 2, hint.box[1] + hint.box[3] / 2];
		return (x - from[0]) * (to[0] - from[0]) + (y - from[1]) * (to[1] - from[1]) < 0;
	});
	return behind ? 10 : 0;
}

/** Each station its own marker, as near its hints as can be shared out (the Hungarian method) */
function shareOut(stations: string[], markers: Marker[], cost: (id: string, marker: Marker) => number, within: number) {
	const assigned = new Map<string, Marker>();
	if (stations.length === 0 || markers.length === 0) return assigned;
	const size = Math.max(stations.length, markers.length);
	const TOO_FAR = 1e6;
	const costs = Array.from({ length: size }, (_, row) =>
		Array.from({ length: size }, (_, column) => {
			if (row >= stations.length || column >= markers.length) return TOO_FAR;
			const value = cost(stations[row], markers[column]);
			return value <= within ? value : TOO_FAR;
		}),
	);
	const columnOf = hungarian(costs);
	columnOf.forEach((column, row) => {
		if (row < stations.length && column < markers.length && costs[row][column] < TOO_FAR) assigned.set(stations[row], markers[column]);
	});
	return assigned;
}

/** A station left without a marker takes the one marker left on the line between its neighbours */
function fillGaps(network: Network, line: string, stops: string[], markers: Marker[], assigned: Map<string, Marker>, course: LineCourse) {
	const neighbours = (id: string) =>
		network.edges.filter(({ lines, from, to }) => lines.includes(line) && (from === id || to === id)).map(({ from, to }) => (from === id ? to : from));
	let changed = true;
	while (changed) {
		changed = false;
		const used = new Set(assigned.values());
		for (const id of stops) {
			if (assigned.has(id)) continue;
			const around = neighbours(id).filter((neighbour) => assigned.has(neighbour));
			// The markers left between any two of its neighbours (a station on a loop has three)
			const between = new Set<Marker>();
			for (let a = 0; a < around.length; a++) {
				for (let b = a + 1; b < around.length; b++) {
					const way = course.between(assigned.get(around[a])!.at, assigned.get(around[b])!.at);
					if (!way) continue;
					for (const marker of markers) if (!used.has(marker) && onWay(way, course.nearestTo(marker.at)!.point)) between.add(marker);
				}
			}
			if (between.size === 1) {
				assigned.set(id, [...between][0]);
				changed = true;
			}
		}
	}
}

/**
 * Between two stations a stretch of line runs from and to (its ends, or
 * where it branches), its stations take the markers drawn along the line in
 * order, where there are as many of one as of the other and the hints
 * left one without a marker: hints may be a station or two out, the order
 * on the map isn't
 */
function inOrderAlongChains(network: Network, line: string, markers: Marker[], assigned: Map<string, Marker>, course: LineCourse) {
	for (const chain of lineChains(network, line)) {
		const [first, last] = [assigned.get(chain[0]), assigned.get(chain.at(-1)!)];
		if (!first || !last || first === last || chain.length < 3) continue;
		const way = course.between(first.at, last.at);
		if (!way) continue;
		const along = alongWay(way);
		const between = markers
			.filter((marker) => marker !== first && marker !== last)
			.map((marker) => ({ marker, at: course.nearestTo(marker.at)!.point }))
			.filter(({ at }) => onWay(way, at, [way[0], way.at(-1)!]))
			.sort((a, b) => along(a.at) - along(b.at));
		if (between.length !== chain.length - 2) continue;
		// Only where the hints left a station without a marker (a loop's other side can look like a stretch too)
		if (chain.slice(1, -1).every((id) => assigned.has(id))) continue;
		chain.slice(1, -1).forEach((id, index) => assigned.set(id, between[index].marker));
	}
}

/** How far along a way each point on it is */
function alongWay(way: Point[]) {
	const starts = [0];
	for (let index = 1; index < way.length; index++) starts.push(starts[index - 1] + distance(way[index - 1], way[index]));
	return (point: Point) => {
		let best = { distance: Infinity, along: 0 };
		for (let index = 1; index < way.length; index++) {
			const [p, q] = [way[index - 1], way[index]];
			const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
			const lengthSquared = dx * dx + dy * dy;
			const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point[0] - p[0]) * dx + (point[1] - p[1]) * dy) / lengthSquared));
			const gap = distance(point, [p[0] + dx * t, p[1] + dy * t]);
			if (gap < best.distance) best = { distance: gap, along: starts[index - 1] + t * Math.sqrt(lengthSquared) };
		}
		return best.along;
	};
}

/** A line's stations as unbroken chains, each from an end or a branch to the next (a loop back round to where it started) */
export function lineChains(network: Network, line: string) {
	const neighbours = new Map<string, string[]>();
	for (const { from, to, lines } of network.edges) {
		if (!lines.includes(line)) continue;
		neighbours.set(from, [...(neighbours.get(from) ?? []), to]);
		neighbours.set(to, [...(neighbours.get(to) ?? []), from]);
	}
	const key = (a: string, b: string) => [a, b].sort().join("|");
	const walked = new Set<string>();
	const chains: string[][] = [];
	const walk = (start: string, first: string) => {
		const chain = [start, first];
		walked.add(key(start, first));
		while (neighbours.get(chain.at(-1)!)!.length === 2) {
			const [here, before] = [chain.at(-1)!, chain.at(-2)!];
			const next = neighbours.get(here)!.find((candidate) => candidate !== before)!;
			if (walked.has(key(here, next))) break;
			walked.add(key(here, next));
			chain.push(next);
		}
		chains.push(chain);
	};
	const ends = [...neighbours.keys()].filter((id) => neighbours.get(id)!.length !== 2);
	for (const start of ends) for (const first of neighbours.get(start)!) if (!walked.has(key(start, first))) walk(start, first);
	for (const start of neighbours.keys()) for (const first of neighbours.get(start)!) if (!walked.has(key(start, first))) walk(start, first);
	return chains;
}

/** A route's badge, where it ends, goes to the station on it whose marker is nearest (a badge is beside its end station's) */
function withBadges(markers: Marker[], assigned: Map<string, Marker[]>) {
	const used = new Set([...assigned.values()].flat());
	for (const badge of markers.filter((marker) => marker.kind === "badge" && !used.has(marker))) {
		let nearest: { id: string; distance: number } | null = null;
		for (const [id, own] of assigned) {
			for (const marker of own) {
				const gap = distance(marker.at, badge.at);
				if (gap < badge.badge!.size[0] * 2 && (!nearest || gap < nearest.distance)) nearest = { id, distance: gap };
			}
		}
		if (nearest) assigned.get(nearest.id)!.push(badge);
	}
	return assigned;
}

/**
 * A station a line calls at twice (with three or more neighbours on it, and
 * another marker on the line joined by a bar to its own, as the Circle
 * line's two Paddingtons) takes that marker too
 */
function withSecondCalls(
	network: Network,
	line: string,
	stops: string[],
	markers: Marker[],
	assigned: Map<string, Marker>,
	cost: (id: string, marker: Marker) => number,
	within: number,
) {
	const result = new Map([...assigned].map(([id, marker]) => [id, [marker]]));
	const used = new Set(assigned.values());
	const twice = stops.filter(
		(id) => assigned.has(id) && network.edges.filter(({ lines, from, to }) => lines.includes(line) && (from === id || to === id)).length >= 3,
	);
	const spare = markers.filter((marker) => !used.has(marker));
	// Its other marker is joined by a bar to the one it has
	const joined = (id: string, marker: Marker) => (assigned.get(id)!.group?.includes(marker) ? cost(id, marker) : Infinity);
	for (const [id, marker] of shareOut(twice, spare, joined, within)) result.get(id)!.push(marker);
	return result;
}

/** Stations along a line out of order: the line between two neighbours runs past another station's marker */
function outOfOrder(network: Network, layout: Layout, courses: Map<string, LineCourse>, names: Map<string, string>) {
	const problems: string[] = [];
	for (const [line, course] of courses) {
		const placed = new Map<string, Point[]>();
		for (const id of stationsOf(network, line)) {
			const places = layout.stations[id] ? stationPlaces(layout.stations[id], line, course, layout.lineWidth) : [];
			if (places.length > 0) placed.set(id, places);
		}
		for (const { from, to, lines } of network.edges) {
			if (!lines.includes(line) || !placed.has(from) || !placed.has(to)) continue;
			const way = wayBetween(course, placed.get(from)!, placed.get(to)!);
			if (!way) {
				problems.push(`The ${line} line isn't drawn joined up between ${names.get(from)} and ${names.get(to)}`);
				continue;
			}
			const ends = [way[0], way.at(-1)!];
			const past = [...placed].filter(([id, points]) => id !== from && id !== to && points.some((point) => onWay(way, point, ends)));
			for (const [id] of past) {
				problems.push(`The ${line} line between ${names.get(from)} and ${names.get(to)} runs past ${names.get(id)} (fine where its trains don't stop there)`);
			}
		}
	}
	return problems;
}

/** Whether a point lies on a way (away from the points excepted, its ends) */
function onWay(way: Point[], point: Point, except: Point[] = []) {
	if (except.some((end) => distance(end, point) < 0.5)) return false;
	for (let index = 1; index < way.length; index++) {
		const [p, q] = [way[index - 1], way[index]];
		const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
		const lengthSquared = dx * dx + dy * dy;
		const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point[0] - p[0]) * dx + (point[1] - p[1]) * dy) / lengthSquared));
		if (distance(point, [p[0] + dx * t, p[1] + dy * t]) < 0.05) return true;
	}
	return false;
}

function stationsOf(network: Network, line: string) {
	const ids = new Set<string>();
	for (const { from, to, lines } of network.edges) {
		if (lines.includes(line)) ids.add(from).add(to);
	}
	return [...ids];
}

function nearestWords(words: Words[], point: Point) {
	let best: { text: string; distance: number } | null = null;
	for (const { text, box } of words) {
		const value = distanceToHints([{ box }], point);
		if (!best || value < best.distance) best = { text, distance: value };
	}
	return best && best.distance < 20 ? best.text : null;
}

/** An outline's middle, its long axis, and how long and broad it is along and across that */
function shapeOf(outline: Point[]) {
	const centre: Point = [outline.reduce((sum, [x]) => sum + x, 0) / outline.length, outline.reduce((sum, [, y]) => sum + y, 0) / outline.length];
	let [xx, xy, yy] = [0, 0, 0];
	for (const [x, y] of outline) {
		xx += (x - centre[0]) ** 2;
		xy += (x - centre[0]) * (y - centre[1]);
		yy += (y - centre[1]) ** 2;
	}
	const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
	const axis: Point = [Math.cos(angle), Math.sin(angle)];
	const along = outline.map(([x, y]) => (x - centre[0]) * axis[0] + (y - centre[1]) * axis[1]);
	const across = outline.map(([x, y]) => -(x - centre[0]) * axis[1] + (y - centre[1]) * axis[0]);
	const [minAlong, maxAlong] = [Math.min(...along), Math.max(...along)];
	const [minAcross, maxAcross] = [Math.min(...across), Math.max(...across)];
	const middle: Point = [
		centre[0] + axis[0] * (minAlong + maxAlong) / 2 - axis[1] * (minAcross + maxAcross) / 2,
		centre[1] + axis[1] * (minAlong + maxAlong) / 2 + axis[0] * (minAcross + maxAcross) / 2,
	];
	return { centre: middle, axis, length: maxAlong - minAlong, breadth: maxAcross - minAcross };
}

/** The Hungarian method on a square cost matrix: the column for each row, at the least total cost */
function hungarian(costs: number[][]) {
	const size = costs.length;
	const u = new Array(size + 1).fill(0);
	const v = new Array(size + 1).fill(0);
	const p = new Array(size + 1).fill(0);
	const way = new Array(size + 1).fill(0);
	for (let row = 1; row <= size; row++) {
		p[0] = row;
		let column0 = 0;
		const minv = new Array(size + 1).fill(Infinity);
		const used = new Array(size + 1).fill(false);
		do {
			used[column0] = true;
			const row0 = p[column0];
			let delta = Infinity;
			let column1 = 0;
			for (let column = 1; column <= size; column++) {
				if (used[column]) continue;
				const current = costs[row0 - 1][column - 1] - u[row0] - v[column];
				if (current < minv[column]) {
					minv[column] = current;
					way[column] = column0;
				}
				if (minv[column] < delta) {
					delta = minv[column];
					column1 = column;
				}
			}
			for (let column = 0; column <= size; column++) {
				if (used[column]) {
					u[p[column]] += delta;
					v[column] -= delta;
				} else minv[column] -= delta;
			}
			column0 = column1;
		} while (p[column0] !== 0);
		do {
			const column1 = way[column0];
			p[column0] = p[column1];
			column0 = column1;
		} while (column0);
	}
	const columnOf = new Array(size).fill(-1);
	for (let column = 1; column <= size; column++) if (p[column] > 0) columnOf[p[column] - 1] = column - 1;
	return columnOf;
}

function withoutRepeats(points: Point[]) {
	return points.filter((point, index) => index === 0 || distance(point, points[index - 1]) > 0.005);
}

function bounds(points: Point[]) {
	const xs = points.map(([x]) => x);
	const ys = points.map(([, y]) => y);
	return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function median(values: number[]) {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)] ?? 1;
}

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const round = ([x, y]: Point): Point => [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
