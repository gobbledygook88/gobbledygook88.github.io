/**
 * The photos picked for a walk or trip. Picked means either set aside in the
 * entry's `photo_shortlist` field or used in a waypoint, so the two never need
 * keeping in step: the waypoints are the record of what's in the post, and the
 * shortlist holds the photos set aside for it. Both store photos the way
 * EmDash's image field does.
 */
import { countOf } from "./text";
import { photosOf, removePhotoEverywhere, waypointName, type PhotoValue, type Waypoint } from "./waypoints";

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

/** The picked photos, and the waypoints that use them */
export interface Pickings {
	/** Every picked photo, once each: the shortlist's, then the waypoints' */
	photos: PhotoValue[];
	isPicked(photoId: string): boolean;
	isInWaypoint(photoId: string): boolean;
	/** The names of the waypoints a photo is in */
	waypointNamesFor(photoId: string): string[];
	/** "In Birling Gap, Seven Sisters", for a photo waypoints use */
	noteFor(photoId: string): string | undefined;
}

export function pickingsOf(shortlist: PhotoValue[], waypoints: Waypoint[]): Pickings {
	const picked = new Map(shortlist.map((photo) => [photo.id, photo]));
	const usage = new Map<string, string[]>();
	waypoints.forEach((waypoint, index) => {
		for (const { image } of photosOf(waypoint)) {
			if (!picked.has(image.id)) picked.set(image.id, image);
			usage.set(image.id, [...(usage.get(image.id) ?? []), waypointName(waypoint, index)]);
		}
	});
	return {
		photos: [...picked.values()],
		isPicked: (photoId) => picked.has(photoId),
		isInWaypoint: (photoId) => usage.has(photoId),
		waypointNamesFor: (photoId) => usage.get(photoId) ?? [],
		noteFor: (photoId) => {
			const names = usage.get(photoId);
			return names ? `In ${names.join(", ")}` : undefined;
		},
	};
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
	const pickings = pickingsOf(shortlist, waypoints);
	if (pickings.photos.length === 0) return "No photos picked yet.";
	const notInAWaypoint = pickings.photos.filter((photo) => !pickings.isInWaypoint(photo.id)).length;
	return `${countOf(pickings.photos.length, "photo")} picked, ${notInAWaypoint} not in a waypoint yet.`;
}
