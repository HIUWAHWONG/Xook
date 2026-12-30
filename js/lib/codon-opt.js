/* Codon optimizer core: host codon-usage tables, seeded weighted sampling, restriction-site
 * avoidance and synthesis-readiness checks. Pure functions, no DOM. */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  // Usage per thousand codons (approximate, from published genome-wide counts for E. coli K-12
  // and Homo sapiens). Used only for relative weights inside one amino acid.
  const FREQ = {
    ecoli: {
      TTT: 22.1, TTC: 16.0, TTA: 14.3, TTG: 13.0, CTT: 11.9, CTC: 10.2, CTA: 4.2, CTG: 48.4,
      ATT: 29.8, ATC: 23.7, ATA: 6.8, ATG: 26.4, GTT: 19.8, GTC: 14.3, GTA: 11.6, GTG: 24.4,
      TCT: 10.4, TCC: 9.1, TCA: 8.9, TCG: 8.5, AGT: 9.9, AGC: 15.2, CCT: 7.5, CCC: 5.4, CCA: 8.6, CCG: 20.9,
      ACT: 10.3, ACC: 22.0, ACA: 9.3, ACG: 13.7, GCT: 17.1, GCC: 24.2, GCA: 21.2, GCG: 30.1,
      TAT: 17.5, TAC: 12.2, CAT: 12.5, CAC: 9.3, CAA: 14.6, CAG: 28.4, AAT: 20.6, AAC: 21.4,
      AAA: 35.3, AAG: 12.4, GAT: 32.7, GAC: 19.2, GAA: 39.1, GAG: 18.7, TGT: 5.2, TGC: 6.1, TGG: 13.9,
      CGT: 20.0, CGC: 19.7, CGA: 3.8, CGG: 5.9, AGA: 3.6, AGG: 2.1,
      GGT: 25.5, GGC: 27.1, GGA: 9.5, GGG: 11.3, TAA: 2.0, TAG: 0.3, TGA: 1.0
    },
    human: {
      TTT: 17.2, TTC: 20.4, TTA: 7.5, TTG: 12.6, CTT: 12.8, CTC: 19.4, CTA: 6.9, CTG: 40.3,
      ATT: 15.7, ATC: 21.4, ATA: 7.1, ATG: 22.3, GTT: 10.9, GTC: 14.6, GTA: 7.0, GTG: 28.9,
      TCT: 14.6, TCC: 17.4, TCA: 11.7, TCG: 4.5, AGT: 12.1, AGC: 19.4, CCT: 17.3, CCC: 20.0, CCA: 16.7, CCG: 7.0,
      ACT: 12.8, ACC: 19.0, ACA: 14.8, ACG: 6.2, GCT: 18.7, GCC: 28.5, GCA: 16.0, GCG: 7.6,
      TAT: 12.2, TAC: 15.6, CAT: 10.5, CAC: 14.9, CAA: 12.1, CAG: 34.2, AAT: 16.7, AAC: 19.9,
      AAA: 24.0, AAG: 31.9, GAT: 21.8, GAC: 25.2, GAA: 29.0, GAG: 39.6, TGT: 10.6, TGC: 12.7, TGG: 13.2,
      CGT: 4.5, CGC: 10.4, CGA: 6.2, CGG: 11.4, AGA: 12.2, AGG: 12.0,
      GGT: 10.8, GGC: 22.2, GGA: 16.5, GGG: 16.5, TAA: 1.0, TAG: 0.8, TGA: 1.6
    }
  };

  const CODE = {
    TTT: "F", TTC: "F", TTA: "L", TTG: "L", CTT: "L", CTC: "L", CTA: "L", CTG: "L",
    ATT: "I", ATC: "I", ATA: "I", ATG: "M", GTT: "V", GTC: "V", GTA: "V", GTG: "V",
    TCT: "S", TCC: "S", TCA: "S", TCG: "S", AGT: "S", AGC: "S", CCT: "P", CCC: "P", CCA: "P", CCG: "P",
    ACT: "T", ACC: "T", ACA: "T", ACG: "T", GCT: "A", GCC: "A", GCA: "A", GCG: "A",
    TAT: "Y", TAC: "Y", CAT: "H", CAC: "H", CAA: "Q", CAG: "Q", AAT: "N", AAC: "N",
    AAA: "K", AAG: "K", GAT: "D", GAC: "D", GAA: "E", GAG: "E", TGT: "C", TGC: "C", TGG: "W",
    CGT: "R", CGC: "R", CGA: "R", CGG: "R", AGA: "R", AGG: "R",
    GGT: "G", GGC: "G", GGA: "G", GGG: "G", TAA: "*", TAG: "*", TGA: "*"
  };

  // Strict mode: the single most frequent codon per residue (the original behaviour).
  const BEST = {
    ecoli: { A: "GCG", R: "CGT", N: "AAC", D: "GAT", C: "TGC", Q: "CAG", E: "GAA", G: "GGC", H: "CAT", I: "ATT",
      L: "CTG", K: "AAA", M: "ATG", F: "TTT", P: "CCG", S: "AGC", T: "ACC", W: "TGG", Y: "TAT", V: "GTG", "*": "TAA" },
    human: { A: "GCC", R: "CGG", N: "AAC", D: "GAC", C: "TGC", Q: "CAG", E: "GAG", G: "GGC", H: "CAC", I: "ATC",
      L: "CTG", K: "AAG", M: "ATG", F: "TTC", P: "CCC", S: "AGC", T: "ACC", W: "TGG", Y: "TAC", V: "GTG", "*": "TGA" }
  };

  const SITES = {
    EcoRI: "GAATTC", BamHI: "GGATCC", HindIII: "AAGCTT", XhoI: "CTCGAG", NotI: "GCGGCCGC", BsaI: "GGTCTC"
  };
  const RARE = 0.10;       // codons below 10% of their amino acid's usage are never sampled
  const HOMOPOLYMER = 6;   // run length flagged as a synthesis risk

  function revcomp(s) {
    const c = { A: "T", T: "A", G: "C", C: "G" };
    let o = "";
    for (let i = s.length - 1; i >= 0; i--) o += c[s[i]];
    return o;
  }

  /** Small deterministic PRNG (mulberry32); the same seed always gives the same sequence. */
  function prng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Synonymous codons of an amino acid with their within-residue usage fraction, most frequent first. */
  function synonyms(host, aa) {
    const f = FREQ[host];
    const list = Object.keys(CODE).filter((c) => CODE[c] === aa).map((c) => ({ codon: c, w: f[c] }));
    const total = list.reduce((s, x) => s + x.w, 0);
    list.forEach((x) => { x.frac = x.w / total; });
    return list.sort((a, b) => b.w - a.w);
  }

  function gcPercent(dna) {
    return dna.length ? (dna.replace(/[^GC]/g, "").length / dna.length) * 100 : 0;
  }

  function longestHomopolymer(dna) {
    let best = 0, run = 0;
    for (let i = 0; i < dna.length; i++) {
      run = i && dna[i] === dna[i - 1] ? run + 1 : 1;
      if (run > best) best = run;
    }
    return best;
  }

  /** Positions {pos, len, name} of every selected site on either strand. */
  function findSites(dna, names) {
    const hits = [];
    (names || []).forEach((name) => {
      const m = SITES[name];
      if (!m) return;
      const motifs = [m];
      const rc = revcomp(m);
      if (rc !== m) motifs.push(rc);
      motifs.forEach((mm) => {
        for (let i = dna.indexOf(mm); i !== -1; i = dna.indexOf(mm, i + 1)) hits.push({ pos: i, len: mm.length, name });
      });
    });
    return hits;
  }

  /**
   * Back-translate a protein.
   * opts: host "human"|"ecoli", mode "balanced"|"strict", seed (integer), avoid (site names).
   * Returns { dna, gc, longestRun, unresolved: [{name,pos}], noCodon: [residues] }.
   */
  function optimize(aa, opts) {
    const o = opts || {};
    const host = o.host === "ecoli" ? "ecoli" : "human";
    const balanced = o.mode !== "strict";
    const avoid = (o.avoid || []).filter((n) => SITES[n]);
    const rand = prng(o.seed == null ? 1 : o.seed);
    const noCodon = [...new Set([...aa].filter((ch) => !BEST[host][ch]))];
    const pools = {};
    const poolFor = (ch) => {
      if (!pools[ch]) {
        const all = synonyms(host, ch);
        const common = all.filter((x) => x.frac >= RARE);
        pools[ch] = { all, common: common.length ? common : all.slice(0, 1) };
      }
      return pools[ch];
    };

    const codons = [...aa].map((ch) => {
      if (!BEST[host][ch]) return "NNN";
      if (!balanced) return BEST[host][ch];
      const pool = poolFor(ch).common;
      const sum = pool.reduce((s, x) => s + x.w, 0);
      let r = rand() * sum;
      for (const x of pool) { r -= x.w; if (r <= 0) return x.codon; }
      return pool[pool.length - 1].codon;
    });

    // Repair pass: swap a synonymous codon under each unwanted motif, never creating a new one.
    const badness = (dna) => findSites(dna, avoid).length + (balanced ? runsOver(dna) : 0);
    const runsOver = (dna) => (dna.match(new RegExp("([ACGT])\\1{" + (HOMOPOLYMER - 1) + ",}", "g")) || []).length;
    let dna = codons.join("");
    for (let pass = 0; pass < 50 && badness(dna) > 0; pass++) {
      let target = findSites(dna, avoid)[0];
      if (!target) {
        const m = new RegExp("([ACGT])\\1{" + (HOMOPOLYMER - 1) + ",}").exec(dna);
        target = { pos: m.index, len: m[0].length };
      }
      const first = Math.floor(target.pos / 3), last = Math.floor((target.pos + target.len - 1) / 3);
      let best = null, bestScore = badness(dna);
      for (let i = first; i <= last; i++) {
        const ch = aa[i];
        if (!BEST[host][ch]) continue;
        const p = poolFor(ch);
        for (const alt of p.common.concat(p.all)) {
          if (alt.codon === codons[i]) continue;
          const trial = codons.slice(0, i).join("") + alt.codon + codons.slice(i + 1).join("");
          const sc = badness(trial);
          // Prefer lower badness, then the more frequent codon (list order is frequency order).
          if (sc < bestScore) { bestScore = sc; best = { i, codon: alt.codon }; }
        }
      }
      if (!best) break;
      codons[best.i] = best.codon;
      dna = codons.join("");
    }

    return {
      dna,
      gc: gcPercent(dna),
      longestRun: longestHomopolymer(dna),
      unresolved: findSites(dna, avoid).map((h) => ({ name: h.name, pos: h.pos })),
      noCodon
    };
  }

  /** Synthesis readiness: { level: "ok"|"warn", label, reasons[] }. */
  function readiness(gc, longestRun) {
    const reasons = [];
    if (gc < 35) reasons.push("GC " + gc.toFixed(1) + "% is below 35%");
    if (gc > 65) reasons.push("GC " + gc.toFixed(1) + "% is above 65%");
    if (longestRun >= HOMOPOLYMER) reasons.push("homopolymer run of " + longestRun + " bases");
    if (reasons.length) return { level: "warn", label: "Review before ordering", reasons };
    if (gc >= 40 && gc <= 60) return { level: "ok", label: "Synthesis-friendly (GC 40\u201360%)", reasons };
    return { level: "ok", label: "Acceptable (GC " + gc.toFixed(1) + "%)", reasons };
  }

  /** True when a pasted sequence is at least 15 long and over 90% A/C/G/T/U (likely DNA, not protein). */
  function looksLikeDna(seq) {
    const t = String(seq || "").replace(/^>.*$/gm, "").replace(/[\s\d]/g, "").toUpperCase();
    if (t.length < 15) return false;
    return (t.replace(/[^ACGTU]/g, "").length / t.length) > 0.9;
  }

  /** Translate DNA/RNA in frame 1 (trailing partial codon dropped, unknown codons become X). */
  function translateDna(seq) {
    const t = String(seq || "").replace(/^>.*$/gm, "").replace(/[^A-Za-z]/g, "").toUpperCase().replace(/U/g, "T");
    let out = "";
    for (let i = 0; i + 3 <= t.length; i += 3) out += CODE[t.substr(i, 3)] || "X";
    return out;
  }

  XK.codonOpt = { looksLikeDna, translateDna, FREQ, CODE, BEST, SITES, RARE, HOMOPOLYMER, prng, synonyms, gcPercent, longestHomopolymer, findSites, optimize, readiness };
})(typeof globalThis !== "undefined" ? globalThis : this);
