/**
 * A panel in the walk/trip editor's sidebar for picking the photos a post will
 * use, before writing it. It opens the entry's media folder full screen, in
 * the order the photos were taken; tapping a photo picks it.
 *
 * Picked photos are those in the `photo_shortlist` field plus those already in
 * a waypoint (see photo-shortlist.ts). Closing it puts whichever of the two
 * fields changed back into the form, which is saved as usual.
 */
import type { ContentEditorPanelContext } from "@emdash-cms/admin";
import { Button } from "@cloudflare/kumo";
import { useDraftSnapshot, useFieldsEditor } from "./editor-draft";
import { FullScreenDialog } from "./FullScreenDialog";
import { mediaFolderName } from "./media-folder";
import { PhotoCuller, type PhotoSelection } from "./PhotoCuller";
import { pickedSummary, SHORTLIST_FIELD, shortlistFrom } from "./photo-shortlist";
import { waypointsFrom } from "./waypoints";
import "./trip-editor.css";

export function PhotosPanel({ collection, editorDraft }: ContentEditorPanelContext) {
	const draft = useDraftSnapshot(editorDraft);
	const { editing, open, close, problem } = useFieldsEditor<PhotoSelection>(editorDraft, {
		read: (fields) => ({ shortlist: shortlistFrom(fields[SHORTLIST_FIELD]), waypoints: waypointsFrom(fields.waypoints) }),
		toFields: ({ shortlist, waypoints }) => ({ [SHORTLIST_FIELD]: shortlist, waypoints }),
		failure: "The picked photos couldn't be added to the form. Open the photos and try again.",
	});

	if (!draft) return <p>This version of EmDash can't open the photo picker.</p>;

	return (
		<div className="trip-editor-panel">
			<p>{pickedSummary(shortlistFrom(draft.fields[SHORTLIST_FIELD]), waypointsFrom(draft.fields.waypoints))}</p>
			{draft.readOnly ? (
				<p>The entry can't be edited right now.</p>
			) : (
				<Button variant="secondary" onClick={open}>
					Pick photos
				</Button>
			)}
			{problem && <p role="alert">{problem}</p>}

			<FullScreenDialog open={editing !== undefined} onClose={close} title="Photos">
				{editing && (
					<PhotoCuller
						folderName={mediaFolderName(collection, editing.fields.slug)}
						selection={editing.value}
						setSelection={editing.setValue}
						onDone={close}
					/>
				)}
			</FullScreenDialog>
		</div>
	);
}
