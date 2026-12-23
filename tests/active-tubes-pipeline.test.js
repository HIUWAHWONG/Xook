/* Active Tubes drawer: batch hand-over payload, the "null" text bug, FCS Sample wording, +Save Tube wiring
 * and the optional mirror badge. The drawer itself is DOM code, so the page-level behaviour is checked
 * against the source here and against a real page in tests/edges.mjs.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
globalThis.XK = globalThis.XK || {};
require("../js/lib/tubes.js");
const PD = require("../js/lib/pipe-payloads.js");

const tube = (name, value, unit) => ({ id: name, name, value: String(value), unit: unit || "%" });

test("selected tubes pool by trailing replicate number into one group-values dataset", () => {
  const r = PD.fromTubes([tube("Ctrl_1", 10), tube("Ctrl_2", 12), tube("Drug_1", 20), tube("Drug_2", 22)]);
  assert.ok(r.payload, r.error);
  assert.strictEqual(r.payload.kind, "group-values");
  const d = r.payload.datasets[0];
  assert.deepStrictEqual(d.groups.map((g) => g.name), ["Ctrl", "Drug"]);
  assert.deepStrictEqual(d.groups[1].values, [20, 22]);
  assert.strictEqual(d.unit, "%");
  assert.ok(PD.summarize(r.payload).includes("2 groups, n = 4"));
});

test("fewer than two tubes, mixed units and un-groupable names are refused with a sentence", () => {
  assert.match(PD.fromTubes([tube("A_1", 1)]).error, /at least two/i);
  assert.match(PD.fromTubes([tube("A_1", 1, "%"), tube("A_2", 2, "a.u.")]).error, /different units/i);
  assert.match(PD.fromTubes([tube("Alpha", 1), tube("Beta", 2)]).error, /replicate numbers/i);
  assert.match(PD.fromTubes([tube("A_1", "n/a"), tube("A_2", "x")]).error, /at least two/i);
});

test("units that differ only in spelling count as one unit", () => {
  const r = PD.fromTubes([tube("A_1", 1, "\u00b5M"), tube("A_2", 2, "uM"), tube("B_1", 3, "\u03bcM"), tube("B_2", 4, "uM")]);
  assert.ok(r.payload, r.error);
});

test("the drawer never writes a null child into its panels", () => {
  const app = read("js/app.js");
  assert.ok(/tubesPanel\.append\.apply\(tubesPanel,[\s\S]*?\.filter\(Boolean\)\)/.test(app), "the Tubes panel must filter absent parts");
  assert.ok(/logPanel\.append\.apply\(logPanel,[\s\S]*?\.filter\(Boolean\)\)/.test(app), "the Bench Log panel must filter absent parts");
  assert.ok(!/tubesPanel\.append\(\s*h\(/.test(app));
});

test("drawer offers the two batch targets that exist as tools", () => {
  const app = read("js/app.js");
  for (const id of ["stat-test", "barplot"]) {
    assert.ok(app.includes('id: "' + id + '"'), id + " target missing");
    assert.ok(fs.existsSync(path.join(ROOT, "js/tools/" + id + ".js")), id + " is not a tool");
  }
  assert.ok(app.includes("Send to Stat Test") && app.includes("Send to Barplot"));
});

test("raw .fcs files are FCS samples in the FCS workbench, not tubes", () => {
  const src = read("js/tools/fcs-viewer.js").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  const literals = src.match(/"(?:[^"\\\n]|\\.)*"/g).filter((l) => /\s/.test(l) && !/fcs-tube/.test(l));
  // "Apply Gates to All Tubes" is the one button label the product owner specified verbatim.
  assert.deepStrictEqual(literals.filter((l) => /\b[Tt]ubes?\b/.test(l) && l !== '"Apply Gates to All Tubes"'), []);
  assert.ok(src.includes("FCS sample details"));
});

test("+ Save Tube sits next to the key numbers of the five quantitative tools", () => {
  const expect = { "js/tools/fcs-viewer.js": ["% Parent", "Median MFI", "gMFI"], "js/tools/gel-densitometry.js": ["fold"],
    "js/tools/survival-analysis.js": ["median survival"], "js/tools/roc-auc.js": ["AUC", "Cutoff"] };
  for (const [f, words] of Object.entries(expect)) {
    const src = read(f);
    assert.ok(src.includes("XK.tubes.saveButton"), f + " has no save button");
    for (const w of words) assert.ok(src.includes(w), f + " lacks " + w);
  }
});

test("mirror badge: no-store fetch, skipped on the public host, silent on failure", () => {
  const app = read("js/app.js");
  assert.ok(app.includes('"sync-status.json", { cache: "no-store" }'));
  assert.ok(/PUBLIC_HOSTS = [^;]*xook\\\.uk/.test(app));
  assert.ok(/\.catch\(\(\) => \{[^}]*\}\)/.test(app.slice(app.indexOf("function askMirror"))));
  assert.ok(app.includes('"Mirror synced: "'));
  assert.ok(read("scripts/sw-template.js").includes("sync-status.json"));
});
