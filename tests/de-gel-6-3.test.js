/* 6.3.0: DE heatmap/MA helpers, gel lane-profile background models, and the tours/manuals of DE, gel, bar plot and plate reader. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
globalThis.XK = globalThis.XK || {};
require("../js/lib/de-viz.js");
require("../js/lib/gel-norm.js");
require("../js/lib/guided-tour.js");
require("../js/lib/tour-content.js");
const V = XK.deViz, G = XK.gelNorm, GT = XK.guidedTour, TC = XK.tourContent;
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const near = (a, b, t) => assert.ok(Math.abs(a - b) <= (t || 1e-9), a + " vs " + b);

test("zscoreRows uses the n-1 SD and turns a flat row into zeros", () => {
  const z = V.zscoreRows([[1, 2, 3], [5, 5, 5]]);
  near(z[0][0], -1); near(z[0][1], 0); near(z[0][2], 1);   // mean 2, SD 1
  assert.deepStrictEqual(z[1], [0, 0, 0]);
});

test("hclust keeps close rows together and is deterministic", () => {
  const rows = [[0, 0], [10, 10], [0.2, 0.1], [10.1, 9.8]];
  const a = V.hclust(rows).order, b = V.hclust(rows).order;
  assert.deepStrictEqual(a, b);
  assert.deepStrictEqual(a.slice().sort(), [0, 1, 2, 3]);
  const pos = (i) => a.indexOf(i);
  assert.strictEqual(Math.abs(pos(0) - pos(2)), 1);
  assert.strictEqual(Math.abs(pos(1) - pos(3)), 1);
  assert.deepStrictEqual(V.hclust([]).order, []);
  assert.deepStrictEqual(V.hclust([[1]]).order, [0]);
  // Average linkage height of the first merge is the plain Euclidean distance.
  near(V.hclust(rows).merges[0][2], Math.hypot(0.2, 0.1), 1e-12);
});

test("maPoints gives M = log2FC and A = mean of the two group means; topGenes puts significant genes first", () => {
  const res = [{ gene: "A", a: [3, 3], b: [7, 7], fdr: 0.5, st: "NS" }, { gene: "B", a: [1, 1], b: [3, 3], fdr: 0.001, st: "Up" }];
  const lin = V.maPoints(res, true);
  near(lin[0].M, Math.log2(8) - Math.log2(4)); near(lin[0].A, (Math.log2(8) + Math.log2(4)) / 2);
  const logd = V.maPoints(res, false);
  near(logd[1].M, 2); near(logd[1].A, 2);
  assert.strictEqual(V.topGenes(res, 1)[0].gene, "B");
  assert.strictEqual(V.topGenes(res, 5).length, 2);
});

// Flat background of 100 under a box band of height 900 over pixels 20..29 (10 px).
const flat = Array.from({ length: 60 }, (_, i) => (i >= 20 && i <= 29 ? 1000 : 100));
test("local and rolling background recover the flat background; none keeps the raw sum", () => {
  const none = G.integrateBand(flat, 20, 29, "none");
  assert.strictEqual(none.raw, 10000); assert.strictEqual(none.net, 10000);
  const loc = G.integrateBand(flat, 20, 29, "local");
  near(loc.background, 1000, 1e-6); near(loc.net, 9000, 1e-6);
  const roll = G.integrateBand(flat, 20, 29, "rolling", { window: 31 });
  near(roll.background, 1000, 1e-6); near(roll.net, 9000, 1e-6);
});

test("a sloping background is followed by the rolling baseline and the baseline never exceeds the profile", () => {
  const prof = G.SAMPLE_PROFILE, base = G.rollingBaseline(prof, 41);
  base.forEach((b, i) => assert.ok(b <= prof[i] + 1e-9));
  const r = G.integrateBand(prof, 28, 48, "rolling");
  assert.ok(r.net > 0 && r.net < r.raw && r.background > 0);
  assert.ok(G.integrateBand(prof, 50, 40, "rolling").error);
});

test("parseProfile reads one value per line and position/value pairs", () => {
  assert.deepStrictEqual(G.parseProfile("1\n2\n\n3"), [1, 2, 3]);
  assert.deepStrictEqual(G.parseProfile("0,5\n1,6\n2\t7"), [5, 6, 7]);
});

test("the four tools register tours with the requested step counts and manual cards", () => {
  const want = { "de-analysis": 5, "gel-densitometry": 5, barplot: 4, "plate-reader-analyzer": 5 };
  for (const id in want) {
    const c = GT.get(id);
    assert.ok(c, id);
    assert.strictEqual(c.steps.length, want[id], id);
    assert.ok(c.manual.length >= 4, id);
    c.steps.forEach((s) => assert.ok(s.target && s.title && s.text, id));
  }
});

test("DE cards cite Benjamini-Hochberg and Love et al.; gel cards cite densitometry linearity", () => {
  const de = TC.DE_METHODS.map((c) => c.html).join("\n");
  assert.ok(de.includes("10.1111/j.2517-6161.1995.tb02031.x") && de.includes("10.1186/s13059-014-0550-8"));
  assert.ok(/<svg/.test(de));
  const gel = TC.GEL_METHODS.map((c) => c.html).join("\n");
  assert.ok(/Beer/.test(gel) && /Gassmann/.test(gel));
});

test("the lib is registered in the build and the shell, tools use it, and no commercial names appear", () => {
  for (const f of ["scripts/build-pages.mjs", "js/app.js"]) assert.match(read(f), /deviz: "js\/lib\/de-viz\.js"/);
  assert.match(read("js/tools/de-analysis.js"), /"deviz"/);
  assert.match(read("js/tools/plate-reader-analyzer.js"), /sendTo\("barplot"/);
  assert.match(read("js/tools/gel-densitometry.js"), /Send Normalized Ratios to Stat Test/);
  const j = (...p) => p.join("");
  const re = new RegExp([j("graph", "pad"), j("pri", "sm"), j("sp", "ss"), j("image", "j"), j("flow", "jo"), j("logi", "cle"), j("mat", "lab")].join("|"), "i");
  ["js/lib/de-viz.js", "js/lib/gel-norm.js", "js/lib/tour-content.js", "js/tools/de-analysis.js", "js/tools/gel-densitometry.js", "js/tools/barplot.js", "js/tools/plate-reader-analyzer.js", "tests/de-gel-6-3.test.js"].forEach((f) => {
    const hit = read(f).match(re);
    assert.ok(!hit, f + " mentions " + (hit && hit[0]));
  });
});
