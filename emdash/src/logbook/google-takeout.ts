/**
 * Reads Google Takeout's Semantic Location History: one JSON file per month
 * ("Semantic Location History/2014/2014_MARCH.json"), from before Google moved
 * Timeline onto phones in 2025. Places come with names and addresses.
 */
import {
	type Journey,
	type LocationHistory,
	type Place,
	type Visit,
	isSomewhere,
	routeOf,
	semanticTypeFor,
	travelModeFor,
	utc,
} from "./records.ts";

interface TakeoutLocation {
	latitudeE7: number;
	longitudeE7: number;
	placeId?: string;
	name?: string;
	address?: string;
	semanticType?: string;
}

interface TakeoutDuration {
	startTimestamp: string;
	endTimestamp: string;
}

interface TakeoutPlaceVisit {
	location: TakeoutLocation;
	duration?: TakeoutDuration;
	childVisits?: TakeoutPlaceVisit[];
}

interface TakeoutPathPoint {
	latE7: number;
	lngE7: number;
}

interface TakeoutActivitySegment {
	startLocation?: TakeoutLocation;
	endLocation?: TakeoutLocation;
	duration: TakeoutDuration;
	distance?: number;
	activityType?: string;
	/** Google's guesses, best first; before 2017 often the only clue, with no activityType */
	activities?: { activityType?: string }[];
	/** Points recorded along the way; waypointPath when there's no raw path */
	simplifiedRawPath?: { points?: TakeoutPathPoint[] };
	waypointPath?: { waypoints?: TakeoutPathPoint[] };
}

interface TakeoutMonth {
	timelineObjects: { placeVisit?: TakeoutPlaceVisit; activitySegment?: TakeoutActivitySegment }[];
}

export const isTakeoutMonth = (json: unknown): json is TakeoutMonth =>
	Array.isArray((json as TakeoutMonth | null)?.timelineObjects);

export function readTakeoutMonth(month: TakeoutMonth): LocationHistory {
	const history: LocationHistory = { source: "google_takeout", places: [], visits: [], journeys: [] };

	for (const { placeVisit, activitySegment } of month.timelineObjects) {
		if (placeVisit) addVisit(history, placeVisit, false);
		if (activitySegment) history.journeys.push(journeyFrom(activitySegment));
	}
	return history;
}

function addVisit(history: LocationHistory, { location, duration, childVisits = [] }: TakeoutPlaceVisit, nested: boolean) {
	// Google occasionally leaves a nested visit without times or a place
	if (duration && location.placeId) {
		history.places.push(placeFrom(location, location.placeId));
		history.visits.push(visitAt(location.placeId, duration, nested));
	}
	for (const child of childVisits) addVisit(history, child, true);
}

function placeFrom(location: TakeoutLocation, id: string): Place {
	return {
		id,
		name: location.name,
		address: location.address,
		...coordinatesOf(location),
		semanticType: semanticTypeFor(location.semanticType),
	};
}

const visitAt = (placeId: string, duration: TakeoutDuration, nested: boolean): Visit => ({
	placeId,
	startTime: utc(duration.startTimestamp),
	endTime: utc(duration.endTimestamp),
	nested,
});

function journeyFrom(segment: TakeoutActivitySegment): Journey {
	const start = endOf(segment.startLocation);
	const end = endOf(segment.endLocation);
	const points = segment.simplifiedRawPath?.points ?? segment.waypointPath?.waypoints ?? [];
	return {
		mode: travelModeFor(segment.activityType ?? segment.activities?.[0]?.activityType),
		startTime: utc(segment.duration.startTimestamp),
		endTime: utc(segment.duration.endTimestamp),
		distanceMetres: segment.distance,
		start,
		end,
		path: routeOf(
			start,
			points.map(({ latE7, lngE7 }) => ({ latitude: latE7 / 1e7, longitude: lngE7 / 1e7 })),
			end,
		),
	};
}

const coordinatesOf = (location: TakeoutLocation) => ({
	latitude: location.latitudeE7 / 1e7,
	longitude: location.longitudeE7 / 1e7,
});

/** A journey's end, unless Google didn't record where it was */
const endOf = (location: TakeoutLocation | undefined) => {
	const coordinates = location && coordinatesOf(location);
	return coordinates && isSomewhere(coordinates) ? coordinates : undefined;
};
