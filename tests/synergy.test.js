"use strict";
// Combination synergy (Bliss, Loewe) and relative vs absolute IC50 on a checkerboard.
// Reference values: scipy 1.18.1 brentq on the Loewe equation, and closed forms that can be written by hand.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
globalThis.XK = {};
require("../js/lib/stats.js");
const Y = require("../js/lib/synergy.js");
const S = XK.stats;
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || "") + ": " + a + " vs " + b);

// A fit-like object: y = bottom + (top - bottom) / (1 + (mid / x)^hill), bottom = low-dose plateau.
function model(bottom, top, mid, hill) {
  return { bottom, top, mid, hill, decreasing: top < bottom,
    predict: (x) => bottom + (top - bottom) / (1 + Math.pow(mid / x, hill)),
    doseFor: (y) => { const f = (top - y) / (y - bottom); return f > 0 ? mid / Math.pow(f, 1 / hill) : NaN; } };
}

test("Loewe expectation matches scipy brentq for two different curves", () => {
  const fa = model(100, 0, 1, 1.5), fb = model(98, 5, 4, 0.8);
  // python: brentq(lambda y: 2/D_A(y) + 3/D_B(y) - 1, 5.0000001, 97.9999) = 22.556104206696386
  close(Y.loeweExpected(fa, fb, 2, 3).y, 22.556104206696386, 1e-6);
});

test("Loewe: a drug combined with itself behaves as one drug at the summed dose", () => {
  const f = model(100, 0, 2, 1.3);
  for (const [a, b] of [[0.5, 0.7], [3, 1], [10, 10]]) close(Y.loeweExpected(f, f, a, b).y, f.predict(a + b), 1e-6);
});

test("Loewe with hill 1 and mid 1 vs 4 has the closed form y = 100 / (1 + a/1 + b/4)", () => {
  const fa = model(100, 0, 1, 1), fb = model(100, 0, 4, 1);
  for (const [a, b] of [[1, 4], [0.3, 2], [5, 0.2]]) close(Y.loeweExpected(fa, fb, a, b).y, 100 / (1 + a + b / 4), 1e-6);
});

test("Loewe with one drug absent returns the other drug's own curve", () => {
  const fa = model(100, 0, 1, 1.2), fb = model(100, 10, 3, 0.9);
  close(Y.loeweExpected(fa, fb, 0, 5).y, fb.predict(5), 1e-6);
  close(Y.loeweExpected(fa, fb, 2, 0).y, fa.predict(2), 1e-6);
});

test("relative and absolute IC50 differ when the plateaus are not 0 and 100", () => {
  const f = model(100, 20, 1, 1);
  const r = Y.ic50(f, 50);
  close(r.relative, 1, 1e-12);
  // (20 - 50) / (50 - 100) = 0.6, so the dose is 1 / 0.6
  close(r.absolute, 1 / 0.6, 1e-12);
  assert.strictEqual(r.absoluteReached, true);
  const flat = Y.ic50(model(100, 60, 1, 1), 50);
  assert.strictEqual(flat.absolute, null); assert.strictEqual(flat.absoluteReached, false);
  close(Y.ic50(model(100, 0, 2.5, 1.7), 50).absolute, 2.5, 1e-12, "plateaus 0 and 100: the two coincide");
});

test("parseMatrix sorts doses, averages duplicate rows and rejects bad input", () => {
  const m = Y.parseMatrix("A\\B\t1\t0\n1\t80\t90\n0\t100\t99\n1\t60\t70\n");
  assert.deepStrictEqual(m.a, [0, 1]); assert.deepStrictEqual(m.b, [0, 1]);
  assert.deepStrictEqual(m.y[1], [80, 70]);
  assert.match(Y.parseMatrix("x\n1").error, /Paste/);
  assert.match(Y.parseMatrix("A\t0\t1\nfoo\t1\t2\nbar\t1\t2").error, /drug A dose/);
});

test("Bliss excess by hand: Ea 0.4, Eb 0.5 expect 0.7, observed effect 0.8 gives +10 points", () => {
  const m = { a: [0, 1, 3, 9, 27], b: [0, 1, 3, 9, 27], y: [] };
  // single-agent effects along each axis rise with dose, so a 4PL exists for both
  const ea = [0, 0.4, 0.6, 0.75, 0.85], eb = [0, 0.5, 0.65, 0.8, 0.9];
  m.y = m.a.map((_, i) => m.b.map((__, j) => 100 * (1 - (i === 0 ? eb[j] : j === 0 ? ea[i] : (ea[i] + eb[j] - ea[i] * eb[j])))));
  m.y[1][1] = 100 * (1 - 0.8);
  const r = Y.analyze(m, { S });
  close(r.bliss[1][1], 10, 1e-9);
  close(r.bliss[2][2], 0, 1e-9, "an exactly independent cell scores zero");
  assert.strictEqual(r.bliss[0][1], null);
  assert.strictEqual(r.bliss[1][0], null);
});

test("a checkerboard generated from the Loewe model scores about 0 for Loewe and Bliss disagrees by design", () => {
  const fa = model(100, 0, 1, 1), fb = model(100, 0, 4, 1);
  const a = [0, 0.25, 0.5, 1, 2, 4, 8], b = [0, 1, 2, 4, 8, 16, 32];
  const y = a.map((x) => b.map((z) => (x === 0 ? fb.predict(z || 1e-300) : z === 0 ? fa.predict(x) : 100 / (1 + x + z / 4))));
  y[0][0] = 100;
  for (let j = 1; j < b.length; j++) y[0][j] = fb.predict(b[j]);
  const r = Y.analyze({ a, b, y }, { S });
  assert.ok(!r.error, r.error);
  close(r.summary.loewe.mean, 0, 0.2, "Loewe");
  assert.ok(r.summary.bliss.mean < -5, "a same-target pair is Loewe-additive yet scores as Bliss antagonism (u/(1+u) at u=2 is 0.667, below Bliss 0.75): the two models disagree by design");
  close(r.singles.A.relative, 1, 1e-2); close(r.singles.B.relative, 4, 4e-2);
  assert.match(Y.toCSV(r), /Bliss excess/);
});

test("analyze needs the zero-dose axes and falling single-agent curves", () => {
  assert.match(Y.analyze({ a: [1, 2, 3], b: [0, 1, 2], y: [[1, 1, 1], [1, 1, 1], [1, 1, 1]] }, { S }).error, /zero dose/);
  const rising = { a: [0, 1, 2, 4, 8], b: [0, 1, 2, 4, 8], y: [0, 1, 2, 3, 4].map((i) => [0, 1, 2, 3, 4].map((j) => 10 + 20 * i + 20 * j)) };
  const r = Y.analyze(rising, { S });
  assert.ok(r.warnings.some((w) => /does not fall/.test(w)));
  assert.ok(r.bliss[1][1] !== null && r.loewe[1][1] === null);
});

test("wiring: tool step, lib registration, no emoji and no trademarks", () => {
  const src = read("js/tools/assay-plate-workbench.js");
  assert.ok(src.includes('panel: "assay-synergy"'));
  assert.ok(/synergy: "js\/lib\/synergy.js"/.test(read("scripts/build-pages.mjs")) && /synergy: "js\/lib\/synergy.js"/.test(read("js/app.js")));
  for (const f of ["js/lib/synergy.js", "js/lib/panel-synergy.js", "tests/synergy.test.js"]) assert.ok(!/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(read(f)), f);
  require("../js/lib/methods-cite.js");
  for (const k of ["bliss1939", "loewe1926", "meyer2019", "sebaugh2011"]) assert.ok(XK.methodsCite.REFS[k], k);
});
