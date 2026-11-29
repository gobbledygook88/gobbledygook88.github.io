/**
 * Ink-style SVG maps for the logbook pages, drawn from the boundary files:
 * the world (with flights), UK counties, London boroughs and US states.
 * Each area is a <path> with a class of "visited" where it was, and data
 * attributes the pages' scripts animate by (e.g. data-first="2014"). Outlines
 * are simplified to what the map can show, which keeps the files small.
 */
import type { BoundaryFeature } from "../../src/logbook/regions.ts";
import type { Boundaries } from "../boundaries.ts";
import { type Point, type Projection, albersUsa, localProjection, naturalEarth } from "./projections.ts";
import type { Point as Place } from "./geography.ts";
import type { GreatJourneyMap } from "./rail.ts";
import type { Flight } from "./statistics.ts";

type Ring = Point[];
type Polygon = Ring[];

interface Shape {
	title: string;
	visited: boolean;
	data: Record<string, string>;
	polygons: Polygon[];
}

interface Line {
	title: string;
	data: Record<string, string>;
	points: Point[];
}

/** Below this, a visited area is too small to see, so it also gets a dot */
const SMALLEST_VISIBLE_AREA = 12;

export function worldMap({ countries }: Boundaries, firstVisits: Map<string, string>, flights: Flight[]) {
	const shapes = countries.features
		.filter(({ properties }) => properties.code !== "AQ")
		.map((feature) => {
			const code = String(feature.properties.code);
			const first = firstVisits.get(code);
			return shape(feature, String(feature.properties.name), first !== undefined, {
				code,
				...(first ? { first: first.slice(0, 4) } : {}),
			});
		});
	const lines = flights.map((flight) => ({
		title: `${flight.from || "?"} to ${flight.to || "?"}, ${flight.date.slice(0, 4)}`,
		data: { year: flight.date.slice(0, 4) },
		points: greatCircle(flight.start, flight.end),
	}));
	return drawMap({ shapes, lines, projection: naturalEarth, width: 1000, tolerance: 0.4, label: "World map" });
}

export function areaMap(
	{ features, nameProperty }: Boundaries["ukCounties"],
	visited: Set<string>,
	options: { projection: Projection; label: string; leaveOut?: string[] },
) {
	const shapes = features
		.filter(({ properties }) => !options.leaveOut?.includes(String(properties[nameProperty])))
		.map((feature) => {
			const name = String(feature.properties[nameProperty]);
			return shape(feature, name, visited.has(name), {});
		});
	return drawMap({ shapes, lines: [], projection: options.projection, width: 600, tolerance: 0.3, label: options.label });
}

export const ukCountiesMap = (boundaries: Boundaries, visited: Set<string>) =>
	areaMap(boundaries.ukCounties, visited, { projection: localProjection(54.5), label: "Map of UK counties" });

export const londonBoroughsMap = (boundaries: Boundaries, visited: Set<string>) =>
	areaMap(boundaries.londonBoroughs, visited, { projection: localProjection(51.5), label: "Map of London boroughs" });

/** The contiguous states only: Alaska, Hawaii and Puerto Rico would need insets */
export const usStatesMap = (boundaries: Boundaries, visited: Set<string>) =>
	areaMap(boundaries.usStates, visited, {
		projection: albersUsa,
		label: "Map of US states",
		leaveOut: ["Alaska", "Hawaii", "Puerto Rico"],
	});

function shape(feature: BoundaryFeature, title: string, visited: boolean, data: Record<string, string>): Shape {
	const { geometry } = feature;
	const polygons = (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates) as Polygon[];
	return { title, visited, data, polygons };
}

function drawMap(map: { shapes: Shape[]; lines: Line[]; projection: Projection; width: number; tolerance: number; label: string }) {
	const project = (rings: Ring[]) => rings.map((ring) => ring.map(([longitude, latitude]) => map.projection(longitude, latitude)));
	const shapes = map.shapes.map((item) => ({ ...item, polygons: item.polygons.map(project) }));
	const lines = map.lines.map((line) => ({ ...line, segments: splitAtAntimeridian(line.points).map((part) => project([part])[0]) }));

	const [minX, minY, maxX, maxY] = boundsOf(shapes.flatMap(({ polygons }) => polygons.flat(2)));
	const scale = map.width / (maxX - minX);
	const height = Math.ceil((maxY - minY) * scale);
	const fit = ([x, y]: Point): Point => [(x - minX) * scale, (y - minY) * scale];

	const areas = shapes
		.map((item) => {
			const rings = item.polygons.flatMap((polygon) =>
				polygon.map((ring) => simplify(ring.map(fit), map.tolerance)).filter((ring) => ring.length >= 4),
			);
			if (rings.length === 0) return "";
			const d = rings.map((ring) => `M${ring.map(formatPoint).join("L")}Z`).join("");
			const classes = item.visited ? ' class="visited"' : "";
			const title = item.visited ? `<title>${escape(item.title)}</title>` : "";
			const dot = item.visited ? dotIfTiny(rings, item.data) : "";
			return `<path${classes}${dataAttributes(item.data)} d="${d}">${title}</path>${dot}`;
		})
		.join("");
	const routes = lines
		.map((line) => {
			const d = line.segments
				.map((segment) => `M${simplify(segment.map(fit), map.tolerance).map(formatPoint).join("L")}`)
				.join("");
			return `<path class="flight"${dataAttributes(line.data)} d="${d}"><title>${escape(line.title)}</title></path>`;
		})
		.join("");

	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${map.width} ${height}" role="img" aria-label="${map.label}">` +
		`<g class="areas">${areas}</g>${routes ? `<g class="flights">${routes}</g>` : ""}</svg>\n`;
	return { svg, width: map.width, height };
}

