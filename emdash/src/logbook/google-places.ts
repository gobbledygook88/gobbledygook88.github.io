/**
 * Place Details from Google Places API (New), by the place IDs in Google's
 * location history. Billing goes by the fields asked for: address components
 * and types are "Essentials", the name is "Pro", so the name is only asked
 * for when it isn't already known.
 * https://developers.google.com/maps/documentation/places/web-service/place-details
 */

export interface PlaceDetails {
	name?: string;
	types: string[];
	city?: string;
	/** The first-level division: England, California, Bavaria… */
	region?: string;
	country?: string;
	/** ISO 3166-1 alpha-2 */
	countryCode?: string;
}

export type PlaceLookup =
	| { outcome: "found"; details: PlaceDetails }
	/** Google no longer knows the ID (or never accepted it) */
	| { outcome: "not_found" }
	/** Over quota: try again later */
	| { outcome: "refused"; message: string }
	/** A passing failure: try again next time */
	| { outcome: "failed"; message: string };

export interface GooglePlaces {
	origin: string;
	key: string;
}

interface AddressComponent {
	longText?: string;
	shortText?: string;
	types?: string[];
}

interface PlaceResponse {
	displayName?: { text?: string };
	types?: string[];
	addressComponents?: AddressComponent[];
	error?: { message?: string };
}

/** Address component types that name a place's town, best first */
const CITY_TYPES = ["locality", "postal_town", "administrative_area_level_3", "administrative_area_level_2"];

export async function lookUpPlace(google: GooglePlaces, id: string, { withName }: { withName: boolean }): Promise<PlaceLookup> {
	const fields = [...(withName ? ["displayName"] : []), "types", "addressComponents"];
	const response = await fetch(`${google.origin}/v1/places/${encodeURIComponent(id)}?languageCode=en-GB`, {
		headers: { "X-Goog-Api-Key": google.key, "X-Goog-FieldMask": fields.join(",") },
	});
	const body = (await response.json().catch(() => ({}))) as PlaceResponse;
	const message = body.error?.message ?? `HTTP ${response.status}`;

	if (response.ok) return { outcome: "found", details: detailsFrom(body) };
	// 400 is an ID Google no longer accepts at all
	if (response.status === 404 || response.status === 400) return { outcome: "not_found" };
	if (response.status === 429) return { outcome: "refused", message };
	if (response.status === 401 || response.status === 403) {
		throw new Error(`Google Places refused the API key: ${message}`);
	}
	return { outcome: "failed", message };
}

function detailsFrom({ displayName, types = [], addressComponents = [] }: PlaceResponse): PlaceDetails {
	const component = (type: string) => addressComponents.find((candidate) => candidate.types?.includes(type));
	const city = CITY_TYPES.map(component).find(Boolean);
	const country = component("country");

	return {
		name: displayName?.text,
		types,
		city: city?.longText,
		region: component("administrative_area_level_1")?.longText,
		country: country?.longText,
		countryCode: country?.shortText,
	};
}
