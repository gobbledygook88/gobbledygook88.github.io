/**
 * The SQL that stores one export in the logbook database. An export replaces
 * its source's visits and journeys that overlap the time it spans, so importing it
 * again, or a newer export that overlaps it, never double counts. Places are
 * merged: an export without a place's name keeps the name already known.
 */
import type { Journey, LocationHistory, Place, Visit } from "../src/logbook/records.ts";

export interface ImportSummary {
	visits: number;
	journeys: number;
	places: number;
	firstTime?: string;
	lastTime?: string;
}

const ROWS_PER_STATEMENT = 100;

export function importSql(history: LocationHistory, importId: string, fileName: string) {
	const places = mergePlaces(history.places);
	const visits = uniqueBy(history.visits, (visit) => visitId(history.source, visit));
	const journeys = uniqueBy(history.journeys, (journey) => journeyId(history.source, journey));
	const records = [...visits.values(), ...journeys.values()];
	const summary: ImportSummary = {
		visits: visits.size,
		journeys: journeys.size,
		places: places.length,
		firstTime: records.map(({ startTime }) => startTime).sort()[0],
		lastTime: records.map(({ endTime }) => endTime).sort().at(-1),
	};
	// Whatever overlaps the export's span, since Google may have moved a
	// boundary slightly between exports
	const replaced = `source = ${literal(history.source)}
		AND end_time > ${literal(summary.firstTime)} AND start_time < ${literal(summary.lastTime)}`;

	const statements = [
		`INSERT INTO imports (id, source, file_name, first_time, last_time, visits, journeys, places) VALUES ${row([
			importId,
			history.source,
			fileName,
			summary.firstTime,
			summary.lastTime,
			summary.visits,
			summary.journeys,
			summary.places,
		])}`,
		`DELETE FROM visits WHERE ${replaced}`,
		`DELETE FROM journeys WHERE ${replaced}`,
		...inserts(
			"places (id, name, address, latitude, longitude, semantic_type)",
			places.map((place) => [place.id, place.name, place.address, place.latitude, place.longitude, place.semanticType]),
			`ON CONFLICT (id) DO UPDATE SET
				name = coalesce(excluded.name, name),
				address = coalesce(excluded.address, address),
				latitude = excluded.latitude,
				longitude = excluded.longitude,
				semantic_type = coalesce(excluded.semantic_type, semantic_type)`,
		),
		...inserts(
			"visits (id, source, import_id, place_id, start_time, end_time, utc_offset_minutes, nested)",
			[...visits].map(([id, visit]) => [
				id,
				history.source,
				importId,
				visit.placeId,
				visit.startTime,
				visit.endTime,
				visit.utcOffsetMinutes,
				visit.nested ? 1 : 0,
			]),
		),
		...inserts(
			`journeys (id, source, import_id, mode, start_time, end_time, utc_offset_minutes, distance_metres,
				start_latitude, start_longitude, end_latitude, end_longitude)`,
			[...journeys].map(([id, journey]) => [
				id,
				history.source,
				importId,
				journey.mode,
				journey.startTime,
				journey.endTime,
				journey.utcOffsetMinutes,
				journey.distanceMetres,
				journey.start?.latitude,
				journey.start?.longitude,
				journey.end?.latitude,
				journey.end?.longitude,
			]),
		),
	];
	return { sql: `${statements.join(";\n")};\n`, summary };
}

const visitId = (source: string, visit: Visit) => `${source}:${visit.startTime}:${visit.placeId}`;
const journeyId = (source: string, journey: Journey) => `${source}:${journey.startTime}`;

/** One row per place, filling in what any of its mentions knows */
function mergePlaces(places: Place[]): Place[] {
	const merged = new Map<string, Place>();
	for (const place of places) {
		const known = merged.get(place.id);
		merged.set(place.id, {
			...place,
			name: place.name ?? known?.name,
			address: place.address ?? known?.address,
			semanticType: place.semanticType ?? known?.semanticType,
		});
	}
	return [...merged.values()];
}

function uniqueBy<T>(items: T[], idOf: (item: T) => string): Map<string, T> {
	return new Map(items.map((item) => [idOf(item), item]));
}

type Value = string | number | null | undefined;

function inserts(table: string, rows: Value[][], conflict = ""): string[] {
	const statements = [];
	for (let start = 0; start < rows.length; start += ROWS_PER_STATEMENT) {
		const values = rows.slice(start, start + ROWS_PER_STATEMENT).map(row).join(",\n");
		statements.push(`INSERT INTO ${table} VALUES\n${values}\n${conflict}`);
	}
	return statements;
}

const row = (values: Value[]) => `(${values.map(literal).join(", ")})`;

function literal(value: Value): string {
	if (value === null || value === undefined) return "NULL";
	if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
	return `'${value.replaceAll("'", "''")}'`;
}
