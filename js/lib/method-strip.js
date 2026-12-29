/*
 * Xook - Method Attribution Strip: one visible line under a result that names the method behind it,
 * with a drawer for the formula, its assumptions, its references and the verification status.
 *
 * Nothing is invented here. The formula, assumptions and references come from js/lib/bench-cards.js (the
 * same table that feeds the Methodology card and the generated pages), and the Methods paragraph comes from
 * the tool itself (r.methods, or the builder passed to XK.methodsCite.row) where the tool has one.
 *
 * The verification line is the one place that can overstate, so it is tied to what the repository tests do:
 *   strict   an entry whose arithmetic is pinned in tests/scientific-benchmarks.test.mjs at a tolerance of 1e-6 or
 *            tighter (`benchTest` names the test); only these may say "tolerance <= 1e-6".
 *   checked  pinned there, but at a looser tolerance that is stated in the entry (`tol`).
 *   unit     covered by ordinary unit tests only; the line says exactly that.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const SOLUTION = "solution-dilution";
  // dataId: the bench-cards entry that carries the formula, assumptions and references.
  // tier: strict | checked | unit. benchTest: regexp source matched against the titles in the benchmark file.
  const ENTRIES = {
    dilution: { dataId: SOLUTION, tier: "strict", benchTest: "C1V1 = C2V2",
      method: "C<sub>1</sub>V<sub>1</sub> = C<sub>2</sub>V<sub>2</sub> mass balance, volumes taken as additive", cite: "Definition, no literature model",
      vars: "C<sub>1</sub>, V<sub>1</sub>: stock concentration and volume; C<sub>2</sub>, V<sub>2</sub>: final concentration and volume.",
      methods: () => ["Stock and diluent volumes were calculated from the dilution relation C1 \u00d7 V1 = C2 \u00d7 V2, with concentrations converted within one kind of unit and the diluent volume taken as V2 \u2212 V1 (volumes assumed to be additive)."] },
    "serial-dilution": { dataId: SOLUTION, tier: "strict", benchTest: "two-step intermediate dilution",
      method: "Constant-factor series, C<sub>n</sub> = C<sub>0</sub> / F<sup>n</sup>", cite: "Definition, no literature model",
      vars: "C<sub>0</sub>: starting concentration; F: dilution factor per step; n: tube number; each transfer is V / F.",
      methods: () => ["Serial dilutions were calculated with a constant dilution factor F per step, so that tube n holds C0 / F^n of the starting concentration and each transfer is V / F of the tube volume (volumes assumed to be additive)."] },
    molarity: { dataId: SOLUTION, tier: "strict", benchTest: "molarity and hydrate molecular weight",
      method: "Molar mass balance, m = C &times; V &times; MW", cite: "Definition, no literature model",
      vars: "m: mass; C: molar concentration; V: volume; MW: formula weight as entered, including any water of crystallisation.",
      methods: () => ["Masses and molar concentrations were related by m = C \u00d7 V \u00d7 MW, using the formula weight entered (including any water of crystallisation)."] },
    "pcr-mix": { tier: "strict", benchTest: "PCR master mix with overage",
      method: "Master-mix scaling with overage, V = v &times; N &times; (1 + o)", cite: "Volume bookkeeping, no empirical model", vars: "v: volume per reaction; N: reactions; o: overage fraction." },
    ligation: { tier: "unit",
      method: "Molar insert : vector ratio, 660 g/mol per base pair", cite: "Definition, no literature model", vars: "R: insert : vector molar ratio; bp: length in base pairs." },
    gibson: { tier: "unit",
      method: "Overlap primer design, annealing Tm by nearest-neighbour thermodynamics", cite: "Gibson et al. (2009); SantaLucia (1998)", vars: "o: overlap length; a: annealing length." },
    cells: { tier: "checked", benchTest: "hemocytometer count and seeding", tol: "relative 1e-6 or tighter on hand-computed counts and volumes",
      method: "Hemocytometer count (10<sup>4</sup> cells/mL per large square) and seeding arithmetic", cite: "Definition, no literature model", vars: "e: extra fraction that covers pipetting loss.",
      methods: () => ["Cell concentration was calculated from the mean live count per large hemocytometer square (0.1 \u00b5L each), multiplied by the dilution factor, and seeding volumes were scaled to the number of wells with the stated extra for pipetting loss."] },
    centrifuge: { dataId: "centrifuge", tier: "strict", benchTest: "RCF from rpm",
      method: "RCF = 1.118 &times; 10<sup>&minus;5</sup> &middot; r &middot; rpm<sup>2</sup>", cite: "Physical identity, standard gravity", vars: "r: radius from the rotation axis in cm; rpm: rotor speed.",
      methods: () => ["Relative centrifugal force was calculated as RCF = 1.118 \u00d7 10^-5 \u00d7 r \u00d7 rpm^2, with r the radius in cm from the rotation axis."] },
    "buffer-ph": { tier: "strict", benchTest: "buffer recipe follows Henderson",
      method: "Henderson&ndash;Hasselbalch, pK<sub>a</sub> shifted linearly with temperature", cite: "Good et al. (1966) for the buffer set", vars: "pK<sub>a</sub>(T): pK<sub>a</sub> at temperature T from the value at 25 &deg;C and dpK<sub>a</sub>/dT.",
      methods: () => ["Buffer recipes were calculated from the Henderson\u2013Hasselbalch equation, pH = pKa + log10([base]/[acid]), with the pKa shifted linearly with temperature around 25 \u00b0C and concentrations used in place of activities."] },
    "protein-wb": { tier: "strict", benchTest: "linear standard curve", scope: "linear standard-curve fit and its inverse",
      method: "Standard curve (linear or four-parameter logistic), then lane-loading arithmetic", cite: "Smith et al. (1985); Bradford (1976) for the assays", vars: "m, b: slope and intercept of OD against concentration." },
    qpcr: { tier: "checked", benchTest: "Livak|Pfaffl", tol: "1e-5 relative on hand-computed 2^-ddCt and Pfaffl datasets",
      method: "Livak 2<sup>&minus;&Delta;&Delta;Ct</sup> or Pfaffl efficiency-corrected ratio; Welch&rsquo;s t test on &Delta;Ct", cite: "Livak &amp; Schmittgen (2001); Pfaffl (2001)", vars: "E: amplification efficiency; &Delta;Ct: target minus reference Ct." },
    oligo: { tier: "checked", benchTest: "oligo Tm agrees", tol: "0.1 &deg;C against an independent implementation and a committed Biopython table",
      method: "Nearest-neighbour Tm with a monovalent-salt correction (no Mg<sup>2+</sup> term)", cite: "SantaLucia (1998)", vars: "C<sub>T</sub>: total strand concentration; [Na<sup>+</sup>]: monovalent salt." },
    "fcs-viewer": { tier: "strict", benchTest: "Stain Index|spillover matrix inversion", scope: "Stain Index and spillover-matrix inversion",
      method: "Stain Index with a MAD-based spread; compensation by spillover-matrix inversion", cite: "Maecker et al. (2004); Roederer (2001)", vars: "M: spillover matrix; rSD: 1.4826 &times; MAD of the negative population." },
    doseresponse: { tier: "checked", benchTest: "4PL recovers", tol: "1e-4 on noise-free parameter recovery",
      method: "Four-parameter logistic, unweighted least squares (Nelder&ndash;Mead)", cite: "Sebaugh (2011); Nelder &amp; Mead (1965)", vars: "h: Hill slope; IC<sub>50</sub>: dose at the curve midpoint." },
  };

  const has = (id) => Object.prototype.hasOwnProperty.call(ENTRIES, id);
  const entry = (id) => (has(id) ? ENTRIES[id] : null);
  const dataOf = (id) => {
    const e = entry(id);
    return e && XK.benchCards && XK.benchCards.DATA ? XK.benchCards.DATA[e.dataId || id] || null : null;
  };

  const STRICT = "Verified against independent reference values (tolerance \u2264 1e-6)";
  /** The verification sentence for a tool, in plain text. Never stronger than the tier allows. */
  function verifyText(id) {
    const e = entry(id);
    if (!e) return "";
    const tail = " \u00b7 Deterministic client-side math: the same inputs always give the same output.";
    if (e.tier === "strict") return STRICT + (e.scope ? " for the " + e.scope : "") + tail;
    if (e.tier === "checked") return "Cross-checked against independent reference values (tolerance: " + String(e.tol).replace(/&deg;/g, "\u00b0") + ")" + tail;
    return "Deterministic client-side calculation \u00b7 covered by the repository unit tests (no external reference set)." ;
  }

  /**
   * Display-equation helpers. The stored formulas are HTML strings; the drawer shows each one as its own block, turns a single
   * top-level "a / b" into a stacked fraction and italicises one-letter variables. The text stays plain-copy friendly
   * because only markup is added, never characters.
   */
  function topLevelSlash(html) {
    const hits = [];
    let depth = 0, inTag = false;
    for (let i = 0; i < html.length; i++) {
      const ch = html[i];
      if (inTag) { if (ch === ">") inTag = false; continue; }
      if (ch === "<") { inTag = true; continue; }
      if (ch === "(") depth++; else if (ch === ")") depth--;
      else if (ch === "/" && depth === 0 && html[i - 1] === " " && html[i + 1] === " ") hits.push(i);
    }
    return hits;
  }
  const stripParens = (t) => { t = t.trim(); return /^\([^()]*\)$/.test(t) ? t.slice(1, -1) : t; };
  function italicVars(html) {
    return html.split(/(<[^>]+>|&[a-zA-Z0-9#]+;)/).map((part, i) => (i % 2 ? part
      : part.replace(/(^|[\s(=\u00d7+\u2212\-])([A-Za-z])(?=\s|$|[),;=+]|<su[bp]>)/g, "$1<i>$2</i>"))).join("");
  }
  /** [{eq, note}] for one stored formula string. */
  function equationBlocks(formula) {
    const blocks = [];
    String(formula).split(/(?<!&[a-zA-Z0-9#]+);\s+/).forEach((seg) => {
      const m = seg.match(/^(.*?),\s+((?:where|with|for|using)\b.*)$/i);
      const eq = m ? m[1] : seg, note = m ? m[2] : "";
      let out = eq;
      const slash = topLevelSlash(eq);
      if (slash.length === 1 && /=/.test(eq.slice(0, slash[0]))) {
        const left = eq.slice(0, slash[0] - 1), right = eq.slice(slash[0] + 2);
        const cut = left.lastIndexOf(" = ");
        const head = cut >= 0 ? left.slice(0, cut + 3) : "";
        out = italicVars(head) + '<span class="eq-frac"><span class="eq-n">' + italicVars(stripParens(cut >= 0 ? left.slice(cut + 3) : left))
          + '</span><span class="eq-d">' + italicVars(stripParens(right)) + "</span></span>";
      } else out = italicVars(eq);
      blocks.push({ eq: out, note });
    });
    return blocks;
  }
  /** Rows [{sym, text}] from a "sym: meaning; sym: meaning." string, or null when it does not have that shape. */
  function notationRows(vars) {
    const rows = String(vars).split(/(?<!&[a-zA-Z0-9#]+);\s+/).map((seg) => { const i = seg.indexOf(": "); return i > 0 ? { sym: seg.slice(0, i), text: seg.slice(i + 2).replace(/\.$/, "") } : null; });
    return rows.length && rows.every(Boolean) ? rows : null;
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  function icon(paths, size) {
    const s = document.createElementNS(SVG_NS, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", String(size || 14)); s.setAttribute("height", String(size || 14));
    s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.5");
    s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true");
    for (const d of paths) { const p = document.createElementNS(SVG_NS, "path"); p.setAttribute("d", d); s.appendChild(p); }
    return s;
  }
  // A check inside a rounded badge outline, and a down chevron.
  const checkBadge = () => icon(["M12 2.8l2.4 1.5 2.8-.1 1.3 2.5 2.3 1.6-.7 2.7.7 2.7-2.3 1.6-1.3 2.5-2.8-.1L12 21.2l-2.4-1.5-2.8.1-1.3-2.5L3.2 15.7l.7-2.7-.7-2.7 2.3-1.6 1.3-2.5 2.8.1z", "M8.6 12.2l2.4 2.4 4.4-4.8"]);
  const chevron = () => icon(["M6 9l6 6 6-6"], 12);

  /**
   * The strip for a tool, or null when the tool has no entry. getText returns the Methods paragraph for the
   * settings on screen (called at click time); without it the tool's own builder is used, and with neither the
   * copy button is left out.
   */
  function build(id, getText) {
    const e = entry(id), d = dataOf(id);
    if (!e || !d || !XK.ui) return null;
    const h = XK.ui.h;
    const text = getText || (e.methods ? () => XK.methodsCite.build((cite) => e.methods(cite)) : null);
    const drawerId = "mstrip-" + id + "-" + Math.random().toString(36).slice(2, 7);
    const toggle = h("button", { type: "button", class: "mstrip-toggle", "aria-expanded": "false", "aria-controls": drawerId, title: "Show the formula, assumptions, references and verification status" },
      h("span", null, "Formula & Citation"), chevron());
    const refs = d.refs && d.refs.length && XK.benchCards
      ? h("ol", { class: "mstrip-refs" }, d.refs.map((r) => h("li", { html: XK.benchCards.refHtml(r) })))
      : h("p", { class: "mstrip-note", html: d.refNote || "No literature model: these are definitions and unit conversions." });
    const body = h("div", { class: "mstrip-body", id: drawerId, hidden: "hidden" },
      h("h4", null, "Exact equations"),
      h("div", { class: "mstrip-formula" }, d.formula.flatMap(equationBlocks).map((b) => h("div", { class: "mstrip-eqblock" },
        h("div", { class: "mstrip-eq", html: b.eq }), b.note ? h("div", { class: "mstrip-eqnote", html: b.note }) : null))),
      e.vars ? (notationRows(e.vars)
        ? h("div", { class: "mstrip-notation" }, h("h5", null, "Where"), h("dl", null, notationRows(e.vars).flatMap((r) => [h("dt", { html: italicVars(r.sym) }), h("dd", { html: r.text })])))
        : h("p", { class: "mstrip-vars", html: "<b>Where:</b> " + e.vars })) : null,
      h("h4", null, "Valid bounds and assumptions"),
      h("ul", null, d.assume.map((a) => h("li", { html: a }))),
      h("h4", null, d.refs && d.refs.length ? "References" : "Citation"), refs,
      h("p", { class: "mstrip-verify" }, h("span", { class: "mstrip-verify-ico", "aria-hidden": "true" }, checkBadge()), h("span", null, verifyText(id))),
      text ? h("div", { class: "mstrip-copy" }, XK.methodsCite.button(text, { label: "Copy Methods Text" })) : null);
    toggle.addEventListener("click", () => {
      const open = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      body.hidden = !open;
    });
    const plainMethod = XK.benchCards ? XK.benchCards.plain(e.method) : e.method;
    const line = h("span", { class: "mstrip-line", title: plainMethod + " \u00b7 " + XK.benchCards.plain(e.cite) },
      h("span", { class: "mstrip-ico", "aria-hidden": "true" }, checkBadge()), h("b", null, "Method:"), " ",
      h("span", { class: "mstrip-text", html: e.method + " <span class=\"mstrip-cite\">&middot; " + e.cite + "</span>" }));
    return h("div", { class: "mstrip", "data-method-strip": id, role: "group", "aria-label": "Method and citation" }, h("div", { class: "mstrip-head" }, line, toggle), body);
  }

  /** The shell hook for tools drawn by XK.ui.renderResult: r.methods wins over the entry's own builder. */
  function row(id, r) {
    if (!has(id)) return null;
    return build(id, r && typeof r.methods === "function" ? r.methods : null);
  }

  XK.methodStrip = { ENTRIES, has, entry, dataOf, verifyText, build, row, STRICT, equationBlocks, notationRows };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.methodStrip;
})(typeof globalThis !== "undefined" ? globalThis : this);
