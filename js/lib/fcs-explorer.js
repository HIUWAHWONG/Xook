/* Xook single-cell Cluster Explorer: marker enrichment scores, hierarchical row order, cluster merging and the four
 * synchronised panels (embedding, cluster x marker heatmap, parallel-coordinate profile, abundance by sample or group).
 *
 * Marker enrichment modeling follows the published definition (Diggins et al., Nature Methods 2017,
 * doi:10.1038/nmeth.4149): for each marker, MEM = |median_pop - median_ref| + IQR_ref / IQR_pop - 1, negated when the
 * population median is below the reference median. The reference is all other clusters (default) or all events. Xook
 * floors each IQR at 0.1 asinh units and rescales all scores of one table so the largest magnitude is 10; the rescaling
 * is Xook's own, so labels are comparable inside one table, not across tables. Research Use Only. */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};
  const NS = "http://www.w3.org/2000/svg";

  // ---------------------------------------------------------------- pure functions
  function quantile(sorted, q) {
    const n = sorted.length; if (!n) return NaN;
    const x = (n - 1) * q, lo = Math.floor(x), hi = Math.ceil(x);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (x - lo);
  }
  function column(mat, j, rows) {
    const out = new Float64Array(rows ? rows.length : mat.n);
    if (rows) for (let i = 0; i < rows.length; i++) out[i] = mat.m[rows[i] * mat.d + j]; else for (let i = 0; i < mat.n; i++) out[i] = mat.m[i * mat.d + j];
    return out.sort();
  }
  /** Median and quartiles of every marker in every cluster: {med, q1, q3, n}, each [cluster][marker]. */
  function profiles(mat, cluster, k) {
    const rows = Array.from({ length: k }, () => []);
    for (let i = 0; i < mat.n; i++) rows[cluster[i]].push(i);
    const med = [], q1 = [], q3 = [];
    rows.forEach((r) => {
      const a = [], b = [], c = [];
      for (let j = 0; j < mat.d; j++) { const v = column(mat, j, r); a.push(quantile(v, 0.5)); b.push(quantile(v, 0.25)); c.push(quantile(v, 0.75)); }
      med.push(a); q1.push(b); q3.push(c);
    });
    return { med, q1, q3, n: rows.map((r) => r.length) };
  }
  /**
   * Marker enrichment scores. opts: {ref: "others" | "all", iqrFloor (0.1)}. Returns {raw, score, scale, ref} where
   * score = raw * scale, scale = 10 / max |raw| (1 when every raw score is 0). Both are [cluster][marker].
   */
  function memScores(mat, cluster, k, opts) {
    const o = opts || {}, floor = o.iqrFloor > 0 ? o.iqrFloor : 0.1, ref = o.ref === "all" ? "all" : "others";
    const rows = Array.from({ length: k }, () => []);
    for (let i = 0; i < mat.n; i++) rows[cluster[i]].push(i);
    const raw = rows.map(() => new Array(mat.d).fill(0));
    for (let j = 0; j < mat.d; j++) {
      const all = column(mat, j), allMed = quantile(all, 0.5), allIqr = Math.max(floor, quantile(all, 0.75) - quantile(all, 0.25));
      for (let c = 0; c < k; c++) {
        if (!rows[c].length) continue;
        const pop = column(mat, j, rows[c]), mp = quantile(pop, 0.5), ip = Math.max(floor, quantile(pop, 0.75) - quantile(pop, 0.25));
        let mr = allMed, ir = allIqr;
        if (ref === "others") {
          const inC = new Set(rows[c]), other = [];
          for (let i = 0; i < mat.n; i++) if (!inC.has(i)) other.push(i);
          if (other.length) { const v = column(mat, j, other); mr = quantile(v, 0.5); ir = Math.max(floor, quantile(v, 0.75) - quantile(v, 0.25)); }
        }
        const d = mp - mr, mag = Math.abs(d) + ir / ip - 1;
        raw[c][j] = d < 0 ? -mag : mag;
      }
    }
    let mx = 0; raw.forEach((r) => r.forEach((v) => { if (Math.abs(v) > mx) mx = Math.abs(v); }));
    const scale = mx > 0 ? 10 / mx : 1;
    return { raw, score: raw.map((r) => r.map((v) => v * scale)), scale, ref };
  }
  /** Label such as "CD8+7 CD45RA+5 CCR7-4": markers whose rounded score magnitude is at least `min`, strongest first, at most `top`. */
  function memLabel(scoreRow, names, opts) {
    const o = opts || {}, min = o.min == null ? 2 : o.min, top = o.top || 6;
    return scoreRow.map((v, j) => ({ v: Math.round(v), name: names[j] })).filter((x) => Math.abs(x.v) >= min)
      .sort((a, b) => Math.abs(b.v) - Math.abs(a.v) || a.name.localeCompare(b.name)).slice(0, top)
      .map((x) => x.name + (x.v > 0 ? "+" : "-") + Math.abs(x.v)).join(" ");
  }
  /** Row order of an average-linkage (UPGMA) tree on Euclidean distances between rows; deterministic. */
  function hierOrder(rows) {
    const n = rows.length; if (n < 3) return rows.map((_, i) => i);
    const dist = (a, b) => { let s = 0; for (let j = 0; j < a.length; j++) { const t = (isFinite(a[j]) ? a[j] : 0) - (isFinite(b[j]) ? b[j] : 0); s += t * t; } return Math.sqrt(s); };
    let nodes = rows.map((r, i) => ({ id: i, size: 1, leaves: [i] }));
    const D = new Map(), key = (a, b) => (a < b ? a + "," + b : b + "," + a);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) D.set(key(i, j), dist(rows[i], rows[j]));
    let next = n;
    while (nodes.length > 1) {
      let best = Infinity, bi = 0, bj = 1;
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) { const v = D.get(key(nodes[i].id, nodes[j].id)); if (v < best) { best = v; bi = i; bj = j; } }
      const a = nodes[bi], b = nodes[bj], m = { id: next++, size: a.size + b.size, leaves: a.leaves.concat(b.leaves) };
      nodes.forEach((x, i) => { if (i !== bi && i !== bj) D.set(key(m.id, x.id), (D.get(key(a.id, x.id)) * a.size + D.get(key(b.id, x.id)) * b.size) / m.size); });
      nodes = nodes.filter((_, i) => i !== bi && i !== bj); nodes.push(m);
    }
    return nodes[0].leaves;
  }
  /** Colour position (0..1) of every heatmap cell. "consensus": one shared asinh range for all markers; "param": each marker min-max. */
  function heatScale(medians, mode) {
    const k = medians.length, d = k ? medians[0].length : 0, out = medians.map((r) => r.slice());
    if (mode === "consensus") {
      const v = []; medians.forEach((r) => r.forEach((x) => { if (isFinite(x)) v.push(x); })); v.sort((a, b) => a - b);
      const lo = quantile(v, 0), hi = quantile(v, 1);
      return out.map((r) => r.map((x) => (hi > lo && isFinite(x) ? (x - lo) / (hi - lo) : 0)));
    }
    for (let j = 0; j < d; j++) {
      let lo = Infinity, hi = -Infinity;
      medians.forEach((r) => { if (isFinite(r[j])) { lo = Math.min(lo, r[j]); hi = Math.max(hi, r[j]); } });
      out.forEach((r, i) => { r[j] = hi > lo && isFinite(medians[i][j]) ? (medians[i][j] - lo) / (hi - lo) : 0; });
    }
    return out;
  }
  /** Boolean OR of clusters: relabel so `ids` become one cluster at the smallest selected index. Returns {cluster, k, map (old -> new)}. */
  function remapMerge(cluster, k, ids) {
    const set = new Set(ids), first = Math.min.apply(null, ids), map = new Array(k);
    let nk = 0;
    for (let c = 0; c < k; c++) { if (set.has(c) && c !== first) continue; map[c] = nk++; }
    ids.forEach((c) => { map[c] = map[first]; });
    const out = new Int32Array(cluster.length);
    for (let i = 0; i < cluster.length; i++) out[i] = map[cluster[i]];
    return { cluster: out, k: nk, map };
  }
  /**
   * Merge clusters of a clustering result in place (Boolean OR): labels, per-cluster summary, phenotype labels and custom
   * names follow; the trajectory, differential-abundance table and projection are dropped because they referred to the old labels.
   */
  function applyMerge(r, ids, CL) {
    const u = Array.from(new Set(ids)).filter((c) => c >= 0 && c < r.kUsed).sort((a, b) => a - b);
    if (u.length < 2) throw new Error("Select at least two clusters to merge.");
    const m = remapMerge(r.cluster, r.kUsed, u), names = new Array(m.k).fill("");
    for (let c = 0; c < r.kUsed; c++) if (!u.includes(c) || c === u[0]) names[m.map[c]] = r.cnames && r.cnames[c] ? r.cnames[c] : "";
    if (u.some((c) => r.cnames && r.cnames[c])) names[m.map[u[0]]] = u.map((c) => (r.cnames && r.cnames[c]) || "C" + (c + 1)).join(" + ");
    r.cluster = m.cluster; r.kUsed = m.k; r.cnames = names;
    r.summary = CL.summarize(r.mat, r.cluster, r.kUsed, r.sampleOf, r.info.tubes.length);
    r.pheno = CL.phenotypeLabels(r.summary.medians, r.thr, r.info.short);
    r.traj = null; r.da = null; r.proj = null; r.mem = null;
    return m;
  }
  const clusterName = (r, i) => (r.cnames && r.cnames[i] ? r.cnames[i] : "C" + (i + 1));
  /** Clusters whose events fall inside a lasso polygon: at least `frac` (0.5) of a cluster's embedded events. */
  function lassoClusters(embedding, cluster, k, poly, frac) {
    const inside = new Array(k).fill(0), total = new Array(k).fill(0), f = frac > 0 ? frac : 0.5;
    const hit = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
    for (let i = 0; i < cluster.length; i++) { total[cluster[i]]++; if (hit(embedding[2 * i], embedding[2 * i + 1])) inside[cluster[i]]++; }
    const out = []; for (let c = 0; c < k; c++) if (total[c] && inside[c] / total[c] >= f) out.push(c);
    return out;
  }
  function scoreCSV(r, mem, names) {
    const q = (v) => { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = [["cluster", "name", "events", "mem_label"].concat(names.map((n) => "mem_" + n)).map(q).join(",")];
    mem.score.forEach((row, c) => lines.push([ "C" + (c + 1), clusterName(r, c), r.summary.counts[c], memLabel(row, names) ].concat(row.map((v) => v.toFixed(2))).map(q).join(",")));
    return lines.join("\n");
  }

  // ---------------------------------------------------------------- panels
  const sv = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); Object.keys(attrs || {}).forEach((k) => { if (attrs[k] != null) e.setAttribute(k, attrs[k]); }); if (text != null) e.textContent = text; return e; };
  const PW = 520, PH = 360;
  const frame = (title) => { const s = sv("svg", { xmlns: NS, viewBox: "0 0 " + PW + " " + PH, width: PW, height: PH, role: "img", "aria-label": title, "font-family": "Arial, Helvetica, sans-serif", class: "fcs-ex-svg" }); s.appendChild(sv("rect", { width: PW, height: PH, fill: "#fff" })); s.appendChild(sv("text", { x: 10, y: 16, "font-size": 12, "font-weight": 700, fill: "#111" }, title)); return s; };

  /**
   * Mount the explorer. ctx: {res() -> clustering result, sel: Set, palette(i), help: {h, sel, field, exportBar, button},
   * onSelect(), onChange(), tubes: () => [{name, group}]}. Returns {node, refresh()}.
   */
  function mount(host, ctx) {
    const H = ctx.help, CL = XK.fcsCluster, st = ctx.state;
    const node = H.h("div", { class: "card fcs-explorer-card" });
    host.appendChild(node);
    let svgs = [], lassoPoly = null;

    function render() {
      node.textContent = "";
      const r = ctx.res(); if (!r) return;
      st.mem = st.mem || { ref: "others", min: 2, scale: "consensus", by: "sample" };
      const m = st.mem, prof = profiles(r.mat, r.cluster, r.kUsed), mem = memScores(r.mat, r.cluster, r.kUsed, { ref: m.ref });
      r.mem = mem;
      const names = r.info.short, d = names.length, sel = ctx.sel, any = sel.size > 0;
      const labels = mem.score.map((row) => memLabel(row, names, { min: m.min }));
      const toggle = (c, add) => { if (add) { if (sel.has(c)) sel.delete(c); else sel.add(c); } else if (sel.size === 1 && sel.has(c)) sel.clear(); else { sel.clear(); sel.add(c); } ctx.onSelect(); };

      // ---- controls
      const refSel = H.sel(m.ref, [{ value: "others", label: "All other clusters" }, { value: "all", label: "All events" }], () => { m.ref = refSel.value; render(); });
      const minSel = H.sel(String(m.min), ["1", "2", "3", "4", "5"].map((v) => ({ value: v, label: "|score| \u2265 " + v })), () => { m.min = Number(minSel.value); render(); });
      const scaleSel = H.sel(m.scale, [{ value: "consensus", label: "Consensus scale (one range)" }, { value: "param", label: "Per-parameter scale" }], () => { m.scale = scaleSel.value; render(); });
      const bySel = H.sel(m.by, [{ value: "sample", label: "By sample" }, { value: "group", label: "By condition group" }], () => { m.by = bySel.value; render(); });
      const nm = H.h("input", { type: "text", maxlength: "40", placeholder: sel.size === 1 ? clusterName(r, Array.from(sel)[0]) : "Select one cluster", "aria-label": "Custom name of the selected cluster" });
      nm.setAttribute("data-no-remember", "1"); nm.disabled = sel.size !== 1;
      const apply = (fn) => { try { fn(); } catch (e) { ctx.onError(e.message); } };
      const merge = H.button("Merge selected (OR)", () => apply(() => { applyMerge(r, Array.from(sel), CL); sel.clear(); ctx.onChange(); }), "", "Combine the selected clusters into one cluster");
      merge.disabled = sel.size < 2;
      const rename = H.button("Rename", () => apply(() => { const c = Array.from(sel)[0]; r.cnames = r.cnames || new Array(r.kUsed).fill(""); r.cnames[c] = nm.value.trim().slice(0, 40); ctx.onChange(); }), "", "Give the selected cluster your own name");
      rename.disabled = sel.size !== 1;
      const clear = H.button("Clear selection", () => { sel.clear(); ctx.onSelect(); }, "", "Show every cluster at full strength");
      clear.disabled = !any;
      node.append(H.h("h3", null, "Cluster Explorer"),
        H.h("p", { class: "fig-hint" }, "Four linked views of one clustering. Click a cluster in the embedding or a heatmap row (Shift or Ctrl adds), or drag a loop in the embedding to select clusters. Selected clusters stay at full strength in every view."),
        H.h("div", { class: "fcs-opts2" }, H.field("Enrichment reference", refSel), H.field("Label markers shown", minSel), H.field("Heatmap colour scale", scaleSel), H.field("Abundance", bySel)),
        H.h("div", { class: "fcs-ex-ops" }, H.h("span", { class: "fig-hint", "aria-live": "polite" }, any ? sel.size + " selected: " + Array.from(sel).sort((a, b) => a - b).map((c) => clusterName(r, c)).join(", ") : "No cluster selected"), merge, H.h("span", { class: "fcs-ex-name" }, nm, rename), clear));

      // ---- A: embedding
      const A = frame("A  Embedding (" + r.info.n.toLocaleString("en-US") + " events)");
      const e = r.embedding; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < r.info.n; i++) { x0 = Math.min(x0, e[2 * i]); x1 = Math.max(x1, e[2 * i]); y0 = Math.min(y0, e[2 * i + 1]); y1 = Math.max(y1, e[2 * i + 1]); }
      const L = 12, T = 28, W = PW - 24, Hh = PH - 44, X = (v) => L + ((v - x0) / (x1 - x0 || 1)) * W, Y = (v) => T + Hh - ((v - y0) / (y1 - y0 || 1)) * Hh;
      A.appendChild(sv("rect", { x: L, y: T, width: W, height: Hh, fill: "#fff", stroke: "#1a1a1a", "stroke-width": 1 }));
      const paths = Array.from({ length: r.kUsed }, () => []);
      for (let i = 0; i < r.info.n; i++) paths[r.cluster[i]].push("M" + X(e[2 * i]).toFixed(1) + " " + Y(e[2 * i + 1]).toFixed(1) + "h0");
      const dots = sv("g", { "stroke-linecap": "round", "stroke-width": 1.6, fill: "none" });
      paths.forEach((p, c) => { if (p.length) dots.appendChild(sv("path", { d: p.join(""), stroke: ctx.palette(c), "stroke-opacity": !any || sel.has(c) ? 1 : 0.12 })); });
      A.appendChild(dots);
      for (let c = 0; c < r.kUsed; c++) {
        const xs = [], ys = []; for (let i = 0; i < r.info.n; i++) if (r.cluster[i] === c) { xs.push(e[2 * i]); ys.push(e[2 * i + 1]); }
        if (xs.length < 5) continue; xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
        A.appendChild(sv("text", { x: X(xs[xs.length >> 1]), y: Y(ys[ys.length >> 1]) + 4, "text-anchor": "middle", "font-size": 11, "font-weight": 700, fill: "#111", stroke: "#fff", "stroke-width": 3, "paint-order": "stroke", "fill-opacity": !any || sel.has(c) ? 1 : 0.35 }, "C" + (c + 1)));
      }
      const loop = sv("polygon", { points: "", fill: "rgba(37,99,235,0.08)", stroke: "#2563EB", "stroke-width": 1.2, "stroke-dasharray": "4 3", "pointer-events": "none" }); A.appendChild(loop);
      // Pointer handling: a short press picks the nearest event's cluster; a drag draws a loop.
      A.style.touchAction = "none"; A.style.cursor = "crosshair";
      const toSvg = (ev) => { const b = A.getBoundingClientRect(); return [((ev.clientX - b.left) / b.width) * PW, ((ev.clientY - b.top) / b.height) * PH]; };
      const toData = (p) => [x0 + ((p[0] - L) / W) * (x1 - x0), y0 + ((T + Hh - p[1]) / Hh) * (y1 - y0)];
      let down = null;
      A.addEventListener("pointerdown", (ev) => { down = { p: toSvg(ev), pts: [toSvg(ev)], add: ev.shiftKey || ev.ctrlKey || ev.metaKey }; try { A.setPointerCapture(ev.pointerId); } catch (x) { /* not supported */ } });
      A.addEventListener("pointermove", (ev) => { if (!down) return; down.pts.push(toSvg(ev)); loop.setAttribute("points", down.pts.map((p) => p.join(",")).join(" ")); });
      A.addEventListener("pointerup", () => {
        if (!down) return; const d0 = down; down = null; loop.setAttribute("points", "");
        const far = d0.pts.some((p) => Math.hypot(p[0] - d0.p[0], p[1] - d0.p[1]) > 6);
        if (!far) { // nearest embedded event
          const q = toData(d0.p); let best = Infinity, bc = -1;
          for (let i = 0; i < r.info.n; i++) { const dx = e[2 * i] - q[0], dy = e[2 * i + 1] - q[1], v = dx * dx + dy * dy; if (v < best) { best = v; bc = r.cluster[i]; } }
          if (bc >= 0) toggle(bc, d0.add); return;
        }
        const hit = lassoClusters(e, r.cluster, r.kUsed, d0.pts.map(toData), 0.5);
        if (!d0.add) sel.clear(); hit.forEach((c) => sel.add(c)); ctx.onSelect();
      });

      // ---- B: heatmap with hierarchical row order
      const B = frame("B  Cluster \u00d7 marker median (" + (m.scale === "consensus" ? "consensus" : "per-parameter") + " scale)");
      const zs = CL.zscoreMatrix(r.summary.medians, "col").z, order = hierOrder(zs), pos = heatScale(r.summary.medians, m.scale);
      const left = 168, top = 66, cw = Math.min(30, (PW - left - 12) / d), chh = Math.min(20, (PH - top - 10) / r.kUsed);
      names.forEach((n, j) => B.appendChild(sv("text", { x: left + j * cw + cw / 2, y: top - 6, "font-size": 9.5, fill: "#222", transform: "rotate(-50 " + (left + j * cw + cw / 2) + " " + (top - 6) + ")" }, n.length > 10 ? n.slice(0, 9) + "\u2026" : n)));
      order.forEach((c, row) => {
        const on = !any || sel.has(c), g = sv("g", { style: "cursor:pointer", opacity: on ? 1 : 0.3 });
        g.appendChild(sv("rect", { x: 4, y: top + row * chh, width: PW - 8, height: chh, fill: sel.has(c) ? "#EFF6FF" : "transparent", stroke: sel.has(c) ? "#2563EB" : "none" }));
        g.appendChild(sv("rect", { x: 8, y: top + row * chh + 4, width: 9, height: chh - 8, fill: ctx.palette(c) }));
        const lab = clusterName(r, c) + (labels[c] ? "  " + labels[c] : ""), t = sv("text", { x: 22, y: top + row * chh + chh / 2 + 3.5, "font-size": 10, fill: "#222" }, lab.length > 26 ? lab.slice(0, 25) + "\u2026" : lab);
        t.appendChild(sv("title", {}, clusterName(r, c) + " | MEM: " + (labels[c] || "no marker above the threshold"))); g.appendChild(t);
        for (let j = 0; j < d; j++) g.appendChild(sv("rect", { x: left + j * cw, y: top + row * chh, width: cw - 1, height: chh - 1, fill: CL.viridisColour(pos[c][j]) }));
        g.addEventListener("click", (ev) => toggle(c, ev.shiftKey || ev.ctrlKey || ev.metaKey));
        B.appendChild(g);
      });

      // ---- C: parallel coordinates, median line with IQR ribbon
      const C = frame("C  Marker profile (median and IQR, asinh)");
      const pl = 38, pt = 30, pw = PW - pl - 12, ph = PH - pt - 70;
      let lo = Infinity, hi = -Infinity; prof.q1.forEach((row) => row.forEach((v) => { if (isFinite(v)) lo = Math.min(lo, v); })); prof.q3.forEach((row) => row.forEach((v) => { if (isFinite(v)) hi = Math.max(hi, v); }));
      if (!(hi > lo)) { lo = 0; hi = 1; }
      const px = (j) => pl + (d > 1 ? (j / (d - 1)) * pw : pw / 2), py = (v) => pt + ph - ((v - lo) / (hi - lo)) * ph;
      C.appendChild(sv("rect", { x: pl, y: pt, width: pw, height: ph, fill: "#fff", stroke: "#1a1a1a", "stroke-width": 1 }));
      for (let t = 0; t <= 4; t++) { const v = lo + ((hi - lo) * t) / 4; C.appendChild(sv("line", { x1: pl - 4, x2: pl, y1: py(v), y2: py(v), stroke: "#1a1a1a" })); C.appendChild(sv("text", { x: pl - 6, y: py(v) + 3.5, "text-anchor": "end", "font-size": 9.5, fill: "#333" }, v.toFixed(1))); }
      names.forEach((n, j) => C.appendChild(sv("text", { x: px(j), y: pt + ph + 12, "font-size": 9.5, fill: "#222", "text-anchor": "end", transform: "rotate(-40 " + px(j) + " " + (pt + ph + 12) + ")" }, n.length > 10 ? n.slice(0, 9) + "\u2026" : n)));
      const shown = any ? Array.from(sel).sort((a, b) => a - b) : Array.from({ length: r.kUsed }, (_, c) => c);
      shown.forEach((c) => {
        const up = [], dn = [], mid = [];
        for (let j = 0; j < d; j++) { up.push(px(j).toFixed(1) + "," + py(prof.q3[c][j]).toFixed(1)); dn.push(px(j).toFixed(1) + "," + py(prof.q1[c][j]).toFixed(1)); mid.push(px(j).toFixed(1) + "," + py(prof.med[c][j]).toFixed(1)); }
        if (any) C.appendChild(sv("polygon", { points: up.concat(dn.reverse()).join(" "), fill: ctx.palette(c), "fill-opacity": 0.16, stroke: "none" }));
        C.appendChild(sv("polyline", { points: mid.join(" "), fill: "none", stroke: ctx.palette(c), "stroke-width": any ? 2 : 1.2, "stroke-opacity": any ? 1 : 0.7, "stroke-linejoin": "round" }));
      });
      if (!any) C.appendChild(sv("text", { x: pl + pw, y: 16, "text-anchor": "end", "font-size": 10, fill: "#555" }, "Select clusters to see the IQR ribbons"));

      // ---- D: abundance (percent of each sample's events) by sample or condition group
      const D = frame("D  Relative abundance (% of sample events)");
      const tubes = ctx.tubes(), nS = r.info.tubes.length, groupOf = r.info.tubes.map((n, i) => (tubes[i] && tubes[i].group) || ctx.groupName(n));
      const series = m.by === "group" ? Array.from(new Set(groupOf)).map((g) => ({ name: g, idx: groupOf.map((x, i) => (x === g ? i : -1)).filter((i) => i >= 0) })) : r.info.tubes.map((n, i) => ({ name: n, idx: [i] }));
      const val = (s, c) => series[s].idx.reduce((a, i) => a + r.summary.freq[i][c], 0) / series[s].idx.length;
      const cl = shown.slice(0, 12), dl = 40, dt = 30, dw = PW - dl - 12, dh = PH - dt - 56;
      let ymax = 0; cl.forEach((c) => series.forEach((_, s) => { ymax = Math.max(ymax, val(s, c)); })); ymax = ymax > 0 ? Math.ceil(ymax / 5) * 5 : 5;
      D.appendChild(sv("rect", { x: dl, y: dt, width: dw, height: dh, fill: "#fff", stroke: "#1a1a1a", "stroke-width": 1 }));
      for (let t = 0; t <= 4; t++) { const v = (ymax * t) / 4, y = dt + dh - (dh * t) / 4; D.appendChild(sv("line", { x1: dl - 4, x2: dl, y1: y, y2: y, stroke: "#1a1a1a" })); D.appendChild(sv("text", { x: dl - 6, y: y + 3.5, "text-anchor": "end", "font-size": 9.5, fill: "#333" }, v.toFixed(v % 1 ? 1 : 0))); }
      const gw = dw / Math.max(1, cl.length), bw = Math.max(2, (gw - 6) / Math.max(1, series.length)), shade = (s) => "hsl(215," + (series.length > 1 ? 70 - (s / (series.length - 1)) * 45 : 70) + "%," + (30 + (series.length > 1 ? (s / (series.length - 1)) * 40 : 0)) + "%)";
      cl.forEach((c, gi) => {
        series.forEach((_, s) => { const v = val(s, c), hgt = (v / ymax) * dh; const rect = sv("rect", { x: dl + gi * gw + 3 + s * bw, y: dt + dh - hgt, width: Math.max(1, bw - 1), height: hgt, fill: shade(s) }); rect.appendChild(sv("title", {}, clusterName(r, c) + " / " + series[s].name + ": " + v.toFixed(2) + "%")); D.appendChild(rect); });
        D.appendChild(sv("text", { x: dl + gi * gw + gw / 2, y: dt + dh + 12, "text-anchor": "middle", "font-size": 9.5, fill: "#222" }, "C" + (c + 1)));
      });
      series.slice(0, 8).forEach((s, i) => { D.appendChild(sv("rect", { x: dl + i * 62, y: PH - 22, width: 8, height: 8, fill: shade(i) })); D.appendChild(sv("text", { x: dl + i * 62 + 11, y: PH - 14, "font-size": 9.5, fill: "#222" }, s.name.length > 8 ? s.name.slice(0, 7) + "\u2026" : s.name)); });
      if (any && sel.size > 12) D.appendChild(sv("text", { x: PW - 12, y: 16, "text-anchor": "end", "font-size": 10, fill: "#555" }, "first 12 of " + sel.size + " selected"));

      svgs = [A, B, C, D];
      node.append(H.h("div", { class: "fcs-ex-grid" }, svgs.map((s) => H.h("div", { class: "fcs-ex-panel" }, s))));
      const table = H.h("table", { class: "fcs-matrix" }, H.h("thead", null, H.h("tr", null, ["Cluster", "Name", "Events", "MEM label"].map((t) => H.h("th", null, t)))),
        H.h("tbody", null, order.map((c) => H.h("tr", { class: sel.has(c) ? "is-selected" : null }, H.h("td", null, "C" + (c + 1)), H.h("td", null, clusterName(r, c)), H.h("td", { style: "text-align:right" }, r.summary.counts[c].toLocaleString("en-US")), H.h("td", { style: "white-space:nowrap;font-variant-numeric:tabular-nums" }, labels[c] || "\u2013")))));
      node.append(H.h("div", { class: "table-wrap" }, table));
      node.append(H.exportBar(() => composite(), "fcs-cluster-explorer", [H.button("MEM scores (CSV)", () => XK.data.download("fcs-mem-scores.csv", scoreCSV(r, mem, names), "text/csv;charset=utf-8"))]));
      node.append(H.h("p", { class: "fig-hint" }, "Scope: MEM = |median(cluster) \u2212 median(reference)| + IQR(reference) / IQR(cluster) \u2212 1, negated when the cluster median is lower (Diggins et al., Nature Methods 2017, doi:10.1038/nmeth.4149), on the asinh values of the clustered subsample, with each IQR floored at 0.1 and all scores rescaled so the largest magnitude in this table is 10. Labels compare clusters within this table only. Heatmap rows are ordered by average-linkage clustering of the per-marker Z scores. The embedding shows neighbourhood structure, not distances."));
    }
    /** All four panels as one SVG (nested panels at full size) for the export bar. */
    function composite() {
      const s = sv("svg", { xmlns: NS, viewBox: "0 0 " + PW * 2 + " " + PH * 2, width: PW * 2, height: PH * 2, "font-family": "Arial, Helvetica, sans-serif" });
      svgs.forEach((p, i) => { const c = p.cloneNode(true); c.setAttribute("x", (i % 2) * PW); c.setAttribute("y", Math.floor(i / 2) * PH); s.appendChild(c); });
      return s;
    }
    return { node, refresh: render, composite };
  }

  XK.fcsExplorer = { quantile, profiles, memScores, memLabel, hierOrder, heatScale, remapMerge, applyMerge, clusterName, lassoClusters, scoreCSV, mount };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.fcsExplorer;
})(typeof window !== "undefined" ? window : globalThis);
