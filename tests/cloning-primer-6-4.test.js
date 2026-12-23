/* 6.4.0: oligo diagnostics and order CSV, plasmid map and gel ladder wiring, tour/manual/method configs, DOIs, forbidden words. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

globalThis.XK = globalThis.XK || {};
require("../js/lib/nucleic.js");
require("../js/lib/guided-tour.js");
require("../js/lib/tour-content.js");
const N = globalThis.XK.nucleic, GT = globalThis.XK.guidedTour, TC = globalThis.XK.tourContent;
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("a palindromic oligo is a strong self-dimer; a plain one is not", () => {
  const d = N.oligoDiagnostics([{ name: "A", seq: "GGATCCGGATCC" }, { name: "B", seq: "ATGGCTAGCAAAGGAGAAGAAC" }, { name: "C", seq: "ACGTTGCAAGTCATGGCCTAT" }]);
  assert.ok(d.oligos[0].selfDimerDG < -6, "palindrome dimer " + d.oligos[0].selfDimerDG);
  assert.ok(d.oligos[1].selfDimerDG > d.oligos[0].selfDimerDG);
  assert.strictEqual(d.cross.length, 3);
  assert.ok(d.oligos.every((o) => o.tm > 20 && o.tm < 90 && o.length > 0));
});

test("a GC stem with a short loop is found as a hairpin with the stated energy components", () => {
  const seq = "GCGCGCAAAAGCGCGC";
  const d = N.oligoDiagnostics([{ name: "H", seq }]).oligos[0];
  assert.ok(d.hairpin && d.hairpin.stem >= 5, "stem found");
  const stem = seq.substr(d.hairpin.start, d.hairpin.stem);
  assert.ok(Math.abs(d.hairpinDG - (N.runEnergy(stem) + N.loopPenalty(d.hairpin.loop))) < 1e-9);
  assert.ok(d.hairpinDG < 0);
});

test("a cross-dimer between complementary oligos is strongly negative and reaches the 3' end", () => {
  const f = "ACGTACGTAGCTAGGATC", r = N.reverseComplement(f);
  const d = N.oligoDiagnostics([{ name: "F", seq: f }, { name: "R", seq: r }]);
  assert.ok(d.cross[0].dg < -15, String(d.cross[0].dg));
  assert.strictEqual(d.cross[0].risk, "high"); assert.ok(d.cross[0].threePrime);
});

test("order CSV has a header, CRLF rows, quotes commas and defuses formulas", () => {
  const d = N.oligoDiagnostics([{ name: "P1_F", seq: "GGATCCGGATCCAAAGGATCC" }, { name: "=bad,name", seq: "ATGGCTAGCAAAGGAGAAGAAC" }]);
  const csv = N.orderCsv(d), lines = csv.trim().split("\r\n");
  assert.strictEqual(lines[0], "Name,Sequence_5to3,Length_nt,GC_percent,Tm_C,Hairpin_dG_kcal_mol,Self_dimer_dG_kcal_mol,Notes");
  assert.strictEqual(lines.length, 3);
  assert.ok(lines[1].startsWith("P1_F,GGATCCGGATCCAAAGGATCC,21,"));
  assert.ok(lines[2].startsWith("\"'=bad,name\","), lines[2]);
  assert.ok(/self-dimer/.test(lines[1]));
  assert.ok(!/-0\.0/.test(csv));
});

test("Tm matches the unified nearest-neighbour calculation used in the formula card", () => {
  const ref = JSON.parse(read("tests/tm_reference.json"));
  assert.ok(ref);
  const s = "ATGGCTAGCAAAGGAGAAGAAC", t = N.tmNearestNeighbor(s, { oligoNM: 250, naMM: 50 });
  const dS = t.dS, R = 1.987, expect = (t.dH * 1000) / (dS + R * Math.log(250e-9 / 4)) - 273.15;
  assert.ok(Math.abs(t.tm - expect) < 0.05, t.tm + " vs " + expect);
});

test("tour, manual and method configs exist for the three tools, with the requested steps and DOIs", () => {
  const steps = { "cloning-sim": 5, "primer-designer": 5, gibson: 5 };
  for (const id of Object.keys(steps)) {
    const cfg = GT.get(id);
    assert.ok(cfg, id + " registered");
    assert.strictEqual(cfg.steps.length, steps[id], id + " steps");
    assert.ok(cfg.manual.length >= 4);
    assert.ok(cfg.steps.every((s) => s.target && s.title && s.text));
  }
  const html = (list) => list.map((c) => c.html || "").join("\n");
  assert.ok(html(TC.CLONING_METHODS).includes("10.1093/nar/gku1046"));
  assert.ok(html(TC.PRIMER_METHODS).includes("10.1073/pnas.95.4.1460"));
  assert.ok(html(TC.GIBSON_METHODS).includes("10.1038/nmeth.1318"));
  assert.ok(html(TC.PRIMER_METHODS).includes("16.6"), "the formula card states that the empirical salt form is not used");
  assert.ok(TC.CLONING_MANUAL.some((c) => c.svg) && TC.PRIMER_MANUAL.some((c) => c.svg) && TC.GIBSON_MANUAL.some((c) => c.svg));
});

test("tool source wires the hooks the tours point at and the ladder / view selectors", () => {
  const c = read("js/tools/cloning-sim.js");
  for (const k of ["cl-mapstage", "cl-gelstage", "cl-junctions", "cl-digest", "cl-seamless", "cl-map-linear", "cl-map-circular", "cl-orf", "ladderSel", "G.LADDERS.dna[ladderSel.value]"]) assert.ok(c.includes(k), k);
  const p = read("js/tools/primer-designer.js");
  for (const k of ["pd-template", "pd-conditions", "pd-diag", "diagPanel", "primer-order.csv"]) assert.ok(p.includes(k), k);
  const g = read("js/tools/gibson.js");
  for (const k of ["gb-up", "gb-ins", "gb-settings", "gb-diag", "diagPanel", "tmNearestNeighbor"]) assert.ok(g.includes(k), k);
  assert.ok(read("js/lib/methods-cite.js").includes("roberts2015"));
});

test("6.4.0 wiring: version, changelog link and no forbidden commercial names", () => {
  assert.ok(/^## 6\.4\.0/m.test(read("CHANGELOG.md")) && JSON.parse(read("package.json")).version.split(".").map(Number)[1] >= 4 || JSON.parse(read("package.json")).version.split(".")[0] > 6);
  assert.ok(/^## 6\.4\.0/m.test(read("CHANGELOG.md")) && read("CHANGELOG.md").includes("(#/cloning-sim)"));
  const j = (...a) => a.join("");
  const FORBIDDEN = [j("bench", "ling"), j("snap", "gene"), j("gene", "ious"), j("primer", "3plus"), j("syn", "thego"), j("\\bTI", "DE\\b"), j("\\bI", "CE\\b"), j("graph", "pad"), j("pri", "sm"), j("sig", "ma-aldrich")];
  const re = new RegExp(FORBIDDEN.join("|"), "i");
  for (const f of ["js/tools/cloning-sim.js", "js/tools/primer-designer.js", "js/tools/gibson.js", "js/lib/seq.js", "js/lib/nucleic.js", "js/lib/tour-content.js"]) {
    const body = read(f).split("\n").filter((l) => !/FORBIDDEN|primer3 alternative/i.test(l)).join("\n");
    assert.ok(!re.test(body), f + " mentions a forbidden name: " + (body.match(re) || [])[0]);
  }
});
