/**
 * Photos as large tiles, grouped by the day they were taken. Tapping a tile
 * toggles it (picked, or chosen for a waypoint); the corner button shows it large.
 */
import * as React from "react";
import { byDay, countOf, type Candidate } from "./photo-shortlist";
import { thumbnailUrl } from "./waypoints";

interface PhotoGridProps {
	candidates: Candidate[];
	isOn: (photoId: string) => boolean;
	/** A line under the time, such as the waypoints a photo is in */
	noteFor?: (photoId: string) => string | undefined;
	isDisabled?: (photoId: string) => boolean;
	onToggle: (candidate: Candidate) => void;
	onView?: (candidate: Candidate) => void;
}

export function PhotoGrid({ candidates, ...tileProps }: PhotoGridProps) {
	return (
		<div className="trip-photos-days">
			{byDay(candidates).map((day) => {
				const headingId = `trip-photos-day-${day.label.replaceAll(" ", "-")}`;
				return (
					<section key={day.label} aria-labelledby={headingId} className="trip-photos-day">
						<h3 id={headingId}>
							{day.label} <span>· {countOf(day.candidates.length, "photo")}</span>
						</h3>
						<ul>
							{day.candidates.map((candidate) => (
								<PhotoTile key={candidate.photo.id} candidate={candidate} {...tileProps} />
							))}
						</ul>
					</section>
				);
			})}
		</div>
	);
}

function PhotoTile({
	candidate,
	isOn,
	noteFor,
	isDisabled,
	onToggle,
	onView,
}: Omit<PhotoGridProps, "candidates"> & { candidate: Candidate }) {
	const { photo, name, takenAt } = candidate;
	const on = isOn(photo.id);
	const note = noteFor?.(photo.id);
	return (
		<li className={`trip-photos-tile${on ? " is-on" : ""}`}>
			<button
				type="button"
				aria-pressed={on}
				aria-label={[name, takenAt?.time, note].filter(Boolean).join(", ")}
				disabled={isDisabled?.(photo.id)}
				onClick={() => onToggle(candidate)}
			>
				<img src={thumbnailUrl(photo)} alt="" loading="lazy" />
				<span className="trip-photos-tick" aria-hidden="true">
					✓
				</span>
				<span className="trip-photos-caption">
					{takenAt?.time ?? name}
					{note && <span className="trip-photos-note">{note}</span>}
				</span>
			</button>
			{onView && (
				<button type="button" className="trip-photos-view" aria-label={`View ${name} larger`} onClick={() => onView(candidate)}>
					⤢
				</button>
			)}
		</li>
	);
}

interface ChoiceProps<Value extends string> {
	label: string;
	options: readonly { value: Value; label: string }[];
	value: Value;
	onChange: (value: Value) => void;
}

/** A row of radio buttons styled as a segmented control */
export function Choice<Value extends string>({ label, options, value, onChange }: ChoiceProps<Value>) {
	const name = React.useId();
	return (
		<fieldset className="trip-photos-choice">
			<legend>{label}</legend>
			{options.map((option) => (
				<label key={option.value}>
					<input
						type="radio"
						name={name}
						value={option.value}
						checked={option.value === value}
						onChange={() => onChange(option.value)}
					/>
					<span>{option.label}</span>
				</label>
			))}
		</fieldset>
	);
}
