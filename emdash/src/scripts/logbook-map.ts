/**
 * The logbook's zoomable maps. Each is created, and its data downloaded, only
 * when the reader scrolls near it. Both draw the same orange markers:
 * - clusters: how many places are around each spot (logbook_places.json,
 *   clusters per zoom level built by Supercluster), never where any one place
 *   is. Each cluster shows its count; selecting it zooms in. The map can't
 *   zoom past the finest clusters.
 * - pins: a handful of named places (GeoJSON points), each with a pop-up
 */
import L from "leaflet";
import { createMap, fetchGeoJson, viewFrom } from "./map-base";

type MapKind = "clusters" | "pins";

interface PlaceClusters {
	minZoom: number;
	maxZoom: number;
	/** Per zoom level: [latitude, longitude, places] for each cluster */
	zooms: Record<string, [number, number, number][]>;
}

const pinIcon = L.divIcon({ className: "logbook-pin", iconSize: [14, 14] });

/** "3,498" is too wide for a bubble: "3.5k" */
const shortCount = (places: number) =>
	places >= 1000 ? `${(places / 1000).toFixed(places >= 10_000 ? 0 : 1)}k` : String(places);

function clusterIcon(places: number) {
	const size = Math.round(24 + 9 * Math.log10(places));
	return L.divIcon({
		className: "logbook-cluster",
		html: `<span>${shortCount(places)}</span>`,
		iconSize: [size, size],
	});
}

function showClusters(element: HTMLElement, clusters: PlaceClusters) {
	const map = createMap(element, viewFrom(element.dataset), { minZoom: clusters.minZoom, maxZoom: clusters.maxZoom });
	const markers = L.layerGroup().addTo(map);

	const draw = () => {
		markers.clearLayers();
		const zoom = Math.min(clusters.maxZoom, Math.max(clusters.minZoom, Math.round(map.getZoom())));
		for (const [latitude, longitude, places] of clusters.zooms[zoom] ?? []) {
			const label = `${places.toLocaleString("en-GB")} ${places === 1 ? "place" : "places"}`;
			const marker = L.marker([latitude, longitude], {
				icon: places === 1 ? pinIcon : clusterIcon(places),
				title: label,
				alt: label,
			});
			// A cluster opens up as the map zooms in on it
			if (zoom < clusters.maxZoom) marker.on("click", () => map.setView([latitude, longitude], zoom + 2));
			else marker.bindPopup(label);
			marker.addTo(markers);
		}
	};
	map.on("zoomend", draw);

	const finest = clusters.zooms[clusters.maxZoom] ?? [];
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

	if ((kind as MapKind) === "clusters") {
		const response = await fetch(layerUrl);
		if (response.ok) showClusters(element, await response.json());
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
