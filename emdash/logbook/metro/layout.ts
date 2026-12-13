/**
 * Where a city's lines and stations go on its map, in
 * logbook/metro/layouts/<city>.json: traced from the operator's own map by
 * `pnpm metro trace` (see trace.ts), in that map's own points, so ours lies
 * exactly over it.
 *
 *   {
 *     "reference": "TfL Standard Tube Map, September 2026",
 *     "size": [1190.55, 907.59],
 *     "lineWidth": 2.07,
 *     "lines": { "victoria": [[[431.2, 613.4], [431.2, 500.1], …], …] },
 *     "stations": {
 *       "brixton": { "ticks": [{ "line": "victoria", "from": [431.2, 613.4], "to": [433.6, 613.4] }] },
 *       "stockwell": { "rings": [[431.2, 590.3]] }
 *     }
 *   }
 *
 * A line is the runs the map draws it in. A station is the ticks or rings
 * marking it: a tick from where it leaves its line to its tip, a route's
 * badge where the route ends (Hong Kong's Light Rail), a ring (or
 * several, where the map draws one per platform group, `links` naming
 * those it joins with a bar) at its centre.
 */
import { readFile, writeFile } from "node:fs/promises";

export type Point = [number, number];

export interface Tick {
	line: string;
	from: Point;
	to: Point;
}

/** A route's numbered badge, where the route ends (Hong Kong's Light Rail) */
export interface Badge {
	line: string;
	at: Point;
	size: Point;
}

export interface StationMarks {
	rings?: Point[];
	badges?: Badge[];
	/** Rings the map joins with a bar, by their place in `rings` */
	links?: [number, number][];
	ticks?: Tick[];
}

export interface Layout {
	/** The map this was traced from */
	reference: string;
	/** The reference page's width and height */
	size: Point;
	/** The width the reference draws its lines */
	lineWidth: number;
	lines: Record<string, Point[][]>;
	stations: Record<string, StationMarks>;
}

export const layoutFile = (city: string) => new URL(`layouts/${city}.json`, import.meta.url);

export async function readLayout(city: string, file: URL | string = layoutFile(city)): Promise<Layout> {
	try {
		return JSON.parse(await readFile(file, "utf8"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") {
			throw new Error(`There's no layout for ${city} yet: run pnpm metro trace ${city} --pdf <the operator's map>`);
		}
		throw error;
	}
}

/** One line per run and per station, so a change to the map shows as a change to a few lines */
export async function writeLayout(layout: Layout, file: URL | string) {
	const json = (value: unknown) => JSON.stringify(value);
	const lines = Object.entries(layout.lines)
		.map(([id, runs]) => `\t\t${json(id)}: [\n${runs.map((run) => `\t\t\t${json(run)}`).join(",\n")}\n\t\t]`)
		.join(",\n");
	const stations = Object.entries(layout.stations)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([id, marks]) => `\t\t${json(id)}: ${json(marks)}`)
		.join(",\n");
	await writeFile(
		file,
		`{\n\t"reference": ${json(layout.reference)},\n\t"size": ${json(layout.size)},\n\t"lineWidth": ${layout.lineWidth},\n` +
			`\t"lines": {\n${lines}\n\t},\n\t"stations": {\n${stations}\n\t}\n}\n`,
	);
}

/** Every point marking a station: its rings, and where its ticks leave their lines */
export const markPoints = ({ rings = [], ticks = [], badges = [] }: StationMarks): Point[] => [
	...rings,
	...ticks.map(({ from }) => from),
	...badges.map(({ at }) => at),
];

/**
 * Where a line passes a station: the foot of its tick on that line, or the
 * nearest places to its rings that the line runs through (two, where a line
 * calls at a station twice, as the Circle line does at Paddington); else the
 * nearest place to any of its marks (a station an express line runs past)
 */
export function stationPlaces(marks: StationMarks, line: string, course: LineCourse, lineWidth: number): Point[] {
	const tick = marks.ticks?.find((candidate) => candidate.line === line);
	if (tick) return [course.nearestTo(tick.from)!.point];
	const badge = marks.badges?.find((candidate) => candidate.line === line);
	if (badge) return [course.nearestTo(badge.at)!.point];
	const found = markPoints(marks).flatMap((point) => course.nearestTo(point) ?? []);
	const through = found.filter(({ distance }) => distance <= lineWidth * 2).map(({ point }) => point);
	if (through.length > 0) return through;
	const nearest = found.sort((a, b) => a.distance - b.distance)[0];
	return nearest ? [nearest.point] : [];
}

/** The shortest way along a line between any of one station's places and any of another's */
export function wayBetween(course: LineCourse, from: Point[], to: Point[]): Point[] | null {
	let best: Point[] | null = null;
	let bestLength = Infinity;
	for (const start of from) {
		for (const end of to) {
			const way = course.between(start, end);
			if (!way) continue;
			const length = way.slice(1).reduce((sum, point, index) => sum + Math.hypot(point[0] - way[index][0], point[1] - way[index][1]), 0);
			if (length < bestLength) [best, bestLength] = [way, length];
		}
	}
	return best;
}

