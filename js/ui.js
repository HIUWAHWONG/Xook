/* Xook - small UI toolkit shared by all tools (no dependencies). */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const U = XK.units;

  /** h("div", {class: "x", onclick: fn}, child, "text", [children]) */
  function h(tag, attrs) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else if (k === "html") el.innerHTML = v;
      // value / checked must be set as properties: an attribute does nothing on a textarea
      else if (k === "value" && (tag === "textarea" || tag === "input" || tag === "select")) el.value = v;
      else if (k === "checked" || k === "selected" || k === "disabled") { el[k] = v !== false && v !== null; if (v) el.setAttribute(k, ""); }
      else el.setAttribute(k, v === true ? "" : v);
    }
    const add = (c) => {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    for (let i = 2; i < arguments.length; i++) add(arguments[i]);
    return el;
  }

  let uid = 0;
  /** Number input with an optional unit menu. Returns {el, input, unit, value(), base()}. */
  function numberField({ label, value, placeholder, units, unit, hint, onChange }) {
    const id = "f" + ++uid;
    const input = h("input", { id, type: "text", inputmode: "decimal", autocomplete: "off", spellcheck: "false",
      placeholder: placeholder || "", value: value === undefined || value === null ? "" : String(value) });
    let select = null, tag = null;
    const single = units && Object.keys(units).length === 1 ? Object.keys(units)[0] : null;
    if (single) tag = h("span", { class: "unit-tag" }, single);
    else if (units) {
      select = h("select", { "aria-label": label + " unit" }, Object.keys(units).map((u) => h("option", { value: u }, u)));
      if (unit) select.value = unit;
    }
    const el = h("div", { class: "field" },
      h("label", { for: id }, label),
      h("div", { class: "input-group" + (select || tag ? " has-unit" : "") }, input, select || tag),
      hint ? h("div", { class: "hint" }, hint) : null);
    const fire = () => onChange && onChange();
    input.addEventListener("input", fire);
    if (select) select.addEventListener("change", fire);
    return {
      el, input, select,
      raw: () => input.value,
      value: () => U.num(input.value),
      unit: () => (select ? select.value : single),
      /** Value in base units of `units` (NaN when empty). */
      base: () => { const v = U.num(input.value); return isNaN(v) ? NaN : v * units[select ? select.value : single]; },
      set: (v) => { input.value = v; },
    };
  }

  function selectField({ label, options, value, hint, onChange }) {
    const id = "f" + ++uid;
    const select = h("select", { id }, options.map((o) => h("option", { value: o.value }, o.label)));
    if (value !== undefined) select.value = value;
    if (onChange) select.addEventListener("change", onChange);
    return { el: h("div", { class: "field" }, h("label", { for: id }, label), select, hint ? h("div", { class: "hint" }, hint) : null),
      select, value: () => select.value };
  }

  /** Segmented control (radio buttons styled as a pill). */
  function segmented({ label, options, value, onChange }) {
    const name = "s" + ++uid;
    const wrap = h("div", { class: "segmented", role: "radiogroup", "aria-label": label });
    options.forEach((o) => {
      const id = name + o.value;
      const input = h("input", { type: "radio", name, id, value: o.value, checked: o.value === value });
      input.addEventListener("change", () => onChange && onChange(o.value));
      wrap.appendChild(input);
      wrap.appendChild(h("label", { for: id }, o.label));
    });
    return { el: h("div", { class: "field" }, label ? h("span", { class: "field-label" }, label) : null, wrap),
      value: () => (wrap.querySelector("input:checked") || {}).value };
  }

  function textArea({ label, value, placeholder, rows, onChange }) {
    const id = "f" + ++uid;
    const ta = h("textarea", { id, rows: rows || 4, spellcheck: "false", placeholder: placeholder || "" });
    ta.value = value || "";
    if (onChange) ta.addEventListener("input", onChange);
    return { el: h("div", { class: "field" }, h("label", { for: id }, label), ta), input: ta, value: () => ta.value };
  }

  /** Standard tool layout: inputs card + result card + "How it's calculated" notes. */
  function layout(rootEl, { inputs, method }) {
    const result = h("div", { class: "result", "aria-live": "polite" });
    rootEl.appendChild(h("div", { class: "tool-grid" },
      h("section", { class: "card inputs" }, h("h2", { class: "card-title" }, "Inputs"), inputs),
      h("section", { class: "card result-card" }, h("h2", { class: "card-title" }, "Result"), result)));
    if (method) {
      rootEl.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"),
        h("div", { class: "method-body", html: method })));
    }
    return result;
  }

  /** Render a result: {primary: {label, value}, rows: [[label, value]], table, note, error}. */
  function benchAlerts(checks) {
    const list = (checks || []).filter(Boolean);
    if (!list.length) return null;
    // One renderer for every tool: js/lib/guardrail-ui.js (three tiers, sorted, capped, optional one-click fix).
    if (XK.guardrailUI) return XK.guardrailUI.render(list);
    return h("div", { class: "bench-alerts", role: "status" }, list.map((item) => h("div", { class: "bench-alert" },
      h("span", null, typeof item === "object" ? item.text : String(item)))));
  }

  // ---- Pin baseline: lock the headline numbers of a result and show how later runs differ from them ----
  const BASE_KEY = "xk.baseline.";
  const baseMemory = {};
  const toolKey = () => { try { return (typeof XK.currentTool === "function" && XK.currentTool()) || ""; } catch (e) { return ""; } };
  function baseStore() { try { return root.sessionStorage || null; } catch (e) { return null; } }
  function baseGet(tool) {
    let raw = baseMemory[tool] || null;
    const st = baseStore();
    if (st) { try { raw = st.getItem(BASE_KEY + tool) || raw; } catch (e) { /* memory copy */ } }
    try { const v = raw ? JSON.parse(raw) : null; return Array.isArray(v) ? v : null; } catch (e) { return null; }
  }
  function baseSet(tool, metrics) {
    if (!metrics) { delete baseMemory[tool]; const st = baseStore(); if (st) { try { st.removeItem(BASE_KEY + tool); } catch (e) { /* ignore */ } } return; }
    const raw = JSON.stringify(metrics);
    baseMemory[tool] = raw;
    const st = baseStore();
    if (st) { try { st.setItem(BASE_KEY + tool, raw); } catch (e) { /* memory copy */ } }
  }
  /** "142 DEGs" -> {num: 142, unit: "DEGs"}; null when the text holds no number. */
  function metricOf(label, value) {
    const text = String(value instanceof Node ? value.textContent : value == null ? "" : value).replace(/\u2212/g, "-").trim();
    const m = /^([-+]?\d[\d,]*\.?\d*(?:e[-+]?\d+)?|[-+]?\.\d+)\s*(.*)$/i.exec(text);
    if (!m) return null;
    const num = Number(m[1].replace(/,/g, ""));
    return isFinite(num) ? { label: String(label), num, unit: m[2].trim().slice(0, 14) } : null;
  }
  /** The headline numbers of a result {primary, rows}: the primary value first, then the first rows, at most two to keep the line short. */
  function resultMetrics(r) {
    const out = [];
    if (r && r.primary) { const m = metricOf(r.primary.label, r.primary.value); if (m) out.push(m); }
    for (const row of (r && r.rows) || []) { const m = metricOf(row[0], row[1]); if (m) out.push(m); }
    return out.slice(0, 2);
  }
  const fmtNum = (n) => (Number.isInteger(n) ? String(n) : String(parseFloat(n.toPrecision(4))));
  const withUnit = (m) => fmtNum(m.num) + (m.unit ? " " + m.unit : "");
  /** One compact line: "Baseline: 142 DEGs | Current: 68 DEGs (-74)". Metrics are paired by label. */
  function baselineLine(base, cur) {
    const pairs = [];
    for (const b of base || []) { const c = (cur || []).find((x) => x.label === b.label); if (c) pairs.push([b, c]); }
    if (!pairs.length) return "";
    const many = pairs.length > 1;
    const delta = (b, c) => { const d = c.num - b.num; return Math.abs(d) < 1e-12 ? "no change" : (d > 0 ? "+" : "-") + fmtNum(Math.abs(d)); };
    // A metric whose unit repeats its label ("142 DEGs") needs no second label.
    const lab = (m) => (many && m.unit !== m.label ? m.label + " " : "");
    const name = (m) => lab(m) + withUnit(m);
    return "Baseline: " + pairs.map(([b]) => name(b)).join(", ") + " | Current: " + pairs.map(([, c]) => name(c)).join(", ")
      + " (" + pairs.map(([b, c]) => lab(b) + delta(b, c)).join(", ") + ")";
  }

  const LABEL_STOP = new Set(["of", "to", "and", "vs", "per", "x", "at", "in", "on", "for", "with", "is", "n", "the", "a"]);
  /**
   * Headline numbers read out of a hand-written formula line, for tools that build their own bar:
   * "Top pair: forward 20 nt, Tm 60.1 C" -> forward 20 nt, Tm 60.1 C. The word before a number is its
   * label (repeats are numbered), a fraction such as 5/24 is skipped, and at most three are kept.
   */
  function metricsFromFormula(formula) {
    const out = [], seen = {};
    const re = /([A-Za-z][A-Za-z0-9']*)\s*[=:]?\s*([-+]?\d[\d,]*\.?\d*(?:e[-+]?\d+)?)(?![\d/.])\s*(%|[A-Za-z\u00b5\u00b0][A-Za-z/\u00b5\u00b0]{0,7})?/gi;
    let m;
    while ((m = re.exec(String(formula || ""))) && out.length < 3) {
      const word = m[1];
      if (LABEL_STOP.has(word.toLowerCase())) continue;
      if (/^log\d*$/i.test(word) && formula[m.index + m[0].length] === "(") continue;
      const num = Number(m[2].replace(/,/g, ""));
      if (!isFinite(num)) continue;
      seen[word] = (seen[word] || 0) + 1;
      out.push({ label: seen[word] > 1 ? word + " #" + seen[word] : word, num, unit: (m[3] || "").slice(0, 14) });
    }
    return out;
  }

  /**
   * The white-box trace under a result: the symbolic equation, then the same equation with the numbers
   * plugged in, then where the equation comes from. `refs` are keys of XK.methodsCite.REFS and link to the
   * DOI recorded there; `basis` is plain text for an equation that is a definition and has no paper to cite.
   */
  function traceHead(opts) {
    if (!opts || (!opts.equation && !(opts.refs && opts.refs.length) && !opts.basis)) return null;
    return h("div", { class: "formula-trace-head" }, opts.equation ? h("span", { class: "formula-ref-k" }, "Equation") : null, opts.equation ? h("code", { class: "formula-eq", html: XK.typeset ? XK.typeset.html(opts.equation) : null }, XK.typeset ? null : opts.equation) : null);
  }
  function traceRef(opts) {
    if (!opts) return null;
    const REFS = (XK.methodsCite && XK.methodsCite.REFS) || {};
    const keys = (opts.refs || []).filter((k) => REFS[k]);
    if (!keys.length && !opts.basis) return null;
    const out = h("div", { class: "formula-ref" }, h("span", { class: "formula-ref-k" }, keys.length ? "Reference" : "Basis"));
    keys.forEach((k, i) => {
      const r = REFS[k];
      out.appendChild(document.createTextNode(i ? "; " : " "));
      if (r.doi) out.appendChild(h("a", { href: "https://doi.org/" + r.doi, target: "_blank", rel: "noopener noreferrer", title: "Open doi:" + r.doi }, r.short));
      else out.appendChild(document.createTextNode(r.short));
      if (r.doi) out.appendChild(h("span", { class: "formula-doi" }, " doi:" + r.doi));
    });
    if (opts.basis) out.appendChild(document.createTextNode((keys.length ? ". " : " ") + opts.basis));
    return out;
  }

  /** formula: the text; metrics (optional): [{label, num, unit}] to pin as the baseline. Left out, they are read from the formula; [] means no Pin button. opts: {equation, refs, basis} for the trace above. */
  function formulaBar(formula, metrics, opts) {
    if (!formula) return null;
    if (metrics === undefined) metrics = metricsFromFormula(formula);
    const btn = h("button", { type: "button", class: "formula-copy", title: "Copy formula for lab notebook" }, "Copy");
    btn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(XK.typeset ? XK.typeset.plain(formula) : formula); } catch (_) {}
      btn.textContent = "Copied"; btn.classList.add("ok");
      setTimeout(() => { btn.textContent = "Copy"; btn.classList.remove("ok"); }, 1400);
    });
    // The formula owns a full-width block; the three micro actions sit as one group directly below it.
    const actions = h("div", { class: "formula-actions" });
    const head = traceHead(opts), refEl = traceRef(opts);
    const bar = h("div", { class: "formula-bar" + (head || refEl ? " has-trace" : "") }, head,
      head ? h("span", { class: "formula-ref-k" }, "Substituted") : null,
      h("code", { class: "formula-text", html: XK.typeset ? XK.typeset.html(formula) : null }, XK.typeset ? null : formula), refEl, actions);
    // "+ Log" exists only inside the shell, which registers XK.logHook; a tool rendered on its own has none.
    if (typeof XK.logHook === "function") {
      const log = h("button", { type: "button", class: "formula-copy formula-log", title: (XK.tubes && XK.tubes.LOG_TIP) || "Record this calculation in your top-right Bench Log" }, "+ Log");
      log.addEventListener("click", () => {
        let ok = false;
        try { ok = XK.logHook(formula, bar); } catch (_) { ok = false; }
        if (!ok) return;
        log.textContent = "Logged"; log.classList.add("ok");
        setTimeout(() => { log.textContent = "+ Log"; log.classList.remove("ok"); }, 1400);
      });
      actions.appendChild(log);
    }
    actions.appendChild(btn);
    const tool = toolKey();
    if (tool && metrics && metrics.length) {
      const pinned = baseGet(tool);
      const diff = h("div", { class: "baseline-diff", role: "status" });
      const pin = h("button", { type: "button", class: "formula-copy formula-pin", title: "Lock these numbers as a baseline and compare later changes with them" }, "Pin baseline");
      const show = (base) => {
        const line = base ? baselineLine(base, metrics) : "";
        diff.textContent = line; diff.hidden = !line;
        pin.textContent = base ? "Unpin" : "Pin baseline";
        pin.title = base ? "Remove the baseline" : "Lock these numbers as a baseline and compare later changes with them";
      };
      pin.addEventListener("click", () => {
        const now = baseGet(tool);
        if (now) { baseSet(tool, null); show(null); } else { baseSet(tool, metrics); show(metrics); }
      });
      show(pinned);
      actions.insertBefore(pin, actions.querySelector(".formula-log") || btn);
      bar.appendChild(diff);
    }
    return bar;
  }

  /**
   * Ready-made checks for the alerts above.
   *
   * Each returns something benchAlerts already understands - a string, or {level, text} when the
   * step should not be run at all - so a tool adds one with a line. They are not validation: every
   * one describes arithmetic that is correct and a step that will go wrong anyway, which is why
   * each carries the way out rather than only colouring a number.
   */
  benchAlerts.MIN_UL = 1;

  /** A volume too small to pipette, with the dilution that makes it pipettable. */
  benchAlerts.pipette = function (ul, what, opts) {
    opts = opts || {};
    const min = opts.min === undefined ? benchAlerts.MIN_UL : opts.min;
    if (!(ul > 0) || ul >= min) return null;
    const fold = Math.ceil((min / ul) * 10) / 10;
    const show = (x) => (x >= 0.1 ? x.toFixed(2) : x.toPrecision(2));
    const text = what + " comes to " + show(ul) + " \u00b5L, below the " + min + " \u00b5L most pipettes hold to. "
      + "Dilute that stock " + fold + "-fold and take " + show(ul * fold) + " \u00b5L instead.";
    // opts.fix = {label, run}: the tool's own one-click workaround (scale the batch, make an intermediate, ...).
    return opts.fix ? { level: "warn", text, fixLabel: opts.fix.label, onFix: opts.fix.run } : text;
  };

  /** Primer melting temperatures: out of range on their own, or too far apart from each other. */
  benchAlerts.tm = function (pairs, opts) {
    opts = opts || {};
    const lo = opts.lo === undefined ? 45 : opts.lo, hi = opts.hi === undefined ? 75 : opts.hi;
    const maxDelta = opts.maxDelta === undefined ? 5 : opts.maxDelta;
    const known = (pairs || []).filter((p) => isFinite(p[1]));
    const out = [];
    for (const [name, tm] of known) {
      if (tm < lo) out.push(name + " melts at " + tm.toFixed(1) + " \u00b0C, under " + lo + " \u00b0C: lengthen it or "
        + "move it into a GC-richer stretch, since a short AT-rich primer also binds almost anywhere.");
      else if (tm > hi) out.push(name + " melts at " + tm.toFixed(1) + " \u00b0C, over " + hi + " \u00b0C: shorten it, or "
        + "the annealing step stops discriminating and the primer may not release at all.");
    }
    if (known.length >= 2) {
      const tms = known.map((p) => p[1]);
      const delta = Math.max(...tms) - Math.min(...tms);
      if (delta > maxDelta) out.push("The primers differ by " + delta.toFixed(1) + " \u00b0C, more than " + maxDelta
        + " \u00b0C: trim the warmer one or extend the cooler one. At one annealing temperature the cooler primer "
        + "binds loosely while the warmer one is still fully bound, which is where non-specific product comes from.");
    }
    return out;
  };

  /** Absorbance ratios outside their band, and what the contaminant usually is. */
  benchAlerts.purity = function (r280, r230, kind) {
    const band = kind === "dna" ? [1.7, 1.9] : [1.9, 2.1];
    const name = kind === "dna" ? "DNA" : "RNA";
    const out = [];
    if (isFinite(r280)) {
      if (r280 < band[0]) out.push("A260/280 of " + r280.toFixed(2) + " is below " + band[0] + " for " + name
        + ": that is protein or phenol carried over. Re-extract or clean up on a column before anything enzymatic.");
      else if (r280 > band[1]) out.push("A260/280 of " + r280.toFixed(2) + " is above " + band[1]
        + ", usually free nucleotides or a degraded sample. Check the trace rather than the ratio.");
    }
    if (isFinite(r230) && r230 < 1.8) out.push("A260/230 of " + r230.toFixed(2)
      + " is below 1.8: guanidine, phenol or carbohydrate. An ethanol wash or a column clean-up usually brings it back.");
    return out;
  };

  /**
   * A sequence as typed, turned into one a calculation can use.
   *
   * Pasted sequence arrives with FASTA headers, line numbers from a viewer, spaces every ten bases
   * and the occasional stray character, and each of those silently becomes NaN somewhere
   * downstream. They are removed here and reported: a tool that quietly drops a third of its input
   * is worse than one that refuses it. IUPAC ambiguity codes are kept - a degenerate primer is a
   * legitimate input - and counted, so a tool can say how it treated them.
   */
  function seqClean(text, opts) {
    opts = opts || {};
    const alphabet = (opts.alphabet || "ACGTURYSWKMBDHVN").toUpperCase();
    const raw = String(text == null ? "" : text);
    const headers = (raw.match(/^[>;].*$/gm) || []).length;
    const body = raw.replace(/^[>;].*$/gm, "").replace(/\d+/g, "");
    const upper = body.toUpperCase().replace(/[\s-]+/g, "");
    const seq = [], bad = {};
    for (const ch of upper) {
      if (alphabet.includes(ch)) seq.push(ch);
      else bad[ch] = (bad[ch] || 0) + 1;
    }
    const invalid = Object.keys(bad).sort();
    // The ambiguity note is about nucleotides. On a protein sequence every residue would be
    // reported as ambiguous, so a caller working in amino acids turns it off.
    const odd = opts.reportAmbiguous === false ? [] : [...new Set(seq.filter((c) => !"ACGTU".includes(c)))];
    const alerts = [];
    if (invalid.length) alerts.push({ level: "err",
      text: "Removed characters that are not nucleotide codes: " + invalid.map((c) => c + " \u00d7" + bad[c]).join(", ")
        + ". Check the paste \u2014 a protein sequence or a stray column reads as nonsense here." });
    if (headers) alerts.push({ level: headers === 1 ? "info" : "warn", text: headers === 1 ? "Stripped the FASTA header."
      : headers + " FASTA headers were ignored, and the records have been run together: this handles one sequence at a time." });
    if (odd.length) alerts.push(odd.length + " ambiguous base" + (odd.length === 1 ? "" : "s")
      + " kept (" + odd.join(", ") + "); counts and weights treat these as the average of what they stand for.");
    return { seq: seq.join(""), length: seq.length, invalid, headers, ambiguous: seq.length - seq.filter((c) => "ACGTU".includes(c)).length, alerts };
  }

  function showResult(el, r) {
    el.innerHTML = "";
    if (!r || r.empty) {
      el.appendChild(h("p", { class: "muted" }, (r && r.empty) || "Fill in the inputs to see the result."));
      return;
    }
    if (r.error) {
      // A tier-1 blocker: what is wrong and why, with the tool's one-click fix when it supplies one (r.fixLabel, r.onFix).
      const box = benchAlerts([{ level: "error", text: r.error, fixLabel: r.fixLabel, onFix: r.onFix }]);
      el.appendChild(box || h("p", { class: "error", role: "alert" }, r.error));
      return;
    }
    XK.lastResult = { r, el };   // read by the header "Copy Result & Link" button
    if (XK.onResult) XK.onResult(r, el);   // Lab Memory: settled calculations join the history
    // Guardrails take the fixed slot at the top of the result, so a warning never moves the inputs under the cursor.
    const aEl = benchAlerts(r.alerts); if (aEl) el.appendChild(aEl);
    const lines = [];
    if (r.primary) {
      el.appendChild(h("div", { class: "primary" }, h("div", { class: "primary-label" }, r.primary.label),
        h("div", { class: "primary-value" }, r.primary.value)));
      lines.push(r.primary.label + ": " + r.primary.value);
    }
    if (r.rows && r.rows.length) {
      el.appendChild(h("dl", { class: "rows" }, r.rows.map(([k, v]) => [h("dt", null, k), h("dd", null, v)])));
      r.rows.forEach(([k, v]) => lines.push(k + ": " + (v instanceof Node ? v.textContent : v)));
    }
    if (r.table) {
      el.appendChild(h("div", { class: "table-wrap" + (r.table.titleHead ? " th-title" : "") }, h("table", null,
        h("thead", null, h("tr", null, r.table.head.map((c) => h("th", null, c)))),
        h("tbody", null, r.table.rows.map((row) => h("tr", null, row.map((c) => h("td", null, c))))))));
      // A head or body cell may be an element (a unit that must keep its own case, say), and
      // joining those straight into the copied text would paste "[object HTMLSpanElement]".
      const cell = (c) => (c instanceof Node ? c.textContent : c);
      lines.push(r.table.head.map(cell).join("\t"));
      r.table.rows.forEach((row) => lines.push(row.map(cell).join("\t")));
    }
    if (r.steps) el.appendChild(h("ol", { class: "steps" }, r.steps.map((s) => h("li", null, s))));
    if (r.extra instanceof Node) el.appendChild(r.extra);
    const fEl = formulaBar(r.formula, resultMetrics(r), { equation: r.equation, refs: r.refs, basis: r.basis }); if (fEl) { el.appendChild(fEl); lines.push("Formula: " + r.formula); }
    if (r.note) el.appendChild(h("p", { class: "note" }, r.note));
    // Bench Notes & Friendly Reminders: practical advice specific to the reagent (r.benchNotes: string[]).
    const notesEl = benchNotesCard(r.benchNotes); if (notesEl) el.appendChild(notesEl);
    // Outbound links (r.links: [{label, href, title}]) open in a new tab and are never part of the copied text.
    const links = (r.links || []).filter(Boolean);
    if (links.length) {
      el.appendChild(h("div", { class: "result-links" }, links.map((l) =>
        h("a", { class: "btn btn-ext", href: l.href, target: "_blank", rel: "noopener noreferrer", title: l.title || "" }, l.label))));
    }
    // The method line sits directly under the readouts, above the buttons that act on them.
    for (const make of XK.resultStrips) {
      let strip = null;
      try { strip = make(r); } catch (e) { strip = null; }
      if (strip) el.appendChild(strip);
    }
    // Inside the shell the header's Copy Result & Link does the copying, so the card keeps one action row; a tool on its own keeps this button.
    const actions = h("div", { class: "result-actions" }, XK.resultHooks.length ? null : copyButton(() => lines.concat(r.steps || []).join("\n")));
    // Anything else that acts on a finished result - saving it to the rack, sharing the inputs that
    // produced it - registers a builder here. They belong to the shell, so a tool rendered on its own
    // (or in a test with no shell) simply gets the copy button.
    for (const make of XK.resultHooks) {
      let btn = null;
      try { btn = make(r); } catch (e) { btn = null; }
      if (btn) actions.appendChild(btn);
    }
    // A tool that can state its methods passes r.methods: a function returning the paragraph for the settings in use.
    if (typeof r.methods === "function" && XK.methodsCite) actions.appendChild(XK.methodsCite.button(r.methods));
    if (actions.children.length) el.appendChild(actions);
    // A tier-1 error means the numbers are not usable: lock the hand-offs so an invalid value is never saved or copied.
    const blocked = !!(XK.guardrailUI && aEl && aEl.getAttribute("data-blocked") === "1");
    // Rows that continue from a finished result (shell-only, like the hooks above).
    for (const make of XK.resultExtras) {
      let row = null;
      try { row = make(r, el); } catch (e) { row = null; }
      if (row) el.appendChild(row);
    }
    if (blocked) XK.guardrailUI.lock(el, true);
    // Decorators work on the finished card (the bench checklist and tube view of the recipe tools).
    for (const dec of XK.resultDecorators) {
      try { dec(r, el); } catch (e) { /* a decorator never takes the result down with it */ }
    }
    // A quiet closing line closes the result card of the solution calculators (r.closing = true or a string).
    if (r.closing) el.appendChild(h("p", { class: "bench-closing" }, typeof r.closing === "string" ? r.closing : BENCH_CLOSING));
  }

  const BENCH_CLOSING = "Double-check your pipette volume setting before dispensing. Wishing you clean results and a smooth day at the bench!";
  const BENCH_NOTES_TITLE = "Bench Notes & Friendly Reminders";
  /** The warm advice card shown under a result; null when there is nothing to say. */
  function benchNotesCard(items) {
    const list = (items || []).filter(Boolean);
    if (!list.length) return null;
    return h("aside", { class: "bench-notes", "aria-label": BENCH_NOTES_TITLE },
      h("h3", null, glyph("info", 14), h("span", null, BENCH_NOTES_TITLE)),
      h("ul", null, list.map((t) => h("li", null, t))));
  }

  /** The "+10% Pipetting Overage" switch of the multi-component calculators. factor() is 1.1 when on, else 1. */
  function overageField({ onChange, label, checked } = {}) {
    const input = h("input", { type: "checkbox" });
    if (checked) input.checked = true;
    if (onChange) input.addEventListener("change", onChange);
    return { el: h("div", { class: "field" }, h("label", { class: "check" }, input, h("span", null, label || "+10% Pipetting Overage")),
      h("div", { class: "hint" }, "Covers tip retention so the last tube is not short.")),
      input, on: () => input.checked, factor: () => (input.checked ? 1.1 : 1) };
  }

  function copyButton(getText) {
    const b = h("button", { type: "button", class: "btn-copy" }, "Copy result");
    b.addEventListener("click", async () => {
      const text = getText();
      try { await navigator.clipboard.writeText(text); }
      catch (e) { const t = h("textarea", null); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (_) {} t.remove(); }
      b.textContent = "Copied"; b.classList.add("ok");
      setTimeout(() => { b.textContent = "Copy result"; b.classList.remove("ok"); }, 1400);
    });
    return b;
  }

  /** Run fn(); show its result, or its error message. */
  function compute(resultEl, fn) {
    try { showResult(resultEl, fn()); } catch (e) { showResult(resultEl, { error: e.message }); }
  }

  /**
   * The colours a tool needs when it draws into a canvas or builds an SVG by hand, read from the
   * stylesheet at the moment of drawing so the figure follows the theme instead of freezing one.
   *
   * `page` is deliberately white in both themes: a figure that will be exported, pasted into a
   * protocol or printed is a figure on paper, and a dark one would arrive as a black rectangle.
   * Everything drawn on it is therefore the light-theme ink whatever the screen is set to.
   */
  function theme() {
    const cs = getComputedStyle(document.documentElement);
    const v = (name, fallback) => (cs.getPropertyValue(name) || "").trim() || fallback;
    return {
      page: "#fff",
      ink: "#1d1d1f", muted: "#6e6e73", line: "#d2d2d7", faint: "#e8e8ed",
      accent: v("--sol", "#0a66ff"),
      good: v("--cell", "#1f9d63"),
      warn: v("--eq", "#e07a10"),
      bad: "#d12f2f",
      series: [v("--sol", "#0a66ff"), v("--lab", "#e05a2b"), v("--cell", "#1f9d63"),
        v("--clone", "#7a3ff2"), v("--data", "#0e8fa8"), v("--seq", "#c2378f"), v("--mol", "#5b4bdb")],
    };
  }

  /** A 1.5px stroke monochrome icon (inherits the text colour), built with DOM nodes; unknown names give an empty span. */
  const GLYPHS = {
    check: "M3.5 8.5l3 3 6-7",
    pin: "M6 2.5h4l-.7 4 2 2.2H4.7l2-2.2zM8 8.7V13.5",
    arrow: "M3 8h10M9 4l4 4-4 4",
    back: "M13 8H3M7 4L3 8l4 4",
    close: "M4 4l8 8M12 4l-8 8",
    external: "M6 3.5H3.5v9h9V10M9 3h4v4M13 3L7.5 8.5",
    swap: "M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13",
    trash: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M7 7v4M9 7v4",
    edit: "M3 13l.7-3L11 2.7a1.4 1.4 0 012 2L5.7 12 3 13zM9.8 3.9l2 2",
    plus: "M8 3v10M3 8h10",
    chevron: "M6 3.5L10.5 8 6 12.5",
    info: "M8 2a6 6 0 100 12A6 6 0 008 2zM8 7.3v3.6M8 5.2v.1",
    play: "M5 3.2v9.6L12.6 8 5 3.2z",
    upload: "M8 10.5V3M5 5.5L8 3l3 2.5M3 10.5V13h10v-2.5",
    expand: "M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3",
    minus: "M3 8h10",
    layers: "M8 2.5l5.5 2.8L8 8.1 2.5 5.3 8 2.5zM2.5 8.2L8 11l5.5-2.8M2.5 11L8 13.8 13.5 11",
  };
  function glyph(name, size) {
    const d = GLYPHS[name];
    if (!d || typeof document === "undefined" || !document.createElementNS) return h("span", { "aria-hidden": "true" });
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    const px = String(size || 16);
    [["viewBox", "0 0 16 16"], ["width", px], ["height", px], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "1.5"],
      ["stroke-linecap", "round"], ["stroke-linejoin", "round"], ["aria-hidden", "true"], ["class", "glyph"]].forEach(([k, v]) => svg.setAttribute(k, v));
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
    return svg;
  }

  // ---- Compact workbench: pills, unit pills and a two-column layout with a schematic above the result ----
  /** A row of pill buttons. options: [{value, label, title}]; set(value) marks the active one; onPick(value) runs on a click. */
  function pills(label, options, onPick, cls) {
    const el = h("div", { class: "wb-pills" + (cls ? " " + cls : ""), role: "group", "aria-label": label });
    const btns = options.map((o) => {
      const b = h("button", { type: "button", class: "wb-pill", title: o.title || "", "data-v": o.value, "aria-pressed": "false" }, o.label);
      b.addEventListener("click", () => onPick(o.value));
      el.appendChild(b);
      return b;
    });
    return { el, btns, set(v) {
      btns.forEach((b) => { const on = b.dataset.v === String(v); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
    } };
  }

  /**
   * The Dilution Factor / Mixing Ratio toggle. A hidden select keeps the choice in Share links and saved inputs.
   * mode() is "factor" (1 in X total) or "mix" (1 : Y parts diluent); both name the same dilution, 5X = 1:4.
   */
  function ratioToggle(onChange) {
    const OPTS = [{ value: "factor", label: "Dilution Factor (1 in X total)", title: "5X means 1 part stock + 4 parts diluent = 5 parts total" },
      { value: "mix", label: "Mixing Ratio (1 : Y parts)", title: "1:4 means 1 part stock + 4 parts diluent = 5 parts total" }];
    const sel = h("select", { class: "xk-select", hidden: "hidden", "aria-label": "Ratio convention", tabindex: "-1" }, OPTS.map((o) => h("option", { value: o.value }, o.label)));
    const hint = h("div", { class: "hint" });
    const p = pills("Ratio convention", OPTS, (v) => { const prev = sel.value; sel.value = v; sync(); if (onChange) onChange(v, prev); }, "dil-toggle");
    function sync() {
      p.set(sel.value);
      hint.textContent = sel.value === "mix" ? "1:4 = 1 part stock + 4 parts diluent = 5 parts total (5X)." : "5X = 1 part stock + 4 parts diluent = 5 parts total (1:4).";
    }
    sel.addEventListener("change", sync);
    sync();
    const el = h("div", { class: "field" }, [h("label", null, "Ratio convention"), p.el, sel, hint]);
    return { el, select: sel, mode: () => sel.value, sync };
  }

  /**
   * One-click unit choice: the unit stays a single select attached to the number box, with every unit (common and extended)
   * in grouped optgroups. There is no second row of unit pills and no "more" button. `list` is kept in the signature
   * for older callers; the units that exist in the select define the groups.
   */
  const UNIT_GROUPS = [
    ["Molar concentration", /^[mµunpf]?M$/], ["Mass concentration", /^[mµun]?g\/[mµun]?L$/], ["Activity", /^U\//],
    ["Fold and percent", /^(X|%.*)$/], ["Volume", /^[mµun]?L$/], ["Mass", /^[mµun]?g$/], ["Amount", /^[mµunpf]?mol$/],
  ];
  function unitPills(field) {
    const sel = field.select;
    if (!sel || sel.querySelector("optgroup")) return null;
    const opts = Array.from(sel.options), cur = sel.value;
    const buckets = new Map();
    opts.forEach((o) => {
      const hit = UNIT_GROUPS.find(([, re]) => re.test(o.value));
      const key = hit ? hit[0] : "Other";
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(o);
    });
    field.el.classList.add("wb-unit");
    if (buckets.size > 1) {
      sel.textContent = "";
      UNIT_GROUPS.map((g) => g[0]).concat(["Other"]).forEach((name) => {
        if (buckets.has(name)) sel.appendChild(h("optgroup", { label: name }, buckets.get(name)));
      });
      sel.value = cur;
    }
    return { sync() {} };
  }

  /**
   * Preset pills for a numberField: one pill per value plus Custom. The field stays in the DOM (Share links and saved inputs read it)
   * but is hidden while its value is one of the pills; Custom, or a value outside the pills, shows it. Returns { el, sync }.
   * `fmt(v)` makes the pill label; `after()` runs once a pill has changed the field (usually the tool's recalculation).
   */
  function valuePills(field, list, label, fmt, after) {
    field.el.classList.add("wb-custom");
    const group = pills(label, list.map((v) => ({ value: v, label: fmt ? fmt(v) : v })).concat([{ value: "custom", label: "Custom", title: "Type any value" }]), (v) => {
      if (v === "custom") { field.el.classList.add("wb-custom-open"); const i = field.el.querySelector("input"); if (i) i.focus(); }
      else { field.el.classList.remove("wb-custom-open"); field.set(v); }
      if (after) after(v);
    });
    const sync = () => {
      const cur = field.raw().trim(), hit = list.indexOf(cur) >= 0;
      if (!hit) field.el.classList.add("wb-custom-open");
      group.set(hit && !field.el.classList.contains("wb-custom-open") ? cur : "custom");
    };
    sync();
    return { el: group.el, sync };
  }

  /** layout() with a schematic slot above the result, a two-column workbench grid and the compact page header. */
  function workbench(rootEl, opts) {
    const result = layout(rootEl, opts);
    const card = result.parentNode;
    card.parentNode.classList.add("wb-grid");
    const diagram = h("div", { class: "wb-diagram" });
    card.insertBefore(diagram, result);
    // The shared page header is tightened for these tools only (see the .wb-page rules in app.css).
    setTimeout(() => { const pg = rootEl.closest && rootEl.closest(".page"); if (pg) pg.classList.add("wb-page"); }, 0);
    return { result, diagram };
  }

  // Empty states: one 24px monochrome line-art icon (stroke 1.5) and a single calm sentence.
  const EMPTY_ICONS = {
    tube: '<path d="M9 3h6M10 3v6.5L5.6 18a2.2 2.2 0 0 0 2 3.2h8.8a2.2 2.2 0 0 0 2-3.2L14 9.5V3"/><path d="M7.6 15h8.8"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.9-4.9"/>',
    log: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h5"/>',
  };
  /**
   * Unified file dropzone: a centred panel with a primary button, a native input kept
   * visually hidden (still keyboard-focusable) and drag-and-drop. onFiles receives a FileList/array.
   * Returns the element; el.input is the native input and el.setStatus(text) fills the filename line.
   */
  function dropzone(opts) {
    const o = opts || {};
    const input = h("input", { type: "file", class: "file-dropzone-input", "data-no-remember": "1" });
    if (o.accept) input.setAttribute("accept", o.accept);
    if (o.multiple) input.multiple = true;
    if (o.label) input.setAttribute("aria-label", o.label);
    const status = h("span", { class: "file-dropzone-status", "aria-live": "polite" });
    const btn = h("span", { class: "file-dropzone-btn" }, o.button || "Choose file");
    const parts = [];
    if (o.title) parts.push(h("b", { class: "file-dropzone-title" }, o.title));
    if (o.hint) parts.push(h("span", { class: "file-dropzone-hint" }, o.hint));
    // The label wraps the input so the whole zone is clickable and focus-within shows the ring.
    const el = h("label", { class: "file-dropzone" + (o.className ? " " + o.className : "") }, ...parts, btn, status, input);
    const take = (files) => {
      if (!files || !files.length) return;
      el.setStatus(files.length > 1 ? files.length + " files selected" : files[0].name);
      o.onFiles(files);
    };
    input.addEventListener("change", () => { const f = Array.from(input.files || []); input.value = ""; take(f); });
    ["dragenter", "dragover"].forEach((ev) => el.addEventListener(ev, (e) => { e.preventDefault(); el.classList.add("is-over"); }));
    ["dragleave", "drop"].forEach((ev) => el.addEventListener(ev, (e) => { e.preventDefault(); el.classList.remove("is-over"); }));
    el.addEventListener("drop", (e) => {
      e.stopPropagation();
      const f = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      take(o.multiple ? f : f.slice(0, 1));
    });
    el.input = input;
    el.setStatus = (t) => { status.textContent = t || ""; };
    return el;
  }
  function emptyState(kind, ...children) {
    const svg = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (EMPTY_ICONS[kind] || EMPTY_ICONS.search) + "</svg>";
    return h("div", { class: "empty-state" }, h("span", { class: "empty-ico", "aria-hidden": "true", html: svg }), h("p", { class: "empty-text" }, ...children));
  }
  XK.ui = { emptyState, theme, h, glyph, dropzone, numberField, selectField, segmented, textArea, layout, showResult, compute, copyButton, benchNotesCard, overageField, BENCH_CLOSING,
    formulaBar, metricsFromFormula, benchAlerts, seqClean, pills, valuePills, unitPills, workbench };
  // Also on XK itself: tools reach for these by name, and they are not only part of a result.
  XK.formulaBar = formulaBar;
  XK.metricsFromFormula = metricsFromFormula;
  XK.baseline = { metricOf, resultMetrics, baselineLine, get: baseGet, set: baseSet };
  XK.benchAlerts = benchAlerts;
  XK.ui.ratioToggle = ratioToggle;
  XK.seqClean = seqClean;
  // Builders for the buttons under a result; the shell fills this in (see showResult).
  XK.resultHooks = XK.resultHooks || [];
  XK.resultExtras = XK.resultExtras || [];
  XK.resultDecorators = XK.resultDecorators || [];
  XK.resultStrips = XK.resultStrips || [];
  XK.tools = XK.tools || [];
  // app.js replaces this once the shell is running (it also resolves anything waiting on the file).
  XK.registerTool = (def) => XK.tools.push(def);
  // A panel is a calculator that lives inside another tool's page (the Solution & Dilution Suite tabs): it is
  // never listed as a tool of its own. The shell renders it with XK.embedPanel.
  XK.panels = XK.panels || {};
  XK.registerPanel = (def) => { XK.panels[def.id] = def; };
})(typeof globalThis !== "undefined" ? globalThis : this);
