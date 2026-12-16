/* The controls shared by the figure tools: pasted-data parsing, the appearance panel and
   the export buttons. Loaded with those tools, not on every page. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const { h } = XK.ui;

  /** Split pasted text into rows of cells. Tabs (from a spreadsheet), commas or runs of spaces. */
  function parseGrid(text) {
    const lines = String(text || "").split(/\r?\n/).filter((l) => l.trim() !== "");
    const sep = lines.some((l) => l.includes("\t")) ? /\t/ : lines.some((l) => l.includes(",")) ? /\s*,\s*/ : /\s+/;
    return lines.map((l) => l.trim().split(sep).map((c) => c.trim()));
  }
  const num = (v) => {
    const n = parseFloat(String(v).replace(/[^\d.eE+-]/g, ""));
    return isFinite(n) ? n : NaN;
  };
  /** Does this row look like a header? (its cells after the first are not numbers) */
  const isHeader = (row) => row.length > 1 && row.slice(1).every((c) => !isFinite(num(c)));

  /** Columns of numbers, one group per column, with the header row as the group names. */
  function columnGroups(text) {
    const rows = parseGrid(text);
    if (!rows.length) return { names: [], groups: [] };
    let names = null, start = 0;
    if (isHeader(rows[0]) || (rows[0].length > 1 && rows[0].every((c) => !isFinite(num(c))))) { names = rows[0]; start = 1; }
    const width = Math.max(...rows.slice(start).map((r) => r.length), names ? names.length : 0);
    const groups = [];
    for (let c = 0; c < width; c++) {
      const vals = [];
      for (let r = start; r < rows.length; r++) {
        const v = num(rows[r][c]);
        if (isFinite(v)) vals.push(v);
      }
      groups.push(vals);
    }
    return { names: names || groups.map((_, i) => "Group " + (i + 1)), groups };
  }

  /** Two columns of numbers: x and y. Extra columns become replicate y values. */
  function xyPairs(text) {
    const rows = parseGrid(text);
    const out = [];
    for (const r of rows) {
      const x = num(r[0]);
      if (!isFinite(x)) continue;
      const ys = r.slice(1).map(num).filter(isFinite);
      if (ys.length) out.push({ x, ys });
    }
    return out;
  }

  const field = (label, control) => h("label", { class: "fig-field" }, h("span", null, label), control);
  function select(value, options, onChange) {
    const s = h("select", null, options.map((o) => {
      const opt = h("option", { value: o.value !== undefined ? o.value : o }, o.label || o.value || o);
      return opt;
    }));
    s.value = value;
    s.addEventListener("change", onChange);
    return s;
  }
  function textInput(value, placeholder, onChange) {
    const i = h("input", { type: "text", placeholder: placeholder || "" });
    i.value = value || "";
    i.addEventListener("input", onChange);
    return i;
  }
  function checkbox(label, checked, onChange) {
    const c = h("input", { type: "checkbox" });
    c.checked = !!checked;
    c.addEventListener("change", onChange);
    return h("label", { class: "fig-check" }, c, h("span", null, label));
  }

  /**
   * A labelled slider that shows its own value. `format` turns the number into what is shown beside
   * the label; `onChange` is given the number. Returns {el, input, value(), set(v), disabled(b)}.
   */
  function slider(label, { min, max, step, value, format, onChange }) {
    const input = h("input", { type: "range", min: String(min), max: String(max), step: String(step || 1) });
    input.value = String(value);
    const show = format || ((v) => String(v));
    const readout = h("span", { class: "fig-slider-value" }, show(Number(value)));
    const name = h("span", null, label);
    input.addEventListener("input", () => {
      readout.textContent = show(Number(input.value));
      onChange(Number(input.value));
    });
    const el = h("label", { class: "fig-slider" }, h("span", { class: "fig-slider-head" }, name, readout), input);
    return {
      el, input,
      value: () => Number(input.value),
      set(v) { input.value = String(v); readout.textContent = show(Number(v)); },
      disabled(b) { input.disabled = !!b; el.classList.toggle("is-off", !!b); },
    };
  }

  const SIZES = { s: [460, 320], m: [640, 420], l: [820, 540], sq: [520, 500], tall: [460, 560] };

  /**
   * The appearance panel. `saved` is a plain object kept by the tool, `onChange` redraws.
   * Returns {el, v} where v is that same object, with defaults filled in.
   */
  function appearance(saved, onChange, opts) {
    opts = opts || {};
    const v = Object.assign({ title: "", xLabel: opts.xLabel || "", yLabel: opts.yLabel || "",
      palette: "bright", font: "sans", fontSize: 13, size: "m", grid: true, legend: true }, saved);
    const redraw = () => onChange(v);
    const rows = [
      field("Title", textInput(v.title, "none", (e) => { v.title = e.target.value; redraw(); })),
      field("X axis label", textInput(v.xLabel, "none", (e) => { v.xLabel = e.target.value; redraw(); })),
      field("Y axis label", textInput(v.yLabel, "none", (e) => { v.yLabel = e.target.value; redraw(); })),
      field("Colours", select(v.palette, Object.keys(XK.plot.PALETTES).map((k) => ({ value: k, label: k[0].toUpperCase() + k.slice(1) })),
        (e) => { v.palette = e.target.value; redraw(); })),
      field("Font", select(v.font, [{ value: "sans", label: "Arial" }, { value: "system", label: "System" },
        { value: "serif", label: "Times" }, { value: "mono", label: "Mono" }], (e) => { v.font = e.target.value; redraw(); })),
      field("Text size", select(String(v.fontSize), [{ value: "11", label: "Small" }, { value: "13", label: "Medium" },
        { value: "16", label: "Large" }, { value: "19", label: "Extra large" }], (e) => { v.fontSize = +e.target.value; redraw(); })),
      field("Figure size", select(v.size, [{ value: "s", label: "Small" }, { value: "m", label: "Medium" },
        { value: "l", label: "Large" }, { value: "sq", label: "Square" }, { value: "tall", label: "Tall" }],
        (e) => { v.size = e.target.value; redraw(); })),
    ];
    if (opts.extra) rows.push(...opts.extra(v, redraw));
    const checks = h("div", { class: "fig-checks" },
      checkbox("Grid lines", v.grid, (e) => { v.grid = e.target.checked; redraw(); }),
      opts.noLegend ? null : checkbox("Legend", v.legend, (e) => { v.legend = e.target.checked; redraw(); }),
      ...(opts.extraChecks ? opts.extraChecks(v, redraw) : []));
    return { v, el: h("details", { class: "card fig-appearance" }, h("summary", null, "Appearance"),
      h("div", { class: "fig-opts" }, rows), checks) };
  }

  /** Width and height for the chosen size. */
  const dims = (v) => SIZES[v.size] || SIZES.m;

  /** Base options for XK.plot.figure() from the appearance panel. */
  function figureOpts(v, extra) {
    const [width, height] = dims(v);
    return Object.assign({ width, height, title: v.title, xLabel: v.xLabel, yLabel: v.yLabel,
      palette: v.palette, font: v.font, fontSize: v.fontSize, grid: v.grid }, extra);
  }

  // ---------- the Style drawer: presets, labels, palettes, transparent PNG ----------
  const STYLE_PALETTES = {
    default: null,
    okabe: ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#56B4E9", "#CC79A7", "#F0E442", "#000000"],
    npg: ["#E64B35", "#4DBBD5", "#00A087", "#3C5488", "#F39B7F", "#8491B4", "#91D1C2", "#DC0000"],
    grayscale: ["#1a1a1a", "#6b6b6b", "#9a9a9a", "#c2c2c2", "#454545", "#808080", "#adadad", "#d6d6d6"],
  };
  const STYLE_PALETTE_LABELS = [["default", "Default"], ["okabe", "Okabe-Ito (Colorblind-safe)"], ["npg", "Nature / NPG"], ["grayscale", "Grayscale"]];
  const PRESETS = {
    standard: { label: "Standard", width: null, text: 1, axis: 1, data: 1, grid: true },
    journal: { label: "Journal (85 mm)", width: 321.26, targetPx: 9.33, axis: 1.6, data: 1, grid: false },
    slide: { label: "Slide / PPT", width: null, text: 1.45, axis: 2, data: 1.6, grid: true },
  };
  const defaultStyle = () => ({ preset: "standard", title: "", xLabel: "", yLabel: "", palette: "default", transparent: false });
  /** True when a style would change nothing in the figure (a transparent PNG alone does not count). */
  const isPlainStyle = (st) => st.preset === "standard" && !st.title && !st.xLabel && !st.yLabel && st.palette === "default";

  /** Read an attribute's first-seen value, remembering it so a style can be re-applied or undone. */
  function origAttr(el, name) {
    const key = "data-xk0-" + name;
    if (el.getAttribute(key) === null) {
      const cur = el.getAttribute(name);
      el.setAttribute(key, cur === null ? "" : cur);
    }
    const v = el.getAttribute(key);
    return v === "" ? null : v;
  }
  const setOrDrop = (el, name, v) => { if (v === null || v === undefined) el.removeAttribute(name); else el.setAttribute(name, String(v)); };
  const layerOf = (el) => {
    for (let n = el; n && n.getAttribute; n = n.parentNode) { const l = n.getAttribute("data-layer"); if (l) return l; }
    return "";
  };

  /**
   * Restyle an SVG in place from a style object {preset, title, xLabel, yLabel, palette, transparent}.
   * Every change is computed from the values first seen on each element, so applying twice gives the
   * same figure and the standard style restores the original. `forExport` makes the background clear
   * when `transparent` is set. Needs only querySelectorAll, get/setAttribute and textContent.
   */
  function applyStyle(svg, st, forExport) {
    const preset = PRESETS[st.preset] || PRESETS.standard;
    const all = Array.from(svg.querySelectorAll("*"));
    // Size: the journal preset fixes the width at 85 mm (321 px at 96 dpi); the viewBox keeps the drawing whole.
    const w0 = parseFloat(origAttr(svg, "width")), h0 = parseFloat(origAttr(svg, "height"));
    const vbW = svg.getAttribute("viewBox") ? parseFloat(svg.getAttribute("viewBox").split(/[\s,]+/)[2]) : w0;
    let scale = 1;
    if (isFinite(w0) && isFinite(h0)) {
      const w = preset.width || w0;
      svg.setAttribute("width", String(w)); svg.setAttribute("height", String(+(h0 * w / w0).toFixed(2)));
      scale = (vbW || w0) / w; // viewBox units per CSS pixel
    }
    const texts = all.filter((e) => e.tagName === "text" || e.localName === "text");
    const sizeOf = (t) => parseFloat(origAttr(t, "font-size"));
    const sizes = texts.map(sizeOf).filter(isFinite);
    const base = sizes.length ? Math.min(...sizes) : 0;
    const maxMult = 1.45;
    for (const t of texts) {
      const fs = sizeOf(t);
      if (!isFinite(fs) || !base) continue;
      // Journal text is sized for the printed column: the smallest label lands near 7 pt.
      const mult = preset.targetPx ? Math.min(maxMult, preset.targetPx * scale / base) : (preset.text || 1);
      t.setAttribute("font-size", String(+(fs * mult).toFixed(2)));
    }
    for (const e of all) {
      const layer = layerOf(e);
      if (e.getAttribute("data-layer") === "grid") setOrDrop(e, "display", preset.grid ? null : "none");
      const sw = origAttr(e, "stroke-width");
      if (sw !== null && isFinite(parseFloat(sw))) {
        const k = layer === "axes" ? preset.axis : layer === "data" ? preset.data : 1;
        e.setAttribute("stroke-width", String(+(parseFloat(sw) * k).toFixed(2)));
      }
    }
    // Labels: a typed text replaces the default; empty restores it.
    for (const [role, key] of [["title", "title"], ["xlabel", "xLabel"], ["ylabel", "yLabel"]]) {
      for (const t of texts) {
        if (t.getAttribute("data-role") !== role) continue;
        const was = t.getAttribute("data-xk0-text") === null ? (t.setAttribute("data-xk0-text", t.textContent), t.textContent) : t.getAttribute("data-xk0-text");
        t.textContent = st[key] ? st[key] : was;
      }
    }
    // Palette: swap the colours of the source palette for the chosen one, position by position.
    const src = XK.plot.PALETTES[svg.getAttribute("data-palette") || "bright"] || XK.plot.PALETTES.bright;
    const dst = STYLE_PALETTES[st.palette];
    const index = {};
    src.forEach((c, i) => { if (!(c.toLowerCase() in index)) index[c.toLowerCase()] = i; });
    for (const e of all) {
      for (const a of ["fill", "stroke"]) {
        const o = origAttr(e, a);
        if (o === null) continue;
        const i = index[o.toLowerCase()];
        e.setAttribute(a, dst && i !== undefined ? dst[i % dst.length] : o);
      }
    }
    // Background: clear only for an export.
    for (const e of all) if (e.getAttribute("data-role") === "bg") {
      const o = origAttr(e, "fill");
      if (forExport && st.transparent) e.setAttribute("fill-opacity", "0"); else e.removeAttribute("fill-opacity");
      if (o !== null) e.setAttribute("fill", o);
    }
    return svg;
  }

  /** What the export buttons pass to savePNG for a style. */
  const pngOptions = (st) => ({ transparent: !!st.transparent });

  /**
   * Download buttons with a collapsed Style drawer. getSVG() returns the current <svg> element.
   * The style is applied to the figure on screen as it is changed (and again when the tool redraws
   * it) and to a copy for each download. Returns a div; its `.fig-actions` row holds the buttons.
   */
  function exportBar(getSVG, basename, extraButtons) {
    const st = defaultStyle();
    const btn = (label, fn, cls) => {
      const b = h("button", { type: "button", class: "btn " + (cls || "") }, label);
      b.addEventListener("click", fn);
      return b;
    };
    // The figure to download: the live one when the style is plain, else a styled copy.
    const prepared = () => {
      const live = getSVG();
      if (!live || (isPlainStyle(st) && !st.transparent)) return live;
      const copy = applyStyle(live.cloneNode(true), st, true);
      // The bookkeeping that lets the style be undone has no place in a downloaded file.
      for (const e of [copy, ...Array.from(copy.querySelectorAll("*"))]) {
        for (const a of Array.from(e.attributes || [])) if (a.name.indexOf("data-xk0-") === 0) e.removeAttribute(a.name);
      }
      return copy;
    };
    let watched = null;
    const observer = typeof MutationObserver === "function" ? new MutationObserver(() => refresh(false)) : null;
    function refresh(rewatch) {
      const svg = getSVG();
      if (!svg || !svg.querySelectorAll) return;
      if (!isPlainStyle(st) || svg.getAttribute("data-xk0-width") !== null) applyStyle(svg, st, false);
      // A tool that redraws replaces the svg in its stage; style the new one as it arrives.
      if (observer && svg.parentNode && (rewatch || watched !== svg.parentNode)) {
        observer.disconnect(); observer.observe(svg.parentNode, { childList: true }); watched = svg.parentNode;
      }
    }
    const update = () => refresh(true);
    const drawer = h("details", { class: "fig-style" }, h("summary", null, "Style"),
      h("div", { class: "fig-opts" },
        field("Preset", noRemember(select(st.preset, Object.keys(PRESETS).map((k) => ({ value: k, label: PRESETS[k].label })),
          (e) => { st.preset = e.target.value; update(); }))),
        field("Palette", noRemember(select(st.palette, STYLE_PALETTE_LABELS.map(([value, label]) => ({ value, label })),
          (e) => { st.palette = e.target.value; update(); }))),
        field("Plot Title", noRemember(textInput("", "default", (e) => { st.title = e.target.value; update(); }))),
        field("X Label", noRemember(textInput("", "default", (e) => { st.xLabel = e.target.value; update(); }))),
        field("Y Label", noRemember(textInput("", "default", (e) => { st.yLabel = e.target.value; update(); })))),
      h("div", { class: "fig-checks" },
        noRemember(checkbox("Transparent background", st.transparent, (e) => { st.transparent = e.target.checked; }))),
      h("p", { class: "note" }, "Style changes the figure and its downloads. Titles and labels replace the ones the tool drew; leave a box empty to keep the default. The transparent background applies to downloads only."));
    return h("div", { class: "fig-bar" },
      h("div", { class: "fig-actions" },
        btn("Download SVG", () => XK.plot.saveSVG(prepared(), basename + ".svg"), "btn-primary"),
        btn("PNG (300 dpi)", () => XK.plot.savePNG(prepared(), basename + ".png", 3, pngOptions(st))),
        btn("PNG (screen)", () => XK.plot.savePNG(prepared(), basename + "@1x.png", 1, pngOptions(st))),
        ...(extraButtons || [])),
      drawer);
  }
  /** Keep a control out of the Share link and the remembered form values. */
  function noRemember(el) {
    const input = el.querySelector ? (el.matches && el.matches("input,select") ? el : el.querySelector("input,select")) : el;
    if (input) input.setAttribute("data-no-remember", "");
    return el;
  }

  /** The standard two-column frame: controls on the left, figure on the right. */
  function frame(root, { controls, stage, below }) {
    const wrap = h("div", { class: "fig-wrap" },
      h("div", { class: "fig-side" }, controls),
      h("div", { class: "fig-main" }, stage));
    root.appendChild(wrap);
    if (below) root.appendChild(below);
    attachJumpPill(wrap);
    return wrap;
  }

  /** Which way the floating jump pill points: null (hidden), "result" (go down) or "inputs" (go up).
      Pure so it can be tested: narrow = single-column layout, pageH/viewH in px, mainTop = top of the figure area in the viewport. */
  function jumpState({ narrow, pageH, viewH, mainTop }) {
    if (!narrow || !(viewH > 0) || pageH <= viewH * 1.5) return null;
    return mainTop < viewH * 0.5 ? "inputs" : "result";
  }

  /** Narrow screens only: a quiet floating button that jumps between the inputs and the figure of a two-column tool. */
  function attachJumpPill(wrap) {
    if (typeof window === "undefined" || !window.matchMedia || !wrap.querySelector) return;
    const side = wrap.querySelector(".fig-side"), main = wrap.querySelector(".fig-main");
    if (!side || !main) return;
    const mq = window.matchMedia("(max-width: 900px)");
    const pill = h("button", { class: "fig-jump", type: "button", hidden: "" });
    pill.setAttribute("data-no-remember", "");
    let mode = null, queued = false;
    function refresh() {
      queued = false;
      if (!wrap.isConnected) { cleanup(); return; }
      const de = document.documentElement;
      const next = jumpState({ narrow: mq.matches, pageH: de.scrollHeight, viewH: window.innerHeight, mainTop: main.getBoundingClientRect().top });
      if (next === mode) return;
      mode = next;
      pill.hidden = !next;
      if (next) pill.textContent = next === "inputs" ? "Edit inputs \u2191" : "View result \u2193";
    }
    function schedule() { if (!queued) { queued = true; (window.requestAnimationFrame || setTimeout)(refresh); } }
    function cleanup() {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      pill.remove();
    }
    pill.addEventListener("click", () => {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      (mode === "inputs" ? side : main).scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    });
    document.body.appendChild(pill);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Content (figures, tables) can grow after the first paint, so check again shortly.
    setTimeout(schedule, 300); setTimeout(schedule, 1500);
    schedule();
  }

  XK.figui = { parseGrid, columnGroups, xyPairs, num, appearance, figureOpts, dims, exportBar, applyStyle, pngOptions, defaultStyle, PRESETS, STYLE_PALETTES, frame, jumpState, field, select, textInput, checkbox, slider, SIZES };
})(typeof globalThis !== "undefined" ? globalThis : this);
