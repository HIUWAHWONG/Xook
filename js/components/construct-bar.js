/* Proportional construct bar: one horizontal bar whose segments are drawn to scale in bp (vector in slate, inserts in blue and teal),
 * with a length label per segment and the assembled total. Pure geometry in layout(), SVG string in svg(), DOM node in el(). */
(function (XK) {
  "use strict";
  const W = 560, BAR_H = 30, PAD = 4, MIN_FRAC = 0.05;
  // Low-saturation fills with dark text; inserts cycle through blue and teal.
  const FILL = { vector: "#CBD5E1", blue: "#BFD3EA", teal: "#B4DCD6" };
  const INK = "#1E293B", MUTED = "#64748B";

  const fmtBp = (n) => Math.round(n).toLocaleString("en-US") + " bp";
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  /** Vector plus inserts as a segment list. Zero or invalid lengths are dropped. */
  function fromVectorInserts(vector, inserts) {
    const out = [];
    if (vector && vector.bp > 0) out.push({ role: "vector", bp: vector.bp, label: vector.label || "Vector" });
    (inserts || []).forEach((x, i) => { if (x && x.bp > 0) out.push({ role: i % 2 ? "teal" : "blue", bp: x.bp, label: x.label || (inserts.length > 1 ? "Insert " + (i + 1) : "Insert") }); });
    return out;
  }

  /** Pixel geometry. A segment is never narrower than MIN_FRAC of the bar, so a short insert stays visible; the rest is rescaled to fit. */
  function layout(segments, width) {
    const segs = (segments || []).filter((s) => s && s.bp > 0);
    const total = segs.reduce((a, s) => a + s.bp, 0);
    if (!total) return { total: 0, boxes: [] };
    const w = width || W;
    const small = segs.filter((s) => s.bp / total < MIN_FRAC);
    const free = w - small.length * MIN_FRAC * w;
    const bigTotal = segs.reduce((a, s) => a + (s.bp / total < MIN_FRAC ? 0 : s.bp), 0);
    let x = 0;
    const boxes = segs.map((s) => {
      const bw = s.bp / total < MIN_FRAC ? MIN_FRAC * w : (s.bp / bigTotal) * free;
      const b = { seg: s, x, w: bw };
      x += bw;
      return b;
    });
    return { total, boxes };
  }

  /** SVG markup of the bar. spec: { segments, totalLabel (default "Total") }. Empty string when there is nothing to draw. */
  function svg(spec) {
    const L = layout(spec.segments, W);
    if (!L.total) return "";
    const y0 = 8, H = y0 + BAR_H + 34;
    let g = "";
    L.boxes.forEach((b) => {
      const fill = FILL[b.seg.role] || FILL.blue;
      g += '<rect x="' + (b.x + 0.5).toFixed(1) + '" y="' + y0 + '" width="' + Math.max(1, b.w - 1).toFixed(1) + '" height="' + BAR_H + '" rx="4" fill="' + fill + '" stroke="#94A3B8" stroke-width="0.75"/>';
      const room = b.w >= 74;
      const cx = (b.x + b.w / 2).toFixed(1);
      if (room) g += '<text x="' + cx + '" y="' + (y0 + BAR_H / 2 + 4) + '" text-anchor="middle" font-size="11.5" font-weight="600" fill="' + INK + '">' + esc(fmtBp(b.seg.bp)) + "</text>";
      g += '<text x="' + cx + '" y="' + (y0 + BAR_H + 15) + '" text-anchor="middle" font-size="11" fill="' + MUTED + '">' + esc(b.seg.label + (room ? "" : " " + fmtBp(b.seg.bp))) + "</text>";
    });
    g += '<text x="' + (W / 2) + '" y="' + (H - 4) + '" text-anchor="middle" font-size="12.5" font-weight="700" fill="' + INK + '">' + esc((spec.totalLabel || "Total") + ": " + fmtBp(L.total)) + "</text>";
    return '<svg class="construct-bar-svg" viewBox="0 0 ' + (W + 2 * PAD) + " " + H + '" width="100%" role="img" aria-label="Construct drawn to scale, '
      + esc(fmtBp(L.total)) + '" xmlns="http://www.w3.org/2000/svg" font-family="inherit"><g transform="translate(' + PAD + ',0)">' + g + "</g></svg>";
  }

  /** A block for a tool to insert into its result or schematic area. update(spec) redraws in place. */
  function el(spec) {
    const d = document.createElement("div");
    d.className = "construct-bar";
    const update = (s) => { d.innerHTML = svg(s); d.hidden = !d.innerHTML; };
    update(spec);
    d.update = update;
    return d;
  }

  XK.constructBar = { fromVectorInserts, layout, svg, el, fmtBp };
})(window.XK);
