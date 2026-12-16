/* Client-side Gene Expression Heatmap Generator (Z-score normalized). */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  function demoHeatmapCSV() {
    const samples = ["Ctrl_1", "Ctrl_2", "Ctrl_3", "Treat_1", "Treat_2", "Treat_3"];
    const genes = [
      ["VEGFA", 12, 14, 11, 88, 95, 91], ["MMP9", 8, 9, 10, 72, 68, 75],
      ["IL6", 15, 13, 16, 110, 102, 118], ["MYC", 22, 25, 20, 96, 89, 94],
      ["HIF1A", 18, 17, 19, 84, 79, 88], ["STAT3", 30, 28, 32, 120, 115, 125],
      ["TP53", 95, 92, 98, 18, 21, 16], ["PTEN", 88, 84, 90, 22, 19, 25],
      ["CDKN1A", 76, 80, 74, 14, 16, 12], ["BAX", 82, 79, 85, 20, 24, 18],
      ["BRCA1", 68, 72, 65, 15, 18, 14], ["FOXO3", 91, 87, 94, 25, 22, 28]
    ];
    return ["Gene," + samples.join(","), ...genes.map(g => g.join(","))].join("\n");
  }

  XK.registerTool({
    id: "heatmap",
    method: "<p>Z-score mode: z = (x &minus; row mean)/row SD (sample SD, n &minus; 1), clipped to &plusmn;2.5. Log mode: log<sub>2</sub>(x + 1). Rows keep the input order; no clustering is applied.</p><p class=\"note\">Scope: a display of what you pasted, not a test; z-scores from fewer than 3 samples are unstable.</p>",
    needs: ["grid", "datatable", "plot"],
    title: "Expression heatmap",
    symbol: "Hm",
    category: "Data & plots",
    summary: "Generate row-scaled Z-score expression heatmaps from CSV/TSV matrices locally in your browser.",
    keywords: "heatmap z-score gene expression rna-seq clustering visualization png",
    render(root) {
      const T = XK.ui.theme();
      let headers = [], rows = [], totalRows = 0, omitted = 0;
      // Gene plus one numeric column per sample ("+ Add sample"); the same text goes in and out through box.value.
      const box = XK.dataTable.create({ name: "heatmap", label: "Expression matrix (genes by samples)", minRows: 6,
        columns: [{ key: "Gene", label: "Gene", type: "text", required: true, placeholder: "GAPDH", aliases: ["genesymbol", "symbol", "geneid", "genename", "id", "feature", "name"], example: ["GAPDH", "ACTB"] }],
        allowDynamicColumns: true, dynamicLabel: "Sample", minDynamic: 2, addLabel: "Add sample",
        dynamicExample: [[9.1, 8.7], [12.4, 12.9]],
        onChange: draw });
      const scaleSel = h("select", { onchange: () => draw() }, [
        h("option", { value: "zscore" }, "Row Z-score (Standardized per gene)"),
        h("option", { value: "log2" }, "Log2(x + 1) raw intensity")
      ]);
      const palSel = h("select", { onchange: () => draw() }, [
        h("option", { value: "bwr" }, "Blue - White - Red (Classic)"),
        h("option", { value: "byg" }, "Blue - Yellow - Red (Viridis-like)")
      ]);
      const err = h("div", { class: "fig-error" }, "");
      const note = XK.dataTable.cleanNote();
      const stage = h("div", { class: "fig-stage" });
      const outCard = h("div", { class: "card", style: "display:none" }, [
        h("div", { class: "tk-r", style: "justify-content:space-between" }, [
          h("strong", {}, "Gene Expression Heatmap"),
          h("button", { class: "btn", type: "button", onclick: () => XK.plot.saveSVG(stage.firstChild, "heatmap.svg") }, "Download SVG"),
          h("button", { class: "btn", type: "button", onclick: () => XK.plot.savePNG(stage.firstChild, "heatmap.png", 3) }, "Download PNG")
        ]),
        note.el,
        h("div", { style: "overflow-x:auto;text-align:center" }, [stage])
      ]);
      function getColor(t, pal) {
        t = Math.max(0, Math.min(1, t));
        if (pal === "byg") {
          if (t < 0.5) {
            const k = t * 2;
            return `rgb(${Math.round(33 + k * 222)},${Math.round(102 + k * 145)},${Math.round(172 - k * 110)})`;
          }
          const k = (t - 0.5) * 2;
          return `rgb(${Math.round(255 - k * 40)},${Math.round(247 - k * 199)},${Math.round(62 - k * 23)})`;
        }
        if (t < 0.5) {
          const k = t * 2;
          return `rgb(${Math.round(33 + k * 222)},${Math.round(102 + k * 153)},${Math.round(172 + k * 83)})`;
        }
        const k = (t - 0.5) * 2;
        return `rgb(${Math.round(255 - k * 40)},${Math.round(255 - k * 207)},${Math.round(255 - k * 216)})`;
      }

      function draw() {
        err.textContent = "";
        const raw = box.value.trim();
        if (!raw) { err.textContent = "Upload a matrix or click Load Demo Data first."; return; }
        const parsed = XK.dataTable.parse(raw);
        if (parsed.length < 2) { note.set(""); err.textContent = "Matrix needs header + at least 1 gene row."; return; }
        // Drop NA rows, all-zero rows and repeated gene names before any log or z-score is taken.
        const cleaned = XK.dataTable.cleanMatrix(parsed, { missing: "row" });
        note.set(cleaned.summary);
        headers = cleaned.header;
        totalRows = cleaned.rows.length;
        omitted = cleaned.report.missingRows + cleaned.report.allZero + cleaned.report.unnamed;
        rows = cleaned.rows.slice(0, 50).filter(r => r.length >= 3);
        if (!rows.length) { err.textContent = headers.length < 3 ? "Invalid matrix format." : "No valid numeric rows found."; return; }

        const samples = headers.slice(1);
        const mode = scaleSel.value, pal = palSel.value;
        const mat = [], genes = [];
        let gMin = Infinity, gMax = -Infinity;

        for (const r of rows) {
          const vals = samples.map((_, i) => parseFloat(r[i + 1]));
          if (vals.some(isNaN)) continue;
          genes.push(r[0]);
          let rowArr = vals;
          if (mode === "zscore") {
            const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
            const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, vals.length - 1)) || 1;
            rowArr = vals.map(v => Math.max(-2.5, Math.min(2.5, (v - mean) / sd)));
          } else {
            rowArr = vals.map(v => Math.log2(Math.max(0, v) + 1));
          }
          rowArr.forEach(v => { if (v < gMin) gMin = v; if (v > gMax) gMax = v; });
          mat.push(rowArr);
        }

        if (!mat.length) { err.textContent = "No valid numeric rows found."; return; }
        if (mode === "zscore") { gMin = -2; gMax = 2; }
        const span = (gMax - gMin) || 1;

        outCard.style.display = "";
        const cellH = Math.max(18, Math.min(32, Math.floor(380 / mat.length)));
        const pad = { t: 75, r: 90, b: 25, l: 110 };
        const gridW = Math.max(240, Math.min(460, samples.length * 55));
        const gridH = mat.length * cellH;
        const cvW = pad.l + gridW + pad.r, cvH = pad.t + gridH + pad.b;

        const surface = XK.plot.svgContext(cvW, cvH);
        const ctx = surface.ctx;
        stage.innerHTML = ""; stage.appendChild(surface.svg);
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cvW, cvH);
        const cw = gridW / samples.length;

        mat.forEach((rowArr, ri) => {
          rowArr.forEach((v, ci) => {
            ctx.fillStyle = getColor((v - gMin) / span, pal);
            ctx.fillRect(pad.l + ci * cw, pad.t + ri * cellH, cw, cellH);
            ctx.strokeStyle = "rgba(255,255,255,0.4)";
            ctx.strokeRect(pad.l + ci * cw, pad.t + ri * cellH, cw, cellH);
          });
          ctx.fillStyle = "#111"; ctx.font = "11px sans-serif"; ctx.textAlign = "right";
          ctx.fillText(genes[ri].slice(0, 14), pad.l - 8, pad.t + ri * cellH + cellH / 2 + 4);
        });

        samples.forEach((s, ci) => {
          ctx.save();
          ctx.translate(pad.l + ci * cw + cw / 2, pad.t - 8);
          ctx.rotate(-Math.PI / 4);
          ctx.fillStyle = "#111"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "left";
          ctx.fillText(s.slice(0, 14), 0, 0);
          ctx.restore();
        });

        const legX = pad.l + gridW + 20, legY = pad.t + 10, legH = 120;
        for (let y = 0; y < legH; y++) {
          ctx.fillStyle = getColor(1 - y / legH, pal);
          ctx.fillRect(legX, legY + y, 14, 1);
        }
        ctx.fillStyle = "#111"; ctx.font = "10px sans-serif"; ctx.textAlign = "left";
        ctx.fillText(gMax.toFixed(1), legX + 18, legY + 8);
        ctx.fillText(((gMax + gMin) / 2).toFixed(1), legX + 18, legY + legH / 2 + 3);
        ctx.fillText(gMin.toFixed(1), legX + 18, legY + legH);

        const total = totalRows, skipped = omitted;
        const warn = [];
        if (total > 50) warn.push("Only the first 50 of " + total + " rows are drawn. Filter to the genes of interest (for example the top differentially expressed ones) before plotting.");
        if (samples.length < 2) warn.push("A single sample column gives a heatmap with nothing to compare across.");
        if (mode === "zscore" && samples.length < 3) warn.push("Row z-scores from fewer than 3 samples are very unstable: a row can only be +1 or -1.");
        const aEl = XK.benchAlerts(warn); if (aEl) stage.appendChild(aEl);
        const mRow = XK.methodsCite.row();
        mRow.set(() => XK.methodsCite.build(() => ["Expression values of " + mat.length + " features across " + samples.length + " samples were "
          + (mode === "zscore" ? "standardised per row to z scores, z = (x \u2212 row mean) / row SD (sample SD, n \u2212 1), clipped to \u00b12.5 and drawn on a fixed \u22122 to +2 colour scale"
            : "log2(x + 1)-transformed and drawn on a single colour scale spanning the observed range")
          + ". Rows are shown in the order of the input table (no clustering was applied)"
          + (total > 50 ? ", and only the first 50 of " + total + " rows were drawn" : "") + (skipped > 0 ? "; " + skipped + " row" + (skipped === 1 ? "" : "s") + " with missing values or all zeros were omitted" : "") + "."]));
        stage.appendChild(mRow.el);
        const fBar = XK.formulaBar(mat.length + " genes x " + samples.length + " samples; " + (mode === "zscore"
          ? "row z-score = (x - row mean) / row SD, clipped to +/-2.5" : "log2(x + 1)") + "; palette " + pal); if (fBar) stage.appendChild(fBar);
      }

      // A fold-change matrix sent from the qPCR plate analyzer (XK.sendTo): fill the grid, then plot it.
      const piped = XK.consumePipe("heatmap", root), matrix = piped && XK.pipeData.heatmapMatrix(piped.payload);
      if (matrix) { box.setMatrix(matrix); scaleSel.value = "zscore"; }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          h("div", { class: "tk-r" }, [
            h("button", { class: "btn", type: "button", onclick: () => { box.value = demoHeatmapCSV(); draw(); } }, "Load Demo Matrix")
          ]),
          box.el,
          h("div", { class: "tk-r", style: "margin-top:.75rem" }, [
            h("div", { class: "field" }, [h("label", {}, "Scaling"), scaleSel]),
            h("div", { class: "field" }, [h("label", {}, "Color Palette"), palSel]),
            h("button", { class: "btn btn-primary", type: "button", onclick: () => draw() }, "Plot Heatmap")
          ]),
          err
        ]),
        outCard
      ]));
      if (matrix) draw();
    }
  });
})(window.XK);
