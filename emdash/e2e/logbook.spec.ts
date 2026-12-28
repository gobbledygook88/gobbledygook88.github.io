import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { GREAT_RAIL_JOURNEYS } from "../src/data/great-rail-journeys";
import { stubExternalAssets } from "./support/network";

// The logbook shows real data: regenerate it with `pnpm logbook update`
const stats = JSON.parse(readFileSync(new URL("../src/data/logbook-statistics.json", import.meta.url), "utf8"));
const format = (value: number) => value.toLocaleString("en-GB");
const lastYear = Number(stats.coverage.to.slice(0, 4));

const CHAPTERS = [
	{ path: "/travel/logbook/", heading: "Where I've been", nav: "Overview" },
	{ path: "/travel/logbook/journeys/", heading: "Journeys", nav: "Journeys" },
	{ path: "/travel/logbook/places/", heading: "Places", nav: "Places" },
	{ path: "/travel/logbook/years/", heading: "Year by year", nav: "Year by year" },
	{ path: "/travel/logbook/regions/", heading: "Region by region", nav: "Region by region" },
	{ path: "/travel/logbook/metro/", heading: "Metro maps", nav: "Metro maps" },
];

/**
 * Where on screen to point at a part of the loaded metro map (a station, or a
 * ridden segment) so that it, and nothing drawn over it, is under the pointer
 */
const pointAt = (page: Page, selector: string) =>
	page.getByRole("figure", { name: "Transport map of London" }).locator("svg").evaluate((svg, selector) => {
		for (const target of svg.querySelectorAll<SVGGraphicsElement>(selector)) {
			const shape = target.querySelector<SVGGeometryElement>(".hit") ?? target.querySelector<SVGGeometryElement>("path, circle");
			if (!shape) continue;
			const length = shape.getTotalLength();
			for (const fraction of [0.5, 0.3, 0.7, 0.2, 0.8, 0.4, 0.6, 0.1, 0.9]) {
				const point = shape.getPointAtLength(length * fraction).matrixTransform(shape.getScreenCTM()!);
				if (document.elementFromPoint(point.x, point.y)?.closest(selector) === target) {
					return { x: point.x, y: point.y, name: target.dataset.name, line: target.dataset.line, stations: target.dataset.stations };
				}
			}
		}
		throw new Error(`Nothing to point at for ${selector}`);
	}, selector);

/** The biggest of the elements on screen, e.g. the largest area on a map */
const largest = async (elements: Locator) => {
	const sizes = await elements.evaluateAll((all) =>
		all.map((element) => {
			const { width, height } = element.getBoundingClientRect();
			return width * height;
		}),
	);
	return elements.nth(sizes.indexOf(Math.max(...sizes)));
};

/** Points at the element as a reader would: the mouse over it, or a tap on a phone */
async function pointAtElement(page: Page, element: Locator, isMobile: boolean) {
	await element.scrollIntoViewIfNeeded();
	const point = await element.evaluate((target) => {
		const { left, top, width, height } = target.getBoundingClientRect();
		for (let row = 1; row < 10; row++) {
			for (let column = 1; column < 10; column++) {
				const [x, y] = [left + (width * column) / 10, top + (height * row) / 10];
				if (document.elementFromPoint(x, y) === target) return { x, y };
			}
		}
		throw new Error("Nothing of it to point at");
	});
	if (isMobile) await page.touchscreen.tap(point.x, point.y);
	else await page.mouse.move(point.x, point.y);
}

/** The names of the areas a loaded SVG map marks as visited, once each */
const visitedOn = (page: Page, map: string) =>
	page
		.getByRole("figure", { name: map })
		.locator(".visited")
		.evaluateAll(
			(areas) =>
				// A tiny area also has a dot drawn over it: count each area once, by its name
				new Set(areas.map((area) => area.getAttribute("data-label")).filter(Boolean))
					.size,
		);

