/**
 * Draws a city's transport map as SVG from its traced layout (layout.ts), in
 * the operator's own map's points, so it lies exactly over that map: each
 * line along the runs the map draws it in, each station with its ticks or
 * rings, in the operator's style (London's ticks and black rings, Hong
 * Kong's navy-ringed white dots and pills).
 *
 * Every line is drawn pale; what I've ridden is drawn over it in full
 * colour, a <g class="segment"> per stretch with its line and stations in
 * data attributes for the page to show. Stations carry their names the same
 * way, and those I've visited the class "visited".
 */
import type { MapStyle } from "./cities.ts";
import { type Layout, LineCourse, type Point, type StationMarks, markPoints, stationPlaces, wayBetween } from "./layout.ts";
import type { Line, Network } from "./network.ts";
import { type Travelled, stopsOf } from "./travelled.ts";

interface Style {
	/** Every line drawn over a backing this much wider than it, in this colour (the Light Rail map's black) */
	backing?: { width: number; colour: string };
	/** Lines of these kinds are drawn hollow: a white stripe down the middle, this share of the line's width */
	cased: Line["kind"][];
	casing: number;
	/** A tick's width, as a share of the line's */
	tick: number;
	/** A ring's radius and outline, as shares of the line's width, and its outline's colour */
	ring: { radius: number; outline: number; colour: string };
	/** A bar joining rings: its width and its white middle's, as shares of the line's width; a pill if the rings it joins aren't drawn */
	link: { width: number; middle: number; pill?: boolean };
}

const STYLES: Record<MapStyle, Style> = {
	london: {
		cased: ["rail", "light"],
		casing: 1 / 3,
		tick: 0.66,
		ring: { radius: 1.45, outline: 0.26, colour: "#231f20" },
		link: { width: 1.5, middle: 0.49 },
	},
	"hong-kong": {
		cased: [],
		casing: 0,
		tick: 0.5,
		ring: { radius: 0.83, outline: 0.245, colour: "#00263a" },
		// A pill: rings joined edge to edge
		link: { width: 0.83 * 2 + 0.245, middle: 0.83 * 2 - 0.245, pill: true },
	},
	"hong-kong-light-rail": {
		backing: { width: 1.5, colour: "#231f20" },
		cased: [],
		casing: 0,
		tick: 0.5,
		ring: { radius: 1.17, outline: 0.32, colour: "#231f20" },
		link: { width: 1.17 * 2 + 0.32, middle: 1.17 * 2 - 0.32, pill: true },
	},
	tokyo: {
		cased: [],
		casing: 0,
		tick: 0.5,
		ring: { radius: 1, outline: 0.3, colour: "#231f20" },
		link: { width: 1, middle: 0.5 },
	},
};

export interface RenderedMap {
	svg: string;
	width: number;
	height: number;
}

export function renderMap(
	network: Network,
	layout: Layout,
	travelled: Travelled,
	start?: { station: string; zoom: number },
): RenderedMap {
	const style = STYLES[network.style];
	const width = layout.lineWidth;
	const drawn = network.lines.filter(({ id }) => layout.lines[id]);
	const courses = new Map(drawn.map(({ id }) => [id, new LineCourse(layout.lines[id], width * 1.6)]));
	const names = new Map(network.stations.map((station) => [station.id, station]));

	const [minX, minY, maxX, maxY] = bounds([
		...Object.values(layout.lines).flat(2),
		...Object.values(layout.stations).flatMap(markPoints),
	]);
	const margin = width * 8;
	const box = [minX - margin, minY - margin, maxX - minX + margin * 2, maxY - minY + margin * 2].map(round);

	const strokes = (line: Line, d: string) => {
		const casing = style.cased.includes(line.kind)
			? `<path d="${d}" stroke="#fff" stroke-width="${round(width * style.casing)}"/>`
			: "";
		return `<path d="${d}" stroke="${line.colour}" stroke-width="${width}"/>${casing}`;
	};

	const backing = style.backing
		? `<path class="backing" d="${drawn.flatMap(({ id }) => layout.lines[id].map(pathData)).join("")}" stroke="${style.backing.colour}" stroke-width="${round(width * style.backing.width)}"/>`
		: "";
	const lines =
		backing +
		drawn
			.map((line) => `<g class="line" data-line="${escape(line.name)}">${strokes(line, layout.lines[line.id].map(pathData).join(""))}</g>`)
			.join("");

	const segments = travelled.segments
		.filter(({ line }) => courses.has(line.id))
		.map((segment) => {
			const { line } = segment;
			const d = pathData(segmentWay(stopsOf(segment), line.id, courses.get(line.id)!, layout));
			const stationNames = stopsOf(segment)
				.map((id) => escape(names.get(id)!.name))
				.join("|");
			return (
				`<g class="segment" data-line="${escape(line.name)}" data-stations="${stationNames}">` +
				strokes(line, d) +
				`<path class="hit" d="${d}" stroke="transparent" stroke-width="${round(width * 4)}"/></g>`
			);
		})
		.join("");

	const colours = new Map(network.lines.map(({ id, colour }) => [id, colour]));
	const stations = network.stations
		.filter(({ id }) => layout.stations[id])
		.map((station) => {
			const marks = layout.stations[station.id];
			const codes = station.codes?.length ? ` data-codes="${station.codes.join(" ")}"` : "";
			const visited = travelled.visited.has(station.id) ? " visited" : "";
			const hits = markPoints(marks)
				.map(([x, y]) => `<circle class="hit" cx="${round(x)}" cy="${round(y)}" r="${round(width * 2.5)}" fill="transparent"/>`)
				.join("");
			return `<g class="station${visited}" data-name="${escape(station.name)}"${codes}><g class="marker">${markers(marks, style, width, colours)}${badges(marks, colours)}</g>${hits}</g>`;
		})
		.join("");

	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(" ")}" ` +
		`class="metro-map" data-style="${network.style}"${startView(network, layout, start, box)} ` +
		`role="img" aria-label="Transport map of ${escape(network.name)}">` +
		`<g class="network" fill="none" stroke-linejoin="round">${lines}</g>` +
		`<g class="ridden" fill="none" stroke-linejoin="round">${segments}</g>` +
		`<g class="stations">${stations}</g>` +
		"</svg>\n";
	return { svg, width: box[2], height: box[3] };
}

