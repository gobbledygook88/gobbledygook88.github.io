/**
 * Draws each city's transport map into the site: the SVG in
 * public/travel/logbook/metro-<city>.svg, and its size in
 * src/data/metro-maps.json so the page can make room for it before it loads.
 * Only cities traced from their operator's map (a `trace` recipe in
 * cities.ts) are drawn.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CITIES, citySource } from "./cities.ts";
import { readLayout } from "./layout.ts";
import { readNetwork } from "./network.ts";
import { renderMap } from "./render.ts";
import { readTravelled, resolveTravelled, stopsOf } from "./travelled.ts";

export interface MetroMapsData {
	cities: { id: string; name: string; width: number; height: number }[];
}

/** Where each city's files are, if not in logbook/metro/ */
export interface MetroSources {
	network?: (city: string) => URL | string;
	layout?: (city: string) => URL | string;
	travelled?: (city: string) => URL | string;
}

export const DRAWN_CITIES = CITIES.filter(({ trace }) => trace).map(({ id }) => id);

export async function buildMetroMaps(site: string, sources: MetroSources = {}, cities = DRAWN_CITIES) {
	const report: string[] = [];
	const data: MetroMapsData = { cities: [] };
	const problems: string[] = [];
	await mkdir(join(site, "public/travel/logbook"), { recursive: true });

	for (const city of cities) {
		try {
			const network = await readNetwork(city, sources.network?.(city));
			const layout = await readLayout(city, sources.layout?.(city));
			const travelled = resolveTravelled(network, await readTravelled(city, sources.travelled?.(city)));
			const { svg, width, height } = renderMap(network, layout, travelled, citySource(city).start);
			await writeFile(join(site, `public/travel/logbook/metro-${city}.svg`), svg);
			data.cities.push({ id: city, name: network.name, width, height });

			const drawn = travelled.segments.filter(({ line }) => layout.lines[line.id]);
			const stops = new Set(drawn.flatMap(stopsOf)).size;
			report.push(`${network.name}: ${drawn.length} segments through ${stops} stations, ${travelled.visited.size} stations visited`);
			const offMap = travelled.segments.filter(({ line }) => !layout.lines[line.id]);
			if (offMap.length > 0) {
				const names = new Map(network.stations.map(({ id, name }) => [id, name]));
				const listed = offMap.map(({ line, stations }) => `${line.name} (${names.get(stations[0])} to ${names.get(stations.at(-1)!)})`);
				report.push(`  not on the map yet, so not drawn: ${listed.join(", ")}`);
			}
		} catch (error) {
			problems.push((error as Error).message);
		}
	}
	if (problems.length > 0) throw new Error(problems.join("\n\n"));

	await mkdir(join(site, "src/data"), { recursive: true });
	await writeFile(join(site, "src/data/metro-maps.json"), `${JSON.stringify(data, null, "\t")}\n`);
	return report;
}
