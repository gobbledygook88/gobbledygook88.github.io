/**
 * Location history in one shape, whatever it came from. The logbook database
 * (logbook/migrations/) stores these; readers for each export format turn
 * Google's files, and the walks in a Garmin Connect archive, into them.
 */

export type Source = "google_takeout" | "google_timeline" | "garmin" | "manual";

export interface Place {
	/** The Google place ID, or "manual:<uuid>" for one added by hand */
	id: string;
	name?: string;
	address?: string;
	latitude: number;
	longitude: number;
	/** What Google took the place to be for its owner, e.g. home or work */
	semanticType?: string;
}

export interface Visit {
	placeId: string;
	/** UTC, ISO 8601 */
	startTime: string;
	endTime: string;
	/** Local time offset at the start, where the export gives it */
	utcOffsetMinutes?: number;
	/** A visit inside another one, e.g. a shop inside a station */
	nested: boolean;
}

export type TravelMode =
	| "walking"
	| "running"
	| "cycling"
	| "car"
	| "taxi"
	| "bus"
	| "tram"
	| "train"
	| "subway"
	| "ferry"
	| "boat"
	| "flight"
	| "motorcycle"
	| "gondola"
	| "unknown";

export interface Coordinates {
	latitude: number;
	longitude: number;
}

export interface Journey {
	mode: TravelMode;
	startTime: string;
	endTime: string;
	utcOffsetMinutes?: number;
	distanceMetres?: number;
	start?: Coordinates;
	end?: Coordinates;
	/** The route taken, from start to end, where the export recorded one */
	path?: Coordinates[];
}

/** A route from its start, through the points recorded on the way, to its end */
export function routeOf(start: Coordinates | undefined, points: Coordinates[], end: Coordinates | undefined) {
	const route = [start, ...points, end].filter((point): point is Coordinates => point !== undefined && isSomewhere(point));
	return route.length > 1 ? route : undefined;
}

/** Google records a point it couldn't place as 0°, 0°, or with no coordinates at all */
export const isSomewhere = ({ latitude, longitude }: Coordinates) =>
	Number.isFinite(latitude) && Number.isFinite(longitude) && !(latitude === 0 && longitude === 0);

/** Steps walked on a day, as the watch counted them */
export interface DailySteps {
	/** Local date, YYYY-MM-DD */
	date: string;
	steps: number;
}

export interface LocationHistory {
	source: Source;
	places: Place[];
	visits: Visit[];
	journeys: Journey[];
	/** From the watch only */
	dailySteps?: DailySteps[];
}

/** Google's activity types (both export formats share them) */
const TRAVEL_MODES: Record<string, TravelMode> = {
	WALKING: "walking",
	ON_FOOT: "walking",
	HIKING: "walking",
	RUNNING: "running",
	CYCLING: "cycling",
	ON_BICYCLE: "cycling",
	IN_PASSENGER_VEHICLE: "car",
	IN_VEHICLE: "car",
	IN_CAR: "car",
	IN_TAXI: "taxi",
	IN_BUS: "bus",
	IN_TRAM: "tram",
	IN_TRAIN: "train",
	IN_SUBWAY: "subway",
	IN_FERRY: "ferry",
	BOATING: "boat",
	SAILING: "boat",
	KAYAKING: "boat",
	FLYING: "flight",
	MOTORCYCLING: "motorcycle",
	IN_GONDOLA_LIFT: "gondola",
	IN_CABLECAR: "gondola",
};

export const travelModeFor = (activityType: string | undefined): TravelMode =>
	(activityType && TRAVEL_MODES[activityType]) || "unknown";

/** Google's names for what a place is to its owner, without the TYPE_/INFERRED_ prefixes */
export function semanticTypeFor(googleType: string | undefined): string | undefined {
	const type = googleType?.replace(/^(TYPE_|INFERRED_)/, "").toLowerCase();
	return type && type !== "unknown" ? type : undefined;
}

/** Normalises a timestamp with any offset to UTC ISO 8601 */
export const utc = (timestamp: string) => new Date(timestamp).toISOString();
