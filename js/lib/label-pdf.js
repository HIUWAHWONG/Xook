/*
 * Xook - printable tube label sheets (true vector PDF).
 *
 * XK.labelPdf.build(tubes, opts) lays the Active Tubes out on a Letter or A4 sheet of microtube or
 * cryovial labels and returns the PDF bytes. Each label shows the tube name, its value with unit, and a
 * small line with the date and the tool it came from. It writes through XK.pdfSvg (Helvetica, no
 * embedded font), so the text stays selectable and sharp at any printer resolution.
 *
 * The drawing is built from plain objects that look like the SVG nodes the PDF writer reads, so this
 * file needs no DOM and can be tested in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const PAGES = { letter: { label: "Letter", w: 612, h: 792 }, a4: { label: "A4", w: 595.28, h: 841.89 } };
  // Label sizes in points (72 pt = 1 inch). Rows and columns follow from the page and the size.
  const SIZES = {
    cryo: { label: "Cryovial 1.28 \u00d7 0.5 in", w: 92.16, h: 36, name: 8, val: 7, meta: 5.5, gap: 5 },
    micro: { label: "Microtube 2 \u00d7 0.75 in", w: 144, h: 54, name: 12, val: 10, meta: 7, gap: 6 },
  };
  const MARGIN = 36;

  const node = (tag, attrs, text) => ({ nodeType: 1, tagName: tag, children: [], textContent: text || "",
    getAttribute: (k) => (k in attrs ? String(attrs[k]) : null) });
  const norm = (s) => String(s == null ? "" : s).replace(/\u03bc/g, "\u00b5");

  /** Rows and columns that fit, with the left/top offsets that centre the grid on the page. */
  function layout(pageKey, sizeKey) {
    const pg = PAGES[pageKey] || PAGES.letter, sz = SIZES[sizeKey] || SIZES.micro;
    const cols = Math.max(1, Math.floor((pg.w - 2 * MARGIN + sz.gap) / (sz.w + sz.gap)));
    const rows = Math.max(1, Math.floor((pg.h - 2 * MARGIN + sz.gap) / (sz.h + sz.gap)));
    const x0 = (pg.w - (cols * sz.w + (cols - 1) * sz.gap)) / 2;
    const y0 = (pg.h - (rows * sz.h + (rows - 1) * sz.gap)) / 2;
    return { page: pg, size: sz, cols, rows, perPage: cols * rows, x0, y0 };
  }

  /** Cut a string to a width with an ellipsis, measured with the same metrics the PDF uses. */
  function fit(text, size, bold, maxW) {
    const tw = XK.pdfSvg.textWidth;
    let s = norm(text);
    if (tw(s, size, bold) <= maxW) return s;
    while (s.length > 1 && tw(s + "\u2026", size, bold) > maxW) s = s.slice(0, -1);
    return s + "\u2026";
  }

  function dateOf(ms) {
    const d = new Date(ms || Date.now());
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  /** The three lines of one label. toolTitle(id) names the source tool; it may return "". */
  function lines(tube, toolTitle) {
    const val = (tube.value === "" ? "" : norm(tube.value)) + (tube.unit ? " " + norm(tube.unit) : "");
    const src = toolTitle ? toolTitle(tube.toolId) : "";
    return { name: norm(tube.name), value: val, meta: dateOf(tube.updatedAt) + (src ? " \u00b7 " + src : "") };
  }

  /** One node tree per page. opts: {page, size, guides, toolTitle}. */
  function pages(tubes, opts) {
    opts = opts || {};
    const L = layout(opts.page, opts.size), sz = L.size;
    const out = [];
    const list = tubes && tubes.length ? tubes : [];
    const nPages = Math.max(1, Math.ceil(list.length / L.perPage));
    for (let p = 0; p < nPages; p++) {
      const kids = [];
      list.slice(p * L.perPage, (p + 1) * L.perPage).forEach((t, i) => {
        const x = L.x0 + (i % L.cols) * (sz.w + sz.gap), y = L.y0 + Math.floor(i / L.cols) * (sz.h + sz.gap);
        const pad = 4, inner = sz.w - 2 * pad, ln = lines(t, opts.toolTitle);
        if (opts.guides !== false) kids.push(node("rect", { x, y, width: sz.w, height: sz.h, fill: "none", stroke: "#b8c0cc", "stroke-width": 0.5 }));
        kids.push(node("text", { x: x + pad, y: y + pad + sz.name * 0.85, "font-size": sz.name, "font-weight": "bold", fill: "#000000" }, fit(ln.name, sz.name, true, inner)));
        kids.push(node("text", { x: x + pad, y: y + pad + sz.name + sz.val * 1.15, "font-size": sz.val, fill: "#000000" }, fit(ln.value, sz.val, false, inner)));
        kids.push(node("text", { x: x + pad, y: y + sz.h - pad, "font-size": sz.meta, fill: "#444444" }, fit(ln.meta, sz.meta, false, inner)));
      });
      // The writer maps 1 px to 0.75 pt, so the page is declared in px and the drawing in pt.
      const svg = node("svg", { width: L.page.w / 0.75, height: L.page.h / 0.75, viewBox: "0 0 " + L.page.w + " " + L.page.h });
      svg.children = kids;
      out.push(svg);
    }
    return out;
  }

  function build(tubes, opts) { return XK.pdfSvg.toPDFPages(pages(tubes, opts)); }

  XK.labelPdf = { PAGES, SIZES, layout, lines, pages, build, fit, dateOf };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.labelPdf;
})(typeof globalThis !== "undefined" ? globalThis : this);
