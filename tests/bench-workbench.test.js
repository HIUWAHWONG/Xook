/* 6.8.0 workbench: RCF/RPM numbers at r_min/r_av/r_max, schematic builders, unit pills, wiring and the trademark scan. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

globalThis.XK = globalThis.XK || {};
require("../js/lib/units.js");
const B = require("../js/lib/bench.js");
const D = require("../js/lib/bench-diagrams.js");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("RCF = 1.118e-5 x r x rpm^2 and its inverse", () => {
  assert.ok(Math.abs(B.rpmToRcf(13000, 8.5) - 1.118e-5 * 8.5 * 13000 * 13000) < 1e-6);
  assert.ok(Math.abs(B.rpmToRcf(13000, 8.5) - 16060.1) < 0.5);
  assert.ok(Math.abs(B.rcfToRpm(B.rpmToRcf(5000, 15), 15) - 5000) < 1e-9);
});

test("r_min, r_av and r_max forces scale linearly with the radius", () => {
  const R = B.radiiRcf(13000, 8.5, 5.5);
  assert.strictEqual(R.rav.r, 7);
  assert.ok(Math.abs(R.rmax.g - 16060.1) < 0.5);
  assert.ok(Math.abs(R.rav.g - 1.118e-5 * 7 * 13000 ** 2) < 1e-6);
  assert.ok(Math.abs(R.rmin.g - 10392.2) < 0.5);
  assert.ok(Math.abs(R.rav.g / R.rmax.g - 7 / 8.5) < 1e-12);
});

test("without a valid r_min only r_max is returned", () => {
  for (const bad of [NaN, 0, -1, 9, 8.5]) { const R = B.radiiRcf(1000, 8.5, bad); assert.strictEqual(R.rav, null); assert.strictEqual(R.rmin, null); }
});

test("the three schematics render labelled SVG and say they are schematics", () => {
  const d = D.dilution({ v1: 10e-6, diluent: 90e-6, v2: 100e-6, labels: { c1: "100 uM", c2: "10 uM", v1: "10 uL", dil: "90 uL", v2: "100 uL" } });
  assert.match(d, /^<svg[\s\S]*<\/svg>$/); assert.match(d, /10 uL/); assert.match(d, /not to scale/); assert.match(d, /aria-label/);
  const rows = Array.from({ length: 6 }, (_, i) => ({ n: i + 1, conc: "c" + (i + 1), frac: 0.1 }));
  const s = D.serial({ stock: { conc: "1 mg/mL" }, tubes: rows, arrow: "+100 uL", header: "h" });
  assert.strictEqual((s.match(/>Tube \d</g) || []).length, 6); assert.match(s, /\+100 uL/); assert.match(s, /not to scale/);
  const many = D.serial({ stock: { conc: "x" }, tubes: Array.from({ length: 20 }, (_, i) => ({ n: i + 1, conc: "c", frac: 0.1 })), arrow: "+1" });
  assert.match(many, /\+\d+ tubes/);
  const c = D.centrifuge({ rmax: 8.5, rmin: 5.5, labels: { rmax: "r_max 8.5 cm", rav: "r_av 7 cm", rmin: "r_min 5.5 cm", callout: "13,000 rpm" } });
  for (const k of ["r_max", "r_av", "r_min", "axis of rotation", "Schematic, not to scale"]) assert.ok(c.includes(k), k);
  assert.doesNotMatch(D.centrifuge({ rmax: 8.5, rmin: NaN, labels: { rmax: "r_max" } }), /r_av 7/);
});

test("dilution schematic liquid heights follow the volumes", () => {
  const d = D.dilution({ v1: 25, diluent: 75, v2: 100, labels: {} });
  const h = (cls) => Number((new RegExp('height="([\\d.]+)" class="' + cls + '"').exec(d) || [])[1]);
  assert.ok(Math.abs(h("wbd-dil") / h("wbd-stock") - 3) < 0.1);
});

test("CSV quotes commas and quotes", () => {
  assert.strictEqual(D.csv([["a,b", 'c"d'], [1, 2]]), '"a,b","c""d"\n1,2');
});

test("tools are wired to the workbench, the lazy lib and the unit pills", () => {
  for (const f of ["js/lib/panel-dilution.js", "js/lib/panel-serial-dilution.js", "js/tools/centrifuge.js"]) {
    const src = read(f);
    assert.match(src, /workbench\(/); assert.match(src, /needs: \["benchdiagrams"\]/);
  }
  assert.match(read("js/lib/panel-dilution.js"), /\["M", "mM", "µM", "nM", "mg\/mL", "µg\/mL", "X", "% \(w\/v\)"\]/);
  assert.match(read("js/lib/panel-serial-dilution.js"), /label: "1:2"[\s\S]*label: "1:5"[\s\S]*label: "1:10"[\s\S]*label: "Custom"/);
  assert.match(read("js/tools/centrifuge.js"), /300[\s\S]*12000[\s\S]*16000/);
  assert.match(read("scripts/build-pages.mjs"), /benchdiagrams: "js\/lib\/bench-diagrams.js"/);
  assert.match(read("js/app.js"), /benchdiagrams: "js\/lib\/bench-diagrams.js"/);
});

test("changelog, version and Support button agree; no commercial names (the repo-wide scan in fcs-parser.test.js covers these files)", () => {
  assert.match(JSON.parse(read("package.json")).version, /^\d+\.\d+\.\d+$/);
  const top = read("CHANGELOG.md").split("## 6.7.0")[0];
  for (const id of ["dilution", "serial-dilution", "centrifuge"]) assert.ok(top.includes("(#/" + id + ")"), id);
  for (const f of ["solution-dilution-calculator.html", "centrifuge-calculator.html"]) assert.match(read(f), /Support Xook/);
});
