"use strict";
// 96-Well Assay & IC50 Suite: serial preparation volumes, blank/vehicle normalisation, the dose table and the fit it feeds.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
globalThis.XK = {};
require("../js/lib/plate-map.js");
require("../js/lib/plate-analysis.js");
require("../js/lib/stats.js");
const A = require("../js/lib/assay-suite.js");
const P = XK.plateMap, S = XK.stats;
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || "") + ": " + a + " vs " + b);

function plateOf(list) { return P.assign(P.emptyPlate(96), list); }

test("a constant-fold series is prepared by serial transfer, working backwards from the last tube", () => {
  // three points, 10-fold, one well each of 100 uL
  const plate = plateOf([["A1", 100], ["A2", 10], ["A3", 1]].map(([w, c]) => ({ well: w, label: "X", kind: "sample", conc: c, unit: "\u00b5M", volUl: 100 })));
  const s = A.series(plate)[0];
  assert.strictEqual(s.constant, true); close(s.fold, 10, 1e-9, "fold");
  const plan = A.prepPlan(s, { stock: 1000, buffer: 0.1 });
  assert.strictEqual(plan.mode, "serial");
  const [t0, t1, t2] = plan.tubes;
  close(t2.needUl, 110, 1e-9, "last tube holds 100 uL x 1.1");
  close(t2.transferUl, 11, 1e-9, "and receives need/fold from tube 2");
  close(t2.diluentUl, 99, 1e-9);
  close(t1.needUl, 110 + 11, 1e-9, "tube 2 holds its wells plus the transfer");
  close(t1.transferUl, 12.1, 1e-9);
  close(t0.needUl, 110 + 12.1, 1e-9);
  close(t0.stockUl, (110 + 12.1) * 100 / 1000, 1e-9, "top tube from the stock");
  // amount conservation: what tube i gives equals what tube i+1 receives, at the right concentration
  close(t1.transferUl * 100, t1.needUl * 10, 1e-9, "C1V1 for the first transfer");
  close(t2.transferUl * 10, t2.needUl * 1, 1e-9, "C1V1 for the second transfer");
});

test("an irregular series falls back to direct dilution from the stock, and a top dose above the stock is refused", () => {
  const plate = plateOf([["A1", 50], ["A2", 20], ["A3", 1]].map(([w, c]) => ({ well: w, label: "Y", kind: "sample", conc: c, unit: "\u00b5M", volUl: 100 })));
  const s = A.series(plate)[0];
  assert.strictEqual(s.constant, false);
  const plan = A.prepPlan(s, { stock: 20 });
  assert.strictEqual(plan.mode, "direct");
  assert.ok(plan.warnings.some((w) => /above the stock/.test(w)));
  assert.ok(plan.warnings.some((w) => /not a constant fold/.test(w)));
});

test("normalisation follows the stated definitions, with and without the kill control", () => {
  const list = [];
  for (const w of ["A1", "A2"]) list.push({ well: w, label: "Blank", kind: "blank", volUl: 100 });
  for (const w of ["B1", "B2", "B3"]) list.push({ well: w, label: "Vehicle", kind: "negative", volUl: 100 });
  for (const w of ["C1", "C2"]) list.push({ well: w, label: "Kill", kind: "positive", volUl: 100 });
  list.push({ well: "D1", label: "Cmpd", kind: "sample", conc: 1, unit: "\u00b5M", volUl: 100 });
  const plate = plateOf(list);
  const values = Array.from({ length: 8 }, () => Array(12).fill(0));
  values[0][0] = 0.1; values[0][1] = 0.1;               // blank 0.1
  values[1][0] = 1.1; values[1][1] = 1.1; values[1][2] = 1.1; // vehicle 1.0 blanked
  values[2][0] = 0.3; values[2][1] = 0.3;               // kill 0.2 blanked
  values[3][0] = 0.6;                                   // sample 0.5 blanked
  const m = { format: 96, values };
  const n = A.normalize(m, plate, {});
  close(n.blank, 0.1, 1e-12); close(n.vehicle.mean, 1.0, 1e-12);
  close(n.curves[0].points[0].mean, 50, 1e-9, "(0.6 - 0.1) / (1.1 - 0.1) x 100");
  const k = A.normalize(m, plate, { useKill: true });
  close(k.curves[0].points[0].mean, (0.5 - 0.2) / (1.0 - 0.2) * 100, 1e-9, "(0.5 - 0.2) / (1.0 - 0.2) x 100");
  close(k.z, 1, 1e-12, "no spread in either control gives Z' = 1");
  const noVeh = A.normalize(m, plateOf(list.filter((x) => x.kind !== "negative")), {});
  assert.match(noVeh.error, /Negative control/);
  assert.match(A.normalize({ format: 384, values }, plate, {}).error, /96-well plate but/);
});

