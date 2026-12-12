/**
 * Photos to choose from, dated and in the order they were taken, as far as
 * their file names (or upload times) tell.
 */
import type { MediaItem } from "@emdash-cms/admin";
import { photoValueOf, type PhotoValue } from "./waypoints";

/** When a photo was taken, in local time */
export interface TakenAt {
	/** YYYY-MM-DD */
	day: string;
	/** HH:MM, local time where it was taken */
	time: string;
}

export interface Candidate {
	photo: PhotoValue;
	/** The file name without its extension, e.g. IMG_20261124_163441 */
	name: string;
	takenAt?: TakenAt;
}

/** Phone cameras name photos by local capture time: IMG_20261124_163441.jpg, PXL_20261124_163441123.jpg */
const CAPTURE_TIME_IN_NAME = /(20\d{2})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})/;

function takenAtOf(filename: string | undefined, uploadedAt?: string): TakenAt | undefined {
	const match = filename?.match(CAPTURE_TIME_IN_NAME);
	if (match) {
		const [, year, month, day, hour, minute] = match;
		return { day: `${year}-${month}-${day}`, time: `${hour}:${minute}` };
	}
	return uploadedAt ? localTimeOf(uploadedAt) : undefined;
}

/** A UTC timestamp ("2026-11-24T16:34:41Z", or SQLite's "2026-11-24 16:34:41") in the browser's time zone */
function localTimeOf(utcTimestamp: string): TakenAt | undefined {
	const iso = utcTimestamp.replace(" ", "T");
	const date = new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`);
	if (Number.isNaN(date.getTime())) return undefined;
	const pad = (value: number) => String(value).padStart(2, "0");
	return {
		day: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
		time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
	};
}

function candidateOf(photo: PhotoValue, uploadedAt?: string): Candidate {
	const filename = typeof photo.filename === "string" ? photo.filename : undefined;
	return {
		photo,
		name: filename?.replace(/\.[^.]+$/, "") ?? photo.alt ?? photo.id,
		takenAt: takenAtOf(filename, uploadedAt),
	};
}

/**
 * The photos to choose from, in the order they were taken: the entry's folder,
 * plus picked photos from elsewhere in the library. Undated photos go last.
 */
export function candidatesFrom(folderPhotos: MediaItem[], picked: PhotoValue[]): Candidate[] {
	const candidates = new Map(folderPhotos.map((item) => [item.id, candidateOf(photoValueOf(item), item.createdAt)]));
	for (const photo of picked) if (!candidates.has(photo.id)) candidates.set(photo.id, candidateOf(photo));
	const sortKey = ({ takenAt, name }: Candidate) => (takenAt ? `0${takenAt.day}${takenAt.time}${name}` : `1${name}`);
	return [...candidates.values()].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
}

export interface Day {
	label: string;
	candidates: Candidate[];
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Tue 24 Nov 2026", whatever the browser's time zone */
function dayLabel(day: string): string {
	const date = new Date(`${day}T12:00:00Z`);
	return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** Candidates already in order, grouped by the day they were taken */
export function byDay(candidates: Candidate[]): Day[] {
	const days = new Map<string, Day>();
	for (const candidate of candidates) {
		const label = candidate.takenAt ? dayLabel(candidate.takenAt.day) : "Date unknown";
		const day = days.get(label) ?? { label, candidates: [] };
		day.candidates.push(candidate);
		days.set(label, day);
	}
	return [...days.values()];
}
