/**
 * Routes on the great rail journey maps never start or end at home: the ends of a train
 * journey's route near a private place are left off.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Journey, Place } from "../page-data/history.ts";
import { routeOf } from "../page-data/rail.ts";

const home = { latitude: 51.4212, longitude: -0.1874 } as Place;
const leg = (path: { latitude: number; longitude: number }[]) => ({ path }) as Journey;

test("leaves a route's ends near a private place off the map", () => {
	const route = routeOf(
		{
			legs: [
				leg([
					{ latitude: 51.4213, longitude: -0.1875 }, // the station by home
					{ latitude: 51.47, longitude: -0.15 },
					{ latitude: 51.5194, longitude: -0.127 },
				]),
			],
			kilometres: 15,
		},
		[home],
	);

	assert.deepEqual(route, [
		{ latitude: 51.47, longitude: -0.15 },
		{ latitude: 51.5194, longitude: -0.127 },
	]);
});

test("keeps the whole route of a journey away from home", () => {
	const away = [
		{ latitude: 43.645, longitude: -79.38 },
		{ latitude: 49.89, longitude: -97.13 },
	];
	assert.deepEqual(routeOf({ legs: [leg(away)], kilometres: 1500 }, [home]), away);
});
