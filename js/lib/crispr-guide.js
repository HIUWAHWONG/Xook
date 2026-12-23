/* sgRNA site search and scoring for the CRISPR sgRNA finder. Pure maths, no DOM, so the tests can run it in Node.
 *
 * Scope: the on-target score is a transparent rule-of-thumb (GC window, the base next to the PAM, a poly-T run), not a
 * trained model. The mismatch score weights each mismatch by its position in the spacer using the per-position
 * weights reported by Hsu et al. 2013 for SpCas9, and it only searches the sequence that was pasted, never a genome.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const COMP = { A: "T", T: "A", C: "G", G: "C" };
  const rc = (s) => { let r = ""; for (let i = s.length - 1; i >= 0; i--) r += COMP[s[i]] || "N"; return r; };

  /** Spacer length 20 nt. SpCas9 reads the PAM 3' of the spacer (NGG); Cas12a reads it 5' (TTTV, V = A, C or G). */
  const NUCLEASES = {
    spcas9: { id: "spcas9", label: "SpCas9 (5\u2032-NGG)", pamLabel: "NGG", side: 3, pamLen: 3, test: (p) => p[1] === "G" && p[2] === "G" },
    cas12a: { id: "cas12a", label: "Cas12a (5\u2032-TTTV)", pamLabel: "TTTV", side: 5, pamLen: 4, test: (p) => p[0] === "T" && p[1] === "T" && p[2] === "T" && p[3] !== "T" && /[ACG]/.test(p[3]) },
  };
  const SPACER = 20;

  /** Per-position mismatch weights for SpCas9, position 1 (5' end of the spacer) first (Hsu et al. 2013). */
  const MM_WEIGHTS = [0, 0, 0.014, 0, 0, 0.395, 0.317, 0, 0.389, 0.079, 0.445, 0.508, 0.613, 0.851, 0.732, 0.828, 0.615, 0.804, 0.685, 0.583];

  /** Rule-of-thumb on-target score, 0 to 100. The base next to the PAM is only used for SpCas9, where it sits at position 20. */
  function scoreGuide(g20, nuclease) {
    let score = 50;
    const gc = ((g20.match(/[GC]/g) || []).length / g20.length) * 100;
    if (gc >= 40 && gc <= 70) score += 25;
    else if (gc >= 30 && gc <= 80) score += 10;
    else score -= 20;
    if (!nuclease || nuclease === "spcas9") {
      const last = g20[g20.length - 1];
      if (last === "G") score += 15; else if (last === "C") score += 5; else if (last === "T") score -= 10;
    }
    const polyT = g20.includes("TTTT");
    if (polyT) score -= 35;
    return { score: Math.max(0, Math.min(100, score)), gc, polyT };
  }

  /** Every PAM-adjacent 20 nt spacer on both strands. pos is the 1-based start of the site on the pasted (top) strand. */
  function findSites(seq, nucleaseId) {
    const nz = NUCLEASES[nucleaseId] || NUCLEASES.spcas9;
    const L = SPACER + nz.pamLen, hits = [];
    const read = (win, strand, i) => {
      const spacer = nz.side === 3 ? win.slice(0, SPACER) : win.slice(nz.pamLen);
      const pam = nz.side === 3 ? win.slice(SPACER) : win.slice(0, nz.pamLen);
      if (!nz.test(pam) || /[^ACGT]/.test(spacer)) return;
      const st = scoreGuide(spacer, nz.id);
      hits.push({ pos: i + 1, strand, spacer, pam, gc: st.gc, score: st.score, polyT: st.polyT, nuclease: nz.id });
    };
    for (let i = 0; i <= seq.length - L; i++) {
      const win = seq.slice(i, i + L);
      read(win, "+", i);
      read(rc(win), "-", i);
    }
    return hits;
  }

  /** Hsu-style score (0 to 100) of one off-target given the mismatch positions (0-based, 5' end first). */
  function mismatchScore(positions) {
    const n = positions.length;
    if (!n) return 100;
    let s = 1;
    positions.forEach((p) => { s *= 1 - MM_WEIGHTS[p]; });
    const d = n > 1 ? (positions[n - 1] - positions[0]) / (n - 1) : 19;
    return 100 * s * (1 / (((19 - d) / 19) * 4 + 1)) * (1 / (n * n));
  }

  /**
   * Other SpCas9 sites in the pasted sequence that differ from this spacer at 1 to maxMM positions (default 4) and carry an
   * NGG PAM. Returns {sites, specificity}; specificity = 10000 / (100 + sum of the off-target scores), 100 meaning none found.
   */
  function offTargets(seq, hit, maxMM) {
    maxMM = maxMM || 4;
    if (hit.nuclease && hit.nuclease !== "spcas9") return { sites: [], specificity: null };
    const out = [];
    findSites(seq, "spcas9").forEach((o) => {
      if (o.pos === hit.pos && o.strand === hit.strand) return;
      const pos = [];
      for (let i = 0; i < SPACER; i++) if (o.spacer[i] !== hit.spacer[i]) pos.push(i);
      if (pos.length >= 1 && pos.length <= maxMM) out.push({ pos: o.pos, strand: o.strand, spacer: o.spacer, pam: o.pam, mismatches: pos.length, positions: pos.map((p) => p + 1), score: mismatchScore(pos) });
    });
    out.sort((a, b) => b.score - a.score);
    const sum = out.reduce((a, o) => a + o.score, 0);
    return { sites: out, specificity: 10000 / (100 + sum) };
  }

  XK.crisprGuide = { NUCLEASES, SPACER, MM_WEIGHTS, rc, scoreGuide, findSites, mismatchScore, offTargets };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.crisprGuide;
})(typeof globalThis !== "undefined" ? globalThis : this);
