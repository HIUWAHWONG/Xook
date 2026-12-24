/* The plasmid editor workbench logic: GenBank round trip, auto-annotation, edits that shift features,
 * sticky-end compatibility, ligation, Golden Gate, Gibson-style homology design, mutagenesis, primer sites and
 * Sanger read alignment. Sequences are synthetic or assembled from the built-in library; what is pinned is
 * what the tool promises, not any published plasmid map. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const env = {};
for (const f of ["nucleic", "abif", "plasmid-edit", "plasmid-clone"]) new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/" + f + ".js"), "utf8"))(env);
const XK = env.XK, E = XK.plasmidEdit, C = XK.plasmidClone;

const rnd = (n, seed, avoid) => { let x = seed; for (let t = 0; t < 500; t++) { let o = ""; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; o += "ACGT"[(x >> 16) & 3]; } if (!(avoid || []).some((s) => o.includes(s) || o.includes(E.rc(s)))) return o; } throw new Error("no spacer"); };
const NOSITE = ["GAATTC", "GGATCC", "GGTCTC", "CGTCTC", "GAAGAC", "AAGCTT", "CTGCAG", "GAGCTC", "GGTACC", "CTCGAG", "GCTAGC"];
const cons = (name, seq, circular, features) => ({ name, seq, circular: circular !== false, features: features || [], meta: { header: [] } });

test("GenBank round trip keeps sequence, topology, features, strand, colour and a wrapped feature", () => {
  const seq = rnd(500, 3);
  const c = cons("rt_test", seq, true, [
    E.newFeature({ type: "CDS", label: "geneA", start: 10, end: 100, strand: 1, color: "#112233", q: { note: ["first gene"], translation: ["MKV"] } }),
    E.newFeature({ type: "promoter", label: "pX", start: 200, end: 260, strand: -1 }),
    E.newFeature({ type: "misc_feature", label: "wraps", start: 480, end: 20, strand: 1 }),
  ]);
  const gb = E.toGenBank(c, { date: "01-JAN-2026" });
  assert.ok(gb.startsWith("LOCUS       rt_test"));
  assert.ok(/circular/.test(gb.split("\n")[0]));
  const r = E.parseGenBank(gb)[0];
  assert.strictEqual(r.seq, seq);
  assert.strictEqual(r.circular, true);
  assert.strictEqual(r.features.length, 3);
  const g = r.features.find((f) => f.label === "geneA");
  assert.deepStrictEqual([g.start, g.end, g.strand, g.color, g.type], [10, 100, 1, "#112233", "CDS"]);
  assert.deepStrictEqual(g.q.note, ["first gene"]);
  assert.deepStrictEqual(r.features.find((f) => f.label === "pX").strand, -1);
  const w = r.features.find((f) => f.label === "wraps");
  assert.ok(w.start > w.end && w.start === 480 && w.end === 20);
  // A second pass is stable.
  assert.strictEqual(E.toGenBank(r, { date: "01-JAN-2026" }), gb);
});

test("GenBank reader handles complement(join()), partial markers, multi-line notes and FASTA", () => {
  const gb = "LOCUS       X   40 bp    DNA     linear   SYN 01-JAN-2026\nFEATURES             Location/Qualifiers\n     CDS             complement(join(1..10,21..30))\n                     /label=\"split\"\n                     /note=\"a long note that\n                     continues here\"\n     gene            <5..>12\n                     /gene=\"g1\"\nORIGIN\n        1 acgtacgtac gtacgtacgt acgtacgtac gtacgtacgt\n//\n";
  const r = E.parseGenBank(gb)[0];
  assert.strictEqual(r.circular, false);
  assert.strictEqual(r.seq.length, 40);
  const s = r.features[0];
  assert.strictEqual(s.strand, -1);
  assert.deepStrictEqual(s.locs, [[0, 10], [20, 30]]);
  assert.strictEqual(s.q.note[0], "a long note that continues here");
  assert.deepStrictEqual([r.features[1].start, r.features[1].end, r.features[1].label], [4, 12, "g1"]);
  const f = E.parseFasta(">one two\nACGT\nACGT\n>three\nTTTT\n");
  assert.strictEqual(f.length, 2);
  assert.strictEqual(f[0].seq, "ACGTACGT");
  assert.ok(E.toFasta(cons("a", "ACGT")).startsWith(">a 4 bp circular"));
});

test("auto-annotate finds library elements on both strands, tags by protein, and survives a few mismatches", () => {
  const d = E.demos();
  const names = (c) => c.features.map((f) => f.label);
  assert.ok(["AmpR", "pUC ori"].every((l) => names(d[0]).includes(l)), names(d[0]).join());
  assert.ok(["CMV promoter", "EGFP", "SV40 polyA", "KanR", "pUC ori"].every((l) => names(d[1]).includes(l)));
  assert.ok(["U6 promoter", "EF-1a core promoter", "PuroR", "WPRE"].every((l) => names(d[2]).includes(l)));
  const ampr = d[0].features.find((f) => f.label === "AmpR");
  assert.strictEqual(ampr.strand, -1, "AmpR was placed on the minus strand");
  // Mismatches: change 8 bases of the CMV element; still detected, with reduced identity.
  const cmv = d[1].features.find((f) => f.label === "CMV promoter");
  let s = d[1].seq.split("");
  for (let i = 0; i < 8; i++) { const p = cmv.start + 20 + i * 40; s[p] = s[p] === "A" ? "C" : "A"; }
  const r = E.annotate(cons("m", s.join("")));
  const hit = r.added.find((f) => f.label === "CMV promoter");
  assert.ok(hit && /9\d% identity/.test(hit.q.note[0]));
  // Tags and short motifs.
  const t = cons("tags", rnd(60, 5) + "GACTACAAGGACGACGATGACAAG" + rnd(30, 6) + "CACCACCACCACCACCAC" + rnd(40, 7) + "TAATACGACTCACTATAG" + rnd(40, 8), false);
  const labels = E.annotate(t).added.map((f) => f.label);
  assert.ok(["FLAG tag", "6xHis tag", "T7 promoter"].every((l) => labels.includes(l)), labels.join());
  // A random sequence gets nothing.
  assert.strictEqual(E.annotate(cons("rand", rnd(3000, 9), true)).added.length, 0);
});

test("restriction cuts use real top and bottom positions, including Type IIS enzymes on either strand", () => {
  const s = "AAAA" + "GAATTC" + "TTTT";
  const k = E.cuts(s, false, "EcoRI")[0];
  assert.deepStrictEqual([k.top, k.bot, k.d], [5, 9, 4]);
  const p = E.cuts("TTTTCTGCAGTTTT", false, "PstI")[0];
  assert.deepStrictEqual([p.top, p.bot, p.d], [9, 5, -4]);
  const fw = E.cuts("AA" + "GGTCTC" + "ANNNNTT" + "GG".repeat(8), false, "BsaI")[0];
  assert.deepStrictEqual([fw.top, fw.bot], [2 + 7, 2 + 11]);
  const rv = E.cuts("GG".repeat(8) + "TTNNNNA" + "GAGACC" + "AA", false, "BsaI")[0];
  assert.strictEqual(rv.strand, -1);
  assert.strictEqual(rv.bot - rv.top, 4);
  // Circular digest fragments add up to the construct and a one-cutter opens the circle.
  const c = E.demos()[0];
  const sizes = (en) => E.digest(c, en).map((f) => f.size);
  assert.strictEqual(sizes(["EcoRI"]).reduce((a, b) => a + b, 0), c.seq.length);
  assert.strictEqual(sizes(["EcoRI"]).length, 1);
  assert.strictEqual(sizes(["EcoRI", "PstI"]).reduce((a, b) => a + b, 0), c.seq.length);
  assert.strictEqual(sizes(["EcoRI", "PstI"]).length, 2);
  const dg = E.overhangDiagram("EcoRI");
  assert.strictEqual(dg.top, "5'-G^AATTC-3'");
  assert.strictEqual(dg.bottom, "3'-CTTAA^G-5'");
  assert.strictEqual(dg.kind, "5' overhang");
  assert.strictEqual(E.overhangDiagram("PstI").kind, "3' overhang");
  assert.strictEqual(E.overhangDiagram("EcoRV").kind, "Blunt");
});

test("sticky-end compatibility: BamHI and BglII match, EcoRI and BamHI do not, blunt ends match blunt ends", () => {
  const mk = (en, site) => E.digest(cons("x", rnd(60, 2, NOSITE) + site + rnd(60, 3, NOSITE) , false), [en]);
  const bam = mk("BamHI", "GGATCC"), bgl = mk("BglII", "AGATCT"), eco = mk("EcoRI", "GAATTC");
  const L = (f) => E.endOf(f[1], "L"), R = (f) => E.endOf(f[0], "R");
  assert.ok(E.endsCompatible(R(bam), L(bgl)), "BamHI/BglII");
  assert.ok(!E.endsCompatible(R(eco), L(bam)), "EcoRI/BamHI");
  assert.ok(E.endsCompatible(R(mk("EcoRV", "GATATC")), L(mk("SmaI", "CCCGGG"))), "blunt/blunt");
  assert.ok(!E.endsCompatible(R(bam), L(mk("EcoRV", "GATATC"))), "sticky/blunt");
  // PstI (3' overhang TGCA) with NsiI (ATGCA^T, 3' overhang TGCA) is compatible.
  assert.ok(E.endsCompatible(R(mk("PstI", "CTGCAG")), L(mk("NsiI", "ATGCAT"))));
  assert.ok(!E.endsCompatible(R(mk("PstI", "CTGCAG")), L(mk("SacI", "GAGCTC"))));
});

test("restriction ligation: right orientation ligates, a mismatched end is reported, a reversed insert is found", () => {
  const vec = cons("vec", rnd(300, 4, NOSITE) + "GAATTC" + "GGATCC" + rnd(300, 5, NOSITE), true);
  const ins = cons("ins", "TT" + "GAATTC" + rnd(120, 6, NOSITE) + "GGATCC" + "TT", false);
  const vf = E.digest(vec, ["EcoRI", "BamHI"]);
  const bb = vf.sort((a, b) => b.size - a.size)[0];
  const insFrag = E.digest(ins, ["EcoRI", "BamHI"]).find((f) => f.leftEnz === "EcoRI" && f.rightEnz === "BamHI");
  const opt = C.ligationOptions(bb, insFrag, "prod");
  const good = [opt.forward, opt.reverse].filter((o) => o.ok);
  assert.strictEqual(good.length, 1, "exactly one orientation is directional");
  assert.strictEqual(good[0].construct.seq.length, bb.size + insFrag.size);
  assert.ok(good[0].construct.circular);
  const loop = good[0].construct.seq + good[0].construct.seq;   // the BamHI junction closes the circle
  assert.ok(loop.includes("GAATTC") && loop.includes("GGATCC"), "both sites are rebuilt at the junctions");
  // An insert cut with the wrong enzyme pair does not fit.
  const bad = E.digest(cons("bad", "TT" + "CTGCAG" + rnd(100, 8, NOSITE) + "AAGCTT" + "TT", false), ["PstI", "HindIII"]).find((f) => f.leftEnz === "PstI");
  const o2 = C.ligationOptions(bb, bad, "no");
  assert.ok(!o2.forward.ok && !o2.reverse.ok);
  assert.ok(o2.forward.errors.length >= 1 && /does not match/.test(o2.forward.errors[0]));
});

test("an edit shifts downstream features, stretches the one it lands in and drops a deleted one", () => {
  const seq = rnd(200, 7);
  const c = cons("e", seq, true, [E.newFeature({ label: "a", start: 20, end: 40 }), E.newFeature({ label: "b", start: 60, end: 90 }), E.newFeature({ label: "c", start: 120, end: 140 })]);
  const ins = E.edit(c, 50, 50, "ACGTACGTAC");
  assert.strictEqual(ins.seq.length, 210);
  assert.deepStrictEqual(ins.features.map((f) => [f.start, f.end]), [[20, 40], [70, 100], [130, 150]]);
  const inside = E.edit(c, 70, 70, "GGG");
  assert.deepStrictEqual(inside.features.map((f) => [f.start, f.end]), [[20, 40], [60, 93], [123, 143]]);
  const del = E.edit(c, 55, 100, "");
  assert.strictEqual(del.seq.length, 155);
  assert.deepStrictEqual(del.features.map((f) => [f.label, f.start, f.end]), [["a", 20, 40], ["b", 60 - 5, 55], ["c", 75, 95]].filter((x) => x[2] > x[1]).map((x) => x));
  const kill = E.edit(c, 100, 150, "");
  assert.deepStrictEqual(kill.removedFeatures, ["c"]);
  const rep = E.edit(c, 20, 25, "TT");
  assert.strictEqual(rep.seq.length, 197);
  assert.deepStrictEqual(rep.features[1], Object.assign({}, rep.features[1], { start: 57, end: 87 }));
  // Insert at the exact start of a feature moves it; insert at its end does not stretch it.
  const at = E.edit(c, 20, 20, "AAA");
  assert.deepStrictEqual([at.features[0].start, at.features[0].end], [23, 43]);
  const atEnd = E.edit(c, 40, 40, "AAA");
  assert.deepStrictEqual([atEnd.features[0].start, atEnd.features[0].end], [20, 40]);
  // Features keep pointing at the same bases after an edit upstream.
  const f = ins.features[1];
  assert.strictEqual(ins.seq.slice(f.start, f.end), seq.slice(60, 90));
});

test("set origin rotates the sequence and moves every feature with it, wrapping where needed", () => {
  const seq = rnd(300, 11);
  const c = cons("o", seq, true, [E.newFeature({ label: "f", start: 100, end: 160 }), E.newFeature({ label: "g", start: 250, end: 40 })]);
  const r = E.rotate(c, 170);
  assert.strictEqual(r.seq, seq.slice(170) + seq.slice(0, 170));
  const f = r.features[0], g = r.features[1];
  assert.strictEqual(r.seq.slice(f.start, f.end), seq.slice(100, 160));
  assert.deepStrictEqual([g.start, g.end], [80, 170]);
  const w = E.rotate(c, 130);
  assert.ok(w.features[0].start > w.features[0].end, "a feature that now crosses the origin wraps");
  assert.strictEqual(E.featureLen(w, w.features[0]), 60);
  assert.strictEqual(E.featureLen(r, g), E.featureLen(c, c.features[1]));
});

test("selection facts: length, GC, translation, kDa and Tm", () => {
  const prot = "MKTAYIAKQR";
  const dna = E.backTranslate(prot) + "TAA";
  const c = cons("s", dna, false);
  const i = E.selectionInfo(c, 0, dna.length);
  assert.strictEqual(i.length, 33);
  assert.strictEqual(i.aa, prot + "*");
  assert.ok(Math.abs(i.kDa - 1.21) < 0.02, "about 1.21 kDa, got " + i.kDa);
  assert.ok(i.tm > 50 && i.tm < 100);
  assert.ok(i.gc > 30 && i.gc < 80);
});

test("Golden Gate assembles two parts into a destination, checks overhangs and flags a clash", () => {
  const A = "AATG", B = "GCTT", D = "CGCT";
  const bb = rnd(250, 20, NOSITE);
  const dest = cons("dest", bb.slice(0, 120) + A + "T" + "GAGACC" + rnd(60, 21, NOSITE) + "GGTCTC" + "A" + D + bb.slice(120), true);
  const part = (oL, body, oR) => cons("part_" + oL, "TT" + "GGTCTC" + "A" + oL + body + oR + "T" + "GAGACC" + "TT", false);
  const pA = part(A, rnd(90, 22, NOSITE), B), pB = part(B, rnd(70, 23, NOSITE), D);
  const r = C.goldenGate([dest, pA, pB], "BsaI", "gg");
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.strictEqual(r.construct.circular, true);
  assert.ok(!r.construct.seq.includes("GGTCTC") && !r.construct.seq.includes("GAGACC"), "no site survives");
  const expected = bb.length + 3 * 4 + 90 + 70;   // one 4 bp overhang is kept at each of the three joins
  assert.strictEqual(r.construct.seq.length, expected);
  assert.strictEqual(r.order.length, 3);
  // Wrong part: its overhangs do not fit anywhere, so the circle cannot close.
  const stray = part("TTAA", rnd(50, 24, NOSITE), "CCGG");
  const bad = C.goldenGate([dest, pA, pB, stray], "BsaI");
  assert.ok(!bad.ok && /close|match/.test(bad.errors.join(" ")));
  // A part with no site is reported.
  const none = C.goldenGate([dest, pA, cons("plain", rnd(80, 25, NOSITE), false)], "BsaI");
  assert.ok(!none.ok && /no BsaI site/.test(none.errors.join(" ")));
  // BsmBI is not cutting a BsaI design.
  assert.ok(!C.goldenGate([dest, pA, pB], "BsmBI").ok);
  assert.ok(!C.goldenGate([dest], "EcoRI").ok);
});

test("homology assembly designs 18-25 bp overlap primers and assembles the product", () => {
  const bb = { seq: rnd(400, 30, NOSITE), features: [E.newFeature({ label: "bbf", start: 10, end: 60 })] };
  const ins = { seq: rnd(300, 31, NOSITE), features: [E.newFeature({ label: "insf", start: 5, end: 50 })] };
  const g = C.gibson(bb, ins, { overlap: 22 });
  assert.ok(g.ok);
  const [F, R] = g.primers;
  assert.strictEqual(F.tail, 22);
  assert.strictEqual(R.tail, 22);
  assert.ok(F.seq.startsWith(bb.seq.slice(-22)) && F.seq.endsWith(ins.seq.slice(0, F.anneal)));
  assert.ok(R.seq.startsWith(E.rc(bb.seq.slice(0, 22))) && R.seq.endsWith(E.rc(ins.seq.slice(-R.anneal))));
  assert.strictEqual(g.product.seq, bb.seq + ins.seq);
  assert.ok(g.product.circular);
  assert.deepStrictEqual(g.product.features.map((f) => [f.label, f.start, f.end]), [["bbf", 10, 60], ["insf", 405, 450]]);
  assert.strictEqual(C.gibson(bb, ins, { overlap: 40 }).overlap, 25);
  assert.ok(C.gibson(bb, ins, { overlap: 40 }).warnings.length >= 1);
  assert.strictEqual(C.gibson(bb, ins, { overlap: 10 }).overlap, 18);
  assert.ok(!C.gibson({ seq: "ACGT" }, ins).ok);
});

test("site-directed mutagenesis changes the fewest bases, on either strand, and the primers carry the new codon", () => {
  const prot = "MKTAYIAKQRQISFVKSHFSRQ";
  const dna = rnd(40, 40, NOSITE) + E.backTranslate(prot) + "TAA" + rnd(40, 41, NOSITE);
  const c = cons("m", dna, true, [E.newFeature({ type: "CDS", label: "orf", start: 40, end: 40 + prot.length * 3 + 3, strand: 1 })]);
  const r = C.mutagenesis(c, 0, 2, "R", "overlap");   // K2R: AAA -> AGA, one base
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.label, "K2R");
  assert.strictEqual(r.changed, 1);
  assert.strictEqual(r.newCodon, "AGA");
  assert.strictEqual(r.construct.seq.length, c.seq.length);
  assert.strictEqual(E.translate(r.construct.seq.slice(40), 0).slice(0, 3), "MRT");
  assert.ok(r.primers[0].seq.includes("AGA") && r.primers[1].seq === E.rc(r.primers[0].seq));
  assert.ok(r.primers[0].seq.length >= 25);
  const b = C.mutagenesis(c, 0, 5, "F", "back-to-back");
  assert.ok(b.ok && b.primers[0].seq.startsWith(b.newCodon));
  assert.ok(!C.mutagenesis(c, 0, 2, "K").ok, "same amino acid");
  assert.ok(!C.mutagenesis(c, 0, 99, "A").ok, "codon outside the feature");
  // Minus-strand CDS: the same protein written on the other strand.
  const rcDna = E.rc(dna);
  const L = dna.length;
  const cm = cons("m2", rcDna, true, [E.newFeature({ type: "CDS", label: "orf", start: L - (40 + prot.length * 3 + 3), end: L - 40, strand: -1 })]);
  const rm = C.mutagenesis(cm, 0, 2, "R");
  assert.ok(rm.ok && rm.oldCodon === "AAA" && rm.newCodon === "AGA");
  assert.strictEqual(E.rc(rm.construct.seq), r.construct.seq);
});

test("primer scan finds the 3' binding site and measures a 5' tail on both strands", () => {
  const seq = rnd(500, 50);
  const c = cons("p", seq, true);
  const fwd = "GGATCCGAATTC" + seq.slice(100, 122);
  const s1 = C.primerSites(c, fwd);
  assert.strictEqual(s1.length, 1);
  assert.deepStrictEqual([s1[0].strand, s1[0].start, s1[0].end, s1[0].tail], [1, 100, 122, 12]);
  const rev = "TTTT" + E.rc(seq.slice(300, 325));
  const s2 = C.primerSites(c, rev);
  assert.strictEqual(s2.length, 1);
  assert.deepStrictEqual([s2[0].strand, s2[0].start, s2[0].end, s2[0].tail], [-1, 300, 325, 4]);
  assert.strictEqual(C.primerSites(c, "ACACACACACACACACAC").length, 0);
  const d = C.designPrimers(c, 100, 400);
  assert.ok(d.ok && d.primers[0].seq === seq.slice(100, 100 + d.primers[0].anneal) && d.product === 300);
});

test("Sanger read alignment locates the read, calls the SNP and the indels, on either strand and across the origin", () => {
  const ref = rnd(900, 60);
  const c = cons("ref", ref, true);
  const piece = ref.slice(200, 600).split("");
  piece[150] = piece[150] === "A" ? "G" : "A";
  const trace = XK.abif.synthetic(piece.join(""), { name: "read" });
  const a = C.alignRead(ref, true, trace.bases);
  assert.ok(a.ok);
  assert.strictEqual(a.strand, 1);
  assert.strictEqual(a.mismatches.length, 1);
  assert.strictEqual(a.mismatches[0].pos, 350);
  assert.ok(a.identity > 0.99);
  // Reverse read.
  const rv = C.alignRead(ref, true, E.rc(piece.join("")));
  assert.ok(rv.ok && rv.strand === -1 && rv.mismatches.length === 1 && rv.mismatches[0].pos === 350);
  // A one-base deletion and a one-base insertion in the read.
  const del = ref.slice(200, 450) + ref.slice(451, 600);
  const ad = C.alignRead(ref, true, del);
  assert.strictEqual(ad.deletions.length, 1);
  assert.strictEqual(ad.deletions[0].pos, 450);
  const insr = ref.slice(200, 450) + "T" + ref.slice(450, 600);
  const ai = C.alignRead(ref, true, insr);
  assert.strictEqual(ai.insertions.length, 1);
  // Across the origin of a circular reference.
  const wrap = ref.slice(850) + ref.slice(0, 250);
  const aw = C.alignRead(ref, true, wrap);
  assert.ok(aw.ok && aw.identity > 0.99 && aw.mismatches.length === 0);
  // Not this plasmid.
  assert.ok(!C.alignRead(ref, true, rnd(400, 61)).ok);
  // The trace window is available at the SNP.
  const w = C.traceAt(trace, a, 350, 6);
  assert.ok(w && w.focus && w.x1 > w.x0);
});

test("pipe payload round trips a construct and rejects bad data", () => {
  const c = E.demos()[1];
  const p = E.toPayload(c);
  const back = E.fromPayload(JSON.parse(JSON.stringify(p)));
  assert.strictEqual(back.seq, c.seq);
  assert.strictEqual(back.features.length, c.features.length);
  assert.strictEqual(E.fromPayload(null), null);
  assert.strictEqual(E.fromPayload({ seq: "A" }), null);
  assert.strictEqual(E.fromPayload({ seq: "ACGTACGT", features: [{ start: -5, end: 3 }, { start: 1, end: 99 }] }).features.length, 0);
});

test("the built-in Golden Gate demo assembles", () => {
  const d = C.demoGoldenGate();
  const r = C.goldenGate(d, "BsaI", "demo");
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.strictEqual(r.order.length, 3);
});

test("overhang screen flags palindromes, duplicates, reverse complements and near-matches (heuristic)", () => {
  const r = C.overhangScreen(["GCGC", "AATG", "CATT", "AATG", "AAAA", "GCTT", "GCTA"]);
  assert.deepStrictEqual(r.palindromes, ["GCGC"]);
  assert.deepStrictEqual(r.duplicates, ["AATG"]);
  assert.ok(r.collisions.some((p) => p.includes("AATG") && p.includes("CATT")));
  assert.deepStrictEqual(r.homopolymers, ["AAAA"]);
  assert.ok(r.nearMatches.some((p) => p.includes("GCTT") && p.includes("GCTA")));
  assert.ok(r.heuristic && !r.clean);
  const s = C.suggestOverhangs(6, ["AATG"], 2);
  assert.strictEqual(s.overhangs.length, 6);
  assert.ok(C.overhangScreen(s.overhangs.concat(["AATG"])).clean);
});
