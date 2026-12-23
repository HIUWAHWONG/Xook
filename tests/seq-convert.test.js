/* Sequence converter: pairing rules, IUPAC, transcription strands, reverse transcription, translation, pair view, wiring and DOIs. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

globalThis.XK = globalThis.XK || {};
const S = require("../js/lib/seq-convert.js");
require("../js/lib/guided-tour.js");
require("../js/lib/tour-content.js");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("complement, reverse and reverse complement of a known sequence", () => {
  assert.strictEqual(S.complement("ATGGCTAGC"), "TACCGATCG");
  assert.strictEqual(S.reverse("ATGGCTAGC"), "CGATCGGTA");
  assert.strictEqual(S.reverseComplement("ATGGCTAGCAAAGGAG"), "CTCCTTTGCTAGCCAT");
  assert.strictEqual(S.reverseComplement(S.reverseComplement("ATGCRYKMBDHVN")), "ATGCRYKMBDHVN");
});

test("IUPAC codes complement by the nomenclature rule", () => {
  assert.strictEqual(S.complement("RYSWKMBDHVN"), "YRSWMKVHDBN");
});

test("cleaning strips FASTA headers, numbers and spaces and reads U as RNA", () => {
  const c = S.clean(">name\n  1 aug gcu 10\n11 uag\n");
  assert.strictEqual(c.seq, "ATGGCTTAG");
  assert.strictEqual(c.kind, "RNA");
  assert.strictEqual(c.headers, 1);
  const d = S.clean("ATGX*C");
  assert.strictEqual(d.seq, "ATGC");
  assert.strictEqual(d.removed, 2);
  assert.strictEqual(S.clean("ATU").mixed, true);
  assert.strictEqual(S.clean("").kind, "");
});

test("transcription from the coding and the template strand", () => {
  const r = S.convert("ATGGCTAGC", { strand: "coding" });
  assert.strictEqual(r.mrna, "AUGGCUAGC");
  const t = S.convert("GCTAGCCAT", { strand: "template" });
  assert.strictEqual(t.mrna, "AUGGCUAGC");
});

test("reverse transcription gives the sense copy and the antisense first strand", () => {
  const r = S.convert("ATGGCTAGC", { alphabet: "RNA" });
  assert.strictEqual(r.cdnaSense, "ATGGCTAGC");
  assert.strictEqual(r.cdnaAntisense, "GCTAGCCAT");
  assert.strictEqual(r.original, "AUGGCUAGC");
  assert.strictEqual(r.complement, "UACCGAUCG");
});

test("stats count bases and GC over the full length", () => {
  const s = S.stats("ATGCNN");
  assert.deepStrictEqual([s.length, s.A, s.T, s.G, s.C, s.other], [6, 1, 1, 1, 1, 2]);
  assert.ok(Math.abs(s.gc - 100 * 2 / 6) < 1e-9);
  assert.strictEqual(S.stats("").gc, null);
});

test("translation uses the standard code and handles ambiguity", () => {
  assert.strictEqual(S.translate("ATGGCTAGCAAAGGAGAAGAACTTTTCACTGGAGTTGTCCCAATTCTT", 0), "MASKGEELFTGVVPIL");
  assert.strictEqual(S.translate("ATGTAA", 0), "M*");
  assert.strictEqual(S.codonAA("GGN"), "G");   // all four GGx codons are glycine
  assert.strictEqual(S.codonAA("ATN"), "X");   // ATx is I or M
  assert.strictEqual(S.translate("AATGCC", 1), "M");
  assert.strictEqual(S.CODON.TGG, "W");
  assert.strictEqual(Object.keys(S.CODON).length, 64);
});

test("pair view aligns the strands and marks degenerate bases", () => {
  const b = S.pairView("ATGCN", 3);
  assert.strictEqual(b.length, 2);
  assert.deepStrictEqual([b[0].top, b[0].mid, b[0].bot], ["ATG", "|||", "TAC"]);
  assert.deepStrictEqual([b[1].start, b[1].mid], [4, "|."]);
  for (const x of S.pairView("ACGTACGTAC", 4)) for (let i = 0; i < x.top.length; i++) assert.ok(S.pairs(x.top[i], x.bot[i]));
});

test("tool is registered, tour and manual exist, related links are reciprocal, and DOIs are present", () => {
  const GT = globalThis.XK.guidedTour;
  const cfg = GT.get("sequence-converter");
  assert.strictEqual(cfg.steps.length, 3);
  assert.ok(cfg.manual.length >= 4);
  const tour = read("js/lib/tour-content.js");
  for (const d of ["10.1038/171737a0", "10.1038/2261209a0", "10.1093/nar/13.9.3021"]) assert.ok(tour.includes(d), d);
  const seo = JSON.parse(read("seo/tools.json"));
  for (const o of seo["sequence-converter"].related) assert.ok((seo[o].related || []).includes("sequence-converter"), o);
  assert.ok(fs.existsSync(path.join(root, "sequence-converter-calculator.html")));
  assert.ok(read("sitemap.xml").includes("sequence-converter-calculator"));
  assert.ok(read("CHANGELOG.md").includes("#/sequence-converter"));
});
