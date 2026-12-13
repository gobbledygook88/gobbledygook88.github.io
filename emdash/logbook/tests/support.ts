import { execFile } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const site = fileURLToPath(new URL("../..", import.meta.url));
const wrangler = join(site, "node_modules", ".bin", "wrangler");

export const fixture = (name: string) => fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));

/** A fresh, empty local logbook database: the folder wrangler keeps it in */
export const newDatabase = () => mkdtemp(join(tmpdir(), "logbook-test-"));

/** Runs `pnpm logbook import` into the local database; resolves with what it printed */
export const importInto = (database: string, path: string) => logbook(["import", path, "--persist-to", database]);

/** A fresh, empty folder, e.g. to stand in for the site the page data is written into */
export const newFolder = () => mkdtemp(join(tmpdir(), "logbook-site-"));

/** Runs `pnpm logbook update`, writing the page's data into `site` */
export const update = (database: string, google: { origin: string; key: string }, exports: string[], site: string) =>
	logbook(["update", ...exports, "--persist-to", database, "--site", site], {
		GOOGLE_PLACES_ORIGIN: google.origin,
		GOOGLE_MAPS_API_KEY: google.key,
	});

/** Runs `pnpm logbook enrich` against a fake Google Places */
export const enrich = (database: string, google: { origin: string; key: string }) =>
	logbook(["enrich", "--persist-to", database], { GOOGLE_PLACES_ORIGIN: google.origin, GOOGLE_MAPS_API_KEY: google.key });

async function logbook(args: string[], env: Record<string, string> = {}): Promise<string> {
	try {
		const { stdout } = await run("node", ["logbook/cli.ts", ...args], {
			cwd: site,
			// Never a real key from the developer's shell
			env: { ...process.env, GOOGLE_MAPS_API_KEY: "", ...env },
		});
		return stdout;
	} catch (error) {
		const { stderr, stdout } = error as { stderr: string; stdout: string };
		throw new Error(`${stdout}\n${stderr}`);
	}
}

export async function query(database: string, sql: string): Promise<Record<string, unknown>[]> {
	const { stdout } = await run(
		wrangler,
		["d1", "execute", "LOGBOOK", "--local", "--persist-to", database, "--json", "--command", sql],
		{ cwd: site },
	);
	return JSON.parse(stdout)[0].results;
}

interface FakePlace {
	name: string;
	types: readonly string[];
	city: string;
	region: string;
	country: string;
	countryCode: string;
}

export interface FakePlaces {
	origin: string;
	key: string;
	/** Each Place Details request: the place ID and the fields asked for */
	requests: { id: string; fields: string[] }[];
	close(): Promise<void>;
}

/**
 * A stand-in for Places API (New) Place Details. Each place answers with its
 * details, or with an HTTP status (404 unknown, 429 over quota). Places not
 * listed are unknown. Like Google, it returns only the fields asked for.
 */
export async function startFakePlaces(places: Record<string, FakePlace | number>): Promise<FakePlaces> {
	const key = "test-key";
	const requests: FakePlaces["requests"] = [];

	const server = createServer((request, response) => {
		const id = decodeURIComponent(new URL(request.url ?? "", "http://fake").pathname.replace("/v1/places/", ""));
		const fields = String(request.headers["x-goog-fieldmask"] ?? "").split(",");
		const place = places[id] ?? 404;
		const reply = (status: number, body: unknown) => {
			response.writeHead(status, { "content-type": "application/json" });
			response.end(JSON.stringify(body));
		};

		if (request.headers["x-goog-api-key"] !== key) return reply(403, { error: { code: 403, status: "PERMISSION_DENIED" } });
		requests.push({ id, fields });
		if (typeof place === "number") return reply(place, { error: { code: place, message: `Fake error ${place}` } });

		const details: Record<string, unknown> = {
			id,
			displayName: { text: place.name, languageCode: "en" },
			types: place.types,
			addressComponents: [
				{ longText: place.city, shortText: place.city, types: ["locality", "political"] },
				{ longText: place.region, shortText: place.region, types: ["administrative_area_level_1", "political"] },
				{ longText: place.country, shortText: place.countryCode, types: ["country", "political"] },
			],
		};
		reply(200, Object.fromEntries(Object.entries(details).filter(([field]) => fields.includes(field))));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

	return {
		origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
		key,
		requests,
		close: () => new Promise((resolve) => server.close(() => resolve())),
	};
}

/** Runs `pnpm logbook garmin`, keeping the archive in `folder`; resolves with what it printed */
export const archiveGarmin = (folder: string, garmin: { origin: string; key: string }) =>
	logbook(["garmin", folder], {
		GARMIN_PERSONAL_API_BASE_URL: garmin.origin,
		GARMIN_PERSONAL_API_KEY: garmin.key,
		GARMIN_REQUEST_GAP_MS: "0",
	});

export interface FakeGarmin {
	origin: string;
	key: string;
	/** The path of each data request (not the token exchange) */
	requests: string[];
	close(): Promise<void>;
}

/**
 * A stand-in for Garmin's Personal API: swaps the key for a token, lists the
 * activities a page at a time, and answers everything else with what was
 * asked for. Paths in `busy` answer 429 the first time they're asked for.
 */
export async function startFakeGarmin(
	activities: { activityId: number; startTimeLocal: string }[],
	{ busy = [] }: { busy?: string[] } = {},
): Promise<FakeGarmin> {
	const key = "test-garmin-key";
	const token = "test-token";
	const requests: string[] = [];
	const refused = new Set<string>();

	const server = createServer((request, response) => {
		const url = new URL(request.url ?? "", "http://fake");
		const reply = (status: number, body: string | Buffer, headers: Record<string, string> = {}) => {
			response.writeHead(status, headers);
			response.end(body);
		};

		if (url.pathname.endsWith("/personal-api-key/token")) {
			return request.headers.authorization === `ApiKey ${key}` ? reply(200, token) : reply(401, "Bad key");
		}
		if (request.headers.authorization !== `Bearer ${token}`) return reply(401, "No token");
		const path = `${url.pathname}${url.search}`;
		requests.push(path);
		if (busy.includes(path) && !refused.has(path)) {
			refused.add(path);
			return reply(429, "Slow down", { "retry-after": "0" });
		}

		if (url.pathname.endsWith("/activities/search/activities")) {
			const start = Number(url.searchParams.get("start"));
			const limit = Number(url.searchParams.get("limit"));
			return reply(200, JSON.stringify(activities.slice(start, start + limit)));
		}
		const download = url.pathname.match(/\/download-service\/files\/activity\/(\d+)$/);
		if (download) return reply(200, Buffer.from(`zip of ${download[1]}`));
		reply(200, JSON.stringify({ path }));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

	return {
		origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
		key,
		requests,
		close: () => new Promise((resolve) => server.close(() => resolve())),
	};
}
