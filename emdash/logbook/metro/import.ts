/**
 * Reads a city's lines from OpenStreetMap into a network: each route's stops
 * in order, stations of the same name close together merged into one, and
 * an edge between each pair of neighbouring stations on a line. Express
 * routes' skipping edges are dropped when the line also runs through the
 * stations in between; an express line that shares another line's track
 * (`expressAlong`) is drawn along it, passing the stations it doesn't stop at.
 */
import type { CitySource, LineSource } from "./cities.ts";
import { type Edge, type Network, type Station, edgeKey } from "./network.ts";

interface OsmNode {
	type: "node";
	id: number;
	lat: number;
	lon: number;
	tags?: Record<string, string>;
}

interface OsmRelation {
	type: "relation";
	id: number;
	tags?: Record<string, string>;
	members: { type: string; ref: number; role: string }[];
}

export type OsmElement = OsmNode | OsmRelation | { type: "way"; id: number };

export const overpassQuery = (city: CitySource) =>
	`[out:json][timeout:240];rel(id:${city.lines.flatMap((line) => line.osm).join(",")});out body;node(r);out;`;

const STOP_ROLES = new Set(["stop", "stop_entry_only", "stop_exit_only"]);

/** Stations of the same name further apart than this are different stations */
const SAME_STATION_METRES = 600;

/** Neighbouring stations as one route visits them: names, positions, station numbers */
interface Stop {
	name: string;
	lng: number;
	lat: number;
	code?: string;
}

export function importNetwork(city: CitySource, elements: OsmElement[]): Network {
	const nodes = new Map<number, OsmNode>();
	const relations = new Map<number, OsmRelation>();
	for (const element of elements) {
		if (element.type === "node") nodes.set(element.id, element);
		if (element.type === "relation") relations.set(element.id, element);
	}
	const englishNames = englishNamesByLocalName([...nodes.values()]);

	const routesByLine = city.lines.map((line) => ({
		line,
		routes: line.osm.map((id) => {
			const relation = relations.get(id);
			if (!relation) throw new Error(`OpenStreetMap has no route ${id} (${line.name}) any more`);
			return routeStops(relation, nodes, englishNames, city, line);
		}),
	}));

	const stations = new StationIndex(city);
	const edgesByLine = routesByLine.map(({ line, routes }) => {
		const pairs = new Map<string, [string, string]>();
		for (const stops of routes) {
			const ids = stops.map((stop) => stations.add(stop, line));
			for (let index = 1; index < ids.length; index++) {
				const [a, b] = [ids[index - 1], ids[index]];
				if (a !== b) pairs.set(edgeKey(a, b), [a, b]);
			}
		}
		return { line, pairs: rewired(withoutSkippingEdges([...pairs.values()], stations), line, stations) };
	});

	const edges = new Map<string, Edge>();
	const passes = new Map<string, Set<string>>();
	for (const { line, pairs } of edgesByLine) {
		const alongside = (line.expressAlong ?? []).map((id) => edgesByLine.find((other) => other.line.id === id)!.pairs);
		for (const [from, to] of pairs) {
			// An express line is drawn along the track of a line it shares, through the stations it skips
			const path = alongside.map((along) => pathBetween(along, from, to)).find((found) => found && found.length > 2);
			const steps = path && path.length > 2 ? path : [from, to];
			for (let index = 1; index < steps.length; index++) {
				const [a, b] = [steps[index - 1], steps[index]];
				const key = edgeKey(a, b);
				const edge = edges.get(key) ?? { from: a, to: b, lines: [] };
				if (!edge.lines.includes(line.id)) edge.lines.push(line.id);
				edges.set(key, edge);
			}
			for (const skipped of steps.slice(1, -1)) passes.set(line.id, (passes.get(line.id) ?? new Set()).add(skipped));
		}
	}

	const used = new Set([...edges.values()].flatMap(({ from, to }) => [from, to]));
	return {
		city: city.id,
		name: city.name,
		style: city.style,
		lines: city.lines.map(({ id, name, colour, kind, letter }) => ({
			id,
			name,
			colour,
			kind,
			...(letter ? { letter } : {}),
			...(passes.has(id) ? { passes: [...passes.get(id)!].sort() } : {}),
		})),
		stations: stations.all().filter(({ id }) => used.has(id)),
		edges: [...edges.values()],
	};
}

function routeStops(
	relation: OsmRelation,
	nodes: Map<number, OsmNode>,
	englishNames: Map<string, string>,
	city: CitySource,
	line: LineSource,
): Stop[] {
	let members = relation.members.filter((member) => member.type === "node" && STOP_ROLES.has(member.role));
	if (members.length === 0) members = relation.members.filter((member) => member.role === "platform");

	const stops: Stop[] = [];
	for (const member of members) {
		const node = nodes.get(member.ref);
		if (!node?.tags || !inside(city.bounds, node.lon, node.lat)) continue;
		const name = stationName(node.tags, englishNames, city);
		if (stops.at(-1)?.name === name) continue;
		stops.push({ name, lng: node.lon, lat: node.lat, code: stationCode(node.tags, line) });
	}
	return line.letter ? withStationNumbers(stops, line.letter) : stops;
}

