// The minimalist home page: every tool has a line icon, the hero count is generated, no emoji in the home code.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const root = __dirname + "/..";
const read = (f) => fs.readFileSync(root + "/" + f, "utf8");

test("every tool in the manifest has a line icon", () => {
  global.XK = {}; global.window = global;
  require(root + "/js/tools-manifest.js");
  require(root + "/js/icons.js");
  const missing = global.XK.toolManifest.filter((t) => !global.XK.icons[t.id]).map((t) => t.id);
  assert.deepStrictEqual(missing, []);
});
test("hero subtitle names the main areas and quotes no tool count", () => {
  const app = read("js/app.js");
  assert.match(app, /"Browser-local, open-methodology tools for flow cytometry/);
  assert.ok(!/tools\.length \+ "/.test(app));
});
test("home palette is the three-colour slate, white and blue set, with a 1px hairline sidebar", () => {
  const css = read("css/app.css");
  for (const c of ["#F8FAFC", "#FFFFFF", "#E2E8F0", "#0F172A", "#0066FF", "#F1F5F9", "#EFF6FF", "#93C5FD"]) assert.ok(css.includes(c), c);
  assert.match(css, /\.sidebar \{ background: var\(--mx-side\); border-right: 1px solid var\(--mx-line\); \}/);
});
test("featured cards stay outside .tool-card so smoke card counts hold", () => {
  const app = read("js/app.js");
  assert.match(app, /class: "feature-card"/);
  assert.ok(!/feature-card tool-card/.test(app));
});
test("hero backdrop is decorative and the four tints are defined", () => {
  const app = read("js/app.js"), css = read("css/app.css");
  assert.match(app, /class: "hero-backdrop", "aria-hidden": "true"/);
  assert.match(css, /\.hero-backdrop \{[^}]*pointer-events: none/);
  for (const c of ["#EFF6FF", "#F0FDFA", "#EEF2FF", "#FFFBEB", "#0D9488", "#4F46E5", "#D97706", "#BFDBFE"]) assert.ok(css.includes(c), c);
});
