/**
 * `pnpm logbook update` imports exports, looks new places up and builds what
 * the logbook page shows: its statistics and map layers. Only named, public
 * places may reach the page.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import { GOOGLE_PLACES } from "./google-places.ts";
import { fixture, newDatabase, newFolder, startFakePlaces, update } from "./support.ts";

const EXPORTS = ["takeout", "timeline-july.json", "timeline-holidays.json", "timeline-asia.json"].map(fixture);

describe("building the logbook page's data", () => {
	let site: string;

	before(async () => {
		const places = await startFakePlaces(GOOGLE_PLACES);
		try {
			site = await newFolder();
			await update(await newDatabase(), places, EXPORTS, site);
		} finally {
			await places.close();
		}
	});

	const statistics = async () =>
		JSON.parse(await readFile(join(site, "src/data/logbook-statistics.json"), "utf8"));
	const layer = async (name: string) =>
		JSON.parse(await readFile(join(site, "public/travel/logbook", `logbook_${name}.geojson`), "utf8"));
	const namesIn = async (name: string) =>
		(await layer(name)).features.map((feature: GeoJSON.Feature) => feature.properties?.name).sort();

	test("counts the countries and continents visited, with Hong Kong as its own country", async () => {
		const { num_countries, num_continents, num_countries_per_continent } = await statistics();

		assert.equal(num_countries, 4);
		assert.equal(num_continents, 3);
		assert.deepEqual(num_countries_per_continent, { Asia: 2, Europe: 1, "North America": 1 });
	});

	test("counts a place Google no longer knows towards the country it's in", async () => {
		assert.ok((await namesIn("countries")).includes("Japan"));
	});

	test("counts the cities visited", async () => {
		assert.equal((await statistics()).num_cities, 4);
	});

	test("maps the named places, but never homes, workplaces or plain addresses", async () => {
		assert.deepEqual(await namesIn("unique_places"), [
			"Bellagio",
			"Brighton Palace Pier",
			"British Museum",
			"Great Court Cafe",
			"Heathrow Airport",
			"Victoria Peak",
		]);
	});

	test("doesn't map a named place that sits at a private address", async () => {
		assert.ok(!(await namesIn("unique_places")).includes("Flat Noodle Bar"));
	});

	test("names the furthest places in each direction", async () => {
		const { most_northern_place, most_southern_place, most_western_place, most_eastern_place } = await statistics();

		assert.deepEqual(
			{ most_northern_place, most_southern_place, most_western_place, most_eastern_place },
			{
				most_northern_place: "British Museum",
				most_southern_place: "Victoria Peak",
				most_western_place: "Bellagio",
				most_eastern_place: "Victoria Peak",
			},
		);
		assert.deepEqual(await namesIn("cardinal_places"), ["Bellagio", "British Museum", "Victoria Peak", "Victoria Peak"]);
	});

	test("maps and counts the UK counties, London boroughs and US states visited", async () => {
		const { num_uk_counties, num_london_boroughs, visited_city_of_london, num_usa_states } = await statistics();

		assert.deepEqual(await namesIn("uk_counties"), ["Brighton and Hove", "Camden", "Hillingdon", "Merton"]);
		assert.deepEqual(await namesIn("london_boroughs"), ["Camden", "Hillingdon", "Merton"]);
		assert.deepEqual(await namesIn("usa_states"), ["Nevada"]);
		assert.deepEqual(
			{ num_uk_counties, num_london_boroughs, visited_city_of_london, num_usa_states },
			{ num_uk_counties: 4, num_london_boroughs: 3, visited_city_of_london: false, num_usa_states: 1 },
		);
	});
});
