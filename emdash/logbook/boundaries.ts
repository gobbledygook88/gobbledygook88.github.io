/**
 * Boundary files in logbook/boundaries/, used both to place places in areas
 * and as the logbook page's area maps:
 * - countries.geojson: Natural Earth 1:50m admin 0 countries (public domain),
 *   v5.1.2, cut down to a name, ISO 3166-1 alpha-2 code (ISO_A2_EH, so France
 *   and Norway have theirs), continent, and coordinates to 3 decimal places.
 *   Hong Kong and Macao are their own countries in it. `main` marks the
 *   feature that is the country itself rather than an outlying territory.
 * - uk-counties.geojson: ONS counties and unitary authorities, December 2024
 * - london-boroughs.geojson: London's 32 boroughs and the City of London
 * - us-states.geojson: the 50 states, DC and Puerto Rico
 */
import { readFile } from "node:fs/promises";
import { type Area, type BoundaryFeature, areasFrom } from "../src/logbook/regions.ts";

const FOLDER = new URL("boundaries/", import.meta.url);

export interface Boundary {
	/** The file's features, for drawing */
	features: BoundaryFeature[];
	/** The same, for finding which one a point is in */
	areas: Area[];
	/** The property holding each feature's name */
	nameProperty: string;
}

async function readBoundary(file: string, nameProperty: string): Promise<Boundary> {
	const { features } = JSON.parse(await readFile(new URL(file, FOLDER), "utf8"));
	return { features, areas: areasFrom({ features }, nameProperty), nameProperty };
}

export async function readBoundaries() {
	const [countries, ukCounties, londonBoroughs, usStates] = await Promise.all([
		readBoundary("countries.geojson", "code"),
		readBoundary("uk-counties.geojson", "CTYUA24NM"),
		readBoundary("london-boroughs.geojson", "name"),
		readBoundary("us-states.geojson", "name"),
	]);
	return { countries, ukCounties, londonBoroughs, usStates };
}

export type Boundaries = Awaited<ReturnType<typeof readBoundaries>>;
