/* Multi-gene qPCR plate analyzer: paste a raw Ct table, check the technical replicates, normalise to one
   or several reference genes and get 2^(-ddCt) for every target gene in every sample. All maths lives
   in js/lib/qpcr-calc.js; this file is only the screen. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const F = XK.figui, P = XK.plot, C = XK.qpcrCalc;

  const REF_HINT = /^(gapdh|actb|b-?actin|18s|hprt1?|tbp|rpl\w*|rps\w*|ppia|b2m|ef1\w*|pgk1|ubc|ywhaz)$/i;
  const CAL_HINT = /control|ctrl|untreated|vehicle|mock|dmso|wild ?type|^wt$|^nc$/i;
  const hx = (tag, html, attrs) => h(tag, Object.assign({ html }, attrs || {}));
  const fmt = (v, d) => (isFinite(v) ? v.toFixed(d === undefined ? 2 : d) : "n/a");
  const WARN_BG = "background:rgba(214,138,0,.18)", BAD_BG = "background:rgba(200,50,50,.18)";

  XK.registerTool({
    id: "qpcr-plate",
    title: "Multi-gene qPCR plate analyzer",
    symbol: "qM",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "figui", "grid", "datatable", "qpcrcalc"],
    remember: false,
    summary: "Paste a raw Ct table, flag bad replicates, normalise to one or more reference genes and get 2^(-ΔΔCt) for every gene.",
    keywords: "qpcr plate multi gene ct cq quantstudio cfx lightcycler reference genes geometric mean vandesompele ddct pfaffl efficiency technical replicates outlier fold change batch",
    render(root) {
      const store = XK.store("qpcr-plate", { text: C.EXAMPLE, refs: null, calibrator: "", eff: {}, excluded: [],
        look: { yLabel: "Relative expression (fold change)", palette: "bright", legend: true } });
      const st = store.data;
      let parsed = C.parseCtTable(st.text);
      let excluded = new Set(parsed.wells.map((w, i) => (st.excluded.includes(w.line) ? i : -1)).filter((i) => i >= 0));
      let svg = null, lastRes = null;

      // Visual Grid and paste box over one text. Instrument exports with metadata lines or other layouts
      // stay exactly as pasted: the parser in qpcr-calc.js finds its own header.
      const input = XK.dataTable.create({
        name: "qpcr-plate", label: "Raw Ct table", text: st.text, minRows: 8, textRows: 9,
        textPlaceholder: "Paste the exported results from QuantStudio, CFX Maestro or LightCycler",
        columns: [
          { key: "Sample", label: "Sample", type: "text", required: true, placeholder: "Control", aliases: ["samplename", "sampleid", "name"], example: ["Control", "Control"] },
          { key: "Gene", label: "Gene", type: "text", required: true, placeholder: "GAPDH", aliases: ["target", "targetname", "genename", "detector", "detectorname", "assay"], example: ["GAPDH", "GAPDH"] },
          { key: "Ct", label: "Ct", type: "number", required: true, placeholder: "18.2", aliases: ["cq", "cp", "ctvalue", "cqvalue", "crossingpoint", "cyclethreshold"],
            allow: /^(undetermined|undet\.?|n\/?a|nan|no ?ct|no ?cq|none|-+|>\s*\d+)$/i, example: ["18.2", "18.4"] },
        ],
        onChange: () => onText() });
      const setup = h("div");
      const qcBox = h("div", { class: "card" });
      const stage = h("div", { class: "fig-stage" });
      const errorEl = h("p", { class: "fig-error" });
      const readout = h("div", { class: "card" });
      const methodsRow = XK.methodsCite.row();

      function save() { st.excluded = [...excluded].map((i) => parsed.wells[i].line); store.touch(); }

      function onText() {
        st.text = input.value;
        parsed = C.parseCtTable(st.text);
        excluded = new Set();
        const known = new Set(parsed.genes);
        if (!st.refs || !st.refs.some((g) => known.has(g))) {
          const guess = parsed.genes.filter((g) => REF_HINT.test(g));
          st.refs = guess.length ? guess : [];
        } else st.refs = st.refs.filter((g) => known.has(g));
        if (!parsed.samples.includes(st.calibrator)) st.calibrator = parsed.samples.find((s) => CAL_HINT.test(s)) || parsed.samples[0] || "";
        save();
        buildSetup();
        update();
      }

      // Reference genes, calibrator and per-gene efficiency are rebuilt whenever the pasted genes change.
      function buildSetup() {
        setup.textContent = "";
        if (!parsed.genes.length) return;
        const refBox = h("div", { class: "fig-checks" }, parsed.genes.map((g) =>
          F.checkbox(g, (st.refs || []).includes(g), (e) => {
            const on = new Set(st.refs || []);
            if (e.target.checked) on.add(g); else on.delete(g);
            st.refs = parsed.genes.filter((x) => on.has(x));
            store.touch(); update();
          })));
        const calSel = F.select(st.calibrator, parsed.samples, (e) => { st.calibrator = e.target.value; store.touch(); update(); });
        const effs = parsed.genes.map((g) => {
          const inp = h("input", { type: "number", step: "0.01", min: "1.01", max: "3", value: String(st.eff[g] || 2) });
          inp.addEventListener("input", () => { const v = parseFloat(inp.value); if (isFinite(v)) st.eff[g] = v; else delete st.eff[g]; store.touch(); update(); });
          return F.field("Efficiency E " + g, inp);
        });
        setup.append(
          h("div", { class: "field" }, h("span", { class: "fig-label" }, "Reference gene(s)"), refBox,
            h("p", { class: "fig-hint" }, "Tick one gene, or several to normalise to their geometric mean (Vandesompele et al. 2002).")),
          F.field("Calibrator sample", calSel),
          h("details", null, h("summary", null, "Amplification efficiency per gene"),
            h("div", { class: "fig-opts" }, effs),
            h("p", { class: "fig-hint" }, "E = 2.00 means 100% efficiency (plain 2^(-ΔΔCt)). Any other value applies the Pfaffl correction.")));
      }

      function qcAlerts() {
        const groups = C.qcGroups(parsed.wells, excluded);
        const msgs = [];
        for (const g of groups) {
          const where = g.sample + " / " + g.gene;
          if (g.flags.includes("undetermined")) msgs.push({ level: "warn", text: where + ": Undetermined well(s) with no Ct. They are left out of the mean; exclude them to clear this flag." });
          if (g.flags.includes("high")) msgs.push({ level: "warn", text: where + ": Ct above " + C.CT_MAX + ". That is at or past the limit of detection for most assays, so the value is not a measurement." });
          if (g.flags.includes("spread")) msgs.push(where + ": replicate SD " + g.sd.toFixed(2) + " is above " + C.SD_MAX + " (n = " + g.n + "). Look for an outlier well.");
        }
        return { groups, el: XK.benchAlerts(msgs.slice(0, 12).concat(msgs.length > 12 ? ["…and " + (msgs.length - 12) + " more flagged groups."] : [])) };
      }

      function buildQC() {
        qcBox.textContent = "";
        if (!parsed.wells.length) { qcBox.append(h("p", { class: "fig-hint" }, parsed.warnings[0] || "Paste a Ct table to begin.")); return; }
        const sug = C.suggestExclusions(parsed.wells);
        const pending = new Set([...sug.undetermined, ...sug.high, ...sug.outlier].filter((i) => !excluded.has(i)));
        const { el } = qcAlerts();
        const flaggedWell = new Map();
        sug.undetermined.forEach((i) => flaggedWell.set(i, "Undetermined"));
        sug.high.forEach((i) => flaggedWell.set(i, "Ct > " + C.CT_MAX));
        sug.outlier.forEach((i) => flaggedWell.set(i, "Outlier"));
        const excludeBtn = h("button", { type: "button", class: "btn btn-primary" }, "Exclude flagged wells");
        excludeBtn.disabled = pending.size === 0;
        excludeBtn.addEventListener("click", () => { pending.forEach((i) => excluded.add(i)); save(); buildQC(); update(true); });
        const restoreBtn = h("button", { type: "button", class: "btn" }, "Restore all wells");
        restoreBtn.disabled = excluded.size === 0;
        restoreBtn.addEventListener("click", () => { excluded.clear(); save(); buildQC(); update(true); });

        const rows = parsed.wells.map((w, i) => {
          const flag = flaggedWell.get(i);
          const cb = h("input", { type: "checkbox", "aria-label": "Include " + w.sample + " " + w.gene + " well " + (i + 1) });
          cb.checked = !excluded.has(i);
          cb.addEventListener("change", () => { if (cb.checked) excluded.delete(i); else excluded.add(i); save(); buildQC(); update(true); });
          const style = excluded.has(i) ? "opacity:.5;text-decoration:line-through" : flag ? (flag === "Outlier" ? WARN_BG : BAD_BG) : "";
          return h("tr", { style }, h("td", null, cb), h("td", null, w.sample), h("td", null, w.gene),
            h("td", null, w.undetermined ? "Undetermined" : String(w.ct)), h("td", null, excluded.has(i) ? "excluded" : flag || ""));
        });
        qcBox.append(
          h("strong", { style: "display:block;margin-bottom:.4rem" }, "Technical replicate QC"),
          h("p", { class: "fig-hint" }, parsed.wells.length + " wells, " + C.groupWells(parsed.wells).length + " sample/gene groups. Groups with SD above " + C.SD_MAX + ", Undetermined wells and Ct above " + C.CT_MAX + " are flagged."),
          ...(parsed.warnings.length ? [h("p", { class: "fig-hint" }, parsed.warnings.join(" "))] : []),
          el || h("p", { class: "fig-hint" }, "No replicate problems found."),
          h("p", { class: "tally-actions" }, excludeBtn, restoreBtn),
          h("details", null, h("summary", null, "All wells (untick to exclude one)"),
            h("div", { class: "table-wrap", style: "max-height:18rem;overflow:auto" }, h("table", null,
              h("thead", null, h("tr", null, h("th", null, "Use"), h("th", null, "Sample"), h("th", null, "Target"), h("th", null, "Ct"), h("th", null, "Flag"))),
              h("tbody", null, rows)))));
      }

      function update(skipQC) {
        if (!skipQC) buildQC();
        errorEl.textContent = "";
        stage.textContent = ""; readout.textContent = "";
        svg = null; lastRes = null;
        methodsRow.set(() => "");
        if (!parsed.wells.length) { errorEl.textContent = "Paste columns named Sample, Target and Ct to begin, or load the example."; return; }
        const refs = st.refs || [];
        if (!refs.length) { errorEl.textContent = "Tick at least one reference gene."; return; }
        const res = C.analyze(parsed.wells, { refs, calibrator: st.calibrator, efficiency: st.eff, excluded });
        lastRes = res;
        if (!res.targets.length) { errorEl.textContent = "Every gene is ticked as a reference. Leave at least one target gene unticked."; return; }
        const rows = res.rows.filter((r) => isFinite(r.fold));
        if (!rows.length) { errorEl.textContent = (res.skipped[0] || "No result could be calculated.") + " Check the calibrator and the excluded wells."; return; }
        draw(res, rows);
        table(res, rows);
      }

      function draw(res, rows) {
        const v = look.v;
        const samples = [...new Set(rows.map((r) => r.sample))];
        const genes = res.targets.filter((g) => rows.some((r) => r.gene === g));
        const top = Math.max(1, ...rows.map((r) => (isFinite(r.foldHigh) ? r.foldHigh : r.fold))) * 1.1;
        const fig = P.figure(F.figureOpts(v, { xLabel: v.xLabel }));
        fig.xBand(genes, 0.3);
        fig.yAxis(0, top);
        fig.axes({ rotateX: genes.join("").length > 34 });
        const bw = fig.bandWidth() / samples.length;
        samples.forEach((s, si) => {
          const color = fig.colors[si % fig.colors.length];
          genes.forEach((g, gi) => {
            const r = rows.find((x) => x.sample === s && x.gene === g);
            if (!r) return;
            const offset = (si - (samples.length - 1) / 2) * bw;
            fig.rect(gi, 0, r.fold, { fill: color, opacity: 0.88, offset, width: bw * 0.9, radius: 2 });
            if (!r.isCalibrator && r.foldHigh > r.foldLow) fig.errorBar(gi, r.foldLow, r.foldHigh, { offset, cap: bw * 0.18, color: "#1a1a1a" });
          });
        });
        if (v.legend) fig.legend(samples.map((s, i) => ({ label: s, color: fig.colors[i % fig.colors.length] })));
        svg = fig.svg;
        stage.appendChild(fig.svg);
      }

      function table(res, rows) {
        const csvBtn = h("button", { type: "button", class: "btn" }, "Download results CSV");
        csvBtn.addEventListener("click", () => XK.data.download("qpcr-plate-results.csv", C.toCSV(res, st.eff), "text/csv;charset=utf-8"));
        const head = ["Sample", "Gene", "n", "Mean Ct", "Reference Ct", "&Delta;Ct", "&Delta;&Delta;Ct", "Fold change (2<sup>&minus;&Delta;&Delta;Ct</sup>)", "Range"];
        readout.append(
          h("div", { class: "table-wrap" }, h("table", null,
            h("thead", null, h("tr", null, head.map((t) => hx("th", t)))),
            h("tbody", null, rows.map((r) => h("tr", null,
              h("td", null, r.sample), h("td", null, r.gene), h("td", null, String(r.n)), h("td", null, fmt(r.ctMean)),
              h("td", null, fmt(r.refCt)), h("td", null, fmt(r.dCt)), h("td", null, fmt(r.ddCt)),
              h("td", null, fmt(r.fold)), h("td", null, r.isCalibrator ? "calibrator" : fmt(r.foldLow) + " to " + fmt(r.foldHigh))))))),
          h("p", { class: "tally-actions" }, csvBtn),
          XK.pipeSendRow([
            { target: "barplot", label: "Bar plot", build: () => XK.pipeData.fromQpcr(rows, res.calibrator) },
            { target: "heatmap", label: "Heatmap", build: () => XK.pipeData.fromQpcr(rows, res.calibrator) },
            { target: "stat-test", label: "Stat Test (\u0394Ct)", build: () => XK.pipeData.fromQpcrGroups(rows), hint: "A test needs replicates: name the biological replicates with a trailing number (Ctrl_1, Ctrl_2, Treated_1, Treated_2) so they can be grouped." }]));
        const notes = [];
        res.skipped.slice(0, 6).forEach((s) => notes.push("Skipped: " + s));
        const nonStd = Object.entries(st.eff).filter(([g, e]) => e && e !== 2 && parsed.genes.includes(g));
        if (nonStd.length) notes.push("Efficiency-corrected (Pfaffl) for " + nonStd.map(([g, e]) => g + " E = " + e).join(", ") + "; ΔCt and ΔΔCt are in effective cycles.");
        const nEl = XK.benchAlerts(notes);
        if (nEl) readout.appendChild(nEl);
        const first = rows.filter((r) => !r.isCalibrator).slice(0, 8);
        const text = "Reference = " + (res.refs.length > 1 ? "geometric mean of " + res.refs.join(", ") : res.refs[0]) + "; calibrator = " + res.calibrator
          + "; " + first.map((r) => r.sample + " / " + r.gene + ": dCt = " + fmt(r.dCt) + ", ddCt = " + fmt(r.ddCt)
            + ", fold = 2^(-" + fmt(r.ddCt) + ") = " + fmt(r.fold) + "x (range " + fmt(r.foldLow) + "-" + fmt(r.foldHigh) + ")").join("; ")
          + (rows.filter((r) => !r.isCalibrator).length > first.length ? "; ..." : "");
        const fEl = XK.formulaBar(text);
        if (fEl) readout.appendChild(fEl);
        // Copy Methods: the normalisation qpcr-calc.js really applied (efficiency, references, exclusions).
        methodsRow.set(() => XK.methodsCite.build((cite) => {
          const multi = res.refs.length > 1;
          const effs = res.refs.concat(res.targets).filter((g) => st.eff[g] && st.eff[g] !== 2 && st.eff[g] > 1 && st.eff[g] <= 3);
          const effText = effs.length
            ? " Gene-specific amplification efficiencies (" + effs.map((g) => g + " E = " + st.eff[g]).join(", ") + "; E = 2 otherwise) were applied as in the Pfaffl model " + cite("pfaffl") + ", which reduces to 2^\u2212\u0394\u0394Ct when E = 2."
            : " Amplification efficiency was assumed to be 100% (E = 2) for every gene.";
          const refText = multi
            ? "normalised to the geometric mean of the reference genes " + res.refs.join(", ") + " " + cite("vandesompele")
            : "normalised to the reference gene " + res.refs[0];
          return ["Relative expression of " + res.targets.join(", ") + " was calculated from raw Ct values by the comparative Ct (2^\u2212\u0394\u0394Ct) method " + cite("livak")
            + ", " + refText + " and expressed relative to the calibrator sample " + res.calibrator + "." + effText
            + " Technical replicates were averaged" + (excluded.size ? " after excluding " + excluded.size + " flagged or deselected well" + (excluded.size === 1 ? "" : "s") : "") + ". "
            + "Error bars show the fold-change range 2^\u2212(\u0394\u0394Ct \u00b1 s), where s combines the standard deviations of the target and reference technical replicates; "
            + "they are not a statistical test across biological replicates."];
        }));
        readout.appendChild(methodsRow.el);
      }

      const look = F.appearance(st.look, (v) => { st.look = v; store.touch(); update(true); }, { yLabel: "Relative expression (fold change)" });

      const exampleBtn = h("button", { type: "button", class: "btn btn-primary" }, "Load example data");
      exampleBtn.addEventListener("click", () => { input.value = C.EXAMPLE; st.refs = null; st.eff = {}; onText(); });
      const clearBtn = h("button", { type: "button", class: "btn" }, "Clear");
      clearBtn.addEventListener("click", () => { input.value = ""; onText(); });

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            h("div", { class: "fig-field" }, h("span", null, "Raw Ct table"), input.el),
            h("p", { class: "fig-hint" }, "Paste the exported results from QuantStudio, CFX Maestro or LightCycler (tab or comma separated). Columns Sample, Target and Ct (or Cq) are found by their names; a plain three-column list works too."),
            h("p", { class: "tally-actions" }, exampleBtn, clearBtn),
            setup),
          look.el,
        ],
        stage: [stage, F.exportBar(() => svg || h("svg"), "qpcr-plate"), errorEl, qcBox, readout],
      });

      // First load: derive the defaults from the pasted text without wiping what the store restored.
      if (!st.refs) st.refs = parsed.genes.filter((g) => REF_HINT.test(g));
      if (!parsed.samples.includes(st.calibrator)) st.calibrator = parsed.samples.find((s) => CAL_HINT.test(s)) || parsed.samples[0] || "";
      buildSetup();
      update();
    },
  });
})(window.XK);
