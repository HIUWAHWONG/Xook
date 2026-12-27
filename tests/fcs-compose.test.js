/* Compose Figure geometry, the linear-time median and the new rSD column. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {};
for (const f of ["stats", "fcs-parser", "fcs-gate", "fcs-compose"]) new Function("globalThis", fs.readFileSync(path.join(__dirname, "../js/lib/" + f + ".js"), "utf8"))(root);
const C = root.XK.fcsCompose, G = root.XK.fcsGate;

test("layouts hold 2, 3 and 4 panels with identical plot areas", () => {
  for (const [key, n, cols, rows] of [["1x2", 2, 2, 1], ["1x3", 3, 3, 1], ["2x2", 4, 2, 2]]) {
    const lay = C.layout(key, n);
    assert.strictEqual(lay.cells.length, n);
    assert.strictEqual(lay.cols, cols); assert.strictEqual(lay.rows, rows);
    assert.deepStrictEqual(lay.cells.map((c) => c.letter).join(""), "ABCD".slice(0, n));
    lay.cells.forEach((c) => { assert.strictEqual(c.plot.w, lay.cells[0].plot.w); assert.strictEqual(c.plot.x - c.x, C.MARGIN.l); assert.strictEqual(c.plot.y - c.y, C.MARGIN.t); });
  }
  assert.strictEqual(C.layout("1x2", 4).cells.length, 2, "a layout never draws more panels than it holds");
});

test("axis lines are 1.25 px and ticks are 4 px and point outward", () => {
  const plot = { x: 50, y: 20, w: 200, h: 150 };
  const els = C.frame(plot, [{ pos: 100 }, { pos: 200 }], [{ pos: 60 }]);
  els.filter((e) => e.attrs.class === "fc-axis").forEach((e) => assert.strictEqual(e.attrs["stroke-width"], 1.25));
  const xt = els.filter((e) => e.attrs.class === "fc-tick" && e.attrs.x1 === e.attrs.x2), yt = els.filter((e) => e.attrs.class === "fc-tick" && e.attrs.y1 === e.attrs.y2);
  assert.strictEqual(xt.length, 2); assert.strictEqual(yt.length, 1);
  xt.forEach((e) => { assert.strictEqual(e.attrs.y1, plot.y + plot.h); assert.strictEqual(e.attrs.y2 - e.attrs.y1, 4); });
  yt.forEach((e) => { assert.strictEqual(e.attrs.x2, plot.x); assert.strictEqual(e.attrs.x2 - e.attrs.x1, 4); });
});

test("bars stay inside the plot and scale with the axis", () => {
  const plot = { x: 0, y: 0, w: 100, h: 100 };
  const b = C.bars(plot, [[50, 100], [NaN, 25]], 100);
  assert.strictEqual(b.length, 4);
  b.forEach((r) => { assert.ok(r.x >= 0 && r.x + r.w <= 100 && r.y >= 0 && r.y + r.h <= 100 + 1e-9); });
  assert.strictEqual(b[0].h, 50); assert.strictEqual(b[1].h, 100); assert.strictEqual(b[2].h, 0);
  assert.deepStrictEqual(C.pctAxis(100).ticks, [0, 25, 50, 75, 100]);
  assert.strictEqual(C.pctAxis(3).hi, 4);
});

test("medianOf equals the sorted median, with and without a mask", () => {
  let a = 12345; const u = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  for (const n of [1, 2, 3, 10, 101, 1000]) {
    const col = Float32Array.from({ length: n }, () => Math.round(u() * 50) - 10);
    const mask = Uint8Array.from({ length: n }, (_, i) => (i % 3 ? 1 : 0));
    for (const m of [null, mask]) {
      const v = Array.from(col).filter((_, i) => !m || m[i]).sort((x, y) => x - y);
      if (!v.length) continue;
      const mid = v.length >> 1, want = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
      assert.strictEqual(G.medianOf(col, m), want, "n=" + n);
    }
  }
  assert.ok(Number.isNaN(G.medianOf(new Float32Array(0), null)));
});

test("channelStats reports rSD = 1.4826 x MAD and the batch CSV carries it", () => {
  const col = Float32Array.from([1, 2, 3, 4, 100]);
  const s = G.channelStats(col, null);
  assert.ok(Math.abs(s.rsd - 1.4826 * 1) < 1e-9, "MAD of 1,2,3,4,100 is 1");
  const csv = G.batchCSV([{ sample: "A", gate: "g", events: 5, pctParent: 100, pctTotal: 100, mean: 1, median: 3, gmean: 2, cv: 1, rcv: 49, rsd: 1.4826, si: NaN }], "x");
  assert.match(csv.split("\n")[0], /Robust CV%,rSD,Stain Index/);
  assert.match(csv.split("\n")[1], /,1\.48,/);
});

test("the quick demo has three tubes: Unstained, Control and Treated", () => {
  const d = G.demoDatasets().quick;
  assert.deepStrictEqual(d.tubes.map((t) => t.name.replace(/ \(simulated\)/, "")), ["Unstained", "Control", "Treated"]);
  const names = d.tubes[1].ds.channels.map((c) => c.name), fi = names.indexOf("FITC-A");
  const pos = (t) => { let n = 0; for (let i = 0; i < t.ds.count; i++) if (t.ds.columns[fi][i] > 3000) n++; return n; };
  assert.ok(pos(d.tubes[0]) < 20, "the unstained tube has no positive events");
  assert.ok(pos(d.tubes[2]) < pos(d.tubes[1]), "treated has a lower CD4 fraction than control");
});

test("viewer source: no raw Unicode emoji, halo and 6 px handle rules are present", () => {
  const src = fs.readFileSync(path.join(__dirname, "../js/tools/fcs-viewer.js"), "utf8");
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src));
  assert.match(src, /drop-shadow\(0 0 1px rgba\(255,255,255,0\.9\)\)/);
  assert.match(src, /spec\.kind === "vertex" \? 6 : 9/);
});
