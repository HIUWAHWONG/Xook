/*
 * Xook - in-silico cloning: the pure logic behind the cloning simulator.
 *
 * Two assembly models, both on idealised sequence (exact matches, theoretical cut sites):
 *   - assembleSeamless: a linearised vector plus 1-3 fragments joined through exact end overlaps
 *     (Gibson, HiFi, In-Fusion style), closed into a circle.
 *   - assembleRestriction: a circular vector cut with two enzymes and an insert cut with the same
 *     two enzymes, ligated through compatible sticky ends.
 * Plus the checks and predictions a bench scientist wants: reading frame, digests, colony PCR sizes
 * and FASTA. Nothing here touches the DOM, so every function can be tested in node.
 * Sequence helpers come from XK.nucleic (reverse complement, GC, nearest-neighbour Tm) at call time.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const MIN_OVERLAP = 12;       // shortest overlap the search will report
  const MAX_OVERLAP = 80;       // longest overlap the search looks for
  const WARN_OVERLAP = 15;      // below this the junction is flagged
  const WARN_TM = 48;           // overlap Tm (C) below this is flagged

  const COMP = { A: "T", T: "A", C: "G", G: "C" };
  function rc(s) {
    let r = "";
    for (let i = s.length - 1; i >= 0; i--) r += COMP[s[i]] || "N";
    return r;
  }
  const gc = (s) => (s.length ? (100 * (s.match(/[GC]/g) || []).length) / s.length : 0);
  function tm(s) {
    try { if (XK.nucleic && s.length >= 2) return XK.nucleic.tmNearestNeighbor(s).tm; } catch (e) { /* fall through */ }
    return 64.9 + (41 * ((s.match(/[GC]/g) || []).length - 16.4)) / Math.max(1, s.length);
  }

  // [name, recognition site, top-strand cut offset inside the site, overhang length (+5', -3', 0 blunt)]
  const ENZYME_TABLE = [
    ["EcoRI", "GAATTC", 1, 4], ["BamHI", "GGATCC", 1, 4], ["HindIII", "AAGCTT", 1, 4], ["XhoI", "CTCGAG", 1, 4],
    ["SalI", "GTCGAC", 1, 4], ["NheI", "GCTAGC", 1, 4], ["XbaI", "TCTAGA", 1, 4], ["SpeI", "ACTAGT", 1, 4],
    ["NcoI", "CCATGG", 1, 4], ["NdeI", "CATATG", 2, 2], ["AgeI", "ACCGGT", 1, 4], ["BglII", "AGATCT", 1, 4],
    ["NotI", "GCGGCCGC", 2, 4], ["PstI", "CTGCAG", 5, -4], ["KpnI", "GGTACC", 5, -4], ["SacI", "GAGCTC", 5, -4],
    ["EcoRV", "GATATC", 3, 0], ["SmaI", "CCCGGG", 3, 0],
  ];
  const ENZYMES = {};
  for (const [name, site, cut, ov] of ENZYME_TABLE) ENZYMES[name] = { name, site, cut, ov };

  /** The single-stranded end an enzyme leaves, as the top-strand bases it covers ("" when blunt). */
  function endOf(enz) {
    return enz.ov > 0 ? enz.site.slice(enz.cut, enz.cut + enz.ov) : enz.ov < 0 ? enz.site.slice(enz.cut + enz.ov, enz.cut) : "";
  }
  /** Can the right end made by `a` ligate to the left end made by `b`? Same polarity and same bases. */
  function compatible(a, b) {
    const A = typeof a === "string" ? ENZYMES[a] : a, B = typeof b === "string" ? ENZYMES[b] : b;
    if (!A || !B) return false;
    return Math.sign(A.ov) === Math.sign(B.ov) && endOf(A) === endOf(B);
  }

  /** 0-based start of every occurrence of the site (palindromic sites, so one strand is enough). */
  function findSites(seq, enz, circular) {
    const e = typeof enz === "string" ? ENZYMES[enz] : enz;
    const hay = circular ? seq + seq.slice(0, e.site.length - 1) : seq;
    const out = [];
    let i = hay.indexOf(e.site);
    while (i !== -1 && i < seq.length) { out.push(i); i = hay.indexOf(e.site, i + 1); }
    return out;
  }
  /** Top-strand cut positions (the index of the first base after the cut), sorted. */
  function cutPositions(seq, enz, circular) {
    const e = typeof enz === "string" ? ENZYMES[enz] : enz;
    const n = seq.length;
    return findSites(seq, e, circular).map((s) => (s + e.cut) % n).sort((a, b) => a - b)
      .filter((c) => circular || (c > 0 && c < n));
  }

  /** Fragment sizes (bp, top strand) of a digest with the given enzymes, largest first. */
  function digest(seq, circular, enzymes) {
    const cuts = [...new Set([].concat(...enzymes.map((n) => cutPositions(seq, n, circular))))].sort((a, b) => a - b);
    const n = seq.length;
    let frags;
    if (!cuts.length) frags = [n];
    else if (circular) {
      frags = cuts.length === 1 ? [n] : cuts.map((c, i) => (i + 1 < cuts.length ? cuts[i + 1] - c : n - c + cuts[0]));
    } else {
      const pts = [0, ...cuts, n];
      frags = [];
      for (let i = 0; i + 1 < pts.length; i++) if (pts[i + 1] > pts[i]) frags.push(pts[i + 1] - pts[i]);
    }
    return { cuts, sizes: frags.sort((a, b) => b - a) };
  }

  // ---- translation and reading frame ----
  const CODONS = "FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG";
  const BASES = "TCAG";
  function codon(c) {
    const a = BASES.indexOf(c[0]), b = BASES.indexOf(c[1]), d = BASES.indexOf(c[2]);
    return a < 0 || b < 0 || d < 0 ? "X" : CODONS[a * 16 + b * 4 + d];
  }
  function translate(seq, start) {
    let p = "";
    for (let i = start || 0; i + 3 <= seq.length; i += 3) { const aa = codon(seq.slice(i, i + 3)); p += aa; if (aa === "*") break; }
    return p;
  }

  /**
   * Check the reading frame through an insert. `seq` is the circular product written from its first
   * base, the insert occupying [insStart, insEnd). `orfStart` (0-based) is optional: with none, the
   * nearest upstream ATG that reads into the insert without a stop is used, else the insert's own ATG.
   */
  function orfCheck(seq, insStart, insEnd, orfStart) {
    // The insert's own coding start (its first ATG) sets the frame the upstream ORF must match; the
    // bases of an enzyme site between the vector and that ATG are counted, as they are translated.
    const k0 = seq.indexOf("ATG", insStart);
    const cs = k0 >= 0 && k0 < insEnd ? k0 : insStart;
    let start = Number.isInteger(orfStart) && orfStart >= 0 && orfStart < seq.length ? orfStart : -1;
    let auto = false;
    if (start < 0) {
      auto = true;
      // Nearest upstream ATG whose frame stays open up to the insert. Out of frame it counts only with a
      // Kozak purine at -3, so a random ATG in the backbone is not reported as a frameshifted fusion.
      for (let i = cs - 3; i >= Math.max(0, cs - 1500) && start < 0; i--) {
        if (seq.slice(i, i + 3) !== "ATG") continue;
        const kozak = i >= 3 && "AG".includes(seq[i - 3]);
        if ((cs - i) % 3 && !kozak) continue;
        let open = true;
        for (let j = i; j + 3 <= cs; j += 3) if (codon(seq.slice(j, j + 3)) === "*") { open = false; break; }
        if (open) start = i;
      }
      if (start < 0) { const k = seq.indexOf("ATG", insStart); if (k >= 0 && k < insEnd) start = k; }
    }
    if (start < 0) return { found: false, auto };
    const upstream = cs - start;                // bases between the start codon and the insert's coding start
    const inFrame = start >= cs || upstream % 3 === 0;
    let stopAt = -1;
    for (let i = start; i + 3 <= seq.length; i += 3) if (codon(seq.slice(i, i + 3)) === "*") { stopAt = i; break; }
    const protein = translate(seq, start);
    // A stop is expected at the end of the insert. One that leaves 12 or more insert bases untranslated
    // (a few bases of enzyme site after the stop are normal) truncates the fusion.
    const premature = stopAt >= cs && stopAt + 3 <= insEnd - 12;
    const stopBeforeInsert = stopAt >= 0 && stopAt < cs;
    return { found: true, auto, start, stopAt, inFrame, premature, stopBeforeInsert, frameOffset: ((upstream % 3) + 3) % 3,
      aaLength: protein.length - (protein.endsWith("*") ? 1 : 0), protein, endsAtInsertEnd: stopAt >= 0 && stopAt + 3 === insEnd };
  }
  function frameAlerts(o, label) {
    const out = [];
    if (!o) return out;
    if (!o.found) return ["No ATG was found to read through " + label + ", so the reading frame was not checked."];
    if (!o.inFrame) out.push({ level: "err", text: "Frameshift: the reading frame from the start codon at position " + (o.start + 1) + " of the assembled sequence"
      + ", which enters " + label + " " + o.frameOffset + " base(s) out of frame. The fusion will not be translated correctly." });
    else if (o.stopBeforeInsert) out.push({ level: "err", text: "Stop codon at position " + (o.stopAt + 1) + " lies upstream of " + label
      + ", so it is not translated in this frame." });
    else if (o.premature) out.push({ level: "err", text: "Premature stop codon at position " + (o.stopAt + 1) + " inside " + label
      + ": the protein would end after " + o.aaLength + " residues." });
    return out;
  }

  // ---- seamless (overlap) assembly ----
  /** Longest exact overlap where the end of `a` equals the start of `b`, MIN_OVERLAP..MAX_OVERLAP; 0 if none. */
  function overlapLen(a, b) {
    for (let k = Math.min(MAX_OVERLAP, a.length, b.length); k >= MIN_OVERLAP; k--) if (a.endsWith(b.slice(0, k))) return k;
    return 0;
  }

  /**
   * Join a linearised vector and fragments through their end overlaps and close the circle.
   * Order is found, not assumed: from the end of the growing construct, the fragment (as written or
   * reverse-complemented) with the longest overlap wins. A fragment that only joins reverse-complemented
   * is placed that way and reported as reverse orientation.
   */
  function assembleSeamless(vector, fragments) {
    const frags = (fragments || []).map((f, i) => ({ name: f.name || "Insert " + (i + 1), seq: f.seq })).filter((f) => f.seq);
    const alerts = [];
    if (vector.length < 2 * MIN_OVERLAP) return { ok: false, error: "Enter the linearised vector (at least " + 2 * MIN_OVERLAP + " bp).", alerts };
    if (!frags.length) return { ok: false, error: "Enter at least one insert fragment with homology arms.", alerts };
    const parts = [{ name: "Backbone", type: "backbone", seq: vector, strand: 1 }];
    const joins = [];
    let cur = vector, left = frags.slice();
    while (left.length) {
      let best = null;
      left.forEach((f, idx) => {
        for (const rev of [false, true]) {
          const s = rev ? rc(f.seq) : f.seq;
          const k = overlapLen(cur, s);
          if (k && (!best || k > best.k || (k === best.k && !rev && best.rev))) best = { idx, rev, s, k };
        }
      });
      if (!best) {
        const f = left[0];
        return { ok: false, error: "No " + MIN_OVERLAP + "+ bp end overlap joins " + f.name + " to the construct (checked both orientations).", alerts,
          failedAt: f.name };
      }
      const f = left.splice(best.idx, 1)[0];
      joins.push({ left: parts[parts.length - 1].name, right: f.name, k: best.k, rev: best.rev });
      if (best.rev) alerts.push({ level: "err", text: "Reverse orientation: " + f.name + " joins only as its reverse complement, so it lies backwards relative to the sequence as entered." });
      parts.push({ name: f.name, type: "insert", seq: best.s, strand: best.rev ? -1 : 1 });
      cur = cur + best.s.slice(best.k);
    }
    const kClose = overlapLen(cur, vector);
    if (!kClose) return { ok: false, error: "The last fragment does not overlap the start of the vector by " + MIN_OVERLAP + "+ bp, so the circle cannot close.", alerts };
    joins.push({ left: parts[parts.length - 1].name, right: "Backbone", k: kClose, rev: false });
    const product = cur.slice(0, cur.length - kClose);
    // Coordinates: each part starts after the overlap it shares with the part before it.
    let pos = 0;
    const features = [], junctions = [];
    parts.forEach((p, i) => {
      const k = i === 0 ? 0 : joins[i - 1].k;
      const start = i === 0 ? 0 : pos - k;
      const end = start + p.seq.length;
      pos = end;
      features.push({ name: p.name, type: p.type, strand: p.strand, start, end: Math.min(end, product.length) });
    });
    joins.forEach((j, i) => {
      const k = j.k;
      const at = i < joins.length - 1 ? features[i + 1].start : 0;     // overlap begins here
      const ov = (product + product).slice(at, at + k);
      junctions.push({ pos: at, length: k, label: j.left + " / " + j.right, overlap: ov, tm: tm(ov), gc: gc(ov), reversed: j.rev });
      if (k < WARN_OVERLAP) alerts.push({ level: "err", text: "Overlap " + j.left + " / " + j.right + " is only " + k + " bp (under " + WARN_OVERLAP + "): expect poor assembly." });
      if (tm(ov) < WARN_TM) alerts.push("Overlap " + j.left + " / " + j.right + " has a Tm of " + tm(ov).toFixed(1) + " °C, below about " + WARN_TM + " °C, so it may anneal weakly at 50 °C.");
    });
    // The product starts at the first base of the backbone. The insert proper begins after the first
    // overlap (those bases are vector) and runs to the end of the circle.
    return { ok: true, mode: "seamless", seq: product, length: product.length, features, junctions, alerts, backbone: vector,
      insertBounds: { start: features[1].start + joins[0].k, end: product.length } };
  }

  // ---- restriction-ligation ----
  /**
   * Cut a circular vector with enzymes `e1` and `e2`, cut the insert with the same two, and ligate.
   * The vector's own site order sets which end the insert must start with; an insert written the other
   * way round is reverse-complemented first and reported.
   */
  function assembleRestriction(vector, insert, e1, e2) {
    const alerts = [];
    const E1 = ENZYMES[e1], E2 = ENZYMES[e2];
    if (!E1 || !E2) return { ok: false, error: "Choose two enzymes.", alerts };
    if (vector.length < 20) return { ok: false, error: "Enter the circular vector sequence.", alerts };
    if (!insert) return { ok: false, error: "Enter the insert sequence with the enzyme sites at its ends.", alerts };
    const same = e1 === e2;
    const compat = compatible(E1, E2);
    const vc1 = cutPositions(vector, E1, true), vc2 = same ? vc1 : cutPositions(vector, E2, true);
    if (!vc1.length || (!same && !vc2.length)) return { ok: false, error: (!vc1.length ? e1 : e2) + " does not cut the vector.", alerts };
    if (vc1.length > 1 || (!same && vc2.length > 1)) {
      alerts.push({ level: "err", text: "Conflicting site: " + (vc1.length > 1 ? e1 + " cuts the vector " + vc1.length : e2 + " cuts the vector " + vc2.length)
        + " times, so the backbone is cut into extra pieces. Use an enzyme that cuts once." });
    }
    // Vector: the two cuts that delimit the cloning window.
    let a, b;
    if (same) {
      if (vc1.length < 2) { a = vc1[0]; b = vc1[0]; } else { a = vc1[0]; b = vc1[1]; }
    } else { a = vc1[0]; b = vc2[0]; }
    // left/right by position; the backbone runs from the right cut round to the left cut.
    const L = a <= b ? { c: a, enz: E1 } : { c: b, enz: E2 };
    const R = a <= b ? { c: b, enz: E2 } : { c: a, enz: E1 };
    if (a === b && !same) return { ok: false, error: "The two enzymes cut the vector at the same position.", alerts };
    const n = vector.length;
    const backbone = (vector + vector).slice(R.c, R.c + (n - (R.c - L.c)) % n || n);
    const stuffer = R.c - L.c;
    // Insert: cut at its own sites, in either orientation.
    const tryInsert = (s) => {
      const lc = cutPositions(s, L.enz, false), rcut = cutPositions(s, R.enz, false);
      if (!lc.length || !rcut.length) return null;
      const lc0 = lc[0];
      const rr = rcut.filter((c) => c > lc0);
      return rr.length ? { s, from: lc0, to: rr[0], lcount: lc.length, rcount: rcut.length } : null;
    };
    let ins = tryInsert(insert), reversed = false;
    if (!ins) { const r = tryInsert(rc(insert)); if (r) { ins = r; reversed = true; } }
    if (!ins) {
      return { ok: false, error: "The insert needs a " + L.enz.name + " site followed by a " + R.enz.name + " site (in either orientation) to be cut into the vector.", alerts };
    }
    if (ins.lcount > 1 || ins.rcount > 1) alerts.push({ level: "err", text: "Conflicting internal site: " + (ins.lcount > 1 ? L.enz.name + " cuts the insert " + ins.lcount : R.enz.name + " cuts the insert " + ins.rcount)
      + " times, so the insert would be cut apart." });
    if (reversed) alerts.push({ level: "err", text: "Reverse orientation: the insert as entered carries the sites in the opposite order to the vector, so it ligates backwards unless you reverse-complement it. The reverse-complemented insert is shown." });
    if (same || compat) alerts.push("The sticky ends are compatible, so the insert can also ligate in the opposite orientation and cut sites may be lost; use two different, incompatible enzymes for directional cloning.");
    const piece = ins.s.slice(ins.from, ins.to);
    const product = backbone + piece;
    const features = [{ name: "Backbone", type: "backbone", strand: 1, start: 0, end: backbone.length },
      { name: "Insert", type: "insert", strand: 1, start: backbone.length, end: product.length }];
    const junctions = [
      { pos: backbone.length, length: 0, label: "Backbone / Insert (" + L.enz.name + ")", overlap: "", tm: null, gc: null },
      { pos: 0, length: 0, label: "Insert / Backbone (" + R.enz.name + ")", overlap: "", tm: null, gc: null },
    ];
    return { ok: true, mode: "restriction", seq: product, length: product.length, features, junctions, alerts, reversed,
      backbone, insertBounds: { start: backbone.length, end: product.length }, stuffer, insertPiece: piece.length,
      vectorSeq: vector, leftCut: L.c, rightCut: R.c, leftEnzyme: L.enz.name, rightEnzyme: R.enz.name };
  }

  // ---- diagnostics ----
  /** The "empty" control matching an assembly: the parent vector (restriction) or the re-closed backbone. */
  function emptyVector(res) { return res.mode === "restriction" ? res.vectorSeq : res.backbone; }

  /** Single or double digest of product and empty vector, as band sizes. */
  function diagnosticDigest(res, enzymes) {
    const pos = digest(res.seq, true, enzymes), emp = digest(emptyVector(res), true, enzymes);
    return { enzymes, positive: pos.sizes, empty: emp.sizes, positiveCuts: pos.cuts, emptyCuts: emp.cuts };
  }
  /** Pick the single enzyme whose pattern differs most between empty and positive, cutting 1-4 times. */
  function suggestEnzyme(res) {
    let best = null;
    for (const name of Object.keys(ENZYMES)) {
      const p = digest(res.seq, true, [name]), e = digest(emptyVector(res), true, [name]);
      if (!p.cuts.length || p.cuts.length > 4 || p.cuts.length === e.cuts.length && p.sizes.join() === e.sizes.join()) continue;
      const smallest = Math.min(...p.sizes);
      const score = Math.abs(p.cuts.length - e.cuts.length) * 10 + (smallest >= 150 ? 5 : 0) + (p.cuts.length >= 2 ? 3 : 0) - p.cuts.length;
      if (!best || score > best.score) best = { name, score };
    }
    return best ? best.name : null;
  }
  /** Colony PCR across the cloning site: F primer fOff bp upstream, R primer rOff bp downstream. */
  function colonyPCR(res, fOff, rOff) {
    const f = Math.max(0, fOff | 0), r = Math.max(0, rOff | 0);
    const b = res.insertBounds;
    const positive = f + (b.end - b.start) + r;
    // Seamless: re-closed backbone leaves just the two primer arms; restriction: the original stuffer stays.
    const empty = res.mode === "restriction" ? f + res.stuffer + r : f + r;
    return { positive, empty };
  }

  function fasta(name, seq, width) {
    const w = width || 70;
    const lines = [];
    for (let i = 0; i < seq.length; i += w) lines.push(seq.slice(i, i + w));
    return ">" + name + " " + seq.length + " bp circular\n" + lines.join("\n") + "\n";
  }

  /** Alerts every result shares: orientation, frame, ORF. `orfStart` is 1-based or empty. */
  function checkProduct(res, orfStart1) {
    if (!res.ok || !res.insertBounds) return { alerts: [], orf: null };
    const b = res.insertBounds;
    const given = Number.isInteger(orfStart1) && orfStart1 > 0 ? orfStart1 - 1 : -1;
    const orf = orfCheck(res.seq, b.start, b.end, given);
    return { orf, alerts: frameAlerts(orf, "the insert") };
  }


  // ---- demo constructs ----
  // Deterministic filler so the demo vectors are reproducible. It is synthetic sequence, not a real plasmid.
  function filler(n, seed) {
    let x = seed, out = "";
    for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; out += "ACGT"[(x >> 16) & 3]; }
    return out;
  }
  // A truncated EGFP-like coding stretch (78 codons, ending in a stop) used as the demo insert.
  const DEMO_ORF = "ATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAACGGCCACAAGTTCAGCGTGTCCGGCGAGGGCGAGGGCGATGCCACCTACGGCAAGCTGACCCTGAAGTTCATCTGCACCACCGGCAAGCTGCCCGTGCCCTGGCCCACCCTCGTGACCACCCTGACCTACGGCGTGCAGTGCTTCAGCCGCTACCCCGACCACATGAAGCAGCACGACTTCTTCAAGTAA";
  // Kozak + ATG + 6xHis + GlySer linker: an N-terminal tag the insert is fused to in frame.
  const DEMO_TAG = "GCCACCATGCATCACCATCACCATCACGGCAGCGGC";
  /** A ready-made "vector + EGFP fusion" for either mode. All sequences are synthetic. */
  function demo(mode) {
    if (mode === "restriction") {
      const mcs = "GAATTC" + "GCGGCCGC" + "GGATCC";
      return { mode, name: "pDemo-His-EGFP", vector: filler(260, 11) + DEMO_TAG + mcs + filler(420, 29),
        insert: "CGATA" + "GAATTC" + DEMO_ORF + "GGATCC" + "TAGCA", e1: "EcoRI", e2: "BamHI", fragments: [] };
    }
    const vec = filler(420, 29) + filler(260, 11) + DEMO_TAG;      // linearised just after the tag
    const left = vec.slice(-25), right = vec.slice(0, 25);
    return { mode: "seamless", name: "pDemo-His-EGFP", vector: vec, insert: "", e1: "EcoRI", e2: "BamHI",
      fragments: [left + DEMO_ORF + right] };
  }

  XK.cloning = { MIN_OVERLAP, MAX_OVERLAP, WARN_OVERLAP, WARN_TM, ENZYMES, ENZYME_NAMES: ENZYME_TABLE.map((e) => e[0]), rc, gc, tm,
    endOf, compatible, findSites, cutPositions, digest, translate, orfCheck, frameAlerts, overlapLen,
    assembleSeamless, assembleRestriction, diagnosticDigest, suggestEnzyme, colonyPCR, emptyVector, fasta, checkProduct, demo, DEMO_ORF, DEMO_TAG };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.cloning;
})(typeof globalThis !== "undefined" ? globalThis : this);
