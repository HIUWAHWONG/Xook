/* Client-side Differential Expression (DE) Analysis & Volcano Plot tool. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  /**
   * Welch's t test and a log2 fold change for one gene.
   *
   * The test itself is XK.stats, which is checked against SciPy; what stays here is the one
   * decision this tool has to make, which is what to report when both groups are flat. Two
   * identical constant groups are no change and no evidence; two different constant groups look
   * infinitely significant to a t test, so they get a floor rather than a zero.
   */
  function welchTTest(g1, g2) {
    const S = XK.stats;
    const n1 = g1.length, n2 = g2.length;
    if (n1 < 2 || n2 < 2) return { log2FC: 0, pValue: 1, mean1: 0, mean2: 0 };
    const m1 = S.mean(g1), m2 = S.mean(g2);
    const log2FC = m2 - m1;
    const se2 = S.variance(g1) / n1 + S.variance(g2) / n2;
    if (se2 <= 1e-15) return { log2FC, pValue: Math.abs(log2FC) > 1e-9 ? 1e-12 : 1, mean1: m1, mean2: m2 };
    const t = S.tTest(g1, g2, { welch: true });
    return { log2FC, pValue: Math.min(1, Math.max(1e-300, t.p)), mean1: m1, mean2: m2 };
  }

  function demoCSV() {
    const rows = ["Gene,Ctrl_1,Ctrl_2,Ctrl_3,Treat_1,Treat_2,Treat_3"];
    const up = ["VEGFA", "MMP9", "IL6", "CXCL8", "MYC", "CCND1", "HIF1A", "BCL2", "STAT3", "TGFB1"];
    const dn = ["TP53", "PTEN", "CDKN1A", "BAX", "CASP3", "RB1", "BRCA1", "ATM", "FOXO3", "APC"];
    let s = 42;
    const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const val = (m, sd) => Math.max(0.1, m + sd * Math.sqrt(-2 * Math.log(Math.max(1e-6, rnd()))) * Math.cos(2 * Math.PI * rnd())).toFixed(2);
    up.forEach((g, i) => { const b = 45 + i * 15, f = 3.5 + (i % 3); rows.push(`${g},${val(b,b*.12)},${val(b,b*.12)},${val(b,b*.12)},${val(b*f,b*f*.12)},${val(b*f,b*f*.12)},${val(b*f,b*f*.12)}`); });
    dn.forEach((g, i) => { const b = 140 + i * 15, f = 3.5 + (i % 3); rows.push(`${g},${val(b,b*.12)},${val(b,b*.12)},${val(b,b*.12)},${val(b/f,b/f*.14)},${val(b/f,b/f*.14)},${val(b/f,b/f*.14)}`); });
    for (let i = 1; i <= 80; i++) { const b = 40 + (i % 10) * 15; rows.push(`GENE_${i},${Array.from({length:6},()=>val(b,b*.18)).join(",")}`); }
    return rows.join("\n");
  }
  XK.registerTool({
    id: "de-analysis",
    needs: ["grid", "datatable", "stats", "plot", "figui", "deviz"],
    title: "DE analysis & volcano",
    symbol: "DE",
    category: "Proteins, Assays & Plots",
    summary: "Run differential expression (log2FC, Welch's t-test, BH FDR) and generate interactive Volcano plots locally.",
    keywords: "differential expression rna-seq volcano plot log2fc fdr p-value t-test deseq2 galaxy gprofiler enrichr degs bioinformatics",
    render(root) {
      const T = XK.ui.theme();
      let headers = [], rows = [], results = [], pts = [];
      // Gene plus one numeric column per sample ("+ Add sample"); the same text goes in and out through box.value.
      const box = XK.dataTable.create({ name: "de-analysis", label: "Expression matrix (genes by samples)", minRows: 6,
        columns: [{ key: "Gene", label: "Gene", type: "text", required: true, placeholder: "GAPDH", aliases: ["genesymbol", "symbol", "geneid", "genename", "id", "feature", "name"], example: ["GAPDH", "ACTB"] }],
        allowDynamicColumns: true, dynamicLabel: "Sample", minDynamic: 2, addLabel: "Add sample",
        dynamicExample: [[9.1, 8.7], [12.4, 12.9]],
        onChange: () => parse(true), onImport: () => run() });
      const g1In = h("input", { value: "2,3,4" });
      const g2In = h("input", { value: "5,6,7" });
      const scSel = h("select", { class: "" }, [h("option", { value: "linear" }, "Linear (TPM/FPKM/Counts -> log2(x+1))"), h("option", { value: "log2" }, "Already Log2")]);
      const fcIn = h("input", { type: "number", step: "0.1", value: "1.0", oninput: () => { fcSl.set(Math.min(5, parseFloat(fcIn.value) || 0)); renderOut(); } });
      const fdrIn = h("input", { type: "number", step: "0.01", value: "0.05", oninput: () => { fdrSl.set(Math.min(0.25, parseFloat(fdrIn.value) || 0.05)); renderOut(); } });
      // Live cutoff sliders: they move the number fields and redraw all three figures without re-running the test.
      const fcSl = XK.figui.slider("|log2FC| cutoff", { min: 0, max: 5, step: 0.1, value: 1, format: (v) => v.toFixed(1),
        onChange: (v) => { fcIn.value = v.toFixed(1); renderOut(); } });
      const fdrSl = XK.figui.slider("FDR cutoff", { min: 0.001, max: 0.25, step: 0.001, value: 0.05, format: (v) => v.toFixed(3),
        onChange: (v) => { fdrIn.value = String(+v.toFixed(3)); renderOut(); } });
      // Genes the reader has clicked (or typed); they are ringed and named in all three figures.
      const hi = new Set();
      const hiIn = h("input", { type: "text", placeholder: "e.g. MYC, TP53", "aria-label": "Highlight genes", oninput: () => { hi.clear(); hiIn.value.split(/[\s,;]+/).filter(Boolean).forEach((g) => hi.add(g.toUpperCase())); renderOut(); } });
      const isHi = (g) => hi.has(String(g).toUpperCase());
      function toggleGene(g) {
        const k = String(g).toUpperCase();
        if (hi.has(k)) hi.delete(k); else hi.add(k);
        hiIn.value = results.filter((d) => isHi(d.gene)).map((d) => d.gene).join(", ");
        renderOut();
      }
      const hint = h("div", { style: "font-size:.76rem;opacity:.75;margin-bottom:.5rem" }, "Columns: none");
      const err = h("div", { class: "fig-error" }, "");
      const note = XK.dataTable.cleanNote();
      let cleanSummary = "";
      const stats = h("div", { class: "tk-grid" }), tbl = h("div", { class: "table-wrap" });
      const stage = h("div", { class: "fig-stage" });
      const sendHost = h("div");
      const maStage = h("div", { class: "fig-stage de-ma" }), heatStage = h("div", { class: "fig-stage de-heat" });
      const heatN = XK.figui.select("30", [{ value: "15", label: "Top 15" }, { value: "30", label: "Top 30" }, { value: "50", label: "Top 50" }], () => { if (results.length) renderOut(); });
      let figSize = "auto";
      const sizeSel = XK.figui.sizePicker(figSize, (v) => { figSize = v; if (results.length) renderOut(); });
      const resCard = h("div", { class: "card", style: "display:none" }, [
        h("div", { class: "tk-r", style: "justify-content:space-between" }, [
          h("strong", {}, "DE Results"),
          h("div", { style: "display:flex;gap:.5rem" }, [
            h("label", { class: "pca-labels" }, "Figure size:", sizeSel),
            h("button", { class: "btn", type: "button", onclick: () => exportCsv() }, "Export CSV")
          ])
        ]),
        note.el, stats,
        h("div", { class: "fig-opts de-cut" }, fcSl.el, fdrSl.el, XK.figui.field("Highlight genes", hiIn)),
        h("p", { class: "fig-hint" }, "Click a point or a heatmap row to ring and name a gene in all three figures; click it again to remove it."),
        stage, XK.figui.exportBar(() => stage.querySelector("svg"), "volcano", [], { source: () => buildSource() }),
        h("h3", { class: "card-title" }, "MA plot"), maStage, XK.figui.exportBar(() => maStage.querySelector("svg"), "ma-plot", []),
        h("h3", { class: "card-title" }, "Top genes, Z-score heatmap"), h("div", { class: "fig-opts" }, XK.figui.field("Genes shown", heatN)),
        heatStage, XK.figui.exportBar(() => heatStage.querySelector("svg"), "de-heatmap", []),
        sendHost, tbl
      ]);
      function parse(guess) {
        const raw = box.value.trim(); if (!raw) { headers = []; rows = []; return; }
        const parsed = XK.dataTable.parse(raw); if (parsed.length < 2) return;
        // A missing cell stays a missing cell here (a group needs only 2 numbers), but all-zero/NA rows and repeated gene names go.
        const cleaned = XK.dataTable.cleanMatrix(parsed, { missing: "cell" });
        headers = cleaned.header; rows = cleaned.rows; cleanSummary = cleaned.summary;
        note.set(cleanSummary);
        hint.textContent = "Columns: " + headers.map((n, i) => `[${i + 1}] ${n}`).join(" |");
        if (guess && headers.length >= 5) {
          const half = Math.floor((headers.length - 1) / 2);
          g1In.value = Array.from({ length: half }, (_, i) => i + 2).join(",");
          g2In.value = Array.from({ length: headers.length - 1 - half }, (_, i) => i + 2 + half).join(",");
        }
      }
      function getIdx(s) { return s.split(",").map(x => parseInt(x.trim(), 10) - 1).filter(i => !isNaN(i) && i >= 1 && i < headers.length); }
      function run() {
        err.textContent = "";
        if (!rows.length) { err.textContent = "Upload a file or click Try Sample Data first."; return; }
        const i1 = getIdx(g1In.value), i2 = getIdx(g2In.value);
        if (i1.length < 2 || i2.length < 2) { err.textContent = "Need at least 2 sample columns per group."; return; }
        const lin = scSel.value === "linear", tmp = [];
        let dropped = 0;
        for (const r of rows) {
          if (r.length < headers.length) { dropped++; continue; }
          const a = i1.map(i => parseFloat(r[i])).filter(v => !isNaN(v)), b = i2.map(i => parseFloat(r[i])).filter(v => !isNaN(v));
          if (a.length < 2 || b.length < 2) { dropped++; continue; }
          const st = welchTTest(lin ? a.map(v => Math.log2(Math.max(0, v) + 1)) : a, lin ? b.map(v => Math.log2(Math.max(0, v) + 1)) : b);
          tmp.push({ gene: r[0] || "NA", log2FC: st.log2FC, pValue: st.pValue, fdr: 1, a, b, row: r });
        }
        if (!tmp.length) { err.textContent = "No valid numeric rows found."; return; }
        const fdrs = XK.stats.benjaminiHochberg(tmp.map(d => d.pValue));
        tmp.forEach((d, i) => d.fdr = fdrs[i]);
        results = tmp.sort((a, b) => a.fdr - b.fdr);
        results.meta = { dropped, n1: i1.length, n2: i2.length, lin, i1, i2, names1: i1.map(i => headers[i]), names2: i2.map(i => headers[i]) };
        resCard.style.display = ""; renderOut();
      }
      let cut = { fc: 1, fdr: 0.05, up: 0, dn: 0 };
      /** Source Data and legend for the volcano on screen: raw values per gene and group, then the per-gene test. */
      function buildSource() {
        if (!results.length) return null;
        const m = results.meta || {}, S = XK.stats;
        const tf = (v) => (m.lin ? Math.log2(Math.max(0, v) + 1) : v);
        const groups = [], tests = [];
        for (const d of results) {
          for (const [label, raw, ids] of [["Group 1", d.a, m.names1], ["Group 2", d.b, m.names2]]) {
            const x = S.describe(raw.map(tf));
            groups.push({ name: d.gene + " | " + label, values: raw, ids, mean: x.mean, sd: x.sd, sem: x.sem, n: x.n });
          }
          tests.push({ label: d.gene + ": Group 2 vs Group 1", test: "Welch's t test", p: d.pValue, padj: d.fdr, n: d.a.length + d.b.length });
        }
        return {
          what: "Volcano plot of " + results.length + " genes: x is the log2 fold change (Group 2 minus Group 1, difference of group means on the "
            + (m.lin ? "log2(x + 1)" : "log2") + " scale), y is \u2212log10 of the Benjamini\u2013Hochberg FDR.",
          comments: ["Raw_Value is the value as entered; Mean, SD and SEM are on the " + (m.lin ? "log2(x + 1)" : "log2") + " scale the tests used.",
            "Adjusted_P_Value is the Benjamini-Hochberg FDR across all " + results.length + " genes."],
          groups, tests, errorBar: "none",
          nText: "n = " + m.n1 + " (Group 1) and " + m.n2 + " (Group 2) samples per gene.",
          testText: "Each gene was tested with a two-sided Welch\u2019s t test and P values were adjusted across genes by the Benjamini\u2013Hochberg procedure.",
          starKey: "Genes with FDR \u2264 " + cut.fdr + " and |log2 fold change| \u2265 " + cut.fc + " are coloured (" + cut.up + " up, " + cut.dn + " down).",
        };
      }
      /** A transparent hit target with a hover title; clicking it toggles the gene's highlight. */
      function hitCircle(fig, cx, cy, d) {
        const c = fig.add("circle", { cx, cy, r: 6, fill: "#000", "fill-opacity": 0, style: "cursor:pointer", "data-gene": d.gene, class: "de-hit" }, "data");
        const t = document.createElementNS("http://www.w3.org/2000/svg", "title");
        t.textContent = d.gene + " (" + d.st + "): log2FC " + d.log2FC.toFixed(2) + ", FDR " + d.fdr.toExponential(2);
        c.appendChild(t);
        c.addEventListener("click", () => toggleGene(d.gene));
      }
      /** MA plot: mean log2 expression against log2 fold change, same colours and cutoffs as the volcano. */
      function drawMA(fc) {
        maStage.textContent = "";
        const m = results.meta || {}, pts2 = XK.deViz.maPoints(results, m.lin);
        let ax0 = Infinity, ax1 = -Infinity, my = Math.max(2, fc + 0.5);
        pts2.forEach((p) => { ax0 = Math.min(ax0, p.A); ax1 = Math.max(ax1, p.A); my = Math.max(my, Math.abs(p.M)); });
        if (!isFinite(ax0) || ax0 === ax1) { ax0 = 0; ax1 = ax1 > 0 ? ax1 : 1; }
        const fig = XK.plot.figure(XK.figui.withSize({ width: 660, height: 380, xLabel: "Mean log2 expression (A)", yLabel: "log2 fold change (M)" }, figSize));
        const cloud = fig.cloudStyle(results.length);
        my = Math.ceil(my * 11) / 10;
        fig.xAxis(Math.floor(ax0), Math.ceil(ax1)); fig.yAxis(-my, my); fig.axes();
        if (fc > 0) for (const y of [fc, -fc]) fig.line([[Math.floor(ax0), y], [Math.ceil(ax1), y]], { color: T.muted, width: 1, dash: "4 4" });
        fig.line([[Math.floor(ax0), 0], [Math.ceil(ax1), 0]], { color: T.muted, width: 0.8 });
        pts2.forEach((p, i) => {
          const sig = p.st !== "NS";
          fig.point(p.A, p.M, { size: results.length > 150 ? cloud.size * (sig ? 1.4 : 1) : sig ? 4.5 : 3, fill: p.st === "Up" ? T.bad : p.st === "Down" ? T.accent : T.muted, stroke: "none", opacity: sig ? 0.9 : 0.55 });
          if (sig || isHi(p.gene)) hitCircle(fig, fig.X(p.A), fig.Y(p.M), Object.assign({}, results[i], { st: p.st }));
          if (isHi(p.gene)) {
            fig.add("circle", { cx: fig.X(p.A), cy: fig.Y(p.M), r: 6.5, fill: "none", stroke: T.ink, "stroke-width": 1.6 }, "data");
            fig.text(p.gene, { x: fig.X(p.A) + 8, y: fig.Y(p.M) - 6, "font-size": Math.min(10, fig.fontSize), "font-weight": 600, fill: T.ink });
          }
        });
        maStage.appendChild(fig.svg);
      }
      /** Clustered Z-score heatmap of the top genes: genes ordered by average-linkage clustering, samples kept in group order. */
      function drawHeat() {
        heatStage.textContent = "";
        const m = results.meta || {}, V = XK.deViz;
        const genes = V.topGenes(results, parseInt(heatN.value, 10) || 30);
        const cols = m.i1.concat(m.i2), tf = (v) => (m.lin ? Math.log2(Math.max(0, v) + 1) : v);
        if (genes.length < 2 || cols.length < 2) { heatStage.appendChild(h("p", { class: "fig-hint" }, "The heatmap needs at least two genes and two samples.")); return; }
        const z = V.zscoreRows(genes.map((d) => cols.map((i) => { const v = parseFloat(d.row[i]); return isFinite(v) ? tf(v) : NaN; })));
        const order = V.hclust(z, { linkage: "average" }).order;
        const cw = Math.max(18, Math.min(44, Math.floor(300 / cols.length))), rh = 15, left = 20, labW = 78, top = 56, legendH = 44;
        const W = left + cols.length * cw + labW + 70, H = top + order.length * rh + legendH;
        const fig = XK.plot.figure(XK.figui.withSize({ width: W, height: H, pad: { left: 0, top: 0, right: 0, bottom: 0 } }, "auto"));
        const lim = 2, NS = "http://www.w3.org/2000/svg";
        const fs = 10;
        // Column labels and the two group bars above the cells.
        cols.forEach((ci, j) => fig.text(headers[ci], { x: left + j * cw + cw / 2, y: top - 8, "font-size": fs - 1, "text-anchor": "start", transform: "rotate(-40 " + (left + j * cw + cw / 2) + " " + (top - 8) + ")", fill: T.ink }));
        fig.add("rect", { x: left, y: top - 4, width: m.i1.length * cw, height: 3, fill: T.accent }, "data");
        fig.add("rect", { x: left + m.i1.length * cw, y: top - 4, width: m.i2.length * cw, height: 3, fill: T.bad }, "data");
        order.forEach((gi, r) => {
          const d = genes[gi], y = top + r * rh;
          z[gi].forEach((v, j) => {
            const cell = fig.add("rect", { x: left + j * cw, y, width: cw - 1, height: rh - 1, fill: XK.deViz.diverging(v, lim) }, "data");
            const t = document.createElementNS(NS, "title"); t.textContent = d.gene + " / " + headers[cols[j]] + ": z = " + v.toFixed(2); cell.appendChild(t);
          });
          const lab = fig.text(d.gene, { x: left + cols.length * cw + 6, y: y + rh * 0.72, "font-size": fs, "font-weight": isHi(d.gene) ? 700 : 400, fill: T.ink });
          if (isHi(d.gene)) fig.add("rect", { x: left - 3, y: y - 1, width: cols.length * cw + 6 + labW, height: rh, fill: "none", stroke: T.ink, "stroke-width": 1.4 }, "data");
          // A wide invisible strip over the row makes the whole row clickable.
          const hit = fig.add("rect", { x: left, y, width: cols.length * cw + labW, height: rh, fill: "#000", "fill-opacity": 0, style: "cursor:pointer", class: "de-hit" }, "data");
          hit.addEventListener("click", () => toggleGene(d.gene));
        });
        // Colour key: z from -2 to +2.
        const ky = top + order.length * rh + 14;
        for (let k = 0; k <= 20; k++) fig.add("rect", { x: left + k * 7, y: ky, width: 7, height: 9, fill: XK.deViz.diverging(-lim + (2 * lim * k) / 20, lim) }, "data");
        fig.text("\u22122", { x: left, y: ky + 21, "font-size": fs - 1, "text-anchor": "middle", fill: T.ink });
        fig.text("0", { x: left + 70, y: ky + 21, "font-size": fs - 1, "text-anchor": "middle", fill: T.ink });
        fig.text("+2", { x: left + 140, y: ky + 21, "font-size": fs - 1, "text-anchor": "middle", fill: T.ink });
        fig.text("Z score per gene", { x: left + 152, y: ky + 8, "font-size": fs - 1, fill: T.ink });
        heatStage.appendChild(fig.svg);
        heatStage.appendChild(h("p", { class: "fig-hint" }, "Genes are ordered by average-linkage hierarchical clustering (Euclidean distance on Z scores); samples stay in group order. The ordering is for reading, not a test. " + genes.length + " of " + results.length + " genes shown."));
      }
      function renderOut() {
        if (!results.length) return;
        const fc = Math.max(0, parseFloat(fcIn.value) || 0), fdr = Math.min(1, Math.max(1e-10, parseFloat(fdrIn.value) || 0.05));
        let up = 0, dn = 0;
        results.forEach(d => { d.st = d.fdr <= fdr && d.log2FC >= fc ? (up++, "Up") : d.fdr <= fdr && d.log2FC <= -fc ? (dn++, "Down") : "NS"; });
        cut = { fc, fdr, up, dn };
        stats.innerHTML = [["Tested", results.length, "inherit"], ["Up", up, T.bad], ["Down", dn, T.accent], ["NS", results.length - up - dn, "inherit"]]
          .map(([l, n, c]) => `<div class="tk-box"><div style="font-size:1.2rem;font-weight:700;color:${c}">${n}</div><div style="font-size:.75rem;opacity:.75">${l}</div></div>`).join("");
        // Drawn with js/lib/plot.js like every other figure on the site, so it exports as SVG and
        // keeps the same axes, type and palette as the rest. It used to be a canvas, which could
        // only ever be a PNG.
        stage.innerHTML = "";
        let mx = Math.max(2, fc + 0.5), my = Math.max(2, -Math.log10(fdr) + 0.5);
        results.forEach(d => { const y = -Math.log10(Math.max(1e-50, d.fdr)); if (Math.abs(d.log2FC) > mx) mx = Math.abs(d.log2FC); if (y > my) my = y; });
        mx = Math.ceil(mx * 11) / 10; my = Math.ceil(my * 11) / 10;
        const fig = XK.plot.figure(XK.figui.withSize({ width: 660, height: 420, xLabel: "log2 fold change", yLabel: "-log10 FDR" }, figSize));
        // A transcriptome-sized cloud gets smaller, more transparent markers so its core stays readable.
        const cloud = fig.cloudStyle(results.length);
        fig.xAxis(-mx, mx); fig.yAxis(0, my); fig.axes();
        for (const x of [fc, -fc]) if (fc > 0) fig.line([[x, 0], [x, my]], { color: T.muted, width: 1, dash: "4 4" });
        const yCut = -Math.log10(fdr);
        if (yCut <= my) fig.line([[-mx, yCut], [mx, yCut]], { color: T.muted, width: 1, dash: "4 4" });
        pts = results.map(d => {
          const y = -Math.log10(Math.max(1e-50, d.fdr));
          const fill = d.st === "Up" ? T.bad : d.st === "Down" ? T.accent : T.muted;
          const sig = d.st !== "NS";
          fig.point(d.log2FC, y, { size: results.length > 150 ? cloud.size * (sig ? 1.4 : 1) : sig ? 4.5 : 3, fill, stroke: "none",
            opacity: sig ? 0.9 : results.length > 150 ? Math.min(0.55, cloud.opacity) : 0.55 });
          // An invisible, larger circle per called gene: it carries the hover title and the click that highlights the gene.
          if (sig || isHi(d.gene) || results.length <= 400) hitCircle(fig, fig.X(d.log2FC), fig.Y(y), d);
          return { ...d, px: fig.X(d.log2FC), py: fig.Y(y) };
        });
        // The ten most significant genes are named; repelLabels keeps the names apart and off the markers.
        const named = results.filter(d => d.st !== "NS").slice(0, 10);
        results.filter(d => isHi(d.gene) && !named.includes(d)).forEach(d => named.push(d));
        named.forEach(d => { if (isHi(d.gene)) fig.add("circle", { cx: fig.X(d.log2FC), cy: fig.Y(-Math.log10(Math.max(1e-50, d.fdr))), r: 6.5, fill: "none", stroke: T.ink, "stroke-width": 1.6 }, "data"); });
        const gfs = Math.min(10, fig.fontSize);
        const laid = XK.plot.repelLabels(named.map(d => ({ x: fig.X(d.log2FC), y: fig.Y(-Math.log10(Math.max(1e-50, d.fdr))), text: d.gene, fontSize: gfs, r: 4 })),
          { left: fig.pad.left, top: fig.pad.top, right: fig.pad.left + fig.plotWidth, bottom: fig.pad.top + fig.plotHeight });
        laid.forEach((bx, i) => {
          if (bx.leader) fig.add("line", { x1: bx.leader.x1, y1: bx.leader.y1, x2: bx.leader.x2, y2: bx.leader.y2, stroke: T.muted, "stroke-width": 0.6 }, "labels");
          fig.text(named[i].gene, { x: bx.tx, y: bx.ty, "font-size": gfs, "font-weight": 600, fill: T.ink });
        });
        // The key sits in the empty lower-right corner of the plot, clear of the up and down genes.
        const lh = fig.fontSize * 1.5;
        fig.legend([{ label: "Up", color: T.bad }, { label: "Down", color: T.accent }, { label: "Not significant", color: T.muted }],
          { align: "right", y: fig.pad.top + fig.plotHeight - 2 * lh - 3 });
        stage.appendChild(fig.svg);
        drawMA(fc);
        drawHeat();
        const m = results.meta || {}, warn = [];
        if (m.n1 < 3 || m.n2 < 3) warn.push("Only " + m.n1 + " vs " + m.n2 + " replicates: with fewer than 3 per group a t test per gene has very little power and unstable p values. Treat the list as exploratory.");
        if (m.dropped) warn.push(m.dropped + " row" + (m.dropped === 1 ? " was" : "s were") + " left out for missing values or too few numbers per group.");
        if (results.length < 200) warn.push("Only " + results.length + " genes tested: Benjamini-Hochberg FDR works best on a whole-transcriptome table. For a small panel read the raw p values too.");
        if (up + dn === 0) warn.push("Nothing passes FDR " + fdr + " and |log2FC| " + fc + ". Loosen a threshold only if it was not chosen in advance.");
        const aEl = XK.benchAlerts(warn); if (aEl) stage.appendChild(aEl);
        const fBar = XK.formulaBar("Welch t test per gene on " + (m.lin ? "log2(x + 1)" : "log-scale") + " values, " + m.n1 + " vs " + m.n2
          + " replicates, Benjamini-Hochberg FDR; thresholds FDR <= " + fdr + ", |log2FC| >= " + fc + ": " + up + " up, " + dn + " down of " + results.length,
          // The numbers Pin baseline compares when a cutoff is changed.
          [{ label: "DEGs", num: up + dn, unit: "DEGs" }, { label: "Up", num: up, unit: "" }, { label: "Down", num: dn, unit: "" }]);
        if (fBar) stage.appendChild(fBar);
        // Copy Methods: the per-gene Welch test and BH step that run() applied, with the cutoffs now set.
        const mRow = XK.methodsCite.row();
        mRow.set(() => XK.methodsCite.build((cite) => ["Differential expression between " + m.n1 + " control and " + m.n2 + " treated samples was tested gene by gene on "
          + (m.lin ? "log2(x + 1)-transformed values" : "values supplied on a log2 scale") + ". The log2 fold change was the difference of group means on that scale, and the "
          + "P value came from a two-sided Welch\u2019s t test (unequal variances) " + cite("welch") + ". P values across all " + results.length + " tested genes were adjusted to control the false discovery rate "
          + "by the Benjamini\u2013Hochberg procedure " + cite("bh") + ". Genes with FDR \u2264 " + fdr + " and |log2 fold change| \u2265 " + fc + " were called up- or down-regulated ("
          + up + " up, " + dn + " down)" + (m.dropped ? "; " + m.dropped + " row" + (m.dropped === 1 ? "" : "s") + " with missing values were left out" : "") + ". "
          + "The input matrix was used as supplied: no library-size normalisation, count-dispersion modelling or batch correction was applied."]));
        stage.appendChild(mRow.el);
        // The significant genes under the current cutoffs, ready for a Venn diagram or an UpSet plot.
        sendHost.textContent = "";
        const which = h("select", { "aria-label": "Genes to send" }, [h("option", { value: "up" }, "Up genes"),
          h("option", { value: "down" }, "Down genes"), h("option", { value: "both" }, "Up and down as two lists")]);
        const build = () => XK.pipeData.fromDE(results, which.value, { fdr, log2FC: fc });
        const row = XK.pipeSendRow([{ target: "venn", label: "Venn diagram", build }, { target: "upset-plot", label: "UpSet plot", build }]);
        row.insertBefore(which, row.children[1]);
        if (up + dn > 0) sendHost.appendChild(row);
        if (up + dn > 0) sendHost.appendChild(gprofilerRow(results));
        tbl.innerHTML = `<table class="tk-tb"><thead><tr><th>Gene</th><th>Status</th><th>Log2FC</th><th>P-val</th><th>FDR</th></tr></thead><tbody>` +
          results.slice(0, 20).map(d => `<tr><td><b>${d.gene}</b></td><td>${d.st}</td><td>${d.log2FC.toFixed(3)}</td><td>${d.pValue.toExponential(2)}</td><td>${d.fdr.toExponential(2)}</td></tr>`).join("") + `</tbody></table>`;
      }
      /** The significant genes (up and down) as one list, one symbol per line, for an enrichment web tool. */
      function degList(rows) { return rows.filter((d) => d.st !== "NS").map((d) => d.gene).join("\n"); }
      function gprofilerRow(rows) {
        const list = degList(rows);
        const n = list ? list.split("\n").length : 0;
        const btn = h("button", { class: "btn btn-ext", type: "button",
          title: "Copies the " + n + " significant gene symbols, then opens g:Profiler (g:GOSt). Paste the list into its query box; Enrichr and DAVID take the same list." },
          "Copy DEGs & open g:Profiler \u2197");
        const msg = h("span", { class: "muted", role: "status" });
        btn.addEventListener("click", async () => {
          // Open first: a window opened after an await can be blocked as a pop-up.
          window.open(XK.seq.gprofilerUrl, "_blank", "noopener,noreferrer");
          let ok = true;
          try { await navigator.clipboard.writeText(list); } catch (_) { ok = false; }
          msg.textContent = ok ? n + " genes copied; paste them into the g:Profiler query box." : "Could not copy; select the genes from the table instead.";
        });
        return h("div", { class: "result-links" }, btn, msg);
      }
      function exportCsv() {
        const csv = "Gene,Status,Log2FC,PValue,FDR\n" + results.map(d => `${d.gene},${d.st},${d.log2FC.toFixed(4)},${d.pValue.toExponential(4)},${d.fdr.toExponential(4)}`).join("\n");
        const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "DE_Results.csv"; a.click();
      }
      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          box.el, hint,
          h("div", { class: "tk-r" }, [h("div", { class: "field" }, [h("label", {}, "Control Cols"), g1In]), h("div", { class: "field" }, [h("label", {}, "Treat Cols"), g2In]), h("div", { class: "field" }, [h("label", {}, "Scale"), scSel])]),
          h("div", { class: "tk-r" }, [h("div", { class: "field" }, [h("label", {}, "|Log2FC| Cutoff"), fcIn]), h("div", { class: "field" }, [h("label", {}, "FDR Cutoff"), fdrIn]), h("button", { class: "btn btn-primary", type: "button", onclick: () => { parse(false); run(); } }, "Run DE Analysis")]),
          err
        ]),
        XK.sampleLoader.bar({ id: "de-analysis",
          load: () => { box.value = demoCSV(); scSel.value = "linear"; parse(true); run(); },
          clear: () => { box.value = ""; err.textContent = ""; resCard.style.display = "none"; },
          tip: "Genes pass both the |log2FC| and FDR cutoffs. This is a quick look; confirm with a count-based model. Export CSV." }),
        resCard,
        h("details", { class: "card method" }, [
          h("summary", {}, "How it's calculated, and when to use something else"),
          h("div", { class: "method-body", html:
            "<p><b>This is a quick look at your data, not a replacement for DESeq2 or edgeR.</b> " +
            "Use it to explore a matrix in seconds and to sanity-check a result. For the analysis that goes into a paper, " +
            "use <a href='https://bioconductor.org/packages/DESeq2/' target='_blank' rel='noopener'>DESeq2</a> or " +
            "<a href='https://bioconductor.org/packages/edgeR/' target='_blank' rel='noopener'>edgeR</a>: they model counts with a " +
            "negative binomial distribution, share information across genes to estimate dispersion, and are far more reliable with the " +
            "three replicates a typical RNA-seq experiment has.</p>" +
            "<p><b>What this tool does:</b> values are log2(x + 1) transformed (unless you say they are already log2). " +
            "For every gene it computes log2 fold change as mean(treated) \u2212 mean(control) on that log scale, a " +
            "Welch's t-test (unequal variances, Welch\u2013Satterthwaite degrees of freedom) for the p-value, and " +
            "Benjamini\u2013Hochberg FDR across all genes. The volcano plot shows log2FC against \u2212log10(FDR).</p>" +
            "<p><b>What it does not do:</b> no library-size or composition normalisation (normalise your matrix first, " +
            "e.g. TPM, FPKM or DESeq2 counts), no dispersion shrinkage, no batch or covariate modelling, and no fold-change shrinkage.</p>" }),
          XK.tourContent.methodsEl(XK.tourContent.DE_METHODS)
        ])
      ]));

      // A link such as "#/de-analysis?data=Gene,C1,...&scale=log2" carries a small matrix (rows split by %0A).
      // The shell applies the named cutoffs and column lists after render, so the run waits one tick.
      const linked = XK.linkParams && XK.linkParams.get && XK.linkParams.get("data");
      if (linked) {
        box.value = linked;
        parse(true);
        setTimeout(() => { parse(false); run(); }, 0);
      }
    }
  });
})(window.XK);
