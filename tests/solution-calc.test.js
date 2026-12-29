/* Working-solution calculators: arithmetic, Bench Notes card, overage factor, and page wiring. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const holder = {};
new Function("globalThis", fs.readFileSync(path.join(root, "js/lib/solution-calc.js"), "utf8"))(holder);
const S = holder.XK.solcalc;
const IDS = ["complete-media", "freezing-medium", "ripa-lysis", "pfa-fixative", "facs-buffer", "antibiotic-working", "lb-agar-plates", "detergent-stock"];

test("complete media: 10% FBS + 1% Pen-Strep removes 55 mL from a 500 mL bottle", () => {
  const r = S.completeMedia({ mode: "bottle", bottle: 500, fbs: 10, ps: 1, base: "DMEM" });
  assert.strictEqual(r.primary.value, "55 mL");
  assert.ok(r.table.rows.some((x) => x[2] === "50 mL"));
});
test("freezing medium: 10 vials x 1 mL with overage is 11 mL, 9.9 mL FBS and 1.1 mL DMSO", () => {
  const r = S.freezing({ preset: "fbs90", vials: 10, perVial: 1, overage: 1.1 });
  assert.strictEqual(r.primary.value, "11 mL");
  assert.deepStrictEqual(r.table.rows.slice(0, 2).map((x) => x[2]), ["9.9 mL", "1.1 mL"]);
});
test("RIPA: 6 x 150 uL with overage has 9.9 uL of each 100X additive", () => {
  const r = S.ripa({ samples: 6, perSample: 150, overage: 1.1, pmsf: true, protease: true, phosphatase: true, cocktailX: 100 });
  assert.strictEqual(r.table.rows[1][1], "9.9 \u00b5L");
  assert.strictEqual(r.table.rows[0][1], "960 \u00b5L");
});
test("PFA: 4% from 16% in 50 mL is 12.5 mL; powder is 2 g; target above stock is an error", () => {
  assert.strictEqual(S.pfa({ mode: "ampoule", stock: 16, target: 4, vol: 50, overage: 1 }).primary.value, "12.5 mL");
  assert.strictEqual(S.pfa({ mode: "powder", target: 4, vol: 50, overage: 1 }).primary.value, "2 g");
  assert.ok(S.pfa({ mode: "ampoule", stock: 16, target: 20, vol: 50, overage: 1 }).error);
});
test("FACS buffer: 2% FBS and 2 mM EDTA in 500 mL", () => {
  const r = S.facs({ vol: 500, protein: "fbs", proteinPct: 2, edta: 2, overage: 1 });
  assert.deepStrictEqual(r.table.rows.map((x) => x[2]).slice(0, 3), ["488 mL", "10 mL", "2 mL"]);
});
test("antibiotic: 100 mg/mL ampicillin to 100 ug/mL in 500 mL is 500 uL; potency scales the powder", () => {
  const a = { drug: "amp", stock: 100, work: 100, stockVol: 10, mediumVol: 500 };
  assert.ok(S.antibiotic(a).rows[1][1].startsWith("500 \u00b5L"));
  assert.ok(S.antibiotic(Object.assign({}, a, { potency: 50 })).rows[0][1].startsWith("2 g"));
});
test("LB agar: 20 plates of 25 mL with overage is 550 mL and 8.25 g agar", () => {
  const r = S.lbAgar({ mode: "plates", plates: 20, mlPerPlate: 25, overage: 1.1, lbType: "lennox", agarPct: 1.5, abxStock: 100, work: 100 });
  assert.strictEqual(r.primary.value, "550 mL");
  assert.ok(r.table.rows.some((x) => x[0] === "Agar" && x[2] === "8.25 g"));
  assert.ok(r.rows[0][1].startsWith("550 \u00b5L"));
});
test("detergent: SDS is w/v only, liquids support v/v with a weight equivalent", () => {
  const sds = S.detergent({ det: "sds", pct: 10, vol: 100, basis: "vv" });
  assert.strictEqual(sds.primary.value, "10 g");
  assert.ok(sds.alerts.length === 1);
  const tx = S.detergent({ det: "triton", pct: 10, vol: 100, basis: "vv" });
  assert.strictEqual(tx.primary.value, "10 mL");
  assert.ok(tx.rows[0][1].startsWith("10.7 g"));
});
test("every calculator result carries Bench Notes and the warm closing line", () => {
  const rs = [S.completeMedia({ mode: "bottle", bottle: 500, fbs: 10, ps: 1 }), S.freezing({ preset: "fbs90", vials: 2, perVial: 1, overage: 1 }),
    S.ripa({ samples: 2, perSample: 100, overage: 1, pmsf: true }), S.pfa({ mode: "powder", target: 4, vol: 50, overage: 1 }),
    S.facs({ vol: 100, protein: "bsa", proteinPct: 0.5, edta: 2, overage: 1 }), S.antibiotic({ drug: "kan", stock: 50, work: 50, stockVol: 5, mediumVol: 100 }),
    S.lbAgar({ mode: "broth", broth: 100, overage: 1, lbType: "miller" }), S.detergent({ det: "tween", pct: 10, vol: 50, basis: "wv" })];
  for (const r of rs) { assert.ok(r.benchNotes.length >= 3); assert.match(r.closing, /Wishing you clean results/); }
});
test("the eight pages exist, are indexed and linked both ways", () => {
  const seo = JSON.parse(fs.readFileSync(path.join(root, "seo/tools.json"), "utf8"));
  const sitemap = fs.readFileSync(path.join(root, "sitemap.xml"), "utf8");
  for (const id of IDS) {
    const html = fs.readFileSync(path.join(root, id + "-calculator.html"), "utf8");
    assert.ok(!html.includes("noindex"), id);
    assert.ok(sitemap.includes("/" + id + "-calculator<"), id + " in sitemap");
    for (const r of seo[id].related) assert.ok(seo[r].related.includes(id), id + " <-> " + r);
  }
  const ui = fs.readFileSync(path.join(root, "js/ui.js"), "utf8");
  assert.ok(ui.includes("Bench Notes & Friendly Reminders") && ui.includes("+10% Pipetting Overage"));
});

test("primer resuspension: 25 nmol to 100 uM takes 250 uL; A260 converts through the molecular weight", () => {
  const r = S.primerResuspension({ mode: "resuspend", amount: 25, unit: "nmol", stock: 100, work: 10, workVol: 100, diluent: "te" });
  assert.ok(r.primary.value.startsWith("250 \u00b5L"));
  assert.ok(r.rows[2][1].startsWith("10 \u00b5L stock"));
  const ug = S.primerResuspension({ mode: "resuspend", amount: 100, unit: "ug", stock: 100, length: 20 });   // 100 ug / 6180 g/mol = 16.18 nmol
  assert.ok(ug.primary.value.startsWith("162 \u00b5L"));
  const a = S.primerResuspension({ mode: "a260", a260: 0.25, dil: 100, length: 20 });
  assert.strictEqual(a.primary.value, "133.5 \u00b5M");
});
test("A280 concentration follows Beer-Lambert with the molecular weight", () => {
  const r = S.a280({ a280: 0.5, path: 1, dil: 1, source: "reduced", extRed: 21890, mw: 26900 });
  assert.strictEqual(r.primary.value, "0.614 mg/mL");
  assert.ok(S.a280({ a280: 0.5, source: "manual", extManual: NaN, mw: 1000 }).empty);
});
test("recipe pages: new recipes, scaler script, bench notes and the six upgraded pages", () => {
  for (const f of ["sodium-deoxycholate-10-percent-recipe.html", "ip-lysis-buffer-recipe.html"]) {
    const html = fs.readFileSync(path.join(root, f), "utf8");
    assert.ok(html.includes("bench-notes") && html.includes("js/recipe-scale.js"), f);
  }
  const must = { "ripa-lysis-buffer-recipe.html": "10X RIPA", "ponceau-s-stain-recipe.html": "destain", "coomassie-brilliant-blue-stain-recipe.html": "G-250",
    "western-transfer-buffer-10x-recipe.html": "Semi-dry", "sds-page-running-buffer-10x-recipe.html": "HCl", "freezing-medium-10-dmso-recipe.html": "37" };
  for (const [f, term] of Object.entries(must)) {
    const html = fs.readFileSync(path.join(root, f), "utf8");
    assert.ok(html.toLowerCase().includes(term.toLowerCase()) && html.includes("Bench Notes"), f);
  }
  for (const id of ["primer-resuspension"]) assert.ok(fs.readFileSync(path.join(root, "sitemap.xml"), "utf8").includes("/" + id + "-calculator<"));
});
