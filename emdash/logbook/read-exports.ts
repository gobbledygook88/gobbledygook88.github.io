import { access, readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { type GarminStepsSpan, isGarminActivityList, readGarminArchive } from "../src/logbook/garmin.ts";
import { isTakeoutMonth, readTakeoutMonth } from "../src/logbook/google-takeout.ts";
import { isTimelineExport, readTimelineExport } from "../src/logbook/google-timeline.ts";
import { isManualJourneys, readManualJourneys } from "../src/logbook/manual.ts";
import type { LocationHistory } from "../src/logbook/records.ts";

/** Takeout's monthly files, e.g. 2014_MARCH.json (beside them: Records.json, ~1 GB, unused) */
const TAKEOUT_MONTH_FILE = /^\d{4}_[A-Z]+\.json$/;

/** The list of every activity in a Garmin Connect archive (see garmin-archive.ts) */
export const GARMIN_ACTIVITY_LIST = "activities.json";
/** Its daily step counts, a span of days to a file */
const GARMIN_DAILY_STEPS = "daily/steps";

/**
 * Reads a phone Timeline export (a JSON file), a Google Takeout folder (any
 * folder containing its Semantic Location History), a Garmin Connect
 * archive (the folder `pnpm logbook garmin` keeps) or a file of journeys
 * added by hand (see src/logbook/manual.ts).
 */
export async function readExport(path: string): Promise<LocationHistory> {
	if ((await stat(path)).isDirectory()) {
		return (await isGarminArchive(path)) ? readGarminFolder(path) : readTakeoutFolder(path);
	}

	const json: unknown = JSON.parse(await readFile(path, "utf8"));
	if (isTimelineExport(json)) return readTimelineExport(json);
	if (isTakeoutMonth(json)) return readTakeoutMonth(json);
	if (isManualJourneys(json)) return readManualJourneys(json);
	throw new Error(`${basename(path)} isn't a location history export or a file of journeys added by hand`);
}

const isGarminArchive = (folder: string) =>
	access(join(folder, GARMIN_ACTIVITY_LIST)).then(
		() => true,
		() => false,
	);

async function readGarminFolder(folder: string): Promise<LocationHistory> {
	const activities: unknown = JSON.parse(await readFile(join(folder, GARMIN_ACTIVITY_LIST), "utf8"));
	if (!isGarminActivityList(activities)) throw new Error(`${folder}'s ${GARMIN_ACTIVITY_LIST} isn't a list of Garmin activities`);
	const stepsFolder = join(folder, GARMIN_DAILY_STEPS);
	const stepFiles = await readdir(stepsFolder).catch(() => []);
	const stepSpans: GarminStepsSpan[] = await Promise.all(
		stepFiles.filter((file) => file.endsWith(".json")).map(async (file) => JSON.parse(await readFile(join(stepsFolder, file), "utf8"))),
	);
	return readGarminArchive(activities, stepSpans);
}

async function readTakeoutFolder(folder: string): Promise<LocationHistory> {
	const months = (await readdir(folder, { recursive: true }))
		.filter((file) => TAKEOUT_MONTH_FILE.test(basename(file)))
		.sort();
	if (months.length === 0) {
		throw new Error(`${folder} isn't a Google location history export: no Semantic Location History in it`);
	}

	const history: LocationHistory = { source: "google_takeout", places: [], visits: [], journeys: [] };
	for (const month of months) {
		const { places, visits, journeys } = readTakeoutMonth(JSON.parse(await readFile(join(folder, month), "utf8")));
		history.places.push(...places);
		history.visits.push(...visits);
		history.journeys.push(...journeys);
	}
	return history;
}
