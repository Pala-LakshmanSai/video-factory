// WebGL styles get a Chromium per capture page (tokens.json render.pagesPerBrowser), so a worker's next-scene world
// build never queues behind other workers' frames in one shared software-GL GPU process (blockworld qualify, 2026-12-11).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { browsersFor, pagesPerBrowser } from "../engine/render.ts";

const styles = join(import.meta.dirname, "..", "styles");

test("pagesPerBrowser: tokens render.pagesPerBrowser 1-6, anything else keeps the shared default of 6", () => {
	assert.equal(pagesPerBrowser({ render: { pagesPerBrowser: 1 } }), 1);
	assert.equal(pagesPerBrowser({ render: { pagesPerBrowser: 3 } }), 3);
	assert.equal(pagesPerBrowser({ render: { pagesPerBrowser: "1" } }), 1); // JSON written by hand: a quoted number still counts
	for (const bad of [null, {}, { render: {} }, { render: { pagesPerBrowser: 0 } }, { render: { pagesPerBrowser: 7 } }, { render: { pagesPerBrowser: 1.5 } }, { render: { pagesPerBrowser: "x" } }])
		assert.equal(pagesPerBrowser(bad), 6, JSON.stringify(bad));
});

test("browsersFor: one browser per worker at 1 page each; 6 pages share one browser by default", () => {
	assert.equal(browsersFor(3, 1), 3);
	assert.equal(browsersFor(24, 1), 24);
	assert.equal(browsersFor(3), 1);
	assert.equal(browsersFor(7), 2);
	assert.equal(browsersFor(0, 1), 1);
});

test("the WebGL styles (blockworld, pov) render with a browser per page; 2D styles keep sharing", () => {
	const tok = (s: string) => JSON.parse(readFileSync(join(styles, s, "tokens.json"), "utf8"));
	assert.equal(pagesPerBrowser(tok("blockworld")), 1);
	assert.equal(pagesPerBrowser(tok("pov")), 1);
	assert.equal(pagesPerBrowser(tok("explainer")), 6);
});
