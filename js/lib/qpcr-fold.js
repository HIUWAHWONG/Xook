/* Single-comparison qPCR fold change: pure functions with no DOM, so they can be tested in Node.
 *
 * Replicate i of the target is paired with replicate i of every reference gene (one reaction per
 * biological replicate). Each pair gives a per-replicate dCt in "effective cycles", Ct * log2(E),
 * where E is the amplification efficiency (2 = 100%). With every E equal to 2 this is the plain
 * Ct. The reference genes are combined by the geometric mean of their relative quantities
 * (Vandesompele et al., 2002), i.e. the arithmetic mean of their effective Ct. The fold change is
 * 2^(-ddCt) in effective cycles, which is the Pfaffl (2001) ratio
 *   E_target^(dCt_target) / geomean(E_ref^(dCt_ref))   (dCt = control - sample).
 * The Welch t test is run on the per-replicate dCt values (log space), not on fold changes. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // Screening thresholds. They are working limits of this tool, not values prescribed by a guideline.
  const SD_MAX = 0.3;       // replicate group SD (Ct) above which a group is flagged
  const DEV_MAX = 0.5;      // deviation (Ct) of one replicate from its group median that flags it
  const EFF_MIN = 90, EFF_MAX = 110, R2_MIN = 0.98;   // standard curve acceptance window
  const GENORM_M_MAX = 0.5; // reference stability: M below this is read as stable in homogeneous samples

  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const sd = (a) => {
    if (a.length < 2) return 0;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / (a.length - 1));
  };
  const median = (a) => {
    const s = a.slice().sort((x, y) => x - y), n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  };
  const geoMean = (a) => Math.exp(mean(a.map(Math.log)));
  const log2 = (x) => Math.log(x) / Math.LN2;
  const S = () => { if (!XK.stats && typeof require === "function") require("./stats.js"); return XK.stats; };
  const B = () => { if (!XK.biostats && typeof require === "function") require("./biostats.js"); return XK.biostats; };

  /** Numbers out of a comma, space, semicolon or newline separated list; anything else is dropped. */
  function parseList(str) {
    return String(str || "").split(/[\s,;]+/).map((s) => parseFloat(s)).filter((v) => !isNaN(v));
  }

  /** Raw number tokens (original text kept, so "24.10" stays "24.10") from pasted comma, tab, space or newline separated Ct values. */
  function splitValues(str) {
    return String(str || "").split(/[\s,;]+/).filter((t) => t !== "" && isFinite(parseFloat(t)));
  }

  /** Lay pasted tokens over a replicate list starting at box `at`; boxes before `at` are kept, the rest are replaced. */
  function spreadValues(current, at, tokens) {
    return current.slice(0, Math.max(0, at)).concat(tokens);
  }

  /**
   * Parse a pasted block (tab, comma or semicolon separated; one line per row) into rows of cell strings.
   * Cells that are not numbers become "" (an undetermined well stays empty); rows without any number
   * (a header line) are dropped. A single line without tabs is split on commas, semicolons and spaces.
   */
  function parseMatrix(text) {
    const lines = String(text || "").replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "");
    const tabbed = lines.some((l) => l.indexOf("\t") >= 0);
    const rows = lines.map((l) => (tabbed ? l.split("\t") : /[,;]/.test(l) ? l.split(/[,;]/) : l.trim().split(/\s+/))
      .map((t) => { const x = t.trim(); return x !== "" && isFinite(Number(x)) ? x : ""; }));
    return rows.filter((r) => r.some((t) => t !== ""));
  }

  /**
   * Lay a pasted matrix over `data` (rows of cell strings) from cell (row, col). Rows past the last row are
   * dropped, columns grow up to `maxCols`. Empty pasted cells leave the existing value in place.
   */
  function applyMatrix(data, row, col, matrix, maxCols) {
    const out = data.map((r) => r.slice());
    matrix.forEach((mr, i) => {
      const r = row + i;
      if (r >= out.length) return;
      mr.forEach((v, j) => {
        const c = col + j;
        if (c >= (maxCols || 12)) return;
        while (out[r].length <= c) out[r].push("");
        if (v !== "") out[r][c] = v;
      });
    });
    return out;
  }

  // ---------- amplification efficiency ----------
  /** Efficiency in percent from a standard curve slope (Ct against log10 quantity); NaN for a non-negative slope. */
  function effFromSlope(slope) { return slope < 0 ? (Math.pow(10, -1 / slope) - 1) * 100 : NaN; }
  const pctToE = (pct) => 1 + pct / 100;
  const eToPct = (E) => (E - 1) * 100;

  /** MIQE-style acceptance of one standard curve: efficiency 90-110 % and R^2 >= 0.980 (R^2 is optional). */
  function curveQC(slope, r2) {
    const eff = effFromSlope(slope);
    const effOk = isFinite(eff) && eff >= EFF_MIN && eff <= EFF_MAX;
    const hasR2 = typeof r2 === "number" && isFinite(r2);
    const r2Ok = hasR2 ? r2 >= R2_MIN : null;
    return { eff, effOk, r2: hasR2 ? r2 : null, r2Ok, pass: effOk && r2Ok === true, complete: hasR2 };
  }

  // ---------- replicate QC ----------
  /**
   * groups: [{key, label, values}]. excluded: a Set of "key:index". For each group the SD of the
   * values still in use is checked against SD_MAX, and every value (before any exclusion) that sits
   * more than DEV_MAX from the group median is listed as an outlier candidate.
   */
  function qcGroups(groups, excluded) {
    excluded = excluded || new Set();
    return groups.map((g) => {
      const active = g.values.filter((_, i) => !excluded.has(g.key + ":" + i));
      const med = g.values.length ? median(g.values) : NaN;
      const outliers = g.values.map((v, i) => ({ index: i, value: v, dev: v - med, excluded: excluded.has(g.key + ":" + i) }))
        .filter((o) => g.values.length > 2 && Math.abs(o.dev) > DEV_MAX);
      const s = active.length > 1 ? sd(active) : 0;
      return { key: g.key, label: g.label, n: g.values.length, nActive: active.length, sd: s, median: med,
        sdFlag: s > SD_MAX, outliers, flagged: s > SD_MAX || outliers.length > 0 };
    });
  }

  // ---------- reference gene stability ----------
  /**
   * Pairwise stability M of each reference gene (Vandesompele et al., 2002): for genes j and k the
   * SD over samples of log2(a_j / a_k), and M_j the mean of those SDs over the other genes. refs:
   * [[Ct per sample]] with the same sample order and length in every gene; effs: E per gene.
   * Returns {M: [per gene], samples} or null when there are fewer than two genes or three samples.
   */
  function geNormM(refs, effs) {
    const g = refs.length, n = g ? refs[0].length : 0;
    if (g < 2 || n < 3 || refs.some((r) => r.length !== n)) return null;
    const eff = effs && effs.length === g ? effs : refs.map(() => 2);
    const q = refs.map((r, j) => r.map((ct) => -ct * log2(eff[j])));   // log2 of the relative quantity
    const M = refs.map((_, j) => {
      const v = [];
      for (let k = 0; k < g; k++) if (k !== j) v.push(sd(q[j].map((x, i) => x - q[k][i])));
      return mean(v);
    });
    return { M, samples: n, stable: M.map((m) => m < GENORM_M_MAX) };
  }

  // ---------- the fold change ----------
  /**
   * in: { control: {target:[...], refs:[[...],...]}, treated: {...}, eff: {target, refs:[E,...]} | null,
   *       excluded: Set("<group>:<index>"), error: "sd"|"sem"|"ci" }
   * Group keys used for exclusion: ct, cr1, cr2, cr3 (control target/reference) and tt, tr1... (treated).
   * Returns the per-replicate dCt of both groups, ddCt, fold with asymmetric bounds, Welch's t test
   * on dCt, reference stability and whether the replicates could be paired.
   */
  function analyze(inp) {
    const E = inp.eff || null;
    const lt = E ? log2(E.target) : 1;
    const lr = (j) => (E ? log2(E.refs[j]) : 1);
    const errKind = inp.error || "sd";
    const excl = inp.excluded || new Set();
    const warnings = [];
    let paired = true;

    function side(grp, kt, kr) {
      const nT = grp.target.length;
      const tgt = grp.target.map((v, i) => (excl.has(kt + ":" + i) ? NaN : v * lt));
      const refUse = grp.refs.map((r, j) => r.map((v, i) => (excl.has(kr[j] + ":" + i) ? NaN : v * lr(j))));
      const refMean = refUse.map((r) => { const a = r.filter((v) => !isNaN(v)); return a.length ? mean(a) : NaN; });
      const dct = [];
      const nf = [];
      for (let i = 0; i < nT; i++) {
        if (isNaN(tgt[i])) continue;
        const parts = refUse.map((r, j) => (r.length === nT && !isNaN(r[i]) ? r[i] : refMean[j]));
        if (refUse.some((r) => r.length !== nT)) paired = false;
        if (parts.some((p) => isNaN(p))) continue;
        const norm = mean(parts);
        dct.push(tgt[i] - norm); nf.push(norm);
      }
      return { dct, nf, targetMean: mean(tgt.filter((v) => !isNaN(v))), refMeans: refMean };
    }
    const c = side(inp.control, "ct", ["cr1", "cr2", "cr3"]);
    const t = side(inp.treated, "tt", ["tr1", "tr2", "tr3"]);
    if (!c.dct.length || !t.dct.length) return { fail: "Each group needs at least one usable replicate." };
    if (!paired) warnings.push("Replicate counts differ between the target and a reference gene, so replicates cannot be paired; each target replicate is normalised to the reference mean and the reference spread is not carried into the error.");

    const mC = mean(c.dct), mT = mean(t.dct);
    const ddCt = mT - mC;
    const fold = Math.pow(2, -ddCt);
    const errOf = (a) => {
      if (a.length < 2) return 0;
      const s = sd(a);
      if (errKind === "sem") return s / Math.sqrt(a.length);
      if (errKind === "ci") return S().tCrit(0.05, a.length - 1) * s / Math.sqrt(a.length);
      return s;
    };
    const eC = errOf(c.dct), eT = errOf(t.dct);
    const bounds = (m, e) => ({ low: Math.pow(2, -(m - mC + e)), high: Math.pow(2, -(m - mC - e)) });
    const foldsC = c.dct.map((v) => Math.pow(2, -(v - mC)));
    const foldsT = t.dct.map((v) => Math.pow(2, -(v - mC)));

    let test = null;
    if (c.dct.length > 1 && t.dct.length > 1) {
      const r = B().ttest(c.dct, t.dct, "welch");
      if (isFinite(r.p)) test = { t: r.t, df: r.df, p: r.p, stars: S().stars(r.p), diff: r.diff, ciLow: r.ciLow, ciHigh: r.ciHigh };
    }
    if (!test) warnings.push("Welch's t test needs at least two usable replicates in both groups (and some spread in at least one); no p value is shown.");

    // Stability of the reference genes over every paired sample (both groups together).
    let stability = null;
    const nRef = inp.control.refs.length;
    if (nRef > 1) {
      const eff = E ? E.refs : inp.control.refs.map(() => 2);
      const cols = inp.control.refs.map((r, j) => r.concat(inp.treated.refs[j]));
      stability = geNormM(cols, eff);
    }

    return { dctControl: c.dct, dctTreated: t.dct, meanControl: mC, meanTreated: mT, ddCt, fold,
      errKind, errControl: eC, errTreated: eT,
      boundsControl: bounds(mC, eC), boundsTreated: bounds(mT, eT),
      foldsControl: foldsC, foldsTreated: foldsT, test, stability, paired, warnings,
      sdControl: sd(c.dct), sdTreated: sd(t.dct), nControl: c.dct.length, nTreated: t.dct.length };
  }

  XK.qpcrFold = { SD_MAX, DEV_MAX, EFF_MIN, EFF_MAX, R2_MIN, GENORM_M_MAX, parseList, splitValues, spreadValues, parseMatrix, applyMatrix, effFromSlope, pctToE, eToPct, curveQC,
    qcGroups, geNormM, analyze, geoMean };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.qpcrFold;
})(typeof globalThis !== "undefined" ? globalThis : this);
