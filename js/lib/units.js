/* Xook - unit tables and number formatting.
 * Plain script: works in the browser (window.XK.units) and in Node (require). */
(function (root) {
  "use strict";

  // Factor = how many base units one of this unit is.
  const MASS = { g: 1, mg: 1e-3, "µg": 1e-6, ng: 1e-9, pg: 1e-12 };            // base g
  const VOLUME = { L: 1, mL: 1e-3, "µL": 1e-6, nL: 1e-9 };                       // base L
  const MOLAR = { M: 1, mM: 1e-3, "µM": 1e-6, nM: 1e-9, pM: 1e-12 };             // base mol/L
  const AMOUNT = { mol: 1, mmol: 1e-3, "µmol": 1e-6, nmol: 1e-9, pmol: 1e-12, fmol: 1e-15 };
  // Concentration units grouped by family; values in a family can be converted into each other.
  const CONC = {
    M: ["molar", 1], mM: ["molar", 1e-3], "µM": ["molar", 1e-6], nM: ["molar", 1e-9], pM: ["molar", 1e-12],
    "g/L": ["mass", 1], "mg/mL": ["mass", 1], "µg/µL": ["mass", 1], "µg/mL": ["mass", 1e-3],
    "ng/µL": ["mass", 1e-3], "ng/mL": ["mass", 1e-6],
    "% (w/v)": ["percent", 1], "X": ["x", 1], "U/µL": ["activity", 1], "U/mL": ["activity", 1e-3],
  };

  function toBase(value, unit, table) {
    if (!(unit in table)) throw new Error("Unknown unit: " + unit);
    return value * table[unit];
  }
  function fromBase(value, unit, table) {
    if (!(unit in table)) throw new Error("Unknown unit: " + unit);
    return value / table[unit];
  }
  function concFamily(unit) {
    if (!(unit in CONC)) throw new Error("Unknown concentration unit: " + unit);
    return CONC[unit][0];
  }
  function concToBase(value, unit) { concFamily(unit); return value * CONC[unit][1]; }
  function concFromBase(value, unit) { concFamily(unit); return value / CONC[unit][1]; }

  /** Round to `sig` significant figures and drop trailing zeros: 0.0012345 -> "0.001235". */
  function fmt(x, sig) {
    sig = sig || 4;
    if (x === null || x === undefined || !isFinite(x)) return "–";
    if (x === 0) return "0";
    x = parseFloat(x.toPrecision(12));   // drop IEEE-754 noise such as 19.999999999999996
    const abs = Math.abs(x);
    if (abs >= 1e7 || abs < 1e-4) {
      const [m, e] = x.toExponential(sig - 1).split("e");
      return String(parseFloat(m)) + " × 10" + superscript(parseInt(e, 10));
    }
    const digits = Math.max(0, sig - 1 - Math.floor(Math.log10(abs)));
    let s = x.toFixed(Math.min(digits, 12));
    if (s.indexOf(".") >= 0) s = s.replace(/\.?0+$/, "");
    if (abs >= 1e4) {   // thousands separators for large numbers: 16060 -> 16,060
      const parts = s.split(".");
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      s = parts.join(".");
    }
    return s;
  }
  const SUP = { "0": "\u2070", "1": "\u00b9", "2": "\u00b2", "3": "\u00b3", "4": "\u2074", "5": "\u2075", "6": "\u2076", "7": "\u2077", "8": "\u2078", "9": "\u2079", "-": "\u207b" };
  /**
   * The one number formatter for display: `sig` significant figures (default 4), IEEE-754 noise removed first
   * (19.999999999999996 -> "20"), trailing zeros stripped, thousands separators from 10,000, and scientific
   * notation ("1.5 \u00d7 10\u207b\u2074") outside [1e-4, 1e7). opts.plain writes the exponent as "e-4" for copy and CSV.
   */
  function formatSciNumber(x, sig, opts) {
    sig = Math.min(Math.max(sig || 4, 1), 15);
    if (typeof x === "string") x = parseFloat(x);
    if (x === null || x === undefined || typeof x !== "number" || !isFinite(x)) return "\u2013";
    if (x === 0) return "0";
    // Rounding to 12 significant digits first removes representation noise before the display rounding.
    x = parseFloat(x.toPrecision(12));
    const abs = Math.abs(x), minus = x < 0 ? "\u2212" : "";
    if (abs >= 1e7 || abs < 1e-4) {
      const parts = Math.abs(x).toExponential(sig - 1).split("e");
      const mant = String(parseFloat(parts[0])), exp = parseInt(parts[1], 10);
      if (opts && opts.plain) return (x < 0 ? "-" : "") + mant + "e" + exp;
      return minus + mant + " \u00d7 10" + String(exp).split("").map((c) => SUP[c] || c).join("");
    }
    const digits = Math.max(0, sig - 1 - Math.floor(Math.log10(abs)));
    let s = Math.abs(x).toFixed(Math.min(digits, 12));
    if (s.indexOf(".") >= 0) s = s.replace(/\.?0+$/, "");
    if (parseFloat(s) === 0) return "0";
    if (abs >= 1e4) { const q = s.split("."); q[0] = q[0].replace(/\B(?=(\d{3})+(?!\d))/g, ","); s = q.join("."); }
    return (x < 0 ? (opts && opts.plain ? "-" : "\u2212") : "") + s;
  }
  /**
   * An exponent, written so it survives being copied.
   *
   * Unicode superscript digits look right in the browser and then break the moment the figure is
   * pasted into a notebook, a spreadsheet or a font that lacks them - and a few of the characters
   * people reach for are not superscripts at all. Plain caret notation reads the same everywhere
   * and parses as a number in most software.
   */
  function superscript(n) { return "^" + String(n); }

  /** Express a base-unit value in the unit of `table` that reads best (1 <= value < 1000 where possible). */
  function best(value, table, sig) {
    // A missing table used to throw on the line below, which is how a typo in a table name - U.MOLES
    // for U.AMOUNT - surfaced as a blank tool rather than as a wrong number. Say which call is at
    // fault instead, and let the rest of the page carry on.
    if (!table || typeof table !== "object" || !Object.keys(table).length) {
      return { value: value, unit: "", text: "\u2014", error: "no unit table" };
    }
    const units = Object.keys(table).sort((a, b) => table[b] - table[a]); // largest first
    if (!isFinite(value) || value === 0) return { value: value, unit: units[0], text: fmt(value, sig) + " " + units[0] };
    for (const u of units) {
      const v = value / table[u];
      if (Math.abs(v) >= 1) return { value: v, unit: u, text: fmt(v, sig) + " " + u };
    }
    const u = units[units.length - 1];
    const v = value / table[u];
    return { value: v, unit: u, text: fmt(v, sig) + " " + u };
  }

  /** Parse user input: accepts "1,000", "1e-3", " 2.5 "; returns NaN for blanks or junk. */
  function num(s) {
    if (typeof s === "number") return s;
    if (s === null || s === undefined) return NaN;
    const t = String(s).trim().replace(/,/g, "").replace(/×\s*10\^?/, "e");
    if (t === "" || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return NaN;
    return parseFloat(t);
  }

  const api = { MASS, VOLUME, MOLAR, AMOUNT, CONC, toBase, fromBase, concFamily, concToBase, concFromBase, fmt, best, num, formatSciNumber };
  root.XK = root.XK || {};
  root.XK.units = api;
  root.XK.formatSciNumber = formatSciNumber;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
