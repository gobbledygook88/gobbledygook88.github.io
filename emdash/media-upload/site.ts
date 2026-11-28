/**
 * The site's media API, as used by the uploader: signing in with the EmDash
 * CLI's saved login, reading the library, finding the folder and uploading.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SignInError, TransientError } from "./retry.ts";

export interface LibraryItem {
	id: string;
	filename: string;
	size: number | null;
	contentHash: string | null;
	folderId: string | null;
}

export interface Folder {
	id: string;
	name: string;
}

export interface Upload {
	bytes: Uint8Array<ArrayBuffer>;
	filename: string;
	mimeType: string;
	folderId: string;
	width?: number;
	height?: number;
	/** A PNG of at most 64×64 pixels; without it the site decodes the whole photo for its placeholder */
	thumbnail?: Uint8Array<ArrayBuffer>;
}

export interface UploadResult {
	item: LibraryItem;
	/** The site already had a file with these bytes and returned it instead */
	deduplicated: boolean;
}

/** Statuses worth retrying: timeouts, rate limits, and the site or Cloudflare failing */
const TRANSIENT_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 530]);
const REQUEST_TIMEOUT_MS = 120_000;

interface SavedLogin {
	accessToken: string;
	refreshToken?: string;
	expiresAt?: string;
}

export class Site {
	readonly origin: string;
	private accessToken: string;
	private readonly refreshToken?: string;
	private refreshing?: Promise<void>;

	private constructor(origin: string, login: SavedLogin) {
		this.origin = origin;
		this.accessToken = login.accessToken;
		this.refreshToken = login.refreshToken;
	}

	/**
	 * Signs in with EMDASH_TOKEN (an API token from the admin), or else the login
	 * that `npx emdash login --url <site>` saved in ~/.config/emdash/auth.json.
	 */
	static async connect(url: string): Promise<Site> {
		const origin = new URL(url).origin;
		const token = process.env.EMDASH_TOKEN;
		if (token) return new Site(origin, { accessToken: token });

		const login = readSavedLogins()[origin];
		if (!login?.accessToken) throw new SignInError(`Not signed in to ${origin}. ${signInHint(origin)}`);
		const site = new Site(origin, login);
		if (login.expiresAt && new Date(login.expiresAt) <= new Date()) await site.refreshSignIn();
		return site;
	}

	/** Every item in the media library, a page at a time */
	async library(): Promise<LibraryItem[]> {
		const items: LibraryItem[] = [];
		let cursor: string | undefined;
		do {
			const query = new URLSearchParams({ limit: "100", ...(cursor ? { cursor } : {}) });
			const page = await this.json<{ items: LibraryItem[]; nextCursor?: string }>("GET", `/media?${query}`);
			items.push(...page.items);
			cursor = page.nextCursor;
		} while (cursor);
		return items;
	}

	async folders(): Promise<Folder[]> {
		const folders: Folder[] = [];
		let cursor: string | undefined;
		do {
			const query = new URLSearchParams({ limit: "100", ...(cursor ? { cursor } : {}) });
			const page = await this.json<{ items: Folder[]; nextCursor?: string }>("GET", `/media/folders?${query}`);
			folders.push(...page.items);
			cursor = page.nextCursor;
		} while (cursor);
		return folders;
	}

	async createFolder(name: string): Promise<Folder> {
		const { item } = await this.json<{ item: Folder }>("POST", "/media/folders", JSON.stringify({ name }), {
			"Content-Type": "application/json",
		});
		return item;
	}

	/** One request per file, with the dimensions and thumbnail the admin would send */
	async upload(upload: Upload): Promise<UploadResult> {
		const form = new FormData();
		form.append("file", new Blob([upload.bytes], { type: upload.mimeType }), upload.filename);
		form.append("folderId", upload.folderId);
		form.append("deduplicate", "true");
		if (upload.width && upload.height) {
			form.append("width", String(upload.width));
			form.append("height", String(upload.height));
		}
		if (upload.thumbnail) form.append("thumbnail", new Blob([upload.thumbnail], { type: "image/png" }), "thumbnail.png");
		const { item, deduplicated } = await this.json<{ item: LibraryItem; deduplicated?: boolean }>("POST", "/media", form);
		return { item, deduplicated: deduplicated === true };
	}

