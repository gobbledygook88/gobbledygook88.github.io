/**
 * The numbers the logbook pages show, computed from the whole history. Places
 * appear by name only when public (see public-places.ts); everything else is
 * counted.
 */
import type { Boundaries } from "../boundaries.ts";
import { kilometresBetween, maxBy, minBy, placeNamer, round, sum } from "./geography.ts";
import { type Country, type History, type Journey, type Place, fromGoogle } from "./history.ts";
import { railSummary, trainJourneys } from "./rail.ts";
import { walkingByDay, walkingYears } from "./walking.ts";
import { estimatedVisitsByMonth } from "./estimated-visits.ts";
import { KINDS, type Kind, kindOf, mainTypeOf, pluralLabel } from "./kinds.ts";
import type { PublicPlace } from "./public-places.ts";

const EARTH_CIRCUMFERENCE_KM = 40_075;
const MOON_DISTANCE_KM = 384_400;
/** Shorter "flights" are Google mistaking a fast train or car for one */
const SHORTEST_FLIGHT_KM = 150;
const CITY_OF_LONDON = "City of London";

const MODE_LABELS: Record<string, string> = {
	walking: "Walking",
	running: "Running",
	cycling: "Cycling",
	car: "Car",
	taxi: "Taxi",
	bus: "Bus",
	tram: "Tram",
	train: "Train",
	subway: "Underground",
	ferry: "Ferry",
	boat: "Boat",
	flight: "Flying",
	motorcycle: "Motorbike",
	gondola: "Cable car",
	unknown: "Not sure",
};

export interface Flight {
	date: string;
	from: string;
	to: string;
	kilometres: number;
	start: { latitude: number; longitude: number };
	end: { latitude: number; longitude: number };
}

export function computeStatistics(
	history: History,
	publicPlaces: PublicPlace[],
	boundaries: Pick<Boundaries, "cities" | "countries">,
) {
	const placesById = new Map(history.places.map((place) => [place.id, place]));
	const countries = countriesByFirstVisit(history, placesById);
	const kilometres = sum(history.journeys.map((journey) => journey.kilometres));
	const flights = flightsIn(history, boundaries);
	const cities = distinct(history.places.map((place) => place.city && `${place.city}, ${place.country?.code}`));
	// The places visited, and where the journeys Google didn't record went
	const whereabouts = [...history.places, ...history.journeyEnds];
	const londonBoroughs = distinct(whereabouts.map((place) => place.londonBorough));

	return {
		// What Google recorded: the watch's walks don't say where else I went
		coverage: coverageOf([...history.visits, ...history.journeys.filter(fromGoogle)]),
		totals: {
			countries: countries.length,
			continents: new Set(countries.map(({ continent }) => continent)).size,
			cities: cities.length,
			places: history.places.length,
			visits: history.visits.length,
			journeys: history.journeys.length,
			kilometres: Math.round(kilometres),
			flights: flights.length,
		},
		continents: continentsOf(countries),
		countries,
		journeys: {
			modes: modesOf(history.journeys),
			earth_laps: round(kilometres / EARTH_CIRCUMFERENCE_KM, 1),
			moon_share: round(kilometres / MOON_DISTANCE_KM, 2),
			longest_walk: longestWalk(history.journeys),
			longest_flights: [...flights]
				.sort((a, b) => b.kilometres - a.kilometres)
				.slice(0, 5)
				.map(({ date, from, to, kilometres }) => ({ date, from, to, kilometres })),
			trains: railSummary(history),
			walking: walkingYears(walkingByDay(history.journeys)),
		},
		places: {
			public: publicPlaces.length,
			kinds: kindsOf(publicPlaces),
			furthest: furthestOf(publicPlaces),
		},
		years: yearsOf(history, placesById, countries, flights),
		regions: {
			uk_counties: distinct(whereabouts.map((place) => place.ukCounty)),
			london_boroughs: londonBoroughs.filter((borough) => borough !== CITY_OF_LONDON),
			city_of_london: londonBoroughs.includes(CITY_OF_LONDON),
			us_states: distinct(whereabouts.map((place) => place.usState)),
			hk_districts: distinct(whereabouts.map((place) => place.hkDistrict)),
			japan_prefectures: distinct(whereabouts.map((place) => place.japanPrefecture)),
		},
	};
}

