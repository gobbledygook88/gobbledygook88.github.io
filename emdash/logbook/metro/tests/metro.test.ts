/**
 * `pnpm metro` keeps the logbook's transport maps: it reads each city's lines
 * from OpenStreetMap, traces where the operator's own map draws every line
 * and station, and draws what I've travelled over them.
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { type MapChanges, writeReferencePdf } from "./reference-pdf.ts";

const run = promisify(execFile);
const site = fileURLToPath(new URL("../../..", import.meta.url));
const fixtures = fileURLToPath(new URL("fixtures", import.meta.url));

/** Runs `pnpm metro`; resolves with what it printed, or rejects with what it complained of */
async function metro(args: string[]) {
	try {
		const { stdout } = await run("node", ["logbook/metro/cli.ts", ...args], { cwd: site });
		return stdout;
	} catch (error) {
		throw new Error((error as { stderr: string }).stderr);
	}
}

/** A copy of the small London network, laid out, with what's travelled on it */
async function londonWith(travelled: object) {
	const data = await mkdtemp(join(tmpdir(), "metro-data-"));
	await cp(join(fixtures, "data"), data, { recursive: true });
	await mkdir(join(data, "travelled"), { recursive: true });
	await writeFile(join(data, "travelled", "london.json"), JSON.stringify(travelled));
	return data;
}

async function buildLondon(travelled: object) {
	const data = await londonWith(travelled);
	const output = await mkdtemp(join(tmpdir(), "metro-site-"));
	const report = await metro(["build", "--data", data, "--site", output, "--city", "london"]);
	const svg = await readFile(join(output, "public/travel/logbook/metro-london.svg"), "utf8");
	return { report, svg, output };
}