export type SvgMap = ReturnType<typeof drawMap>;

/** A dot over a visited area too small to see on the map */
function dotIfTiny(rings: Ring[], data: Record<string, string>) {
	const largest = rings.reduce((best, ring) => (Math.abs(area(ring)) > Math.abs(area(best)) ? ring : best));
	if (Math.abs(area(largest)) >= SMALLEST_VISIBLE_AREA) return "";
	const [x, y] = centroid(largest);
	return `<circle class="visited dot"${dataAttributes(data)} cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3"/>`;
}

/** Points along the great circle between two places, as [longitude, latitude] */
function greatCircle(
	from: { latitude: number; longitude: number },
	to: { latitude: number; longitude: number },
	steps = 48,
): Point[] {
	const toVector = ({ latitude, longitude }: { latitude: number; longitude: number }) => {
		const [phi, lambda] = [(latitude * Math.PI) / 180, (longitude * Math.PI) / 180];
		return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
	};
	const [a, b] = [toVector(from), toVector(to)];
	const angle = Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
	if (angle === 0) return [[from.longitude, from.latitude]];
	return Array.from({ length: steps + 1 }, (_, step) => {
		const t = step / steps;
		const [wa, wb] = [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)];
		const [x, y, z] = a.map((value, i) => wa * value + wb * b[i]);
		return [(Math.atan2(y, x) * 180) / Math.PI, (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI];
	});
}

/** A line crossing the date line comes out as two, one each side */
function splitAtAntimeridian(points: Point[]): Point[][] {
	const parts: Point[][] = [[]];
	for (const point of points) {
		const part = parts[parts.length - 1];
		const previous = part[part.length - 1];
		if (previous && Math.abs(point[0] - previous[0]) > 180) parts.push([point]);
		else part.push(point);
	}
	return parts.filter((part) => part.length > 1);
}

/** Douglas–Peucker */
function simplify(points: Point[], tolerance: number): Point[] {
	if (points.length <= 3) return points;
	const keep = new Uint8Array(points.length);
	keep[0] = keep[points.length - 1] = 1;
	const stack: [number, number][] = [[0, points.length - 1]];
	while (stack.length > 0) {
		const [first, last] = stack.pop() as [number, number];
		let furthest = -1;
		let furthestDistance = tolerance;
		for (let i = first + 1; i < last; i++) {
			const distance = distanceToSegment(points[i], points[first], points[last]);
			if (distance > furthestDistance) [furthest, furthestDistance] = [i, distance];
		}
		if (furthest >= 0) {
			keep[furthest] = 1;
			stack.push([first, furthest], [furthest, last]);
		}
	}
	return points.filter((_, i) => keep[i]);
}

function distanceToSegment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point) {
	const [dx, dy] = [bx - ax, by - ay];
	const length = dx * dx + dy * dy;
	const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length));
	return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function area(ring: Ring) {
	let total = 0;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) total += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
	return total / 2;
}

/** Too many points to spread into Math.min, so a loop */
function boundsOf(points: Point[]): [number, number, number, number] {
	let [minX, minY, maxX, maxY] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
	for (const [x, y] of points) {
		[minX, minY, maxX, maxY] = [Math.min(minX, x), Math.min(minY, y), Math.max(maxX, x), Math.max(maxY, y)];
	}
	return [minX, minY, maxX, maxY];
}

/** The middle of the ring's bounds */
function centroid(ring: Ring): Point {
	const [minX, minY, maxX, maxY] = boundsOf(ring);
	return [(minX + maxX) / 2, (minY + maxY) / 2];
}

const formatPoint = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;

const dataAttributes = (data: Record<string, string>) =>
	Object.entries(data)
		.map(([key, value]) => ` data-${key}="${escape(value)}"`)
		.join("");

const escape = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** [west, south, east, north] in degrees */
type Bounds = [number, number, number, number];

