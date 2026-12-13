/**
 * A city's rail network as its transport map draws it, kept in
 * logbook/metro/networks/<city>.json: the stations, and the edges between
 * neighbouring stations with the lines that run along each.
 *
 * `pnpm metro import` writes it from OpenStreetMap, with the stations' real
 * positions; where they sit on the schematic map is up to the layout (see
 * layout.ts).
 */
import { readFile, writeFile } from "node:fs/promises";
import type { LineKind, MapStyle } from "./cities.ts";

export interface Line {
	id: string;
	name: string;
	colour: string;
	kind: LineKind;
	letter?: string;
	/** Stations it runs through without stopping, drawn beside a slower line */
	passes?: string[];
}

export interface Station {
	id: string;
	name: string;
	/** Station numbers, e.g. ["G09", "M16"] in Tokyo */
	codes?: string[];
	lng: number;
	lat: number;
}

export interface Edge {
	from: string;
	to: string;
	/** Ids of the lines that run between the two stations */
	lines: string[];
}

export interface Network {
	city: string;
	name: string;
	style: MapStyle;
	lines: Line[];
	stations: Station[];
	edges: Edge[];
}

export const networkFile = (city: string) => new URL(`networks/${city}.json`, import.meta.url);

export async function readNetwork(city: string, file: URL | string = networkFile(city)): Promise<Network> {
	try {
		return JSON.parse(await readFile(file, "utf8"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") {
			throw new Error(`No network for ${city} yet: run pnpm metro import ${city}`);
		}
		throw error;
	}
}

/** One station or edge per line, so a change shows up as a small diff */
export async function writeNetwork(network: Network, file: URL | string = networkFile(network.city)) {
	const row = (value: unknown) => `\t\t${JSON.stringify(value)}`;
	const rows = (values: unknown[]) => values.map(row).join(",\n");
	const text = [
		"{",
		`\t"city": ${JSON.stringify(network.city)},`,
		`\t"name": ${JSON.stringify(network.name)},`,
		`\t"style": ${JSON.stringify(network.style)},`,
		`\t"lines": [\n${rows(network.lines)}\n\t],`,
		`\t"stations": [\n${rows(network.stations)}\n\t],`,
		`\t"edges": [\n${rows(network.edges)}\n\t]`,
		"}",
		"",
	].join("\n");
	await writeFile(file, text);
}

export const edgeKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
