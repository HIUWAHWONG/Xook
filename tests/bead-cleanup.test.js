/* SPRI bead cleanup: the ratio arithmetic, the size model and the automation steps. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {};
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/bead-cleanup.js"), "utf8"))(root);
const B = root.XK.beadCleanup;
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-9);
const base = { mode: "single", sampleUl: 50, samples: 8, overagePct: 10, ratio: 0.8, rightRatio: 0.6, leftRatio: 0.8, washUl: 200, washes: 2, elutionUl: 20 };
const plan = (o) => B.plan(Object.assign({}, base, o));

test("a single-sided cleanup adds ratio x sample volume of beads", () => {
  const p = plan({});
  assert.deepStrictEqual(p.errors, []);
  assert.ok(near(p.bead1Ul, 40));
  assert.ok(near(p.mixUl, 90));
  assert.ok(near(plan({ ratio: 1.8, sampleUl: 20 }).bead1Ul, 36));
});

test("the master batch is per-sample volume x samples x (1 + overage)", () => {
  const p = plan({});
  assert.ok(near(p.master.beadUl, 40 * 8 * 1.1, 1e-9));
  assert.ok(near(p.master.ethanolUl, 400 * 8 * 1.1, 1e-9));
  assert.ok(near(p.master.elutionUl, 20 * 8 * 1.1, 1e-9));
  assert.ok(near(plan({ overagePct: 0 }).master.beadUl, 320));
});

test("a double-sided selection counts both ratios against the original volume", () => {
  const p = plan({ mode: "double", rightRatio: 0.6, leftRatio: 0.8 });
  assert.ok(near(p.bead1Ul, 30), "first addition: 0.6 x 50");
  assert.ok(near(p.supernatantUl, 80), "supernatant kept: 50 + 30");
  assert.ok(near(p.bead2Ul, 10), "second addition brings the total to 0.8X: 0.2 x 50");
  assert.ok(near(p.totalBeadUl, 40));
  assert.ok(near(p.mixUl, 90), "final mix: supernatant + second beads");
  assert.ok(near(p.master.bead2Ul, 10 * 8 * 1.1, 1e-9));
});

test("invalid inputs are refused with a message", () => {
  assert.ok(plan({ sampleUl: 0 }).errors.length);
  assert.ok(plan({ samples: 0 }).errors.length);
  assert.ok(plan({ ratio: 5 }).errors.length);
  assert.ok(plan({ mode: "double", rightRatio: 0.8, leftRatio: 0.6 }).errors.length, "the second ratio is cumulative so it has to be higher");
  assert.ok(plan({ mode: "double", rightRatio: 0.7, leftRatio: 0.7 }).errors.length);
  assert.ok(plan({ elutionUl: 0 }).errors.length);
  assert.ok(plan({ overagePct: -5 }).errors.length);
});

test("tiny bead volumes and over-full wells are warned about", () => {
  assert.ok(plan({ sampleUl: 5, ratio: 0.8 }).warnings.some((w) => /too inaccurate/.test(w)));
  assert.ok(plan({ sampleUl: 120, ratio: 1.8 }).warnings.some((w) => /96-well/.test(w)));
  assert.strictEqual(plan({}).warnings.length, 0);
});

test("the cut-off size falls as the ratio rises and a higher ratio always keeps more small fragments", () => {
  assert.ok(near(B.l50(1), B.L50_AT_1X));
  assert.ok(B.l50(0.6) > B.l50(0.8) && B.l50(0.8) > B.l50(1) && B.l50(1) > B.l50(1.8));
  assert.ok(B.binds(100, 1.8) > B.binds(100, 0.8));
  assert.ok(near(B.binds(B.l50(0.8), 0.8), 0.5, 1e-9), "half bind at the cut-off size");
});

test("single-sided recovery rises with the ratio and primer dimers are cleared at 0.8X but kept at 1.8X", () => {
  const sim = (ratio) => B.simulate({ mode: "single", ratio, peakBp: 500, spread: 1.4, dimerPct: 15 });
  assert.ok(sim(0.8).recovery.main > 0.7 && sim(0.8).recovery.dimer < 0.02);
  assert.ok(sim(1.8).recovery.dimer > 0.5, "1.8X keeps the 80 bp dimers");
  assert.ok(sim(0.5).recovery.main < sim(1.0).recovery.main);
  assert.ok(sim(2).recovery.main <= B.MAX_RECOVERY + 1e-9, "recovery never passes the plateau");
});

test("a double-sided selection keeps less than either single cleanup alone and removes the large fragments", () => {
  const o = { peakBp: 400, spread: 1.6, dimerPct: 0 };
  const dbl = B.simulate(Object.assign({ mode: "double", rightRatio: 0.6, leftRatio: 0.8 }, o));
  const single = B.simulate(Object.assign({ mode: "single", ratio: 0.8 }, o));
  assert.ok(dbl.recovery.main < single.recovery.main);
  const at = (sim, bp) => sim.grid.reduce((a, g) => (Math.abs(Math.log(g.bp / bp)) < Math.abs(Math.log(a.bp / bp)) ? g : a));
  assert.ok(at(dbl, 3000).retained < 0.05 * at(dbl, 3000).input + 1e-12, "a 3 kb fragment is binned by the right-side cut");
  assert.ok(dbl.cutoffs.upper > dbl.cutoffs.lower);
});

test("the curve covers 50 bp to 10 kb and never retains more than the input", () => {
  const sim = B.simulate({ mode: "single", ratio: 1, peakBp: 300, spread: 1.5, dimerPct: 10 });
  assert.ok(near(sim.grid[0].bp, 50, 1e-6) && near(sim.grid[sim.grid.length - 1].bp, 10000, 1e-3));
  assert.ok(sim.grid.every((g) => g.retained <= g.input + 1e-12 && g.retained >= 0));
});

test("the step list follows the protocol order and carries volumes and times", () => {
  const p = plan({});
  const s = B.steps(p, { dryMin: 6 });
  assert.deepStrictEqual(s.map((x) => x.step), s.map((_, i) => i + 1));
  const actions = s.map((x) => x.action);
  assert.ok(actions.indexOf("add_beads") < actions.indexOf("magnet_engage") && actions.indexOf("magnet_engage") < actions.indexOf("air_dry"));
  assert.strictEqual(actions.filter((a) => a === "add_ethanol").length, 2);
  assert.strictEqual(s.find((x) => x.action === "air_dry").duration_s, 360);
  assert.ok(near(s.find((x) => x.action === "add_beads").volume_uL, 40));
  assert.strictEqual(actions[actions.length - 1], "transfer_eluate");
  const d = B.steps(plan({ mode: "double" }));
  assert.strictEqual(d.filter((x) => x.action === "add_beads").length, 2);
  assert.ok(d.some((x) => x.action === "transfer_supernatant" && near(x.volume_uL, 80)));
});

test("the JSON export is valid and carries the settings, volumes and steps", () => {
  const p = plan({ mode: "double" });
  const t = { mixCycles: 10, bindMin: 5 };
  const j = JSON.parse(B.toJson(p, B.steps(p, t), t, { version: "4.3.0" }));
  assert.strictEqual(j.schema, B.SCHEMA);
  assert.deepStrictEqual(j.ratios, { right_side: 0.6, left_side_cumulative: 0.8 });
  assert.ok(near(j.master_batch_uL.beads, 40 * 8 * 1.1, 1e-9));
  assert.ok(j.steps.length > 10);
});
