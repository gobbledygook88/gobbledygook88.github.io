/**
 * The full-screen photo picker: the entry's photos by day, a filter, a large
 * view for checking a photo, and a question before unpicking a photo that a
 * waypoint uses.
 */
import { Button, Dialog } from "@cloudflare/kumo";
import * as React from "react";
import { Choice } from "./Choice";
import { FolderState } from "./FolderState";
import { PhotoGrid } from "./PhotoGrid";
import { PhotoPreview } from "./PhotoPreview";
import { candidatesFrom, type Candidate } from "./photo-candidates";
import { pick, pickingsOf, unpick, type Pickings } from "./photo-shortlist";
import { useFolderPhotos } from "./use-folder-photos";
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

/** A filter, and the photos it showed when chosen; no `shownIds` shows them all */
interface Shown {
	filter: Filter;
	shownIds?: Set<string>;
}

interface UnpickQuestion {
	candidate: Candidate;
	waypointNames: string[];
}

interface PhotoCullerProps {
	folderName: string | undefined;
	selection: PhotoSelection;
	setSelection: React.Dispatch<React.SetStateAction<PhotoSelection>>;
	onDone: () => void;
}

export function PhotoCuller({ folderName, selection, setSelection, onDone }: PhotoCullerProps) {
	const folder = useFolderPhotos(folderName);
	// Photos from outside the folder are listed because they were picked when
	// this opened, so one stays in view (to pick again) after it's unpicked
	const [pickedOnOpening] = React.useState(() => pickingsOf(selection.shortlist, selection.waypoints).photos);
	const [{ filter, shownIds }, setShown] = React.useState<Shown>({ filter: "all" });
	const [previewIndex, setPreviewIndex] = React.useState<number>();
	const [question, setQuestion] = React.useState<UnpickQuestion>();

	const pickings = pickingsOf(selection.shortlist, selection.waypoints);
	const allCandidates = folder.status === "ready" ? candidatesFrom(folder.photos, pickedOnOpening) : [];
	const shown = shownIds ? allCandidates.filter((candidate) => shownIds.has(candidate.photo.id)) : allCandidates;

	// The filter applies when it's chosen, not on each tap, so a photo doesn't
	// vanish from "Not picked" the moment it's picked
	const chooseFilter = (chosen: Filter) =>
		setShown({
			filter: chosen,
			shownIds:
				chosen === "all"
					? undefined
					: new Set(allCandidates.filter(({ photo }) => matchesFilter(chosen, pickings, photo.id)).map(({ photo }) => photo.id)),
		});

	const unpickPhoto = (photoId: string) => setSelection((current) => unpick(current.shortlist, current.waypoints, photoId));
	const toggle = (candidate: Candidate) => {
		const { id } = candidate.photo;
		if (!pickings.isPicked(id)) setSelection((current) => ({ ...current, shortlist: pick(current.shortlist, candidate.photo) }));
		else if (pickings.isInWaypoint(id)) setQuestion({ candidate, waypointNames: pickings.waypointNamesFor(id) });
		else unpickPhoto(id);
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
					{pickings.photos.length} of {allCandidates.length} picked
				</p>
				{folder.status === "ready" && <Choice label="Show" options={FILTERS} value={filter} onChange={chooseFilter} />}
			</header>

			<FolderState folder={folder} folderName={folderName} />
			{folder.status === "ready" && (
				<div className="trip-photos-scroller">
					{shown.length === 0 && allCandidates.length > 0 && <p>No photos to show here.</p>}
					<PhotoGrid
						candidates={shown}
						isOn={pickings.isPicked}
						noteFor={pickings.noteFor}
						onToggle={toggle}
						onView={(candidate) => setPreviewIndex(shown.indexOf(candidate))}
					/>
				</div>
			)}

			<PhotoPreview
				candidates={shown}
				index={previewIndex}
				onIndexChange={setPreviewIndex}
				isPicked={pickings.isPicked}
				noteFor={pickings.noteFor}
				onToggle={toggle}
			/>
			<UnpickDialog
				question={question}
				onUnpick={() => {
					if (question) unpickPhoto(question.candidate.photo.id);
					setQuestion(undefined);
				}}
				onKeep={() => setQuestion(undefined)}
			/>
		</div>
	);
}

function matchesFilter(filter: Filter, pickings: Pickings, photoId: string): boolean {
	if (filter === "picked") return pickings.isPicked(photoId);
	if (filter === "not-picked") return !pickings.isPicked(photoId);
	if (filter === "not-in-waypoint") return pickings.isPicked(photoId) && !pickings.isInWaypoint(photoId);
	return true;
}

interface UnpickDialogProps {
	question: UnpickQuestion | undefined;
	onUnpick: () => void;
	onKeep: () => void;
}

function UnpickDialog({ question, onUnpick, onKeep }: UnpickDialogProps) {
	const waypointNames = question?.waypointNames ?? [];
	return (
		<Dialog.Root role="alertdialog" open={question !== undefined} onOpenChange={(open) => !open && onKeep()}>
			<Dialog size="sm" className="trip-photos-question">
				<Dialog.Title>Unpick {question?.candidate.name}?</Dialog.Title>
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
