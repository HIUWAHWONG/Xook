"use strict";
// Batch Stats Table: pivot by gate and metric, condition grouping, mean/SD and median/IQR, exports.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = {};
new Function("globalThis", fs.readFileSync(path.join(__dirname, "../js/lib/fcs-stats-table.js"), "utf8"))(root);
const T = root.XK.fcsStatsTable;
const near = (a, b, e) => assert.ok(Math.abs(a - b) <= (e || 1e-9), a + " vs " + b);

const rows = [];
const add = (sample, gate, id, events, pp, pt, med) => rows.push({ sample, gate, id, events, pctParent: pp, pctTotal: pt, median: med, gmean: med * 0.9, rcv: 10 });
[["C1", 10, 40], ["C2", 14, 44], ["T1", 30, 70], ["T2", 34, 74]].forEach(([n, p, m]) => { add(n, "All events", undefined, 1000, 100, 100, m); add(n, "CD4", "g1", p * 10, p, p, m); });
const samples = [{ name: "C1", group: "Control" }, { name: "C2", group: "Control" }, { name: "T1", group: "Treated" }, { name: "T2", group: "Treated" }];

test("build pivots samples by gate and metric, ordered by condition", () => {
  const m = T.build(rows, samples, [{ id: "g1", name: "CD4" }], ["pctParent", "events"]);
  assert.strictEqual(m.columns.length, 4);
  assert.deepStrictEqual(m.groups.map((g) => g.name), ["Control", "Treated"]);
  assert.strictEqual(m.groups[0].samples[1].values[2], 14);
  assert.strictEqual(m.groups[1].samples[0].values[3], 300);
});
test("unknown metric keys are dropped and ungrouped samples get a label", () => {
  const m = T.build(rows, [{ name: "C1", group: "" }], [], ["bogus", "events"]);
  assert.strictEqual(m.columns.length, 1);
  assert.strictEqual(m.groups[0].name, "(no condition)");
});
test("group summary uses n-1 SD and interpolated quartiles", () => {
  const m = T.build(rows, samples, [{ id: "g1", name: "CD4" }], ["pctParent"]);
  const s = T.summarize(m);
  near(s[0].cells[1].mean, 12); near(s[0].cells[1].sd, Math.sqrt(8));
  near(s[1].cells[1].med, 32); near(s[1].cells[1].iqr, 2);
  assert.ok(isNaN(T.sd([5])));
  const q = T.medianIQR([1, 2, 3, 4]); near(q.med, 2.5); near(q.iqr, 1.5);
});
test("TSV, CSV and grouped CSV are rectangular and quote what needs quoting", () => {
  const m = T.build(rows, samples, [{ id: "g1", name: "CD4, naive" }], ["pctParent"]);
  const tsv = T.toTSV(m).trim().split("\n"), csv = T.toCSV(m).trim().split("\n");
  assert.strictEqual(tsv.length, 5); assert.strictEqual(tsv[0].split("\t").length, 4);
  assert.match(csv[0], /"CD4, naive \| % of Parent"/);
  const g = T.groupedCSV(m).trim().split("\n");
  assert.strictEqual(g.length, 1 + 2 * 4);
  assert.match(g[1], /^Control,Mean,2,/);
});
