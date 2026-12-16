// The What's New popover must sit above following content: the hero stacking context needs a z-index.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const css = fs.readFileSync(__dirname + "/../css/app.css", "utf8");

test("hero lifts its stacking context above later cards", () => {
  assert.match(css, /\.hero \{[^}]*isolation: isolate; z-index: 2;/);
});
test("popover is opaque, scrollable and full width on phones", () => {
  const pop = css.match(/\.news-pop \{[^}]*\}/)[0];
  assert.match(pop, /background: var\(--panel\)/);
  assert.match(pop, /max-height/);
  assert.match(pop, /overflow-y: auto/);
  assert.match(css, /max-width: 640px\) \{ \.news-pop \{ width: 100%/);
});
