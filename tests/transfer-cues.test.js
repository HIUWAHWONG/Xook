/* Home transfer cues: strip copy, quick-start pill, first-action nudge wiring. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const root = __dirname + "/..";
const ui = fs.readFileSync(root + "/js/lib/lab-memory-ui.js", "utf8");
const app = fs.readFileSync(root + "/js/app.js", "utf8");

test("hero strip carries the browser-local, transfer-code and action cues", () => {
  assert.match(ui, /100% Browser-Local \\u00b7 No Account Needed/);
  assert.match(ui, /Cross-Device Transfer Code \(XOOK-\.\.\.\) & \.json Backup/);
    assert.match(ui, /zero login required/);
});
test("the category tab bar carries no transfer entry; nudge is wired into the home page and favorites", () => {
  assert.ok(!/Transfer Key \/ Team Pass/.test(ui) && !/transferPill/.test(app));
  assert.ok(!/lm-sep/.test(ui), "no raw separator dot between the strip items");
  assert.ok(!/labMemoryUI\.nudge\(\)/.test(app), "the hero carries one Transfer entry, no tip banner");
  assert.match(app, /labMemoryUI\.refresh\(\)/);
});
test("nudge stays closed once a key was made or it was dismissed", () => {
  assert.match(ui, /xk\.hint\.transfer/);
  assert.ok((ui.match(/markHint\(\)/g) || []).length >= 5);
});

test("home cards carry at most two capability pills and Log is icon-only on phones", () => {
  assert.match(app, /out\.slice\(0, 2\)/);
  for (const label of ["Local File", "Poka-Yoke", "BOM \\u00b7 Print", "Tube Sync"]) assert.ok(app.includes(label), label);
  const css = fs.readFileSync(root + "/css/app.css", "utf8");
  assert.match(css, /\.topbar \.log-btn \{ position: relative; width: 36px/);
});
