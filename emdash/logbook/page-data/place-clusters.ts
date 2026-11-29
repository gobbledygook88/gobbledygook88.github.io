/**
 * The places map without exact locations. Supercluster (the clustering
 * behind Mapbox and MapLibre) gathers places that would sit close together
 * on screen into clusters, separately for each zoom level, and puts each
 * cluster at the average position of its places, so it sits where they are.
 * Only clusters are published: their position and how many places they hold.
 * A cluster of one or two places would sit on them, so it's rounded to about
 * a kilometre, and the map can't zoom in past MAX_ZOOM.
 */
import Supercluster from "supercluster";

export const MIN_ZOOM = 1;
/** The places map can't zoom in further than this */
export const MAX_ZOOM = 11;
/** How close, in screen pixels, places must be to share a cluster */
const CLUSTER_RADIUS = 60;
/** Clusters smaller than this are rounded */
const FEWEST_EXACT = 3;

/** A cluster: [latitude, longitude, places] */
export type Cluster = [number, number, number];

export function placeClusters(places: { latitude: number; longitude: number }[]) {
	const index = new Supercluster({ radius: CLUSTER_RADIUS, minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM });
	index.load(
		places.map(({ latitude, longitude }) => ({
			type: "Feature" as const,
			properties: {},
			geometry: { type: "Point" as const, coordinates: [longitude, latitude] },
		})),
	);

	const zooms: Record<string, Cluster[]> = {};
	for (let zoom = MIN_ZOOM; zoom <= MAX_ZOOM; zoom++) {
		zooms[zoom] = index.getClusters([-180, -90, 180, 90], zoom).map(({ geometry, properties }) => {
			const count = "point_count" in properties ? Number(properties.point_count) : 1;
			const [longitude, latitude] = geometry.coordinates;
			const decimals = count < FEWEST_EXACT ? 2 : 4;
			return [round(latitude, decimals), round(longitude, decimals), count];
		});
	}
	return { minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM, zooms };
}

const round = (degrees: number, decimals: number) => Math.round(degrees * 10 ** decimals) / 10 ** decimals;
