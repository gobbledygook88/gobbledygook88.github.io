/**
 * The trip map: a pin for every waypoint with coordinates, drawn larger for the
 * waypoint the reader points at, and the route line when there's a route file.
 */
import L from "leaflet";
import pinIconUrl from "../icons/location-dot-solid.svg?url";
import foodIconUrl from "../icons/utensils-solid.svg?url";
import { ACCENT, createMap, fetchGeoJson, numberFrom, viewFrom, type MapFrame } from "./map-base";

const ROUTE_STYLE: L.PathOptions = { color: ACCENT, weight: 3, opacity: 0.65, className: "route-line" };

/** Room around the pins so none sits on the map's edge, and no closer than a town's streets. */
const PINS_FIT: L.FitBoundsOptions = { padding: [24, 24], maxZoom: 14 };

const USUAL_SIZE: L.PointTuple = [12, 16];
const ENLARGED_SIZE: L.PointTuple = [18, 24];

/** Keeps the pin the reader points at above its neighbours. */
const RAISED = 1000;

type PinKind = "food" | "pin";

const pinIcon = (iconUrl: string, [width, height]: L.PointTuple) =>
	L.icon({ iconUrl, iconSize: [width, height], iconAnchor: [width / 2, height] });

const sizesOf = (iconUrl: string) => ({ usual: pinIcon(iconUrl, USUAL_SIZE), enlarged: pinIcon(iconUrl, ENLARGED_SIZE) });

const ICONS: Record<PinKind, { usual: L.Icon; enlarged: L.Icon }> = {
	food: sizesOf(foodIconUrl),
	pin: sizesOf(pinIconUrl),
};

/** Food stops have their own pin; every other kind of waypoint gets the plain one. */
const pinKindOf = (icon: string | undefined): PinKind => (icon === "food" ? "food" : "pin");

/** A waypoint on the page that has coordinates. */
interface PlacedWaypoint {
	element: HTMLElement;
	position: L.LatLngTuple;
	title: string;
	kind: PinKind;
}

function placedWaypoints(elements: Iterable<HTMLElement>): PlacedWaypoint[] {
	return [...elements].flatMap((element): PlacedWaypoint[] => {
		const latitude = numberFrom(element.dataset.latitude);
		const longitude = numberFrom(element.dataset.longitude);
		if (latitude === undefined || longitude === undefined) return [];
		const { title = "", icon } = element.dataset;
		return [{ element, position: [latitude, longitude], title, kind: pinKindOf(icon) }];
	});
}

function pinsFrame(waypoints: PlacedWaypoint[]): MapFrame | undefined {
	if (waypoints.length === 0) return undefined;
	return { bounds: L.latLngBounds(waypoints.map((waypoint) => waypoint.position)), fit: PINS_FIT };
}

async function drawRoute(map: L.Map, url: string, zoom: number | undefined) {
	const geoJson = await fetchGeoJson(url);
	if (!geoJson) return;
	const route = L.geoJSON(geoJson, { style: ROUTE_STYLE }).addTo(map);
	map.fitBounds(route.getBounds());
	if (zoom !== undefined) map.setZoom(zoom);
}

function pinWaypoints(map: L.Map, waypoints: PlacedWaypoint[]) {
	let shrinkLast: (() => void) | undefined;

	for (const { element, position, title, kind } of waypoints) {
		const icons = ICONS[kind];
		const pin = L.marker(position, { icon: icons.usual, alt: title, title, keyboard: false }).addTo(map);

		// pointerenter covers mouse hover and touch taps
		element.addEventListener("pointerenter", () => {
			shrinkLast?.();
			pin.setIcon(icons.enlarged).setZIndexOffset(RAISED);
			shrinkLast = () => pin.setIcon(icons.usual).setZIndexOffset(0);
		});
	}
}

export function initRouteMap(element: HTMLElement) {
	const { routeUrl, zoom } = element.dataset;
	const waypoints = placedWaypoints(document.querySelectorAll<HTMLElement>(".waypoint"));

	// A centre set on the trip wins over fitting the pins; the route, once loaded, wins over both
	const map = createMap(element, viewFrom(element.dataset) ?? pinsFrame(waypoints));
	if (routeUrl) void drawRoute(map, routeUrl, numberFrom(zoom));
	pinWaypoints(map, waypoints);
}
