/* Primer secondary structure: nearest-neighbour free energies, dimers and hairpins.
   The expected numbers are worked out by hand from the SantaLucia (1998) dH/dS table. */
const test = require("node:test");
const assert = require("node:assert");
require("../js/lib/nucleic.js");
const N = globalThis.XK.nucleic;
const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got}, expected ${want}`);

test("a nearest-neighbour step's free energy is dH − T·dS at 37 °C", () => {
  // GC: dH −9.8 kcal/mol, dS −24.4 cal/K·mol → −9.8 + 310.15 × 0.0244
  near(N.nnFreeEnergy("GC"), -2.2323, 1e-3, "ΔG(GC)");
  near(N.nnFreeEnergy("CG"), -2.1639, 1e-3, "ΔG(CG)");
  near(N.nnFreeEnergy("AA"), -1.0147, 1e-3, "ΔG(AA)");
  assert.strictEqual(N.nnFreeEnergy("XY"), null, "an unknown step has no value");
});

test("a run's free energy adds its stacks and both initiations", () => {
  // GCGC: three stacks (GC, CG, GC) plus two G·C initiations (0.1 + 310.15 × 0.0028 each)
  near(N.runEnergy("GCGC"), -4.692, 2e-3, "ΔG(GCGC)");
  assert.strictEqual(N.runEnergy("A"), 0, "a single base cannot stack");
  assert.ok(N.runEnergy("GGGGCCCC") < N.runEnergy("AAAATTTT"), "GC-rich runs are the more stable");
});

test("a fully self-complementary oligo pairs along its whole length", () => {
  const d = N.dimer("GGGGCCCC", "GGGGCCCC");
  assert.strictEqual(d.marks.filter(Boolean).length, 8, "every base is paired");
  assert.strictEqual(d.offset, 0);
  assert.ok(d.dg < -8, "and it binds strongly");
  assert.ok(d.threePrimeA && d.threePrimeB, "the 3' ends are in the duplex");
});

test("a 3'-end dimer is distinguished from one in the middle", () => {
  const end = N.dimer("AAAAAAAAAAGGGGCCCC", "AAAAAAAAAAGGGGCCCC");
  assert.ok(end.threePrimeA, "pairing that reaches the 3' end is flagged");
  const middle = N.dimer("GGGGCCCCAAAAAAAAAA", "GGGGCCCCAAAAAAAAAA");
  assert.ok(!middle.threePrimeA, "pairing that stops short of it is not");
});

test("primers that do not pair report nothing", () => {
  assert.strictEqual(N.dimer("AAAAAAAA", "AAAAAAAA"), null);
});

test("a hairpin is found, with its stem and loop measured", () => {
  const hp = N.hairpin("GCGCAAAAGCGC");
  assert.strictEqual(hp.stem, 4, "4 bp stem");
  assert.strictEqual(hp.loop, 4, "4 nt loop");
  near(hp.dg, N.runEnergy("GCGC") + N.loopPenalty(4), 1e-9, "stem energy plus the loop penalty");
  assert.strictEqual(N.hairpin("AAAAAAAAAAAA"), null, "a sequence that cannot fold back has none");
});

test("loop penalties grow with the loop, and are defined past the table", () => {
  assert.ok(N.loopPenalty(3) > 0 && N.loopPenalty(30) > N.loopPenalty(10));
});

/* ---------- primer design ---------- */

test("a run of one base is counted, and only a run", () => {
  assert.strictEqual(N.maxRun("ACGGGGTA"), 4);
  assert.strictEqual(N.maxRun("ACGTACGT"), 1);
  assert.strictEqual(N.maxRun("TTTT"), 4);
  assert.strictEqual(N.maxRun(""), 0);
});

test("3' end stability is the stack of the last five bases, with no initiation", () => {
  // GCGCG: GC + CG + GC + CG = 2(−2.2323) + 2(−2.1639)
  near(N.endStability("GCGCG"), -8.7924, 1e-3, "ΔG of GCGCG");
  // Only the tail counts, so a long primer ending the same way scores the same.
  near(N.endStability("AAAAAAAAGCGCG"), N.endStability("GCGCG"), 1e-9, "only the last five");
  near(N.endStability("AAAAA"), 4 * N.nnFreeEnergy("AA"), 1e-9, "a run of A");
  assert.strictEqual(N.endStability("G"), 0, "one base cannot stack");
});

test("the GC clamp separates the last base from the last five", () => {
  assert.deepStrictEqual(N.gcClamp("ACGTAGC"), { terminal: true, count: 3 });
  assert.deepStrictEqual(N.gcClamp("ACGTAGA"), { terminal: false, count: 2 });
  assert.deepStrictEqual(N.gcClamp("AAGCGCG"), { terminal: true, count: 5 });
});

/** A reproducible template, so a failure can be reproduced. */
function template(length, seed) {
  let s = "", v = seed;
  const rnd = () => ((v = (v * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < length; i++) s += "ACGT"[Math.floor(rnd() * 4)];
  return s;
}

for (const mode of ["pcr", "qpcr"]) {
  test(`every ${mode} pair returned actually meets the conditions it was asked for`, () => {
    const t = template(900, 42);
    const out = N.designPrimers(t, { mode });
    assert.ok(out.pairs.length > 0, "no pair was found on an ordinary template");
    const o = out.settings;
    for (const p of out.pairs) {
      for (const side of [p.forward, p.reverse]) {
        assert.ok(side.length >= o.lenMin && side.length <= o.lenMax, "length inside the range");
        assert.ok(Math.abs(side.tm - o.tmTarget) <= o.tmTol + 1e-9, `Tm ${side.tm} within ${o.tmTol} of ${o.tmTarget}`);
        assert.ok(side.gc >= o.gcMin - 1e-9 && side.gc <= o.gcMax + 1e-9, `GC ${side.gc} inside the range`);
        assert.ok(side.run <= o.maxRun, "no run longer than allowed");
        assert.ok(side.clamp3, "a G or C at the 3' end was required");
        assert.ok(side.clampCount <= 3, "no more than three G or C in the last five");
        assert.ok(side.hairpinDG >= o.maxHairpin, "hairpin within limit");
        assert.ok(side.selfDimerDG >= o.maxSelfDimer, "self dimer within limit");
        assert.ok(side.endDG >= o.maxEndStability, "3' end stability within limit");
      }
      assert.ok(p.dTm <= o.tmDiffMax + 1e-9, `the pair's Tm difference ${p.dTm} is within ${o.tmDiffMax}`);
      assert.ok(p.crossDimerDG >= o.maxCrossDimer, "cross dimer within limit");
      assert.ok(p.product >= o.productMin && p.product <= o.productMax, `product ${p.product} inside the range`);
    }
  });

  test(`every ${mode} primer is really on the template where it says it is`, () => {
    const t = template(900, 7);
    for (const p of N.designPrimers(t, { mode }).pairs) {
      const f = p.forward, r = p.reverse;
      assert.strictEqual(t.slice(f.start, f.end + 1), f.seq, "the forward primer reads off the template");
      assert.strictEqual(N.reverseComplement(t.slice(r.start, r.end + 1)), r.seq, "the reverse primer is the complement");
      assert.strictEqual(p.product, r.end - f.start + 1, "the product spans both primers");
      assert.ok(r.start > f.end, "the two primers do not overlap");
    }
  });
}

