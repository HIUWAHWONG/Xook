/* 6.9.0: ligation molar maths, digest fragment sizes, master mix volumes with overage, the three schematics, wiring and the FCS sample strip. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

globalThis.XK = globalThis.XK || {};
require("../js/lib/units.js");
require("../js/lib/nucleic.js");
const B = require("../js/lib/bench.js");
require("../js/lib/bench-diagrams.js");
require("../js/lib/gel-physics.js");
const CL = require("../js/lib/cloning.js");
const D = require("../js/lib/cloning-diagrams.js");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const close = (a, b, e) => assert.ok(Math.abs(a - b) <= (e || 1e-9), a + " vs " + b);

test("ligation: insert ng = ratio x vector ng x insert bp / vector bp", () => {
  for (const [vl, vm, il, r] of [[5400, 50, 1200, 3], [3000, 100, 300, 5], [4000, 25, 4000, 1], [2686, 50, 800, 7]]) {
    const p = D.ligationPlan({ vecLen: vl, vecNg: vm, insLen: il, ratio: r, totalUl: 20 });
    close(p.insNg, r * vm * il / vl);
    // The molar ratio recovered from the fmol amounts is the requested one.
    close(p.insFmol / p.vecFmol, r, 1e-9);
  }
  close(D.ligationPlan({ vecLen: 5400, vecNg: 50, insLen: 1200, ratio: 3, totalUl: 20 }).insNg, 33.3333333333, 1e-6);
});

test("ligation: fmol uses 660 g/mol per bp and the recipe fills water", () => {
  close(D.fmol(1000, 1000), 1e6 / 660 * 1, 1e-9);                 // 1 ug of 1 kb is about 1.515 pmol
  const p = D.ligationPlan({ vecLen: 5400, vecNg: 50, insLen: 1200, ratio: 3, totalUl: 20, vecConc: 50, insConc: 20 });
  close(p.bufferUl, 2); close(p.ligaseUl, 1); close(p.vecUl, 1); close(p.insUl, p.insNg / 20);
  close(p.waterUl, 20 - 1 - p.insNg / 20 - 2 - 1);
  assert.ok(isNaN(D.ligationPlan({ vecLen: 5400, vecNg: 50, insLen: 1200, ratio: 3, totalUl: 10 }).waterUl), "no concentrations, no water volume");
  close(D.ligationPlan({ vecLen: 5400, vecNg: 50, insLen: 1200, ratio: 3, totalUl: 10 }).bufferUl, 1);
  for (const bad of [{ vecLen: 0 }, { insLen: -1 }, { vecNg: 0 }, { ratio: 0 }]) assert.throws(() => D.ligationPlan(Object.assign({ vecLen: 5400, vecNg: 50, insLen: 1200, ratio: 3, totalUl: 20 }, bad)));
});

test("ligation schematic draws one insert per unit of ratio, with fmol labels, and says it is a schematic", () => {
  const svg = D.ligation({ vecLen: 5400, insLen: 1200, ratio: 3, vecFmol: 14.03, insFmol: 42.09, vecNg: 50, insNg: 33.3 });
  assert.strictEqual((svg.match(/class="wbd-ins"/g) || []).length, 3);
  for (const k of ["fmol", "Vector 5,400 bp", "Recombinant plasmid 6,600 bp", "not to scale", "aria-label"]) assert.ok(svg.includes(k), k);
  assert.strictEqual((D.ligation({ vecLen: 5400, insLen: 1200, ratio: 1, vecFmol: 1, insFmol: 1, vecNg: 1, insNg: 1 }).match(/class="wbd-ins"/g) || []).length, 1);
  assert.strictEqual((D.ligation({ vecLen: 5400, insLen: 1200, ratio: 20, vecFmol: 1, insFmol: 1, vecNg: 1, insNg: 1 }).match(/class="wbd-ins"/g) || []).length, 8, "capped at 8");
  assert.match(D.ligation({ vecLen: 0, insLen: 1, ratio: 1 }), /Enter the vector/);
});

const seqA = "GAATTC" + "A".repeat(94) + "GGATCC" + "C".repeat(200);   // 306 bp: EcoRI at 1, BamHI at 101
test("digest: circular and linear fragment sizes add up to the length", () => {
  const circ = D.digest(seqA, true, ["EcoRI", "BamHI"]);
  assert.deepStrictEqual(circ.cuts, [1, 101]);
  assert.deepStrictEqual(circ.fragments.map((f) => f.size), [206, 100]);
  const lin = D.digest(seqA, false, ["EcoRI", "BamHI"]);
  assert.deepStrictEqual(lin.fragments.map((f) => f.size), [205, 100, 1]);
  for (const d of [circ, lin]) { close(d.fragments.reduce((s, f) => s + f.size, 0), 306); close(d.fragments.reduce((s, f) => s + f.pct, 0), 100, 1e-9); }
  close(circ.fragments[0].pct, 100 * 206 / 306, 1e-9);
  // One cut linearises a plasmid; no cut leaves it whole.
  assert.deepStrictEqual(D.digest(seqA, true, ["EcoRI"]).fragments.map((f) => f.size), [306]);
  assert.deepStrictEqual(D.digest(seqA, true, ["XhoI"]).fragments.map((f) => f.size), [306]);
  assert.deepStrictEqual(D.digest(seqA, false, ["EcoRI"]).fragments.map((f) => f.size), [305, 1]);
});

test("digest agrees with the cloning simulator for every shared enzyme", () => {
  let x = 3, s = "";
  for (let i = 0; i < 1800; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; s += "ACGT"[(x >> 16) & 3]; }
  s = s.slice(0, 400) + "GAATTCGGATCCAAGCTTCTCGAGGCTAGC" + s.slice(430);
  for (const circ of [true, false]) {
    for (const e of D.ENZYMES.map((q) => q[0]).filter((n) => n !== "BsaI")) {
      assert.deepStrictEqual(D.digest(s, circ, [e]).fragments.map((f) => f.size), CL.digest(s, circ, [e]).sizes, e + (circ ? " circular" : " linear"));
    }
    assert.deepStrictEqual(D.digest(s, circ, ["EcoRI", "HindIII"]).fragments.map((f) => f.size), CL.digest(s, circ, ["EcoRI", "HindIII"]).sizes);
  }
});

test("digest: BsaI cuts outside its site on either orientation", () => {
  const fwd = "A".repeat(50) + "GGTCTC" + "A".repeat(100), rev = "A".repeat(50) + "GAGACC" + "A".repeat(100);
  assert.deepStrictEqual(D.cutsFor(fwd, false, "BsaI").cuts, [57]);
  assert.deepStrictEqual(D.cutsFor(rev, false, "BsaI").cuts, [45]);
  assert.deepStrictEqual(D.cutsFor("A".repeat(30) + "GGTCTC", true, "BsaI").sites, [31]);
});

test("digest reaction mix: buffer 1/10, 1 uL per enzyme, DNA from its concentration, water fills", () => {
  const m = D.digestMix({ ng: 1000, totalUl: 50, conc: 100, enzymes: ["EcoRI", "BamHI"] });
  assert.deepStrictEqual(m.rows.map((r) => [r.name, r.ul]), [["Nuclease-free water", 33], ["DNA (1000 ng)", 10], ["10X reaction buffer", 5], ["EcoRI", 1], ["BamHI", 1]]);
  close(m.rows.reduce((s, r) => s + r.ul, 0), 50);
  assert.strictEqual(m.alerts.length, 0);
  assert.ok(D.digestMix({ ng: 1000, totalUl: 10, conc: 100, enzymes: ["EcoRI", "BamHI"] }).alerts.some((a) => /more than the 10 uL/.test(a)));
  assert.ok(D.digestMix({ ng: 100, totalUl: 10, conc: 200, enzymes: ["EcoRI", "BamHI"] }).alerts.some((a) => /Enzyme is 20%/.test(a)));
  assert.ok(isNaN(D.digestMix({ ng: 100, totalUl: 20, conc: NaN, enzymes: ["EcoRI"] }).dnaUl));
  assert.throws(() => D.digestMix({ ng: 0, totalUl: 20, conc: 1, enzymes: [] }));
});

test("digest figure: cut positions, a gel with a ladder and a schematic note", () => {
  const svg = D.digestFigure({ digest: D.digest(seqA, true, ["EcoRI", "BamHI"]), enzymes: ["EcoRI", "BamHI"] });
  for (const k of ["circular", ">1<", ">101<", "agarose", "Ladder", "Digest", "not to scale", "EcoRI + BamHI"]) assert.ok(svg.includes(k), k);
  assert.ok(D.digestFigure({ digest: D.digest(seqA, false, ["EcoRI"]), enzymes: ["EcoRI"] }).includes("linear"));
  assert.match(D.digestFigure({ digest: null }), /Paste a sequence/);
  assert.strictEqual(D.gelPercent([200, 3000]), 2); assert.strictEqual(D.gelPercent([1000, 3000]), 1); assert.strictEqual(D.gelPercent([1000, 9000]), 0.8);
});

test("master mix: overage multiplies every component, water fills, template is not in the mix", () => {
  const rows = D.presetRows("mix2x", 25).map(([name, ul]) => ({ name, perRxn: ul }));
  const r = B.masterMix({ components: rows, reactions: 10, extraPct: 10, rxnVolume: 25, templateVolume: 2 });
  close(r.reactionsWithExtra, 11);
  close(r.rows[0].total, 137.5); close(r.rows[1].total, 11);
  const water = r.rows[r.rows.length - 1];
  close(water.perRxn, 25 - 2 - 14.5); close(water.total, (25 - 2 - 14.5) * 11);
  close(r.mixPerRxn, 23); close(r.mixTotal, 253);
  for (const pct of [5, 10, 15]) close(B.masterMix({ components: rows, reactions: 8, extraPct: pct, rxnVolume: 20, templateVolume: 1 }).reactionsWithExtra, 8 * (1 + pct / 100));
});

test("master mix presets scale to the reaction volume and list pipetting order", () => {
  for (const k of Object.keys(D.PRESETS)) {
    const a = D.presetRows(k, 25), b = D.presetRows(k, 50);
    a.forEach((row, i) => close(b[i][1], row[1] * 2, 1e-9));
    const used = a.reduce((s, x) => s + x[1], 0);
    assert.ok(used < 25 - 2, k + " leaves room for water and template");
  }
  const names = D.pipettingOrder([{ name: "Taq DNA polymerase (5 U/uL)" }, { name: "Forward primer" }, { name: "dNTP mix" }, { name: "10X PCR buffer" }, { name: "Nuclease-free water" }]).map((r) => r.name);
  assert.deepStrictEqual(names, ["Nuclease-free water", "10X PCR buffer", "dNTP mix", "Forward primer", "Taq DNA polymerase (5 U/uL)"]);
});

test("PCR tube schematic: layer heights follow the volumes, three-step cycle, schematic note", () => {
  const svg = D.pcrFigure({ rows: [{ name: "Nuclease-free water", perRxn: 8.5 }, { name: "2X PCR master mix", perRxn: 12.5 }, { name: "Forward primer", perRxn: 1 }], template: 3, rxn: 25, ta: 58, bp: 1500 });
  const hs = [...svg.matchAll(/<rect [^>]*height="([\d.]+)" class="wbd-l(\d)"/g)].map((m) => Number(m[1]));
  assert.strictEqual(hs.length, 4);
  close(hs[1] / hs[0], 12.5 / 8.5, 0.05);
  for (const k of ["Denature 95", "Anneal 58", "Extend 72", "90 s"]) assert.ok(svg.includes(k), k);
  assert.ok(svg.includes("not to scale"));
  assert.match(D.pcrFigure({ rows: [], rxn: 0 }), /Enter the reaction volume/);
});

test("tools are wired to the workbench, the lazy lib and the pills", () => {
  for (const [f, lib] of [["ligation", "cloningdiagrams"], ["restriction", "cloningdiagrams"], ["pcr-mix", "cloningdiagrams"]]) {
    const src = read("js/tools/" + f + ".js");
    assert.match(src, /workbench\(/); assert.match(src, /needs: \[[^\]]*"cloningdiagrams"/); assert.match(src, /pills\(/);
    assert.doesNotMatch(src, /innerHTML\s*\+=/);
    assert.match(read(f === "pcr-mix" ? "pcr-mix-calculator.html" : f + "-calculator.html"), /Support Xook/);
  }
  assert.match(read("js/app.js"), /cloningdiagrams: "js\/lib\/cloning-diagrams.js"/);
  assert.match(read("scripts/build-pages.mjs"), /cloningdiagrams: "js\/lib\/cloning-diagrams.js"/);
  // The hand-overs of 4.9.1 still land: the pipe consumers and senders stay in place.
  assert.match(read("js/tools/pcr-mix.js"), /XK\.consumePipe\("pcr-mix"/); assert.match(read("js/tools/ligation.js"), /XK\.consumePipe\("ligation"/);
  assert.match(read("js/tools/restriction.js"), /fromRestriction/); assert.match(read("js/tools/pcr-mix.js"), /fromPcrConditions/);
});

test("two-column desktop layout (42/58) stacks on small screens", () => {
  const css = read("css/app.css");
  assert.match(css, /\.wb-grid \{ grid-template-columns: minmax\(0, 42fr\) minmax\(0, 58fr\)/);
  assert.match(css, /@media \(max-width: \d+px\) \{\s*\.wb-grid \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  for (const re of [/\.wb-custom:not\(\.wb-custom-open\)/, /\.wbd-ring/, /\.wbd-gel/, /\.wbd-profile/, /\.wbd-l0/]) assert.match(css, re, String(re));
});

test("FCS sample strip: fixed-size micro-radius chips with role and remove on every chip, tool bar below a hairline", () => {
  const src = read("js/tools/fcs-viewer.js"), css = read("css/app.css");
  const fn = src.slice(src.indexOf("function renderStrip()"), src.indexOf("function renderTubeCard()"));
  assert.doesNotMatch(fn, /" ev\."/, "no event-count badge in the chip");
  assert.doesNotMatch(fn, /fcs-tube-meta/);
  assert.match(fn, /role = sel\([\s\S]*?del = h\(/);
  assert.doesNotMatch(fn, /if \(active\) \{\s*role = sel/, "role and remove are not active-only");
  assert.match(fn, /const LIMIT = 8/); assert.match(fn, /"Show all \(" \+ state\.tubes\.length \+ "\)"/); assert.match(fn, /"Collapse"/);
  assert.match(fn, /title: t\.name \+ " \(" \+ t\.ds\.count/);
  assert.doesNotMatch(fn, /stripActs/, "actions live in the bar under the chips, not in the chip row");
  assert.match(src, /class: "fcs-stripbar" \}, compBar, h\("span", \{ class: "fcs-strip-acts"/);
  assert.match(src, /"FCS Samples \(" \+ state\.tubes\.length/);
  assert.match(css, /\.fcs-strip \{ flex: 1 1 260px; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px/);
  assert.match(css, /\.fcs-tube \{[^}]*height: 30px[^}]*border-radius: 6px/);
  assert.doesNotMatch(css, /\.fcs-strip \{[^}]*overflow-x: auto/, "no horizontal clipping on the strip");
  assert.doesNotMatch(css, /fcs-tube-meta|fcs-strip-arrow/, "removed rules are gone");
  assert.doesNotMatch(src, /"\\u2190 Parent"|\\u25be/, "no text arrows in the plot bars");
  assert.match(fn, /fcs-tube-ov/); assert.match(src, /if \(q\.ovOff && q !== t\) return;/);
});

test("changelog, version and Support button agree for 6.9.0", () => {
  assert.strictEqual(JSON.parse(read("package.json")).version, JSON.parse(read("package-lock.json")).version);
  const top = read("CHANGELOG.md").split("## 6.8.0")[0].split("## 6.9.0")[1];
  assert.ok(top, "6.9.0 heading kept");
  for (const id of ["ligation", "restriction", "pcr-mix", "fcs-viewer"]) assert.ok(top.includes("(#/" + id + ")"), id);
  // Vendor and product names are covered by the repository-wide scan in fcs-parser.test.js; these new files are in its reach.
  for (const f of ["js/lib/cloning-diagrams.js", "js/tools/ligation.js", "js/tools/restriction.js", "js/tools/pcr-mix.js"]) assert.ok(fs.existsSync(path.join(root, f)));
});
