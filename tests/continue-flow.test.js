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
  for (const t of ["Zero-Error Recipes", "Raw Data \\u2192 Figure", "Local .FCS Flow", "Publication-Ready Figures"]) assert.ok(app.includes(t), t);
  assert.match(app, /built for daily bench productivity/);
  assert.ok(!/60 ?fps/i.test(app), "no unmeasured frame-rate claim");
});