/** What the map shows for each ridden segment: its line and its stations, as the page reads them */
const segmentsOn = (svg: string) =>
	[...svg.matchAll(/<g class="segment" data-line="([^"]+)" data-stations="([^"]+)">/g)].map(([, line, stations]) => ({
		line,
		stations: stations.split("|").map((name) => name.replace(/&#39;/g, "'")),
	}));

/** The points a ridden segment's line is drawn through */
const segmentPoints = (svg: string) =>
	[...svg.match(/<g class="segment"[^>]*><path d="([^"]+)"/)![1].matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);

const visitedOn = (svg: string) =>
	[...svg.matchAll(/<g class="station visited" data-name="([^"]+)"/g)].map(([, name]) => name).sort();

describe("drawing what I've travelled", () => {
	test("shows each segment with every station along it, and marks the stations visited", async () => {
		const { report, svg } = await buildLondon({
			segments: [{ line: "Northern", from: "Morden", to: "Kennington" }],
			stations: ["morden", "KENNINGTON"],
		});

		assert.deepEqual(segmentsOn(svg), [
			{ line: "Northern line", stations: ["Morden", "South Wimbledon", "Stockwell", "Kennington"] },
		]);
		assert.deepEqual(visitedOn(svg), ["Kennington", "Morden"]);
		assert.match(report, /London: 1 segments through 4 stations, 2 stations visited/);
	});

	test("names stations however they're written", async () => {
		const { svg } = await buildLondon({
			segments: [{ line: "victoria line", from: "Kings Cross St. Pancras", to: "stockwell" }],
		});

		assert.deepEqual(segmentsOn(svg), [{ line: "Victoria line", stations: ["King's Cross St Pancras", "Stockwell"] }]);
	});

	test("takes the branch named in via", async () => {
		const { svg } = await buildLondon({
			segments: [{ line: "Northern", from: "Kennington", to: "Camden Town", via: "Charing Cross" }],
		});

		assert.deepEqual(segmentsOn(svg)[0].stations, ["Kennington", "Charing Cross", "Camden Town"]);
	});

	test("lists only the stations an express line stops at", async () => {
		const { svg } = await buildLondon({ segments: [{ line: "Fast", from: "Morden", to: "Stockwell" }] });

		assert.deepEqual(segmentsOn(svg), [{ line: "Fast line", stations: ["Morden", "Stockwell"] }]);
	});

	test("joins rides along a line that overlap or meet into one stretch, however they were added", async () => {
		const { svg, report } = await buildLondon({
			segments: [
				{ line: "Northern", from: "Stockwell", to: "Morden" },
				{ line: "Northern", from: "South Wimbledon", to: "Kennington" },
				{ line: "Northern", from: "Morden", to: "Stockwell" },
				{ line: "Northern", from: "Kennington", to: "Camden Town", via: "Bank" },
			],
		});

		assert.deepEqual(segmentsOn(svg), [
			{ line: "Northern line", stations: ["Morden", "South Wimbledon", "Stockwell", "Kennington", "Bank", "Camden Town"] },
		]);
		assert.match(report, /London: 1 segments through 6 stations/);
	});

	test("keeps the branches a line was ridden along apart where they part", async () => {
		const { svg } = await buildLondon({
			segments: [
				{ line: "Northern", from: "Morden", to: "Camden Town", via: "Bank" },
				{ line: "Northern", from: "Kennington", to: "Charing Cross" },
			],
		});

		assert.deepEqual(
			segmentsOn(svg).map(({ stations }) => stations),
			[
				["Morden", "South Wimbledon", "Stockwell", "Kennington"],
				["Kennington", "Bank", "Camden Town"],
				["Kennington", "Charing Cross"],
			],
		);
	});

	test("starts the map zoomed in around the city's chosen station", async () => {
		const { svg } = await buildLondon({});
		const [, , width, height] = svg.match(/viewBox="([^"]+)"/)![1].split(" ").map(Number);
		const [, , startWidth, startHeight] = svg.match(/data-start="([^"]+)"/)![1].split(" ").map(Number);

		assert.ok(Math.abs(startWidth - width / 1.6) < 0.2 && Math.abs(startHeight - height / 1.6) < 0.2);
	});

	test("records the map's size for the page", async () => {
		const { output } = await buildLondon({});
		const data = JSON.parse(await readFile(join(output, "src/data/metro-maps.json"), "utf8"));

		assert.deepEqual(
			data.cities.map(({ id, name }: { id: string; name: string }) => ({ id, name })),
			[{ id: "london", name: "London" }],
		);
		assert.ok(data.cities[0].width > 0 && data.cities[0].height > 0);
	});

	test("lists every problem with what's travelled at once", async () => {
		await assert.rejects(
			buildLondon({
				segments: [
					{ line: "Northern", from: "Morden", to: "Kenington" },
					{ line: "Northern", from: "Kennington", to: "Camden Town" },
					{ line: "Victoria", from: "Morden", to: "Stockwell" },
					{ line: "Bakerloo", from: "Bank", to: "Morden" },
				],
				stations: ["Mordor"],
			}),
			(error: Error) => {
				assert.match(error.message, /has no station called "Kenington" \(did you mean "Kennington"\?\)/);
				assert.match(error.message, /Kennington to Camden Town\): the Northern line runs there more than one way; add "via"/);
				assert.match(error.message, /the Victoria line doesn't stop at Morden/);
				assert.match(error.message, /has no line called "Bakerloo"/);
				assert.match(error.message, /has no station called "Mordor"/);
				return true;
			},
		);
	});
});

describe("drawing along the operator's own map", () => {
	test("draws a ridden segment along its line as the map draws it, between the stations' markers", async () => {
		const { svg } = await buildLondon({
			segments: [{ line: "Northern", from: "Kennington", to: "Camden Town", via: "Charing Cross" }],
		});

		assert.deepEqual(segmentPoints(svg), [
			[100, 150],
			[80, 130],
			[80, 110],
			[80, 90],
			[100, 70],
		]);
		assert.match(svg, /<g class="station" data-name="Charing Cross"><g class="marker"><path class="tick" d="M80 110L77 110"/);
	});

	test("leaves off a line that isn't on the map yet, saying so", async () => {
		const { report, svg } = await buildLondon({ segments: [{ line: "Tram", from: "Morden", to: "South Wimbledon" }] });

		assert.deepEqual(segmentsOn(svg), []);
		assert.match(report, /not on the map yet, so not drawn: Tram \(Morden to South Wimbledon\)/);
	});
});

