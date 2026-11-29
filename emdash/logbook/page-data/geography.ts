/** Distances, and naming a point after what's around it */
import { areaContaining } from "../../src/logbook/regions.ts";
import type { Boundaries } from "../boundaries.ts";
import type { History } from "./history.ts";

export type Point = { latitude: number; longitude: number };

/**
 * Names a point by what's around it: the biggest city nearby in the same
 * country (Natural Earth's populated places), or a visited place's town.
 */
export function placeNamer(history: History, { cities, countries }: Pick<Boundaries, "cities" | "countries">) {
	const withCity = history.places.filter((place) => place.city);
	const withCountry = history.places.filter((place) => place.country);
	// A country's name comes from its main outline, not an outlying territory's
	const countryNames = new Map(
		countries.features
			.filter(({ properties }) => properties.main)
			.map(({ properties }) => [String(properties.code), String(properties.name)]),
	);
	const countryOf = (point: Point) => areaContaining(countries.areas, point, { inCountry: true });
	const bigCity = (point: Point, kilometres: number) => {
		const country = countryOf(point);
		const sameCountry = cities.filter((city) => city.country === country && kilometresBetween(city, point) <= kilometres);
		return maxBy(sameCountry, (city) => city.population)?.name;
	};
	/** The town Google gave a visited place nearby, without any district after a comma */
	const town = (point: Point, kilometres: number) => {
		const place = minBy(withCity, (candidate) => kilometresBetween(candidate, point));
		return place?.city && kilometresBetween(place, point) <= kilometres ? place.city.split(",")[0] : undefined;
	};
	/** The country it's in, or failing that (out at sea) the country of a visited place nearby */
	const country = (point: Point) => {
		const nearby = minBy(withCountry, (place) => kilometresBetween(place, point));
		const nearbyCountry = nearby && kilometresBetween(nearby, point) <= 60 ? nearby.country?.name : undefined;
		return countryNames.get(countryOf(point) ?? "") ?? nearbyCountry ?? "";
	};
	return {
		/** An airport is named after the city it serves, not its suburb */
		airport: (point: Point) => bigCity(point, 75) ?? town(point, 60) ?? country(point),
		/** A station is named after its city, or failing that its own town */
		station: (point: Point) => bigCity(point, 20) ?? town(point, 3) ?? bigCity(point, 100) ?? town(point, 60) ?? country(point),
	};
}

/** Great-circle distance */
export function kilometresBetween(
	a: { latitude: number; longitude: number },
	b: { latitude: number; longitude: number },
): number {
	const radians = Math.PI / 180;
	const dLatitude = (b.latitude - a.latitude) * radians;
	const dLongitude = (b.longitude - a.longitude) * radians;
	const h =
		Math.sin(dLatitude / 2) ** 2 +
		Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * Math.sin(dLongitude / 2) ** 2;
	return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function minBy<T>(items: T[], score: (item: T) => number): T | undefined {
	let best: T | undefined;
	let bestScore = Number.POSITIVE_INFINITY;
	for (const item of items) {
		const itemScore = score(item);
		if (itemScore < bestScore) [best, bestScore] = [item, itemScore];
	}
	return best;
}

export const maxBy = <T>(items: T[], score: (item: T) => number) => minBy(items, (item) => -score(item));
export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
export const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;
