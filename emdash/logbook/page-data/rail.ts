/**
 * Train journeys as they were taken, for the Journeys page's rail section:
 * how many and how far, the great rail journeys (the longest, with their
 * stops), and every journey's route for the rail maps.
 */
import type { Boundaries } from "../boundaries.ts";
import { type Point, kilometresBetween, maxBy, minBy, placeNamer, round, sum } from "./geography.ts";
import type { History, Journey, Place } from "./history.ts";
import { privatePlaces } from "./public-places.ts";

/** Legs of one train journey are at most this far apart in time (station stops, changes) */
const BETWEEN_LEGS_MS = 6 * 3_600_000;
/** A station visit within this of a journey's start or end names that end */
const STATION_VISIT_MS = 3_600_000;
const STATION_TYPES = new Set(["train_station", "transit_station"]);
/** The longest journeys over this distance are the great rail journeys */
const GREAT_JOURNEYS = 5;
const SHORTEST_GREAT_KM = 300;
/** A route's ends this close to home, work or similar are left off the maps */
const PRIVATE_KM = 1;

export interface TrainJourney {
	legs: Journey[];
	kilometres: number;
}

const isStation = (place: Place | undefined) => place?.types.some((type) => STATION_TYPES.has(type)) ?? false;

/**
 * Train journeys as they were taken. Google tracks a long train as separate
 * legs between stops, and sometimes mistakes a leg for a car or a ferry, so
 * legs that follow each other within a few hours join up: train legs, what's
 * between them, and after the last train any legs that carry on to a station.
 * Legs impossibly fast for what Google took them to be are glitches, left out.
 */
export function trainJourneys(history: History): TrainJourney[] {
	const placesById = new Map(history.places.map((place) => [place.id, place]));
	const stationVisits = history.visits.filter((visit) => isStation(placesById.get(visit.placeId)));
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

export interface Stop {
	name: string;
	/** How far along the journey */
	kilometres: number;
	/** How long the train stood there; absent for the ends */
	minutes?: number;
	point?: Point;
}

/** A great rail journey's route and stops, for its map */
export interface GreatJourneyMap {
	route: Point[];
	stops: Stop[];
}

export function railJourneys(history: History, boundaries: Pick<Boundaries, "cities" | "countries">) {
	const { station } = placeNamer(history, boundaries);
	const placesById = new Map(history.places.map((place) => [place.id, place]));
	const hidden = privatePlaces(history.places);
	const trips = trainJourneys(history);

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
	const endOf = (time: number, side: "before" | "after", fallback: Point | undefined) => {
		const visit = visitNear(time, side);
		const point = (visit && placesById.get(visit.placeId)) ?? fallback;
		return { name: point ? station(point) : "", point };
	};

	/** The stations a journey stood at on the way, and how far along each was */
	const stopsOf = ({ legs }: TrainJourney): Stop[] => {
		const [from, to] = [legs[0].startMs, legs[legs.length - 1].endMs];
		const stops: Stop[] = [];
		for (const visit of history.visits) {
			const place = placesById.get(visit.placeId);
			if (visit.nested || visit.startMs <= from || visit.endMs >= to || !isStation(place) || !place) continue;
			const name = stationName(place, station);
			if (stops.at(-1)?.name === name) continue;
			stops.push({
				name,
				kilometres: Math.round(sum(legs.filter((leg) => leg.endMs <= visit.startMs + 60_000).map((leg) => leg.kilometres))),
				minutes: Math.round((visit.endMs - visit.startMs) / 60_000),
				point: place,
			});
		}
		return stops.sort((a, b) => a.kilometres - b.kilometres);
	};

	const describe = (trip: TrainJourney) => {
		const [first, last] = [trip.legs[0], trip.legs[trip.legs.length - 1]];
		const start = endOf(first.startMs, "before", first.start);
		const end = endOf(last.endMs, "after", last.end);
		// A day out and back is named after how far it went
		const furthest = first.start && maxBy(trip.legs, (leg) => (leg.end ? kilometresBetween(first.start as Point, leg.end) : 0))?.end;
		const via = start.name === end.name && furthest ? station(furthest) : undefined;
		return {
			date: first.date,
			from: start.name,
			to: end.name,
			...(via && via !== start.name ? { via } : {}),
			kilometres: Math.round(trip.kilometres),
			hours: round((last.endMs - first.startMs) / 3_600_000, 1),
			// A stop in the same town as either end (another of its stations) adds nothing
			stops: [
				{ name: start.name, kilometres: 0, point: start.point },
				...stopsOf(trip).filter(({ name }) => name !== start.name && name !== end.name),
				{ name: end.name, kilometres: Math.round(trip.kilometres), point: end.point },
			],
		};
	};

	const great = [...trips]
		.filter(({ kilometres }) => kilometres >= SHORTEST_GREAT_KM)
		.sort((a, b) => b.kilometres - a.kilometres)
		.slice(0, GREAT_JOURNEYS)
		.map((trip) => ({ ...describe(trip), route: routeOf(trip, hidden) }));

	return {
		summary: {
			journeys: trips.length,
			kilometres: Math.round(sum(trips.map(({ kilometres }) => kilometres))),
			// The stations' positions stay out of the published statistics
			great: great.map(({ route, stops, ...journey }) => ({
				...journey,
				stops: stops.map(({ point, ...stop }) => stop),
			})),
		},
		/** Every journey's route, for the rail maps */
		routes: trips.map((trip) => routeOf(trip, hidden)).filter((route) => route.length > 1),
		/** Each great journey's route and stops, for its own map */
		greatMaps: great.map(({ route, stops }): GreatJourneyMap => ({ route, stops })),
	};
}

/** Names that say less than the town the station's in: "Union Station", "Köln Hbf", "København H" */
const GENERIC_STATION = /station|terminal|union|central|parkway|interchange|railway|bahnhof|\bhbf\b|\bbf\b|\bgare\b|estaci[oó]n|stazione|駅|\sH$/i;

function stationName(place: Place, town: (point: Point) => string) {
	return place.name && !GENERIC_STATION.test(place.name) ? place.name : town(place);
}

/** The journey's route, without its ends near home, work and the like */
export function routeOf({ legs }: TrainJourney, hidden: Place[]): Point[] {
	const points = legs.flatMap((leg) => (leg.path.length > 1 ? leg.path : [leg.start, leg.end].filter((point) => point !== undefined)));
	const isPrivate = (point: Point) => hidden.some((place) => kilometresBetween(place, point) < PRIVATE_KM);
	let [first, last] = [0, points.length - 1];
	while (first <= last && isPrivate(points[first])) first++;
	while (last >= first && isPrivate(points[last])) last--;
	return points.slice(first, last + 1);
}
