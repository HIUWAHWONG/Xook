/* Sanger CRISPR editing analysis: a simplified trace decomposition.
 *
 * Idea (Brinkman et al. 2014; Conant et al. 2022): a Cas9 cut is repaired into a mixture of
 * alleles that agree upstream of the cut and are shifted copies of the wild-type sequence downstream.
 * The edited Sanger trace is therefore, downstream of the cut, a weighted sum of the control trace
 * shifted by -10 ... +10 bases. Fitting those weights with non-negative least squares gives the indel
 * spectrum.
 *
 * What this is NOT: it is not a published, validated pipeline. It reads peak heights at the base-call positions only, has no
 * peak-shape model, no per-channel mobility correction, no insertion sequence model and no significance
 * test. The fit window starts ten bases after the cut so that the (unknown) inserted bases never enter
 * the fit - which also means insertion sequences are invisible and only their length is estimated.
 * Treat the numbers as a screening estimate and confirm anything that matters by amplicon NGG/NGS.
 *
 * Pure maths: no DOM, so the tests can run it in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const BASES = ["A", "C", "G", "T"];
  const MAX_INDEL = 10;       // shifts of -10 ... +10 bases are fitted
  const WINDOW_START = 10;    // first fitted position, in bases after the cut (>= MAX_INDEL)
  const WINDOW_MAX = 50;      // longest fitted window, in bases
  const WINDOW_MIN = 15;      // shortest window worth fitting

  const COMP = { A: "T", T: "A", C: "G", G: "C" };
  const rc = (s) => { let r = ""; for (let i = s.length - 1; i >= 0; i--) r += COMP[s[i]] || "N"; return r; };
  const median = (a) => {
    if (!a.length) return 0;
    const s = a.slice().sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  /** Keep ACGT only (a pasted guide may carry spaces, a PAM, or lower case). Returns "" when unusable. */
  function cleanGuide(text) {
    return String(text || "").toUpperCase().replace(/U/g, "T").replace(/[^ACGT]/g, "");
  }

  // ---------- locating the guide in a read ----------

  function mismatches(a, b, limit) {
    let n = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++n > limit) return n;
    return n;
  }

  /**
   * Find a 20 nt guide in a base-call string, on either strand, allowing up to two mismatches (a read can
   * carry a miscalled base). Returns {strand, start, cut, mismatches, pamOk, hits} or null. `cut` is the
   * index of the first base AFTER the Cas9 cut, i.e. the cut falls between cut-1 and cut: three bases
   * from the PAM within the protospacer.
   */
  function locateGuide(bases, guide) {
    const g = cleanGuide(guide);
    const seq = String(bases || "").toUpperCase();
    if (g.length !== 20 || seq.length < 24) return null;
    const hits = [];
    const rcg = rc(g);
    for (let i = 0; i + 20 <= seq.length; i++) {
      const f = mismatches(g, seq.substr(i, 20), 2);
      if (f <= 2) {
        const pam = seq.substr(i + 20, 3);
        hits.push({ strand: "+", start: i, cut: i + 17, mismatches: f, pamOk: /^.GG$/.test(pam), pam });
      }
      const r = mismatches(rcg, seq.substr(i, 20), 2);
      if (r <= 2) {
        const pam = seq.substr(i - 3, 3);
        // On the reverse strand the PAM sits 5' of the protospacer in the read, as CCN.
        hits.push({ strand: "-", start: i, cut: i + 3, mismatches: r, pamOk: i >= 3 && /^CC.$/.test(pam), pam: rc(pam) });
      }
    }
    if (!hits.length) return null;
    hits.sort((a, b) => a.mismatches - b.mismatches || (b.pamOk - a.pamOk) || a.start - b.start);
    return Object.assign({}, hits[0], { hits: hits.length });
  }

  // ---------- trace -> composition ----------

  /** Peak height of one channel at a call position (the tallest of three neighbouring samples). */
  function height(trace, base, at) {
    const t = trace.traces[base];
    if (!t) return 0;
    let m = 0;
    for (let x = at - 1; x <= at + 1; x++) if (t[x] > m) m = t[x];
    return m;
  }

  /**
   * Per call position: the four channel heights with the noise floor taken off, and the same as
   * fractions that sum to one. The floor is the median of each position's smallest channel, which is the
   * level nothing real sits at.
   */
  function composition(trace) {
    const n = trace.locs.length;
    const raw = [], mins = [];
    for (let i = 0; i < n; i++) {
      const row = BASES.map((b) => height(trace, b, trace.locs[i]));
      raw.push(row);
      mins.push(Math.min.apply(null, row));
    }
    const floor = median(mins);
    const frac = [], signal = [];
    for (let i = 0; i < n; i++) {
      const row = raw[i].map((v) => Math.max(0, v - floor));
      const s = row[0] + row[1] + row[2] + row[3];
      signal.push(s);
      frac.push(s > 0 ? row.map((v) => v / s) : [0.25, 0.25, 0.25, 0.25]);
    }
    return { frac, signal, floor, n };
  }

  /**
   * The cut index in the edited read. The two reads should share their upstream sequence, but a
   * different primer trim can shift the call numbering by a few positions, so the 15 bases before the cut
   * in the control are searched for within +/-10 of the same index.
   */
  function alignCut(wtBases, sampleBases, cut) {
    const w = String(wtBases).toUpperCase(), s = String(sampleBases).toUpperCase();
    const flankLen = Math.min(15, cut);
    const flank = w.slice(cut - flankLen, cut);
    let best = null;
    for (let off = -10; off <= 10; off++) {
      const at = cut + off - flankLen;
      if (at < 0 || at + flankLen > s.length) continue;
      const mm = mismatches(flank, s.substr(at, flankLen), flankLen);
      if (!best || mm < best.mm || (mm === best.mm && Math.abs(off) < Math.abs(best.off))) best = { off, mm };
    }
    if (!best || best.mm > Math.max(2, Math.floor(flankLen / 5))) return null;
    return cut + best.off;
  }

  // ---------- non-negative least squares (Lawson & Hanson 1974) ----------

  /** Solve the square system A z = b by Gaussian elimination with partial pivoting. */
  function solve(A, b) {
    const n = b.length;
    const M = A.map((row, i) => row.concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = c + 1; r < n; r++) {
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    const z = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = M[r][n];
      for (let k = r + 1; k < n; k++) s -= M[r][k] * z[k];
      z[r] = s / M[r][r];
    }
    return z;
  }

  /** min ||X w - y|| subject to w >= 0. X is rows x cols (array of rows). */
  function nnls(X, y) {
    const rows = X.length, cols = X[0].length;
    const w = new Array(cols).fill(0);
    const passive = new Array(cols).fill(false);
    const grad = () => {
      const res = y.map((v, i) => { let s = v; for (let j = 0; j < cols; j++) s -= X[i][j] * w[j]; return s; });
      return new Array(cols).fill(0).map((_, j) => { let s = 0; for (let i = 0; i < rows; i++) s += X[i][j] * res[i]; return s; });
    };
    const lsq = () => {
      const idx = []; passive.forEach((p, j) => { if (p) idx.push(j); });
      const A = idx.map((a) => idx.map((b) => { let s = 0; for (let i = 0; i < rows; i++) s += X[i][a] * X[i][b]; return s; }));
      const b = idx.map((a) => { let s = 0; for (let i = 0; i < rows; i++) s += X[i][a] * y[i]; return s; });
      const z = solve(A, b);
      if (!z) return null;
      const full = new Array(cols).fill(0);
      idx.forEach((j, k) => { full[j] = z[k]; });
      return full;
    };
    for (let outer = 0; outer < 3 * cols; outer++) {
      const g = grad();
      let t = -1, best = 1e-10;
      for (let j = 0; j < cols; j++) if (!passive[j] && g[j] > best) { best = g[j]; t = j; }
      if (t < 0) break;
      passive[t] = true;
      for (let inner = 0; inner < 3 * cols; inner++) {
        const z = lsq();
        if (!z) { passive[t] = false; break; }
        let ok = true;
        for (let j = 0; j < cols; j++) if (passive[j] && z[j] <= 1e-12) ok = false;
        if (ok) { for (let j = 0; j < cols; j++) w[j] = z[j]; break; }
        let alpha = Infinity;
        for (let j = 0; j < cols; j++) if (passive[j] && z[j] <= 1e-12) alpha = Math.min(alpha, w[j] / (w[j] - z[j]));
        for (let j = 0; j < cols; j++) w[j] += alpha * (z[j] - w[j]);
        for (let j = 0; j < cols; j++) if (passive[j] && w[j] < 1e-12) { w[j] = 0; passive[j] = false; }
      }
    }
    return w;
  }

  // ---------- the decomposition ----------

  const shifts = () => { const a = []; for (let d = -MAX_INDEL; d <= MAX_INDEL; d++) a.push(d); return a; };
  const indelLabel = (d) => (d === 0 ? "WT (no indel)" : d < 0 ? "−" + (-d) + " bp" : "+" + d + " bp");
  /** frameshift = an indel whose length is not a multiple of three. */
  const indelClass = (d) => (d === 0 ? "wt" : d % 3 === 0 ? "inframe" : "frameshift");

  /**
   * Column d of the model: what the control trace looks like when the sequence downstream of the cut is
   * shifted by d bases. A deletion of n bases brings the sequence n positions forward; an insertion of n
   * bases pushes it n positions back. Both are read from the control's own peak heights.
   */
  function shiftedColumn(wtFrac, cutW, d, k0, len) {
    const col = [];
    for (let k = k0; k < k0 + len; k++) {
      const idx = cutW + k - d;   // deletion (d < 0) reads further on, insertion (d > 0) reads further back
      col.push(wtFrac[idx] || [0.25, 0.25, 0.25, 0.25]);
    }
    return col;
  }

  /**
   * Run the whole analysis.
   *   wt, sample : parsed traces ({traces, locs, bases}) from XK.abif.parse or crisprEdit.demo()
   *   guide      : 20 nt target, with or without PAM
   * Returns {ok, alerts[], ...}. When ok is false there is nothing to chart and alerts says why.
   */
  function analyze(wt, sample, guideText) {
    const alerts = [];
    const fail = (text) => { alerts.push({ level: "err", text }); return { ok: false, alerts }; };
    const guide = cleanGuide(guideText);
    if (guide.length < 20) return fail("Enter a 20 nt sgRNA target sequence (the spacer, without the PAM).");
    const g20 = guide.length === 20 ? guide : guide.length === 23 ? guide.slice(0, 20) : guide.slice(-20);
    if (!wt || !wt.locs || !wt.locs.length) return fail("Load the wild-type control trace first.");
    if (!sample || !sample.locs || !sample.locs.length) return fail("Load the edited-sample trace first.");

    const site = locateGuide(wt.bases, g20);
    if (!site) return fail("The sgRNA sequence was not found in the wild-type control read on either strand "
      + "(up to two mismatches allowed). Check the guide, or that the control covers the target site.");
    if (site.mismatches > 0) alerts.push("The guide matches the control read with " + site.mismatches
      + " mismatch" + (site.mismatches > 1 ? "es" : "") + ". Check that this is the intended target.");
    if (site.hits > 1) alerts.push("The guide matches " + site.hits + " places in the control read; the best one was used.");
    if (!site.pamOk) alerts.push("No NGG PAM follows the protospacer in the control read (strand "
      + site.strand + "), so SpCas9 would not cut here. The cut position is still drawn three bases from the expected PAM.");

    const cutW = site.cut;
    const cutS = alignCut(wt.bases, sample.bases, cutW);
    if (cutS === null) return fail("The bases upstream of the cut do not match between the control and the edited read, "
      + "so the two traces cannot be aligned. Check that both come from the same amplicon and primer.");

    const cw = composition(wt), cs = composition(sample);

    // Upstream agreement: before the cut the edited trace should look just like the control.
    const up = [];
    for (let k = 1; k <= 25; k++) {
      const iw = cutW - k, is = cutS - k;
      if (iw < 0 || is < 0 || is >= cs.n) continue;
      let tv = 0;
      for (let b = 0; b < 4; b++) tv += Math.abs(cs.frac[is][b] - cw.frac[iw][b]);
      up.push(tv / 2);
    }
    const baselineMatch = up.length ? 1 - up.reduce((a, b) => a + b, 0) / up.length : NaN;
    if (!up.length || up.length < 8) alerts.push({ level: "err", text: "Less than 8 bases of read upstream of the cut, so the baseline cannot be checked." });
    else if (baselineMatch < 0.8) alerts.push({ level: "err", text: "Upstream baseline agreement is only "
      + (baselineMatch * 100).toFixed(0) + "% (needs 80% or more). The two reads are not from the same template, "
      + "or one of them is noisy before the cut; the decomposition below is not reliable." });

    // Downstream window: starts WINDOW_START bases after the cut and ends where the signal runs out.
    const maxLen = Math.min(WINDOW_MAX, cw.n - cutW - WINDOW_START - MAX_INDEL, cs.n - cutS - WINDOW_START);
    const upSignal = median(cs.signal.slice(Math.max(0, cutS - 25), cutS).filter((v) => v > 0));
    let len = 0;
    while (len < maxLen) {
      const s = cs.signal[cutS + WINDOW_START + len];
      if (!(s > 0.15 * upSignal)) break;
      len++;
    }
    const dnSignal = median(cs.signal.slice(cutS + WINDOW_START, cutS + WINDOW_START + Math.max(1, len)));
    const signalRatio = upSignal > 0 ? dnSignal / upSignal : 0;
    // Background level of the edited read (median of the smallest channel per call) relative to its pre-cut peak height.
    const baselineNoise = upSignal > 0 ? cs.floor / (upSignal + cs.floor) : NaN;
    if (len < WINDOW_MIN) return Object.assign(fail("Only " + Math.max(0, len) + " usable bases of signal downstream of the cut "
      + "(" + WINDOW_MIN + " needed). The read is too short or the signal collapses at the cut; a large deletion or a failed read "
      + "looks like this."), { baselineMatch, signalRatio, site });
    if (signalRatio < 0.3) alerts.push({ level: "err", text: "Downstream signal is only " + (signalRatio * 100).toFixed(0)
      + "% of the upstream signal, so peak heights there are dominated by noise." });
    else if (len < maxLen) alerts.push("The fit window was cut to " + len + " bases because the signal fades after that.");

    // Model: one column per shift, 4 channel fractions per window position.
    const ds = shifts();
    const cols = ds.map((d) => shiftedColumn(cw.frac, cutW, d, WINDOW_START, len));
    const y = [];
    for (let k = 0; k < len; k++) for (let b = 0; b < 4; b++) y.push(cs.frac[cutS + WINDOW_START + k][b]);
    const X = [];
    for (let k = 0; k < len; k++) for (let b = 0; b < 4; b++) X.push(cols.map((c) => c[k][b]));
    const w = nnls(X, y);

    // Shifted copies that look alike cannot be told apart (poly-A, repeats): warn on that.
    const norm = (c) => Math.sqrt(c.reduce((s, r) => s + r.reduce((q, v) => q + v * v, 0), 0));
    const dot = (a, b) => a.reduce((s, r, i) => s + r.reduce((q, v, j) => q + v * b[i][j], 0), 0);
    const zero = cols[MAX_INDEL];
    let worst = 0;
    cols.forEach((c, i) => { if (i !== MAX_INDEL) worst = Math.max(worst, dot(zero, c) / (norm(zero) * norm(c))); });
    if (worst > 0.95) alerts.push("The sequence downstream of the cut is repetitive: a shifted copy looks "
      + (worst * 100).toFixed(0) + "% like the unshifted one, so neighbouring indel sizes cannot be separated reliably.");

    const sumW = w.reduce((a, b) => a + b, 0);
    const mean = y.reduce((a, b) => a + b, 0) / y.length;
    let ssRes = 0, ssTot = 0;
    y.forEach((v, i) => { let f = 0; for (let j = 0; j < w.length; j++) f += X[i][j] * w[j]; ssRes += (v - f) * (v - f); ssTot += (v - mean) * (v - mean); });
    const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;
    if (!(sumW > 0)) return Object.assign(fail("The fit found no signal to decompose."), { baselineMatch, signalRatio, site });
    const p = w.map((v) => v / sumW);
    if (r2 < 0.8) alerts.push("The fit explains only " + (r2 * 100).toFixed(0) + "% of the downstream signal (R²). "
      + "Indels longer than 10 bases, knock-in/HDR products or a mixed template are not modelled and will show up like this.");

    const rows = ds.map((d, i) => ({ indel: d, label: indelLabel(d), cls: indelClass(d), fraction: p[i] }));
    const wtFrac = p[MAX_INDEL];
    const frameshift = rows.filter((r) => r.cls === "frameshift").reduce((a, r) => a + r.fraction, 0);
    const inframe = rows.filter((r) => r.cls === "inframe").reduce((a, r) => a + r.fraction, 0);
    const total = 1 - wtFrac;
    if (total < 0.05) alerts.push("Estimated editing is below about 5%, which is within the noise of a trace-based method; "
      + "treat it as 'not detected' rather than as a measurement.");

    // Discordance: half the summed absolute difference between edited and control fractions, per base.
    const modelFrac = (k) => {            // modelled composition at window index k
      const out = [0, 0, 0, 0];
      for (let j = 0; j < ds.length; j++) for (let b = 0; b < 4; b++) out[b] += p[j] * cols[j][k][b];
      return out;
    };
    const discord = [];
    for (let rel = -30; rel < WINDOW_START + len; rel++) {
      const iw = cutW + rel, is = cutS + rel;
      if (iw < 0 || is < 0 || iw >= cw.n || is >= cs.n) continue;
      let tv = 0;
      for (let b = 0; b < 4; b++) tv += Math.abs(cs.frac[is][b] - cw.frac[iw][b]);
      let model = null;
      if (rel >= WINDOW_START) {
        const m = modelFrac(rel - WINDOW_START);
        let mt = 0;
        for (let b = 0; b < 4; b++) mt += Math.abs(m[b] - cw.frac[iw][b]);
        model = mt / 2;
      }
      discord.push({ rel, observed: tv / 2, model });
    }

    return { ok: true, alerts, site, cutWt: cutW, cutSample: cutS, windowStart: WINDOW_START, windowLength: len,
      rows, wtFraction: wtFrac, totalEditing: total, frameshift, inframe,
      frameshiftOfEdited: total > 1e-9 ? frameshift / total : 0,
      r2, sumWeights: sumW, baselineMatch, baselineNoise, signalRatio, discord };
  }

  // ---------- a synthetic worked example ----------

  /**
   * Build a trace for a mixture of alleles. `mix` maps an indel size to its fraction, e.g.
   * {0: 0.4, "-1": 0.35, "1": 0.25}. Upstream of the cut every allele agrees. Downstream each allele
   * shows the wild-type sequence shifted by its indel size; an inserted base is a copy of the base just
   * before the cut. Peak shape is a Gaussian on an even grid with a noise floor and per-channel jitter:
   * far cleaner than a real read, which is why the worked example is not a benchmark.
   */
  function mixTrace(seq, cut, mix, opts) {
    opts = opts || {};
    const spacing = 12, width = 3.6, peak = opts.peak || 900;
    let seed = opts.seed || 1;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const n = seq.length, len = (n + 2) * spacing;
    const traces = { A: new Array(len).fill(0), C: new Array(len).fill(0), G: new Array(len).fill(0), T: new Array(len).fill(0) };
    const locs = [], bases = [], quals = [];
    const entries = Object.keys(mix).map((k) => [Number(k), mix[k]]);
    for (let i = 0; i < n; i++) {
      const comp = { A: 0, C: 0, G: 0, T: 0 };
      for (const [d, f] of entries) {
        let src;
        if (i < cut) src = i;
        else if (d < 0) src = i - d;
        else if (i < cut + d) src = cut - 1;     // inserted base: duplicate of the base before the cut
        else src = i - d;
        const b = seq[Math.min(n - 1, Math.max(0, src))];
        comp[b] += f;
      }
      const centre = (i + 1) * spacing, scale = peak * (0.85 + 0.25 * rnd());
      let top = "A";
      for (const b of BASES) {
        if (comp[b] > comp[top]) top = b;
        const hgt = scale * comp[b] * (0.92 + 0.16 * rnd());
        if (hgt <= 0) continue;
        for (let d = -spacing; d <= spacing; d++) {
          const x = centre + d;
          if (x >= 0 && x < len) traces[b][x] += hgt * Math.exp(-(d * d) / (2 * width * width));
        }
      }
      locs.push(centre); bases.push(top);
      quals.push(i >= cut ? 24 : 50);
    }
    for (const b of BASES) for (let x = 0; x < len; x++) traces[b][x] += 8 + rnd() * 14;
    return { version: 0, order: "ACGT", traces, bases: bases.join(""), locs, quals,
      sample: opts.name || "synthetic trace", tags: [], synthetic: true };
  }

  /** Part of EGFP, with an SpCas9 site (guide + TGG PAM) 58 bases in. Real sequence, made-up reads. */
  const DEMO_SEQ = "GGCGAGGGCGAGGGCGATGCCACCTACGGCAAGCTGACCCTGAAGTTCATCTGCACCACCGGCAAGCTGCCCGTGCCCTGGCCCACCCTCGTGACCACCCTGACCTACGGCGTGCAGTGCTTCAGCCGCTACCCCGACCACATGAAGCAGCACGACTTCTTCAAGTCCGCCATGCCCGAAGGCTACGTCCAGGAGCGCACCATCTTCTTCAAGGACGACGGCAACTACAAGACCCGCGCC";
  const DEMO_GUIDE = "CCGGCAAGCTGCCCGTGCCC";
  const DEMO_TRUTH = { "0": 0.40, "-1": 0.35, "1": 0.25 };

  /** The worked example: a wild-type control and an edited read made of 40% WT, 35% -1 bp and 25% +1 bp. */
  function demo() {
    const site = locateGuide(DEMO_SEQ, DEMO_GUIDE);
    return { guide: DEMO_GUIDE, seq: DEMO_SEQ, truth: DEMO_TRUTH,
      wt: mixTrace(DEMO_SEQ, site.cut, { 0: 1 }, { seed: 7, name: "WT control (synthetic)" }),
      sample: mixTrace(DEMO_SEQ, site.cut, DEMO_TRUTH, { seed: 19, name: "Edited sample (synthetic)" }) };
  }


  // ---------- chromatogram window, indel spectrum and cloning oligos ----------

  /**
   * Where the protospacer and the PAM sit in a read, as base-index half-open spans [from, to), plus the cut index.
   * On the reverse strand the read carries the reverse complement, so the PAM lies 5' of the protospacer.
   */
  function siteLayout(site) {
    if (!site) return null;
    return site.strand === "-"
      ? { guide: [site.start, site.start + 20], pam: [site.start - 3, site.start], cut: site.cut, strand: "-" }
      : { guide: [site.start, site.start + 20], pam: [site.start + 20, site.start + 23], cut: site.cut, strand: "+" };
  }

  /**
   * The four channels of a trace around the cut, with x in bases relative to the cut (the cut is at 0, base k sits at
   * k - cut + 0.5). Sample positions are mapped through the base-call positions so that a read with uneven peak spacing
   * still lines up with its neighbour. Heights are the raw channel values; `max` is the tallest of them.
   */
  function viewWindow(trace, cut, flank) {
    flank = flank || 20;
    const locs = trace.locs, n = locs.length;
    const lo = Math.max(0, cut - flank), hi = Math.min(n - 1, cut + flank - 1);
    if (hi <= lo) return { channels: {}, calls: [], max: 0, from: 0, to: 0 };
    const x0 = Math.max(0, locs[lo] - 6), x1 = locs[hi] + 6;
    const relOf = (x) => {
      // Piecewise linear through the call positions; extrapolate with the edge spacing.
      let i = lo;
      while (i < hi && locs[i + 1] < x) i++;
      const a = locs[i], b = locs[Math.min(n - 1, i + 1)], span = b > a ? b - a : 12;
      return (i - cut + 0.5) + (x - a) / span;
    };
    const channels = {}; let max = 0;
    Object.keys(trace.traces).forEach((k) => {
      const t = trace.traces[k], pts = [];
      for (let x = Math.floor(x0); x <= x1 && x < t.length; x += 2) { pts.push([relOf(x), t[x]]); if (t[x] > max) max = t[x]; }
      channels[k] = pts;
    });
    const calls = [];
    for (let i = lo; i <= hi; i++) calls.push({ rel: i - cut + 0.5, base: (trace.bases || "")[i] || "N" });
    return { channels, calls, max, from: lo - cut, to: hi - cut + 1 };
  }

  /** Indel rows padded to -span ... +span; sizes outside the fitted range get fitted:false and a zero share. */
  function spectrum(rows, span) {
    span = span || 20;
    const out = [];
    for (let d = -span; d <= span; d++) {
      const r = rows.find((q) => q.indel === d);
      out.push(r ? { indel: d, label: r.label, cls: r.cls, fraction: r.fraction, fitted: true }
        : { indel: d, label: indelLabel(d), cls: indelClass(d), fraction: 0, fitted: false });
    }
    return out;
  }

  /** Frameshift (3n+1 / 3n+2) and in-frame (3n) class of an indel length, as text. */
  function frameClass(d) {
    if (d === 0) return "none";
    const m = ((d % 3) + 3) % 3;
    return m === 0 ? "in frame (3n)" : m === 1 ? "frameshift (3n+1)" : "frameshift (3n+2)";
  }

  /**
   * Annealed cloning oligos for a U6-type guide vector. Both enzymes leave the same CACC / AAAC overhangs on the
   * common U6 cloning vectors, so the oligos are identical; only the enzyme used to open the vector differs.
   * A 5' G is added when the spacer does not start with one, because U6 transcription starts at G.
   */
  function cloningOligos(guide, enzyme) {
    const g = cleanGuide(guide);
    if (g.length !== 20) return null;
    const addG = g[0] !== "G";
    const enz = enzyme === "BsmBI" ? "BsmBI" : "BbsI";
    return { enzyme: enz, guide: g, addedG: addG, forward: "CACC" + (addG ? "G" : "") + g, reverse: "AAAC" + rc(g) + (addG ? "C" : ""),
      overhangs: { forward: "CACC", reverse: "AAAC" } };
  }

  XK.crisprEdit = { siteLayout, viewWindow, spectrum, frameClass, cloningOligos, MAX_INDEL, WINDOW_START, BASES, cleanGuide, rc, locateGuide, composition, alignCut, nnls,
    analyze, mixTrace, demo, indelLabel, indelClass, DEMO_GUIDE, DEMO_SEQ, DEMO_TRUTH };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.crisprEdit;
})(typeof globalThis !== "undefined" ? globalThis : this);
