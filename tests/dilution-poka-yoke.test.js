/* Dilution wording (factor vs mixing ratio) and the low-volume two-step plan. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {}; root.globalThis = root;
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/guardrails.js"), "utf8"))(root);
const G = root.XK.guard;

test("5X factor and 1:4 ratio name the same dilution", () => {
  assert.strictEqual(G.toFactor(5, "factor"), 5);
  assert.strictEqual(G.toFactor(4, "mix"), 5);
  assert.strictEqual(G.fromFactor(5, "mix"), 4);
  assert.strictEqual(G.dilutionLine(20, 100), "Take 20.0 \u00b5L Stock + 80.0 \u00b5L Diluent = 100.0 \u00b5L Total (5X Factor / 1:4 Ratio)");
  assert.strictEqual(G.toFactor(5, "mix"), 6, "1:5 is a 6X factor, not 5X");
});

test("1000 to 1 ng/uL in 20 uL needs a 100X working stock", () => {
  const p = G.twoStepPlan(20, 1000);
  assert.strictEqual(p.intermediate, 100);
  assert.strictEqual(p.working.stock, 2); assert.strictEqual(p.working.diluent, 198);
  assert.ok(Math.abs(p.final.take - 2) < 1e-9);
  assert.ok(Math.abs(p.final.take * p.step2Factor - 20) < 1e-9);
});

test("the 10X plan matches the worked example and every step is at least 2 uL", () => {
  const p = G.twoStepPlan(20, 20 / 0.42);
  assert.strictEqual(p.intermediate, 10);
  assert.strictEqual(G.planLines(p)[0], "Step 1 (Working Stock): 2.0 \u00b5L Stock + 18.0 \u00b5L Diluent = 20.0 \u00b5L (10X Working Stock)");
  assert.strictEqual(G.planLines(p)[1], "Step 2 (Final Reaction): Take 4.2 \u00b5L of 10X Working Stock + 15.8 \u00b5L Diluent = 20.0 \u00b5L Final");
  for (const [t, f] of [[20, 300], [50, 2000], [100, 5000]]) {
    const q = G.twoStepPlan(t, f);
    if (q) assert.ok(q.final.take >= 2 - 1e-9 && q.final.diluent >= 2 - 1e-9 && q.working.stock >= 2 && q.working.diluent >= 18);
  }
});

test("no plan when no 10X/20X/100X intermediate fits", () => {
  assert.strictEqual(G.twoStepPlan(20, 1e5), null);
  assert.strictEqual(G.twoStepPlan(20, 1), null);
});
