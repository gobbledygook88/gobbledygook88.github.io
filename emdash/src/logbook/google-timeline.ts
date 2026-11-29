/**
 * Reads the Timeline export from an Android phone (Settings → Location →
 * Location services → Timeline → Export Timeline data), which Google moved
 * onto the device in 2025. Places have IDs and positions but no names.
 *
 * Path points (`timelinePath`) become the routes of the journeys they fall
 * within. Trip summaries (`timelineMemory`), raw signals and the location
 * profile aren't read yet.
 */
import {
	type Coordinates,
	type Journey,
	type LocationHistory,
	type Visit,
	routeOf,
	semanticTypeFor,
	travelModeFor,
	utc,
} from "./records.ts";

interface TimelineSegment {
	startTime: string;
	endTime: string;
	startTimeTimezoneUtcOffsetMinutes?: number;
	visit?: {
		hierarchyLevel?: number;
		topCandidate?: { placeId?: string; semanticType?: string; placeLocation?: { latLng?: string } };
	};
	activity?: {
		start?: { latLng?: string };
		end?: { latLng?: string };
		distanceMeters?: number;
		topCandidate?: { type?: string };
	};
	timelinePath?: { point?: string; time?: string }[];
}

interface TimelineExport {
	semanticSegments: TimelineSegment[];
}

export const isTimelineExport = (json: unknown): json is TimelineExport =>
	Array.isArray((json as TimelineExport | null)?.semanticSegments);

export function readTimelineExport({ semanticSegments }: TimelineExport): LocationHistory {
	const history: LocationHistory = { source: "google_timeline", places: [], visits: [], journeys: [] };

	const pathPoints = pathPointsIn(semanticSegments);
	for (const segment of semanticSegments) {
		if (segment.visit) addVisit(history, segment);
		if (segment.activity) history.journeys.push(journeyFrom(segment, pathPoints));
	}
	return history;
}

interface PathPoint extends Coordinates {
	time: number;
}

/** Every timelinePath point, in time order */
function pathPointsIn(segments: TimelineSegment[]): PathPoint[] {
	return segments
		.flatMap((segment) => segment.timelinePath ?? [])
		.flatMap(({ point, time }) => {
			const coordinates = coordinatesFrom(point);
			return coordinates && time ? [{ ...coordinates, time: Date.parse(time) }] : [];
		})
		.sort((a, b) => a.time - b.time);
}

function addVisit(history: LocationHistory, segment: TimelineSegment) {
	const candidate = segment.visit?.topCandidate;
	const position = coordinatesFrom(candidate?.placeLocation?.latLng);
	if (!candidate?.placeId || !position) return;

	history.places.push({ id: candidate.placeId, ...position, semanticType: semanticTypeFor(candidate.semanticType) });
	history.visits.push({
		placeId: candidate.placeId,
		...timesOf(segment),
		nested: (segment.visit?.hierarchyLevel ?? 0) > 0,
	});
}

function journeyFrom(segment: TimelineSegment, pathPoints: PathPoint[]): Journey {
	const { activity } = segment;
	const start = coordinatesFrom(activity?.start?.latLng);
	const end = coordinatesFrom(activity?.end?.latLng);
	const [from, to] = [Date.parse(segment.startTime), Date.parse(segment.endTime)];
	const during = pathPoints
		.filter(({ time }) => time > from && time < to)
		.map(({ latitude, longitude }) => ({ latitude, longitude }));
	return {
		mode: travelModeFor(activity?.topCandidate?.type),
		...timesOf(segment),
		distanceMetres: activity?.distanceMeters,
		start,
		end,
		path: routeOf(start, during, end),
	};
}

const timesOf = (segment: TimelineSegment): Pick<Visit, "startTime" | "endTime" | "utcOffsetMinutes"> => ({
	startTime: utc(segment.startTime),
	endTime: utc(segment.endTime),
	utcOffsetMinutes: segment.startTimeTimezoneUtcOffsetMinutes,
});

/** Parses Google's "51.5194°, -0.127°" */
function coordinatesFrom(latLng: string | undefined): Coordinates | undefined {
	const match = latLng?.match(/^(-?[\d.]+)°,\s*(-?[\d.]+)°$/);
	return match ? { latitude: Number(match[1]), longitude: Number(match[2]) } : undefined;
}
