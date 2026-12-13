/**
 * Reads an operator's own map (a PDF, as TfL and the MTR publish them) for
 * `pnpm metro trace`: every shape on its first page, with its ink and
 * stroke width, as points on the page, and every line of text with where it
 * sits. Curves come back as short straight steps, finely enough to follow.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import * as mupdf from "mupdf";
import sharp from "sharp";

export type Point = [number, number];

export interface Drawing {
	kind: "fill" | "stroke";
	/** The ink: "cmyk:0.06,0.98,1,0.01", "PANTONE 485 C:1" for a spot colour, or "#rrggbb" */
	ink: string;
	/** A stroke's width, in points on the page */
	width?: number;
	dashed?: boolean;
	/** Its outlines, each a run of points */
	paths: Point[][];
}

export interface Words {
	text: string;
	/** x, y, width, height on the page */
	box: [number, number, number, number];
	/** Its words one by one, where they were read off the picture (names printed side by side can run together) */
	words?: Words[];
}

export interface Reference {
	/** The page's width and height, in points */
	size: Point;
	drawings: Drawing[];
	words: Words[];
}

/** Straight steps per curve */
const CURVE_STEPS = 8;

export async function readReference(pdf: string): Promise<Reference> {
	const page = await firstPage(pdf);
	const drawings: Drawing[] = [];
	const device = new mupdf.Device({
		fillPath(path, _evenOdd, ctm, colourSpace, colour) {
			drawings.push({ kind: "fill", ink: inkOf(colourSpace, colour), paths: outlines(path, ctm) });
		},
		strokePath(path, stroke, ctm, colourSpace, colour) {
			drawings.push({
				kind: "stroke",
				ink: inkOf(colourSpace, colour),
				width: round(stroke.getLineWidth() * Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]))),
				dashed: (stroke.getDashes()?.length ?? 0) > 0,
				paths: outlines(path, ctm),
			});
		},
	});
	page.run(device, mupdf.Matrix.identity);
	device.close();

	const words: Words[] = [];
	const text = JSON.parse(page.toStructuredText("preserve-whitespace").asJSON()) as {
		blocks: { lines?: { text: string; bbox: { x: number; y: number; w: number; h: number } }[] }[];
	};
	for (const { lines = [] } of text.blocks) {
		for (const { text, bbox } of lines) if (text.trim()) words.push({ text: text.trim(), box: [bbox.x, bbox.y, bbox.w, bbox.h] });
	}
	const [, , width, height] = page.getBounds();
	return { size: [width, height], drawings, words };
}

/** The page as a PNG, `scale` pixels to the point, to lay a drawn map over */
export async function renderReference(pdf: string, scale: number) {
	const page = await firstPage(pdf);
	return page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false).asPNG();
}

async function firstPage(pdf: string) {
	return mupdf.Document.openDocument(await readFile(pdf), "application/pdf").loadPage(0);
}

function inkOf(colourSpace: mupdf.ColorSpace, colour: number[]) {
	const values = Array.from(colour, (value) => +value.toFixed(2)).join(",");
	const name = colourSpace.getName();
	const spot = name.match(/^Separation\([^,]+,(.+)\)$/);
	if (spot) return `${spot[1]}:${values}`;
	if (colourSpace.isCMYK()) return `cmyk:${values}`;
	const rgb = colourSpace.isGray() ? [colour[0], colour[0], colour[0]] : Array.from(colour);
	return `#${rgb.map((value) => Math.round(value * 255).toString(16).padStart(2, "0")).join("")}`;
}

function outlines(path: mupdf.Path, ctm: mupdf.Matrix): Point[][] {
	const onPage = (x: number, y: number): Point => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
	const runs: Point[][] = [];
	let run: Point[] = [];
	let last: Point = [0, 0];
	path.walk({
		moveTo(x, y) {
			last = onPage(x, y);
			run = [last];
			runs.push(run);
		},
		lineTo(x, y) {
			last = onPage(x, y);
			run.push(last);
		},
		curveTo(x1, y1, x2, y2, x3, y3) {
			const [p0, p1, p2, p3] = [last, onPage(x1, y1), onPage(x2, y2), onPage(x3, y3)];
			for (let step = 1; step <= CURVE_STEPS; step++) {
				const t = step / CURVE_STEPS;
				const u = 1 - t;
				const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
				run.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
			}
			last = p3;
		},
		closePath() {
			if (run.length > 0) run.push(run[0]);
		},
	});
	return runs.map((points) => points.map(([x, y]) => [round(x), round(y)] as Point));
}

const round = (value: number) => Math.round(value * 100) / 100;

/** The longest side, in pixels, of the picture of the map read for words */
const OCR_PIXELS = 8000;

/**
 * The words printed on the map, read off a picture of it with macOS's
 * Vision framework (ocr.swift): for maps whose names are outlines, not text.
 * The picture has only the map's lettering (its small filled shapes, in
 * black on white), none of its lines or markers, which hide words among them.
 */
export async function readWordsByEye(pdf: string): Promise<Words[]> {
	// Each picture reads some names the other misses
	return [...(await readLettering(pdf)), ...(await readPicture(pdf))];
}

async function readPicture(pdf: string) {
	const page = await firstPage(pdf);
	const [, , width, height] = page.getBounds();
	const scale = Math.min(6, OCR_PIXELS / Math.max(width, height));
	return readImage(page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false).asPNG(), scale);
}

async function readLettering(pdf: string) {
	const { size, drawings } = await readReference(pdf);
	const [width, height] = size;
	const scale = Math.min(6, OCR_PIXELS / Math.max(width, height));
	const largest = Math.hypot(width, height) * 0.012;
	const letters = drawings.filter(({ kind, ink, paths }) => {
		if (kind !== "fill" || ink === "cmyk:0,0,0,0" || ink === "#ffffff" || ink.startsWith("White")) return false;
		const points = paths.flat();
		const xs = points.map(([x]) => x);
		const ys = points.map(([, y]) => y);
		return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) <= largest;
	});
	const d = letters.flatMap(({ paths }) => paths.map((run) => `M${run.map(([x, y]) => `${x} ${y}`).join("L")}Z`)).join("");
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width * scale)}" height="${Math.round(height * scale)}" viewBox="0 0 ${width} ${height}">` +
		`<rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000" fill-rule="evenodd"/></svg>`;
	return readImage(await sharp(Buffer.from(svg), { limitInputPixels: false }).png().toBuffer(), scale);
}

async function readImage(png: Uint8Array, scale: number): Promise<Words[]> {
	const folder = await mkdtemp(join(tmpdir(), "metro-ocr-"));
	try {
		const file = join(folder, "map.png");
		await writeFile(file, png);
		const script = fileURLToPath(new URL("ocr.swift", import.meta.url));
		const { stdout } = await promisify(execFile)("swift", [script, file, String(scale)], { maxBuffer: 64 * 1024 * 1024 });
		return JSON.parse(stdout);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
}
