/* The liquid handler dry run: dead volume, tip state, DMSO limit, and the two compiled outputs. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const root = {};
for (const f of ["js/lib/liquid-handler.js", "js/lib/pipe-payloads.js"]) new Function("globalThis", fs.readFileSync(path.join(ROOT, f), "utf8"))(root);
const L = root.XK.liquidHandler, P = root.XK.pipeData;
assert.ok(L && P, "the modules attach themselves to root.XK");

const SRC_HEAD = "ID\tReagent\tTube\tPosition\tVolume_uL\tConc\tDMSO_pct\n";
const TR_HEAD = "Source\tDest\tVolume_uL\n";
const run = (sources, transfers, opts) => L.analyze(SRC_HEAD + sources, TR_HEAD + transfers, opts);
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-9);

// ---- 1. dead volume and overflow ---------------------------------------------------------------

test("a 1.5 mL tube can be drawn down to exactly its 15 uL dead volume, and not a microlitre below", () => {
  const ok = run("T1\tMedium\t1.5 mL\t\t100\t\t0", "T1\tA1\t85");
  assert.strictEqual(ok.ok, true, ok.errors.map((e) => e.message).join("; "));
  assert.ok(near(ok.sources[0].endUl, 15), "the tube is left with its dead volume");
  const over = run("T1\tMedium\t1.5 mL\t\t100\t\t0", "T1\tA1\t85.5");
  assert.strictEqual(over.ok, false);
  assert.strictEqual(over.errors[0].code, "dead-volume");
  assert.strictEqual(over.summary.blocked, 1, "the step is blocked, not half done");
  assert.ok(near(over.sources[0].endUl, 100), "a blocked step leaves the tube untouched");
});

test("a 15 mL tube keeps 100 uL back", () => {
  const sim = run("M\tMedium\t15 mL\t\t1000\t\t0", "M\tA1\t100\nM\tA2\t100\nM\tA3\t100\nM\tA4\t100\nM\tA5\t100\nM\tA6\t100\nM\tA7\t100\nM\tA8\t100\nM\tA9\t100\nM\tA10\t1");
  assert.strictEqual(sim.ok, false);
  assert.deepStrictEqual(sim.errors[0].steps, [10], "only the step that crosses 100 uL is blocked");
  assert.ok(near(sim.sources[0].endUl, 100));
});

test("the recommended fill is what the protocol takes plus the dead volume, and applying it clears the error", () => {
  const sources = SRC_HEAD + "D1\tDrug\t1.5 mL\t\t40\t10\t1";
  const sim = L.analyze(sources, TR_HEAD + "D1\tA1:A3\t20", {});
  const s = sim.sources[0];
  assert.strictEqual(s.demandUl, 60);
  assert.strictEqual(s.recommendedFillUl, 75, "60 uL taken + 15 uL dead volume");
  assert.strictEqual(s.shortfallUl, 35);
  assert.strictEqual(s.overageUl, 15);
  assert.strictEqual(sim.errors[0].recommendedFillUl, 75);
  assert.strictEqual(sim.errors[0].shortfallUl, 35);
  assert.match(sim.errors[0].message, /load at least 75 uL/);
  const fixed = L.applyOverage(sources, sim);
  const again = L.analyze(fixed, TR_HEAD + "D1\tA1:A3\t20", {});
  assert.strictEqual(again.ok, true, again.errors.map((e) => e.message).join("; "));
  assert.strictEqual(again.sources[0].startUl, 75);
  assert.strictEqual(L.applyOverage(fixed, again), null, "nothing to apply once every tube is full enough");
});

test("a well takes 200 uL and refuses the 201st, naming the excess", () => {
  const sim = run("M\tMedium\t15 mL\t\t5000\t\t0", "M\tA1\t200\nM\tA2\t150\nM\tA2\t51");
  assert.strictEqual(sim.ok, false);
  const e = sim.errors.find((x) => x.code === "overflow");
  assert.ok(e, "an overflow error");
  assert.strictEqual(e.well, "A2");
  assert.ok(near(e.overByUl, 1));
  assert.strictEqual(sim.wells.A1.volUl, 200);
  assert.strictEqual(sim.wells.A2.volUl, 150, "the overflowing step did not happen");
  assert.strictEqual(sim.wells.A2.blocked, true);
});

test("pipetting from a plate well needs liquid in it, and takes it from there", () => {
  const empty = run("M\tMedium\t15 mL\t\t5000\t\t0", "plate:A1\tB1\t50");
  assert.strictEqual(empty.errors[0].code, "empty-well");
  const sim = run("M\tMedium\t15 mL\t\t5000\t\t0", "M\tA1\t100\nplate:A1\tB1\t40");
  assert.strictEqual(sim.ok, true);
  assert.ok(near(sim.wells.A1.volUl, 60) && near(sim.wells.B1.volUl, 40));
});

test("an unknown source, a bad well, a bad tube and a full rack are all reported rather than skipped", () => {
  assert.strictEqual(run("M\tMedium\t15 mL\t\t5000\t\t0", "X9\tA1\t10").errors[0].code, "unknown-source");
  assert.ok(run("M\tMedium\t15 mL\t\t5000\t\t0", "M\tZ1\t10").errors.some((e) => /not a well/.test(e.message)));
  assert.ok(run("M\tMedium\t50 mL\t\t5000\t\t0", "M\tA1\t10").errors.some((e) => /1\.5 mL or 15 mL/.test(e.message)));
  assert.ok(run("M\tMedium\t1.5 mL\t\t2000\t\t0", "M\tA1\t10").errors.some((e) => e.code === "capacity"), "2000 uL does not fit a 1.5 mL tube");
  const many = Array.from({ length: 16 }, (_, i) => "T" + i + "\tX\t15 mL\t\t500\t\t0").join("\n");
  assert.ok(run(many, "T0\tA1\t10").errors.some((e) => /rack is full/.test(e.message)), "the 15 mL rack holds 15");
});

test("tube positions are assigned column by column and a clash is reported", () => {
  const sim = run("A\tx\t1.5 mL\t\t100\t\t0\nB\tx\t1.5 mL\tA1\t100\t\t0\nC\tx\t1.5 mL\t\t100\t\t0", "A\tA1\t10");
  assert.deepStrictEqual(sim.sources.map((s) => s.position), ["B1", "A1", "C1"], "the explicit A1 is kept; blanks take the next free places");
  const clash = run("A\tx\t1.5 mL\tA1\t100\t\t0\nB\tx\t1.5 mL\tA1\t100\t\t0", "A\tA1\t10");
  assert.ok(clash.errors.some((e) => e.code === "position"));
});

// ---- 2. the tip state machine --------------------------------------------------------------------

const DRUG = "L\tDrug\t1.5 mL\t\t500\t1\t0\nM\tDrug\t1.5 mL\t\t500\t10\t0\nH\tDrug\t1.5 mL\t\t500\t100\t0\nO\tOther\t1.5 mL\t\t500\t5\t0\nW\tMedium\t15 mL\t\t5000\t\t0";
const kinds = (sim) => sim.events.map((e) => e.type);

test("low to high concentration of one reagent reuses a single tip", () => {
  const sim = run(DRUG, "W\tA1:C1\t50\nL\tA1\t10\nM\tB1\t10\nH\tC1\t10");
  assert.strictEqual(sim.ok, true);
  assert.strictEqual(sim.tips.used, 1);
  assert.strictEqual(sim.tips.forced, 0);
  assert.strictEqual(kinds(sim).filter((k) => k === "pick_up_tip").length, 1);
  assert.strictEqual(kinds(sim).filter((k) => k === "drop_tip").length, 1, "the last tip is dropped");
  assert.strictEqual(sim.tips.saved, sim.summary.executed - 1);
});

test("high to low forces a drop and a new pick up, inserted between the two transfers", () => {
  const sim = run(DRUG, "H\tA1\t10\nL\tB1\t10");
  assert.strictEqual(sim.tips.used, 2);
  assert.strictEqual(sim.tips.forced, 1);
  assert.match(sim.tips.reasons[0].text, /high-to-low concentration \(Drug: 100 to 1\)/);
  const t = kinds(sim);
  assert.deepStrictEqual(t, ["pick_up_tip", "aspirate", "dispense", "drop_tip", "pick_up_tip", "aspirate", "dispense", "drop_tip"]);
  assert.match(sim.events[4].reason, /high-to-low/);
});

test("switching to a different reagent forces a new tip, even upward in concentration", () => {
  const sim = run(DRUG, "L\tA1\t10\nO\tB1\t10");
  assert.strictEqual(sim.tips.used, 2);
  assert.match(sim.tips.reasons[0].text, /different reagent \(Drug\)/);
});

test("an equal concentration is the same liquid and keeps the tip", () => {
  const sim = run(DRUG, "M\tA1\t10\nM\tB1\t10\nM\tC1\t10");
  assert.strictEqual(sim.tips.used, 1);
});

test("a diluent never forces a change, but a tip that has touched drug cannot go back to it", () => {
  const before = run(DRUG, "W\tA1\t50\nL\tA1\t10");
  assert.strictEqual(before.tips.used, 1, "medium first, then drug: one tip");
  const after = run(DRUG, "L\tA1\t10\nW\tB1\t50");
  assert.strictEqual(after.tips.used, 2, "drug first, then medium: the tip is replaced");
});

test("a well that was dispensed into carries its own concentration as a source", () => {
  // A1 holds 10 uL of 100 in 90 uL of medium = 10; B1 is filled from it, so it is 10 as well; then 100 -> 10 is high to low.
  const sim = run(DRUG, "W\tA1\t90\nH\tA1\t10\nplate:A1\tB1\t20");
  assert.strictEqual(sim.tips.used, 2, "the tip that held 100 cannot take the 10 in the well");
  assert.ok(near(sim.wells.B1.analytes.Drug, 10), "B1 receives liquid at the concentration of A1");
});

test("DMSO counts too: vehicle with DMSO cannot be followed by a DMSO-free liquid on the same tip", () => {
  const sources = "V\tVehicle\t1.5 mL\t\t200\t\t1\nW\tMedium\t15 mL\t\t5000\t\t0";
  const sim = run(sources, "V\tA1\t10\nW\tB1\t100");
  assert.strictEqual(sim.tips.used, 2);
  assert.match(sim.tips.reasons[0].text, /DMSO carry-over/);
});

test("more than one tip rack is counted when a run uses more than 96 tips", () => {
  const sources = "A\tA\t15 mL\t\t10000\t10\t0\nB\tB\t15 mL\t\t10000\t10\t0";
  const rows = [];
  for (let i = 0; i < 100; i++) rows.push((i % 2 ? "B" : "A") + "\t" + L.wellName(Math.floor((i % 96) / 12), i % 12) + "\t10");
  const sim = run(sources, rows.join("\n"));
  assert.strictEqual(sim.tips.used, 100);
  assert.strictEqual(sim.tips.racks, 2);
});

test("a transfer above the pipette maximum is split into equal parts on the same tip", () => {
  const sim = run("W\tMedium\t15 mL\t\t5000\t\t0", "W\tA1\t60", { pipette: "ot2-p20" });
  assert.strictEqual(kinds(sim).filter((k) => k === "aspirate").length, 3);
  assert.ok(sim.events.filter((e) => e.type === "aspirate").every((e) => near(e.volumeUl, 20)));
  assert.strictEqual(sim.tips.used, 1);
});

test("a transfer under the pipette minimum is a warning, not an error", () => {
  const sim = run("W\tMedium\t15 mL\t\t5000\t\t0", "W\tA1\t5");
  assert.strictEqual(sim.ok, true);
  assert.strictEqual(sim.warnings[0].code, "low-volume");
});

// ---- 3. the DMSO limit ---------------------------------------------------------------------------

test("exactly 0.1% DMSO passes, anything above it is flagged, and the final fraction is volume weighted", () => {
  const sources = "M\tMedium\t15 mL\t\t5000\t\t0\nS\tDrug\t1.5 mL\t\t200\t10\t1\nT\tDrug\t1.5 mL\t\t200\t10\t1.1";
  const sim = run(sources, "M\tA1:A2\t180\nS\tA1\t20\nT\tA2\t20");
  assert.ok(near(sim.wells.A1.dmsoPct, 0.1, 1e-9), "20 uL of 1% in 200 uL is 0.1%");
  assert.strictEqual(sim.wells.A1.risk, null, "the limit itself is allowed");
  assert.strictEqual(sim.wells.A2.risk, "dmso");
  assert.ok(near(sim.wells.A2.dmsoPct, 0.11, 1e-9));
  assert.strictEqual(sim.risks.length, 1);
  assert.strictEqual(sim.ok, true, "a DMSO risk is a warning on the plate, not a fatal error");
});

test("the advice says how far to cut the DMSO and whether a top-up fits in the well", () => {
  const sources = "M\tMedium\t15 mL\t\t5000\t\t0\nS\tDrug\t1.5 mL\t\t200\t10\t3";
  const sim = run(sources, "M\tA1\t80\nS\tA1\t20");   // 0.6 uL of DMSO in 100 uL = 0.6%
  const w = sim.wells.A1;
  assert.ok(near(w.dmsoPct, 0.6, 1e-9));
  assert.ok(near(w.advice.foldNeeded, 6, 1e-9));
  assert.ok(near(w.advice.maxDmsoUl, 0.1, 1e-9), "0.1% of 100 uL is 0.1 uL");
  assert.strictEqual(w.advice.topUpToUl, null, "600 uL would not fit a well");
  assert.match(w.advice.text, /pre-dilute/);
  const small = run("M\tMedium\t15 mL\t\t5000\t\t0\nS\tDrug\t1.5 mL\t\t200\t10\t0.3", "M\tA1\t80\nS\tA1\t20");   // 0.06 uL in 100 uL = 0.06%... under
  assert.strictEqual(small.wells.A1.risk, null);
  const top = run("M\tMedium\t15 mL\t\t5000\t\t0\nS\tDrug\t1.5 mL\t\t200\t10\t1", "M\tA1\t30\nS\tA1\t20");   // 0.2 uL in 50 uL = 0.4%
  assert.strictEqual(top.wells.A1.advice.topUpToUl, 200, "topping up to 200 uL brings 0.4% to 0.1%");
});

test("a custom limit changes the verdict", () => {
  const sources = "M\tMedium\t15 mL\t\t5000\t\t0\nS\tDrug\t1.5 mL\t\t200\t10\t3";
  const text = "M\tA1\t180\nS\tA1\t20";
  assert.strictEqual(run(sources, text).wells.A1.risk, "dmso");
  assert.strictEqual(run(sources, text, { dmsoLimitPct: 0.5 }).wells.A1.risk, null);
});

// ---- 4. the worked example and the compiled outputs ----------------------------------------------

test("the worked example is a clean run with two tips, three red wells and the dead volume respected", () => {
  const ex = L.exampleTables();
  const sim = L.analyze(ex.sources, ex.transfers, {});
  assert.strictEqual(sim.ok, true, sim.errors.map((e) => e.message).join("; "));
  assert.strictEqual(sim.summary.transfers, 60);
  assert.strictEqual(sim.tips.used, 2, "one tip for medium, vehicle and the drug series, one for the positive control");
  assert.match(sim.tips.reasons[0].text, /different reagent \(Drug X\)/);
  assert.deepStrictEqual(Object.values(sim.wells).filter((w) => w.risk).map((w) => w.name).sort(), ["A1", "A2", "A3"], "only the 3% top dose is over 0.1%");
  assert.ok(near(sim.wells.A1.dmsoPct, 0.3, 1e-9));
  assert.ok(near(sim.wells.H1.dmsoPct, 0.1, 1e-9));
  assert.ok(near(sim.wells.A1.analytes["Drug X"], 30, 1e-9), "300 uM stock, 20 uL in 200 uL");
  assert.ok(near(sim.wells.H1.analytes["Drug X"], 0.13717 / 10, 1e-9));
  assert.strictEqual(sim.wells.A4.volUl, 200);
  assert.strictEqual(Object.keys(sim.wells).length, 30);
  for (const s of sim.sources) assert.ok(s.endUl >= s.deadUl, s.id + " is never drawn below its dead volume");
});

test("the Python protocol loads labware, and every aspirate and dispense sits between a pick up and a drop", () => {
  const ex = L.exampleTables();
  const sim = L.analyze(ex.sources, ex.transfers, {});
  const py = L.compilePython(sim, { acknowledgeRisks: true });
  assert.match(py, /from opentrons import protocol_api/);
  assert.match(py, /metadata = \{.*"apiLevel": "2\.15"\}/);
  assert.match(py, /def run\(protocol: protocol_api\.ProtocolContext\):/);
  assert.match(py, /plate = protocol\.load_labware\("nest_96_wellplate_200ul_flat", "2"/);
  assert.match(py, /rack_1_5ml = protocol\.load_labware\("opentrons_24_tuberack_eppendorf_1\.5ml_safelock_snapcap", "1"/);
  assert.match(py, /rack_15ml = protocol\.load_labware\("opentrons_15_tuberack_falcon_15ml_conical", "4"/);
  assert.match(py, /tips_1 = protocol\.load_labware\("opentrons_96_tiprack_300ul", "3"\)/);
  assert.match(py, /pipette = protocol\.load_instrument\("p300_single_gen2", "right", tip_racks=\[tips_1\]\)/);
  assert.match(py, /pipette\.aspirate\(180, rack_15ml\["A1"\]\)/);
  assert.match(py, /pipette\.dispense\(180, plate\["A1"\]\)/);
  assert.match(py, /pipette\.aspirate\(20, rack_1_5ml\["B1"\]\)/, "D1 sits at B1 of the 1.5 mL rack");
  const calls = py.split("\n").map((l) => /pipette\.(pick_up_tip|aspirate|dispense|drop_tip)\(/.exec(l)).filter(Boolean).map((m) => m[1]);
  assert.strictEqual(calls.filter((c) => c === "pick_up_tip").length, 2);
  assert.strictEqual(calls.filter((c) => c === "drop_tip").length, 2);
  assert.strictEqual(calls.filter((c) => c === "aspirate").length, 60);
  assert.strictEqual(calls.filter((c) => c === "dispense").length, 60);
  let held = false;
  for (const c of calls) {
    if (c === "pick_up_tip") { assert.strictEqual(held, false, "never two tips at once"); held = true; }
    else if (c === "drop_tip") { assert.strictEqual(held, true); held = false; }
    else assert.strictEqual(held, true, c + " without a tip");
  }
  assert.strictEqual(held, false, "the run ends without a tip on the pipette");
  assert.match(py, /pick_up_tip\(\)  # new tip: different reagent \(Drug X\)/);
  assert.doesNotMatch(py, /load_trash_bin/, "an OT-2 has a fixed trash");
});

test("a Flex protocol declares the robot, a trash bin and a Flex pipette and tip rack", () => {
  const ex = L.exampleTables();
  const py = L.compilePython(L.analyze(ex.sources, ex.transfers, { pipette: "flex-50" }), { acknowledgeRisks: true });
  assert.match(py, /requirements = \{"robotType": "Flex", "apiLevel": "2\.19"\}/);
  assert.match(py, /trash = protocol\.load_trash_bin\("A3"\)/);
  assert.match(py, /load_instrument\("flex_1channel_50", "left", tip_racks=\[tips_1\]\)/);
  assert.match(py, /opentrons_flex_96_tiprack_50ul/);
  assert.match(py, /plate = protocol\.load_labware\("nest_96_wellplate_200ul_flat", "B1"/);
  assert.match(py, /pipette\.aspirate\(45, rack_15ml\["A1"\]\)/, "180 uL goes in four equal 45 uL parts on a 50 uL pipette");
});

test("the CSV worklist has the eight columns, one row per instruction and the DMSO percent", () => {
  const ex = L.exampleTables();
  const sim = L.analyze(ex.sources, ex.transfers, {});
  const rows = L.compileCsv(sim, { acknowledgeRisks: true }).trim().split("\r\n").map((l) => l.split(","));
  assert.deepStrictEqual(rows[0], ["Step", "Action", "Source_Slot", "Source_Well", "Dest_Well", "Volume_uL", "Tip_Change", "DMSO_Pct"]);
  assert.strictEqual(rows.length - 1, sim.events.length);
  assert.deepStrictEqual(rows[1], ["1", "Pick Up Tip", "", "", "", "", "Yes", ""]);
  assert.deepStrictEqual(rows[2], ["2", "Aspirate", "4", "A1", "A1", "180", "No", "0"]);
  assert.deepStrictEqual(rows[3], ["3", "Dispense", "4", "A1", "A1", "180", "No", "0"]);
  assert.deepStrictEqual(rows.map((r) => r[0]).slice(1), sim.events.map((e) => String(e.n)), "steps are numbered 1..n in order");
  assert.ok(rows.every((r) => r.length === 8));
  const lastDispenseA1 = rows.filter((r) => r[1] === "Dispense" && r[4] === "A1").pop();
  assert.strictEqual(lastDispenseA1[7], "0.3", "the DMSO percent in the well after its last dispense");
  assert.strictEqual(rows.filter((r) => r[1] === "Pick Up Tip").length, 2);
  assert.strictEqual(rows.filter((r) => r[1] === "Drop Tip").length, 2);
});

test("nothing is exported while a fatal error stands, and it is exported once the overage is applied", () => {
  const sources = SRC_HEAD + "D1\tDrug\t1.5 mL\t\t40\t10\t1";
  const bad = L.analyze(sources, TR_HEAD + "D1\tA1:A3\t20", {});
  assert.throws(() => L.compilePython(bad), /Export blocked/);
  assert.throws(() => L.compileCsv(bad), /Export blocked/);
  assert.ok(L.exportBlockers(bad).length > 0);
  const good = L.analyze(L.applyOverage(sources, bad), TR_HEAD + "D1\tA1:A3\t20", {});
  assert.match(L.exportBlockers(good)[0], /acknowledge the solvent warning/, "1% DMSO in 20 uL is a solvent warning, not a fatal error");
  assert.deepStrictEqual(L.exportBlockers(good, { acknowledgeRisks: true }), []);
  assert.doesNotThrow(() => L.compilePython(good, { acknowledgeRisks: true }));
  assert.doesNotThrow(() => L.compileCsv(good, { acknowledgeRisks: true }));
  assert.ok(L.exportBlockers(L.analyze("", "", {})).length > 0, "an empty protocol exports nothing");
});

test("CSV and TSV tables, with or without a header, and well ranges all parse", () => {
  assert.deepStrictEqual(L.expandWells("A1:B2, C3 H12").wells, ["A1", "A2", "B1", "B2", "C3", "H12"]);
  assert.deepStrictEqual(L.expandWells("A1-A3").wells, ["A1", "A2", "A3"]);
  assert.deepStrictEqual(L.expandWells("A13, Q1, a1").bad, ["A13", "Q1"]);
  assert.strictEqual(L.wellRanges(30), "A1:A12, B1:B12, C1:C6");
  const csv = L.parseSources('id,reagent,tube,position,volume_ul,conc,dmso\nT1,"Drug, X",1.5 mL,,100,5,0.5\n# a comment\n');
  assert.strictEqual(csv.errors.length, 0);
  assert.strictEqual(csv.sources[0].reagent, "Drug, X");
  assert.strictEqual(csv.sources[0].conc, 5);
  const bare = L.parseSources("T1\tX\t15 mL\t\t3000\t\t0");
  assert.strictEqual(bare.sources[0].tube, "15 mL", "no header: the columns are taken in order");
  assert.strictEqual(L.parseSources("T1\tX\t\t\t3000\t\t0").sources[0].tube, "15 mL", "a blank tube follows the fill volume");
  assert.strictEqual(L.parseTransfers("from,to,vol\nT1,A1:A2,10").steps.length, 2);
  assert.ok(L.parseTransfers("T1\tA1\t-5").errors.length > 0);
  assert.ok(L.parseSources("T1\tX\t1.5 mL\t\tabc\t\t0").errors.length > 0);
});

// ---- 5. hand-overs from the other tools ----------------------------------------------------------

const cleanRun = (fill, opts) => L.analyze(fill.sources, fill.transfers, opts);

test("the table headers the hand-over writes are the ones the tool reads", () => {
  assert.deepStrictEqual(P.LH_SOURCES, L.SOURCE_HEADER);
  assert.deepStrictEqual(P.LH_TRANSFERS, L.TRANSFER_HEADER);
});

test("a serial dilution becomes a row of wells filled from the stock, with a new tip for every step down", () => {
  const payload = P.fromSerialDilution({ stock: 100, unit: "uM", factor: 10, steps: 5, volumeUl: 100 });
  const fill = P.liquidHandlerFill(payload);
  const sim = cleanRun(fill);
  assert.strictEqual(sim.ok, true, sim.errors.map((e) => e.message).join("; "));
  assert.strictEqual(fill.concUnit, "uM");
  ["A1", "A2", "A3", "A4", "A5"].forEach((w, i) => assert.ok(near(sim.wells[w].analytes.Stock, 100 / Math.pow(10, i + 1), 1e-9), w + " is 1:10^" + (i + 1)));
  assert.strictEqual(sim.wells.A5.volUl, 100, "the last well keeps its volume");
  assert.strictEqual(sim.wells.A1.volUl, 90, "the others give 10 uL to the next one");
  assert.strictEqual(sim.tips.forced, 4, "every well-to-well step goes from a higher to a lower concentration");
  assert.strictEqual(P.fromSerialDilution({ stock: 100, factor: 10, steps: 13, volumeUl: 100 }), null, "one row holds twelve wells");
  assert.strictEqual(P.fromSerialDilution({ stock: 100, factor: 1, steps: 3, volumeUl: 100 }), null);
});

test("a big serial dilution volume is brought down to what a well holds", () => {
  const fill = P.liquidHandlerFill(P.fromSerialDilution({ stock: 1, unit: "mg/mL", factor: 2, steps: 6, volumeUl: 1000 }));
  const sim = cleanRun(fill);
  assert.strictEqual(sim.ok, true, sim.errors.map((e) => e.message).join("; "));
  assert.ok(Object.values(sim.wells).every((w) => w.volUl <= 100));
});

test("a plate layout becomes one source tube per labelled group, blanks as diluent", () => {
  const layout = { A1: { type: "sample", name: "S1" }, A2: { type: "sample", name: "S1" }, A3: { type: "sample", name: "S2" }, B1: { type: "blank", name: "Blank" } };
  const payload = P.fromPlateLayout(layout, 96);
  assert.strictEqual(payload.groups.length, 3);
  const sim = cleanRun(P.liquidHandlerFill(payload));
  assert.strictEqual(sim.ok, true, sim.errors.map((e) => e.message).join("; "));
  assert.strictEqual(sim.summary.wellsUsed, 4);
  assert.strictEqual(sim.wells.A1.volUl, 100);
  assert.strictEqual(P.fromPlateLayout(layout, 384), null, "only 96-well plates are carried across");
  assert.strictEqual(P.fromPlateLayout({}, 96), null);
});

test("a master mix becomes one component after another into the first n wells, a new tip per reagent", () => {
  const payload = P.fromMasterMix({ reactions: 14, extraPct: 10, components: [
    { name: "2X PCR master mix", perRxn: 12.5 }, { name: "Forward primer (10 uM)", perRxn: 1 }, { name: "Nuclease-free water", perRxn: 9.5 }] });
  const fill = P.liquidHandlerFill(payload);
  const sim = cleanRun(fill, { pipette: "ot2-p20" });
  assert.strictEqual(sim.ok, true, sim.errors.map((e) => e.message).join("; "));
  assert.strictEqual(Object.keys(sim.wells).length, 14);
  assert.ok(near(sim.wells.A1.volUl, 23) && near(sim.wells.B2.volUl, 23));
  assert.strictEqual(sim.sources.find((s) => s.reagent === "Nuclease-free water").conc, null, "water is a diluent");
  assert.strictEqual(sim.tips.used, 3, "water, master mix and primer each get a tip: water is neutral but the master mix then primer differ");
  assert.strictEqual(P.fromMasterMix({ reactions: 200, components: [{ name: "x", perRxn: 1 }] }), null);
  assert.strictEqual(P.liquidHandlerFill({ kind: "nope" }), null);
  assert.strictEqual(P.liquidHandlerFill(null), null);
});

// ---- 6. wiring ----------------------------------------------------------------------------------

test("the tool is registered, lazy-loads its library and has an icon, SEO text and a changelog line", () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
  const tool = read("js/tools/liquid-handler.js");
  assert.match(tool, /id: "liquid-handler"/);
  assert.match(tool, /title: "Automated liquid handler simulator"/);
  assert.match(tool, /category: "Simulations & workflows"/);
  assert.match(tool, /needs: \["plot", "figui", "grid", "datatable", "liquid-handler"\]/);
  assert.match(read("scripts/build-pages.mjs"), /"liquid-handler": "js\/lib\/liquid-handler\.js"/);
  assert.match(read("js/app.js"), /"liquid-handler": "js\/lib\/liquid-handler\.js"/);
  assert.match(read("js/icons.js"), /I\["liquid-handler"\]/);
  const seo = JSON.parse(read("seo/tools.json"));
  assert.ok(seo["liquid-handler"].guide.length > 800);
  for (const id of ["plate", "serial-dilution", "lab-flow", "plate-reader-parser"]) {
    assert.ok(seo["liquid-handler"].related.includes(id) && seo[id].related.includes("liquid-handler"), "two-way link with " + id);
  }
  assert.match(read("CHANGELOG.md").split("\n").slice(0, 12).join("\n"), /\[Automated liquid handler simulator\]\(#\/liquid-handler\)/);
  assert.doesNotMatch(tool + read("js/lib/liquid-handler.js"), /innerHTML\s*\+=/);
  assert.doesNotMatch(tool + read("js/lib/liquid-handler.js"), /[^\x00-\x7f]/.source.length ? /[一-鿿]/ : /$^/, "no Chinese text in the code");
});

test("tiered gate: fatal errors always lock the export, a DMSO warning unlocks with an acknowledgement", () => {
  const ex = L.exampleTables();
  const warn = L.analyze(ex.sources, ex.transfers, {});
  assert.strictEqual(warn.errors.length, 0);
  assert.strictEqual(warn.risks.length, 3);
  assert.match(L.exportBlockers(warn)[0], /acknowledge the solvent warning/);
  assert.throws(() => L.compilePython(warn), /acknowledge the solvent warning/);
  assert.throws(() => L.compileCsv(warn, { acknowledgeRisks: false }), /Export blocked/);
  assert.deepStrictEqual(L.exportBlockers(warn, { acknowledgeRisks: true }), []);
  const py = L.compilePython(warn, { acknowledgeRisks: true });
  assert.match(py, /Solvent warning acknowledged: 3 well\(s\) above the 0\.1% DMSO limit \(A1, A2, A3\)/);
  assert.match(py, /^metadata = \{"protocolName": "[^"]+", "author": "[^"]+", "apiLevel": "2\.15"\}$/m);
  assert.match(py, /from opentrons import protocol_api/);
  // A fatal error stays locked even when the box is ticked.
  const bad = L.analyze(SRC_HEAD + "D1\tDrug\t1.5 mL\t\t40\t10\t3", TR_HEAD + "D1\tA1:A3\t20", {});
  assert.ok(bad.errors.length > 0 && bad.risks.length >= 0);
  assert.throws(() => L.compilePython(bad, { acknowledgeRisks: true }), /dead volume/);
  assert.throws(() => L.compileCsv(bad, { acknowledgeRisks: true }), /Export blocked/);
  const over = run("M\tMedium\t15 mL\t\t5000\t\t0", "M\tA1\t201");
  assert.throws(() => L.compileCsv(over, { acknowledgeRisks: true }), /overfill/);
  // The tool wires the checkbox.
  assert.match(fs.readFileSync(path.join(ROOT, "js/tools/liquid-handler.js"), "utf8"), /Acknowledge solvent warning/);
});

// ---- 6. well carry-over, empty exports, liquid classes, mixing, multi-dispense, runtime -----------------

test("a tip that took liquid from a plate well is replaced before it enters a source tube", () => {
  const sim = run("MED\tMedium\t15 mL\t\t2000\t\t0\nDIL\tDiluent\t15 mL\t\t2000\t\t0",
    "MED\tA1\t100\nplate:A1\tB1\t20\nDIL\tC1\t50");
  assert.strictEqual(sim.ok, true, sim.errors.map((e) => e.message).join("; "));
  const reason = sim.tips.reasons.find((r) => r.kind === "well-carryover");
  assert.ok(reason, "the step after the well draw forces a well-carryover change");
  assert.strictEqual(reason.step, 3);
  assert.match(sim.events.find((e) => e.type === "pick_up_tip" && e.kind === "well-carryover").reason, /well-carryover/);
});

test("a tip that only dispensed into wells keeps going from tube to tube of the same liquid", () => {
  const sim = run("MED\tMedium\t15 mL\t\t2000\t\t0", "MED\tA1\t50\nMED\tA2\t50");
  assert.strictEqual(sim.tips.used, 1);
  assert.strictEqual(sim.tips.forced, 0);
});

test("an export is refused when every transfer is blocked", () => {
  const sim = run("T1\tMedium\t1.5 mL\t\t20\t\t0", "T1\tA1\t50\nT1\tA2\t50");
  assert.strictEqual(sim.summary.executed, 0);
  assert.ok(L.exportBlockers(sim, { acknowledgeRisks: true }).some((m) => /No transfer can run/.test(m)));
  assert.throws(() => L.compilePython(sim, { acknowledgeRisks: true }), /Export blocked/);
  const forged = Object.assign({}, sim, { errors: [] });
  assert.ok(L.exportBlockers(forged).some((m) => /No transfer can run/.test(m)), "the check does not depend on the error list");
});

test("Liquid_Class parses, defaults to Aqueous and rejects unknown values", () => {
  const head = "ID\tReagent\tTube\tPosition\tVolume_uL\tConc\tDMSO_pct\tLiquid_Class\n";
  const ok = L.parseSources(head + "G\tGlycerol\t1.5 mL\t\t200\t\t0\tviscous\nW\tWater\t1.5 mL\t\t200\t\t0\t\nE\tEtOH\t1.5 mL\t\t200\t\t0\tVolatile");
  assert.deepStrictEqual(ok.sources.map((s) => s.liquidClass), ["Viscous", "Aqueous", "Volatile"]);
  const bad = L.parseSources(head + "X\tOil\t1.5 mL\t\t200\t\t0\tgooey");
  assert.strictEqual(bad.sources.length, 0);
  assert.match(bad.errors[0].message, /Liquid_Class/);
});

const CLASS_HEAD = "ID\tReagent\tTube\tPosition\tVolume_uL\tConc\tDMSO_pct\tLiquid_Class\n";
test("a Viscous source is compiled with slower flow, a pause after aspiration and the flow restored for water", () => {
  const sim = L.analyze(CLASS_HEAD + "G\tGlycerol\t1.5 mL\t\t300\t\t0\tViscous\nW\tWater\t1.5 mL\t\t300\t\t0\tAqueous",
    TR_HEAD + "G\tA1\t50\nW\tA2\t50", {});
  const py = L.compilePython(sim, { acknowledgeRisks: true });
  assert.match(py, /default_aspirate = pipette\.flow_rate\.aspirate/);
  assert.match(py, /pipette\.flow_rate\.aspirate = default_aspirate \* 0\.3/);
  assert.match(py, /pipette\.flow_rate\.dispense = default_dispense \* 0\.3/);
  assert.match(py, /protocol\.delay\(seconds=1\.5\)/);
  const lines = py.split("\n");
  const slow = lines.findIndex((l) => /default_aspirate \* 0\.3/.test(l));
  const firstAsp = lines.findIndex((l) => /pipette\.aspirate\(/.test(l));
  assert.ok(slow < firstAsp, "the slow rate is set before the viscous aspirate");
  assert.ok(lines.some((l) => /^    pipette\.flow_rate\.aspirate = default_aspirate$/.test(l)), "the default rate is restored for the aqueous step");
  assert.strictEqual(lines.filter((l) => /protocol\.delay/.test(l)).length, 1, "only the viscous aspirate pauses");
  const plain = L.compilePython(L.analyze(CLASS_HEAD + "W\tWater\t1.5 mL\t\t300\t\t0\tAqueous", TR_HEAD + "W\tA1\t50", {}), {});
  assert.doesNotMatch(plain, /flow_rate|delay/, "aqueous protocols are unchanged");
});

test("a Volatile source is followed by a blow-out after each dispense", () => {
  const sim = L.analyze(CLASS_HEAD + "E\tEtOH\t1.5 mL\t\t300\t\t0\tVolatile", TR_HEAD + "E\tA1:A2\t50", {});
  const py = L.compilePython(sim, {});
  assert.strictEqual((py.match(/pipette\.blow_out\(plate\["A[12]"\]\)/g) || []).length, 2);
});

test("auto-mix adds a mix after the last fill of a well that is reused as a source, and flags it when switched off", () => {
  const src = "STK\tStock\t1.5 mL\t\t300\t100\t1\nDIL\tDiluent\t15 mL\t\t3000\t\t0";
  const tr = "DIL\tA1:A2\t90\nSTK\tA1\t10\nplate:A1\tA2\t10";
  const off = run(src, tr, {});
  assert.ok(off.warnings.some((w) => w.code === "mix-missing" && w.wells.includes("A1")), "a yellow warning names the unmixed well");
  assert.strictEqual(off.events.filter((e) => e.type === "mix").length, 0);
  const on = run(src, tr, { autoMix: true });
  assert.ok(!on.warnings.some((w) => w.code === "mix-missing"));
  const mixes = on.events.filter((e) => e.type === "mix");
  assert.ok(mixes.length >= 1 && mixes[0].dest === "A1" && mixes[0].reps === 3);
  const idx = on.events.findIndex((e) => e.type === "mix" && e.dest === "A1");
  const draw = on.events.findIndex((e) => e.type === "aspirate" && e.source.kind === "well");
  assert.ok(idx > -1 && idx < draw, "A1 is mixed before anything is taken from it");
  const py = L.compilePython(on, { acknowledgeRisks: true });
  assert.match(py, /pipette\.mix\(3, [\d.]+, plate\["A1"\]\)/);
  assert.ok(L.compileCsv(on, { acknowledgeRisks: true }).includes(",Mix,"));
});

test("a mixed well is a plate well for the tip: the next tube step gets a new tip", () => {
  const src = "STK\tStock\t1.5 mL\t\t300\t100\t1\nDIL\tDiluent\t15 mL\t\t3000\t\t0";
  const sim = run(src, "DIL\tA1\t90\nSTK\tA1\t10\nDIL\tB1\t90", { autoMix: true });
  assert.ok(sim.tips.reasons.some((r) => r.kind === "well-carryover" || r.kind === "reagent"));
  assert.ok(sim.events.filter((e) => e.type === "pick_up_tip").length >= 2);
});

test("multi-dispense feeds equal consecutive transfers with one aspirate", () => {
  const src = "MED\tMedium\t15 mL\t\t3000\t\t0";
  const tr = "MED\tA1:A4\t50";
  const single = run(src, tr, {});
  const multi = run(src, tr, { transferMode: "distribute" });
  assert.strictEqual(single.summary.aspirates, 4);
  assert.strictEqual(multi.summary.aspirates, 1);
  const asp = multi.events.find((e) => e.type === "aspirate");
  assert.strictEqual(asp.volumeUl, 200);
  assert.strictEqual(asp.dispenses, 4);
  assert.strictEqual(multi.events.filter((e) => e.type === "dispense").length, 4);
  assert.ok(near(multi.sources[0].endUl, single.sources[0].endUl), "the tube ends at the same volume either way");
  assert.match(L.compilePython(multi, {}), /pipette\.aspirate\(200, rack_15ml\["A1"\]\)  # multi-dispense: feeds 4 wells/);
  // 7 x 50 uL does not fit one 300 uL fill: the group is split.
  const many = run(src, "MED\tA1:A7\t50", { transferMode: "distribute" });
  assert.strictEqual(many.summary.aspirates, 2);
});

test("multi-dispense leaves viscous liquids and different volumes alone", () => {
  const visc = L.analyze(CLASS_HEAD + "G\tGlycerol\t1.5 mL\t\t500\t\t0\tViscous", TR_HEAD + "G\tA1:A3\t20", { transferMode: "distribute" });
  assert.strictEqual(visc.summary.aspirates, 3);
  const mixed = run("MED\tMedium\t15 mL\t\t3000\t\t0", "MED\tA1\t50\nMED\tA2\t60", { transferMode: "distribute" });
  assert.strictEqual(mixed.summary.aspirates, 2);
});

test("the estimated runtime and the tip racks are reported", () => {
  const ex = L.exampleTables();
  const sim = L.analyze(ex.sources, ex.transfers, {});
  assert.ok(sim.summary.runtimeMin > 0 && isFinite(sim.summary.runtimeMin));
  assert.strictEqual(sim.summary.runtimeMin, +(sim.summary.runtimeS / 60).toFixed(1));
  assert.strictEqual(sim.summary.tipRacks, 1);
  const slow = L.analyze(CLASS_HEAD + "G\tGlycerol\t1.5 mL\t\t300\t\t0\tViscous", TR_HEAD + "G\tA1\t50", {});
  const fast = L.analyze(CLASS_HEAD + "G\tGlycerol\t1.5 mL\t\t300\t\t0\tAqueous", TR_HEAD + "G\tA1\t50", {});
  assert.ok(slow.summary.runtimeS > fast.summary.runtimeS, "a viscous step takes longer");
  const multi = run("M\tMedium\t15 mL\t\t6000\t\t0", "M\tA1:A12\t20", { transferMode: "distribute" });
  const one = run("M\tMedium\t15 mL\t\t6000\t\t0", "M\tA1:A12\t20", {});
  assert.ok(multi.summary.runtimeS < one.summary.runtimeS, "multi-dispense saves time");
  assert.strictEqual(L.analyze("", "", {}).summary.runtimeS, 0);
});
