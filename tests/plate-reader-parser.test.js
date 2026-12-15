/* Plate reader parser: control-group normalization and the viability hand-over to dose-response. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = { location: { hash: "" } };
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/pipe-payloads.js"), "utf8"))(root);
const D = root.XK.pipeData;
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, a + " vs " + b);

const GROUPS = [
  { label: "Control", values: [1.0, 1.2, 1.1] },       // mean 1.1
  { label: "0.1", values: [0.99, 1.21, 1.1] },
  { label: "1", values: [0.55, 0.55, 0.55] },          // 50% of the control
  { label: "10", values: [0.11, 0.11, 0.11] },         // 10%
];

test("normalizeToControl: control mean is 100% and every replicate is scaled by it", () => {
  const n = D.normalizeToControl(GROUPS, "Control");
  close(n.controlMean, 1.1);
  const by = Object.fromEntries(n.groups.map((g) => [g.label, g]));
  close(by.Control.mean, 100);
  close(by["1"].mean, 50);
  close(by["10"].mean, 10);
  close(by["1"].sd, 0);
  // SD of the control replicates scales by 100 / mean: sd([1.0,1.2,1.1]) = 0.1
  close(by.Control.sd, (0.1 / 1.1) * 100);
  assert.strictEqual(by["1"].n, 3);
});

test("normalizeToControl refuses a missing control or a control at or below zero", () => {
  assert.strictEqual(D.normalizeToControl(GROUPS, "Vehicle"), null);
  assert.strictEqual(D.normalizeToControl([{ label: "Control", values: [-0.1, 0.1] }], "Control"), null);
});

test("fromViability keeps numeric doses only, leaves the control out, and needs three doses", () => {
  const p = D.fromViability(D.normalizeToControl(GROUPS, "Control"));
  assert.deepStrictEqual(p.rows.map((r) => r.dose), [0.1, 1, 10]);
  assert.strictEqual(p.control, "Control");
  const named = GROUPS.concat([{ label: "Lysate A", values: [0.3] }]);
  assert.strictEqual(D.fromViability(D.normalizeToControl(named, "Control")).rows.length, 3, "a text label is not a dose");
  assert.strictEqual(D.fromViability(D.normalizeToControl(GROUPS.slice(0, 3), "Control")), null, "two doses are too few for a curve");
});

test("doseresponseFill writes one row per replicate, sorted by dose, with a viability header", () => {
  const fill = D.doseresponseFill(D.fromViability(D.normalizeToControl(GROUPS, "Control")));
  const lines = fill.data.split("\n");
  assert.strictEqual(lines[0], "Dose\tViability (% of control)");
  assert.strictEqual(lines.length, 1 + 9);
  assert.deepStrictEqual(lines[4].split("\t")[0], "1");
  assert.strictEqual(fill.yLabel, "Viability (% of Control)");
  assert.strictEqual(D.doseresponseFill(null), null);
});

test("the CCK-8 demo in the tool normalizes to a sigmoid with IC50 near 0.5 µM", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "js/tools/plate-reader-parser.js"), "utf8");
  const raw = JSON.parse("[" + src.match(/DEMO_RAW = \[([\s\S]*?)\]\.join/)[1].replace(/,\s*$/, "") + "]").slice(0, 3);
  const cols = raw.map((r) => r.split("\t").map(Number));
  const blank = cols.reduce((a, r) => a + r[0], 0) / 3;
  const groups = ["Control", "0.01", "0.03", "0.1", "0.3", "1", "3", "10"].map((label, i) => ({ label, values: cols.map((r) => r[i + 1] - blank) }));
  const n = D.normalizeToControl(groups, "Control");
  const means = n.groups.map((g) => g.mean);
  for (let i = 1; i < means.length; i++) assert.ok(means[i] < means[i - 1], "viability falls with dose");
  assert.ok(means[5] > 30 && means[5] < 42, "about 36% at 1 µM");
  assert.ok(means[7] < 10, "near zero at 10 µM");
});
