/*
 * Xook - plasmid editor map drawing: the circular and linear SVG maps.
 *
 * mapSVG(construct, opts) returns one <svg> element. Features sit on lanes around (or along) the
 * backbone with an arrow at the 3' end, restriction cut sites are labelled, and the current selection is
 * shaded. Colours are written as attributes so the same element can be exported as a stand-alone SVG.
 * `opts.light` forces the print palette (used by exports); otherwise the page theme is used.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs, text) => {
    const n = root.document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) n.setAttribute(k, String(v));
    if (text !== undefined) n.textContent = String(text);
    return n;
  };
  const TAU = Math.PI * 2;
  const fmt = (n) => Number(n).toLocaleString("en-US");

  function palette(light) {
    if (light) return { ink: "#111827", muted: "#6b7280", line: "#9ca3af", bg: "#ffffff", accent: "#0a66ff", sel: "#0a66ff" };
    const T = (XK.ui && XK.ui.theme && XK.ui.theme()) || {};
    return { ink: T.ink || "#111827", muted: T.muted || "#6b7280", line: T.muted || "#9ca3af", bg: T.bg || "#ffffff", accent: T.accent || "#0a66ff", sel: T.accent || "#0a66ff" };
  }
  /** Greedy lane assignment so overlapping features do not draw on top of each other. */
  function lanes(c) {
    const n = c.seq.length;
    const segs = c.features.map((f, i) => ({ i, a: f.start, b: f.start <= f.end ? f.end : f.end + n }))
      .sort((x, y) => x.a - y.a || (y.b - y.a) - (x.b - x.a));
    const laneEnd = [], out = new Array(c.features.length).fill(0);
    for (const s of segs) {
      let k = laneEnd.findIndex((e) => e <= s.a);
      if (k < 0) { k = laneEnd.length; laneEnd.push(0); }
      laneEnd[k] = s.b;
      out[s.i] = k;
    }
    return { lane: out, count: Math.max(1, laneEnd.length) };
  }
  /** Push labels apart along one axis so none overlap (items: [{pos, size}] in order of pos; returns new positions). */
  function spread(items, gap, lo, hi) {
    const o = items.map((it, i) => ({ i, p: it.p })).sort((a, b) => a.p - b.p);
    for (let k = 1; k < o.length; k++) if (o[k].p < o[k - 1].p + gap) o[k].p = o[k - 1].p + gap;
    if (o.length && o[o.length - 1].p > hi) {
      o[o.length - 1].p = hi;
      for (let k = o.length - 2; k >= 0; k--) if (o[k].p > o[k + 1].p - gap) o[k].p = o[k + 1].p - gap;
    }
    if (o.length && o[0].p < lo) o[0].p = lo;
    const res = new Array(items.length);
    for (const x of o) res[x.i] = x.p;
    return res;
  }

  function circular(c, opts) {
    const P = palette(opts.light), n = c.seq.length;
    const W = 560, R = 116;
    // Height follows the busiest label column so a crowded map is not squeezed.
    const nLanes = lanes(c).count;
    const cosSide = (a) => (Math.cos(a) >= 0 ? 1 : -1);
    const perSide = { 1: 0, "-1": 0 };
    c.features.forEach((f) => { if (f.start !== f.end) perSide[cosSide(((f.start + (f.start <= f.end ? f.end : f.end + c.seq.length)) / 2 / c.seq.length) * TAU - Math.PI / 2)]++; });
    (opts.enzymes || []).forEach((e) => e.cuts.forEach((k) => { perSide[cosSide((k.top / c.seq.length) * TAU - Math.PI / 2)]++; }));
    const H = Math.max(2 * (R + 12 + 15 * nLanes + 36), Math.max(perSide[1], perSide[-1]) * 12.5 + 40), cx = W / 2, cy = H / 2;
    const svg = el("svg", { xmlns: NS, viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", class: "pe-map-svg",
      "aria-label": "Circular map of " + c.name + ", " + fmt(n) + " bp", "font-family": "Helvetica, Arial, sans-serif" });
    if (opts.light) svg.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: "#ffffff" }));
    const ang = (p) => (p / n) * TAU - Math.PI / 2;
    const pt = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    const arc = (r, a0, a1) => {
      const [x0, y0] = pt(r, a0), [x1, y1] = pt(r, a1);
      return "M" + x0.toFixed(2) + " " + y0.toFixed(2) + " A" + r + " " + r + " 0 " + (a1 - a0 > Math.PI ? 1 : 0) + " 1 " + x1.toFixed(2) + " " + y1.toFixed(2);
    };
    svg.appendChild(el("circle", { cx, cy, r: R, fill: "none", stroke: P.line, "stroke-width": 2 }));
    // Scale ticks with labels on the inside.
    const step = n <= 2500 ? 250 : n <= 6000 ? 500 : n <= 15000 ? 1000 : 2500;
    for (let p = 0; p < n; p += step) {
      const a = ang(p), [x1, y1] = pt(R - 5, a), [x2, y2] = pt(R + 1, a), [lx, ly] = pt(R - 15, a);
      svg.appendChild(el("line", { x1, y1, x2, y2, stroke: P.muted, "stroke-width": 1 }));
      if (p % (step * 2) === 0 || n < 2000) svg.appendChild(el("text", { x: lx, y: ly, "font-size": 9, fill: P.muted, "text-anchor": "middle", "dominant-baseline": "middle" }, p === 0 ? "1" : p >= 1000 ? (p / 1000) + "k" : p));
    }
    // Selection shading.
    if (opts.sel && opts.sel.start !== opts.sel.end) {
      const s = opts.sel;
      const a0 = ang(s.start), a1 = s.start <= s.end ? ang(s.end) : ang(s.end) + TAU;
      svg.appendChild(el("path", { d: arc(R + 4, a0, Math.max(a0 + 0.004, a1)), fill: "none", stroke: P.sel, "stroke-width": 7, "stroke-opacity": 0.35, class: "pe-selarc" }));
    }
    // Features on lanes outside the ring.
    const L = lanes(c);
    const outerR = R + 12 + L.count * 15;
    const items = [];
    c.features.forEach((f, i) => {
      const color = XK.plasmidEdit.colorOf(f);
      const r = R + 12 + L.lane[i] * 15;
      const a0 = ang(f.start), a1 = f.start <= f.end ? ang(f.end) : ang(f.end) + TAU;
      if (a1 - a0 < 0.012) return;
      const tip = f.strand === -1 ? a0 : a1, dir = f.strand === -1 ? -1 : 1;
      const head = Math.min(0.09, (a1 - a0) * 0.45);
      const bodyA0 = f.strand === -1 ? a0 + head : a0, bodyA1 = f.strand === -1 ? a1 : a1 - head;
      const g = el("g", { class: "pe-feat", "data-i": i, tabindex: opts.onFeature ? 0 : null, role: opts.onFeature ? "button" : null,
        "aria-label": f.label + ", " + (f.start + 1) + " to " + (f.end || n) });
      g.appendChild(el("path", { d: arc(r, bodyA0, Math.max(bodyA0 + 0.003, bodyA1)), fill: "none", stroke: color, "stroke-width": 11 }));
      if (f.strand !== 0) {
        const t1 = pt(r - 8, tip - dir * head), t2 = pt(r + 8, tip - dir * head), tp = pt(r, tip);
        g.appendChild(el("polygon", { points: [t1, t2, tp].map((q) => q[0].toFixed(1) + "," + q[1].toFixed(1)).join(" "), fill: color }));
      }
      g.appendChild(el("title", {}, f.label + " (" + (f.start + 1) + ".." + (f.end || n) + ", " + (f.strand === -1 ? "minus" : "plus") + " strand)"));
      if (opts.onFeature) {
        g.style.cursor = "pointer";
        g.addEventListener("click", (e) => opts.onFeature(i, e));
        g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); opts.onFeature(i, e); } });
      }
      svg.appendChild(g);
      const mid = (a0 + a1) / 2;
      items.push({ kind: "f", a: mid, text: f.label, click: (e) => opts.onFeature && opts.onFeature(i, e) });
    });
    // Restriction cut sites: a tick on the ring, and a label in the same outer columns as the features.
    const enz = opts.enzymes || [];
    enz.forEach((e) => e.cuts.forEach((k) => {
      const a = ang(k.top), [x1, y1] = pt(R - 1, a), [x2, y2] = pt(R - 9, a);
      svg.appendChild(el("line", { x1, y1, x2, y2, stroke: P.ink, "stroke-width": 1.3 }));
      items.push({ kind: "e", a, text: e.name + " (" + (k.top + 1) + ")", name: e.name, cut: k });
    }));
    [1, -1].forEach((side) => {
      const list = items.filter((it) => (Math.cos(it.a) >= 0 ? 1 : -1) === side).map((it) => Object.assign(it, { p: pt(outerR + 2, it.a)[1] }));
      const ys = spread(list, 12.5, 12, H - 8);
      const colX = cx + side * (outerR + 26);
      list.forEach((it, k) => {
        const [sx, sy] = pt(outerR + 2, it.a);
        const y = ys[k];
        const bendX = cx + side * (outerR + 12);
        const isE = it.kind === "e";
        const g = isE ? el("g", { class: "pe-enz", "data-enz": it.name, "data-top": it.cut.top, tabindex: opts.onEnzyme ? 0 : null, role: opts.onEnzyme ? "button" : null, "aria-label": it.name + " cuts at " + (it.cut.top + 1) }) : el("g", { class: "pe-flab" });
        g.appendChild(el("rect", { x: side > 0 ? colX : colX - 84, y: y - 6.5, width: 84, height: 13, fill: "transparent" }));
        g.appendChild(el("polyline", { points: sx.toFixed(1) + "," + sy.toFixed(1) + " " + bendX.toFixed(1) + "," + y.toFixed(1) + " " + colX.toFixed(1) + "," + y.toFixed(1), fill: "none", stroke: P.line, "stroke-width": isE ? 0.6 : 0.9, "stroke-opacity": isE ? 0.8 : 1 }));
        g.appendChild(el("text", { x: colX + side * 3, y, "font-size": isE ? 10.5 : 12, "font-weight": isE ? 400 : 700, fill: P.ink, "text-anchor": side > 0 ? "start" : "end", "dominant-baseline": "middle", class: isE ? "pe-elabel" : "pe-flabel" }, it.text));
        if (isE && opts.onEnzyme) {
          g.style.cursor = "pointer";
          g.addEventListener("click", (e) => opts.onEnzyme(it.name, it.cut, e));
          g.addEventListener("mouseenter", (e) => opts.onEnzymeHover && opts.onEnzymeHover(it.name, e));
          g.addEventListener("mouseleave", () => opts.onEnzymeHover && opts.onEnzymeHover(null));
          g.addEventListener("focus", (e) => opts.onEnzymeHover && opts.onEnzymeHover(it.name, e));
          g.addEventListener("blur", () => opts.onEnzymeHover && opts.onEnzymeHover(null));
          g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); opts.onEnzyme(it.name, it.cut, e); } });
        } else if (!isE && opts.onFeature) { g.style.cursor = "pointer"; g.addEventListener("click", it.click); }
        svg.appendChild(g);
      });
    });
    // Origin marker and the title in the middle.
    const [ox, oy] = pt(R + 3, -Math.PI / 2);
    svg.appendChild(el("polygon", { points: [ox - 4, oy - 12, ox + 4, oy - 12, ox, oy - 4].join(","), fill: P.ink }));
    svg.appendChild(el("text", { x: cx, y: cy - 8, "text-anchor": "middle", "font-size": 14, "font-weight": 700, fill: P.ink }, c.name.length > 18 ? c.name.slice(0, 17) + "\u2026" : c.name));
    svg.appendChild(el("text", { x: cx, y: cy + 12, "text-anchor": "middle", "font-size": 12, fill: P.muted }, fmt(n) + " bp"));
    return svg;
  }

  function linear(c, opts) {
    const P = palette(opts.light), n = c.seq.length;
    const W = 1000, mx = 36, track = W - 2 * mx;
    const X = (p) => mx + (p / n) * track;
    const L = lanes(c);
    const enz = opts.enzymes || [];
    const sites = [];
    enz.forEach((e) => e.cuts.forEach((k) => sites.push({ name: e.name, cut: k, x: X(k.top), count: e.cuts.length })));
    sites.sort((a, b) => a.x - b.x);
    // Enzyme label rows above the line.
    const rowEnd = [];
    sites.forEach((s) => {
      const w = (s.name.length + 7) * 6.6;
      let r = rowEnd.findIndex((e) => e < s.x - 4);
      if (r < 0) { r = rowEnd.length; rowEnd.push(0); }
      rowEnd[r] = s.x + w;
      s.row = r;
    });
    const rows = Math.max(1, rowEnd.length);
    const baseY = 30 + rows * 14 + 12;
    const H = baseY + 44 + L.count * 22 + 22;
    const svg = el("svg", { xmlns: NS, viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", class: "pe-map-svg",
      "aria-label": "Linear map of " + c.name + ", " + fmt(n) + " bp", "font-family": "Helvetica, Arial, sans-serif" });
    if (opts.light) svg.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: "#ffffff" }));
    svg.appendChild(el("text", { x: mx, y: 14, "font-size": 15, "font-weight": 700, fill: P.ink }, c.name + "  \u00b7  " + fmt(n) + " bp"));
    svg.appendChild(el("line", { x1: mx, y1: baseY, x2: mx + track, y2: baseY, stroke: P.line, "stroke-width": 3 }));
    const step = n <= 1500 ? 100 : n <= 4000 ? 250 : n <= 10000 ? 500 : n <= 30000 ? 2000 : 5000;
    for (let p = 0; p <= n; p += step) {
      svg.appendChild(el("line", { x1: X(p), y1: baseY + 2, x2: X(p), y2: baseY + 7, stroke: P.muted, "stroke-width": 1 }));
      svg.appendChild(el("text", { x: X(p), y: baseY + 20, "font-size": 11, fill: P.muted, "text-anchor": "middle" }, p === 0 ? "1" : p));
    }
    if (opts.sel && opts.sel.start !== opts.sel.end) {
      const s = opts.sel, a = Math.min(s.start, s.end), b = Math.max(s.start, s.end);
      svg.appendChild(el("rect", { x: X(a), y: baseY - 6, width: Math.max(2, X(b) - X(a)), height: 12, fill: P.sel, "fill-opacity": 0.28, class: "pe-selarc" }));
    }
    sites.forEach((s) => {
      const y = baseY - 10 - s.row * 14;
      svg.appendChild(el("line", { x1: s.x, y1: y + 2, x2: s.x, y2: baseY, stroke: P.ink, "stroke-width": 0.8 }));
      const g = el("g", { class: "pe-enz", "data-enz": s.name, "data-top": s.cut.top, tabindex: opts.onEnzyme ? 0 : null, role: opts.onEnzyme ? "button" : null, "aria-label": s.name + " cuts at " + (s.cut.top + 1) });
      g.appendChild(el("text", { x: s.x + 2, y, "font-size": 11, fill: P.ink }, s.name + " (" + (s.cut.top + 1) + ")"));
      if (opts.onEnzyme) {
        g.style.cursor = "pointer";
        g.addEventListener("click", (e) => opts.onEnzyme(s.name, s.cut, e));
        g.addEventListener("mouseenter", (e) => opts.onEnzymeHover && opts.onEnzymeHover(s.name, e));
        g.addEventListener("mouseleave", () => opts.onEnzymeHover && opts.onEnzymeHover(null));
        g.addEventListener("focus", (e) => opts.onEnzymeHover && opts.onEnzymeHover(s.name, e));
        g.addEventListener("blur", () => opts.onEnzymeHover && opts.onEnzymeHover(null));
        g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); opts.onEnzyme(s.name, s.cut, e); } });
      }
      svg.appendChild(g);
    });
    c.features.forEach((f, i) => {
      const color = XK.plasmidEdit.colorOf(f);
      const y = baseY + 32 + L.lane[i] * 22;
      const segs = f.start <= f.end ? [[f.start, f.end]] : [[f.start, n], [0, f.end]];
      const g = el("g", { class: "pe-feat", "data-i": i, tabindex: opts.onFeature ? 0 : null, role: opts.onFeature ? "button" : null, "aria-label": f.label });
      segs.forEach(([a, b], k) => {
        const x0 = X(a), x1 = Math.max(X(b), x0 + 2), hh = 13;
        const head = Math.min(9, (x1 - x0) * 0.5);
        let d;
        if (f.strand === -1) d = "M" + (x0 + head) + " " + y + " L" + x1 + " " + y + " L" + x1 + " " + (y + hh) + " L" + (x0 + head) + " " + (y + hh) + " L" + x0 + " " + (y + hh / 2) + " Z";
        else d = "M" + x0 + " " + y + " L" + (x1 - head) + " " + y + " L" + x1 + " " + (y + hh / 2) + " L" + (x1 - head) + " " + (y + hh) + " L" + x0 + " " + (y + hh) + " Z";
        g.appendChild(el("path", { d, fill: color }));
        if (k === 0 && x1 - x0 > 40) g.appendChild(el("text", { x: (x0 + x1) / 2, y: y + 11, "font-size": 11, fill: "#ffffff", "text-anchor": "middle", "font-weight": 600 }, f.label.length * 6.4 > x1 - x0 ? f.label.slice(0, Math.floor((x1 - x0) / 6.6) - 1) + "\u2026" : f.label));
        else if (k === 0) g.appendChild(el("text", { x: x1 + 3, y: y + 11, "font-size": 11, fill: P.ink }, f.label));
      });
      g.appendChild(el("title", {}, f.label + " (" + (f.start + 1) + ".." + (f.end || n) + ")"));
      if (opts.onFeature) { g.style.cursor = "pointer"; g.addEventListener("click", (e) => opts.onFeature(i, e)); g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); opts.onFeature(i, e); } }); }
      svg.appendChild(g);
    });
    return svg;
  }

  function mapSVG(c, opts) {
    const o = opts || {};
    return (c.circular && o.view !== "linear") ? circular(c, o) : linear(c, o);
  }

  XK.plasmidView = { mapSVG, lanes, spread, palette };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.plasmidView;
})(typeof globalThis !== "undefined" ? globalThis : this);
