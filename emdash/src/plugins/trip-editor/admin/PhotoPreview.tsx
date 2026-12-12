/**
 * One photo shown large, the original rather than a resized copy, to check
 * it's sharp before picking it. Arrow keys or a swipe move through the photos in view; P picks.
 */
import { Button, Dialog } from "@cloudflare/kumo";
import * as React from "react";
import { fileUrl } from "../../../lib/media";
import { FullScreenDialog } from "./FullScreenDialog";
import type { Candidate } from "./photo-candidates";

const SWIPE_DISTANCE = 50;

interface PhotoPreviewProps {
	candidates: Candidate[];
	index: number | undefined;
	onIndexChange: (index: number | undefined) => void;
	isPicked: (photoId: string) => boolean;
	noteFor: (photoId: string) => string | undefined;
	onToggle: (candidate: Candidate) => void;
}

export function PhotoPreview({ candidates, index, onIndexChange, isPicked, noteFor, onToggle }: PhotoPreviewProps) {
	const candidate = index === undefined ? undefined : candidates[index];
	const hasPrevious = index !== undefined && index > 0;
	const hasNext = index !== undefined && index < candidates.length - 1;
	const showPrevious = () => hasPrevious && onIndexChange(index - 1);
	const showNext = () => hasNext && onIndexChange(index + 1);

	const keys = (event: React.KeyboardEvent) => {
		if (event.key === "ArrowLeft") showPrevious();
		else if (event.key === "ArrowRight") showNext();
		else if (event.key.toLowerCase() === "p" && candidate) onToggle(candidate);
		else return;
		event.preventDefault();
	};

	const swipeStart = React.useRef<number>(undefined);
	const swipe = {
		onPointerDown: (event: React.PointerEvent) => {
			swipeStart.current = event.clientX;
		},
		onPointerUp: (event: React.PointerEvent) => {
			const distance = event.clientX - (swipeStart.current ?? event.clientX);
			if (distance > SWIPE_DISTANCE) showPrevious();
			if (distance < -SWIPE_DISTANCE) showNext();
			swipeStart.current = undefined;
		},
	};

	return (
		<FullScreenDialog open={candidate !== undefined} onClose={() => onIndexChange(undefined)} className="trip-photos-preview">
			{candidate && (
				<div className="trip-photos-preview-body" onKeyDown={keys}>
					<Dialog.Title className="trip-photos-preview-title">
						{candidate.name}
						{candidate.takenAt && <span>, {candidate.takenAt.time}</span>}
					</Dialog.Title>
					<div className="trip-photos-preview-image" {...swipe}>
						{/* The original, not resized: one photo at a time is a fine download, it shows
						blur a resized copy can soften, and it uses none of Cloudflare's monthly
						allowance of resized versions */}
						<img src={fileUrl(candidate.photo)} alt={candidate.name} draggable={false} />
					</div>
					<PreviewControls
						picked={isPicked(candidate.photo.id)}
						note={noteFor(candidate.photo.id)}
						hasPrevious={hasPrevious}
						hasNext={hasNext}
						onPrevious={showPrevious}
						onNext={showNext}
						onToggle={() => onToggle(candidate)}
						onClose={() => onIndexChange(undefined)}
					/>
				</div>
			)}
		</FullScreenDialog>
	);
}

interface PreviewControlsProps {
	picked: boolean;
	note: string | undefined;
	hasPrevious: boolean;
	hasNext: boolean;
	onPrevious: () => void;
	onNext: () => void;
	onToggle: () => void;
	onClose: () => void;
}

function PreviewControls(props: PreviewControlsProps) {
	return (
		<div className="trip-photos-preview-controls">
			<Button variant="secondary" aria-label="Previous photo" disabled={!props.hasPrevious} onClick={props.onPrevious}>
				←
			</Button>
			<Button variant={props.picked ? "primary" : "secondary"} aria-pressed={props.picked} onClick={props.onToggle}>
				{props.picked ? "Picked" : "Pick"}
			</Button>
			<Button variant="secondary" aria-label="Next photo" disabled={!props.hasNext} onClick={props.onNext}>
				→
			</Button>
			{props.note && <span className="trip-photos-note">{props.note}</span>}
			<Button variant="ghost" onClick={props.onClose}>
				Close
			</Button>
		</div>
	);
}
