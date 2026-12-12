/**
 * The photos picked for a walk or trip. Picked means either set aside in the
 * entry's `photo_shortlist` field or used in a waypoint, so the two never need
 * keeping in step: the waypoints are the record of what's in the post, and the
 * shortlist holds the photos set aside for it. Both store photos the way
 * EmDash's image field does.
 */
import type { MediaItem } from "@emdash-cms/admin";
import { photosOf, photoValueOf, removePhotoEverywhere, waypointName, type PhotoValue, type Waypoint } from "./waypoints";

export const SHORTLIST_FIELD = "photo_shortlist";

export function shortlistFrom(value: unknown): PhotoValue[] {
	const parsed = typeof value === "string" ? parseJson(value) : value;
	if (!Array.isArray(parsed)) return [];
	return parsed.filter(
		(photo): photo is PhotoValue => typeof photo === "object" && photo !== null && typeof photo.id === "string",
	);
}

function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/** The names of the waypoints each photo is in, by photo ID */
export function waypointsUsing(waypoints: Waypoint[]): Map<string, string[]> {
	const usage = new Map<string, string[]>();
	waypoints.forEach((waypoint, index) => {
		for (const { image } of photosOf(waypoint)) {
			usage.set(image.id, [...(usage.get(image.id) ?? []), waypointName(waypoint, index)]);
		}
	});
	return usage;
}

/** Every picked photo, once each: the shortlist's, then the waypoints' */
export function pickedPhotos(shortlist: PhotoValue[], waypoints: Waypoint[]): PhotoValue[] {
	const picked = new Map(shortlist.map((photo) => [photo.id, photo]));
	for (const waypoint of waypoints) {
		for (const { image } of photosOf(waypoint)) if (!picked.has(image.id)) picked.set(image.id, image);
	}
	return [...picked.values()];
}

export function pick(shortlist: PhotoValue[], photo: PhotoValue): PhotoValue[] {
	return shortlist.some((picked) => picked.id === photo.id) ? shortlist : [...shortlist, photo];
}

/** Unpicking a photo also takes it out of any waypoint it's in (the editor asks first). */
export function unpick(shortlist: PhotoValue[], waypoints: Waypoint[], photoId: string) {
	return {
		shortlist: shortlist.filter((photo) => photo.id !== photoId),
		waypoints: removePhotoEverywhere(waypoints, photoId),
	};
}

export function pickedSummary(shortlist: PhotoValue[], waypoints: Waypoint[]): string {
	const picked = pickedPhotos(shortlist, waypoints);
	if (picked.length === 0) return "No photos picked yet.";
	const used = waypointsUsing(waypoints);
	const notInAWaypoint = picked.filter((photo) => !used.has(photo.id)).length;
	return `${countOf(picked.length, "photo")} picked, ${notInAWaypoint} not in a waypoint yet.`;
}

export function countOf(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** When a photo was taken, in local time, as far as its file name (or upload time) tells */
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

export function takenAtOf(filename: string | undefined, uploadedAt?: string): TakenAt | undefined {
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
