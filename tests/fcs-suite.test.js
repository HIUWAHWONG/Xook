/* FCS suite: dye matching, FCS <-> panel hand-over, applying a panel matrix, MFI / Stain Index from gates, wiring and trademark scan. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const root = {};
for (const f of ["fcs-parser", "fcs-gate", "flowpanel", "fcs-suite"]) new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/" + f + ".js"), "utf8"))(root);
const S = root.XK.fcsSuite, FP = root.XK.flowPanel, G = root.XK.fcsGate;
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= (eps || 1e-9), a + " vs " + b);
const ch = (name, stain, extra) => Object.assign({ name, stain: stain || "", label: name }, extra || {});

test("matchDye reads the stain name first, then the detector name, and splits off the antigen", () => {
  assert.deepStrictEqual(S.matchDye(ch("FL1-A", "CD4 FITC")), { dye: "FITC", antigen: "CD4" });
  assert.strictEqual(S.matchDye(ch("PE-Cy7-A", "")).dye, "PE-Cy7");
  assert.strictEqual(S.matchDye(ch("B2-A", "CD8 Alexa Fluor 488")).dye, "AF488");
  assert.strictEqual(S.matchDye(ch("APC-Cy7-A", "CD45")).dye, "APC-Cy7");
  assert.strictEqual(S.matchDye(ch("PE-A", "CD19")).dye, "PE");
  assert.strictEqual(S.matchDye(ch("FSC-A", "")), null);
  assert.strictEqual(S.matchDye(ch("Time", "")), null);
  assert.strictEqual(S.matchDye(ch("PE-Cy7-A", "")).antigen, "");
});

const ds = () => ({ channels: [ch("FSC-A", "", { isScatter: true }), ch("FITC-A", "CD4"), ch("PE-A", "CD8"), ch("APC-A", "CD3"), ch("Time", "", { isTime: true }), ch("FL9-A", "weird")] });
const spill = () => ({ names: ["FITC-A", "PE-A", "APC-A"], matrix: [[1, 0.12, 0], [0.01, 1, 0.003], [0, 0, 1]] });

test("panelFromFcs recognises channels and imports $SPILLOVER cells as percent overrides", () => {
  const p = S.panelFromFcs(ds(), spill());
  assert.deepStrictEqual(p.channels.map((c) => [c.dye, c.antigen, c.fcs]), [["FITC", "CD4", "FITC-A"], ["PE", "CD8", "PE-A"], ["APC", "CD3", "APC-A"]]);
  assert.deepStrictEqual(p.unmatched, ["FL9-A"]);
  assert.strictEqual(p.overrides["FITC>PE"], 12);
  assert.strictEqual(p.overrides["PE>FITC"], 1);
  assert.strictEqual(p.overrides["PE>APC"], 0.3);
  assert.strictEqual(p.nValues, 6);
  assert.deepStrictEqual(Object.keys(FP.sanitiseOverrides(p.overrides)).length, 6, "every imported key is accepted by the panel tool");
  const none = S.panelFromFcs(ds(), null);
  assert.deepStrictEqual(none.overrides, {});
});

test("an imported panel round-trips: the panel matrix shows the file values on exactly the imported cells", () => {
  const p = S.panelFromFcs(ds(), spill());
  const cs = p.channels.map((c) => ({ dye: c.dye, antigen: c.antigen, abundance: c.abundance }));
  const M = FP.spilloverMatrix(cs, { overrides: p.overrides });
  near(M[0][1], 12); near(M[1][0], 1);
  assert.strictEqual(FP.countCustom(cs, { overrides: p.overrides }), 6);
});

test("applyPlan: default mode applies only typed or imported cells and keeps the rest of the file matrix", () => {
  const channels = [{ dye: "FITC", antigen: "CD4" }, { dye: "PE", antigen: "CD8" }, { dye: "APC", antigen: "" }];
  const plan = S.applyPlan({ channels, overrides: { "FITC>PE": 20 }, mapping: ["FITC-A", "PE-A", "APC-A"], base: spill() });
  assert.ok(!plan.error);
  assert.strictEqual(plan.nCells, 1); assert.strictEqual(plan.nEstimate, 0);
  near(plan.matrix[0][1], 0.2);
  near(plan.matrix[1][0], 0.01, 1e-12);       // file value untouched
  near(plan.matrix[1][2], 0.003, 1e-12);
  assert.deepStrictEqual(plan.labels["FITC-A"], { label: "FITC \u00b7 CD4", stain: "CD4" });
  assert.deepStrictEqual(plan.labels["APC-A"], { label: "APC", stain: "APC" });
  assert.deepStrictEqual(plan.names, ["FITC-A", "PE-A", "APC-A"]);
});

test("applyPlan: 'all' also applies model estimates and says so; nothing typed gives a clear warning", () => {
  const channels = [{ dye: "FITC" }, { dye: "PE" }];
  const all = S.applyPlan({ channels, overrides: {}, mapping: ["B1", "B2"], base: null, mode: "all" });
  assert.strictEqual(all.nCells, 2); assert.strictEqual(all.nEstimate, 2);
  assert.ok(all.warnings.some((w) => /model estimate/.test(w)));
  const M = FP.spilloverMatrix(channels, {});
  near(all.matrix[0][1], M[0][1] / 100);
  near(all.matrix[0][0], 1);
  const none = S.applyPlan({ channels, overrides: {}, mapping: ["B1", "B2"], base: null });
  assert.strictEqual(none.nCells, 0); assert.ok(none.warnings[0]);
});

test("applyPlan refuses fewer than two mapped channels and a detector mapped twice; new detectors extend the base matrix", () => {
  const channels = [{ dye: "FITC" }, { dye: "PE" }, { dye: "APC" }];
  assert.ok(S.applyPlan({ channels, overrides: {}, mapping: ["A", "", ""] }).error);
  assert.ok(S.applyPlan({ channels, overrides: {}, mapping: ["A", "A", ""] }).error);
  const plan = S.applyPlan({ channels, overrides: { "FITC>PE": 5, "PE>NEW": 1 }, mapping: ["FITC-A", "PE-A", "NEW-A"], base: { names: ["FITC-A", "PE-A"], matrix: [[1, 0], [0, 1]] } });
  assert.deepStrictEqual(plan.names, ["FITC-A", "PE-A", "NEW-A"]);
  assert.strictEqual(plan.matrix.length, 3); assert.ok(plan.matrix.every((r) => r.length === 3));
  near(plan.matrix[2][2], 1);
});

test("an applied matrix compensates through the normal path and recovers the true signal", () => {
  const P = root.XK.fcs;
  const plan = S.applyPlan({ channels: [{ dye: "FITC" }, { dye: "PE" }], overrides: { "FITC>PE": 10 }, mapping: ["A", "B"], base: null });
  const raw = [new Float32Array([100, 0]), new Float32Array([10, 50])];   // event 1: 100 FITC spilling 10% into PE
  const r = P.compensate(raw, [{ name: "A" }, { name: "B" }], { names: plan.names, matrix: plan.matrix });
  assert.ok(r.applied);
  near(r.columns[1][0], 0, 1e-4);
  near(r.columns[0][0], 100, 1e-4);
});

test("populationStats: median / rSD / Stain Index / S-N / fold change, and blanks for thin populations", () => {
  const n = 400, col = new Float32Array(2 * n), pos = new Uint8Array(2 * n), neg = new Uint8Array(2 * n);
  for (let i = 0; i < n; i++) { col[i] = 100 + (i % 21) - 10; neg[i] = 1; col[n + i] = 1000 + (i % 21) - 10; pos[n + i] = 1; }
  const s = S.populationStats(col, pos, neg, "median");
  near(s.mfiPos, 1000, 1); near(s.mfiNeg, 100, 1);
  assert.ok(s.rsdNeg > 0);
  near(s.si, (s.mfiPos - s.mfiNeg) / (2 * s.rsdNeg), 1e-9);
  near(s.snr, 2 * s.si, 1e-9);
  near(s.fold, 10, 0.1);
  const g = S.populationStats(col, pos, neg, "gmean");
  assert.ok(Math.abs(g.mfiPos - 1000) < 5);
  const thin = new Uint8Array(2 * n); thin[n] = 1;
  assert.ok(Number.isNaN(S.populationStats(col, thin, neg, "median").si));
});

test("wiring: fcs-viewer needs the suite libs, both tools expose the hand-overs, and the copy carries no third-party product names", () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
  const viewer = read("js/tools/fcs-viewer.js");
  assert.ok(/needs: \[[^\]]*"flowpanel"[^\]]*"fcssuite"/.test(viewer));
  assert.ok(/fcsSuite\.mountPanel\(/.test(viewer) && /fcsSuite\.mountMfi\(/.test(viewer) && !/fcs-modebar/.test(viewer), "one stage bar, no second row of modes");
  assert.ok(viewer.includes('consumePipe("fcs-viewer"'));
  assert.ok(read("js/tools/flow-panel.js").includes("Open in Full Workbench"));
  assert.ok(read("js/tools/flow-cytometry-mfi.js").includes("Open in Full Workbench"));
  assert.ok(read("scripts/build-pages.mjs").includes('fcssuite: "js/lib/fcs-suite.js"'));
  // Names are assembled from fragments so this test file does not contain them literally.
  const bad = [["Flow", "Jo"], ["Graph", "Pad"], ["Fl", "owJo"], ["Fcs", "Express"], ["Kalu", "za"], ["Cyto", "bank"], ["Omi", "ps"]].map((a) => a.join(""));
  for (const f of ["js/lib/fcs-suite.js", "js/tools/fcs-viewer.js", "js/tools/flow-panel.js", "js/tools/flow-cytometry-mfi.js"]) {
    const t = read(f).toLowerCase();
    bad.forEach((b) => assert.ok(!t.includes(b.toLowerCase()), f + " mentions " + b));
  }
});

test("shotNoiseSpread is sqrt of the spillover fraction and keeps the diagonal empty", () => {
  const M = FP.spilloverMatrix(FP.EXAMPLE, {});
  const S2 = FP.shotNoiseSpread(M);
  assert.strictEqual(S2[0][0], null);
  near(S2[0][1], Math.sqrt(M[0][1] / 100), 1e-12);
  near(FP.shotNoiseSpread([[null, 25], [4, null]])[0][1], 0.5, 1e-12);
  near(FP.shotNoiseSpread([[null, 25], [4, null]])[1][0], 0.2, 1e-12);
});

test("miflowcyt lists file facts, settings and bracketed author items", () => {
  const f = {}; new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/fcs-figure.js"), "utf8"))(f);
  const r = f.XK.fcsFigure.miflowcyt({ software: "Xook (xook.uk)", samples: [{ name: "a.fcs", events: 1000, version: "FCS3.1", cytometer: "", date: "" }],
    channels: [{ label: "CD4 FITC", stain: "CD4", kind: "asinh", cof: 150 }, { label: "FSC-A", stain: "", kind: "linear", cof: 150 }],
    comp: { applied: true, source: "file matrix", size: 3 }, unmix: null, gates: [{ name: "Cells", kind: "polygon", depth: 0, pctParent: 80 }, { name: "CD4+", kind: "rect", depth: 1, pctParent: 40 }],
    cluster: { lines: ["Leiden."] } });
  assert.ok(/asinh\(x \/ cofactor\): CD4 FITC 150/.test(r.text));
  assert.ok(/\n  - CD4\+ \(rect, 40\.0% of parent\)/.test(r.text) || /- CD4\+ \(rect/.test(r.text));
  assert.ok(/\[not recorded in the file\]/.test(r.text));
  assert.ok(/doi:10\.1002\/cyto\.a\.20623/.test(r.text));
  assert.ok(r.items.some((i) => i.origin === "author"));
});
