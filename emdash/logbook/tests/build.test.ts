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
import { kilometresBetween } from "../page-data/geography.ts";
import { fixture, newDatabase, newFolder, startFakePlaces, update } from "./support.ts";

const EXPORTS = [
	"takeout",
	"timeline-july.json",
	"timeline-holidays.json",
	"timeline-asia.json",
	"timeline-regular.json",
	"timeline-rail.json",
	"garmin",
	"manual-journeys.json",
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
	/** The places map: per zoom level, clusters of [latitude, longitude, places] */
	const placeGrid = async (): Promise<{ zooms: Record<string, [number, number, number][]> }> =>
		JSON.parse(await layerFile("logbook_places.json"));
	/** The names of the areas a map marks as visited */
	const visitedOn = async (map: string) =>
		[...(await layerFile(map)).matchAll(/<path class="visited" data-label="([^"]+)"/g)].map(([, name]) => name).sort();
	/** The names of the areas a map draws but doesn't mark as visited */
	const notVisitedOn = async (map: string) =>
		[...(await layerFile(map)).matchAll(/<path data-label="([^"]+)"/g)].map(([, name]) => name);

	describe("countries", () => {
		test("counts the countries and continents visited, with Hong Kong as its own country", async () => {
			const { totals, continents } = await statistics();

			assert.equal(totals.countries, 7);
			assert.equal(totals.continents, 3);
			assert.deepEqual(continents, [
				{ name: "Europe", countries: ["Finland", "Switzerland", "United Kingdom"] },
				{ name: "Asia", countries: ["Hong Kong", "Japan"] },
				{ name: "North America", countries: ["Canada", "United States of America"] },
			]);
		});

		test("lists the countries in the order they were first visited", async () => {
			const { countries } = await statistics();

			assert.deepEqual(
				countries.map(({ name, first_visit }: { name: string; first_visit: string }) => [name, first_visit]),
				[
					["United Kingdom", "2014-03"],
					// Only the watch was there: a walk in Helsinki on a day Google recorded nothing
					["Finland", "2014-06"],
					// Only in the journeys added by hand: a flight to Geneva
					["Switzerland", "2014-06"],
					["Canada", "2026-08"],
					["United States of America", "2026-10"],
					["Hong Kong", "2026-11"],
					["Japan", "2026-11"],
				],
			);
		});

		test("marks each visited country on the world map with the year of the first visit", async () => {
			const world = await layerFile("world.svg");

			assert.deepEqual(await visitedOn("world.svg"), [
				"Canada",
				"Finland",
				"Hong Kong",
				"Japan",
				"Switzerland",
				"United Kingdom",
				"United States of America",
			]);
			assert.match(world, /<path class="visited" data-label="United Kingdom" data-code="GB" data-first="2014"/);
			// Too small to see at world scale, so it also gets a dot
			assert.match(world, /<circle class="visited dot" data-label="Hong Kong" data-code="HK" data-first="2026"/);
		});

		test("names the countries not visited too, for the map's tooltip", async () => {
			const countries = await notVisitedOn("world.svg");

			assert.ok(countries.includes("France"));
			assert.ok(!countries.includes("United Kingdom"));
		});
	});

	describe("places", () => {
		test("counts every place and city visited", async () => {
			const { totals } = await statistics();

			assert.equal(totals.places, 15);
			assert.equal(totals.cities, 7);
		});

		test("maps only named places, never homes, plain addresses or anywhere too regular", async () => {
			// Bellagio, Brighton Palace Pier, British Museum, Great Court Cafe, Heathrow Airport, Victoria Peak
			// and three stations
			assert.equal((await statistics()).places.public, 9);
			for (const [zoom, cells] of Object.entries((await placeGrid()).zooms)) {
				assert.equal(
					cells.reduce((total, [, , places]) => total + places, 0),
					9,
					`zoom ${zoom}`,
				);
			}
		});

		test("gathers nearby places into clusters that sit where those places are", async () => {
			const { zooms } = await placeGrid();
			const museum = { latitude: 51.5194, longitude: -0.127 };

			// Zoomed out to the south of England, the British Museum, its café and Heathrow make one cluster
			// in London (Brighton's pier is far enough away for its own)
			const nearLondon = zooms[6].filter(([latitude, longitude]) => kilometresBetween(museum, { latitude, longitude }) < 30);
			assert.deepEqual(
				nearLondon.map(([, , places]) => places),
				[3],
			);
		});

		test("never shows exactly where a place is", async () => {
			const { zooms } = await placeGrid();
			const decimals = (degrees: number) => String(degrees).split(".")[1]?.length ?? 0;

			for (const [zoom, clusters] of Object.entries(zooms)) {
				for (const [latitude, longitude, places] of clusters) {
					// A cluster of one or two places would sit on them: it's rounded to about a kilometre
					if (places < 3) assert.ok(decimals(latitude) <= 2 && decimals(longitude) <= 2, `zoom ${zoom}`);
				}
			}
			assert.doesNotMatch(JSON.stringify(zooms), /British Museum/);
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
				{ kind: "transport", label: "Getting around", places: 3, types: [{ label: "Train stations", places: 3 }] },
				{ kind: "food", label: "Food", places: 1, types: [{ label: "Cafés", places: 1 }] },
				{ kind: "stays", label: "Places to stay", places: 1, types: [{ label: "Places to stay", places: 1 }] },
			]);
		});

		test("doesn't publish how often any place was visited", async () => {
			assert.equal((await statistics()).places.favourites, undefined);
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

			assert.equal(totals.kilometres, 14518);
			assert.deepEqual(
				journeys.modes.map(({ label, kilometres }: { label: string; kilometres: number }) => [label, kilometres]),
				[
					["Flying", 12107],
					["Train", 1641],
					["Car", 400],
					// A 20-minute "car" journey of 337 km is a glitch, not a flight
					["Not sure", 337],
					["Walking", 33],
				],
			);
			assert.equal(journeys.earth_laps, 0.4);
		});

		test("names the flights by the cities at each end, and draws them on the world map", async () => {
			const { totals, journeys } = await statistics();

			assert.equal(totals.flights, 3);
			assert.deepEqual(journeys.longest_flights, [
				{ date: "2026-10-31", from: "London", to: "Hong Kong", kilometres: 9631 },
				// Added by hand
				{ date: "2014-06-21", from: "London", to: "Geneva", kilometres: 754 },
				{ date: "2014-06-23", from: "Geneva", to: "London", kilometres: 754 },
			]);
			assert.match(await layerFile("world.svg"), /<path class="flight" data-label="London to Hong Kong, 2026" data-year="2026" d="M[^"]+"\/>/);
		});
	});

	describe("trains", () => {
		test("joins a train's legs into one journey", async () => {
			const { trains } = (await statistics()).journeys;

			// London's short hop, the Toronto to Winnipeg train (in three legs, the last of which Google
			// took for a car, ending at Winnipeg's station), a hop the next day, and the two added by hand
			assert.deepEqual(trains, { journeys: 5, kilometres: 2041 });
		});
	});

	describe("walking", () => {
		test("sums up each year of walking", async () => {
			assert.deepEqual((await statistics()).journeys.walking, [
				{ year: 2014, kilometres: 33, days: 5, longest: { date: "2014-06-15", kilometres: 12.5 } },
			]);
		});

		test("draws a calendar of each year, a square a day, marking the months with no record", async () => {
			const calendar = await layerFile("walking-2014.svg");
			const day = (label: string) => calendar.match(new RegExp(`<rect class="([a-z0-9-]+)" data-label="${label}"`))?.[1];

			assert.equal([...calendar.matchAll(/<rect /g)].length, 365);
			assert.equal(day("Sat 1 Mar: 1.2 km"), "walked-1");
			assert.equal(day("Sun 2 Mar: 5 km"), "walked-2");
			assert.equal(day("Mon 3 Mar: 0 km"), "walked-0");
			assert.equal(day("Tue 1 Apr: no record"), "no-record");
		});

		test("fills Google's gaps with the walks and hikes recorded on the watch", async () => {
			const calendar = await layerFile("walking-2014.svg");
			const day = (label: string) => calendar.match(new RegExp(`<rect class="([a-z0-9-]+)" data-label="${label}"`))?.[1];

			assert.equal(day("Sat 14 Jun: 8 km"), "walked-3");
			assert.equal(day("Sun 15 Jun: 12.5 km"), "walked-4");
			// The watch was on: a day without a walk is a day without a walk
			assert.equal(day("Mon 2 Jun: 0 km"), "walked-0");
		});

		test("prefers Google's walking on days it recorded, and leaves out walks too fast to be one", async () => {
			const calendar = await layerFile("walking-2014.svg");

			assert.match(calendar, /data-label="Sun 2 Mar: 5 km"/);
			assert.match(calendar, /data-label="Mon 16 Jun: 0 km"/);
		});
	});

	describe("years", () => {
		test("sums up each year", async () => {
			const [first] = (await statistics()).years;

			assert.deepEqual(first, {
				year: 2014,
				visits: 11,
				places: 4,
				new_places: 4,
				kilometres: 2681,
				flights: 2,
				trains: 2,
				countries: ["Finland", "Switzerland", "United Kingdom"],
				new_countries: ["United Kingdom", "Finland", "Switzerland"],
				months: [0, 0, 4, 0, 0, 7, 0, 0, 0, 0, 0, 0],
			});
		});

		test("estimates the places visited on days Google missed from the steps walked", async () => {
			const [first] = (await statistics()).years;

			// On Google's days, a visit for every 4,000 steps: so 2 + 4 + 1 in June
			// (the day with 600 steps, the watch was off)
			assert.equal(first.months[5], 7);
			// Nothing recorded by either: still no record
			assert.equal(first.months[3], 0);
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
		test("maps and lists the UK counties, London boroughs, US states, Hong Kong districts and Japanese prefectures visited", async () => {
			const { regions } = await statistics();

			assert.deepEqual(regions, {
				// Surrey only from a hike on the watch, on a day Google recorded nothing
				uk_counties: ["Brighton and Hove", "Camden", "Hillingdon", "Lambeth", "Merton", "Surrey"],
				london_boroughs: ["Camden", "Hillingdon", "Lambeth", "Merton"],
				city_of_london: false,
				us_states: ["Nevada"],
				// The Peak, and two places in Mong Kok
				hk_districts: ["Central and Western", "Yau Tsim Mong"],
				// A place in Kyoto Google no longer knows still counts by where it is
				japan_prefectures: ["Kyoto"],
			});
			assert.deepEqual(await visitedOn("uk-counties.svg"), regions.uk_counties);
			assert.deepEqual(await visitedOn("london-boroughs.svg"), regions.london_boroughs);
			assert.deepEqual(await visitedOn("us-states.svg"), regions.us_states);
			assert.deepEqual(await visitedOn("hk-districts.svg"), regions.hk_districts);
			assert.deepEqual(await visitedOn("japan-prefectures.svg"), regions.japan_prefectures);
		});

		test("names the areas not visited too, for the maps' tooltips", async () => {
			assert.ok((await notVisitedOn("uk-counties.svg")).includes("Kent"));
			assert.ok((await notVisitedOn("london-boroughs.svg")).includes("Hackney"));
			assert.ok((await notVisitedOn("us-states.svg")).includes("California"));
			assert.ok((await notVisitedOn("hk-districts.svg")).includes("Sha Tin"));
			assert.ok((await notVisitedOn("japan-prefectures.svg")).includes("Tokyo"));
		});

		test("draws every Japanese prefecture, Okinawa's islands in a framed inset", async () => {
			const japan = await layerFile("japan-prefectures.svg");

			const [areas, insets] = japan.split('<g class="insets">');

			assert.equal(areas.match(/<path/g)?.length, 47);
			assert.equal(insets?.match(/<path/g)?.length, 1);
		});
	});
});