test("Z' uses the vehicle and kill spread as published", () => {
  const list = [];
  ["A1", "A2", "A3", "A4"].forEach((w) => list.push({ well: w, label: "V", kind: "negative", volUl: 100 }));
  ["B1", "B2", "B3", "B4"].forEach((w) => list.push({ well: w, label: "K", kind: "positive", volUl: 100 }));
  list.push({ well: "C1", label: "S", kind: "sample", conc: 1, unit: "nM", volUl: 100 });
  const values = Array.from({ length: 8 }, () => Array(12).fill(0));
  const v = [1.0, 1.1, 0.9, 1.0], k = [0.1, 0.12, 0.08, 0.1];
  v.forEach((x, i) => { values[0][i] = x; }); k.forEach((x, i) => { values[1][i] = x; });
  const n = A.normalize({ format: 96, values }, plateOf(list), {});
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length, sd = (a) => Math.sqrt(a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1));
  close(n.z, 1 - 3 * (sd(v) + sd(k)) / Math.abs(mean(v) - mean(k)), 1e-12);
});

// The example plate, normalised and fitted, against scipy.optimize.curve_fit on the same table (scipy 1.18.1):
//   y = bottom + (top - bottom) / (1 + (mid / x)^hill), p0 = [min, max, median x, 1]
test("the example assay fits to the same IC50, Hill slope and r2 as scipy.optimize.curve_fit", () => {
  const plate = A.examplePlate();
  const norm = A.normalize(XK.plateAnalysis.parseMatrix(A.exampleMatrixText(plate)), plate, {});
  assert.ok(!norm.error, norm.error);
  assert.strictEqual(norm.wellsMissing, 0);
  const grid = A.doseGrid(norm);
  assert.strictEqual(grid.unit, "\u00b5M"); assert.strictEqual(grid.doses, 8);
  const rows = grid.text.split("\n").slice(1).map((l) => l.split("\t").map((c) => (c === "" ? NaN : Number(c))));
  const fitCol = (c) => { const pts = rows.filter((r) => !isNaN(r[c])); return S.fit4PL(pts.map((r) => r[0]), pts.map((r) => r[c])); };
  const a = fitCol(1), b = fitCol(2);
  close(a.mid, 1.4252723993361691, 2e-3, "A IC50"); close(a.hill, 1.1070921493722743, 2e-3, "A Hill"); close(a.r2, 0.9871736752603051, 1e-4, "A r2");
  close(b.mid, 9.340699902589249, 2e-2, "B IC50"); close(Math.abs(b.hill), 1.3656009441337214, 2e-3, "B Hill"); close(b.r2, 0.9864665104298147, 1e-4, "B r2");
});

test("the hand-over payload reaches the dose-response tool as a ready table", () => {
  const sandbox = { XK: globalThis.XK }; 
  require("../js/lib/pipe-payloads.js");
  const plate = A.examplePlate();
  const norm = A.normalize(XK.plateAnalysis.parseMatrix(A.exampleMatrixText(plate)), plate, { useKill: true });
  const payload = A.toPipe(norm, null, { useKill: true });
  assert.strictEqual(payload.kind, "assay-grid");
  const fill = XK.pipeData.doseresponseFill(payload);
  assert.strictEqual(fill.data, payload.text);
  assert.match(fill.yLabel, /kill control = 0%/);
  assert.strictEqual(fill.xLabel, "Dose (\u00b5M)");
  assert.match(XK.pipeData.summarize(payload), /2 compounds, 8 doses/);
  void sandbox;
});

test("the suite is wired: tool, libs, members, seo, reciprocal links and no emoji", () => {
  const sandbox = {}; sandbox.globalThis = sandbox; sandbox.window = sandbox;
  new Function("globalThis", "window", read("js/tools-manifest.js"))(sandbox, sandbox);
  const X = sandbox.XK, t = X.toolManifest.find((x) => x.id === "assay-plate-workbench");
  assert.ok(t);
  for (const n of t.needs) { assert.ok(X.libs[n], n); assert.ok(fs.existsSync(path.join(root, X.libs[n])), X.libs[n]); }
  const src = read("js/tools/assay-plate-workbench.js");
  assert.ok(src.includes('panel: "assay-layout"') && src.includes('panel: "assay-normalize"') && src.includes('tool: "doseresponse"'));
  const seo = JSON.parse(read("seo/tools.json"));
  for (const r of seo["assay-plate-workbench"].related) assert.ok(seo[r].related.includes("assay-plate-workbench"), r + " links back");
  assert.match(read("llms.txt"), /96-Well Assay & IC50 Suite/);
  assert.match(read("sitemap.xml"), /assay-plate-workbench-calculator/);
  for (const f of ["js/lib/assay-suite.js", "js/lib/panel-assay.js", "js/tools/assay-plate-workbench.js"]) assert.ok(!/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(read(f)), f);
});