/** The regions with a rail map of their own */
export const RAIL_REGIONS = {
	britain: { label: "Rail map of Britain", bounds: [-8.6, 49.8, 2.1, 59.2] as Bounds },
	europe: { label: "Rail map of Europe", bounds: [-10.5, 35.5, 31, 64] as Bounds },
	japan: { label: "Rail map of Japan", bounds: [128.5, 30.5, 146.2, 45.8] as Bounds },
};

export type RailRegion = keyof typeof RAIL_REGIONS;

/** Every train journey through the region, all in the same line however often it was taken */
export function railMap({ countries }: Boundaries, region: RailRegion, routes: Place[][]) {
	const { label, bounds } = RAIL_REGIONS[region];
	const inRegion = routes.filter((route) => route.some((point) => within(bounds, point)));
	return { ...croppedMap({ countries, bounds, label, routes: inRegion, stops: [], width: 600, id: `rail-${region}` }), journeys: inRegion.length };
}

/** One great rail journey: its route and stops, with the land around it */
export function greatJourneyMap({ countries }: Boundaries, { route, stops }: GreatJourneyMap, label: string, id: string) {
	const points = [...route, ...stops.flatMap(({ point }) => (point ? [point] : []))];
	const [west, south, east, north] = [
		Math.min(...points.map(({ longitude }) => longitude)),
		Math.min(...points.map(({ latitude }) => latitude)),
		Math.max(...points.map(({ longitude }) => longitude)),
		Math.max(...points.map(({ latitude }) => latitude)),
	];
	const pad = Math.max(0.6, 0.15 * Math.max(east - west, north - south));
	// Never taller than wide: a journey heading north gets land either side of it
	const stretch = Math.cos((((south + north) / 2) * Math.PI) / 180);
	const tallBy = (north - south + 2 * pad) - (east - west + 2 * pad) * stretch;
	const widen = tallBy > 0 ? tallBy / stretch / 2 : 0;
	const bounds: Bounds = [west - pad - widen, south - pad, east + pad + widen, north + pad];
	return croppedMap({ countries, bounds, label, routes: route.length > 1 ? [route] : [], stops, width: 480, id });
}

const within = ([west, south, east, north]: Bounds, { latitude, longitude }: Place) =>
	longitude >= west && longitude <= east && latitude >= south && latitude <= north;

/**
 * A map of one area of the world: the land within the bounds (cropped to
 * them), routes as lines, and stops as dots
 */
function croppedMap(map: {
	countries: Boundaries["countries"];
	bounds: Bounds;
	label: string;
	routes: Place[][];
	stops: { name: string; point?: Place }[];
	width: number;
	id: string;
}) {
	const [west, south, east, north] = map.bounds;
	const project = localProjection((south + north) / 2);
	const [left, top] = project(west, north);
	const [right, bottom] = project(east, south);
	const scale = map.width / (right - left);
	const height = Math.round((bottom - top) * scale);
	const fit = ([longitude, latitude]: Point): Point => {
		const [x, y] = project(longitude, latitude);
		return [(x - left) * scale, (y - top) * scale];
	};
	const overlaps = ([w, s, e, n]: Bounds) => w <= east && e >= west && s <= north && n >= south;

	// Only the polygons that reach into the map: France's outline, say, without French Guiana
	const reachesIn = ([outer]: Polygon) => {
		const [w, s, e, n] = boundsOf(outer);
		return overlaps([w, s, e, n]);
	};
	const land = map.countries.features
		.filter((_, index) => overlaps(map.countries.areas[index].bounds))
		.map(({ geometry }) => {
			const polygons = (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates) as Polygon[];
			const rings = polygons.filter(reachesIn).flatMap((polygon) =>
				polygon.map((ring) => simplify(ring.map((point) => fit(point as Point)), 0.5)).filter((ring) => ring.length >= 4),
			);
			return rings.length > 0 ? `<path d="${rings.map((ring) => `M${ring.map(formatPoint).join("L")}Z`).join("")}"/>` : "";
		})
		.join("");
	const rails = map.routes
		.map((route) => {
			const points = simplify(route.map(({ latitude, longitude }) => fit([longitude, latitude])), 0.6);
			return points.length > 1 ? `<path class="rail" d="M${points.map(formatPoint).join("L")}"/>` : "";
		})
		.join("");
	const stops = map.stops
		.flatMap(({ name, point }) => {
			if (!point) return [];
			const [x, y] = fit([point.longitude, point.latitude]);
			return [`<circle class="stop" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4"><title>${escape(name)}</title></circle>`];
		})
		.join("");

	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${map.width} ${height}" role="img" aria-label="${escape(map.label)}">` +
		`<defs><clipPath id="${map.id}-clip"><rect width="${map.width}" height="${height}"/></clipPath></defs>` +
		`<g clip-path="url(#${map.id}-clip)"><g class="areas">${land}</g><g class="rails">${rails}</g><g class="stops">${stops}</g></g></svg>\n`;
	return { svg, width: map.width, height };
}
