const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const css = fs.readFileSync(path.join(__dirname, "..", "css", "app.css"), "utf8");

test("shortcut keycaps are hidden on touch and narrow screens", () => {
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\), \(max-width: 900px\) \{\s*\.shortcut-badge, \.search-kbd \{ display: none; \}/);
});

test("phone top bar reserves room for the Tubes/Log dock", () => {
  assert.match(css, /@media \(max-width: 480px\) \{\s*\.topbar \{ gap: 8px; padding-right: 112px; \}/);
});
