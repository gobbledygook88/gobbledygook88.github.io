/**
 * Chooses photos for one waypoint. Starts with the photos picked for the post,
 * then the whole of its media folder; anything else in the library comes
 * through EmDash's own media picker (which can also upload).
 */
import { MediaPickerModal, type MediaItem } from "@emdash-cms/admin";
import { Button, Dialog } from "@cloudflare/kumo";
import * as React from "react";
import { FULL_SCREEN } from "./full-screen";
import { Choice, PhotoGrid } from "./PhotoGrid";
import { candidatesFrom, countOf, pickedPhotos, waypointsUsing, type Candidate } from "./photo-shortlist";
import { useFolderPhotos } from "./use-folder-photos";
import { photosOf, photoValueOf, type PhotoValue, type Waypoint } from "./waypoints";

const VIEWS = [
	{ value: "picked", label: "Picked" },
	{ value: "folder", label: "All in folder" },
] as const;
type View = (typeof VIEWS)[number]["value"];

export interface PhotoSource {
	collection: string;
	slug: unknown;
	shortlist: PhotoValue[];
}

interface WaypointPhotoChooserProps {
	/** The waypoint being chosen for, or undefined while closed */
	waypoint: Waypoint | undefined;
	waypointName: string;
	waypoints: Waypoint[];
	source: PhotoSource;
	onAdd: (photos: PhotoValue[]) => void;
	onClose: () => void;
}

export function WaypointPhotoChooser(props: WaypointPhotoChooserProps) {
	const open = props.waypoint !== undefined;
	return (
		<Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && props.onClose()}>
			<Dialog size="xl" className="trip-editor-dialog" style={FULL_SCREEN}>
				<Dialog.Title>Photos for {props.waypointName}</Dialog.Title>
				{props.waypoint && <ChooserContent {...props} waypoint={props.waypoint} />}
			</Dialog>
		</Dialog.Root>
	);
}

function ChooserContent({ waypoint, waypoints, source, onAdd, onClose }: WaypointPhotoChooserProps & { waypoint: Waypoint }) {
	const folder = useFolderPhotos(source.collection, source.slug);
	const [view, setView] = React.useState<View>("picked");
	const [chosen, setChosen] = React.useState<Candidate[]>([]);
	const [choosingFromLibrary, setChoosingFromLibrary] = React.useState(false);

	const picked = pickedPhotos(source.shortlist, waypoints);
	const pickedIds = new Set(picked.map((photo) => photo.id));
	const usage = waypointsUsing(waypoints);
	const alreadyHere = new Set(photosOf(waypoint).map((photo) => photo.image.id));
	const folderPhotos = folder.status === "ready" ? folder.photos : [];
	const candidates = candidatesFrom(view === "folder" ? folderPhotos : [], picked).filter(
		(candidate) => view === "folder" || pickedIds.has(candidate.photo.id),
	);

	const isChosen = (photoId: string) => chosen.some((candidate) => candidate.photo.id === photoId);
	const toggle = (candidate: Candidate) =>
		setChosen((current) =>
			isChosen(candidate.photo.id)
				? current.filter((other) => other.photo.id !== candidate.photo.id)
				: [...current, candidate],
		);
	const noteFor = (photoId: string) => {
		const names = usage.get(photoId);
		return names ? `In ${names.join(", ")}` : undefined;
	};

	return (
		<div className="trip-photos">
			<header className="trip-photos-header">
				<Choice label="Show" options={VIEWS} value={view} onChange={setView} />
			</header>

			<div className="trip-photos-scroller">
				{view === "picked" && candidates.length === 0 && (
					<p>No photos picked yet. Pick them with the Photos panel, or show all the photos in the folder.</p>
				)}
				{view === "folder" && folder.status === "loading" && <p>Loading photos…</p>}
				{view === "folder" && folder.status === "failed" && <p role="alert">The photos couldn't be loaded.</p>}
				{view === "folder" && folder.status === "ready" && folderPhotos.length === 0 && (
					<p>No photos in the media folder {folder.folderName} yet.</p>
				)}
				<PhotoGrid
					candidates={candidates}
					isOn={isChosen}
					noteFor={noteFor}
					isDisabled={(photoId) => alreadyHere.has(photoId)}
					onToggle={toggle}
				/>
			</div>

			<footer className="trip-photos-footer">
				<Button variant="ghost" onClick={() => setChoosingFromLibrary(true)}>
					Other photos in the library
				</Button>
				<Button variant="ghost" onClick={onClose}>
					Cancel
				</Button>
				<Button
					variant="primary"
					disabled={chosen.length === 0}
					onClick={() => onAdd(chosen.map((candidate) => candidate.photo))}
				>
					{chosen.length === 0 ? "Add photos" : `Add ${countOf(chosen.length, "photo")}`}
				</Button>
			</footer>

			<MediaPickerModal
				open={choosingFromLibrary}
				onOpenChange={setChoosingFromLibrary}
				multiple
				onSelect={() => {}}
				onSelectMany={(items: MediaItem[]) => {
					setChoosingFromLibrary(false);
					onAdd(items.map(photoValueOf));
				}}
				mimeTypeFilter="image/"
				title="Select photos"
			/>
		</div>
	);
}
