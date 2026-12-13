/**
 * The cities whose rail networks the logbook draws as transport maps, and the
 * lines on each. Lines are read from OpenStreetMap's route relations (the
 * `osm` ids: one all-stations route per branch is enough), but their names
 * and colours are the operators' own, set here.
 *
 * A new line or extension: add its route here, then run
 * `pnpm metro import <city>` and `pnpm metro trace <city>`.
 */
import type { TraceRecipe } from "./trace.ts";

/** How a city's map is drawn, after its own operator's map */
export type MapStyle = "london" | "hong-kong" | "hong-kong-light-rail" | "tokyo";

/**
 * How a line is drawn within its city's style: a metro line in a solid
 * stroke, a rail line (London's Overground, DLR, Elizabeth line and trams;
 * JR in Tokyo) cased, a light rail or tram line thinner
 */
export type LineKind = "metro" | "rail" | "light";

export interface LineSource {
	/** Stable id, used by the travelled lists, e.g. "northern" */
	id: string;
	name: string;
	colour: string;
	kind: LineKind;
	/** Tokyo's line letter, e.g. "G" for Ginza: station numbers start with it */
	letter?: string;
	/** Its stops are its own, not the other lines' stations of the same name (Hong Kong's trams) */
	standalone?: boolean;
	/**
	 * The ids of lines whose track this one shares, stopping at fewer
	 * stations (the Airport Express along the Tung Chung Line): drawn beside
	 * them, passing the stations between
	 */
	expressAlong?: string[];
	/**
	 * Edges to put right, by station names: a route that runs through a
	 * station without stopping where the line branches off there
	 */
	rewire?: { edge: [string, string]; becomes: [string, string] }[];
	osm: number[];
}

export interface CitySource {
	id: string;
	name: string;
	style: MapStyle;
	/** Stations outside [west, south, east, north] are left off */
	bounds: [number, number, number, number];
	/** [longitude, latitude] of the middle of the map, which a new layout's guesses enlarge */
	centre: [number, number];
	/** The map first shows this station's surroundings, zoomed in this much */
	start: { station: string; zoom: number };
	lines: LineSource[];
	/** Names as OpenStreetMap has them → as the map shows them */
	renames?: Record<string, string>;
	/** How to trace the layout from the operator's own map (see trace.ts); a city without one isn't drawn yet */
	trace?: TraceRecipe;
}

