/**
 * Reads journeys added by hand, for trips nothing else recorded: a JSON file
 * (kept private, like the exports) naming the places once and each journey
 * between them, with its local times:
 *
 *   {
 *     "places": { "Heathrow": [51.47, -0.4543], "Geneva Airport": [46.2381, 6.1089] },
 *     "journeys": [
 *       { "mode": "flight", "from": "Heathrow", "to": "Geneva Airport",
 *         "start": "2025-11-24T08:00+00:00", "end": "2025-11-24T10:45+01:00" }
 *     ]
 *   }
 *
 * A journey may say how far it went ("kilometres"); otherwise a flight goes
 * the shortest way between its ends, and anything on the ground 1.2 times
 * that: the median for the train journeys Google measured in Britain.
 */
import type { Coordinates, Journey, LocationHistory, TravelMode } from "./records.ts";

interface ManualJourney {
	mode: TravelMode;
	from: string;
	to: string;
	/** Local time with its offset, e.g. 2025-05-31T08:10+01:00 */
	start: string;
	end: string;
	kilometres?: number;
}

interface ManualJourneys {
	places: Record<string, [number, number]>;
	journeys: ManualJourney[];
}

/** How much further than the crow flies a journey on the ground goes */
const GROUND_DETOUR = 1.2;
const EARTH_RADIUS_KM = 6371;

export const isManualJourneys = (json: unknown): json is ManualJourneys =>
	typeof (json as ManualJourneys | null)?.places === "object" && Array.isArray((json as ManualJourneys).journeys);

export function readManualJourneys({ places, journeys }: ManualJourneys): LocationHistory {
	const placeNamed = (name: string): Coordinates => {
		const coordinates = places[name];
		if (!coordinates) throw new Error(`The journeys added by hand mention "${name}", which isn't in their places`);
		return { latitude: coordinates[0], longitude: coordinates[1] };
	};
	return {
		source: "manual",
		places: [],
		visits: [],
		journeys: journeys.map((journey): Journey => {
			const start = placeNamed(journey.from);
			const end = placeNamed(journey.to);
			const kilometres = journey.kilometres ?? estimatedKilometres(journey.mode, start, end);
			return {
				mode: journey.mode,
				startTime: new Date(journey.start).toISOString(),
				endTime: new Date(journey.end).toISOString(),
				utcOffsetMinutes: offsetMinutes(journey.start),
				distanceMetres: Math.round(kilometres * 1000),
				start,
				end,
			};
		}),
	};
}

function estimatedKilometres(mode: TravelMode, start: Coordinates, end: Coordinates) {
	const direct = greatCircleKilometres(start, end);
	return mode === "flight" ? direct : direct * GROUND_DETOUR;
}

function greatCircleKilometres(a: Coordinates, b: Coordinates) {
	const radians = (degrees: number) => (degrees * Math.PI) / 180;
	const haversine =
		Math.sin(radians(b.latitude - a.latitude) / 2) ** 2 +
		Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(radians(b.longitude - a.longitude) / 2) ** 2;
	return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(haversine));
}

/** The offset written at the end of a local time: +01:00 → 60 */
function offsetMinutes(localTime: string): number {
	const match = localTime.match(/([+-])(\d{2}):(\d{2})$/);
	if (!match) throw new Error(`"${localTime}" needs its UTC offset, e.g. 2025-05-31T08:10+01:00`);
	const [, sign, hours, minutes] = match;
	return (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
}
