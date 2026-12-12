/** What every map on the site shares: Leaflet, tiles and colours. */
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "../styles/map.css";

const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
const CARTO_ATTRIBUTION = `${OSM_ATTRIBUTION}, &copy; <a href="https://carto.com/attributions">CARTO</a>`;

/**
 * CARTO's Voyager basemap (the old site's look) when there's a CARTO Basemaps
 * key: free for non-commercial use, but without one every tile is an "API key
 * required" placeholder (https://carto.com/basemaps/apikey). Without a key,
 * OpenStreetMap's own tiles (https://operations.osmfoundation.org/policies/tiles/),
 * faded so they don't compete with the route.
 */
function basemap(): L.TileLayer {
	const cartoKey = import.meta.env.PUBLIC_CARTO_BASEMAPS_KEY;
	if (cartoKey) {
		const tiles = `https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey)}`;
		return L.tileLayer(tiles, { maxZoom: 20, attribution: CARTO_ATTRIBUTION });
	}
	return L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
		maxZoom: 19,
		attribution: OSM_ATTRIBUTION,
		className: "muted-tiles",
	});
}

export const ACCENT = "#ff7800";

export interface MapView {
	centre: L.LatLngExpression;
	zoom: number;
}

/** Where a map first looks: a centre and zoom, or an area to fit in view. */
export type MapFrame = MapView | { bounds: L.LatLngBounds; fit?: L.FitBoundsOptions };

const LONDON: MapView = { centre: [51.505, -0.09], zoom: 13 };

/** The frame is set before the tiles are added, so only its tiles are fetched. */
export function createMap(element: HTMLElement, frame: MapFrame = LONDON, options: L.MapOptions = {}) {
	const map = L.map(element, options);
	if ("bounds" in frame) map.fitBounds(frame.bounds, frame.fit);
	else map.setView(frame.centre, frame.zoom);
	basemap().addTo(map);
	return map;
}

/** Parses a numeric data attribute; undefined when missing or not a number. */
export function numberFrom(value: string | undefined): number | undefined {
	const parsed = Number.parseFloat(value ?? "");
	return Number.isFinite(parsed) ? parsed : undefined;
}

/** A view from latitude/longitude/zoom data attributes, if all are set. */
export function viewFrom(dataset: DOMStringMap): MapView | undefined {
	const latitude = numberFrom(dataset.latitude);
	const longitude = numberFrom(dataset.longitude);
	const zoom = numberFrom(dataset.zoom);
	if (latitude === undefined || longitude === undefined) return undefined;
	return { centre: [latitude, longitude], zoom: zoom ?? LONDON.zoom };
}

export async function fetchGeoJson(url: string): Promise<GeoJSON.GeoJsonObject | undefined> {
	const response = await fetch(url);
	return response.ok ? response.json() : undefined;
}
