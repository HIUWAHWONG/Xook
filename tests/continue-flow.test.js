/* Continue Workflow chain and the home Quick-Start Shortcuts. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const root = __dirname + "/..";

test("the four requested hand-offs are defined and join a guided workflow", () => {
  global.XK = {};
  const C = require(root + "/js/lib/continue-flow.js");
  assert.deepStrictEqual(Object.keys(C.CHAIN).sort(), ["cells", "oligo", "pcr-mix", "stdcurve"]);
  assert.strictEqual(C.forTool("oligo").target, "pcr-mix");
  assert.strictEqual(C.forTool("pcr-mix").target, "ligation");
  assert.strictEqual(C.forTool("cells").target, "plate-map-designer");
  assert.strictEqual(C.forTool("stdcurve").target, "protein-wb");
  assert.strictEqual(C.forTool("molarity"), null);
  const W = require(root + "/js/lib/workflows.js");
  for (const k of Object.keys(C.CHAIN)) assert.ok(W.byId(C.CHAIN[k].workflow), k);
});
test("home shows four shortcuts and the productivity subtitle", () => {
  const app = fs.readFileSync(root + "/js/app.js", "utf8");
  for (const t of ["Dilution & Master Mix", "Paste Data to Plot", "Local .FCS Flow", "Bench Cards & Exports"]) assert.ok(app.includes(t), t);
  assert.match(app, /open-methodology tools for flow cytometry, cloning and sequences/);
  assert.ok(!/60 ?fps/i.test(app), "no unmeasured frame-rate claim");
});
test("Quick Tour is a ten-step spotlight tour and the ticker no longer repeats the Transfer Key strip", () => {
  const app = fs.readFileSync(root + "/js/app.js", "utf8");
  for (const t of ["Your browser-local wet-lab bench", "Instant recipes & reagent lookup", "Connect workflows with Active Tubes", "Capture every calculation in Bench Log", "Pin your daily go-to tools", "Execute checklists in distraction-free Bench Mode", "Warm bench reminders", "Parse raw instrument files in-browser", "Scale, print & compile protocols", "One-click ELN copy", "qt-spot", "data-tour-target"]) assert.ok(app.includes(t), t);
  const v = fs.readFileSync(root + "/js/version.js", "utf8");
  assert.ok(!/Transfer Key on the home page/.test(v.split("XK.updates")[1] || ""));
});
