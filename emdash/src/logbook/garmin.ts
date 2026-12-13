/**
 * Reads the walks and hikes from a Garmin Connect archive (the folder
 * `pnpm logbook garmin` keeps): its list of every activity recorded on the
 * watch, whether started by hand or detected on the way. They fill in the
 * walking where Google's location history has none. So do the steps walked
 * each day, for the places visited.
 *
 * Only the activities' ends are read, not their routes (those are in the
 * archive's activity files). Where they started and ended says which
 * countries and regions I was in.
 */
import { type Coordinates, type DailySteps, type Journey, type LocationHistory, isSomewhere } from "./records.ts";

/** What the archive's activities.json says about each activity (the fields read here) */
export interface GarminActivity {
	activityId: number;
	activityType: { typeKey: string };
	/** "YYYY-MM-DD HH:MM:SS", in UTC */
	startTimeGMT: string;
	/** The same moment in local time */
	startTimeLocal: string;
	/** Seconds, including pauses */
	elapsedDuration?: number;
	duration: number;
	distance?: number | null;
	startLatitude?: number | null;
	startLongitude?: number | null;
	endLatitude?: number | null;
	endLongitude?: number | null;
}

const WALKING_TYPES = new Set(["walking", "hiking", "casual_walking", "speed_walking"]);

export const isGarminActivityList = (json: unknown): json is GarminActivity[] =>
	Array.isArray(json) && json.every((activity) => typeof activity?.activityId === "number" && "startTimeGMT" in activity);

/** One span of the archive's daily steps (daily/steps/*.json): null when Garmin had none */
export type GarminStepsSpan = { calendarDate: string; totalSteps: number | null }[] | null;

export function readGarminArchive(activities: GarminActivity[], stepSpans: GarminStepsSpan[]): LocationHistory {
	const journeys = activities.filter(isOutdoorWalk).map(journeyFrom);
	const dailySteps: DailySteps[] = stepSpans
		.flatMap((span) => span ?? [])
		.filter(({ totalSteps }) => typeof totalSteps === "number")
		.map(({ calendarDate, totalSteps }) => ({ date: calendarDate, steps: totalSteps as number }));
	return { source: "garmin", places: [], visits: [], journeys, dailySteps };
}

const isOutdoorWalk = ({ activityType, distance }: GarminActivity) =>
	WALKING_TYPES.has(activityType.typeKey) && (distance ?? 0) > 0;

function journeyFrom(activity: GarminActivity): Journey {
	const start = Date.parse(`${activity.startTimeGMT.replace(" ", "T")}Z`);
	const local = Date.parse(`${activity.startTimeLocal.replace(" ", "T")}Z`);
	const seconds = activity.elapsedDuration ?? activity.duration;
	return {
		mode: "walking",
		startTime: new Date(start).toISOString(),
		endTime: new Date(start + seconds * 1000).toISOString(),
		utcOffsetMinutes: Math.round((local - start) / 60_000),
		distanceMetres: activity.distance ?? undefined,
		start: coordinates(activity.startLatitude, activity.startLongitude),
		end: coordinates(activity.endLatitude, activity.endLongitude),
	};
}

/** Garmin gives 0°, 0° for a point it has no fix for */
function coordinates(latitude?: number | null, longitude?: number | null): Coordinates | undefined {
	if (typeof latitude !== "number" || typeof longitude !== "number") return undefined;
	const point = { latitude, longitude };
	return isSomewhere(point) ? point : undefined;
}
