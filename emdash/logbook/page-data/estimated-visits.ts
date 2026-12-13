/**
 * The places visited on days Google recorded nothing, estimated from the
 * steps walked that day: the more I walk, the more places I go. A straight
 * line fitted to the days that have both (in 2026, about 1.7 visits plus 0.3
 * for every 1,000 steps) gets a month's visits within about 15%, typically.
 */
import { sum } from "./geography.ts";
import type { History } from "./history.ts";

/** Fewer steps than this and the watch was most likely off the wrist */
const FEWEST_STEPS = 1000;

/** Estimated visits on the days Google has nothing for, by month (YYYY-MM) */
export function estimatedVisitsByMonth({ visits, googleDays, dailySteps }: History): Map<string, number> {
	const worn = [...dailySteps].filter(([, steps]) => steps >= FEWEST_STEPS);
	const visitsOn = new Map<string, number>();
	for (const { date } of visits) visitsOn.set(date, (visitsOn.get(date) ?? 0) + 1);

	const line = fitLine(worn.filter(([date]) => googleDays.has(date)).map(([date, steps]) => [steps, visitsOn.get(date) ?? 0]));
	const months = new Map<string, number>();
	if (!line) return months;
	for (const [date, steps] of worn) {
		if (googleDays.has(date)) continue;
		const month = date.slice(0, 7);
		months.set(month, (months.get(month) ?? 0) + Math.max(0, line.intercept + line.slope * steps));
	}
	return new Map([...months].map(([month, estimate]) => [month, Math.round(estimate)]));
}

/** Least squares; undefined when the points can't say how one grows with the other */
function fitLine(points: [number, number][]) {
	if (points.length < 2) return undefined;
	const meanX = sum(points.map(([x]) => x)) / points.length;
	const meanY = sum(points.map(([, y]) => y)) / points.length;
	const spread = sum(points.map(([x]) => (x - meanX) ** 2));
	if (spread === 0) return undefined;
	const slope = sum(points.map(([x, y]) => (x - meanX) * (y - meanY))) / spread;
	return { slope, intercept: meanY - slope * meanX };
}
