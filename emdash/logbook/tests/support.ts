import { execFile } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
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
export async function importInto(database: string, path: string): Promise<string> {
	try {
		const { stdout } = await run("node", ["logbook/cli.ts", "import", path, "--persist-to", database], { cwd: site });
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
