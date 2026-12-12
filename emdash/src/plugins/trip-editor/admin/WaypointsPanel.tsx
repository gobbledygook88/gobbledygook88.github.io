/**
 * A panel in the walk/trip editor's sidebar that opens the waypoint editor.
 *
 * EmDash doesn't allow custom editors for blocks fields, so the panel reads
 * the waypoints and route from the open form (unsaved changes included) and
 * puts the edited waypoints back into the form, where they're saved as usual.
 */
import type { ContentEditorPanelContext } from "@emdash-cms/admin";
import { Button } from "@cloudflare/kumo";
import { fileUrl } from "../../../lib/media";
import { positionOf } from "../../../lib/position";
import { useDraftSnapshot, useFieldsEditor, type FormFields } from "./editor-draft";
import { FullScreenDialog } from "./FullScreenDialog";
import { mediaFolderName } from "./media-folder";
import { SHORTLIST_FIELD, shortlistFrom } from "./photo-shortlist";
import { countOf } from "./text";
import { WaypointEditor } from "./WaypointEditor";
import type { PhotoSource } from "./WaypointPhotoChooser";
import { waypointsFrom, type Waypoint } from "./waypoints";
import "./trip-editor.css";

interface RouteFile {
	id: string;
	src?: string;
	meta?: { storageKey?: unknown };
}

function summarise(waypoints: Waypoint[]): string {
	if (waypoints.length === 0) return "No waypoints yet.";
	const placed = waypoints.filter((waypoint) => positionOf(waypoint)).length;
	return `${countOf(waypoints.length, "waypoint")}, ${placed} on the map.`;
}

function photoSourceOf(collection: string, fields: FormFields): PhotoSource {
	return { folderName: mediaFolderName(collection, fields.slug), shortlist: shortlistFrom(fields[SHORTLIST_FIELD]) };
}

export function WaypointsPanel({ collection, editorDraft }: ContentEditorPanelContext) {
	const draft = useDraftSnapshot(editorDraft);
	const { editing, open, close, problem } = useFieldsEditor(editorDraft, {
		read: (fields) => waypointsFrom(fields.waypoints),
		toFields: (waypoints) => ({ waypoints }),
		failure: "The waypoints couldn't be added to the form. Open the editor and try again.",
	});

	if (!draft) return <p>This version of EmDash can't open the waypoint editor.</p>;

	return (
		<div className="trip-editor-panel">
			<p>{summarise(waypointsFrom(draft.fields.waypoints))}</p>
			{draft.readOnly ? (
				<p>The walk can't be edited right now.</p>
			) : (
				<Button variant="secondary" onClick={open}>
					Edit waypoints
				</Button>
			)}
			{problem && <p role="alert">{problem}</p>}

			<FullScreenDialog open={editing !== undefined} onClose={close} title="Waypoints">
				{editing && (
					<WaypointEditor
						waypoints={editing.value}
						setWaypoints={editing.setValue}
						routeUrl={fileUrl(editing.fields.map_data as RouteFile | null)}
						photoSource={photoSourceOf(collection, editing.fields)}
						onDone={close}
					/>
				)}
			</FullScreenDialog>
		</div>
	);
}
