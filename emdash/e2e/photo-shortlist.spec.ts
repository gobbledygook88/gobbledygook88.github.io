import { expect, test, type Locator, type Page } from "@playwright/test";
import { EDITOR_SESSION } from "./serve-config";
import { createDraftWalk, openWalkSidebar, ownWalkSlug, uploadToWalkFolder } from "./support/admin";
import { stubExternalAssets } from "./support/network";

// Signed in as the site's admin (see global-setup.ts)
test.use({ storageState: EDITOR_SESSION });

const PHOTO = "e2e/fixtures/files/scones.jpg";
/** A photo uploaded to the library outside the walk's folder */
const LIBRARY_PHOTO = "e2e/fixtures/files/photo.png";

/** A day out photographed on a phone: two photos on the Tuesday, one on the Wednesday */
const DAY_OUT = [
	{ from: PHOTO, name: "IMG_20261124_163441.jpg" },
	{ from: PHOTO, name: "IMG_20261124_101500.jpg" },
	{ from: PHOTO, name: "IMG_20261125_090000.jpg" },
];

/** A draft walk of the test's own whose media folder holds the day's photos */
async function walkWithPhotos(page: Page) {
	const walkId = await createDraftWalk(page);
	await uploadToWalkFolder(page, ownWalkSlug(), DAY_OUT);
	return walkId;
}

async function openPhotos(page: Page, walkId: string) {
	const pickPhotos = await openWalkSidebar(page, walkId, (on) => on.getByRole("button", { name: "Pick photos" }));
	await pickPhotos.click();
	return page.getByRole("dialog", { name: "Photos" });
}

/** Opens the photos again without leaving the editor, so unsaved picks stay */
async function reopenPhotos(page: Page) {
	await page.getByRole("button", { name: "Pick photos" }).click();
	return page.getByRole("dialog", { name: "Photos" });
}

const photo = (within: Locator, name: string) => within.getByRole("button", { name: new RegExp(`^${name}`) });

async function save(page: Page) {
	await page.getByRole("button", { name: /^Save/ }).first().click();
	await expect(page.getByText("Saved").first()).toBeVisible();
}

