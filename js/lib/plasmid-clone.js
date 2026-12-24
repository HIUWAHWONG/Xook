/*
 * Xook - plasmid editor cloning logic: ligation, Golden Gate, homology (Gibson-style) assembly,
 * site-directed mutagenesis primers, primer-site scanning and Sanger read alignment.
 *
 * All of it works on exact sequence and theoretical cut sites. It does not model methylation, star
 * activity, enzyme efficiency, secondary structure or kit chemistry, so a real construct still needs to
 * be confirmed by digest and sequencing. Pure functions only; the editor in js/tools/plasmid-editor.js
 * supplies the screen. Depends on XK.plasmidEdit (and XK.nucleic for melting temperatures).
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const P = () => XK.plasmidEdit;

  const tm = (s) => { try { return XK.nucleic.tmNearestNeighbor(s).tm; } catch (e) { return null; } };

  // ---- ligation ----
  function endLabel(e) { return e.kind === "blunt" ? "blunt" : e.kind + " overhang " + e.seq; }
  /**
   * Join duplex fragments in the order given. Each junction is checked for compatible sticky ends.
   * `close` (default true) also joins the last fragment to the first and returns a circular construct.
   */
  function ligate(frags, close, name) {
    const E = P();
    if (!frags.length) return { ok: false, error: "No fragments to ligate.", junctions: [] };
    const circ = close !== false;
    const junctions = [];
    let seq = "";
    const feats = [];
    const errors = [];
    const n = frags.length;
    for (let i = 0; i < n; i++) {
      const f = frags[i];
      const prev = i > 0 ? frags[i - 1] : circ ? frags[n - 1] : null;
      if (prev && (i > 0 || circ)) {
        const R = E.endOf(prev, "R"), L = E.endOf(f, "L");
        const ok = E.endsCompatible(R, L);
        junctions.push({ pos: seq.length, compatible: ok, left: prev.rightEnz || "end", right: f.leftEnz || "end", rightEnd: R, leftEnd: L,
          blunt: ok && R.kind === "blunt" });
        if (!ok) errors.push((prev.rightEnz || "end") + " end (" + endLabel(R) + ") does not match " + (f.leftEnz || "end") + " end (" + endLabel(L) + ").");
      }
      for (const ft of f.features || []) feats.push(Object.assign({}, ft, { start: ft.start + seq.length, end: ft.end + seq.length, q: Object.assign({}, ft.q) }));
      seq += E.topText(f);
    }
    const warnings = [];
    if (junctions.some((j) => j.blunt)) warnings.push("A blunt junction ligates in either orientation and in any order, so the product may not be the one shown.");
    return { ok: errors.length === 0, errors, warnings, junctions,
      construct: { name: name || "ligation_product", seq, circular: circ, features: feats, meta: { header: [] } } };
  }
  /** Try the insert both ways round between the backbone's two ends. */
  function ligationOptions(backbone, insert, name) {
    const E = P();
    const fwd = ligate([backbone, insert], true, name);
    const rev = ligate([backbone, E.rcFragment(insert)], true, name);
    const selfClose = ligate([backbone], true);
    return { forward: fwd, reverse: rev, backboneReCloses: selfClose.ok };
  }

  // ---- Golden Gate ----
  /** Fragments of a construct after a Type IIS digest, keeping only those that no longer carry a site. */
  function goldenParts(c, enzyme) {
    const E = P();
    const frags = E.digest(c, [enzyme]);
    const site = E.ENZYMES[enzyme].site, rsite = E.rc(site);
    const kept = frags.filter((f) => !f.S.includes(site) && !f.S.includes(rsite));
    return { all: frags, kept, sites: E.cuts(c.seq, !!c.circular, enzyme).length };
  }
  /**
   * Assemble parts with one Type IIS enzyme: every part is cut, fragments that still carry a site are
   * discarded (they are the stuffer or the plasmid backbone with its sites), and the rest are ordered
   * by their overhangs into one circle. Reports duplicate and palindromic overhangs.
   */
  function goldenGate(parts, enzyme, name) {
    const E = P();
    if (!E.GOLDEN_GATE.includes(enzyme)) return { ok: false, errors: ["Choose " + E.GOLDEN_GATE.join(", ") + "."], notes: [] };
    const notes = [], errors = [];
    const nodes = [];
    parts.forEach((c, pi) => {
      const g = goldenParts(c, enzyme);
      if (!g.sites) { errors.push(c.name + " has no " + enzyme + " site, so it contributes nothing."); return; }
      if (!g.kept.length) { errors.push(c.name + ": every fragment still carries a " + enzyme + " site (internal sites), so it cannot be used."); return; }
      if (g.kept.length > 1) notes.push(c.name + " gives " + g.kept.length + " usable fragments; all of them are tried.");
      g.kept.forEach((f, k) => nodes.push({ f, label: c.name + (g.kept.length > 1 ? " #" + (k + 1) : ""), part: pi }));
    });
    if (nodes.length < 1 || errors.length && nodes.length < 2) return { ok: false, errors: errors.length ? errors : ["No usable fragments."], notes };
    // Overhang checks across the pool of fragment ends.
    const ends = [];
    nodes.forEach((nd) => { ends.push(E.endOf(nd.f, "L").seq); ends.push(E.endOf(nd.f, "R").seq); });
    const nonblunt = ends.filter(Boolean);
    nodes.forEach((nd) => { [E.endOf(nd.f, "L"), E.endOf(nd.f, "R")].forEach((e) => { if (e.seq && E.rc(e.seq) === e.seq) notes.push("Overhang " + e.seq + " on " + nd.label + " is palindromic, so it can pair with itself."); }); });
    // A real overhang pair appears twice (once on each side of a junction); a third copy is a clash.
    const counts = {};
    nonblunt.forEach((o) => { counts[o] = (counts[o] || 0) + 1; });
    Object.entries(counts).forEach(([o, k]) => { if (k > 2) notes.push("Overhang " + o + " appears on " + k + " ends, so parts can join in the wrong order."); });
    // Find circular orderings that use every fragment once.
    const N = nodes.length;
    const solutions = [];
    const used = new Array(N).fill(false);
    const order = [];
    function dfs(cur) {
      if (solutions.length > 1) return;
      if (order.length === N) {
        if (E.endsCompatible(E.endOf(order[order.length - 1].f, "R"), E.endOf(order[0].f, "L"))) solutions.push(order.slice());
        return;
      }
      for (let i = 0; i < N; i++) {
        if (used[i]) continue;
        for (const rev of [false, true]) {
          const f = rev ? E.rcFragment(nodes[i].f) : nodes[i].f;
          if (!E.endsCompatible(E.endOf(cur.f, "R"), E.endOf(f, "L"))) continue;
          used[i] = true; order.push({ f, label: nodes[i].label, rev, i });
          dfs(order[order.length - 1]);
          order.pop(); used[i] = false;
        }
      }
    }
    // The first fragment is fixed in its given orientation to avoid listing the same circle twice.
    used[0] = true; order.push({ f: nodes[0].f, label: nodes[0].label, rev: false, i: 0 });
    if (N === 1) { if (E.endsCompatible(E.endOf(nodes[0].f, "R"), E.endOf(nodes[0].f, "L"))) solutions.push(order.slice()); }
    else dfs(order[0]);
    if (!solutions.length) {
      errors.push("The overhangs do not close into one circle with these parts. Check that each part's right overhang matches the next part's left overhang.");
      return { ok: false, errors, notes, nodes: nodes.map((nd) => ({ label: nd.label, left: E.endOf(nd.f, "L").seq, right: E.endOf(nd.f, "R").seq })) };
    }
    if (solutions.length > 1) notes.push("More than one ordering is possible with these overhangs; the first is shown. Use distinct overhangs to make the order unique.");
    const sol = solutions[0];
    const res = ligate(sol.map((s) => s.f), true, name || "golden_gate_product");
    return { ok: res.ok && errors.length === 0, errors: errors.concat(res.errors), notes: notes.concat(res.warnings), order: sol.map((s) => ({ label: s.label, reversed: s.rev,
      left: E.endOf(s.f, "L").seq, right: E.endOf(s.f, "R").seq })), construct: res.construct, enzyme,
      overhangScreen: overhangScreen(sol.map((x) => E.endOf(x.f, "L").seq)) };
  }

  // ---- Golden Gate overhang screen (data-free heuristic) ----
  /**
   * Screen a set of 4-nt overhangs without any measured ligation data. It reports palindromes (self-pairing),
   * duplicates, an overhang that equals the reverse complement of another (the two would anneal to each other),
   * and near-matches: two sticky ends that agree at 3 of 4 positions, which T4 DNA ligase can join by mismatch.
   * The near-match list is a HEURISTIC count of Hamming distance, not a ligation frequency; measured data
   * (for example Potapov et al., 2018) rank mismatches by base and position, which this screen does not.
   */
  function overhangScreen(list) {
    const E = P();
    const o = (list || []).map((x) => String(x || "").toUpperCase()).filter((x) => /^[ACGT]{4}$/.test(x));
    const palindromes = [], duplicates = [], collisions = [], nearMatches = [];
    o.forEach((x) => { if (E.rc(x) === x) palindromes.push(x); });
    const seen = {};
    o.forEach((x) => { seen[x] = (seen[x] || 0) + 1; });
    Object.keys(seen).forEach((x) => { if (seen[x] > 1) duplicates.push(x); });
    const uniq = Object.keys(seen);
    const ham = (a, b) => { let d = 0; for (let i = 0; i < 4; i++) if (a[i] !== b[i]) d++; return d; };
    for (let i = 0; i < uniq.length; i++) for (let j = i + 1; j < uniq.length; j++) {
      const a = uniq[i], b = uniq[j];
      if (E.rc(a) === b) { collisions.push([a, b]); continue; }
      // Each set member pairs with its own reverse complement; a wrong partner is any other member or its complement.
      if (ham(a, b) === 1 || ham(a, E.rc(b)) === 1) nearMatches.push([a, b]);
    }
    const homopolymers = uniq.filter((x) => /^(.)\1{3}$/.test(x));
    return { overhangs: o, palindromes, duplicates, collisions, nearMatches, homopolymers,
      clean: !(palindromes.length || duplicates.length || collisions.length || nearMatches.length || homopolymers.length),
      heuristic: true };
  }
  /**
   * Suggest `n` non-palindromic overhangs greedily so that no pair (or reverse complement) is closer than
   * `minDist` mismatches. Heuristic: it maximises Hamming distance, it does not use measured fidelity data.
   * `avoid` lists overhangs already in use.
   */
  function suggestOverhangs(n, avoid, minDist) {
    const E = P(), md = minDist || 2;
    const chosen = (avoid || []).map((x) => String(x).toUpperCase()).filter((x) => /^[ACGT]{4}$/.test(x));
    const ham = (a, b) => { let d = 0; for (let i = 0; i < 4; i++) if (a[i] !== b[i]) d++; return d; };
    const all = [];
    "ACGT".split("").forEach((a) => "ACGT".split("").forEach((b) => "ACGT".split("").forEach((c) => "ACGT".split("").forEach((d) => all.push(a + b + c + d)))));
    const ok = (x) => E.rc(x) !== x && !/^(.)\1{3}$/.test(x) && /[GC]/.test(x) && /[AT]/.test(x);
    const out = [];
    for (const x of all) {
      if (out.length >= n) break;
      if (!ok(x)) continue;
      const set = chosen.concat(out);
      if (set.some((y) => y === x || E.rc(y) === x || ham(x, y) < md || ham(x, E.rc(y)) < md)) continue;
      out.push(x);
    }
    return { overhangs: out, short: out.length < n, heuristic: true };
  }

  // ---- homology (Gibson-style) assembly ----
  /**
   * Design overlap primers that carry the backbone's two ends onto an insert, and build the product.
   * `backbone` and `insert` are {seq, features}. The backbone is the linearised vector as one top
   * strand; the insert goes between its end and its start. Overlap length is clamped to 18-25 bp.
   */
  function gibson(backbone, insert, opts) {
    const o = Object.assign({ overlap: 20, targetTm: 58, name: "gibson_product" }, opts || {});
    const warns = [];
    let ov = Math.round(o.overlap);
    if (ov < 18 || ov > 25) { warns.push("Overlap length " + ov + " bp is outside 18-25 bp; it was set to " + Math.max(18, Math.min(25, ov)) + " bp."); ov = Math.max(18, Math.min(25, ov)); }
    const E = P(), B = backbone.seq, I = insert.seq;
    if (B.length < 2 * ov) return { ok: false, error: "The backbone is too short for " + ov + " bp overlaps." };
    if (I.length < 30) return { ok: false, error: "The insert is too short to design primers on." };
    const grow = (get) => { let k = 18, s = get(k); while (k < 32 && (tm(s) || 0) < o.targetTm) { k++; s = get(k); } return s; };
    const fAnneal = grow((k) => I.slice(0, k));
    const rAnneal = grow((k) => E.rc(I.slice(I.length - k)));
    const fTail = B.slice(B.length - ov), rTail = E.rc(B.slice(0, ov));
    const primers = [
      { name: "Insert_F", seq: fTail + fAnneal, tail: fTail.length, anneal: fAnneal.length, annealTm: tm(fAnneal), overlapTm: tm(fTail) },
      { name: "Insert_R", seq: rTail + rAnneal, tail: rTail.length, anneal: rAnneal.length, annealTm: tm(rAnneal), overlapTm: tm(rTail) },
    ];
    primers.forEach((p) => { if (p.annealTm !== null && Math.abs(p.annealTm - primers[0].annealTm) > 5) warns.push("The two annealing Tm values differ by more than 5 \u00b0C."); });
    const feats = (backbone.features || []).map((f) => Object.assign({}, f, { q: Object.assign({}, f.q) }));
    for (const f of insert.features || []) feats.push(Object.assign({}, f, { start: f.start + B.length, end: f.end + B.length, q: Object.assign({}, f.q) }));
    const product = { name: o.name, seq: B + I, circular: true, features: feats, meta: { header: [] } };
    return { ok: true, overlap: ov, primers, product, productSize: product.seq.length, ampliconSize: ov + I.length + ov, warnings: Array.from(new Set(warns)) };
  }

  // ---- site-directed mutagenesis ----
  const SYN = { A: ["GCG", "GCC", "GCT", "GCA"], R: ["CGT", "CGC", "CGG", "CGA", "AGA", "AGG"], N: ["AAC", "AAT"], D: ["GAT", "GAC"], C: ["TGC", "TGT"], Q: ["CAG", "CAA"],
    E: ["GAA", "GAG"], G: ["GGC", "GGT", "GGG", "GGA"], H: ["CAC", "CAT"], I: ["ATT", "ATC", "ATA"], L: ["CTG", "TTA", "TTG", "CTT", "CTC", "CTA"], K: ["AAA", "AAG"],
    M: ["ATG"], F: ["TTT", "TTC"], P: ["CCG", "CCA", "CCT", "CCC"], S: ["AGC", "TCT", "TCC", "TCG", "TCA", "AGT"], T: ["ACC", "ACG", "ACT", "ACA"], W: ["TGG"],
    Y: ["TAT", "TAC"], V: ["GTG", "GTT", "GTC", "GTA"], "*": ["TAA", "TGA", "TAG"] };
  /**
   * Change one codon of a CDS feature to another amino acid and design the primers.
   * style "overlap": a complementary pair (QuikChange-style); "back-to-back": non-overlapping primers.
   */
  function mutagenesis(c, featureIndex, codonNo, targetAA, style) {
    const E = P();
    const f = c.features[featureIndex];
    if (!f) return { ok: false, error: "Choose a feature." };
    const pos = E.featurePositions(c, f);
    const ncod = Math.floor(pos.length / 3);
    const warnings = [];
    if (pos.length % 3) warnings.push("The feature length is not a multiple of 3, so its last bases do not form a codon.");
    if (!(codonNo >= 1 && codonNo <= ncod)) return { ok: false, error: "Codon " + codonNo + " is outside the feature (1-" + ncod + ")." };
    const at = (codonNo - 1) * 3;
    const idx = [pos[at], pos[at + 1], pos[at + 2]];
    const cur = idx.map((i) => (f.strand === -1 ? P().rc(c.seq[i]) : c.seq[i])).join("");
    const curAA = E.codon(cur);
    const target = String(targetAA || "").toUpperCase();
    const options = SYN[target];
    if (!options) return { ok: false, error: "Choose an amino acid (one-letter code) or * for a stop." };
    if (curAA === target) return { ok: false, error: "Codon " + codonNo + " already encodes " + target + "." };
    const dist = (a, b) => [0, 1, 2].filter((k) => a[k] !== b[k]).length;
    let best = options[0];
    for (const cd of options) if (dist(cd, cur) < dist(best, cur)) best = cd;
    const changed = [0, 1, 2].filter((k) => best[k] !== cur[k]);
    let mseq = c.seq.split("");
    for (const k of changed) mseq[idx[k]] = f.strand === -1 ? E.rc(best[k]) : best[k];
    mseq = mseq.join("");
    const mut = Object.assign(E.clone(c), { seq: mseq, name: c.name + "_" + curAA + codonNo + target });
    const n = c.seq.length;
    // The three codon bases are contiguous on the top strand for a feature that does not wrap.
    const lo = Math.min(...idx), hi = Math.max(...idx) + 1;
    if (hi - lo !== 3) warnings.push("This codon spans the origin or an intron; primers are shown for the top-strand span.");
    const around = (a, b) => E.circSlice(mseq, a, b - a);
    const st = style === "back-to-back" ? "back-to-back" : "overlap";
    let fwd, rev;
    if (st === "overlap") {
      let fl = 12, f1;
      const make = (k) => around(lo - k, hi + k);
      f1 = make(fl);
      while (fl < 22 && (tm(f1) || 0) < 68) { fl++; f1 = make(fl); }
      fwd = f1; rev = E.rc(f1);
    } else {
      let k = 18;
      const mk = () => around(lo, hi + k);
      let a = mk();
      while (k < 30 && (tm(a.slice(3)) || 0) < 60) { k++; a = mk(); }
      let j = 18;
      let b = E.rc(around(lo - j, lo));
      while (j < 30 && (tm(b) || 0) < 60) { j++; b = E.rc(around(lo - j, lo)); }
      fwd = a; rev = b;
    }
    if (n < 80) warnings.push("The construct is very short for mutagenesis primers.");
    const primers = [{ name: "Mut_F", seq: fwd, tm: tm(fwd) }, { name: "Mut_R", seq: rev, tm: tm(rev) }];
    return { ok: true, style: st, from: curAA, to: target, codon: codonNo, oldCodon: cur, newCodon: best, changed: changed.length,
      label: curAA + codonNo + target, primers, construct: mut, warnings,
      note: "Tm is calculated as if the primer matched perfectly; the mismatched codon lowers the real Tm." };
  }

  // ---- primers ----
  /** Where a primer can bind: the longest exact 3' end match (at least 12 nt) on either strand; the 5' rest is a tail. */
  function primerSites(c, primer) {
    const E = P();
    const p = E.clean(primer), L = p.length, n = c.seq.length;
    const out = [];
    if (L < 12) return out;
    const ext = c.circular ? c.seq + c.seq.slice(0, L) : c.seq;
    // Forward-reading primer: its 3' end is the right end of a match on the top strand.
    const tryOne = (q, strand) => {
      for (let k = Math.min(L, 40); k >= 12; k--) {
        const tail3 = q.slice(L - k);
        let i = ext.indexOf(tail3);
        const hits = [];
        while (i !== -1 && i < n) { hits.push(i); i = ext.indexOf(tail3, i + 1); }
        if (hits.length) return hits.map((h) => ({ start: h, end: h + k, matched: k, tail: L - k, strand }));
      }
      return [];
    };
    for (const h of tryOne(p, 1)) {
      // Extend the match to the left as far as it keeps matching, to measure the tail.
      let k = h.matched;
      while (k < L && ext[h.start - (k - h.matched) - 1] === p[L - k - 1] && h.start - (k - h.matched) - 1 >= 0) k++;
      out.push({ strand: 1, start: h.start - (k - h.matched), end: h.end, matched: k, tail: L - k, primer: p });
    }
    // Reverse primer: its reverse complement reads along the top strand with the 3' end at the left.
    const r = E.rc(p);
    for (let k = Math.min(L, 40); k >= 12; k--) {
      const head = r.slice(0, k);
      let i = ext.indexOf(head);
      const hits = [];
      while (i !== -1 && i < n) { hits.push(i); i = ext.indexOf(head, i + 1); }
      if (hits.length) {
        for (const h of hits) {
          let kk = k;
          while (kk < L && ext[h + kk] === r[kk]) kk++;
          out.push({ strand: -1, start: h, end: h + kk, matched: kk, tail: L - kk, primer: p });
        }
        break;
      }
    }
    return out;
  }
  /** Forward and reverse primers for the span [start, end), with optional 5' tails. Tm aims at `target` (default 60). */
  function designPrimers(c, start, end, opts) {
    const E = P(), o = Object.assign({ target: 60, fTail: "", rTail: "" }, opts || {});
    const s = c.seq, n = s.length;
    if (end - start < 40) return { ok: false, error: "Select at least 40 bp to place a primer at each end." };
    const grow = (get) => { let k = 18, q = get(k); while (k < 32 && (tm(q) || 0) < o.target) { k++; q = get(k); } return q; };
    const fa = grow((k) => s.slice(start, start + k)), ra = grow((k) => E.rc(s.slice(end - k, end)));
    const ft = E.clean(o.fTail), rt = E.clean(o.rTail);
    const primers = [{ name: "F", seq: ft + fa, tail: ft.length, anneal: fa.length, annealTm: tm(fa), gc: E.gcPct(fa) },
      { name: "R", seq: rt + ra, tail: rt.length, anneal: ra.length, annealTm: tm(ra), gc: E.gcPct(ra) }];
    return { ok: true, primers, product: end - start + ft.length + rt.length, start, end, n };
  }

  // ---- Sanger read alignment ----
  /**
   * Align a base-called read to a reference (either strand, circular allowed) with a seeded local alignment.
   * Returns identity, mismatches and indels in reference coordinates plus per-column operations.
   */
  function alignRead(refSeq, circular, readSeq) {
    const E = P();
    const ref = refSeq, n = ref.length;
    const read = E.clean(readSeq);
    const m = read.length;
    if (m < 20 || n < 20) return { ok: false, error: "The read or the reference is too short to align." };
    const ext = circular ? ref + ref.slice(0, Math.min(n, m + 100)) : ref;
    const K = 10;
    const idx = new Map();
    for (let i = 0; i + K <= ext.length; i++) { const k = ext.substr(i, K); let a = idx.get(k); if (!a) idx.set(k, (a = [])); if (a.length < 50) a.push(i); }
    let best = null;
    for (const strand of [1, -1]) {
      const q = strand === 1 ? read : E.rc(read);
      const votes = new Map();
      for (let j = 0; j + K <= m; j++) { const a = idx.get(q.substr(j, K)); if (a) for (const p of a) { const d = Math.round((p - j) / 8); votes.set(d, (votes.get(d) || 0) + 1); } }
      let bd = null, bv = 0;
      for (const [d, v] of votes) if (v > bv) { bv = v; bd = d; }
      if (bd !== null && (!best || bv > best.votes)) best = { strand, votes: bv, diag: bd * 8, q };
    }
    if (!best || best.votes < 4) return { ok: false, error: "The read does not match this sequence (no shared 10-mer run). Check that it is the right plasmid." };
    const q = best.q;
    const w0 = Math.max(0, best.diag - 60), w1 = Math.min(ext.length, best.diag + m + 60);
    const W = ext.slice(w0, w1), wl = W.length;
    const MATCH = 2, MIS = -3, GAP = -4;
    const H = new Int16Array((m + 1) * (wl + 1));
    const T = new Uint8Array((m + 1) * (wl + 1));   // 0 stop, 1 diag, 2 up (read base unmatched), 3 left (ref base unmatched)
    let bi = 0, bj = 0, bs = 0;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= wl; j++) {
        const d = H[(i - 1) * (wl + 1) + j - 1] + (q[i - 1] === W[j - 1] ? MATCH : MIS);
        const u = H[(i - 1) * (wl + 1) + j] + GAP, l = H[i * (wl + 1) + j - 1] + GAP;
        let v = 0, t = 0;
        if (d > v) { v = d; t = 1; } if (u > v) { v = u; t = 2; } if (l > v) { v = l; t = 3; }
        H[i * (wl + 1) + j] = v; T[i * (wl + 1) + j] = t;
        if (v > bs) { bs = v; bi = i; bj = j; }
      }
    }
    const ops = [];
    let i = bi, j = bj;
    while (i > 0 && j > 0 && T[i * (wl + 1) + j] !== 0) {
      const t = T[i * (wl + 1) + j];
      if (t === 1) { ops.push({ type: q[i - 1] === W[j - 1] ? "M" : "X", q: i - 1, r: w0 + j - 1, base: q[i - 1], refBase: W[j - 1] }); i--; j--; }
      else if (t === 2) { ops.push({ type: "I", q: i - 1, r: w0 + j, base: q[i - 1], refBase: "-" }); i--; }
      else { ops.push({ type: "D", q: i, r: w0 + j - 1, base: "-", refBase: W[j - 1] }); j--; }
    }
    ops.reverse();
    if (!ops.length) return { ok: false, error: "No alignment found." };
    const toRef = (r) => (circular ? ((r % n) + n) % n : r);
    const toRead = (qi) => (best.strand === 1 ? qi : m - 1 - qi);
    const cols = ops.map((o) => ({ type: o.type, readIdx: o.type === "D" ? null : toRead(o.q), pos: toRef(o.r), base: o.base, refBase: o.refBase }));
    const matches = cols.filter((c) => c.type === "M").length;
    const mism = cols.filter((c) => c.type === "X"), ins = cols.filter((c) => c.type === "I"), dels = cols.filter((c) => c.type === "D");
    const refStart = toRef(ops[0].r), refEnd = toRef(ops[ops.length - 1].r) + 1;
    return { ok: true, strand: best.strand, columns: cols, matches, mismatches: mism, insertions: ins, deletions: dels, refStart, refEnd,
      alignedBases: cols.length, identity: matches / cols.length, readLength: m, trimmedLeft: ops[0].q, trimmedRight: m - 1 - ops[ops.length - 1].q,
      score: bs };
  }
  /** The read bases and trace window around a reference position, in the orientation of the reference. */
  function traceAt(trace, aln, refPos, flank) {
    const col = aln.columns.findIndex((c) => c.pos === refPos && c.readIdx !== null);
    if (col < 0) return null;
    const lo = Math.max(0, col - (flank || 8)), hi = Math.min(aln.columns.length - 1, col + (flank || 8));
    const cols = aln.columns.slice(lo, hi + 1).filter((c) => c.readIdx !== null);
    if (!cols.length) return null;
    const idxs = cols.map((c) => c.readIdx);
    const a = Math.min(...idxs), b = Math.max(...idxs);
    const x0 = (trace.locs[a] || 0) - 8, x1 = (trace.locs[b] || 0) + 8;
    return { cols, a, b, x0: Math.max(0, x0), x1, reversed: aln.strand === -1, focus: cols.find((c) => c.pos === refPos) };
  }

  /** A small Golden Gate teaching set: a destination vector and two parts for BsaI (illustrative synthetic sequence). */
  function demoGoldenGate() {
    const E = P();
    const avoid = ["GGTCTC", "GAGACC", "GAATTC", "GGATCC", "CGTCTC", "GAAGAC"];
    const sp = (n, seed) => E.spacer(n, seed, avoid);
    const A = "AATG", B = "GCTT", D = "CGCT", bb = sp(260, 71);
    const dest = { name: "GG-destination-demo", seq: bb.slice(0, 130) + A + "T" + "GAGACC" + sp(50, 72) + "GGTCTC" + "A" + D + bb.slice(130), circular: true, features: [], meta: { header: ["DEFINITION  Synthetic BsaI destination vector with a stuffer, for the Golden Gate demo.", "ACCESSION   ."] } };
    const part = (name, oL, body, oR) => ({ name, seq: "TT" + "GGTCTC" + "A" + oL + body + oR + "T" + "GAGACC" + "TT", circular: false, features: [], meta: { header: ["DEFINITION  Synthetic BsaI part with " + oL + " and " + oR + " overhangs.", "ACCESSION   ."] } });
    return [dest, part("GG-part-A-demo", A, sp(90, 73), B), part("GG-part-B-demo", B, sp(70, 74), D)];
  }

  XK.plasmidClone = { demoGoldenGate, endLabel, ligate, ligationOptions, goldenParts, goldenGate, overhangScreen, suggestOverhangs, gibson, SYN, mutagenesis, primerSites, designPrimers, alignRead, traceAt };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.plasmidClone;
})(typeof globalThis !== "undefined" ? globalThis : this);
