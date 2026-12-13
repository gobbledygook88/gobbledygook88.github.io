/**
 * The great rail journeys on the Journeys page, longest first, each told stop by stop.
 *
 * Written by hand from the location history rather than built from it: Google tracks a
 * long journey as legs with gaps between them (nights in a hotel on the way, a mountain
 * railway it took for a ferry, a sleeper it split at a station), so the journeys as they
 * were taken are put together here. Distances are along the line as Google measured each
 * leg; stops are from the station visits it recorded.
 */
export interface RailStop {
	name: string;
	/** How far along the journey */
	kilometres: number;
}

export interface GreatRailJourney {
	/** Local dates of the first departure and the last arrival */
	departed: string;
	arrived: string;
	/** From the first station to the last */
	stops: RailStop[];
}

export const GREAT_RAIL_JOURNEYS: GreatRailJourney[] = [
	{
		// The Canadian
		departed: "2023-11-19",
		arrived: "2023-11-23",
		stops: [
			{ name: "Toronto", kilometres: 0 },
			{ name: "Parry Sound", kilometres: 209 },
			{ name: "Foleyet", kilometres: 583 },
			{ name: "Sioux Lookout", kilometres: 1325 },
			{ name: "Winnipeg", kilometres: 1702 },
			{ name: "Melville", kilometres: 2123 },
			{ name: "Saskatoon", kilometres: 2425 },
			{ name: "Jasper", kilometres: 3247 },
			{ name: "Blue River", kilometres: 3410 },
			{ name: "Vancouver", kilometres: 4035 },
		],
	},
	{
		// The Indian Pacific, then the Blue Mountains line from Katoomba
		departed: "2024-12-01",
		arrived: "2024-12-04",
		stops: [
			{ name: "Perth", kilometres: 0 },
			{ name: "West Kalgoorlie", kilometres: 199 },
			{ name: "Adelaide", kilometres: 3312 },
			{ name: "Mount Victoria", kilometres: 3899 },
			{ name: "Katoomba", kilometres: 3924 },
			{ name: "Sydney", kilometres: 4024 },
		],
	},
	{
		// The GoldenPass line from Montreux (which Google took for a ferry), a sleeper from Zürich
		departed: "2024-07-01",
		arrived: "2024-07-09",
		stops: [
			{ name: "Geneva", kilometres: 0 },
			{ name: "Montreux", kilometres: 81 },
			{ name: "Interlaken", kilometres: 165 },
			{ name: "Zürich", kilometres: 316 },
			{ name: "Mannheim", kilometres: 638 },
			{ name: "Köln", kilometres: 860 },
			{ name: "Bremen", kilometres: 1072 },
			{ name: "Pinneberg", kilometres: 1198 },
			{ name: "København", kilometres: 1665 },
			{ name: "Göteborg", kilometres: 1981 },
			{ name: "Oslo", kilometres: 2375 },
		],
	},
	{
		// The Eurostar, then on across Germany and Austria; Vohwinkel by the Schwebebahn
		departed: "2022-12-11",
		arrived: "2022-12-14",
		stops: [
			{ name: "London", kilometres: 0 },
			{ name: "Brussels", kilometres: 321 },
			{ name: "Köln", kilometres: 505 },
			{ name: "Wuppertal", kilometres: 542 },
			{ name: "Vohwinkel", kilometres: 560 },
			{ name: "Düsseldorf", kilometres: 585 },
			{ name: "Hannover", kilometres: 825 },
			{ name: "Würzburg", kilometres: 1112 },
			{ name: "Nürnberg", kilometres: 1204 },
			{ name: "Vienna", kilometres: 1616 },
			{ name: "Budapest", kilometres: 1837 },
		],
	},
];
