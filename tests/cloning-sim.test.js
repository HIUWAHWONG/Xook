/* The in-silico cloning logic: overlap joining, orientation, reading frame, digests and the pipe hand-over.
 * Sequences are synthetic. What is pinned is what the tool promises: a correct circle, an honest warning
 * when something is backwards or out of frame, and band sizes that add up to the construct. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const load = (env, f) => new Function("globalThis", fs.readFileSync(path.join(ROOT, f), "utf8"))(env);
const env = {};
for (const f of ["js/lib/nucleic.js", "js/lib/cloning.js", "js/lib/pipe.js", "js/lib/pipe-payloads.js"]) load(env, "js/lib/" + path.basename(f));
const XK = env.XK, C = XK.cloning;
const text = (a) => (typeof a === "string" ? a : a.text);

test("homology arms join a vector and an insert into a circle of the right size", () => {
  const d = C.demo("seamless");
  const r = C.assembleSeamless(d.vector, [{ seq: d.fragments[0] }]);
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.length, d.vector.length + C.DEMO_ORF.length, "arms are counted once");
  assert.strictEqual(r.junctions.length, 2);
  assert.deepStrictEqual(r.junctions.map((j) => j.length), [25, 25]);
  assert.ok(r.seq.includes(C.DEMO_ORF));
  assert.strictEqual(r.alerts.length, 0);
  assert.ok(C.fasta("x", r.seq).startsWith(">x " + r.length + " bp circular\n"));
});

test("three fragments are ordered by their overlaps, whatever order they are given in", () => {
  const rnd = (n, s) => { let x = s, o = ""; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; o += "ACGT"[(x >> 16) & 3]; } return o; };
  const vec = rnd(200, 5), a = rnd(60, 6), b = rnd(60, 7), c = rnd(60, 8);
  const f1 = vec.slice(-20) + a, f2 = a.slice(-20) + b, f3 = b.slice(-20) + c + vec.slice(0, 20);
  const r = C.assembleSeamless(vec, [{ seq: f3 }, { seq: f1 }, { seq: f2 }]);
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.seq, vec + a + b + c);
});

test("a fragment that only joins reverse-complemented is placed that way and reported", () => {
  const d = C.demo("seamless");
  const r = C.assembleSeamless(d.vector, [{ seq: C.rc(d.fragments[0]) }]);
  assert.ok(r.ok);
  assert.strictEqual(r.features[1].strand, -1);
  assert.ok(r.alerts.some((a) => /Reverse orientation/.test(text(a))));
});

test("a short overlap and a missing overlap are not glossed over", () => {
  const d = C.demo("seamless");
  const short = d.fragments[0].slice(12, -12);
  const miss = C.assembleSeamless(d.vector, [{ seq: short }]);
  assert.strictEqual(miss.ok, true, "13 bp arms still join");
  assert.ok(miss.alerts.some((a) => /only 13 bp/.test(text(a))));
  const none = C.assembleSeamless(d.vector, [{ seq: d.fragments[0].slice(14, -14) }]);
  assert.strictEqual(none.ok, false);
  assert.match(none.error, /No 12\+ bp end overlap/);
});

test("the demo is in frame; a one-base shift and a nonsense codon are caught", () => {
  const d = C.demo("seamless");
  const ok = C.checkProduct(C.assembleSeamless(d.vector, [{ seq: d.fragments[0] }]));
  assert.strictEqual(ok.orf.inFrame, true);
  assert.strictEqual(ok.orf.aaLength, 96);
  assert.deepStrictEqual(ok.alerts, []);
  const r = C.demo("restriction");
  const shifted = C.checkProduct(C.assembleRestriction(r.vector, r.insert.replace("GAATTC", "GAATTCA"), r.e1, r.e2));
  assert.ok(shifted.alerts.some((a) => /Frameshift/.test(text(a))));
  const stop = C.checkProduct(C.assembleSeamless(d.vector, [{ seq: d.fragments[0].replace("GTGAGC", "GTGTAGC") }]));
  assert.ok(stop.alerts.some((a) => /(Premature stop|Frameshift)/.test(text(a))));
  const nonsense = C.checkProduct(C.assembleSeamless(d.vector, [{ seq: d.fragments[0].replace("AAGGGC", "TAGGGC") }]));
  assert.ok(nonsense.alerts.some((a) => /Premature stop/.test(text(a))), "an in-frame TAG truncates the fusion");
});

test("restriction ligation: sticky ends, orientation and restored sites", () => {
  const d = C.demo("restriction");
  const r = C.assembleRestriction(d.vector, d.insert, d.e1, d.e2);
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.length, d.vector.length - r.stuffer + r.insertPiece);
  assert.strictEqual(C.findSites(r.seq, "EcoRI", true).length, 1);
  assert.strictEqual(C.findSites(r.seq, "BamHI", true).length, 1);
  const back = C.assembleRestriction(d.vector, C.rc(d.insert), d.e1, d.e2);
  assert.strictEqual(back.seq, r.seq, "an insert written backwards is turned round, not ligated backwards");
  assert.ok(back.alerts.some((a) => /Reverse orientation/.test(text(a))));
  assert.ok(C.compatible("XhoI", "SalI") && C.compatible("BamHI", "BglII") && !C.compatible("EcoRI", "BamHI") && !C.compatible("PstI", "EcoRI"));
});

test("a second site for an enzyme is reported as a conflict", () => {
  const d = C.demo("restriction");
  const twice = C.assembleRestriction(d.vector + "GGATCC" + "ACGTACGTACGT", d.insert, d.e1, d.e2);
  assert.ok(twice.alerts.some((a) => /Conflicting site: BamHI cuts the vector 2 times/.test(text(a))));
  const inner = C.assembleRestriction(d.vector, d.insert.replace("TAA" + "GGATCC", "GGATCCTAA" + "GGATCC"), d.e1, d.e2);
  assert.ok(inner.alerts.some((a) => /Conflicting internal site/.test(text(a))));
});

test("digest band sizes add up to the construct and a PCR across the site is longer than the empty vector", () => {
  for (const m of ["seamless", "restriction"]) {
    const d = C.demo(m);
    const r = m === "seamless" ? C.assembleSeamless(d.vector, [{ seq: d.fragments[0] }]) : C.assembleRestriction(d.vector, d.insert, d.e1, d.e2);
    const enz = C.suggestEnzyme(r);
    assert.ok(enz, "a diagnostic enzyme is suggested");
    const dd = C.diagnosticDigest(r, [enz]);
    assert.strictEqual(dd.positive.reduce((a, b) => a + b, 0), r.length);
    assert.strictEqual(dd.empty.reduce((a, b) => a + b, 0), C.emptyVector(r).length);
    const p = C.colonyPCR(r, 100, 100);
    assert.ok(p.positive > p.empty);
  }
  const d = C.demo("restriction");
  const r = C.assembleRestriction(d.vector, d.insert, d.e1, d.e2);
  assert.deepStrictEqual(C.diagnosticDigest(r, ["EcoRI", "BamHI"]).positive.reduce((a, b) => a + b, 0), r.length);
  assert.strictEqual(C.colonyPCR(r, 100, 100).empty, 100 + r.stuffer + 100);
  assert.strictEqual(C.colonyPCR(r, 100, 100).positive, 100 + r.insertPiece + 100);
});

test("gibson and restriction packets reach cloning-sim and are consumed once", () => {
  const D = XK.pipeData;
  const up = "GCTAGCGTTTAAACTTAAGCTTGGTACCGAGCTCGGATCC", dn = "CTCGAGTCTAGAGGGCCCGTTTAAACCCGCTGATCAGCCT";
  const g = D.fromGibson(up, C.DEMO_ORF, dn, 20);
  XK.sendTo("cloning-sim", g, { id: "gibson", title: "Gibson cloning primers" });
  const got = XK.consumePipe("cloning-sim");
  assert.strictEqual(got.sourceId, "gibson");
  const fill = D.cloningFill(got.payload);
  assert.strictEqual(fill.kind, "seamless");
  const r = C.assembleSeamless(fill.vector, fill.fragments);
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.length, up.length + dn.length + C.DEMO_ORF.length);
  assert.strictEqual(XK.consumePipe("cloning-sim"), null, "single use");
  const rp = D.fromRestriction(C.demo("restriction").vector, ["EcoRI", "BamHI", "NotI"]);
  assert.deepStrictEqual(D.cloningFill(rp).enzymes, ["EcoRI", "BamHI"]);
  assert.strictEqual(D.cloningFill({ kind: "bogus", vector: "ACGT" }), null);
});

test("the tool is wired: library key, Send to buttons, consumePipe, and a changelog link", () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
  assert.match(read("scripts/build-pages.mjs"), /cloning: "js\/lib\/cloning\.js"/);
  assert.match(read("js/app.js"), /cloning: "js\/lib\/cloning\.js"/);
  for (const src of ["gibson", "restriction"]) {
    assert.ok(read("js/tools/" + src + ".js").includes('target: "cloning-sim"'), src + " sends to cloning-sim");
  }
  assert.ok(read("js/tools/cloning-sim.js").includes('consumePipe("cloning-sim"'));
  assert.match(read("CHANGELOG.md").split("\n").slice(0, 14).join("\n"), /\(#\/cloning-sim\)/);
  const seo = JSON.parse(read("seo/tools.json"));
  for (const t of ["gibson", "restriction", "plasmid-map", "gel-sim"]) {
    assert.ok(seo[t].related.includes("cloning-sim") && seo["cloning-sim"].related.includes(t), "two-way link with " + t);
  }
  assert.ok(XK.methodsCite === undefined || XK.methodsCite.REFS.gibson);
});
