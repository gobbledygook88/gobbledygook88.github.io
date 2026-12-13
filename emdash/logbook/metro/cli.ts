/**
 * The logbook's transport maps of London and Hong Kong.
 *
 *   pnpm metro build
 *
 * checks what's in logbook/metro/travelled/<city>.json against each city's
 * network and draws the maps into the site. To change a network (a new line,
 * station or extension; see cities.ts), or follow a new edition of the
 * operator's map:
 *
 *   pnpm metro import <city> [--osm <saved Overpass JSON>]
 *   pnpm metro trace <city> --pdf <the operator's map> [--hints <JSON>]
 *   pnpm metro overlay <city> --pdf <the operator's map> --out <PNG>
 *
 * `import` reads the lines from OpenStreetMap; `trace` reads where every
 * line and station is drawn on the operator's own map (see trace.ts) into
 * logbook/metro/layouts/<city>.json, listing whatever it couldn't match
 * (`--ocr` reads the map's names off a picture of it, on macOS, where the
 * PDF has them as outlines);
 * `overlay` lays the drawn map over the operator's, to check by eye.
 */
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DRAWN_CITIES, buildMetroMaps } from "./build.ts";
import { CITIES, citySource } from "./cities.ts";
import { type OsmElement, importNetwork, overpassQuery } from "./import.ts";
import { type Point, markPoints, readLayout, writeLayout } from "./layout.ts";
import { readNetwork, writeNetwork } from "./network.ts";
import { overlayMap } from "./overlay.ts";
import { overpass } from "./overpass.ts";
import { readReference, readWordsByEye } from "./reference.ts";
import { renderMap } from "./render.ts";
import { traceLayout } from "./trace.ts";
import { readTravelled, resolveTravelled } from "./travelled.ts";

const USAGE = `Usage:
  pnpm metro build [--site <folder>] [--city <city>...]
  pnpm metro import <${CITIES.map(({ id }) => id).join("|")}> [--osm <saved Overpass JSON>]
  pnpm metro trace <${DRAWN_CITIES.join("|")}> --pdf <the operator's map> [--ocr] [--hints <JSON of station id: [x, y]>]
  pnpm metro overlay <${DRAWN_CITIES.join("|")}> --pdf <the operator's map> --out <PNG>
(--data <folder> reads and writes networks/, layouts/ and travelled/ there instead of logbook/metro/)`;

const SITE = fileURLToPath(new URL("../..", import.meta.url));
const DATA = fileURLToPath(new URL(".", import.meta.url));

/** Where a city's network, layout and travelled list are kept */
const files = (data: string) => ({
	network: (city: string) => join(data, "networks", `${city}.json`),
	layout: (city: string) => join(data, "layouts", `${city}.json`),
	travelled: (city: string) => join(data, "travelled", `${city}.json`),
});

async function main() {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: {
			osm: { type: "string" },
			pdf: { type: "string" },
			hints: { type: "string" },
			ocr: { type: "boolean", default: false },
			out: { type: "string" },
			site: { type: "string", default: SITE },
			data: { type: "string", default: DATA },
			city: { type: "string", multiple: true },
		},
	});
	const [command, city, ...rest] = positionals;
	if (rest.length > 0) throw new Error(USAGE);
	const paths = files(values.data);

	if (command === "build" && !city) {
		for (const line of await buildMetroMaps(values.site, paths, values.city ?? DRAWN_CITIES)) console.log(line);
		return;
	}
	if (command === "import" && city) return importCity(city, paths, values.osm);
	if (command === "trace" && city && values.pdf) return traceCity(city, paths, values.pdf, values.ocr, values.hints);
	if (command === "overlay" && city && values.pdf && values.out) return overlayCity(city, paths, values.pdf, values.out);
	throw new Error(USAGE);
}

async function importCity(id: string, paths: ReturnType<typeof files>, savedOsm?: string) {
	const city = citySource(id);
	const { elements } = savedOsm
		? JSON.parse(await readFile(savedOsm, "utf8"))
		: await overpass<{ elements: OsmElement[] }>(overpassQuery(city));
	const network = importNetwork(city, elements);
	await mkdir(dirname(paths.network(id)), { recursive: true });
	await writeNetwork(network, paths.network(id));
	console.log(`${network.name}: ${network.stations.length} stations, ${network.edges.length} edges`);
}

/** Traces the layout, hinted by where the layout so far (or a file of hints) has each station */
async function traceCity(id: string, paths: ReturnType<typeof files>, pdf: string, ocr: boolean, hintsFile?: string) {
	const recipe = citySource(id).trace;
	if (!recipe) throw new Error(`cities.ts has no trace recipe for ${id}`);
	const network = await readNetwork(id, paths.network(id));
	const hints = new Map<string, Point[]>();
	if (hintsFile) {
		for (const [station, point] of Object.entries(JSON.parse(await readFile(hintsFile, "utf8")) as Record<string, Point>)) {
			hints.set(station, [point]);
		}
	} else {
		const current = await readLayout(id, paths.layout(id)).catch(() => null);
		for (const [station, marks] of Object.entries(current?.stations ?? {})) hints.set(station, markPoints(marks));
	}
	const reference = await readReference(pdf);
	// The MTR's maps have their names as outlines: read them off a picture instead
	if (ocr) reference.words.push(...(await readWordsByEye(pdf)));
	const { layout, problems } = traceLayout(network, reference, recipe, hints);
	await mkdir(dirname(paths.layout(id)), { recursive: true });
	await writeLayout(layout, paths.layout(id));
	console.log(`${network.name}: traced ${Object.keys(layout.lines).length} lines and ${Object.keys(layout.stations).length} stations`);
	if (problems.length > 0) console.log(`To check:\n${problems.map((problem) => `  ${problem}`).join("\n")}`);
}

async function overlayCity(id: string, paths: ReturnType<typeof files>, pdf: string, out: string) {
	const network = await readNetwork(id, paths.network(id));
	const layout = await readLayout(id, paths.layout(id));
	const travelled = resolveTravelled(network, await readTravelled(id, paths.travelled(id)));
	await overlayMap(renderMap(network, layout, travelled).svg, layout, pdf, out);
	console.log(`Laid ${network.name}'s map over ${layout.reference} in ${out}`);
}

main().catch((error: Error) => {
	console.error(error.message);
	process.exitCode = 1;
});