test.describe("Logbook", () => {
	test.beforeEach(async ({ page }) => {
		await stubExternalAssets(page);
	});

	test.describe("overview", () => {
		test("is linked from the travel page", async ({ page }) => {
			await page.goto("/travel/");
			await page.getByRole("link", { name: "Logbook" }).click();

			await expect(page).toHaveURL("/travel/logbook/");
			await expect(page).toHaveTitle("Logbook — Biscuit Crumbs");
			await expect(page.getByRole("heading", { level: 1, name: "Where I've been" })).toBeVisible();
		});

		test("counts the countries, continents, cities, places and distance", async ({ page }) => {
			await page.goto("/travel/logbook/");

			const numbers = page.getByLabel("In numbers");
			await expect(numbers.getByRole("term")).toHaveText(["Countries", "Continents", "Cities", "Places", "Travelled"]);
			await expect(numbers.getByRole("definition")).toHaveText([
				format(stats.totals.countries),
				format(stats.totals.continents),
				format(stats.totals.cities),
				format(stats.totals.places),
				`${format(stats.totals.kilometres)}km`,
			]);
		});

		test("colours in every country visited on the world map", async ({ page }) => {
			await page.goto("/travel/logbook/");

			const map = page.getByRole("figure", { name: "Map of countries visited" });
			await map.scrollIntoViewIfNeeded();
			await expect(map.locator("svg")).toBeVisible();
			expect(await visitedOn(page, "Map of countries visited")).toBe(stats.totals.countries);
		});

		test.describe("for readers who prefer less motion", () => {
			test.use({ reducedMotion: "reduce" });

			test("shows the countries visited by any year chosen", async ({ page }) => {
				const year = Number(stats.countries[1].first_visit.slice(0, 4));
				const byThen = stats.countries.filter(({ first_visit }: { first_visit: string }) => Number(first_visit.slice(0, 4)) <= year);
				await page.goto("/travel/logbook/");

				const slider = page.getByRole("slider", { name: "Year" });
				await slider.scrollIntoViewIfNeeded();
				await expect(page.getByRole("status")).toHaveText(`By ${lastYear}: ${stats.totals.countries} countries`);
				await slider.fill(String(year));

				await expect(page.getByRole("status")).toHaveText(`By ${year}: ${byThen.length} ${byThen.length === 1 ? "country" : "countries"}`);
				const shown = await page
					.locator(".visited[data-code]:not(.later)")
					.evaluateAll((areas) => new Set(areas.map((area) => area.getAttribute("data-code"))).size);
				expect(shown).toBe(byThen.length);
			});
		});

		test("plays through the years from the first", async ({ page }) => {
			await page.goto("/travel/logbook/");
			await page.getByRole("slider", { name: "Year" }).scrollIntoViewIfNeeded();
			await page.getByRole("button", { name: "Pause" }).or(page.getByRole("button", { name: "Play" })).first().waitFor();

			// It plays once by itself when first seen; it ends on the latest year
			await expect(page.getByRole("status")).toHaveText(`By ${lastYear}: ${stats.totals.countries} countries`, {
				timeout: 20_000,
			});
			await page.getByRole("button", { name: "Play" }).click();
			await expect(page.getByRole("status")).toHaveText(new RegExp(`^By ${stats.coverage.from.slice(0, 4)}:`));
		});

		test("shows how many countries I've visited on each continent", async ({ page }) => {
			await page.goto("/travel/logbook/");

			const europe = stats.continents.find(({ name }: { name: string }) => name === "Europe");
			await expect(page.getByLabel("Countries visited on each continent").getByRole("listitem").filter({ hasText: "Europe" })).toContainText(
				`${europe.countries.length} of 44`,
			);
		});

		test("says where the data comes from", async ({ page }) => {
			await page.goto("/travel/logbook/");

			const month = (yearMonth: string) =>
				new Date(`${yearMonth}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
			await expect(
				page.getByText(`Data collected via Google Timeline from ${month(stats.coverage.from)} to ${month(stats.coverage.to)}`),
			).toBeVisible();
		});

		test("lists the countries in the order I first visited them", async ({ page }) => {
			await page.goto("/travel/logbook/");

			const firstVisits = page.getByRole("list", { name: "Countries in the order I first visited them" });
			await expect(firstVisits.getByRole("listitem").first()).toContainText(stats.countries[0].name);
		});
	});

	test("leads from one chapter to the next, and back to the start", async ({ page }) => {
		await page.goto(CHAPTERS[0].path);

		for (const chapter of [...CHAPTERS.slice(1), CHAPTERS[0]]) {
			await page.getByRole("navigation", { name: "Next chapter" }).getByRole("link").click();
			await expect(page).toHaveURL(chapter.path);
			await expect(page.getByRole("heading", { level: 1, name: chapter.heading })).toBeVisible();
		}
	});

	test("has every chapter a tap away, with the current one marked", async ({ page }) => {
		await page.goto("/travel/logbook/");

		const chapters = page.getByRole("navigation", { name: "Logbook chapters" });
		await chapters.getByRole("link", { name: "Year by year" }).click();

		await expect(page).toHaveURL("/travel/logbook/years/");
		await expect(page).toHaveTitle("Year by year: Logbook — Biscuit Crumbs");
		await expect(chapters.getByRole("link", { name: "Year by year" })).toHaveAttribute("aria-current", "page");
	});

	test.describe("journeys", () => {
		test("adds up the distance travelled, and how", async ({ page }) => {
			await page.goto("/travel/logbook/journeys/");

			await expect(page.getByLabel("Journeys in numbers").getByRole("definition").first()).toHaveText(
				`${format(stats.totals.kilometres)}km`,
			);
			const modes = page.getByRole("list", { name: "Distance by way of travelling" }).getByRole("listitem");
			await expect(modes.first()).toContainText(stats.journeys.modes[0].label);
			await expect(modes.first()).toContainText(`${format(stats.journeys.modes[0].kilometres)} km`);
		});

		test("draws every flight on the world map", async ({ page }) => {
			await page.goto("/travel/logbook/journeys/");

			const map = page.getByRole("figure", { name: "Map of flights" });
			await map.scrollIntoViewIfNeeded();
			await expect(map.locator(".flight")).toHaveCount(stats.totals.flights);
		});

		test("tells each great rail journey stop by stop", async ({ page }) => {
			await page.goto("/travel/logbook/journeys/");

			const { trains } = stats.journeys;
			await expect(page.getByText(`${format(trains.journeys)} train journeys, ${format(trains.kilometres)} km`)).toBeVisible();
			const journeys = page.getByRole("list", { name: "Great rail journeys" }).getByRole("article");
			await expect(journeys).toHaveCount(GREAT_RAIL_JOURNEYS.length);

			for (const { stops } of GREAT_RAIL_JOURNEYS) {
				const [from, to] = [stops[0].name, stops[stops.length - 1].name];
				const journey = page.getByRole("article", { name: `${from} to ${to}` });
				await expect(journey).toContainText(`${format(stops[stops.length - 1].kilometres)} km`);
				const stations = journey.getByRole("list", { name: `Stops from ${from}` }).getByRole("listitem");
				await expect(stations).toHaveText(stops.map(({ name, kilometres }) => new RegExp(`^${name}\\s*${format(kilometres)} km$`)));
			}
		});

		test("lays each great rail journey's stops along a line, their names alternating sides when they don't fit on one", async ({
			page,
		}) => {
			await page.goto("/travel/logbook/journeys/");

			for (const { stops } of GREAT_RAIL_JOURNEYS) {
				const journey = page.getByRole("article", { name: `${stops[0].name} to ${stops[stops.length - 1].name}` });
				await journey.scrollIntoViewIfNeeded();
				const names = journey.getByRole("list", { name: `Stops from ${stops[0].name}` }).getByRole("listitem");
				await expect(names).toHaveCount(stops.length);

				const article = await journey.boundingBox();
				const boxes = await names.evaluateAll((items) =>
					items.map((item) => {
						const { left, right, top, bottom } = (item.querySelector(".stop-label") ?? item).getBoundingClientRect();
						return { left, right, top, bottom };
					}),
				);
				// Along the line from left to right, in order
				const dots = await names.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().left));
				for (const [index, dot] of dots.slice(1).entries()) expect(dot).toBeGreaterThan(dots[index]);
				const dotTops = await names.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
				const above = boxes.map((box, index) => box.bottom <= dotTops[index]);
				if (above.some(Boolean)) {
					for (const [index, side] of above.slice(1).entries()) expect(side).not.toBe(above[index]);
				}
				for (const [index, box] of boxes.entries()) {
					expect(box.left).toBeGreaterThanOrEqual((article?.x ?? 0) - 1);
					expect(box.right).toBeLessThanOrEqual((article?.x ?? 0) + (article?.width ?? 0) + 1);
					for (const other of boxes.slice(index + 1)) {
						const overlaps =
							box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom;
						expect(overlaps, `${stops[index].name} overlaps another stop's name`).toBe(false);
					}
				}
			}
		});

		test("leaves the great rail journeys without maps or a row of figures each", async ({ page }) => {
			await page.goto("/travel/logbook/journeys/");

			await expect(page.getByRole("figure", { name: /^Map of the train/ })).toHaveCount(0);
			await expect(
				page.getByRole("list", { name: "Great rail journeys" }).getByRole("term").filter({ hasText: "Distance" }),
			).toHaveCount(0);
		});

		test("shows a calendar of walking for every year, newest first", async ({ page }) => {
			await page.goto("/travel/logbook/journeys/");

			const years = page.getByRole("list", { name: "A year of walking" }).getByRole("listitem");
			await expect(years).toHaveCount(stats.journeys.walking.length);
			await expect(years.first().getByRole("heading")).toHaveText(String(stats.journeys.walking.at(-1).year));

			const calendar = years.first().getByRole("figure");
			await calendar.scrollIntoViewIfNeeded();
			await expect(calendar.locator("rect").first()).toBeAttached();
		});

		test("gives a day's distance walked when it's pointed at", async ({ page, isMobile }) => {
			const { year, longest } = stats.journeys.walking.at(-1);
			await page.goto("/travel/logbook/journeys/");

			const calendar = page.getByRole("figure", { name: `Distance walked each day of ${year}` });
			await calendar.scrollIntoViewIfNeeded();
			const day = new Date(`${longest.date}T00:00:00Z`).toLocaleDateString("en-GB", {
				weekday: "short",
				day: "numeric",
				month: "short",
				timeZone: "UTC",
			});
			await pointAtElement(page, calendar.locator(`rect[data-label^="${day}:"]`), isMobile);

			await expect(page.getByRole("tooltip")).toHaveText(`${day}: ${longest.kilometres} km`);
		});

		test("names the longest flights", async ({ page }) => {
			await page.goto("/travel/logbook/journeys/");

			const [longest] = stats.journeys.longest_flights;
			await expect(page.getByRole("list", { name: "The longest flights" }).getByRole("listitem").first()).toContainText(
				`${longest.from} → ${longest.to}`,
			);
		});
	});

	test.describe("places", () => {
		test("counts the places in clusters, and zooms into one when it's selected", async ({ page }) => {
			const layers: string[] = [];
			page.on("request", (request) => {
				if (request.url().includes("/travel/logbook/logbook_")) layers.push(new URL(request.url()).pathname);
			});
			await page.goto("/travel/logbook/places/");

			const map = page.getByRole("region", { name: "Map of places visited" });
			await map.scrollIntoViewIfNeeded();
			const clusters = map.locator(".logbook-cluster");
			await expect(clusters.first()).toBeVisible();
			expect(layers).toContain("/travel/logbook/logbook_places.json");

			const before = await clusters.count();
			await clusters.first().click();
			await expect.poll(() => clusters.count()).not.toBe(before);
		});

		test("groups the places by kind, without saying where I go most", async ({ page }) => {
			await page.goto("/travel/logbook/places/");

			await expect(page.getByRole("list", { name: "Places by kind" }).getByRole("listitem").first()).toContainText(
				stats.places.kinds[0].label,
			);
			await expect(page.getByRole("heading", { name: "Favourites" })).toHaveCount(0);
		});

		test("names the furthest places in each direction", async ({ page }) => {
			await page.goto("/travel/logbook/places/");

			for (const direction of ["North", "East", "South", "West"]) {
				const place = stats.places.furthest[direction.toLowerCase()];
				await expect(page.getByRole("term").filter({ hasText: direction })).toBeVisible();
				await expect(page.getByRole("definition").filter({ hasText: place.name })).toBeVisible();
			}
		});

		test("shows a place's name when its marker is selected", async ({ page }) => {
			await page.goto("/travel/logbook/places/");

			const map = page.getByRole("region", { name: "Map of the furthest places" });
			await map.scrollIntoViewIfNeeded();
			// The northern place stands alone at world zoom; the southern and eastern are both in New Zealand
			await map.getByRole("button", { name: stats.places.furthest.north.name }).click();

			await expect(map.locator(".leaflet-popup-content")).toHaveText(stats.places.furthest.north.name);
		});
	});

	test.describe("year by year", () => {
		test("has a row for every year, newest first, with its months", async ({ page }) => {
			await page.goto("/travel/logbook/years/");

			const years = page.getByRole("article");
			await expect(years).toHaveCount(stats.years.length);
			await expect(years.first().getByRole("heading")).toHaveText(String(lastYear));
			await expect(years.first().getByRole("list", { name: `Visits each month of ${lastYear}` }).getByRole("listitem")).toHaveCount(12);
		});

		test("counts each year's flights and trains", async ({ page }) => {
			const latest = stats.years.at(-1);
			await page.goto("/travel/logbook/years/");

			const year = page.getByRole("article").first();
			await expect(year.getByRole("term")).toContainText(["Flights", "Trains"]);
			await expect(year.getByRole("definition").last()).toHaveText(format(latest.trains));
		});

		test("marks the months with no record", async ({ page }) => {
			const [gap] = stats.coverage.gaps;
			await page.goto("/travel/logbook/years/");

			const year = page.getByRole("article").filter({ has: page.getByRole("heading", { name: gap.from.slice(0, 4) }) });
			const month = new Date(`${gap.from}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
			await expect(year.getByText(`${month}: no record`)).toBeAttached();
		});

		test("gives a month's visits when it's pointed at", async ({ page, isMobile }) => {
			const latest = stats.years.at(-1);
			await page.goto("/travel/logbook/years/");

			const months = page.getByRole("list", { name: `Visits each month of ${latest.year}` }).getByRole("listitem");
			await pointAtElement(page, months.first(), isMobile);

			await expect(page.getByRole("tooltip")).toHaveText(`Jan: ${latest.months[0]} visits`);
		});
	});

	test.describe("region by region", () => {
		test("counts and maps the UK counties, London boroughs, US states, Hong Kong districts and Japanese prefectures", async ({ page }) => {
			await page.goto("/travel/logbook/regions/");

			await expect(
				page.getByText(`I have visited ${stats.regions.uk_counties.length} out of 218 counties and unitary authorities.`),
			).toBeVisible();
			await expect(
				page.getByText(
					`I have visited ${stats.regions.london_boroughs.length} out of 32 London boroughs${stats.regions.city_of_london ? ", and the City of London" : ""}.`,
				),
			).toBeVisible();
			await expect(page.getByText(`I have visited ${stats.regions.us_states.length} out of 50 states.`)).toBeVisible();
			await expect(page.getByText(`I have visited ${stats.regions.hk_districts.length} out of 18 districts.`)).toBeVisible();
			await expect(page.getByText(`I have visited ${stats.regions.japan_prefectures.length} out of 47 prefectures.`)).toBeVisible();
			await expect(page.getByText("Which ones")).toHaveCount(0);

			for (const [map, visited] of [
				["Map of UK counties visited", stats.regions.uk_counties.length],
				["Map of US states visited", stats.regions.us_states.length],
				["Map of Hong Kong districts visited", stats.regions.hk_districts.length],
				["Map of Japanese prefectures visited", stats.regions.japan_prefectures.length],
			] as const) {
				await page.getByRole("figure", { name: map }).scrollIntoViewIfNeeded();
				await expect(page.getByRole("figure", { name: map }).locator("svg")).toBeVisible();
				expect(await visitedOn(page, map)).toBe(visited);
			}
		});

		test("names any area pointed at, even one not visited", async ({ page, isMobile }) => {
			await page.goto("/travel/logbook/regions/");

			const map = page.getByRole("figure", { name: "Map of US states visited" });
			await map.scrollIntoViewIfNeeded();
			await expect(map.locator("svg")).toBeVisible();
			const state = await largest(map.locator("path:not(.visited)"));
			const name = await state.getAttribute("data-label");
			expect(stats.regions.us_states).not.toContain(name);

			await pointAtElement(page, state, isMobile);
			await expect(page.getByRole("tooltip")).toHaveText(name!);

			await pointAtElement(page, page.getByRole("heading", { level: 1 }), isMobile);
			await expect(page.getByRole("tooltip")).toBeHidden();
		});

		test("downloads each map only when the reader scrolls to it", async ({ page, isMobile }) => {
			test.skip(isMobile, "On a phone the maps are short enough that both are near the top");
			const maps: string[] = [];
			page.on("request", (request) => {
				if (request.url().endsWith(".svg")) maps.push(new URL(request.url()).pathname);
			});

			await page.goto("/travel/logbook/regions/");
			await expect.poll(() => maps).toContain("/travel/logbook/uk-counties.svg");
			expect(maps).not.toContain("/travel/logbook/us-states.svg");

			await page.getByRole("figure", { name: "Map of US states visited" }).scrollIntoViewIfNeeded();
			await expect.poll(() => maps).toContain("/travel/logbook/us-states.svg");
		});
	});

	test.describe("metro maps", () => {
		const london = (page: Page) => page.getByRole("figure", { name: "Transport map of London" });

		test("shows a transport map of each city, one under another", async ({ page }) => {
			await page.goto("/travel/logbook/metro/");

			await expect(page.getByRole("heading", { level: 2 })).toHaveText(["London", "Hong Kong", "Hong Kong Light Rail"]);
			for (const city of ["London", "Hong Kong", "Hong Kong Light Rail"]) {
				const map = page.getByRole("figure", { name: `Transport map of ${city}`, exact: true });
				await map.scrollIntoViewIfNeeded();
				await expect(map.locator("svg")).toBeVisible();
			}
		});

		test("downloads each map only when the reader scrolls to it", async ({ page, isMobile }) => {
			test.skip(isMobile, "On a phone the maps are short enough that they are all near the top");
			const maps: string[] = [];
			page.on("request", (request) => {
				if (request.url().includes("/metro-")) maps.push(new URL(request.url()).pathname);
			});

			// A short window, so Hong Kong's map starts well below it
			await page.setViewportSize({ width: 1280, height: 480 });
			await page.goto("/travel/logbook/metro/");
			await expect.poll(() => maps).toContain("/travel/logbook/metro-london.svg");
			expect(maps).not.toContain("/travel/logbook/metro-hong-kong.svg");

			await page.getByRole("figure", { name: "Transport map of Hong Kong", exact: true }).scrollIntoViewIfNeeded();
			await expect.poll(() => maps).toContain("/travel/logbook/metro-hong-kong.svg");
		});

		test("names a station when it's pointed at or tapped", async ({ page }) => {
			await page.goto("/travel/logbook/metro/");
			await expect(london(page).locator("svg")).toBeVisible();

			const station = await pointAt(page, ".station.visited");
			await page.mouse.click(station.x, station.y);

			await expect(london(page).getByRole("status")).toHaveText(station.name!);
		});

		test("lists every station along a ridden segment when it's pointed at or tapped", async ({ page }) => {
			await page.goto("/travel/logbook/metro/");
			await expect(london(page).locator("svg")).toBeVisible();

			const segment = await pointAt(page, ".segment");
			await page.mouse.click(segment.x, segment.y);

			const tooltip = london(page).getByRole("status");
			await expect(tooltip.getByText(segment.line!, { exact: true })).toBeVisible();
			await expect(tooltip.getByRole("listitem")).toHaveText(segment.stations!.split("|"));
		});

		test("starts zoomed in on the middle of the city, and comes back there", async ({ page }) => {
			await page.goto("/travel/logbook/metro/");
			const map = london(page).locator("svg");
			await expect(map).toBeVisible();
			const start = await map.getAttribute("data-start");
			await expect(map).toHaveAttribute("viewBox", start!);

			await london(page).getByRole("button", { name: "Zoom in" }).click();
			await expect(map).not.toHaveAttribute("viewBox", start!);

			await london(page).getByRole("button", { name: "Back to the start" }).click();
			await expect(map).toHaveAttribute("viewBox", start!);
		});

		test("zooms out to the whole map", async ({ page }) => {
			await page.goto("/travel/logbook/metro/");
			const map = london(page).locator("svg");
			await expect(map).toBeVisible();
			const zoomOut = london(page).getByRole("button", { name: "Zoom out" });

			while (await zoomOut.isEnabled()) await zoomOut.click();

			const [, , width, height] = (await map.getAttribute("viewBox"))!.split(" ").map(Number);
			const whole = await map.evaluate((svg) => {
				const [, , w, h] = svg.dataset.start!.split(" ").map(Number);
				return { w, h };
			});
			expect(width).toBeGreaterThan(whole.w);
			expect(height).toBeGreaterThan(whole.h);
		});

		test("lets the page scroll past a map that isn't zoomed in further than it starts", async ({ page }) => {
			await page.goto("/travel/logbook/metro/");
			const map = london(page).locator("svg");
			await expect(map).toBeVisible();
			const whole = await map.getAttribute("viewBox");
			const box = (await london(page).boundingBox())!;

			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
			await page.mouse.wheel(0, 400);

			await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
			await expect(map).toHaveAttribute("viewBox", whole!);
		});
	});

	for (const chapter of CHAPTERS) {
		test(`fits narrow screens without sideways scrolling: ${chapter.nav}`, async ({ page }) => {
			await page.setViewportSize({ width: 360, height: 740 });
			await page.goto(chapter.path);

			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
			);
			expect(overflow).toBeLessThanOrEqual(0);
		});
	}
});
