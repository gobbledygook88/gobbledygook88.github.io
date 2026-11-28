/**
 * The logbook's D1 database (binding LOGBOOK in wrangler.jsonc), reached
 * through wrangler so its sign-in and the config's database IDs are reused.
 */
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const site = fileURLToPath(new URL("..", import.meta.url));
const wrangler = join(site, "node_modules", ".bin", "wrangler");

export const DATABASES = ["local", "staging", "production"] as const;
export type DatabaseName = (typeof DATABASES)[number];

export interface Database {
	name: DatabaseName;
	/** Where wrangler keeps a local database (tests use a throwaway folder) */
	persistTo?: string;
}

function locationArgs({ name, persistTo }: Database): string[] {
	if (name === "production") return ["--env", "production", "--remote"];
	if (name === "staging") return ["--remote"];
	return ["--local", ...(persistTo ? ["--persist-to", persistTo] : [])];
}

async function wranglerD1(args: string[]): Promise<string> {
	try {
		const { stdout } = await run(wrangler, ["d1", ...args], { cwd: site, maxBuffer: 256 * 1024 * 1024 });
		return stdout;
	} catch (error) {
		const { stdout, stderr } = error as { stdout?: string; stderr?: string };
		throw new Error(`wrangler d1 ${args[0]} failed:\n${stdout ?? ""}${stderr ?? ""}`);
	}
}

export async function migrate(database: Database) {
	await wranglerD1(["migrations", "apply", "LOGBOOK", ...locationArgs(database), "-y"]);
}

export async function queryRows<Row>(database: Database, sql: string): Promise<Row[]> {
	const output = await wranglerD1(["execute", "LOGBOOK", ...locationArgs(database), "--json", "--command", sql]);
	return JSON.parse(output)[0].results;
}

/**
 * Below this size, statements go straight to D1's query API. Larger SQL goes
 * through wrangler's file import, which handles any size but takes tens of
 * seconds even for a few statements.
 */
const DIRECT_SQL_BYTES = 64 * 1024;

export async function executeSql(database: Database, sql: string) {
	if (Buffer.byteLength(sql) < DIRECT_SQL_BYTES) {
		await wranglerD1(["execute", "LOGBOOK", ...locationArgs(database), "--command", sql, "-y"]);
		return;
	}
	const folder = await mkdtemp(join(tmpdir(), "logbook-sql-"));
	const file = join(folder, "statements.sql");
	try {
		await writeFile(file, sql);
		await wranglerD1(["execute", "LOGBOOK", ...locationArgs(database), "--file", file, "-y"]);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
}