test.describe("Picking photos for a walk", () => {
	test.beforeEach(async ({ page }) => {
		await stubExternalAssets(page);
	});

	test("shows the walk's photos by day in the order they were taken, and keeps the ones picked", async ({ page }) => {
		const walkId = await walkWithPhotos(page);

		const photos = await openPhotos(page, walkId);
		const tuesday = photos.getByRole("region", { name: /Tue 24 Nov 2026/ });
		const wednesday = photos.getByRole("region", { name: /Wed 25 Nov 2026/ });
		await expect(tuesday.getByRole("button", { name: /^IMG_/ })).toHaveText([/10:15/, /16:34/]);
		await expect(wednesday.getByRole("button", { name: /^IMG_/ })).toHaveCount(1);

		await photo(tuesday, "IMG_20261124_163441").click();
		await photo(wednesday, "IMG_20261125_090000").click();
		await expect(photo(tuesday, "IMG_20261124_163441")).toHaveAttribute("aria-pressed", "true");
		await expect(photos.getByRole("status")).toHaveText("2 of 3 picked");

		await photos.getByRole("button", { name: "Done" }).click();
		await expect(page.getByText("2 photos picked, 2 not in a waypoint yet.")).toBeVisible();

		await save(page);
		const reopened = await openPhotos(page, walkId);
		await expect(reopened.getByRole("button", { pressed: true })).toHaveCount(2);
		await reopened.getByRole("radio", { name: "Not picked" }).click();
		await expect(reopened.getByRole("button", { name: /^IMG_/ })).toHaveCount(1);
		await expect(photo(reopened, "IMG_20261124_101500")).toBeVisible();
	});

	test("shows a photo large to check it, and picks it from there", async ({ page }) => {
		const walkId = await walkWithPhotos(page);

		const photos = await openPhotos(page, walkId);
		await photos.getByRole("button", { name: "View IMG_20261124_101500 larger" }).click();
		const preview = page.getByRole("dialog", { name: /IMG_20261124_101500/ });
		await expect(preview.getByRole("img")).toBeVisible();

		await preview.getByRole("button", { name: "Pick" }).click();
		await expect(preview.getByRole("button", { name: "Picked" })).toHaveAttribute("aria-pressed", "true");

		// The next photo taken, by button or arrow key
		await preview.getByRole("button", { name: "Next photo" }).click();
		await expect(page.getByRole("dialog", { name: /IMG_20261124_163441/ })).toBeVisible();
		await page.keyboard.press("ArrowLeft");
		await expect(page.getByRole("dialog", { name: /IMG_20261124_101500/ })).toBeVisible();

		await page.keyboard.press("Escape");
		await expect(photos.getByRole("status")).toHaveText("1 of 3 picked");
	});

	test("adds picked photos to a waypoint, and asks before unpicking one a waypoint uses", async ({ page }) => {
		const walkId = await walkWithPhotos(page);

		const photos = await openPhotos(page, walkId);
		await photo(photos, "IMG_20261124_101500").click();
		await photo(photos, "IMG_20261124_163441").click();
		await photos.getByRole("button", { name: "Done" }).click();

		await page.getByRole("button", { name: "Edit waypoints" }).click();
		const editor = page.getByRole("dialog", { name: "Waypoints" });
		await editor.getByRole("button", { name: "Add waypoint" }).click();
		await editor.getByLabel("Title").fill("Birling Gap");
		await editor.getByRole("button", { name: "Select photos" }).click();

		// The chooser starts with the photos picked for the walk
		const chooser = page.getByRole("dialog", { name: "Photos for Birling Gap" });
		await expect(chooser.getByRole("button", { name: /^IMG_/ })).toHaveCount(2);
		await photo(chooser, "IMG_20261124_163441").click();
		await chooser.getByRole("button", { name: "Add 1 photo" }).click();
		await expect(editor.getByRole("region", { name: "Birling Gap" }).getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(1);

		// Choosing again: the photo already in this waypoint says so
		await editor.getByRole("button", { name: "Select photos" }).click();
		await expect(photo(chooser, "IMG_20261124_163441")).toContainText("In Birling Gap");
		await chooser.getByRole("button", { name: "Cancel" }).click();
		await editor.getByRole("button", { name: "Done" }).click();
		await expect(page.getByText("2 photos picked, 1 not in a waypoint yet.")).toBeVisible();

		const reopened = await reopenPhotos(page);
		await reopened.getByRole("radio", { name: "Picked, not in a waypoint" }).click();
		await expect(reopened.getByRole("button", { name: /^IMG_/ })).toHaveCount(1);
		await expect(photo(reopened, "IMG_20261124_101500")).toBeVisible();
		await reopened.getByRole("radio", { name: "All" }).click();

		await photo(reopened, "IMG_20261124_163441").click();
		const confirm = page.getByRole("alertdialog", { name: "Unpick IMG_20261124_163441?" });
		await expect(confirm).toContainText("Birling Gap");
		await confirm.getByRole("button", { name: "Unpick and remove" }).click();
		await expect(reopened.getByRole("status")).toHaveText("1 of 3 picked");
		await reopened.getByRole("button", { name: "Done" }).click();

		await expect(page.getByText("1 photo picked, 1 not in a waypoint yet.")).toBeVisible();
		await page.getByRole("button", { name: "Edit waypoints" }).click();
		await expect(editor.getByRole("region", { name: "Birling Gap" }).getByRole("list", { name: "Photos" })).toHaveCount(0);
	});

	test("a photo added straight to a waypoint counts as picked, until it's taken out again", async ({ page }) => {
		const walkId = await walkWithPhotos(page);

		const editWaypoints = await openWalkSidebar(page, walkId, (on) => on.getByRole("button", { name: "Edit waypoints" }));
		await editWaypoints.click();
		const editor = page.getByRole("dialog", { name: "Waypoints" });
		await editor.getByRole("button", { name: "Add waypoint" }).click();
		await editor.getByLabel("Title").fill("Seven Sisters");
		await editor.getByRole("button", { name: "Select photos" }).click();

		const chooser = page.getByRole("dialog", { name: "Photos for Seven Sisters" });
		await expect(chooser.getByText("No photos picked yet.")).toBeVisible();
		await chooser.getByRole("radio", { name: "All in folder" }).click();
		await photo(chooser, "IMG_20261125_090000").click();
		await chooser.getByRole("button", { name: "Add 1 photo" }).click();
		await editor.getByRole("button", { name: "Done" }).click();
		await expect(page.getByText("1 photo picked, 0 not in a waypoint yet.")).toBeVisible();

		await page.getByRole("button", { name: "Edit waypoints" }).click();
		await editor.getByRole("button", { name: "Remove photo 1" }).click();
		await editor.getByRole("button", { name: "Done" }).click();
		await expect(page.getByText("No photos picked yet.")).toBeVisible();
	});

	test("keeps a photo from elsewhere in the library in view after unpicking it, to pick again", async ({ page }) => {
		const walkId = await walkWithPhotos(page);

		const editWaypoints = await openWalkSidebar(page, walkId, (on) => on.getByRole("button", { name: "Edit waypoints" }));
		await editWaypoints.click();
		const editor = page.getByRole("dialog", { name: "Waypoints" });
		await editor.getByRole("button", { name: "Add waypoint" }).click();
		await editor.getByLabel("Title").fill("Beachy Head");
		await editor.getByRole("button", { name: "Select photos" }).click();
		await page.getByRole("dialog", { name: "Photos for Beachy Head" }).getByRole("button", { name: "Other photos in the library" }).click();
		const picker = page.getByRole("dialog", { name: "Select photos" });
		await picker.locator("input[type=file]").setInputFiles(LIBRARY_PHOTO);
		await picker.getByRole("button", { name: "Add 1 image" }).click();
		await editor.getByRole("button", { name: "Done" }).click();

		const photos = await reopenPhotos(page);
		await photo(photos, "photo").click();
		await page.getByRole("alertdialog").getByRole("button", { name: "Unpick and remove" }).click();
		await expect(photo(photos, "photo")).toHaveAttribute("aria-pressed", "false");
		await expect(photos.getByRole("status")).toHaveText("0 of 4 picked");

		await photo(photos, "photo").click();
		await expect(photo(photos, "photo")).toHaveAttribute("aria-pressed", "true");
	});

	test("leaves the entry unchanged when the photos are looked at but none picked", async ({ page }) => {
		const walkId = await walkWithPhotos(page);

		const photos = await openPhotos(page, walkId);
		await expect(photo(photos, "IMG_20261124_101500")).toBeVisible();
		// A change shows only until the draft autosaves, so watch for it from the start
		const markedChanged = page
			.getByText("Unsaved changes")
			.waitFor({ state: "visible", timeout: 3_000 })
			.then(
				() => true,
				() => false,
			);
		await photos.getByRole("button", { name: "Done" }).click();

		expect(await markedChanged).toBe(false);
	});

	test("says where to upload when the walk's folder has no photos", async ({ page }) => {
		const walkId = await createDraftWalk(page);

		const photos = await openPhotos(page, walkId);
		await expect(photos).toContainText(`No photos in the media folder walk-${ownWalkSlug()} yet.`);
	});

	test("shows how many photos are picked where the shortlist is in the form", async ({ page }) => {
		const walkId = await walkWithPhotos(page);

		const photos = await openPhotos(page, walkId);
		await photo(photos, "IMG_20261124_101500").click();
		await photos.getByRole("button", { name: "Done" }).click();
		await save(page);

		await page.reload();
		await expect(page.getByText("1 photo set aside. Pick photos in the Photos panel.")).toBeVisible({ timeout: 15_000 });
	});
});

/**
 * A time zone where today's date isn't the date in UTC right now, so a photo
 * dated by its upload time shows on a different day in each
 */
function zoneOnAnotherDay() {
	return new Date().getUTCHours() >= 10 ? "Pacific/Kiritimati" : "Pacific/Pago_Pago";
}

/** "Tue 24 Nov 2026" in a time zone */
function dayLabelIn(timeZone: string, date: Date) {
	const parts = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric" })
		.formatToParts(date)
		.reduce<Record<string, string>>((found, part) => ({ ...found, [part.type]: part.value }), {});
	return `${parts.weekday} ${parts.day} ${parts.month} ${parts.year}`;
}

test.describe("Picking photos that don't have a phone's file name", () => {
	const timezoneId = zoneOnAnotherDay();
	test.use({ timezoneId });

	test.beforeEach(async ({ page }) => {
		await stubExternalAssets(page);
	});

	test("dates them by when they were uploaded, in the local time zone like the phone's photos", async ({ page }) => {
		const walkId = await createDraftWalk(page);
		const uploaded = new Date();
		await uploadToWalkFolder(page, ownWalkSlug(), [{ from: PHOTO, name: "harbour.jpg" }]);

		const photos = await openPhotos(page, walkId);
		const day = photos.getByRole("region", { name: new RegExp(dayLabelIn(timezoneId, uploaded)) });
		await expect(photo(day, "harbour")).toBeVisible();
	});

	test("dates them by when they were uploaded when choosing picked photos for a waypoint too", async ({ page }) => {
		const walkId = await createDraftWalk(page);
		const uploaded = new Date();
		await uploadToWalkFolder(page, ownWalkSlug(), [{ from: PHOTO, name: "harbour.jpg" }]);
		const photos = await openPhotos(page, walkId);
		await photo(photos, "harbour").click();
		await photos.getByRole("button", { name: "Done" }).click();

		await page.getByRole("button", { name: "Edit waypoints" }).click();
		const editor = page.getByRole("dialog", { name: "Waypoints" });
		await editor.getByRole("button", { name: "Add waypoint" }).click();
		await editor.getByRole("button", { name: "Select photos" }).click();

		const chooser = page.getByRole("dialog", { name: "Photos for Waypoint 1" });
		const day = chooser.getByRole("region", { name: new RegExp(dayLabelIn(timezoneId, uploaded)) });
		await expect(photo(day, "harbour")).toBeVisible();
	});
});
