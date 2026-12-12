/** The trip editor's admin module: what it adds to EmDash's admin. */
import type { ContentEditorPanelExtension } from "@emdash-cms/admin";
import { PhotosPanel } from "./PhotosPanel";
import { RoutePanel } from "./RoutePanel";
import { ShortlistField } from "./ShortlistField";
import { WaypointsPanel } from "./WaypointsPanel";

const TRIP_COLLECTIONS = ["walks", "travel"];

export const contentEditorPanels = [
	{ id: "route", title: "Route", component: RoutePanel, collections: TRIP_COLLECTIONS, order: 1 },
	{ id: "photos", title: "Photos", component: PhotosPanel, collections: TRIP_COLLECTIONS, order: 2 },
	{ id: "waypoints", title: "Waypoints", component: WaypointsPanel, collections: TRIP_COLLECTIONS, order: 3 },
] satisfies readonly ContentEditorPanelExtension[];

/** Field widgets, named in the schema as `trip-editor:<name>` */
export const fields = {
	"photo-shortlist": ShortlistField,
};
