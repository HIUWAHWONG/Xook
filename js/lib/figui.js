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
    if (pending.look && pending.tool === (XK.currentTool ? XK.currentTool() : "")) { Object.assign(v, pending.look); pending.look = null; }
    lastLook = v;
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
      field("Figure size", select(v.size, sizeOptions(), (e) => { v.size = e.target.value; redraw(); })),
    ];
    if (opts.extra) rows.push(...opts.extra(v, redraw));
    const checks = h("div", { class: "fig-checks" },
      checkbox("Grid lines", v.grid, (e) => { v.grid = e.target.checked; redraw(); }),
      opts.noLegend ? null : checkbox("Legend", v.legend, (e) => { v.legend = e.target.checked; redraw(); }),
      ...(opts.extraChecks ? opts.extraChecks(v, redraw) : []));
    return { v, el: h("details", { class: "card fig-appearance" }, h("summary", null, "Appearance"),
      h("div", { class: "fig-opts" }, rows), checks) };
  }

  /** A size menu for tools that lay out their own figure: "auto" keeps the tool's own pixel size. */
  function sizePicker(value, onChange) {
    const opts = [{ value: "auto", label: "Default (screen)" }].concat(Object.keys(JOURNAL).map((k) => ({ value: k, label: JOURNAL[k].label })));
    return noRemember(select(value || "auto", opts, (e) => onChange(e.target.value)));
  }
  /** Base figure options with a journal size applied when `key` names one; otherwise the base unchanged. */
  function withSize(base, key) {
    const j = isJournal(key) ? journalOpts(key) : null;
    return j ? Object.assign({}, base, { width: j.width, height: j.height, font: j.font, fontSize: j.fontSize, lineWidth: j.lineWidth, tickLength: j.tickLength, print: j.print }) : base;
  }
  /** Options of the Figure size menu: the screen sizes, then the journal and slide presets. */
  function sizeOptions() {
    const screen = [{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" },
      { value: "sq", label: "Square" }, { value: "tall", label: "Tall" }];
    return screen.concat(Object.keys(JOURNAL).map((k) => ({ value: k, label: JOURNAL[k].label })));
  }
  /** Width and height in CSS pixels for the chosen size. */
  const dims = (v) => {
    if (isJournal(v.size)) { const o = journalOpts(v.size); return [o.width, o.height]; }
    return SIZES[v.size] || SIZES.m;
  };

  /** Base options for XK.plot.figure() from the appearance panel. A journal size lays the figure out in millimetres and points. */
  function figureOpts(v, extra) {
    const [width, height] = dims(v);
    const base = { width, height, title: v.title, xLabel: v.xLabel, yLabel: v.yLabel,
      palette: v.palette, font: v.font, fontSize: v.fontSize, grid: v.grid };
    const j = isJournal(v.size) ? journalOpts(v.size) : null;
    if (j) Object.assign(base, { font: j.font, fontSize: j.fontSize, lineWidth: j.lineWidth, tickLength: j.tickLength, print: j.print });
    return Object.assign(base, extra);
  }

  // ---------- journal print engine ----------
  const MM_PER_PT = 25.4 / 72, PX_PER_MM = 96 / 25.4, PX_PER_PT = 96 / 72;
  const ARIAL = "Arial, Helvetica, sans-serif", HELV = "Helvetica, Arial, sans-serif";
  /**
   * Journal presets in millimetres and points. The widths and type sizes of screen_16_9 and the
   * Nature, Cell and Science columns are the ones asked for; PNAS and Elsevier publish a column width
   * only here, so their type sizes are taken from nature_double (marked `derived`).
   */
  const JOURNAL = {
    screen_16_9: { label: "Slide 16:9 (254 mm)", width_mm: 254, height_mm: 142.88, font: ARIAL, tick_pt: 9, label_pt: 11, title_pt: 12, stroke_pt: 1.0, panel_case: "upper", panel_pt: 14 },
    nature_single: { label: "Nature single column (89 mm)", width_mm: 89, max_height_mm: 247, font: ARIAL, tick_pt: 6, label_pt: 7, title_pt: 7.5, stroke_pt: 0.75, panel_case: "lower", panel_pt: 8 },
    nature_1_5: { label: "Nature 1.5 column (120 mm)", width_mm: 120, font: ARIAL, tick_pt: 6.5, label_pt: 7, title_pt: 8, stroke_pt: 0.75, panel_case: "lower", panel_pt: 8 },
    nature_double: { label: "Nature double column (183 mm)", width_mm: 183, font: ARIAL, tick_pt: 6.5, label_pt: 7.5, title_pt: 8, stroke_pt: 0.75, panel_case: "lower", panel_pt: 8 },
    cell_single: { label: "Cell single column (85 mm)", width_mm: 85, font: ARIAL, tick_pt: 6.5, label_pt: 7.5, title_pt: 8, stroke_pt: 0.75, panel_case: "upper", panel_pt: 9 },
    cell_double: { label: "Cell double column (174 mm)", width_mm: 174, font: ARIAL, tick_pt: 7, label_pt: 8, title_pt: 8.5, stroke_pt: 1.0, panel_case: "upper", panel_pt: 9 },
    science_single: { label: "Science single column (57 mm)", width_mm: 57, font: HELV, tick_pt: 5.5, label_pt: 6.5, title_pt: 7, stroke_pt: 0.6, panel_case: "upper", panel_pt: 10 },
    science_double: { label: "Science full width (184 mm)", width_mm: 184, font: HELV, tick_pt: 6.5, label_pt: 7.5, title_pt: 8, stroke_pt: 0.75, panel_case: "upper", panel_pt: 10 },
    xook_single: { label: "Single column (85 mm)", width_mm: 85, font: ARIAL, tick_pt: 6.5, label_pt: 7.5, title_pt: 8, stroke_pt: 0.75, panel_case: "upper", panel_pt: 9 },
    xook_full: { label: "Full width (175 mm)", width_mm: 175, font: ARIAL, tick_pt: 7, label_pt: 8, title_pt: 8.5, stroke_pt: 0.85, panel_case: "upper", panel_pt: 9 },
    pnas_single: { label: "PNAS single column (87 mm)", width_mm: 87, derived: true },
    pnas_double: { label: "PNAS double column (178 mm)", width_mm: 178, derived: true },
    elsevier_single: { label: "Elsevier single column (90 mm)", width_mm: 90, derived: true },
    elsevier_double: { label: "Elsevier double column (190 mm)", width_mm: 190, derived: true },
  };
  for (const k of Object.keys(JOURNAL)) {
    if (JOURNAL[k].derived) JOURNAL[k] = Object.assign({ font: ARIAL, tick_pt: 6.5, label_pt: 7.5, title_pt: 8, stroke_pt: 0.75, panel_case: "upper", panel_pt: 9 }, JOURNAL[k]);
    JOURNAL[k].key = k;
  }
  const isJournal = (key) => Object.prototype.hasOwnProperty.call(JOURNAL, key);
  const round2 = (n) => Math.round(n * 100) / 100;
  /** Height of a journal figure: the preset's own, else 3:4 of the width, never above the journal's maximum. */
  function journalHeightMm(p, aspect) {
    if (p.height_mm) return p.height_mm;
    const h = p.width_mm * (aspect || 0.75);
    return round2(p.max_height_mm ? Math.min(h, p.max_height_mm) : h);
  }
  /** Options for XK.plot.figure() that lay a figure out at the physical size and type sizes of a preset. */
  function journalOpts(key, aspect) {
    const p = JOURNAL[key];
    if (!p) return null;
    const heightMm = journalHeightMm(p, aspect);
    const print = {
      preset: key, widthMm: p.width_mm, heightMm,
      tickPt: p.tick_pt, labelPt: p.label_pt, titlePt: p.title_pt, strokePt: p.stroke_pt,
      tickPx: p.tick_pt * PX_PER_PT, labelPx: p.label_pt * PX_PER_PT, titlePx: p.title_pt * PX_PER_PT,
      strokePx: p.stroke_pt * PX_PER_PT, tickLenMm: 1.1, tickLenPx: 1.1 * PX_PER_MM,
      rScale: Math.min(1, Math.max(0.35, p.width_mm / 150)),
      k: p.stroke_pt * PX_PER_PT / 1.2,
      panelPt: p.panel_pt, panelCase: p.panel_case,
    };
    return { width: round2(p.width_mm * PX_PER_MM), height: round2(heightMm * PX_PER_MM), font: p.font,
      fontSize: print.tickPx, lineWidth: print.strokePx, tickLength: print.tickLenPx, print };
  }
  /** Label of a panel corner letter in the style of a preset (a, b, c or A, B, C). */
  const panelLetter = (key, i) => {
    const p = JOURNAL[key] || JOURNAL.nature_double, ch = String.fromCharCode(97 + (i % 26));
    return p.panel_case === "lower" ? ch : ch.toUpperCase();
  };

  // ----- numbers inside a serialized SVG, converted from CSS pixels to millimetres -----
  const fmtNum = (n) => String(+n.toFixed(4));
  const NUM_RE = /^\s*(-?\d*\.?\d+(?:e[+-]?\d+)?)(px)?\s*$/i;
  /** A plain number or a number of px scaled by k; anything else (a percentage, "auto") comes back unchanged. */
  function scaleLength(v, k) {
    const m = NUM_RE.exec(String(v));
    return m ? fmtNum(parseFloat(m[1]) * k) : String(v);
  }
  /** A path's data with every coordinate scaled; the flags and angle of an arc are left alone. */
  function scalePathData(d, k) {
    const out = [];
    const re = /([MmLlHhVvCcSsQqTtAaZz])([^MmLlHhVvCcSsQqTtAaZz]*)/g;
    let m;
    while ((m = re.exec(d))) {
      const cmd = m[1], nums = (m[2].match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi) || []).map(parseFloat);
      if (cmd === "Z" || cmd === "z") { out.push("Z"); continue; }
      const arc = cmd === "A" || cmd === "a";
      const scaled = nums.map((n, i) => (arc && [2, 3, 4].includes(i % 7) ? n : n * k));
      out.push(cmd + scaled.map(fmtNum).join(" "));
    }
    return out.join("");
  }
  const scalePoints = (pts, k) => String(pts).trim().split(/[\s,]+/).filter(Boolean).map((n) => fmtNum(parseFloat(n) * k)).join(" ");
  /** A transform list with its translations and rotation centres scaled (rotations and scales are unitless). */
  function scaleTransform(t, k) {
    return String(t).replace(/(translate|rotate|matrix)\(([^)]*)\)/g, (all, fn, args) => {
      const n = args.split(/[\s,]+/).filter(Boolean).map(parseFloat);
      if (fn === "translate") return "translate(" + n.map((v) => fmtNum(v * k)).join(" ") + ")";
      if (fn === "rotate") return "rotate(" + [n[0]].concat(n.slice(1).map((v) => v * k)).map((v, i) => (i ? fmtNum(v) : String(n[0]))).join(" ") + ")";
      return "matrix(" + n.map((v, i) => (i >= 4 ? fmtNum(v * k) : String(v))).join(" ") + ")";
    });
  }
  const LENGTH_ATTRS = ["x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "stroke-width", "font-size", "stroke-dashoffset", "dx", "dy", "letter-spacing"];
  /**
   * Rewrite an SVG (in place) so its user unit is one millimetre: width="89mm", height in mm, viewBox in
   * mm, every coordinate, stroke width and font size converted. Text stays text. The figure looks the
   * same; what changes is that Illustrator or Inkscape opens it at its true size. Needs only
   * querySelectorAll, get/setAttribute and removeAttribute.
   */
  function bakeToMm(svg) {
    const vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(parseFloat);
    const wPx = parseFloat(svg.getAttribute("width")), hPx = parseFloat(svg.getAttribute("height"));
    const vbW = vb.length === 4 && vb[2] > 0 ? vb[2] : wPx, vbH = vb.length === 4 && vb[3] > 0 ? vb[3] : hPx;
    const k = (wPx / vbW) * (25.4 / 96);                    // millimetres per user unit
    const widthMm = round2(vbW * k), heightMm = round2(vbH * (hPx / vbH) * (25.4 / 96));
    for (const el of Array.from(svg.querySelectorAll("*"))) {
      for (const a of LENGTH_ATTRS) {
        const v = el.getAttribute(a);
        if (v !== null) el.setAttribute(a, scaleLength(v, k));
      }
      const da = el.getAttribute("stroke-dasharray");
      if (da && da !== "none") el.setAttribute("stroke-dasharray", da.split(/[\s,]+/).map((n) => scaleLength(n, k)).join(" "));
      const d = el.getAttribute("d"); if (d) el.setAttribute("d", scalePathData(d, k));
      const pts = el.getAttribute("points"); if (pts) el.setAttribute("points", scalePoints(pts, k));
      const tr = el.getAttribute("transform"); if (tr) el.setAttribute("transform", scaleTransform(tr, k));
      const st = el.getAttribute("style");
      if (st && /font-size/.test(st)) el.setAttribute("style", st.replace(/font-size:\s*([\d.]+)px/g, (m, n) => "font-size:" + fmtNum(parseFloat(n) * k)));
    }
    for (const a of ["data-plot-left", "data-plot-top"]) {
      const v = svg.getAttribute(a);
      if (v !== null) svg.setAttribute(a, scaleLength(v, k));
    }
    svg.setAttribute("width", widthMm + "mm");
    svg.setAttribute("height", heightMm + "mm");
    svg.setAttribute("viewBox", "0 0 " + widthMm + " " + heightMm);
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    return { widthMm, heightMm };
  }

  const LIGHT_VARS = { "--text": "#1d1d1f", "--bg": "#ffffff", "--panel": "#ffffff", "--muted": "#6e6e73", "--line": "#d2d2d7" };
  /** Replace var(--x, fallback) and currentColor in colour attributes with plain light-mode colours. */
  function resolveCssColors(svg) {
    const fix = (v, name) => {
      if (/currentColor/i.test(v)) return "#1a1a1a";
      return v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)/g, (m, nm, fb) => LIGHT_VARS[nm] || (fb && fb.trim()) || (name === "fill" ? "#ffffff" : "#1a1a1a"));
    };
    for (const el of [svg].concat(Array.from(svg.querySelectorAll("*")))) {
      for (const a of ["fill", "stroke", "stop-color", "color"]) {
        const v = el.getAttribute(a);
        if (v && (v.indexOf("var(") >= 0 || /currentColor/i.test(v))) el.setAttribute(a, fix(v, a));
      }
      const st = el.getAttribute("style");
      if (st && st.indexOf("var(") >= 0) el.setAttribute("style", fix(st, "style"));
    }
  }

  // ----- the Smart SVG project file: the figure's state rides inside the exported SVG -----
  const STATE_ID = "xook-figure-state";
  const xmlEscape = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const xmlUnescape = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  /** The <metadata> element text for a state object. */
  const stateMetadata = (state) => '<metadata id="' + STATE_ID + '">' + xmlEscape(JSON.stringify(state)) + "</metadata>";
  /** The state object an exported Xook SVG carries, or null when the text has none. */
  function readSvgState(text) {
    const m = /<metadata[^>]*\bid="xook-figure-state"[^>]*>([\s\S]*?)<\/metadata>/.exec(String(text || ""));
    if (!m) return null;
    try {
      const body = m[1].replace(/^\s*<!\[CDATA\[/, "").replace(/\]\]>\s*$/, "");
      const o = JSON.parse(xmlUnescape(body));
      return o && typeof o === "object" && o.format === "xook-figure" ? o : null;
    } catch (e) { return null; }
  }
  /** Put a state's metadata right after the opening <svg ...> tag of a serialized SVG. */
  function embedState(svgText, state) {
    return String(svgText).replace(/(<svg\b[^>]*>)/, "$1" + stateMetadata(Object.assign({ format: "xook-figure", v: 1 }, state)));
  }
  /**
   * The text of an Illustrator-ready SVG for a figure: colours resolved, units in millimetres, the
   * state embedded. `live` is not touched; a copy is rewritten.
   */
  function printSVGString(live, state) {
    const copy = live.cloneNode(true);
    for (const e of [copy].concat(Array.from(copy.querySelectorAll("*")))) {
      for (const a of Array.from(e.attributes || [])) if (a.name.indexOf("data-xk0-") === 0) e.removeAttribute(a.name);
    }
    resolveCssColors(copy);
    const size = bakeToMm(copy);
    const text = XK.plot.toSVGString(copy);
    return embedState(text, Object.assign({ widthMm: size.widthMm, heightMm: size.heightMm }, state));
  }

  // ----- preflight: four rules a journal checks -----
  function parseColor(c) {
    if (!c) return null;
    c = String(c).trim().toLowerCase();
    let m = /^#([0-9a-f]{3})$/.exec(c);
    if (m) return m[1].split("").map((x) => parseInt(x + x, 16));
    m = /^#([0-9a-f]{6})/.exec(c);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(c);
    if (m) return [+m[1], +m[2], +m[3]];
    return { white: [255, 255, 255], black: [0, 0, 0] }[c] || null;
  }
  const luminance = (rgb) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  };
  /** WCAG contrast ratio of two [r,g,b] colours. */
  function contrastRatio(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  function hsv(rgb) {
    const [r, g, b] = rgb.map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let hue = 0;
    if (d) hue = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: hue * 60, s: mx ? d / mx : 0, v: mx };
  }
  const isRed = (rgb) => { const c = hsv(rgb); return c.s > 0.45 && c.v > 0.4 && (c.h >= 345 || c.h <= 22); };
  const isGreen = (rgb) => { const c = hsv(rgb); return c.s > 0.3 && c.v > 0.3 && c.h >= 80 && c.h <= 170; };
  const CVD_PALETTES = { okabe: "Okabe-Ito", npg: "NPG", aaas: "AAAS", viridis: "Viridis", grayscale: "Grayscale" };
  const pt1 = (n) => (Math.round(n * 10) / 10).toFixed(1);

  /**
   * The four-rule check of a figure, from the SVG itself: type no smaller than 5 pt, strokes no thinner
   * than 0.25 pt, colour safety, and the output size in millimetres and pixels at `dpi`. Pure apart
   * from reading the tree. Returns {font, stroke, colour, output}, each with `ok` and a short `text`.
   */
  function preflight(svg, opts) {
    opts = opts || {};
    const dpi = opts.dpi || 600, palette = opts.palette || "default";
    const vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(parseFloat);
    const rawW = svg.getAttribute("width") || "", rawH = svg.getAttribute("height") || "";
    const mmUnit = /mm\s*$/.test(rawW);
    const wv = parseFloat(rawW), hv = parseFloat(rawH);
    const vbW = vb.length === 4 && vb[2] > 0 ? vb[2] : wv;
    const widthMm = round2(mmUnit ? wv : wv * 25.4 / 96), heightMm = round2(mmUnit ? hv : hv * 25.4 / 96);
    const u = widthMm / vbW;                                           // millimetres per user unit
    const all = Array.from(svg.querySelectorAll("*"));
    const texts = all.filter((e) => (e.localName || e.tagName) === "text" && String(e.textContent || "").trim() !== "");
    // A panel placed with transform="scale(s)" (the figure assembler) shrinks or grows its type by s.
    const effScale = (e) => {
      let k = 1;
      for (let n = e; n && n.getAttribute; n = n.parentNode) {
        const m = /scale\(\s*([\d.]+)/.exec(n.getAttribute("transform") || "");
        if (m) k *= parseFloat(m[1]);
      }
      return k;
    };
    const pts = texts.map((t) => parseFloat(t.getAttribute("font-size")) * u * effScale(t) / MM_PER_PT).filter(isFinite);
    const small = pts.filter((p) => p < 4.995).length, minPt = pts.length ? Math.min(...pts) : null;
    const strokes = [];
    for (const e of all) {
      const s = e.getAttribute("stroke");
      if (!s || s === "none" || s === "transparent" || e.getAttribute("display") === "none") continue;
      if (e.getAttribute("stroke-opacity") === "0") continue;
      const w = e.getAttribute("stroke-width");
      strokes.push((w === null ? 1 : parseFloat(w)) * u * effScale(e) / MM_PER_PT);
    }
    const thin = strokes.filter((p) => p < 0.2495).length, minStroke = strokes.length ? Math.min(...strokes) : null;
    const font = small ? { ok: false, text: small + " text" + (small > 1 ? "s" : "") + " under 5 pt (min " + pt1(minPt) + " pt)" }
      : { ok: true, text: "Text " + (minPt === null ? "\u2013" : "\u2265 " + pt1(minPt) + " pt") };
    const stroke = thin ? { ok: false, text: thin + " line" + (thin > 1 ? "s" : "") + " under 0.25 pt" }
      : { ok: true, text: "Lines " + (minStroke === null ? "\u2013" : "\u2265 " + (Math.round(minStroke * 100) / 100) + " pt") };
    // Colour: text contrast first, then the palette, then red-green pairs among the data marks.
    const bg = [255, 255, 255];
    const lowText = texts.filter((t) => { const c = parseColor(t.getAttribute("fill")); return c && contrastRatio(c, bg) < 4.5; }).length;
    const layerOf2 = (e) => { for (let n = e; n && n.getAttribute; n = n.parentNode) { const l = n.getAttribute("data-layer"); if (l) return l; } return ""; };
    const marks = [];
    for (const e of all) {
      if (layerOf2(e) !== "data" && all.some((x) => x.getAttribute && x.getAttribute("data-layer"))) continue;
      if ((e.localName || e.tagName) === "text") continue;
      for (const a of ["fill", "stroke"]) { const c = parseColor(e.getAttribute(a)); if (c && !(c[0] > 245 && c[1] > 245 && c[2] > 245)) marks.push(c); }
    }
    const hasRed = marks.some(isRed), hasGreen = marks.some(isGreen);
    let colour;
    if (lowText) colour = { ok: false, text: lowText + " text" + (lowText > 1 ? "s" : "") + " below 4.5:1 contrast" };
    else if (CVD_PALETTES[palette]) colour = { ok: true, text: "Colour: " + CVD_PALETTES[palette] };
    else if (hasRed && hasGreen) colour = { ok: false, text: "Red and green together: not colourblind-safe" };
    else if (marks.some((c) => contrastRatio(c, bg) < 3)) colour = { ok: false, text: "Pale marks below 3:1 contrast" };
    else colour = { ok: true, text: "Colour: no red-green pair" };
    const pxW = Math.round(widthMm / 25.4 * dpi), pxH = Math.round(heightMm / 25.4 * dpi);
    const output = { ok: true, widthMm, heightMm, dpi, pxW, pxH,
      text: pt1(widthMm) + " \u00d7 " + pt1(heightMm) + " mm \u00b7 " + dpi + " DPI = " + pxW + " \u00d7 " + pxH + " px" };
    return { font, stroke, colour, output };
  }

  // ---------- the Style drawer: presets, labels, palettes, transparent PNG ----------
  const STYLE_PALETTES = {
    default: null,
    okabe: ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#56B4E9", "#CC79A7", "#F0E442", "#000000"],
    npg: ["#E64B35", "#4DBBD5", "#00A087", "#3C5488", "#F39B7F", "#8491B4", "#91D1C2", "#DC0000"],
    aaas: ["#3B4992", "#EE0000", "#008B45", "#631879", "#008280", "#BB0021", "#5F559B", "#A20056"],
    viridis: ["#440154", "#46327E", "#365C8D", "#277F8E", "#1FA187", "#4AC16D", "#9FDA3A", "#FDE725"],
    grayscale: ["#1a1a1a", "#6b6b6b", "#9a9a9a", "#c2c2c2", "#454545", "#808080", "#adadad", "#d6d6d6"],
  };
  const STYLE_PALETTE_LABELS = [["default", "Default"], ["okabe", "Okabe-Ito (Colorblind-safe)"], ["npg", "Nature / NPG"],
    ["aaas", "Science / AAAS"], ["viridis", "Viridis"], ["grayscale", "Grayscale"]];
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

  // ---------- Source Data (.csv) and the figure legend ----------
  const csvCell = (v) => {
    if (v === null || v === undefined || (typeof v === "number" && !isFinite(v))) return "";
    const s = typeof v === "number" ? String(+v.toPrecision(10)) : String(v);
    return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const SOURCE_COLUMNS = ["Group", "Replicate_ID", "Raw_Value", "Mean", "SD", "SEM", "N", "Statistical_Test", "P_Value", "Adjusted_P_Value"];
  /**
   * The Source Data file for a figure: UTF-8 with a byte-order mark (Excel opens it correctly),
   * `# Tool`, `# Journal Preset` and `# Timestamp` comment lines, then tidy columns. `src` is what the
   * tool computed: {groups: [{name, values, mean, sd, sem, n}], tests: [{label, test, p, padj}],
   * comments: [text]} or, for data that is not replicates in groups, {columns, rows}. Nothing is
   * filled in that the tool did not compute: a missing value is an empty cell.
   */
  function sourceDataCSV(src, meta) {
    meta = meta || {};
    const lines = ["# Tool: " + (meta.tool || ""), "# Journal Preset: " + (meta.preset || ""), "# Timestamp: " + (meta.timestamp || new Date().toISOString())];
    if (src.errorBar) lines.push("# Error bars: " + src.errorBar);
    (src.comments || []).forEach((c) => lines.push("# " + String(c).replace(/[\r\n]+/g, " ")));
    let columns = SOURCE_COLUMNS, rows = [];
    if (src.columns) { columns = src.columns; rows = src.rows || []; }
    else {
      for (const g of src.groups || []) {
        const vals = g.values || [];
        const n = g.n !== undefined ? g.n : vals.length;
        const stat = [g.mean, n < 2 ? "" : g.sd, n < 2 ? "" : g.sem, n];   // a spread needs at least two values
        vals.forEach((v, i) => rows.push([g.name, (g.ids && g.ids[i]) || i + 1, v].concat(stat, ["", "", ""])));
        if (!vals.length) rows.push([g.name, "", ""].concat(stat, ["", "", ""]));
      }
      for (const t of src.tests || []) rows.push([t.label, "", "", "", "", "", t.n !== undefined ? t.n : "", t.test || "", t.p, t.padj !== undefined ? t.padj : ""]);
    }
    lines.push(columns.join(","));
    for (const r of rows) lines.push(r.map(csvCell).join(","));
    return "\uFEFF" + lines.join("\n") + "\n";
  }
  /** "n = 3 replicates per dose" (or a range) from a list of groups. */
  function perText(groups, what) {
    const ns = (groups || []).map((g) => (g.n !== undefined ? g.n : (g.values || []).length)).filter((n) => n > 0);
    if (!ns.length) return "";
    const lo = Math.min(...ns), hi = Math.max(...ns);
    return "n = " + (lo === hi ? lo : lo + "\u2013" + hi) + " replicate" + (hi === 1 ? "" : "s") + " per " + what + ".";
  }
  const ERROR_WORDS = { SD: "the standard deviation (SD)", SEM: "the standard error of the mean (SEM)", "95% CI": "the 95% confidence interval of the mean" };
  /**
   * A figure legend built only from what the tool reports: what is drawn, n per group, what the error
   * bars are, which test was run and the P value key. A tool that ran no test says so.
   */
  function legendText(src) {
    const out = [];
    if (src.what) out.push(String(src.what).replace(/\s+$/, ""));
    const groups = (src.groups || []).filter((g) => (g.n !== undefined ? g.n : (g.values || []).length) > 0);
    if (src.nText) out.push(src.nText);
    else if (groups.length) {
      const ns = groups.map((g) => (g.n !== undefined ? g.n : g.values.length));
      out.push(ns.every((n) => n === ns[0]) ? "n = " + ns[0] + " per group." : "n = " + groups.map((g, i) => g.name + " " + ns[i]).join(", ") + ".");
    }
    if (src.errorBar && src.errorBar !== "none") out.push("Error bars show " + (ERROR_WORDS[src.errorBar] || src.errorBar) + ".");
    else out.push("No error bars are shown.");
    out.push(src.testText ? src.testText : "No statistical test was applied.");
    if (src.starKey && (src.tests || []).length) out.push(src.starKey);
    return out.join(" ");
  }

  /** The four-rule status pill for whatever figure getSVG() returns; refresh() redraws it. */
  function preflightPill(getSVG, getOpts) {
    const el = h("div", { class: "fig-preflight", role: "status", "aria-label": "Journal preflight", hidden: "" });
    function refresh() {
      const svg = getSVG();
      if (!svg || !svg.querySelectorAll || !svg.getAttribute("width")) { el.hidden = true; return; }
      const r = preflight(svg, getOpts());
      el.hidden = false;
      el.textContent = "";
      [r.font, r.stroke, r.colour, r.output].forEach((it, i) => {
        el.appendChild(h("span", { class: "pf-item " + (i === 3 ? "pf-out" : it.ok ? "pf-ok" : "pf-warn") },
          i === 3 ? "" : h("b", { "aria-hidden": "true" }, it.ok ? "\u2713" : "!"), it.text));
      });
    }
    return { el, refresh };
  }

  // ---------- the figure basket: figures pinned for the multi-panel assembler ----------
  const BASKET_KEY = "xook_figure_basket", BASKET_MAX = 8;
  const basket = {
    KEY: BASKET_KEY, MAX: BASKET_MAX,
    /** The pinned figures, oldest first; an unreadable or foreign value counts as empty. */
    read() {
      try {
        const v = JSON.parse(localStorage.getItem(BASKET_KEY) || "[]");
        return Array.isArray(v) ? v.filter((x) => x && typeof x.svg === "string" && x.id).slice(0, BASKET_MAX) : [];
      } catch (e) { return []; }
    },
    /** Save the list; false when the browser's storage is full (a figure with big embedded images can be). */
    write(list) {
      try { localStorage.setItem(BASKET_KEY, JSON.stringify(list.slice(0, BASKET_MAX))); }
      catch (e) { return false; }
      if (typeof window !== "undefined" && window.dispatchEvent && typeof CustomEvent === "function") window.dispatchEvent(new CustomEvent("xk-basket"));
      return true;
    },
    count() { return basket.read().length; },
    /** Width, height and spine position (all mm) of a print-ready SVG text, read from its root tag. */
    measure(svgText) {
      const tag = /<svg\b[^>]*>/.exec(String(svgText));
      const num = (name) => { const m = new RegExp("\\b" + name + '="([\\d.]+)(?:mm)?"').exec(tag ? tag[0] : ""); return m ? parseFloat(m[1]) : 0; };
      return { widthMm: num("width"), heightMm: num("height"), spineMm: num("data-plot-left") };
    },
    /** Pin a print-ready SVG (from printSVGString). Returns {ok, count, reason}. */
    add(svgText, info) {
      const list = basket.read();
      if (list.length >= BASKET_MAX) return { ok: false, count: list.length, reason: "The figure basket holds " + BASKET_MAX + " figures: remove one in the figure assembler first." };
      const m = basket.measure(svgText);
      if (!(m.widthMm > 0)) return { ok: false, count: list.length, reason: "That figure has no size to place." };
      const item = Object.assign({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), svg: svgText, added: new Date().toISOString(), trimMm: 0 }, info || {}, m);
      if (!basket.write(list.concat(item))) return { ok: false, count: list.length, reason: "Browser storage is full: this figure is too large to pin (embedded images are the usual cause)." };
      return { ok: true, count: list.length + 1 };
    },
    remove(id) { basket.write(basket.read().filter((x) => x.id !== id)); },
    /** Move one place left (-1) or right (+1). */
    move(id, dir) {
      const list = basket.read(), i = list.findIndex((x) => x.id === id), j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      basket.write(list);
    },
    clear() { basket.write([]); },
    /** The "+ Pin to Figure" button with a live count badge. getSVG() gives the figure, getState() its state. */
    pinButton(getSVG, getState, basename, label) {
      const badge = h("span", { class: "fig-badge", "aria-label": "Figures pinned" }, String(basket.count()));
      const b = h("button", { type: "button", class: "btn fig-pin", title: "Save this panel to the Multi-Panel Figure Composer tray" }, label || "+ Pin to Figure Tray", badge);
      // A quiet link beside the button, shown once at least one panel is pinned.
      const link = h("a", { class: "btn fig-composer", href: "#/figure-assembler", title: "Assemble the pinned panels in the Multi-Panel Figure Composer" });
      b.composerLink = link;
      const sync = () => {
        const n = basket.count();
        badge.textContent = String(n); badge.hidden = false;
        link.textContent = "Open Composer (" + n + ") \u2192"; link.hidden = n < 1;
      };
      sync();
      if (typeof window !== "undefined" && window.addEventListener) {
        window.addEventListener("xk-basket", () => { if (b.isConnected) sync(); });
        window.addEventListener("storage", (e) => { if (e.key === BASKET_KEY && b.isConnected) sync(); });
      }
      b.addEventListener("click", () => {
        const svg = getSVG();
        if (!svg) { if (XK.toast) XK.toast("Draw a figure first"); return; }
        const state = getState();
        const src = XK.pipeSource ? XK.pipeSource() : {};
        const r = basket.add(printSVGString(svg, state), { tool: state.tool, title: src.title || basename, basename });
        sync();
        if (XK.toast) XK.toast(r.ok ? "Pinned to the figure basket (" + r.count + " of " + BASKET_MAX + ")" : r.reason);
      });
      return b;
    },
  };

  // ---------- re-editing a figure from its exported SVG ----------
  let lastLook = null;     // the appearance object of the figure tool on screen, kept for the embedded state
  const pending = { tool: "", look: null, style: null };
  /**
   * Take the state read from an exported SVG back into its tool: the form fields and tables are
   * restored through the same path a Share link uses, and the look and style are handed to the
   * appearance panel and the export bar when they are built. Returns false when there is no tool.
   */
  function reEdit(state) {
    if (!state || !state.tool) return false;
    pending.tool = state.tool; pending.look = state.look || null; pending.style = state.style || null;
    XK.pendingShared = state.data ? { tool: state.tool, state: { v: 1, f: state.data.f || {}, g: state.data.g || [] } } : null;
    if (typeof location !== "undefined") location.hash = "#/" + state.tool + "?r=" + Date.now();
    return true;
  }
  /** Read a dropped or chosen file and re-edit it when it is an Xook figure. */
  async function importSVGFile(file) {
    const state = readSvgState(await file.text());
    if (!state || !reEdit(state)) { if (XK.toast) XK.toast("That SVG has no Xook figure state: only figures exported from Xook can be re-edited"); return false; }
    return true;
  }

  // ---------- the export bar: downloads, Style drawer, preflight, inline editing ----------
  const DPIS = [300, 600, 1000];
  /**
   * Download buttons with a collapsed Style drawer. getSVG() returns the current <svg> element.
   * The style is applied to the figure on screen as it is changed (and again when the tool redraws
   * it) and to a copy for each download. opts.source() may return {rows, legend} for the statistics
   * buttons (see sourceDataCSV / legendText). Returns a div; its `.fig-actions` row holds the buttons.
   */
  function exportBar(getSVG, basename, extraButtons, opts) {
    opts = opts || {};
    const st = Object.assign(defaultStyle(), { dpi: 600 });
    const restored = !!(pending.style && pending.tool === (XK.currentTool ? XK.currentTool() : ""));
    if (restored) { Object.assign(st, pending.style); pending.style = null; }
    // A trusted Lab Pass supplies the house palette and the default PNG resolution (js/lib/figure-standard.js).
    const stdTok = () => (XK.figureStandard ? XK.figureStandard.current() : null);
    let stdApplied = false;
    const syncStandard = () => {
      const tok = stdTok();
      if (tok) {
        if (tok.custom) STYLE_PALETTES.lab = tok.colours;
        st.palette = tok.paletteKey;
        if (DPIS.includes(tok.dpi)) st.dpi = tok.dpi;
        stdApplied = true;
      } else if (stdApplied) { st.palette = "default"; stdApplied = false; }
      return tok;
    };
    if (!restored) syncStandard();
    const inputs = {};
    const btn = (label, fn, cls) => {
      const b = h("button", { type: "button", class: "btn " + (cls || "") }, label);
      b.addEventListener("click", fn);
      return b;
    };
    // The figure to download: the live one when the style is plain, else a styled copy.
    const prepared = () => {
      const live = getSVG();
      if (!live) return live;
      let out = live;
      if (!isPlainStyle(st) || st.transparent) out = applyStyle(live.cloneNode(true), st, true);
      const lab = stdTok();
      if (lab) { if (out === live) out = live.cloneNode(true); XK.figureStandard.applyToSVG(out, lab); }
      // The credit goes on a copy only: the figure on screen never carries it.
      const credit = XK.credit && XK.credit.enabled();
      if (credit && out === live) out = live.cloneNode(true);
      if (out !== live) {
        // The bookkeeping that lets the style be undone has no place in a downloaded file.
        for (const e of [out, ...Array.from(out.querySelectorAll("*"))]) {
          for (const a of Array.from(e.attributes || [])) if (a.name.indexOf("data-xk0-") === 0) e.removeAttribute(a.name);
        }
      }
      if (credit) XK.credit.addToSVG(out, { background: !st.transparent });
      return out;
    };
    const stateNow = () => {
      const tool = XK.currentTool ? XK.currentTool() : "";
      const size = lastLook && lastLook.size;
      return { tool, basename, created: new Date().toISOString(), preset: isJournal(size) ? size : "screen",
        palette: st.palette, style: Object.assign({}, st), look: lastLook ? Object.assign({}, lastLook) : null,
        data: XK.captureState ? XK.captureState() : null };
    };
    const saveSVG = () => {
      const svg = prepared();
      if (!svg) return;
      if (XK.noteBadge) XK.noteBadge({ figure: true });
      XK.data.download(basename + ".svg", printSVGString(svg, stateNow()), "image/svg+xml;charset=utf-8");
    };
    const pngBtn = btn("PNG (" + st.dpi + " dpi)", () => XK.plot.savePNG(prepared(), basename + "_" + st.dpi + "dpi.png", st.dpi / 96, pngOptions(st)));

    // ----- preflight pill -----
    const pf = preflightPill(getSVG, () => ({ dpi: st.dpi, palette: st.palette }));
    const pill = pf.el, renderPreflight = pf.refresh;

    let watched = null, queued = false;
    const observer = typeof MutationObserver === "function" ? new MutationObserver((recs) => {
      // Only a redraw of the stage matters; the style's own edits inside the figure, and this bar's, do not.
      if (!recs.some((r) => !(r.target.closest && (r.target.closest("svg") || r.target.closest(".fig-bar"))))) return;
      schedule();
    }) : null;
    function schedule() {
      if (queued) return;
      queued = true;
      (typeof requestAnimationFrame === "function" ? requestAnimationFrame : setTimeout)(() => { queued = false; refresh(); });
    }
    function refresh() {
      const svg = getSVG();
      if (svg && svg.querySelectorAll) {
        if (!isPlainStyle(st) || svg.getAttribute("data-xk0-width") !== null) applyStyle(svg, st, false);
      }
      renderPreflight();
    }
    const update = () => { pngBtn.textContent = "PNG (" + st.dpi + " dpi)"; refresh(); };

    function paletteLabels() {
      const a = XK.labAuth && XK.labAuth.active();
      const list = STYLE_PALETTE_LABELS.slice();
      if (a && Array.isArray(a.standard.p)) { STYLE_PALETTES.lab = a.standard.p.slice(); list.splice(1, 0, ["lab", "Lab standard (" + a.org + ")"]); }
      return list;
    }
    // Re-read the pass after the switch changes and refresh the controls to match.
    const onStandardToggle = () => {
      syncStandard();
      if (inputs.palette) { inputs.palette.value = st.palette; }
      if (inputs.dpi) inputs.dpi.value = String(st.dpi);
      update();
    };
    const drawer = h("details", { class: "fig-style" }, h("summary", null, "Style"),
      h("div", { class: "fig-opts" },
        field("Preset", noRemember(inputs.preset = select(st.preset, Object.keys(PRESETS).map((k) => ({ value: k, label: PRESETS[k].label })),
          (e) => { st.preset = e.target.value; update(); }))),
        field("Palette", noRemember(inputs.palette = select(st.palette, paletteLabels().map(([value, label]) => ({ value, label })),
          (e) => { st.palette = e.target.value; update(); }))),
        field("PNG resolution", noRemember(inputs.dpi = select(String(st.dpi), DPIS.map((d) => ({ value: String(d), label: d + " dpi" })),
          (e) => { st.dpi = +e.target.value; update(); }))),
        field("Plot Title", noRemember(inputs.title = textInput(st.title, "default", (e) => { st.title = e.target.value; update(); }))),
        field("X Label", noRemember(inputs.xLabel = textInput(st.xLabel, "default", (e) => { st.xLabel = e.target.value; update(); }))),
        field("Y Label", noRemember(inputs.yLabel = textInput(st.yLabel, "default", (e) => { st.yLabel = e.target.value; update(); })))),
      h("div", { class: "fig-checks" },
        noRemember(checkbox("Transparent background", st.transparent, (e) => { st.transparent = e.target.checked; })),
        XK.figureStandard ? XK.figureStandard.badge(h, onStandardToggle) : null,
        XK.credit ? XK.credit.toggle(h) : null),
      h("p", { class: "note" }, "Style changes the figure and its downloads. Titles and labels replace the ones the tool drew; leave a box empty to keep the default. Click a title or axis label on the figure to edit it in place (Enter saves, Esc cancels). The transparent background applies to downloads only. The SVG opens at its true size in millimetres with editable text, and carries the figure's data and settings so it can be imported back here later."));

    // ----- import an exported SVG for re-editing -----
    const fileIn = h("input", { type: "file", accept: ".svg,image/svg+xml", hidden: "", "data-no-remember": "" });
    fileIn.addEventListener("change", () => { if (fileIn.files && fileIn.files[0]) importSVGFile(fileIn.files[0]); fileIn.value = ""; });
    const importBtn = btn("Import .svg to Re-Edit", () => fileIn.click());

    const dlBtn = btn("Download SVG", saveSVG, "btn-primary");
    const screenBtn = btn("PNG (screen)", () => XK.plot.savePNG(prepared(), basename + "@1x.png", 1, pngOptions(st)));
    const buttons = [dlBtn, pngBtn, screenBtn, ...(extraButtons || [])];
    let pinEls = [];
    if (opts.source) {
      const stats = () => { try { return opts.source(); } catch (e) { return null; } };
      buttons.push(btn("Source Data (.csv)", () => {
        const src = stats();
        if (!src) { if (XK.toast) XK.toast("Draw a figure first"); return; }
        const preset = lastLook && isJournal(lastLook.size) ? JOURNAL[lastLook.size].label : "Screen";
        XK.data.download(basename + "_source_data.csv", sourceDataCSV(src, { tool: XK.currentTool ? XK.currentTool() : "", preset }), "text/csv;charset=utf-8");
      }));
      buttons.push(btn("Copy Legend", async () => {
        const src = stats();
        if (!src) { if (XK.toast) XK.toast("Draw a figure first"); return; }
        try { await navigator.clipboard.writeText(legendText(src)); if (XK.toast) XK.toast("Legend copied"); }
        catch (e) { if (XK.toast) XK.toast("Could not copy: select the legend in the readout instead"); }
      }));
    }
    if (XK.figbasket && XK.figbasket.pinButton) {
      const pin = XK.figbasket.pinButton(() => prepared(), () => stateNow(), basename, opts.pinLabel);
      buttons.push(pin);
      pinEls = [pin];
      if (pin.composerLink) { buttons.push(pin.composerLink); pinEls.push(pin.composerLink); }
    }
    buttons.push(importBtn, fileIn);

    const bar = opts.toolbar
      ? toolbarBar({ opts: opts.toolbar, drawer, pill, importBtn, fileIn, dlBtn, pngBtn, screenBtn, pinEls, extra: buttons.filter((b) => ![dlBtn, pngBtn, screenBtn, importBtn, fileIn, ...pinEls].includes(b)) })
      : h("div", { class: "fig-bar" }, h("div", { class: "fig-actions" }, ...buttons), pill, drawer);

    // Drop an exported SVG on the bar to re-edit it.
    bar.addEventListener("dragover", (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) { e.preventDefault(); bar.classList.add("is-drop"); } });
    bar.addEventListener("dragleave", () => bar.classList.remove("is-drop"));
    bar.addEventListener("drop", (e) => {
      bar.classList.remove("is-drop");
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) { e.preventDefault(); importSVGFile(f); }
    });

    // Once on the page: watch the stage for redraws and let a title or axis label be edited in place.
    setTimeout(() => {
      const host = bar.parentNode;
      if (!host) return;
      if (observer && watched !== host) { observer.observe(host, { childList: true, subtree: true }); watched = host; }
      host.addEventListener("click", (e) => inlineEdit(e, host, st, inputs, update));
      refresh();
    }, 0);
    return bar;
  }

  /**
   * The single-row Figure Studio toolbar: [Style, Import] | [centre: zoom strip] | [Pin, PNG split, Download SVG].
   * parts.opts.center is an optional node for the middle group; groups wrap as whole units on narrow screens.
   */
  function toolbarBar(parts) {
    const gl = (n) => (XK.ui && XK.ui.glyph ? XK.ui.glyph(n, 14) : h("span", { "aria-hidden": "true" }));
    const { drawer, pill, importBtn, fileIn, dlBtn, pngBtn, screenBtn, pinEls, extra } = parts;
    // Style: the drawer's own summary is hidden; this pill opens and closes it below the row.
    const styleBtn = h("button", { type: "button", class: "btn fig-style-toggle", "aria-expanded": drawer.open ? "true" : "false", title: "Show or hide the style options" }, gl("chevron"), "Style");
    const syncStyle = () => { styleBtn.setAttribute("aria-expanded", drawer.open ? "true" : "false"); };
    styleBtn.addEventListener("click", () => { drawer.open = !drawer.open; syncStyle(); });
    drawer.addEventListener("toggle", syncStyle);
    importBtn.textContent = "";
    importBtn.append(gl("upload"), h("span", { class: "fig-lbl" }, "Import .svg"));
    importBtn.setAttribute("aria-label", "Import .svg");
    importBtn.title = "Import .svg to Re-Edit: load a figure exported from here (or drop the file on this bar)";
    // PNG: the high-resolution button plus a caret that opens the screen-resolution option.
    const caret = h("button", { type: "button", class: "btn fig-split-caret", "aria-haspopup": "true", "aria-expanded": "false", "aria-label": "More PNG sizes", title: "More PNG sizes" }, gl("chevron"));
    const menu = h("div", { class: "fig-split-menu", role: "menu", hidden: "" }, screenBtn);
    const split = h("div", { class: "fig-split" }, pngBtn, caret, menu);
    const onDoc = (e) => { if (!split.contains(e.target)) closeMenu(); };
    const onKey = (e) => { if (e.key === "Escape") closeMenu(); };
    function closeMenu() { menu.hidden = true; caret.setAttribute("aria-expanded", "false"); document.removeEventListener("click", onDoc); document.removeEventListener("keydown", onKey); }
    caret.addEventListener("click", () => {
      if (!menu.hidden) { closeMenu(); return; }
      menu.hidden = false; caret.setAttribute("aria-expanded", "true");
      setTimeout(() => { document.addEventListener("click", onDoc); document.addEventListener("keydown", onKey); }, 0);
    });
    screenBtn.addEventListener("click", closeMenu);
    const center = parts.opts && parts.opts.center;
    const grp = (cls, ...kids) => h("div", { class: "fig-grp " + cls }, ...kids.filter(Boolean));
    const row = h("div", { class: "fig-row" },
      grp("fig-grp-left", styleBtn, importBtn, fileIn),
      center ? grp("fig-grp-view", center) : null,
      grp("fig-grp-out", ...extra, ...pinEls, split, dlBtn));
    return h("div", { class: "fig-bar fig-toolbar" }, row, pill, drawer);
  }

  const ROLE_KEY = { title: "title", xlabel: "xLabel", ylabel: "yLabel" };
  /** Click on a title or axis label in the figure: an input appears over it. Enter saves, Escape cancels. */
  function inlineEdit(e, host, st, inputs, update) {
    const t = e.target && e.target.closest && e.target.closest("svg text[data-role]");
    if (!t || !host.contains(t) || typeof document === "undefined") return;
    const key = ROLE_KEY[t.getAttribute("data-role")];
    if (!key || document.querySelector(".fig-inline-input")) return;
    const r = t.getBoundingClientRect();
    const input = h("input", { type: "text", class: "fig-inline-input", "aria-label": "Edit " + key, "data-no-remember": "" });
    input.value = t.textContent;
    const w = Math.max(140, r.width + 30);
    input.style.cssText = "position:fixed;z-index:60;left:" + Math.max(4, r.left + r.width / 2 - w / 2) + "px;top:" + Math.max(4, r.top + r.height / 2 - 14) + "px;width:" + w + "px";
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const val = input.value;
      input.remove();
      if (save) { st[key] = val; if (inputs[key]) inputs[key].value = val; update(); }
    };
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); finish(true); }
      else if (ev.key === "Escape") { ev.preventDefault(); finish(false); }
    });
    input.addEventListener("blur", () => finish(true));
    document.body.appendChild(input);
    input.focus(); input.select();
  }
  /** Keep a control out of the Share link and the remembered form values. */
  function noRemember(el) {
    const input = el.querySelector ? (el.matches && el.matches("input,select") ? el : el.querySelector("input,select")) : el;
    if (input) input.setAttribute("data-no-remember", "");
    return el;
  }

  /** The standard two-column frame: controls on the left, figure on the right. */
  function frame(root, { controls, stage, below, sample }) {
    // `sample` ({ id, load, clear, tip }) adds the shared "Try Sample Data" bar above the figure (js/lib/sample-loader.js).
    const sampleBar = sample && XK.sampleLoader ? XK.sampleLoader.bar(sample) : null;
    const wrap = h("div", { class: "fig-wrap" },
      h("div", { class: "fig-side" }, controls),
      h("div", { class: "fig-main" }, sampleBar, stage));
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

  XK.figbasket = basket;
  XK.figui = { preflightPill, perText, sourceDataCSV, legendText, SOURCE_COLUMNS, sizePicker, withSize, JOURNAL, journalOpts, journalHeightMm, isJournal, panelLetter, bakeToMm, scaleLength, scalePathData, scalePoints, scaleTransform, resolveCssColors, stateMetadata, readSvgState, embedState, printSVGString, preflight, contrastRatio, reEdit, importSVGFile, sizeOptions, parseGrid, columnGroups, xyPairs, num, appearance, figureOpts, dims, exportBar, applyStyle, pngOptions, defaultStyle, PRESETS, STYLE_PALETTES, frame, jumpState, field, select, textInput, checkbox, slider, SIZES };
})(typeof globalThis !== "undefined" ? globalThis : this);
