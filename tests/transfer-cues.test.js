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
  assert.match(ui, /Open Transfer \/ Restore/);
  assert.match(ui, /zero login required/);
});
test("quick-start pill and nudge are wired into the home page and favorites", () => {
  assert.match(ui, /Transfer Key \/ Team Pass/);
  assert.match(app, /labMemoryUI\.transferPill\(\)/);
  assert.match(app, /labMemoryUI\.nudge\(\)/);
  assert.match(app, /labMemoryUI\.refresh\(\)/);
});
test("nudge stays closed once a key was made or it was dismissed", () => {
  assert.match(ui, /xk\.hint\.transfer/);
  assert.ok((ui.match(/markHint\(\)/g) || []).length >= 5);
});
