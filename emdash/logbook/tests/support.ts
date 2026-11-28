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
