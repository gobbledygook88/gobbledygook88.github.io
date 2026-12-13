/**
 * Asks OpenStreetMap's Overpass API, trying a mirror when the main server is
 * busy (it often is), with a pause between tries.
 */
const SERVERS = [
	"https://overpass-api.de/api/interpreter",
	"https://maps.mail.ru/osm/tools/overpass/api/interpreter",
	"https://overpass.kumi.systems/api/interpreter",
];

export async function overpass<T>(query: string, servers = SERVERS): Promise<T> {
	const failures: string[] = [];
	for (const [attempt, server] of [...servers, ...servers].entries()) {
		try {
			const response = await fetch(server, {
				method: "POST",
				body: new URLSearchParams({ data: query }),
				headers: { "User-Agent": "metro-map-builder/1.0" },
				signal: AbortSignal.timeout(300_000),
			});
			const text = await response.text();
			if (response.ok && text.startsWith("{")) return JSON.parse(text);
			failures.push(`${server}: ${response.status}`);
		} catch (error) {
			failures.push(`${server}: ${(error as Error).message}`);
		}
		await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
	}
	throw new Error(`OpenStreetMap's Overpass API didn't answer:\n${failures.join("\n")}`);
}
