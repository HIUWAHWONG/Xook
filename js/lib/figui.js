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

  /** Download buttons. getSVG() returns the current <svg> element. */
  function exportBar(getSVG, basename, extraButtons) {
    const btn = (label, fn, cls) => {
      const b = h("button", { type: "button", class: "btn " + (cls || "") }, label);
      b.addEventListener("click", fn);
      return b;
    };
    return h("div", { class: "fig-actions" },
      btn("Download SVG", () => XK.plot.saveSVG(getSVG(), basename + ".svg"), "btn-primary"),
      btn("PNG (300 dpi)", () => XK.plot.savePNG(getSVG(), basename + ".png", 3)),
      btn("PNG (screen)", () => XK.plot.savePNG(getSVG(), basename + "@1x.png", 1)),
      ...(extraButtons || []));
  }

  /** The standard two-column frame: controls on the left, figure on the right. */
  function frame(root, { controls, stage, below }) {
    const wrap = h("div", { class: "fig-wrap" },
      h("div", { class: "fig-side" }, controls),
      h("div", { class: "fig-main" }, stage));
    root.appendChild(wrap);
    if (below) root.appendChild(below);
    return wrap;
  }

  XK.figui = { parseGrid, columnGroups, xyPairs, num, appearance, figureOpts, dims, exportBar, frame, field, select, textInput, checkbox, slider, SIZES };
})(typeof globalThis !== "undefined" ? globalThis : this);
