/* The qPCR plate maths: parsing instrument exports, replicate QC, and 2^(-ddCt) with several
 * reference genes and per-gene efficiency. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {};
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/qpcr-calc.js"), "utf8"))(root);
const C = root.LK.qpcrCalc;
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= (eps || 1e-9), `${msg || ""} ${a} vs ${b}`);

const table = (rows) => ["Sample\tTarget\tCt", ...rows.map((r) => r.join("\t"))].join("\n");
const cell = (s, g, cts) => cts.map((c) => [s, g, c]);

test("parses a QuantStudio export with a metadata block and Undetermined wells", () => {
  const text = ["* Block Type = 96-Well", "* Experiment Name = run1", "", "[Results]",
    "Well,Well Position,Sample Name,Target Name,Task,Reporter,CT,Ct Mean",
    "1,A1,Ctrl,GAPDH,UNKNOWN,SYBR,18.1,18.1", "2,A2,Ctrl,GAPDH,UNKNOWN,SYBR,18.2,18.1",
    '3,A3,"Drug, 1",GENE1,UNKNOWN,SYBR,Undetermined,', "4,A4,,,,,,"].join("\n");
  const r = C.parseCtTable(text);
  assert.strictEqual(r.wells.length, 3);
  assert.deepStrictEqual(r.samples, ["Ctrl", "Drug, 1"]);
  assert.deepStrictEqual(r.genes, ["GAPDH", "GENE1"]);
  assert.ok(r.wells[2].undetermined && Number.isNaN(r.wells[2].ct));
  assert.strictEqual(r.wells[0].ct, 18.1);
});

test("parses CFX style columns, semicolons with decimal commas, and a header-less list", () => {
  const cfx = "Well\tFluor\tTarget\tContent\tSample\tCq\nA01\tSYBR\tACTB\tUnkn\tS1\t17.5\nA02\tSYBR\tACTB\tUnkn\tS1\t17.7";
  const a = C.parseCtTable(cfx);
  assert.deepStrictEqual(a.wells.map((w) => [w.sample, w.gene, w.ct]), [["S1", "ACTB", 17.5], ["S1", "ACTB", 17.7]]);
  const b = C.parseCtTable("Sample;Gene;Cp\nS1;G1;21,5\nS1;G1;21,7");
  assert.deepStrictEqual(b.wells.map((w) => w.ct), [21.5, 21.7]);
  const c = C.parseCtTable("S1\tG1\t20.5\nS1\tG1\t20.7");
  assert.strictEqual(c.wells.length, 2);
  assert.strictEqual(C.parseCtTable("").wells.length, 0);
  assert.ok(C.parseCtTable("hello world").warnings.length > 0);
});

test("flags SD above 0.3, Undetermined and Ct above 35, and suggests only a fixable outlier", () => {
  const wells = C.parseCtTable(table([
    ...cell("A", "G", [22.8, 22.9, 24.6]),                 // one clear outlier
    ...cell("B", "G", [22.0, 23.0, 24.0]),                 // noisy, no single well fixes it
    ...cell("C", "G", [36.2, 36.4, "Undetermined"]),       // high and undetermined
    ...cell("D", "G", [22.1, 22.15, 22.2]),                // fine
  ])).wells;
  const qc = C.qcGroups(wells);
  const by = Object.fromEntries(qc.map((g) => [g.sample, g.flags]));
  assert.deepStrictEqual(by.A, ["spread"]);
  assert.deepStrictEqual(by.B, ["spread"]);
  assert.deepStrictEqual(by.C, ["undetermined", "high"]);
  assert.deepStrictEqual(by.D, []);
  const sug = C.suggestExclusions(wells);
  assert.deepStrictEqual(sug.outlier, [2]);                // 24.6 only; group B is not auto-trimmed
  assert.deepStrictEqual(sug.undetermined, [8]);
  assert.deepStrictEqual(sug.high.sort(), [6, 7]);
  // Excluding the suggestions clears every flag except the untrimmable noisy group.
  const ex = new Set([...sug.outlier, ...sug.undetermined, ...sug.high]);
  const after = C.qcGroups(wells, ex);
  assert.deepStrictEqual(after.find((g) => g.sample === "A").flags, []);
  assert.deepStrictEqual(after.find((g) => g.sample === "C").flags, []);
  assert.deepStrictEqual(after.find((g) => g.sample === "B").flags, ["spread"]);
});

test("one reference gene reproduces the Livak 2^(-ddCt) worked example", () => {
  const wells = C.parseCtTable(table([
    ...cell("Ctrl", "T", [24, 24, 24]), ...cell("Ctrl", "R", [18, 18, 18]),
    ...cell("Trt", "T", [21, 21, 21]), ...cell("Trt", "R", [18, 18, 18]),
  ])).wells;
  const r = C.analyze(wells, { refs: ["R"], calibrator: "Ctrl" });
  const t = r.rows.find((x) => x.sample === "Trt");
  near(t.dCt, 3); near(t.ddCt, -3); near(t.fold, 8);
  const c = r.rows.find((x) => x.sample === "Ctrl");
  near(c.fold, 1); near(c.foldLow, 1); near(c.foldHigh, 1);
  assert.deepStrictEqual(r.targets, ["T"]);
});

test("several reference genes are combined by geometric mean of quantities", () => {
  assert.ok(Math.abs(C.geoMean([2, 8]) - 4) < 1e-12);
  const wells = C.parseCtTable(table([
    ...cell("Ctrl", "T", [24]), ...cell("Ctrl", "R1", [18]), ...cell("Ctrl", "R2", [20]),
    ...cell("Trt", "T", [22]), ...cell("Trt", "R1", [19]), ...cell("Trt", "R2", [21]),
  ])).wells;
  const r = C.analyze(wells, { refs: ["R1", "R2"], calibrator: "Ctrl" });
  const t = r.rows.find((x) => x.sample === "Trt");
  // Reference quantities: geomean(2^-18, 2^-20) = 2^-19, so the effective reference Ct is 19 (and 20).
  near(r.rows.find((x) => x.sample === "Ctrl").refCt, 19);
  near(t.refCt, 20);
  near(t.dCt, 2); near(t.ddCt, -3); near(t.fold, 8);
  // Cross-check against the geometric mean written out in quantities.
  const q = (ct) => Math.pow(2, -ct);
  const nf = (a, b) => Math.sqrt(q(a) * q(b));
  near((q(22) / nf(19, 21)) / (q(24) / nf(18, 20)), 8, 1e-9);
});

test("efficiency correction follows Pfaffl and reduces to 2^(-ddCt) at E = 2", () => {
  const wells = C.parseCtTable(table([
    ...cell("Ctrl", "T", [24]), ...cell("Ctrl", "R", [18]),
    ...cell("Trt", "T", [21]), ...cell("Trt", "R", [18]),
  ])).wells;
  const plain = C.analyze(wells, { refs: ["R"], calibrator: "Ctrl", efficiency: { T: 2, R: 2 } });
  near(plain.rows[1].fold, 8);
  // Pfaffl: ratio = E_target^(dCt_target) / E_ref^(dCt_ref) = 1.9^3 / 2^0
  const pf = C.analyze(wells, { refs: ["R"], calibrator: "Ctrl", efficiency: { T: 1.9, R: 2 } });
  near(pf.rows.find((x) => x.sample === "Trt").fold, Math.pow(1.9, 3), 1e-9);
  // An efficiency outside (1, 3] is ignored rather than trusted.
  const bad = C.analyze(wells, { refs: ["R"], calibrator: "Ctrl", efficiency: { T: 0.5 } });
  near(bad.rows[1].fold, 8);
});

test("the error range uses the treated sample's own spread and excluded wells drop out", () => {
  const wells = C.parseCtTable(table([
    ...cell("Ctrl", "T", [24, 24, 24]), ...cell("Ctrl", "R", [18, 18, 18]),
    ...cell("Trt", "T", [21, 21.4, 20.6]), ...cell("Trt", "R", [18, 18, 18]),
  ])).wells;
  const r = C.analyze(wells, { refs: ["R"], calibrator: "Ctrl" });
  const t = r.rows.find((x) => x.sample === "Trt");
  near(t.foldLow, Math.pow(2, -(t.ddCt + 0.4)), 1e-9);
  near(t.foldHigh, Math.pow(2, -(t.ddCt - 0.4)), 1e-9);
  const ex = C.analyze(wells, { refs: ["R"], calibrator: "Ctrl", excluded: new Set([7, 8]) });
  near(ex.rows.find((x) => x.sample === "Trt").ctMean, 21);
  near(ex.rows.find((x) => x.sample === "Trt").foldLow, ex.rows.find((x) => x.sample === "Trt").fold);
});

test("a sample without a usable reference or calibrator is reported, never NaN", () => {
  const wells = C.parseCtTable(table([
    ...cell("Ctrl", "T", [24]), ...cell("Ctrl", "R", [18]),
    ...cell("Trt", "T", [21]), ...cell("Trt", "R", ["Undetermined"]),
  ])).wells;
  const r = C.analyze(wells, { refs: ["R"], calibrator: "Ctrl" });
  assert.strictEqual(r.rows.length, 1);
  assert.ok(r.skipped.some((s) => s.startsWith("Trt")));
  const noCal = C.analyze(wells, { refs: ["R"], calibrator: "Nope" });
  assert.ok(noCal.rows.every((x) => Number.isNaN(x.fold)) && noCal.skipped.length > 0);
  assert.ok(C.analyze(wells, { refs: [], calibrator: "Ctrl" }).skipped.length > 0);
});

test("the bundled example parses, flags its two bad wells and exports CSV", () => {
  const p = C.parseCtTable(C.EXAMPLE);
  assert.strictEqual(p.wells.length, 36);
  const sug = C.suggestExclusions(p.wells);
  assert.strictEqual(sug.undetermined.length, 1);
  assert.strictEqual(sug.outlier.length, 1);
  const r = C.analyze(p.wells, { refs: ["GAPDH", "ACTB"], calibrator: "Control", excluded: new Set([...sug.undetermined, ...sug.outlier]) });
  const csv = C.toCSV(r, {});
  const lines = csv.trim().split("\n");
  assert.strictEqual(lines.length, 1 + r.rows.length);
  assert.ok(lines[0].startsWith("Sample,Gene,n"));
  assert.ok(!/NaN|Infinity/.test(csv));
});
