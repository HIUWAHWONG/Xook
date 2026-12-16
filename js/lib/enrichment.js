/* Enrichment tables: read the output of GO / KEGG over-representation tools and prepare it for a figure.

   Pure functions, no DOM. Handles the exports of clusterProfiler, DAVID, Metascape, Enrichr and
   g:Profiler by recognising column names, not by asking which tool wrote the file. Nothing here
   performs an enrichment test: the statistics are the ones the upstream tool already computed.

   Each row is normalised to
     { term, count, geneRatio, richFactor, p, nlp, adjusted }
   where geneRatio = count / query size, richFactor = count / term size in the background, p is the
   adjusted P value (or the raw one when no adjusted column exists, then adjusted is false) and nlp
   is -log10(p). Any of them is null when the table does not carry what is needed to derive it. */
(function (root) {
  "use strict";

  const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, "");

  /** Split one delimited line; quotes protect the delimiter and "" is a literal quote. */
  function splitLine(line, sep) {
    const out = [];
    let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
      } else if (c === '"') q = true;
      else if (c === sep) { out.push(cur); cur = ""; } else cur += c;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  }

  /**
   * "12/180" -> 0.0667, "0.067" -> 0.067, "6.7%" -> 0.067. Anything else, or a zero denominator,
   * is null. A fraction is the form clusterProfiler's GeneRatio and BgRatio and Enrichr's Overlap use.
   */
  function parseRatio(v) {
    const s = String(v == null ? "" : v).trim().replace(/^"|"$/g, "");
    if (!s) return null;
    const f = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(s);
    if (f) { const d = parseFloat(f[2]); return d > 0 ? parseFloat(f[1]) / d : null; }
    const pc = /^(\d+(?:\.\d+)?)\s*%$/.exec(s);
    if (pc) return parseFloat(pc[1]) / 100;
    const n = Number(s.replace(/,/g, ""));
    return isFinite(n) && n >= 0 ? n : null;
  }

  /** The two integers of "12/180", or null. */
  function parseFraction(v) {
    const f = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(String(v == null ? "" : v).trim());
    return f ? { num: parseFloat(f[1]), den: parseFloat(f[2]) } : null;
  }

  /** A plain number; "1.2E-5" and "1,234" are read, "NA" and "" are null. */
  function parseNumber(v) {
    const s = String(v == null ? "" : v).trim().replace(/,/g, "");
    if (!s || /^(na|nan|n\/a|-)$/i.test(s)) return null;
    const n = Number(s);
    return isFinite(n) ? n : null;
  }

  /** -log10(p), with p floored at 1e-300 so an underflowed zero still plots. Null outside (0, 1]. */
  function negLog10(p) {
    if (p == null || !isFinite(p) || p < 0 || p > 1) return null;
    return -Math.log10(Math.max(p, 1e-300));
  }

  /** Drop the identifier an export glues onto a term name: "GO:0006954~inflammatory response" and the like. */
  function cleanTerm(s) {
    return String(s || "").trim()
      .replace(/^(?:GO:\d+|[a-z]{2,4}\d{5}|R-[A-Z]{3}-\d+|WP\d+)\s*[~:|]\s*/i, "")
      .replace(/\s*\((?:GO:\d+)\)\s*$/i, "");
  }

  // Header names, in the order of preference, after lower-casing and dropping punctuation.
  const H = {
    term: ["term", "description", "pathway", "termname", "name", "geneset", "pathwayname", "goterm"],
    count: ["count", "intersectionsize", "intersection", "overlap", "genecount", "hits", "numgenes", "listhits"],
    geneRatio: ["generatio", "ratio"],
    richFactor: ["richfactor"],
    bgRatio: ["bgratio"],
    bgHits: ["pophits", "termsize", "bgcount", "backgroundhits"],
    listTotal: ["listtotal", "querysize"],
    // adjusted before raw, so a table carrying both uses the corrected one
    adj: ["fdr", "padjust", "padj", "qvalue", "qval", "adjustedpvalue", "adjpvalue", "adjp", "benjamini", "bh", "padjusted", "fdrbh"],
    raw: ["pvalue", "p", "pval", "rawp", "pvalues"],
    nlpAdj: ["negativelog10ofadjustedpvalue", "neglog10fdr", "neglog10padj", "neglog10adjp"],
  };

  function findCol(headers, names) {
    for (const n of names) { const i = headers.indexOf(n); if (i >= 0) return i; }
    return -1;
  }

  /**
   * Parse pasted text. Returns {rows, warnings, adjusted, columns} and never throws: a table that
   * cannot be read gives rows = [] and a warning that says what is missing.
   */
  function parseTable(text) {
    const warnings = [];
    const lines = String(text || "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
    if (lines.length < 2) return { rows: [], warnings: ["Paste the table with its header row."], adjusted: false, columns: {} };
    const sep = lines[0].includes("\t") ? "\t" : lines[0].includes(",") ? "," : lines[0].includes(";") ? ";" : "\t";
    const head = splitLine(lines[0], sep).map(norm);

    // Metascape reports log10(P) and log10(q), negative numbers; g:Profiler gives -log10 directly.
    const logCols = head.map((h, i) => (/log/.test(h) ? i : -1)).filter((i) => i >= 0);
    const plain = head.map((h) => (/log/.test(h) ? "" : h));
    const iTerm = findCol(plain, H.term), iCount = findCol(plain, H.count);
    const iGR = findCol(plain, H.geneRatio), iRF = findCol(plain, H.richFactor);
    const iBgR = findCol(plain, H.bgRatio), iBgH = findCol(plain, H.bgHits), iLT = findCol(plain, H.listTotal);
    let iP = findCol(plain, H.adj), adjusted = iP >= 0;
    if (iP < 0) iP = findCol(plain, H.raw);
    // "Log10(q-value)" before "Log10(P)"; a column called negative-log10 of the adjusted P is already positive.
    let iLog = -1, logSign = -1;
    const nlpName = head.findIndex((h) => H.nlpAdj.includes(h));
    if (nlpName >= 0) { iLog = nlpName; logSign = 1; }
    else {
      const q = logCols.find((i) => /(q|fdr|adj)/.test(head[i].replace("log10", "").replace("log", "")));
      const pcol = logCols.find((i) => /p/.test(head[i].replace("log10", "").replace("log", "")));
      if (q != null) { iLog = q; adjusted = true; } else if (pcol != null) iLog = pcol;
    }
    if (iTerm < 0) return { rows: [], warnings: ["No term column found. Expected a header such as Term, Description or Pathway."], adjusted: false, columns: {} };
    if (iP < 0 && iLog < 0) warnings.push("No P value or FDR column found, so colour and filtering by significance are unavailable.");
    else if (!adjusted && iP >= 0) warnings.push("No adjusted P value column found. Raw P values are used, which are not corrected for multiple testing.");
    else if (iP < 0 && iLog >= 0 && !adjusted) warnings.push("Only an unadjusted P value was found. It is not corrected for multiple testing.");

    const rows = [];
    let skipped = 0;
    for (let li = 1; li < lines.length; li++) {
      const c = splitLine(lines[li], sep);
      const term = cleanTerm(c[iTerm]);
      if (!term) { skipped++; continue; }
      // Count: a plain number, or the numerator of an Enrichr-style "12/180" overlap.
      let count = null, richFactor = null, geneRatio = null;
      if (iCount >= 0) {
        const fr = parseFraction(c[iCount]);
        if (fr) { count = fr.num; if (iRF < 0 && iBgH < 0 && iBgR < 0 && fr.den > 0) richFactor = fr.num / fr.den; }
        else count = parseNumber(c[iCount]);
      }
      if (iGR >= 0) {
        geneRatio = parseRatio(c[iGR]);
        const fr = parseFraction(c[iGR]);
        if (count == null && fr) count = fr.num;
      }
      if (iRF >= 0) richFactor = parseRatio(c[iRF]);
      else if (iBgH >= 0 && count != null) { const b = parseNumber(c[iBgH]); if (b > 0) richFactor = count / b; }
      else if (iBgR >= 0 && count != null) { const b = parseFraction(c[iBgR]); if (b && b.num > 0) richFactor = count / b.num; }
      if (geneRatio == null && count != null && iLT >= 0) { const t = parseNumber(c[iLT]); if (t > 0) geneRatio = count / t; }
      let p = null, nlp = null;
      if (iLog >= 0) { const v = parseNumber(c[iLog]); if (v != null) { nlp = logSign * v; p = Math.pow(10, -nlp); } }
      else if (iP >= 0) { p = parseNumber(c[iP]); nlp = negLog10(p); }
      if (count == null && geneRatio == null && richFactor == null) { skipped++; continue; }
      rows.push({ term, count, geneRatio, richFactor, p, nlp, adjusted });
    }
    if (skipped) warnings.push(skipped + " row" + (skipped === 1 ? "" : "s") + " without a term or any count or ratio " + (skipped === 1 ? "was" : "were") + " skipped.");
    if (rows.length && rows.every((r) => r.count == null)) warnings.push("No Count column found: point size falls back to a single size.");
    return { rows, warnings, adjusted,
      columns: { term: iTerm >= 0, count: iCount >= 0 || rows.some((r) => r.count != null), geneRatio: rows.some((r) => r.geneRatio != null),
        richFactor: rows.some((r) => r.richFactor != null), significance: rows.some((r) => r.nlp != null) } };
  }

  const KEYS = {
    nlp: (r) => r.nlp, richFactor: (r) => r.richFactor, geneRatio: (r) => r.geneRatio, count: (r) => r.count,
  };

  /**
   * Keep rows at or below maxP (rows with no P value are kept when there is none to compare), order
   * them best first by `by` ("nlp", "richFactor" or "count"; ties fall back to -log10 P, then to the
   * term, so the order never depends on input order), and cut to the top n.
   */
  function select(rows, opts) {
    const o = Object.assign({ maxP: null, by: "nlp", n: 15 }, opts || {});
    const key = KEYS[o.by] || KEYS.nlp;
    const val = (r) => { const v = key(r); return v == null ? -Infinity : v; };
    const kept = rows.filter((r) => o.maxP == null || r.p == null || r.p < o.maxP);
    kept.sort((a, b) => (val(b) - val(a)) || ((b.nlp == null ? -Infinity : b.nlp) - (a.nlp == null ? -Infinity : a.nlp)) || a.term.localeCompare(b.term));
    return { rows: kept.slice(0, Math.max(0, o.n | 0)), passing: kept.length, total: rows.length };
  }

  // Colour stops from low to high significance. Viridis is the 5-stop sample of the matplotlib map.
  const SCALES = {
    "blue-red": ["#3b6fb6", "#8fb4dc", "#f4e3d7", "#e8866b", "#c0282d"],
    viridis: ["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"],
    "teal-coral": ["#1b8a8f", "#7cc4b8", "#f6eadb", "#f2a07e", "#e0553f"],
  };
  const hex = (n) => ("0" + Math.round(Math.max(0, Math.min(255, n))).toString(16)).slice(-2);
  /** Colour at t in [0, 1] along a named scale, as #rrggbb. */
  function colorAt(scale, t) {
    const stops = SCALES[scale] || SCALES["blue-red"];
    const x = (isFinite(t) ? Math.max(0, Math.min(1, t)) : 0) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
    const a = stops[i], b = stops[i + 1];
    const ch = (s, k) => parseInt(s.slice(1 + 2 * k, 3 + 2 * k), 16);
    return "#" + [0, 1, 2].map((k) => hex(ch(a, k) + (ch(b, k) - ch(a, k)) * f)).join("");
  }

  /** The range a colour bar covers: the data's own min and max of -log10 P, never a zero-width range. */
  function colorRange(rows) {
    const v = rows.map((r) => r.nlp).filter((x) => x != null);
    if (!v.length) return null;
    let lo = Math.min.apply(null, v), hi = Math.max.apply(null, v);
    if (hi - lo < 1e-9) { lo = Math.max(0, lo - 0.5); hi = hi + 0.5; }
    return { min: lo, max: hi };
  }

  /** Radius for a point whose AREA is proportional to count: r = rMax * sqrt(count / maxCount). */
  function radius(count, maxCount, rMax) {
    if (count == null || !(maxCount > 0)) return rMax * 0.5;
    return rMax * Math.sqrt(Math.max(0, count) / maxCount);
  }

  /** Up to three round counts for a size legend, the largest no more than maxCount. */
  function legendCounts(maxCount) {
    if (!(maxCount > 0)) return [];
    const mag = Math.pow(10, Math.floor(Math.log10(maxCount)));
    const top = [1, 2, 5, 10].map((m) => m * mag).filter((v) => v <= maxCount).pop() || maxCount;
    const out = [top, top / 2, top / 5].map((v) => Math.round(v)).filter((v) => v >= 1);
    return out.filter((v, i) => out.indexOf(v) === i).sort((a, b) => a - b);
  }

  /**
   * A label cut to fit. "truncate" ends it with an ellipsis at maxChars; "wrap" breaks it at spaces
   * into at most two lines, the second truncated. Returns an array of lines.
   */
  function fitLabel(text, maxChars, mode) {
    const s = String(text || "");
    const max = Math.max(8, maxChars | 0);
    const cut = (t) => (t.length > max ? t.slice(0, max - 1).replace(/[\s,;-]+$/, "") + "…" : t);
    if (s.length <= max) return [s];
    if (mode !== "wrap") return [cut(s)];
    let at = s.lastIndexOf(" ", max);
    if (at < Math.floor(max / 2)) at = max;
    return [s.slice(0, at).trim(), cut(s.slice(at).trim())];
  }

  const api = { parseTable, parseRatio, parseFraction, parseNumber, negLog10, cleanTerm, select, colorAt, colorRange, radius,
    legendCounts, fitLabel, SCALES, HEADERS: H };
  root.XK = root.XK || {};
  root.XK.enrichment = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