describe("tracing a city from the operator's own map", () => {
	/** The test network, with the operator's map (as changed) to trace it from */
	async function traced(changes: MapChanges = {}) {
		const data = await londonWith({});
		const pdf = join(data, "tube-map.pdf");
		await writeReferencePdf(pdf, changes);
		const report = await metro(["trace", "london", "--pdf", pdf, "--data", data]);
		const layout = JSON.parse(await readFile(join(data, "layouts", "london.json"), "utf8"));
		return { data, pdf, report, layout };
	}

	test("puts each station on the map's own marker and each line along its own drawing", async () => {
		const { report, layout } = await traced();

		assert.match(report, /London: traced 2 lines and 8 stations/);
		assert.doesNotMatch(report, /To check/);
		assert.deepEqual(layout.stations.morden, { ticks: [{ line: "northern", from: [100, 250], to: [103.44, 250] }] });
		assert.deepEqual(layout.stations.stockwell, { rings: [[100, 200]] });
		assert.deepEqual(layout.stations["king-s-cross"], { rings: [[160, 60]] });
		assert.deepEqual(layout.lines.victoria, [
			[
				[100, 200],
				[160, 200],
				[160, 60],
			],
		]);
	});

	test("lists a station it can't find a marker for, and a marker for a station the network hasn't got", async () => {
		const { report } = await traced({
			withoutMarkers: ["Bank"],
			extraStations: [{ name: "Clapham North", at: [100, 175], side: 1 }],
		});

		assert.match(report, /Bank \(Northern line\): no marker on the line near it/);
		assert.match(report, /Northern line: a station marked at [\d.]+, 175\.0 \(by "Clapham North"\) isn't in the network/);
	});

	test("lays the drawn map over the operator's own, to check by eye", async () => {
		const { data, pdf } = await traced();
		const out = join(data, "overlay.png");

		assert.match(await metro(["overlay", "london", "--pdf", pdf, "--out", out, "--data", data]), /Laid London's map over/);
		assert.ok((await stat(out)).size > 0);
	});
});

describe("reading a city's lines from OpenStreetMap", async () => {
	const data = await mkdtemp(join(tmpdir(), "metro-import-"));
	const report = await metro(["import", "hong-kong", "--osm", join(fixtures, "hong-kong-overpass.json"), "--data", data]);
	const network = JSON.parse(await readFile(join(data, "networks", "hong-kong.json"), "utf8"));
	const stationName = (id: string) => network.stations.find((station: { id: string }) => station.id === id)?.name;
	const linesBetween = (a: string, b: string) =>
		network.edges.find(
			({ from, to }: { from: string; to: string }) =>
				[stationName(from), stationName(to)].sort().join("|") === [a, b].sort().join("|"),
		)?.lines;

	test("joins each line's stops in order, under their English names", () => {
		assert.match(report, /Hong Kong: \d+ stations, \d+ edges/);
		assert.deepEqual(linesBetween("Central", "Admiralty"), ["island", "tsuen-wan"]);
		assert.deepEqual(linesBetween("Tsuen Wan", "Tai Wo Hau"), ["tsuen-wan"]);
	});

	test("runs an express line straight between the stations it stops at", () => {
		assert.deepEqual(linesBetween("Kowloon", "Tsing Yi"), ["airport-express"]);
		assert.deepEqual(linesBetween("Kowloon", "Olympic"), ["tung-chung"]);
	});

	test("branches the Racecourse spur off Sha Tin, where its trains leave the line", () => {
		assert.deepEqual(linesBetween("Sha Tin", "Racecourse"), ["east-rail"]);
		assert.equal(linesBetween("Tai Wai", "Racecourse"), undefined);
	});

	test("keeps the trams' stops apart from the MTR stations of the same name", () => {
		const kennedyTowns = network.stations.filter(({ name }: { name: string }) => name === "Kennedy Town");
		assert.equal(kennedyTowns.length, 2);
	});
});
