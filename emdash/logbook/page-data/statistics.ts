/**
 * The numbers the logbook pages show, computed from the whole history. Places
 * appear by name only when public (see public-places.ts); everything else is
 * counted.
 */
import { areaContaining } from "../../src/logbook/regions.ts";
import type { Boundaries } from "../boundaries.ts";
import type { Country, History, Journey, Place } from "./history.ts";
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
	const londonBoroughs = distinct(history.places.map((place) => place.londonBorough));

	return {
		coverage: coverageOf(history),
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
			trains: trainsIn(history, boundaries),
		},
		places: {
			public: publicPlaces.length,
			kinds: kindsOf(publicPlaces),
			furthest: furthestOf(publicPlaces),
		},
		years: yearsOf(history, placesById, countries, flights),
		regions: {
			uk_counties: distinct(history.places.map((place) => place.ukCounty)),
			london_boroughs: londonBoroughs.filter((borough) => borough !== CITY_OF_LONDON),
			city_of_london: londonBoroughs.includes(CITY_OF_LONDON),
			us_states: distinct(history.places.map((place) => place.usState)),
		},
	};
}

export type Statistics = ReturnType<typeof computeStatistics>;

function countriesByFirstVisit(history: History, placesById: Map<string, Place>) {
	const first = new Map<string, { country: Country; date: string; places: Set<string> }>();
	for (const visit of history.visits) {
		const country = placesById.get(visit.placeId)?.country;
		if (!country) continue;
		const known = first.get(country.code) ?? { country, date: visit.date, places: new Set<string>() };
		if (visit.date < known.date) known.date = visit.date;
		known.places.add(visit.placeId);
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

type Point = { latitude: number; longitude: number };

/**
 * Names a point by what's around it: the biggest city nearby in the same
 * country (Natural Earth's populated places), or a visited place's town.
 */
function placeNamer(history: History, { cities, countries }: Pick<Boundaries, "cities" | "countries">) {
	const withCity = history.places.filter((place) => place.city);
	const withCountry = history.places.filter((place) => place.country);
	// A country's name comes from its main outline, not an outlying territory's
	const countryNames = new Map(
		countries.features
			.filter(({ properties }) => properties.main)
			.map(({ properties }) => [String(properties.code), String(properties.name)]),
	);
	const countryOf = (point: Point) => areaContaining(countries.areas, point, { inCountry: true });
	const bigCity = (point: Point, kilometres: number) => {
		const country = countryOf(point);
		const sameCountry = cities.filter((city) => city.country === country && kilometresBetween(city, point) <= kilometres);
		return maxBy(sameCountry, (city) => city.population)?.name;
	};
	/** The town Google gave a visited place nearby, without any district after a comma */
	const town = (point: Point, kilometres: number) => {
		const place = minBy(withCity, (candidate) => kilometresBetween(candidate, point));
		return place?.city && kilometresBetween(place, point) <= kilometres ? place.city.split(",")[0] : undefined;
	};
	/** The country it's in, or failing that (out at sea) the country of a visited place nearby */
	const country = (point: Point) => {
		const nearby = minBy(withCountry, (place) => kilometresBetween(place, point));
		const nearbyCountry = nearby && kilometresBetween(nearby, point) <= 60 ? nearby.country?.name : undefined;
		return countryNames.get(countryOf(point) ?? "") ?? nearbyCountry ?? "";
	};
	return {
		/** An airport is named after the city it serves, not its suburb */
		airport: (point: Point) => bigCity(point, 75) ?? town(point, 60) ?? country(point),
		/** A station is named after its city, or failing that its own town */
		station: (point: Point) => bigCity(point, 20) ?? town(point, 3) ?? bigCity(point, 100) ?? town(point, 60) ?? country(point),
	};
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

/** Legs of one train journey are at most this far apart in time (station stops, changes) */
const BETWEEN_LEGS_MS = 6 * 3_600_000;
/** A station visit within this of a journey's start or end names that end */
const STATION_VISIT_MS = 3_600_000;
const STATION_TYPES = new Set(["train_station", "transit_station"]);

export interface TrainJourney {
	legs: Journey[];
	kilometres: number;
}

/**
 * Train journeys as they were taken. Google tracks a long train as separate
 * legs between stops, and sometimes mistakes a leg for a car or a ferry, so
 * legs that follow each other within a few hours join up: train legs, what's
 * between them, and after the last train any legs that carry on to a station.
 * Legs impossibly fast for what Google took them to be are glitches, left out.
 */
export function trainJourneys(history: History): TrainJourney[] {
	const placesById = new Map(history.places.map((place) => [place.id, place]));
	const stationVisits = history.visits.filter((visit) =>
		placesById.get(visit.placeId)?.types.some((type) => STATION_TYPES.has(type)),
	);
	const reachesStation = (leg: Journey) =>
		stationVisits.some((visit) => visit.startMs >= leg.endMs - 60_000 && visit.startMs - leg.endMs <= STATION_VISIT_MS);

	const trips: TrainJourney[] = [];
	let legs: Journey[] = [];
	let pending: Journey[] = [];

	const finish = () => {
		// After the last train, keep the legs up to the last one that reaches a station
		const toStation = pending.findLastIndex(reachesStation);
		const journey = [...legs, ...pending.slice(0, toStation + 1)];
		if (legs.length > 0) trips.push({ legs: journey, kilometres: sum(journey.map((leg) => leg.kilometres)) });
		legs = [];
		pending = [];
	};

	for (const journey of [...history.journeys].sort((a, b) => a.startMs - b.startMs)) {
		if (journey.implausible) continue;
		const last = pending.at(-1) ?? legs.at(-1);
		const continues = last !== undefined && journey.startMs - last.endMs <= BETWEEN_LEGS_MS;
		if (journey.mode === "train") {
			if (!continues) finish();
			legs.push(...pending, journey);
			pending = [];
		} else if (continues && journey.mode !== "flight") {
			pending.push(journey);
		} else {
			finish();
		}
	}
	finish();
	return trips;
}

/** Train journeys: how many, how far, and the longest, named after the stations at each end */
function trainsIn(history: History, boundaries: Pick<Boundaries, "cities" | "countries">) {
	const { station } = placeNamer(history, boundaries);
	const placesById = new Map(history.places.map((place) => [place.id, place]));
	// Google's first leg often starts down the line; the station visited just before is where it began
	const visitNear = (time: number, side: "before" | "after") =>
		minBy(
			history.visits.filter((visit) =>
				side === "before"
					? visit.endMs <= time + 60_000 && time - visit.endMs <= STATION_VISIT_MS
					: visit.startMs >= time - 60_000 && visit.startMs - time <= STATION_VISIT_MS,
			),
			(visit) => Math.abs((side === "before" ? visit.endMs : visit.startMs) - time),
		);
	const endName = (time: number, side: "before" | "after", fallback: Point | undefined) => {
		const visit = visitNear(time, side);
		const point = (visit && placesById.get(visit.placeId)) ?? fallback;
		return point ? station(point) : "";
	};

	const trips = trainJourneys(history);
	return {
		journeys: trips.length,
		kilometres: Math.round(sum(trips.map(({ kilometres }) => kilometres))),
		longest: [...trips]
			.sort((a, b) => b.kilometres - a.kilometres)
			.slice(0, 5)
			.map(({ legs, kilometres }) => {
				const [first, last] = [legs[0], legs[legs.length - 1]];
				const from = endName(first.startMs, "before", first.start);
				const to = endName(last.endMs, "after", last.end);
				// A day out and back is named after how far it went
				const furthest = first.start && maxBy(legs, (leg) => (leg.end ? kilometresBetween(first.start as Point, leg.end) : 0))?.end;
				const via = from === to && furthest ? station(furthest) : undefined;
				return {
					date: first.date,
					from,
					to,
					...(via && via !== from ? { via } : {}),
					kilometres: Math.round(kilometres),
				};
			}),
	};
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

/** The months the history spans, and runs of two or more months with nothing recorded */
function coverageOf(history: History) {
	const months = new Set([...history.visits, ...history.journeys].map(({ date }) => date.slice(0, 7)));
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

/** Great-circle distance */
export function kilometresBetween(
	a: { latitude: number; longitude: number },
	b: { latitude: number; longitude: number },
): number {
	const radians = Math.PI / 180;
	const dLatitude = (b.latitude - a.latitude) * radians;
	const dLongitude = (b.longitude - a.longitude) * radians;
	const h =
		Math.sin(dLatitude / 2) ** 2 +
		Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * Math.sin(dLongitude / 2) ** 2;
	return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function minBy<T>(items: T[], score: (item: T) => number): T | undefined {
	let best: T | undefined;
	let bestScore = Number.POSITIVE_INFINITY;
	for (const item of items) {
		const itemScore = score(item);
		if (itemScore < bestScore) [best, bestScore] = [item, itemScore];
	}
	return best;
}

const maxBy = <T>(items: T[], score: (item: T) => number) => minBy(items, (item) => -score(item));
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

function distinct(values: (string | null | undefined)[]): string[] {
	return [...new Set(values.filter((value): value is string => Boolean(value)))].sort();
}

function countBy(values: string[]): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
	return counts;
}
