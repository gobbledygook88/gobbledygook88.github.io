/**
 * The location history as the page data needs it: every visited place with
 * its country worked out, and every visit and journey with its local date.
 */
import { areaContaining } from "../../src/logbook/regions.ts";
import type { Boundaries } from "../boundaries.ts";
import { type Database, queryRows } from "../database.ts";
import { kilometresBetween } from "./geography.ts";

export interface Country {
	code: string;
	name: string;
	continent: string;
}

export interface Place {
	id: string;
	name: string | null;
	latitude: number;
	longitude: number;
	semanticType: string | null;
	types: string[];
	city: string | null;
	country: Country | undefined;
	ukCounty: string | null;
	londonBorough: string | null;
	usState: string | null;
	visits: number;
}

export interface Visit {
	placeId: string;
	/** Inside another visit, e.g. a shop inside a station */
	nested: boolean;
	/** Local date, YYYY-MM-DD */
	date: string;
	/** Milliseconds since the epoch */
	startMs: number;
	endMs: number;
}

export interface Journey {
	mode: string;
	/** Impossibly fast for what Google said it was: a glitch */
	implausible: boolean;
	date: string;
	/** Milliseconds since the epoch */
	startMs: number;
	endMs: number;
	kilometres: number;
	start?: { latitude: number; longitude: number };
	end?: { latitude: number; longitude: number };
	/** The route taken, start to end */
	path: { latitude: number; longitude: number }[];
}

export interface History {
	places: Place[];
	visits: Visit[];
	journeys: Journey[];
}

interface PlaceRow {
	id: string;
	name: string | null;
	latitude: number;
	longitude: number;
	semantic_type: string | null;
	google_types: string | null;
	city: string | null;
	country_code: string | null;
	uk_county: string | null;
	london_borough: string | null;
	us_state: string | null;
	visits: number;
}

interface VisitRow {
	place_id: string;
	nested: number;
	start_time: string;
	end_time: string;
	utc_offset_minutes: number | null;
}

interface JourneyRow {
	mode: string;
	start_time: string;
	end_time: string;
	utc_offset_minutes: number | null;
	distance_metres: number | null;
	start_latitude: number | null;
	start_longitude: number | null;
	end_latitude: number | null;
	end_longitude: number | null;
	path: string | null;
}

export async function readHistory(database: Database, boundaries: Boundaries): Promise<History> {
	// One query at a time: a local database is a single SQLite file
	const placeRows = await queryRows<PlaceRow>(
		database,
		`SELECT places.*, count(visits.id) AS visits FROM places
		JOIN visits ON visits.place_id = places.id GROUP BY places.id`,
	);
	const visitRows = await queryRows<VisitRow>(database, "SELECT place_id, nested, start_time, end_time, utc_offset_minutes FROM visits");
	const journeyRows = await queryRows<JourneyRow>(
		database,
		`SELECT mode, start_time, end_time, utc_offset_minutes, distance_metres,
			start_latitude, start_longitude, end_latitude, end_longitude, path FROM journeys`,
	);
	const countries = countryDetails(boundaries);

	return {
		places: placeRows.map((row) => ({
			id: row.id,
			name: row.name,
			latitude: row.latitude,
			longitude: row.longitude,
			semanticType: row.semantic_type,
			types: row.google_types ? JSON.parse(row.google_types) : [],
			city: row.city,
			// A place Google no longer knows has no country of its own, so its position decides
			country: countries.get(row.country_code ?? areaContaining(boundaries.countries.areas, row, { inCountry: true }) ?? ""),
			ukCounty: row.uk_county,
			londonBorough: row.london_borough,
			usState: row.us_state,
			visits: row.visits,
		})),
		visits: visitRows.map((row) => ({
			placeId: row.place_id,
			nested: row.nested === 1,
			date: localDate(row.start_time, row.utc_offset_minutes),
			startMs: Date.parse(row.start_time),
			endMs: Date.parse(row.end_time),
		})),
		journeys: journeyRows.map((row) => {
			const kilometres = (row.distance_metres ?? 0) / 1000;
			const hours = (Date.parse(row.end_time) - Date.parse(row.start_time)) / 3_600_000;
			const mode = likelyMode(row.mode, kilometres, hours);
			const start = coordinates(row.start_latitude, row.start_longitude);
			const end = coordinates(row.end_latitude, row.end_longitude);
			// Ends much further apart than the distance Google measured: the ends are wrong
			const ends = start && end ? kilometresBetween(start, end) : 0;
			const teleports = ends > Math.max(50, 2 * kilometres);
			return {
				mode,
				implausible: (mode === "unknown" && row.mode !== "unknown") || teleports,
				date: localDate(row.start_time, row.utc_offset_minutes),
				startMs: Date.parse(row.start_time),
				endMs: Date.parse(row.end_time),
				kilometres,
				start,
				end,
				path: row.path
					? (JSON.parse(row.path) as [number, number][]).map(([latitude, longitude]) => ({ latitude, longitude }))
					: [],
			};
		}),
	};
}

/** Fastest believable average speeds, in km/h, and longest believable journeys, in km */
const LIMITS: Record<string, { speed: number; distance?: number }> = {
	walking: { speed: 8, distance: 60 },
	running: { speed: 25, distance: 100 },
	cycling: { speed: 45, distance: 300 },
	car: { speed: 160 },
	taxi: { speed: 160 },
	bus: { speed: 160 },
	train: { speed: 350 },
};

/** A flight's average speed is somewhere between these, and even a short hop takes a while */
const FLIGHT = { slowestSpeed: 250, fastestSpeed: 1000, shortestHours: 0.75 };

/**
 * What Google's guess most likely was. The old Takeout sometimes calls a long
 * trip "walking", and often gives no mode for a flight: a journey too fast or
 * long for its mode is unknown, and a long one at a flight's speed is a
 * flight. Anything faster than a plane is a glitch.
 */
function likelyMode(mode: string, kilometres: number, hours: number): string {
	// No time taken: impossibly fast only if it went anywhere
	const speed = hours > 0 ? kilometres / hours : kilometres > 1 ? Number.POSITIVE_INFINITY : 0;
	const flightLike = speed >= FLIGHT.slowestSpeed && speed <= FLIGHT.fastestSpeed && hours >= FLIGHT.shortestHours;
	if (kilometres >= 150 && flightLike) return "flight";
	const limit = LIMITS[mode];
	if (limit && (speed > limit.speed || kilometres > (limit.distance ?? Number.POSITIVE_INFINITY))) return "unknown";
	return mode;
}

/** Each country's name and continent, by code, from the Natural Earth boundaries */
function countryDetails({ countries }: Boundaries): Map<string, Country> {
	const details = new Map<string, Country>();
	for (const { properties } of countries.features) {
		const code = String(properties.code);
		if (properties.main || !details.has(code)) {
			details.set(code, { code, name: String(properties.name), continent: String(properties.continent) });
		}
	}
	return details;
}

/** The date where it happened; UTC when the export didn't say (the old Takeout) */
function localDate(utcTime: string, offsetMinutes: number | null): string {
	return new Date(Date.parse(utcTime) + (offsetMinutes ?? 0) * 60_000).toISOString().slice(0, 10);
}

const coordinates = (latitude: number | null, longitude: number | null) =>
	latitude === null || longitude === null ? undefined : { latitude, longitude };
