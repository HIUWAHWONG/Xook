/* The single-comparison qPCR fold change: Pfaffl ratio, several reference genes, Welch's t test on dCt,
   reference stability and replicate QC. Expected numbers are worked by hand in the comments. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const root = {};
globalThis.XK = root.XK = {};
require("../js/lib/stats.js");
require("../js/lib/biostats.js");
const Q = require("../js/lib/qpcr-fold.js");
const L = Q.parseList;
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= (eps || 1e-9), `${msg || ""} ${a} vs ${b}`);

const base = () => ({
  control: { target: L("24.1, 24.0, 23.9"), refs: [L("18.1, 18.0, 17.9")] },
  treated: { target: L("21.1, 21.0, 20.9"), refs: [L("18.0, 18.1, 17.9")] },
});

test("plain 2^-ddCt: the worked example gives exactly 8-fold", () => {
  const r = Q.analyze(base());
  near(r.meanControl, 6.0); near(r.meanTreated, 3.0); near(r.ddCt, -3.0); near(r.fold, 8, 1e-9);
  assert.ok(r.boundsTreated.low < 8 && r.boundsTreated.high > 8, "asymmetric bounds bracket the fold");
  // Bounds are 2^-(ddCt -/+ SD): asymmetric around the point estimate.
  assert.ok(Math.abs((r.boundsTreated.high - 8) - (8 - r.boundsTreated.low)) > 1e-6);
});

test("Pfaffl ratio with different efficiencies equals E_t^dCt_t / E_r^dCt_r", () => {
  const inp = base();
  inp.eff = { target: 1.9, refs: [2.0] };
  const r = Q.analyze(inp);
  // Means: target control 24.0, treated 21.0 (dCt_t = +3.0); reference control 18.0, treated 18.0 (dCt_r = 0).
  near(r.fold, Math.pow(1.9, 3.0) / Math.pow(2.0, 0.0), 1e-9);
  // A reference that shifts by 0.5 Ct divides the ratio by E_r^0.5.
  const i2 = base(); i2.treated.refs = [L("17.6, 17.5, 17.4")]; i2.eff = { target: 1.9, refs: [1.95] };
  near(Q.analyze(i2).fold, Math.pow(1.9, 3.0) / Math.pow(1.95, 0.5), 1e-9);
  // With E = 2 for everything the Pfaffl model collapses to 2^-ddCt.
  const i3 = base(); i3.eff = { target: 2, refs: [2] };
  near(Q.analyze(i3).fold, Q.analyze(base()).fold, 1e-12);
});

test("two reference genes are combined by the geometric mean of their relative quantities", () => {
  const inp = base();
  inp.control.refs = [L("18.0, 18.0, 18.0"), L("20.0, 20.0, 20.0")];
  inp.treated.refs = [L("18.0, 18.0, 18.0"), L("20.0, 20.0, 20.0")];
  const r = Q.analyze(inp);
  // geomean(2^-18, 2^-20) = 2^-19, so dCt control = 24 - 19 = 5 and treated = 21 - 19 = 2.
  near(r.meanControl, 5.0); near(r.meanTreated, 2.0); near(r.fold, 8);
  // The same, written out: geometric mean of the two relative quantities.
  near(Q.geoMean([Math.pow(2, -18), Math.pow(2, -20)]), Math.pow(2, -19), 1e-15);
});

test("a reference that moves with the treatment changes the answer as the mean of both says", () => {
  const inp = base();
  inp.control.refs = [L("18, 18, 18"), L("20, 20, 20")];
  inp.treated.refs = [L("18, 18, 18"), L("21, 21, 21")];   // second reference shifts by +1 Ct
  const r = Q.analyze(inp);
  // normaliser mean: control 19, treated 19.5 -> ddCt = (21 - 19.5) - (24 - 19) = -3.5
  near(r.ddCt, -3.5); near(r.fold, Math.pow(2, 3.5), 1e-9);
});

test("Welch's t test runs on the per-replicate dCt values", () => {
  const inp = {
    control: { target: L("24.12, 24.25, 24.08"), refs: [L("18.05, 18.12, 18.01")] },
    treated: { target: L("21.30, 21.42, 21.25"), refs: [L("18.10, 18.08, 18.15")] },
  };
  const r = Q.analyze(inp);
  const c = [24.12 - 18.05, 24.25 - 18.12, 24.08 - 18.01], t = [21.30 - 18.10, 21.42 - 18.08, 21.25 - 18.15];
  const ref = XK.biostats.ttest(c, t, "welch");
  near(r.test.p, ref.p, 1e-12); near(r.test.df, ref.df, 1e-12);
  // Hand check of the statistic: means 6.0067 and 3.1033, variances 0.0006333 and 0.00643 (n = 3 each).
  const m = (a) => a.reduce((x, y) => x + y) / a.length, v = (a) => a.reduce((s, y) => s + (y - m(a)) ** 2, 0) / (a.length - 1);
  near(r.test.t, (m(c) - m(t)) / Math.sqrt(v(c) / 3 + v(t) / 3), 1e-9);
  assert.match(r.test.stars, /^\*+$/);
  assert.ok(r.test.p < 0.001);
  // No spread and one replicate: no test is reported instead of a made-up p.
  const one = Q.analyze({ control: { target: [24], refs: [[18]] }, treated: { target: [21], refs: [[18]] } });
  assert.strictEqual(one.test, null);
});

test("error bars: SD, SEM and 95% CI transform back asymmetrically", () => {
  const inp = base();
  const sd = Q.analyze(Object.assign(inp, { error: "sd" }));
  const sem = Q.analyze(Object.assign(base(), { error: "sem" }));
  const ci = Q.analyze(Object.assign(base(), { error: "ci" }));
  near(sem.errTreated, sd.errTreated / Math.sqrt(3), 1e-12);
  near(ci.errTreated, XK.stats.tCrit(0.05, 2) * sem.errTreated, 1e-12);
  near(sd.boundsTreated.low, Math.pow(2, -(sd.meanTreated - sd.meanControl + sd.errTreated)), 1e-12);
  assert.ok(sd.boundsTreated.high - sd.fold !== sd.fold - sd.boundsTreated.low);
});

test("MIQE-style replicate QC flags SD above 0.30 and a replicate more than 0.50 from the median", () => {
  const tight = Q.qcGroups([{ key: "ct", label: "t", values: [24.0, 24.1, 23.9] }])[0];
  assert.strictEqual(tight.flagged, false);
  const bad = Q.qcGroups([{ key: "ct", label: "t", values: [24.0, 24.1, 25.0] }])[0];
  assert.strictEqual(bad.sdFlag, true);
  assert.deepStrictEqual(bad.outliers.map((o) => o.index), [2]);
  near(bad.outliers[0].dev, 0.9, 1e-12);
  // Excluding the outlier clears the SD flag and the fold change uses the remaining pair.
  const ex = Q.qcGroups([{ key: "ct", label: "t", values: [24.0, 24.1, 25.0] }], new Set(["ct:2"]))[0];
  assert.strictEqual(ex.sdFlag, false);
  assert.strictEqual(ex.outliers[0].excluded, true);
  const inp = base(); inp.control.target = L("24.0, 24.0, 26.0");
  const withOut = Q.analyze(inp);
  inp.excluded = new Set(["ct:2"]);
  const without = Q.analyze(inp);
  assert.strictEqual(without.nControl, 2);
  near(without.meanControl, 5.95, 1e-12);   // (24.0-18.1 + 24.0-18.0) / 2
  assert.ok(withOut.meanControl > 6.5);
  // A deviation of exactly 0.50 is not flagged; a spread of exactly 0.30 SD is not flagged either.
  assert.strictEqual(Q.qcGroups([{ key: "k", label: "k", values: [24.0, 24.0, 24.5] }])[0].outliers.length, 0);
});

test("geNorm-style M: a stable pair scores low, a drifting gene scores high", () => {
  const stable = Q.geNormM([[18.0, 18.1, 17.9, 18.0], [20.0, 20.1, 19.9, 20.0]]);
  near(stable.M[0], 0, 1e-12); near(stable.M[0], stable.M[1], 1e-12);
  const drift = Q.geNormM([[18.0, 18.0, 18.0, 18.0], [20.0, 20.6, 21.2, 21.8], [19.0, 19.0, 19.0, 19.0]]);
  assert.ok(drift.M[1] > 0.5 && drift.M[0] < drift.M[1] && drift.M[2] < drift.M[1]);
  // Hand check, three genes: V12 = SD(0.0,-0.6,-1.2,-1.8 + 2) shape: SD of a linear ramp 0..1.8 step 0.6 = 0.7746.
  near(Q.geNormM([[18, 18, 18, 18], [20, 20.6, 21.2, 21.8]]).M[0], 0.7745966692, 1e-9);
  assert.strictEqual(Q.geNormM([[18, 18, 18]]), null);
  assert.strictEqual(Q.geNormM([[18, 18], [20, 20]]), null);
});

test("standard curve QC: 90-110 % and R2 at least 0.980", () => {
  near(Q.effFromSlope(-3.32), 100.1, 0.1);
  assert.strictEqual(Q.curveQC(-3.32, 0.995).pass, true);
  assert.strictEqual(Q.curveQC(-3.32, 0.97).pass, false);
  assert.strictEqual(Q.curveQC(-2.9, 0.999).effOk, false);   // about 121 %
  assert.strictEqual(Q.curveQC(-3.32, null).complete, false);
  near(Q.eToPct(Q.pctToE(93)), 93, 1e-12);
});

test("pasted Ct values split on comma, tab and newline and keep their text", () => {
  assert.deepStrictEqual(Q.splitValues("24.10, 24.25,24.08"), ["24.10", "24.25", "24.08"]);
  assert.deepStrictEqual(Q.splitValues("31.5\t32.25\n33\r\n"), ["31.5", "32.25", "33"]);
  assert.deepStrictEqual(Q.splitValues("Ct\n24.1\nUndetermined\n24.3"), ["24.1", "24.3"]);
  assert.deepStrictEqual(Q.splitValues(""), []);
});

test("a paste starting at Rep k keeps earlier boxes and replaces the rest", () => {
  assert.deepStrictEqual(Q.spreadValues(["20", "21", "22"], 0, ["24.1", "24.2", "24.3", "24.4"]), ["24.1", "24.2", "24.3", "24.4"]);
  assert.deepStrictEqual(Q.spreadValues(["20", "21", "22"], 1, ["30", "31"]), ["20", "30", "31"]);
});

test("an Excel block parses to rows; header lines and text cells are not numbers", () => {
  assert.deepStrictEqual(Q.parseMatrix("Rep 1\tRep 2\tRep 3\n24.1\t24.2\t24.3\n18.0\t18.1\t18.2\r\n"), [["24.1", "24.2", "24.3"], ["18.0", "18.1", "18.2"]]);
  assert.deepStrictEqual(Q.parseMatrix("24.1\tUndetermined\t24.3"), [["24.1", "", "24.3"]]);
  assert.deepStrictEqual(Q.parseMatrix("24.1, 24.2, 24.3"), [["24.1", "24.2", "24.3"]]);
  assert.deepStrictEqual(Q.parseMatrix(""), []);
});

test("a multi-row x multi-column paste lands from the focused cell and grows columns", () => {
  const grid = [["1", "2", "3"], ["", "", ""], ["", "", ""], ["", "", ""]];
  const out = Q.applyMatrix(grid, 1, 2, [["10", "11", "12"], ["20", "21", "22"]], 12);
  assert.deepStrictEqual(out[0], ["1", "2", "3"]);
  assert.deepStrictEqual(out[1], ["", "", "10", "11", "12"]);
  assert.deepStrictEqual(out[2].slice(2), ["20", "21", "22"]);
  assert.deepStrictEqual(out[3], ["", "", ""]);
  // Rows past the end are dropped and the column cap holds.
  const cap = Q.applyMatrix([["", ""]], 0, 0, [["1", "2", "3", "4"], ["5"]], 3);
  assert.deepStrictEqual(cap, [["1", "2", "3"]]);
  // Empty pasted cells keep the existing value.
  assert.deepStrictEqual(Q.applyMatrix([["9", "9"]], 0, 0, [["", "5"]], 12), [["9", "5"]]);
});
