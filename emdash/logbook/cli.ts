/**
 * The logbook's location history, kept in its own D1 database.
 *
 *   pnpm logbook update [<export>...] [--database local|staging|production]
 *
 * does everything: imports the exports given, looks new places up and builds
 * the page's data. Each step also runs on its own:
 *
 *   pnpm logbook import <export>... [--database …]
 *   pnpm logbook enrich [--database …]
 *   pnpm logbook build [--database …]
 *
 * An export is the phone's Timeline.json, a Google Takeout folder, a JSON
 * file of journeys added by hand (see src/logbook/manual.ts) or a Garmin
 * Connect archive, which
 *
 *   pnpm logbook garmin <archive folder>
 *
 * fills with everything in the Garmin account (only what's new each time),
 * with the Personal API key in GARMIN_PERSONAL_API_KEY. `enrich`
 * looks new places up on Google Places, with the key in GOOGLE_MAPS_API_KEY
 * (`pnpm logbook` reads it from logbook/.env), and works out their regions.
 * `build` writes the page's statistics and map layers into the site (or the
 * folder given with --site). The database defaults to the local one that
 * `wrangler dev` uses.
 */
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Source } from "../src/logbook/records.ts";
import { buildPageData } from "./build.ts";
import { DATABASES, type Database, type DatabaseName, executeSql, migrate } from "./database.ts";
import { enrichPlaces } from "./enrich.ts";
import { archiveGarmin } from "./garmin-archive.ts";
import { type ImportSummary, importSql } from "./import-sql.ts";
import { readExport } from "./read-exports.ts";

const USAGE = `Usage:
  pnpm logbook update [<Timeline.json, Takeout folder, Garmin archive or journeys file>...] [--database local|staging|production]
  pnpm logbook import <Timeline.json, Takeout folder, Garmin archive or journeys file>... [--database local|staging|production]
  pnpm logbook garmin <Garmin archive folder>
  pnpm logbook enrich [--database local|staging|production]
  pnpm logbook build [--database local|staging|production]`;

const SITE = fileURLToPath(new URL("..", import.meta.url));

const SOURCE_NAMES: Record<Source, string> = {
	google_takeout: "Google Takeout",
	google_timeline: "the phone's Timeline export",
	garmin: "the Garmin Connect archive",
	manual: "the journeys added by hand",
};

async function importExports(paths: string[], database: Database) {
	await migrate(database);
	for (const path of paths) {
		const history = await readExport(path);
		const { sql, summary } = importSql(history, new Date().toISOString(), basename(path));
		await executeSql(database, sql);
		console.log(`Imported ${describe(summary)} from ${SOURCE_NAMES[history.source]}${describeSpan(summary)}`);
	}
	console.log(`Into the ${database.name} logbook database`);
}

const describe = ({ visits, journeys, places }: ImportSummary) =>
	`${visits} visits, ${journeys} journeys and ${places} places`;

function describeSpan({ firstTime, lastTime }: ImportSummary) {
	if (!firstTime || !lastTime) return "";
	const date = (time: string) =>
		new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
	return `, ${date(firstTime)} to ${date(lastTime)}`;
}

async function main() {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: {
			database: { type: "string", default: "local" },
			"persist-to": { type: "string" },
			site: { type: "string", default: SITE },
		},
	});
	const [command, ...paths] = positionals;
	if (command === "garmin" && paths.length === 1) return archive(paths[0]);
	const name = values.database as DatabaseName;
	if (!DATABASES.includes(name)) throw new Error(`Unknown database "${name}".\n${USAGE}`);
	const database = { name, persistTo: values["persist-to"] };

	if (command === "update") {
		if (paths.length > 0) await importExports(paths, database);
		await enrich(database);
		return build(database, values.site);
	}
	if (command === "import" && paths.length > 0) return importExports(paths, database);
	if (command === "enrich" && paths.length === 0) return enrich(database);
	if (command === "build" && paths.length === 0) return build(database, values.site);
	throw new Error(USAGE);
}

async function build(database: Database, site: string) {
	for (const line of await buildPageData(database, site)) console.log(line);
}

async function archive(folder: string) {
	const key = process.env.GARMIN_PERSONAL_API_KEY;
	if (!key) throw new Error("Set GARMIN_PERSONAL_API_KEY to a Garmin Connect Personal API key");

	const origin = process.env.GARMIN_PERSONAL_API_BASE_URL ?? "https://personal.connectapi.garmin.com";
	for (const line of await archiveGarmin(folder, { origin, key })) console.log(line);
}

async function enrich(database: Database) {
	const key = process.env.GOOGLE_MAPS_API_KEY;
	if (!key) throw new Error("Set GOOGLE_MAPS_API_KEY (in emdash/logbook/.env) to look places up on Google Places");

	const origin = process.env.GOOGLE_PLACES_ORIGIN ?? "https://places.googleapis.com";
	for (const line of await enrichPlaces(database, { origin, key })) console.log(line);
	console.log(`In the ${database.name} logbook database`);
}

main().catch((error: Error) => {
	console.error(error.message);
	process.exitCode = 1;
});
