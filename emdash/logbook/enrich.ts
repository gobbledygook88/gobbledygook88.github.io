/**
 * Fills in what the exports don't say about each place: its name (when
 * missing), kinds, city and country from Google Places, looked up once per
 * place, and its UK county, London borough or US state from the boundary files.
 */
import { type GooglePlaces, type PlaceLookup, lookUpPlace } from "../src/logbook/google-places.ts";
import { areaContaining } from "../src/logbook/regions.ts";
import { type Boundaries, readBoundaries } from "./boundaries.ts";
import { type Database, executeSql, migrate, queryRows } from "./database.ts";
import { literal } from "./sql.ts";

/** Google allows 600 Place Details requests a minute; stay well under */
const LOOKUPS_PER_SECOND = 8;
const PARALLEL_LOOKUPS = 8;
/** Results are saved in batches, so an interrupted run keeps its progress */
const SAVE_EVERY = 100;

interface PendingPlace {
	id: string;
	needs_name: number;
}

interface LocatedPlace {
	id: string;
	latitude: number;
	longitude: number;
	country_code: string | null;
}

export async function enrichPlaces(database: Database, google: GooglePlaces): Promise<string[]> {
	await migrate(database);
	const pending = await queryRows<PendingPlace>(
		database,
		// Places without a name first: they matter most to the page
		"SELECT id, name IS NULL AS needs_name FROM places WHERE details_status IS NULL ORDER BY needs_name DESC, id",
	);
	const lookups = await lookUpPlaces(database, google, pending);
	const regions = await placeInRegions(database);
	return [...describeLookups(lookups, pending.length), regions];
}

async function lookUpPlaces(database: Database, google: GooglePlaces, pending: PendingPlace[]) {
	const outcomes = new Map<string, PlaceLookup>();
	let unsaved: string[] = [];
	let refusal: string | undefined;
	let nextStart = Date.now();
	const queue = [...pending];

	// One save at a time, in order
	let saving = Promise.resolve();
	const save = () => {
		const statements = unsaved;
		unsaved = [];
		saving = saving.then(() => (statements.length > 0 ? executeSql(database, statements.join(";\n")) : undefined));
		return saving;
	};

	async function worker() {
		for (let place = queue.shift(); place && !refusal; place = queue.shift()) {
			await waitForTurn();
			const lookup = await lookUpPlace(google, place.id, { withName: place.needs_name === 1 });
			outcomes.set(place.id, lookup);
			if (lookup.outcome === "refused") refusal = lookup.message;
			const update = updateFor(place.id, lookup);
			if (update) unsaved.push(update);
			if (unsaved.length >= SAVE_EVERY) await save();
		}
	}

	async function waitForTurn() {
		const start = Math.max(Date.now(), nextStart);
		nextStart = start + 1000 / LOOKUPS_PER_SECOND;
		await new Promise((resolve) => setTimeout(resolve, start - Date.now()));
	}

	try {
		await Promise.all(Array.from({ length: PARALLEL_LOOKUPS }, worker));
	} finally {
		await save();
	}
	return { outcomes, refusal };
}

function updateFor(id: string, lookup: PlaceLookup): string | undefined {
	const now = literal(new Date().toISOString());
	if (lookup.outcome === "not_found") {
		return `UPDATE places SET details_status = 'not_found', details_fetched_at = ${now} WHERE id = ${literal(id)}`;
	}
	if (lookup.outcome !== "found") return undefined;

	const { details } = lookup;
	return `UPDATE places SET
		details_status = 'found',
		details_fetched_at = ${now},
		name = coalesce(name, ${literal(details.name)}),
		google_types = ${literal(JSON.stringify(details.types))},
		city = ${literal(details.city)},
		region = ${literal(details.region)},
		country = ${literal(details.country)},
		country_code = ${literal(details.countryCode)}
		WHERE id = ${literal(id)}`;
}

function describeLookups({ outcomes, refusal }: Awaited<ReturnType<typeof lookUpPlaces>>, pending: number): string[] {
	const count = (outcome: PlaceLookup["outcome"]) =>
		[...outcomes.values()].filter((lookup) => lookup.outcome === outcome).length;
	const lines = [`Looked up ${places(count("found"))} on Google Places`];

	if (count("not_found") > 0) lines.push(`Google no longer knows ${places(count("not_found"))}`);
	if (count("failed") > 0) lines.push(`${places(count("failed"))} failed to look up and will be tried again next time`);
	if (refusal) {
		const remaining = pending - count("found") - count("not_found");
		lines.push(`Google refused more lookups (${refusal}): ${places(remaining)} still to look up. Run it again later to carry on.`);
	}
	return lines;
}

const places = (count: number) => `${count} ${count === 1 ? "place" : "places"}`;

/** Works out every place's UK county, London borough and US state */
async function placeInRegions(database: Database): Promise<string> {
	const boundaries = await readBoundaries();
	const located = await queryRows<LocatedPlace>(database, "SELECT id, latitude, longitude, country_code FROM places");
	const updates = located.map((place) => {
		const { ukCounty, londonBorough, usState } = regionsOf(place, boundaries);
		return `UPDATE places SET uk_county = ${literal(ukCounty)}, london_borough = ${literal(londonBorough)},
			us_state = ${literal(usState)} WHERE id = ${literal(place.id)}`;
	});
	if (updates.length > 0) await executeSql(database, updates.join(";\n"));
	return `Placed ${places(located.length)} in UK counties, London boroughs and US states`;
}

function regionsOf(place: LocatedPlace, { ukCounties, londonBoroughs, usStates }: Boundaries) {
	const inUk = place.country_code === "GB";
	const ukCounty = areaContaining(ukCounties.areas, place, { inCountry: inUk });
	// London's boroughs are also its unitary authorities, so a borough on the
	// coarser county map counts when the finer borough map just misses it
	const londonBorough =
		areaContaining(londonBoroughs.areas, place, { inCountry: false }) ??
		londonBoroughs.areas.find((borough) => borough.name === ukCounty)?.name;
	const usState = areaContaining(usStates.areas, place, { inCountry: place.country_code === "US" });
	return { ukCounty, londonBorough, usState };
}
