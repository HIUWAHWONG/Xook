/* Multiple-testing correction (js/lib/biostats.js adjustP / pairwiseWelch / dunn), checked against
 * statsmodels 0.15.0 multipletests and SciPy 1.18.1 ttest_ind(equal_var=False). The expected numbers
 * were generated outside Xook in a Python venv and are typed here. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
require("../js/lib/stats.js");
require("../js/lib/biostats.js");
const B = globalThis.XK.biostats;
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-12), what + ": " + a + " vs " + b);

const PS = [0.01, 0.04, 0.03, 0.005, 0.2, 0.0001, 0.5, 0.049];
const REF = {
  bonferroni: [0.08, 0.32, 0.24, 0.04, 1.0, 0.0008, 1.0, 0.392],
  holm: [0.06, 0.16, 0.15, 0.035, 0.4, 0.0008, 0.5, 0.16],
  bh: [0.02666666666666667, 0.064, 0.06, 0.02, 0.2285714285714286, 0.0008, 0.5, 0.06533333333333334],
};
test("adjustP matches statsmodels multipletests", () => {
  for (const m of Object.keys(REF)) B.adjustP(PS, m).forEach((v, i) => close(v, REF[m][i], 1e-12, m + "[" + i + "]"));
  assert.deepStrictEqual(B.adjustP(PS, "none"), PS);
});

const G = [[100, 94, 108, 97, 103, 99], [168, 181, 175, 190, 172, 186], [118, 109, 126, 103, 121, 112], [130, 141, 125, 150, 133, 128]];
const WREF = {
  raw: [4.792575388843359e-08, 0.006105473124598476, 6.270487138206855e-05, 1.2916146765870004e-07, 6.832694746882729e-06, 0.003402566148473644],
  bonf: [2.875545233306015e-07, 0.03663283874759085, 0.0003762292282924113, 7.749688059522003e-07, 4.099616848129637e-05, 0.020415396890841864],
  holm: [2.875545233306015e-07, 0.006805132296947288, 0.00018811461414620565, 6.458073382935003e-07, 2.7330778987530915e-05, 0.006805132296947288],
  bh: [2.8755452333060156e-07, 0.006105473124598476, 9.405730707310284e-05, 3.8748440297610013e-07, 1.3665389493765457e-05, 0.004083079378168372],
};
test("pairwise Welch t tests carry raw, Bonferroni, Holm and BH columns (SciPy + statsmodels)", () => {
  const { pairs } = B.pairwiseWelch(G, "bh");
  assert.strictEqual(pairs.length, 6);
  pairs.forEach((p, n) => {
    close(p.p, WREF.raw[n], 1e-6, "raw"); close(p.pBonferroni, WREF.bonf[n], 1e-6, "bonf");
    close(p.pHolm, WREF.holm[n], 1e-6, "holm"); close(p.pBH, WREF.bh[n], 1e-6, "bh"); close(p.padj, WREF.bh[n], 1e-6, "chosen");
  });
});
test("Dunn exposes all corrections and honours bh; analyze routes pairt", () => {
  const d = B.dunn(G, "bh");
  d.pairs.forEach((p) => { assert.ok(p.pBonferroni >= p.pHolm - 1e-15 && p.pHolm >= p.pBH - 1e-15); close(p.padj, p.pBH, 1e-12, "padj=bh"); });
  const r = B.analyze({ groups: G.map((v, i) => ({ name: "g" + i, values: v })), post: "pairt", dunnAdjust: "bonferroni" });
  assert.strictEqual(r.post, "pairt"); assert.strictEqual(r.pairs.length, 6);
  close(r.pairs[1].padj, WREF.bonf[1], 1e-6, "bonf via analyze");
  assert.ok(/Benjamini/.test(B.methodsText(Object.assign({}, B.analyze({ groups: G.map((v, i) => ({ name: "g" + i, values: v })), post: "pairt", dunnAdjust: "bh" })), {}, null)));
});

test("figure standards: 85 / 175 mm presets, published Okabe-Ito palette", () => {
  const src = fs.readFileSync(__dirname + "/../js/lib/figui.js", "utf8"), plot = fs.readFileSync(__dirname + "/../js/lib/plot.js", "utf8");
  assert.ok(/xook_single:[^\n]*width_mm: 85/.test(src) && /xook_full:[^\n]*width_mm: 175/.test(src));
  const okabe = ["E69F00", "56B4E9", "009E73", "F0E442", "0072B2", "D55E00", "CC79A7", "000000"];
  const m = plot.match(/okabe: \[([^\]]+)\]/)[1].match(/#[0-9A-F]{6}/g).map((x) => x.slice(1));
  assert.deepStrictEqual(m.slice().sort(), okabe.slice().sort());
});
