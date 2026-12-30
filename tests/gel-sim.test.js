/* The gel migration model: the properties a gel picture has to have to be worth looking at.
 *
 * The numbers are not claimed to be anyone's rig. What is pinned here is what the simulator is for:
 * that bigger always runs less far, that the published resolving window of each percentage is where
 * the separation actually happens, that the dye front carries everything with it, and that the three
 * ways a gel is wasted - unresolved, run off, overloaded - are reported.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const root = {};
new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/gel-physics.js"), "utf8"))(root);
assert.ok(root.XK && root.XK.gelPhysics, "the module must attach itself to root.XK");
const G = root.XK.gelPhysics;

test("a bigger fragment always runs less far, on every gel", () => {
  for (const pct of [0.5, 0.75, 1, 1.5, 2, 3]) {
    let last = Infinity;
    for (let bp = 10; bp <= 50000; bp = Math.round(bp * 1.15)) {
      const rf = G.rf(bp, "dna", pct);
      assert.ok(rf < last, `${pct}% agarose: ${bp} bp did not run less far than the size below it`);
      assert.ok(rf > 0 && rf < 1, `${pct}% agarose: Rf out of range at ${bp} bp`);
      last = rf;
    }
  }
  for (const pct of [6, 10, 12, 15, 18, "gradient"]) {
    let last = Infinity;
    for (let kda = 2; kda <= 400; kda *= 1.15) {
      const rf = G.rf(kda, "protein", pct);
      assert.ok(rf < last, `${pct}% acrylamide: ${kda} kDa did not run less far than the size below it`);
      last = rf;
    }
  }
});

test("the ends of the published window are where a band nearly reaches the dye, or barely leaves the well", () => {
  for (const [pct, lo, hi] of G.AGAROSE) {
    assert.ok(Math.abs(G.rf(lo, "dna", pct) - 0.9) < 0.01, `${pct}%: the small end should sit near the front`);
    assert.ok(Math.abs(G.rf(hi, "dna", pct) - 0.1) < 0.01, `${pct}%: the large end should sit near the well`);
  }
  for (const [pct, lo, hi] of G.PAGE) {
    assert.ok(Math.abs(G.rf(lo, "protein", pct) - 0.9) < 0.01, `${pct}% acrylamide: small end`);
    assert.ok(Math.abs(G.rf(hi, "protein", pct) - 0.1) < 0.01, `${pct}% acrylamide: large end`);
  }
});

test("a denser gel holds everything back and spreads the small end out", () => {
  // The same 300 bp fragment runs further on a dilute gel than on a dense one.
  assert.ok(G.rf(300, "dna", 1) > G.rf(300, "dna", 2));
  assert.ok(G.rf(300, "dna", 2) > G.rf(300, "dna", 3));
  // And 200 vs 300 bp, which is one band on a 1% gel, is two on a 2.5% one.
  const thin = Math.abs(G.rf(300, "dna", 1) - G.rf(200, "dna", 1));
  const thick = Math.abs(G.rf(300, "dna", 2.5) - G.rf(200, "dna", 2.5));
  assert.ok(thick > thin * 2, "a denser gel has to separate small fragments better, not worse");
});

test("the window is interpolated between the listed percentages, not snapped to one", () => {
  const w = G.window("dna", 1.1);
  assert.ok(w.lo < G.window("dna", 1).lo && w.lo > G.window("dna", 1.25).lo, "1.1% sits between 1% and 1.25%");
  assert.ok(w.hi < G.window("dna", 1).hi && w.hi > G.window("dna", 1.25).hi);
  // Off the end of the table it holds rather than extrapolating into nonsense.
  assert.deepStrictEqual(G.window("dna", 0.1), G.window("dna", 0.5));
  assert.deepStrictEqual(G.window("dna", 9), G.window("dna", 3));
  assert.deepStrictEqual(G.window("protein", "gradient"), { lo: G.GRADIENT.lo, hi: G.GRADIENT.hi });
});

test("the dye front is where the calibration says it is, and nothing outruns it", () => {
  // The textbook agarose run: 100 V for 30 min on a 1% gel.
  const front = G.frontCm(100, 30, "dna", 1);
  assert.ok(front > 4 && front < 5, `a standard run should put the front near 4.5 cm, got ${front.toFixed(2)}`);
  // Twice the volts, twice the distance; twice the time, twice the distance.
  assert.ok(Math.abs(G.frontCm(200, 30, "dna", 1) - 2 * front) < 1e-9);
  assert.ok(Math.abs(G.frontCm(100, 60, "dna", 1) - 2 * front) < 1e-9);
  assert.strictEqual(G.frontCm(0, 30, "dna", 1), 0, "no volts, no migration");
  assert.strictEqual(G.frontCm(100, 0, "dna", 1), 0, "no time, no migration");
  // A denser gel runs slower under the same field.
  assert.ok(G.frontCm(100, 30, "dna", 2) < front);
  // Every band is a fraction of the front, so none of them can be ahead of it.
  for (const b of G.lane([100, 1000, 10000], { mode: "dna", percent: 1, volts: 100, minutes: 30 })) {
    assert.ok(b.cm < front, `${b.size} bp cannot be ahead of the dye`);
  }
});

test("a band past the end of the gel is reported, not quietly dropped", () => {
  const sizes = [8000, 300];
  // Long enough that the small fragment is off the bottom of an 8 cm gel.
  const bands = G.lane(sizes, { mode: "dna", percent: 1, volts: 150, minutes: 120 });
  assert.strictEqual(bands.length, 2, "both bands are still described");
  const small = bands.find((b) => b.size === 300);
  assert.strictEqual(small.onGel, false);
  assert.ok(small.cm > G.GEL_CM.dna);
  const found = G.problems([{ name: "Lane 2", bands }], { mode: "dna", percent: 1, volts: 150, minutes: 120 });
  assert.ok(found.some((p) => /run off the bottom/.test(p.text)), "it has to say so");
  // And the same run, stopped in time, is clean.
  const ok = G.lane(sizes, { mode: "dna", percent: 1, volts: 100, minutes: 30 });
  assert.ok(ok.every((b) => b.onGel));
});

test("bands too close to tell apart are called out, and only in the lanes someone loaded", () => {
  const opts = { mode: "dna", percent: 1, volts: 100, minutes: 30 };
  const close = G.problems([{ name: "Lane 2", bands: G.lane([2000, 2050], opts) }], opts);
  assert.ok(close.some((p) => /will read as one band/.test(p.text)), "50 bp apart at 2 kb on a 1% gel is one band");
  const apart = G.problems([{ name: "Lane 2", bands: G.lane([5000, 1000], opts) }], opts);
  assert.ok(!apart.some((p) => /one band/.test(p.text)), "5 kb and 1 kb are plainly two bands");
  // A ladder is compressed at both ends by design; complaining about it would bury the real warnings.
  const ladder = G.problems([{ name: "Ladder", ladder: true, bands: G.lane([100, 200, 300], opts) }], opts);
  assert.ok(!ladder.some((p) => /one band/.test(p.text)));
});

test("an overloaded lane and a run that has not started are both flagged", () => {
  const opts = { mode: "dna", percent: 1, volts: 100, minutes: 30 };
  const heavy = G.problems([{ name: "Lane 2", bands: G.lane([{ size: 3000, amount: 400 }], opts) }], opts);
  assert.ok(heavy.some((p) => /trail and bow/.test(p.text)), "400 ng in one band smears");
  const fine = G.problems([{ name: "Lane 2", bands: G.lane([{ size: 3000, amount: 40 }], opts) }], opts);
  assert.ok(!fine.some((p) => /trail and bow/.test(p.text)));
  // Protein overloads in micrograms, not nanograms, so the thresholds are per mode.
  const pOpts = { mode: "protein", percent: 12, volts: 120, minutes: 60 };
  const pHeavy = G.problems([{ name: "Lane 2", bands: G.lane([{ size: 50, amount: 10 }], pOpts) }], pOpts);
  assert.ok(pHeavy.some((p) => /trail and bow/.test(p.text)));
  const pFine = G.problems([{ name: "Lane 2", bands: G.lane([{ size: 50, amount: 1.5 }], pOpts) }], pOpts);
  assert.ok(!pFine.some((p) => /trail and bow/.test(p.text)));
  // Five minutes at 20 V has separated nothing, and says so rather than drawing a tidy gel.
  const early = { mode: "dna", percent: 1, volts: 20, minutes: 5 };
  assert.ok(G.problems([], early).some((p) => /Nothing is separated yet/.test(p.text)));
});

test("the ladders carry the sizes their suppliers publish", () => {
  const d = G.LADDERS.dna, p = G.LADDERS.protein;
  assert.strictEqual(d["1kb-plus"].sizes.length, 19);
  assert.deepStrictEqual(d["1kb"].sizes, [500, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 8000, 10000]);
  assert.strictEqual(d["100bp"].sizes[0], 100);
  assert.strictEqual(d["100bp"].sizes[d["100bp"].sizes.length - 1], 1517);
  // PageRuler Plus: nine bands, 10 to 250 kDa, with reference bands at 10, 25 and 70.
  assert.deepStrictEqual(p.pageruler.sizes, [10, 15, 25, 35, 55, 70, 100, 130, 250]);
  assert.deepStrictEqual(Object.keys(p.pageruler.colours).sort((a, b) => a - b), ["10", "25", "70"]);
  // Precision Plus Dual Color: ten bands, with the two pink ones at 25 and 75 kDa.
  assert.deepStrictEqual(p["precision-plus"].sizes, [10, 15, 20, 25, 37, 50, 75, 100, 150, 250]);
  assert.deepStrictEqual(Object.keys(p["precision-plus"].colours).sort((a, b) => a - b), ["25", "75"]);
  // Every ladder band has to fit inside the gel it is sold for, on a sensible run.
  for (const [id, l] of Object.entries(d)) {
    const bands = G.lane(l.sizes, { mode: "dna", percent: 1, volts: 100, minutes: 30 });
    assert.ok(bands.every((b) => b.onGel), `${id} runs off a standard 1% gel`);
  }
});

test("sizes are read the way they are written down", () => {
  assert.deepStrictEqual(G.parseSizes("5400, 1200"), [5400, 1200]);
  assert.deepStrictEqual(G.parseSizes("5400 1200;300"), [5400, 1200, 300]);
  assert.deepStrictEqual(G.parseSizes(" 700 "), [700]);
  for (const junk of ["", null, undefined, "abc", "0", "-5"]) {
    assert.deepStrictEqual(G.parseSizes(junk), [], JSON.stringify(junk) + " is not a size");
  }
});

/* ---------- sharing a workflow ---------- */
const flowRoot = {};
new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/flow.js"), "utf8"))(flowRoot);
const FL = flowRoot.XK.flow;

