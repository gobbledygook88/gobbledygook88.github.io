/**
 * Builds what the logbook page shows from the location history: its
 * statistics (src/data/logbook-statistics.json) and map layers
 * (public/travel/logbook/*.geojson). They're committed and deploy with the
 * site, which never reads the private database itself.
 *
 * Counts (countries, cities, counties…) include every place visited. Only
 * public places are drawn or named: places with a name that Google doesn't
 * take to be the owner's home or work, or a plain address, and that aren't
 * right beside such a private place (Google's old exports often named a
 * home or office after a business in the same building).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { areaContaining } from "../src/logbook/regions.ts";
import { type Boundaries, type Boundary, readBoundaries } from "./boundaries.ts";
import { type Database, migrate, queryRows } from "./database.ts";

interface VisitedPlace {
	id: string;
	name: string | null;
	latitude: number;
	longitude: number;
	semantic_type: string | null;
	google_types: string | null;
	city: string | null;
	country_code: string | null;
	uk_county: string | null;
	london_borough: string | null;
	us_state: string | null;
}

type PublicPlace = VisitedPlace & { name: string };

/** Google place types that only describe an address, such as a home */
const ADDRESS_TYPES = new Set([
	"premise",
	"subpremise",
	"street_address",
	"street_number",
	"route",
	"intersection",
	"plus_code",
	"postal_code",
	"geocode",
	"floor",
	"room",
]);

/** A named place this close to a private one could give its address away */
const PRIVATE_RADIUS_METRES = 30;
const METRES_PER_DEGREE = 111_320;

const CITY_OF_LONDON = "City of London";

export async function buildPageData(database: Database, site: string): Promise<string[]> {
	await migrate(database);
	const boundaries = await readBoundaries();
	const places = await queryRows<VisitedPlace>(
		database,
		`SELECT id, name, latitude, longitude, semantic_type, google_types, city, country_code,
			uk_county, london_borough, us_state
		FROM places WHERE id IN (SELECT place_id FROM visits)`,
	);
	const publicPlaces = awayFromPrivatePlaces(places);
	const countries = countriesVisited(places, boundaries.countries);
	const furthest = furthestPlaces(publicPlaces);
	const ukCounties = distinct(places.map((place) => place.uk_county));
	const londonBoroughs = distinct(places.map((place) => place.london_borough));
	const usStates = distinct(places.map((place) => place.us_state));
	const cities = distinct(places.map((place) => place.city && `${place.city}, ${place.country_code}`));

	const statistics = {
		num_continents: new Set(countries.map(({ continent }) => continent)).size,
		num_countries: countries.length,
		num_cities: cities.length,
		num_countries_per_continent: countBy(countries.map(({ continent }) => continent)),
		num_uk_counties: ukCounties.length,
		num_london_boroughs: londonBoroughs.filter((borough) => borough !== CITY_OF_LONDON).length,
		visited_city_of_london: londonBoroughs.includes(CITY_OF_LONDON),
		num_usa_states: usStates.length,
		most_northern_place: furthest.northern?.name,
		most_southern_place: furthest.southern?.name,
		most_western_place: furthest.western?.name,
		most_eastern_place: furthest.eastern?.name,
	};

	const write = writer(site);
	await write("src/data/logbook-statistics.json", `${JSON.stringify(statistics, null, "\t")}\n`);
	await write(layer("countries"), areasLayer(boundaries.countries, new Set(countries.map(({ code }) => code))));
	await write(layer("unique_places"), placesLayer(publicPlaces));
	await write(layer("cardinal_places"), placesLayer(Object.values(furthest).filter((place) => place !== undefined)));
	await write(layer("uk_counties"), areasLayer(boundaries.ukCounties, new Set(ukCounties)));
	await write(layer("london_boroughs"), areasLayer(boundaries.londonBoroughs, new Set(londonBoroughs)));
	await write(layer("usa_states"), areasLayer(boundaries.usStates, new Set(usStates)));

	return [
		`Built the logbook page's data: ${countries.length} countries, ${cities.length} cities, ` +
			`${publicPlaces.length} of ${places.length} places on the map`,
		`Written to ${join(site, "src/data")} and ${join(site, "public/travel/logbook")}: commit them to publish`,
	];
}

