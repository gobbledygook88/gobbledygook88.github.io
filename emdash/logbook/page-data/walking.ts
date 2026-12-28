/**
 * A year of walking: for each year, a calendar of days (weeks in columns,
 * Monday at the top) shaded by how far I walked, drawn as SVG, and a summary
 * of the year. Each day's distance is in its data-label, which the page shows
 * as a tooltip. Days in months with no record are marked as such, and nothing
 * is drawn after the last day recorded.
 */
import { round, sum } from "./geography.ts";
import type { Journey } from "./history.ts";

const CELL = 11;
const PITCH = 13;
const LEFT = 30;
const TOP = 16;
/** Kilometres a day at which each shade starts */
const SHADES = [0, 2, 5, 10];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 86_400_000;

/** Kilometres walked each day, by local date (YYYY-MM-DD) */
export function walkingByDay(journeys: Journey[]): Map<string, number> {
	const days = new Map<string, number>();
	for (const { mode, date, kilometres } of journeys) {
		if (mode === "walking") days.set(date, (days.get(date) ?? 0) + kilometres);
	}
	return days;
}

/** Each year's distance, days on foot and longest day */
export function walkingYears(days: Map<string, number>) {
	const years = new Map<number, [string, number][]>();
	for (const [date, kilometres] of days) {
		const year = Number(date.slice(0, 4));
		years.set(year, [...(years.get(year) ?? []), [date, kilometres]]);
	}
	return [...years]
		.sort(([a], [b]) => a - b)
		.map(([year, walked]) => {
			const [date, kilometres] = walked.reduce((best, day) => (day[1] > best[1] ? day : best));
			return {
				year,
				kilometres: Math.round(sum(walked.map(([, distance]) => distance))),
				days: walked.filter(([, distance]) => distance >= 0.1).length,
				longest: { date, kilometres: round(kilometres, 1) },
			};
		});
}

export function walkingCalendar(
	year: number,
	days: Map<string, number>,
	{ lastDate, inGap }: { lastDate: string; inGap: (month: string) => boolean },
) {
	const first = Date.UTC(year, 0, 1);
	const length = (Date.UTC(year + 1, 0, 1) - first) / DAY_MS;
	// Monday is 0
	const offset = (new Date(first).getUTCDay() + 6) % 7;
	const columns = Math.ceil((length + offset) / 7);
	const width = LEFT + columns * PITCH;
	const height = TOP + 7 * PITCH;

	const cells: string[] = [];
	const months: string[] = [];
	for (let day = 0; day < length; day++) {
		const time = first + day * DAY_MS;
		const date = new Date(time).toISOString().slice(0, 10);
		if (date > lastDate) break;
		const [column, row] = [Math.floor((day + offset) / 7), (day + offset) % 7];
		const [x, y] = [LEFT + column * PITCH, TOP + row * PITCH];
		if (date.endsWith("-01")) months.push(`<text x="${x}" y="${TOP - 5}">${MONTHS[Number(date.slice(5, 7)) - 1]}</text>`);

		const kilometres = days.get(date) ?? 0;
		const noRecord = kilometres === 0 && inGap(date.slice(0, 7));
		const shade = SHADES.filter((from) => kilometres > from).length;
		const dayName = new Date(time).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
		const label = noRecord ? `${dayName}: no record` : `${dayName}: ${round(kilometres, 1)} km`;
		cells.push(
			`<rect class="${noRecord ? "no-record" : `walked-${shade}`}" data-label="${label}" x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="2"/>`,
		);
	}
	const weekdays = [
		[0, "Mon"],
		[2, "Wed"],
		[4, "Fri"],
	]
		.map(([row, name]) => `<text x="0" y="${TOP + Number(row) * PITCH + CELL - 2}">${name}</text>`)
		.join("");

	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Distance walked each day of ${year}">` +
		`<g class="labels">${months.join("")}${weekdays}</g><g class="days">${cells.join("")}</g></svg>\n`;
	return { svg, width, height };
}
