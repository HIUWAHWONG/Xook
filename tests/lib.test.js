// Run with:  node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const U = require("../js/lib/units.js");
const S = require("../js/lib/solutions.js");
const N = require("../js/lib/nucleic.js");
const B = require("../js/lib/bench.js");
const Chem = require("../js/lib/chem.js");
const LD = require("../js/lib/labdata.js");

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ""} expected ${b}, got ${a}`);

// ---------- units ----------
test("number parsing accepts common formats and rejects junk", () => {
  assert.equal(U.num("1,000"), 1000);
  assert.equal(U.num(" 2.5 "), 2.5);
  assert.equal(U.num("1e-3"), 0.001);
  assert.equal(U.num(".5"), 0.5);
  assert.ok(Number.isNaN(U.num("")));
  assert.ok(Number.isNaN(U.num("12abc")));
});

test("formatting keeps significant figures and picks readable units", () => {
  assert.equal(U.fmt(0.0012346, 4), "0.001235");
  assert.equal(U.fmt(1500, 3), "1500");
  assert.equal(U.fmt(16060.4, 5), "16,060");
  assert.equal(U.fmt(1234567.891, 9), "1,234,567.89");
  assert.equal(U.fmt(2.5e-6, 3), "2.5 × 10^-6");
  assert.equal(U.best(0.0025, U.MASS).text, "2.5 mg");
  assert.equal(U.best(2.5e-5, U.VOLUME).text, "25 µL");
});

test("concentration units convert within a family only", () => {
  close(U.concToBase(1, "ng/µL"), U.concToBase(1, "µg/mL"), 1e-15);
  assert.equal(U.concFamily("mM"), "molar");
  assert.throws(() => U.concFamily("furlongs"));
});

// ---------- solutions ----------
test("molarity: 500 mL of 1 M NaCl needs 29.22 g", () => {
  const r = S.molarity({ volume: 0.5, conc: 1, mw: 58.44 });
  close(r.mass, 29.22, 1e-9);
});

test("molarity: solve volume and concentration", () => {
  close(S.molarity({ mass: 29.22, conc: 1, mw: 58.44 }).volume, 0.5, 1e-12);
  close(S.molarity({ mass: 29.22, volume: 0.5, mw: 58.44 }).conc, 1, 1e-12);
  assert.throws(() => S.molarity({ mass: 1, volume: 1, conc: 1, mw: 1 }), /exactly two/);
  assert.throws(() => S.molarity({ volume: 1, conc: 1, mw: 0 }), /greater than 0/);
});

test("dilution: 10 µM primer from 100 µM stock, 100 µL final -> 10 µL stock + 90 µL diluent", () => {
  const r = S.dilution({ c1: 100, c1Unit: "µM", v1: null, c2: 10, c2Unit: "µM", v2: 100e-6 });
  close(r.v1, 10e-6, 1e-15);
  close(r.diluent, 90e-6, 1e-15);
  close(r.factor, 10, 1e-12);
});

test("dilution: mixed units in one family, and errors", () => {
  const r = S.dilution({ c1: 1, c1Unit: "mg/mL", v1: 5e-6, c2: 50, c2Unit: "ng/µL", v2: null });
  close(r.v2, 100e-6, 1e-15);
  const x = S.dilution({ c1: 10, c1Unit: "X", v1: null, c2: 1, c2Unit: "X", v2: 1 });
  close(x.v1, 0.1, 1e-12);
  assert.throws(() => S.dilution({ c1: 1, c1Unit: "M", v1: null, c2: 1, c2Unit: "mg/mL", v2: 1 }), /same kind/);
  assert.throws(() => S.dilution({ c1: 1, c1Unit: "M", v1: null, c2: 2, c2Unit: "M", v2: 1 }), /cannot be higher/);
  assert.throws(() => S.dilution({ c1: 1, c1Unit: "M", v1: null, c2: null, c2Unit: "M", v2: 1 }), /exactly one/);
});

test("serial dilution: 1:10 series", () => {
  const rows = S.serialDilution({ stock: 1, factor: 10, steps: 4, volume: 1e-3 });
  assert.equal(rows.length, 4);
  close(rows[3].conc, 1e-4, 1e-18);
  close(rows[0].transfer, 1e-4, 1e-15);
  close(rows[0].diluent, 9e-4, 1e-15);
  assert.throws(() => S.serialDilution({ stock: 1, factor: 1, steps: 3, volume: 1 }), /greater than 1/);
});

// ---------- nucleic acids ----------
test("sequence cleaning and reverse complement", () => {
  assert.equal(N.clean(">primer\n1 acgt nn\n"), "ACGTNN");
  assert.equal(N.reverseComplement("AACGTTG"), "CAACGTT");
  assert.equal(N.reverseComplement("ACGR"), "YCGT");
  assert.equal(N.complement("ACGU", true), "UGCA");
  close(N.gcPercent("GGCCAATT"), 50, 1e-12);
});

test("Wallace Tm", () => { assert.equal(N.tmWallace("ACGTACGTAC"), 30); });

test("nearest-neighbor Tm matches Biopython (SantaLucia 1998, Na+ entropy correction)", () => {
  const ref = require(path.join(__dirname, "tm_reference.json"));
  for (const r of ref) close(N.tmNearestNeighbor(r.seq, { oligoNM: 250, naMM: r.na }).tm, r.tm, 0.01, r.seq + " @" + r.na + " mM");
});

test("nearest-neighbor Tm rejects ambiguous bases", () => {
  assert.throws(() => N.tmNearestNeighbor("ACGTNACGT"), /A, C, G and T only/);
});

test("oligo molecular weight (IDT formula)", () => {
  // M13 forward (-20): GTAAAACGACGGCCAGT  (A6 C5 G4 T2... computed by hand below)
  const s = "GTAAAACGACGGCCAGT";
  const c = N.counts(s);
  const expected = c.A * 313.21 + c.T * 304.2 + c.C * 289.18 + c.G * 329.21 - 61.96;
  close(N.oligoMW(s), expected, 1e-9);
  close(N.oligoMW("A"), 251.25, 1e-9);
});

test("A260 quantification and purity notes", () => {
  close(N.a260Concentration({ a260: 0.5, factor: 50, dilution: 10 }), 250, 1e-12);
  assert.match(N.purityNote("dsDNA", 1.82, "260/280"), /Typical/);
  assert.match(N.purityNote("dsDNA", 1.4, "260/280"), /Low/);
  assert.match(N.purityNote("RNA", 1.5, "260/230"), /Low/);
});

test("mass, moles and copies (NEB average weights)", () => {
  // 1 µg of a 1,000 bp dsDNA = 1e-6 / 617,996.04 mol ≈ 1.618 pmol ≈ 9.745e11 copies
  const r = N.massToMoles("dsDNA", 1000, 1e-6);
  close(r.mw, 617996.04, 1e-6);
  close(r.mol * 1e12, 1.6181, 1e-3);
  close(r.copies / 1e11, 9.745, 1e-3);
  close(N.molesToMass("RNA", 100, 1e-12).mass, 1e-12 * (100 * 320.5 + 159), 1e-24);
});

// ---------- bench ----------
test("centrifuge: 13,000 rpm at 8.5 cm ≈ 16,060 × g and back", () => {
  const g = B.rpmToRcf(13000, 8.5);
  close(g, 1.118e-5 * 8.5 * 13000 * 13000, 1e-6);
  close(B.rcfToRpm(g, 8.5), 13000, 1e-6);
});

test("hemocytometer: 200 live + 20 dead in 4 squares, 1:1 trypan blue", () => {
  const r = B.hemocytometer({ live: 200, dead: 20, squares: 4, dilution: 2 });
  close(r.liveMl, 1e6, 1e-6);
  close(r.viability, 90.909, 1e-3);
});

test("seeding: 24 wells × 50,000 cells in 0.5 mL from 1e6 cells/mL, 10% extra", () => {
  const r = B.seeding({ cellsPerMl: 1e6, cellsPerWell: 5e4, wells: 24, volumePerWell: 0.5, extraPct: 10 });
  close(r.suspension, 1.32, 1e-12);
  close(r.medium, 13.2 - 1.32, 1e-12);
  assert.throws(() => B.seeding({ cellsPerMl: 1e4, cellsPerWell: 5e4, wells: 2, volumePerWell: 0.5 }), /too dilute/);
});

test("PCR master mix with 10% extra and water fill", () => {
  const r = B.masterMix({ components: [{ name: "2X mix", perRxn: 12.5 }, { name: "Fwd", perRxn: 1 }, { name: "Rev", perRxn: 1 }],
    reactions: 10, extraPct: 10, rxnVolume: 25, templateVolume: 2 });
  const water = r.rows.find((x) => x.name === "Nuclease-free water");
  close(water.perRxn, 8.5, 1e-12);
  close(water.total, 93.5, 1e-9);
  close(r.mixPerRxn, 23, 1e-12);
  assert.throws(() => B.masterMix({ components: [{ name: "x", perRxn: 30 }], reactions: 1, rxnVolume: 25 }), /more than the reaction/);
});

/* ---------- percentage strengths ---------- */

test("percent to molar, each kind of percentage", () => {
  // The three conversions on reagents whose molarity is printed in every catalogue.
  // 37% w/w HCl, density 1.18 -> 12.0 M; read as w/v it would come out 10.1 M, 18% low.
  assert.ok(Math.abs(S.percentToMolar({ percent: 37, kind: "ww", density: 1.18, mw: 36.46 }).molar - 11.975) < 0.01);
  assert.ok(Math.abs(S.percentToMolar({ percent: 37, kind: "wv", mw: 36.46 }).molar - 10.148) < 0.01);
  // 98% w/w sulfuric, density 1.84 -> 18.4 M
  assert.ok(Math.abs(S.percentToMolar({ percent: 98, kind: "ww", density: 1.84, mw: 98.08 }).molar - 18.385) < 0.01);
  // 10% w/v SDS -> 0.347 M, and no density is needed
  assert.ok(Math.abs(S.percentToMolar({ percent: 10, kind: "wv", mw: 288.38 }).molar - 0.3468) < 1e-4);
  // absolute ethanol, 100% v/v, density 0.789 -> 17.1 M
  assert.ok(Math.abs(S.percentToMolar({ percent: 100, kind: "vv", density: 0.789, mw: 46.07 }).molar - 17.126) < 0.01);
});

test("molar to percent is the same conversion backwards", () => {
  for (const [kind, density, mw] of [["ww", 1.18, 36.46], ["wv", null, 288.38], ["vv", 0.789, 46.07]]) {
    const start = 23;
    const m = S.percentToMolar({ percent: start, kind, density, mw }).molar;
    const back = S.molarToPercent({ molar: m, kind, density, mw }).percent;
    assert.ok(Math.abs(back - start) < 1e-9, `${kind} round trip`);
  }
});

test("a percentage strength has limits, and says so", () => {
  assert.throws(() => S.percentToMolar({ percent: 120, kind: "wv", mw: 100 }), /cannot be above 100/);
  assert.throws(() => S.percentToMolar({ percent: 37, kind: "ww", mw: 36.46 }), /density must be a number greater than 0/i);
  assert.throws(() => S.percentToMolar({ percent: 10, kind: "wv", mw: 0 }), /Molecular weight/);
});

test("a dilution only goes downwards", () => {
  const d = S.fromStock({ stockMolar: 12, targetMolar: 1, finalVolumeML: 100 });
  assert.ok(Math.abs(d.stockML - 8.3333) < 1e-3);
  assert.ok(Math.abs(d.solventML - 91.6667) < 1e-3);
  assert.ok(Math.abs(d.foldDilution - 12) < 1e-9);
  assert.throws(() => S.fromStock({ stockMolar: 1, targetMolar: 2, finalVolumeML: 100 }), /only goes down/);
});

test("every reagent preset is internally consistent", () => {
  for (const r of S.REAGENTS) {
    assert.ok(r.mw > 0, r.id + " has a molecular weight");
    assert.ok(r.percent > 0 && r.percent <= 100, r.id + " percentage is in range");
    assert.ok(["wv", "ww", "vv"].includes(r.kind), r.id + " names a kind of percentage");
    if (r.kind !== "wv") assert.ok(r.density > 0, r.id + " needs a density and has one");
    const m = S.percentToMolar({ percent: r.percent, kind: r.kind, density: r.density, mw: r.mw }).molar;
    assert.ok(m > 0 && m < 60, `${r.id} works out at ${m} M, which is not a real concentration`);
  }
});

/* ---------- transformation efficiency ---------- */

test("transformation efficiency, with both corrections", () => {
  // 250 colonies from 100 pg, 100 uL of a 1 mL recovery plated neat: the textbook 2.5e7.
  const r = B.transformationEfficiency({ dnaNg: 0.1, recoveryUL: 1000, platedUL: 100, dilutionFactor: 1, colonies: 250 });
  assert.ok(Math.abs(r.efficiency - 2.5e7) < 1, "2.5e7 CFU/ug");
  assert.equal(r.fractionPlated, 0.1);
  assert.ok(Math.abs(r.totalTransformants - 2500) < 1e-9);
  assert.ok(Math.abs(r.dnaPlatedNg - 0.01) < 1e-12);
  // A tenfold dilution before plating multiplies the answer by ten, and leaving it out divides by ten.
  const d = B.transformationEfficiency({ dnaNg: 0.1, recoveryUL: 1000, platedUL: 100, dilutionFactor: 10, colonies: 250 });
  assert.ok(Math.abs(d.efficiency - 2.5e8) < 10);
  // Plating all of it removes the fraction correction.
  const all = B.transformationEfficiency({ dnaNg: 0.1, recoveryUL: 1000, platedUL: 1000, dilutionFactor: 1, colonies: 250 });
  assert.ok(Math.abs(all.efficiency - 2.5e6) < 1);
});

test("transformation efficiency refuses the impossible and flags the unreliable", () => {
  assert.throws(() => B.transformationEfficiency({ dnaNg: 1, recoveryUL: 100, platedUL: 200, colonies: 10 }), /cannot plate more/);
  assert.throws(() => B.transformationEfficiency({ dnaNg: 1, recoveryUL: 100, platedUL: 10, colonies: -1 }), /0 or more/);
  assert.throws(() => B.transformationEfficiency({ dnaNg: 0, recoveryUL: 100, platedUL: 10, colonies: 10 }), /DNA amount/);

  const crowded = B.transformationNotes(B.transformationEfficiency({ dnaNg: 1, recoveryUL: 1000, platedUL: 100, colonies: 900 }));
  assert.ok(crowded.notes.some((n) => /merge/.test(n.text)), "over 300 colonies is flagged");
  const sparse = B.transformationNotes(B.transformationEfficiency({ dnaNg: 1, recoveryUL: 1000, platedUL: 100, colonies: 9 }));
  assert.ok(sparse.notes.some((n) => /Poisson/.test(n.text)), "under 30 colonies is flagged");
  const none = B.transformationNotes(B.transformationEfficiency({ dnaNg: 1, recoveryUL: 1000, platedUL: 100, colonies: 0 }));
  assert.ok(none.notes.some((n) => /antibiotic/.test(n.text)), "no colonies points at the control first");
});

test("the competence grades cover every efficiency without a gap", () => {
  for (const eff of [1e10, 1e9, 5e8, 1e7, 1e6, 1e5, 1e3, 0]) {
    const g = B.COMPETENCE_GRADES.find((x) => eff >= x.min);
    assert.ok(g && g.label, `no grade for ${eff}`);
  }
  const labels = B.COMPETENCE_GRADES.map((g) => g.min);
  for (let i = 1; i < labels.length; i++) assert.ok(labels[i] < labels[i - 1], "grades descend");
});

/* ---------- transfection mix ---------- */

test("transfection mix scales both tubes together", () => {
  const m = B.transfectionMix({ wells: 6, dnaUgPerWell: 2.5, diluentULPerWell: 125, ratio: 3, overagePercent: 10 });
  assert.ok(Math.abs(m.factor - 6.6) < 1e-9, "10% over six wells");
  assert.ok(Math.abs(m.tubeA.dnaUg - 16.5) < 1e-9);
  assert.ok(Math.abs(m.tubeA.diluentUL - 825) < 1e-9);
  assert.ok(Math.abs(m.tubeB.reagentUL - 49.5) < 1e-9, "1 ug : 3 uL");
  assert.ok(Math.abs(m.tubeB.diluentUL - m.tubeA.diluentUL) < 1e-9, "the two tubes start equal");
  assert.ok(Math.abs(m.combinedUL - 1650) < 1e-9);
  assert.ok(Math.abs(m.perWellCombinedUL - 250) < 1e-9);
  // No overage means exactly the wells asked for.
  const exact = B.transfectionMix({ wells: 4, dnaUgPerWell: 1, diluentULPerWell: 100, ratio: 2, overagePercent: 0 });
  assert.equal(exact.factor, 4);
  assert.equal(exact.tubeB.reagentUL, 8);
});

test("transfection mix guards its inputs and warns about toxicity", () => {
  assert.throws(() => B.transfectionMix({ wells: 0, dnaUgPerWell: 1, diluentULPerWell: 100, ratio: 2 }), /Number of wells/);
  assert.throws(() => B.transfectionMix({ wells: 6, dnaUgPerWell: 1, diluentULPerWell: 100, ratio: 2, overagePercent: -5 }), /negative/);

  const v = B.VESSELS.find((x) => x.id === "24w");
  const heavy = B.transfectionNotes({ vessel: v, dnaUgPerWell: 2, ratio: 3 });
  assert.ok(heavy.some((n) => /per cm2/.test(n.text)), "too much DNA for the area is flagged");
  const lipid = B.transfectionNotes({ vessel: v, dnaUgPerWell: 0.5, ratio: 6 });
  assert.ok(lipid.some((n) => /1:4/.test(n.text)), "a high reagent ratio is flagged");
  const fine = B.transfectionNotes({ vessel: v, dnaUgPerWell: 0.5, ratio: 3 });
  assert.ok(fine.every((n) => n.level === "info"), "an ordinary setup gets no warning");
  assert.ok(fine.some((n) => /antibiotic-free/.test(n.text)), "and still gets the antibiotic reminder");
});

test("every vessel preset is a sane starting point", () => {
  for (const v of B.VESSELS) {
    assert.ok(v.areaCm2 > 0 && v.dnaUg > 0 && v.diluentUL > 0, v.id + " is complete");
    const perCm2 = v.dnaUg / v.areaCm2;
    assert.ok(perCm2 > 0.1 && perCm2 < 0.4, `${v.id} is ${perCm2.toFixed(2)} ug/cm2, outside the usual 0.1-0.4`);
  }
});

/* ---------- chemical formulas ---------- */

test("molecular weights match the published values", () => {
  const cases = [["NaCl", 58.44], ["C6H12O6", 180.156], ["CuSO4", 159.602], ["CuSO4·5H2O", 249.677],
    ["MgCl2·6H2O", 203.295], ["Ca(NO3)2", 164.086], ["K3[Fe(CN)6]", 329.247], ["Na2B4O7·10H2O", 381.363],
    ["(NH4)2SO4", 132.14], ["CaSO4·0.5H2O", 145.142], ["C4H11NO3", 121.136]];
  for (const [f, want] of cases) {
    const got = Chem.molecularWeight(f).mw;
    assert.ok(Math.abs(got - want) < 0.01, `${f}: got ${got}, expected ${want}`);
  }
});

test("a hydrate is read as a hydrate however the dot is typed", () => {
  for (const f of ["CuSO4·5H2O", "CuSO4.5H2O", "CuSO4*5H2O", "CuSO4•5H2O"]) {
    const r = Chem.molecularWeight(f);
    assert.ok(Math.abs(r.mw - 249.677) < 0.01, f);
    assert.equal(r.hydrate, true, f + " is a hydrate");
    assert.equal(r.waterCount, 5, f);
    assert.ok(Math.abs(r.anhydrousMW - 159.602) < 0.01, f + " anhydrous");
  }
  // A full stop between digits is a decimal when a real hydrate dot is present.
  assert.equal(Chem.molecularWeight("CaSO4·0.5H2O").waterCount, 0.5);
  // And ambiguous input is refused rather than quietly weighed wrong.
  assert.throws(() => Chem.molecularWeight("CaSO4.0.5H2O"), /number with no formula/);
});

test("the hydrate is the difference between right and 2x wrong", () => {
  const wet = Chem.molecularWeight("MgCl2·6H2O");
  assert.ok(Math.abs(wet.mw / wet.anhydrousMW - 2.135) < 0.01, "the factor people get wrong");
});

test("brackets nest, and bad formulas say what is wrong", () => {
  assert.ok(Math.abs(Chem.molecularWeight("K3[Fe(CN)6]").counts.C - 6) < 1e-9);
  assert.equal(Chem.molecularWeight("Ca(NO3)2").counts.O, 6);
  assert.throws(() => Chem.molecularWeight("Ca(NO3"), /never closed/);
  assert.throws(() => Chem.molecularWeight("NO3)2"), /never opened/);
  assert.throws(() => Chem.molecularWeight("Xx2O"), /not an element/);
  assert.throws(() => Chem.molecularWeight("nacl"), /begin with a capital letter/);
  assert.throws(() => Chem.molecularWeight(""), /Enter a chemical formula/);
});

test("percent composition adds to 100", () => {
  for (const f of ["CuSO4·5H2O", "C6H12O6", "K3[Fe(CN)6]"]) {
    const r = Chem.molecularWeight(f);
    assert.ok(Math.abs(r.breakdown.reduce((t, b) => t + b.percent, 0) - 100) < 1e-9, f);
    for (let i = 1; i < r.breakdown.length; i++) assert.ok(r.breakdown[i].mass <= r.breakdown[i - 1].mass, "heaviest first");
  }
});

test("grams to weigh out", () => {
  assert.ok(Math.abs(Chem.massFor({ mw: 58.44, molar: 1, litres: 1 }) - 58.44) < 1e-9);
  assert.ok(Math.abs(Chem.massFor({ mw: 249.677, molar: 0.1, litres: 0.5 }) - 12.48385) < 1e-5);
  assert.throws(() => Chem.massFor({ mw: 0, molar: 1, litres: 1 }), /Molecular weight/);
});

/* ---------- buffer pH ---------- */

test("Henderson-Hasselbalch gives the masses, and the two run in a circle", () => {
  const tris = S.BUFFERS.find((b) => b.id === "tris");
  const r = S.bufferRecipe({ buffer: tris, pH: 8.0, totalMolar: 0.05, volumeML: 1000, prepTempC: 25 });
  // At 50 mM in 1 L there are 0.05 moles between the two forms, whatever the pH.
  assert.ok(Math.abs(r.base.moles + r.acid.moles - 0.05) < 1e-12);
  // pH 8.0 just below a pKa of 8.06 means slightly less base than acid.
  assert.ok(r.fracBase < 0.5 && r.fracBase > 0.45, "fraction in the base form");
  const back = S.bufferPH({ buffer: tris, molesAcid: r.acid.moles, molesBase: r.base.moles, tempC: 25 });
  assert.ok(Math.abs(back - 8.0) < 1e-9, "the recipe and the pH agree");
});

test("Tris drifts with temperature and phosphate does not", () => {
  const tris = S.BUFFERS.find((b) => b.id === "tris");
  const r = S.bufferRecipe({ buffer: tris, pH: 8.0, totalMolar: 0.05, volumeML: 1000, prepTempC: 22, useTempC: 4 });
  // -0.028 per degree over 18 degrees is +0.504
  assert.ok(Math.abs(r.pHAtUse - 8.504) < 0.005, `Tris at 4 C: ${r.pHAtUse}`);
  const warm = S.bufferRecipe({ buffer: tris, pH: 8.0, totalMolar: 0.05, volumeML: 1000, prepTempC: 22, useTempC: 37 });
  assert.ok(Math.abs(warm.pHAtUse - 7.58) < 0.01, `Tris at 37 C: ${warm.pHAtUse}`);

  const pho = S.BUFFERS.find((b) => b.id === "phosphate");
  const p = S.bufferRecipe({ buffer: pho, pH: 7.4, totalMolar: 0.1, volumeML: 1000, prepTempC: 25, useTempC: 37 });
  assert.ok(Math.abs(p.pHAtUse - 7.4) < 0.05, "phosphate barely moves");
});

test("buffer capacity peaks at the pKa", () => {
  const hepes = S.BUFFERS.find((b) => b.id === "hepes");
  const at = (pH) => S.bufferRecipe({ buffer: hepes, pH, totalMolar: 0.05, volumeML: 100 }).capacity;
  const peak = at(7.48);
  assert.ok(peak > at(6.48) && peak > at(8.48), "highest at the pKa");
  assert.ok(at(6.48) < peak / 2, "and well down a unit away");
  // Van Slyke maximum is 0.576 x C at the pKa.
  assert.ok(Math.abs(peak - 0.576 * 0.05) < 1e-3, `peak capacity ${peak}`);
});

test("buffer inputs are checked", () => {
  const tris = S.BUFFERS.find((b) => b.id === "tris");
  assert.throws(() => S.bufferRecipe({ buffer: tris, pH: 15, totalMolar: 0.05, volumeML: 100 }), /between 0 and 14/);
  assert.throws(() => S.bufferRecipe({ buffer: tris, pH: 8, totalMolar: 0, volumeML: 100 }), /concentration/);
  assert.throws(() => S.bufferPH({ buffer: tris, molesAcid: 0, molesBase: 1 }), /must be present/);
});

test("every buffer entry is consistent with its own table", () => {
  for (const b of S.BUFFERS) {
    const i = b.useIndex || 0;
    assert.ok(b.pKa.length === b.dpKadT.length, b.id + " has a slope for every pKa");
    assert.ok(b.pKa[i] >= b.range[0] && b.pKa[i] <= b.range[1], `${b.id}: pKa ${b.pKa[i]} outside its own range`);
    assert.ok(b.acid.mw > 0 && b.base.mw > 0, b.id + " has both molecular weights");
    const r = S.bufferRecipe({ buffer: b, pH: b.pKa[i], totalMolar: 0.05, volumeML: 100 });
    assert.ok(Math.abs(r.fracBase - 0.5) < 1e-9, `${b.id}: at its pKa the two forms should be equal`);
  }
});

/* ---------- antibiotics ---------- */

test("every antibiotic entry is usable", () => {
  for (const a of LD.ANTIBIOTICS) {
    assert.ok(a.stockMgML > 0, a.id + " has a stock concentration");
    assert.ok(a.solvent && a.storage, a.id + " says what dissolves it and how to keep it");
    const working = Object.values(a.working);
    assert.ok(working.length && working.every((w) => w > 0), a.id + " has a working concentration");
    for (const w of working) {
      const fold = (a.stockMgML * 1000) / w;
      assert.ok(fold >= 10 && fold <= 100000, `${a.id}: a 1 in ${fold} dilution is not a real protocol`);
    }
  }
  // The ones whose failure mode is worth saying out loud all say it.
  for (const id of ["amp", "cam", "tet", "g418", "puro", "blast"]) {
    assert.ok(LD.ANTIBIOTICS.find((a) => a.id === id).note, id + " should carry its warning");
  }
});

/* ---------- rotor k-factor ---------- */

test("k-factor and the speed correction", () => {
  const k = B.kFactor({ rMaxCm: 8.0, rMinCm: 3.3, rpmMax: 100000 });
  // 2.53e11 * ln(8/3.3) / 1e10
  assert.ok(Math.abs(k - 22.41) < 0.02, `k = ${k}`);
  // Half the speed is four times the k, which is the correction people leave out.
  assert.ok(Math.abs(B.kAtSpeed(k, 100000, 50000) - 4 * k) < 1e-9);
  assert.ok(Math.abs(B.kAtSpeed(k, 100000, 100000) - k) < 1e-12);
  assert.throws(() => B.kAtSpeed(k, 100000, 120000), /above the rotor's maximum/);
  assert.throws(() => B.kFactor({ rMaxCm: 3, rMinCm: 8, rpmMax: 40000 }), /smaller than the maximum/);
});

test("an equivalent spin scales with the ratio of the k factors", () => {
  const from = { rMaxCm: 15.33, rMinCm: 6.72, rpmMax: 41000, rpm: 41000, minutes: 60 };
  const to = { rMaxCm: 10.38, rMinCm: 3.57, rpmMax: 45000, rpm: 45000 };
  const r = B.equivalentSpin({ from, to });
  assert.ok(Math.abs(r.minutes - (60 * r.kTo) / r.kFrom) < 1e-9);
  // The same rotor at the same speed is the same spin.
  const same = B.equivalentSpin({ from, to: { ...from } });
  assert.ok(Math.abs(same.minutes - 60) < 1e-9);
  assert.ok(Math.abs(same.ratio - 1) < 1e-12);
  // Running the destination at half speed quadruples the time.
  const half = B.equivalentSpin({ from, to: { ...to, rpm: to.rpmMax / 2 } });
  assert.ok(Math.abs(half.minutes / r.minutes - 4) < 1e-9);
});