	private async json<T>(method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}): Promise<T> {
		let response = await this.send(method, path, body, headers);
		if (response.status === 401 && this.refreshToken) {
			await this.refreshSignIn();
			response = await this.send(method, path, body, headers);
		}
		if (response.status === 401) throw new SignInError(`The site refused the sign-in. ${signInHint(this.origin)}`);
		if (!response.ok) throw await responseError(response);
		return ((await response.json()) as { data: T }).data;
	}

	private async send(method: string, path: string, body: BodyInit | undefined, headers: Record<string, string>) {
		try {
			return await fetch(`${this.origin}/_emdash/api${path}`, {
				method,
				body,
				headers: {
					Accept: "application/json",
					Authorization: `Bearer ${this.accessToken}`,
					// EmDash's CSRF check for API writes
					"X-EmDash-Request": "1",
					Origin: this.origin,
					...headers,
				},
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
		} catch (error) {
			const reason = error instanceof Error ? (error.cause instanceof Error ? error.cause.message : error.message) : error;
			throw new TransientError(`couldn't reach the site (${reason})`);
		}
	}

	/** Swaps the refresh token for a new access token, once even if several uploads hit a 401 together */
	private refreshSignIn(): Promise<void> {
		this.refreshing ??= this.requestNewAccessToken().finally(() => {
			this.refreshing = undefined;
		});
		return this.refreshing;
	}

	private async requestNewAccessToken() {
		if (!this.refreshToken) throw new SignInError(`The sign-in has expired. ${signInHint(this.origin)}`);
		const response = await fetch(`${this.origin}/_emdash/api/oauth/token/refresh`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ grant_type: "refresh_token", refresh_token: this.refreshToken }),
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		if (!response.ok) throw new SignInError(`The sign-in has expired. ${signInHint(this.origin)}`);
		const json = (await response.json()) as { data?: TokenResponse } & TokenResponse;
		const tokens = json.data?.access_token ? json.data : json;
		this.accessToken = tokens.access_token;
		const expiresAt = new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000).toISOString();
		saveLogin(this.origin, { accessToken: tokens.access_token, expiresAt, refreshToken: tokens.refresh_token });
	}
}

interface TokenResponse {
	access_token: string;
	refresh_token?: string;
	expires_in?: number;
}

async function responseError(response: Response): Promise<Error> {
	const text = await response.text().catch(() => "");
	let message = text.trim().replace(/\s+/g, " ").slice(0, 200) || response.statusText;
	try {
		const { error } = JSON.parse(text) as { error?: { code?: string; message?: string } };
		if (error?.message) message = error.code ? `${error.code}: ${error.message}` : error.message;
	} catch {
		// Cloudflare's own error pages are HTML
	}
	const description = `${response.status} ${message}`;
	if (!TRANSIENT_STATUSES.has(response.status)) return new Error(description);
	return new TransientError(description, retryAfterMs(response.headers.get("Retry-After")));
}

function retryAfterMs(header: string | null): number | undefined {
	if (header === null) return undefined;
	const seconds = Number(header);
	if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
	const date = Date.parse(header);
	return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

const signInHint = (origin: string) => `Sign in with: npx emdash login --url ${origin}`;

const authFile = () => join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "emdash", "auth.json");

function readSavedLogins(): Record<string, SavedLogin> {
	const path = authFile();
	return existsSync(path) ? JSON.parse(readFileSync(path, "utf-8")) : {};
}

/** Keeps the EmDash CLI's saved login current, as the CLI itself does after a refresh */
function saveLogin(origin: string, login: SavedLogin) {
	if (process.env.EMDASH_TOKEN) return;
	const logins = readSavedLogins();
	const saved = logins[origin];
	logins[origin] = { ...saved, ...login, refreshToken: login.refreshToken ?? saved?.refreshToken };
	const path = authFile();
	const temporary = `${path}.${process.pid}.tmp`;
	writeFileSync(temporary, JSON.stringify(logins, null, "\t"), { mode: 0o600 });
	renameSync(temporary, path);
}
