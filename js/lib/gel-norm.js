/* Blot band normalisation for the gel densitometry tool: pure functions, no DOM.
   One row per band: Sample, Group, Protein, Intensity, Background.
   For each lane (sample):
     net intensity    = intensity - background                      (background blank = 0)
     ratio            = net(target) / net(loading control)           (same lane)
     fold change      = ratio / mean(ratio of the control group)     (control group mean = 1.00)
   Each group then reports mean, SD (n - 1), SEM = SD / sqrt(n) and n of the fold changes.
   Nothing here segments bands from an image: the intensities are values the user measured. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const HEADER = ["Sample", "Group", "Protein", "Intensity", "Background"];

  /** Simulated sample blot: 3 biological replicates x 3 conditions, three bands per lane. Not a measurement. */
  const SAMPLE_ROWS = (() => {
    const lanes = [
      ["Lane 1", "Control", 41200, 850, 22100, 700, 9400, 620],
      ["Lane 2", "Control", 39800, 830, 20900, 690, 8700, 600],
      ["Lane 3", "Control", 42600, 870, 23000, 710, 10100, 640],
      ["Lane 4", "Drug A", 40500, 840, 21600, 700, 3900, 610],
      ["Lane 5", "Drug A", 41800, 860, 22300, 720, 3300, 590],
      ["Lane 6", "Drug A", 39200, 820, 20400, 680, 3100, 600],
      ["Lane 7", "Drug B", 40900, 850, 21200, 700, 15200, 630],
      ["Lane 8", "Drug B", 42100, 880, 22700, 730, 16800, 650],
      ["Lane 9", "Drug B", 38900, 810, 20100, 670, 13400, 600],
    ];
    const out = [];
    for (const [s, g, gi, gb, ti, tb, pi, pb] of lanes) {
      out.push([s, g, "p-AKT", pi, pb], [s, g, "Total AKT", ti, tb], [s, g, "GAPDH", gi, gb]);
    }
    return out;
  })();
  const SAMPLE_TEXT = SAMPLE_ROWS.map((r) => r.join("\t")).join("\n");

  /** Split a pasted line on tabs, else commas, else runs of two or more spaces. */
  function splitLine(line) {
    const t = line.trim();
    if (t.indexOf("\t") >= 0) return line.split("\t").map((c) => c.trim());
    if (t.indexOf(",") >= 0) return t.split(",").map((c) => c.trim());
    return t.split(/\s{2,}/).map((c) => c.trim());
  }

  /** Read the table. A line is a band when its fourth cell is a number, so a header line is dropped without matching words. */
  function parse(text) {
    const rows = [];
    let skipped = 0;
    for (const line of String(text || "").split(/\r?\n/)) {
      if (!line.trim()) continue;
      const c = splitLine(line);
      const intensity = c.length >= 4 && c[3] !== "" ? Number(c[3]) : NaN;
      if (c.length < 4 || !isFinite(intensity)) { skipped++; continue; }
      const bgRaw = c[4] === undefined || c[4] === "" ? 0 : Number(c[4]);
      rows.push({ sample: c[0], group: c[1], protein: c[2], intensity, background: isFinite(bgRaw) ? bgRaw : 0, bgBad: !isFinite(bgRaw) });
    }
    return { rows, skipped };
  }

  /** Mean, sample SD (n - 1), SEM and n. SD and SEM are null for a single value, where they do not exist. */
  function stats(xs) {
    const n = xs.length;
    if (!n) return { mean: NaN, sd: null, sem: null, n: 0 };
    const mean = xs.reduce((a, b) => a + b, 0) / n;
    if (n < 2) return { mean, sd: null, sem: null, n };
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1));
    return { mean, sd, sem: sd / Math.sqrt(n), n };
  }

  /** The housekeeping-looking protein among the names, or the last one listed. */
  function guessLoading(proteins) {
    const hit = proteins.find((p) => /gapdh|actin|tubulin|vinculin|hsp90|lamin|histone|total protein|ponceau|stain/i.test(p));
    return hit || proteins[proteins.length - 1] || "";
  }

  /**
   * rows: parse().rows. opts: {loading, targets (default every other protein), control (default the first group)}.
   * Returns {error} or {proteins, groups, loading, control, targets, lanes, bands, warnings}.
   */
  function normalize(rows, opts) {
    opts = opts || {};
    if (!rows || !rows.length) return { error: "Paste at least one lane with a target and a loading control." };
    const proteins = [], groups = [], samples = [];
    const lane = {};
    for (const r of rows) {
      if (!r.sample || !r.group || !r.protein) return { error: "Every band needs a sample, a group and a protein name." };
      if (r.bgBad) return { error: "The background for " + r.sample + " / " + r.protein + " is not a number." };
      if (!proteins.includes(r.protein)) proteins.push(r.protein);
      if (!groups.includes(r.group)) groups.push(r.group);
      let L = lane[r.sample];
      if (!L) { L = lane[r.sample] = { sample: r.sample, group: r.group, bands: {} }; samples.push(r.sample); }
      if (L.group !== r.group) return { error: "Sample " + r.sample + " is listed under two groups (" + L.group + " and " + r.group + ")." };
      if (L.bands[r.protein]) return { error: "Sample " + r.sample + " has two rows for " + r.protein + "." };
      L.bands[r.protein] = { intensity: r.intensity, background: r.background, net: r.intensity - r.background };
    }
    const loading = proteins.includes(opts.loading) ? opts.loading : guessLoading(proteins);
    const control = groups.includes(opts.control) ? opts.control : groups[0];
    const targets = (opts.targets || proteins.filter((p) => p !== loading)).filter((p) => p !== loading && proteins.includes(p));
    if (proteins.length < 2) return { error: "Add at least two proteins: a target and a loading control." };
    if (!targets.length) return { error: "Tick at least one target protein other than the loading control." };

    const warnings = [];
    const lanes = samples.map((s) => lane[s]);
    for (const L of lanes) {
      const ld = L.bands[loading];
      L.loading = ld ? ld.net : null;
      L.targets = {};
      if (!ld) { warnings.push("Sample " + L.sample + " has no " + loading + " band, so it is left out."); continue; }
      if (!(ld.net > 0)) { warnings.push("Sample " + L.sample + ": " + loading + " is zero or below after background subtraction, so its ratios are undefined."); continue; }
      for (const t of targets) {
        const b = L.bands[t];
        if (!b) { warnings.push("Sample " + L.sample + " has no " + t + " band."); continue; }
        if (!(b.net > 0)) { warnings.push("Sample " + L.sample + ": " + t + " is zero or below after background subtraction, so it is left out."); continue; }
        L.targets[t] = { net: b.net, ratio: b.net / ld.net, fold: null };
      }
    }

    const out = [];
    for (const t of targets) {
      const ctrlRatios = lanes.filter((L) => L.group === control && L.targets[t]).map((L) => L.targets[t].ratio);
      if (!ctrlRatios.length) { warnings.push("No usable " + t + " ratio in the control group " + control + ", so " + t + " is not reported."); continue; }
      const controlMean = stats(ctrlRatios).mean;
      for (const L of lanes) if (L.targets[t]) L.targets[t].fold = L.targets[t].ratio / controlMean;
      const gs = groups.map((g) => {
        const ls = lanes.filter((L) => L.group === g && L.targets[t]);
        const values = ls.map((L) => L.targets[t].fold);
        return Object.assign({ name: g, values, ratios: ls.map((L) => L.targets[t].ratio), samples: ls.map((L) => L.sample) }, stats(values));
      }).filter((g) => g.n > 0);
      out.push({ protein: t, controlMean, groups: gs });
    }
    if (!out.length) return { error: warnings[0] || "Nothing could be normalised." };
    return { proteins, groups, loading, control, targets: out, lanes, warnings };
  }

  const r6 = (v) => (isFinite(v) ? +Number(v).toPrecision(8) : "");

  /** Source Data rows: every band as entered, with net intensity, the lane's loading control, ratio and fold change. */
  function sourceRows(res) {
    const rows = [];
    for (const L of res.lanes) {
      for (const p of res.proteins) {
        const b = L.bands[p];
        if (!b) continue;
        const t = L.targets && L.targets[p];
        const isLoad = p === res.loading;
        rows.push([L.sample, L.group, p, isLoad ? "loading control" : t ? "target" : "not used", b.intensity, b.background, r6(b.net),
          isLoad ? "" : r6(L.loading === null ? NaN : L.loading), t ? r6(t.ratio) : "", t ? r6(t.fold) : ""]);
      }
    }
    return rows;
  }
  const SOURCE_COLUMNS = ["Sample", "Group", "Protein", "Role", "Raw_Intensity", "Background", "Net_Intensity", "Loading_Control_Net", "Target_Over_Loading", "Fold_Change_vs_Control"];

  /** Test-ready datasets (one per target): replicate fold changes by group. Needs XK.pipeData (pipe-payloads.js). */
  function datasets(res, only) {
    return res.targets.filter((t) => !only || t.protein === only).map((t) => ({
      label: t.protein + " / " + res.loading + ", fold vs " + res.control,
      yLabel: t.protein + " / " + res.loading + " (fold vs " + res.control + ")", unit: "fold",
      groups: t.groups.map((g) => ({ name: g.name, values: g.values.slice() })) }));
  }
  /** The payload for the Stat Test or the bar plot, or null when no group has replicates. */
  function toPayload(res, only) {
    const P = XK.pipeData;
    if (!P || !res || res.error) return null;
    const p = P.fromGroupDatasets(datasets(res, only), { note: "Each value is one lane: background-subtracted target over " + res.loading + ", divided by the mean ratio of " + res.control + "." });
    return p ? Object.assign(p, { units: { values: "fold" } }) : null;
  }

  // ---------- Lane profile: band integration with a background model ----------
  const clampIdx = (i, n) => Math.max(0, Math.min(n - 1, i));

  /** Parse a pasted lane profile: numbers separated by newlines, commas, tabs or spaces (with two columns, position and value, the last one is the value). */
  function parseProfile(text) {
    const out = [];
    for (const line of String(text || "").split(/\r?\n/)) {
      const t = line.trim().split(/[\s,;]+/).filter(Boolean);
      if (!t.length) continue;
      const v = parseFloat(t[t.length - 1]);
      if (isFinite(v)) out.push(v);
    }
    return out;
  }

  /**
   * Rolling baseline: the morphological opening of the profile (a minimum filter then a maximum filter over a flat
   * window of `win` pixels, the one-dimensional counterpart of a rolling ball) followed by a short moving average.
   * It follows the slowly varying lane background and cannot rise above the profile. win should be wider than the
   * widest band.
   */
  function rollingBaseline(profile, win) {
    const n = profile.length, h = Math.max(1, Math.floor((win || 15) / 2));
    if (!n) return [];
    const ero = profile.map((_, i) => { let m = Infinity; for (let k = i - h; k <= i + h; k++) m = Math.min(m, profile[clampIdx(k, n)]); return m; });
    const open = ero.map((_, i) => { let m = -Infinity; for (let k = i - h; k <= i + h; k++) m = Math.max(m, ero[clampIdx(k, n)]); return m; });
    const sm = Math.max(1, Math.floor(h / 2));
    return open.map((_, i) => { let s = 0, c = 0; for (let k = i - sm; k <= i + sm; k++) { s += open[clampIdx(k, n)]; c++; } return Math.min(profile[i], s / c); });
  }

  /** Local lane background: a straight line between the mean of `edge` pixels just left of the band and just right of it. */
  function localBaseline(profile, lo, hi, edge) {
    const n = profile.length, e = Math.max(1, edge || 3);
    const mean = (a, b) => { let s = 0, c = 0; for (let i = Math.max(0, a); i <= Math.min(n - 1, b); i++) { s += profile[i]; c++; } return c ? s / c : 0; };
    const l = mean(lo - e, lo - 1) || mean(lo, lo + e - 1), r = mean(hi + 1, hi + e) || mean(hi - e + 1, hi);
    const w = hi - lo || 1;
    return profile.map((v, i) => Math.min(v, l + (r - l) * ((i - lo) / w)));
  }

  /**
   * Integrate one band. method "none" (zero background), "local" (line between the band edges) or "rolling".
   * Returns {raw, background, net, baseline} where raw = sum of the profile over [lo, hi], background = sum of the
   * baseline over the same pixels and net = raw - background (never below zero).
   */
  function integrateBand(profile, lo, hi, method, opts) {
    opts = opts || {};
    lo = Math.max(0, Math.floor(lo)); hi = Math.min(profile.length - 1, Math.floor(hi));
    if (!(hi >= lo)) return { error: "The band window is empty." };
    const width = hi - lo + 1;
    const baseline = method === "rolling" ? rollingBaseline(profile, opts.window || Math.max(15, width * 2 + 1))
      : method === "local" ? localBaseline(profile, lo, hi, opts.edge || 3) : profile.map(() => 0);
    let raw = 0, bg = 0;
    for (let i = lo; i <= hi; i++) { raw += profile[i]; bg += Math.min(profile[i], baseline[i]); }
    return { raw, background: bg, net: Math.max(0, raw - bg), baseline, lo, hi };
  }

  /** Simulated lane profile: a sloping background with two Gaussian bands. Not a measurement. */
  const SAMPLE_PROFILE = (() => {
    const out = [];
    for (let i = 0; i < 120; i++) {
      const bg = 900 - 4 * i + 300 * Math.exp(-Math.pow((i - 100) / 18, 2));
      const b1 = 5200 * Math.exp(-Math.pow((i - 38) / 5, 2)), b2 = 2100 * Math.exp(-Math.pow((i - 78) / 5.5, 2));
      out.push(Math.round(bg + b1 + b2 + 40 * Math.sin(i * 1.7)));
    }
    return out;
  })();

  XK.gelNorm = { parseProfile, rollingBaseline, localBaseline, integrateBand, SAMPLE_PROFILE, HEADER, SAMPLE_ROWS, SAMPLE_TEXT, parse, stats, normalize, sourceRows, SOURCE_COLUMNS, datasets, toPayload, guessLoading };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.gelNorm;
})(typeof globalThis !== "undefined" ? globalThis : this);
