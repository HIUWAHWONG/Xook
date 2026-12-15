/* Xook - microplate layouts: well names, rectangular selections, auto-numbering, CSV export. */
(function (root) {
  "use strict";

  const FORMATS = { 96: { rows: 8, cols: 12 }, 384: { rows: 16, cols: 24 }, 24: { rows: 4, cols: 6 }, 48: { rows: 6, cols: 8 } };
  const ROWS = "ABCDEFGHIJKLMNOP";

  const TYPES = {
    sample: { label: "Sample", prefix: "S" },
    standard: { label: "Standard", prefix: "Std" },
    positive: { label: "Positive control", prefix: "Pos" },
    negative: { label: "Negative control", prefix: "Neg" },
    ntc: { label: "No-template control", prefix: "NTC" },
    blank: { label: "Blank", prefix: "Blank" },
  };

  function dims(format) {
    const d = FORMATS[format];
    if (!d) throw new Error("Unsupported plate format: " + format);
    return d;
  }
  function wellName(r, c) { return ROWS[r] + (c + 1); }
  function parseWell(name) {
    const m = /^([A-P])(\d{1,2})$/i.exec(String(name).trim());
    if (!m) return null;
    return { r: ROWS.indexOf(m[1].toUpperCase()), c: parseInt(m[2], 10) - 1 };
  }

  /** All wells in the rectangle spanned by two corners, ordered across rows ("row") or down columns ("col"). */
  function rect(a, b, order) {
    const r0 = Math.min(a.r, b.r), r1 = Math.max(a.r, b.r), c0 = Math.min(a.c, b.c), c1 = Math.max(a.c, b.c);
    const out = [];
    if (order === "col") { for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) out.push({ r, c }); }
    else { for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push({ r, c }); }
    return out;
  }
  /** Sort a list of wells across rows (A1, A2, ... B1) or down columns (A1, B1, ... A2). */
  function order(wells, how) {
    return wells.slice().sort((x, y) => (how === "col" ? x.c - y.c || x.r - y.r : x.r - y.r || x.c - y.c));
  }

  /** Assign names to wells. With numbering, consecutive groups of `replicates` wells share one number:
   * prefix + (start + i). Returns [{r, c, type, name}]. */
  function assign(wells, { type, name, numbered, start, replicates, direction }) {
    if (!TYPES[type]) throw new Error("Unknown well type: " + type);
    const reps = Math.max(1, Math.floor(replicates || 1));
    const base = (name || "").trim() || TYPES[type].prefix;
    const s = Number.isFinite(start) ? start : 1;
    return order(wells, direction).map((w, i) => ({
      r: w.r, c: w.c, type,
      name: numbered ? base + (s + Math.floor(i / reps)) : base,
    }));
  }

  /** layout: {"A1": {type, name}, ...}. Long-format CSV, one row per well in plate order. */
  function toCSV(layout, format, includeEmpty) {
    const { rows, cols } = dims(format);
    const lines = ["Well,Row,Column,Type,Name"];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const w = wellName(r, c), v = layout[w];
      if (!v && !includeEmpty) continue;
      lines.push([w, ROWS[r], c + 1, v ? TYPES[v.type].label : "Empty", v ? csvCell(v.name) : ""].join(","));
    }
    return lines.join("\r\n") + "\r\n";
  }
  function csvCell(s) { s = String(s); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

  /** Plate-shaped table (tab-separated) for pasting into Excel or an instrument's plate editor. */
  function toGrid(layout, format) {
    const { rows, cols } = dims(format);
    const lines = [[""].concat(Array.from({ length: cols }, (_, c) => String(c + 1))).join("\t")];
    for (let r = 0; r < rows; r++) {
      const cells = [ROWS[r]];
      for (let c = 0; c < cols; c++) { const v = layout[wellName(r, c)]; cells.push(v ? v.name : ""); }
      lines.push(cells.join("\t"));
    }
    return lines.join("\n");
  }

  /** Count wells by type and distinct names. */
  function summary(layout) {
    const byType = {};
    for (const v of Object.values(layout)) {
      byType[v.type] = byType[v.type] || { wells: 0, names: new Set() };
      byType[v.type].wells++; byType[v.type].names.add(v.name);
    }
    return Object.keys(TYPES).filter((t) => byType[t]).map((t) => ({ type: t, label: TYPES[t].label, wells: byType[t].wells, names: byType[t].names.size }));
  }

  const api = { FORMATS, ROWS, TYPES, dims, wellName, parseWell, rect, order, assign, toCSV, toGrid, summary };
  root.XK = root.XK || {};
  root.XK.plate = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