/**
 * A line as the map draws it, to follow from one place on it to another.
 * Its runs are joined where one ends on (or within `joinWithin` of) another,
 * as a branch leaves its trunk, to each other run it ends near, and
 * wherever two runs are drawn over one another.
 */
export class LineCourse {
	private points: Point[] = [];
	/** The run each point is on */
	private runOf: number[] = [];
	private links = new Map<number, Map<number, number>>();

	constructor(runs: Point[][], joinWithin: number) {
		const ends: number[] = [];
		runs.forEach((run, runIndex) => {
			const first = this.points.length;
			for (const point of run) {
				this.points.push(point);
				this.runOf.push(runIndex);
			}
			for (let index = first + 1; index < this.points.length; index++) this.link(index - 1, index);
			ends.push(first, this.points.length - 1);
		});
		const original = this.points.length;
		for (let index = 0; index < original; index++) {
			const isEnd = ends.includes(index);
			for (let other = 0; other < runs.length; other++) {
				// An end may join its own run further along (a loop drawn as one run)
				if (other === this.runOf[index] && !isEnd) continue;
				const nearest = this.nearest(
					this.points[index],
					(a, b) => this.runOf[a] === other && (other !== this.runOf[index] || this.farAlong(index, a, b)),
				);
				// Ends join within reach; runs drawn over one another join wherever they meet
				if (nearest && nearest.distance <= (isEnd ? joinWithin : 0.3)) this.link(index, this.split(nearest));
			}
		}
	}

	/** How far a point is from the line, and the nearest place on it */
	nearestTo(point: Point) {
		const found = this.nearest(point);
		return found && { point: found.point, distance: found.distance };
	}

	/** The way along the line from the place on it nearest `from` to the place nearest `to`; null if they aren't joined */
	between(from: Point, to: Point): Point[] | null {
		const start = this.split(this.nearest(from)!);
		const end = this.split(this.nearest(to)!);
		const path = this.shortestPath(start, end);
		// Runs joined end to end meet at the same point twice
		return path && path.map((index) => this.points[index]).filter((point, index, all) => index === 0 || point[0] !== all[index - 1][0] || point[1] !== all[index - 1][1]);
	}

	private link(a: number, b: number) {
		if (a === b) return;
		const length = Math.hypot(this.points[a][0] - this.points[b][0], this.points[a][1] - this.points[b][1]);
		if (!this.links.has(a)) this.links.set(a, new Map());
		if (!this.links.has(b)) this.links.set(b, new Map());
		this.links.get(a)!.set(b, length);
		this.links.get(b)!.set(a, length);
	}

	/** Whether a step isn't one of those at or next to a point */
	private farAlong(point: number, a: number, b: number) {
		const near = new Set([point, ...(this.links.get(point)?.keys() ?? [])]);
		for (const neighbour of [...near]) for (const next of this.links.get(neighbour)?.keys() ?? []) near.add(next);
		return !near.has(a) && !near.has(b);
	}

	private nearest(point: Point, allowed: (a: number, b: number) => boolean = () => true) {
		let best: { a: number; b: number; t: number; point: Point; distance: number } | null = null;
		for (const [a, neighbours] of this.links) {
			for (const b of neighbours.keys()) {
				if (b < a || !allowed(a, b)) continue;
				const [p, q] = [this.points[a], this.points[b]];
				const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
				const lengthSquared = dx * dx + dy * dy;
				const along = lengthSquared === 0 ? 0 : ((point[0] - p[0]) * dx + (point[1] - p[1]) * dy) / lengthSquared;
				const t = Math.max(0, Math.min(1, along));
				const onLine: Point = [p[0] + dx * t, p[1] + dy * t];
				const distance = Math.hypot(point[0] - onLine[0], point[1] - onLine[1]);
				if (!best || distance < best.distance) best = { a, b, t, point: onLine, distance };
			}
		}
		return best;
	}

	/** A point at the place found, splitting the step it lies on */
	private split({ a, b, t, point }: { a: number; b: number; t: number; point: Point }) {
		if (t <= 1e-9) return a;
		if (t >= 1 - 1e-9) return b;
		const index = this.points.push(point) - 1;
		this.runOf.push(this.runOf[a]);
		this.links.get(a)!.delete(b);
		this.links.get(b)!.delete(a);
		this.link(a, index);
		this.link(index, b);
		return index;
	}

	private shortestPath(start: number, end: number) {
		const distance = new Map([[start, 0]]);
		const previous = new Map<number, number>();
		const done = new Set<number>();
		while (true) {
			let here = -1;
			for (const [index, value] of distance) if (!done.has(index) && (here < 0 || value < distance.get(here)!)) here = index;
			if (here < 0) return null;
			if (here === end) break;
			done.add(here);
			for (const [next, length] of this.links.get(here) ?? []) {
				const through = distance.get(here)! + length;
				if (through < (distance.get(next) ?? Infinity)) {
					distance.set(next, through);
					previous.set(next, here);
				}
			}
		}
		const path = [end];
		while (path[0] !== start) path.unshift(previous.get(path[0])!);
		return path;
	}
}
