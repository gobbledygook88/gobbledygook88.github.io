/**
 * `pnpm logbook garmin` keeps a copy of everything in a Garmin Connect
 * account (a fake Garmin here) in a folder, fetching only what's new on each
 * run.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, test } from "node:test";
import { type FakeGarmin, archiveGarmin, newFolder, startFakeGarmin } from "./support.ts";

const year = new Date().getUTCFullYear();
const ACTIVITIES = [
	{ activityId: 3, startTimeLocal: `${year}-03-01 09:00:00` },
	{ activityId: 2, startTimeLocal: `${year}-02-01 09:00:00` },
	{ activityId: 1, startTimeLocal: `${year}-01-15 09:00:00` },
];

async function withFakeGarmin(run: (garmin: FakeGarmin) => Promise<void>, options?: Parameters<typeof startFakeGarmin>[1]) {
	const garmin = await startFakeGarmin(ACTIVITIES, options);
	try {
		await run(garmin);
	} finally {
		await garmin.close();
	}
}

const readJson = async (folder: string, file: string) => JSON.parse(await readFile(join(folder, file), "utf8"));

describe("archiving a Garmin Connect account", () => {
	test("keeps the list of activities, and each one's details and original file", () =>
		withFakeGarmin(async (garmin) => {
			const archive = await newFolder();
			await archiveGarmin(archive, garmin);

			assert.deepEqual(await readJson(archive, "activities.json"), ACTIVITIES);
			assert.deepEqual(await readJson(archive, "activities/2.json"), { path: "/activity-service/activity/2" });
			assert.equal(await readFile(join(archive, "activities/2.zip"), "utf8"), "zip of 2");
		}));

	test("keeps the daily data from the start of the first activity's year, in the longest spans Garmin allows", () =>
		withFakeGarmin(async (garmin) => {
			const archive = await newFolder();
			await archiveGarmin(archive, garmin);

			const steps = (await readdir(join(archive, "daily/steps"))).sort();
			assert.equal(steps[0], `${year}-01-01_${year}-01-28.json`);
			assert.equal(steps[1], `${year}-01-29_${year}-02-25.json`);
			assert.deepEqual(await readJson(archive, `daily/steps/${steps[0]}`), {
				path: `/usersummary-service/stats/steps/daily/${year}-01-01/${year}-01-28`,
			});
			assert.deepEqual(await readdir(join(archive, "daily/daily-summaries")), [`${year}-01-01_${year}-12-31.json`]);
		}));

	test("fetches only what's new the next time: no activity twice, and only daily data that may have changed", () =>
		withFakeGarmin(async (garmin) => {
			const archive = await newFolder();
			await archiveGarmin(archive, garmin);
			garmin.requests.length = 0;
			await archiveGarmin(archive, garmin);

			assert.deepEqual(
				garmin.requests.filter((path) => /\/activity-service\/activity\/\d|\/download-service\//.test(path)),
				[],
			);
			// Only the spans that ended in the last week or so, when the watch may not have synced yet
			const lastWeeks = new Date(Date.now() - 9 * 86_400_000).toISOString().slice(0, 10);
			const stepSpans = garmin.requests.filter((path) => path.includes("/stats/steps/"));
			assert.ok(stepSpans.length >= 1 && stepSpans.length <= 2, stepSpans.join("\n"));
			for (const path of stepSpans) assert.ok(path.slice(-10) >= lastWeeks, path);
		}));

	test("waits and tries again when Garmin asks it to slow down", () =>
		withFakeGarmin(
			async (garmin) => {
				const archive = await newFolder();
				const output = await archiveGarmin(archive, garmin);

				assert.match(output, /Garmin answered 429: waiting 0 s/);
				assert.equal(await readFile(join(archive, "activities/1.zip"), "utf8"), "zip of 1");
			},
			{ busy: ["/download-service/files/activity/1"] },
		));
});
