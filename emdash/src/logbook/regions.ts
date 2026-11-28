/**
 * Which named area (county, borough, state) a point falls in, from GeoJSON
 * boundaries. Simplified boundaries stop at the coast, so a place on a pier
 * or a beach can fall just outside them: when the place is known to be in the
 * boundaries' country, the nearest area within a short distance counts.
 */
import type { Coordinates } from "./records.ts";

type Ring = number[][];
type Polygon = Ring[];

export interface Area {
	name: string;
	polygons: Polygon[];
	/** [west, south, east, north] */
	bounds: [number, number, number, number];
}

export interface BoundaryFeature {
	type: "Feature";
	properties: Record<string, unknown>;
	geometry: { type: "Polygon"; coordinates: Polygon } | { type: "MultiPolygon"; coordinates: Polygon[] };
}

const NEAREST_WITHIN_KM = 10;
const KM_PER_DEGREE = 111.32;

export function areasFrom(geoJson: { features: BoundaryFeature[] }, nameProperty: string): Area[] {
	return geoJson.features.map(({ properties, geometry }) => {
		const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
		const points = polygons.flatMap((polygon) => polygon[0]);
		const longitudes = points.map(([longitude]) => longitude);
		const latitudes = points.map(([, latitude]) => latitude);
		return {
			name: String(properties[nameProperty]),
			polygons,
			bounds: [Math.min(...longitudes), Math.min(...latitudes), Math.max(...longitudes), Math.max(...latitudes)],
		};
	});
}

/**
 * The area containing the point; otherwise, when `inCountry` says the place
 * is in these areas' country, the nearest one close by.
 */
export function areaContaining(areas: Area[], point: Coordinates, { inCountry }: { inCountry: boolean }) {
	const containing = areas.find((area) => withinBounds(area, point) && area.polygons.some((polygon) => inPolygon(polygon, point)));
	if (containing || !inCountry) return containing?.name;

	let nearest: { name: string; km: number } | undefined;
	for (const area of areas) {
		const km = distanceToAreaKm(area, point);
		if (km <= NEAREST_WITHIN_KM && (!nearest || km < nearest.km)) nearest = { name: area.name, km };
	}
	return nearest?.name;
}

const withinBounds = ({ bounds: [west, south, east, north] }: Area, { latitude, longitude }: Coordinates) =>
	longitude >= west && longitude <= east && latitude >= south && latitude <= north;

/** Inside the outer ring and outside any holes */
const inPolygon = ([outer, ...holes]: Polygon, point: Coordinates) =>
	inRing(outer, point) && !holes.some((hole) => inRing(hole, point));

/** Ray casting */
function inRing(ring: Ring, { latitude: y, longitude: x }: Coordinates) {
	let inside = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i];
		const [xj, yj] = ring[j];
		if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
	}
	return inside;
}

/** Distance to the area's nearest edge, on a flat approximation (fine over a few km) */
function distanceToAreaKm(area: Area, point: Coordinates) {
	const xScale = KM_PER_DEGREE * Math.cos((point.latitude * Math.PI) / 180);
	const toKm = ([longitude, latitude]: number[]) => [
		(longitude - point.longitude) * xScale,
		(latitude - point.latitude) * KM_PER_DEGREE,
	];
	let nearest = Number.POSITIVE_INFINITY;
	for (const ring of area.polygons.flat()) {
		for (let i = 1; i < ring.length; i++) {
			nearest = Math.min(nearest, distanceToSegment(toKm(ring[i - 1]), toKm(ring[i])));
		}
	}
	return nearest;
}

/** Distance from the origin to the segment a–b */
function distanceToSegment([ax, ay]: number[], [bx, by]: number[]) {
	const dx = bx - ax;
	const dy = by - ay;
	const along = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)));
	return Math.hypot(ax + along * dx, ay + along * dy);
}
