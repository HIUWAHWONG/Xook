/* ROC analysis for the diagnostic ROC tool: the empirical ROC curve, the area under it with a DeLong and a
   Hanley-McNeil interval, a rank-based test of AUC = 0.5, the Youden-optimal cutoff, a 2 x 2 table at any
   cutoff with sensitivity, specificity, predictive values, likelihood ratios and Fisher's exact test.
   Pure functions, no DOM; XK.biostats supplies the normal tail. Checked against independent computations in
   tests/survival-roc.test.js (the call that produced each expected number is named there).

   Conventions, stated once so the tool and the Methods text can repeat them:
   - The cutoff rule is "value >= cutoff is positive" when higher values indicate the case group (the default)
     or "value <= cutoff is positive" when lower values do. Cutoffs are observed values, not mid-points.
   - AUC is the trapezoidal area, which equals the Mann-Whitney statistic U / (m n) with ties counted as 1/2.
   - DeLong (1988): Var(AUC) = S10 / m + S01 / n from the structural components (placement values) of the
     m cases and n controls; the interval is AUC +- z * SE, clipped to [0, 1].
   - Hanley and McNeil (1982): SE^2 = [A(1-A) + (m-1)(Q1-A^2) + (n-1)(Q2-A^2)] / (m n) with Q1 = A/(2-A), Q2 = 2A^2/(1+A);
     it assumes a negative-exponential score distribution and is shown for comparison.
   - P (AUC = 0.5) is the two-sided Mann-Whitney test with the tie-corrected null variance (normal approximation, no continuity correction).
   - Youden's J = sensitivity + specificity - 1; the cutoff with the largest J is reported, and among equal J the strictest one.
   - Sensitivity and specificity intervals are Wilson score intervals. Predictive values use the sample prevalence unless
     a prevalence is given, and then follow from Bayes' rule. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const B = new Proxy({}, { get: (_, k) => {
    if (!XK.biostats && typeof require === "function") { require("./stats.js"); require("./biostats.js"); }
    if (!XK.biostats) throw new Error("roc.js needs biostats.js");
    return XK.biostats[k];
  } });
  const zOf = (level) => (level === undefined || level === 0.95 ? 1.959963984540054 : root.XK.stats.normInv(1 - (1 - level) / 2));
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

  /** Midranks of an array (ties share the mean of their ranks). */
  function midranks(x) {
    const idx = x.map((_, i) => i).sort((a, b) => x[a] - x[b]), r = new Array(x.length);
    for (let i = 0; i < idx.length;) {
      let j = i;
      while (j + 1 < idx.length && x[idx[j + 1]] === x[idx[i]]) j++;
      const mid = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k]] = mid;
      i = j + 1;
    }
    return r;
  }

  const finite = (a) => a.filter((v) => typeof v === "number" && isFinite(v));
  /** Scores such that a larger score always means "more likely a case". */
  const scoreOf = (v, direction) => (direction === "lower" ? -v : v);

  /**
   * neg, pos: arrays of numbers (controls and cases). opts: {direction: "higher" | "lower", level}.
   * Returns {m, n, auc, U, delong:{se, lo, hi}, hanley:{se, lo, hi}, p, z, points, youden, direction, direction note}.
   */
  function analyze(neg0, pos0, opts) {
    opts = opts || {};
    const direction = opts.direction === "lower" ? "lower" : "higher", z = zOf(opts.level);
    const neg = finite(neg0), pos = finite(pos0), n = neg.length, m = pos.length;
    if (!n || !m) return null;
    const sn = neg.map((v) => scoreOf(v, direction)), sp = pos.map((v) => scoreOf(v, direction));

    // ---- curve: one point per distinct value, from the strictest threshold to the loosest ----
    const values = Array.from(new Set(sn.concat(sp))).sort((a, b) => b - a);
    const cn = new Map(), cp = new Map();
    for (const v of sn) cn.set(v, (cn.get(v) || 0) + 1);
    for (const v of sp) cp.set(v, (cp.get(v) || 0) + 1);
    const points = [{ cutoff: null, tp: 0, fp: 0, sens: 0, spec: 1, fpr: 0, j: 0 }];
    let tp = 0, fp = 0;
    for (const v of values) {
      tp += cp.get(v) || 0; fp += cn.get(v) || 0;
      points.push({ cutoff: direction === "lower" ? -v : v, tp, fp, sens: tp / m, spec: 1 - fp / n, fpr: fp / n, j: tp / m - fp / n });
    }
    let auc = 0;
    for (let i = 1; i < points.length; i++) auc += (points[i].fpr - points[i - 1].fpr) * (points[i].sens + points[i - 1].sens) / 2;

    // ---- DeLong structural components from midranks ----
    const all = sp.concat(sn), rAll = midranks(all), rPos = midranks(sp), rNeg = midranks(sn);
    const v10 = sp.map((_, i) => (rAll[i] - rPos[i]) / n);
    const v01 = sn.map((_, j) => 1 - (rAll[m + j] - rNeg[j]) / m);
    const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
    const svar = (a) => { if (a.length < 2) return NaN; const mu = mean(a); return a.reduce((s, x) => s + (x - mu) * (x - mu), 0) / (a.length - 1); };
    const seD = Math.sqrt(svar(v10) / m + svar(v01) / n);
    const dl = { se: seD, lo: clamp01(auc - z * seD), hi: clamp01(auc + z * seD) };

    // ---- Hanley and McNeil ----
    const q1 = auc / (2 - auc), q2 = 2 * auc * auc / (1 + auc);
    const seH = Math.sqrt(Math.max(0, (auc * (1 - auc) + (m - 1) * (q1 - auc * auc) + (n - 1) * (q2 - auc * auc)) / (m * n)));
    const hm = { se: seH, lo: clamp01(auc - z * seH), hi: clamp01(auc + z * seH) };

    // ---- test of AUC = 0.5: Mann-Whitney with the tie-corrected null variance ----
    const U = auc * m * n, N = m + n;
    let tieTerm = 0;
    const tc = new Map();
    for (const v of all) tc.set(v, (tc.get(v) || 0) + 1);
    tc.forEach((t) => { tieTerm += t * t * t - t; });
    const varU = (m * n / 12) * ((N + 1) - tieTerm / (N * (N - 1)));
    const zU = varU > 0 ? (U - m * n / 2) / Math.sqrt(varU) : 0;
    const p = varU > 0 ? Math.min(1, 2 * B.normSF(Math.abs(zU))) : 1;

    // ---- Youden: the largest J, the strictest threshold among equals ----
    let best = points[1];
    for (const pt of points.slice(1)) if (pt.j > best.j + 1e-12) best = pt;
    return { m, n, auc, U, delong: dl, hanley: hm, z: zU, p, points, youden: { cutoff: best.cutoff, sens: best.sens, spec: best.spec, j: best.j, tp: best.tp, fp: best.fp }, direction, level: opts.level || 0.95 };
  }

  // ---------- the 2 x 2 table at a cutoff ----------
  /** Wilson score interval for k successes out of n. */
  function wilson(k, n, level) {
    if (!n) return { lo: NaN, hi: NaN };
    const z = zOf(level), p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), w = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
    return { lo: Math.max(0, (c - w) / d), hi: Math.min(1, (c + w) / d) };
  }

  const logFactCache = [0];
  const logFact = (k) => { for (let i = logFactCache.length; i <= k; i++) logFactCache[i] = logFactCache[i - 1] + Math.log(i); return logFactCache[k]; };

  /**
   * Fisher's exact test on [[a, b], [c, d]] (two-sided: the summed probability of every table with the same margins that is
   * no more likely than the observed one, with a 1e-7 relative tolerance). Returns the P value and the sample odds ratio.
   */
  function fisherExact(a, b, c, d) {
    const r1 = a + b, r2 = c + d, c1 = a + c, N = r1 + r2;
    const lo = Math.max(0, c1 - r2), hi = Math.min(r1, c1);
    const lp = (x) => logFact(r1) + logFact(r2) + logFact(c1) + logFact(N - c1) - logFact(N) - logFact(x) - logFact(r1 - x) - logFact(c1 - x) - logFact(r2 - c1 + x);
    const pObs = Math.exp(lp(a));
    let p = 0;
    for (let x = lo; x <= hi; x++) { const px = Math.exp(lp(x)); if (px <= pObs * (1 + 1e-7)) p += px; }
    const or = b * c === 0 ? (a * d === 0 ? NaN : Infinity) : (a * d) / (b * c);
    return { p: Math.min(1, p), oddsRatio: or };
  }

  /**
   * Confusion matrix at one cutoff. direction as in analyze(). opts: {prevalence (0..1, optional), level}.
   * tp: cases at or above the cutoff (or at or below it for direction "lower"), fp: controls there, and so on.
   */
  function confusion(neg0, pos0, cutoff, opts) {
    opts = opts || {};
    const direction = opts.direction === "lower" ? "lower" : "higher";
    const neg = finite(neg0), pos = finite(pos0);
    const call = (v) => (direction === "lower" ? v <= cutoff : v >= cutoff);
    const tp = pos.filter(call).length, fn = pos.length - tp, fp = neg.filter(call).length, tn = neg.length - fp;
    const m = pos.length, n = neg.length;
    const sens = m ? tp / m : NaN, spec = n ? tn / n : NaN;
    const prev = opts.prevalence > 0 && opts.prevalence < 1 ? opts.prevalence : m / (m + n);
    const ppvDen = sens * prev + (1 - spec) * (1 - prev), npvDen = spec * (1 - prev) + (1 - sens) * prev;
    const out = {
      tp, fn, fp, tn, m, n, cutoff, direction, sens, spec,
      sensCI: wilson(tp, m, opts.level), specCI: wilson(tn, n, opts.level),
      ppv: ppvDen > 0 ? sens * prev / ppvDen : NaN, npv: npvDen > 0 ? spec * (1 - prev) / npvDen : NaN,
      accuracy: (tp + tn) / (m + n), prevalence: prev, prevalenceGiven: opts.prevalence > 0 && opts.prevalence < 1,
      lrPos: spec < 1 ? sens / (1 - spec) : Infinity, lrNeg: spec > 0 ? (1 - sens) / spec : Infinity, j: sens + spec - 1,
    };
    const f = fisherExact(tp, fn, fp, tn);
    out.fisherP = f.p; out.oddsRatio = f.oddsRatio;
    return out;
  }

  /** Where the curve passes closest to the upper left corner, for a second opinion next to Youden. */
  function closestToCorner(res) {
    let best = null, bd = Infinity;
    for (const pt of res.points.slice(1)) {
      const d = pt.fpr * pt.fpr + (1 - pt.sens) * (1 - pt.sens);
      if (d < bd - 1e-12) { bd = d; best = pt; }
    }
    return best;
  }

  /** A short verbal band for an AUC. These are conventions of reading, not tests. */
  function describeAuc(a) {
    return a < 0.5 ? "worse than chance as oriented (check the direction)" : a < 0.6 ? "poor" : a < 0.7 ? "weak" : a < 0.8 ? "acceptable" : a < 0.9 ? "good" : "excellent";
  }

  const api = { analyze, confusion, fisherExact, wilson, midranks, closestToCorner, describeAuc };
  XK.roc = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