export type Statistics = ReturnType<typeof computeStatistics>;

function countriesByFirstVisit(history: History, placesById: Map<string, Place>) {
	const first = new Map<string, { country: Country; date: string; places: Set<string> }>();
	const beenThere = [
		...history.visits.map(({ placeId, date }) => ({ country: placesById.get(placeId)?.country, date, placeId })),
		...history.journeyEnds.map(({ country, date }) => ({ country, date, placeId: undefined })),
	];
	for (const { country, date, placeId } of beenThere) {
		if (!country) continue;
		const known = first.get(country.code) ?? { country, date, places: new Set<string>() };
		if (date < known.date) known.date = date;
		if (placeId) known.places.add(placeId);
		first.set(country.code, known);
	}
	return [...first.values()]
		.sort((a, b) => a.date.localeCompare(b.date) || a.country.name.localeCompare(b.country.name))
		.map(({ country, date, places }) => ({ ...country, first_visit: date.slice(0, 7), places: places.size }));
}

function continentsOf(countries: { name: string; continent: string }[]) {
	const continents = new Map<string, string[]>();
	for (const { name, continent } of countries) continents.set(continent, [...(continents.get(continent) ?? []), name]);
	return [...continents]
		.map(([name, names]) => ({ name, countries: names.sort() }))
		.sort((a, b) => b.countries.length - a.countries.length || a.name.localeCompare(b.name));
}

function modesOf(journeys: Journey[]) {
	const modes = new Map<string, { kilometres: number; journeys: number }>();
	for (const { mode, kilometres } of journeys) {
		const totals = modes.get(mode) ?? { kilometres: 0, journeys: 0 };
		totals.kilometres += kilometres;
		totals.journeys += 1;
		modes.set(mode, totals);
	}
	return [...modes]
		.map(([mode, totals]) => ({
			mode,
			label: MODE_LABELS[mode] ?? mode,
			kilometres: Math.round(totals.kilometres),
			journeys: totals.journeys,
		}))
		.filter(({ kilometres }) => kilometres > 0)
		.sort((a, b) => b.kilometres - a.kilometres);
}

function longestWalk(journeys: Journey[]) {
	const days = new Map<string, number>();
	for (const { mode, date, kilometres } of journeys) {
		if (mode === "walking") days.set(date, (days.get(date) ?? 0) + kilometres);
	}
	const [date, kilometres] = [...days].sort((a, b) => b[1] - a[1])[0] ?? [];
	return date ? { date, kilometres: round(kilometres, 1) } : undefined;
}

/** Flights with both ends known, named after the cities they served */
export function flightsIn(history: History, boundaries: Pick<Boundaries, "cities" | "countries">): Flight[] {
	const { airport } = placeNamer(history, boundaries);
	return history.journeys.flatMap(({ mode, date, start, end }) => {
		if (mode !== "flight" || !start || !end) return [];
		const kilometres = kilometresBetween(start, end);
		if (kilometres < SHORTEST_FLIGHT_KM) return [];
		return [{ date, from: airport(start), to: airport(end), kilometres: Math.round(kilometres), start, end }];
	});
}

function kindsOf(places: PublicPlace[]) {
	const kinds = new Map<Kind, PublicPlace[]>();
	for (const place of places) {
		const kind = kindOf(place.types);
		if (kind) kinds.set(kind, [...(kinds.get(kind) ?? []), place]);
	}
	return [...kinds]
		.map(([kind, members]) => ({
			kind,
			label: KINDS[kind],
			places: members.length,
			types: Object.entries(countBy(members.map((place) => mainTypeOf(place.types) ?? "")))
				.filter(([type]) => type)
				.sort((a, b) => b[1] - a[1])
				.slice(0, 4)
				.map(([type, count]) => ({ label: pluralLabel(type), places: count })),
		}))
		.sort((a, b) => b.places - a.places || a.label.localeCompare(b.label));
}

