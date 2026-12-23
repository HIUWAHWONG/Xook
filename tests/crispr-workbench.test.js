/* 6.2.0: CRISPR workbenches. Chromatogram window, indel spectrum, guide scoring, cloning oligos, tour and manual configs, DOIs. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

globalThis.XK = globalThis.XK || {};
require("../js/lib/crispr-edit.js");
require("../js/lib/crispr-guide.js");
require("../js/lib/guided-tour.js");
require("../js/lib/tour-content.js");
const E = globalThis.XK.crisprEdit, G = globalThis.XK.crisprGuide, GT = globalThis.XK.guidedTour, TC = globalThis.XK.tourContent;
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("siteLayout places the PAM 3' of a forward guide and 5' of a reverse-strand guide", () => {
  const f = E.siteLayout(E.locateGuide(E.DEMO_SEQ, E.DEMO_GUIDE));
  assert.deepStrictEqual(f.guide, [58, 78]); assert.deepStrictEqual(f.pam, [78, 81]); assert.strictEqual(f.cut, 75);
  const r = E.siteLayout(E.locateGuide(E.rc(E.DEMO_SEQ), E.DEMO_GUIDE));
  assert.strictEqual(r.pam[1], r.guide[0]); assert.strictEqual(r.strand, "-");
});

test("viewWindow centres both reads on the cut and keeps four channels", () => {
  const d = E.demo(), site = E.locateGuide(d.wt.bases, d.guide);
  const w = E.viewWindow(d.wt, site.cut, 20);
  assert.deepStrictEqual(Object.keys(w.channels).sort(), ["A", "C", "G", "T"]);
  assert.ok(w.max > 0 && w.calls.length === 40);
  const xs = w.channels.A.map((p) => p[0]);
  assert.ok(Math.min.apply(null, xs) < -15 && Math.max.apply(null, xs) > 15);
  assert.ok(xs.every((v, i) => i === 0 || v >= xs[i - 1]), "x is increasing");
  // The cut sits between base cut-1 and base cut, i.e. at relative position 0.
  assert.strictEqual(w.calls.find((c) => c.rel === 0.5).base, d.wt.bases[site.cut]);
});

test("spectrum pads to +-20 bp and marks the unfitted sizes; frame classes are 3n, 3n+1, 3n+2", () => {
  const d = E.demo(), res = E.analyze(d.wt, d.sample, d.guide);
  assert.ok(res.ok);
  const sp = E.spectrum(res.rows, 20);
  assert.strictEqual(sp.length, 41);
  assert.ok(sp.filter((r) => r.fitted).length === 21 && sp.filter((r) => !r.fitted).every((r) => r.fraction === 0 && Math.abs(r.indel) > 10));
  assert.strictEqual(sp.reduce((a, r) => a + r.fraction, 0).toFixed(6), "1.000000");
  assert.strictEqual(E.frameClass(3), "in frame (3n)"); assert.strictEqual(E.frameClass(1), "frameshift (3n+1)");
  assert.strictEqual(E.frameClass(-1), "frameshift (3n+2)"); assert.strictEqual(E.frameClass(0), "none");
  assert.ok(res.baselineNoise >= 0 && res.baselineNoise < 0.5);
});

test("cloning oligos carry CACC / AAAC overhangs and add a G/C pair only when needed", () => {
  const a = E.cloningOligos("CCGGCAAGCTGCCCGTGCCC", "BbsI");
  assert.strictEqual(a.forward, "CACCGCCGGCAAGCTGCCCGTGCCC");
  assert.strictEqual(a.reverse, "AAAC" + E.rc("CCGGCAAGCTGCCCGTGCCC") + "C");
  const b = E.cloningOligos("gaccggcaagctgcccgtgc", "BsmBI");
  assert.strictEqual(b.forward, "CACCGACCGGCAAGCTGCCCGTGC"); assert.strictEqual(b.reverse, "AAAC" + E.rc("GACCGGCAAGCTGCCCGTGC"));
  assert.strictEqual(b.enzyme, "BsmBI"); assert.strictEqual(E.cloningOligos("ACGT", "BbsI"), null);
});

test("findSites finds NGG and TTTV sites on both strands", () => {
  const seq = "ATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATC";
  const cas9 = G.findSites(seq, "spcas9");
  assert.ok(cas9.length > 3 && cas9.every((h) => /^.GG$/.test(h.pam) && h.spacer.length === 20));
  const rev = G.findSites(G.rc(seq), "spcas9").filter((h) => h.strand === "-");
  assert.ok(rev.length > 0);
  const t = "CCCTTTAGGGGCATCGATCGGATCGATCGAACCC" + "TTTCAAAA";
  const c12 = G.findSites(t, "cas12a");
  assert.ok(c12.some((h) => h.strand === "+" && h.pam === "TTTA" && h.spacer === t.slice(7, 27)));
  assert.ok(G.findSites("TTTTGGGGGGGGGGGGGGGGGGGGGGGG", "cas12a").every((h) => h.pam !== "TTTT"));
});

test("scoring: GC window, 3' base, poly-T; weights follow the documented rule", () => {
  assert.strictEqual(G.scoreGuide("ACGTACGTACGTACGTACGG", "spcas9").score, 90);   // 50 + 25 (GC 50%) + 15 (G at 20)
  assert.strictEqual(G.scoreGuide("ACGTACGTACGTACGTACGT", "spcas9").score, 65);   // 50 + 25 - 10
  assert.strictEqual(G.scoreGuide("TTTTAAAAAAAAAAAAAAAA", "spcas9").score, 0);    // GC 0: 50 - 20 - 35 clipped
  assert.strictEqual(G.scoreGuide("ACGTACGTACGTACGTACGT", "cas12a").score, 75);   // no 3' term for Cas12a
});

test("mismatch scoring: seed mismatches penalise more, more mismatches score lower, a lone site has specificity 100", () => {
  assert.ok(G.mismatchScore([19]) < G.mismatchScore([0]));
  assert.ok(G.mismatchScore([10, 12]) < G.mismatchScore([10]));
  assert.strictEqual(G.mismatchScore([]), 100);
  assert.strictEqual(G.MM_WEIGHTS.length, 20);
  const hit = { pos: 1, strand: "+", spacer: "ACGTACGTACGTACGTACGT", nuclease: "spcas9" };
  const own = "ACGTACGTACGTACGTACGT" + "TGG" + "CCCCCCCCCCCCCCCCCC";
  assert.strictEqual(G.offTargets(own, hit).specificity, 100);
  const near = own + "AAAA" + "ACGTACGTACGTACGTACGA" + "AGG";
  const o = G.offTargets(near, hit);
  assert.ok(o.sites.some((x) => x.mismatches === 1 && x.strand === "+" && x.positions[0] === 20) && o.specificity < 100);
  assert.strictEqual(G.offTargets(near, Object.assign({}, hit, { nuclease: "cas12a" })).specificity, null);
});

test("the two CRISPR tours and manuals are registered with the requested steps", () => {
  const e = GT.get("crispr-edit"), c = GT.get("crispr");
  assert.strictEqual(e.steps.length, 5); assert.strictEqual(c.steps.length, 4);
  [e, c].forEach((cfg) => cfg.steps.forEach((s) => assert.ok(s.title && s.text && s.target)));
  assert.ok(e.manual.some((m) => /<svg/.test(m.svg || "") && /cut/i.test(m.title)), "cut-site diagram");
  assert.ok(c.manual.some((m) => /<svg/.test(m.svg || "")), "spacer diagram");
  assert.ok(GT.filterManual(e.manual, "amplicon").length >= 1);
  assert.ok(/150.250/.test(JSON.stringify(e.manual)));
});

test("method cards state formulas, scope and cite the supplied DOIs", () => {
  const edit = JSON.stringify(TC.CRISPR_EDIT_METHODS), guide = JSON.stringify(TC.CRISPR_METHODS);
  ["10.1093/nar/gku936", "10.1089/crispr.2019.0029"].forEach((d) => assert.ok(edit.includes('href=\\"https://doi.org/' + d), d));
  ["10.1038/nbt.3437", "10.1038/nbt.2647"].forEach((d) => assert.ok(guide.includes('href=\\"https://doi.org/' + d), d));
  assert.ok(/min<sub>/.test(edit) && /Lawson/.test(edit) && /frameshift/.test(edit) && /100% &minus;/.test(edit));
  assert.ok(/only the sequence you pasted|cannot see off-target sites elsewhere/.test(guide) && /not the trained model/.test(guide));
});

test("no commercial software names in the CRISPR code, copy, changelog or tests", () => {
  const j = (...p) => p.join("");
  const words = [j("TI", "DE"), j("IC", "E"), j("Syn", "thego"), j("Bench", "ling"), j("Snap", "Gene"), j("Gene", "ious"), j("Primer3", "Plus")];
  const files = ["js/tools/crispr-edit.js", "js/tools/crispr.js", "js/lib/crispr-edit.js", "js/lib/crispr-guide.js", "js/lib/methods-cite.js", "js/lib/tour-content.js", "tests/crispr-workbench.test.js"];
  files.forEach((f) => {
    const text = read(f).split("\n").filter((l) => !/const words = /.test(l)).join("\n");
    words.forEach((w) => assert.ok(!new RegExp("\\b" + w + "\\b").test(text), f + " mentions " + w));
  });
  const seo = JSON.parse(read("seo/tools.json"));
  ["crispr-edit", "crispr", "ab1-viewer"].forEach((id) => { if (!seo[id]) return; const t = JSON.stringify(seo[id]); words.forEach((w) => assert.ok(!new RegExp("\\b" + w + "\\b").test(t.replace(/on ice/gi, "")), id + " " + w)); });
});

test("6.2.0 wiring: version, changelog link, lazy lib", () => {
  assert.strictEqual(JSON.parse(read("package.json")).version, read("CHANGELOG.md").match(/^## (\d+\.\d+\.\d+)/m)[1]);
  assert.ok(/^## 6\.2\.0/m.test(read("CHANGELOG.md")) && /\(#\/crispr-edit\)/.test(read("CHANGELOG.md").split("## 6.1.0")[0]));
  assert.ok(/crisprguide: "js\/lib\/crispr-guide\.js"/.test(read("js/app.js")) && /crisprguide: "js\/lib\/crispr-guide\.js"/.test(read("scripts/build-pages.mjs")));
});
