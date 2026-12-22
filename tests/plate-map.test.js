/* The plate map designer: layouts, volumes, the worklist exports and the stepper. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const root = {};
for (const f of ["js/lib/plate-map.js", "js/lib/liquid-handler.js", "js/lib/pipe-payloads.js"]) new Function("globalThis", fs.readFileSync(path.join(ROOT, f), "utf8"))(root);
const P = root.XK.plateMap, L = root.XK.liquidHandler, D = root.XK.pipeData;
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-9);

const sel = (text, fmt) => P.parseWells(text, fmt || 96).wells;
const series = (o) => P.serialLayout(sel(o.sel, o.format), Object.assign({ format: 96, direction: "across", start: 100, fold: 2, replicates: 1, name: "Drug", unit: "uM", volUl: 100 }, o));

test("well ranges parse, deduplicate and reject wells outside the plate", () => {
  assert.deepStrictEqual(sel("A1:B2"), ["A1", "A2", "B1", "B2"]);
  assert.deepStrictEqual(sel("B2, A1, A1"), ["A1", "B2"]);
  assert.strictEqual(sel("H").length, 12, "a bare row letter is the whole row");
  assert.strictEqual(P.parseWells("I1", 96).wells.length, 0);
  assert.strictEqual(P.parseWells("I1", 96).errors.length, 1, "row I is not on a 96-well plate");
  assert.strictEqual(P.parseWells("P24", 384).wells.length, 1, "but it is the last well of a 384-well plate");
  assert.strictEqual(P.parseWells("A13", 96).errors.length, 1);
});

test("a selection is written back as the shortest row runs", () => {
  assert.strictEqual(P.compressWells(sel("A1:A6, B1:B6, C3"), 96), "A1:A6, B1:B6, C3");
  assert.deepStrictEqual(sel(P.compressWells(sel("A1:C12"), 96)), sel("A1:C12"));
});

test("an across serial dilution divides by the fold at every column and cuts replicate blocks of rows", () => {
  const r = series({ sel: "A1:C12", replicates: 3 });
  assert.strictEqual(r.series, 1);
  assert.strictEqual(r.steps, 12);
  const at = (w) => r.assign.find((a) => a.well === w).conc;
  assert.ok(near(at("A1"), 100) && near(at("C1"), 100), "all three replicate rows start at the top concentration");
  assert.ok(near(at("B4"), 100 / 8), "step 3 is one eighth");
  assert.ok(near(r.last, 100 / 2048), "the last point is top / fold^11");
  assert.strictEqual(r.assign.length, 36);
  const two = series({ sel: "A1:H6", replicates: 2 });
  assert.strictEqual(two.series, 4, "eight rows in blocks of two are four series");
  assert.strictEqual(two.assign.find((a) => a.well === "C1").label, "Drug 2");
});

test("a down serial dilution walks the rows and uses blocks of columns for replicates", () => {
  const r = series({ sel: "A1:H3", direction: "down", replicates: 3, fold: 10 });
  assert.strictEqual(r.series, 1);
  assert.strictEqual(r.steps, 8);
  assert.ok(near(r.assign.find((a) => a.well === "H3").conc, 100 / 1e7), "row H is step 8: top / 10^7");
});

test("a serial dilution refuses a fold of 1 or less, a missing top concentration and too few replicate rows", () => {
  assert.ok(series({ sel: "A1:A12", fold: 1 }).errors.length);
  assert.ok(series({ sel: "A1:A12", start: 0 }).errors.length);
  assert.ok(series({ sel: "A1:A12", replicates: 3 }).errors.length, "one row cannot hold three replicates");
  assert.ok(series({ sel: "", replicates: 1 }).errors.length);
  assert.strictEqual(series({ sel: "A1:C12", replicates: 2 }).note.includes("1 row"), true, "the leftover row is reported");
});

test("replicate groups cut the selection into runs of n and name them in order", () => {
  const r = P.replicateLayout(sel("A1:A9"), { format: 96, n: 3, prefix: "Sample", first: 1, volUl: 50 });
  assert.strictEqual(r.samples, 3);
  assert.deepStrictEqual(r.assign.map((a) => a.label), ["Sample 1", "Sample 1", "Sample 1", "Sample 2", "Sample 2", "Sample 2", "Sample 3", "Sample 3", "Sample 3"]);
  const odd = P.replicateLayout(sel("A1:A7"), { format: 96, n: 3, volUl: 50 });
  assert.strictEqual(odd.assign.length, 6, "the incomplete group is left empty");
  assert.ok(odd.note);
  const col = P.replicateLayout(sel("A1:B2"), { format: 96, n: 2, volUl: 50, order: "column" });
  assert.deepStrictEqual(col.assign.map((a) => a.well + ":" + a.label), ["A1:Sample 1", "B1:Sample 1", "A2:Sample 2", "B2:Sample 2"]);
});

test("controls take their standard labels and need a volume", () => {
  const r = P.controlLayout(sel("H1:H3"), { format: 96, kind: "blank", volUl: 100 });
  assert.deepStrictEqual(r.assign.map((a) => a.label), ["Blank", "Blank", "Blank"]);
  assert.ok(P.controlLayout(sel("H1"), { format: 96, kind: "positive", volUl: 0 }).errors.length);
  assert.ok(P.controlLayout(sel("H1"), { format: 96, kind: "nope", volUl: 5 }).errors.length);
});

function demoPlate() {
  let plate = P.emptyPlate(96);
  plate = P.assign(plate, series({ sel: "A1:C12", replicates: 3 }).assign);
  plate = P.assign(plate, P.controlLayout(sel("H1:H2"), { format: 96, kind: "blank", volUl: 100 }).assign);
  plate = P.assign(plate, P.controlLayout(sel("H3"), { format: 96, kind: "positive", volUl: 50 }).assign);
  return plate;
}

test("the summary adds the well volumes and the 10% buffer", () => {
  const s = P.summary(demoPlate());
  assert.strictEqual(s.wellsUsed, 39);
  assert.deepStrictEqual(s.kinds, { sample: 36, positive: 1, negative: 0, blank: 2 });
  assert.ok(near(s.totalUl, 36 * 100 + 2 * 100 + 50));
  assert.ok(near(s.loadUl, s.totalUl * 1.1, 1e-6));
  assert.strictEqual(s.sources.length, 14, "12 concentrations, the blank and the positive control");
  const blank = s.sources.find((x) => x.label === "Blank");
  assert.strictEqual(blank.n, 2);
  assert.ok(near(blank.loadUl, 220, 1e-6));
});

test("wells above the plate's working volume are reported, and the 384-well limit is lower", () => {
  const big = P.assign(P.emptyPlate(96), [{ well: "A1", label: "X", kind: "sample", volUl: 250 }]);
  assert.deepStrictEqual(P.summary(big).overfull, ["A1"]);
  const small = P.assign(P.emptyPlate(384), [{ well: "A1", label: "X", kind: "sample", volUl: 150 }]);
  assert.deepStrictEqual(P.summary(small).overfull, ["A1"]);
  assert.strictEqual(P.summary(small).maxUl, 100);
});

test("the worklist has one row per filled well, in the standard columns, grouped by solution", () => {
  const wl = P.worklist(demoPlate(), { mixCycles: 3 });
  assert.strictEqual(wl.rows.length, 39);
  assert.deepStrictEqual(Object.keys(wl.rows[0]), P.CSV_HEADER);
  assert.deepStrictEqual(wl.rows.map((r) => r.Step), wl.rows.map((_, i) => i + 1));
  assert.ok(wl.rows.every((r) => r.Mix_Cycles === 3 && r.Dest_Plate === "Plate_1"));
  const first = wl.rows.filter((r) => r.Reagent === wl.rows[0].Reagent);
  assert.deepStrictEqual(first.map((r) => r.Dest_Well), ["A1", "B1", "C1"], "the three replicate wells of the top point are filled together");
  assert.strictEqual(new Set(first.map((r) => r.Source_Well)).size, 1, "one tube per solution");
  const byCol = P.worklist(demoPlate(), { order: "column" });
  assert.strictEqual(byCol.rows.length, 39);
});

test("sources fill the rack column by column and move to a second rack after 24", () => {
  let plate = P.emptyPlate(96);
  plate = P.assign(plate, Array.from({ length: 30 }, (_, i) => ({ well: P.wellName(Math.floor(i / 12), i % 12), label: "S" + i, kind: "sample", volUl: 10 })));
  const src = P.sources(plate);
  assert.deepStrictEqual([src[0].well, src[1].well, src[3].well, src[4].well], ["A1", "B1", "D1", "A2"]);
  assert.strictEqual(src[23].labware + src[23].well, "tuberack_1D6");
  assert.strictEqual(src[24].labware + src[24].well, "tuberack_2A1");
});

test("the CSV is machine readable and quotes what needs quoting", () => {
  let plate = P.assign(P.emptyPlate(96), [{ well: "A1", label: 'Drug, "X"', kind: "sample", conc: 5, unit: "uM", volUl: 12.5 }]);
  const csv = P.toCsv(P.worklist(plate, {}));
  const lines = csv.trim().split("\r\n");
  assert.strictEqual(lines[0], "Step,Reagent,Source_Labware,Source_Well,Dest_Plate,Dest_Well,Volume_uL,Mix_Cycles");
  assert.strictEqual(lines[1], '1,"Drug, ""X"" 5 uM",tuberack_1,A1,Plate_1,A1,12.5,0');
});

test("the JSON export carries the plate, the sources with load volumes and every transfer", () => {
  const plate = demoPlate();
  const j = JSON.parse(P.toJson(plate, P.worklist(plate, { mixCycles: 2 }), { version: "4.3.0" }));
  assert.strictEqual(j.schema, P.SCHEMA);
  assert.strictEqual(j.plate.format, 96);
  assert.strictEqual(j.plate.rows * j.plate.columns, 96);
  assert.strictEqual(j.transfers.length, 39);
  assert.strictEqual(j.sources.length, 14);
  assert.ok(near(j.sources.reduce((a, s) => a + s.volume_to_load_uL, 0), P.summary(plate).loadUl, 1e-3));
  assert.strictEqual(j.transfers[0].mix_cycles, 2);
});

test("the stepper walks solutions, rows or columns and names every well exactly once", () => {
  const plate = demoPlate();
  for (const by of ["reagent", "row", "column"]) {
    const steps = P.stepperSteps(plate, { by });
    const wells = [].concat(...steps.map((s) => s.wells));
    assert.strictEqual(wells.length, 39, by);
    assert.strictEqual(new Set(wells).size, 39, by + ": no well twice");
    assert.deepStrictEqual(steps.map((s) => s.n), steps.map((_, i) => i + 1));
  }
  assert.strictEqual(P.stepperSteps(plate, { by: "reagent" }).length, 14);
  assert.strictEqual(P.stepperSteps(plate, { by: "row" }).length, 4, "rows A, B, C and H");
  assert.strictEqual(P.stepperSteps(plate, { by: "column" }).length, 12);
});

test("the layout text round-trips and skips bad lines with a message", () => {
  const plate = demoPlate();
  const back = P.parseLayout(P.layoutText(plate), 96);
  assert.deepStrictEqual(back.errors, []);
  assert.deepStrictEqual(back.plate.wells, plate.wells);
  const bad = P.parseLayout("Label\tType\tConc\tUnit\tVolume_uL\tWells\nX\tsample\t\t\t10\tA1:A2\nnonsense\nY\tsample\t\t\t0\tB1", 96);
  assert.strictEqual(Object.keys(bad.plate.wells).length, 2);
  assert.strictEqual(bad.errors.length, 2);
});

test("a 96-well plate map hands over to the liquid handler as a protocol that dry-runs without errors", () => {
  let plate = P.assign(P.emptyPlate(96), series({ sel: "A1:A6", fold: 2 }).assign);
  plate = P.assign(plate, P.controlLayout(sel("H1:H2"), { format: 96, kind: "blank", volUl: 100 }).assign);
  const sum = P.summary(plate);
  const payload = { kind: "plate-map", unit: "uM", sources: sum.sources.map((s) => ({ id: s.id, reagent: s.reagent, conc: s.conc, kind: s.kind, loadUl: s.loadUl,
    transfers: [{ volUl: plate.wells[s.wells[0]].volUl, wells: P.compressWells(s.wells, 96) }] })) };
  const fill = D.liquidHandlerFill(payload);
  assert.ok(fill, "the payload is accepted");
  const sim = L.analyze(fill.sources, fill.transfers, { pipette: L.DEFAULT_PIPETTE });
  assert.strictEqual(sim.errors.length, 0, sim.errors.map((e) => e.message).join("; "));
  assert.strictEqual(sim.summary.transfers, 8, "one transfer per filled well");
  assert.strictEqual(D.liquidHandlerFill({ kind: "plate-map", sources: [] }), null);
});

test("the plate text is a tab-separated grid with a header row and column", () => {
  const lines = P.plateText(P.assign(P.emptyPlate(96), [{ well: "B3", label: "X", kind: "sample", volUl: 10 }])).replace(/\n$/, "").split("\n");
  assert.strictEqual(lines.length, 9);
  assert.strictEqual(lines[0].split("\t").length, 13);
  assert.strictEqual(lines[2].split("\t")[3], "X");
});
