/**
 * A panel in the walk/trip editor's sidebar for picking the photos a post will
 * use, before writing it. It opens the entry's media folder full screen, in
 * the order the photos were taken; tapping a photo picks it.
 *
 * Picked photos are those in the `photo_shortlist` field plus those already in
 * a waypoint (see photo-shortlist.ts). Closing it puts both fields back into
 * the form, which is saved as usual.
 */
import type { ContentEditorPanelContext } from "@emdash-cms/admin";
import { Button, Dialog } from "@cloudflare/kumo";
import * as React from "react";
import { useDraftSnapshot } from "./editor-draft";
import { FULL_SCREEN } from "./full-screen";
import { PhotoCuller, type PhotoSelection } from "./PhotoCuller";
import { pickedSummary, SHORTLIST_FIELD, shortlistFrom } from "./photo-shortlist";
import { waypointsFrom } from "./waypoints";
import "./trip-editor.css";

export function PhotosPanel({ collection, editorDraft }: ContentEditorPanelContext) {
	const draft = useDraftSnapshot(editorDraft);
	const [editing, setEditing] = React.useState<PhotoSelection>();
	const [opened, setOpened] = React.useState<PhotoSelection>();
	const [slug, setSlug] = React.useState<unknown>();
	const [problem, setProblem] = React.useState<string>();

	if (!editorDraft || !draft) return <p>This version of EmDash can't open the photo picker.</p>;

	const open = () => {
		const { fields } = editorDraft.get();
		setProblem(undefined);
		setSlug(fields.slug);
		const selection = { shortlist: shortlistFrom(fields[SHORTLIST_FIELD]), waypoints: waypointsFrom(fields.waypoints) };
		setOpened(selection);
		setEditing(selection);
	};

	const putIntoForm = () => {
		if (!editing || !opened) return;
		const changes = changedFields(opened, editing);
		setEditing(undefined);
		// Writing unchanged values would still mark the entry changed
		if (changes.length === 0) return;
		// Read the latest revision: the form can't change while the photos cover it
		const { revision } = editorDraft.get();
		const result = editorDraft.patch(changes, { expectedRevision: revision });
		if (!result.ok) setProblem("The picked photos couldn't be added to the form. Open the photos and try again.");
	};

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

			<Dialog.Root open={editing !== undefined} onOpenChange={(isOpen) => !isOpen && putIntoForm()}>
				<Dialog size="xl" className="trip-editor-dialog" style={FULL_SCREEN}>
					<Dialog.Title>Photos</Dialog.Title>
					{editing && (
						<PhotoCuller
							collection={collection}
							slug={slug}
							selection={editing}
							setSelection={setEditing as React.Dispatch<React.SetStateAction<PhotoSelection>>}
							onDone={putIntoForm}
						/>
					)}
				</Dialog>
			</Dialog.Root>
		</div>
	);
}

function changedFields(opened: PhotoSelection, edited: PhotoSelection) {
	const changed = (before: unknown, after: unknown) => JSON.stringify(before) !== JSON.stringify(after);
	return [
		...(changed(opened.shortlist, edited.shortlist) ? [{ op: "set" as const, field: SHORTLIST_FIELD, value: edited.shortlist }] : []),
		...(changed(opened.waypoints, edited.waypoints) ? [{ op: "set" as const, field: "waypoints", value: edited.waypoints }] : []),
	];
}
