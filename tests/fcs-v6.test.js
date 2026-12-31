/* Xook 6.0: cluster z-score heatmap, differential abundance, per-sample gate overrides, .xookflow archive, batch alignment. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const root = {};
for (const f of ["stats", "biostats", "fcs-parser", "fcs-gate", "fcs-fit", "fcs-cluster"]) new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/" + f + ".js"), "utf8"))(root);
const G = root.XK.fcsGate, CL = root.XK.fcsCluster, BIO = root.XK.biostats;
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= (eps || 1e-9), a + " vs " + b);

test("zscoreMatrix standardises markers across clusters, rows across markers, and leaves flat columns at 0", () => {
  const med = [[1, 5, 2], [3, 5, 4], [5, 5, 9]];
  const c = CL.zscoreMatrix(med, "col");
  [0, 2].forEach((j) => { const v = c.z.map((r) => r[j]); near(v.reduce((a, b) => a + b, 0), 0); near(Math.sqrt(v.reduce((a, b) => a + b * b, 0) / 2), 1); });
  assert.deepStrictEqual(c.z.map((r) => r[1]), [0, 0, 0]);
  near(c.z[0][0], -1); near(c.z[2][0], 1);
  const r = CL.zscoreMatrix(med, "row");
  r.z.forEach((row) => near(row.reduce((a, b) => a + b, 0), 0));
  assert.deepStrictEqual(CL.zscoreMatrix(med, "none").z, med);
  assert.ok(CL.zscoreMatrix([[NaN, 1], [2, 3]], "col").z.flat().every(isFinite));
});

test("heatmap colours: diverging is white at 0 and saturates at the limit; viridis spans purple to yellow", () => {
  assert.strictEqual(CL.divergingColour(0, 2), "rgb(247,247,247)");
  assert.strictEqual(CL.divergingColour(5, 2), CL.divergingColour(2, 2));
  assert.notStrictEqual(CL.divergingColour(-2, 2), CL.divergingColour(2, 2));
  assert.strictEqual(CL.viridisColour(0), "rgb(68,1,84)");
  assert.strictEqual(CL.viridisColour(1), "rgb(253,231,37)");
});

test("differentialAbundance: percentages, log2 fold change, tests and the small-n guard", () => {
  // 3 clusters, 4 control and 4 treated samples; cluster 0 is clearly higher after treatment.
  const freq = [[10, 50, 40], [12, 48, 40], [11, 49, 40], [9, 51, 40], [20, 40, 40], [24, 36, 40], [22, 38, 40], [26, 34, 40]];
  const groups = ["Control", "Control", "Control", "Control", "Treated", "Treated", "Treated", "Treated"];
  const res = CL.differentialAbundance(freq, groups, BIO, "Control");
  assert.deepStrictEqual(res.groups, ["Control", "Treated"]);
  const r0 = res.rows[0];
  near(r0.per[0].mean, 10.5); near(r0.per[1].mean, 23);
  near(r0.log2fc[0].log2fc, Math.log2((23 + 0.01) / (10.5 + 0.01)));
  // Fully separated 4 v 4: the exact two-sided Mann-Whitney P is 2/70.
  near(r0.rank.p, 2 / 70, 1e-6);
  near(r0.param.p, BIO.ttest([10, 12, 11, 9], [20, 24, 22, 26], "welch").p);
  near(res.rows[2].log2fc[0].log2fc, 0);
  assert.ok(res.rows[2].param.p > 0.99 || isNaN(res.rows[2].param.p));
  // Reference group can be switched: the fold change changes sign.
  const rev = CL.differentialAbundance(freq, groups, BIO, "Treated");
  near(rev.rows[0].log2fc[0].log2fc, -r0.log2fc[0].log2fc);
  // One sample per group: fold change is reported, no test is run.
  const one = CL.differentialAbundance([[10, 90], [20, 80]], ["A", "B"], BIO);
  assert.strictEqual(one.rows[0].param, null); assert.strictEqual(one.rows[0].rank, null); assert.ok(isFinite(one.rows[0].log2fc[0].log2fc));
  // Three groups use ANOVA and Kruskal-Wallis.
  const three = CL.differentialAbundance([[1, 9], [2, 8], [5, 5], [6, 4], [9, 1], [8, 2]], ["A", "A", "B", "B", "C", "C"], BIO);
  assert.match(three.rows[0].param.test, /ANOVA/); assert.match(three.rows[0].rank.test, /Kruskal/);
  const csv = CL.differentialCSV(res, ["C1", "C2", "C3"]);
  assert.match(csv.split("\n")[0], /log2FC Treated vs Control/);
  assert.strictEqual(csv.trim().split("\n").length, 4);
});

const rect = (id, x0, x1, y0, y1) => ({ id, name: id, type: "rect", parent: null, x: "FSC-A", y: "SSC-A", tx: { kind: "linear" }, ty: { kind: "linear" }, rect: { x0, x1, y0, y1 } });
test("per-sample gate overrides change only the named sample and survive validation", () => {
  const g = rect("g1", 0, 100, 0, 100); g.ovr = { t2: { rect: { x0: 10, x1: 60, y0: 0, y1: 100 } } };
  const h = rect("g2", 0, 50, 0, 50);
  const a = G.applyGateOverrides([g, h], "t1"), b = G.applyGateOverrides([g, h], "t2");
  assert.strictEqual(a[0].rect.x1, 100); assert.strictEqual(b[0].rect.x1, 60); assert.strictEqual(b[0].rect.x0, 10); assert.strictEqual(b[1], h);
  assert.strictEqual(G.applyGateOverrides([h], "t2")[0], h);
  // Events: the same data gives different counts with and without the override.
  const n = 100, cols = [Float32Array.from({ length: n }, (_, i) => i), Float32Array.from({ length: n }, () => 50)], ch = [{ name: "FSC-A" }, { name: "SSC-A" }];
  const c1 = G.gateMasks(a, cols, ch, n).get("g1").count, c2 = G.gateMasks(b, cols, ch, n).get("g1").count;
  assert.strictEqual(c1, 100); assert.strictEqual(c2, 51);
  // The geometry copy is deep.
  const geom = G.gateGeom(g); geom.rect.x0 = -5; assert.strictEqual(g.rect.x0, 0);
  assert.deepStrictEqual(G.overrideIds(g), ["t2"]); assert.deepStrictEqual(G.overrideIds(h), []);
  // A template or session carrying overrides validates; a wrong or non-finite geometry is refused.
  const tpl = JSON.stringify({ schema: "xook.fcs-gating/1", gates: [g] });
  assert.doesNotThrow(() => G.templateFromJSON(tpl.replace(/xook\.fcs-template\/1/, "xook.fcs-gating/1")));
  const bad = JSON.parse(JSON.stringify(g)); bad.ovr.t2 = { poly: [[0, 0], [1, 1], [2, 0]] };
  assert.throws(() => G.validateOverrides([bad]), /wrong geometry/);
  const bad2 = JSON.parse(JSON.stringify(g)); bad2.ovr.t2.rect.x0 = "x";
  assert.throws(() => G.validateOverrides([bad2]), /invalid geometry/);
  const bool = { id: "b", name: "b", type: "bool", op: "and", a: "g1", b: "g2", ovr: {} };
  assert.throws(() => G.validateOverrides([bool]), /invalid per-sample overrides/);
});

test(".xookflow round trip: typed arrays, NaN, events, overrides and sample labels survive gzip packing", async () => {
  const g = rect("g1", 0, 100, 0, 100); g.ovr = { "Sample B": { rect: { x0: 5, x1: 55, y0: 0, y1: 100 } } };
  const session = JSON.parse(G.sessionToJSON({ samples: [{ name: "Sample B", role: "sample", stain: null, group: "Treated", batch: "B2", ref: true }], gates: [g], axes: { kind: { "FSC-A": "linear" }, cof: {}, globalCof: 150 }, align: { enabled: true, method: "spline", nq: 51 } }));
  delete session.schema;
  const col = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i) * 1000);
  const obj = { session, events: [{ name: "Sample B", role: "sample", ds: { channels: [{ name: "FSC-A" }], columns: [col], count: 1000, spill: null } }],
    cluster: { settings: { method: "leiden" }, res: { cluster: Int32Array.from([0, 1, 2]), summary: { medians: [[NaN, 1.5, Infinity]] } } } };
  const bytes = await G.flowPack(obj);
  assert.strictEqual(bytes[0], 0x1f); assert.strictEqual(bytes[1], 0x8b);          // gzip magic
  const back = await G.flowUnpack(bytes);
  assert.ok(back.events[0].ds.columns[0] instanceof Float32Array);
  assert.deepStrictEqual(Array.from(back.events[0].ds.columns[0]), Array.from(col));
  assert.ok(back.cluster.res.cluster instanceof Int32Array); assert.deepStrictEqual(Array.from(back.cluster.res.cluster), [0, 1, 2]);
  assert.ok(Number.isNaN(back.cluster.res.summary.medians[0][0])); assert.strictEqual(back.cluster.res.summary.medians[0][2], Infinity);
  const s = back.session;
  assert.deepStrictEqual(s.samples[0], { name: "Sample B", role: "sample", stain: null, group: "Treated", batch: "B2", ref: true, tags: {}, vc: false });
  assert.deepStrictEqual(s.gates[0].ovr["Sample B"].rect, { x0: 5, x1: 55, y0: 0, y1: 100 });
  assert.deepStrictEqual(s.align, { enabled: true, method: "spline", nq: 51 });
  assert.ok(bytes.length < 1000 * 4 * 1.4 + 2000, "gzip keeps the archive near the raw size or below");
  // Plain (uncompressed) JSON is read too, and foreign or damaged files give readable errors.
  const plain = new TextEncoder().encode(JSON.stringify(Object.assign({ schema: G.FLOW_SCHEMA }, G.flowEncode(obj))));
  assert.strictEqual((await G.flowUnpack(plain)).events[0].name, "Sample B");
  await assert.rejects(G.flowUnpack(new TextEncoder().encode("not json")), /not a valid .xookflow/);
  await assert.rejects(G.flowUnpack(new TextEncoder().encode('{"schema":"other"}')), /Not an Xook .xookflow/);
  await assert.rejects(G.flowUnpack(Uint8Array.from([0x1f, 0x8b, 1, 2, 3, 4])), /damaged/);
  const badBytes = JSON.parse(JSON.stringify(Object.assign({ schema: G.FLOW_SCHEMA }, G.flowEncode(obj))));
  badBytes.events[0].ds.columns[0].b64 = badBytes.events[0].ds.columns[0].b64.slice(0, 10);
  await assert.rejects(G.flowUnpack(new TextEncoder().encode(JSON.stringify(badBytes))), /cut short|invalid|Invalid/i);
});

const lcg = (seed) => { let a = seed >>> 0; const u = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; return () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u()); };
test("quantile alignment: batches with an offset and a scale difference land on the common distribution", () => {
  const nrm = lcg(4), N = 20000;
  const b1 = Array.from({ length: N }, () => nrm() * 1.0 + 2.0), b2 = Array.from({ length: N }, () => nrm() * 1.4 + 3.0);
  for (const method of ["linear", "spline"]) {
    const m = CL.alignmentModel({ B1: b1, B2: b2 }, 101, method);
    const a1 = b1.map(m.batches.B1.map), a2 = b2.map(m.batches.B2.map);
    const q1 = CL.quantileSketch(a1, 11), q2 = CL.quantileSketch(a2, 11), g = CL.quantileSketch(m.goal, 11);
    // After alignment both batches share the quantiles of the goal distribution (mean of the two).
    for (let i = 1; i < 10; i++) { near(q1[i], q2[i], 0.05); }
    near(CL.quantileSketch(a1, 3)[1], (2 + 3) / 2, 0.06);
    // The map is monotone and a shift beyond the fitted range.
    let prev = -Infinity; for (let x = -3; x <= 9; x += 0.05) { const y = m.batches.B1.map(x); assert.ok(y >= prev - 1e-9, method + " monotone at " + x); prev = y; }
    const lo = m.batches.B1.q[0], hi = m.batches.B1.q[100];
    near(m.batches.B1.map(hi + 2) - m.batches.B1.map(hi), 2, 1e-9);
    near(m.batches.B1.map(lo - 2) - m.batches.B1.map(lo), -2, 1e-9);
  }
  // Identical batches are left unchanged.
  const same = CL.alignmentModel({ A: b1, B: b1.slice() }, 51, "linear");
  near(same.batches.A.map(2.3), 2.3, 1e-9);
  // A batch with no data is dropped from the model instead of failing.
  assert.deepStrictEqual(Object.keys(CL.alignmentModel({ A: b1, B: [] }, 51).batches), ["A"]);
  assert.strictEqual(CL.alignValues(Float32Array.from([1, 2, 3]), (x) => x + 1)[2], 4);
});

test("monotoneMap handles repeated knots and a single knot", () => {
  const f = CL.monotoneMap([0, 1, 1, 2], [0, 1, 1, 2], "linear");
  near(f(1.5), 1.5); near(f(-1), -1);
  const one = CL.monotoneMap([3], [5], "spline"); near(one(10), 12);
  const sp = CL.monotoneMap([0, 1, 2, 3], [0, 0.1, 5, 5.1], "spline");
  let prev = -Infinity; for (let x = 0; x <= 3; x += 0.01) { const y = sp(x); assert.ok(y >= prev - 1e-12); prev = y; }
});

test("6.0 wiring: version, changelog, manual cards and no forbidden words", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const log = fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8");
  assert.match(log, /## 6\.0\.0[\s\S]*\[FCS flow cytometry analyzer\]\(#\/fcs-viewer\)/);
  assert.strictEqual(pkg.version, log.match(/^## (\d+\.\d+\.\d+)/m)[1]);
  const tc = fs.readFileSync(path.join(ROOT, "js/lib/tour-content.js"), "utf8");
  ["heatmap", "override", "xookflow", "align"].forEach((id) => assert.ok(tc.includes('id: "' + id + '"'), id));
  assert.ok(tc.includes("10.1002/cyto.a.23904"));
  const src = fs.readFileSync(path.join(ROOT, "js/tools/fcs-viewer.js"), "utf8");
  ["Override for This Sample", "Revert to Global", "Save Session (.xookflow)", "Load Session (.xookflow)", "Batch Alignment"].forEach((t) => assert.ok(src.includes(t), t));
  assert.doesNotMatch(src, /innerHTML\s*\+=/);
});
