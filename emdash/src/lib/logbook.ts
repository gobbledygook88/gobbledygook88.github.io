/**
 * The logbook pages' data (built by `pnpm logbook build` into
 * src/data/logbook-statistics.json) and the helpers they share.
 */
import statistics from "../data/logbook-statistics.json";

export { statistics };

export interface Chapter {
	href: string;
	title: string;
	/** One line enticing the reader to the chapter */
	teaser: string;
}

/** Countries in each continent, for "visited / total" */
export const COUNTRIES_PER_CONTINENT: Record<string, number> = {
	Africa: 54,
	Asia: 49,
	Europe: 44,
	"North America": 23,
	"South America": 12,
	Oceania: 14,
};

export const UK_COUNTIES = 218;
export const LONDON_BOROUGHS = 32;
export const US_STATES = 50;

export const formatNumber = (value: number) => value.toLocaleString("en-GB");

/** "2014-03" → "March 2014" */
export const formatMonth = (month: string) =>
	new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** "2024-07-29" → "29 July 2024" */
export const formatDate = (date: string) =>
	new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
		day: "numeric",
		month: "long",
		year: "numeric",
		timeZone: "UTC",
	});

const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

/** The stretches of six months or more with nothing recorded, worth a mention */
export const longGaps = () =>
	statistics.coverage.gaps.filter(({ from, to }) => monthIndex(to) - monthIndex(from) + 1 >= 6);

/** Whether nothing was recorded in this month ("2025-03") */
export const inGap = (month: string) =>
	statistics.coverage.gaps.some(({ from, to }) => month >= from && month <= to);

const { totals, journeys, places, regions } = statistics;

export const CHAPTERS: Chapter[] = [
	{
		href: "/travel/logbook/",
		title: "Overview",
		teaser: `${totals.countries} countries on ${totals.continents} continents`,
	},
	{
		href: "/travel/logbook/journeys/",
		title: "Journeys",
		teaser: `${formatNumber(totals.kilometres)} km, ${journeys.earth_laps} times around the Earth`,
	},
	{
		href: "/travel/logbook/places/",
		title: "Places",
		teaser: `${formatNumber(places.public)} named places, from pubs to temples`,
	},
	{
		href: "/travel/logbook/years/",
		title: "Year by year",
		teaser: `${statistics.years.length} years, month by month`,
	},
	{
		href: "/travel/logbook/regions/",
		title: "Closer to home",
		teaser: `${regions.uk_counties.length} UK counties and ${regions.london_boroughs.length} London boroughs`,
	},
];
