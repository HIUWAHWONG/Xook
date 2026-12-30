/* Sequence Track (js/lib/sequence-track.js): auto-tag presets, layout maths, state round trip, wiring. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {};
root.globalThis = root;
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
new Function("globalThis", read("js/lib/nucleic.js"))(root);
new Function("globalThis", read("js/lib/sequence-track.js"))(root);
const T = root.XK.seqTrack;
const tag = (r, label) => r.tags.find((t) => t.label === label || t.label.startsWith(label));

test("primer preset: restriction site near the 5' end and the 3' GC window", () => {
  const seq = "GGATCCAAGCTTACGTACGTACGTACGTAGCGC";
  const r = T.autoTags(seq, "primer");
  const bam = tag(r, "BamHI"), hind = tag(r, "HindIII"), end = tag(r, "3\u2032 End");
  assert.deepStrictEqual([bam.s, bam.e], [0, 6]);
  assert.deepStrictEqual([hind.s, hind.e], [6, 12]);
  assert.strictEqual(end.label, "3\u2032 End (4/5 GC)");   // AGCGC: G, C, G, C
  assert.ok(end.dashed);
  assert.deepStrictEqual([end.s, end.e], [seq.length - 5, seq.length]);
});

test("primer preset ignores sites past the first 30 nt", () => {
  const r = T.autoTags("A".repeat(40) + "GAATTC" + "ACGTACGT", "primer");
  assert.ok(!tag(r, "EcoRI"));
});

test("digest preset puts carets at the real cut positions", () => {
  const eco = T.autoTags("AAGAATTCAA", "digest", { enzymes: ["EcoRI"] }).tags[0];
  assert.deepStrictEqual(eco.cuts.map((c) => [c.strand, c.b]), [["top", 3], ["bottom", 7]]);   // G^AATTC: 5' overhang of 4 nt
  assert.strictEqual(T.overhang(1, 5), "5\u2032 overhang (4 nt)");
  const pst = T.autoTags("AACTGCAGAA", "digest", { enzymes: ["PstI"] }).tags[0];
  assert.strictEqual(T.overhang(pst.cuts[0].b, pst.cuts[1].b), "3\u2032 overhang (4 nt)");
  const rv = T.autoTags("AAGATATCAA", "digest", { enzymes: ["EcoRV"] }).tags[0];
  assert.strictEqual(rv.cuts[0].b, rv.cuts[1].b);                                              // blunt
  assert.match(rv.title, /blunt/);
});

test("digest preset: type IIS sites on the reverse strand cut upstream", () => {
  const f = T.autoTags("AAGGTCTCNNNNNNNNNNAA".replace(/N/g, "A"), "digest", { enzymes: ["BsaI"] }).tags[0];
  assert.deepStrictEqual(f.cuts.map((c) => c.b), [9, 13]);        // site 2..8, N1 then 4-nt overhang
  const r = T.autoTags("AAAAAAAAAAGAGACCAA", "digest", { enzymes: ["BsaI"] }).tags[0];
  assert.deepStrictEqual(r.cuts.map((c) => c.b).sort((a, b) => a - b), [5, 9]);  // mirror image, upstream of GAGACC at 10
});

test("crispr preset separates a 20 nt spacer from the NGG and marks the break 3 nt upstream", () => {
  const spacer = "GACGTACGTTAGCCTAGGAT";
  const r = T.autoTags(spacer + "TGG", "crispr");
  const sp = r.tags.find((t) => t.cls === "spacer"), pam = r.tags.find((t) => t.cls === "pam");
  assert.deepStrictEqual([sp.s, sp.e], [0, 20]);
  assert.deepStrictEqual([pam.s, pam.e], [20, 23]);
  assert.strictEqual(pam.cuts[0].b, 17);
  const cas12 = T.autoTags("TTTA" + "ACGT".repeat(6), "crispr", { nuclease: "cas12a" });
  assert.deepStrictEqual(cas12.tags.map((t) => t.cls), ["spacer", "pam"]);
});

test("coding preset tags the first ATG and the first in-frame stop; protein tags M and *", () => {
  const r = T.autoTags("CCATGAAATAGGGTGA", "coding");
  assert.deepStrictEqual(r.tags.map((t) => [t.label, t.s]), [["Start", 2], ["Stop", 8]]);
  const p = T.autoTags("MKV*", "coding", { protein: true });
  assert.deepStrictEqual(p.tags.map((t) => [t.label, t.s]), [["Start", 0], ["Stop", 3]]);
  assert.strictEqual(T.autoTags("MKV", "primer", { protein: true }).tags.length, 0);
});

test("row length and column positions keep groups aligned", () => {
  assert.strictEqual(T.rowLength(400, 8, 0) % 10, 0);
  assert.strictEqual(T.rowLength(400, 8, 10) % 10, 0);
  assert.strictEqual(T.rowLength(400, 8, 3) % 3, 0);
  assert.ok(T.colX(10, 8, 10) === 88 && T.colX(9, 8, 10) === 72 && T.colX(5, 8, 0) === 40);
  // A row never needs more width than it is given.
  for (const k of [0, 3, 10]) { const n = T.rowLength(333, 7.8, k); assert.ok(T.colX(n - 1, 7.8, k) + 7.8 <= 333 + 0.01); }
});

test("state round trip, defaults and hostile input", () => {
  assert.strictEqual(T.serializeState(T.parseState("", "coding"), "coding"), "");
  const st = T.parseState('{"g":0,"auto":0,"a":[{"s":2,"e":9,"l":"5\' Tail","c":2}]}', "primer");
  assert.strictEqual(st.g, 0); assert.strictEqual(st.auto, false);
  assert.deepStrictEqual(T.parseState(T.serializeState(st, "primer"), "primer"), st);
  assert.strictEqual(T.parseState("not json", "primer").g, 10);
  assert.strictEqual(T.parseState("[1,2]", "coding").g, 3);
  assert.deepStrictEqual(T.parseState('{"g":7,"a":[{"s":-1,"e":4},{"s":5,"e":2},{"s":1,"e":3,"l":"ok","c":99}]}', "primer").a.map((a) => a.l), ["ok"]);
});

test("segment info reports length and a nearest-neighbour Tm for short DNA only", () => {
  assert.strictEqual(T.segmentInfo("ACGT", {}), "4 nt");
  assert.match(T.segmentInfo("AGCGGATAACAATTTCACACAGG", {}), /^23 nt \u00b7 Tm \d+\.\d \u00b0C$/);
  assert.strictEqual(T.segmentInfo("MKVLA", { protein: true }), "5 aa");
});

test("lanes: overlapping labels get separate lanes, distant ones share", () => {
  const items = [{ x0: 0, x1: 80 }, { x0: 20, x1: 100 }, { x0: 200, x1: 260 }];
  assert.strictEqual(T.assignLanes(items), 2);
  assert.deepStrictEqual(items.map((i) => i.lane), [0, 1, 0]);
});

test("suite-only: only the sgRNA finder mounts the track; simple sequence tools stay light", () => {
  const wired = { "js/tools/oligo.js": "primer", "js/tools/restriction.js": "digest", "js/tools/crispr.js": "crispr", "js/tools/codon-opt.js": "coding", "js/tools/sequence-converter.js": "coding" };
  for (const [f, p] of Object.entries(wired)) assert.match(read(f), new RegExp('statusEl\\(\\{[^)]*preset: "' + p + '"'), f);
  assert.match(read("js/tools/crispr.js"), /statusEl\(\{[^)]*track: true/);
  const tools = fs.readdirSync(path.join(__dirname, "..", "js/tools"));
  for (const f of tools) {
    const src = read("js/tools/" + f);
    if (f === "crispr.js") continue;
    assert.ok(!/seqTrack|track: true/.test(src), f + " must not mount the sequence track");
  }
  assert.match(read("js/lib/seq.js"), /t\.track === true && XK\.seqTrack/);
});
