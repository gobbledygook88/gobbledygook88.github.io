/**
 * A panel in the walk/trip editor's sidebar that opens the waypoint editor.
 *
 * EmDash doesn't allow custom editors for blocks fields, so the panel reads
 * the waypoints and route from the open form (unsaved changes included) and
 * puts the edited waypoints back into the form, where they're saved as usual.
 */
import type { ContentEditorPanelContext } from "@emdash-cms/admin";
import { Button, Dialog } from "@cloudflare/kumo";
import * as React from "react";
import { fileUrl } from "../../../lib/media";
import { useDraftSnapshot } from "./editor-draft";
import { FULL_SCREEN } from "./full-screen";
import { SHORTLIST_FIELD, shortlistFrom } from "./photo-shortlist";
import { WaypointEditor } from "./WaypointEditor";
import type { PhotoSource } from "./WaypointPhotoChooser";
import { positionOf, waypointsFrom, type Waypoint } from "./waypoints";
import "./trip-editor.css";

interface RouteFile {
	id: string;
	src?: string;
	meta?: { storageKey?: unknown };
}

function summarise(waypoints: Waypoint[]): string {
	if (waypoints.length === 0) return "No waypoints yet.";
	const placed = waypoints.filter((waypoint) => positionOf(waypoint)).length;
	const total = waypoints.length === 1 ? "1 waypoint" : `${waypoints.length} waypoints`;
	return `${total}, ${placed} on the map.`;
}

export function WaypointsPanel({ collection, editorDraft }: ContentEditorPanelContext) {
	const draft = useDraftSnapshot(editorDraft);
	const [editing, setEditing] = React.useState<Waypoint[]>();
	const [routeUrl, setRouteUrl] = React.useState<string>();
	const [photoSource, setPhotoSource] = React.useState<PhotoSource>({ collection, slug: undefined, shortlist: [] });
	const [problem, setProblem] = React.useState<string>();

	if (!editorDraft || !draft) return <p>This version of EmDash can't open the waypoint editor.</p>;
	const waypoints = waypointsFrom(draft.fields.waypoints);

	const open = () => {
		const { fields } = editorDraft.get();
		setProblem(undefined);
		setRouteUrl(fileUrl(fields.map_data as RouteFile | null));
		setPhotoSource({ collection, slug: fields.slug, shortlist: shortlistFrom(fields[SHORTLIST_FIELD]) });
		setEditing(waypointsFrom(fields.waypoints));
	};

	const putIntoForm = () => {
		if (!editing) return;
		// Read the latest revision: the form can't change while the editor covers it
		const { revision } = editorDraft.get();
		const result = editorDraft.patch([{ op: "set", field: "waypoints", value: editing }], {
			expectedRevision: revision,
		});
		if (!result.ok) setProblem("The waypoints couldn't be added to the form. Open the editor and try again.");
		setEditing(undefined);
	};

	return (
		<div className="trip-editor-panel">
			<p>{summarise(waypoints)}</p>
			{draft.readOnly ? (
				<p>The walk can't be edited right now.</p>
			) : (
				<Button variant="secondary" onClick={open}>
					Edit waypoints
				</Button>
			)}
			{problem && <p role="alert">{problem}</p>}

			<Dialog.Root open={editing !== undefined} onOpenChange={(isOpen) => !isOpen && putIntoForm()}>
				<Dialog size="xl" className="trip-editor-dialog" style={FULL_SCREEN}>
					<Dialog.Title>Waypoints</Dialog.Title>
					{editing && (
						<WaypointEditor
							waypoints={editing}
							setWaypoints={setEditing as React.Dispatch<React.SetStateAction<Waypoint[]>>}
							routeUrl={routeUrl}
							photoSource={photoSource}
							onDone={putIntoForm}
						/>
					)}
				</Dialog>
			</Dialog.Root>
		</div>
	);
}
