import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

/** Shared steps for admin tests, which run signed in as the site's admin (see global-setup.ts). */

function idFrom(body: { data?: { item?: { id: string } }; item?: { id: string } }) {
	return (body.data?.item ?? body.item ?? body.data) as { id: string };
}

/** The ID of a fixture walk, for its editor's URL. */
export async function walkIdBySlug(page: Page, slug: string) {
	const response = await page.request.get(`/_emdash/api/content/walks/${slug}`);
	expect(response.ok(), await response.text()).toBe(true);
	return idFrom(await response.json()).id;
}

/** The slug of the test's own draft walk. A retry runs against the same database, so it gets its own. */
export function ownWalkSlug() {
	return `test-walk-${test.info().project.name}-${test.info().testId}-${test.info().retry}`;
}

/** A new draft walk of the test's own, without a route, so tests don't share state. */
export async function createDraftWalk(page: Page, data: Record<string, unknown> = {}) {
	const slug = ownWalkSlug();
	const response = await page.request.post("/_emdash/api/content/walks", {
		headers: { "X-EmDash-Request": "1" },
		data: {
			slug,
			data: { title: "Seven Sisters again", route_start: "Eastbourne", route_end: "East Dean", duration: "3 hours", ...data },
		},
	});
	expect(response.ok(), await response.text()).toBe(true);
	return idFrom(await response.json()).id;
}

/** The admin can take a while to load on a busy CI runner */
const ADMIN_LOAD_TIMEOUT = 15_000;

/**
 * Opens a walk in the editor with its settings sidebar showing (phones start
 * with it closed), and returns `control`, which is in that sidebar.
 * `beforeSidebar` edits the form first, while the sidebar doesn't cover it.
 */
export async function openWalkSidebar(
	page: Page,
	walkId: string,
	control: (page: Page) => Locator,
	beforeSidebar?: (page: Page) => Promise<void>,
) {
	await page.goto(`/_emdash/admin/content/walks/${walkId}`);
	await beforeSidebar?.(page);
	return showSidebar(page, control);
}

/** Shows the settings sidebar of the editor already open, and returns `control` in it. */
export async function showSidebar(page: Page, control: (page: Page) => Locator) {
	const showSettings = page.getByRole("button", { name: "Show settings" });
	await expect(showSettings.or(control(page)).first()).toBeVisible({ timeout: ADMIN_LOAD_TIMEOUT });
	if (await showSettings.isVisible()) await showSettings.click();
	await expect(control(page)).toBeVisible({ timeout: ADMIN_LOAD_TIMEOUT });
	return control(page);
}

const API_HEADERS = { "X-EmDash-Request": "1" };

/**
 * Uploads photos into a walk's media folder (`walk-<slug>`), as `pnpm upload-media`
 * does, each under the name given, like a phone's `IMG_20261124_163441.jpg`.
 */
export async function uploadToWalkFolder(page: Page, slug: string, photos: { from: string; name: string }[]) {
	const folderResponse = await page.request.post("/_emdash/api/media/folders", {
		headers: API_HEADERS,
		data: { name: `walk-${slug}` },
	});
	expect(folderResponse.ok(), await folderResponse.text()).toBe(true);
	const folder = idFrom(await folderResponse.json());

	for (const photo of photos) {
		const response = await page.request.post("/_emdash/api/media", {
			headers: API_HEADERS,
			multipart: {
				file: { name: photo.name, mimeType: "image/jpeg", buffer: readFileSync(photo.from) },
				folderId: folder.id,
				// The same fixture photo goes in under several names
				deduplicate: "false",
			},
		});
		expect(response.ok(), await response.text()).toBe(true);
	}
}
