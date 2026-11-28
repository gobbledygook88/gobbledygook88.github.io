/**
 * Uploads a folder of photos (and videos) into the site's media library.
 *
 *   pnpm upload-media <local folder> --folder walk-<slug> [--url https://marcusmo.co.uk] [--dry-run]
 *
 * Files the library already has (same bytes, wherever they are filed) are
 * skipped, so a run that stopped part-way can simply be run again. Signs in
 * with the EmDash CLI's saved login (`npx emdash login --url <site>`) or EMDASH_TOKEN.
 */
import { parseArgs } from "node:util";
import type { LocalFile } from "./local-files.ts";
import type { RetryNotice } from "./retry.ts";
import { Site } from "./site.ts";
import { type Outcome, type Reporter, uploadFolder } from "./upload-folder.ts";

const USAGE = `Usage: pnpm upload-media <local folder> --folder <media folder, e.g. walk-box-hill>
  --url <site>          default https://marcusmo.co.uk (or EMDASH_URL)
  --concurrency <n>     uploads at a time, default 3
  --attempts <n>        tries per file before giving up, default 6
  --dry-run             show what would be uploaded without uploading`;

function terminalReporter(dryRun: boolean): Reporter {
	let total = 0;
	let done = 0;
	const progress = () => `[${String(done).padStart(String(total).length)}/${total}]`;
	return {
		folder({ name }, created) {
			if (!created) console.log(`Into media folder ${name}`);
			else console.log(dryRun ? `Would create media folder ${name}` : `Created media folder ${name}`);
		},
		planned(count) {
			total = count;
			console.log(`${count} files\n`);
		},
		retrying(file: LocalFile, { error, attempt, attempts, delayMs }: RetryNotice) {
			console.log(`  ↻ ${file.filename}: ${error.message}; trying again in ${seconds(delayMs)} (${attempt + 1} of ${attempts})`);
		},
		finished(file: LocalFile, outcome: Outcome) {
			done++;
			console.log(`${progress()} ${describe(file, outcome)}`);
		},
	};
}

function describe(file: LocalFile, outcome: Outcome) {
	switch (outcome.kind) {
		case "uploaded":
			return `✓ ${file.filename} (${megabytes(outcome.size)})`;
		case "would upload":
			return `+ ${file.filename} would be uploaded (${megabytes(outcome.size)})`;
		case "skipped":
			return `· ${file.filename}: skipped, ${outcome.reason}`;
		case "failed":
			return `✗ ${file.filename}: ${outcome.reason}`;
	}
}

function summarise(outcomes: Outcome[], dryRun: boolean) {
	const count = (kind: Outcome["kind"]) => outcomes.filter((outcome) => outcome.kind === kind).length;
	const parts = [
		dryRun ? `${count("would upload")} to upload` : `${count("uploaded")} uploaded`,
		`${count("skipped")} skipped`,
		`${count("failed")} failed`,
	];
	console.log(`\n${parts.join(", ")}`);
	if (count("failed") > 0) console.log("Run the same command again to retry the failed files; uploaded ones will be skipped.");
}

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;

function positiveInteger(value: string, name: string) {
	const number = Number(value);
	if (!Number.isInteger(number) || number < 1) throw new Error(`--${name} must be a whole number above 0\n${USAGE}`);
	return number;
}

async function main() {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: {
			folder: { type: "string" },
			url: { type: "string", default: process.env.EMDASH_URL ?? "https://marcusmo.co.uk" },
			concurrency: { type: "string", default: "3" },
			attempts: { type: "string", default: "6" },
			"retry-delay-ms": { type: "string", default: "1000" },
			"dry-run": { type: "boolean", default: false },
		},
	});
	const [localFolder] = positionals;
	if (!localFolder || !values.folder || positionals.length > 1) throw new Error(USAGE);

	const site = await Site.connect(values.url);
	console.log(`Uploading ${localFolder} to ${site.origin}${values["dry-run"] ? " (dry run)" : ""}`);
	const dryRun = values["dry-run"];
	const { outcomes } = await uploadFolder(
		site,
		localFolder,
		{
			folderName: values.folder,
			concurrency: positiveInteger(values.concurrency, "concurrency"),
			dryRun,
			retry: {
				attempts: positiveInteger(values.attempts, "attempts"),
				baseDelayMs: Number(values["retry-delay-ms"]),
				maxDelayMs: 60_000,
			},
		},
		terminalReporter(dryRun),
	);
	const results = [...outcomes.values()];
	summarise(results, dryRun);
	if (results.some((outcome) => outcome.kind === "failed")) process.exitCode = 1;
}

main().catch((error: unknown) => {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
});
