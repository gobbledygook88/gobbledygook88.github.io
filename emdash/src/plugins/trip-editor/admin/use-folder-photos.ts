/** Loads the photos in a walk's or trip's media folder for a photo view. */
import type { MediaItem } from "@emdash-cms/admin";
import * as React from "react";
import { findMediaFolderId, mediaFolderName, photosInFolder } from "./media-folder";

export type FolderPhotos =
	| { status: "loading"; folderName?: string }
	| { status: "ready"; folderName?: string; photos: MediaItem[] }
	| { status: "failed"; folderName?: string };

/** `photos` is empty when the folder doesn't exist yet: the photos simply haven't been uploaded. */
export function useFolderPhotos(collection: string, slug: unknown): FolderPhotos {
	const folderName = mediaFolderName(collection, slug);
	const [state, setState] = React.useState<FolderPhotos>({ status: "loading", folderName });

	React.useEffect(() => {
		let cancelled = false;
		setState({ status: "loading", folderName });
		const load = async () => {
			const folderId = folderName ? await findMediaFolderId(folderName) : undefined;
			return folderId ? photosInFolder(folderId) : [];
		};
		load().then(
			(photos) => !cancelled && setState({ status: "ready", folderName, photos }),
			() => !cancelled && setState({ status: "failed", folderName }),
		);
		return () => {
			cancelled = true;
		};
	}, [folderName]);

	return state;
}
