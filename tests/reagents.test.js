/* Reagent library behind the molecular weight tool: formulas against published weights, name resolution, hydrates, purity, weighing tips. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Chem = require("../js/lib/chem.js");
const R = require("../js/lib/reagents.js");

const mw = (f) => Chem.molecularWeight(f).mw;
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ""} expected ${b}, got ${a}`);

test("library formulas weigh what the published molar masses say", () => {
  const known = { "Tris base": 121.14, "EDTA free acid": 292.24, HEPES: 238.30, SDS: 288.38, DTT: 154.25, IPTG: 238.30,
    Glucose: 180.16, Sucrose: 342.30, "Sodium chloride": 58.44, "Tris-HCl": 157.60, EGTA: 380.35, CHAPS: 614.88, MOPS: 209.26, Glycine: 75.07 };
  for (const [name, v] of Object.entries(known)) {
    const e = R.LIBRARY.find((x) => x.name === name);
    assert.ok(e, name);
    close(mw(e.formula), v, 0.06, name);
  }
  const hyd = [["cacl2", 2, 147.01], ["cacl2", 6, 219.08], ["mgcl2", 6, 203.30], ["cuso4", 5, 249.69], ["na2hpo4", 7, 268.07], ["na2hpo4", 12, 358.14],
    ["edta-na2", 2, 372.24], ["glucose", 1, 198.17], ["mgso4", 7, 246.47], ["naoac", 3, 136.08], ["feso4", 7, 278.01]];
  for (const [id, n, v] of hyd) close(mw(R.formulaFor(R.LIBRARY.find((x) => x.id === id), n)), v, 0.06, id + "·" + n);
});

test("every entry parses, ids and names are unique, every category is used", () => {
  const ids = new Set();
  for (const e of R.LIBRARY) {
    assert.ok(!ids.has(e.id), e.id); ids.add(e.id);
    assert.ok(R.CATEGORIES.includes(e.category), e.id);
    assert.ok(e.waters.includes(e.def), e.id + " default is one of its hydrate states");
    assert.ok(e.waters.includes(0), e.id + " offers the anhydrous form");
    for (const n of e.waters) assert.ok(mw(R.formulaFor(e, n)) > 0);
  }
  for (const c of R.CATEGORIES) assert.ok(R.LIBRARY.filter((e) => e.category === c).length >= 6, c);
});

test("bench names resolve to the formulas in the request", () => {
  const f = (t) => R.resolve(t).formula;
  assert.equal(f("Tris"), "C4H11NO3");
  assert.equal(f("tris base"), "C4H11NO3");
  assert.equal(f("EDTA"), "C10H16N2O8");
  assert.equal(f("HEPES"), "C8H18N2O4S");
  assert.equal(f("sds"), "C12H25NaO4S");
  assert.equal(f("DTT"), "C4H10O2S2");
  assert.equal(f("IPTG"), "C9H18O5S");
  assert.equal(f("Glucose"), "C6H12O6");
  assert.equal(f("sucrose"), "C12H22O11");
  assert.equal(f("EDTA-Na2"), "C10H14N2Na2O8\u00B72H2O");
  assert.equal(R.badgeText(R.resolve("Tris")), "Tris base \u00B7 C4H11NO3");
  assert.equal(R.resolve("not a reagent"), null);
});

test("a typed formula is taken literally and keeps its hydrate state", () => {
  let r = R.resolve("CaCl2");
  assert.equal(r.entry.id, "cacl2"); assert.equal(r.waters, 0); assert.equal(r.formula, "CaCl2");
  r = R.resolve("CaCl2.2H2O"); assert.equal(r.waters, 2); assert.equal(r.formula, "CaCl2\u00B72H2O");
  r = R.resolve("MgCl2\u00B76H2O"); assert.equal(r.waters, 6);
  r = R.resolve("NaH2PO4*H2O"); assert.equal(r.waters, 1);
  assert.equal(R.badgeText(R.resolve("MgCl2\u00B76H2O")), "Magnesium chloride hexahydrate \u00B7 MgCl2\u00B76H2O");
  // A name picks the usual bottle; the switch can still change it.
  assert.equal(R.resolve("magnesium chloride").waters, 6);
});

test("hydrate states exist for the compounds the switcher is for", () => {
  const w = (id) => R.LIBRARY.find((e) => e.id === id).waters;
  assert.deepEqual(w("cacl2"), [0, 2, 6]);
  assert.deepEqual(w("mgcl2"), [0, 6]);
  assert.deepEqual(w("cuso4"), [0, 5]);
  assert.deepEqual(w("na2hpo4"), [0, 2, 7, 12]);
  assert.deepEqual(w("edta-na2"), [0, 2]);
  assert.equal(R.hydrateName(6), "hexahydrate"); assert.equal(R.hydrateName(0), "");
});

test("purity adjusts the mass to weigh: theoretical / (purity / 100)", () => {
  close(R.adjustForPurity(1, 100), 1, 1e-12);
  close(R.adjustForPurity(1, 98), 1 / 0.98, 1e-12);
  close(R.adjustForPurity(2.5, 50), 5, 1e-12);
  for (const bad of [0, -5, 101, NaN]) assert.throws(() => R.adjustForPurity(1, bad), /Purity/);
});

test("weighing tips switch at 10 mg and 50 g", () => {
  assert.equal(R.weighingTip(0.0099), "low");
  assert.equal(R.weighingTip(0.01), null);
  assert.equal(R.weighingTip(50), null);
  assert.equal(R.weighingTip(50.01), "high");
  assert.equal(R.weighingTip(0), null);
});

test("the library carries no commercial names", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "js/lib/reagents.js"), "utf8");
  assert.ok(!/trizma|sigma|merck|thermo|gibco/i.test(src));
});
