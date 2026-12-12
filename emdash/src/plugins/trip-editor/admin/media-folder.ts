/**
 * Each walk and trip keeps its photos and route file in a media-library folder
 * of its own: walk-<slug> or travel-<slug>.
 */
import { createMediaFolder, fetchMediaFolders, fetchMediaList, type MediaItem } from "@emdash-cms/admin";

const FOLDER_PREFIX: Record<string, string> = { walks: "walk", travel: "travel" };
const PAGE_SIZE = 100;

export function mediaFolderName(collection: string, slug: unknown): string | undefined {
	const prefix = FOLDER_PREFIX[collection];
	if (!prefix || typeof slug !== "string" || !slug) return undefined;
	return `${prefix}-${slug}`;
}

export async function findMediaFolderId(name: string): Promise<string | undefined> {
	const { items } = await fetchMediaFolders({ search: name });
	return items.find((folder) => folder.name === name)?.id;
}

export async function findOrCreateMediaFolderId(name: string): Promise<string> {
	return (await findMediaFolderId(name)) ?? (await createMediaFolder(name)).id;
}

/** Every photo in a folder, a page at a time */
export async function photosInFolder(folderId: string): Promise<MediaItem[]> {
	const photos: MediaItem[] = [];
	let cursor: string | undefined;
	do {
		const page = await fetchMediaList({ folderId, mimeType: "image/", limit: PAGE_SIZE, cursor });
		photos.push(...page.items);
		cursor = page.nextCursor;
	} while (cursor);
	return photos;
}