test("a workflow survives the round trip through a link", () => {
  const state = {
    nodes: [
      { id: "s1", type: "stock", x: 30, y: 30, params: { name: "Plasmid", volume: 10, conc: 100, kind: "dna", bp: 5400 } },
      { id: "m1", type: "mix", x: 250, y: 60, params: { name: "Mix", finalVolume: 20 } },
      { id: "r1", type: "readout", x: 470, y: 60, params: { name: "Gel", ladder: "10000, 1000" } },
    ],
    edges: [{ from: "s1", fromPort: "out", to: "m1", toPort: "in" }, { from: "m1", fromPort: "out", to: "r1", toPort: "in" }],
  };
  const back = FL.unpack(FL.pack(state));
  assert.deepStrictEqual(back.nodes, state.nodes, "every block comes back, position and parameters included");
  assert.deepStrictEqual(back.edges, state.edges, "and so does the wiring");
  // The link has to survive being pasted anywhere, so it carries no characters that get mangled.
  assert.ok(!/[+/=]/.test(FL.pack(state)), "the packed form must be URL safe");
  // And it still runs: a shared flow shows its gel without the recipient touching anything.
  const result = FL.evaluate(back);
  assert.strictEqual(result.cyclic, false);
  assert.deepStrictEqual(result.order, ["s1", "m1", "r1"]);
});

