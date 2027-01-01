"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const S = require("../js/lib/fcs-stages.js");
const ctx = { globalThis: null }; ctx.globalThis = ctx;
require("vm").createContext(ctx);
for (const f of ["js/lib/fcs-gate.js", "js/lib/stats.js", "js/lib/biostats.js"]) require("vm").runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx);
const bio = ctx.XK.biostats, G = ctx.XK.fcsGate;
const strip = (n) => n.replace(/[\s_-]*\d+$/, "");

test("conditions: a typed condition wins, replicate names are grouped, and lone names are never guessed", () => {
  const of = (...n) => S.conditions(n.map((x) => (typeof x === "string" ? { name: x, group: "" } : x)), strip);
  assert.deepStrictEqual(of("Ctrl_1", "Ctrl_2", "Treated_1"), ["Ctrl", "Ctrl", "Treated"]);
  assert.deepStrictEqual(of("Donor A", "Donor B"), ["", ""]);
  assert.deepStrictEqual(of({ name: "Ctrl_1", group: "Vehicle" }, "Ctrl_2"), ["Vehicle", "Ctrl"]);
});

test("gateOrder lists parents first, marks branches, keeps orphans and puts Boolean gates last", () => {
  const g = (id, parent, type) => ({ id, parent: parent || null, type: type || "rect" });
  const o = S.gateOrder([g("x", null, "bool"), g("a"), g("c", "a"), g("b", "a"), g("d", "c"), g("lost", "gone")]);
  assert.deepStrictEqual(o.map((q) => [q.gate.id, q.depth, q.chained]), [["a", 0, true], ["c", 1, true], ["d", 2, true], ["b", 1, false], ["lost", 0, false], ["x", 0, false]]);
});

test("compare: Welch t for two conditions, Welch ANOVA for three, no test without replicates", () => {
  const rows = (o) => Object.entries(o).flatMap(([cond, v]) => v.map((value, i) => ({ name: cond + i, cond, value })));
  const two = S.compare(rows({ A: [30.6, 28.8, 32.1], B: [19.8, 16.4, 22.1] }), bio);
  const w = bio.ttest([30.6, 28.8, 32.1], [19.8, 16.4, 22.1], "welch");
  assert.strictEqual(two.test.p, w.p);
  assert.ok(Math.abs(two.groups[0].mean - 30.5) < 1e-9 && Math.abs(two.groups[0].sd - 1.6523) < 1e-3);
  assert.match(S.compare(rows({ A: [1, 2, 3], B: [4, 5, 7], C: [9, 8, 9.5] }), bio).test.name, /ANOVA/i);
  assert.strictEqual(S.compare(rows({ A: [1, 2], B: [3] }), bio).test, null);
  assert.match(S.compare(rows({ A: [1, 2] }), bio).why, /two conditions/);
  // Controls carry no condition and missing values are not numbers: both stay out.
  assert.deepStrictEqual(S.compare([{ name: "u", cond: "", value: 99 }, { name: "a", cond: "A", value: NaN }, { name: "b", cond: "A", value: 2 }], bio).groups[0].values, [2]);
});

test("niceTicks covers the maximum with a few round steps", () => {
  assert.deepStrictEqual(S.niceTicks(32.1), [0, 10, 20, 30, 40]);
  for (const m of [0.03, 1, 7, 99.9, 100, 12345]) { const t = S.niceTicks(m); assert.ok(t[t.length - 1] >= m && t.length <= 7, m + ": " + t); }
  assert.deepStrictEqual(S.niceTicks(NaN), [0, 1]);
});

test("the study demo is labelled as simulated and carries two conditions with three replicates", () => {
  const t = G.demoDatasets().study.tubes, n = {};
  t.forEach((q) => { assert.match(q.name, /\(simulated\)/); if (q.role === "sample") n[q.group] = (n[q.group] || 0) + 1; });
  assert.deepStrictEqual(n, { Control: 3, Treated: 3 });
});

test("the workbench is laid out in an optional Panel stage and four numbered stages and the stage library is registered as a lazy library", () => {
  assert.deepStrictEqual(S.STAGES.map((s) => s[1]), ["Panel", "Set up", "Gate", "Results", "Figure"]);
  const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8"), src = read("js/tools/fcs-viewer.js");
  assert.match(src, /"fcsstages"/); assert.match(src, /XK\.fcsStages\.mount/);
  for (const f of ["js/app.js", "scripts/build-pages.mjs", "js/tools-manifest.js"]) assert.match(read(f), /js\/lib\/fcs-stages\.js/, f);
  for (const k of ["cycle", "prolif", "clusters", "bool", "overlay", "qc"]) assert.match(read("js/lib/fcs-stages.js"), new RegExp('"' + k + '"\\]'), k + " stays reachable from Go deeper");
});
