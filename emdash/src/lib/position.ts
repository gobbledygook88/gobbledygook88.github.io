/** A point on the map, as walks, trips and their waypoints store it. */
export interface Position {
	latitude: number;
	longitude: number;
}

interface Coordinates {
	latitude?: number | null;
	longitude?: number | null;
}

/**
 * The position, when both coordinates are set. They're optional (waypoints can
 * be placed later in the editor), and unset ones come back from the database
 * as null.
 */
export function positionOf({ latitude, longitude }: Coordinates): Position | undefined {
	if (typeof latitude !== "number" || typeof longitude !== "number") return undefined;
	return { latitude, longitude };
}