const inside = ([west, south, east, north]: CitySource["bounds"], lng: number, lat: number) =>
	lng >= west && lng <= east && lat >= south && lat <= north;

/** Japanese names whose stops elsewhere have an English name too */
function englishNamesByLocalName(nodes: OsmNode[]) {
	const names = new Map<string, string>();
	for (const { tags } of nodes) {
		if (tags?.name && tags["name:en"]) names.set(tags.name, tags["name:en"]);
	}
	return names;
}

const CJK = /[　-鿿＀-￯]+/g;

export function stationName(tags: Record<string, string>, englishNames: Map<string, string>, city: CitySource) {
	let name = tags["name:en"] ?? englishNames.get(tags.name) ?? tags.name ?? "?";
	if (city.renames?.[name]) return city.renames[name];
	// "荃灣 Tsuen Wan": keep the English half
	if (/[A-Za-z]/.test(name)) name = name.replace(CJK, " ");
	name = name
		.replace(/\s+\(?Platforms?\b.*$/i, "")
		.replace(/\bSt\. /g, "St ")
		.replace(/\s+/g, " ")
		.trim();
	if (city.style === "tokyo") {
		name = name
			// "Oshiage (SKYTREE)", "Meiji-Jingumae 'Harajuku'"
			.replace(/\s*(\(.*\)|'.*')$/, "")
			.normalize("NFD")
			.replace(/[̀-ͯ]/g, "")
			.replace(/-([a-z])/g, (_, letter: string) => `-${letter.toUpperCase()}`);
	}
	if (city.style.startsWith("hong-kong")) name = name.replace(/\s+Terminus$/, "");
	return city.renames?.[name] ?? name;
}

/** A Tokyo station number for this line, e.g. "G09" from ref "G09;M16" */
function stationCode(tags: Record<string, string>, line: LineSource) {
	if (!line.letter) return undefined;
	// Branches have their own letter after the line's: Mb03 on the Marunouchi Line's
	const pattern = new RegExp(`^${line.letter}[a-z]?\\d{2}$`);
	return (tags.ref ?? "")
		.split(";")
		.map((code) => code.trim())
		.find((code) => pattern.test(code));
}

/**
 * Tokyo numbers a line's stations in order, so a route's numbers follow from
 * where each stop is along it: most of OpenStreetMap's agree on where the
 * count starts, which fills in those it leaves out and corrects its slips
 * (it has Higashi-Ginza as H09, the same as Ginza). Stops the count can't
 * reach (the far side of a loop's start) keep their own.
 */
function withStationNumbers(stops: Stop[], letter: string): Stop[] {
	const parsed = stops.map(({ code }) => {
		const match = code?.match(/^(\D+)(\d+)$/);
		return match ? { prefix: match[1], number: Number(match[2]) } : undefined;
	});
	const known = parsed.flatMap((code, index) => (code ? [{ index, ...code }] : []));
	if (known.length < 2) return stops;
	// Round a loop (the Yamanote Line) the numbers wrap: JY30 is next to JY01
	const loopLength = stops.length > 2 && stops[0].name === stops.at(-1)!.name ? stops.length - 1 : undefined;
	const wrap = (number: number) => (loopLength ? ((((number - 1) % loopLength) + loopLength) % loopLength) + 1 : number);
	const step = loopLength
		? mostCommon(known.slice(1).map((code, index) => Math.sign(code.number - known[index].number)))
		: Math.sign(known.at(-1)!.number - known[0].number) || 1;
	const start = mostCommon(known.map(({ index, number }) => wrap(number - step * index)));

	return stops.map((stop, index) => {
		const number = wrap(start + step * index);
		if (number < 1) return stop;
		const nearest = known.reduce((best, candidate) =>
			Math.abs(candidate.index - index) < Math.abs(best.index - index) ? candidate : best,
		);
		const prefix = parsed[index]?.prefix ?? nearest.prefix ?? letter;
		return { ...stop, code: `${prefix}${String(number).padStart(2, "0")}` };
	});
}

function mostCommon(values: number[]) {
	const counts = new Map<number, number>();
	for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
	return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
}

/**
 * Stations by name, merging the same name's stops across routes and lines
 * when they're close (Paddington's platforms for each line), and "London
 * Paddington" with "Paddington"
 */
class StationIndex {
	private readonly stations: (Station & { lines: Set<string> })[] = [];
	private readonly city: CitySource;

	constructor(city: CitySource) {
		this.city = city;
	}

	add(stop: Stop, line: LineSource): string {
		const station = this.find(stop, line) ?? this.create(stop);
		station.lines.add(line.id);
		if (stop.code && !station.codes?.includes(stop.code)) station.codes = [...(station.codes ?? []), stop.code];
		return station.id;
	}

	all(): Station[] {
		return this.stations.map(({ lines, ...station }) => station);
	}

	position(id: string) {
		return this.stations.find((station) => station.id === id)!;
	}

	idOf(name: string) {
		return this.stations.find((station) => station.name === name)?.id;
	}

	private find(stop: Stop, line: LineSource) {
		// A standalone line's stops are shared with no other line, either way round
		const standalone = (id: string) => this.city.lines.find((candidate) => candidate.id === id)?.standalone;
		const sharing = (station: (typeof this.stations)[number]) =>
			[...station.lines].every((id) => id === line.id || (!line.standalone && !standalone(id)));
		const near = (station: (typeof this.stations)[number]) =>
			sharing(station) && metresBetween(station, stop) < SAME_STATION_METRES;
		const sameName = this.stations.find((station) => station.name === stop.name && near(station));
		if (sameName) return sameName;
		const withoutCity = stop.name.replace(new RegExp(`^${this.city.name} `), "");
		if (withoutCity !== stop.name) {
			const match = this.stations.find((station) => station.name === withoutCity && near(station));
			if (match) return match;
		}
		const withCity = this.stations.find((station) => station.name === `${this.city.name} ${stop.name}` && near(station));
		if (withCity) {
			withCity.name = stop.name;
			return withCity;
		}
		return undefined;
	}

	private create(stop: Stop) {
		const base = slug(stop.name);
		let id = base;
		for (let count = 2; this.stations.some((station) => station.id === id); count++) id = `${base}-${count}`;
		const station: Station & { lines: Set<string> } = {
			id,
			name: stop.name,
			lng: round(stop.lng),
			lat: round(stop.lat),
			lines: new Set<string>(),
		};
		this.stations.push(station);
		return station;
	}
}

/**
 * Drops an edge that skips stations (an express route's) when the line also
 * runs between its two ends through a few stations, about as directly
 */
function withoutSkippingEdges(pairs: [string, string][], stations: StationIndex): [string, string][] {
	const neighbours = new Map<string, Set<string>>();
	for (const [a, b] of pairs) {
		neighbours.set(a, (neighbours.get(a) ?? new Set()).add(b));
		neighbours.set(b, (neighbours.get(b) ?? new Set()).add(a));
	}
	const distance = (a: string, b: string) => metresBetween(stations.position(a), stations.position(b));

	return pairs.filter(([from, to]) => {
		const direct = distance(from, to);
		// Breadth-first through the line without this edge, up to 8 stops
		let frontier: { at: string; length: number }[] = [{ at: from, length: 0 }];
		const seen = new Set([from]);
		for (let hops = 0; hops < 8 && frontier.length > 0; hops++) {
			const next: typeof frontier = [];
			for (const { at, length } of frontier) {
				for (const neighbour of neighbours.get(at) ?? []) {
					if (at === from && neighbour === to) continue;
					const total = length + distance(at, neighbour);
					if (neighbour === to) {
						if (hops > 0 && total < direct * 1.3) return false;
						continue;
					}
					if (seen.has(neighbour) || total > direct * 1.3) continue;
					seen.add(neighbour);
					next.push({ at: neighbour, length: total });
				}
			}
			frontier = next;
		}
		return true;
	});
}

/** Fixes for routes that skip a station they should branch at (see LineSource.rewire) */
function rewired(pairs: [string, string][], line: LineSource, stations: StationIndex): [string, string][] {
	return pairs.map(([a, b]) => {
		for (const { edge, becomes } of line.rewire ?? []) {
			const [from, to] = edge.map((name) => stations.idOf(name));
			if (edgeKey(a, b) === edgeKey(from ?? "", to ?? "")) {
				const replacement = becomes.map((name) => stations.idOf(name));
				if (replacement.some((id) => id === undefined)) throw new Error(`Can't rewire ${line.name}: no station ${becomes.join(" or ")}`);
				return replacement as [string, string];
			}
		}
		return [a, b];
	});
}

/** The stations a line runs through between two of them, fewest stops first */
function pathBetween(pairs: [string, string][], from: string, to: string): string[] | undefined {
	const neighbours = new Map<string, string[]>();
	for (const [a, b] of pairs) {
		neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
		neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
	}
	const previous = new Map<string, string>([[from, from]]);
	const queue = [from];
	while (queue.length > 0) {
		const here = queue.shift()!;
		if (here === to) break;
		for (const next of neighbours.get(here) ?? []) {
			if (previous.has(next)) continue;
			previous.set(next, here);
			queue.push(next);
		}
	}
	if (!previous.has(to)) return undefined;
	const path = [to];
	while (path[0] !== from) path.unshift(previous.get(path[0])!);
	return path;
}

function metresBetween(a: { lng: number; lat: number }, b: { lng: number; lat: number }) {
	const radians = Math.PI / 180;
	const x = (b.lng - a.lng) * radians * Math.cos(((a.lat + b.lat) / 2) * radians);
	const y = (b.lat - a.lat) * radians;
	return Math.hypot(x, y) * 6_371_000;
}

const slug = (name: string) =>
	name
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/&/g, " and ")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "") || "station";

const round = (degrees: number) => Math.round(degrees * 1e5) / 1e5;
