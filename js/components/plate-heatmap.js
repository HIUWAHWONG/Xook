/*
 * Xook - plate heatmap: a compact, clickable microplate view (96-well A1-H12 or 384-well A1-P24).
 *
 * Wells are shaded from light to deep blue by signal, ringed by role (Standard, Control, Unknown) and can be
 * clicked (or focused and activated with Enter or Space) to toggle an "excluded" state. The component never
 * touches the user's pasted text: it reports the toggle and the tool recalculates from the same readings with
 * the excluded wells left out. Hover or focus shows a tooltip with the well ID, raw value and whatever the
 * tool supplies through info(well) (calculated concentration, residual %).
 *
 * XK.plateHeatmap.create(opts) returns { el, set(state), destroy() }.
 *   opts.onToggle(well, excluded)  called after a well is clicked
 *   opts.legend                    false hides the legend line
 *   state: { format: 96|384, values: [[number|null]], roles: {well: "S"|"C"|"U"}, excluded: Set|Array,
 *            info(well) -> {label?, conc?, unit?, residual?, note?} | null, picked: Set|Array (optional) }
 *
 * Pure helpers (shade, wellName, residualPct) are exposed for tests. No third-party code.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const ROW_LETTERS = "ABCDEFGHIJKLMNOP";
  const FORMATS = { 96: { rows: 8, cols: 12 }, 384: { rows: 16, cols: 24 } };
  const ROLE_NAMES = { S: "Standard", C: "Control", U: "Unknown" };
  const LOW = [239, 246, 255], HIGH = [29, 78, 216]; // #EFF6FF to #1D4ED8

  const wellName = (r, c) => ROW_LETTERS[r] + (c + 1);
  const fmt = (v) => (typeof v === "number" && isFinite(v) ? String(+v.toPrecision(4)) : "");

  /** Fill colour for a value on a min..max scale, plus whether dark text is needed on top of it. */
  function shade(v, lo, hi) {
    if (typeof v !== "number" || !isFinite(v)) return null;
    const t = hi > lo ? Math.max(0, Math.min(1, (v - lo) / (hi - lo))) : 0.5;
    const rgb = LOW.map((a, i) => Math.round(a + (HIGH[i] - a) * t));
    return { css: "rgb(" + rgb.join(",") + ")", t, darkText: t < 0.55 };
  }
  /** Residual of a back-calculated standard as a percentage of its nominal concentration. */
  function residualPct(back, nominal) {
    return typeof back === "number" && typeof nominal === "number" && nominal !== 0 ? 100 * (back - nominal) / nominal : null;
  }
  const asSet = (x) => (x instanceof Set ? x : new Set(x || []));

  function create(opts) {
    opts = opts || {};
    const h = XK.ui && XK.ui.h;
    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
    const el = mk("div", "xk-ph");
    const grid = mk("div", "xk-ph-grid");
    const tip = mk("div", "xk-ph-tip"); tip.setAttribute("role", "tooltip"); tip.hidden = true;
    const legend = mk("p", "xk-ph-legend");
    el.append(grid, tip);
    if (opts.legend !== false) el.appendChild(legend);
    let state = null, cells = {}, builtFormat = 0;

    function build(format) {
      const f = FORMATS[format];
      grid.textContent = ""; cells = {}; builtFormat = format;
      grid.className = "xk-ph-grid xk-ph-" + format;
      grid.style.setProperty("--xk-ph-cols", String(f.cols));
      grid.appendChild(mk("span", "xk-ph-corner"));
      for (let c = 0; c < f.cols; c++) grid.appendChild(mk("span", "xk-ph-axis", format === 384 && c % 2 === 1 ? "" : String(c + 1)));
      for (let r = 0; r < f.rows; r++) {
        grid.appendChild(mk("span", "xk-ph-axis", ROW_LETTERS[r]));
        for (let c = 0; c < f.cols; c++) {
          const n = wellName(r, c), b = mk("button", "xk-ph-well");
          b.type = "button"; b.dataset.well = n; b.setAttribute("aria-pressed", "false");
          b.addEventListener("click", () => toggle(n));
          b.addEventListener("mouseenter", () => showTip(n, b));
          b.addEventListener("focus", () => showTip(n, b));
          b.addEventListener("mouseleave", hideTip);
          b.addEventListener("blur", hideTip);
          cells[n] = b; grid.appendChild(b);
        }
      }
    }

    function toggle(n) {
      if (!state) return;
      const ex = asSet(state.excluded), on = !ex.has(n);
      if (on) ex.add(n); else ex.delete(n);
      state.excluded = ex;
      paint();
      if (opts.onToggle) opts.onToggle(n, on);
    }

    function lines(n) {
      const f = FORMATS[state.format], m = /^([A-P])(\d+)$/.exec(n);
      const r = ROW_LETTERS.indexOf(m[1]), c = +m[2] - 1;
      const v = state.values && state.values[r] ? state.values[r][c] : null;
      const info = (state.info && state.info(n)) || {};
      const role = state.roles && state.roles[n], ex = asSet(state.excluded).has(n);
      const out = [n + (role ? " \u00b7 " + ROLE_NAMES[role] : "") + (info.label ? " \u00b7 " + info.label : "")];
      out.push("Raw " + (typeof v === "number" ? fmt(v) : "no reading"));
      if (typeof info.conc === "number") out.push("Conc. " + fmt(info.conc) + (info.unit ? " " + info.unit : ""));
      else if (info.note) out.push(info.note);
      if (typeof info.residual === "number") out.push("Residual " + (info.residual > 0 ? "+" : "") + info.residual.toFixed(1) + "%");
      if (ex) out.push("Excluded (click to include)");
      return out;
    }
    function showTip(n, b) {
      if (!state) return;
      tip.textContent = "";
      lines(n).forEach((t, i) => tip.appendChild(mk("div", i ? "xk-ph-tip-l" : "xk-ph-tip-h", t)));
      tip.hidden = false;
      const host = el.getBoundingClientRect(), r = b.getBoundingClientRect();
      const w = tip.offsetWidth, x = Math.max(0, Math.min(host.width - w, r.left - host.left + r.width / 2 - w / 2));
      tip.style.left = x + "px";
      tip.style.top = Math.max(0, r.top - host.top - tip.offsetHeight - 6) + "px";
    }
    function hideTip() { tip.hidden = true; }

    function paint() {
      if (!state) return;
      const f = FORMATS[state.format], ex = asSet(state.excluded), picked = asSet(state.picked);
      let lo = Infinity, hi = -Infinity;
      for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) {
        const v = state.values && state.values[r] ? state.values[r][c] : null;
        if (typeof v === "number" && !ex.has(wellName(r, c))) { if (v < lo) lo = v; if (v > hi) hi = v; }
      }
      let nEx = 0;
      for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) {
        const n = wellName(r, c), b = cells[n];
        const v = state.values && state.values[r] ? state.values[r][c] : null;
        const role = state.roles && state.roles[n], isEx = ex.has(n);
        const s = isEx ? null : shade(v, lo, hi);
        b.className = "xk-ph-well" + (role ? " xk-ph-" + role : "") + (isEx ? " is-excluded" : "") + (s && s.darkText === false ? " is-dark" : "")
          + (picked.has(n) ? " is-picked" : "") + (typeof v !== "number" ? " is-empty" : "");
        b.style.background = s ? s.css : "";
        b.textContent = state.format === 96 && role ? role : "";
        b.disabled = typeof v !== "number" && !isEx;
        b.setAttribute("aria-pressed", isEx ? "true" : "false");
        b.setAttribute("aria-label", lines(n).join(", "));
        if (isEx) nEx++;
      }
      legend.textContent = "";
      legend.append(
        mk("span", "xk-ph-key xk-ph-key-s", "S Standard"), mk("span", "xk-ph-key xk-ph-key-c", "C Control"), mk("span", "xk-ph-key xk-ph-key-u", "U Unknown"),
        mk("span", "xk-ph-ramp"), mk("span", "xk-ph-note", "Click a well to exclude it from the fit" + (nEx ? " (" + nEx + " excluded)" : "") + ". Your pasted text is not changed."));
    }

    function set(next) {
      state = Object.assign({ format: 96, values: [], roles: {}, excluded: new Set() }, next || {});
      state.excluded = asSet(state.excluded);
      if (!FORMATS[state.format]) state.format = 96;
      if (builtFormat !== state.format) build(state.format);
      paint();
    }
    return { el, set, destroy() { hideTip(); el.remove(); } };
  }

  XK.plateHeatmap = { create, shade, wellName, residualPct, FORMATS, ROW_LETTERS };
})(typeof window !== "undefined" ? window : globalThis);