function furthestOf(places: PublicPlace[]) {
	const describe = (place: PublicPlace | undefined) =>
		place && { name: place.name, where: whereIs(place), latitude: place.latitude, longitude: place.longitude };
	return {
		north: describe(maxBy(places, (place) => place.latitude)),
		south: describe(maxBy(places, (place) => -place.latitude)),
		west: describe(maxBy(places, (place) => -place.longitude)),
		east: describe(maxBy(places, (place) => place.longitude)),
	};
}

const whereIs = (place: Place) => [place.city, place.country?.name].filter(Boolean).join(", ");

function yearsOf(
	history: History,
	placesById: Map<string, Place>,
	countries: { name: string; first_visit: string }[],
	flights: Flight[],
) {
	const firstVisitOfPlace = new Map<string, string>();
	for (const { placeId, date } of history.visits) {
		const known = firstVisitOfPlace.get(placeId);
		if (!known || date < known) firstVisitOfPlace.set(placeId, date);
	}
	const years = new Map<
		string,
		{
			visits: number;
			places: Set<string>;
			countries: Set<string>;
			months: number[];
			kilometres: number;
			flights: number;
			trains: number;
		}
	>();
	const yearOf = (date: string) => {
		let year = years.get(date.slice(0, 4));
		if (!year) {
			year = {
				visits: 0,
				places: new Set(),
				countries: new Set(),
				months: Array(12).fill(0),
				kilometres: 0,
				flights: 0,
				trains: 0,
			};
			years.set(date.slice(0, 4), year);
		}
		return year;
	};

	for (const { placeId, date } of history.visits) {
		const year = yearOf(date);
		year.visits += 1;
		year.places.add(placeId);
		year.months[Number(date.slice(5, 7)) - 1] += 1;
		const country = placesById.get(placeId)?.country;
		if (country) year.countries.add(country.name);
	}
	// Days Google missed: the places visited, estimated from the steps walked
	for (const [month, visits] of estimatedVisitsByMonth(history)) {
		const year = yearOf(month);
		year.visits += visits;
		year.months[Number(month.slice(5, 7)) - 1] += visits;
	}
	for (const { date, country } of history.journeyEnds) if (country) yearOf(date).countries.add(country.name);
	for (const { date, kilometres } of history.journeys) yearOf(date).kilometres += kilometres;
	for (const { legs } of trainJourneys(history)) yearOf(legs[0].date).trains += 1;
	for (const { date } of flights) yearOf(date).flights += 1;

	return [...years]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([year, totals]) => ({
			year: Number(year),
			visits: totals.visits,
			places: totals.places.size,
			new_places: [...totals.places].filter((id) => firstVisitOfPlace.get(id)?.startsWith(year)).length,
			kilometres: Math.round(totals.kilometres),
			flights: totals.flights,
			trains: totals.trains,
			countries: [...totals.countries].sort(),
			new_countries: countries.filter(({ first_visit }) => first_visit.startsWith(year)).map(({ name }) => name),
			months: totals.months,
		}));
}

/** The months the records span, and runs of two or more months with nothing recorded */
export function coverageOf(records: { date: string }[]) {
	const months = new Set(records.map(({ date }) => date.slice(0, 7)));
	const sorted = [...months].sort();
	const from = sorted[0];
	const to = sorted.at(-1);
	const gaps: { from: string; to: string }[] = [];
	if (from && to) {
		let gapStart: string | undefined;
		let gapEnd: string | undefined;
		let gapLength = 0;
		for (let month = from; month <= to; month = nextMonth(month)) {
			if (months.has(month)) {
				if (gapStart && gapEnd && gapLength >= 2) gaps.push({ from: gapStart, to: gapEnd });
				gapStart = undefined;
				gapLength = 0;
			} else {
				gapStart ??= month;
				gapEnd = month;
				gapLength += 1;
			}
		}
	}
	return { from, to, gaps };
}

function nextMonth(month: string): string {
	const [year, monthNumber] = month.split("-").map(Number);
	return monthNumber === 12 ? `${year + 1}-01` : `${year}-${String(monthNumber + 1).padStart(2, "0")}`;
}

function distinct(values: (string | null | undefined)[]): string[] {
	return [...new Set(values.filter((value): value is string => Boolean(value)))].sort();
}

function countBy(values: string[]): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
	return counts;
}
