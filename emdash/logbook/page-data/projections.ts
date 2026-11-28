/**
 * Map projections for the logbook's SVG maps: [longitude, latitude] in
 * degrees to [x, y] with y pointing down. Scale doesn't matter; the maps are
 * fitted to their width afterwards.
 */

export type Point = [number, number];
export type Projection = (longitude: number, latitude: number) => Point;

const RADIANS = Math.PI / 180;

/**
 * Natural Earth (Šavrič, Jenny, Patterson & Jenny, 2011), a compromise
 * projection for small-scale world maps
 */
export const naturalEarth: Projection = (longitude, latitude) => {
	const lambda = longitude * RADIANS;
	const phi = latitude * RADIANS;
	const phi2 = phi * phi;
	const phi4 = phi2 * phi2;
	const x = lambda * (0.8707 - 0.131979 * phi2 + phi4 * (-0.013791 + phi4 * (0.003971 * phi2 - 0.001529 * phi4)));
	const y = phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4)));
	return [x, -y];
};

/** Plate carrée, stretched to keep shapes right around one latitude: good enough for a country or city */
export const localProjection =
	(centreLatitude: number): Projection =>
	(longitude, latitude) => [longitude * Math.cos(centreLatitude * RADIANS), -latitude];

/** Albers equal-area conic for the contiguous United States */
export const albersUsa: Projection = (() => {
	const [phi1, phi2, phi0, lambda0] = [29.5, 45.5, 37.5, -96].map((degrees) => degrees * RADIANS);
	const n = (Math.sin(phi1) + Math.sin(phi2)) / 2;
	const c = Math.cos(phi1) ** 2 + 2 * n * Math.sin(phi1);
	const rho0 = Math.sqrt(c - 2 * n * Math.sin(phi0)) / n;
	return (longitude, latitude) => {
		const rho = Math.sqrt(c - 2 * n * Math.sin(latitude * RADIANS)) / n;
		const theta = n * (longitude * RADIANS - lambda0);
		return [rho * Math.sin(theta), -(rho0 - rho * Math.cos(theta))];
	};
})();
