/**
 * Builds what the logbook pages show from the location history, and writes
 * it into the site, where it's committed and deploys with it (the site never
 * reads the private database):
 * - src/data/logbook-statistics.json: every number and list the pages show
 * - public/travel/logbook/*.svg: ink maps of the world (with flights), UK
 *   counties, London boroughs and US states
 * - public/travel/logbook/logbook_places.json: clusters of places at each
 *   zoom, for the zoomable places map (no exact locations)
 * - public/travel/logbook/logbook_cardinal_places.geojson: the furthest places
 *
 * Only public places are named or drawn (see page-data/public-places.ts).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type Boundaries, readBoundaries } from "./boundaries.ts";
import { type Database, migrate } from "./database.ts";
import { type History, readHistory } from "./page-data/history.ts";
import { placeClusters } from "./page-data/place-clusters.ts";
import { type PublicPlace, publicPlaces } from "./page-data/public-places.ts";
import { type Statistics, computeStatistics, coverageOf, flightsIn } from "./page-data/statistics.ts";
import { railJourneys } from "./page-data/rail.ts";
import {
	RAIL_REGIONS,
	type RailRegion,
	greatJourneyMap,
	londonBoroughsMap,
	railMap,
	ukCountiesMap,
	usStatesMap,
	worldMap,
} from "./page-data/svg-maps.ts";
import { walkingByDay, walkingCalendar } from "./page-data/walking.ts";

const LAYERS = "public/travel/logbook";

export async function buildPageData(database: Database, site: string): Promise<string[]> {
	await migrate(database);
	const boundaries = await readBoundaries();
	const history = await readHistory(database, boundaries);
	const mapped = publicPlaces(history.places);
	const statistics = computeStatistics(history, mapped, boundaries);
	const { regions, places, totals } = statistics;
	const firstVisits = new Map(statistics.countries.map(({ code, first_visit }) => [code, first_visit]));

	const maps = {
		world: worldMap(boundaries, firstVisits, flightsIn(history, boundaries)),
		"uk-counties": ukCountiesMap(boundaries, new Set(regions.uk_counties)),
		"london-boroughs": londonBoroughsMap(
			boundaries,
			new Set([...regions.london_boroughs, ...(regions.city_of_london ? ["City of London"] : [])]),
		),
		"us-states": usStatesMap(boundaries, new Set(regions.us_states)),
		...railMaps(statistics, history, boundaries),
		...walkingCalendars(statistics, history),
	};
	// The pages reserve each map's space before it loads (and say how many journeys a rail map shows)
	const sizes = Object.fromEntries(
		Object.entries(maps).map(([name, { svg, ...size }]) => [name, size]),
	);

	const write = writer(site);
	await write("src/data/logbook-statistics.json", `${JSON.stringify({ ...statistics, maps: sizes }, null, "\t")}\n`);
	for (const [name, { svg }] of Object.entries(maps)) await write(`${LAYERS}/${name}.svg`, svg);
	// Clusters of places, never the places themselves
	await write(`${LAYERS}/logbook_places.json`, `${JSON.stringify(placeClusters(mapped))}\n`);
	await write(
		`${LAYERS}/logbook_cardinal_places.geojson`,
		placesLayer(Object.values(places.furthest).filter((place) => place !== undefined)),
	);

	return [
		`Built the logbook page's data: ${totals.countries} countries, ${totals.cities} cities, ` +
			`${mapped.length} of ${totals.places} places on the map`,
		`Written to ${join(site, "src/data")} and ${join(site, LAYERS)}: commit them to publish`,
	];
}

/** The rail maps of each region, and a map of each great rail journey */
function railMaps(statistics: Statistics, history: History, boundaries: Boundaries) {
	const rail = railJourneys(history, boundaries);
	const regions = Object.fromEntries(
		(Object.keys(RAIL_REGIONS) as RailRegion[]).map((region) => [`rail-${region}`, railMap(boundaries, region, rail.routes)]),
	);
	const journeys = Object.fromEntries(
		rail.greatMaps.map((map, index) => {
			const { from, to } = statistics.journeys.trains.great[index];
			const name = `rail-journey-${index + 1}`;
			return [name, greatJourneyMap(boundaries, map, `Map of the train from ${from} to ${to}`, name)];
		}),
	);
	return { ...regions, ...journeys };
}

/** A calendar of walking for each year: a month has no record only if neither Google nor the watch recorded anything in it */
function walkingCalendars(statistics: Statistics, history: History) {
	const days = walkingByDay(history.journeys);
	const records = [...history.visits, ...history.journeys];
	const lastDate = records.reduce((last, { date }) => (date > last ? date : last), "");
	const { gaps } = coverageOf(records);
	const inGap = (month: string) => gaps.some(({ from, to }) => month >= from && month <= to);
	return Object.fromEntries(
		statistics.journeys.walking.map(({ year }) => [`walking-${year}`, walkingCalendar(year, days, { lastDate, inGap })]),
	);
}

function placesLayer(places: Pick<PublicPlace, "name" | "latitude" | "longitude">[]) {
	const round = (degrees: number) => Math.round(degrees * 1e5) / 1e5;
	const features = places.map(({ name, latitude, longitude }) => ({
		type: "Feature",
		properties: { name },
		geometry: { type: "Point", coordinates: [round(longitude), round(latitude)] },
	}));
	return `${JSON.stringify({ type: "FeatureCollection", features })}\n`;
}

function writer(site: string) {
	return async (path: string, contents: string) => {
		const file = join(site, path);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, contents);
	};
}
