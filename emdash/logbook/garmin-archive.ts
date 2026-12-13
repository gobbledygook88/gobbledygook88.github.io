/**
 * Keeps a copy of everything in a Garmin Connect account, through Garmin's
 * Personal API, in a folder of its own (outside the site: it's private):
 *
 *   activities.json                every activity, newest first
 *   activities/<id>.json           each activity's details
 *   activities/<id>.zip            each activity's original file (FIT), as Garmin gives it
 *   daily/<data set>/<from>_<to>.json  daily data (steps, sleep, stress…), in the
 *                                  longest spans Garmin allows per request
 *   profile/*.json                 settings, heart rate zones, activity types
 *
 * Each run fetches only what's new: activities not yet kept, and spans of
 * daily data that weren't complete when last fetched. Garmin doesn't publish
 * its rate limits; in December 2026 it answered about 100 requests a minute
 * before asking for a pause (429, with Retry-After). So requests go one at a
 * time at about that pace, waiting when asked; a run that's stopped carries
 * on where it left off.
 */
import { access, mkdir, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { GarminActivity } from "../src/logbook/garmin.ts";
import { GARMIN_ACTIVITY_LIST } from "./read-exports.ts";

export interface GarminAccount {
	/** https://personal.connectapi.garmin.com, or a stand-in */
	origin: string;
	/** A Personal API key, from Garmin Connect's settings */
	key: string;
}

const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
const ACTIVITIES_PER_PAGE = 100;
const DAY_MS = 86_400_000;
/** Daily data can arrive days late, when the watch next syncs */
const SETTLING_DAYS = 7;

interface DailyDataSet {
	name: string;
	/** Longest span Garmin answers in one request: 28 days, or a calendar year */
	span: "28 days" | "year";
	path: (from: string, to: string) => string;
}

/** Garmin's per-day endpoints (sleep, heart rate, SpO2) repeat what these already hold */
const DAILY_DATA_SETS: DailyDataSet[] = [
	{ name: "daily-summaries", span: "year", path: (from, to) => `/usersummary-service/v2/dailysummaries?startDate=${from}&endDate=${to}` },
	{ name: "steps", span: "28 days", path: (from, to) => `/usersummary-service/stats/steps/daily/${from}/${to}` },
	{ name: "stress", span: "28 days", path: (from, to) => `/usersummary-service/stats/stress/daily/${from}/${to}` },
	{ name: "hydration", span: "28 days", path: (from, to) => `/usersummary-service/stats/hydration/daily/${from}/${to}` },
	{
		name: "sleep",
		span: "28 days",
		path: (from, to) => `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${from}&endDate=${to}`,
	},
	{
		name: "body-battery",
		span: "28 days",
		path: (from, to) => `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${from}&endDate=${to}`,
	},
	{ name: "hrv", span: "28 days", path: (from, to) => `/hrv-service/hrv/daily/${from}/${to}` },
	{ name: "vo2-max", span: "year", path: (from, to) => `/metrics-service/metrics/maxmet/daily/${from}/${to}` },
	{ name: "weight", span: "year", path: (from, to) => `/weight-service/weight/range/${from}/${to}?includeAll=true` },
	{ name: "weight-goals", span: "year", path: (from, to) => `/goal-service/goal/user/effective/weightgoal/${from}/${to}` },
	{
		name: "wellness-activities",
		span: "year",
		path: (from, to) => `/wellnessactivity-service/activity/summary/range/${from}/${to}`,
	},
];

const PROFILE = {
	settings: "/userprofile-service/userprofile/settings",
	"heart-rate-zones": "/biometric-service/heartRateZones/v2",
	"activity-types": "/activity-service/activity/activityTypes/simple",
};

export async function archiveGarmin(folder: string, account: GarminAccount, today = new Date()): Promise<string[]> {
	const garmin = await signIn(account);
	const save = saver(folder);

	for (const [name, path] of Object.entries(PROFILE)) await save(`profile/${name}.json`, await garmin.get(path));

	const activities = await listActivities(garmin);
	await save(GARMIN_ACTIVITY_LIST, json(activities));
	const kept = await keepActivities(activities, garmin, folder);

	const firstDay = earliestDay(activities, today);
	let spans = 0;
	for (const dataSet of DAILY_DATA_SETS) {
		for (const { from, to } of spansOf(dataSet, firstDay, today)) {
			const file = `daily/${dataSet.name}/${from}_${to}.json`;
			if (await completeSince(join(folder, file), to)) continue;
			await save(file, await garmin.get(dataSet.path(from, to)));
			spans += 1;
		}
	}

	return [
		`${activities.length} activities: ${kept.details} new, ${kept.files} activity files downloaded` +
			(kept.withoutFile ? ` (${kept.withoutFile} have none)` : ""),
		`Daily data from ${firstDay}: ${spans} spans fetched`,
		`Archived in ${folder}`,
	];
}

interface Garmin {
	/** The response's body, or null when Garmin has nothing (204, or 404 for a file) */
	get(path: string): Promise<Buffer | null>;
}

/** Swaps the API key for a bearer token (Garmin's last for a day) */
async function signIn({ origin, key }: GarminAccount): Promise<Garmin> {
	const response = await fetch(`${origin}${TOKEN_PATH}`, { method: "POST", headers: { Authorization: `ApiKey ${key}` } });
	if (!response.ok) throw new Error(`Garmin refused the API key (${response.status}): ${await response.text()}`);
	const token = (await response.text()).trim();
	const politely = spacedOut();

	return {
		async get(path) {
			const response = await politely(() => fetch(`${origin}${path}`, { headers: { Authorization: `Bearer ${token}` } }));
			if (response.status === 204 || response.status === 404) return null;
			if (!response.ok) throw new Error(`Garmin answered ${response.status} for ${path}: ${await response.text()}`);
			return Buffer.from(await response.arrayBuffer());
		},
	};
}

/** Gap between requests (tests set none), and how long to wait when Garmin asks for a pause without saying how long */
const REQUEST_GAP_MS = Number(process.env.GARMIN_REQUEST_GAP_MS ?? 600);
const PAUSE_MS = 60_000;
const ATTEMPTS = 5;

/** One request at a time, a little apart, waiting and retrying when Garmin is busy or asks us to slow down */
function spacedOut() {
	let last = 0;
	return async (request: () => Promise<Response>): Promise<Response> => {
		for (let attempt = 1; ; attempt++) {
			await sleep(last + REQUEST_GAP_MS - Date.now());
			last = Date.now();
			const response = await request();
			const busy = response.status === 429 || response.status >= 500;
			if (!busy) return response;
			if (attempt === ATTEMPTS) {
				throw new Error(`Garmin is still refusing requests (${response.status}). Run again later to carry on from here.`);
			}
			const retryAfter = Number(response.headers.get("retry-after"));
			const wait = Number.isFinite(retryAfter) && response.headers.has("retry-after") ? retryAfter * 1000 : PAUSE_MS * attempt;
			console.log(`Garmin answered ${response.status}: waiting ${Math.round(wait / 1000)} s`);
			await sleep(wait);
		}
	};
}

async function listActivities(garmin: Garmin): Promise<GarminActivity[]> {
	const activities: GarminActivity[] = [];
	for (let start = 0; ; start += ACTIVITIES_PER_PAGE) {
		const page = await garmin.get(
			`/activitylist-service/activities/search/activities?start=${start}&limit=${ACTIVITIES_PER_PAGE}`,
		);
		const batch: GarminActivity[] = page ? JSON.parse(page.toString()) : [];
		activities.push(...batch);
		if (batch.length < ACTIVITIES_PER_PAGE) return activities;
	}
}

/** Each activity's details and original file, unless already kept */
async function keepActivities(activities: GarminActivity[], garmin: Garmin, folder: string) {
	const save = saver(folder);
	const kept = { details: 0, files: 0, withoutFile: 0 };
	for (const { activityId: id } of activities) {
		if (!(await exists(join(folder, `activities/${id}.json`)))) {
			await save(`activities/${id}.json`, await garmin.get(`/activity-service/activity/${id}`));
			kept.details += 1;
		}
		const noFile = `activities/${id}.no-file`;
		if ((await exists(join(folder, `activities/${id}.zip`))) || (await exists(join(folder, noFile)))) continue;
		const file = await garmin.get(`/download-service/files/activity/${id}`);
		if (file) {
			await save(`activities/${id}.zip`, file);
			kept.files += 1;
		} else {
			// Entered by hand: nothing was recorded
			await save(noFile, Buffer.from(""));
			kept.withoutFile += 1;
		}
	}
	return kept;
}

/** The first day of the year the earliest activity was in (or of this year) */
function earliestDay(activities: GarminActivity[], today: Date): string {
	const first = activities.map(({ startTimeLocal }) => startTimeLocal).sort()[0] ?? today.toISOString();
	return `${first.slice(0, 4)}-01-01`;
}

/** The spans to ask for, from the first day to today: calendar years, or 28 days at a time */
function spansOf({ span }: DailyDataSet, firstDay: string, today: Date) {
	const spans: { from: string; to: string }[] = [];
	const end = today.toISOString().slice(0, 10);
	for (let from = firstDay; from <= end; ) {
		const to = span === "year" ? `${from.slice(0, 4)}-12-31` : dayAfter(from, 27);
		spans.push({ from, to });
		from = dayAfter(to, 1);
	}
	return spans;
}

const dayAfter = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

/** Fetched long enough after the span ended that nothing more will arrive */
async function completeSince(file: string, lastDay: string): Promise<boolean> {
	const saved = await stat(file).catch(() => undefined);
	return saved !== undefined && saved.mtimeMs >= Date.parse(lastDay) + (1 + SETTLING_DAYS) * DAY_MS;
}

/** Writes a file whole or not at all, so an interrupted run never leaves half a file */
function saver(folder: string) {
	return async (path: string, contents: Buffer | null) => {
		const file = join(folder, path);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(`${file}.partial`, contents ?? "null");
		await rename(`${file}.partial`, file);
	};
}

const json = (value: unknown) => Buffer.from(`${JSON.stringify(value, null, "\t")}\n`);

const exists = (file: string) =>
	access(file).then(
		() => true,
		() => false,
	);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
