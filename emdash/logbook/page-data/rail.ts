/**
 * Train journeys as they were taken, for the Journeys page's rail section:
 * how many and how far.
 */
import { sum } from "./geography.ts";
import type { History, Journey, Place } from "./history.ts";

/** Legs of one train journey are at most this far apart in time (station stops, changes) */
const BETWEEN_LEGS_MS = 6 * 3_600_000;
/** A station visit within this of a leg's end means the leg reached the station */
const STATION_VISIT_MS = 3_600_000;
const STATION_TYPES = new Set(["train_station", "transit_station"]);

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

/** How many train journeys, and how far: the great rail journeys are written by hand (src/data/great-rail-journeys.ts) */
export function railSummary(history: History) {
	const trips = trainJourneys(history);
	return {
		journeys: trips.length,
		kilometres: Math.round(sum(trips.map(({ kilometres }) => kilometres))),
	};
}
