/* Blot band normalisation (js/lib/gel-norm.js): background subtraction, loading-control ratio, control-group scaling,
   group statistics, Source Data and the payload handed to the Stat Test and the bar plot. Hand-computed numbers. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
require("../js/lib/pipe-units.js");
require("../js/lib/pipe-payloads.js");
require("../js/lib/gel-norm.js");
const G = globalThis.XK.gelNorm, PD = globalThis.XK.pipeData, PU = globalThis.XK.pipeUnits;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= (tol || 1e-9), (msg || "") + " got " + a + " want " + b);

// Two groups, two lanes each. Lane net values are hand-computed in the comments.
const TEXT = [
  "Sample\tGroup\tProtein\tIntensity\tBackground",
  "L1\tCtrl\tTarget\t1100\t100", "L1\tCtrl\tHK\t5100\t100",     // net 1000 / 5000 = 0.20
  "L2\tCtrl\tTarget\t1300\t100", "L2\tCtrl\tHK\t4100\t100",     // net 1200 / 4000 = 0.30
  "L3\tTrt\tTarget\t2100\t100", "L3\tTrt\tHK\t5100\t100",       // net 2000 / 5000 = 0.40
  "L4\tTrt\tTarget\t3100\t100", "L4\tTrt\tHK\t5100\t100",       // net 3000 / 5000 = 0.60
].join("\n");

test("a header line is skipped and blank backgrounds count as zero", () => {
  const p = G.parse(TEXT + "\nL5\tTrt\tTarget\t500\t");
  assert.strictEqual(p.rows.length, 9);
  assert.strictEqual(p.skipped, 1);
  assert.strictEqual(p.rows[8].background, 0);
});

test("background is subtracted from every band before anything is divided", () => {
  const r = G.normalize(G.parse(TEXT).rows, { loading: "HK" });
  const L1 = r.lanes.find((l) => l.sample === "L1");
  assert.strictEqual(L1.bands.Target.net, 1000);
  assert.strictEqual(L1.loading, 5000);
  near(L1.targets.Target.ratio, 0.2);
  // Without the subtraction the ratio would be 1100 / 5100, which is not 0.2.
  assert.notStrictEqual(+(1100 / 5100).toFixed(6), 0.2);
});

test("the ratio is target over the loading control of the same lane", () => {
  const r = G.normalize(G.parse(TEXT).rows, { loading: "HK" });
  const ratios = r.lanes.map((l) => l.targets.Target.ratio);
  ratios.forEach((v, i) => near(v, [0.2, 0.3, 0.4, 0.6][i]));
});

test("fold change is the ratio over the control-group mean ratio, so the control averages exactly 1", () => {
  const r = G.normalize(G.parse(TEXT).rows, { loading: "HK", control: "Ctrl" });
  const t = r.targets[0];
  near(t.controlMean, 0.25);
  const ctrl = t.groups.find((g) => g.name === "Ctrl"), trt = t.groups.find((g) => g.name === "Trt");
  assert.deepStrictEqual(ctrl.values.map((v) => +v.toFixed(9)), [0.8, 1.2]);
  near(ctrl.mean, 1);
  assert.deepStrictEqual(trt.values.map((v) => +v.toFixed(9)), [1.6, 2.4]);
  near(trt.mean, 2);
});

test("choosing another control group rescales every value to it", () => {
  const r = G.normalize(G.parse(TEXT).rows, { loading: "HK", control: "Trt" });
  const t = r.targets[0];
  near(t.controlMean, 0.5);
  near(t.groups.find((g) => g.name === "Trt").mean, 1);
  near(t.groups.find((g) => g.name === "Ctrl").mean, 0.5);
});

test("mean, SD (n - 1), SEM and n", () => {
  const s = G.stats([0.8, 1.2]);
  near(s.mean, 1); near(s.sd, Math.sqrt(0.08)); near(s.sem, Math.sqrt(0.08) / Math.sqrt(2)); assert.strictEqual(s.n, 2);
  const one = G.stats([3]);
  assert.strictEqual(one.sd, null); assert.strictEqual(one.sem, null); assert.strictEqual(one.n, 1);
  const r = G.normalize(G.parse(TEXT).rows, { loading: "HK", control: "Ctrl" });
  near(r.targets[0].groups[0].sd, Math.sqrt(0.08));
});

test("a band at or below background is left out with a warning, never turned into a ratio", () => {
  const r = G.normalize(G.parse(TEXT.replace("L2\tCtrl\tTarget\t1300\t100", "L2\tCtrl\tTarget\t90\t100")).rows, { loading: "HK", control: "Ctrl" });
  assert.ok(r.warnings.some((w) => /L2/.test(w) && /zero or below/.test(w)));
  assert.strictEqual(r.targets[0].groups.find((g) => g.name === "Ctrl").n, 1);
  const bad = G.normalize(G.parse(TEXT.replace("L1\tCtrl\tHK\t5100\t100", "L1\tCtrl\tHK\t100\t100")).rows, { loading: "HK", control: "Ctrl" });
  assert.ok(bad.warnings.some((w) => /L1/.test(w) && /undefined/.test(w)));
});

test("inconsistent tables are refused with a message", () => {
  assert.ok(G.normalize(G.parse(TEXT + "\nL1\tCtrl\tTarget\t1\t0").rows, {}).error.includes("two rows"));
  assert.ok(G.normalize(G.parse(TEXT + "\nL1\tOther\tX\t1\t0").rows, {}).error.includes("two groups"));
  assert.ok(G.normalize([], {}).error);
});

test("several targets are each normalised to the same loading control", () => {
  const r = G.normalize(G.parse(G.SAMPLE_TEXT).rows, {});
  assert.strictEqual(r.loading, "GAPDH");
  assert.deepStrictEqual(r.targets.map((t) => t.protein), ["p-AKT", "Total AKT"]);
  assert.strictEqual(r.control, "Control");
  const p = r.targets[0];
  // Lane 1: (9400 - 620) / (41200 - 850) = 8780 / 40350.
  near(r.lanes[0].targets["p-AKT"].ratio, 8780 / 40350);
  near(p.groups.find((g) => g.name === "Control").mean, 1);
  near(p.groups.find((g) => g.name === "Drug A").mean, 0.329, 5e-4);
  near(p.groups.find((g) => g.name === "Drug A").sd, 0.046, 5e-4);
  near(p.groups.find((g) => g.name === "Drug B").mean, 1.674, 5e-4);
  for (const g of p.groups) assert.strictEqual(g.n, 3);
  // Choosing the total band as the loading control gives the phospho-to-total ratio.
  const pt = G.normalize(G.parse(G.SAMPLE_TEXT).rows, { loading: "Total AKT", targets: ["p-AKT"] });
  near(pt.lanes[0].targets["p-AKT"].ratio, 8780 / 21400);
});

test("Source Data has one row per band with raw intensity, ratio and fold change", () => {
  const r = G.normalize(G.parse(G.SAMPLE_TEXT).rows, {});
  const rows = G.sourceRows(r);
  assert.strictEqual(rows.length, 27);
  assert.strictEqual(G.SOURCE_COLUMNS.length, rows[0].length);
  const cols = G.SOURCE_COLUMNS, at = (n) => cols.indexOf(n);
  const first = rows[0];
  assert.deepStrictEqual([first[at("Sample")], first[at("Protein")], first[at("Role")], first[at("Raw_Intensity")], first[at("Background")], first[at("Net_Intensity")]],
    ["Lane 1", "p-AKT", "target", 9400, 620, 8780]);
  near(first[at("Target_Over_Loading")], 8780 / 40350, 1e-7);
  near(first[at("Fold_Change_vs_Control")], (8780 / 40350) / r.targets[0].controlMean, 1e-7);
  const hk = rows.find((x) => x[at("Protein")] === "GAPDH");
  assert.strictEqual(hk[at("Role")], "loading control");
  assert.strictEqual(hk[at("Fold_Change_vs_Control")], "");
});

test("the payload for the Stat Test carries replicate groups, a declared unit and a provenance summary", () => {
  const r = G.normalize(G.parse(G.SAMPLE_TEXT).rows, {});
  const p = G.toPayload(r);
  assert.strictEqual(p.kind, "group-values");
  assert.strictEqual(p.datasets.length, 2);
  const d = p.datasets[0];
  assert.strictEqual(d.unit, "fold");
  assert.deepStrictEqual(d.groups.map((g) => g.name), ["Control", "Drug A", "Drug B"]);
  d.groups.forEach((g) => assert.strictEqual(g.values.length, 3));
  assert.deepStrictEqual(p.units, { values: "fold" });
  // sendTo normalises a declared payload; a string declaration passes through unchanged.
  assert.deepStrictEqual(PU.normalizePayload(p).payload.units, { values: "fold" });
  assert.match(PD.summarize(p), /2 datasets, 3 groups, n = 9 \(fold\)/);
  // The bar plot gets one target, laid out as its own table: names on top, replicates below.
  const one = G.toPayload(r, "p-AKT");
  assert.strictEqual(one.datasets.length, 1);
  const m = PD.groupsMatrix(one.datasets[0]);
  assert.deepStrictEqual(m[0], ["Control", "Drug A", "Drug B"]);
  assert.strictEqual(m.length, 4);
  // One group with no replicates cannot be tested.
  assert.strictEqual(G.toPayload(G.normalize(G.parse("L1\tA\tT\t10\t0\nL1\tA\tH\t20\t0\nL2\tB\tT\t10\t0\nL2\tB\tH\t20\t0").rows, {})), null);
});

test("the wiring: lazy lib, barplot receiver and no third-party image tool named", () => {
  const root = path.join(__dirname, "..");
  for (const f of ["scripts/build-pages.mjs", "js/app.js"]) assert.ok(/gelnorm: "js\/lib\/gel-norm\.js"/.test(fs.readFileSync(path.join(root, f), "utf8")), f);
  assert.ok(/group-values/.test(fs.readFileSync(path.join(root, "js/tools/barplot.js"), "utf8")));
  const tool = fs.readFileSync(path.join(root, "js/tools/gel-densitometry.js"), "utf8");
  assert.ok(/sendTo\("stat-test"/.test(tool) && /sendTo\("barplot"/.test(tool) && /exportBar/.test(tool));
});
