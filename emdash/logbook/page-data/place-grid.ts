/**
 * The places map without exact locations: for each zoom level, places are
 * counted in square grid cells of the map's own (Web Mercator) pixels, and
 * only each cell's centre and count are published. At the closest zoom a
 * cell is about 1.5 km across in London, so no place can be pinpointed.
 */

export const MIN_ZOOM = 1;
/** The places map can't zoom in further than this */
export const MAX_ZOOM = 11;
const CELL_PIXELS = 32;
const TILE_PIXELS = 256;

/** A cell: [latitude, longitude, places], its centre to 4 decimal places */
export type Cell = [number, number, number];

export function placeGrid(places: { latitude: number; longitude: number }[]) {
	const zooms: Record<string, Cell[]> = {};
	for (let zoom = MIN_ZOOM; zoom <= MAX_ZOOM; zoom++) zooms[zoom] = cellsAt(places, zoom);
	return { minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM, zooms };
}

function cellsAt(places: { latitude: number; longitude: number }[], zoom: number): Cell[] {
	const worldPixels = TILE_PIXELS * 2 ** zoom;
	const counts = new Map<string, { column: number; row: number; places: number }>();
	for (const { latitude, longitude } of places) {
		const [x, y] = toPixels(latitude, longitude, worldPixels);
		const [column, row] = [Math.floor(x / CELL_PIXELS), Math.floor(y / CELL_PIXELS)];
		const key = `${column},${row}`;
		const cell = counts.get(key) ?? { column, row, places: 0 };
		cell.places += 1;
		counts.set(key, cell);
	}
	return [...counts.values()].map(({ column, row, places }) => {
		const [latitude, longitude] = fromPixels((column + 0.5) * CELL_PIXELS, (row + 0.5) * CELL_PIXELS, worldPixels);
		return [round(latitude), round(longitude), places];
	});
}

function toPixels(latitude: number, longitude: number, worldPixels: number): [number, number] {
	const sine = Math.sin((Math.max(-85, Math.min(85, latitude)) * Math.PI) / 180);
	const x = ((longitude + 180) / 360) * worldPixels;
	const y = (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * worldPixels;
	return [x, y];
}

function fromPixels(x: number, y: number, worldPixels: number): [number, number] {
	const longitude = (x / worldPixels) * 360 - 180;
	const latitude = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / worldPixels))) * 180) / Math.PI;
	return [latitude, longitude];
}

const round = (degrees: number) => Math.round(degrees * 1e4) / 1e4;
