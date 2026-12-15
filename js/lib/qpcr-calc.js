/* Multi-gene qPCR plate maths: pure functions with no DOM, so the parser, the replicate QC and the
   relative quantification can be tested in Node.
 *
 * Normalisation follows the usual reading of Livak & Schmittgen (2001) for one reference gene and
 * Vandesompele et al. (2002) for several: the normalisation factor of a sample is the geometric mean
 * of the relative quantities of its reference genes. Per-gene amplification efficiency E (Pfaffl,
 * 2001) is folded in by working with effective cycles, Ct * log2(E), so every result below is in
 * base 2 and equals the plain 2^(-ddCt) when every E is 2. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const SD_MAX = 0.3;     // replicate spread above which a group is flagged
  const CT_MAX = 35;      // a Ct above this is at or past the limit of detection for most assays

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
  /** Geometric mean of positive values. */
  const geoMean = (a) => (a.length ? Math.exp(mean(a.map(Math.log))) : NaN);

  // ---------- parsing ----------

  /** Split one line on a delimiter, honouring double quotes (CSV exports quote names with commas). */
  function splitLine(line, delim) {
    if (delim === "\t") return line.split("\t").map((c) => c.trim());
    const out = [];
    let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  function pickDelimiter(lines) {
    const probe = lines.slice(0, 40).join("\n");
    const count = (c) => (probe.match(new RegExp(c === "\t" ? "\t" : "\\" + c, "g")) || []).length;
    if (count("\t") > 0) return "\t";
    return count(";") > count(",") ? ";" : ",";
  }

  const RE_SAMPLE = /^(sample( ?name| ?id)?|name)$/i;
  const RE_GENE = /^(target( ?name)?|gene( ?name)?|detector( ?name)?|assay)$/i;
  const RE_CT = /^(ct|cq|cp|c[tq] ?value|crossing ?point|cycle ?threshold)$/i;
  const RE_UNDET = /^(undetermined|undet\.?|n\/?a|nan|no ?ct|no ?cq|none|-+|>\s*\d+)$/i;

  /**
   * Read a pasted Ct table (QuantStudio, CFX, LightCycler or a hand-made three-column list).
   * Returns {wells, genes, samples, warnings}. A well is {sample, gene, ct, undetermined, line}; ct
   * is NaN for an Undetermined well. Rows with no sample or no target are empty wells and skipped.
   */
  function parseCtTable(text) {
    const warnings = [];
    const lines = String(text || "").split(/\r?\n/).filter((l) => l.trim() !== "");
    const res = { wells: [], genes: [], samples: [], warnings };
    if (!lines.length) return res;
    const delim = pickDelimiter(lines);
    const rows = lines.map((l) => splitLine(l, delim));

    // The header can sit below a block of run metadata, so look for the first row naming all three.
    let hdr = -1, cols = null;
    for (let i = 0; i < Math.min(rows.length, 80) && hdr < 0; i++) {
      const s = rows[i].findIndex((c) => RE_SAMPLE.test(c));
      const g = rows[i].findIndex((c) => RE_GENE.test(c));
      const c = rows[i].findIndex((c2) => RE_CT.test(c2));
      if (s >= 0 && g >= 0 && c >= 0) { hdr = i; cols = { s, g, c }; }
    }
    if (hdr < 0) { cols = { s: 0, g: 1, c: 2 }; }
    let skipped = 0;
    for (let i = hdr + 1; i < rows.length; i++) {
      const r = rows[i];
      const sample = (r[cols.s] || "").trim(), gene = (r[cols.g] || "").trim();
      let raw = (r[cols.c] || "").trim();
      if (!sample || !gene) { skipped++; continue; }
      if (raw === "") { skipped++; continue; }                       // a well with no call at all
      if (delim !== "," && /^\d+,\d+$/.test(raw)) raw = raw.replace(",", ".");   // decimal comma
      const ct = Number(raw);
      if (raw !== "" && isFinite(ct) && !/^[+-]?inf/i.test(raw)) {
        res.wells.push({ sample, gene, ct, undetermined: false, line: i + 1 });
      } else if (RE_UNDET.test(raw)) {
        res.wells.push({ sample, gene, ct: NaN, undetermined: true, line: i + 1 });
      } else if (hdr < 0 && i === 0) {
        // A header-less paste may still start with column titles: ignore that one line.
      } else {
        skipped++;
      }
    }
    if (skipped) warnings.push(skipped + " row" + (skipped === 1 ? "" : "s") + " had no sample, target or readable Ct and were skipped.");
    for (const w of res.wells) {
      if (!res.genes.includes(w.gene)) res.genes.push(w.gene);
      if (!res.samples.includes(w.sample)) res.samples.push(w.sample);
    }
    if (!res.wells.length) warnings.push("No Ct wells found. Paste columns named Sample, Target and Ct (or Cq).");
    return res;
  }

  // ---------- replicate QC ----------

  /** Wells grouped by sample and gene, in order of first appearance: [{sample, gene, idx:[well index]}]. */
  function groupWells(wells) {
    const map = new Map(), out = [];
    wells.forEach((w, i) => {
      const k = w.sample + "\u0000" + w.gene;
      if (!map.has(k)) { const g = { sample: w.sample, gene: w.gene, idx: [] }; map.set(k, g); out.push(g); }
      map.get(k).idx.push(i);
    });
    return out;
  }

  const usable = (w) => isFinite(w.ct);

  /**
   * The wells to drop so that a replicate group is trustworthy: every Undetermined well and every
   * Ct above `ctMax`, plus one outlier if (and only if) removing it brings the spread back under
   * `sdMax`. Returns {undetermined, high, outlier} as arrays of well indices.
   */
  function suggestExclusions(wells, opts) {
    opts = opts || {};
    const sdMax = opts.sdMax === undefined ? SD_MAX : opts.sdMax;
    const ctMax = opts.ctMax === undefined ? CT_MAX : opts.ctMax;
    const out = { undetermined: [], high: [], outlier: [] };
    for (const g of groupWells(wells)) {
      let live = [];
      for (const i of g.idx) {
        if (!usable(wells[i])) out.undetermined.push(i);
        else if (wells[i].ct > ctMax) out.high.push(i);
        else live.push(i);
      }
      if (live.length >= 3 && sd(live.map((i) => wells[i].ct)) > sdMax) {
        // The well whose removal leaves the tightest group is the outlier candidate.
        let best = -1, bestSd = Infinity;
        for (const i of live) {
          const s = sd(live.filter((j) => j !== i).map((j) => wells[j].ct));
          if (s < bestSd) { bestSd = s; best = i; }
        }
        if (bestSd <= sdMax) out.outlier.push(best);
      }
    }
    return out;
  }

  /**
   * Per-group QC over the wells that are still included. Each entry:
   * {sample, gene, n, mean, sd, flags: [...], status}; flags are "undetermined", "high" or "spread".
   * `excluded` is a Set of well indices the user (or the one-click button) has removed.
   */
  function qcGroups(wells, excluded, opts) {
    opts = opts || {};
    const sdMax = opts.sdMax === undefined ? SD_MAX : opts.sdMax;
    const ctMax = opts.ctMax === undefined ? CT_MAX : opts.ctMax;
    excluded = excluded || new Set();
    return groupWells(wells).map((g) => {
      const kept = g.idx.filter((i) => !excluded.has(i));
      const flags = [];
      if (kept.some((i) => !usable(wells[i]))) flags.push("undetermined");
      const cts = kept.filter((i) => usable(wells[i])).map((i) => wells[i].ct);
      if (cts.some((v) => v > ctMax)) flags.push("high");
      const s = sd(cts);
      if (cts.length > 1 && s > sdMax) flags.push("spread");
      return { sample: g.sample, gene: g.gene, idx: g.idx, n: cts.length, mean: cts.length ? mean(cts) : NaN, sd: s, flags };
    });
  }

  // ---------- relative quantification ----------

  /**
   * Relative expression of every target gene in every sample.
   *
   * opts: {refs: [gene...], calibrator: sample, efficiency: {gene: E}, excluded: Set of well indices}
   * Returns {rows, skipped, calibrator, refs, targets, effRefLabel}. A row is
   * {sample, gene, n, ctMean, ctSd, refCt, dCt, ddCt, fold, foldLow, foldHigh, isCalibrator}; dCt, ddCt
   * and the fold are in effective cycles, so with every E = 2 they are the textbook values.
   */
  function analyze(wells, opts) {
    const refs = (opts.refs || []).slice();
    const eff = opts.efficiency || {};
    const excluded = opts.excluded || new Set();
    const E = (g) => { const e = Number(eff[g]); return isFinite(e) && e > 1 && e <= 3 ? e : 2; };
    const k = (g) => Math.log2(E(g));

    // Effective-cycle replicates per sample and gene.
    const data = new Map();   // sample -> gene -> [effective Ct]
    wells.forEach((w, i) => {
      if (excluded.has(i) || !usable(w)) return;
      if (!data.has(w.sample)) data.set(w.sample, new Map());
      const m = data.get(w.sample);
      if (!m.has(w.gene)) m.set(w.gene, []);
      m.get(w.gene).push(w.ct * k(w.gene));
    });
    const samples = [], genes = [];
    for (const w of wells) {
      if (!samples.includes(w.sample)) samples.push(w.sample);
      if (!genes.includes(w.gene)) genes.push(w.gene);
    }
    const targets = genes.filter((g) => !refs.includes(g));
    const skipped = [];
    const result = { rows: [], skipped, calibrator: opts.calibrator, refs, targets };
    if (!refs.length) { skipped.push("Select at least one reference gene."); return result; }

    // Normalisation factor per sample: geometric mean of the reference quantities 2^(-Ct') equals
    // 2^(-mean of Ct'), so the reference enters as one effective Ct.
    const ref = new Map();    // sample -> {ct, sd}
    for (const s of samples) {
      const parts = refs.map((g) => (data.get(s) && data.get(s).get(g)) || []);
      if (parts.some((p) => !p.length)) {
        skipped.push(s + ": no usable Ct for " + refs.filter((g, i) => !parts[i].length).join(", ") + ".");
        continue;
      }
      const ct = mean(parts.map(mean));
      // The reference is the mean of the per-gene means, so its spread is that of an average.
      const spread = Math.sqrt(parts.reduce((a, p) => a + sd(p) * sd(p), 0)) / parts.length;
      ref.set(s, { ct, sd: spread });
    }

    const calibrator = opts.calibrator;
    for (const g of targets) {
      const calT = data.get(calibrator) && data.get(calibrator).get(g);
      const calR = ref.get(calibrator);
      const dCal = calT && calT.length && calR ? mean(calT) - calR.ct : NaN;
      if (!isFinite(dCal)) skipped.push(g + ": the calibrator " + calibrator + " has no usable Ct for it or for the reference.");
      for (const s of samples) {
        const t = data.get(s) && data.get(s).get(g), r = ref.get(s);
        if (!t || !t.length || !r) continue;
        const dCt = mean(t) - r.ct;
        const row = { sample: s, gene: g, n: t.length, ctMean: mean(t) / k(g), ctSd: sd(t) / k(g),
          refCt: r.ct, dCt, ddCt: NaN, fold: NaN, foldLow: NaN, foldHigh: NaN, isCalibrator: s === calibrator };
        if (isFinite(dCal)) {
          row.ddCt = dCt - dCal;
          row.fold = Math.pow(2, -row.ddCt);
          // Livak & Schmittgen: the range comes from the sample's own dCt spread; the calibrator is
          // the fixed point and carries no error of its own (so its fold is exactly 1, no bar).
          const err = row.isCalibrator ? 0 : Math.sqrt(sd(t) * sd(t) + r.sd * r.sd);
          row.foldLow = Math.pow(2, -(row.ddCt + err));
          row.foldHigh = Math.pow(2, -(row.ddCt - err));
        }
        result.rows.push(row);
      }
    }
    return result;
  }

  // ---------- output ----------

  const fmt = (v, d) => (isFinite(v) ? v.toFixed(d === undefined ? 3 : d) : "");
  const csvCell = (v) => { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

  /** The result table as CSV text, one row per sample and target gene. */
  function toCSV(res, efficiency) {
    const eff = efficiency || {};
    const head = ["Sample", "Gene", "n", "Mean Ct", "SD Ct", "Reference Ct (effective)", "dCt", "ddCt", "Fold change 2^(-ddCt)",
      "Fold low", "Fold high", "Efficiency E"];
    const lines = [head.join(",")];
    for (const r of res.rows) {
      lines.push([r.sample, r.gene, r.n, fmt(r.ctMean), fmt(r.ctSd), fmt(r.refCt), fmt(r.dCt), fmt(r.ddCt), fmt(r.fold, 4),
        fmt(r.foldLow, 4), fmt(r.foldHigh, 4), eff[r.gene] || 2].map(csvCell).join(","));
    }
    return lines.join("\n") + "\n";
  }

  /** Example data: three samples, two reference genes, two targets, with one outlier well and one Undetermined. */
  const EXAMPLE = [
    "Sample\tTarget\tCt",
    ...[["Control", [24.12, 24.25, 24.08], [30.2, 30.1, 30.3], [18.05, 18.12, 18.01], [21.4, 21.5, 21.45]],
      ["Drug A", [21.3, 21.42, 21.25], [28.1, 28.2, 28.15], [18.1, 18.08, 18.15], [21.5, 21.38, 21.42]],
      ["Drug B", [22.8, 22.9, 24.6], [29.9, 29.85, "Undetermined"], [18.2, 18.15, 18.22], [21.6, 21.55, 21.62]]]
      .flatMap(([s, a, b, c, d]) => [["GENE1", a], ["GENE2", b], ["GAPDH", c], ["ACTB", d]]
        .flatMap(([g, cts]) => cts.map((v) => s + "\t" + g + "\t" + v))),
  ].join("\n");

  XK.qpcrCalc = { SD_MAX, CT_MAX, parseCtTable, groupWells, suggestExclusions, qcGroups, analyze, geoMean, mean, sd, median, toCSV, EXAMPLE };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.qpcrCalc;
})(typeof globalThis !== "undefined" ? globalThis : this);
