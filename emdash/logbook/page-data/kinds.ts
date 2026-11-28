/**
 * Groups places into a few kinds by their Google Places types
 * (https://developers.google.com/maps/documentation/places/web-service/place-types),
 * and names each place's most specific type for the page.
 */

export const KINDS = {
	food: "Food",
	drink: "Drinks",
	culture: "Culture and sights",
	nature: "Parks and nature",
	shops: "Shops",
	stays: "Places to stay",
	transport: "Getting around",
	active: "Sport and wellbeing",
	work: "Work and study",
	services: "Services",
} as const;

export type Kind = keyof typeof KINDS;

const KIND_OF_TYPE: Record<string, Kind> = {
	cafe: "food",
	coffee_shop: "food",
	bakery: "food",
	food_court: "food",
	meal_takeaway: "food",
	ice_cream_shop: "food",
	dessert_shop: "food",
	tea_house: "food",
	sandwich_shop: "food",
	bar: "drink",
	pub: "drink",
	wine_bar: "drink",
	cocktail_bar: "drink",
	night_club: "drink",
	brewery: "drink",
	brewpub: "drink",
	museum: "culture",
	art_gallery: "culture",
	tourist_attraction: "culture",
	historical_landmark: "culture",
	historical_place: "culture",
	monument: "culture",
	church: "culture",
	place_of_worship: "culture",
	hindu_temple: "culture",
	buddhist_temple: "culture",
	shinto_shrine: "culture",
	mosque: "culture",
	synagogue: "culture",
	cultural_center: "culture",
	cultural_landmark: "culture",
	performing_arts_theater: "culture",
	movie_theater: "culture",
	concert_hall: "culture",
	library: "culture",
	castle: "culture",
	amusement_park: "culture",
	zoo: "culture",
	aquarium: "culture",
	observation_deck: "culture",
	park: "nature",
	national_park: "nature",
	state_park: "nature",
	natural_feature: "nature",
	hiking_area: "nature",
	beach: "nature",
	garden: "nature",
	botanical_garden: "nature",
	playground: "nature",
	dog_park: "nature",
	campground: "stays",
	lodging: "stays",
	hotel: "stays",
	hostel: "stays",
	motel: "stays",
	bed_and_breakfast: "stays",
	resort_hotel: "stays",
	guest_house: "stays",
	inn: "stays",
	transit_station: "transport",
	train_station: "transport",
	subway_station: "transport",
	light_rail_station: "transport",
	bus_station: "transport",
	bus_stop: "transport",
	airport: "transport",
	international_airport: "transport",
	ferry_terminal: "transport",
	parking: "transport",
	car_rental: "transport",
	gas_station: "transport",
	taxi_stand: "transport",
	supermarket: "shops",
	shopping_mall: "shops",
	market: "shops",
	gym: "active",
	fitness_center: "active",
	stadium: "active",
	arena: "active",
	swimming_pool: "active",
	spa: "active",
	golf_course: "active",
	ski_resort: "active",
	climbing_gym: "active",
	corporate_office: "work",
	university: "work",
	school: "work",
	coworking_space: "work",
	bank: "services",
	hospital: "services",
	doctor: "services",
	dentist: "services",
	pharmacy: "services",
	post_office: "services",
	hair_salon: "services",
	barber_shop: "services",
	finance: "services",
};

/** Types that say nothing about what a place is */
const GENERIC_TYPES = new Set(["point_of_interest", "establishment", "food", "store", "service", "health", "political"]);

/** The first of a place's types that says what kind it is */
export function kindOf(types: string[]): Kind | undefined {
	for (const type of types) {
		const kind = KIND_OF_TYPE[type] ?? kindBySuffix(type);
		if (kind) return kind;
	}
	return undefined;
}

function kindBySuffix(type: string): Kind | undefined {
	if (type.endsWith("_restaurant") || type === "restaurant") return "food";
	if (type.endsWith("_store") || type.endsWith("_shop")) return "shops";
	if (type.startsWith("sports_")) return "active";
	return undefined;
}

/** The place's most specific type, e.g. "pub" rather than "bar" or "establishment" */
export const mainTypeOf = (types: string[]) => types.find((type) => !GENERIC_TYPES.has(type));

const PLURALS: Record<string, string> = {
	cafe: "Cafés",
	coffee_shop: "Coffee shops",
	pub: "Pubs",
	bar: "Bars",
	lodging: "Places to stay",
	tourist_attraction: "Sights",
	transit_station: "Stations",
	subway_station: "Underground stations",
	shopping_mall: "Shopping centres",
	historical_landmark: "Historical landmarks",
	place_of_worship: "Places of worship",
	performing_arts_theater: "Theatres",
	movie_theater: "Cinemas",
	meal_takeaway: "Takeaways",
	fast_food_restaurant: "Fast food",
	gas_station: "Petrol stations",
	parking: "Car parks",
	corporate_office: "Offices",
	finance: "Finance",
};

/** "pub" → "Pubs", "clothing_store" → "Clothing stores" */
export function pluralLabel(type: string): string {
	if (PLURALS[type]) return PLURALS[type];
	const words = type.replaceAll("_", " ");
	const label = words.charAt(0).toUpperCase() + words.slice(1);
	if (label.endsWith("s")) return label;
	if (/[^aeiou]y$/.test(label)) return `${label.slice(0, -1)}ies`;
	if (/(x|ch|sh)$/.test(label)) return `${label}es`;
	return `${label}s`;
}
