/**
 * Which places the page may name or draw. Counts (countries, cities,
 * counties…) use every place, but only public places appear by name:
 * - named, and not taken by Google to be the owner's home, work or a
 *   searched address
 * - not only an address (a home has types like `premise`, `street_address`)
 * - visited at most 50 times: anywhere more regular is home, work or nearby
 * - over 30 m from any of the above, since Google's old exports often named
 *   a home or office after a business in the same building
 */
import type { Place } from "./history.ts";

export type PublicPlace = Place & { name: string };

const ADDRESS_TYPES = new Set([
	"premise",
	"subpremise",
	"street_address",
	"street_number",
	"route",
	"intersection",
	"plus_code",
	"postal_code",
	"geocode",
	"floor",
	"room",
]);

const MOST_VISITS = 50;
const PRIVATE_RADIUS_METRES = 30;
const METRES_PER_DEGREE = 111_320;

/** Home, work, addresses, and anywhere visited too often to name */
export const privatePlaces = (places: Place[]) => places.filter((place) => !mayBeNamed(place));

export function publicPlaces(places: Place[]): PublicPlace[] {
	const hidden = privatePlaces(places);
	return places
		.filter(mayBeNamed)
		.filter((place) => hidden.every((other) => metresBetween(place, other) > PRIVATE_RADIUS_METRES));
}

function mayBeNamed(place: Place): place is PublicPlace {
	if (!place.name || place.semanticType || place.visits > MOST_VISITS) return false;
	return !(place.types.length > 0 && place.types.every((type) => ADDRESS_TYPES.has(type)));
}

/** On a flat approximation, fine over short distances */
function metresBetween(a: Place, b: Place) {
	const x = (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180);
	return Math.hypot(x, a.latitude - b.latitude) * METRES_PER_DEGREE;
}
