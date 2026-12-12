/** What a photo view says while its media folder loads, or when it has nothing to show. */
import type { FolderPhotos } from "./use-folder-photos";

export function FolderState({ folder, folderName }: { folder: FolderPhotos; folderName: string | undefined }) {
	if (folder.status === "loading") return <p>Loading photos…</p>;
	if (folder.status === "failed") return <p role="alert">The photos couldn't be loaded. Close this and try again.</p>;
	if (!folderName) return <p>Save the entry with a slug first: its photos go in a folder named after it.</p>;
	if (folder.photos.length === 0) {
		return (
			<p>
				No photos in the media folder {folderName} yet. Upload them there (in the media library, or with{" "}
				<code>pnpm upload-media</code>), then open this again.
			</p>
		);
	}
	return null;
}
