/**
 * Uploads a local folder into one media-library folder: skips files the
 * library already has, uploads the rest a few at a time, retrying transient
 * failures, and reports what happened to each file.
 */
import { filesIn, imageDetails, type LocalFile, readContents } from "./local-files.ts";
import { Cooldown, type RetryNotice, type RetryPolicy, SignInError, withRetries } from "./retry.ts";
import type { Folder, LibraryItem, Site } from "./site.ts";

/** EmDash's default upload limit */
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export interface UploadOptions {
	folderName: string;
	concurrency: number;
	retry: RetryPolicy;
	dryRun: boolean;
}

export type Outcome =
	| { kind: "uploaded"; size: number }
	| { kind: "would upload"; size: number }
	| { kind: "skipped"; reason: string }
	| { kind: "failed"; reason: string };

export interface Reporter {
	folder(folder: Folder, created: boolean): void;
	planned(total: number): void;
	retrying(file: LocalFile, notice: RetryNotice): void;
	finished(file: LocalFile, outcome: Outcome): void;
}

export async function uploadFolder(site: Site, localFolder: string, options: UploadOptions, report: Reporter) {
	const files = await filesIn(localFolder);
	const folder = await findOrCreateFolder(site, options, report);
	const known = new KnownFiles(await site.library(), await site.folders(), folder);
	const cooldown = new Cooldown();
	const outcomes = new Map<LocalFile, Outcome>();

	report.planned(files.length);

	async function uploadOne(file: LocalFile): Promise<Outcome> {
		if (!file.mimeType) return { kind: "skipped", reason: "not a type the media library accepts" };
		const { bytes, contentHash } = await readContents(file);
		const duplicate = known.duplicateOf(contentHash, file.filename, bytes.byteLength);
		if (duplicate) return { kind: "skipped", reason: duplicate };
		known.claim(contentHash, file.filename);
		if (bytes.byteLength > MAX_UPLOAD_BYTES) return { kind: "failed", reason: "larger than the 50 MB upload limit" };
		if (options.dryRun) return { kind: "would upload", size: bytes.byteLength };

		const details = await imageDetails(bytes, file.mimeType);
		const upload = { bytes, filename: file.filename, mimeType: file.mimeType, folderId: folder.id, ...details };
		const { item, deduplicated } = await withRetries(() => site.upload(upload), options.retry, cooldown, (notice) =>
			report.retrying(file, notice),
		);
		if (deduplicated) return { kind: "skipped", reason: `already in the library ${known.whereIs(item)}` };
		return { kind: "uploaded", size: bytes.byteLength };
	}

	let stopped: SignInError | undefined;
	const queue = [...files];
	async function worker() {
		for (let file = queue.shift(); file && !stopped; file = queue.shift()) {
			const outcome = await uploadOne(file).catch((error: unknown): Outcome => {
				if (error instanceof SignInError) stopped ??= error;
				return { kind: "failed", reason: error instanceof Error ? error.message : String(error) };
			});
			outcomes.set(file, outcome);
			report.finished(file, outcome);
		}
	}
	await Promise.all(Array.from({ length: Math.max(1, options.concurrency) }, worker));
	if (stopped) throw stopped;

	return { folder, files, outcomes };
}

async function findOrCreateFolder(site: Site, { folderName, dryRun }: UploadOptions, report: Reporter) {
	const existing = (await site.folders()).find((folder) => folder.name === folderName);
	if (existing) {
		report.folder(existing, false);
		return existing;
	}
	const folder = dryRun ? { id: "(new)", name: folderName } : await site.createFolder(folderName);
	report.folder(folder, true);
	return folder;
}

/** What the library holds, and what this run has already taken, to spot files that are already there */
class KnownFiles {
	private readonly byHash = new Map<string, LibraryItem>();
	private readonly inFolder = new Map<string, LibraryItem>();
	private readonly folderNames: Map<string, string>;
	private readonly claimed = new Map<string, string>();
	private readonly folder: Folder;

	constructor(library: LibraryItem[], folders: Folder[], folder: Folder) {
		this.folder = folder;
		this.folderNames = new Map(folders.map(({ id, name }) => [id, name]));
		for (const item of library) {
			if (item.contentHash && !this.byHash.has(item.contentHash)) this.byHash.set(item.contentHash, item);
			if (item.folderId === folder.id) this.inFolder.set(item.filename, item);
		}
	}

	/** Why this file needn't be uploaded, if it needn't */
	duplicateOf(contentHash: string, filename: string, size: number): string | undefined {
		const sameBytes = this.byHash.get(contentHash);
		if (sameBytes) {
			const name = sameBytes.filename === filename ? "" : ` as ${sameBytes.filename}`;
			return `already in the library${name} ${this.whereIs(sameBytes)}`;
		}
		// Files over 8 MB uploaded through the admin may have no stored hash
		const sameName = this.inFolder.get(filename);
		if (sameName && !sameName.contentHash && sameName.size === size) return `already in ${this.folder.name}`;
		const twin = this.claimed.get(contentHash);
		if (twin) return `the same file as ${twin}`;
		return undefined;
	}

	claim(contentHash: string, filename: string) {
		this.claimed.set(contentHash, filename);
	}

	whereIs(item: LibraryItem) {
		if (!item.folderId) return "(unfiled)";
		return `(in ${this.folderNames.get(item.folderId) ?? (item.folderId === this.folder.id ? this.folder.name : "another folder")})`;
	}
}
