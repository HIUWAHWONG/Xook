/* Bench-side micro-interactions: ELN text, volume preset rules, keyboard helpers and the wiring. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const B = require("../js/lib/bench-ux.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("elnText lists exact amounts, notes and an attribution footer", () => {
  const t = B.elnText({
    primary: { label: "Tris base", value: "6.057 g" },
    rows: [["NaCl", "8.766 g"]],
    steps: ["Dissolve in 800 mL water", "Adjust pH"],
    benchNotes: ["Store at 4 \u00b0C"],
    alerts: [{ level: "warn", text: "Check the unit" }],
  }, { title: "1X TBS", toolId: "buffers", now: new Date(2026, 11, 29), inputs: [["Target final volume", "1 L"], ["Empty", ""]] });
  assert.match(t, /^1X TBS \(2026-12-29\)/);
  assert.match(t, /Inputs: Target final volume 1 L$/m);
  assert.match(t, /Tris base: 6\.057 g/);
  assert.match(t, /1\. Dissolve in 800 mL water/);
  assert.match(t, /- Store at 4 \u00b0C/);
  assert.match(t, /Calculated via https:\/\/xook\.uk\/buffers-calculator$/);
  assert.doesNotMatch(t, /Empty/);
  assert.doesNotMatch(t, /[*#`]/);
});

test("suite panels point at the suite page", () => {
  assert.equal(B.pageUrl("molarity"), "https://xook.uk/solution-dilution-calculator");
});

test("preset chips are offered for total volumes only", () => {
  for (const l of ["Target final volume", "Final volume (V2)", "Bottle volume", "Volume to prepare", "Broth volume"]) assert.ok(B.wantsPresets(l), l);
  for (const l of ["Stock volume (V1)", "Volume per plate", "Lysis volume per sample", "Concentration", "Reaction volume"]) assert.ok(!B.wantsPresets(l), l);
});

test("a preset is expressed in the unit the field offers", () => {
  const one = B.PRESETS[4];
  assert.deepEqual(B.applyPreset(one, ["\u00b5L", "mL", "L"]), { value: "1000", unit: "mL" });
  assert.deepEqual(B.applyPreset(one, ["L"]), { value: "1", unit: "L" });
  assert.deepEqual(B.applyPreset(B.PRESETS[0], ["\u00b5L"]), { value: "10000", unit: "\u00b5L" });
  assert.equal(B.applyPreset(one, ["g"]), null);
});

test("wiring: button, chips, keyboard and print rules are present", () => {
  const app = read("js/app.js"), css = read("css/app.css");
  assert.match(app, /benchUx\.elnButton/);
  assert.match(app, /watchPresets\(body\)/);
  assert.match(app, /benchUx\.wireKeyboard\(document\)/);
  assert.match(css, /@media print[\s\S]*\.print-head \{ display: block/);
  assert.match(css, /\.preset-chips[\s\S]*display: none !important/);
});

test("a field with its own microlitre list gets short labels and values", () => {
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "js/tools/transformation-efficiency.js"), "utf8");
  assert.match(src, /"250,500,1000"/);
  assert.match(src, /"50,100,200"/);
});