test("a damaged or hostile link is refused rather than half-applied", () => {
  for (const junk of ["", null, "not base64", "YWJj", btoa("{}"), btoa('{"v":1}')]) {
    assert.strictEqual(FL.unpack(junk), null, JSON.stringify(junk) + " should not become a workflow");
  }
  // A wire whose block is missing would evaluate as an absent input rather than fail, so it goes.
  const packed = FL.pack({
    nodes: [{ id: "a", type: "stock", x: 0, y: 0, params: {} }],
    edges: [{ from: "a", fromPort: "out", to: "ghost", toPort: "in" }],
  });
  const back = FL.unpack(packed);
  assert.strictEqual(back.nodes.length, 1);
  assert.strictEqual(back.edges.length, 0, "the dangling wire is dropped");
});

// ---- 7.44: contrast, close-pair tip ----
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("every gel text colour clears 4.5:1 on the dark gel", () => {
  const P = G.PALETTE;
  for (const key of ["text", "textStrong", "textMuted", "dye"]) {
    for (const bg of [P.page, P.gel]) assert.ok(ratio(P[key], bg) >= 4.5, `${key} on ${bg}: ${ratio(P[key], bg).toFixed(2)}`);
  }
  const src = fs.readFileSync(path.join(ROOT, "js/tools/gel-sim.js"), "utf8");
  assert.ok(!/#6b7177|#8b9197|#7aa0f0/.test(src), "old low-contrast greys must be gone");
});

test("closePairs flags a lane whose bands are under 2.5 mm apart and says nothing for a clear pair", () => {
  const o = { mode: "dna", percent: 1, volts: 100, minutes: 45 };
  const mk = (sizes) => [{ name: "L", bands: G.lane(sizes, o) }];
  assert.strictEqual(G.closePairs(mk([2000, 2100])).length, 1);
  assert.strictEqual(G.closePairs(mk([250, 400])).length, 1, "250/400 bp on 1% is 2.4 mm apart");
  const o2 = { mode: "dna", percent: 2, volts: 120, minutes: 30 };
  assert.strictEqual(G.closePairs([{ name: "L", bands: G.lane([250, 400], o2) }]).length, 0);
  assert.strictEqual(G.closePairs([{ name: "Ladder", ladder: true, bands: G.lane([2000, 2100], o) }]).length, 0);
  // a higher percentage can only separate (or not) - gap never negative
  assert.ok(G.closePairs(mk([2000, 2100]), 100).length === 1);
});

test("rapid protocol puts the dye front on the gel", () => {
  const f = G.frontCm(180, 16, "dna", 1);
  assert.ok(f > 2 && f < G.GEL_CM.dna);
});
