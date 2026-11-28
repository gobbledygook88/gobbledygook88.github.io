import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { FakeSite, folderOf, photo, uploadMedia } from "./support.ts";

const filenamesIn = (site: FakeSite, folder: string) =>
	site
		.inFolder(folder)
		.map((item) => item.filename)
		.sort();

describe("pnpm upload-media", () => {
	let site: FakeSite;
	beforeEach(async () => {
		site = await new FakeSite().start();
	});
	afterEach(() => site.stop());

	test("uploads every photo in the folder into the named media folder, creating it", async () => {
		const folder = await folderOf({
			"IMG_001.jpg": await photo("red"),
			"IMG_002.jpg": await photo("green"),
			"IMG_003.jpg": await photo("blue"),
		});

		const { output, exitCode } = await uploadMedia(site, [folder, "--folder", "walk-box-hill"]);

		assert.equal(exitCode, 0, output);
		assert.deepEqual(filenamesIn(site, "walk-box-hill"), ["IMG_001.jpg", "IMG_002.jpg", "IMG_003.jpg"]);
		assert.match(output, /3 uploaded, 0 skipped, 0 failed/);
	});

	test("sends each photo's upright size and a small preview, so the site needn't decode the photo", async () => {
		const folder = await folderOf({ "sideways.jpg": await photo("red", { width: 400, height: 300, orientation: 6 }) });

		await uploadMedia(site, [folder, "--folder", "walk-box-hill"]);

		const [uploaded] = site.inFolder("walk-box-hill");
		assert.deepEqual([uploaded.width, uploaded.height], [300, 400]);
		assert.deepEqual(uploaded.thumbnail, { width: 48, height: 64 });
	});

	test("skips photos the library already has, whatever they're called and wherever they're filed", async () => {
		const red = await photo("red");
		const green = await photo("green");
		const walk = site.addFolder("walk-box-hill");
		site.addMedia("IMG_001.jpg", red, walk.id);
		site.addMedia("renamed.jpg", green, null);
		const folder = await folderOf({
			"IMG_001.jpg": red,
			"IMG_002.jpg": green,
			"IMG_003.jpg": await photo("blue"),
			"IMG_003 copy.jpg": await photo("blue"),
		});

		const { output, exitCode } = await uploadMedia(site, [folder, "--folder", "walk-box-hill"]);

		assert.equal(exitCode, 0, output);
		const uploaded = filenamesIn(site, "walk-box-hill");
		assert.equal(uploaded.length, 2, "one copy of the blue photo uploaded");
		assert.match(output, /IMG_001\.jpg: skipped, already in the library \(in walk-box-hill\)/);
		assert.match(output, /IMG_002\.jpg: skipped, already in the library as renamed\.jpg \(unfiled\)/);
		assert.match(output, /IMG_003( copy)?\.jpg: skipped, the same file as IMG_003( copy)?\.jpg/);
		assert.match(output, /1 uploaded, 3 skipped, 0 failed/);
	});

	test("rides out rate limits and the site failing for a while", async () => {
		site.failNextUploads(
			{ status: 503 },
			{ status: 429, headers: { "Retry-After": "0" } },
			{ status: 502 },
			{ status: 524 },
		);
		const folder = await folderOf({ "IMG_001.jpg": await photo("red"), "IMG_002.jpg": await photo("green") });

		const { output, exitCode } = await uploadMedia(site, [folder, "--folder", "walk-box-hill"]);

		assert.equal(exitCode, 0, output);
		assert.equal(site.inFolder("walk-box-hill").length, 2);
		assert.match(output, /↻ IMG_00\d\.jpg: 503 .*trying again/);
		assert.match(output, /2 uploaded, 0 skipped, 0 failed/);
	});

	test("reports files that keep failing, and a second run uploads only those", async () => {
		site.keepFailing("IMG_002.jpg", { status: 503 });
		const folder = await folderOf({ "IMG_001.jpg": await photo("red"), "IMG_002.jpg": await photo("green") });

		const first = await uploadMedia(site, [folder, "--folder", "walk-box-hill", "--attempts", "3"]);

		assert.equal(first.exitCode, 1, first.output);
		assert.match(first.output, /✗ IMG_002\.jpg: 503/);
		assert.match(first.output, /1 uploaded, 0 skipped, 1 failed/);

		site.recover();
		const second = await uploadMedia(site, [folder, "--folder", "walk-box-hill"]);

		assert.equal(second.exitCode, 0, second.output);
		assert.match(second.output, /1 uploaded, 1 skipped, 0 failed/);
		assert.deepEqual(filenamesIn(site, "walk-box-hill"), ["IMG_001.jpg", "IMG_002.jpg"]);
	});

	test("doesn't retry a file the site refuses outright", async () => {
		site.failNextUploads({ status: 400, body: JSON.stringify({ error: { code: "INVALID_TYPE", message: "File type not allowed" } }) });
		const folder = await folderOf({ "IMG_001.jpg": await photo("red"), "notes.txt": "not a photo" });

		const { output, exitCode } = await uploadMedia(site, [folder, "--folder", "walk-box-hill"]);

		assert.equal(exitCode, 1);
		assert.match(output, /✗ IMG_001\.jpg: 400 INVALID_TYPE: File type not allowed/);
		assert.doesNotMatch(output, /↻/);
		assert.match(output, /notes\.txt: skipped, not a type the media library accepts/);
	});

	test("a dry run lists what it would upload without uploading or creating the folder", async () => {
		const folder = await folderOf({ "IMG_001.jpg": await photo("red") });

		const { output, exitCode } = await uploadMedia(site, [folder, "--folder", "walk-box-hill", "--dry-run"]);

		assert.equal(exitCode, 0, output);
		assert.match(output, /IMG_001\.jpg would be uploaded/);
		assert.equal(site.media.length, 0);
		assert.equal(site.folders.length, 0);
	});
});
