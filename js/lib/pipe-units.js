/*
 * Xook - unit-safe pipe handoffs (apart from units.js, which serves the calculators): convert a value between the lab units the cross-tool pipe carries.
 *
 * Every dimension has one canonical unit (volume uL, molar concentration uM, mass concentration
 * ng/uL, temperature degC, length bp). A payload that carries a `units` map is normalised to those
 * canonical units before it is parked, so the receiving tool never has to guess. Pure functions, no DOM.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // Factor to the canonical unit of each dimension. Keys are matched after alias() folds micro signs and case.
  const TABLE = {
    volume: { canon: "\u00b5L", f: { l: 1e6, ml: 1e3, ul: 1, nl: 1e-3 } },
    molar: { canon: "\u00b5M", f: { m: 1e6, mm: 1e3, um: 1, nm: 1e-3, pm: 1e-6 } },
    massconc: { canon: "ng/\u00b5L", f: { "g/l": 1e3, "mg/ml": 1e3, "ug/ul": 1e3, "ng/ul": 1, "ug/ml": 1, "ng/ml": 1e-3, "pg/ul": 1e-3 } },
    mass: { canon: "ng", f: { g: 1e9, mg: 1e6, ug: 1e3, ng: 1, pg: 1e-3 } },
    length: { canon: "bp", f: { bp: 1, nt: 1, kb: 1e3, mb: 1e6 } },
    flow: { canon: "\u00b5L/s", f: { "ul/s": 1, "ml/s": 1e3 } },
    time: { canon: "s", f: { s: 1, min: 60, h: 3600, ms: 1e-3 } },
    percent: { canon: "%", f: { "%": 1, "percent": 1, "fraction": 100 } },
  };

  /** Fold a unit label to a lookup key: micro signs and "u" agree, case and spaces are ignored. */
  const alias = (u) => String(u == null ? "" : u).replace(/[\u00b5\u03bc]/g, "u").replace(/\s+/g, "").toLowerCase();

  function canonical(dim) { return TABLE[dim] ? TABLE[dim].canon : (dim === "temp" ? "\u00b0C" : null); }

  /** Convert `value` of dimension `dim` from unit `from` to the canonical unit. Returns null for an unknown unit. */
  function toCanonical(dim, value, from) {
    const v = Number(value);
    if (!isFinite(v)) return null;
    if (dim === "temp") {
      const u = alias(from).replace("\u00b0", "");
      if (u === "c" || u === "") return v;
      if (u === "k") return v - 273.15;
      if (u === "f") return (v - 32) * 5 / 9;
      return null;
    }
    const t = TABLE[dim];
    const f = t && t.f[alias(from)];
    return f === undefined ? null : v * f;
  }

  /** Convert between two units of one dimension, or null when either is unknown. */
  function convert(dim, value, from, to) {
    const c = toCanonical(dim, value, from);
    if (c === null) return null;
    if (dim === "temp") {
      const u = alias(to).replace("\u00b0", "");
      return u === "k" ? c + 273.15 : u === "f" ? c * 9 / 5 + 32 : c;
    }
    const t = TABLE[dim], f = t && t.f[alias(to)];
    return f ? c / f : null;
  }

  /**
   * Normalise a payload that declares `units: {field: {dim, unit}}`. Each listed numeric field is
   * converted to the canonical unit of its dimension; the result carries `units: {field: canonicalUnit}`.
   * A field whose unit is unknown is reported in `problems` and left untouched, never guessed.
   */
  function normalizePayload(payload) {
    if (!payload || typeof payload !== "object" || !payload.units || typeof payload.units !== "object") return { payload, problems: [] };
    const out = Object.assign({}, payload), canonUnits = {}, problems = [];
    for (const key of Object.keys(payload.units)) {
      const spec = payload.units[key];
      if (typeof spec === "string") { canonUnits[key] = spec; continue; }   // already normalised
      if (!spec || !spec.dim) continue;
      if (payload[key] === null || payload[key] === undefined) continue;   // an empty field has nothing to convert
      const c = toCanonical(spec.dim, payload[key], spec.unit);
      if (c === null) { problems.push(key + ": unknown unit \"" + spec.unit + "\""); continue; }
      out[key] = Math.round(c * 1e9) / 1e9;
      canonUnits[key] = canonical(spec.dim);
    }
    out.units = canonUnits;
    return { payload: out, problems };
  }

  /** Space between a number and its unit, tabular-friendly: fmtValue(12.5, "\u00b5L") -> "12.5 \u00b5L". */
  function fmtValue(v, unit) {
    const n = Number(v);
    if (!isFinite(n)) return "";
    const s = String(+n.toPrecision(5));
    return unit ? (/^\u00b0/.test(unit) || /^%/.test(unit) ? s + "\u202f" : s + " ") + unit : s;
  }

  XK.pipeUnits = { TABLE, canonical, toCanonical, convert, normalizePayload, fmtValue };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.pipeUnits;
})(typeof globalThis !== "undefined" ? globalThis : this);
