/*
 * Xook - "Load Sample": one ready-made set of inputs for a few core tools, so a first-time visitor can
 * see a finished result within seconds.
 *
 * A sample is expressed exactly like a shared link: `values` are named fields (the same keys a link
 * carries) and `grids` are pasted tables, in the order the tool registers them. The shell turns a sample
 * into the link it already knows how to open (linkFor), so nothing here touches the DOM.
 *
 * Every sample is illustrative. The numbers are made up to show how the tool behaves; none of them is a
 * measurement.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // 10 mg/mL stock to 5 ug/mL in 50 uL needs 0.025 uL of stock: far below a pipettable volume, so the
  // pipetting guardrail and the two-step helper both appear.
  const DILUTION = {
    tab: "dilution",
    note: "Sample loaded: 10 mg/mL stock to 5 \u00b5g/mL in 50 \u00b5L. The stock volume is below 1 \u00b5L, so the pipetting warning and the two-step plan are shown.",
    values: { c1: "10", "c1-u": "mg/mL", v1: "", "v1-u": "\u00b5L", c2: "5", "c2-u": "\u00b5g/mL", v2: "50", "v2-u": "\u00b5L" },
  };

  const SAMPLES = {
    "solution-dilution": DILUTION,
    dilution: DILUTION,
    // Eight reactions with one extra reaction's worth of master mix (N + 1 = 9, that is 12.5% extra).
    "pcr-mix": {
      note: "Sample loaded: 8 reactions of 25 \u00b5L with N + 1 overage (12.5% extra).",
      values: { reactions: "8", extra: "12.5", "reaction-volume": "25", "template-per-reaction": "2" },
    },
    // Triplicate Ct values for one target and one reference gene, control against treated (illustrative numbers).
    qpcr: {
      note: "Sample loaded: triplicate Ct values, control versus treated (illustrative numbers).",
      values: {
        "ct-control-target": "24.12, 24.25, 24.08", "ct-control-reference": "18.05, 18.12, 18.01", "ct-control-reference-2": "", "ct-control-reference-3": "",
        "ct-treated-target": "21.30, 21.42, 21.25", "ct-treated-reference": "18.10, 18.08, 18.15", "ct-treated-reference-2": "", "ct-treated-reference-3": "",
      },
    },
    // One dose column and two compounds, one reading per dose (illustrative numbers).
    doseresponse: {
      note: "Sample loaded: two compounds over nine doses (illustrative numbers).",
      grids: ["Dose (\u00b5M)\tCompound A\tCompound B\n0.01\t99\t101\n0.03\t97\t98\n0.1\t91\t96\n0.3\t74\t90\n1\t49\t78\n3\t24\t52\n10\t10\t26\n30\t4\t11\n100\t3\t5"],
    },
  };

  const has = (id) => Object.prototype.hasOwnProperty.call(SAMPLES, id);
  const get = (id) => (has(id) ? SAMPLES[id] : null);

  /**
   * The link object the shell opens a tool with. A sample with tables goes through the packed form (tables
   * are restored by position); a sample with named values goes through `values`.
   */
  function linkFor(id) {
    const s = get(id);
    if (!s) return null;
    const values = new Map(Object.keys(s.values || {}).map((k) => [k, String(s.values[k])]));
    if (s.tab) values.set("tab", s.tab);
    const link = { values, note: s.note };
    if (s.grids && s.grids.length) link.state = { f: Object.assign({}, s.values || {}), g: s.grids.slice() };
    return link;
  }

  XK.samples = { SAMPLES, has, get, linkFor };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.samples;
})(typeof globalThis !== "undefined" ? globalThis : this);
