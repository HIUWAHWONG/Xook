/* v4.8.0: unit-safe pipe handoffs, provenance summaries, boundary guardrails and palette indexing. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

function load() {
  const data = new Map();
  const root = { location: { hash: "" }, sessionStorage: { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) } };
  root.globalThis = root;
  for (const f of ["pipe-units", "pipe-payloads", "pipe", "guardrails", "command-palette"]) new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib", f + ".js"), "utf8"))(root);
  return { XK: root.XK, data };
}
const SRC = { id: "primer-designer", title: "Primer designer" };

test("pipeUnits converts volume, concentration, temperature and length", () => {
  const { XK } = load();
  const U = XK.pipeUnits;
  assert.strictEqual(U.toCanonical("volume", 2, "mL"), 2000);
  assert.strictEqual(U.toCanonical("molar", 5, "mM"), 5000);
  assert.strictEqual(U.toCanonical("massconc", 1, "\u00b5g/\u00b5L"), 1000);
  assert.strictEqual(U.toCanonical("massconc", 1, "ug/uL"), 1000);
  assert.ok(Math.abs(U.toCanonical("temp", 335, "K") - 61.85) < 1e-9);
  assert.strictEqual(U.toCanonical("length", 0.84, "kb"), 840);
  assert.strictEqual(U.toCanonical("volume", 1, "furlong"), null);
  assert.strictEqual(U.convert("volume", 1500, "\u00b5L", "mL"), 1.5);
  assert.strictEqual(U.fmtValue(62.4, "\u00b0C"), "62.4\u202f\u00b0C");
});

test("sendTo normalises declared units and records a provenance summary", () => {
  const { XK, data } = load();
  XK.sendTo("thermocycler-builder", { kind: "primer-pair", tmF: 338.65, tmR: 340, bp: 0.84,
    units: { tmF: { dim: "temp", unit: "K" }, tmR: { dim: "temp", unit: "K" }, bp: { dim: "length", unit: "kb" } } }, SRC);
  const stored = JSON.parse(data.get("xk.pipe"));
  assert.ok(Math.abs(stored.payload.tmF - 65.5) < 1e-6);
  assert.strictEqual(stored.payload.bp, 840);
  assert.deepStrictEqual(stored.payload.units, { tmF: "\u00b0C", tmR: "\u00b0C", bp: "bp" });
  assert.ok(/Ta 60\.5\u202f\u00b0C, 840 bp/.test(stored.summary), stored.summary);
  assert.strictEqual(XK.consumePipe("thermocycler-builder").summary, stored.summary);
});

test("an unknown unit is left alone, never guessed", () => {
  const { XK } = load();
  const r = XK.pipeUnits.normalizePayload({ vol: 3, units: { vol: { dim: "volume", unit: "cups" } } });
  assert.strictEqual(r.payload.vol, 3);
  assert.strictEqual(r.problems.length, 1);
});

test("nucleic-acid payload converts a mass concentration to ng/uL", () => {
  const { XK } = load();
  const p = XK.pipeData.fromNucleicAcid({ conc: 0.05, concUnit: "\u00b5g/\u00b5L", length: 840 });
  assert.strictEqual(p.conc, 50);
  assert.strictEqual(p.units.conc, "ng/\u00b5L");
});

test("boundary guardrails fire on the documented limits", () => {
  const { XK } = load();
  const G = XK.guard;
  assert.ok(G.pipetteVolume(0.3));
  assert.strictEqual(G.pipetteVolume(0.5), null);
  assert.strictEqual(G.pipetteVolume(2), null);
  assert.ok(G.annealing(75, 60, 62));
  assert.ok(G.annealing(50, 60, 62));
  assert.strictEqual(G.annealing(57, 60, 62), null);
  assert.ok(G.spriRatio(0.3));
  assert.ok(G.spriRatio(3));
  assert.strictEqual(G.spriRatio(0.8), null);
  assert.ok(G.stockVsTarget(10, 10, "\u00b5M"));
  assert.ok(G.stockVsTarget(5, 10, "\u00b5M"));
  assert.strictEqual(G.stockVsTarget(100, 10, "\u00b5M"), null);
  assert.strictEqual(G.check({ volumeUl: 0.2, spriX: 0.8 }).length, 1);
});

test("the palette indexes every tool in the manifest", () => {
  const { XK } = load();
  const src = fs.readFileSync(path.join(__dirname, "..", "js/tools-manifest.js"), "utf8");
  const ids = [...src.matchAll(/"id":\s*"([a-z0-9-]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length >= 60, "manifest lists the tools");
  const tools = ids.map((id) => ({ id, title: id.replace(/-/g, " "), category: "", keywords: "" }));
  const entries = XK.commandPalette.buildEntries(tools, []);
  for (const id of ["thermocycler-builder", "hardware-bridge", "robot-protocol-compiler"]) assert.strictEqual(XK.commandPalette.search(entries, id.split("-")[0])[0].kind, "tool");
  assert.strictEqual(entries.length, ids.length);
});
