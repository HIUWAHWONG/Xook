/*
 * Xook - microplate reader QC and cherry-pick: the pure logic.
 *
 * A 96 (8 x 12) or 384 (16 x 24) well matrix of readings plus a well map (blank, standard with its
 * concentration, control, or a sample label) is blanked, fitted with a linear and a four-parameter
 * logistic (4PL) standard curve, and every sample is read off the curve with replicate CVs. Wells can then
 * be filtered (concentration, signal or QC flag) into a cherry-pick transfer worklist for the robot
 * protocol compiler (schema xook.cherry-pick-worklist/1).
 *
 * Both curves are ordinary unweighted least squares on the blanked signal. A sample outside the signal
 * range of the standards is reported as out of range and is not extrapolated.
 *
 * No DOM here: plain data in, plain data out, tested in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const SCHEMA = "xook.cherry-pick-worklist/1";
  const ROW_LETTERS = "ABCDEFGHIJKLMNOP";
  const FORMATS = { 96: { rows: 8, cols: 12 }, 384: { rows: 16, cols: 24 } };
  const CSV_HEADER = ["Step", "Reagent", "Source_Labware", "Source_Well", "Dest_Labware", "Dest_Well", "Volume_uL", "Mix_Cycles", "Note"];

  const wellName = (r, c) => ROW_LETTERS[r] + (c + 1);
  const fmt = (v) => (typeof v === "number" && isFinite(v) ? String(+v.toPrecision(5)) : "");
  const num = (v) => { const n = parseFloat(String(v == null ? "" : v).trim().replace(",", ".")); return isFinite(n) && /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(String(v).trim().replace(",", ".")) ? n : NaN; };
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const sd = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1)); };
  const median = (a) => { const s = a.slice().sort((x, y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };

  // ---------------------------------------------------------------- reading a pasted matrix
  function splitLine(line) {
    const d = line.indexOf("\t") >= 0 ? "\t" : (line.indexOf(";") >= 0 ? ";" : (line.indexOf(",") >= 0 ? "," : null));
    return (d ? line.split(d) : line.trim().split(/\s+/)).map((c) => c.trim().replace(/^"|"$/g, ""));
  }
  /** True when every line starts with its own row letter (A, B, C, ...): a first column of row labels, not data. */
  function hasRowLetters(g) {
    return g.length >= 2 && g.every((r, i) => r.length > 1 && String(r[0]).toUpperCase() === ROW_LETTERS[i]);
  }
  function gridOf(text) {
    return String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim()).map(splitLine);
  }

  /**
   * Readings as {format, values[r][c] (number or null)}. Accepts a bare grid, a grid with a header row of
   * column numbers and/or a first column of row letters, and a partly filled plate (padded to 96 or 384).
   */
  function parseMatrix(text) {
    let g = gridOf(text);
    const errors = [];
    if (!g.length) return { format: 96, values: [], errors: ["Paste the plate readings: 8 rows of 12 values (96-well) or 16 rows of 24 (384-well)."] };
    // header row of column numbers (1, 2, 3, ...)
    const isHeader = (cells) => { const nums = cells.filter((c) => c !== "").map((c) => num(c)); return nums.length >= 6 && nums.every((n, i) => n === i + 1); };
    if (isHeader(g[0])) g = g.slice(1);
    // row letters in the first column
    if (hasRowLetters(g)) g = g.map((r) => r.slice(1));
    const width = g.reduce((m, r) => Math.max(m, r.length), 0);
    const format = g.length <= 8 && width <= 12 ? 96 : (g.length <= 16 && width <= 24 ? 384 : 0);
    if (!format) return { format: 96, values: [], errors: ["That grid is " + g.length + " rows by " + width + " columns; a plate is 8 \u00d7 12 or 16 \u00d7 24."] };
    const f = FORMATS[format], values = [];
    let bad = 0;
    for (let r = 0; r < f.rows; r++) {
      const row = [];
      for (let c = 0; c < f.cols; c++) {
        const raw = g[r] && g[r][c] !== undefined ? g[r][c] : "";
        const n = raw === "" ? NaN : num(raw);
        if (raw !== "" && !isFinite(n)) bad++;
        row.push(isFinite(n) ? n : null);
      }
      values.push(row);
    }
    if (bad) errors.push(bad + " cell" + (bad === 1 ? "" : "s") + " (such as OVRFLW) could not be read as numbers and " + (bad === 1 ? "is" : "are") + " left out.");
    return { format, values, errors };
  }

  // ---------------------------------------------------------------- the well map
  const BLANK_WORDS = /^(b|blank|blk)$/i, CONTROL_WORDS = /^(c|ctrl|control|neg|pos|nc|pc)$/i;
  /**
   * Well map text in the same shape as the readings. A cell is B or Blank (blank), a number (a standard of
   * that concentration), Ctrl or Control (a control), any other text (a sample; wells sharing the text are
   * replicates), or empty (ignored). Returns {wells: {A1: {type, label, conc}}, errors}.
   */
  function parseMap(text, format) {
    let g = gridOf(text);
    const f = FORMATS[format] || FORMATS[96], wells = {}, errors = [];
    if (g.length && g.length > f.rows + 1) errors.push("The map has more rows than the plate; extra rows are ignored.");
    // the same optional header row and row letters as the readings
    if (g.length && g[0].filter((c) => c !== "").length >= 6 && g[0].filter((c) => c !== "").every((c, i) => num(c) === i + 1) && g.length > f.rows) g = g.slice(1);
    if (hasRowLetters(g)) g = g.map((r) => r.slice(1));
    for (let r = 0; r < f.rows; r++) {
      for (let c = 0; c < f.cols; c++) {
        const raw = g[r] && g[r][c] !== undefined ? String(g[r][c]).trim() : "";
        if (!raw) continue;
        const n = num(raw);
        if (BLANK_WORDS.test(raw)) wells[wellName(r, c)] = { type: "blank", label: "Blank", conc: null };
        else if (isFinite(n)) wells[wellName(r, c)] = { type: "standard", label: "Standard " + fmt(n), conc: n };
        else if (CONTROL_WORDS.test(raw) || /^(control|ctrl)\b/i.test(raw)) wells[wellName(r, c)] = { type: "control", label: /^(c|ctrl)$/i.test(raw) ? "Control" : raw, conc: null };
        else wells[wellName(r, c)] = { type: "sample", label: raw, conc: null };
      }
    }
    return { wells, errors };
  }

  /**
   * A well map text from a plate map designer plate ({format, wells: {A1: {label, kind, conc}}}): blanks become B,
   * positive and negative controls become Control, a labelled standard with a concentration becomes its number,
   * and every other well keeps its label.
   */
  function mapFromPlate(plate) {
    const f = FORMATS[plate && plate.format] || FORMATS[96], lines = [];
    for (let r = 0; r < f.rows; r++) {
      const cells = [];
      for (let c = 0; c < f.cols; c++) {
        const w = plate && plate.wells && plate.wells[wellName(r, c)];
        let t = "";
        if (w && (w.volUl === undefined || w.volUl > 0)) {
          if (w.kind === "blank") t = "B";
          else if (w.kind === "positive" || w.kind === "negative") t = "Control";
          else if (/std|standard/i.test(w.label || "") && w.conc !== null && w.conc !== undefined) t = String(+Number(w.conc).toPrecision(8));
          else t = String(w.label || "Sample").replace(/[\t\n]/g, " ");
        }
        cells.push(t);
      }
      lines.push(cells.join("\t"));
    }
    return lines.join("\n");
  }

  // ---------------------------------------------------------------- curve fitting
  /** Ordinary least squares y = slope*x + intercept. */
  function linearFit(xs, ys) {
    const n = xs.length;
    if (n < 2) return null;
    const mx = mean(xs), my = mean(ys);
    let sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) * (xs[i] - mx); sxy += (xs[i] - mx) * (ys[i] - my); syy += (ys[i] - my) * (ys[i] - my); }
    if (!(sxx > 0)) return null;
    const slope = sxy / sxx, intercept = my - slope * mx;
    const sse = ys.reduce((s, y, i) => s + (y - (slope * xs[i] + intercept)) * (y - (slope * xs[i] + intercept)), 0);
    return { model: "linear", slope, intercept, r2: syy > 0 ? 1 - sse / syy : 1, n, sse };
  }
  const linearPredict = (f, x) => f.slope * x + f.intercept;
  function linearInverse(f, y) { return f.slope !== 0 ? (y - f.intercept) / f.slope : null; }

  /** y = d + (a - d) / (1 + (x / c)^b); a is the signal at zero concentration, d at infinite concentration. */
  function fourPLPredict(p, x) {
    if (x <= 0) return p.b > 0 ? p.a : p.d;
    return p.d + (p.a - p.d) / (1 + Math.pow(x / p.c, p.b));
  }
  function solve(A, b) {
    const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
    for (let i = 0; i < n; i++) {
      let piv = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
      if (Math.abs(M[piv][i]) < 1e-300) return null;
      [M[i], M[piv]] = [M[piv], M[i]];
      for (let r = i + 1; r < n; r++) { const k = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= k * M[i][c]; }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let c = i + 1; c < n; c++) s -= M[i][c] * x[c]; x[i] = s / M[i][i]; }
    return x.every(isFinite) ? x : null;
  }
  // theta = [a, b, ln c, d]
  const thetaP = (t) => ({ a: t[0], b: t[1], c: Math.exp(t[2]), d: t[3] });
  function sseOf(t, xs, ys) { const p = thetaP(t); let s = 0; for (let i = 0; i < xs.length; i++) { const e = ys[i] - fourPLPredict(p, xs[i]); s += e * e; } return isFinite(s) ? s : Infinity; }

  /** Levenberg-Marquardt from one start; returns {theta, sse}. */
  function lm(t0, xs, ys) {
    let t = t0.slice(), lambda = 1e-3, sse = sseOf(t, xs, ys);
    for (let it = 0; it < 200; it++) {
      const J = [], res = [];
      for (let i = 0; i < xs.length; i++) {
        const row = [];
        for (let k = 0; k < 4; k++) {
          const h = Math.max(1e-6, Math.abs(t[k]) * 1e-6), tp = t.slice(); tp[k] += h;
          row.push((fourPLPredict(thetaP(tp), xs[i]) - fourPLPredict(thetaP(t), xs[i])) / h);
        }
        J.push(row); res.push(ys[i] - fourPLPredict(thetaP(t), xs[i]));
      }
      const JTJ = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], JTr = [0, 0, 0, 0];
      for (let i = 0; i < xs.length; i++) for (let a = 0; a < 4; a++) { JTr[a] += J[i][a] * res[i]; for (let b = 0; b < 4; b++) JTJ[a][b] += J[i][a] * J[i][b]; }
      let improved = false;
      for (let tries = 0; tries < 12; tries++) {
        const A = JTJ.map((r, i) => r.map((v, j) => (i === j ? v * (1 + lambda) + 1e-12 : v)));
        const dx = solve(A, JTr);
        if (!dx) { lambda *= 10; continue; }
        const tn = t.map((v, i) => v + dx[i]);
        tn[1] = clampB(tn[1]);
        const sn = sseOf(tn, xs, ys);
        if (sn < sse) { const rel = (sse - sn) / (sse + 1e-300); t = tn; sse = sn; lambda = Math.max(lambda / 5, 1e-9); improved = true; if (rel < 1e-12) return { theta: t, sse }; break; }
        lambda *= 5;
      }
      if (!improved) break;
    }
    return { theta: t, sse };
  }
  const clampB = (b) => Math.max(-20, Math.min(20, b));

  /** Four-parameter logistic fit of the standards. Needs at least 5 points (4 distinct concentrations above zero). */
  function fourPLFit(xs, ys) {
    const pos = xs.filter((x) => x > 0);
    if (xs.length < 5 || new Set(pos).size < 4) return null;
    const lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys), span = hi - lo || 1;
    const order = xs.map((x, i) => i).sort((i, j) => xs[i] - xs[j]);
    const rising = ys[order[order.length - 1]] > ys[order[0]];
    const gm = Math.exp(mean(pos.map(Math.log)));
    const starts = [];
    [0.6, 1, 1.6, 2.5].forEach((b) => [1, 0.3, 3].forEach((cm) => {
      const a = rising ? lo - 0.02 * span : hi + 0.02 * span, d = rising ? hi + 0.1 * span : lo - 0.1 * span;
      starts.push([a, rising ? b : b, Math.log(gm * cm), d]);
    }));
    let best = null;
    starts.forEach((s) => { const r = lm(s, xs, ys); if (!best || r.sse < best.sse) best = r; });
    if (!best || !isFinite(best.sse)) return null;
    const p = thetaP(best.theta), my = mean(ys);
    const syy = ys.reduce((s, y) => s + (y - my) * (y - my), 0);
    return { model: "4pl", a: p.a, b: p.b, c: p.c, d: p.d, r2: syy > 0 ? 1 - best.sse / syy : 1, n: xs.length, sse: best.sse };
  }
  /** Concentration for a signal, or null when the signal is outside the asymptotes. */
  function fourPLInverse(p, y) {
    const num_ = p.a - p.d, den = y - p.d;
    if (den === 0 || num_ / den - 1 <= 0 || !isFinite(num_ / den)) return null;
    const x = p.c * Math.pow(num_ / den - 1, 1 / p.b);
    return isFinite(x) && x >= 0 ? x : null;
  }

  // ---------------------------------------------------------------- analysis
  /**
   * values: parseMatrix().values; wells: parseMap().wells; opts: {model: "linear" | "4pl" | "none", cvLimit (%), recoveryLow, recoveryHigh}.
   * Returns {blank, standards, fits, model, wells, samples, controls, qc, notes}.
   */
  function analyze(values, wells, opts) {
    opts = opts || {};
    const cvLimit = opts.cvLimit > 0 ? opts.cvLimit : 15, recLo = opts.recoveryLow || 80, recHi = opts.recoveryHigh || 120;
    const notes = [];
    // Wells the user clicked out of the plate view are treated as unread: they drive no blank, curve or group.
    const excludedSet = new Set(opts.excluded || []);
    const raw = (name) => { if (excludedSet.has(name)) return null; const m = /^([A-P])(\d+)$/.exec(name); const v = m && values[ROW_LETTERS.indexOf(m[1])] && values[ROW_LETTERS.indexOf(m[1])][+m[2] - 1]; return typeof v === "number" ? v : null; };
    const names = Object.keys(wells).sort((a, b) => ROW_LETTERS.indexOf(a[0]) - ROW_LETTERS.indexOf(b[0]) || parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10));
    const missing = names.filter((n) => raw(n) === null && !excludedSet.has(n));
    const excludedMapped = names.filter((n) => excludedSet.has(n));
    if (excludedMapped.length) notes.push(excludedMapped.length + " well" + (excludedMapped.length === 1 ? " is" : "s are") + " excluded by you (" + excludedMapped.slice(0, 6).join(", ") + (excludedMapped.length > 6 ? ", \u2026" : "") + ") and left out of the blank, curve and groups; the readings you pasted are unchanged.");
    if (missing.length) notes.push(missing.length + " mapped well" + (missing.length === 1 ? " has" : "s have") + " no reading and " + (missing.length === 1 ? "is" : "are") + " left out (" + missing.slice(0, 4).join(", ") + (missing.length > 4 ? ", \u2026" : "") + ").");
    const used = names.filter((n) => raw(n) !== null);

    const blankVals = used.filter((n) => wells[n].type === "blank").map(raw);
    const blank = blankVals.length ? mean(blankVals) : 0;
    if (!blankVals.length) notes.push("No blank wells are mapped, so no blank is subtracted.");
    const sig = (n) => raw(n) - blank;

    // standards: one point per well, replicates grouped for the table
    const stdWells = used.filter((n) => wells[n].type === "standard");
    const xs = stdWells.map((n) => wells[n].conc), ys = stdWells.map(sig);
    const byConc = {};
    stdWells.forEach((n) => { (byConc[wells[n].conc] = byConc[wells[n].conc] || []).push(n); });
    const fits = { linear: xs.length >= 2 ? linearFit(xs, ys) : null, "4pl": fourPLFit(xs, ys) };
    if (stdWells.length && stdWells.length < 5) notes.push("Only " + stdWells.length + " standard well" + (stdWells.length === 1 ? "" : "s") + " are mapped; a 4PL fit needs at least 5 points over 4 concentrations.");
    const chosen = opts.model === "none" ? "none" : (opts.model === "4pl" || opts.model === "linear" ? opts.model : (fits["4pl"] ? "4pl" : "linear"));
    const fit = chosen === "none" ? null : fits[chosen];
    if (chosen !== "none" && !fit) notes.push(chosen === "4pl" ? "The 4PL fit needs at least 5 standard wells over 4 concentrations above zero; showing signals only." : "The linear fit needs at least 2 standard concentrations; showing signals only.");
    const toConc = (y) => (!fit ? null : (fit.model === "linear" ? linearInverse(fit, y) : fourPLInverse(fit, y)));
    const sigLo = ys.length ? Math.min.apply(null, ys) : 0, sigHi = ys.length ? Math.max.apply(null, ys) : 0;
    const concOf = (y) => {
      if (!fit) return { conc: null, inRange: null };
      if (!(y >= sigLo - 1e-12 && y <= sigHi + 1e-12)) return { conc: null, inRange: false };
      const c = toConc(y);
      return { conc: c, inRange: c !== null };
    };

    const standards = Object.keys(byConc).map(Number).sort((a, b) => a - b).map((c) => {
      const ws = byConc[c], s = ws.map(sig), m = mean(s), back = fit ? toConc(m) : null;
      const rec = back !== null && c > 0 ? 100 * back / c : null;
      return { conc: c, wells: ws, signal: m, sd: sd(s), cv: m > 0 ? 100 * sd(s) / m : null, back, recovery: rec, recoveryFlag: rec !== null && (rec < recLo || rec > recHi) };
    });

    // every non-blank, non-standard well: signal, concentration, replicate statistics and flags
    const groups = {};
    used.forEach((n) => { const w = wells[n]; if (w.type === "sample" || w.type === "control") (groups[w.type + "|" + w.label] = groups[w.type + "|" + w.label] || { type: w.type, label: w.label, wells: [] }).wells.push(n); });
    const wellRes = {}, samples = [], controls = [];
    Object.keys(groups).forEach((k) => {
      const g = groups[k], s = g.wells.map(sig), m = mean(s), dev = sd(s), cv = Math.abs(m) > 1e-12 ? 100 * dev / Math.abs(m) : null;
      const highCV = g.wells.length > 1 && cv !== null && cv > cvLimit;
      // With 3 or more replicates the well furthest from the median is named as the outlier.
      let outlier = null;
      if (highCV && g.wells.length >= 3) { const med = median(s); let worst = -1; s.forEach((v, i) => { const d = Math.abs(v - med); if (d > worst) { worst = d; outlier = g.wells[i]; } }); }
      const concs = [];
      g.wells.forEach((n, i) => {
        const c = concOf(s[i]);
        wellRes[n] = { well: n, type: g.type, label: g.label, raw: raw(n), signal: s[i], conc: c.conc, inRange: c.inRange,
          flags: [].concat(highCV ? ["high CV"] : [], outlier === n ? ["outlier"] : [], c.inRange === false ? ["out of range"] : []),
          // With 3 or more replicates only the outlier is picked; with 2 there is no telling which one is wrong, so both are.
          pick: outlier === n || c.inRange === false || (highCV && g.wells.length < 3) };
        if (c.conc !== null) concs.push(c.conc);
      });
      const row = { type: g.type, label: g.label, wells: g.wells, n: g.wells.length, signal: m, sd: dev, cv, conc: concs.length ? mean(concs) : null, concSd: concs.length > 1 ? sd(concs) : null,
        highCV, outlier, outOfRange: fit ? g.wells.some((n) => wellRes[n].inRange === false) : false };
      (g.type === "sample" ? samples : controls).push(row);
    });
    standards.forEach((st) => st.wells.forEach((n) => { wellRes[n] = { well: n, type: "standard", label: wells[n].label, raw: raw(n), signal: sig(n), conc: wells[n].conc, inRange: true, flags: [],
      // Back-calculated concentration of this one well and its residual against the nominal value (%).
      back: fit ? toConc(sig(n)) : null, residual: fit && toConc(sig(n)) !== null && wells[n].conc > 0 ? 100 * (toConc(sig(n)) - wells[n].conc) / wells[n].conc : null }; }));
    blankVals.length && used.filter((n) => wells[n].type === "blank").forEach((n) => { wellRes[n] = { well: n, type: "blank", label: "Blank", raw: raw(n), signal: sig(n), conc: null, inRange: null, flags: [] }; });

    const qc = { cvLimit, flagged: samples.filter((s) => s.highCV).length, outOfRange: samples.filter((s) => s.outOfRange).length, lowRecovery: standards.filter((s) => s.recoveryFlag).length, blankSd: blankVals.length > 1 ? sd(blankVals) : null };
    return { blank, blankWells: used.filter((n) => wells[n].type === "blank").length, standards, fits, model: chosen, fit, wells: wellRes, samples, controls, qc, notes, sigRange: [sigLo, sigHi] };
  }

  // ---------------------------------------------------------------- cherry-pick
  const MODES = {
    "conc-gt": { label: "Concentration above", basis: "conc", op: ">" },
    "conc-lt": { label: "Concentration below", basis: "conc", op: "<" },
    "signal-gt": { label: "Blanked signal above (e.g. OD600)", basis: "signal", op: ">" },
    "signal-lt": { label: "Blanked signal below", basis: "signal", op: "<" },
    flagged: { label: "Flagged outliers (outlier well, high-CV pair, out of range)", basis: "flags", op: "" },
  };
  /**
   * Sample wells that pass a filter, in plate order (A1, A2, ... or column by column).
   * f: {mode, threshold, byColumn}. Wells with no concentration never pass a concentration filter.
   */
  function pickWells(result, f) {
    const m = MODES[f && f.mode];
    if (!m) return [];
    const thr = num(f.threshold);
    if (m.basis !== "flags" && !isFinite(thr)) return [];
    const list = Object.keys(result.wells).map((n) => result.wells[n]).filter((w) => w.type === "sample");
    const pass = list.filter((w) => {
      if (m.basis === "flags") return !!w.pick;
      const v = m.basis === "conc" ? w.conc : w.signal;
      if (v === null || v === undefined || !isFinite(v)) return false;
      return m.op === ">" ? v > thr : v < thr;
    });
    const key = (w) => { const r = ROW_LETTERS.indexOf(w.well[0]), c = parseInt(w.well.slice(1), 10); return f.byColumn ? c * 100 + r : r * 100 + c; };
    return pass.sort((a, b) => key(a) - key(b));
  }

  /**
   * The transfer list for the picked wells: each goes into the next free well of the destination plate.
   * o: {volume (uL), destFormat (96 | 384), byColumn, srcName, destName, mix, unit, criterion}.
   */
  function cherryPick(result, f, o) {
    o = o || {};
    const errors = [];
    const picked = pickWells(result, f);
    const vol = num(o.volume);
    if (!(vol > 0)) errors.push("Enter the volume to transfer, in \u00b5L.");
    const dest = FORMATS[o.destFormat] || FORMATS[96], cap = dest.rows * dest.cols;
    if (picked.length > cap) errors.push(picked.length + " wells pass the filter but the destination plate holds " + cap + ".");
    const src = o.srcName || "Plate_1", dst = o.destName || "Plate_2", mix = Math.max(0, Math.min(50, Math.round(num(o.mix) || 0)));
    const order = [];
    for (let i = 0; i < cap; i++) { const a = o.byColumn === false ? [Math.floor(i / dest.cols), i % dest.cols] : [i % dest.rows, Math.floor(i / dest.rows)]; order.push(wellName(a[0], a[1])); }
    const unit = o.unit || "";
    const transfers = picked.slice(0, cap).map((w, i) => ({ step: i + 1, reagent: w.label, source_labware: src, source_well: w.well, dest_labware: dst, dest_well: order[i], volume_uL: vol > 0 ? vol : 0, mix_cycles: mix,
      note: (w.conc !== null && w.conc !== undefined ? "conc " + fmt(w.conc) + (unit ? " " + unit : "") + "; " : "") + "signal " + fmt(w.signal) + (w.flags.length ? "; " + w.flags.join(", ") : "") }));
    return { errors, picked, transfers, criterion: o.criterion || criterionText(f, unit) };
  }
  function criterionText(f, unit) {
    const m = MODES[f && f.mode];
    if (!m) return "";
    return m.basis === "flags" ? "flagged wells" : (m.basis === "conc" ? "concentration " : "blanked signal ") + m.op + " " + f.threshold + (m.basis === "conc" && unit ? " " + unit : "");
  }
  const csvCell = (v) => { const s = v == null ? "" : String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function toCsv(cp) {
    return [CSV_HEADER.join(",")].concat(cp.transfers.map((t) => [t.step, t.reagent, t.source_labware, t.source_well, t.dest_labware, t.dest_well, t.volume_uL, t.mix_cycles, t.note].map(csvCell).join(","))).join("\n") + "\n";
  }
  function toJson(cp, meta) {
    meta = meta || {};
    return JSON.stringify({ schema: SCHEMA, generator: "Xook plate reader analyzer" + (meta.version ? " " + meta.version : ""), criterion: cp.criterion, plate: { format: meta.format || 96, source: meta.srcName || "Plate_1" },
      transfers: cp.transfers }, null, 2) + "\n";
  }
  /** The payload the robot protocol compiler reads from a hand-over. */
  function toPipe(cp, meta) { return { kind: "cherry-pick-worklist", json: JSON.parse(toJson(cp, meta)), transfers: cp.transfers.length, totalUl: cp.transfers.reduce((a, t) => a + (+t.volume_uL || 0), 0), units: { totalUl: { dim: "volume", unit: "\u00b5L" } } }; }

  // ---------------------------------------------------------------- demo datasets (deterministic, simulated)
  function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
  const grid = (rows, cols, fill) => Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => fill(r, c)));
  const toText = (g, f) => g.map((row) => row.map(f).join("\t")).join("\n");

  /** Simulated plates for the one-click demos. They are generated, not measured. */
  function demo(id) {
    const rand = rng(id === "bca" ? 11 : id === "elisa" ? 23 : 37), noise = (sdv) => (rand() + rand() + rand() - 1.5) * 2 * sdv;
    if (id === "bca") {
      // BSA standards 0-2000 ug/mL in duplicate (columns 1-2, row A is the 0 blank), unknowns in columns 3-12.
      const std = [0, 125, 250, 500, 750, 1000, 1500, 2000], resp = (x) => 0.085 + 0.00086 * x - 0.00000012 * x * x;
      const unk = [210, 340, 560, 880, 1240, 1650, 300, 720, 1100, 1900];
      const map = grid(8, 12, (r, c) => (c < 2 ? (r === 0 ? "B" : String(std[r])) : (c < 12 ? "Lysate " + (c - 1) + (r < 4 ? "a" : "b") : "")));
      const vals = grid(8, 12, (r, c) => (c < 2 ? resp(std[r]) + noise(0.008) : (c < 12 ? resp(unk[c - 2] * (r < 4 ? 1 : 0.98)) + noise(0.008) + (c === 5 && r === 2 ? 0.35 : 0) : 0)));
      const vm = grid(8, 12, (r, c) => (c < 12 ? vals[r][c] : 0));
      return { id, title: "BCA protein assay", unit: "\u00b5g/mL", model: "linear", format: 96, readings: toText(vm, (v) => v.toFixed(3)), map: toText(map, (v) => v), filter: { mode: "conc-gt", threshold: "1000" },
        note: "Simulated BSA standards in duplicate with ten lysates in replicate; one lysate well carries an outlier." };
    }
    if (id === "elisa") {
      const std = [1000, 500, 250, 125, 62.5, 31.25, 15.6, 0], P = { a: 0.06, b: 1.15, c: 280, d: 3.3 };
      const y = (x) => fourPLPredict(P, x);
      const unk = [800, 400, 200, 100, 50, 25, 650, 330, 160, 75];
      const map = grid(8, 12, (r, c) => (c < 2 ? (r === 7 ? "B" : String(std[r])) : "Serum " + (c - 1) + (r < 4 ? "a" : "b")));
      const vals = grid(8, 12, (r, c) => (c < 2 ? y(std[r]) + noise(0.02) : y(unk[c - 2] * (r < 4 ? 1 : 1.02)) + noise(0.025) + (c === 8 && r === 1 ? 0.3 : 0)));
      return { id, title: "ELISA standard curve", unit: "pg/mL", model: "4pl", format: 96, readings: toText(vals, (v) => v.toFixed(3)), map: toText(map, (v) => v), filter: { mode: "flagged", threshold: "" },
        note: "Simulated sandwich ELISA read at OD450: 7 standards and a blank in duplicate, ten sera in replicate, one noisy well." };
    }
    // OD600 growth: no standard curve, a blank column, strains in replicate
    const map = grid(8, 12, (r, c) => (c === 11 ? "B" : "Strain " + String.fromCharCode(65 + (c >> 1)) + (r < 4 ? "" : "-IPTG")));
    const od = (r, c) => (c === 11 ? 0.041 + noise(0.002) : Math.max(0.045, [0.12, 0.31, 0.52, 0.66, 0.78, 0.9][c >> 1] * (r < 4 ? 1 : 0.8) + noise(0.006)));
    const vals = grid(8, 12, od);
    return { id: "od600", title: "OD600 bacterial growth", unit: "", model: "none", format: 96, readings: toText(vals, (v) => v.toFixed(3)), map: toText(map, (v) => v), filter: { mode: "signal-gt", threshold: "0.6" },
      note: "Simulated OD600 of six cultures grown with and without IPTG; the filter picks wells above OD 0.6 for the next step." };
  }

  XK.plateAnalysis = { SCHEMA, FORMATS, ROW_LETTERS, CSV_HEADER, MODES, wellName, parseMatrix, parseMap, mapFromPlate, linearFit, linearPredict, linearInverse, fourPLFit, fourPLPredict, fourPLInverse,
    analyze, pickWells, cherryPick, criterionText, toCsv, toJson, toPipe, demo, fmt };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.plateAnalysis;
})(typeof globalThis !== "undefined" ? globalThis : this);
