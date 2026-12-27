/* Compose Figure geometry for the FCS analyzer: pure helpers, no DOM.
 *
 * Up to four panels (A to D) on a 1 x 2, 1 x 3 or 2 x 2 grid. Every panel has the same margins, so the plot areas line up
 * exactly; axis lines are 1.25 px, ticks are 4 px and point outward, letters are bold capitals. All sizes are CSS pixels at
 * 96 dpi, so a PNG at 300 dpi is the SVG scaled by 300 / 96.
 */
(function (root) {
  "use strict";
  const LAYOUTS = {
    "1x2": { cols: 2, rows: 1, max: 2, label: "1 \u00d7 2 (two panels)" },
    "1x3": { cols: 3, rows: 1, max: 3, label: "1 \u00d7 3 (three panels)" },
    "2x2": { cols: 2, rows: 2, max: 4, label: "2 \u00d7 2 (four panels)" },
  };
  const CELL = { w: 340, h: 300 };
  const MARGIN = { l: 56, t: 26, r: 14, b: 48 };
  const GUTTER = 16, PAD = 12;
  const AXIS_PX = 1.25, TICK_PX = 4;
  const FONT = "Arial, Helvetica, sans-serif";
  const TYPES = [["gate", "Gating plot"], ["pseudo", "Pseudocolor 2D"], ["ridge", "Multi-sample ridge / overlay"], ["summary", "Population summary"]];

  /** Cells for the first n panels of a layout; every plot area has the same size and offset inside its cell. */
  function layout(key, n) {
    const L = LAYOUTS[key] || LAYOUTS["2x2"], count = Math.max(0, Math.min(n, L.max));
    const cells = [];
    for (let i = 0; i < count; i++) {
      const c = i % L.cols, r = Math.floor(i / L.cols);
      const x = PAD + c * (CELL.w + GUTTER), y = PAD + r * (CELL.h + GUTTER);
      cells.push({ i, letter: String.fromCharCode(65 + i), x, y, w: CELL.w, h: CELL.h,
        plot: { x: x + MARGIN.l, y: y + MARGIN.t, w: CELL.w - MARGIN.l - MARGIN.r, h: CELL.h - MARGIN.t - MARGIN.b } });
    }
    const rows = Math.max(1, Math.ceil(Math.max(count, 1) / L.cols)), cols = Math.min(L.cols, Math.max(count, 1));
    return { cells, width: PAD * 2 + cols * CELL.w + (cols - 1) * GUTTER, height: PAD * 2 + rows * CELL.h + (rows - 1) * GUTTER, rows, cols };
  }

  /** A "nice" 0..max range for a percentage bar axis, with ticks. */
  function pctAxis(max) {
    const top = !(max > 0) ? 10 : max <= 10 ? Math.ceil(max / 2) * 2 : max <= 50 ? Math.ceil(max / 10) * 10 : 100;
    const step = top <= 10 ? 2 : top <= 50 ? 10 : 25, ticks = [];
    for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
    return { lo: 0, hi: top, ticks };
  }

  /**
   * Axis lines and ticks of one panel as plain element descriptors {tag, attrs}: left and bottom lines (1.25 px), outward ticks
   * (4 px) at every major tick. xTicks / yTicks are [{pos, label}] in plot-pixel coordinates (pos is already an x or y pixel).
   */
  function frame(plot, xTicks, yTicks) {
    const els = [], base = { stroke: "#111111", "stroke-width": AXIS_PX, "stroke-linecap": "butt", fill: "none" };
    const bottom = plot.y + plot.h, left = plot.x;
    els.push({ tag: "line", attrs: Object.assign({ x1: left, y1: plot.y, x2: left, y2: bottom, class: "fc-axis" }, base) });
    els.push({ tag: "line", attrs: Object.assign({ x1: left, y1: bottom, x2: plot.x + plot.w, y2: bottom, class: "fc-axis" }, base) });
    (xTicks || []).forEach((t) => els.push({ tag: "line", attrs: Object.assign({ x1: t.pos, y1: bottom, x2: t.pos, y2: bottom + TICK_PX, class: "fc-tick" }, base) }));
    (yTicks || []).forEach((t) => els.push({ tag: "line", attrs: Object.assign({ x1: left - TICK_PX, y1: t.pos, x2: left, y2: t.pos, class: "fc-tick" }, base) }));
    return els;
  }

  /** Grouped bar geometry: groups on x, one bar per series. Returns [{g, s, x, w, y, h, v}] inside the plot box. */
  function bars(plot, values, axisHi) {
    const groups = values.length, series = groups ? values[0].length : 0, out = [];
    if (!groups || !series) return out;
    const gw = plot.w / groups, inner = gw * 0.8, bw = inner / series;
    for (let g = 0; g < groups; g++) for (let s = 0; s < series; s++) {
      const v = values[g][s], hh = isFinite(v) ? Math.max(0, Math.min(1, v / axisHi)) * plot.h : 0;
      out.push({ g, s, v, x: plot.x + g * gw + (gw - inner) / 2 + s * bw, w: bw * 0.92, y: plot.y + plot.h - hh, h: hh });
    }
    return out;
  }

  const api = { LAYOUTS, CELL, MARGIN, GUTTER, PAD, AXIS_PX, TICK_PX, FONT, TYPES, layout, pctAxis, frame, bars };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  const XK = (root && root.XK) || (root.XK = {});
  XK.fcsCompose = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