test("five designs are five designs, not one shifted five times", () => {
  const out = N.designPrimers(template(1200, 11), { mode: "pcr" });
  const f = new Set(out.pairs.map((p) => p.forward.end));
  const r = new Set(out.pairs.map((p) => p.reverse.start));
  assert.strictEqual(f.size, out.pairs.length, "each forward 3' end appears once");
  assert.strictEqual(r.size, out.pairs.length, "each reverse 3' end appears once");
});

test("a region narrows the search to that region", () => {
  const t = template(1500, 3);
  const out = N.designPrimers(t, { mode: "pcr", regionStart: 400, regionEnd: 1100 });
  assert.deepStrictEqual(out.region, { start: 400, end: 1100 });
  for (const p of out.pairs) {
    assert.ok(p.forward.start >= 399, "nothing starts before the region");
    assert.ok(p.reverse.end <= 1099, "nothing ends after the region");
  }
});

test("when nothing fits, it says what did the rejecting rather than going blank", () => {
  // 85% AT: almost nothing will reach a 60 °C Tm inside an 18-24 base window at 40-60% GC.
  let t = "";
  let v = 5;
  const rnd = () => ((v = (v * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < 900; i++) t += rnd() < 0.85 ? "AT"[Math.floor(rnd() * 2)] : "GC"[Math.floor(rnd() * 2)];
  const out = N.designPrimers(t, { mode: "pcr" });
  assert.strictEqual(out.pairs.length, 0, "an AT-rich template should not yield a pair at these settings");
  const worst = Object.entries(out.rejected).sort((a, b) => b[1] - a[1])[0][0];
  assert.ok(worst === "tm" || worst === "gc", `the dominant reason should be Tm or GC, got ${worst}`);
  assert.ok(out.templateGC < 30, "and the template GC is reported so the user can see why");
});

test("primer design says what it cannot do", () => {
  assert.throws(() => N.designPrimers("ACGT".repeat(10), { mode: "pcr" }), /shorter than the smallest product/);
  assert.throws(() => N.designPrimers("ACGTNNNN" + "ACGT".repeat(100), { mode: "pcr" }), /A, C, G and T only/);
  assert.throws(() => N.designPrimers(template(900, 1), { lenMin: 24, lenMax: 18 }), /makes no sense/);
});