export const CITIES: CitySource[] = [
	{
		id: "london",
		name: "London",
		style: "london",
		bounds: [-1.1, 51.25, 0.35, 51.75],
		centre: [-0.1246, 51.5085],
		start: { station: "Charing Cross", zoom: 1.6 },
		trace: {
			reference: "TfL Standard Tube Map, September 2026",
			lineWidths: [2, 2.3],
			stations: "tfl",
			within: 30,
			printed: { "King's Cross St Pancras": "King's Cross & St Pancras International" },
			lines: {
				bakerloo: ["cmyk:0,0.58,1,0.33"],
				central: ["cmyk:0.06,0.98,1,0.01"],
				circle: ["cmyk:0,0.18,1,0"],
				district: ["cmyk:0.96,0.27,1,0.15"],
				"hammersmith-city": ["cmyk:0.03,0.48,0.15,0"],
				jubilee: ["cmyk:0.55,0.41,0.38,0.05"],
				metropolitan: ["cmyk:0.41,1,0.41,0.21"],
				northern: ["cmyk:0,0,0,1"],
				piccadilly: ["cmyk:1,0.97,0.03,0.03"],
				victoria: ["cmyk:0.85,0.19,0,0", "cmyk:0.81,0.18,0,0"],
				"waterloo-city": ["cmyk:0.47,0,0.32,0"],
				elizabeth: ["cmyk:0.67,0.83,0,0"],
				dlr: ["cmyk:0.86,0.02,0.41,0"],
				liberty: ["cmyk:0.67,0.51,0.5,0.22"],
				lioness: ["cmyk:0,0.4,1,0"],
				mildmay: ["cmyk:0.9,0.3,0,0.05"],
				suffragette: ["cmyk:0.65,0,0.75,0"],
				weaver: ["cmyk:0.31,0.93,0.2,0.01"],
				windrush: ["cmyk:0,1,0.9,0"],
				trams: ["cmyk:0.59,0.02,1,0"],
				thameslink: ["cmyk:0,0.5,0,0.15"],
			},
		},
		renames: { "Custom House for Excel": "Custom House", "Bromley-By-Bow": "Bromley-by-Bow", "London St Pancras": "King's Cross St Pancras" },
		lines: [
			{ id: "bakerloo", name: "Bakerloo line", colour: "#B36305", kind: "metro", osm: [7666697] },
			{ id: "central", name: "Central line", colour: "#E32017", kind: "metro", osm: [102768, 7667069, 7667067] },
			{ id: "circle", name: "Circle line", colour: "#FFD300", kind: "metro", osm: [7671006] },
			{
				id: "district",
				name: "District line",
				colour: "#00782A",
				kind: "metro",
				osm: [102770, 7677290, 7677091, 7677092, 11550818],
			},
			{ id: "hammersmith-city", name: "Hammersmith & City line", colour: "#F3A9BB", kind: "metro", osm: [7666924] },
			{
				id: "jubilee",
				name: "Jubilee line",
				colour: "#A0A5A9",
				kind: "metro",
				osm: [7673325],
			},
			{
				id: "metropolitan",
				name: "Metropolitan line",
				colour: "#9B0056",
				kind: "metro",
				osm: [102783, 7673614, 7673617, 7673619],
			},
			{
				id: "northern",
				name: "Northern line",
				colour: "#000000",
				kind: "metro",
				osm: [7702941, 15345230, 7702938, 7702939],
			},
			{
				id: "piccadilly",
				name: "Piccadilly line",
				colour: "#003688",
				kind: "metro",
				osm: [7703381, 102788, 7703384],
			},
			{ id: "victoria", name: "Victoria line", colour: "#0098D4", kind: "metro", osm: [6354920] },
			{ id: "waterloo-city", name: "Waterloo & City line", colour: "#95CDBA", kind: "metro", osm: [7672074] },
			{
				id: "elizabeth",
				name: "Elizabeth line",
				colour: "#6950A1",
				kind: "rail",
				osm: [14773912, 14773905, 14773908, 14773909],
			},
			{
				id: "dlr",
				name: "DLR",
				colour: "#00A4A7",
				kind: "rail",
				osm: [7772556, 7772558, 7772560, 7772554, 7772552],
			},
			{ id: "liberty", name: "Liberty line", colour: "#676767", kind: "rail", osm: [141910] },
			{ id: "lioness", name: "Lioness line", colour: "#F1B41C", kind: "rail", osm: [1242272] },
			{ id: "mildmay", name: "Mildmay line", colour: "#437EC1", kind: "rail", osm: [9674325, 6413187] },
			{ id: "suffragette", name: "Suffragette line", colour: "#39B97A", kind: "rail", osm: [419512] },
			{ id: "weaver", name: "Weaver line", colour: "#972861", kind: "rail", osm: [9105027, 9683729, 9105028] },
			{
				id: "windrush",
				name: "Windrush line",
				colour: "#EF4D5E",
				kind: "rail",
				osm: [10107560, 959677, 10114893, 10972594],
			},
			{ id: "trams", name: "London Trams", colour: "#5FB526", kind: "light", osm: [9976023, 9976065, 142794] },
			{
				id: "thameslink",
				name: "Thameslink",
				colour: "#D96CD9",
				kind: "rail",
				// TL1, TL2 and TL5 (London Bridge, East Croydon, Coulsdon South), TL8 (Finsbury Park, the Catford loop), TL9 (Orpington), TL10 (Greenwich, Woolwich), TL11 and TL12 (the Sutton loop)
				osm: [6421539, 6424000, 17541371, 6464331, 9898992, 15045723, 6462341, 6462340],
			},
		],
	},
	{
		id: "hong-kong",
		name: "Hong Kong",
		style: "hong-kong",
		bounds: [113.8, 22.15, 114.45, 22.56],
		centre: [114.17, 22.3],
		start: { station: "Yau Ma Tei", zoom: 1 },
		trace: {
			reference: "MTR system map, September 2024",
			lineWidths: [16, 17],
			// White dots ringed in navy, and pills of them across lines side by side
			stations: { outline: "PANTONE 539 C:1", widths: [3.5, 5], sizes: [15, 80] },
			within: 150,
			lines: {
				island: ["PANTONE 285 C:1"],
				"tsuen-wan": ["PANTONE 485 C:1"],
				"kwun-tong": ["PANTONE 354 C:1"],
				"tseung-kwan-o": ["PANTONE 2583 C:1"],
				"tung-chung": ["PANTONE 144 C:1"],
				"airport-express": ["PANTONE 322 C:1"],
				"disneyland-resort": ["PANTONE 2375 C:1"],
				"east-rail": ["PANTONE 2915 C:1"],
				"tuen-ma": ["PANTONE 174 C:1"],
				"south-island": ["PANTONE 390 C:1"],
			},
		},
		lines: [
			{ id: "island", name: "Island Line", colour: "#007DC5", kind: "metro", osm: [4432666] },
			{ id: "tsuen-wan", name: "Tsuen Wan Line", colour: "#E2231A", kind: "metro", osm: [269669] },
			{ id: "kwun-tong", name: "Kwun Tong Line", colour: "#00AB4E", kind: "metro", osm: [6452935] },
			{ id: "tseung-kwan-o", name: "Tseung Kwan O Line", colour: "#7D499D", kind: "metro", osm: [269672, 9736610] },
			{ id: "tung-chung", name: "Tung Chung Line", colour: "#F7943E", kind: "metro", osm: [5317706] },
			{
				id: "airport-express",
				name: "Airport Express",
				colour: "#00888A",
				kind: "metro",
				osm: [5317239],
			},
			{ id: "disneyland-resort", name: "Disneyland Resort Line", colour: "#F550A6", kind: "metro", osm: [4709540] },
			{
				id: "east-rail",
				name: "East Rail Line",
				colour: "#5EB6E4",
				kind: "metro",
				osm: [4248591, 4248592, 6587848],
				// Racecourse trains run through Sha Tin, where the spur leaves the line
				rewire: [{ edge: ["Tai Wai", "Racecourse"], becomes: ["Sha Tin", "Racecourse"] }],
			},
			{ id: "tuen-ma", name: "Tuen Ma Line", colour: "#923011", kind: "metro", osm: [6102299] },
			{ id: "south-island", name: "South Island Line", colour: "#BAC429", kind: "metro", osm: [6827211] },
			{
				id: "tram",
				name: "Hong Kong Tramways",
				colour: "#007549",
				kind: "light",
				standalone: true,
				osm: [4088263, 4088000],
			},
			{ id: "peak-tram", name: "Peak Tram", colour: "#8C1D18", kind: "light", osm: [3264047] },
		],
	},
	{
		id: "hong-kong-light-rail",
		name: "Hong Kong Light Rail",
		style: "hong-kong-light-rail",
		bounds: [113.9, 22.36, 114.06, 22.48],
		centre: [113.98, 22.41],
		start: { station: "Siu Hong", zoom: 1 },
		trace: {
			reference: "MTR Light Rail route map, June 2026",
			lineWidths: [4.4, 4.6],
			// White stops and pills outlined in black; a route ends at its numbered badge
			stations: { outline: "cmyk:0,0,0,1", widths: [1.4, 1.5], sizes: [5, 60], badges: [21.3, 8.8] },
			within: 60,
			lines: {
				"505": ["cmyk:0.1,1,1,0"],
				"507": ["cmyk:1,0,1,0"],
				"610": ["cmyk:0.45,0.9,0.9,0.55"],
				"614": ["cmyk:0.7,0,0,0"],
				"614P": ["cmyk:0,0.6,0.3,0"],
				"615": ["cmyk:0,0.1,1,0"],
				"615P": ["cmyk:1,0.6,0.4,0"],
				"705": ["cmyk:0.6,0,1,0"],
				"706": ["cmyk:0.3,0.6,0,0"],
				"751": ["cmyk:0,0.6,1,0"],
				"761P": ["cmyk:0.7,1,0,0"],
			},
		},
		// Each route as its own line, as the MTR's Light Rail route map draws them (751P, which it doesn't, is left out),
		// both ways round, as some run one way round a loop (Shan King, Kei Lun)
		lines: [
			{ id: "505", name: "Route 505", colour: "#E6180A", kind: "light", osm: [3515354, 6481282] },
			{ id: "507", name: "Route 507", colour: "#1A8539", kind: "light", osm: [3679916, 6481316] },
			{ id: "610", name: "Route 610", colour: "#8D3219", kind: "light", osm: [3680161, 6481420] },
			{ id: "614", name: "Route 614", colour: "#44ADC3", kind: "light", osm: [6485194, 3680323] },
			{ id: "614P", name: "Route 614P", colour: "#F4858D", kind: "light", osm: [5955257, 5955256] },
			{ id: "615", name: "Route 615", colour: "#F4E619", kind: "light", osm: [6481434, 3680520] },
			{ id: "615P", name: "Route 615P", colour: "#006684", kind: "light", osm: [5955259, 5955258] },
			{ id: "705", name: "Route 705", colour: "#8CC022", kind: "light", osm: [2941692] },
			{ id: "706", name: "Route 706", colour: "#BA85BB", kind: "light", osm: [2941790] },
			{ id: "751", name: "Route 751", colour: "#F58C14", kind: "light", osm: [2926506, 6485218] },
			{ id: "761P", name: "Route 761P", colour: "#70147B", kind: "light", osm: [2942633, 6485221] },
		],
	},
	{
		id: "tokyo",
		name: "Tokyo",
		style: "tokyo",
		bounds: [139.55, 35.55, 139.98, 35.82],
		centre: [139.7454, 35.6852],
		start: { station: "Otemachi", zoom: 2.2 },
		// Stops OpenStreetMap has no English name for
		renames: { 木場: "Kiba", 新高島平: "Shin-Takashimadaira", 茅場町: "Kayabacho" },
		lines: [
			{ id: "ginza", name: "Ginza Line", colour: "#FF9500", kind: "metro", letter: "G", osm: [8026074] },
			{
				id: "marunouchi",
				name: "Marunouchi Line",
				colour: "#F62E36",
				kind: "metro",
				letter: "M",
				osm: [443282, 8015930],
			},
			{ id: "hibiya", name: "Hibiya Line", colour: "#B5B5AC", kind: "metro", letter: "H", osm: [443272] },
			{ id: "tozai", name: "Tōzai Line", colour: "#009BBF", kind: "metro", letter: "T", osm: [5371620] },
			{ id: "chiyoda", name: "Chiyoda Line", colour: "#00BB85", kind: "metro", letter: "C", osm: [21780070, 2790323] },
			{ id: "yurakucho", name: "Yūrakuchō Line", colour: "#C1A470", kind: "metro", letter: "Y", osm: [443269] },
			{ id: "hanzomon", name: "Hanzōmon Line", colour: "#8F76D6", kind: "metro", letter: "Z", osm: [443279] },
			{ id: "namboku", name: "Namboku Line", colour: "#00AC9B", kind: "metro", letter: "N", osm: [7730199] },
			{ id: "fukutoshin", name: "Fukutoshin Line", colour: "#9C5E31", kind: "metro", letter: "F", osm: [5375678] },
			{ id: "asakusa", name: "Asakusa Line", colour: "#E85298", kind: "metro", letter: "A", osm: [3302734] },
			{ id: "mita", name: "Mita Line", colour: "#0079C2", kind: "metro", letter: "I", osm: [443286] },
			{ id: "shinjuku", name: "Shinjuku Line", colour: "#6CBB5A", kind: "metro", letter: "S", osm: [8019858] },
			{ id: "oedo", name: "Ōedo Line", colour: "#B6007A", kind: "metro", letter: "E", osm: [8019883] },
			{ id: "yamanote", name: "JR Yamanote Line", colour: "#9ACD32", kind: "rail", letter: "JY", osm: [1972920] },
			{
				id: "chuo-rapid",
				name: "JR Chūō Line (Rapid)",
				colour: "#F15A22",
				kind: "rail",
				letter: "JC",
				expressAlong: ["chuo-sobu"],
				osm: [10363876],
			},
			{ id: "chuo-sobu", name: "JR Chūō-Sōbu Line", colour: "#FFD400", kind: "rail", letter: "JB", osm: [10312043] },
		],
	},
];

export function citySource(id: string) {
	const city = CITIES.find((candidate) => candidate.id === id);
	if (!city) throw new Error(`Unknown city "${id}": one of ${CITIES.map((candidate) => candidate.id).join(", ")}`);
	return city;
}
