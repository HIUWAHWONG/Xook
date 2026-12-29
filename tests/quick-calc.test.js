/* Bench Mode scratchpad maths and the Bench Sheet sample (tube-bound) step. */
const test = require("node:test");
const assert = require("node:assert/strict");
const Q = require("../js/lib/quick-calc.js");
const B = require("../js/lib/bench-sheet.js");

test("C1V1 gives stock volume, diluent and factor", () => {
  const r = Q.c1v1({ c1: 10, c2: 1, v2: 100 });
  assert.equal(r.v1, 10); assert.equal(r.diluent, 90); assert.equal(r.factor, 10);
  assert.match(Q.c1v1({ c1: 1, c2: 10, v2: 5 }).error, /more concentrated/);
  assert.ok(Q.c1v1({ c1: "", c2: 1, v2: 1 }).error);
});

test("molarity works both ways", () => {
  assert.equal(Q.molarity({ molar: 1, volumeL: 0.5, mw: 58.44 }).massG, 29.22);
  assert.equal(Q.molarity({ massG: 5.844, volumeL: 1, mw: 58.44 }).molar, 0.1);
  assert.ok(Q.molarity({ volumeL: 1 }).error);
});

test("RCF and rpm round trip with the standard constant", () => {
  const g = Q.rcf(14000, 8.4).g;           // 1.118e-5 x 8.4 x 14000^2
  assert.ok(Math.abs(g - 18406.6) < 1, String(g));
  assert.ok(Math.abs(Q.rpm(g, 8.4).rpm - 14000) <= 1);
});

test("a sample step derives its volume from mass and concentration, per tube", () => {
  const s = B.makeStep({ action: "sample", reagent: "Plasmid DNA", mass_ng: 500, conc: 125, final_uL: 20 });
  assert.equal(s.volume_uL, 4);
  const sheet = B.normalise({ n: 6, overage_pct: 10, steps: [s] });
  assert.equal(B.scaled(sheet.steps[0], sheet).total, 4, "per tube, never multiplied by N");
  const bs = B.toBenchSteps(sheet)[0];
  assert.equal(bs.bind.final_uL, 20);
  assert.equal(bs.tubes, 6);
});

test("concentration units convert to ng per uL", () => {
  assert.equal(B.concToNgUl(85, "ng/\u00b5L"), 85);
  assert.equal(B.concToNgUl(1.2, "\u00b5g/\u00b5L"), 1200);
  assert.equal(B.concToNgUl(2, "mg/mL"), 2000);
  assert.equal(B.concToNgUl(500, "ng/mL"), 0.5);
  assert.equal(B.concToNgUl(5, "mM"), null);
});

test("run telemetry lists actual volumes, tube progress, overtime, tags and notes", () => {
  const M = require("../js/lib/bench-mode.js");
  const at = new Date(2026, 11, 29, 9, 5).getTime();
  const t = M.runText("Prep", [{ text: "Sample" }], [{ at, tags: ["On ice"], notes: [], actual: { conc: 85, sample_uL: 5.882, diluent_uL: 14.118 }, tubesDone: [at, at, 0], actual_s: 305, overtime_s: 65 }]);
  assert.match(t, /actual 5\.882 \u00b5L sample \+ 14\.118 \u00b5L diluent at 85 ng\/\u00b5L/);
  assert.match(t, /tubes 2\/3/);
  assert.match(t, /timed 05:05/);
  assert.match(t, /overtime \+01:05/);
  assert.match(t, /On ice/);
});
