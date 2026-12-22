/* The multi-panel figure assembler's geometry: pure functions with no DOM, so the layout, the
   spine alignment and the SVG text can be tested in Node. Lengths are millimetres. Panels are
   print-ready SVG texts (millimetre user units, from XK.figui.printSVGString) with a known width,
   height and "spine": the distance from the panel's left edge to its y axis. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const MM_PER_PT = 25.4 / 72, PX_PER_MM = 96 / 25.4;

  /** Journal frames: width and the type that corner letters use. Custom takes its width from the user. */
  const FRAMES = {
    nature_double: { label: "Nature Double (183 mm)", width_mm: 183, panel_pt: 8, panel_case: "lower", font: "Arial, Helvetica, sans-serif" },
    cell_double: { label: "Cell Double (174 mm)", width_mm: 174, panel_pt: 9, panel_case: "upper", font: "Arial, Helvetica, sans-serif" },
    science_double: { label: "Science Full (184 mm)", width_mm: 184, panel_pt: 10, panel_case: "upper", font: "Helvetica, Arial, sans-serif" },
    pnas_double: { label: "PNAS (178 mm)", width_mm: 178, panel_pt: 9, panel_case: "upper", font: "Arial, Helvetica, sans-serif" },
    custom: { label: "Custom (mm)", width_mm: 183, panel_pt: 9, panel_case: "upper", font: "Arial, Helvetica, sans-serif" },
  };
  /** Grid layouts. A cell is {c, r, cs, rs}: column, row, column span, row span. Panels fill cells in order. */
  const LAYOUTS = {
    "1x2": { label: "1 \u00d7 2", cols: 2, rows: 1, cells: [{ c: 0, r: 0 }, { c: 1, r: 0 }] },
    "1x3": { label: "1 \u00d7 3", cols: 3, rows: 1, cells: [{ c: 0, r: 0 }, { c: 1, r: 0 }, { c: 2, r: 0 }] },
    "2x2": { label: "2 \u00d7 2", cols: 2, rows: 2, cells: [{ c: 0, r: 0 }, { c: 1, r: 0 }, { c: 0, r: 1 }, { c: 1, r: 1 }] },
    "1L2R": { label: "1 Left + 2 Stacked Right", cols: 2, rows: 2, cells: [{ c: 0, r: 0, rs: 2 }, { c: 1, r: 0 }, { c: 1, r: 1 }] },
    "1T2B": { label: "1 Top Banner + 2 Bottom", cols: 2, rows: 2, cells: [{ c: 0, r: 0, cs: 2 }, { c: 0, r: 1 }, { c: 1, r: 1 }] },
  };
  const GUTTER_MM = 2;

  const n3 = (v) => String(+Number(v).toFixed(3));
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  /** The drawing inside a print-ready SVG text: no XML declaration, no root tag, no metadata. */
  function innerSVG(text) {
    let s = String(text).replace(/^\s*<\?xml[^>]*\?>\s*/, "");
    s = s.replace(/<svg\b[^>]*>/, "").replace(/<\/svg>\s*$/, "");
    return s.replace(/<metadata\b[^>]*>[\s\S]*?<\/metadata>/g, "");
  }
  /** Smallest font size in a panel, in points at scale 1, from its font-size attributes (millimetre units). */
  function minFontPt(text) {
    const sizes = [...String(text).matchAll(/font-size="([\d.]+)"/g)].map((m) => parseFloat(m[1])).filter((v) => v > 0);
    return sizes.length ? Math.min(...sizes) / MM_PER_PT : null;
  }

  /**
   * Place panels on a grid. Panels in one column of single-column cells share a y-axis position: the
   * column's largest scaled left margin (maxMarginLeft) is the spine, and every narrower panel is moved
   * right by the difference, so all their spines sit at the same x. One scale is used for every panel so
   * type stays the same size across the figure; it is the largest scale at which everything fits the
   * cells, at most `maxScale`. opts: widthMm, layout (key), gutterMm. panels: [{widthMm, heightMm, spineMm, trimMm}].
   */
  function plan(panels, opts) {
    const o = Object.assign({ widthMm: 183, layout: "2x2", gutterMm: GUTTER_MM, maxScale: 1.25 }, opts);
    const L = LAYOUTS[o.layout] || LAYOUTS["2x2"], g = o.gutterMm;
    const cellW = (o.widthMm - (L.cols - 1) * g) / L.cols;
    const placed = L.cells.slice(0, panels.length).map((cell, i) => Object.assign({ index: i, cs: 1, rs: 1 }, cell, { panel: panels[i] }));
    // Columns of stacked single-column panels are the spine groups.
    const groups = {};
    for (const c of placed) if (c.cs === 1) (groups[c.c] = groups[c.c] || []).push(c);
    // Largest scale that fits: right edge = s*(maxSpine + max(width - spine)) for a group, s*width for a banner.
    let scale = o.maxScale;
    for (const key of Object.keys(groups)) {
      const gp = groups[key].map((c) => c.panel);
      const spines = gp.map((p) => p.spineMm || 0), aligned = gp.filter((p) => p.spineMm > 0);
      const maxSpine = aligned.length ? Math.max(...aligned.map((p) => p.spineMm)) : 0;
      const need = Math.max(...gp.map((p) => (p.spineMm > 0 ? maxSpine + (p.widthMm - p.spineMm) : p.widthMm)));
      void spines;
      scale = Math.min(scale, cellW / need);
    }
    for (const c of placed) if (c.cs === 2) scale = Math.min(scale, o.widthMm / c.panel.widthMm);
    scale = Math.max(0.05, scale);
    // Row heights: single-row cells set them; a tall panel that spans rows pushes its last row down.
    const cellH = (c) => Math.max(4, c.panel.heightMm * scale - (c.panel.trimMm || 0));
    const rowH = new Array(L.rows).fill(0);
    for (const c of placed) if (c.rs === 1) rowH[c.r] = Math.max(rowH[c.r], cellH(c));
    for (const c of placed) if (c.rs > 1) {
      const last = c.r + c.rs - 1;
      let have = 0; for (let r = c.r; r <= last; r++) have += rowH[r];
      have += (c.rs - 1) * g;
      if (cellH(c) > have) rowH[last] += cellH(c) - have;
    }
    const rowY = []; let y = 0;
    for (let r = 0; r < L.rows; r++) { rowY.push(y); y += rowH[r] + g; }
    const height = rowY.length ? rowY[L.rows - 1] + rowH[L.rows - 1] : 0;
    const columns = {};
    const cells = placed.map((c) => {
      const p = c.panel, x0 = c.c * (cellW + g), y0 = rowY[c.r];
      let offset = 0, spineX = null;
      if (c.cs === 1 && p.spineMm > 0) {
        const gp = groups[c.c].map((q) => q.panel).filter((q) => q.spineMm > 0);
        const maxSpine = Math.max(...gp.map((q) => q.spineMm)) * scale;
        offset = maxSpine - p.spineMm * scale;
        spineX = x0 + maxSpine;
        columns[c.c] = { maxMarginLeftMm: +(maxSpine / scale).toFixed(4), spineX: +spineX.toFixed(4) };
      }
      let h = 0; for (let r = c.r; r < c.r + c.rs; r++) h += rowH[r]; h += (c.rs - 1) * g;
      return { index: c.index, x: +(x0 + offset).toFixed(4), y: +y0.toFixed(4), cellX: x0, cellW: c.cs === 2 ? o.widthMm : cellW, cellH: h,
        offsetMm: +offset.toFixed(4), spineX: spineX === null ? null : +spineX.toFixed(4), scale,
        minPt: (() => { const m = p.svg ? minFontPt(p.svg) : null; return m === null ? null : +(m * scale).toFixed(2); })() };
    });
    return { widthMm: o.widthMm, heightMm: +height.toFixed(4), scale, cells, columns, layout: o.layout, cellWidthMm: cellW, gutterMm: g };
  }

  /** Corner letter for panel i in the frame's case ("a" or "A"). */
  const letterFor = (frame, i) => (frame.panel_case === "lower" ? String.fromCharCode(97 + (i % 26)) : String.fromCharCode(65 + (i % 26)));

  /**
   * The assembled figure as SVG text in millimetres: each panel's live text kept, moved and scaled
   * into its cell, corner letters in the frame's bold type at the cell's top-left. opts: frame (key or
   * object), widthMm, layout, guides (draw dashed spine guides, for the preview only), px (width and
   * height in CSS pixels, for rasterising). Returns {svg, plan, widthMm, heightMm}.
   */
  function assemble(panels, opts) {
    const o = Object.assign({ frame: "nature_double", layout: "2x2", guides: false }, opts);
    const frame = typeof o.frame === "string" ? FRAMES[o.frame] || FRAMES.custom : o.frame;
    const widthMm = o.widthMm || frame.width_mm;
    const p = plan(panels, o.gutterMm > 0 ? { widthMm, layout: o.layout, gutterMm: o.gutterMm } : { widthMm, layout: o.layout });
    const parts = [];
    const badge = frame.panel_pt * MM_PER_PT;
    p.cells.forEach((c, i) => {
      const pn = panels[i], s = c.scale;
      const clip = (pn.trimMm || 0) > 0 ? ' clip-path="url(#xk-clip-' + i + ')"' : "";
      if (clip) parts.push('<clipPath id="xk-clip-' + i + '"><rect x="0" y="0" width="' + n3(pn.widthMm) + '" height="' + n3((c.cellH) / s) + '"/></clipPath>');
      const tr = "translate(" + n3(c.x) + " " + n3(c.y) + ")" + (Math.abs(s - 1) > 0.0005 ? " scale(" + n3(s) + ")" : "");
      parts.push('<g data-panel="' + (i + 1) + '" transform="' + tr + '"' + clip + ">" + innerSVG(pn.svg) + "</g>");
      parts.push('<text x="' + n3(c.cellX + 0.3) + '" y="' + n3(c.y + badge * 0.9) + '" font-size="' + n3(badge) + '" font-weight="700" font-family="' + esc(frame.font) + '" fill="#111111">' + letterFor(frame, i) + "</text>");
    });
    if (o.guides) for (const k of Object.keys(p.columns)) {
      const sx = p.columns[k].spineX;
      parts.push('<line data-guide="1" x1="' + n3(sx) + '" x2="' + n3(sx) + '" y1="0" y2="' + n3(p.heightMm) + '" stroke="#2f6bff" stroke-width="0.15" stroke-dasharray="1,1"/>');
    }
    const W = widthMm, H = Math.max(1, p.heightMm);
    const wAttr = o.px ? n3(W * PX_PER_MM) : n3(W) + "mm", hAttr = o.px ? n3(H * PX_PER_MM) : n3(H) + "mm";
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + wAttr + '" height="' + hAttr + '" viewBox="0 0 ' + n3(W) + " " + n3(H) + '" font-family="' + esc(frame.font) + '">'
      + '<rect width="' + n3(W) + '" height="' + n3(H) + '" fill="#ffffff"/>' + parts.join("") + "</svg>";
    return { svg, plan: p, widthMm: W, heightMm: H };
  }

  XK.figassemble = { FRAMES, LAYOUTS, GUTTER_MM, plan, assemble, innerSVG, minFontPt, letterFor };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.figassemble;
})(typeof globalThis !== "undefined" ? globalThis : this);
