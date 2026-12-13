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
 * - hk-districts.geojson: Hong Kong's 18 districts, from the Census and
 *   Statistics Department's 2021 census boundaries (DATA.GOV.HK, which
 *   follow the coast), cut down to a name, coordinates to 5 decimal places
 *   and outlines simplified to about 10 m
 * - japan-prefectures.geojson: Japan's 47 prefectures from geoBoundaries
 *   (gbOpen JPN ADM1, from OpenStreetMap, ODbL: © OpenStreetMap
 *   contributors), cut down to a name without "Prefecture", coordinates to
 *   4 decimal places and outlines simplified to about 150 m, without islets
 * - cities.geojson: Natural Earth 1:50m populated places (v5.1.2), cut down
 *   to a name, country code and population, for naming the ends of flights
 */
import { readFile } from "node:fs/promises";
import type { Coordinates } from "../src/logbook/records.ts";
import { type Area, type BoundaryFeature, areaContaining, areasFrom } from "../src/logbook/regions.ts";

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

export interface City {
	name: string;
	/** ISO 3166-1 alpha-2 */
	country: string;
	population: number;
	latitude: number;
	longitude: number;
}

async function readCities(): Promise<City[]> {
	const { features } = JSON.parse(await readFile(new URL("cities.geojson", FOLDER), "utf8"));
	return features.map(
		({
			properties,
			geometry,
		}: { properties: { name: string; country: string; population: number }; geometry: { coordinates: number[] } }) => ({
			name: properties.name,
			country: properties.country,
			population: properties.population,
			longitude: geometry.coordinates[0],
			latitude: geometry.coordinates[1],
		}),
	);
}

export async function readBoundaries() {
	const [countries, ukCounties, londonBoroughs, usStates, hkDistricts, japanPrefectures, cities] = await Promise.all([
		readBoundary("countries.geojson", "code"),
		readBoundary("uk-counties.geojson", "CTYUA24NM"),
		readBoundary("london-boroughs.geojson", "name"),
		readBoundary("us-states.geojson", "name"),
		readBoundary("hk-districts.geojson", "name"),
		readBoundary("japan-prefectures.geojson", "name"),
		readCities(),
	]);
	return { countries, ukCounties, londonBoroughs, usStates, hkDistricts, japanPrefectures, cities };
}

export type Boundaries = Awaited<ReturnType<typeof readBoundaries>>;

/**
 * The UK county, London borough, US state, Hong Kong district and Japanese
 * prefecture a point is in, given the country it's known to be in (if it is)
 */
export function regionsAt(
	point: Coordinates,
	countryCode: string | null | undefined,
	{
		ukCounties,
		londonBoroughs,
		usStates,
		hkDistricts,
		japanPrefectures,
	}: Pick<Boundaries, "ukCounties" | "londonBoroughs" | "usStates" | "hkDistricts" | "japanPrefectures">,
) {
	const ukCounty = areaContaining(ukCounties.areas, point, { inCountry: countryCode === "GB" });
	// London's boroughs are also its unitary authorities, so a borough on the
	// coarser county map counts when the finer borough map just misses it
	const londonBorough =
		areaContaining(londonBoroughs.areas, point, { inCountry: false }) ??
		londonBoroughs.areas.find((borough) => borough.name === ukCounty)?.name;
	const usState = areaContaining(usStates.areas, point, { inCountry: countryCode === "US" });
	const hkDistrict = areaContaining(hkDistricts.areas, point, { inCountry: countryCode === "HK" });
	const japanPrefecture = areaContaining(japanPrefectures.areas, point, { inCountry: countryCode === "JP" });
	return { ukCounty, londonBorough, usState, hkDistrict, japanPrefecture };
}
