/*
 * Xook - nucleic acid sequence conversion (DNA / RNA, complement, reverse, reverse complement,
 * transcription, reverse transcription, base-pair view, translation).
 *
 * All sequences are held internally as DNA letters (U is stored as T) and written 5' to 3' unless a
 * function says otherwise; `alphabet` ("DNA" | "RNA") only decides whether the output is spelled with T or U.
 * IUPAC degenerate codes (R Y S W K M B D H V N) are kept through every conversion. No DOM is touched here,
 * so tests/seq-convert.test.js runs the same code in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const IUPAC = "ACGTRYSWKMBDHVN";
  const COMP = { A: "T", T: "A", C: "G", G: "C", R: "Y", Y: "R", S: "S", W: "W", K: "M", M: "K", B: "V", D: "H", H: "D", V: "B", N: "N" };
  const EXPAND = { A: "A", C: "C", G: "G", T: "T", R: "AG", Y: "CT", S: "CG", W: "AT", K: "GT", M: "AC", B: "CGT", D: "AGT", H: "ACT", V: "ACG", N: "ACGT" };
  // Standard genetic code, codon order TCAG x TCAG x TCAG.
  const AA = "FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG";
  const CODON = {};
  (function () {
    const b = "TCAG";
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) CODON[b[i] + b[j] + b[k]] = AA[16 * i + 4 * j + k];
  })();

  /**
   * Read pasted text as one sequence: FASTA header lines, digits, whitespace and dashes are dropped, every other
   * character outside the IUPAC nucleotide codes is dropped and counted. U is read as T and reported as RNA when
   * the sequence has U and no T. Returns {seq (DNA letters), kind: "DNA"|"RNA"|"", headers, removed, mixed, ambiguous}.
   */
  function clean(raw) {
    const text = String(raw == null ? "" : raw);
    const headers = (text.match(/^[>;].*$/gm) || []).length;
    const body = text.replace(/^[>;].*$/gm, "").replace(/\d+/g, "").toUpperCase().replace(/[\s-]+/g, "");
    let out = "", removed = 0, hasU = false, hasT = false, ambiguous = 0;
    for (const ch of body) {
      if (!IUPAC.includes(ch) && ch !== "U") { removed++; continue; }
      if (ch === "U") { hasU = true; out += "T"; continue; }
      if (ch === "T") hasT = true;
      if (!"ACGT".includes(ch)) ambiguous++;
      out += ch;
    }
    return { seq: out, kind: !out ? "" : hasU && !hasT ? "RNA" : "DNA", headers, removed, mixed: hasU && hasT, ambiguous };
  }

  /** Spell a stored (DNA-letter) sequence as DNA or RNA. */
  const spell = (seq, alphabet) => (alphabet === "RNA" ? seq.replace(/T/g, "U") : seq);

  function complement(seq) { let o = ""; for (const c of seq) o += COMP[c] || "N"; return o; }
  function reverse(seq) { return seq.split("").reverse().join(""); }
  function reverseComplement(seq) { return reverse(complement(seq)); }

  /**
   * mRNA made from the input. "coding": the input is the coding (sense) strand, so the transcript has its sequence
   * with U for T. "template": the input is the template (antisense) strand read 5' to 3', so the transcript is its
   * reverse complement. Returned in DNA letters; use spell(..., "RNA") for the RNA spelling.
   */
  function transcribe(seq, strand) { return strand === "template" ? reverseComplement(seq) : seq; }

  /** Input strand modes: coding (sense) DNA, template (antisense) DNA, single-stranded RNA (the mRNA itself). */
  const STRANDS = ["coding", "template", "rna"];
  const normStrand = (s) => (STRANDS.includes(s) ? s : "coding");
  /** The coding (sense) strand 5'->3' in DNA letters: the input itself, or its reverse complement for a template strand. */
  function codingStrand(seq, strand) { return normStrand(strand) === "template" ? reverseComplement(seq) : seq; }

  /** FASTA text for one sequence: header line, then the sequence wrapped at `width` (default 60). */
  function fasta(name, seq, width) {
    width = width || 60;
    const head = ">" + String(name || "sequence").replace(/[\r\n]+/g, " ").trim();
    const lines = [];
    for (let i = 0; i < seq.length; i += width) lines.push(seq.slice(i, i + width));
    return head + "\n" + lines.join("\n") + "\n";
  }

  /**
   * First-strand cDNA from an mRNA read 5' to 3'. `sense` is the same sequence with T for U (the sequence of the
   * coding strand, what a sense-strand PCR product looks like). `antisense` is the real reverse-transcription product,
   * the reverse complement, which is what a reverse primer anneals to in the next round.
   */
  function reverseTranscribe(seq) { return { sense: seq, antisense: reverseComplement(seq) }; }

  /** Counts of each base; `other` is every degenerate code. */
  function stats(seq) {
    const n = { A: 0, T: 0, G: 0, C: 0, other: 0 };
    for (const c of seq) { if (n[c] !== undefined && c !== "other") n[c]++; else n.other++; }
    const length = seq.length;
    return { length, A: n.A, T: n.T, G: n.G, C: n.C, other: n.other, gc: length ? (n.G + n.C) / length * 100 : null };
  }

  /** Codon to amino acid; a degenerate codon gives its amino acid only when every expansion agrees, otherwise X. */
  function codonAA(codon) {
    if (CODON[codon]) return CODON[codon];
    let found = null;
    for (const a of EXPAND[codon[0]] || "") for (const b of EXPAND[codon[1]] || "") for (const c of EXPAND[codon[2]] || "") {
      const aa = CODON[a + b + c];
      if (found === null) found = aa; else if (found !== aa) return "X";
    }
    return found === null ? "X" : found;
  }

  /** Standard-code translation of a DNA-letter sequence starting at offset 0, 1 or 2; stops are "*". */
  function translate(seq, offset) {
    let aa = "";
    for (let i = offset || 0; i + 3 <= seq.length; i += 3) aa += codonAA(seq.slice(i, i + 3));
    return aa;
  }

  /**
   * The two strands side by side in blocks of `width` bases: the top strand 5'->3', the bottom strand its complement
   * 3'->5', and a bond line with "|" for an unambiguous pair and "." where either base is a degenerate code.
   * Bases are always complementary because the bottom strand is built from the top one, so the view checks the
   * rule rather than a measured duplex.
   */
  function pairView(seq, width) {
    width = width || 60;
    const blocks = [];
    for (let i = 0; i < seq.length; i += width) {
      const top = seq.slice(i, i + width);
      const bot = complement(top);
      let mid = "";
      for (const c of top) mid += "ACGT".includes(c) ? "|" : ".";
      blocks.push({ start: i + 1, top, mid, bot });
    }
    return blocks;
  }

  /** Whether two bases (DNA letters) form a Watson-Crick pair under the complement rule. */
  const pairs = (a, b) => COMP[a] === b;

  /** Everything the tool shows, in one call. opts: {alphabet, strand: "coding"|"template", frame: 0|1|2}. */
  function convert(seq, opts) {
    opts = opts || {};
    const strand = normStrand(opts.strand);
    // RNA input mode: the sequence is the mRNA itself, so everything is spelled with U.
    const alphabet = strand === "rna" || opts.alphabet === "RNA" ? "RNA" : "DNA";
    const mrna = transcribe(seq, strand);
    const rt = reverseTranscribe(seq);
    return {
      alphabet, strand,
      coding: spell(codingStrand(seq, strand), alphabet),
      original: spell(seq, alphabet),
      complement: spell(complement(seq), alphabet),
      reverse: spell(reverse(seq), alphabet),
      reverseComplement: spell(reverseComplement(seq), alphabet),
      mrna: spell(mrna, "RNA"),
      cdnaSense: spell(rt.sense, "DNA"),
      cdnaAntisense: spell(rt.antisense, "DNA"),
      protein: [0, 1, 2].map((f) => translate(mrna, f)),
      // The three frames of the opposite strand (reverse complement of the mRNA), for a six-frame read.
      proteinReverse: [0, 1, 2].map((f) => translate(reverseComplement(mrna), f)),
      stats: stats(seq),
    };
  }

  /** Text for the "Strip Numbers & Spaces" action: drops FASTA header lines, digits and whitespace; every letter is kept as typed. */
  function stripNumbers(raw) { return String(raw == null ? "" : raw).replace(/^[>;].*$/gm, "").replace(/[\d\s]+/g, ""); }

  // Residue masses (g/mol) of unmodified single-stranded nucleic acid with a 5'-OH and a 3'-OH, as monophosphate
  // residues minus one terminal phosphate (-61.96). DNA values are the ones used in XK.nucleic.oligoMW; the RNA
  // residues carry one more oxygen on the ribose (+15.999).
  const MASS = { DNA: { A: 313.21, C: 289.18, G: 329.21, T: 304.2 }, RNA: { A: 329.21, C: 305.18, G: 345.21, T: 306.17 } };
  const END_CORRECTION = 61.96;
  /** Single-strand molecular weight in g/mol of a DNA-letter sequence spelled as `alphabet`; null when any base is degenerate or the sequence is empty. */
  function molecularWeight(seq, alphabet) {
    if (!seq || /[^ACGT]/.test(seq)) return null;
    const m = MASS[alphabet === "RNA" ? "RNA" : "DNA"];
    let w = 0;
    for (const c of seq) w += m[c];
    return w - END_CORRECTION;
  }
  /** Base percentages of a stats() result (null when empty). */
  function percents(st) {
    if (!st.length) return null;
    const p = (n) => n / st.length * 100;
    return { A: p(st.A), T: p(st.T), G: p(st.G), C: p(st.C), other: p(st.other) };
  }
  const TM_MIN = 8, TM_MAX = 60;

  XK.seqConvert = { stripNumbers, molecularWeight, percents, MASS, TM_MIN, TM_MAX, IUPAC, COMP, CODON, clean, spell, complement, reverse, reverseComplement, transcribe, codingStrand, fasta, STRANDS, reverseTranscribe,
    stats, codonAA, translate, pairView, pairs, convert };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.seqConvert;
})(typeof window !== "undefined" ? window : globalThis);
