"use strict";
// Marker enrichment scores, hierarchical row order, cluster merging and lasso selection.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const root = {};
for (const f of ["fcs-cluster", "fcs-explorer"]) new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/" + f + ".js"), "utf8"))(root);
const E = root.XK.fcsExplorer, CL = root.XK.fcsCluster;

// Three populations over 3 markers; markers: A high in pop 0, B high in pop 1, C low in pop 2.
function toy() {
  let a = 11; const u = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296 - 0.5; };
  const n = 300, d = 3, m = new Float32Array(n * d), cluster = new Int32Array(n);
  const mu = [[5, 1, 3], [1, 5, 3], [1, 5, 0.5]];
  for (let i = 0; i < n; i++) { const c = i % 3; cluster[i] = c; for (let j = 0; j < d; j++) m[i * d + j] = mu[c][j] + u() * 0.4; }
  return { mat: { m, n, d }, cluster };
}

test("quantile interpolates linearly", () => {
  assert.strictEqual(E.quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.strictEqual(E.quantile([1, 2, 3, 4], 0.25), 1.75);
  assert.ok(isNaN(E.quantile([], 0.5)));
});

test("MEM follows |dMedian| + IQRref/IQRpop - 1 with the sign of the median difference", () => {
  // One marker, population values 4..6 (median 5, IQR 1) against reference 0..2 (median 1, IQR 1).
  const pop = [4, 4.5, 5, 5.5, 6], ref = [0, 0.5, 1, 1.5, 2];
  const m = new Float32Array([...pop, ...ref]), cluster = Int32Array.from([0, 0, 0, 0, 0, 1, 1, 1, 1, 1]);
  const r = E.memScores({ m, n: 10, d: 1 }, cluster, 2, { ref: "others", iqrFloor: 0.01 });
  assert.ok(Math.abs(r.raw[0][0] - 4) < 1e-9, "|5-1| + 1/1 - 1 = 4, got " + r.raw[0][0]);
  assert.ok(Math.abs(r.raw[1][0] + 4) < 1e-9, "the reference population scores the mirror image, negative");
  assert.ok(Math.abs(r.score[0][0] - 10) < 1e-9 && Math.abs(r.score[1][0] + 10) < 1e-9, "largest magnitude is rescaled to 10");
  // A narrower population than its reference scores higher through the IQR ratio.
  const m2 = new Float32Array([5, 5.1, 4.9, 5, 5.05, 0, 1, 2, 3, 4]);
  const r2 = E.memScores({ m: m2, n: 10, d: 1 }, Int32Array.from([0, 0, 0, 0, 0, 1, 1, 1, 1, 1]), 2, { ref: "others", iqrFloor: 0.01 });
  assert.ok(r2.raw[0][0] > 3 + 1);
});

test("MEM labels name the enriched and depleted markers of each population", () => {
  const { mat, cluster } = toy(), names = ["CD8", "CD45RA", "CCR7"];
  const s = E.memScores(mat, cluster, 3, { ref: "others" });
  assert.ok(s.score[0][0] > 0 && s.score[0][1] < 0, "pop 0: CD8 enriched, CD45RA depleted");
  assert.ok(s.score[2][2] < 0, "pop 2: CCR7 depleted");
  const l0 = E.memLabel(s.score[0], names, { min: 1 }), l2 = E.memLabel(s.score[2], names, { min: 1 });
  assert.match(l0, /CD8\+\d+/);
  assert.match(l2, /CCR7-\d+/);
  assert.match(E.memLabel([7.2, 4.6, -3.9], ["CD8", "CD45RA", "CCR7"], { min: 2 }), /^CD8\+7 CD45RA\+5 CCR7-4$/);
  assert.strictEqual(E.memLabel([0.4, -0.2], ["a", "b"], { min: 1 }), "");
});

test("hierarchical order keeps close rows adjacent and is deterministic", () => {
  const rows = [[0, 0], [10, 10], [0.2, 0.1], [10.1, 9.8], [5, 5]];
  const o = E.hierOrder(rows), o2 = E.hierOrder(rows);
  assert.deepStrictEqual(o, o2);
  assert.deepStrictEqual(o.slice().sort(), [0, 1, 2, 3, 4]);
  const at = (i) => o.indexOf(i);
  assert.strictEqual(Math.abs(at(0) - at(2)), 1);
  assert.strictEqual(Math.abs(at(1) - at(3)), 1);
});

test("heat scales: consensus uses one range, per-parameter one range per marker", () => {
  const med = [[0, 10], [5, 20], [10, 30]];
  const c = E.heatScale(med, "consensus"), p = E.heatScale(med, "param");
  assert.strictEqual(c[0][0], 0); assert.strictEqual(c[2][1], 1); assert.ok(Math.abs(c[1][0] - 5 / 30) < 1e-9);
  assert.deepStrictEqual(p.map((r) => r[0]), [0, 0.5, 1]); assert.deepStrictEqual(p.map((r) => r[1]), [0, 0.5, 1]);
});

test("merge (Boolean OR) relabels, recomputes summary and phenotype, keeps names", () => {
  const { mat, cluster } = toy(), k = 3;
  const r = { mat, cluster, kUsed: k, sampleOf: new Int32Array(mat.n), info: { tubes: ["s1"], short: ["CD8", "CD45RA", "CCR7"] }, cnames: ["T cells", "", "B"], thr: CL.markerThresholds(mat) };
  r.summary = CL.summarize(mat, cluster, k, r.sampleOf, 1); r.pheno = CL.phenotypeLabels(r.summary.medians, r.thr, r.info.short);
  const before = Array.from(cluster).filter((c) => c === 0 || c === 2).length;
  E.applyMerge(r, [2, 0], CL);
  assert.strictEqual(r.kUsed, 2);
  assert.strictEqual(r.summary.counts[0], before);
  assert.strictEqual(r.summary.counts[1], 100);
  assert.strictEqual(r.cnames[0], "T cells + B");
  assert.strictEqual(r.pheno.length, 2);
  assert.throws(() => E.applyMerge(r, [1], CL), /at least two/);
  const m = E.remapMerge(Int32Array.from([0, 1, 2, 3, 2]), 4, [1, 3]);
  assert.deepStrictEqual(Array.from(m.cluster), [0, 1, 2, 1, 2]); assert.strictEqual(m.k, 3);
});

test("lasso picks clusters with at least half their events inside", () => {
  const emb = new Float32Array([0, 0, 1, 1, 0.5, 0.5, 9, 9, 10, 10, 9.5, 9.5, 0.2, 0.2, 9.8, 9.8]);
  const cluster = Int32Array.from([0, 0, 0, 1, 1, 1, 0, 1]);
  assert.deepStrictEqual(E.lassoClusters(emb, cluster, 2, [[-1, -1], [2, -1], [2, 2], [-1, 2]], 0.5), [0]);
  assert.deepStrictEqual(E.lassoClusters(emb, cluster, 2, [[-1, -1], [11, -1], [11, 11], [-1, 11]], 0.5), [0, 1]);
  assert.deepStrictEqual(E.lassoClusters(emb, cluster, 2, [[20, 20], [21, 20], [21, 21]], 0.5), []);
});
