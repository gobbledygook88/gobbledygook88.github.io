/**
 * The logbook's zoomable maps. Each is created, and its data downloaded, only
 * when the reader scrolls near it. Both kinds draw the same orange dots:
 * - grid: how many places are in each area (logbook_places.json, counts in
 *   grid cells per zoom level), never where any one place is. A dot's size
 *   follows its count, and the map can't zoom past the finest grid.
 * - pins: a handful of named places (GeoJSON points), each with a pop-up
 */
import L from "leaflet";
import { ACCENT, createMap, fetchGeoJson, viewFrom } from "./map-base";

type MapKind = "grid" | "pins";

interface PlaceGrid {
	minZoom: number;
	maxZoom: number;
	/** Per zoom level: [latitude, longitude, places] for each grid cell */
	zooms: Record<string, [number, number, number][]>;
}

const pinIcon = L.divIcon({ className: "logbook-pin", iconSize: [14, 14] });

function showGrid(element: HTMLElement, grid: PlaceGrid) {
	const map = createMap(element, viewFrom(element.dataset), { minZoom: grid.minZoom, maxZoom: grid.maxZoom });
	const canvas = L.canvas();
	const dots = L.layerGroup().addTo(map);

	const draw = () => {
		dots.clearLayers();
		const zoom = Math.min(grid.maxZoom, Math.max(grid.minZoom, Math.round(map.getZoom())));
		const cells = grid.zooms[zoom] ?? [];
		const most = Math.max(1, ...cells.map(([, , places]) => places));
		for (const [latitude, longitude, places] of cells) {
			const share = Math.sqrt(places / most);
			L.circleMarker([latitude, longitude], {
				renderer: canvas,
				radius: 4 + share * 14,
				stroke: false,
				fillColor: ACCENT,
				fillOpacity: 0.3 + share * 0.45,
			})
				.bindPopup(`${places.toLocaleString("en-GB")} ${places === 1 ? "place" : "places"}`)
				.addTo(dots);
		}
	};
	map.on("zoomend", draw);

	const finest = grid.zooms[grid.maxZoom] ?? [];
	if (!viewFrom(element.dataset) && finest.length > 0) {
		map.fitBounds(L.latLngBounds(finest.map(([latitude, longitude]) => [latitude, longitude])));
	}
	draw();
}

function showPins(element: HTMLElement, geoJson: GeoJSON.GeoJsonObject) {
	const map = createMap(element, viewFrom(element.dataset));
	const layer = L.geoJSON(geoJson, {
		pointToLayer: (feature, latlng) => {
			const name = typeof feature.properties?.name === "string" ? feature.properties.name : "";
			return L.marker(latlng, { icon: pinIcon, title: name, alt: name }).bindPopup(name);
		},
	}).addTo(map);
	if (!viewFrom(element.dataset)) map.fitBounds(layer.getBounds(), { padding: [20, 20] });
}

async function showLayer(element: HTMLElement) {
	const { layerUrl, kind } = element.dataset;
	if (!layerUrl) return;

	if ((kind as MapKind) === "grid") {
		const response = await fetch(layerUrl);
		if (response.ok) showGrid(element, await response.json());
		return;
	}
	const geoJson = await fetchGeoJson(layerUrl);
	if (geoJson) showPins(element, geoJson);
}

export function initLogbookMaps(elements: Iterable<HTMLElement>) {
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				observer.unobserve(entry.target);
				void showLayer(entry.target as HTMLElement);
			}
		},
		{ rootMargin: "200px 0px" },
	);
	for (const element of elements) observer.observe(element);
}
