import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const site = fileURLToPath(new URL("../..", import.meta.url));
const TOKEN = "ec_pat_test";

export interface StoredMedia {
	id: string;
	filename: string;
	size: number;
	contentHash: string;
	folderId: string | null;
	width: number | null;
	height: number | null;
	/** Dimensions of the thumbnail sent with the upload, if one was */
	thumbnail: { width: number; height: number } | null;
}

type Failure = { status: number; headers?: Record<string, string>; body?: string };

/**
 * Stands in for the site's media API: the folder and media endpoints the
 * uploader uses, with uploads that can be made to fail.
 */
export class FakeSite {
	readonly folders: { id: string; name: string }[] = [];
	readonly media: StoredMedia[] = [];
	private failures: Failure[] = [];
	private failingFiles = new Map<string, Failure>();
	private server = createServer((request, response) => {
		this.handle(request, response).catch((error) => {
			response.writeHead(500).end(String(error));
		});
	});
	url = "";

	async start() {
		await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
		this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
		return this;
	}

	stop() {
		return new Promise<void>((resolve) => this.server.close(() => resolve()));
	}

	/** The next uploads, whatever the file, get these responses */
	failNextUploads(...failures: Failure[]) {
		this.failures.push(...failures);
	}

	/** Every upload of this file gets this response, until `recover` */
	keepFailing(filename: string, failure: Failure) {
		this.failingFiles.set(filename, failure);
	}

	recover() {
		this.failingFiles.clear();
	}

	addFolder(name: string) {
		const folder = { id: `folder-${this.folders.length + 1}`, name };
		this.folders.push(folder);
		return folder;
	}

	addMedia(filename: string, bytes: Uint8Array, folderId: string | null) {
		this.media.push(storedMedia(`existing-${this.media.length + 1}`, filename, bytes, folderId, null, null, null));
	}

	inFolder(name: string) {
		const folder = this.folders.find((candidate) => candidate.name === name);
		return this.media.filter((item) => folder && item.folderId === folder.id);
	}

	private async handle(request: IncomingMessage, response: ServerResponse) {
		const url = new URL(request.url ?? "/", this.url);
		const send = (status: number, body: unknown) =>
			response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));

		if (request.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: { code: "UNAUTHORIZED" } });
		if (request.method !== "GET" && request.headers["x-emdash-request"] !== "1") return send(403, { error: { code: "CSRF" } });

		if (request.method === "GET" && url.pathname === "/_emdash/api/media/folders") {
			return send(200, { data: page(this.folders, url) });
		}
		if (request.method === "POST" && url.pathname === "/_emdash/api/media/folders") {
			const { name } = JSON.parse(await readBody(request).then(String));
			return send(201, { data: { item: this.addFolder(name) } });
		}
		if (request.method === "GET" && url.pathname === "/_emdash/api/media") {
			return send(200, { data: page(this.media, url) });
		}
		if (request.method === "POST" && url.pathname === "/_emdash/api/media") {
			const form = await new Response(await readBody(request), {
				headers: { "Content-Type": request.headers["content-type"] ?? "" },
			}).formData();
			const file = form.get("file") as File;
			const failure = this.failures.shift() ?? this.failingFiles.get(file.name);
			if (failure) {
				return response.writeHead(failure.status, failure.headers).end(failure.body ?? "<html>Error 1102</html>");
			}
			const bytes = new Uint8Array(await file.arrayBuffer());
			const contentHash = hash(bytes);
			const existing = this.media.find((item) => item.contentHash === contentHash);
			if (existing && form.get("deduplicate") === "true") return send(200, { data: { item: existing, deduplicated: true } });
			const thumbnail = form.get("thumbnail") as File | null;
			const thumbnailSize = thumbnail ? await sharp(new Uint8Array(await thumbnail.arrayBuffer())).metadata() : null;
			const item = storedMedia(
				`uploaded-${this.media.length + 1}`,
				file.name,
				bytes,
				String(form.get("folderId")),
				Number(form.get("width")) || null,
				Number(form.get("height")) || null,
				thumbnailSize && { width: thumbnailSize.width, height: thumbnailSize.height },
			);
			this.media.push(item);
			return send(201, { data: { item } });
		}
		send(404, { error: { code: "NOT_FOUND" } });
	}
}

function storedMedia(
	id: string,
	filename: string,
	bytes: Uint8Array,
	folderId: string | null,
	width: number | null,
	height: number | null,
	thumbnail: StoredMedia["thumbnail"],
): StoredMedia {
	return { id, filename, size: bytes.byteLength, contentHash: hash(bytes), folderId, width, height, thumbnail };
}

/** Cursor pages of two, so tests cover reading past the first page */
function page<T>(items: T[], url: URL) {
	const start = Number(url.searchParams.get("cursor") ?? 0);
	const end = start + Math.min(2, Number(url.searchParams.get("limit") ?? 50));
	return { items: items.slice(start, end), ...(end < items.length ? { nextCursor: String(end) } : {}) };
}

const hash = (bytes: Uint8Array) => `sha1:${createHash("sha1").update(bytes).digest("hex")}`;

async function readBody(request: IncomingMessage) {
	const chunks: Buffer[] = [];
	for await (const chunk of request) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks);
}

/** A JPEG of one colour; `orientation` 6 stores it on its side, as phones do */
export async function photo(colour: string, { width = 40, height = 30, orientation = 1 } = {}) {
	const image = sharp({ create: { width, height, channels: 3, background: colour } }).jpeg();
	return new Uint8Array(await image.withMetadata({ orientation }).toBuffer());
}

export async function folderOf(files: Record<string, Uint8Array | string>) {
	const folder = await mkdtemp(join(tmpdir(), "upload-media-test-"));
	for (const [name, contents] of Object.entries(files)) await writeFile(join(folder, name), contents);
	return folder;
}

/** Runs `pnpm upload-media`; resolves with what it printed and its exit code */
export function uploadMedia(fake: FakeSite, args: string[]): Promise<{ output: string; exitCode: number }> {
	return new Promise((resolve) => {
		execFile(
			"node",
			["media-upload/cli.ts", ...args, "--url", fake.url, "--retry-delay-ms", "5"],
			{ cwd: site, env: { ...process.env, EMDASH_TOKEN: TOKEN } },
			(error, stdout, stderr) => resolve({ output: stdout + stderr, exitCode: error ? Number(error.code ?? 1) : 0 }),
		);
	});
}
