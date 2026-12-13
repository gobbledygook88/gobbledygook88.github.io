/**
 * What I've travelled in a city, kept by hand in
 * logbook/metro/travelled/<city>.json:
 *
 *   {
 *     "segments": [
 *       { "line": "Northern", "from": "Morden", "to": "Kennington" },
 *       { "line": "Northern", "from": "Kennington", "to": "Camden Town", "via": "Bank" }
 *     ],
 *     "stations": ["Balham", "Bank"]
 *   }
 *
 * A segment is a stretch of one line ridden, from one station to another.
 * The line can be named as the map names it ("Northern line"), without the
 * "line", or by its id in cities.ts; stations by name, in any case. Where a
 * line could go between two stations more than one way, "via" names a
 * station on the way. Segments may overlap or meet: each line's are joined
 * into the fewest stretches, so a new ride can simply be added. Stations
 * are those visited: where I got on, off, or out.
 */
import { readFile } from "node:fs/promises";
import { type Line, type Network, edgeKey } from "./network.ts";

export interface TravelledFile {
	segments?: { line: string; from: string; to: string; via?: string }[];
	stations?: string[];
}

export interface RiddenSegment {
	line: Line;
	/** Station ids in order, from one end to the other, including those an express line runs through */
	stations: string[];
}

/** The stations a segment stops at, in order */
export const stopsOf = ({ line, stations }: RiddenSegment) =>
	stations.filter((id, index) => index === 0 || index === stations.length - 1 || !line.passes?.includes(id));

export interface Travelled {
	segments: RiddenSegment[];
	visited: Set<string>;
}

export const travelledFile = (city: string) => new URL(`travelled/${city}.json`, import.meta.url);

