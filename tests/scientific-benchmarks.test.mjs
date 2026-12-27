/* Scientific golden benchmarks.
 *
 * Every expected value below is derived here, from the published formula or from a hand calculation,
 * and never by calling the function under test. A change to a library that moves one of these numbers
 * is a change to the science and has to be a deliberate edit to this file.
 *
 * Run alone with:  node --test tests/scientific-benchmarks.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = {};
// The libraries are browser scripts that attach to XK; load them the way tests/fcs-parser.test.js does.
for (const f of ["units", "chem", "solutions", "nucleic", "stats", "biostats", "bench", "qpcr-fold", "fcs-parser", "fcs-gate", "plate-analysis", "guardrails"]) {
  new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/" + f + ".js"), "utf8"))(root);
}
const XK = root.XK;
const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || "value"}: expected ${expected}, got ${actual} (tolerance ${tol})`);

// ---------------------------------------------------------------------------------------------
// Oligo nearest-neighbour Tm: SantaLucia (1998) unified parameters, re-derived independently
// ---------------------------------------------------------------------------------------------
// dH (kcal/mol) and dS (cal/mol/K) per stacked pair, SantaLucia, PNAS 95, 1460-1465 (1998), Table 1.
const NN = { AA: [-7.9, -22.2], TT: [-7.9, -22.2], AT: [-7.2, -20.4], TA: [-7.2, -21.3], CA: [-8.5, -22.7], TG: [-8.5, -22.7],
  GT: [-8.4, -22.4], AC: [-8.4, -22.4], CT: [-7.8, -21.0], AG: [-7.8, -21.0], GA: [-8.2, -22.2], TC: [-8.2, -22.2],
  CG: [-10.6, -27.2], GC: [-9.8, -24.4], GG: [-8.0, -19.9], CC: [-8.0, -19.9] };
const rc = (s) => s.split("").reverse().map((c) => ({ A: "T", T: "A", C: "G", G: "C" }[c])).join("");
function referenceTm(seq, naMM, oligoNM) {
  let dH = 0, dS = 0;
  for (let i = 0; i < seq.length - 1; i++) { dH += NN[seq.substr(i, 2)][0]; dS += NN[seq.substr(i, 2)][1]; }
  for (const end of [seq[0], seq[seq.length - 1]]) { const gc = end === "G" || end === "C"; dH += gc ? 0.1 : 2.3; dS += gc ? -2.8 : 4.1; }
  const self = seq === rc(seq);
  if (self) dS += -1.4;
  dS += 0.368 * (seq.length - 1) * Math.log(naMM / 1000);
  const ct = (oligoNM * 1e-9) / (self ? 1 : 4);
  return (dH * 1000) / (dS + 1.987 * Math.log(ct)) - 273.15;
}

test("oligo Tm agrees with an independent SantaLucia 1998 calculation within 0.1 C", () => {
  const seqs = ["AGCGGATAACAATTTCACACAGG", "TGTAAAACGACGGCCAGT", "GTAAAACGACGGCCAGT", "CGCGAATTCGCG", "ATGGTGAGCAAGGGCGAGGA", "GCTAGCTAGCTAGC"];
  for (const seq of seqs) for (const na of [50, 150]) {
    const got = XK.nucleic.tmNearestNeighbor(seq, { oligoNM: 250, naMM: na }).tm;
    near(got, referenceTm(seq, na, 250), 0.1, `${seq} at ${na} mM Na+`);
  }
});

test("oligo Tm matches the Biopython reference table committed with the tests", () => {
  const ref = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/tm_reference.json"), "utf8"));
  assert.ok(ref.length >= 4);
  for (const r of ref) near(XK.nucleic.tmNearestNeighbor(r.seq, { oligoNM: 250, naMM: r.na }).tm, r.tm, 0.1, r.seq);
});

// ---------------------------------------------------------------------------------------------
// Dilutions and molarity
// ---------------------------------------------------------------------------------------------
test("C1V1 = C2V2 solves each unknown", () => {
  // 100 uM stock to 10 uM in 100 uL: 10 uL stock, 90 uL diluent, factor 10.
  const a = XK.solutions.dilution({ c1: 100, c1Unit: "µM", v1: null, c2: 10, c2Unit: "µM", v2: 100e-6 });
  near(a.v1, 10e-6, 1e-12); near(a.diluent, 90e-6, 1e-12); near(a.factor, 10, 1e-6);
  // The product on both sides agrees whichever box is left empty.
  const b = XK.solutions.dilution({ c1: 5, c1Unit: "M", v1: 2e-3, c2: null, c2Unit: "mM", v2: 0.5 });
  near(b.c2 * b.v2, b.c1 * b.v1, 1e-9, "C2V2 equals C1V1");
  near(b.c2, 5 * 2e-3 / 0.5, 1e-9, "final concentration in mol/L");
  const c = XK.solutions.dilution({ c1: 10, c1Unit: "mg/mL", v1: 5e-3, c2: 2, c2Unit: "mg/mL", v2: null });
  near(c.v2, 25e-3, 1e-12);
});

test("dilution factor and mixing ratio are the same dilution", () => {
  const G = XK.guard;
  for (const y of [1, 4, 5, 9, 99]) {
    // 1 part stock + Y parts diluent is a (Y + 1)-fold dilution, so "1:5" and "6X" must agree.
    near(G.toFactor(y, "mix"), y + 1, 1e-12);
    near(G.fromFactor(y + 1, "mix"), y, 1e-12);
    near(G.toFactor(y + 1, "factor"), y + 1, 1e-12);
  }
  // 1:5 by parts: 20 uL of stock in 120 uL total is a 6X factor and agrees with C1V1.
  const r = XK.solutions.dilution({ c1: 600, c1Unit: "µM", v1: 20e-6, c2: null, c2Unit: "µM", v2: 120e-6 });
  near(r.factor, 6, 1e-9); near(r.c2 / 1e-6, 100, 1e-6, "600 uM / 6 = 100 uM");
});

test("two-step intermediate dilution reproduces the overall factor", () => {
  // A 1:1000 dilution into 100 uL needs 0.1 uL of stock, so it has to go through a working stock.
  const plan = XK.guard.twoStepPlan(100, 1000);
  assert.ok(plan, "a plan exists");
  near(plan.intermediate * plan.step2Factor, 1000, 1e-6, "step 1 factor x step 2 factor = overall factor");
  near(plan.working.total / plan.working.stock, plan.intermediate, 1e-9);
  near(plan.final.total / plan.final.take, plan.step2Factor, 1e-9);
  for (const v of [plan.working.stock, plan.working.diluent, plan.final.take, plan.final.diluent]) assert.ok(v >= 2 - 1e-9, "every pipetting step is at least 2 uL");
  // The 10 uL taken into the next tube carries exactly one tenth of the concentration.
  const serial = XK.solutions.serialDilution({ stock: 1, factor: 10, steps: 3, volume: 1e-3 });
  near(serial[2].conc, 1e-3, 1e-12); near(serial[0].transfer, 1e-4, 1e-12); near(serial[0].diluent, 9e-4, 1e-12);
});

test("molarity and hydrate molecular weight", () => {
  // Standard atomic weights, summed here and not read from the library.
  const Cu = 63.546, S = 32.06, O = 15.999, H = 1.008;
  const anhydrous = Cu + S + 4 * O, water = 2 * H + O;
  const hydrate = anhydrous + 5 * water;
  const m = XK.chem.molecularWeight("CuSO4·5H2O");
  near(m.mw, hydrate, 1e-6); near(m.anhydrousMW, anhydrous, 1e-6);
  // Weighing 0.1 M in 500 mL: the hydrate weighs more than the anhydrous salt by the ratio of the masses.
  const gHyd = XK.chem.massFor({ mw: m.mw, molar: 0.1, litres: 0.5 }), gAn = XK.chem.massFor({ mw: m.anhydrousMW, molar: 0.1, litres: 0.5 });
  near(gHyd, 0.05 * hydrate, 1e-6); near(gHyd / gAn, hydrate / anhydrous, 1e-9);
  // 1 M NaCl, 0.5 L: 29.22 g (58.44 g/mol).
  near(XK.chem.molecularWeight("NaCl").mw, 22.990 + 35.45, 1e-6);
  const mol = XK.solutions.molarity({ mass: null, volume: 0.5, conc: 1, mw: 58.44 });
  near(mol.mass, 29.22, 1e-9);
});

// ---------------------------------------------------------------------------------------------
// qPCR quantification
// ---------------------------------------------------------------------------------------------
test("2^-ddCt (Livak) on a hand-computed dataset", () => {
  // Control: target 25, reference 20 (dCt 5). Treated: target 22, reference 20 (dCt 2). ddCt -3, fold 8.
  const r = XK.qpcrFold.analyze({ control: { target: [25, 25, 25], refs: [[20, 20, 20]] }, treated: { target: [22, 22, 22], refs: [[20, 20, 20]] }, eff: null });
  near(r.ddCt, -3, 1e-5); near(r.fold, 8, 1e-5);
  // A reference that moves with the sample cancels: a 1.5-cycle shift in both genes is no change.
  const same = XK.qpcrFold.analyze({ control: { target: [25, 25], refs: [[20, 20]] }, treated: { target: [26.5, 26.5], refs: [[21.5, 21.5]] }, eff: null });
  near(same.fold, 1, 1e-5);
});

test("Pfaffl efficiency-corrected ratio", () => {
  // Pfaffl (2001): ratio = E_target^(dCt_target) / E_ref^(dCt_ref), dCt = control minus treated.
  const Et = 1.9, Er = 2.0;
  const r = XK.qpcrFold.analyze({ control: { target: [25, 25, 25], refs: [[20, 20, 20]] }, treated: { target: [22.5, 22.5, 22.5], refs: [[20.5, 20.5, 20.5]] }, eff: { target: Et, refs: [Er] } });
  const expected = Math.pow(Et, 25 - 22.5) / Math.pow(Er, 20 - 20.5);
  near(r.fold, expected, 1e-5 * expected, "Pfaffl ratio");
  // With both efficiencies at 2 the Pfaffl ratio is the Livak value.
  const e2 = XK.qpcrFold.analyze({ control: { target: [25, 25], refs: [[20, 20]] }, treated: { target: [22.5, 22.5], refs: [[20.5, 20.5]] }, eff: { target: 2, refs: [2] } });
  near(e2.fold, Math.pow(2, 25 - 22.5 - (20 - 20.5)), 1e-5);
  // Efficiency from a standard-curve slope: E = 10^(-1/slope); a slope of -3.3219 is 100 percent.
  near(XK.qpcrFold.effFromSlope(-1 / Math.log10(2)), 100, 1e-6);
  near(XK.qpcrFold.effFromSlope(-3.58), (Math.pow(10, 1 / 3.58) - 1) * 100, 1e-9);
});

// ---------------------------------------------------------------------------------------------
// Flow cytometry QC
// ---------------------------------------------------------------------------------------------
test("Stain Index = (median pos - median neg) / (2 x rSD neg)", () => {
  // Negative: 8..12, median 10, MAD 1, rSD = 1.4826 x 1. Positive median 100.
  const neg = [8, 9, 10, 11, 12], pos = [98, 99, 100, 101, 102];
  const col = Float64Array.from([...neg, ...pos]);
  const inMask = Uint8Array.from([...neg.map(() => 0), ...pos.map(() => 1)]);
  const expected = (100 - 10) / (2 * 1.4826 * 1);
  near(XK.fcsGate.stainIndex(col, inMask, null), expected, 1e-6);
  // Scaling both populations by the same factor leaves the index unchanged.
  near(XK.fcsGate.stainIndex(col.map((v) => v * 37), inMask, null), expected, 1e-6);
  // A wider negative lowers the index in proportion.
  const wide = Float64Array.from([6, 8, 10, 12, 14, ...pos]);
  near(XK.fcsGate.stainIndex(wide, inMask, null), 90 / (2 * 1.4826 * 2), 1e-6);
});

test("spillover matrix inversion is exact", () => {
  const inv = XK.fcs.invert([[1, 0.1], [0.2, 1]]);
  const det = 1 - 0.1 * 0.2;
  near(inv[0][0], 1 / det, 1e-12); near(inv[0][1], -0.1 / det, 1e-12);
  near(inv[1][0], -0.2 / det, 1e-12); near(inv[1][1], 1 / det, 1e-12);
  // M x M^-1 = I on a 4 x 4 matrix with off-diagonal spill.
  const M = [[1, 0.12, 0.01, 0], [0.05, 1, 0.2, 0.01], [0, 0.08, 1, 0.15], [0.02, 0, 0.03, 1]];
  const Minv = XK.fcs.invert(M);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0; for (let k = 0; k < 4; k++) s += M[i][k] * Minv[k][j];
    near(s, i === j ? 1 : 0, 1e-6, `(M x M^-1)[${i}][${j}]`);
  }
  assert.equal(XK.fcs.invert([[1, 2], [2, 4]]), null, "a singular matrix is refused");
});

// ---------------------------------------------------------------------------------------------
// Standard curve and four-parameter logistic
// ---------------------------------------------------------------------------------------------
test("4PL recovers the parameters of noise-free data", () => {
  const truth = { bottom: 2, top: 98, mid: 10, hill: 1.5 };
  const xs = [0.01, 0.1, 1, 10, 100, 1000, 1e4];
  const ys = xs.map((x) => truth.bottom + (truth.top - truth.bottom) / (1 + Math.pow(truth.mid / x, truth.hill)));
  const f = XK.stats.fit4PL(xs, ys);
  near(f.bottom, truth.bottom, 1e-4); near(f.top, truth.top, 1e-4); near(f.mid, truth.mid, 1e-4 * truth.mid); near(f.hill, truth.hill, 1e-5);
  near(f.r2, 1, 1e-9);
  // The plate-reader fit uses its own parametrisation (a = bottom, b = hill, c = mid, d = top).
  const p = XK.plateAnalysis.fourPLFit(xs, ys);
  near(p.a, truth.bottom, 1e-4); near(p.d, truth.top, 1e-4); near(p.c, truth.mid, 1e-4 * truth.mid); near(p.b, truth.hill, 1e-5);
  // A decreasing curve (inhibition) is recovered the same way.
  const dec = xs.map((x) => 100 + (5 - 100) / (1 + Math.pow(50 / x, 1)));
  const g = XK.stats.fit4PL(xs, dec);
  near(g.mid, 50, 1e-3); assert.ok(g.decreasing);
});

test("linear standard curve recovers slope and intercept, and inverts exactly", () => {
  const xs = [0, 0.125, 0.25, 0.5, 1, 2], ys = xs.map((x) => 0.93 * x + 0.08);
  const f = XK.stats.linfit(xs, ys);
  near(f.slope, 0.93, 1e-12); near(f.intercept, 0.08, 1e-12); near(f.r2, 1, 1e-12);
  near(f.inverse(0.93 * 0.7 + 0.08), 0.7, 1e-9);
});

// ---------------------------------------------------------------------------------------------
// Bench arithmetic: centrifuge, cell counting and seeding, master mix, buffer pH
// ---------------------------------------------------------------------------------------------
test("RCF from rpm: 1.118e-5 x r x rpm^2, and back", () => {
  // The constant is (2 pi / 60)^2 / 980.665 cm s^-2, derived here and not read from the library.
  const k = Math.pow((2 * Math.PI) / 60, 2) / 980.665;
  near(k, 1.118e-5, 2e-8, "the constant");
  near(XK.bench.rpmToRcf(10000, 10), 11180, 1e-6, "10 cm at 10,000 rpm");
  near(XK.bench.rpmToRcf(3000, 8.4), 1.118e-5 * 8.4 * 9e6, 1e-9);
  near(XK.bench.rcfToRpm(XK.bench.rpmToRcf(4500, 15.2), 15.2), 4500, 1e-9, "round trip");
});

test("hemocytometer count and seeding volumes (hemocytometer arithmetic by hand)", () => {
  // 200 live and 20 dead cells in 4 large squares, 1:1 trypan blue (dilution 2): 50 per square x 2 x 10^4.
  const c = XK.bench.hemocytometer({ live: 200, dead: 20, squares: 4, dilution: 2 });
  near(c.liveMl, 1e6, 1e-6); near(c.totalMl, 1.1e6, 1e-6); near(c.viability, (200 / 220) * 100, 1e-9);
  // 24 wells x 1e5 cells in 0.5 mL, 10% extra, from a 1e6 cells/mL suspension.
  const s = XK.bench.seeding({ cellsPerMl: 1e6, cellsPerWell: 1e5, wells: 24, volumePerWell: 0.5, extraPct: 10 });
  near(s.totalCells, 2.64e6, 1e-3); near(s.totalVolume, 13.2, 1e-9); near(s.suspension, 2.64, 1e-9); near(s.medium, 13.2 - 2.64, 1e-9);
});

test("PCR master mix with overage", () => {
  const r = XK.bench.masterMix({ components: [{ name: "2X mix", perRxn: 12.5 }, { name: "F", perRxn: 1 }, { name: "R", perRxn: 1 }], reactions: 10, extraPct: 10, rxnVolume: 25, templateVolume: 2 });
  near(r.reactionsWithExtra, 11, 1e-9);
  near(r.mixPerRxn, 23, 1e-9);
  near(r.mixTotal, 253, 1e-9);
});

test("buffer recipe follows Henderson-Hasselbalch and the temperature shift of the pKa", () => {
  const tris = XK.solutions.BUFFERS.find((b) => /tris/i.test(b.id));
  const pKa = tris.pKa[tris.useIndex || 0], d = tris.dpKadT[tris.useIndex || 0];
  const r = XK.solutions.bufferRecipe({ buffer: tris, pH: 8, totalMolar: 0.05, volumeML: 1000, prepTempC: 22, useTempC: 4 });
  const ratio = Math.pow(10, 8 - (pKa + d * (22 - 25)));
  near(r.ratio, ratio, 1e-9, "base : acid");
  near(r.base.moles / r.acid.moles, ratio, 1e-9);
  near(r.base.moles + r.acid.moles, 0.05, 1e-12, "total moles in 1 L");
  // The weighed ratio is fixed; the pH at the use temperature moves with the pKa only.
  near(r.pHAtUse, pKa + d * (4 - 25) + Math.log10(ratio), 1e-9);
  near(XK.solutions.bufferPH({ buffer: tris, molesAcid: 1, molesBase: 1, tempC: 25 }), pKa, 1e-12, "pH = pKa at equal amounts");
});
