/* Sequence sanitising and the status line (js/lib/seq.js), the NCBI BLAST / g:Profiler links, and the
 * numbers Pin baseline reads from a hand-written formula line. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = { requestAnimationFrame: () => {},
  document: {
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {}, classList: { add() {} } }),
    createTextNode: (t) => ({ textContent: String(t) }),
    addEventListener() {} },
  getComputedStyle: () => ({ getPropertyValue: () => "" }),
  navigator: { clipboard: null },
  Node: function Node() {} };
root.window = root; root.globalThis = root; root.self = root;
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
new Function("globalThis", "window", "document", "navigator", "Node", read("js/ui.js"))(root, root, root.document, root.navigator, root.Node);
new Function("globalThis", read("js/lib/seq.js"))(root);
const XK = root.XK;
const S = XK.seq;

test("a FASTA header, numbering and mixed whitespace are stripped and reported", () => {
  const raw = ">sp|P42212|GFP demo\r\n1 ATGGTGAGCA\tAGGGCGAGGA\n  21 GCTGTTCACC \n\n";
  const d = S.describe(raw, { alphabet: "ACGT" });
  assert.strictEqual(d.seq, "ATGGTGAGCAAGGGCGAGGAGCTGTTCACC");
  assert.strictEqual(d.length, 30);
  assert.deepStrictEqual(d.stripped, ["FASTA header", "numbering", "whitespace"]);
  assert.match(d.line, /^Clean DNA: 30 bp · GC 60\.0% \(FASTA header, numbering & whitespace stripped\)$/);
});

test("the status line matches the example form, and says nothing when nothing was stripped", () => {
  const dna = "ATGCGTACGTTAGCATGCATGCAT"; // 24 nt
  const d = S.describe(">x\n" + dna, { alphabet: "ACGT" });
  assert.match(d.line, /^Clean DNA: 24 bp · GC \d+\.\d% \(FASTA header stripped\)$/);
  assert.strictEqual(S.describe(dna).line, "Clean DNA: 24 bp · GC " + d.gc.toFixed(1) + "%");
  assert.strictEqual(S.describe("").line, "");
  assert.strictEqual(S.describe("  \n").line, "");
});

test("characters that are not bases are counted, and a paste with none left says so", () => {
  const d = S.describe("ACGT-XZ1", { alphabet: "ACGT" });
  assert.strictEqual(d.seq, "ACGT");
  assert.ok(d.stripped.includes("2 other characters"));
  assert.match(S.describe(">only a header").line, /^No usable bases found \(FASTA header stripped\)$/);
});

test("RNA is named as RNA and a protein is counted in residues", () => {
  assert.match(S.describe("AUGGCC").line, /^Clean RNA: 6 nt/);
  const p = S.describe(">p\nMVSK GEEL\n", { protein: true });
  assert.strictEqual(p.seq, "MVSKGEEL");
  assert.match(p.line, /^Clean protein: 8 aa \(FASTA header & whitespace stripped\)$/);
});

test("the BLAST URL is the real NCBI endpoint with the cleaned sequence as QUERY", () => {
  const url = S.blastUrl(">hdr\nATG CGT\n12 ACG");
  assert.ok(url.startsWith("https://blast.ncbi.nlm.nih.gov/Blast.cgi?"));
  const q = new URL(url).searchParams;
  assert.strictEqual(q.get("PAGE_TYPE"), "BlastSearch");
  assert.strictEqual(q.get("PROGRAM"), "blastn");
  assert.strictEqual(q.get("QUERY"), "ATGCGTACG");
  assert.strictEqual(S.blastUrl(""), "");
  assert.strictEqual(S.blastUrl("12 34 "), "");
  assert.strictEqual(S.blastLink(""), null);
});

test("a primer pair goes to BLAST as multi-FASTA, and a long query is cut to a URL-safe length", () => {
  const url = S.blastUrl([{ name: "forward", seq: "acgtacgtac" }, { name: "reverse", seq: "ttggccaa" }, { name: "empty", seq: "" }]);
  assert.strictEqual(new URL(url).searchParams.get("QUERY"), ">forward\nACGTACGTAC\n>reverse\nTTGGCCAA");
  const long = S.blastUrl("A".repeat(20000));
  assert.strictEqual(new URL(long).searchParams.get("QUERY").length, S.MAX_BLAST_QUERY);
  assert.strictEqual(S.blastLink("ACGT").label, "Check on NCBI BLAST ↗");
});

test("the g:Profiler link is the g:GOSt page", () => {
  assert.strictEqual(S.gprofilerUrl, "https://biit.cs.ut.ee/gprofiler/gost");
});

test("Pin baseline reads headline numbers from a hand-written formula line", () => {
  const m = XK.metricsFromFormula("Top pair: forward 20 nt, Tm 60.1 C, 55% GC; reverse 22 nt, Tm 59.4 C");
  assert.deepStrictEqual(m.slice(0, 2).map((x) => [x.label, x.num, x.unit]), [["forward", 20, "nt"], ["Tm", 60.1, "C"]]);
  assert.ok(m.length <= 3);
  // A fraction is not a headline number, and log2(x + 1) is not a label.
  assert.deepStrictEqual(XK.metricsFromFormula("GC = 5/24 on log2(x + 1) values"), []);
  assert.deepStrictEqual(XK.metricsFromFormula("no digits here"), []);
  const seqLine = XK.metricsFromFormula("Sequence: 24 bp, GC = 5/24 = 54.2%");
  assert.deepStrictEqual([seqLine[0].label, seqLine[0].num, seqLine[0].unit], ["Sequence", 24, "bp"]);
});

test("rawIndexMap points every cleaned base at its raw offset (multi-line FASTA, numbering, whitespace)", () => {
  const raw = ">Target_Exon\r\n1 acgt NNac\n\n; comment\n  21 g-tTA\tC\n";
  const m = S.rawIndexMap(raw);
  assert.strictEqual(m.seq, XK.seqClean(raw).seq);
  assert.strictEqual(m.rawIndexMap.length, m.seq.length);
  m.rawIndexMap.forEach((off, i) => assert.strictEqual(raw[off].toUpperCase(), m.seq[i]));
  // The header and comment letters are never mapped.
  assert.ok(m.rawIndexMap[0] > raw.indexOf("\n"));
  assert.ok(m.rawIndexMap.every((o, i, a) => i === 0 || o > a[i - 1]));
  const r = m.toRaw(4, 6);
  assert.strictEqual(raw.slice(r.start, r.end), "NN");
});

test("rawIndexMap round-trips selections and agrees with seqClean on fuzzed text", () => {
  const raw = ">Target_Exon\nACGT ACGT\n12 GGTT\n";
  const m = S.rawIndexMap(raw);
  const r = m.toRaw(2, 6);
  assert.strictEqual(raw.slice(r.start, r.end), "GT AC");
  assert.deepStrictEqual(m.toClean(r.start, r.end), { s: 2, e: 6 });
  // A selection that covers only the header or whitespace holds no base.
  assert.strictEqual(m.toClean(0, raw.indexOf("\n") + 1), null);
  assert.strictEqual(m.toRaw(3, 3), null);
  const pool = ">;\n\r \t-0123456789ACGTUNacgtxz*\u2028";
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let t = 0; t < 300; t++) {
    let s = "";
    for (let i = 0, n = Math.floor(rnd() * 60); i < n; i++) s += pool[Math.floor(rnd() * pool.length)];
    for (const opts of [undefined, { alphabet: "ACGT" }, { alphabet: "ACDEFGHIKLMNPQRSTVWY*" }]) {
      const a = S.rawIndexMap(s, opts), b = XK.seqClean(s, opts);
      assert.strictEqual(a.seq, b.seq, JSON.stringify(s));
    }
  }
});
