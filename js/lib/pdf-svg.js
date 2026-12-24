/*
 * Xook - minimal SVG to PDF writer (no dependency).
 *
 * pdfSvg.toPDF(svgElement) returns a Uint8Array holding a one-page, vector PDF. It understands the
 * small SVG subset that Xook's own map drawings use: rect, circle, line, polyline, polygon, path
 * (M, L, H, V, Z and circular A arcs), text with the standard Helvetica faces, and nested g. Colours
 * are #rrggbb or #rgb, with fill-opacity / stroke-opacity. Anything else (gradients, images, filters,
 * transforms) is ignored, so use it for Xook figures, not for arbitrary SVG.
 * Text uses the built-in Helvetica / Helvetica-Bold fonts with WinAnsi encoding, so no font is embedded.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // Advance widths (1/1000 em) of printable ASCII 32..126 for Helvetica and Helvetica-Bold.
  const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
  // A few non-ASCII characters the maps use, as WinAnsi codes.
  const WIN = { "\u00b7": 0xb7, "\u2026": 0x85, "\u2013": 0x96, "\u2014": 0x97, "\u00b0": 0xb0, "\u00b5": 0xb5, "\u00d7": 0xd7, "\u2212": 0x2d };
  const code = (ch) => { const c = ch.charCodeAt(0); return c >= 32 && c <= 126 ? c : (WIN[ch] || 63); };
  const adv = (c, bold) => ((bold ? W_BOLD : W_REG)[c - 32] || 556);
  const textWidth = (s, size, bold) => { let w = 0; for (const ch of s) w += adv(code(ch), bold); return (w * size) / 1000; };

  function color(v) {
    if (!v || v === "none" || v === "transparent") return null;
    let m = /^#([0-9a-f]{6})$/i.exec(v);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
    m = /^#([0-9a-f]{3})$/i.exec(v);
    if (m) return m[1].split("").map((c) => parseInt(c + c, 16) / 255);
    m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(v);
    if (m) return [m[1], m[2], m[3]].map((x) => +x / 255);
    if (v === "white") return [1, 1, 1];
    if (v === "black") return [0, 0, 0];
    return null;
  }
  const n3 = (x) => (Math.round(x * 1000) / 1000).toString();
  const rgb = (c) => c.map(n3).join(" ");
  const esc = (s) => s.replace(/[\\()]/g, "\\$&");

  /** Circular arc (rx = ry) from (x0,y0) to (x1,y1) as cubic segments appended to `out`. */
  function arcToCurves(x0, y0, r, large, sweep, x1, y1, out) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    if (d < 1e-9 || r <= 0) { out.push(n3(x1) + " " + n3(y1) + " l"); return; }
    r = Math.max(r, d / 2);
    const h = Math.sqrt(Math.max(0, r * r - (d / 2) * (d / 2)));
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, ux = (x1 - x0) / d, uy = (y1 - y0) / d;
    // The centre lies on the left normal of the chord for a small arc swept in the positive angle direction.
    const s = (large ? -1 : 1) * (sweep ? 1 : -1);
    const cx = mx - uy * h * s, cy = my + ux * h * s;
    let a0 = Math.atan2(y0 - cy, x0 - cx), a1 = Math.atan2(y1 - cy, x1 - cx);
    if (sweep && a1 < a0) a1 += 2 * Math.PI;
    if (!sweep && a1 > a0) a1 -= 2 * Math.PI;
    const segs = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2)));
    const da = (a1 - a0) / segs, k = (4 / 3) * Math.tan(da / 4);
    for (let i = 0; i < segs; i++) {
      const s0 = a0 + i * da, e = s0 + da;
      const p1 = [cx + r * (Math.cos(s0) - k * Math.sin(s0)), cy + r * (Math.sin(s0) + k * Math.cos(s0))];
      const p2 = [cx + r * (Math.cos(e) + k * Math.sin(e)), cy + r * (Math.sin(e) - k * Math.cos(e))];
      out.push([p1[0], p1[1], p2[0], p2[1], cx + r * Math.cos(e), cy + r * Math.sin(e)].map(n3).join(" ") + " c");
    }
  }
  function pathOps(d) {
    const tok = String(d || "").match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) || [];
    const out = [];
    let i = 0, cmd = "", x = 0, y = 0, sx = 0, sy = 0;
    const num = () => parseFloat(tok[i++]);
    while (i < tok.length) {
      if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
      const rel = cmd === cmd.toLowerCase() && cmd !== "Z" && cmd !== "z";
      switch (cmd.toUpperCase()) {
        case "M": { const a = num(), b = num(); x = rel ? x + a : a; y = rel ? y + b : b; sx = x; sy = y; out.push(n3(x) + " " + n3(y) + " m"); cmd = rel ? "l" : "L"; break; }
        case "L": { const a = num(), b = num(); x = rel ? x + a : a; y = rel ? y + b : b; out.push(n3(x) + " " + n3(y) + " l"); break; }
        case "H": { const a = num(); x = rel ? x + a : a; out.push(n3(x) + " " + n3(y) + " l"); break; }
        case "V": { const b = num(); y = rel ? y + b : b; out.push(n3(x) + " " + n3(y) + " l"); break; }
        case "A": {
          const rx = num(); num(); num(); const large = num(), sweep = num(), a = num(), b = num();
          const nx = rel ? x + a : a, ny = rel ? y + b : b;
          arcToCurves(x, y, rx, large, sweep, nx, ny, out); x = nx; y = ny; break;
        }
        case "Z": out.push("h"); x = sx; y = sy; break;
        default: i = tok.length;
      }
    }
    return out;
  }

  /** Draw one SVG into a content stream. `alphas` is shared by all pages of a document. */
  function renderPage(svg, alphas) {
    const wPx = parseFloat(svg.getAttribute("width")), hPx = parseFloat(svg.getAttribute("height"));
    const vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(parseFloat);
    const vbx = vb.length === 4 ? vb[0] : 0, vby = vb.length === 4 ? vb[1] : 0, vbw = vb.length === 4 ? vb[2] : wPx, vbh = vb.length === 4 ? vb[3] : hPx;
    const pageW = (wPx || vbw) * 0.75, pageH = (hPx || vbh) * 0.75;
    const sc = pageW / vbw;
    const ops = [];
    const gs = (a) => { const k = n3(a); if (!alphas.has(k)) alphas.set(k, "G" + alphas.size); return alphas.get(k); };
    // y is flipped once for the whole page, so text carries its own flipped matrix.
    ops.push(n3(sc) + " 0 0 " + n3(-sc) + " " + n3(-vbx * sc) + " " + n3(pageH + vby * sc) + " cm");
    const num = (e, a, d) => { const v = parseFloat(e.getAttribute(a)); return isFinite(v) ? v : d || 0; };
    const paint = (e, shape) => {
      const fillAttr = e.getAttribute("fill"), strokeAttr = e.getAttribute("stroke");
      const fill = fillAttr === null ? [0, 0, 0] : color(fillAttr), stroke = color(strokeAttr);
      if (!fill && !stroke) return;
      ops.push("q");
      const fo = e.getAttribute("fill-opacity"), so = e.getAttribute("stroke-opacity");
      const a1 = fo === null ? 1 : +fo, a2 = so === null ? 1 : +so;
      // One alpha for both fill and stroke: the maps never mix two different opacities on one shape.
      if (a1 !== 1 || a2 !== 1) ops.push("/" + gs(fill ? a1 : a2) + " gs");
      if (fill) ops.push(rgb(fill) + " rg");
      if (stroke) { ops.push(rgb(stroke) + " RG"); ops.push(n3(num(e, "stroke-width", 1)) + " w"); }
      shape.forEach((o) => ops.push(o));
      ops.push(fill && stroke ? "B" : fill ? "f" : "S");
      ops.push("Q");
    };
    const pts = (s) => (String(s).trim().split(/[\s,]+/).map(parseFloat));
    const walk = (e) => {
      if (e.nodeType !== 1) return;
      const t = e.tagName.toLowerCase();
      if (t === "g" || t === "svg") { Array.from(e.children).forEach(walk); return; }
      if (t === "rect") {
        if (e.getAttribute("fill") === "transparent") return;
        const x = num(e, "x"), y = num(e, "y"), w = num(e, "width"), h = num(e, "height");
        paint(e, [n3(x) + " " + n3(y) + " " + n3(w) + " " + n3(h) + " re"]);
      } else if (t === "circle") {
        const cx = num(e, "cx"), cy = num(e, "cy"), r = num(e, "r"), o = [n3(cx + r) + " " + n3(cy) + " m"];
        arcToCurves(cx + r, cy, r, 0, 1, cx - r, cy, o); arcToCurves(cx - r, cy, r, 0, 1, cx + r, cy, o); o.push("h");
        paint(e, o);
      } else if (t === "line") {
        const o = [n3(num(e, "x1")) + " " + n3(num(e, "y1")) + " m", n3(num(e, "x2")) + " " + n3(num(e, "y2")) + " l"];
        if (!e.getAttribute("stroke")) return;
        const clone = { getAttribute: (a) => (a === "fill" ? "none" : e.getAttribute(a)) };
        paint(clone, o);
      } else if (t === "polyline" || t === "polygon") {
        const p = pts(e.getAttribute("points")), o = [];
        for (let i = 0; i + 1 < p.length; i += 2) o.push(n3(p[i]) + " " + n3(p[i + 1]) + (i ? " l" : " m"));
        if (t === "polygon") o.push("h");
        const clone = { getAttribute: (a) => (a === "fill" && t === "polyline" && e.getAttribute("fill") === null ? "none" : e.getAttribute(a)) };
        paint(clone, o);
      } else if (t === "path") {
        paint(e, pathOps(e.getAttribute("d")));
      } else if (t === "text") {
        const s = e.textContent || "";
        const fill = color(e.getAttribute("fill") === null ? "#000" : e.getAttribute("fill"));
        if (!s || !fill) return;
        const size = num(e, "font-size", 12), bold = /bold|[6-9]00/.test(e.getAttribute("font-weight") || "");
        const tw = textWidth(s, size, bold), anchor = e.getAttribute("text-anchor") || "start";
        let x = num(e, "x") - (anchor === "middle" ? tw / 2 : anchor === "end" ? tw : 0), y = num(e, "y");
        const db = e.getAttribute("dominant-baseline");
        if (db === "middle" || db === "central") y += size * 0.35;
        const bytes = Array.from(s).map((ch) => { const c = code(ch); return c < 32 || c > 126 ? "\\" + c.toString(8).padStart(3, "0") : esc(String.fromCharCode(c)); }).join("");
        const fo = e.getAttribute("fill-opacity");
        ops.push("q");
        if (fo !== null && +fo !== 1) ops.push("/" + gs(+fo) + " gs");
        ops.push(rgb(fill) + " rg", "BT", "/" + (bold ? "F2" : "F1") + " " + n3(size) + " Tf", "1 0 0 -1 " + n3(x) + " " + n3(y) + " Tm", "(" + bytes + ") Tj", "ET", "Q");
      }
    };
    walk(svg);
    return { stream: ops.join("\n"), pageW, pageH };
  }

  /** Several SVGs become the pages of one vector PDF (each page takes its own SVG's size). */
  function toPDFPages(svgs) {
    const alphas = new Map();
    const pages = svgs.map((svg) => renderPage(svg, alphas));
    const gsRes = Array.from(alphas.entries()).map(([a, name]) => "/" + name + " << /ca " + a + " /CA " + a + " >>").join(" ");
    const res = "<< /Font << /F1 3 0 R /F2 4 0 R >> /ExtGState << " + gsRes + " >> >>";
    const kids = pages.map((_, i) => (5 + i * 2) + " 0 R").join(" ");
    const objs = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [" + kids + "] /Count " + pages.length + " >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"
    ];
    pages.forEach((pg, i) => {
      objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + n3(pg.pageW) + " " + n3(pg.pageH) + "] /Contents " + (6 + i * 2) + " 0 R /Resources " + res + " >>");
      objs.push("<< /Length " + pg.stream.length + " >>\nstream\n" + pg.stream + "\nendstream");
    });
    // The streams are pure ASCII (non-ASCII text is escaped as octal), so string length equals byte length.
    let pdf = "%PDF-1.4\n";
    const offs = [];
    objs.forEach((o, i) => { offs.push(pdf.length); pdf += (i + 1) + " 0 obj\n" + o + "\nendobj\n"; });
    const xref = pdf.length;
    pdf += "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
    pdf += "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
    const out = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) out[i] = pdf.charCodeAt(i) & 255;
    return out;
  }
  const toPDF = (svg) => toPDFPages([svg]);

  XK.pdfSvg = { toPDF, toPDFPages, textWidth, arcToCurves, pathOps };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.pdfSvg;
})(typeof globalThis !== "undefined" ? globalThis : this);
