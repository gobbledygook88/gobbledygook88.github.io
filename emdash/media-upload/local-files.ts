/**
 * The photos and videos in a local folder, ready to upload: their bytes,
 * content hash (the same SHA-1 EmDash stores) and, for images, the upright
 * dimensions and a small thumbnail.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import sharp from "sharp";

/** The types EmDash's media library accepts, by file extension */
const MIME_TYPES: Record<string, string> = {
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".png": "image/png",
	".gif": "image/gif",
	".webp": "image/webp",
	".avif": "image/avif",
	".mp4": "video/mp4",
	".mov": "video/quicktime",
	".webm": "video/webm",
	".m4a": "audio/mp4",
	".mp3": "audio/mpeg",
	".pdf": "application/pdf",
};

const THUMBNAIL_MAX_DIMENSION = 64;

export interface LocalFile {
	filename: string;
	path: string;
	mimeType?: string;
}

/** Files directly inside the folder (not its subfolders), by name; hidden files are left out */
export async function filesIn(folder: string): Promise<LocalFile[]> {
	const entries = await readdir(folder, { withFileTypes: true });
	return entries
		.filter((entry) => entry.isFile() && !entry.name.startsWith("."))
		.map((entry) => ({
			filename: entry.name,
			path: join(folder, entry.name),
			mimeType: MIME_TYPES[extname(entry.name).toLowerCase()],
		}))
		.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true }));
}

export async function readContents(file: LocalFile) {
	const bytes = new Uint8Array(await readFile(file.path));
	return { bytes, contentHash: `sha1:${createHash("sha1").update(bytes).digest("hex")}` };
}

/**
 * Dimensions as the photo is shown (EXIF rotation applied, as a browser does)
 * and a PNG thumbnail for the site's blurred placeholder. Unreadable images get neither.
 */
export async function imageDetails(bytes: Uint8Array, mimeType: string) {
	if (!mimeType.startsWith("image/")) return {};
	try {
		const metadata = await sharp(bytes).metadata();
		const { width, height } = metadata.autoOrient ?? metadata;
		const thumbnail = await sharp(bytes)
			.rotate()
			.resize(THUMBNAIL_MAX_DIMENSION, THUMBNAIL_MAX_DIMENSION, { fit: "inside" })
			.flatten({ background: "#ffffff" })
			.png()
			.toBuffer();
		return { width, height, thumbnail: new Uint8Array(thumbnail) };
	} catch {
		return {};
	}
}
