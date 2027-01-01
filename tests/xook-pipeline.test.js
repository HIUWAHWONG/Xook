"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

const store = {};
global.sessionStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
global.location = { hash: "" };
const XK = (globalThis.XK = globalThis.XK || {});
XK.toolAliases = { dilution: "solution-dilution|dilution", molarity: "solution-dilution|molarity", "seq-tools": "sequence-converter" };
require("../js/lib/pipe.js");
require("../js/lib/workbenches.js");
require("../js/lib/xook-pipeline.js");
const P = XK.pipeline;

test("kinds name what they carry, and every carried type is one of the seven", () => {
  for (const [k, v] of Object.entries(P.KINDS)) { assert.ok(P.CARRIES.includes(v.carries), k); assert.ok(v.label.length > 3, k); }
  for (const c of ["sequence", "concentration", "spillover", "plate-map"]) assert.ok(Object.values(P.KINDS).some((v) => v.carries === c), c);
  assert.deepStrictEqual(P.describe({ kind: "protein-samples" }), { kind: "protein-samples", carries: "concentration", label: "Protein concentrations" });
  assert.strictEqual(P.describe({ kind: "brand-new" }).carries, "");
  assert.strictEqual(P.describe(null).kind, "");
});

test("every kind the code sends has a line here", () => {
  const src = ["js/lib/pipe-payloads.js", "js/lib/thermocycler.js", "js/lib/plate-analysis.js", "js/lib/plate-map.js"].map(read).join("\n");
  for (const k of ["primer-pair", "protein-samples", "pcr-conditions", "thermal-profile", "plate-map", "cherry-pick-worklist", "dose-series", "cell-seeding", "serial-dilution", "pcr-mix"]) {
    assert.ok(src.includes('"' + k + '"'), k + " is not in the sources any more");
    assert.ok(P.KINDS[k], k + " is missing from XK.pipeline.KINDS");
  }
});

test("a retired id resolves to the page and tab that replaced it", () => {
  assert.deepStrictEqual(P.resolve("dilution"), { id: "solution-dilution", tab: "dilution" });
  assert.deepStrictEqual(P.resolve("seq-tools"), { id: "sequence-converter", tab: "" });
  assert.deepStrictEqual(P.resolve("gibson"), { id: "gibson", tab: "" });
  assert.strictEqual(P.hashFor("molarity"), "#/solution-dilution?tab=molarity");
  assert.strictEqual(P.hashFor("molarity", "abc"), "#/solution-dilution?tab=molarity&s=abc");
  assert.strictEqual(P.hashFor("gibson", "abc"), "#/gibson?s=abc");
});

test("send parks one packet on the existing bus and a tab id lands on the suite", () => {
  location.hash = "";
  const pk = P.send("dilution", { kind: "dose-series", doses: [1, 2, 3], units: { doses: "\u00b5M" } });
  assert.ok(pk);
  assert.strictEqual(location.hash, "#/solution-dilution?tab=dilution");
  const got = XK.consumePipe("dilution");
  assert.strictEqual(got.payload.kind, "dose-series");
  assert.strictEqual(XK.consumePipe("dilution"), null, "single use");
});

test("numbers worth keeping become tubes, and only protein and dose packets offer any", () => {
  const vals = P.tubeValues({ kind: "protein-samples", samples: [{ sample_name: "A", conc_ug_ul: 2.5 }, { sample_name: "B", conc_ug_ul: 0 }, { sample_name: "C", conc_ug_ul: 4 }] });
  assert.deepStrictEqual(vals.map((v) => [v.name, v.value, v.unit]), [["A", 2.5, "\u00b5g/\u00b5L"], ["C", 4, "\u00b5g/\u00b5L"]]);
  assert.strictEqual(P.tubeValues({ kind: "dose-series", doses: [0.1, 1, 10] }).length, 3);
  assert.deepStrictEqual(P.tubeValues({ kind: "plasmid-construct", seq: "ATG" }), []);
  const saved = [];
  XK.tubes = { add: (t) => { saved.push(t); return { ok: true }; } };
  assert.strictEqual(P.saveTubes({ kind: "protein-samples", samples: [{ sample_name: "A", conc_ug_ul: 2 }] }, "plate-reader-analyzer"), 1);
  assert.strictEqual(saved[0].toolId, "plate-reader-analyzer");
});

test("Continue in Workbench opens the suite, with the tool's own export when it registered one", () => {
  location.hash = "";
  assert.strictEqual(P.continueInWorkbench("ligation"), "plasmid-editor");
  assert.strictEqual(location.hash, "#/plasmid-editor");
  assert.strictEqual(P.continueInWorkbench("molarity"), "", "not in a suite");
  P.registerExporter("restriction", () => ({ kind: "plasmid-construct", seq: "ATGC", circular: true, features: [] }));
  assert.strictEqual(P.continueInWorkbench("restriction"), "plasmid-editor");
  assert.strictEqual(XK.consumePipe("plasmid-editor").payload.kind, "plasmid-construct");
});

test("the layer is wired in, adds no second store and keeps the old entry points", () => {
  const lib = read("js/lib/xook-pipeline.js");
  assert.ok(!/sessionStorage|localStorage/.test(lib.replace(/\/\*[\s\S]*?\*\//, "")), "storage stays in pipe.js");
  assert.strictEqual(typeof XK.sendTo, "function");
  assert.strictEqual(typeof XK.consumePipe, "function");
  assert.match(read("js/app.js"), /XK\.pipeline\.continueInWorkbench/);
  assert.match(read("js/tools/plate-reader-analyzer.js"), /XK\.pipeline\.send\("protein-wb"/);
  assert.match(read("index.html"), /js\/lib\/xook-pipeline\.js/);
});
