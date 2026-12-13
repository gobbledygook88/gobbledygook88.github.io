/**
 * Lays a city's drawn map over the operator's own, to check by eye that
 * every station and line lies exactly on theirs: `pnpm metro overlay`.
 * The map is drawn in the reference's own points (layout.ts), so the one
 * fits over the other as it is; ours goes on top at full strength, a little
 * see-through.
 */
import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import type { Layout } from "./layout.ts";
import { renderReference } from "./reference.ts";

export async function overlayMap(svg: string, layout: Layout, pdf: string, out: string, scale = 3) {
	const [pageWidth, pageHeight] = layout.size;
	const inside = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
	const drawn =
		`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(pageWidth * scale)}" height="${Math.round(pageHeight * scale)}" ` +
		`viewBox="0 0 ${pageWidth} ${pageHeight}"><g opacity="0.75">${inside}</g></svg>`;
	const reference = await renderReference(pdf, scale);
	const png = await sharp(reference)
		.resize(Math.round(pageWidth * scale), Math.round(pageHeight * scale))
		.composite([{ input: Buffer.from(drawn), top: 0, left: 0 }])
		.png()
		.toBuffer();
	await writeFile(out, png);
}
