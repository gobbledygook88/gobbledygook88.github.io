/**
 * `pnpm logbook enrich` looks places up on Google Places (a fake one here)
 * and works out which UK county, London borough or US state each is in.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type FakePlaces, enrich, fixture, importInto, newDatabase, query, startFakePlaces } from "./support.ts";

const london = { city: "London", region: "England", country: "United Kingdom", countryCode: "GB" };

const GOOGLE_PLACES = {
	ChIJ_museum: { name: "The British Museum", types: ["museum", "tourist_attraction"], ...london },
	ChIJ_cafe: { name: "Great Court Restaurant", types: ["cafe", "restaurant"], ...london },
	ChIJ_newhome: { name: "2 Example Road", types: ["premise"], ...london },
	ChIJ_pier: { name: "Brighton Palace Pier", types: ["tourist_attraction"], city: "Brighton", region: "England", country: "United Kingdom", countryCode: "GB" },
	ChIJ_bellagio: { name: "Bellagio", types: ["lodging"], city: "Las Vegas", region: "Nevada", country: "United States", countryCode: "US" },
	ChIJ_malmo: { name: "Malmö Central Station", types: ["train_station"], city: "Malmö", region: "Skåne County", country: "Sweden", countryCode: "SE" },
} as const;

async function withFakePlaces(run: (places: FakePlaces) => Promise<void>, responses: Parameters<typeof startFakePlaces>[0] = GOOGLE_PLACES) {
	const places = await startFakePlaces(responses);
	try {
		await run(places);
	} finally {
		await places.close();
	}
}

describe("looking places up on Google", () => {
	test("names the places the phone only knows by ID, with their city and country", () =>
		withFakePlaces(async (places) => {
			const database = await newDatabase();
			await importInto(database, fixture("timeline-july.json"));
			await enrich(database, places);

			assert.deepEqual(
				await query(database, "SELECT name, city, region, country, country_code, google_types FROM places WHERE id = 'ChIJ_museum'"),
				[
					{
						name: "The British Museum",
						city: "London",
						region: "England",
						country: "United Kingdom",
						country_code: "GB",
						google_types: '["museum","tourist_attraction"]',
					},
				],
			);
		}));

	test("keeps the names the Takeout gave, and doesn't pay to ask for them", () =>
		withFakePlaces(async (places) => {
			const database = await newDatabase();
			await importInto(database, fixture("takeout"));
			await enrich(database, places);

			assert.deepEqual(await query(database, "SELECT name, city FROM places WHERE id = 'ChIJ_museum'"), [
				{ name: "British Museum", city: "London" },
			]);
			assert.ok(!places.requests.find(({ id }) => id === "ChIJ_museum")?.fields.includes("displayName"));
		}));

	test("looks each place up only once", () =>
		withFakePlaces(async (places) => {
			const database = await newDatabase();
			await importInto(database, fixture("timeline-july.json"));
			await enrich(database, places);
			await enrich(database, places);

			assert.deepEqual(places.requests.map(({ id }) => id).sort(), ["ChIJ_cafe", "ChIJ_museum", "ChIJ_newhome"]);
		}));

	test("remembers places Google no longer knows, without asking again", () =>
		withFakePlaces(
			async (places) => {
				const database = await newDatabase();
				await importInto(database, fixture("timeline-july.json"));
				const output = await enrich(database, places);
				await enrich(database, places);

				assert.match(output, /Google no longer knows 1 place/);
				assert.equal(places.requests.filter(({ id }) => id === "ChIJ_cafe").length, 1);
			},
			{ ...GOOGLE_PLACES, ChIJ_cafe: 404 },
		));

	test("stops when Google refuses more lookups, and carries on from there next time", async () => {
		const database = await newDatabase();
		await importInto(database, fixture("timeline-july.json"));

		await withFakePlaces(
			async (places) => {
				assert.match(await enrich(database, places), /Google refused more lookups.*Run it again later/s);
			},
			{ ...GOOGLE_PLACES, ChIJ_museum: 429, ChIJ_cafe: 429, ChIJ_newhome: 429 },
		);
		await withFakePlaces(async (places) => {
			await enrich(database, places);
		});

		assert.deepEqual(await query(database, "SELECT count(*) AS named FROM places WHERE name IS NOT NULL"), [{ named: 3 }]);
	});

	test("needs a Google Maps API key", async () => {
		const database = await newDatabase();
		await importInto(database, fixture("timeline-july.json"));

		await assert.rejects(enrich(database, { origin: "http://localhost:9", key: "" }), /GOOGLE_MAPS_API_KEY/);
	});
});

describe("placing places in regions", () => {
	test("finds the UK county and London borough", () =>
		withFakePlaces(async (places) => {
			const database = await newDatabase();
			await importInto(database, fixture("timeline-july.json"));
			await enrich(database, places);

			assert.deepEqual(await query(database, "SELECT uk_county, london_borough, us_state FROM places WHERE id = 'ChIJ_museum'"), [
				{ uk_county: "Camden", london_borough: "Camden", us_state: null },
			]);
		}));

	test("puts a place just off the coast in the nearest county of its country", () =>
		withFakePlaces(async (places) => {
			const database = await newDatabase();
			await importInto(database, fixture("timeline-holidays.json"));
			await enrich(database, places);

			assert.deepEqual(await query(database, "SELECT id, uk_county, us_state FROM places ORDER BY id"), [
				{ id: "ChIJ_bellagio", uk_county: null, us_state: "Nevada" },
				{ id: "ChIJ_pier", uk_county: "Brighton and Hove", us_state: null },
			]);
		}));

	test("leaves places abroad out of UK counties", () =>
		withFakePlaces(async (places) => {
			const database = await newDatabase();
			await importInto(database, fixture("timeline-august.json"));
			await enrich(database, places);

			assert.deepEqual(await query(database, "SELECT uk_county FROM places WHERE id = 'ChIJ_malmo'"), [{ uk_county: null }]);
		}));
});
