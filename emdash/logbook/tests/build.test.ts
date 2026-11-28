/**
 * `pnpm logbook update` imports exports, looks new places up and builds what
 * the logbook pages show: their statistics, SVG maps and place layers. Only
 * named, public places may reach the pages.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import { GOOGLE_PLACES } from "./google-places.ts";
import { fixture, newDatabase, newFolder, startFakePlaces, update } from "./support.ts";

const EXPORTS = [
	"takeout",
	"timeline-july.json",
	"timeline-holidays.json",
	"timeline-asia.json",
	"timeline-regular.json",
].map(fixture);

describe("building the logbook pages' data", () => {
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

	const statistics = async () => JSON.parse(await readFile(join(site, "src/data/logbook-statistics.json"), "utf8"));
	const layerFile = (name: string) => readFile(join(site, "public/travel/logbook", name), "utf8");
	const mappedPlaces = async () =>
		JSON.parse(await layerFile("logbook_unique_places.geojson"))
			.features.map((feature: GeoJSON.Feature) => feature.properties?.name)
			.sort();
	/** The names of the areas a map marks as visited */
	const visitedOn = async (map: string) =>
		[...(await layerFile(map)).matchAll(/<path class="visited"[^>]*><title>([^<]+)<\/title>/g)]
			.map(([, name]) => name)
			.sort();

	describe("countries", () => {
		test("counts the countries and continents visited, with Hong Kong as its own country", async () => {
			const { totals, continents } = await statistics();

			assert.equal(totals.countries, 4);
			assert.equal(totals.continents, 3);
			assert.deepEqual(continents, [
				{ name: "Asia", countries: ["Hong Kong", "Japan"] },
				{ name: "Europe", countries: ["United Kingdom"] },
				{ name: "North America", countries: ["United States of America"] },
			]);
		});

		test("lists the countries in the order they were first visited", async () => {
			const { countries } = await statistics();

			assert.deepEqual(
				countries.map(({ name, first_visit }: { name: string; first_visit: string }) => [name, first_visit]),
				[
					["United Kingdom", "2014-03"],
					["United States of America", "2026-10"],
					["Hong Kong", "2026-11"],
					["Japan", "2026-11"],
				],
			);
		});

		test("marks each visited country on the world map with the year of the first visit", async () => {
			const world = await layerFile("world.svg");

			assert.deepEqual(await visitedOn("world.svg"), ["Hong Kong", "Japan", "United Kingdom", "United States of America"]);
			assert.match(world, /<path class="visited" data-code="GB" data-first="2014"/);
			// Too small to see at world scale, so it also gets a dot
			assert.match(world, /<circle class="visited dot" data-code="HK" data-first="2026"/);
		});
	});

	describe("places", () => {
		test("counts every place and city visited", async () => {
			const { totals } = await statistics();

			assert.equal(totals.places, 12);
			assert.equal(totals.cities, 4);
		});

		test("maps the named places, but never homes, plain addresses or anywhere too regular", async () => {
			assert.deepEqual(await mappedPlaces(), [
				"Bellagio",
				"Brighton Palace Pier",
				"British Museum",
				"Great Court Cafe",
				"Heathrow Airport",
				"Victoria Peak",
			]);
		});

		test("doesn't map a named place that sits at a private address", async () => {
			assert.ok(!(await mappedPlaces()).includes("Flat Noodle Bar"));
		});

		test("groups the places by kind", async () => {
			assert.deepEqual((await statistics()).places.kinds, [
				{
					kind: "culture",
					label: "Culture and sights",
					places: 3,
					types: [
						{ label: "Sights", places: 2 },
						{ label: "Museums", places: 1 },
					],
				},
				{ kind: "food", label: "Food", places: 1, types: [{ label: "Cafés", places: 1 }] },
				{ kind: "stays", label: "Places to stay", places: 1, types: [{ label: "Places to stay", places: 1 }] },
			]);
		});

		test("names the favourite places, most visited first", async () => {
			const { favourites } = (await statistics()).places;

			assert.deepEqual(favourites.slice(0, 2), [
				{ name: "British Museum", where: "London, United Kingdom", visits: 2 },
				{ name: "Great Court Cafe", where: "London, United Kingdom", visits: 2 },
			]);
		});

		test("names the furthest places in each direction", async () => {
			const { furthest } = (await statistics()).places;

			assert.deepEqual(
				Object.fromEntries(Object.entries(furthest).map(([direction, place]) => [direction, (place as { name: string }).name])),
				{ north: "British Museum", south: "Victoria Peak", west: "Bellagio", east: "Victoria Peak" },
			);
		});
	});

	describe("journeys", () => {
		test("adds up the distance travelled each way", async () => {
			const { totals, journeys } = await statistics();

			assert.equal(totals.kilometres, 10621);
			assert.deepEqual(
				journeys.modes.map(({ label, kilometres }: { label: string; kilometres: number }) => [label, kilometres]),
				[
					["Flying", 10600],
					["Train", 15],
					["Not sure", 5],
					["Walking", 1],
				],
			);
			assert.equal(journeys.earth_laps, 0.3);
		});

		test("names the flights by the cities at each end, and draws them on the world map", async () => {
			const { totals, journeys } = await statistics();

			assert.equal(totals.flights, 1);
			assert.deepEqual(journeys.longest_flights, [{ date: "2026-10-31", from: "London", to: "Hong Kong", kilometres: 9631 }]);
			assert.match(await layerFile("world.svg"), /<path class="flight" data-year="2026" d="M[^"]+"><title>London to Hong Kong, 2026<\/title>/);
		});
	});

	describe("years", () => {
		test("sums up each year", async () => {
			const [first] = (await statistics()).years;

			assert.deepEqual(first, {
				year: 2014,
				visits: 4,
				places: 4,
				new_places: 4,
				kilometres: 1006,
				flights: 0,
				countries: ["United Kingdom"],
				new_countries: ["United Kingdom"],
				months: [0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0],
			});
		});

		test("marks the months with nothing recorded", async () => {
			assert.deepEqual((await statistics()).coverage, {
				from: "2014-03",
				to: "2027-01",
				gaps: [{ from: "2014-04", to: "2026-06" }],
			});
		});
	});

	describe("regions", () => {
		test("maps and lists the UK counties, London boroughs and US states visited", async () => {
			const { regions } = await statistics();

			assert.deepEqual(regions, {
				uk_counties: ["Brighton and Hove", "Camden", "Hillingdon", "Merton"],
				london_boroughs: ["Camden", "Hillingdon", "Merton"],
				city_of_london: false,
				us_states: ["Nevada"],
			});
			assert.deepEqual(await visitedOn("uk-counties.svg"), regions.uk_counties);
			assert.deepEqual(await visitedOn("london-boroughs.svg"), regions.london_boroughs);
			assert.deepEqual(await visitedOn("us-states.svg"), regions.us_states);
		});
	});
});