function isNamedPlace(place: VisitedPlace): place is PublicPlace {
	if (!place.name || place.semantic_type) return false;
	const types: string[] = place.google_types ? JSON.parse(place.google_types) : [];
	return !(types.length > 0 && types.every((type) => ADDRESS_TYPES.has(type)));
}

function awayFromPrivatePlaces(places: VisitedPlace[]): PublicPlace[] {
	const privatePlaces = places.filter((place) => !isNamedPlace(place));
	return places
		.filter(isNamedPlace)
		.filter((place) => privatePlaces.every((other) => metresBetween(place, other) > PRIVATE_RADIUS_METRES));
}

/** On a flat approximation, fine over short distances */
function metresBetween(a: VisitedPlace, b: VisitedPlace) {
	const x = (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180);
	return Math.hypot(x, a.latitude - b.latitude) * METRES_PER_DEGREE;
}

/**
 * The countries visited, by code. A place Google no longer knows has no
 * country of its own, so its position decides.
 */
function countriesVisited(places: VisitedPlace[], countries: Boundaries["countries"]) {
	const details = new Map<string, { name: string; continent: string }>();
	for (const { properties } of countries.features) {
		const code = String(properties.code);
		if (properties.main || !details.has(code)) {
			details.set(code, { name: String(properties.name), continent: String(properties.continent) });
		}
	}
	const codes = distinct(
		places.map((place) => place.country_code ?? areaContaining(countries.areas, place, { inCountry: true })),
	);
	return codes.flatMap((code) => {
		const country = details.get(code);
		return country ? [{ code, ...country }] : [];
	});
}

function furthestPlaces(places: PublicPlace[]) {
	const most = (better: (a: PublicPlace, b: PublicPlace) => boolean) =>
		places.reduce<PublicPlace | undefined>((best, place) => (!best || better(place, best) ? place : best), undefined);
	return {
		northern: most((a, b) => a.latitude > b.latitude),
		southern: most((a, b) => a.latitude < b.latitude),
		western: most((a, b) => a.longitude < b.longitude),
		eastern: most((a, b) => a.longitude > b.longitude),
	};
}

const layer = (name: string) => `public/travel/logbook/logbook_${name}.geojson`;

function placesLayer(places: PublicPlace[]) {
	const round = (degrees: number) => Math.round(degrees * 1e5) / 1e5;
	return featureCollection(
		places.map(({ name, latitude, longitude }) => ({
			type: "Feature",
			properties: { name },
			geometry: { type: "Point", coordinates: [round(longitude), round(latitude)] },
		})),
	);
}

/** The boundary's features for the areas visited, each named for its pop-up */
function areasLayer({ features, nameProperty }: Boundary, visited: Set<string>) {
	return featureCollection(
		features
			.filter(({ properties }) => visited.has(String(properties[nameProperty])))
			.map(({ properties, geometry }) => ({
				type: "Feature",
				properties: { name: String(properties.name ?? properties[nameProperty]) },
				geometry,
			})),
	);
}

const featureCollection = (features: unknown[]) => `${JSON.stringify({ type: "FeatureCollection", features })}\n`;

function writer(site: string) {
	return async (path: string, contents: string) => {
		const file = join(site, path);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, contents);
	};
}

function distinct(values: (string | null | undefined)[]): string[] {
	return [...new Set(values.filter((value): value is string => Boolean(value)))].sort();
}

function countBy(values: string[]): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const value of [...values].sort()) counts[value] = (counts[value] ?? 0) + 1;
	return counts;
}
