/* The hand-overs into the Stat Test analyzer: replicate grouping from sample names and the payloads each sender builds. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
require("../js/lib/pipe-units.js");
require("../js/lib/pipe-payloads.js");
const P = globalThis.XK.pipeData;

test("a trailing number marks a replicate; names without one stay whole", () => {
  const cases = { "Ctrl_1": "Ctrl", "Ctrl 2": "Ctrl", "Ctrl-3": "Ctrl", "Ctrl4": "Ctrl", "Ctrl rep 5": "Ctrl", "Ctrl_Rep2": "Ctrl", "KO1": "KO",
    "Treated 10 uM": "Treated 10 uM", "WT": "WT", "A1": "A" };
  for (const [name, want] of Object.entries(cases)) assert.strictEqual(P.groupNameOf(name), want, name);
});

test("groupReplicates pools by name and refuses data that cannot be tested", () => {
  const g = P.groupReplicates([["C_1", 1], ["C_2", 2], ["T_1", 3], ["T_2", 4], ["T_3", 5]].map(([name, value]) => ({ name, value })));
  assert.deepStrictEqual(g.groups.map((x) => [x.name, x.values]), [["C", [1, 2]], ["T", [3, 4, 5]]]);
  assert.strictEqual(g.pooled, true);
  assert.strictEqual(P.groupReplicates([{ name: "a", value: 1 }, { name: "b", value: 2 }]), null, "no replicates");
  assert.strictEqual(P.groupReplicates([{ name: "S1", value: 1 }, { name: "S2", value: 2 }]), null, "everything pooled into one group");
  assert.strictEqual(P.groupReplicates([{ name: "C_1", value: NaN }, { name: "C_2", value: 2 }, { name: "T_1", value: 3 }]), null, "NaN dropped, no group left with two values");
});

test("gate statistics become one dataset per gate and value, using tube names as replicates", () => {
  const rows = [];
  for (const [sample, parent, median] of [["Ctrl_1", 40, 900], ["Ctrl_2", 42, 950], ["Treated_1", 55, 1500], ["Treated_2", 58, 1450]]) {
    rows.push({ sample, gate: "All events", pctParent: 100, median, mean: median, ok: true });
    rows.push({ sample, gate: "CD3+", pctParent: parent, median, mean: median * 1.1, ok: true });
  }
  const p = P.fromGateGroups(rows, { channel: "B530-A" });
  assert.strictEqual(p.kind, "group-values");
  assert.deepStrictEqual(p.datasets.map((d) => d.label), ["CD3+ \u2013 % of parent", "CD3+ \u2013 Median B530-A", "CD3+ \u2013 Mean B530-A"]);
  assert.deepStrictEqual(p.datasets[0].groups.map((g) => g.values), [[40, 42], [55, 58]]);
  assert.strictEqual(p.datasets[0].unit, "%");
  assert.ok(!P.fromGateGroups(rows, {}).datasets.some((d) => /Median/.test(d.label)), "MFI needs a channel");
  assert.strictEqual(P.fromGateGroups(rows.filter((r) => r.sample === "Ctrl_1"), {}), null);
});

test("qPCR is sent as delta Ct per sample, never as the calibrator-relative fold change", () => {
  const rows = [["Ctrl_1", 5.1, 1.0], ["Ctrl_2", 4.9, 1.1], ["Drug_1", 3.0, 4.1], ["Drug_2", 3.2, 3.6]].map(([sample, dCt, fold]) => ({ sample, gene: "IL6", dCt, fold }));
  const p = P.fromQpcrGroups(rows);
  assert.strictEqual(p.datasets.length, 1);
  assert.deepStrictEqual(p.datasets[0].groups.map((g) => [g.name, g.values]), [["Ctrl", [5.1, 4.9]], ["Drug", [3.0, 3.2]]]);
  assert.strictEqual(p.datasets[0].unit, "cycles");
  assert.ok(/calibrator/.test(p.note) && /\u0394Ct/.test(p.datasets[0].label));
  assert.strictEqual(P.fromQpcrGroups([{ sample: "A", gene: "G", dCt: 1 }, { sample: "B", gene: "G", dCt: 2 }]), null);
});

test("replicate wells that share a name become one group, with concentrations when there are any", () => {
  const wells = [["Ctrl", 0.11, 3.1], ["Ctrl", 0.12, 3.3], ["Drug", 0.31, 8.0], ["Drug", 0.29, 7.6], ["Drug", 0.3, 7.8]].map(([label, signal, conc]) => ({ label, signal, conc }));
  const p = P.fromWellGroups(wells, "\u00b5g/mL");
  assert.deepStrictEqual(p.datasets.map((d) => d.label), ["Blank-subtracted signal", "Concentration (\u00b5g/mL)"]);
  assert.deepStrictEqual(p.datasets[0].groups.map((g) => g.values.length), [2, 3]);
  assert.strictEqual(P.fromWellGroups(wells.filter((w) => w.label === "Ctrl"), ""), null);
});

test("groupsMatrix lays groups out as columns for the data table, and the summary states n and the unit", () => {
  const p = P.fromGroupDatasets([{ label: "x", yLabel: "y", unit: "%", groups: [{ name: "A", values: [1, 2, 3] }, { name: "B", values: [4, 5] }] }], { pooled: false });
  assert.deepStrictEqual(P.groupsMatrix(p.datasets[0]), [["A", "B"], ["1", "4"], ["2", "5"], ["3", ""]]);
  assert.strictEqual(P.summarize(p), "1 dataset, 2 groups, n = 5 (%)");
  assert.strictEqual(P.fromGroupDatasets([{ groups: [{ name: "A", values: [1] }] }], {}), null);
});
