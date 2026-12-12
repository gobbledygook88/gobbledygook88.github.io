/** Loads the photos in a walk's or trip's media folder for a photo view. */
import type { MediaItem } from "@emdash-cms/admin";
import * as React from "react";
import { findMediaFolderId, photosInFolder } from "./media-folder";

export type FolderPhotos = { status: "loading" } | { status: "ready"; photos: MediaItem[] } | { status: "failed" };

/**
 * `photos` is empty when there's no folder name (the entry has no slug yet) or
 * the folder doesn't exist yet: the photos simply haven't been uploaded.
 */
export function useFolderPhotos(folderName: string | undefined): FolderPhotos {
	const [state, setState] = React.useState<FolderPhotos>({ status: "loading" });

	React.useEffect(() => {
		let cancelled = false;
		setState({ status: "loading" });
		const load = async () => {
			const folderId = folderName ? await findMediaFolderId(folderName) : undefined;
			return folderId ? photosInFolder(folderId) : [];
		};
		load().then(
			(photos) => !cancelled && setState({ status: "ready", photos }),
			() => !cancelled && setState({ status: "failed" }),
		);
		return () => {
			cancelled = true;
		};
	}, [folderName]);

	return state;
}
