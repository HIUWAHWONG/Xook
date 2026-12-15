/* The five models behind the biochemistry sandbox, against values that can be checked by hand. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {};
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/biochem.js"), "utf8"))(root);
assert.ok(root.XK && root.XK.biochem, "the module attaches itself to root.XK");
const B = root.XK.biochem;
const near = (a, b, tol) => assert.ok(Math.abs(a - b) < (tol === undefined ? 1e-9 : tol), `${a} vs ${b}`);

test("Hill: half occupancy at Kd whatever the cooperativity", () => {
  for (const n of [0.5, 1, 2, 4]) near(B.hill(10, n, 10), 0.5);
  near(B.hill(0, 2, 10), 0);
  near(B.hill(1e9, 2, 10), 1, 1e-12);
  // n = 1 is the non-cooperative case: 9 x Kd gives 90%.
  near(B.hill(90, 1, 10), 0.9, 1e-12);
  assert.ok(Number.isNaN(B.hill(10, 2, 0)), "a Kd of zero is not a binding curve");
  assert.ok(Number.isNaN(B.hill(-1, 2, 10)));
});

test("Hill: the EC90/EC10 window narrows as 81^(1/n)", () => {
  for (const n of [1, 2, 4]) {
    const ratio = B.ecFraction(0.9, n, 10) / B.ecFraction(0.1, n, 10);
    near(ratio, Math.pow(81, 1 / n), 1e-9);
  }
  // Which is the textbook figure: ~81-fold at n = 1, ~3-fold at n = 4.
  near(B.ecFraction(0.9, 1, 10) / B.ecFraction(0.1, 1, 10), 81, 1e-9);
  near(B.ecFraction(0.5, 3, 7), 7, 1e-12);
  assert.ok(Number.isNaN(B.ecFraction(1, 2, 10)), "100% occupancy needs infinite ligand");
});

test("PCR: doubling at full efficiency, and the plateau the ideal curve never reaches", () => {
  near(B.pcrIdeal(10, 1, 1), 1024);
  near(B.pcrIdeal(0, 50, 0.9), 50);
  // At 90% efficiency 30 cycles multiply by 1.9^30, not 2^30.
  near(B.pcrIdeal(30, 1, 0.9), Math.pow(1.9, 30), 1e-3);

  const Nmax = 1e10;
  const late = B.pcrLogistic(60, 10, Nmax, 0.6);
  assert.ok(late > Nmax * 0.99 && late <= Nmax, "the logistic curve saturates");
  assert.ok(B.pcrIdeal(60, 10, 0.6) > Nmax * 100, "the ideal one does not");
  // Early on, before anything is limiting, the two agree to within a few percent.
  const early = B.pcrLogistic(5, 10, Nmax, Math.log(1.6));
  assert.ok(Math.abs(early / B.pcrIdeal(5, 10, 0.6) - 1) < 0.02);
});

test("PCR: a tenfold difference is 3.32 cycles at perfect efficiency", () => {
  near(B.deltaCt(1, 10, 1), Math.log2(10), 1e-12);
  near(B.deltaCt(1, 10, 1), 3.321928094887362, 1e-12);
  // Less efficient amplification spreads the same difference over more cycles.
  assert.ok(B.deltaCt(1, 10, 0.8) > B.deltaCt(1, 10, 1));
  near(B.cycleAtThreshold(1024, 1, 1), 10, 1e-12);
  assert.strictEqual(B.cycleAtThreshold(5, 10, 1), 0, "already over threshold at cycle zero");
});

test("Titration: the curve is at a pKa at each half equivalent, and capacity peaks there", () => {
  const pKa = B.pKaAt("phosphate", 25);
  assert.deepStrictEqual(pKa, [2.15, 7.20, 12.35]);
  const C = 0.1;
  // Half way through the second dissociation the pH is the second pKa.
  near(B.pHAtEquivalents(1.5, pKa, C), 7.20, 0.02);
  near(B.pHAtEquivalents(0.5, pKa, C), 2.15, 0.1);
  // And the curve is monotonic in added base.
  let prev = -Infinity;
  for (let b = 0; b <= 3; b += 0.1) {
    const pH = B.pHAtEquivalents(b, pKa, C);
    assert.ok(pH > prev, `pH should rise with base: ${b}`);
    prev = pH;
  }
  // Buffer capacity is highest at a pKa and far lower between two of them.
  const atPk = B.bufferCapacity(7.20, pKa, C);
  const between = B.bufferCapacity(9.8, pKa, C);
  assert.ok(atPk > between * 5, `capacity at the pKa (${atPk}) should dwarf that between (${between})`);
});

test("Titration: Tris moves with temperature and phosphate does not", () => {
  // A Tris buffer titrated on the bench is a different pH in the cold room: 0.028 per degree.
  const warm = B.pKaAt("tris", 25)[0], cold = B.pKaAt("tris", 4)[0];
  near(cold - warm, B.TRIS_DPK_DT * (4 - 25), 1e-12);
  near(cold, 8.06 + 0.028 * 21, 1e-12);
  assert.ok(cold > warm, "Tris reads higher in the cold");
  assert.deepStrictEqual(B.pKaAt("phosphate", 4), B.pKaAt("phosphate", 37));
});

test("FRET: half transfer at the Forster radius, and the sixth-power fall-off", () => {
  for (const R0 of [4.9, 5.4]) near(B.fret(R0, R0), 0.5);
  near(B.fret(0, 5), 1);
  // Doubling the distance leaves a sixty-fourth of the transfer.
  near(B.fret(10, 5), 1 / (1 + 64), 1e-12);
  assert.ok(B.fret(20, 5) < 0.002, "beyond about 2 R0 there is effectively none");
  near(B.fretDistance(0.5, 5.4), 5.4, 1e-12);
  assert.ok(Number.isNaN(B.fretDistance(1, 5)), "complete transfer needs zero distance");
});

test("Chromatography: resolution, and where a shoulder becomes a peak", () => {
  // Rs = dt / (2(s1 + s2)): equal peaks one sigma apart are badly unresolved.
  near(B.resolution(1, 1, 1), 0.25);
  near(B.resolution(6, 1, 1), 1.5, 1e-12);
  assert.ok(B.resolution(6, 1, 1) >= 1.5, "six sigma apart is baseline separation");
  // Widening the peaks at a fixed spacing loses the separation.
  assert.ok(B.resolution(6, 2, 2) < B.resolution(6, 1, 1));
  assert.ok(Number.isNaN(B.resolution(5, 0, 1)), "a peak of zero width is not a peak");
  // The sum of two Gaussians is what is actually seen.
  const x = 3;
  near(B.gaussian(x, 1, 3, 1) + B.gaussian(x, 1, 9, 1), 1 + Math.exp(-18), 1e-12);
  near(B.gaussian(3, 2, 3, 1), 2, 1e-12);
});