/** The way a segment runs along its line as the map draws it, from stop to stop */
function segmentWay(stops: string[], line: string, course: LineCourse, layout: Layout) {
	const places = (id: string) => stationPlaces(layout.stations[id], line, course, layout.lineWidth);
	const points: Point[] = [];
	for (let index = 1; index < stops.length; index++) {
		const way = wayBetween(course, places(stops[index - 1]), places(stops[index]));
		if (!way) throw new Error(`The ${line} line isn't drawn joined up between ${stops[index - 1]} and ${stops[index]}`);
		points.push(...(points.length > 0 ? way.slice(1) : way));
	}
	return points;
}

/** A station's ticks, the bars joining its rings, then its rings */
function markers(marks: StationMarks, style: Style, width: number, colours: Map<string, string>) {
	const { rings = [], links = [], ticks = [] } = marks;
	const ticksDrawn = ticks
		.map(
			({ line, from, to }) =>
				`<path class="tick" d="M${round(from[0])} ${round(from[1])}L${round(to[0])} ${round(to[1])}" stroke="${colours.get(line)}" stroke-width="${round(width * style.tick)}"/>`,
		)
		.join("");
	const bar = (a: Point, b: Point, colour: string, barWidth: number, className: string) =>
		`<path class="${className}" d="M${round(a[0])} ${round(a[1])}L${round(b[0])} ${round(b[1])}" stroke="${colour}" stroke-width="${round(barWidth)}" stroke-linecap="round"/>`;
	const barsDrawn =
		links.map(([a, b]) => bar(rings[a], rings[b], style.ring.colour, width * style.link.width, "outline")).join("") +
		links.map(([a, b]) => bar(rings[a], rings[b], "#fff", width * style.link.middle, "fill")).join("");
	const inPills = new Set(style.link.pill ? links.flat() : []);
	const ringsDrawn = rings
		.filter((_, index) => !inPills.has(index))
		.map(
			([x, y]) =>
				`<circle class="outline" cx="${round(x)}" cy="${round(y)}" r="${round(width * style.ring.radius)}" fill="#fff" stroke="${style.ring.colour}" stroke-width="${round(width * style.ring.outline)}"/>`,
		)
		.join("");
	return ticksDrawn + barsDrawn + ringsDrawn;
}

/** A route's badges where it ends: its number on its colour */
function badges({ badges = [] }: StationMarks, colours: Map<string, string>) {
	return badges
		.map(({ line, at: [x, y], size: [w, h] }) => {
			const colour = colours.get(line) ?? "#000";
			const shape = `x="${round(x - w / 2)}" y="${round(y - h / 2)}" width="${w}" height="${h}" rx="${round(h / 2)}"`;
			// On white, so the lines beneath never show through, even faded for a station not visited
			return (
				`<rect ${shape} fill="#fff"/><g class="badge">` +
				`<rect ${shape} fill="${colour}" stroke="#231f20" stroke-width="${round(h * 0.1)}"/>` +
				`<text x="${round(x)}" y="${round(y + h * 0.27)}" font-size="${round(h * 0.72)}" font-family="sans-serif" font-weight="bold" text-anchor="middle" fill="${isPale(colour) ? "#231f20" : "#fff"}">${escape(line)}</text></g>`
			);
		})
		.join("");
}

/** Whether dark text reads better than white on a colour */
function isPale(colour: string) {
	const [r, g, b] = [1, 3, 5].map((index) => Number.parseInt(colour.slice(index, index + 2), 16));
	return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

/** The part of the map shown first, as data-start="x y width height": around a station, zoomed in */
function startView(network: Network, layout: Layout, start: { station: string; zoom: number } | undefined, box: number[]) {
	if (!start) return "";
	const station = network.stations.find(({ name }) => name === start.station);
	const at = station && layout.stations[station.id] && markPoints(layout.stations[station.id])[0];
	if (!at) throw new Error(`${network.name}'s map has no station "${start.station}" to start at`);
	const [left, top, width, height] = box;
	const [w, h] = [width / start.zoom, height / start.zoom];
	const x = Math.min(Math.max(at[0] - w / 2, left), left + width - w);
	const y = Math.min(Math.max(at[1] - h / 2, top), top + height - h);
	return ` data-start="${[x, y, w, h].map(round).join(" ")}"`;
}

function pathData(points: Point[]) {
	return points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${round(x)} ${round(y)}`).join("");
}

function bounds(points: Point[]) {
	const xs = points.map(([x]) => x);
	const ys = points.map(([, y]) => y);
	return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const round = (value: number) => Math.round(value * 100) / 100;

const escape = (text: string) =>
	text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
