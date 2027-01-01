/* SVG figures for the plotting tools: scales, axes, bars, points, curves, error bars,
   significance brackets, legends, and export to SVG or PNG.
   The output is plain SVG with no external stylesheet, so a downloaded file opens the same
   way in Illustrator or Inkscape as it looks on the page. No dependencies.
   The scale and tick helpers are pure and are covered by tests/plot.test.js. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const NS = "http://www.w3.org/2000/svg";

  // ---------- pure helpers ----------
  /** Round a tick step up to 1, 2, 2.5 or 5 times a power of ten. */
  function niceStep(raw) {
    if (!(raw > 0)) return 1;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    return step * mag;
  }
  /** How many decimals a step needs: 0.05 needs two, 2.5 needs one. */
  function stepDecimals(step) {
    if (!(step > 0)) return 0;
    const mag = Math.floor(Math.log10(step));
    const mantissa = step / Math.pow(10, mag);
    return Math.max(0, Math.min(12, -mag + (Math.abs(mantissa - 2.5) < 1e-9 ? 1 : 0)));
  }
  /** Ticks at round numbers covering [min, max]; {ticks, min, max} with the bounds snapped out. */
  function niceTicks(min, max, target) {
    target = target || 6;
    if (!isFinite(min) || !isFinite(max)) return { ticks: [0, 1], min: 0, max: 1, step: 1 };
    if (min === max) { const pad = Math.abs(min) * 0.1 || 1; min -= pad; max += pad; }
    const step = niceStep((max - min) / target);
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    // Count the steps rather than adding repeatedly, and round to the step's own precision, so a
    // tick comes out as 0.6 rather than 0.6000000000000001.
    const round = (v) => Number(v.toFixed(stepDecimals(step)));
    const ticks = [];
    for (let i = 0, n = Math.round((hi - lo) / step); i <= n; i++) ticks.push(round(lo + i * step));
    return { ticks, min: round(lo), max: round(hi), step };
  }
  /** Decade ticks for a log axis; minor ticks at 2 and 5 when the range is short. */
  function logTicks(min, max) {
    if (!(min > 0) || !(max > min)) return { ticks: [1, 10], minors: [], min: 1, max: 10 };
    const lo = Math.floor(Math.log10(min)), hi = Math.ceil(Math.log10(max));
    const ticks = [], minors = [];
    for (let e = lo; e <= hi; e++) {
      ticks.push(Math.pow(10, e));
      if (hi - lo <= 3) for (const m of [2, 3, 4, 5, 6, 7, 8, 9]) {
        const v = m * Math.pow(10, e);
        if (v <= Math.pow(10, hi)) minors.push(v);
      }
    }
    return { ticks, minors, min: Math.pow(10, lo), max: Math.pow(10, hi) };
  }
  /** A number for an axis label: compact, without exponent noise. */
  function fmtTick(v, step) {
    if (v === 0) return "0";
    const a = Math.abs(v);
    if (a >= 1e5 || a < 1e-4) return v.toExponential(0).replace("e+", "e").replace(/e(-?)(\d)$/, "e$1$2");
    if (step) return v.toFixed(Math.min(stepDecimals(step), 6));
    return String(Number(v.toPrecision(6)));
  }
  /** A value for a result line: 4 significant figures, switching to exponent form at the extremes. */
  function fmtVal(v, sig) {
    if (!isFinite(v)) return "—";
    sig = sig || 4;
    const a = Math.abs(v);
    if (a !== 0 && (a >= 1e6 || a < 1e-4)) return v.toExponential(sig - 1);
    return String(Number(v.toPrecision(sig)));
  }
  /** Repeatable jitter in [-1, 1], so points do not jump about when the figure is redrawn. */
  function jitter(i, seed) {
    const x = Math.sin((i + 1) * 12.9898 + (seed || 0) * 78.233) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1;
  }

  // ---------- physical units, text metrics and scientific notation ----------
  const MM_PER_PT = 25.4 / 72;            // 0.352778 mm
  const PX_PER_MM = 96 / 25.4;            // CSS pixels per millimetre
  const PX_PER_PT = 96 / 72;
  const ptToMm = (pt) => pt * MM_PER_PT;
  const mmToPx = (mm) => mm * PX_PER_MM;

  // Advance widths of Arial/Helvetica in 1/1000 em for ASCII 32..126: the deterministic fallback
  // used when no canvas is available (Node tests) and the reference for what "about right" means.
  const ARIAL_W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  /** Width in mm of a string set in Arial, from the table above (no DOM). */
  function measureTextFallbackMm(text, fontPt, fontWeight) {
    const bold = fontWeight === "bold" || Number(fontWeight) >= 600;
    let em = 0;
    for (const ch of String(text)) {
      const c = ch.codePointAt(0);
      if (c >= 32 && c <= 126) em += ARIAL_W[c - 32];
      else if (c >= 0x2070 && c <= 0x209f || c === 0xb2 || c === 0xb3 || c === 0xb9) em += 380;   // superscripts
      else if (c === 0xd7 || c === 0x2212) em += 584;                                           // times, minus
      else if (c === 0xb0) em += 400;
      else if (c === 0xb5 || c === 0x3bc) em += 576;
      else if (c >= 0x2e80) em += 1000;                                                         // CJK and wide forms
      else em += 556;
    }
    return (em / 1000) * fontPt * MM_PER_PT * (bold ? 1.07 : 1);
  }
  let measureCtx;
  function canvasContext() {
    if (measureCtx !== undefined) return measureCtx;
    measureCtx = null;
    try {
      if (typeof document !== "undefined" && typeof document.createElement === "function") {
        const c = document.createElement("canvas").getContext("2d");
        if (c && typeof c.measureText === "function") measureCtx = c;
      }
    } catch (e) { measureCtx = null; }
    return measureCtx;
  }
  /**
   * Width of a string in millimetres when set at `fontPt` points. An offscreen canvas measures the
   * real glyphs of the font family; without one (Node) the Arial table above stands in, so a test
   * gets the same answer every run. Measuring happens at 100 px and is scaled, so hinting at small
   * sizes cannot make a 5 pt label measure differently from a 50 pt one.
   */
  function measureTextMm(text, fontPt, fontWeight, family) {
    text = String(text);
    const ctx = canvasContext();
    if (ctx) {
      try {
        ctx.font = `${fontWeight || "normal"} 100px ${family || FONTS.sans}`;
        const w = ctx.measureText(text).width;
        if (w > 0 && isFinite(w)) return (w / 100) * fontPt * MM_PER_PT;
      } catch (e) { /* fall through */ }
    }
    return measureTextFallbackMm(text, fontPt, fontWeight);
  }

  const SUPERSCRIPT = { "0": "\u2070", "1": "\u00b9", "2": "\u00b2", "3": "\u00b3", "4": "\u2074", "5": "\u2075",
    "6": "\u2076", "7": "\u2077", "8": "\u2078", "9": "\u2079", "-": "\u207b", "+": "\u207a" };
  /**
   * Scientific notation with true Unicode superscripts: 1.2 \u00d7 10\u207b\u2075 rather than 1.2e-5.
   * `sig` significant figures (trailing zeros dropped); opts.compact writes a bare power of ten
   * (10\u207b\u2075) when the mantissa is 1, which is how a log axis is labelled.
   */
  function formatScientificUnicode(num, sig, opts) {
    const v = Number(num);
    if (!isFinite(v)) return "\u2014";
    if (v === 0) return "0";
    const parts = v.toExponential(Math.max(0, (sig || 3) - 1)).split("e");
    const mant = String(Number(parts[0])), exp = parseInt(parts[1], 10);
    const sup = String(exp).split("").map((c) => SUPERSCRIPT[c] || c).join("");
    if (opts && opts.compact && (mant === "1" || mant === "-1")) return (mant === "-1" ? "\u2212" : "") + "10" + sup;
    return mant.replace("-", "\u2212") + " \u00d7 10" + sup;
  }
  /** An axis tick: plain digits in the middle range, Unicode scientific notation outside it. */
  function fmtAxis(v, step, typographic) {
    if (v === 0) return "0";
    const a = Math.abs(v);
    const s = a >= 1e5 || a < 1e-4 ? formatScientificUnicode(v, 2, { compact: true }) : fmtTick(v, step);
    return typographic ? s.replace(/^-/, "\u2212") : s;
  }

  /** Break a label into lines no wider than maxMm at the given size, on spaces; words longer than a line stay whole. */
  function wrapMm(text, maxMm, fontPt, fontWeight, family) {
    const out = [];
    for (const para of String(text).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? line + " " + word : word;
        if (line && measureTextMm(next, fontPt, fontWeight, family) > maxMm) { out.push(line); line = word; } else line = next;
      }
      out.push(line);
    }
    return out;
  }

  /** Point opacity for a cloud of n points: dense clouds stay see-through enough to show their core. */
  function densityAlpha(n) {
    return Math.min(0.9, Math.max(0.18, 180 / Math.sqrt(Math.max(1, n))));
  }
  /** Point radius in mm for n points on a figure widthMm wide: smaller for bigger clouds and narrower columns. */
  function densityRadiusMm(n, widthMm) {
    const base = Math.min(0.75, Math.max(0.3, (widthMm || 89) / 140));
    return Math.max(0.2, base * Math.min(1, Math.sqrt(150 / Math.max(1, n))));
  }
  /**
   * Beeswarm offsets: points that would overlap are moved sideways, nearest to the centre first,
   * so every replicate stays visible. `ys` are vertical pixel positions, `r` the marker radius in
   * the same unit; the result is one offset per point (same order) and never exceeds
   * +/- maxHalf, so a swarm cannot spill out of its bar. Deterministic.
   */
  function beeswarm(ys, r, maxHalf) {
    const order = ys.map((y, i) => i).sort((a, b) => ys[a] - ys[b] || a - b);
    const placed = [], out = new Array(ys.length).fill(0);
    const d = 2 * r;
    for (const i of order) {
      const near = placed.filter((p) => Math.abs(p.y - ys[i]) < d);
      const cands = [0];
      for (const p of near) {
        const dx = Math.sqrt(Math.max(0, d * d - (p.y - ys[i]) * (p.y - ys[i])));
        cands.push(p.x + dx, p.x - dx);
      }
      cands.sort((a, b) => Math.abs(a) - Math.abs(b) || b - a);
      let x = 0;
      for (const c of cands) {
        if (near.every((p) => (p.x - c) * (p.x - c) + (p.y - ys[i]) * (p.y - ys[i]) >= d * d - 1e-9)) { x = c; break; }
      }
      placed.push({ x, y: ys[i] });
      out[i] = x;
    }
    // A swarm wider than the allowance is compressed, never allowed past it.
    const widest = Math.max(0, ...out.map(Math.abs));
    if (maxHalf >= 0 && widest > maxHalf) for (let i = 0; i < out.length; i++) out[i] = (out[i] / widest) * maxHalf;
    return out;
  }

  const PALETTES = {
    okabe: ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#56B4E9", "#CC79A7", "#F0E442", "#000000"],
    bright: ["#0a66ff", "#ff6b35", "#17a673", "#b55cf0", "#f0b400", "#e5484d", "#00a3c4", "#7a869a"],
    muted: ["#4c78a8", "#f58518", "#54a24b", "#b279a2", "#eeca3b", "#e45756", "#72b7b2", "#9d755d"],
    grey: ["#2b2b2b", "#6e6e6e", "#9b9b9b", "#c4c4c4", "#484848", "#808080", "#b0b0b0", "#d8d8d8"],
    ocean: ["#08519c", "#3182bd", "#6baed6", "#9ecae1", "#c6dbef", "#045a8d", "#2b8cbe", "#74a9cf"],
    warm: ["#8c2d04", "#cc4c02", "#ec7014", "#fe9929", "#fec44f", "#993404", "#d95f0e", "#fe9929"],
  };
  const FONTS = {
    sans: "Arial, Helvetica, 'Helvetica Neue', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    system: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "'Times New Roman', Times, serif",
    mono: "'SF Mono', ui-monospace, Menlo, Consolas, monospace",
  };

  // ---------- figure ----------
  function node(tag, attrs) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    return n;
  }

  /** A figure. opts: width, height, font, fontSize, palette, title, pad. */
  /**
   * A canvas-shaped drawing surface that writes SVG.
   *
   * Some figures here are laid out in pixels rather than in data coordinates — a heatmap grid, a
   * Venn diagram — and were written against a 2D canvas. A canvas can only ever be exported as a
   * PNG, which is the wrong thing to put in a paper. This accepts the handful of canvas calls those
   * figures use and emits the same drawing as SVG, so they export as vectors without being rewritten
   * around scales they do not have.
   *
   * It is deliberately a subset: fills, strokes, rectangles, arcs, paths, text, and the save /
   * translate / rotate / restore that rotated column labels need. Anything else should use figure().
   */
  function svgContext(width, height, opts) {
    const o = Object.assign({ background: "#ffffff", font: FONTS.sans }, opts || {});
    const svg = node("svg", { xmlns: NS, width, height, viewBox: `0 0 ${width} ${height}`,
      "font-family": o.font, role: "img" });
    if (o.background) svg.appendChild(node("rect", { width, height, fill: o.background }));
    const root = node("g", {});
    svg.appendChild(root);

    const stack = [];
    let g = root, path = [], fontSize = 13, fontWeight = "normal";
    const st = { fillStyle: "#000", strokeStyle: "#000", lineWidth: 1, globalAlpha: 1,
      textAlign: "left", textBaseline: "alphabetic", dash: null };

    const alpha = () => (st.globalAlpha < 1 ? { opacity: st.globalAlpha } : {});
    const anchor = () => ({ start: "start", left: "start", center: "middle", right: "end", end: "end" }[st.textAlign] || "start");
    const put = (tag, attrs) => { const el = node(tag, Object.assign(attrs, alpha())); g.appendChild(el); return el; };

    const ctx = {
      set fillStyle(v) { st.fillStyle = v; }, get fillStyle() { return st.fillStyle; },
      set strokeStyle(v) { st.strokeStyle = v; }, get strokeStyle() { return st.strokeStyle; },
      set lineWidth(v) { st.lineWidth = v; }, get lineWidth() { return st.lineWidth; },
      set globalAlpha(v) { st.globalAlpha = v; }, get globalAlpha() { return st.globalAlpha; },
      set textAlign(v) { st.textAlign = v; }, get textAlign() { return st.textAlign; },
      set textBaseline(v) { st.textBaseline = v; }, get textBaseline() { return st.textBaseline; },
      set font(v) {
        const m = String(v).match(/(bold|[1-9]00)?\s*([\d.]+)px/);
        if (m) { fontWeight = m[1] || "normal"; fontSize = parseFloat(m[2]); }
      },
      get font() { return `${fontWeight} ${fontSize}px`; },
      fillRect(x, y, w, h) { put("rect", { x, y, width: w, height: h, fill: st.fillStyle }); },
      strokeRect(x, y, w, h) { put("rect", { x, y, width: w, height: h, fill: "none", stroke: st.strokeStyle, "stroke-width": st.lineWidth }); },
      clearRect() {},
      fillText(str, x, y) {
        const t = put("text", { x, y, fill: st.fillStyle, "font-size": fontSize,
          "font-weight": fontWeight === "normal" ? null : fontWeight, "text-anchor": anchor() });
        t.textContent = String(str);
      },
      strokeText(str, x, y) { ctx.fillText(str, x, y); },
      measureText(str) { return { width: String(str).length * fontSize * 0.55 }; },
      beginPath() { path = []; },
      closePath() { if (path.length) path.push("Z"); },
      moveTo(x, y) { path.push(`M${x},${y}`); },
      lineTo(x, y) { path.push(`L${x},${y}`); },
      arc(cx, cy, r, a0, a1) {
        // Only full circles are used by the figures this serves; anything else becomes one too,
        // which is better than silently drawing nothing.
        path.push(`M${cx - r},${cy}a${r},${r} 0 1,0 ${r * 2},0a${r},${r} 0 1,0 ${-r * 2},0`);
      },
      rect(x, y, w, h) { path.push(`M${x},${y}h${w}v${h}h${-w}Z`); },
      fill() { if (path.length) put("path", { d: path.join(" "), fill: st.fillStyle }); },
      stroke() {
        if (!path.length) return;
        put("path", Object.assign({ d: path.join(" "), fill: "none", stroke: st.strokeStyle, "stroke-width": st.lineWidth },
          st.dash && st.dash.length ? { "stroke-dasharray": st.dash.join(" ") } : {}));
      },
      setLineDash(d) { st.dash = d && d.length ? d : null; },
      save() { stack.push({ g, st: Object.assign({}, st), fontSize, fontWeight }); },
      restore() {
        const s2 = stack.pop();
        if (!s2) return;
        g = s2.g; Object.assign(st, s2.st); fontSize = s2.fontSize; fontWeight = s2.fontWeight;
      },
      translate(x, y) { const n2 = node("g", { transform: `translate(${x},${y})` }); g.appendChild(n2); g = n2; },
      rotate(rad) { const n2 = node("g", { transform: `rotate(${(rad * 180) / Math.PI})` }); g.appendChild(n2); g = n2; },
      scale(x, y) { const n2 = node("g", { transform: `scale(${x},${y})` }); g.appendChild(n2); g = n2; },
      createLinearGradient() { return { addColorStop() {} }; },
    };
    return { svg, ctx };
  }

  function figure(opts) {
    opts = opts || {};
    const o = Object.assign({
      width: 640, height: 420, font: "sans", fontSize: 13, palette: "bright",
      title: "", xLabel: "", yLabel: "", grid: true, background: "#ffffff",
      axisColor: "#1a1a1a", lineWidth: 1.2, tickLength: 5,
    }, opts);
    const fontFamily = FONTS[o.font] || o.font || FONTS.sans;
    const colors = PALETTES[o.palette] || PALETTES.bright;
    // Print mode (o.print, from figui.journalOpts): every size comes from the journal preset in
    // points and the margins are solved from measured text, so nothing clips at the border.
    const T = o.print || null;
    const fs = T ? T.tickPx : (Number(o.fontSize) || 13);
    const labelFs = T ? T.labelPx : fs * 1.05, titleFs = T ? T.titlePx : fs * 1.25;
    const tickLen = T ? T.tickLenPx : o.tickLength, lineW = T ? T.strokePx : o.lineWidth;
    const tabular = "font-variant-numeric:tabular-nums;";
    const sw = (v) => (T ? +Math.max(v * T.k, 0.25 * PX_PER_PT).toFixed(3) : v);   // data stroke widths follow the preset

    const svg = node("svg", { xmlns: NS, width: o.width, height: o.height,
      viewBox: `0 0 ${o.width} ${o.height}`, "font-family": fontFamily, role: "img" });
    svg.setAttribute("data-palette", PALETTES[o.palette] ? o.palette : "bright");
    svg.appendChild(node("rect", { x: 0, y: 0, width: o.width, height: o.height, fill: o.background, "data-role": "bg" }));
    const layers = { grid: node("g", {}), data: node("g", {}), axes: node("g", {}), labels: node("g", {}) };
    // Layer names let the export Style drawer find gridlines and axis strokes without guessing.
    for (const k of ["grid", "data", "axes", "labels"]) { layers[k].setAttribute("data-layer", k); svg.appendChild(layers[k]); }

    const pad = Object.assign({
      top: o.title ? fs * 2.4 : fs * 1.2,
      right: fs * 1.4,
      bottom: fs * (o.xLabel ? 4 : 2.8),
      left: fs * (o.yLabel ? 4.6 : 3.4),
    }, o.pad);
    let W = o.width - pad.left - pad.right, H = o.height - pad.top - pad.bottom;

    const fig = { svg, colors, fontFamily, fontSize: fs, opts: o, pad, plotWidth: W, plotHeight: H, layers, print: T };
    let xs = null, ys = null;
    const userPad = o.pad || {};
    let lab = { x: o.xLabel ? String(o.xLabel).split("\n") : [], y: o.yLabel ? String(o.yLabel).split("\n") : [], t: o.title ? String(o.title).split("\n") : [] };

    const tickStr = (sc, t) => (sc.type === "log" ? fmtAxis(t, null, !!T) : fmtAxis(t, sc.step, !!T));
    /**
     * Print mode: size the four margins from the text that will actually be drawn (tick strings,
     * axis titles, the title), measured in millimetres. marginLeft = widest y tick + the y title
     * + 2.5 mm, so a label on a 57 mm column can never touch the border.
     */
    function solveMargins(rot) {
      if (!T || !xs || !ys) return;
      const lineMm = (pt) => pt * MM_PER_PT * 1.2;
      const yTick = Math.max(0, ...(ys.ticks || []).map((t) => measureTextMm(tickStr(ys, t), T.tickPt, "normal", fontFamily)));
      // Titles are wrapped to the room there is, so a long one never runs off the figure.
      const wMm = o.width / PX_PER_MM - 2, hMm = o.height / PX_PER_MM - 10;
      lab = { y: o.yLabel ? wrapMm(o.yLabel, hMm, T.labelPt, 600, fontFamily) : [], x: o.xLabel ? wrapMm(o.xLabel, wMm, T.labelPt, 600, fontFamily) : [],
        t: o.title ? wrapMm(o.title, wMm, T.titlePt, 700, fontFamily) : [] };
      const yLines = lab.y;
      const yTitleH = yLines.length * lineMm(T.labelPt);
      let left = yTick + yTitleH + 2.5;
      const xLines = lab.x.length;
      const tickBlock = T.tickLenMm + 0.8;
      let xTickH, right = 1.5;
      if (xs.type === "band") {
        const names = xs.categories.map(String);
        const nLines = Math.max(1, ...names.map((c) => c.split("\n").length));
        const wMax = Math.max(0, ...names.map((c) => Math.max(...c.split("\n").map((l) => measureTextMm(l, T.tickPt, "normal", fontFamily)))));
        xTickH = rot ? wMax * 0.5736 + lineMm(T.tickPt) * 0.8192 : nLines * lineMm(T.tickPt);
        const n = Math.max(1, xs.n), bandMm = ((o.width - mmToPx(left + right)) / PX_PER_MM) / n;
        if (!rot) { right = Math.max(right, wMax / 2 - bandMm / 2 + 1); left = Math.max(left, wMax / 2 - bandMm / 2 + 1); }
        else left = Math.max(left, wMax * 0.8192 - bandMm / 2 + 1);
      } else {
        xTickH = lineMm(T.tickPt);
        const strs = (xs.ticks || []).map((t) => measureTextMm(tickStr(xs, t), T.tickPt, "normal", fontFamily));
        if (strs.length) { right = Math.max(right, strs[strs.length - 1] / 2 + 0.8); left = Math.max(left, strs[0] / 2 + 0.8); }
      }
      const bottom = xTickH + tickBlock + (xLines ? xLines * lineMm(T.labelPt) + 0.8 : 0) + 1.2;
      const tLines = lab.t.length;
      const top = tLines ? tLines * lineMm(T.titlePt) + 1.6 : 1.2 + T.tickPt * MM_PER_PT * 0.5;
      const want = { left: mmToPx(left), right: mmToPx(right), top: mmToPx(top), bottom: mmToPx(bottom) };
      for (const k of Object.keys(want)) if (userPad[k] === undefined) pad[k] = +want[k].toFixed(2);
      W = Math.max(mmToPx(12), o.width - pad.left - pad.right);
      H = Math.max(mmToPx(10), o.height - pad.top - pad.bottom);
      fig.plotWidth = W; fig.plotHeight = H;
    }

    function text(parent, str, attrs) {
      const t = node("text", Object.assign({ fill: o.axisColor, "font-size": attrs && attrs["font-size"] || fs,
        style: "font-family:" + fontFamily }, attrs));
      // Exponents written with a caret (10^-5) are drawn as superscript spans.
      const parts = String(str).split(/([0-9A-Za-z\u0394]+)\^([\-\u2212]?(?:\d+(?:\.\d+)?|\u0394\u0394Ct|ddCt))(?![A-Za-z0-9])/);
      if (parts.length === 1) t.textContent = str;
      else for (let i = 0; i < parts.length; i += 3) {
        const hasExp = i + 2 < parts.length;
        t.appendChild(document.createTextNode(parts[i] + (hasExp ? parts[i + 1] : "")));
        if (hasExp) {
          const sup = node("tspan", { "baseline-shift": "super", "font-size": "75%" });
          sup.textContent = parts[i + 2].replace(/^-/, "\u2212");
          t.appendChild(sup);
        }
      }
      parent.appendChild(t);
      return t;
    }
    fig.text = (str, attrs) => text(layers.labels, str, attrs);

    /** Numeric x axis. type: "linear" or "log". */
    fig.xAxis = (min, max, type, o2) => { xs = makeScale(min, max, type, 0, W, o2); solveMargins(); return fig; };
    /** Categories spread evenly across the width. */
    fig.xBand = (categories, padFrac) => {
      const n = Math.max(1, categories.length), p = padFrac === undefined ? 0.2 : padFrac;
      // Read the width when asked, because print mode may still be adjusting the margins.
      xs = { type: "band", categories, n, get bandWidth() { return (W / n) * (1 - p); }, get step() { return W / n; },
        at: (i) => pad.left + (W / n) * (i + 0.5), min: 0, max: n };
      solveMargins();
      return fig;
    };
    fig.yAxis = (min, max, type, o2) => { ys = makeScale(min, max, type, H, 0, o2); solveMargins(); return fig; };

    function makeScale(min, max, type, p0, p1, o2) {
      o2 = o2 || {};
      if (type === "log") {
        const lt = logTicks(min, max);
        const lo = Math.log10(o2.exact ? min : lt.min), hi = Math.log10(o2.exact ? max : lt.max);
        return { type: "log", min: Math.pow(10, lo), max: Math.pow(10, hi), ticks: lt.ticks, minors: lt.minors,
          norm: (v) => (Math.log10(v) - lo) / (hi - lo) };
      }
      const nt = o2.exact ? { ticks: niceTicks(min, max, o2.tickCount).ticks.filter((t) => t >= min && t <= max), min, max, step: niceTicks(min, max, o2.tickCount).step }
        : niceTicks(min, max, o2.tickCount);
      return { type: "linear", min: nt.min, max: nt.max, step: nt.step, ticks: nt.ticks,
        norm: (v) => (v - nt.min) / (nt.max - nt.min) };
    }

    const px = (v) => pad.left + xs.norm(v) * W;
    const py = (v) => pad.top + (1 - ys.norm(v)) * H;
    fig.X = (v) => (xs.type === "band" ? xs.at(v) : px(v));
    fig.Y = py;
    fig.bandWidth = () => (xs && xs.type === "band" ? xs.bandWidth : W / 4);
    fig.yRange = () => [ys.min, ys.max];
    fig.xRange = () => [xs.min, xs.max];
    fig.clampY = (v) => Math.max(pad.top, Math.min(pad.top + H, py(v)));

    /** Draw the frame, ticks, labels and (optionally) the horizontal grid. */
    fig.axes = (a) => {
      a = a || {};
      solveMargins(!!a.rotateX);
      const L = pad.left, R = pad.left + W, T0 = pad.top, B = pad.top + H;
      const stroke = { stroke: o.axisColor, "stroke-width": lineW, fill: "none", "stroke-linecap": "square" };
      const gap = T ? mmToPx(0.8) : 4;            // tick to label
      const numStyle = { style: "font-family:" + fontFamily + ";" + tabular };
      if (o.grid && ys.ticks) for (const t of ys.ticks) {
        const y = py(t);
        if (y < T0 - 0.5 || y > B + 0.5) continue;
        layers.grid.appendChild(node("line", { x1: L, x2: R, y1: y, y2: y, stroke: "#e3e3e6", "stroke-width": T ? Math.max(0.25 * PX_PER_PT, lineW * 0.5) : 1 }));
      }
      // y axis
      layers.axes.appendChild(node("line", Object.assign({ x1: L, x2: L, y1: T0, y2: B }, stroke)));
      for (const t of ys.ticks || []) {
        const y = py(t);
        if (y < T0 - 0.5 || y > B + 0.5) continue;
        layers.axes.appendChild(node("line", Object.assign({ x1: L - tickLen, x2: L, y1: y, y2: y }, stroke)));
        text(layers.labels, tickStr(ys, t), Object.assign({ x: L - tickLen - gap, y: y + fs * 0.35, "text-anchor": "end", "font-size": fs }, numStyle));
      }
      if (ys.minors) for (const t of ys.minors) {
        const y = py(t);
        if (y >= T0 && y <= B) layers.axes.appendChild(node("line", Object.assign({ x1: L - tickLen * 0.6, x2: L, y1: y, y2: y }, stroke)));
      }
      // x axis
      const baseY = a.xAtZero && ys.min < 0 && ys.max > 0 ? py(0) : B;
      layers.axes.appendChild(node("line", Object.assign({ x1: L, x2: R, y1: baseY, y2: baseY }, stroke)));
      const labelY = baseY + tickLen + gap + fs * 0.75;      // baseline of the first line of x tick labels
      if (xs.type === "band") {
        xs.categories.forEach((c, i) => {
          const x = xs.at(i);
          const lines = String(c).split("\n");
          lines.forEach((ln, k) => text(layers.labels, ln, { x, y: T ? labelY + k * fs * 1.2 : baseY + fs * (1.5 + k * 1.15), "text-anchor": a.rotateX ? "end" : "middle", "font-size": fs,
            transform: a.rotateX ? `rotate(-35 ${x} ${T ? labelY : baseY + fs * 1.5})` : null }));
        });
      } else {
        // At most one tick per 14 mm of axis, so neighbouring labels cannot collide.
        const maxTicks = Math.max(2, Math.floor(W / PX_PER_MM / 14));
        let list = (xs.ticks || []).filter((t) => { const x = px(t); return x >= L - 0.5 && x <= R + 0.5; });
        if (list.length > maxTicks) {
          const every = Math.ceil(list.length / maxTicks);
          list = list.filter((t, i) => i % every === 0);
        }
        for (const t of list) {
          const x = px(t);
          layers.axes.appendChild(node("line", Object.assign({ x1: x, x2: x, y1: baseY, y2: baseY + tickLen }, stroke)));
          text(layers.labels, tickStr(xs, t), Object.assign({ x, y: T ? labelY : baseY + tickLen + fs * 1.05, "text-anchor": "middle", "font-size": fs }, numStyle));
        }
        if (xs.minors) for (const t of xs.minors) {
          const x = px(t);
          if (x >= L && x <= R) layers.axes.appendChild(node("line", Object.assign({ x1: x, x2: x, y1: baseY, y2: baseY + tickLen * 0.6 }, stroke)));
        }
      }
      // Where the y-axis spine sits, for the figure assembler to align stacked panels on it.
      svg.setAttribute("data-plot-left", +pad.left.toFixed(3));
      svg.setAttribute("data-plot-top", +pad.top.toFixed(3));
      // Titles. In print mode a title is kept inside the figure even when it is wider than the plot.
      const within = (cx, str, size, weight) => {
        if (!T) return cx;
        const half = mmToPx(measureTextMm(str, size / PX_PER_PT, weight, fontFamily)) / 2 + mmToPx(0.5);
        return Math.min(Math.max(cx, half), Math.max(half, o.width - half));
      };
      if (o.xLabel) {
        const lines = lab.x;
        const yLast = T ? o.height - mmToPx(1.0) - labelFs * 0.22 : o.height - fs * 0.6;
        lines.forEach((ln, k) => text(layers.labels, ln, { x: within(L + W / 2, ln, labelFs, 600), y: yLast - (lines.length - 1 - k) * labelFs * 1.2,
          "text-anchor": "middle", "font-size": labelFs, "font-weight": 600, "data-role": k === 0 ? "xlabel" : null }));
      }
      if (o.yLabel) {
        const lines = lab.y;
        const x0 = T ? mmToPx(0.4) + labelFs * 0.905 : fs * 1.1, cy = T0 + H / 2;
        lines.forEach((ln, k) => {
          const x = x0 + k * labelFs * 1.2;
          text(layers.labels, ln, { x, y: cy, "text-anchor": "middle", "font-size": labelFs, "font-weight": 600,
            "data-role": k === 0 ? "ylabel" : null, transform: `rotate(-90 ${x} ${cy})` });
        });
      }
      if (o.title) {
        const lines = lab.t;
        lines.forEach((ln, k) => text(layers.labels, ln, { x: within(L + W / 2, ln, titleFs, 700), y: (T ? mmToPx(0.8) + titleFs * 0.8 : fs * 1.5) + k * titleFs * 1.2,
          "text-anchor": "middle", "font-size": titleFs, "font-weight": 700, "data-role": k === 0 ? "title" : null }));
      }
      return fig;
    };

    const centre = (i, s) => (xs.type === "band" ? xs.at(i) : px(i)) + ((s && s.offset) || 0);

    /** A rectangle between two y values, centred on a category. */
    fig.rect = (i, y0, y1, s) => {
      s = s || {};
      const w = s.width || fig.bandWidth();
      const x = centre(i, s) - w / 2;
      const a = fig.clampY(y0), b = fig.clampY(y1);
      layers.data.appendChild(node("rect", { x, y: Math.min(a, b), width: w, height: Math.abs(b - a) || 0.5,
        fill: s.fill || colors[0], "fill-opacity": s.opacity === undefined ? 1 : s.opacity,
        stroke: s.stroke || "none", "stroke-width": sw(s.strokeWidth || 1), rx: s.radius || 0 }));
      return fig;
    };
    /** A bar from the baseline (zero, or the axis minimum) to a value. */
    fig.bar = (i, value, s) => fig.rect(i, Math.max(ys.min, Math.min(ys.max, 0)), value, s);

    /** A horizontal segment across the band: a median, or a mean. */
    fig.hline = (i, y, s) => {
      s = s || {};
      const w = fig.bandWidth() * (s.frac === undefined ? 1 : s.frac);
      const x = centre(i, s), yy = fig.clampY(y);
      layers.data.appendChild(node("line", { x1: x - w / 2, x2: x + w / 2, y1: yy, y2: yy,
        stroke: s.color || o.axisColor, "stroke-width": sw(s.width || 1.5), "stroke-linecap": "butt" }));
      return fig;
    };
    /** A plain vertical segment, with no caps. */
    fig.segment = (i, y0, y1, s) => {
      s = s || {};
      const x = centre(i, s);
      layers.data.appendChild(node("line", { x1: x, x2: x, y1: fig.clampY(y0), y2: fig.clampY(y1),
        stroke: s.color || o.axisColor, "stroke-width": s.width ? sw(s.width) : lineW }));
      return fig;
    };

    fig.errorBar = (i, lo, hi, s) => {
      s = s || {};
      const x = (xs.type === "band" ? xs.at(i) : px(i)) + (s.offset || 0);
      const cap = s.cap === undefined ? Math.min(T ? mmToPx(1.6) : 10, fig.bandWidth() * 0.25) : s.cap;
      const col = s.color || o.axisColor, w = s.width ? sw(s.width) : lineW;
      const g = node("g", { stroke: col, "stroke-width": w, fill: "none" });
      g.appendChild(node("line", { x1: x, x2: x, y1: fig.clampY(lo), y2: fig.clampY(hi) }));
      if (cap > 0) {
        g.appendChild(node("line", { x1: x - cap, x2: x + cap, y1: fig.clampY(hi), y2: fig.clampY(hi) }));
        if (!s.upperOnly) g.appendChild(node("line", { x1: x - cap, x2: x + cap, y1: fig.clampY(lo), y2: fig.clampY(lo) }));
      }
      layers.data.appendChild(g);
      return fig;
    };

    const SHAPES = ["circle", "square", "triangle", "diamond", "cross"];
    fig.point = (x, y, s) => {
      s = s || {};
      const cx = (xs.type === "band" ? xs.at(x) : px(x)) + (s.offset || 0), cy = py(y), r = (s.size || 4) * (T ? T.rScale : 1);
      const fill = s.fill === undefined ? colors[0] : s.fill;
      const attrs = { fill, "fill-opacity": s.opacity === undefined ? 1 : s.opacity,
        stroke: s.stroke || "none", "stroke-width": sw(s.strokeWidth || 1) };
      const shape = s.shape || "circle";
      let n;
      if (shape === "square") n = node("rect", Object.assign({ x: cx - r, y: cy - r, width: r * 2, height: r * 2 }, attrs));
      else if (shape === "triangle") n = node("polygon", Object.assign({ points: `${cx},${cy - r * 1.15} ${cx - r},${cy + r * 0.75} ${cx + r},${cy + r * 0.75}` }, attrs));
      else if (shape === "diamond") n = node("polygon", Object.assign({ points: `${cx},${cy - r * 1.25} ${cx + r * 1.1},${cy} ${cx},${cy + r * 1.25} ${cx - r * 1.1},${cy}` }, attrs));
      else if (shape === "cross") n = node("path", Object.assign({ d: `M${cx - r},${cy}H${cx + r}M${cx},${cy - r}V${cy + r}`,
        stroke: fill, "stroke-width": sw(s.strokeWidth || 1.6), fill: "none" }, {}));
      else n = node("circle", Object.assign({ cx, cy, r }, attrs));
      layers.data.appendChild(n);
      return fig;
    };
    /**
     * A raw SVG element in one of the figure's layers, for the shapes this library has no name for:
     * a heatmap cell at an arbitrary x, a Venn circle. Coordinates come from fig.X and fig.Y, so
     * what is drawn this way still sits in the same space as everything else and exports with it.
     */
    fig.add = (tag, attrs, layer) => {
      const el = node(tag, attrs || {});
      (layers[layer || "data"] || layers.data).appendChild(el);
      return el;
    };

    fig.shapes = SHAPES;

    /**
     * Marker size (px, as fig.point takes it) and opacity for a cloud of n points on this figure: the
     * denser the cloud, the smaller and more transparent the markers, so the core shows its density.
     */
    fig.cloudStyle = (n) => {
      const r = mmToPx(densityRadiusMm(n, o.width / PX_PER_MM));
      return { size: T ? r / T.rScale : r, opacity: densityAlpha(n) };
    };

    /**
     * Horizontal offsets (px) that keep replicate markers of one category from overlapping, for
     * fig.point(i, y, {offset}). The whole swarm stays inside `frac` of the bar width (default 60%).
     */
    fig.swarm = (values, s) => {
      s = s || {};
      const r = (s.size || 3.6) * (T ? T.rScale : 1);
      const half = (s.frac === undefined ? 0.6 : s.frac) * fig.bandWidth() / 2;
      return beeswarm(values.map((v) => py(v)), r * 1.05, half);
    };

    /** A polyline through [[x, y], ...] in data units. */
    fig.line = (pts, s) => {
      s = s || {};
      const d = pts.filter((p) => isFinite(p[0]) && isFinite(p[1]))
        .map((p, i) => (i ? "L" : "M") + (xs.type === "band" ? xs.at(p[0]) : px(p[0])).toFixed(2) + "," + py(p[1]).toFixed(2)).join("");
      if (d) layers.data.appendChild(node("path", { d, fill: "none", stroke: s.color || colors[0],
        "stroke-width": sw(s.width || 2), "stroke-dasharray": s.dash || null, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      return fig;
    };

    /** A shaded band between two y values across x. */
    fig.band = (pts, s) => {
      s = s || {};
      const up = pts.map((p) => `${px(p[0]).toFixed(2)},${fig.clampY(p[2]).toFixed(2)}`);
      const dn = pts.slice().reverse().map((p) => `${px(p[0]).toFixed(2)},${fig.clampY(p[1]).toFixed(2)}`);
      layers.grid.appendChild(node("polygon", { points: up.concat(dn).join(" "), fill: s.fill || colors[0], "fill-opacity": s.opacity || 0.14, stroke: "none" }));
      return fig;
    };

    /** A significance bracket from category i to category j at data value y. */
    fig.bracket = (i, j, y, label, s) => {
      s = s || {};
      const x1 = xs.type === "band" ? xs.at(i) : px(i), x2 = xs.type === "band" ? xs.at(j) : px(j);
      const yy = py(y), drop = s.drop || fs * 0.5;
      const col = s.color || o.axisColor;
      layers.data.appendChild(node("path", { d: `M${x1},${yy + drop}V${yy}H${x2}V${yy + drop}`,
        fill: "none", stroke: col, "stroke-width": s.width ? sw(s.width) : sw(1) }));
      // Significance stars are drawn large and bold (the asterisk glyph sits high in its box, so the baseline is lowered).
      const star = /^\*+$/.test(label);
      text(layers.labels, label, { x: (x1 + x2) / 2, y: star ? yy + fs * 0.45 : yy - fs * 0.3, "text-anchor": "middle",
        "font-size": star ? Math.max(fs * 1.6, 14) : fs * (label === "ns" ? 0.85 : 1.05), "font-weight": label === "ns" ? 400 : 700, fill: col, style: "font-family:" + fontFamily + ";" + tabular });
      return fig;
    };

    /** A key. items: [{label, color, shape, dash}]. */
    fig.legend = (items, s) => {
      s = s || {};
      if (!items || !items.length) return fig;
      const g = node("g", {});
      const lh = fs * 1.5;
      const x = s.x === undefined ? pad.left + W - fs * 0.5 : s.x;
      const y = s.y === undefined ? pad.top + fs : s.y;
      const anchor = s.align === "left" ? "start" : "end";
      items.forEach((it, i) => {
        const yy = y + i * lh;
        const mx = anchor === "end" ? x - fs * 0.9 : x + fs * 0.5;
        if (it.dash !== undefined || it.line) g.appendChild(node("line", { x1: mx - fs * 0.6, x2: mx + fs * 0.6, y1: yy - fs * 0.3, y2: yy - fs * 0.3,
          stroke: it.color, "stroke-width": 2, "stroke-dasharray": it.dash || null }));
        else g.appendChild(node("rect", { x: mx - fs * 0.45, y: yy - fs * 0.75, width: fs * 0.9, height: fs * 0.9, fill: it.color, rx: 2 }));
        const t = node("text", { x: anchor === "end" ? x - fs * 1.9 : x + fs * 1.4, y: yy, "text-anchor": anchor,
          fill: o.axisColor, "font-size": fs, style: "font-family:" + fontFamily });
        t.textContent = it.label;
        g.appendChild(t);
      });
      layers.labels.appendChild(g);
      return fig;
    };

    fig.note = (str) => {
      text(layers.labels, str, { x: pad.left, y: o.height - 2, "font-size": fs * 0.8, fill: "#6b6b70" });
      return fig;
    };
    return fig;
  }

  // ---------- label layout ----------
  /**
   * Keep point labels from piling on top of each other. `items` are {x, y, text, fontSize, r}: the
   * anchor point in pixels, the label text, its size and the marker radius. `bounds` is
   * {left, top, right, bottom} in the same pixels. Box sizes are estimated from the text length (no
   * DOM measurement), each label starts at the free spot among eight around its point, then
   * repulsion between labels, repulsion from every marker and a weak spring back to the start are
   * iterated. Returns one {x, y, w, h, tx, ty, leader} per item, in order: (x, y) is the top-left of
   * the box, (tx, ty) the text baseline start, and `leader` is {x1, y1, x2, y2} from the point to the
   * nearest box edge, or null when the label still sits against its own point. Deterministic.
   */
  function repelLabels(items, bounds, opts) {
    opts = opts || {};
    const iters = opts.iterations || 240, spring = opts.spring === undefined ? 0.04 : opts.spring;
    const bb = bounds || { left: 0, top: 0, right: 1e9, bottom: 1e9 };
    const n = items.length;
    const boxes = items.map((it) => {
      const fs = it.fontSize || 11, r = it.r === undefined ? 5 : it.r;
      return { w: String(it.text).length * fs * 0.58 + 2, h: fs * 1.25, fs, r, x: 0, y: 0, ax: 0, ay: 0 };
    });
    const hit = (a, b, pad) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
    const clamp = (b) => {
      b.x = Math.min(Math.max(b.x, bb.left), Math.max(bb.left, bb.right - b.w));
      b.y = Math.min(Math.max(b.y, bb.top), Math.max(bb.top, bb.bottom - b.h));
    };
    const dotBox = (it, r) => ({ x: it.x - r, y: it.y - r, w: 2 * r, h: 2 * r });
    // Starting spots: right, left, above, below, then the diagonals.
    const spots = (b, it) => { const g = b.r + 3; return [
      [it.x + g, it.y - b.h / 2], [it.x - g - b.w, it.y - b.h / 2], [it.x - b.w / 2, it.y - g - b.h],
      [it.x - b.w / 2, it.y + g], [it.x + g, it.y - g - b.h], [it.x - g - b.w, it.y - g - b.h],
      [it.x + g, it.y + g], [it.x - g - b.w, it.y + g]]; };
    for (let i = 0; i < n; i++) {
      const b = boxes[i], it = items[i];
      let best = null, bestCost = Infinity;
      for (const [sx, sy] of spots(b, it)) {
        b.x = sx; b.y = sy; clamp(b);
        let cost = Math.abs(sx - b.x) + Math.abs(sy - b.y);
        for (let j = 0; j < i; j++) if (hit(b, boxes[j], 1)) cost += 100;
        for (let j = 0; j < n; j++) if (hit(b, dotBox(items[j], boxes[j].r), 0) && j !== i) cost += 50;
        if (cost < bestCost) { bestCost = cost; best = [b.x, b.y]; }
        if (cost === 0) break;
      }
      b.x = best[0]; b.y = best[1]; b.ax = b.x; b.ay = b.y;
    }
    for (let k = 0; k < iters; k++) {
      let moved = 0;
      for (let i = 0; i < n; i++) {
        const a = boxes[i];
        let fx = (a.ax - a.x) * spring, fy = (a.ay - a.y) * spring;
        for (let j = 0; j < n; j++) {
          if (j === i) continue;
          const b = boxes[j];
          if (hit(a, b, 1)) {
            const dx = (a.x + a.w / 2) - (b.x + b.w / 2), dy = (a.y + a.h / 2) - (b.y + b.h / 2);
            const ox = (a.w + b.w) / 2 - Math.abs(dx) + 1, oy = (a.h + b.h) / 2 - Math.abs(dy) + 1;
            // Separate along the axis that needs the smaller push; exact ties go by index.
            if (ox < oy) fx += (dx === 0 ? (i < j ? -1 : 1) : Math.sign(dx)) * ox / 2;
            else fy += (dy === 0 ? (i < j ? -1 : 1) : Math.sign(dy)) * oy / 2;
          }
          const dot = dotBox(items[j], boxes[j].r + 1);
          if (hit(a, dot, 0)) {
            const dx = (a.x + a.w / 2) - items[j].x, dy = (a.y + a.h / 2) - items[j].y;
            const ox = (a.w + dot.w) / 2 - Math.abs(dx), oy = (a.h + dot.h) / 2 - Math.abs(dy);
            if (ox < oy) fx += (dx === 0 ? 1 : Math.sign(dx)) * ox; else fy += (dy === 0 ? -1 : Math.sign(dy)) * oy;
          }
        }
        a.x += fx; a.y += fy; clamp(a);
        moved += Math.abs(fx) + Math.abs(fy);
      }
      if (moved < 0.01) break;
    }
    // A last greedy pass for anything still touching: walk outward in rings to the nearest free spot.
    for (let i = 0; i < n; i++) {
      const a = boxes[i];
      const clash = () => boxes.some((b, j) => j !== i && hit(a, b, 0)) ||
        items.some((it, j) => j !== i && hit(a, dotBox(it, boxes[j].r), 0));
      if (!clash()) continue;
      const x0 = a.x, y0 = a.y;
      let done = false;
      for (let ring = 1; ring <= 60 && !done; ring++) {
        const d = ring * 4;
        for (let k = 0; k < 16 && !done; k++) {
          const ang = (k / 16) * 2 * Math.PI;
          a.x = x0 + Math.cos(ang) * d; a.y = y0 + Math.sin(ang) * d; clamp(a);
          if (!clash()) done = true;
        }
      }
      if (!done) { a.x = x0; a.y = y0; }
    }
    return boxes.map((b, i) => {
      const it = items[i];
      const nx = Math.min(Math.max(it.x, b.x), b.x + b.w), ny = Math.min(Math.max(it.y, b.y), b.y + b.h);
      const far = Math.hypot(nx - it.x, ny - it.y) > b.r + 4;
      return { x: b.x, y: b.y, w: b.w, h: b.h, tx: b.x + 1, ty: b.y + b.h * 0.78,
        leader: far ? { x1: it.x, y1: it.y, x2: nx, y2: ny } : null };
    });
  }

  /** A series colour darkened until text drawn in it reads on white (contrast >= 4.5:1); other colour forms pass through. */
  function readableInk(color) {
    const m = /^#([0-9a-f]{6})$/i.exec(String(color || "").trim());
    if (!m) return color;
    const rgb = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    let k = 1, c = rgb;
    while (k > 0.2 && 1.05 / (lum(c) + 0.05) < 4.5) { k -= 0.05; c = rgb.map((x) => Math.round(x * k)); }
    return "#" + c.map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  // ---------- export ----------
  /** Round every coordinate in an exported SVG to two decimals so files carry no 12.000000000000002 artifacts. */
  function roundGeometry(root) {
    const r2 = (t) => t.replace(/-?\d*\.\d{3,}(?:e[-+]?\d+)?/gi, (m) => String(+parseFloat(m).toFixed(2)));
    const ATTRS = ["x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "points", "d", "transform"];
    const all = [root].concat(Array.from(root.querySelectorAll("*")));
    all.forEach((n) => {
      for (const a of ATTRS) { const v = n.getAttribute && n.getAttribute(a); if (v && /\d\.\d{3,}/.test(v)) n.setAttribute(a, r2(v)); }
    });
  }
  function toSVGString(svg) {
    const copy = svg.cloneNode(true);
    copy.setAttribute("xmlns", NS);
    copy.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
    roundGeometry(copy);
    if (!copy.getAttribute("font-family") && !(copy.getAttribute("style") || "").includes("font-family")) copy.setAttribute("font-family", FONTS.system);
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(copy);
  }
  function saveSVG(svg, filename) {
    if (XK.noteBadge) XK.noteBadge({ figure: true });
    XK.data.download(filename || "figure.svg", toSVGString(svg), "image/svg+xml;charset=utf-8");
  }
  /** Render a figure SVG to a PNG Blob at a pixel scale (3 is about 300 dpi for a figure sized in millimetres at 96 dpi). opts.transparent keeps the background clear. */
  async function svgToPNG(svg, scale, opts) {
    scale = scale || 3;
    const w = parseFloat(svg.getAttribute("width")), h = parseFloat(svg.getAttribute("height"));
    const url = URL.createObjectURL(new Blob([toSVGString(svg)], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("The figure could not be rendered")); img.src = url; });
      const cv = document.createElement("canvas");
      cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
      const ctx = cv.getContext("2d");
      // A transparent PNG leaves the canvas clear; the SVG's own background must be clear too.
      if (!(opts && opts.transparent)) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, cv.width, cv.height);
      }
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      return await new Promise((res) => cv.toBlob((b) => res(b)));
    } finally { URL.revokeObjectURL(url); }
  }
  async function savePNG(svg, filename, scale, opts) {
    if (XK.noteBadge) XK.noteBadge({ figure: true });
    XK.data.download(filename || "figure.png", await svgToPNG(svg, scale, opts));
  }

  XK.plot = { svgToPNG, MM_PER_PT, PX_PER_MM, PX_PER_PT, ptToMm, mmToPx, measureTextMm, measureTextFallbackMm, wrapMm, formatScientificUnicode, fmtAxis, densityAlpha, densityRadiusMm, beeswarm, svgContext, figure, niceStep, niceTicks, stepDecimals, logTicks, fmtTick, fmtVal, jitter, roundGeometry, readableInk, toSVGString, saveSVG, savePNG, repelLabels, PALETTES, FONTS };
})(typeof globalThis !== "undefined" ? globalThis : this);
