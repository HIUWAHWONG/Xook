"use strict";
// Condition comparison: BH correction, per-replicate tests, volcano rows, neighbourhood shifts and the self k-NN job.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const root = {};
for (const f of ["stats", "biostats", "fcs-cluster", "fcs-virtual", "fcs-compare"]) new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/" + f + ".js"), "utf8"))(root);
const C = root.XK.fcsCompare, V = root.XK.fcsVirtual, CL = root.XK.fcsCluster, BIO = root.XK.biostats;
const near = (a, b, e) => assert.ok(Math.abs(a - b) <= (e || 1e-9), a + " vs " + b);

test("Benjamini-Hochberg matches the textbook step-up and ignores NaN", () => {
  const q = C.bh([0.01, 0.04, 0.03, 0.005]);
  [0.02, 0.04, 0.04, 0.02].forEach((v, i) => near(q[i], v));
  const w = C.bh([0.01, NaN, 0.04]);
  near(w[0], 0.02); assert.ok(isNaN(w[1])); near(w[2], 0.04);
  assert.deepStrictEqual(C.bh([]), []);
});

test("twoSample needs two values per group and agrees with the engine", () => {
  assert.ok(isNaN(C.twoSample([1], [2, 3], "welch", BIO)));
  const a = [1, 2, 3, 4], b = [3, 4, 5, 6];
  near(C.twoSample(a, b, "welch", BIO), BIO.ttest(a, b, "welch").p);
  near(C.twoSample(a, b, "mw", BIO), BIO.mannWhitney(a, b).p);
  // Known value: two-sided Welch t test of [1,2,3,4] vs [3,4,5,6], t = -2.1909, df = 6, p = 0.0711 (SciPy ttest_ind equal_var=False).
  near(C.twoSample(a, b, "welch", BIO), 0.0711, 5e-4);
});

// Six samples (3 control, 3 treated); cluster 0 is 20% of treated and 5% of control, cluster 1 is the rest.
function synth() {
  const nS = 6, per = 200, n = nS * per, d = 2, m = new Float32Array(n * d), cluster = new Int32Array(n), sampleOf = new Int32Array(n);
  let a = 3; const u = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296 - 0.5; };
  for (let s = 0; s < nS; s++) {
    const treated = s >= 3, cut = Math.round(per * (treated ? 0.2 : 0.05)) + (s % 3);
    for (let e = 0; e < per; e++) {
      const i = s * per + e, c = e < cut ? 0 : 1; cluster[i] = c; sampleOf[i] = s;
      m[i * d] = (c === 0 ? 4 : 1) + (treated && c === 0 ? 1.5 : 0) + u() * 0.3; m[i * d + 1] = 2 + u() * 0.3;
    }
  }
  return { mat: { m, n, d }, cluster, sampleOf, nS, labels: ["Control", "Control", "Control", "Treated", "Treated", "Treated"] };
}

test("volcano: abundance fold change, state shift and the correct direction", () => {
  const S = synth(), ps = C.perSample(S.mat, S.cluster, S.sampleOf, 2, S.nS, 10);
  near(ps.pct[3][0] + ps.pct[3][1], 100, 1e-9);
  const v = C.volcano(ps, S.labels, "Treated", "Control", 2, 2, "welch", BIO);
  const da0 = v.DA[0];
  assert.ok(da0.log2fc > 1.5 && da0.log2fc < 2.6, "about log2(20/5) = 2, got " + da0.log2fc);
  assert.ok(da0.p < 0.01 && da0.fdr >= da0.p);
  assert.ok(v.DA[1].log2fc < 0, "the other cluster shrinks");
  const ds = v.DS.find((r) => r.cluster === 0 && r.marker === 0);
  near(ds.log2fc, 1.5 / Math.LN2, 0.35);       // treated cells carry +1.5 asinh units of marker 0
  assert.ok(ds.fdr < 0.05);
  const flat = v.DS.find((r) => r.cluster === 1 && r.marker === 1);
  assert.ok(Math.abs(flat.log2fc) < 0.3 && !(flat.fdr < 0.05));
  const swapped = C.volcano(ps, S.labels, "Control", "Treated", 2, 2, "welch", BIO);
  near(swapped.DA[0].log2fc, -da0.log2fc, 1e-9);
  const one = C.volcano(ps, ["Control", "Treated", "Treated", "Treated", "Treated", "Treated"], "Control", "Treated", 2, 2, "welch", BIO);
  assert.ok(isNaN(one.DA[0].p), "one sample in a group gives no test");
});

test("self k-NN job equals exhaustive search and skips the point itself", () => {
  let a = 9; const u = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const n = 220, d = 4, m = new Float32Array(n * d); for (let i = 0; i < m.length; i++) m[i] = u() * 5;
  const k = 7, res = CL.runSync(V.knnJob({ m, n, d }, k));
  for (const i of [0, 17, 101, 219]) {
    const dist = []; for (let r = 0; r < n; r++) if (r !== i) { let s = 0; for (let j = 0; j < d; j++) { const t = m[r * d + j] - m[i * d + j]; s += t * t; } dist.push([s, r]); }
    dist.sort((p, q) => p[0] - q[0]);
    assert.deepStrictEqual(Array.from(res.knnIdx.subarray(i * k, i * k + k)), dist.slice(0, k).map((x) => x[1]));
  }
});

test("neighbourhood shift marks cells whose neighbours come from one group", () => {
  const S = synth(), n = S.mat.n, k = 30, nbr = new Int32Array(n * k);
  // Cells of cluster 0 take neighbours from cluster-0 cells (mostly treated samples, by construction); others from cluster 1.
  const c0 = [], c1 = []; for (let i = 0; i < n; i++) (S.cluster[i] === 0 ? c0 : c1).push(i);
  for (let i = 0; i < n; i++) { const pool = S.cluster[i] === 0 ? c0 : c1; for (let q = 0; q < k; q++) nbr[i * k + q] = pool[(i * 7 + q * 13) % pool.length]; }
  const nb = C.neighbourhood(nbr, n, k, S.sampleOf, S.nS, [1, 1, 1, 0, 0, 0], BIO);   // A = treated (cls 0), B = control
  let m0 = 0, m1 = 0;
  for (let i = 0; i < n; i++) { if (S.cluster[i] === 0) m0 += nb.log2fc[i] / c0.length; else m1 += nb.log2fc[i] / c1.length; }
  assert.ok(m0 > 1, "cluster 0 neighbourhoods lean to the treated group, mean log2FC " + m0);
  assert.ok(m1 < 0 && m0 - m1 > 1.2, "cluster 1 neighbourhoods lean to control, mean log2FC " + m1);
  assert.ok(nb.fdr.every((v) => isNaN(v) || (v >= 0 && v <= 1)));
  const none = C.neighbourhood(nbr, n, k, S.sampleOf, S.nS, [1, -1, -1, 0, -1, -1], BIO);
  assert.ok(isNaN(none.p[0]), "no test with one sample per group");
});

test("groupValues pools events per group and gives each sample's median", () => {
  const S = synth(), g = C.groupValues(S.mat, S.cluster, S.sampleOf, S.labels, 0, 0);
  assert.deepStrictEqual(g.groups, ["Control", "Treated"]);
  assert.ok(g.events[1].length > g.events[0].length);
  assert.strictEqual(g.sampleMed.length, 6);
  assert.ok(g.sampleMed[4] > g.sampleMed[1] + 1);
  const b = C.boxStats([1, 2, 3, 4, 5]); assert.strictEqual(b.med, 3); assert.strictEqual(b.q1, 2); assert.strictEqual(b.q3, 4);
});
