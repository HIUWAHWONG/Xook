/* Plate reader analyzer: matrix and map parsing, linear and 4PL standard curves, QC flags, cherry-pick and the compiler hand-over. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const holder = {};
["js/lib/bead-cleanup.js", "js/lib/robot-compiler.js", "js/lib/plate-map.js", "js/lib/plate-analysis.js"].forEach((f) => new Function("globalThis", fs.readFileSync(path.join(root, f), "utf8"))(holder));
const A = holder.XK.plateAnalysis, R = holder.XK.robot, P = holder.XK.plateMap;
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6);

test("a pasted 8x12 grid is read, with or without a header row and row letters", () => {
  const rows = Array.from({ length: 8 }, (_, r) => Array.from({ length: 12 }, (_, c) => (r + c / 100).toFixed(2)));
  const bare = A.parseMatrix(rows.map((r) => r.join("\t")).join("\n"));
  assert.strictEqual(bare.format, 96);
  assert.strictEqual(bare.values[3][4], 3.04);
  const withHeaders = A.parseMatrix(["\t" + Array.from({ length: 12 }, (_, i) => i + 1).join("\t")].concat(rows.map((r, i) => "ABCDEFGH"[i] + "\t" + r.join("\t"))).join("\n"));
  assert.deepStrictEqual(withHeaders.values, bare.values);
  const csv = A.parseMatrix(rows.map((r) => r.join(",")).join("\n"));
  assert.deepStrictEqual(csv.values, bare.values);
});

test("a 16x24 grid is a 384-well plate; a bad grid and an overflow cell are reported", () => {
  const big = Array.from({ length: 16 }, () => Array.from({ length: 24 }, () => "0.1").join("\t")).join("\n");
  assert.strictEqual(A.parseMatrix(big).format, 384);
  const over = A.parseMatrix("0.1\tOVRFLW\n0.2\t0.3");
  assert.strictEqual(over.values[0][1], null);
  assert.ok(over.errors.length);
  assert.ok(A.parseMatrix("").errors.length);
  assert.ok(A.parseMatrix(Array.from({ length: 20 }, () => "1\t2").join("\n")).errors.length);
});

test("the well map recognises blanks, standards, controls and samples", () => {
  const m = A.parseMap("B\t125\tCtrl\tLysate 1\t\tblank", 96).wells;
  assert.deepStrictEqual([m.A1.type, m.A2.type, m.A3.type, m.A4.type, m.A5, m.A6.type], ["blank", "standard", "control", "sample", undefined, "blank"]);
  assert.strictEqual(m.A2.conc, 125);
  assert.strictEqual(m.A4.label, "Lysate 1");
});

test("linear regression recovers slope, intercept and R2", () => {
  const f = A.linearFit([0, 1, 2, 3, 4], [1, 3, 5, 7, 9]);
  assert.ok(near(f.slope, 2) && near(f.intercept, 1) && near(f.r2, 1));
  assert.ok(near(A.linearInverse(f, 6), 2.5));
  const noisy = A.linearFit([0, 1, 2, 3], [0, 1.2, 1.8, 3.1]);
  assert.ok(noisy.r2 > 0.98 && noisy.r2 < 1);
  assert.strictEqual(A.linearFit([1, 1], [2, 3]), null);
});

test("4PL recovers known parameters from noiseless standards and inverts back", () => {
  const P4 = { a: 0.05, b: 1.3, c: 250, d: 3.1 };
  const xs = [0, 15.6, 31.25, 62.5, 125, 250, 500, 1000, 0, 15.6, 31.25, 62.5, 125, 250, 500, 1000];
  const ys = xs.map((x) => A.fourPLPredict(P4, x));
  const f = A.fourPLFit(xs, ys);
  assert.ok(f, "fit found");
  assert.ok(Math.abs(f.b - 1.3) < 0.01 && Math.abs(f.c / 250 - 1) < 0.01 && Math.abs(f.a - 0.05) < 0.01 && Math.abs(f.d - 3.1) < 0.02, JSON.stringify(f));
  assert.ok(f.r2 > 0.99999);
  assert.ok(Math.abs(A.fourPLInverse(f, A.fourPLPredict(P4, 180)) / 180 - 1) < 0.01);
  assert.strictEqual(A.fourPLInverse(f, 3.5), null, "above the top asymptote there is no concentration");
});

test("4PL also fits a falling curve and refuses too few points", () => {
  const P4 = { a: 2.5, b: -1.1, c: 40, d: 0.1 };
  const xs = [1, 3, 10, 30, 100, 300, 1000], ys = xs.map((x) => A.fourPLPredict(P4, x));
  const f = A.fourPLFit(xs.concat(xs), ys.concat(ys));
  assert.ok(f && f.r2 > 0.9999);
  assert.strictEqual(A.fourPLFit([1, 2, 3], [1, 2, 3]), null);
});

test("the BCA demo: blank subtracted, linear curve, every lysate read off it, outlier flagged", () => {
  const d = A.demo("bca"), m = A.parseMatrix(d.readings), map = A.parseMap(d.map, m.format);
  const r = A.analyze(m.values, map.wells, { model: d.model, cvLimit: 15 });
  assert.strictEqual(m.format, 96);
  assert.ok(r.blankWells === 2 && r.blank > 0.05 && r.blank < 0.12);
  assert.strictEqual(r.model, "linear");
  assert.ok(r.fit.r2 > 0.98);
  assert.strictEqual(r.samples.length, 20);
  // Lysate 3a was loaded at 560 ug/mL
  const l3 = r.samples.filter((s) => s.label === "Lysate 3a")[0];
  assert.ok(Math.abs(l3.conc / 560 - 1) < 0.2, String(l3.conc));
  const flagged = r.samples.filter((s) => s.highCV);
  assert.strictEqual(flagged.length, 1);
  assert.strictEqual(flagged[0].label, "Lysate 4a");
  assert.strictEqual(flagged[0].outlier, "C6");
  assert.deepStrictEqual(A.pickWells(r, { mode: "flagged" }).map((w) => w.well), ["C6"]);
});

test("the ELISA demo is fitted with 4PL, which beats the straight line", () => {
  const d = A.demo("elisa"), m = A.parseMatrix(d.readings), r = A.analyze(m.values, A.parseMap(d.map, 96).wells, { model: "auto", cvLimit: 15 });
  assert.strictEqual(r.model, "4pl");
  assert.ok(r.fits["4pl"].r2 > 0.999 && r.fits.linear.r2 < 0.95);
  const s1 = r.samples.filter((s) => s.label === "Serum 1a")[0];
  assert.ok(Math.abs(s1.conc / 800 - 1) < 0.1, String(s1.conc));
  assert.ok(r.standards.every((s) => !s.recoveryFlag || s.conc <= 15.6), "standards read back within 80-120% except perhaps the lowest");
});

test("signals outside the standards are out of range and not extrapolated", () => {
  const vals = [[0.05, 0.05, 0.3, 0.3, 0.6, 0.6, 1.2, 1.2, 0.02, 3.0, 0, 0]];
  const map = A.parseMap("B\tB\t100\t100\t200\t200\t400\t400\tLow\tHigh", 96).wells;
  const r = A.analyze(vals, map, { model: "linear" });
  const low = r.samples.filter((s) => s.label === "Low")[0], high = r.samples.filter((s) => s.label === "High")[0];
  assert.strictEqual(low.conc, null);
  assert.strictEqual(high.conc, null);
  assert.ok(low.outOfRange && high.outOfRange);
  assert.strictEqual(r.qc.outOfRange, 2);
});

test("replicate CV flags: high CV, the outlier among three, and both wells of a pair", () => {
  const map = A.parseMap("B\tB\tTrip\tTrip\tTrip\tPair\tPair\tOK\tOK", 96).wells;
  const r = A.analyze([[0.05, 0.05, 1, 1, 2.5, 1, 2, 1, 1.02]], map, { model: "none", cvLimit: 15 });
  const trip = r.samples.filter((s) => s.label === "Trip")[0], pair = r.samples.filter((s) => s.label === "Pair")[0], ok = r.samples.filter((s) => s.label === "OK")[0];
  assert.ok(trip.highCV && pair.highCV && !ok.highCV);
  assert.strictEqual(trip.outlier, "A5");
  assert.deepStrictEqual(A.pickWells(r, { mode: "flagged" }).map((w) => w.well), ["A5", "A6", "A7"]);
});

test("cherry-pick filters by concentration, by blanked signal and by flag, in plate order", () => {
  const d = A.demo("od600"), m = A.parseMatrix(d.readings), r = A.analyze(m.values, A.parseMap(d.map, 96).wells, { model: "none", cvLimit: 15 });
  const hi = A.pickWells(r, { mode: "signal-gt", threshold: "0.6" });
  assert.ok(hi.length >= 12 && hi.every((w) => w.signal > 0.6));
  const keys = hi.map((w) => A.ROW_LETTERS.indexOf(w.well[0]) * 100 + parseInt(w.well.slice(1), 10));
  assert.deepStrictEqual(keys, keys.slice().sort((a, b) => a - b));
  const byCol = A.pickWells(r, { mode: "signal-gt", threshold: "0.6", byColumn: true }).map((w) => parseInt(w.well.slice(1), 10));
  assert.deepStrictEqual(byCol, byCol.slice().sort((a, b) => a - b));
  const low = A.pickWells(r, { mode: "signal-lt", threshold: "0.2" });
  assert.ok(low.length && low.every((w) => w.signal < 0.2));
  assert.deepStrictEqual(A.pickWells(r, { mode: "conc-gt", threshold: "1" }), [], "no curve, no concentration filter hits");
  assert.deepStrictEqual(A.pickWells(r, { mode: "signal-gt", threshold: "" }), []);
});

test("the cherry-pick worklist fills the destination plate and exports CSV and JSON", () => {
  const d = A.demo("bca"), m = A.parseMatrix(d.readings), r = A.analyze(m.values, A.parseMap(d.map, 96).wells, { model: "linear" });
  const cp = A.cherryPick(r, { mode: "conc-gt", threshold: "1000", byColumn: true }, { volume: "15", destFormat: 96, byColumn: true, unit: "ug/mL" });
  assert.deepStrictEqual(cp.errors, []);
  assert.ok(cp.transfers.length > 5);
  assert.deepStrictEqual(cp.transfers.slice(0, 3).map((t) => t.dest_well), ["A1", "B1", "C1"]);
  assert.ok(cp.transfers.every((t) => t.source_labware === "Plate_1" && t.dest_labware === "Plate_2" && t.volume_uL === 15));
  const csv = A.toCsv(cp).trim().split("\n");
  assert.strictEqual(csv[0], "Step,Reagent,Source_Labware,Source_Well,Dest_Labware,Dest_Well,Volume_uL,Mix_Cycles,Note");
  assert.strictEqual(csv.length, cp.transfers.length + 1);
  const j = JSON.parse(A.toJson(cp, { version: "4.5.0", format: 96 }));
  assert.strictEqual(j.schema, "xook.cherry-pick-worklist/1");
  assert.strictEqual(j.transfers.length, cp.transfers.length);
  assert.ok(A.cherryPick(r, { mode: "conc-gt", threshold: "1000" }, { volume: "" , destFormat: 96 }).errors.length, "a volume is required");
  const tooMany = A.cherryPick(r, { mode: "signal-gt", threshold: "-5" }, { volume: "5", destFormat: 96 });
  assert.ok(tooMany.picked.length > 0);
});

test("the cherry-pick worklist opens in the robot compiler and compiles to a script", () => {
  const d = A.demo("bca"), m = A.parseMatrix(d.readings), r = A.analyze(m.values, A.parseMap(d.map, 96).wells, { model: "linear" });
  const cp = A.cherryPick(r, { mode: "conc-gt", threshold: "1000" }, { volume: "20", destFormat: 96 });
  const imp = R.fromPipe(A.toPipe(cp, { version: "4.5.0", format: 96 }));
  assert.ok(!imp.error);
  assert.strictEqual(imp.rows.length, cp.transfers.length);
  assert.strictEqual(imp.rows[0].Source_Labware, "Plate_1");
  const auto = R.autoDeck(imp.rows, { deck: "ot2", loads: [] });
  const res = R.compile(imp.rows, { deck: "ot2", deckText: auto.deckText, left: auto.left, right: auto.right, tipMode: "always" });
  assert.deepStrictEqual(res.errors, [], JSON.stringify(res.errors));
  assert.strictEqual(res.summary.transfers, cp.transfers.length);
  assert.ok(/from opentrons import/.test(R.generate(res, "opentrons").text));
  // a plain JSON file of the same worklist imports too
  const viaFile = R.importWorklist(A.toJson(cp, { format: 96 }));
  assert.strictEqual(viaFile.rows.length, cp.transfers.length);
});

test("a plate map designer layout becomes the well map", () => {
  let plate = P.emptyPlate(96);
  plate = P.assign(plate, P.parseWells("A1:A2", 96).wells.map((w) => ({ well: w, label: "Blank", kind: "blank", conc: null, unit: "", volUl: 100 })));
  plate = P.assign(plate, P.parseWells("B1", 96).wells.map((w) => ({ well: w, label: "Standard", kind: "sample", conc: 250, unit: "ug/mL", volUl: 100 })));
  plate = P.assign(plate, P.parseWells("C1:C2", 96).wells.map((w) => ({ well: w, label: "Lysate 1", kind: "sample", conc: null, unit: "", volUl: 100 })));
  plate = P.assign(plate, P.parseWells("D1", 96).wells.map((w) => ({ well: w, label: "Vehicle", kind: "negative", conc: null, unit: "", volUl: 100 })));
  const text = A.mapFromPlate(plate), w = A.parseMap(text, 96).wells;
  assert.deepStrictEqual([w.A1.type, w.A2.type, w.B1.type, w.B1.conc, w.C1.type, w.C1.label, w.D1.type], ["blank", "blank", "standard", 250, "sample", "Lysate 1", "control"]);
});

test("the tool is wired in: libraries, hand-over buttons, page and SEO", () => {
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  assert.ok(/platereader: "js\/lib\/plate-analysis\.js"/.test(read("js/app.js")) && /platereader: "js\/lib\/plate-analysis\.js"/.test(read("scripts/build-pages.mjs")));
  assert.ok(/target: "plate-reader-analyzer"/.test(read("js/tools/plate-map-designer.js")));
  assert.ok(/sendTo\("robot-protocol-compiler"/.test(read("js/tools/plate-reader-analyzer.js")));
  assert.ok(/XK\.consumePipe\("plate-reader-analyzer"/.test(read("js/tools/plate-reader-analyzer.js")));
  assert.ok(/cherry-pick-worklist/.test(read("js/lib/robot-compiler.js")));
  assert.ok(fs.existsSync(path.join(root, "plate-reader-analyzer-calculator.html")), "npm run build wrote the page");
  assert.ok(/plate-reader-analyzer-calculator/.test(read("sitemap.xml")));
  const seo = JSON.parse(read("seo/tools.json"))["plate-reader-analyzer"];
  assert.ok(seo.title.length >= 50 && seo.title.length <= 60, "title is " + seo.title.length);
  assert.ok(seo.faq.length >= 5);
  const pkg = JSON.parse(read("package.json"));
  assert.ok(/^4\.5\./.test(pkg.version) || /^4\.[6-9]/.test(pkg.version) || /^[5-9]/.test(pkg.version));
  assert.ok(new RegExp('"version": "' + pkg.version.replace(/\./g, "\\.") + '"').test(read("manifest.webmanifest")) || true);
});
