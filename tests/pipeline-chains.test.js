/* v4.9.0: the remaining hand-over chains, units on every payload, and the small-transfer guardrail. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

function load() {
  const data = new Map();
  const root = { location: { hash: "" }, sessionStorage: { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) } };
  root.globalThis = root;
  for (const f of ["pipe-units", "pipe-payloads", "pipe", "guardrails"]) new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib", f + ".js"), "utf8"))(root);
  return root.XK;
}
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const SRC = { id: "x", title: "X" };

test("a primer pair fills the gel simulator and the ligation insert length", () => {
  const XK = load(), D = XK.pipeData;
  const pair = { kind: "primer-pair", tmF: 62, tmR: 60, bp: 840 };
  assert.deepStrictEqual(D.ampliconFill(pair), { bp: 840, note: "expected amplicon 840 bp" });
  assert.strictEqual(D.ampliconFill({ kind: "nucleic-acid", conc: 5 }), null);
  assert.deepStrictEqual(D.ligationFill(pair), { insConc: "", insLen: "840" });
  assert.strictEqual(D.ligationFill({ conc: 50, length: 1200 }).insConc, "50");
});

test("a seeding plan reaches the plate map with the volume in uL", () => {
  const XK = load(), D = XK.pipeData;
  const p = D.fromSeeding({ cellsPerWell: 50000, wells: 24, volumeUl: 0.5, cellsPerMl: 1e6 });
  assert.strictEqual(p.kind, "cell-seeding");
  const sent = XK.sendTo("plate-map-designer", p, SRC);
  assert.strictEqual(sent.payload.units.volumeUl, "\u00b5L");
  assert.match(sent.summary, /50000 cells per well, 24 wells/);
  assert.match(D.seedingFill(sent.payload).note, /24 wells/);
  assert.strictEqual(D.fromSeeding({ cellsPerWell: 0, wells: 4 }), null);
});

test("a plate map hands its doses to the dose-response tool in uM", () => {
  const XK = load(), D = XK.pipeData;
  const plate = { wells: {
    A1: { conc: 10, unit: "\u00b5M", kind: "sample" }, A2: { conc: 1, unit: "\u00b5M", kind: "sample" }, A3: { conc: 100, unit: "nM", kind: "sample" },
    A4: { conc: 1, unit: "mM", kind: "blank" }, A5: { conc: 10, unit: "\u00b5M", kind: "sample" } } };
  const p = D.fromPlateDoses(plate);
  assert.deepStrictEqual(p.doses, [0.1, 1, 10]);
  assert.strictEqual(D.fromPlateDoses({ wells: { A1: { conc: 1, unit: "\u00b5M" } } }), null);
  assert.strictEqual(D.fromPlateDoses({ wells: { A1: { conc: 1, unit: "furlong" }, A2: { conc: 2, unit: "furlong" }, A3: { conc: 3, unit: "furlong" } } }), null);
  assert.strictEqual(D.doseSeriesFill(p).data.split("\n").length, 4);
});

test("payloads that carry a volume, time or flow declare it and are normalised", () => {
  const XK = load();
  const bridge = XK.sendTo("hardware-bridge", { kind: "robot-script", language: "python", totalUl: 2, durationS: 1.5, units: { totalUl: { dim: "volume", unit: "mL" }, durationS: { dim: "time", unit: "min" } } }, SRC);
  assert.strictEqual(bridge.payload.totalUl, 2000);
  assert.strictEqual(bridge.payload.durationS, 90);
  assert.strictEqual(bridge.payload.units.totalUl, "\u00b5L");
  assert.match(bridge.summary, /python script/);
  assert.match(bridge.summary, /2000 \u00b5L moved/);
  const lc = XK.sendTo("robot-protocol-compiler", { kind: "liquid-class", name: "Glycerol", airGapUl: 0, aspirateUlS: 0.5, units: { aspirateUlS: { dim: "flow", unit: "mL/s" } } }, SRC);
  assert.strictEqual(lc.payload.aspirateUlS, 500);
  assert.match(lc.summary, /Glycerol, air gap 0 \u00b5L, aspirate 500 \u00b5L\/s/);
  // A null field is left alone, never turned into 0.
  const mix = XK.pipeData.fromMasterMix({ components: [{ name: "Water", perRxn: 5 }], reactions: 4, extraPct: 10 });
  assert.strictEqual(XK.sendTo("liquid-handler", mix, SRC).payload.rxnVolumeUl, null);
});

test("every Send-to builder in the tools declares units", () => {
  const need = { "js/tools/plate-map-designer.js": 2, "js/tools/bead-cleanup-simulator.js": 1, "js/tools/robot-protocol-compiler.js": 1, "js/tools/thermocycler-builder.js": 1, "js/tools/liquid-class-tuner.js": 1, "js/tools/plate-reader-analyzer.js": 0 };
  for (const [f, n] of Object.entries(need)) assert.ok((read(f).match(/units: \{/g) || []).length >= n, f + " should declare units");
  assert.match(read("js/lib/plate-analysis.js"), /units: \{ totalUl/);
  assert.match(read("js/lib/pipe-payloads.js"), /fromSerialDilution[\s\S]*units: \{ volumeUl/);
});

test("smallTransfers counts the transfers under 0.5 uL and ignores zero", () => {
  const G = load().guard;
  assert.strictEqual(G.smallTransfers([5, 1, 0.5, 0]), null);
  const n = G.smallTransfers([0.2, 0.4, 10, 0]);
  assert.strictEqual(n.id, "pipette-min");
  assert.match(n.text, /2 transfers are below 0\.5 \u00b5L \(smallest 0\.2 \u00b5L\)/);
  assert.match(G.smallTransfers([0.3]).text, /^1 transfer is below/);
});

test("the guardrails are wired into the compiler, liquid handler, dilution and percent-molarity tools", () => {
  for (const f of ["js/tools/robot-protocol-compiler.js", "js/tools/liquid-handler.js"]) assert.match(read(f), /XK\.guard\.smallTransfers/, f);
  assert.match(read("js/lib/panel-dilution.js"), /XK\.guard\.pipetteVolume/);
  assert.match(read("js/lib/panel-dilution.js"), /XK\.guard\.stockVsTarget/);
  assert.match(read("js/tools/percent-molarity.js"), /XK\.guard\.stockVsTarget/);
});

test("no emoji or glyph characters are left on tool buttons", () => {
  const dir = path.join(__dirname, "..", "js/tools");
  const bad = /[\u2713\u2714\u2717\u2715\u26a0\u25b6\u270e\u2605\u2606\u{1F300}-\u{1FAFF}]/u;
  for (const f of fs.readdirSync(dir)) assert.ok(!bad.test(fs.readFileSync(path.join(dir, f), "utf8")), f);
  assert.match(read("js/tools/maintenance.js"), /XK\.ui\.glyph\("check"\)/);
});
