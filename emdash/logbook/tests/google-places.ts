/** What the fake Google Places says about the fixtures' places. Places not here are unknown to it. */
const london = { city: "London", region: "England", country: "United Kingdom", countryCode: "GB" };

export const GOOGLE_PLACES = {
	ChIJ_museum: { name: "The British Museum", types: ["museum", "tourist_attraction"], ...london },
	ChIJ_cafe: { name: "Great Court Restaurant", types: ["cafe", "restaurant"], ...london },
	ChIJ_newhome: { name: "2 Example Road", types: ["premise"], ...london },
	ChIJ_pier: { name: "Brighton Palace Pier", types: ["tourist_attraction"], city: "Brighton", region: "England", country: "United Kingdom", countryCode: "GB" },
	ChIJ_bellagio: { name: "Bellagio", types: ["lodging"], city: "Las Vegas", region: "Nevada", country: "United States", countryCode: "US" },
	ChIJ_malmo: { name: "Malmö Central Station", types: ["train_station"], city: "Malmö", region: "Skåne County", country: "Sweden", countryCode: "SE" },
	// Visited every morning for 51 days: too regular to show
	ChIJ_local: { name: "Corner Coffee", types: ["cafe"], city: "Brighton", region: "England", country: "United Kingdom", countryCode: "GB" },
	ChIJ_union: { name: "Union Station", types: ["train_station"], city: "Toronto", region: "Ontario", country: "Canada", countryCode: "CA" },
	ChIJ_sudbury_station: { name: "Sudbury Station", types: ["train_station"], city: "Sudbury", region: "Ontario", country: "Canada", countryCode: "CA" },
	ChIJ_winnipeg_station: { name: "Union Station", types: ["train_station"], city: "Winnipeg", region: "Manitoba", country: "Canada", countryCode: "CA" },
	ChIJ_peak: { name: "Victoria Peak", types: ["tourist_attraction"], city: "Hong Kong", region: "Hong Kong Island", country: "Hong Kong", countryCode: "HK" },
	ChIJ_flat: { name: "Flat 3, 10 Example Street", types: ["premise"], city: "Hong Kong", region: "Kowloon", country: "Hong Kong", countryCode: "HK" },
	// A business Google guessed at the flat's address, a few metres away
	ChIJ_noodles: { name: "Flat Noodle Bar", types: ["restaurant"], city: "Hong Kong", region: "Kowloon", country: "Hong Kong", countryCode: "HK" },
} as const;
