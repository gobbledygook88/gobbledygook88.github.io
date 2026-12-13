/**
 * `pnpm logbook import` reads Google location history exports, and the walks
 * in a Garmin Connect archive, into the logbook database. Each test imports
 * into its own local database.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fixture, importInto, newDatabase, query } from "./support.ts";

const takeout = fixture("takeout");
const julyExport = fixture("timeline-july.json");
const augustExport = fixture("timeline-august.json");
const garminArchive = fixture("garmin");
const manualJourneys = fixture("manual-journeys.json");

describe("importing the old Google Takeout", () => {
	test("records every visit, including visits inside another place", async () => {
		const database = await newDatabase();
		await importInto(database, takeout);

		assert.deepEqual(
			await query(database, "SELECT place_id, start_time, end_time, nested FROM visits ORDER BY start_time"),
			[
				{ place_id: "ChIJ_museum", start_time: "2014-03-01T10:00:00.000Z", end_time: "2014-03-01T12:00:00.000Z", nested: 0 },
				{ place_id: "ChIJ_cafe", start_time: "2014-03-01T10:30:00.000Z", end_time: "2014-03-01T11:00:00.000Z", nested: 1 },
				{ place_id: "ChIJ_home", start_time: "2014-03-01T12:40:00.000Z", end_time: "2014-03-02T08:00:00.000Z", nested: 0 },
				{ place_id: "ChIJ_heathrow", start_time: "2014-03-02T09:00:00.000Z", end_time: "2014-03-02T11:00:00.000Z", nested: 0 },
			],
		);
	});

	test("keeps each place's name, address and position", async () => {
		const database = await newDatabase();
		await importInto(database, takeout);

		assert.deepEqual(await query(
				database,
				"SELECT id, name, address, latitude, longitude, semantic_type FROM places WHERE id = 'ChIJ_museum'",
			), [
			{
				id: "ChIJ_museum",
				name: "British Museum",
				address: "Great Russell St, London WC1B 3DG, UK",
				latitude: 51.5194,
				longitude: -0.127,
				semantic_type: null,
			},
		]);
	});

	test("records how far each journey went and how", async () => {
		const database = await newDatabase();
		await importInto(database, takeout);

		assert.deepEqual(
			await query(database, "SELECT mode, distance_metres, start_latitude, end_longitude FROM journeys ORDER BY start_time"),
			[
				{ mode: "walking", distance_metres: 1200, start_latitude: 51.5194, end_longitude: -0.1874 },
				// Google left the mode out (as the Takeout often did before 2017), but its best guess was walking
				{ mode: "walking", distance_metres: 5000, start_latitude: 51.4212, end_longitude: -0.4543 },
				{ mode: "flight", distance_metres: 1000000, start_latitude: 51.47, end_longitude: -0.127 },
			],
		);
	});

	test("keeps the route a journey took, leaving out points recorded nowhere (0°, 0°)", async () => {
		const database = await newDatabase();
		await importInto(database, takeout);

		assert.deepEqual(await query(database, "SELECT path FROM journeys WHERE distance_metres = 1200"), [
			{ path: "[[51.5194,-0.127],[51.5,-0.15],[51.46,-0.17],[51.4212,-0.1874]]" },
		]);
	});

	test("says what it imported", async () => {
		const database = await newDatabase();
		const output = await importInto(database, takeout);

		assert.match(output, /4 visits, 3 journeys and 4 places from Google Takeout, 1 Mar 2014 to 2 Mar 2014/);
	});

	test("changes nothing when the same export is imported again", async () => {
		const database = await newDatabase();
		await importInto(database, takeout);
		await importInto(database, takeout);

		assert.deepEqual(await counts(database), { visits: 4, journeys: 3, places: 4 });
	});
});

describe("importing the phone's Timeline export", () => {
	test("records visits and journeys with the local time offset", async () => {
		const database = await newDatabase();
		await importInto(database, julyExport);

		assert.deepEqual(
			await query(database, "SELECT place_id, start_time, utc_offset_minutes FROM visits ORDER BY start_time"),
			[
				{ place_id: "ChIJ_museum", start_time: "2026-07-01T08:00:00.000Z", utc_offset_minutes: 60 },
				{ place_id: "ChIJ_newhome", start_time: "2026-07-01T11:00:00.000Z", utc_offset_minutes: 60 },
				{ place_id: "ChIJ_cafe", start_time: "2026-07-20T09:00:00.000Z", utc_offset_minutes: 60 },
			],
		);
		assert.deepEqual(await query(database, "SELECT mode, distance_metres FROM journeys"), [
			{ mode: "train", distance_metres: 15000 },
		]);
	});

	test("keeps the route a journey took, from the timeline's path", async () => {
		const database = await newDatabase();
		await importInto(database, julyExport);

		assert.deepEqual(await query(database, "SELECT path FROM journeys WHERE mode = 'train'"), [
			{ path: "[[51.5194,-0.127],[51.47,-0.15],[51.4212,-0.1874]]" },
		]);
	});

	test("marks the place Google thinks is home", async () => {
		const database = await newDatabase();
		await importInto(database, julyExport);

		assert.deepEqual(await query(database, "SELECT semantic_type FROM places WHERE id = 'ChIJ_newhome'"), [
			{ semantic_type: "home" },
		]);
	});

	test("keeps the names of places already known from the Takeout", async () => {
		const database = await newDatabase();
		await importInto(database, takeout);
		await importInto(database, julyExport);

		assert.deepEqual(await query(database, "SELECT name FROM places WHERE id = 'ChIJ_museum'"), [
			{ name: "British Museum" },
		]);
	});

	test("lets a newer export replace the period it shares with an older one", async () => {
		const database = await newDatabase();
		await importInto(database, julyExport);
		await importInto(database, augustExport);

		assert.deepEqual(await query(database, "SELECT place_id, start_time FROM visits ORDER BY start_time"), [
			// Only in July's export, before August's begins
			{ place_id: "ChIJ_museum", start_time: "2026-07-01T08:00:00.000Z" },
			{ place_id: "ChIJ_newhome", start_time: "2026-07-01T11:00:00.000Z" },
			// August's export moved this visit's start by five minutes
			{ place_id: "ChIJ_cafe", start_time: "2026-07-20T09:05:00.000Z" },
			{ place_id: "ChIJ_malmo", start_time: "2026-08-05T11:00:00.000Z" },
		]);
	});

	test("leaves the Takeout's history alone", async () => {
		const database = await newDatabase();
		await importInto(database, takeout);
		await importInto(database, julyExport);

		assert.deepEqual(await counts(database), { visits: 7, journeys: 4, places: 5 });
	});
});

test("refuses a file that isn't location history", async () => {
	const database = await newDatabase();

	await assert.rejects(importInto(database, fixture("not-location-history.json")), /isn't a location history export or a file of journeys added by hand/);
});


describe("importing a Garmin Connect archive", () => {
	test("records the walks and hikes as walking, with how far they went and their local time", async () => {
		const database = await newDatabase();
		await importInto(database, garminArchive);

		assert.deepEqual(
			await query(
				database,
				`SELECT source, mode, start_time, end_time, utc_offset_minutes, distance_metres,
					start_latitude, start_longitude, end_latitude, end_longitude
				FROM journeys WHERE start_time LIKE '2014-06-1%' ORDER BY start_time`,
			),
			[
				{
					source: "garmin",
					mode: "walking",
					start_time: "2014-06-14T09:00:00.000Z",
					end_time: "2014-06-14T11:00:00.000Z",
					utc_offset_minutes: 60,
					distance_metres: 8000,
					start_latitude: 51.42,
					start_longitude: -0.2,
					end_latitude: 51.43,
					end_longitude: -0.19,
				},
				{
					source: "garmin",
					mode: "walking",
					start_time: "2014-06-15T09:00:00.000Z",
					end_time: "2014-06-15T13:00:00.000Z",
					utc_offset_minutes: 60,
					distance_metres: 12500,
					start_latitude: 51.25,
					start_longitude: -0.32,
					end_latitude: 51.26,
					end_longitude: -0.33,
				},
				{
					source: "garmin",
					mode: "walking",
					start_time: "2014-06-16T17:00:00.000Z",
					end_time: "2014-06-16T18:00:00.000Z",
					utc_offset_minutes: 60,
					distance_metres: 13000,
					start_latitude: 51.515,
					start_longitude: -0.09,
					end_latitude: 51.42,
					end_longitude: -0.2,
				},
			],
		);
	});

	test("leaves out everything else the watch recorded, and walks that went nowhere", async () => {
		const database = await newDatabase();
		await importInto(database, garminArchive);

		assert.deepEqual(await query(database, "SELECT substr(start_time, 1, 10) AS date FROM journeys ORDER BY start_time"), [
			{ date: "2014-03-02" },
			{ date: "2014-06-14" },
			{ date: "2014-06-15" },
			{ date: "2014-06-16" },
			{ date: "2014-06-20" },
		]);
	});

	test("keeps the steps walked each day", async () => {
		const database = await newDatabase();
		await importInto(database, garminArchive);

		assert.deepEqual(await query(database, "SELECT date, steps FROM daily_steps ORDER BY date"), [
			{ date: "2014-03-01", steps: 12000 },
			{ date: "2014-03-02", steps: 4000 },
			{ date: "2014-06-14", steps: 8000 },
			{ date: "2014-06-15", steps: 16000 },
			{ date: "2014-06-16", steps: 600 },
			{ date: "2014-06-20", steps: 4000 },
		]);
	});

	test("keeps Google's history alongside it", async () => {
		const database = await newDatabase();
		await importInto(database, takeout);
		const before = await counts(database);
		await importInto(database, garminArchive);

		assert.deepEqual(await counts(database), { ...before, journeys: Number(before.journeys) + 5 });
	});
});

describe("importing journeys added by hand", () => {
	test("records each journey with its local time, and estimates how far it went", async () => {
		const database = await newDatabase();
		await importInto(database, manualJourneys);

		assert.deepEqual(
			await query(
				database,
				`SELECT source, mode, start_time, end_time, utc_offset_minutes, distance_metres, end_latitude, end_longitude
				FROM journeys WHERE start_time LIKE '2014-06-21%' ORDER BY start_time`,
			),
			[
				// A flight goes the shortest way
				{
					source: "manual",
					mode: "flight",
					start_time: "2014-06-21T07:00:00.000Z",
					end_time: "2014-06-21T08:45:00.000Z",
					utc_offset_minutes: 60,
					distance_metres: 753_721,
					end_latitude: 46.2381,
					end_longitude: 6.1089,
				},
				// How far it went, when given
				{
					source: "manual",
					mode: "train",
					start_time: "2014-06-21T11:00:00.000Z",
					end_time: "2014-06-21T12:05:00.000Z",
					utc_offset_minutes: 120,
					distance_metres: 88_000,
					end_latitude: 46.4352,
					end_longitude: 6.91,
				},
			],
		);
	});

	test("takes a train 1.2 times as far as the crow flies", async () => {
		const database = await newDatabase();
		await importInto(database, manualJourneys);

		const [{ distance_metres }] = await query(database, "SELECT distance_metres FROM journeys WHERE start_time LIKE '2014-06-14%'");
		// Waterloo to Guildford: 44 km as the crow flies
		assert.equal(Math.round(Number(distance_metres) / 1000), 53);
	});
});

async function counts(database: string) {
	const [row] = await query(
		database,
		"SELECT (SELECT count(*) FROM visits) AS visits, (SELECT count(*) FROM journeys) AS journeys, (SELECT count(*) FROM places) AS places",
	);
	return row;
}
