const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const css = fs.readFileSync(path.join(__dirname, "..", "css", "app.css"), "utf8");

test("shortcut keycaps are hidden on touch and narrow screens", () => {
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\), \(max-width: 900px\) \{\s*\.shortcut-badge, \.search-kbd \{ display: none; \}/);
});

test("phone top bar holds the Tubes/Log dock in its own flex row", () => {
  assert.match(css, /\.topbar \.tubes-dock \{ position: static;/);
  const app = fs.readFileSync(path.join(__dirname, "..", "js", "app.js"), "utf8");
  assert.match(app, /topbar\.appendChild\(tubesDock\)/);
});

test("drawer shows one search row on phones", () => {
  assert.doesNotMatch(css, /palette-trigger-side/); // no separate Jump to row
  assert.match(css, /\.search-box \.palette-trigger-inline \{ display: inline-flex;/);
});

test("page never widens the layout viewport", () => {
  assert.match(css, /html, body \{ overflow-x: clip;/);
});
