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

  const api = { MASS, VOLUME, MOLAR, AMOUNT, CONC, toBase, fromBase, concFamily, concToBase, concFromBase, fmt, best, num };
  root.XK = root.XK || {};
  root.XK.units = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
