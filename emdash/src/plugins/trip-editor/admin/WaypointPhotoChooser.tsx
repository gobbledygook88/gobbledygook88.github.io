/**
 * Chooses photos for one waypoint. Starts with the photos picked for the post,
 * then the whole of its media folder; anything else in the library comes
 * through EmDash's own media picker (which can also upload).
 */
import { MediaPickerModal, type MediaItem } from "@emdash-cms/admin";
import { Button } from "@cloudflare/kumo";
import * as React from "react";
import { Choice } from "./Choice";
import { FolderState } from "./FolderState";
import { FullScreenDialog } from "./FullScreenDialog";
import { PhotoGrid } from "./PhotoGrid";
import { candidatesFrom, type Candidate } from "./photo-candidates";
import { pickingsOf } from "./photo-shortlist";
import { countOf } from "./text";
import { useFolderPhotos } from "./use-folder-photos";
import { photosOf, photoValueOf, waypointName, type PhotoValue, type Waypoint } from "./waypoints";

const VIEWS = [
	{ value: "picked", label: "Picked" },
	{ value: "folder", label: "All in folder" },
] as const;
type View = (typeof VIEWS)[number]["value"];

/** Where the post's photos are: its media folder, and those picked for it */
export interface PhotoSource {
	folderName: string | undefined;
	shortlist: PhotoValue[];
}

interface WaypointPhotoChooserProps {
	/** The key of the waypoint being chosen for, or undefined while closed */
	waypointKey: string | undefined;
	waypoints: Waypoint[];
	source: PhotoSource;
	onAdd: (photos: PhotoValue[]) => void;
	onClose: () => void;
}

export function WaypointPhotoChooser({ waypointKey, waypoints, ...props }: WaypointPhotoChooserProps) {
	const index = waypoints.findIndex((waypoint) => waypoint._key === waypointKey);
	const waypoint = waypoints[index];
	return (
		<FullScreenDialog
			open={waypoint !== undefined}
			onClose={props.onClose}
			title={waypoint && `Photos for ${waypointName(waypoint, index)}`}
		>
			{waypoint && <ChooserContent {...props} waypoint={waypoint} waypoints={waypoints} />}
		</FullScreenDialog>
	);
}

interface ChooserContentProps extends Omit<WaypointPhotoChooserProps, "waypointKey"> {
	waypoint: Waypoint;
}

function ChooserContent({ waypoint, waypoints, source, onAdd, onClose }: ChooserContentProps) {
	const folder = useFolderPhotos(source.folderName);
	const [view, setView] = React.useState<View>("picked");
	const [chosen, setChosen] = React.useState<Candidate[]>([]);
	const [choosingFromLibrary, setChoosingFromLibrary] = React.useState(false);

	const pickings = pickingsOf(source.shortlist, waypoints);
	const alreadyHere = new Set(photosOf(waypoint).map((photo) => photo.image.id));
	// The folder dates the picked photos too, by upload time where their names don't tell
	const folderPhotos = folder.status === "ready" ? folder.photos : [];
	const candidates = candidatesFrom(folderPhotos, pickings.photos).filter(
		(candidate) => view === "folder" || pickings.isPicked(candidate.photo.id),
	);

	const isChosen = (photoId: string) => chosen.some((candidate) => candidate.photo.id === photoId);
	const toggle = (candidate: Candidate) =>
		setChosen((current) =>
			isChosen(candidate.photo.id)
				? current.filter((other) => other.photo.id !== candidate.photo.id)
				: [...current, candidate],
		);

	return (
		<div className="trip-photos">
			<header className="trip-photos-header">
				<Choice label="Show" options={VIEWS} value={view} onChange={setView} />
			</header>

			<div className="trip-photos-scroller">
				{view === "picked" && candidates.length === 0 && (
					<p>No photos picked yet. Pick them with the Photos panel, or show all the photos in the folder.</p>
				)}
				{view === "folder" && <FolderState folder={folder} folderName={source.folderName} />}
				<PhotoGrid
					candidates={candidates}
					isOn={isChosen}
					noteFor={pickings.noteFor}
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
