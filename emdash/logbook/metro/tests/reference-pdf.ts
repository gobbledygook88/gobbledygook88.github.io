/**
 * A small operator's map, drawn as TfL draws its own (inks, ticks, black
 * rings and names), for `pnpm metro trace` to read: the test network's
 * Northern and Victoria lines on a 300 pt page.
 */
import { writeFile } from "node:fs/promises";
import * as mupdf from "mupdf";

type Point = [number, number];

const NORTHERN = "0 0 0 1";
const VICTORIA = "0.85 0.19 0 0";
const PAGE = 300;

/** What's drawn, which a test can change: names to leave off, markers to leave off, markers to add */
export interface MapChanges {
	withoutMarkers?: string[];
	extraStations?: { name: string; at: Point; side: 1 | -1 }[];
}

export async function writeReferencePdf(file: string, { withoutMarkers = [], extraStations = [] }: MapChanges = {}) {
	const content: string[] = [];
	const y = (value: number) => PAGE - value;

	const line = (ink: string, points: Point[]) =>
		content.push(`${ink} K 2.07 w ${points.map(([px, py], index) => `${px} ${y(py)} ${index === 0 ? "m" : "l"}`).join(" ")} S`);
	// A tick: square to a vertical line, out to one side
	const tick = (ink: string, [px, py]: Point, side: 1 | -1) =>
		content.push(`${ink} k ${side > 0 ? px + 1 : px - 3.44} ${y(py) - 0.68} 2.44 1.37 re f`);
	const ring = ([cx, cy]: Point) => content.push(`${NORTHERN} k ${circle(cx, y(cy), 3.27)} ${circle(cx, y(cy), 2.73)} f*`);
	const name = (text: string, [px, py]: Point) => content.push(`BT /F1 4 Tf ${px} ${y(py)} Td (${text}) Tj ET`);

	line(NORTHERN, [[100, 250], [100, 150]]);
	line(NORTHERN, [[100, 150], [80, 130], [80, 90], [100, 70]]);
	line(NORTHERN, [[100, 150], [120, 130], [120, 90], [100, 70]]);
	line(VICTORIA, [[100, 200], [160, 200], [160, 60]]);

	const stations: { name: string; mark: () => void; label: Point }[] = [
		{ name: "Morden", mark: () => tick(NORTHERN, [100, 250], 1), label: [105, 251] },
		{ name: "South Wimbledon", mark: () => tick(NORTHERN, [100, 225], -1), label: [64, 226] },
		{ name: "Stockwell", mark: () => ring([100, 200]), label: [105, 196] },
		{ name: "Kennington", mark: () => ring([100, 150]), label: [105, 151] },
		{ name: "Charing Cross", mark: () => tick(NORTHERN, [80, 110], -1), label: [50, 111] },
		{ name: "Bank", mark: () => tick(NORTHERN, [120, 110], 1), label: [125, 111] },
		{ name: "Camden Town", mark: () => ring([100, 70]), label: [105, 66] },
		{ name: "King's Cross St. Pancras", mark: () => ring([160, 60]), label: [165, 61] },
		...extraStations.map(({ name, at, side }) => ({
			name,
			mark: () => tick(NORTHERN, at, side),
			label: [side > 0 ? at[0] + 5 : at[0] - 40, at[1] + 1] as Point,
		})),
	];
	for (const station of stations) {
		if (!withoutMarkers.includes(station.name)) station.mark();
		name(station.name, station.label);
	}

	const doc = new mupdf.PDFDocument();
	const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));
	const resources = doc.addObject({ Font: { F1: font } });
	doc.insertPage(-1, doc.addPage([0, 0, PAGE, PAGE], 0, resources, content.join("\n")));
	await writeFile(file, doc.saveToBuffer("").asUint8Array());
}

/** A circle as four curves, for the content stream */
function circle(cx: number, cy: number, r: number) {
	const k = 0.5523 * r;
	return [
		`${cx + r} ${cy} m`,
		`${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r} c`,
		`${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy} c`,
		`${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r} c`,
		`${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy} c h`,
	].join(" ");
}
