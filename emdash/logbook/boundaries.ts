/**
 * Boundary files for placing places in UK counties, London boroughs and US
 * states. They live at the repo root (logbook/geojson/), where the old Python
 * pipeline also reads them.
 */
import { readFile } from "node:fs/promises";
import { type Area, areasFrom } from "../src/logbook/regions.ts";

const GEOJSON = new URL("../../logbook/geojson/", import.meta.url);

async function readAreas(path: string, nameProperty: string): Promise<Area[]> {
	return areasFrom(JSON.parse(await readFile(new URL(path, GEOJSON), "utf8")), nameProperty);
}

export async function readBoundaries() {
	const [ukCounties, londonBoroughs, usStates] = await Promise.all([
		// ONS counties and unitary authorities, December 2024
		readAreas("uk_counties/uk_counties.geojson", "CTYUA24NM"),
		readAreas("london_boroughs/london_boroughs.geojson", "name"),
		readAreas("usa_states/usa_states.geojson", "name"),
	]);
	return { ukCounties, londonBoroughs, usStates };
}

export type Boundaries = Awaited<ReturnType<typeof readBoundaries>>;
