/* Xook condition comparison for single-cell flow cytometry: differential abundance and differential state across
 * biological replicates (one value per sample, never per event), local neighbourhood abundance shifts, a volcano plot
 * and split violin / box plots. Tests are Welch's t or Mann-Whitney U (XK.biostats) with Benjamini-Hochberg correction.
 * The neighbourhood overlay is a screening view: neighbourhoods overlap, so its BH correction is approximate and is not
 * a spatial FDR. Research Use Only. */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};
  const NS = "http://www.w3.org/2000/svg", LN2 = Math.LN2, PSEUDO = 0.01;

  // ---------------------------------------------------------------- pure functions
  function bh(ps) {
    const idx = ps.map((p, i) => [p, i]).filter((x) => isFinite(x[0])).sort((a, b) => a[0] - b[0]), m = idx.length, out = new Array(ps.length).fill(NaN);
    let prev = 1;
    for (let r = m - 1; r >= 0; r--) { const v = Math.min(prev, (idx[r][0] * m) / (r + 1)); prev = v; out[idx[r][1]] = v; }
    return out;
  }
  const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
  function median(v) { const s = v.filter(isFinite).sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; }
  function quantile(sorted, q) { const n = sorted.length; if (!n) return NaN; const x = (n - 1) * q, lo = Math.floor(x), hi = Math.ceil(x); return sorted[lo] + (sorted[hi] - sorted[lo]) * (x - lo); }
  function boxStats(values) {
    const s = Array.from(values).filter(isFinite).sort((a, b) => a - b);
    return { n: s.length, q1: quantile(s, 0.25), med: quantile(s, 0.5), q3: quantile(s, 0.75), lo: quantile(s, 0.05), hi: quantile(s, 0.95) };
  }
  /** Two-sample test on per-sample values. test: "welch" | "mw". Needs at least two values in each group, otherwise p is NaN. */
  function twoSample(a, b, test, bio) {
    const x = a.filter(isFinite), y = b.filter(isFinite);
    if (x.length < 2 || y.length < 2 || !bio) return NaN;
    try { const r = test === "mw" ? bio.mannWhitney(x, y) : bio.ttest(x, y, "welch"); return r && isFinite(r.p) ? r.p : NaN; } catch (e) { return NaN; }
  }
  /**
   * Per-sample percentages and cluster medians. mat {m,n,d}, cluster Int32Array, sampleOf Int32Array, k clusters, nS samples.
   * Returns {pct[s][c] (percent of that sample's events), med[s][c][j] (NaN below minEvents events), cnt[s][c]}.
   */
  function perSample(mat, cluster, sampleOf, k, nS, minEvents) {
    const rows = Array.from({ length: nS }, () => Array.from({ length: k }, () => [])), tot = new Array(nS).fill(0);
    for (let i = 0; i < mat.n; i++) { rows[sampleOf[i]][cluster[i]].push(i); tot[sampleOf[i]]++; }
    const min = minEvents || 10;
    const pct = rows.map((r, s) => r.map((l) => (tot[s] ? (l.length / tot[s]) * 100 : 0)));
    const med = rows.map((r) => r.map((l) => {
      const out = [];
      for (let j = 0; j < mat.d; j++) out.push(l.length >= min ? median(l.map((i) => mat.m[i * mat.d + j])) : NaN);
      return out;
    }));
    return { pct, med, cnt: rows.map((r) => r.map((l) => l.length)) };
  }
  /**
   * Volcano rows for group A against group B. labels[s] is each sample's group name. kinds: "DA" (cluster frequency,
   * log2 ratio of mean percentages with a 0.01 percentage-point pseudo-count) and "DS" (median marker intensity; the log2
   * fold change is the difference of mean per-sample asinh medians divided by ln 2, which approximates log2 of the
   * intensity ratio well above the cofactor). BH is applied within each family.
   */
  function volcano(ps, labels, A, B, k, d, test, bio) {
    const sa = labels.map((g, s) => (g === A ? s : -1)).filter((s) => s >= 0), sb = labels.map((g, s) => (g === B ? s : -1)).filter((s) => s >= 0);
    const da = [], ds = [];
    for (let c = 0; c < k; c++) {
      const a = sa.map((s) => ps.pct[s][c]), b = sb.map((s) => ps.pct[s][c]), ma = mean(a), mb = mean(b);
      da.push({ kind: "DA", cluster: c, marker: -1, meanA: ma, meanB: mb, log2fc: Math.log2((ma + PSEUDO) / (mb + PSEUDO)), p: twoSample(a, b, test, bio), nA: a.length, nB: b.length });
      for (let j = 0; j < d; j++) {
        const x = sa.map((s) => ps.med[s][c][j]).filter(isFinite), y = sb.map((s) => ps.med[s][c][j]).filter(isFinite), mx = mean(x), my = mean(y);
        ds.push({ kind: "DS", cluster: c, marker: j, meanA: mx, meanB: my, log2fc: (mx - my) / LN2, p: twoSample(x, y, test, bio), nA: x.length, nB: y.length });
      }
    }
    [da, ds].forEach((fam) => { const q = bh(fam.map((r) => r.p)); fam.forEach((r, i) => { r.fdr = q[i]; }); });
    return { DA: da, DS: ds };
  }
  /**
   * Local neighbourhood abundance shift. knnIdx (n x k) are neighbours of each cell, sampleOf[i] its sample, cls[s] is 0 for
   * group A, 1 for group B, -1 for any other sample (ignored). For each cell the neighbours are counted per sample and
   * normalised by the sample's event count; log2FC is log2 of the mean normalised density of A over B (half-count
   * pseudo-count), and a Welch test compares log2((count + 0.5) / events) across the samples of the two groups.
   * Returns {log2fc, p, fdr} (Float32Array per cell; p and fdr are NaN with fewer than two samples per group).
   */
  function neighbourhood(knnIdx, n, k, sampleOf, nS, cls, bio) {
    const N = new Array(nS).fill(0); for (let i = 0; i < n; i++) N[sampleOf[i]]++;
    const sa = [], sb = []; cls.forEach((c, s) => { if (c === 0) sa.push(s); else if (c === 1) sb.push(s); });
    const lfc = new Float32Array(n), p = new Float32Array(n).fill(NaN), cnt = new Int32Array(nS), canTest = sa.length >= 2 && sb.length >= 2 && !!bio;
    const Nm = N.reduce((a, b) => a + b, 0) / Math.max(1, nS), eps = 0.5 / Math.max(1, Nm);
    for (let i = 0; i < n; i++) {
      cnt.fill(0); for (let q = 0; q < k; q++) cnt[sampleOf[knnIdx[i * k + q]]]++;
      const da = sa.map((s) => cnt[s] / N[s]), db = sb.map((s) => cnt[s] / N[s]);
      lfc[i] = Math.log2((mean(da) + eps) / (mean(db) + eps));
      if (canTest) p[i] = twoSample(sa.map((s) => Math.log2((cnt[s] + 0.5) / N[s])), sb.map((s) => Math.log2((cnt[s] + 0.5) / N[s])), "welch", bio);
    }
    const q = bh(Array.from(p));
    return { log2fc: lfc, p, fdr: Float32Array.from(q) };
  }
  /** Per-sample medians of one marker inside one cluster, plus pooled event values per group (for violins). */
  function groupValues(mat, cluster, sampleOf, labels, c, j) {
    const groups = Array.from(new Set(labels)), by = groups.map(() => []), perS = labels.map(() => []);
    for (let i = 0; i < mat.n; i++) if (cluster[i] === c) { const v = mat.m[i * mat.d + j], s = sampleOf[i]; perS[s].push(v); by[groups.indexOf(labels[s])].push(v); }
    return { groups, events: by, sampleMed: perS.map(median) };
  }
  const q = (v) => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const f = (v) => (isFinite(v) ? +v.toPrecision(5) : "");
  function volcanoCSV(rows, names, markers, A, B) {
    const lines = [["family", "cluster", "marker", "mean_" + A, "mean_" + B, "log2FC_" + A + "_vs_" + B, "p", "fdr_bh", "n_" + A, "n_" + B].map(q).join(",")];
    rows.forEach((r) => lines.push([r.kind === "DA" ? "abundance" : "state", names[r.cluster], r.marker >= 0 ? markers[r.marker] : "", f(r.meanA), f(r.meanB), f(r.log2fc), f(r.p), f(r.fdr), r.nA, r.nB].map(q).join(",")));
    return lines.join("\n") + "\n";
  }
  function neighbourhoodCSV(nb, rows, embedding, cluster) {
    const lines = ["event_row,umap1,umap2,cluster,log2fc,p,fdr_bh"];
    for (let i = 0; i < cluster.length; i++) lines.push([i, embedding[2 * i].toFixed(4), embedding[2 * i + 1].toFixed(4), "C" + (cluster[i] + 1), nb.log2fc[i].toFixed(4), isFinite(nb.p[i]) ? nb.p[i].toExponential(3) : "", isFinite(nb.fdr[i]) ? nb.fdr[i].toExponential(3) : ""].join(","));
    return lines.join("\n") + "\n";
  }

  // ---------------------------------------------------------------- panels
  const sv = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); Object.keys(attrs || {}).forEach((k) => { if (attrs[k] != null) e.setAttribute(k, attrs[k]); }); if (text != null) e.textContent = text; return e; };
  const PW = 520, PH = 360, RED = "#B91C1C", BLUE = "#1D4ED8";
  const frame = (title) => { const s = sv("svg", { xmlns: NS, viewBox: "0 0 " + PW + " " + PH, width: PW, height: PH, role: "img", "aria-label": title, "font-family": "Arial, Helvetica, sans-serif", class: "fcs-ex-svg" }); s.appendChild(sv("rect", { width: PW, height: PH, fill: "#fff" })); s.appendChild(sv("text", { x: 10, y: 16, "font-size": 12, "font-weight": 700, fill: "#111" }, title)); return s; };
  const diverge = (v) => { const t = Math.max(-1, Math.min(1, v)), a = Math.abs(t); return t >= 0 ? "rgb(" + Math.round(245 - a * 62) + "," + Math.round(245 - a * 200) + "," + Math.round(245 - a * 190) + ")" : "rgb(" + Math.round(245 - a * 200) + "," + Math.round(245 - a * 140) + "," + Math.round(245 - a * 20) + ")"; };

  /** ctx: {res(), tubes(), groupName(n), palette(i), state, help, sel, onSelect(), runKnn(mat, k) -> Promise<{knnIdx,k}>, onError(msg)}. */
  function mount(host, ctx) {
    const H = ctx.help, bio = XK.biostats, node = H.h("div", { class: "card fcs-compare-card" });
    host.appendChild(node);
    let svgs = [];

    function render() {
      node.textContent = "";
      const r = ctx.res(); if (!r) return;
      const st = ctx.state; st.cmp = st.cmp || { by: "Group", test: "welch", lfc: 1, fdr: 0.05, kind: "DA", pick: null };
      const m = st.cmp, tubes = ctx.tubes(), nS = r.info.tubes.length, names = r.info.short;
      node.appendChild(H.h("h3", null, "Condition comparison"));
      const keys = ["Group"]; tubes.forEach((t) => Object.keys((t && t.tags) || {}).forEach((k) => { if (!keys.includes(k)) keys.push(k); }));
      const labelsFor = (by) => r.info.tubes.map((nm, i) => (by === "Group" ? (tubes[i] && tubes[i].group) || ctx.groupName(nm) : (tubes[i] && tubes[i].tags && tubes[i].tags[by]) || ""));
      if (!keys.includes(m.by)) m.by = "Group";
      const labels = labelsFor(m.by), groups = Array.from(new Set(labels)).filter(Boolean);
      const bySel = H.sel(m.by, keys.map((k) => ({ value: k, label: k })), () => { m.by = bySel.value; m.A = m.B = null; render(); });
      node.appendChild(H.h("div", { class: "fcs-opts2" }, H.field("Compare by", bySel)));
      if (groups.length < 2 || nS < 3) {
        node.appendChild(H.h("p", { class: "fig-hint" }, "Comparing conditions needs clusters computed on at least three FCS samples that fall into two or more groups. Run the clustering on pooled samples, then set each sample's Group (or another tag) in the sample table or the abundance card."));
        return;
      }
      if (!groups.includes(m.A)) m.A = groups[0];
      if (!groups.includes(m.B) || m.B === m.A) m.B = groups.find((g) => g !== m.A);
      const aSel = H.sel(m.A, groups.map((g) => ({ value: g, label: g })), () => { m.A = aSel.value; if (m.B === m.A) m.B = groups.find((g) => g !== m.A); render(); });
      const bSel = H.sel(m.B, groups.map((g) => ({ value: g, label: g })), () => { m.B = bSel.value; if (m.A === m.B) m.A = groups.find((g) => g !== m.B); render(); });
      const tSel = H.sel(m.test, [{ value: "welch", label: "Welch's t test" }, { value: "mw", label: "Mann-Whitney U test" }], () => { m.test = tSel.value; render(); });
      const kSel = H.sel(m.kind, [{ value: "DA", label: "Cluster frequency (abundance)" }, { value: "DS", label: "Median marker intensity (state)" }], () => { m.kind = kSel.value; render(); });
      node.appendChild(H.h("div", { class: "fcs-opts2" }, H.field("Group A", aSel), H.field("Group B", bSel), H.field("Test", tSel), H.field("Volcano shows", kSel)));
      const nA = labels.filter((g) => g === m.A).length, nB = labels.filter((g) => g === m.B).length;
      if (nA < 2 || nB < 2) node.appendChild(H.h("p", { class: "fig-hint" }, "Group " + (nA < 2 ? m.A : m.B) + " has one sample, so no test can be run; the volcano and violins show effect sizes only."));

      const ps = perSample(r.mat, r.cluster, r.sampleOf, r.kUsed, nS, 10), vol = volcano(ps, labels, m.A, m.B, r.kUsed, r.mat.d, m.test, bio);
      const rows = vol[m.kind], cname = (c) => (r.cnames && r.cnames[c]) || "C" + (c + 1);
      const sig = (x) => isFinite(x.fdr) && x.fdr <= m.fdr && Math.abs(x.log2fc) >= m.lfc;

      // ---- thresholds
      const lfcIn = H.h("input", { type: "number", min: "0", step: "0.25", value: String(m.lfc), "aria-label": "Minimum absolute log2 fold change" });
      const fdrIn = H.h("input", { type: "number", min: "0.001", max: "1", step: "0.01", value: String(m.fdr), "aria-label": "Maximum FDR" });
      [lfcIn, fdrIn].forEach((i) => i.setAttribute("data-no-remember", "1"));
      lfcIn.addEventListener("change", () => { m.lfc = Math.max(0, Number(lfcIn.value) || 0); render(); });
      fdrIn.addEventListener("change", () => { m.fdr = Math.min(1, Math.max(0.001, Number(fdrIn.value) || 0.05)); render(); });
      node.appendChild(H.h("div", { class: "fcs-opts2" }, H.field("|log\u2082 FC| at least", lfcIn), H.field("FDR (BH) at most", fdrIn)));

      // ---- P1: neighbourhood overlay
      const P1 = frame("A  Local abundance shift (" + m.A + " vs " + m.B + ", k = 30)");
      const nb = st.cmpNb && st.cmpNb.mat === r.mat && st.cmpNb.key === m.A + "|" + m.B + "|" + m.by + "|" + labels.join("\u0001") ? st.cmpNb.res : null;
      const e = r.embedding; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < r.info.n; i++) { x0 = Math.min(x0, e[2 * i]); x1 = Math.max(x1, e[2 * i]); y0 = Math.min(y0, e[2 * i + 1]); y1 = Math.max(y1, e[2 * i + 1]); }
      const L = 12, T = 28, W = PW - 24, Hh = PH - 70, X = (v) => L + ((v - x0) / (x1 - x0 || 1)) * W, Y = (v) => T + Hh - ((v - y0) / (y1 - y0 || 1)) * Hh;
      P1.appendChild(sv("rect", { x: L, y: T, width: W, height: Hh, fill: "#fff", stroke: "#1a1a1a" }));
      if (!nb) P1.appendChild(sv("text", { x: PW / 2, y: T + Hh / 2, "text-anchor": "middle", "font-size": 12, fill: "#555" }, "Compute the neighbourhood overlay below"));
      else {
        const bins = new Map();
        for (let i = 0; i < r.info.n; i++) {
          const ok = isFinite(nb.fdr[i]) ? nb.fdr[i] <= 0.1 : true, col = ok ? diverge(nb.log2fc[i] / 2) : "#E5E7EB";
          if (!bins.has(col)) bins.set(col, []); bins.get(col).push("M" + X(e[2 * i]).toFixed(1) + " " + Y(e[2 * i + 1]).toFixed(1) + "h0");
        }
        const g = sv("g", { "stroke-linecap": "round", "stroke-width": 1.8, fill: "none" });
        bins.forEach((p, col) => g.appendChild(sv("path", { d: p.join(""), stroke: col }))); P1.appendChild(g);
        for (let t = 0; t < 40; t++) P1.appendChild(sv("rect", { x: PW / 2 - 80 + t * 4, y: PH - 30, width: 4, height: 9, fill: diverge(-1 + (t / 39) * 2) }));
        P1.appendChild(sv("text", { x: PW / 2 - 84, y: PH - 22, "text-anchor": "end", "font-size": 10, fill: BLUE }, "more in " + m.B));
        P1.appendChild(sv("text", { x: PW / 2 + 84, y: PH - 22, "font-size": 10, fill: RED }, "more in " + m.A));
        P1.appendChild(sv("text", { x: PW / 2, y: PH - 6, "text-anchor": "middle", "font-size": 9.5, fill: "#555" }, "log\u2082 FC from \u22122 to +2; grey = FDR above 0.1" + (nA < 2 || nB < 2 ? " (no test: one sample in a group)" : "")));
      }

      // ---- P2: volcano with draggable threshold lines
      const P2 = frame("B  " + (m.kind === "DA" ? "Differential abundance" : "Differential state") + " volcano");
      const vl = 44, vt = 28, vw = PW - vl - 14, vh = PH - vt - 40;
      const fin = rows.filter((x) => isFinite(x.log2fc)), xmax = Math.max(1.5, Math.ceil(Math.max.apply(null, fin.map((x) => Math.abs(x.log2fc)).concat([m.lfc])) * 1.1)), ys = fin.filter((x) => isFinite(x.fdr)).map((x) => -Math.log10(Math.max(1e-300, x.fdr)));
      const ymax = Math.max(2, Math.ceil(Math.max.apply(null, ys.concat([-Math.log10(m.fdr)])) * 1.1));
      const vx = (v) => vl + ((v + xmax) / (2 * xmax)) * vw, vy = (v) => vt + vh - (v / ymax) * vh;
      P2.appendChild(sv("rect", { x: vl, y: vt, width: vw, height: vh, fill: "#fff", stroke: "#1a1a1a" }));
      for (let t = -Math.floor(xmax); t <= Math.floor(xmax); t++) { P2.appendChild(sv("line", { x1: vx(t), x2: vx(t), y1: vt + vh, y2: vt + vh + 4, stroke: "#1a1a1a" })); P2.appendChild(sv("text", { x: vx(t), y: vt + vh + 15, "text-anchor": "middle", "font-size": 9.5, fill: "#333" }, String(t).replace("-", "\u2212"))); }
      for (let t = 0; t <= ymax; t += Math.max(1, Math.ceil(ymax / 5))) { P2.appendChild(sv("line", { x1: vl - 4, x2: vl, y1: vy(t), y2: vy(t), stroke: "#1a1a1a" })); P2.appendChild(sv("text", { x: vl - 6, y: vy(t) + 3.5, "text-anchor": "end", "font-size": 9.5, fill: "#333" }, String(t))); }
      P2.appendChild(sv("text", { x: vl + vw / 2, y: PH - 6, "text-anchor": "middle", "font-size": 10.5, fill: "#111" }, "log\u2082 fold change (" + m.A + " / " + m.B + ")"));
      P2.appendChild(sv("text", { x: 12, y: vt + vh / 2, "text-anchor": "middle", "font-size": 10.5, fill: "#111", transform: "rotate(-90 12 " + (vt + vh / 2) + ")" }, "\u2212log\u2081\u2080 FDR"));
      const lineAttrs = { stroke: "#64748B", "stroke-width": 1, "stroke-dasharray": "4 3" };
      const lx1 = sv("line", Object.assign({ x1: vx(m.lfc), x2: vx(m.lfc), y1: vt, y2: vt + vh, style: "cursor:ew-resize" }, lineAttrs)), lx2 = sv("line", Object.assign({ x1: vx(-m.lfc), x2: vx(-m.lfc), y1: vt, y2: vt + vh, style: "cursor:ew-resize" }, lineAttrs));
      const ly = sv("line", Object.assign({ x1: vl, x2: vl + vw, y1: vy(-Math.log10(m.fdr)), y2: vy(-Math.log10(m.fdr)), style: "cursor:ns-resize" }, lineAttrs));
      [lx1, lx2, ly].forEach((l) => P2.appendChild(l));
      const yOf = (x) => (isFinite(x.fdr) ? Math.min(ymax, -Math.log10(Math.max(1e-300, x.fdr))) : 0), pts = fin.slice().sort((a, b) => (isFinite(a.fdr) ? a.fdr : 2) - (isFinite(b.fdr) ? b.fdr : 2));
      pts.forEach((x) => {
        const on = sig(x), selected = m.pick && m.pick.c === x.cluster && m.pick.j === x.marker;
        const dot = sv("circle", { cx: vx(Math.max(-xmax, Math.min(xmax, x.log2fc))), cy: vy(yOf(x)), r: selected ? 5.5 : 3.6, fill: on ? (x.log2fc > 0 ? RED : BLUE) : "#9CA3AF", "fill-opacity": on ? 0.9 : 0.55, stroke: selected ? "#111" : "#fff", "stroke-width": selected ? 1.5 : 0.6, style: "cursor:pointer" });
        dot.appendChild(sv("title", {}, cname(x.cluster) + (x.marker >= 0 ? " / " + names[x.marker] : "") + ": log2FC " + x.log2fc.toFixed(2) + ", FDR " + (isFinite(x.fdr) ? x.fdr.toPrecision(2) : "not tested")));
        dot.addEventListener("click", () => { m.pick = { c: x.cluster, j: x.marker >= 0 ? x.marker : (m.pick ? m.pick.j : 0) }; ctx.sel.clear(); ctx.sel.add(x.cluster); ctx.onSelect(); });
        P2.appendChild(dot);
      });
      pts.filter(sig).slice(0, 8).forEach((x) => P2.appendChild(sv("text", { x: vx(Math.max(-xmax, Math.min(xmax, x.log2fc))) + (x.log2fc >= 0 ? 7 : -7), y: vy(yOf(x)) + 3, "text-anchor": x.log2fc >= 0 ? "start" : "end", "font-size": 9, fill: "#111" }, cname(x.cluster) + (x.marker >= 0 ? " " + names[x.marker] : ""))));
      // Dragging a threshold line updates the inputs and redraws once on release.
      const toSvg = (ev) => { const b = P2.getBoundingClientRect(); return [((ev.clientX - b.left) / b.width) * PW, ((ev.clientY - b.top) / b.height) * PH]; };
      let drag = null;
      [[lx1, "lfc"], [lx2, "lfc"], [ly, "fdr"]].forEach(([l, w]) => l.addEventListener("pointerdown", (ev) => { drag = w; try { P2.setPointerCapture(ev.pointerId); } catch (x) { /* unsupported */ } ev.stopPropagation(); }));
      P2.addEventListener("pointermove", (ev) => {
        if (!drag) return; const p = toSvg(ev);
        if (drag === "lfc") { m.lfc = Math.max(0, Math.round(Math.abs(((p[0] - vl) / vw) * 2 * xmax - xmax) * 20) / 20); lx1.setAttribute("x1", vx(m.lfc)); lx1.setAttribute("x2", vx(m.lfc)); lx2.setAttribute("x1", vx(-m.lfc)); lx2.setAttribute("x2", vx(-m.lfc)); lfcIn.value = String(m.lfc); }
        else { const v = Math.max(0, ((vt + vh - p[1]) / vh) * ymax); m.fdr = Math.min(1, Math.max(0.001, Math.pow(10, -v))); ly.setAttribute("y1", vy(-Math.log10(m.fdr))); ly.setAttribute("y2", vy(-Math.log10(m.fdr))); fdrIn.value = String(+m.fdr.toPrecision(2)); }
      });
      P2.addEventListener("pointerup", () => { if (drag) { drag = null; render(); } });

      // ---- P3: violin and box plots for the picked cluster and marker
      const pick = m.pick || (() => { const top = rows.filter((x) => isFinite(x.fdr)).sort((a, b) => a.fdr - b.fdr)[0]; return { c: top ? top.cluster : 0, j: top && top.marker >= 0 ? top.marker : 0 }; })();
      const cSel = H.sel(String(pick.c), Array.from({ length: r.kUsed }, (_, c) => ({ value: String(c), label: cname(c) })), () => { m.pick = { c: Number(cSel.value), j: pick.j }; render(); });
      const jSel = H.sel(String(pick.j), names.map((n, j) => ({ value: String(j), label: n })), () => { m.pick = { c: pick.c, j: Number(jSel.value) }; render(); });
      const P3 = frame("C  " + cname(pick.c) + ", " + names[pick.j] + " (asinh)");
      const gv = groupValues(r.mat, r.cluster, r.sampleOf, labels, pick.c, pick.j), shownG = gv.groups.filter(Boolean).slice(0, 6);
      const all = [].concat.apply([], gv.events), lo = Math.min.apply(null, all.length ? all : [0]), hi = Math.max.apply(null, all.length ? all : [1]);
      const ql = 44, qt = 28, qw = PW - ql - 14, qh = PH - qt - 36, qy = (v) => qt + qh - ((v - lo) / (hi - lo || 1)) * qh;
      P3.appendChild(sv("rect", { x: ql, y: qt, width: qw, height: qh, fill: "#fff", stroke: "#1a1a1a" }));
      for (let t = 0; t <= 4; t++) { const v = lo + ((hi - lo) * t) / 4; P3.appendChild(sv("line", { x1: ql - 4, x2: ql, y1: qy(v), y2: qy(v), stroke: "#1a1a1a" })); P3.appendChild(sv("text", { x: ql - 6, y: qy(v) + 3.5, "text-anchor": "end", "font-size": 9.5, fill: "#333" }, v.toFixed(1))); }
      const slot = qw / Math.max(1, shownG.length), half = Math.min(60, slot * 0.38);
      shownG.forEach((g, gi) => {
        const vals = gv.events[gv.groups.indexOf(g)], cx = ql + slot * (gi + 0.5), col = g === m.A ? RED : g === m.B ? BLUE : "#475569";
        if (vals.length >= 5) {
          const dens = XK.fcsGate.kde1D(vals, lo, hi, 60); let mx = 0; for (let i = 0; i < dens.length; i++) if (dens[i] > mx) mx = dens[i];
          const right = [], left = [];
          for (let i = 0; i < dens.length; i++) { const yy = qy(lo + ((i + 0.5) / dens.length) * (hi - lo)), w = mx ? (dens[i] / mx) * half : 0; right.push((cx + w).toFixed(1) + "," + yy.toFixed(1)); left.unshift((cx - w).toFixed(1) + "," + yy.toFixed(1)); }
          P3.appendChild(sv("polygon", { points: right.concat(left).join(" "), fill: col, "fill-opacity": 0.2, stroke: col, "stroke-width": 1 }));
          const b = boxStats(vals);
          P3.appendChild(sv("line", { x1: cx, x2: cx, y1: qy(b.lo), y2: qy(b.hi), stroke: "#111", "stroke-width": 1 }));
          P3.appendChild(sv("rect", { x: cx - 7, y: qy(b.q3), width: 14, height: Math.max(1, qy(b.q1) - qy(b.q3)), fill: "#fff", stroke: "#111", "stroke-width": 1.2 }));
          P3.appendChild(sv("line", { x1: cx - 7, x2: cx + 7, y1: qy(b.med), y2: qy(b.med), stroke: "#111", "stroke-width": 2 }));
        }
        labels.forEach((lg, s) => { if (lg === g && isFinite(gv.sampleMed[s])) { const dot = sv("circle", { cx: cx + 16 + ((s * 7) % 11), cy: qy(gv.sampleMed[s]), r: 3.4, fill: col, stroke: "#fff", "stroke-width": 0.8 }); dot.appendChild(sv("title", {}, r.info.tubes[s] + ": median " + gv.sampleMed[s].toFixed(2))); P3.appendChild(dot); } });
        P3.appendChild(sv("text", { x: cx, y: PH - 18, "text-anchor": "middle", "font-size": 10.5, fill: "#111" }, g.length > 14 ? g.slice(0, 13) + "\u2026" : g));
        P3.appendChild(sv("text", { x: cx, y: PH - 6, "text-anchor": "middle", "font-size": 9, fill: "#555" }, gv.events[gv.groups.indexOf(g)].length.toLocaleString("en-US") + " events"));
      });
      node.appendChild(H.h("div", { class: "fcs-opts2" }, H.field("Violin cluster", cSel), H.field("Violin marker", jSel)));

      svgs = [P1, P2, P3];
      node.appendChild(H.h("div", { class: "fcs-ex-grid" }, svgs.map((s) => H.h("div", { class: "fcs-ex-panel" }, s))));

      // ---- actions, table, export
      const run = H.button(nb ? "Recompute neighbourhood overlay" : "Compute neighbourhood overlay", () => {
        run.disabled = true;
        Promise.resolve(st.cmpKnn && st.cmpKnn.mat === r.mat ? st.cmpKnn.res : ctx.runKnn(r.mat, 30).then((k) => { st.cmpKnn = { mat: r.mat, res: k }; return k; }))
          .then((k) => {
            const cls = labels.map((g) => (g === m.A ? 0 : g === m.B ? 1 : -1));
            st.cmpNb = { mat: r.mat, key: m.A + "|" + m.B + "|" + m.by + "|" + labels.join("\u0001"), res: neighbourhood(k.knnIdx, r.mat.n, k.k, r.sampleOf, nS, cls, bio) };
          }).catch((err) => { if (!/Cancelled/.test(err.message)) ctx.onError("Neighbourhood analysis failed: " + err.message); }).then(() => render());
      }, "", "Count each cell's 30 nearest neighbours by sample and compare the groups (runs in the background)");
      const top = rows.filter((x) => isFinite(x.log2fc)).sort((a, b) => (isFinite(a.fdr) ? a.fdr : 2) - (isFinite(b.fdr) ? b.fdr : 2) || Math.abs(b.log2fc) - Math.abs(a.log2fc)).slice(0, 12);
      const fmtP = (v) => (isFinite(v) ? (v < 0.001 ? v.toExponential(1) : v.toFixed(3)) : "\u2013");
      node.appendChild(H.h("p", { class: "tally-actions" }, run));
      node.appendChild(H.h("div", { class: "table-wrap" }, H.h("table", { class: "fcs-matrix" },
        H.h("thead", null, H.h("tr", null, ["Cluster", m.kind === "DS" ? "Marker" : "", "mean " + m.A, "mean " + m.B, "log\u2082 FC", "p", "FDR (BH)"].filter((t, i) => t || i !== 1).map((t) => H.h("th", null, t)))),
        H.h("tbody", null, top.map((x) => H.h("tr", { class: sig(x) ? "is-selected" : null }, [H.h("td", null, cname(x.cluster)), m.kind === "DS" ? H.h("td", null, names[x.marker]) : null, H.h("td", { style: "text-align:right" }, x.meanA.toFixed(2)), H.h("td", { style: "text-align:right" }, x.meanB.toFixed(2)), H.h("td", { style: "text-align:right" }, x.log2fc.toFixed(2)), H.h("td", { style: "text-align:right" }, fmtP(x.p)), H.h("td", { style: "text-align:right" }, fmtP(x.fdr))].filter(Boolean)))))));
      const cn = Array.from({ length: r.kUsed }, (_, c) => cname(c));
      node.appendChild(H.exportBar(() => composite(), "fcs-condition-comparison", [
        H.button("Volcano table (CSV)", () => XK.data.download("fcs-" + (m.kind === "DA" ? "abundance" : "state") + "-comparison.csv", volcanoCSV(rows, cn, names, m.A, m.B), "text/csv;charset=utf-8")),
        nb ? H.button("Neighbourhood table (CSV)", () => XK.data.download("fcs-neighbourhood-shift.csv", neighbourhoodCSV(nb, rows, r.embedding, r.cluster), "text/csv;charset=utf-8")) : null,
      ].filter(Boolean)));
      node.appendChild(H.h("p", { class: "fig-hint" }, "Scope: each sample is one replicate and events are never the unit. Welch's t test or the Mann-Whitney U test compares per-sample values between the two groups (at least two samples per group), with Benjamini-Hochberg correction within each family (clusters for abundance, cluster-marker pairs for state); with two samples per group the smallest possible Mann-Whitney p is 0.33. Abundance log\u2082 FC uses mean percentages plus 0.01 percentage points; state log\u2082 FC is the difference of mean asinh medians divided by ln 2, accurate well above the cofactor. Clusters come from the same data, so p values are descriptive. The neighbourhood overlay counts each cell's 30 nearest neighbours (marker space) per sample; neighbourhoods overlap, so its BH correction is approximate and is not a spatial FDR."));
    }
    function composite() {
      const s = sv("svg", { xmlns: NS, viewBox: "0 0 " + PW * 3 + " " + PH, width: PW * 3, height: PH, "font-family": "Arial, Helvetica, sans-serif" });
      svgs.forEach((p, i) => { const c = p.cloneNode(true); c.setAttribute("x", i * PW); c.setAttribute("y", 0); s.appendChild(c); });
      return s;
    }
    ctx.state.cmpRefresh = render;
    return { node, refresh: render };
  }

  XK.fcsCompare = { bh, mean, median, quantile, boxStats, twoSample, perSample, volcano, neighbourhood, groupValues, volcanoCSV, neighbourhoodCSV, mount };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.fcsCompare;
})(typeof window !== "undefined" ? window : globalThis);
