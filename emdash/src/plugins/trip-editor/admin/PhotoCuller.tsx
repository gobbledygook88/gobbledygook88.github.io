/**
 * The full-screen photo picker: the entry's photos by day, a filter, a large
 * view for checking a photo, and a question before unpicking a photo that a
 * waypoint uses.
 */
import { Button, Dialog } from "@cloudflare/kumo";
import * as React from "react";
import { Choice, PhotoGrid } from "./PhotoGrid";
import { PhotoPreview } from "./PhotoPreview";
import { candidatesFrom, pick, pickedPhotos, unpick, waypointsUsing, type Candidate } from "./photo-shortlist";
import { useFolderPhotos, type FolderPhotos } from "./use-folder-photos";
import type { PhotoValue, Waypoint } from "./waypoints";

export interface PhotoSelection {
	shortlist: PhotoValue[];
	waypoints: Waypoint[];
}

const FILTERS = [
	{ value: "all", label: "All" },
	{ value: "picked", label: "Picked" },
	{ value: "not-picked", label: "Not picked" },
	{ value: "not-in-waypoint", label: "Picked, not in a waypoint" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

interface PhotoCullerProps {
	collection: string;
	slug: unknown;
	selection: PhotoSelection;
	setSelection: React.Dispatch<React.SetStateAction<PhotoSelection>>;
	onDone: () => void;
}

export function PhotoCuller({ collection, slug, selection, setSelection, onDone }: PhotoCullerProps) {
	const folder = useFolderPhotos(collection, slug);
	// Photos from outside the folder are listed because they were picked when
	// this opened, so one stays in view (to pick again) after it's unpicked
	const [pickedOnOpening] = React.useState(() => pickedPhotos(selection.shortlist, selection.waypoints));
	const [filter, setFilter] = React.useState<Filter>("all");
	/** The photos the filter showed when chosen; undefined shows them all */
	const [shownIds, setShownIds] = React.useState<Set<string>>();
	const [previewIndex, setPreviewIndex] = React.useState<number>();
	const [confirming, setConfirming] = React.useState<Candidate>();

	const picked = pickedPhotos(selection.shortlist, selection.waypoints);
	const pickedIds = new Set(picked.map((photo) => photo.id));
	const usage = waypointsUsing(selection.waypoints);
	const isPicked = (photoId: string) => pickedIds.has(photoId);
	const noteFor = (photoId: string) => {
		const names = usage.get(photoId);
		return names ? `In ${names.join(", ")}` : undefined;
	};

	const allCandidates = folder.status === "ready" ? candidatesFrom(folder.photos, pickedOnOpening) : [];
	const shown = shownIds ? allCandidates.filter((candidate) => shownIds.has(candidate.photo.id)) : allCandidates;

	// The filter applies when it's chosen, not on each tap, so a photo doesn't
	// vanish from "Not picked" the moment it's picked
	const chooseFilter = (chosen: Filter) => {
		setFilter(chosen);
		setShownIds(
			chosen === "all"
				? undefined
				: new Set(
						allCandidates
							.filter(({ photo }) => matchesFilter(chosen, isPicked(photo.id), usage.has(photo.id)))
							.map(({ photo }) => photo.id),
					),
		);
	};

	const toggle = (candidate: Candidate) => {
		const { id } = candidate.photo;
		if (!isPicked(id)) setSelection((current) => ({ ...current, shortlist: pick(current.shortlist, candidate.photo) }));
		else if (usage.has(id)) setConfirming(candidate);
		else setSelection((current) => unpick(current.shortlist, current.waypoints, id));
	};

	return (
		<div className="trip-photos">
			<div className="trip-editor-header">
				<Button variant="primary" onClick={onDone}>
					Done
				</Button>
			</div>
			<header className="trip-photos-header">
				<p role="status">
					{pickedIds.size} of {allCandidates.length} picked
				</p>
				{folder.status === "ready" && <Choice label="Show" options={FILTERS} value={filter} onChange={chooseFilter} />}
			</header>

			<FolderState folder={folder} />
			{folder.status === "ready" && (
				<div className="trip-photos-scroller">
					{shown.length === 0 && allCandidates.length > 0 && <p>No photos to show here.</p>}
					<PhotoGrid
						candidates={shown}
						isOn={isPicked}
						noteFor={noteFor}
						onToggle={toggle}
						onView={(candidate) => setPreviewIndex(shown.indexOf(candidate))}
					/>
				</div>
			)}

			<PhotoPreview
				candidates={shown}
				index={previewIndex}
				onIndexChange={setPreviewIndex}
				isPicked={isPicked}
				noteFor={noteFor}
				onToggle={toggle}
			/>
			<UnpickQuestion
				candidate={confirming}
				waypointNames={confirming ? (usage.get(confirming.photo.id) ?? []) : []}
				onUnpick={() => {
					if (confirming) setSelection((current) => unpick(current.shortlist, current.waypoints, confirming.photo.id));
					setConfirming(undefined);
				}}
				onKeep={() => setConfirming(undefined)}
			/>
		</div>
	);
}

function matchesFilter(filter: Filter, isPicked: boolean, isInWaypoint: boolean): boolean {
	if (filter === "picked") return isPicked;
	if (filter === "not-picked") return !isPicked;
	if (filter === "not-in-waypoint") return isPicked && !isInWaypoint;
	return true;
}

function FolderState({ folder }: { folder: FolderPhotos }) {
	if (folder.status === "loading") return <p>Loading photos…</p>;
	if (folder.status === "failed") return <p role="alert">The photos couldn't be loaded. Close this and try again.</p>;
	if (!folder.folderName) return <p>Save the entry with a slug first: its photos go in a folder named after it.</p>;
	if (folder.photos.length === 0) {
		return (
			<p>
				No photos in the media folder {folder.folderName} yet. Upload them there (in the media library, or with{" "}
				<code>pnpm upload-media</code>), then open this again.
			</p>
		);
	}
	return null;
}

interface UnpickQuestionProps {
	candidate: Candidate | undefined;
	waypointNames: string[];
	onUnpick: () => void;
	onKeep: () => void;
}

function UnpickQuestion({ candidate, waypointNames, onUnpick, onKeep }: UnpickQuestionProps) {
	return (
		<Dialog.Root role="alertdialog" open={candidate !== undefined} onOpenChange={(open) => !open && onKeep()}>
			<Dialog size="sm" className="trip-photos-question">
				<Dialog.Title>Unpick {candidate?.name}?</Dialog.Title>
				<Dialog.Description>
					It's in {waypointNames.join(", ")}. Unpicking it takes it out of {waypointNames.length === 1 ? "that waypoint" : "those waypoints"} too.
				</Dialog.Description>
				<div className="trip-editor-actions">
					<Button variant="destructive" onClick={onUnpick}>
						Unpick and remove
					</Button>
					<Button variant="ghost" onClick={onKeep}>
						Keep it
					</Button>
				</div>
			</Dialog>
		</Dialog.Root>
	);
}
