"use strict";
// Virtual concatenation, seeded downsampling, k-NN projection and session persistence of tags.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const root = {};
for (const f of ["fcs-gate", "fcs-cluster", "fcs-virtual"]) new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/" + f + ".js"), "utf8"))(root);
const V = root.XK.fcsVirtual, G = root.XK.fcsGate, CL = root.XK.fcsCluster;

test("stratifiedSample is seeded, capped, ascending and keeps small samples whole", () => {
  const a = V.stratifiedSample([1000, 30], 100, 42), b = V.stratifiedSample([1000, 30], 100, 42), c = V.stratifiedSample([1000, 30], 100, 43);
  assert.strictEqual(a[0].length, 100); assert.strictEqual(a[1].length, 30);
  assert.deepStrictEqual(Array.from(a[0]), Array.from(b[0]));
  assert.notDeepStrictEqual(Array.from(a[0]), Array.from(c[0]));
  assert.strictEqual(new Set(a[0]).size, 100);
  for (let i = 1; i < 100; i++) assert.ok(a[0][i] > a[0][i - 1]);
  // Adding a sample does not change another sample's draw.
  const d = V.stratifiedSample([1000], 100, 42);
  assert.deepStrictEqual(Array.from(d[0]), Array.from(a[0]));
  // Explicit index pools are honoured.
  const pool = [5, 9, 11, 40, 41, 77]; const e = V.stratifiedSample([pool], 3, 1)[0];
  assert.strictEqual(e.length, 3); e.forEach((x) => assert.ok(pool.includes(x)));
});

test("virtualView references columns without copying", () => {
  const mk = (n, base) => ({ count: n, channels: [{ name: "A" }], columns: [Float32Array.from({ length: n }, (_, i) => base + i)] });
  const m = [{ name: "s1", ds: mk(3, 0) }, { name: "s2", ds: mk(2, 100) }];
  const v = V.virtualView(m), get = v.column("A");
  assert.strictEqual(v.count, 5);
  assert.deepStrictEqual([0, 1, 2, 3, 4].map(get), [0, 1, 2, 100, 101]);
  assert.strictEqual(m[0].ds.columns[0].buffer, m[0].ds.columns[0].buffer);
  assert.deepStrictEqual(v.locate(3), { s: 1, e: 0 });
  assert.deepStrictEqual(V.tagKeys([{ tags: { Group: "a" } }, { tags: { Donor: "d", Group: "b" } }]), ["Group", "Donor"]);
});

test("k-d tree projection agrees with exhaustive search and carries coordinates", () => {
  const R = V.prng(5), d = 6, n = 400, nq = 150;
  const ref = { m: new Float32Array(n * d), n, d }, cluster = new Int32Array(n), emb = new Float32Array(2 * n);
  for (let i = 0; i < n; i++) { const c = i % 3; cluster[i] = c; for (let j = 0; j < d; j++) ref.m[i * d + j] = c * 4 + (R.u() - 0.5); emb[2 * i] = c * 10; emb[2 * i + 1] = -c; }
  const q = { m: new Float32Array(nq * d), n: nq, d };
  for (let i = 0; i < nq; i++) { const c = i % 3; for (let j = 0; j < d; j++) q.m[i * d + j] = c * 4 + (R.u() - 0.5) * 1.5; }
  const res = CL.runSync(V.projectJob(ref, cluster, emb, q, { k: 5 })), brute = V.projectBrute(ref, cluster, emb, q, 5);
  assert.deepStrictEqual(Array.from(res.cluster), Array.from(brute));
  for (let i = 0; i < nq; i++) { assert.strictEqual(res.cluster[i], i % 3); assert.ok(Math.abs(res.embedding[2 * i] - (i % 3) * 10) < 1e-3); }
});

test("session keeps tags and virtual settings and rejects malformed ones", () => {
  const text = G.sessionToJSON({ samples: [{ name: "a", role: "sample", group: "Control", tags: { Timepoint: "24h", "bad key!": "x", Donor: 5 }, vc: true }], virtual: { on: true, cap: 5000, seed: 7 } });
  const se = G.sessionParse(text);
  assert.deepStrictEqual(se.samples[0].tags, { Timepoint: "24h" });
  assert.strictEqual(se.samples[0].vc, true);
  assert.deepStrictEqual(se.virtual, { on: true, cap: 5000, seed: 7 });
  const bad = G.sessionParse(G.sessionToJSON({ samples: [], virtual: { on: 1, cap: -5, seed: "x" } }));
  assert.deepStrictEqual(bad.virtual, { on: true, cap: 50, seed: 42 });
  assert.strictEqual(G.sessionParse(G.sessionToJSON({})).virtual, null);
});
