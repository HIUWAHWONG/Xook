/* Overplotting protection: density-aware markers and the beeswarm that keeps replicates inside their bar. */
const test = require("node:test");
const assert = require("node:assert");
const { install } = require("./helpers/fake-dom.js");
install();
require("../js/lib/plot.js");
require("../js/ui.js");
require("../js/lib/figui.js");
const P = globalThis.XK.plot, F = globalThis.XK.figui;

test("densityAlpha = clamp(180 / sqrt(n), 0.18, 0.90)", () => {
  assert.strictEqual(P.densityAlpha(1), 0.9);
  assert.strictEqual(P.densityAlpha(100), 0.9);
  assert.ok(Math.abs(P.densityAlpha(100000) - 180 / Math.sqrt(100000)) < 1e-12);
  assert.strictEqual(P.densityAlpha(1e9), 0.18);
  assert.ok(P.densityAlpha(80000) < P.densityAlpha(50000));
});

test("densityRadiusMm shrinks with the cloud and with the column width, never below 0.2 mm", () => {
  assert.ok(P.densityRadiusMm(20000, 89) < P.densityRadiusMm(200, 89));
  assert.ok(P.densityRadiusMm(200, 57) < P.densityRadiusMm(200, 183));
  assert.ok(P.densityRadiusMm(1e9, 57) >= 0.2);
});

test("beeswarm: no two replicates overlap and the swarm stays inside the allowance", () => {
  const ys = [100, 101, 99.5, 102, 100.5, 98, 100, 103, 101.2, 99, 100.2, 140, 141];
  const r = 3.6 * 1.05, half = 0.3 * 300;   // a 300 px bar, 60% of it
  const xs = P.beeswarm(ys, r, half);
  assert.strictEqual(xs.length, ys.length);
  for (const x of xs) assert.ok(Math.abs(x) <= half + 1e-9);
  for (let i = 0; i < ys.length; i++) for (let j = i + 1; j < ys.length; j++) {
    const d = Math.hypot(xs[i] - xs[j], ys[i] - ys[j]);
    assert.ok(d >= 2 * r - 1e-6, `points ${i} and ${j} overlap (${d.toFixed(2)} px apart)`);
  }
  assert.deepStrictEqual(P.beeswarm(ys, r, half), xs, "deterministic");
});

test("beeswarm: a swarm that cannot fit is compressed, never allowed past the bar", () => {
  const ys = Array.from({ length: 200 }, (_, i) => 100 + (i % 7) * 0.1);
  const xs = P.beeswarm(ys, 3.6, 12);
  assert.ok(Math.max(...xs.map(Math.abs)) <= 12 + 1e-9);
});

test("fig.swarm keeps every marker inside 60% of the bar width", () => {
  const j = F.journalOpts("nature_single");
  const fig = P.figure({ width: j.width, height: j.height, print: j.print, fontSize: j.fontSize, lineWidth: j.lineWidth, tickLength: j.tickLength });
  fig.xBand(["a", "b", "c"], 0.35); fig.yAxis(0, 10); fig.axes();
  const offs = fig.swarm([5, 5.05, 5.1, 5.02, 4.98, 5.2, 5.01], { size: 3.6, frac: 0.6 });
  for (const o of offs) assert.ok(Math.abs(o) <= 0.3 * fig.bandWidth() + 1e-9);
});

test("fig.cloudStyle: bigger clouds get smaller, more transparent markers", () => {
  const fig = P.figure({ width: 660, height: 420 });
  const small = fig.cloudStyle(100), big = fig.cloudStyle(200000);
  assert.ok(big.size < small.size);
  assert.ok(big.opacity < small.opacity);
});
