/* Client-side Principal Component Analysis (PCA) for sample clustering. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  function demoPcaCSV() {
    const header = "Gene,Control_1,Control_2,Control_3,DrugA_1,DrugA_2,DrugA_3,DrugB_1,DrugB_2,DrugB_3";
    const rows = [header];
    let s = 77;
    const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const nrm = (m, sd) => Math.max(0.1, m + sd * Math.sqrt(-2 * Math.log(Math.max(1e-6, rnd()))) * Math.cos(2 * Math.PI * rnd())).toFixed(2);
    for (let i = 1; i <= 60; i++) {
      const c = 40 + (i % 8) * 12;
      const dA = i <= 25 ? c * 2.8 : c * 0.9;
      const dB = i > 35 ? c * 3.1 : (i <= 15 ? c * 0.4 : c * 1.1);
      rows.push(`Gene_${i},${nrm(c,4)},${nrm(c,4)},${nrm(c,4)},${nrm(dA,6)},${nrm(dA,6)},${nrm(dA,6)},${nrm(dB,6)},${nrm(dB,6)},${nrm(dB,6)}`);
    }
    return rows.join("\n");
  }

  XK.registerTool({
    id: "pca",
    method: "<p>Each feature (row) is centred across samples (after optional log<sub>2</sub>(x + 1)), the sample covariance of the centred rows is built, and its eigenvectors are found with the Jacobi method; PC scores are the projections and % variance = eigenvalue / sum of eigenvalues.</p><p class=\"note\">Scope: unsupervised and unscaled, so high-variance features dominate; with few samples a pattern can come from one sample.</p>",
    needs: ["grid", "datatable", "stats", "plot", "figui"],
    title: "PCA analysis",
    symbol: "PC",
    category: "Proteins, Assays & Plots",
    summary: "Run Principal Component Analysis (PC1 vs PC2) on expression matrices to visualize sample clustering.",
    keywords: "pca principal component analysis rna-seq sample clustering qc scatter plot",
    render(root) {
      const T = XK.ui.theme();
      const fileIn = h("input", { type: "file", accept: ".csv,.tsv,.txt", style: "display:none", onchange: e => {
        const f = e.target.files[0]; if (!f) return;
        const rd = new FileReader(); rd.onload = ev => { box.value = ev.target.result; runPCA(); }; rd.readAsText(f);
      }});
      // A spreadsheet rather than a wall of text; the same CSV goes in and out through box.value.
      const box = XK.dataTable.create({ name: "pca", label: "Expression matrix (features by samples)", minRows: 6,
        columns: [{ key: "Feature", label: "Feature", type: "text", required: true, placeholder: "GAPDH", aliases: ["gene", "genesymbol", "symbol", "geneid", "genename", "id", "name"], example: ["GAPDH", "ACTB"] }],
        allowDynamicColumns: true, dynamicLabel: "Sample", dynamicName: (i) => (i === 1 ? "Ctrl_1" : i === 2 ? "Treat_1" : "Sample_" + i), minDynamic: 2, addLabel: "Add sample",
        dynamicExample: [[9.1, 8.7], [12.4, 12.9]],
        onChange: runPCA });
      const logSel = h("select", { onchange: () => runPCA() }, [
        h("option", { value: "log2" }, "Apply log2(x + 1) transform first"),
        h("option", { value: "raw" }, "Use raw / already log-transformed values")
      ]);
      // Label mode: Smart repels labels with thin leader lines, Hover shows a name on pointing, Off hides them.
      let labelMode = "smart", labelUserSet = false, lastN = 0;
      const modeSel = h("select", { "data-no-remember": "", "aria-label": "Labels", onchange: () => { labelMode = modeSel.value; labelUserSet = true; runPCA(); } },
        [["smart", "Smart"], ["hover", "Hover"], ["off", "Off"]].map(([v, t]) => h("option", { value: v }, t)));
      let source = null;
      let figSize = "auto";
      const sizeSel = XK.figui.sizePicker(figSize, (v) => { figSize = v; runPCA(); });
      const err = h("div", { class: "fig-error" }, "");
      const note = XK.dataTable.cleanNote();
      const stage = h("div", { class: "fig-stage" });
      const outCard = h("div", { class: "card", style: "display:none" }, [
        h("div", { class: "tk-r", style: "justify-content:space-between" }, [
          h("strong", {}, "PCA Scatter Plot (PC1 vs PC2)"),
          h("label", { class: "pca-labels" }, "Labels:", modeSel),
          h("label", { class: "pca-labels" }, "Figure size:", sizeSel)
        ]),
        note.el,
        h("div", { style: "overflow-x:auto;text-align:center" }, [stage]),
        XK.figui.exportBar(() => stage.querySelector("svg"), "pca", [], { source: () => source })
      ]);
      function runPCA() {
        err.textContent = "";
        const raw = box.value.trim();
        if (!raw) { err.textContent = "Upload a CSV/TSV file or click Try Sample Data first."; return; }
        const parsed = XK.dataTable.parse(raw);
        if (parsed.length < 4) { note.set(""); err.textContent = "Need header + at least 3 feature rows."; return; }
        const samples = parsed[0].slice(1).map(s => String(s).trim());
        const nS = samples.length;
        if (nS < 3) { note.set(""); err.textContent = "PCA requires at least 3 sample columns."; return; }

        const useLog = logSel.value === "log2";
        // NA rows, all-zero rows and repeated feature names are removed first, so log2 and the covariance stay finite.
        const cleaned = XK.dataTable.cleanMatrix(parsed, { missing: "row", noun: "feature" });
        const features = [];
        let negatives = 0;
        for (const r of cleaned.rows) {
          const parts = r.slice(1).map(Number);
          if (parts.some(v => v < 0)) negatives++;
          const row = useLog ? parts.map(v => Math.log2(Math.max(0, v) + 1)) : parts;
          const mean = row.reduce((a, b) => a + b, 0) / nS;
          const centered = row.map(v => v - mean);
          if (centered.some(v => Math.abs(v) > 1e-9)) features.push(centered);;
        }
        note.set(cleaned.summary);
        if (features.length < 2) { err.textContent = "Not enough variable features for PCA."; return; }

        // The decomposition is XK.stats.pca, checked against numpy.linalg.eigh: it centres each
        // feature, builds the sample-by-sample Gram matrix and takes every component at once by
        // Jacobi rotation. The power iteration with deflation that used to live here agreed to
        // about one part in ten million, which rounds to the same figure on screen but is not a
        // thing to keep two copies of.
        const res = XK.stats.pca(features, { components: 2, center: false });
        const pc1 = res.points.map((pt) => pt[0]);
        const pc2 = res.points.map((pt) => pt[1]);
        const var1 = res.components[0].explained.toFixed(1);
        const var2 = res.components[1].explained.toFixed(1);

        outCard.style.display = "";
        // js/lib/plot.js, so the plot exports as SVG and matches the rest of the site.
        stage.innerHTML = "";
        const maxX = Math.max(1e-3, ...pc1.map(Math.abs)) * 1.25;
        const maxY = Math.max(1e-3, ...pc2.map(Math.abs)) * 1.25;
        const fig = XK.plot.figure(XK.figui.withSize({ width: 640, height: 440, title: "PCA (PC1 vs PC2)",
          xLabel: `PC1 (${var1}% of variance)`, yLabel: `PC2 (${var2}%)` }, figSize));
        // Many samples (single-cell, large cohorts): density-aware markers instead of a solid blob.
        const cloud = nS > 60 ? fig.cloudStyle(nS) : null;
        fig.xAxis(-maxX, maxX); fig.yAxis(-maxY, maxY); fig.axes();
        // The origin, so a reader can see which side of the mean each sample falls.
        fig.line([[-maxX, 0], [maxX, 0]], { color: T.line, width: 1, dash: "4 4" });
        fig.line([[0, -maxY], [0, maxY]], { color: T.line, width: 1, dash: "4 4" });
        const palette = fig.colors;
        // More than 25 samples crowd the plot, so names go to hover unless the user chose a mode.
        if (!labelUserSet && nS !== lastN) { labelMode = nS > 25 ? "hover" : "smart"; modeSel.value = labelMode; }
        lastN = nS;
        const fs = Math.min(11, fig.fontSize), NSV = "http://www.w3.org/2000/svg";
        const pts = samples.map((name, i) => ({ x: fig.X(pc1[i]), y: fig.Y(pc2[i]), text: name, fontSize: fs, r: 6 }));
        samples.forEach((name, i) => {
          fig.point(pc1[i], pc2[i], { size: cloud ? cloud.size : 6, fill: palette[i % palette.length], stroke: cloud ? "none" : "#fff", strokeWidth: 1.5, opacity: cloud ? cloud.opacity : 1 });
          const dot = fig.layers.data.lastChild;
          const tip = document.createElementNS(NSV, "title");
          tip.textContent = `${name}: PC1 ${pc1[i].toFixed(2)}, PC2 ${pc2[i].toFixed(2)}`;
          dot.appendChild(tip);
          if (labelMode === "hover") {
            // A halo-backed label that appears while the pointer is on its point; hidden in exports.
            const t = fig.text(`${name} (${pc1[i].toFixed(2)}, ${pc2[i].toFixed(2)})`, { x: pts[i].x + 9, y: pts[i].y - 9, "font-size": fs + 1,
              "font-weight": 600, fill: T.ink, stroke: "#fff", "stroke-width": 3, "paint-order": "stroke", visibility: "hidden", "pointer-events": "none" });
            if (pts[i].x > fig.opts.width * 0.7) { t.setAttribute("text-anchor", "end"); t.setAttribute("x", pts[i].x - 9); }
            dot.addEventListener("mouseenter", () => { t.setAttribute("visibility", "visible"); dot.setAttribute("r", 8); });
            dot.addEventListener("mouseleave", () => { t.setAttribute("visibility", "hidden"); dot.setAttribute("r", 6); });
          }
        });
        if (labelMode === "smart") {
          const L = fig.pad.left, Tp = fig.pad.top;
          const laid = XK.plot.repelLabels(pts, { left: L, top: Tp, right: L + fig.plotWidth, bottom: Tp + fig.plotHeight });
          laid.forEach((b, i) => {
            if (b.leader) fig.add("line", { x1: b.leader.x1, y1: b.leader.y1, x2: b.leader.x2, y2: b.leader.y2,
              stroke: T.muted || "#8a8f98", "stroke-width": 0.6 }, "labels");
            fig.text(samples[i], { x: b.tx, y: b.ty, "font-size": fs, fill: T.ink });
          });
        }
        stage.appendChild(fig.svg);
        source = {
          what: "Principal component analysis of " + features.length + " features across " + nS + " samples (" + (useLog ? "log2(x + 1)" : "untransformed")
            + ", mean-centred per feature): each point is one sample, PC1 " + var1 + "% and PC2 " + var2 + "% of the variance.",
          comments: ["PC1 explains " + var1 + "% and PC2 " + var2 + "% of the variance."],
          columns: ["Sample", "PC1", "PC2"], rows: samples.map((nm, i) => [nm, pc1[i], pc2[i]]),
          nText: "n = " + nS + " samples.",
        };
        const warn = [];
        if (nS < 6) warn.push("Only " + nS + " samples: a PCA on so few points can be driven by one sample, so confirm any pattern with more replicates.");
        if (res.components[0].explained + res.components[1].explained < 40) warn.push("PC1 and PC2 together explain only " + (res.components[0].explained + res.components[1].explained).toFixed(1) + "% of the variance: the plot hides most of the structure in the data.");
        if (useLog && negatives) warn.push(negatives + " row" + (negatives === 1 ? " has" : "s have") + " negative values, which log2(x+1) clips to 0. Choose 'no transform' if the data are already log-scaled.");
        const aEl = XK.benchAlerts(warn); if (aEl) stage.appendChild(aEl);
        const fBar = XK.formulaBar("PCA of " + features.length + " features x " + nS + " samples (" + (useLog ? "log2(x+1)" : "untransformed")
          + ", mean-centred); PC1 " + var1 + "%, PC2 " + var2 + "% of variance"); if (fBar) stage.appendChild(fBar);
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          h("div", { class: "tk-r" }, [
            fileIn,
            h("button", { class: "btn", type: "button", onclick: () => fileIn.click() }, "Upload CSV/TSV")
          ]),
          box.el,
          h("div", { class: "tk-r", style: "margin-top:.75rem" }, [
            logSel,
            h("button", { class: "btn btn-primary", type: "button", onclick: () => runPCA() }, "Run PCA")
          ]),
          err
        ]),
        XK.sampleLoader.bar({ id: "pca", load: () => { box.value = demoPcaCSV(); logSel.value = "log2"; runPCA(); },
          clear: () => { box.value = ""; err.textContent = ""; outCard.style.display = "none"; },
          tip: "Close samples have similar profiles; low PC1 and PC2 percentages mean the plot hides structure. Export SVG or PNG." }),
        outCard
      ]));
    }
  });
})(window.XK);
