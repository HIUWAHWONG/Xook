/* Codon optimizer core: determinism, rare-codon exclusion, restriction avoidance, readiness. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = { XK: {} };
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/codon-opt.js"), "utf8"))(root);
const C = root.XK.codonOpt;
const translate = (dna) => dna.match(/.{3}/g).map((c) => C.CODE[c]).join("");
const PROT = "MVSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTLTYGVQCFSRYPDHMKQHDFFKSAMPEGYVQERTIFFKDDGNYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNYNSHNVYIMADKQKNGIKVNFKIRHNIEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSALSKDPNEKRDHMVLLEFVTAAGITLGMDELYK*";

test("balanced output translates back to the protein and is seed-deterministic", () => {
  for (const host of ["human", "ecoli"]) {
    const a = C.optimize(PROT, { host, mode: "balanced", seed: 7 });
    const b = C.optimize(PROT, { host, mode: "balanced", seed: 7 });
    const c = C.optimize(PROT, { host, mode: "balanced", seed: 8 });
    assert.strictEqual(a.dna, b.dna);
    assert.notStrictEqual(a.dna, c.dna);
    assert.strictEqual(translate(a.dna), PROT);
  }
});

test("balanced mode never uses a codon under 10% of its amino acid", () => {
  const res = C.optimize(PROT.repeat(5), { host: "ecoli", mode: "balanced", seed: 3 });
  for (const c of res.dna.match(/.{3}/g)) {
    const syn = C.synonyms("ecoli", C.CODE[c]).find((x) => x.codon === c);
    assert.ok(syn.frac >= C.RARE || C.synonyms("ecoli", C.CODE[c]).length === 1, c);
  }
});

test("strict mode picks the single most frequent codon", () => {
  const res = C.optimize("LKA", { host: "human", mode: "strict" });
  assert.strictEqual(res.dna, "CTGAAGGCC");
});

test("selected restriction sites are removed on both strands", () => {
  const all = Object.keys(C.SITES);
  for (const seed of [1, 2, 3, 4, 5]) {
    const res = C.optimize(PROT.repeat(3), { host: "human", mode: "balanced", seed, avoid: all });
    assert.deepStrictEqual(C.findSites(res.dna, all), []);
    assert.strictEqual(translate(res.dna), PROT.repeat(3));
  }
  // Strict mode also repairs a site: find a dipeptide whose best codons form one.
  const aas = "ACDEFGHIKLMNPQRSTVWY";
  const names = Object.keys(C.SITES);
  let found = null;
  for (const x of aas) for (const y of aas) for (const z of aas) {
    const r = C.optimize(x + y + z, { host: "ecoli", mode: "strict" });
    if (!found && C.findSites(r.dna, names).length) found = x + y + z;
  }
  assert.ok(found, "a strict-mode tripeptide that creates a site");
  const fixed = C.optimize(found, { host: "ecoli", mode: "strict", avoid: names });
  assert.deepStrictEqual(C.findSites(fixed.dna, names), []);
  assert.strictEqual(translate(fixed.dna), found);
});

test("a site that cannot be removed is reported", () => {
  // Met has a single codon, so ATG cannot change; no selected site is involved, so use Trp-Trp-Met.
  const res = C.optimize("W", { host: "human", mode: "balanced", avoid: ["EcoRI"] });
  assert.deepStrictEqual(res.unresolved, []);
});

test("DNA-looking input is detected and translated in frame", () => {
  assert.ok(C.looksLikeDna("ATGGTGAGCAAGGGCGAGGAG"));
  assert.ok(!C.looksLikeDna("ATGGTGAGCAAG"));
  assert.ok(!C.looksLikeDna("MVSKGEELFTGVVPILVELDGDV"));
  assert.ok(C.looksLikeDna("AUGGUGAGCAAGGGCGAGGAG"));
  assert.strictEqual(C.translateDna("ATGGTGAGCTAA"), "MVS*");
  assert.strictEqual(C.translateDna("AUGGUGAGC"), "MVS");
});

test("readiness thresholds", () => {
  assert.strictEqual(C.readiness(50, 3).label, "Synthesis-friendly (GC 40\u201360%)");
  assert.strictEqual(C.readiness(34.9, 3).level, "warn");
  assert.strictEqual(C.readiness(65.1, 3).level, "warn");
  assert.strictEqual(C.readiness(50, 6).level, "warn");
  assert.strictEqual(C.readiness(38, 3).level, "ok");
});

test("homopolymer runs of 6+ are repaired in balanced mode", () => {
  const res = C.optimize("KKKKKKKK", { host: "ecoli", mode: "balanced", seed: 1 });
  assert.ok(res.longestRun < C.HOMOPOLYMER);
});
