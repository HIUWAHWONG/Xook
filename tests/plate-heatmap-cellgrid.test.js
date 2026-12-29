// Pure helpers of the plate heatmap and cell grid components, plus the exclusion path of the plate analysis.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const root = {};
for (const f of ["js/lib/plate-analysis.js", "js/components/plate-heatmap.js", "js/components/cell-grid.js"]) new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", f), "utf8"))(root);
const XK = root.XK;
const H = XK.plateHeatmap, C = XK.cellGrid, A = XK.plateAnalysis;
const test = require("node:test");
const t = (name, fn) => test(name, fn);

t("shade runs from light to deep blue", () => {
  assert.strictEqual(H.shade(0, 0, 1).css, "rgb(239,246,255)");
  assert.strictEqual(H.shade(1, 0, 1).css, "rgb(29,78,216)");
  assert.strictEqual(H.shade(null, 0, 1), null);
  assert.ok(H.shade(0.9, 0, 1).darkText === false && H.shade(0.1, 0, 1).darkText === true);
});
t("residual percent", () => { assert.strictEqual(H.residualPct(110, 100), 10); assert.strictEqual(H.residualPct(1, 0), null); });
t("hemocytometer summary and CV warning", () => {
  const s = C.summarize([50, 50, 50, 50], 2);
  assert.strictEqual(s.mean, 50); assert.strictEqual(s.perMl, 50 * 2 * 1e4); assert.strictEqual(s.cv, 0); assert.strictEqual(s.warn, false);
  const w = C.summarize([40, 60, undefined, 50], 1); // empty squares are ignored
  assert.strictEqual(w.n, 3); assert.ok(Math.abs(w.cv - 20) < 1e-9); assert.strictEqual(w.warn, true);
  assert.strictEqual(C.summarize([], 1).mean, null);
  assert.strictEqual(C.summarize([100, 100, 100, 118], 1).warn, false);
});
t("plate geometry, fill order and compact numbers", () => {
  assert.deepStrictEqual(C.plateGeometry(24), { rows: 4, cols: 6 });
  assert.strictEqual(C.plateGeometry(7), null);
  const o = C.fillOrder(24, true);
  assert.strictEqual(o.length, 24); assert.deepStrictEqual(o.slice(0, 4), [7, 8, 9, 10]); // interior first
  assert.strictEqual(C.compact(50000), "50k"); assert.strictEqual(C.compact(1200000), "1.2M"); assert.strictEqual(C.compact(250), "250");
});
t("excluding a standard well changes the fit and the readings are not touched", () => {
  const values = [[0.05, 0.05, 0.25, 0.25, 0.45, 0.45, 0.85, 0.40], [], [], [], [], [], [], []];
  const wells = {};
  [["A1", "blank", 0], ["A2", "blank", 0], ["A3", "standard", 100], ["A4", "standard", 100], ["A5", "standard", 200], ["A6", "standard", 200], ["A7", "standard", 400], ["A8", "standard", 400]]
    .forEach(([n, type, conc]) => { wells[n] = { type, conc, label: type }; });
  const before = JSON.stringify(values);
  const all = A.analyze(values, wells, { model: "linear" });
  const less = A.analyze(values, wells, { model: "linear", excluded: ["A8"] });
  assert.ok(less.fit.r2 > all.fit.r2, "R2 improves when the outlier well is excluded");
  assert.strictEqual(less.wells.A8, undefined);
  assert.ok(less.notes.some((x) => /excluded by you/.test(x)));
  assert.strictEqual(JSON.stringify(values), before);
  assert.ok(typeof all.wells.A3.residual === "number");
});
