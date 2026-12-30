/*
 * Xook - schematic SVG builders for the stock dilution, serial dilution and centrifuge calculators.
 *
 * Every function returns an SVG string and touches no DOM, so tests/bench-workbench.test.js runs the same code in Node.
 * Labels arrive already formatted (units included) from the tool; only the geometry is decided here. The pictures are
 * schematics: liquid levels in the dilution drawings follow the volumes, the centrifuge drawing follows the radii, and
 * the tube shapes themselves are not to scale. Colours come from the wbd-* rules in css/app.css, so they follow the theme.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const n1 = (x) => (Math.round(x * 10) / 10).toString();
  // Caret exponents (10^-5) become superscript spans so the figure never shows code-style carets.
  const sup = (s) => esc(s).replace(/([0-9A-Za-z]+)\^([\-\u2212]?\d+(?:\.\d+)?)(?![A-Za-z0-9])/g, (m, b, e) => b + '<tspan baseline-shift="super" font-size="75%">' + e.replace(/^-/, "\u2212") + "</tspan>");
  const text = (x, y, s, cls, anchor) => '<text x="' + n1(x) + '" y="' + n1(y) + '" class="' + (cls || "") + '"' + (anchor ? ' text-anchor="' + anchor + '"' : "") + ">" + sup(s) + "</text>";
  // A concentration label on two lines: the number first, the unit below, so neighbouring tubes never collide.
  const concText = (x, y, conc, cls) => {
    const m = String(conc).match(/^(.*\S)\s+(\S+)$/);
    return m ? text(x, y, m[1], cls, "middle") + text(x, y + 13, m[2], cls + " wbd-unit", "middle") : text(x, y, conc, cls, "middle");
  };

  // A tube outline (flat top, round bottom) centred on cx, whose inner height is h and width w.
  function tubePath(cx, top, w, h) {
    const r = w / 2, x0 = cx - r, x1 = cx + r, yb = top + h;
    return "M" + n1(x0) + " " + n1(top) + "V" + n1(yb - r) + "A" + n1(r) + " " + n1(r) + " 0 0 0 " + n1(x1) + " " + n1(yb - r) + "V" + n1(top);
  }
  // The same shape closed, used as a clip so a liquid band follows the round bottom.
  const tubeShape = (cx, top, w, h) => tubePath(cx, top, w, h) + "Z";

  /** Liquid bands (bottom to top) inside one tube. bands: [{ h, cls }], heights in px, summed from the bottom. */
  function fill(id, cx, top, w, h, bands) {
    let y = top + h, out = '<clipPath id="' + id + '"><path d="' + tubeShape(cx, top, w, h) + '"/></clipPath><g clip-path="url(#' + id + ')">';
    for (const b of bands) {
      if (!(b.h > 0)) continue;
      y -= b.h;
      out += '<rect x="' + n1(cx - w / 2) + '" y="' + n1(y) + '" width="' + n1(w) + '" height="' + n1(b.h) + '" class="' + b.cls + '"/>';
    }
    return out + "</g>";
  }

  const arrowDefs = '<defs><marker id="wbd-ah" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="currentColor"/></marker></defs>';

  /**
   * Stock + diluent -> working tube. Volumes share one unit; the liquid heights are drawn to one common scale, so the
   * stock band, the diluent band and the two bands in the final tube are proportional to V1, V2 - V1 and V2.
   * labels: { c1, c2, v1, dil, v2 } formatted strings.
   */
  function dilution(o) {
    const L = o.labels || {}, v1 = o.v1, dil = o.diluent, v2 = o.v2;
    if (!(v2 > 0) || !(v1 >= 0) || !(dil >= 0)) return empty("Fill in three values to draw the mixing schematic.");
    const W = 560, top = 62, H = 118, tw = 58, full = H - 14;
    const hs = (v) => Math.max(v > 0 ? 3 : 0, full * v / v2);
    const xs = 74, xd = 200, xf = 456;
    let s = '<svg viewBox="0 0 ' + W + " 246" + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Schematic of a stock tube and a diluent tube combined into a final tube">' + arrowDefs;
    // Tubes: outline first, then liquid, so the outline stays crisp on top.
    s += fill("wbd-c-s", xs, top, tw, H, [{ h: hs(v1), cls: "wbd-stock" }]);
    s += fill("wbd-c-d", xd, top, tw, H, [{ h: hs(dil), cls: "wbd-dil" }]);
    s += fill("wbd-c-f", xf, top, tw, H, [{ h: hs(dil), cls: "wbd-dil" }, { h: hs(v1), cls: "wbd-stock" }]);
    for (const cx of [xs, xd, xf]) s += '<path d="' + tubePath(cx, top, tw, H) + '" class="wbd-tube"/>';
    // The transfers, as curved arrows over the tube mouths into the final tube.
    s += '<path d="M' + (xs + 6) + " " + (top - 8) + "C" + (xs + 70) + " " + (top - 54) + " " + (xf - 90) + " " + (top - 54) + " " + (xf - 10) + " " + (top - 8) + '" class="wbd-arrow" marker-end="url(#wbd-ah)"/>';
    s += text((xs + xf) / 2 - 10, top - 50, "+ " + (L.v1 || ""), "wbd-t wbd-b", "middle");
    s += '<path d="M' + (xd + 8) + " " + (top - 8) + "C" + (xd + 40) + " " + (top - 28) + " " + (xf - 50) + " " + (top - 28) + " " + (xf - 6) + " " + (top - 4) + '" class="wbd-arrow wbd-arrow2" marker-end="url(#wbd-ah)"/>';
    s += text((xd + xf) / 2 + 14, top - 8, "+ " + (L.dil || ""), "wbd-t", "middle");
    // Captions under each tube.
    s += text(xs, top + H + 20, "Stock", "wbd-t wbd-b", "middle") + text(xs, top + H + 36, "C\u2081 = " + (L.c1 || ""), "wbd-t", "middle");
    s += text(xd, top + H + 20, "Diluent", "wbd-t wbd-b", "middle") + text(xd, top + H + 36, "V\u2082 \u2212 V\u2081 = " + (L.dil || ""), "wbd-t", "middle");
    s += text(xf, top + H + 20, "Final working tube", "wbd-t wbd-b", "middle") + text(xf, top + H + 36, "C\u2082 = " + (L.c2 || "") + "  \u00b7  V\u2082 = " + (L.v2 || ""), "wbd-t", "middle");
    s += text(W - 6, 240, "Schematic: liquid heights are proportional to the volumes; tube shapes are not to scale.", "wbd-note", "end");
    return s + "</svg>";
  }

  /**
   * A row of tubes: the stock, then each dilution tube, with a curved transfer arrow between neighbours.
   * o.stock: { conc }, o.tubes: [{ n, conc, transfer, diluent, frac }] (frac = transferred share of the tube volume),
   * o.arrow: text above every arrow, o.maxShown: more tubes than this are shortened to the first and last few.
   */
  function serial(o) {
    const tubes = o.tubes || [];
    if (!tubes.length) return empty("Fill in the inputs to draw the dilution series.");
    const max = o.maxShown || 7;
    let shown = tubes.map((t) => ({ t }));
    if (tubes.length > max) {
      const head = Math.ceil((max - 1) / 2), tail = max - 1 - head;
      shown = tubes.slice(0, head).map((t) => ({ t })).concat([{ gap: tubes.length - head - tail }], tubes.slice(tubes.length - tail).map((t) => ({ t })));
    }
    const nodes = [{ stock: true }].concat(shown);
    const pitch = 94, tw = 38, top = 52, H = 84, W = Math.max(400, 24 + nodes.length * pitch);
    let s = '<svg viewBox="0 0 ' + W + ' 232" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Schematic of a serial dilution: stock followed by ' + tubes.length + ' tubes">' + arrowDefs;
    const cxOf = (i) => 12 + pitch / 2 + i * pitch;
    nodes.forEach((nd, i) => {
      const cx = cxOf(i);
      if (nd.gap) { s += text(cx, top + H / 2 + 4, "\u2026", "wbd-t wbd-b", "middle") + text(cx, top + H + 22, "+" + nd.gap + " tubes", "wbd-note", "middle"); return; }
      const bandFull = H - 8;
      if (nd.stock) {
        s += fill("wbd-s-st", cx, top, tw, H, [{ h: bandFull, cls: "wbd-stock" }]);
        s += '<path d="' + tubePath(cx, top, tw, H) + '" class="wbd-tube"/>';
        s += text(cx, top + H + 20, "Stock", "wbd-t", "middle") + concText(cx, top + H + 35, o.stock.conc, "wbd-t wbd-b");
        return;
      }
      const t = nd.t, tf = Math.max(2, Math.min(bandFull, bandFull * (t.frac || 0))), df = Math.max(0, bandFull - tf);
      s += fill("wbd-s-" + t.n, cx, top, tw, H, [{ h: df, cls: "wbd-dil" }, { h: tf, cls: "wbd-stock", op: 1 }]);
      s += '<path d="' + tubePath(cx, top, tw, H) + '" class="wbd-tube"/>';
      s += text(cx, top + H + 20, "Tube " + t.n, "wbd-t", "middle") + concText(cx, top + H + 35, t.conc, "wbd-t wbd-b");
    });
    // Transfer arrows between neighbours (skipped across the gap, where the tubes are not drawn).
    for (let i = 0; i < nodes.length - 1; i++) {
      if (nodes[i].gap || nodes[i + 1].gap) continue;
      const x0 = cxOf(i) + 8, x1 = cxOf(i + 1) - 8, y = top - 6;
      s += '<path d="M' + n1(x0) + " " + n1(y) + "C" + n1(x0 + 10) + " " + n1(y - 26) + " " + n1(x1 - 10) + " " + n1(y - 26) + " " + n1(x1) + " " + n1(y) + '" class="wbd-arrow" marker-end="url(#wbd-ah)"/>';
      s += text((x0 + x1) / 2, y - 22, o.arrow || "", "wbd-s", "middle");
    }
    s += text(6, 14, o.header || "", "wbd-note");
    s += text(6, 226, "Schematic: dark shading is the share carried over from the previous tube; tube shapes are not to scale.", "wbd-note");
    return s + "</svg>";
  }

  /**
   * Fixed-angle rotor cross-section. Horizontal positions follow the radii (rmax, rav, rmin in one unit); the tube drawing
   * and its tilt are illustrative. o.labels: { rmax, rav, rmin, callout } formatted strings; rmin may be 0/NaN (not given).
   */
  function centrifuge(o) {
    const rmax = o.rmax, rmin = o.rmin, L = o.labels || {};
    if (!(rmax > 0)) return empty("Enter the rotor radius to draw the rotor schematic.");
    const W = 560, x0 = 44, xr = 330, byTube = 150, H = 118;
    const hasMin = rmin > 0 && rmin < rmax, rav = hasMin ? (rmin + rmax) / 2 : NaN;
    const X = (r) => x0 + (r / rmax) * xr;
    const bx = X(rmax), tx = hasMin ? X(rmin) : bx - 96, ty = byTube - H;
    // The tube runs from the bottom point (r_max) up to the top of the liquid (r_min), then a little further to its mouth.
    const dx = tx - bx, dy = ty - byTube, len = Math.sqrt(dx * dx + dy * dy), ux = dx / len, uy = dy / len;
    const mouth = { x: tx + ux * 16, y: ty + uy * 16 };
    const ang = Math.atan2(ux, -uy) * 180 / Math.PI; // tilt of the tube axis from vertical (negative = leaning towards the axis)
    const tw = 24, tl = len + 16;
    let s = '<svg viewBox="0 0 ' + W + ' 238" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Schematic cross-section of a fixed-angle rotor showing the radii r max, r average and r min">';
    // Spindle axis, then the angled tube drawn in its own rotated frame.
    s += '<line x1="' + x0 + '" y1="14" x2="' + x0 + '" y2="' + (byTube + 20) + '" class="wbd-axis"/>';
    s += text(x0 + 4, 26, "axis of rotation", "wbd-note");
    s += '<g transform="translate(' + n1(bx) + " " + n1(byTube) + ") rotate(" + n1(ang) + ')">';
    s += '<path d="M' + (-tw / 2) + " " + (-tl) + "V" + (-tw / 2) + "A" + (tw / 2) + " " + (tw / 2) + " 0 0 0 " + (tw / 2) + " " + (-tw / 2) + "V" + (-tl) + 'Z" class="wbd-tubefill"/>';
    if (hasMin) s += '<path d="M' + (-tw / 2) + " " + (-len) + "V" + (-tw / 2) + "A" + (tw / 2) + " " + (tw / 2) + " 0 0 0 " + (tw / 2) + " " + (-tw / 2) + "V" + (-len) + 'Z" class="wbd-stock wbd-liquid"/>';
    s += '<path d="M' + (-tw / 2) + " " + (-tl) + "V" + (-tw / 2) + "A" + (tw / 2) + " " + (tw / 2) + " 0 0 0 " + (tw / 2) + " " + (-tw / 2) + "V" + (-tl) + '" class="wbd-tube"/></g>';
    // Marker dots on the tube axis for r_max, r_av and r_min.
    const at = (r) => ({ x: X(r), y: byTube + dy * ((X(r) - bx) / dx || 0) });
    const dots = hasMin ? [rmax, rav, rmin] : [rmax];
    for (const r of dots) { const p = at(r); s += '<circle cx="' + n1(p.x) + '" cy="' + n1(p.y) + '" r="3.2" class="wbd-dot"/>'; }
    // Dimension lines from the axis to each radius, stacked under the rotor.
    const dim = (r, y, label, cls) => '<line x1="' + x0 + '" y1="' + y + '" x2="' + n1(X(r)) + '" y2="' + y + '" class="wbd-dim ' + (cls || "") + '"/>'
      + '<line x1="' + n1(X(r)) + '" y1="' + (byTube + 8) + '" x2="' + n1(X(r)) + '" y2="' + y + '" class="wbd-guide"/>'
      + text(X(r) + 6, y + 4, label, "wbd-t" + (cls ? " wbd-b" : ""));
    if (hasMin) s += dim(rmin, 176, L.rmin || "") + dim(rav, 194, L.rav || "") ;
    s += dim(rmax, hasMin ? 212 : 176, L.rmax || "", "wbd-max");
    if (!hasMin) s += text(x0 + 4, 200, "Add r_min to see r_av and r_min.", "wbd-note");
    if (L.callout) {
      s += '<rect x="' + (W - 180) + '" y="10" width="172" height="40" rx="8" class="wbd-callout"/>' + text(W - 94, 27, L.callout, "wbd-t wbd-b", "middle") + text(W - 94, 43, L.callout2 || "", "wbd-note", "middle");
    }
    s += text(W - 6, 232, "Schematic, not to scale: horizontal positions follow the radii; tube shape and tilt are illustrative.", "wbd-note", "end");
    return s + "</svg>";
  }

  function empty(msg) {
    return '<svg viewBox="0 0 560 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + esc(msg) + '">' + text(280, 64, msg, "wbd-note", "middle") + "</svg>";
  }

  /** Comma-separated text with quoting, one array per line. */
  function csv(rows) {
    const q = (v) => { const t = String(v); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    return rows.map((r) => r.map(q).join(",")).join("\n");
  }

  XK.benchDiagrams = { esc, dilution, serial, centrifuge, csv, empty, tubePath, fill, text, n1, arrowDefs };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.benchDiagrams;
})(typeof globalThis !== "undefined" ? globalThis : this);