export async function readTravelled(city: string, file: URL | string = travelledFile(city)): Promise<TravelledFile> {
	try {
		return JSON.parse(await readFile(file, "utf8"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
		throw new Error(`Couldn't read travelled/${city}.json: ${(error as Error).message}`);
	}
}

/** Names compared without case, punctuation or "&" for "and": "Kings Cross St. Pancras" finds King's Cross St Pancras */
export const comparable = (name: string) =>
	name
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/&/g, "and")
		.replace(/[^a-z0-9]/g, "");

/**
 * Checks what's travelled against the network: every problem at once, so
 * they can all be fixed in one go
 */
export function resolveTravelled(network: Network, file: TravelledFile): Travelled {
	const problems: string[] = [];
	const stationsByName = new Map<string, string[]>();
	for (const station of network.stations) {
		const key = comparable(station.name);
		stationsByName.set(key, [...(stationsByName.get(key) ?? []), station.id]);
	}
	const findStations = (name: string, context: string) => {
		const found = stationsByName.get(comparable(name));
		if (!found) problems.push(`${context}: ${network.name} has no station called "${name}"${suggestion(name)}`);
		return found ?? [];
	};
	const suggestion = (name: string) => {
		const key = comparable(name);
		const [closest] = network.stations
			.map((station) => ({ station, distance: editDistance(key, comparable(station.name)) }))
			.sort((a, b) => a.distance - b.distance);
		return closest && closest.distance <= Math.max(2, key.length / 4) ? ` (did you mean "${closest.station.name}"?)` : "";
	};

	const segments: RiddenSegment[] = [];
	for (const [index, segment] of (file.segments ?? []).entries()) {
		const context = `Segment ${index + 1} (${segment.line}: ${segment.from} to ${segment.to})`;
		const line = findLine(network, segment.line);
		if (!line) {
			problems.push(`${context}: ${network.name} has no line called "${segment.line}"`);
			continue;
		}
		const graph = lineGraph(network, line.id);
		const onLine = (name: string) => {
			const candidates = findStations(name, context);
			const served = candidates.filter((id) => graph.has(id) && !line.passes?.includes(id));
			if (candidates.length > 0 && served.length === 0) {
				problems.push(`${context}: the ${line.name} doesn't stop at ${name}`);
			}
			return served[0];
		};
		const ends = [onLine(segment.from), ...(segment.via ? [onLine(segment.via)] : []), onLine(segment.to)];
		if (ends.some((id) => id === undefined)) continue;

		const stations: string[] = [ends[0]];
		for (let leg = 1; leg < ends.length; leg++) {
			const paths = shortestPaths(graph, ends[leg - 1], ends[leg]);
			if (paths.length === 0) {
				problems.push(`${context}: the ${line.name} doesn't run between them`);
				break;
			}
			if (paths.length > 1) {
				const ways = paths.map((path) => stationName(network, path.find((id) => !paths[0].includes(id)) ?? path[1]));
				problems.push(`${context}: the ${line.name} runs there more than one way; add "via" with one of ${ways.join(", ")}`);
				break;
			}
			stations.push(...paths[0].slice(1));
		}
		if (stations.length >= 2) segments.push({ line, stations });
	}

	const visited = new Set((file.stations ?? []).flatMap((name) => findStations(name, "Stations visited")));
	if (problems.length > 0) {
		throw new Error(`travelled/${network.city}.json has ${problems.length} problem${problems.length === 1 ? "" : "s"}:\n- ${problems.join("\n- ")}`);
	}
	return { segments: joinedUp(segments), visited };
}

/** How many letters must change to turn one name into the other */
function editDistance(a: string, b: string) {
	let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
	for (let i = 1; i <= a.length; i++) {
		const current = [i];
		for (let j = 1; j <= b.length; j++) {
			current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		}
		previous = current;
	}
	return previous[b.length];
}

function findLine(network: Network, name: string) {
	const key = comparable(name);
	return network.lines.find(
		(line) =>
			comparable(line.id) === key ||
			comparable(line.name) === key ||
			comparable(line.name.replace(/\s+line$/i, "")) === key,
	);
}

const stationName = (network: Network, id: string) => network.stations.find((station) => station.id === id)?.name ?? id;

function lineGraph(network: Network, line: string) {
	const graph = new Map<string, string[]>();
	for (const { from, to, lines } of network.edges) {
		if (!lines.includes(line)) continue;
		graph.set(from, [...(graph.get(from) ?? []), to]);
		graph.set(to, [...(graph.get(to) ?? []), from]);
	}
	return graph;
}

/** Every path with the fewest stops between two stations (up to a few) */
function shortestPaths(graph: Map<string, string[]>, from: string, to: string): string[][] {
	const distance = new Map([[from, 0]]);
	const queue = [from];
	while (queue.length > 0) {
		const here = queue.shift()!;
		for (const next of graph.get(here) ?? []) {
			if (distance.has(next)) continue;
			distance.set(next, distance.get(here)! + 1);
			queue.push(next);
		}
	}
	if (!distance.has(to)) return [];
	const paths: string[][] = [];
	const walkBack = (path: string[]) => {
		if (paths.length >= 3) return;
		const here = path[0];
		if (here === from) return paths.push(path);
		for (const previous of graph.get(here) ?? []) {
			if (distance.get(previous) === distance.get(here)! - 1) walkBack([previous, ...path]);
		}
	};
	walkBack([to]);
	return paths;
}

/**
 * Each line's ridden stretches joined into the fewest: everything ridden of
 * it once, however the rides overlap or meet, split only where branches part
 */
function joinedUp(segments: RiddenSegment[]): RiddenSegment[] {
	const lines = [...new Map(segments.map(({ line }) => [line.id, line])).values()];
	return lines.flatMap((line) => {
		const neighbours = new Map<string, string[]>();
		const join = (a: string, b: string) => {
			if (neighbours.get(a)?.includes(b)) return;
			neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
			neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
		};
		for (const { stations } of segments.filter((segment) => segment.line.id === line.id)) {
			for (let index = 1; index < stations.length; index++) join(stations[index - 1], stations[index]);
		}
		const walked = new Set<string>();
		const stretches: RiddenSegment[] = [];
		const walk = (start: string, first: string) => {
			const stations = [start, first];
			walked.add(edgeKey(start, first));
			while (neighbours.get(stations.at(-1)!)!.length === 2) {
				const [here, before] = [stations.at(-1)!, stations.at(-2)!];
				const next = neighbours.get(here)!.find((candidate) => candidate !== before)!;
				if (walked.has(edgeKey(here, next))) break;
				walked.add(edgeKey(here, next));
				stations.push(next);
			}
			stretches.push({ line, stations });
		};
		const ends = [...neighbours.keys()].filter((id) => neighbours.get(id)!.length !== 2);
		for (const start of ends) for (const first of neighbours.get(start)!) if (!walked.has(edgeKey(start, first))) walk(start, first);
		// What's left goes round in a loop
		for (const start of neighbours.keys()) for (const first of neighbours.get(start)!) if (!walked.has(edgeKey(start, first))) walk(start, first);
		return stretches;
	});
}
