/* v4.9.1: the last three hand-overs: PCR mix -> thermocycler, thermocycler -> robot compiler, plate reader -> Western loading. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const os = require("node:os");

function load(extra) {
  const data = new Map();
  const root = { location: { hash: "" }, sessionStorage: { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) } };
  root.globalThis = root;
  if (extra) root.XK = { ui: { h() {}, numberField() {}, selectField() {}, layout() {}, compute() {} } };   // the grid library reads XK.ui when it loads; no DOM is built here
  for (const f of ["pipe-units", "pipe-payloads", "pipe", "thermocycler", "bead-cleanup", "robot-compiler"].concat(extra || [])) new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib", f + ".js"), "utf8"))(root);
  return root.XK;
}
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const SRC = { id: "x", title: "X" };

// ---- 1. PCR master mix -> thermocycler builder ----
test("PCR conditions carry Ta, amplicon size and volume in canonical units, and an empty mix sends nothing", () => {
  const XK = load(), D = XK.pipeData;
  assert.strictEqual(D.fromPcrConditions({ ta: NaN, bp: NaN, rxnVolume: 25 }), null);
  const p = D.fromPcrConditions({ ta: 58.5, bp: 840.4, rxnVolume: 25 });
  assert.strictEqual(p.kind, "pcr-conditions");
  assert.strictEqual(p.bp, 840);
  const sent = XK.sendTo("thermocycler-builder", p, { id: "pcr-mix", title: "PCR master mix" });
  assert.strictEqual(sent.payload.ta_c, 58.5);
  assert.strictEqual(sent.payload.units.ta_c, "\u00b0C");
  assert.match(sent.summary, /Ta 58\.5\u202f\u00b0C, 840 bp, 25 \u00b5L reactions/);
  // Only one of the two numbers is fine too: the pill says what was actually sent.
  assert.match(XK.sendTo("thermocycler-builder", D.fromPcrConditions({ ta: 60 }), SRC).summary, /^Ta 60\u202f\u00b0C$/);
});

test("a primer pair pre-populates the PCR mix with the same Ta the thermocycler builder would suggest", () => {
  const XK = load(), D = XK.pipeData, T = XK.thermo;
  const pair = { kind: "primer-pair", tmF: 62, tmR: 60.4, bp: 1203 };
  assert.deepStrictEqual(D.pcrFill(pair), { ta: 55.4, bp: 1203, rxnVolume: null });
  assert.strictEqual(D.pcrFill(pair).ta, T.fromPrimers({ tmF: 62, tmR: 60.4, bp: 1203, polymerase: "taq" }).ta);
  assert.strictEqual(D.pairTa({ tmF: 30, tmR: 31 }), 40);   // clamped like the builder
  assert.strictEqual(D.pcrFill({ kind: "nucleic-acid", conc: 5 }), null);
  const back = D.pcrFill(D.fromPcrConditions({ ta: 57, bp: 500, rxnVolume: 20 }));
  assert.deepStrictEqual(back, { ta: 57, bp: 500, rxnVolume: 20 });
});

test("Ta from the PCR mix drives the cycling stages through applyPcr, and the tools are wired", () => {
  const T = load().thermo, prof = T.applyPcr(T.preset("pcr3"), { ta: 57, extSec: 51 });
  const anneal = prof.stages.flatMap((s) => s.steps).find((x) => x.role === "anneal"), ext = prof.stages.flatMap((s) => s.steps).find((x) => x.role === "extend");
  assert.strictEqual(anneal.temp, 57);
  assert.strictEqual(ext.sec, 51);
  const mix = read("js/tools/pcr-mix.js");
  assert.match(mix, /label: "Target annealing temp \(Ta\)"/);
  assert.match(mix, /label: "Amplicon size"/);
  assert.match(mix, /XK\.consumePipe\("pcr-mix"/);
  assert.match(mix, /target: "thermocycler-builder"[\s\S]*fromPcrConditions/);
  assert.match(read("js/tools/primer-designer.js"), /target: "pcr-mix"/);
  assert.match(read("js/tools/thermocycler-builder.js"), /kind === "pcr-conditions"/);
});

// ---- 2. thermocycler builder -> robot protocol compiler ----
const DECK = "1: plate96 Plate_1\n2: tubes15 tuberack_1 A1=Buffer:1000\n3: tips300";
const row = { Action: "transfer", Reagent: "Buffer", Source_Labware: "tuberack_1", Source_Well: "A1", Dest_Labware: "Plate_1", Dest_Well: "A1", Volume_uL: "50" };
const cfg = (o) => Object.assign({ deck: "ot2", deckText: DECK, left: "p300", right: "none", tipMode: "source" }, o || {});

test("a thermal profile round-trips through the pipe with lid_temp_c and steps[]", () => {
  const XK = load(), T = XK.thermo;
  for (const id of Object.keys(T.PRESETS)) {
    const raw = T.preset(id), pl = T.toPipe(raw);
    assert.strictEqual(pl.kind, "thermal-profile", id);
    assert.strictEqual(pl.lid_temp_c, T.normalize(raw).lid);
    assert.ok(pl.steps.length > 0 && pl.steps.every((x) => "temp_c" in x && "duration_s" in x && "cycles" in x), id);
    const sent = XK.sendTo("robot-protocol-compiler", pl, { id: "thermocycler-builder", title: "Thermocycler profile builder" });
    const back = T.fromPipe(sent.payload);
    assert.ok(back, id);
    assert.strictEqual(Math.round(T.timeline(back).totalSec), Math.round(T.timeline(raw).totalSec), id);
    assert.deepStrictEqual(T.unroll(back).map((x) => x.temp), T.unroll(raw).map((x) => x.temp), id);
  }
  const pl = T.toPipe(T.preset("pcr3"));
  assert.match(XK.sendTo("robot-protocol-compiler", pl, SRC).summary, /^lid 105\u202f\u00b0C, 3 stages, \d+ steps, [\d.]+ min run$/);
  assert.strictEqual(T.fromPipe({ kind: "primer-pair" }), null);
  assert.strictEqual(T.fromPipe(Object.assign({}, pl, { lid_temp_c: 500 })), null, "an invalid lid temperature is refused");
  const bad = T.preset("pcr3"); bad.lid = 500;
  assert.strictEqual(T.toPipe(bad), null);
});

test("the compiler appends a Thermocycler Module block to the Opentrons and PyLabRobot scripts", () => {
  const XK = load(), R = XK.robot, T = XK.thermo;
  const thermo = T.fromPipe(T.toPipe(T.preset("pcr3")));
  const res = R.compile([row], cfg({ deckText: "1: plate96 Plate_1\n2: tubes15 tuberack_1 A1=Buffer:1000\n3: tips300" }));
  assert.deepStrictEqual(res.errors, []);
  const plain = R.generate(res, "opentrons").text;
  assert.ok(!/thermocycler/i.test(plain), "no thermocycler without an imported profile");
  const ot = R.generate(res, "opentrons", { thermo });
  assert.strictEqual(ot.error, "");
  assert.match(ot.text, /tc = protocol\.load_module\("thermocyclerModuleV2"\)/);
  assert.match(ot.text, /tc\.set_lid_temperature\(105\)/);
  assert.match(ot.text, /tc\.execute_profile\(/);
  assert.ok(ot.text.indexOf("p300.aspirate") < ot.text.indexOf("thermocyclerModuleV2"), "the liquid handling runs before the thermal block");
  assert.ok(ot.text.startsWith(plain.trimEnd()), "the liquid handling script is unchanged; the thermal block is appended");
  const pl = R.generate(res, "pylabrobot", { thermo });
  assert.strictEqual(pl.error, "");
  assert.match(pl.text, /from pylabrobot\.thermocycling import OpentronsThermocyclerBackend, OpentronsThermocyclerModuleV2/);
  assert.match(pl.text, /tc = OpentronsThermocyclerModuleV2\(name="tc"/);
  assert.match(pl.text, /await tc\.run_protocol\(tc_profile, block_max_volume=50\)/);
  assert.ok(pl.text.indexOf("lh.aspirate") < pl.text.indexOf("run_protocol") && pl.text.indexOf("run_protocol") < pl.text.indexOf("lh.stop()"));
  // The same lines the builder's own export uses: the compiler block is not a second copy of the profile logic.
  const own = T.toOpentrons(T.preset("pcr3")).text;
  const execBlock = (t) => t.slice(t.indexOf("tc.execute_profile("), t.indexOf("tc.deactivate_lid()"));
  assert.strictEqual(execBlock(ot.text), execBlock(own));
});

test("the Thermocycler Module needs its slots: a deck that uses them is refused, and Auto-layout keeps them free", () => {
  const XK = load(), R = XK.robot, T = XK.thermo;
  const thermo = T.preset("pcr3");
  const res = R.compile([row], cfg({ deckText: "1: plate96 Plate_1\n2: tubes15 tuberack_1 A1=Buffer:1000\n10: tips300" }));
  const g = R.generate(res, "opentrons", { thermo });
  assert.match(g.error, /takes slots 7, 8, 10 and 11, but .* sits in slot 10/);
  const a = R.autoDeck([row], { deck: "ot2", reserve: R.THERMO_SLOTS.ot2 });
  const slots = a.deckText.split("\n").map((l) => l.split(":")[0].trim());
  assert.ok(slots.length >= 3 && !slots.some((s) => R.THERMO_SLOTS.ot2.includes(s)), a.deckText);
  const ok = R.compile([row], cfg({ deckText: a.deckText, left: a.left, right: a.right }));
  assert.strictEqual(R.generate(ok, "opentrons", { thermo }).error, "");
  const flexA = R.autoDeck([row], { deck: "flex", reserve: R.THERMO_SLOTS.flex });
  assert.ok(!flexA.deckText.split("\n").some((l) => /^(A1|B1):/.test(l.trim())), flexA.deckText);
});

test("the compiler receives the profile and says so", () => {
  const tool = read("js/tools/robot-protocol-compiler.js");
  assert.match(tool, /kind === "thermal-profile"/);
  assert.match(tool, /thermo: tp/);
  assert.match(tool, /"thermocycler", "codehl"\]/, "the thermocycler library is loaded with the compiler");
  assert.match(read("js/tools/thermocycler-builder.js"), /XK\.sendTo\("robot-protocol-compiler", pl\)/);
});

test("the generated scripts are valid Python and pass the vendor simulators when they are installed", (t) => {
  const py = [process.env.XOOK_PY, "/tmp/v/bin/python", "python3"].filter(Boolean).find((p) => { try { cp.execFileSync(p, ["-c", "import sys"]); return true; } catch (e) { return false; } });
  if (!py) return t.skip("python is not available");
  const XK = load(), R = XK.robot, T = XK.thermo;
  const thermo = T.fromPipe(T.toPipe(T.preset("touchdown")));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xk-handoff-"));
  const check = (name, text, mode) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    cp.execFileSync(py, ["-I", "-c", "import ast,sys; ast.parse(open(sys.argv[1]).read())", file]);
    return file;
  };
  const res = R.compile([row], cfg({ deckText: "1: plate96 Plate_1\n2: tubes15 tuberack_1 A1=Buffer:1000\n3: tips300" }));
  check("ot2.py", R.generate(res, "opentrons", { thermo }).text);
  check("plr.py", R.generate(res, "pylabrobot", { thermo }).text);
  const fl = R.compile([row], { deck: "flex", deckText: "D1: plate96 Plate_1\nD2: tubes15 tuberack_1 A1=Buffer:1000\nC1: tips1000", left: "f1000", right: "none", tipMode: "source" });
  check("flex.py", R.generate(fl, "opentrons", { thermo }).text);
  const sim = path.join(path.dirname(py), "opentrons_simulate");
  if (fs.existsSync(sim)) for (const f of ["ot2.py", "flex.py"]) {
    const out = cp.spawnSync(sim, [path.join(dir, f)], { encoding: "utf8", env: Object.assign({}, process.env, { OT_API_FF_allowBundleCreation: "1" }) });
    assert.strictEqual(out.status, 0, f + "\n" + out.stdout + out.stderr);
  }
});

// ---- 3. plate reader analyzer -> Western loading ----
const READ = { samples: [{ label: "Ctrl", n: 3, conc: 1200 }, { label: "Treat", n: 3, conc: 800.5 }, { label: "Over", n: 3, conc: null }] };

test("plate reader concentrations are sent as sample_name and conc_ug_ul, converted from the analyzer unit", () => {
  const XK = load(), D = XK.pipeData;
  const p = D.fromPlateSamples(READ, "\u00b5g/mL");
  assert.strictEqual(p.kind, "protein-samples");
  assert.deepStrictEqual(p.samples.map((s) => [s.sample_name, s.conc_ug_ul]), [["Ctrl", 1.2], ["Treat", 0.8005]]);
  assert.strictEqual(p.skipped, 1, "the out-of-range sample is counted, not sent as zero");
  assert.strictEqual(p.units.conc_ug_ul, "\u00b5g/\u00b5L");
  assert.strictEqual(D.fromPlateSamples(READ, "mg/mL").samples[0].conc_ug_ul, 1200);
  assert.strictEqual(D.fromPlateSamples(READ, "ng/\u00b5L").samples[0].conc_ug_ul, 1.2);
  assert.strictEqual(D.fromPlateSamples(READ, ""), null, "no unit, no guess");
  assert.strictEqual(D.fromPlateSamples(READ, "OD units"), null);
  assert.strictEqual(D.fromPlateSamples({ samples: [{ label: "A", conc: null }] }, "\u00b5g/mL"), null);
  const sent = XK.sendTo("protein-wb", p, { id: "plate-reader-analyzer", title: "Plate reader analyzer" });
  assert.match(sent.summary, /^2 samples \(Ctrl, Treat\), conc\. 0\.8005\u20131\.2 \u00b5g\/\u00b5L, read from the plate reader curve, not from OD$/);
});

function loadWb() {
  const XK = load(["grid"]);
  let def = null;
  XK.registerTool = (d) => { def = d; };
  new Function("XK", "window", read("js/tools/protein-wb.js"))(XK, { XK });
  return { XK, parse: def.parse };
}
test("the Western loading table takes imported concentrations without the OD curve and marks them", () => {
  const { XK, parse } = loadWb();
  const p = XK.pipeData.fromPlateSamples(READ, "\u00b5g/mL");
  const untouched = "Ctrl_1\t0.620\t5\nCtrl_2\t0.585\t5\nTreat_1\t0.710\t5\nTreat_2\t0.490\t5";
  const text = parse.samplesWithImport(untouched, p.samples);
  const rows = parse.samples(text);
  assert.deepStrictEqual(rows.map((r) => r.name), ["Ctrl", "Treat"], "the untouched example is replaced");
  assert.ok(rows.every((r) => r.imported && isNaN(r.od) && r.dilution === 1));
  assert.deepStrictEqual(rows.map((r) => r.importedConc), [1.2, 0.8005]);
  // A table the person has already edited keeps its OD rows; the imported rows go below them.
  const mine = "Mine_1\t0.5\t2";
  const mixed = parse.samples(parse.samplesWithImport(mine, p.samples));
  assert.deepStrictEqual(mixed.map((r) => [r.name, r.imported]), [["Mine_1", false], ["Ctrl", true], ["Treat", true]]);
  assert.strictEqual(mixed[0].od, 0.5);
  assert.strictEqual(mixed[0].dilution, 2);
  // A four-column table written back by the grid still reads: empty OD, a real Conc.
  assert.strictEqual(parse.samples("Sample\tOD\tDilution\tConc (\u00b5g/\u00b5L)\nS1\t\t4\t0.5\n").pop().importedConc, 0.5);
  // The old three-column text keeps working exactly as before.
  assert.deepStrictEqual(parse.samples("Ctrl_1\t0.620\t5").map((r) => [r.name, r.od, r.dilution, r.imported]), [["Ctrl_1", 0.62, 5, false]]);
});

test("the plate reader and Western tools are wired to each other", () => {
  assert.match(read("js/tools/plate-reader-analyzer.js"), /XK\.sendTo\("protein-wb", payload\)/);
  assert.match(read("js/tools/plate-reader-analyzer.js"), /fromPlateSamples\(result, unit\(\)\)/);
  const wb = read("js/tools/protein-wb.js");
  assert.match(wb, /XK\.consumePipe\("protein-wb", root\)/);
  assert.match(wb, /kind === "protein-samples"/);
});
