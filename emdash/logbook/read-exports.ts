import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { isTakeoutMonth, readTakeoutMonth } from "../src/logbook/google-takeout.ts";
import { isTimelineExport, readTimelineExport } from "../src/logbook/google-timeline.ts";
import type { LocationHistory } from "../src/logbook/records.ts";

/** Takeout's monthly files, e.g. 2014_MARCH.json (beside them: Records.json, ~1 GB, unused) */
const TAKEOUT_MONTH_FILE = /^\d{4}_[A-Z]+\.json$/;

/**
 * Reads a phone Timeline export (a JSON file) or a Google Takeout folder
 * (any folder containing its Semantic Location History).
 */
export async function readExport(path: string): Promise<LocationHistory> {
	if ((await stat(path)).isDirectory()) return readTakeoutFolder(path);

	const json: unknown = JSON.parse(await readFile(path, "utf8"));
	if (isTimelineExport(json)) return readTimelineExport(json);
	if (isTakeoutMonth(json)) return readTakeoutMonth(json);
	throw new Error(`${basename(path)} isn't a Google location history export`);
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
