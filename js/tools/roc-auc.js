/* Diagnostic ROC curve and cutoff analyzer: the empirical ROC curve, AUC with a DeLong and a Hanley-McNeil interval,
   a rank test of AUC = 0.5, the Youden-optimal cutoff and a live 2 x 2 table (sensitivity, specificity, predictive values,
   likelihood ratios and Fisher's exact test) at any cutoff. The maths lives in js/lib/roc.js and is checked against
   scikit-learn and SciPy in tests/survival-roc.test.js. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  // Simulated example: a biomarker that is higher in cases. Values are rounded to one decimal.
  const SAMPLE = "Control\tCase\n4.1\t6.8\n5.2\t5.9\n3.8\t7.4\n6.0\t8.1\n4.7\t6.2\n5.5\t9.0\n3.2\t7.7\n4.9\t5.1\n5.8\t8.6\n4.4\t6.9\n6.3\t7.2\n3.9\t8.8\n5.0\t4.8\n4.6\t7.9\n5.7\t6.5\n4.2\t9.4\n5.3\t7.0\n3.6\t6.1\n4.8\t8.3\n5.1\t5.7\n6.6\t\n4.3\t\n5.4\t\n3.5\t";

  XK.registerTool({
    id: "roc-auc",
    method: "<p>The ROC curve plots sensitivity against 1 &minus; specificity at every observed value used as a cutoff; the cutoff rule is &ldquo;value at or above the cutoff is positive&rdquo; (or at or below, if lower values indicate cases). The area under the curve is the trapezoidal area, equal to the Mann&ndash;Whitney U statistic divided by the number of case&ndash;control pairs. Its standard error is DeLong&rsquo;s, from the placement values of each subject, and Hanley and McNeil&rsquo;s formula is shown for comparison. The P value tests AUC = 0.5 with the tie-corrected Mann&ndash;Whitney statistic. The optimal cutoff maximises Youden&rsquo;s J = sensitivity + specificity &minus; 1, and the 2 &times; 2 table at any cutoff gives sensitivity, specificity (Wilson intervals), predictive values, likelihood ratios and Fisher&rsquo;s exact P.</p><p class=\"note\">Scope: a cutoff chosen on the same data it is scored on is optimistic, so confirm it in new samples. Predictive values depend on prevalence; the sample&rsquo;s own case fraction is used unless you enter one. Comparing two correlated curves and covariate-adjusted ROC analysis are not included.</p>",
    title: "ROC Curve & AUC Analyzer",
    symbol: "Ro",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "stats", "biostats", "roc", "figui", "grid", "datatable"],
    remember: false,
    summary: "Draws a ROC curve, reports AUC with DeLong confidence interval and the Youden cutoff, and gives a live confusion matrix at any threshold.",
    keywords: "roc curve auc area under curve receiver operating characteristic sensitivity specificity youden index optimal cutoff threshold biomarker diagnostic delong hanley mcneil confusion matrix ppv npv likelihood ratio fisher exact flow cytometry plate reader classifier",
    render(root) {
      const F = XK.figui, P = XK.plot, R = XK.roc, B = XK.biostats, PD = XK.pipeData;
      const store = XK.store("roc-auc", {
        data: SAMPLE, sample: true, neg: "", pos: "", direction: "higher", cutoff: null, prevalence: "", method: "delong",
        look: { yLabel: "Sensitivity", xLabel: "1 \u2212 Specificity", palette: "okabe", legend: false, size: "sq" },
      });
      const st = store.data;

      const stage = h("div", { class: "fig-stage" });
      const readout = h("div", { class: "card" });
      const errorEl = h("p", { class: "fig-error" });
      const methodsRow = XK.methodsCite.row();
      let source = null;

      const dataField = XK.dataTable.create({ name: "roc-auc", label: "Values (one column per group)", text: st.data, minRows: 8,
        allowDynamicColumns: true, dynamicLabel: "Group", dynamicName: (i) => (i === 1 ? "Control" : i === 2 ? "Case" : "Group " + i), minDynamic: 2, addLabel: "Add group",
        dynamicExample: [[4.1, 6.8], [5.2, 5.9]],
        onChange: () => { st.data = dataField.value; st.sample = false; store.touch(); draw(); } });

      const upd = (key, after) => (e) => { st[key] = e.target.value; if (after) after(); store.touch(); draw(); };
      const negSel = F.select(st.neg, [{ value: "", label: "First column" }], upd("neg"));
      const posSel = F.select(st.pos, [{ value: "", label: "Second column" }], upd("pos"));
      const dirSel = F.select(st.direction, [{ value: "higher", label: "Higher values indicate cases" }, { value: "lower", label: "Lower values indicate cases" }], upd("direction", () => { st.cutoff = null; }));
      const prevIn = F.textInput(st.prevalence, "sample", upd("prevalence"));
      const datasetSel = F.select("0", [{ value: "0", label: "" }], (e) => applyDataset(+e.target.value));
      const datasetField = h("div", { class: "fig-opts" }, F.field("Imported dataset", datasetSel));
      datasetField.style.display = "none";
      const importNote = h("p", { class: "fig-hint" });
      importNote.style.display = "none";

      const slider = F.slider("Cutoff", { min: 0, max: 1, step: 0.01, value: 0.5, format: (x) => String(+x.toPrecision(5)),
        onChange: (x) => { st.cutoff = x; store.touch(); draw(); } });
      const autoBtn = h("button", { type: "button", class: "btn" }, "Use Youden optimum");
      autoBtn.addEventListener("click", () => { st.cutoff = null; store.touch(); draw(); });
      const setValues = (text, isSample) => { st.data = text; st.sample = isSample; st.neg = ""; st.pos = ""; st.cutoff = null; dataField.value = text; store.touch(); draw(); };

      const look = F.appearance(st.look, (v) => { st.look = v; store.touch(); draw(); }, { yLabel: "Sensitivity", xLabel: "1 \u2212 Specificity", noLegend: true });

      // ---- data sent from the FCS, qPCR plate, plate reader and densitometry tools ----
      let imported = null;
      function applyDataset(i) {
        if (!imported) return;
        const ds = imported.datasets[i], m = PD.groupsMatrix(ds);
        if (!m) return;
        dataField.setMatrix(m);
        st.data = dataField.value; st.sample = false; st.neg = ""; st.pos = ""; st.cutoff = null; store.touch();
        importNote.textContent = (imported.note || "") + (ds.note ? " " + ds.note : "") + (ds.unit ? " Values are in " + ds.unit + "." : "") + " Choose which column is the control and which the case group.";
        importNote.style.display = "";
        draw();
      }
      const piped = XK.consumePipe("roc-auc", root);
      if (piped && piped.payload && piped.payload.kind === "group-values" && piped.payload.datasets && piped.payload.datasets.length) {
        imported = piped.payload;
        const first = imported.datasets[0];
        dataField.setMatrix(PD.groupsMatrix(first));
        st.data = dataField.value; st.sample = false; st.neg = ""; st.pos = ""; st.cutoff = null; store.touch();
        datasetSel.textContent = "";
        imported.datasets.forEach((d, i) => datasetSel.appendChild(h("option", { value: String(i) }, d.label)));
        datasetField.style.display = imported.datasets.length < 2 ? "none" : "";
        importNote.textContent = (imported.note || "") + (first.note ? " " + first.note : "") + (first.unit ? " Values are in " + first.unit + "." : "") + " Choose which column is the control and which the case group.";
        importNote.style.display = "";
      }

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            datasetField, importNote,
            h("div", { class: "field" }, h("label", null, "Data"), dataField.el),
            h("p", { class: "fig-hint" }, "One column per group, with the group name on the first line. Pick which column holds the controls (negatives) and which the cases (positives). The sample is simulated."),
            h("div", { class: "fig-opts" }, F.field("Control / negative", negSel), F.field("Case / positive", posSel), F.field("Direction", dirSel), F.field("Prevalence for PPV and NPV (%)", prevIn)),
            slider.el, h("div", { class: "result-actions" }, autoBtn)),
          look.el,
        ],
        stage: [stage, F.exportBar(() => stage.firstChild, "roc-curve", [], { source: () => source }), errorEl, readout],
        sample: { id: "roc-auc", load: () => setValues(SAMPLE, true), clear: () => setValues("", false),
          tip: "AUC 0.5 is chance, 1.0 is perfect. The marked cutoff was chosen on this data, so it is optimistic. Export as SVG or PNG." },
      });

      const fmt = (v, d) => (isFinite(v) ? (+v.toFixed(d === undefined ? 3 : d)).toString() : "\u2014");
      const pv = (p) => B.fmtP(p).replace(/^P\s*=\s*/, "").replace(/^P\s*/, "");
      const pc = (v) => (isFinite(v) ? (v * 100).toFixed(1) + "%" : "\u2014");
      const tbl = (head, rows) => h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, head.map((t) => h("th", null, t)))),
        h("tbody", null, rows.map((r) => h("tr", null, r.map((c) => h("td", null, c)))))));
      const SCOPE = "a cutoff chosen on the data it is scored on is optimistic, so confirm it in new samples; predictive values change with prevalence; the DeLong interval is a normal approximation and is unreliable with fewer than about 10 values per group or an AUC near 1.";

      function draw() {
        errorEl.textContent = ""; stage.textContent = ""; readout.textContent = "";
        source = null; methodsRow.set(() => "");
        const parsed = F.columnGroups(st.data);
        const names = parsed.names.map((n, i) => String(n || "Group " + (i + 1)));
        const usable = names.map((n, i) => i).filter((i) => parsed.groups[i] && parsed.groups[i].length);
        // The group menus follow the column names.
        const want = ["", ...usable.map((i) => names[i])];
        if (String(Array.from(negSel.options).map((o) => o.value)) !== String(want)) {
          for (const [sel, lab] of [[negSel, "First column"], [posSel, "Second column"]]) {
            sel.textContent = "";
            sel.appendChild(h("option", { value: "" }, lab));
            usable.forEach((i) => sel.appendChild(h("option", { value: names[i] }, names[i])));
          }
        }
        negSel.value = usable.some((i) => names[i] === st.neg) ? st.neg : ""; posSel.value = usable.some((i) => names[i] === st.pos) ? st.pos : "";
        if (usable.length < 2) { errorEl.textContent = "Paste at least two columns of numbers: the controls and the cases."; return; }
        const iNeg = usable.find((i) => names[i] === st.neg) !== undefined ? usable.find((i) => names[i] === st.neg) : usable[0];
        let iPos = usable.find((i) => names[i] === st.pos);
        if (iPos === undefined) iPos = usable.find((i) => i !== iNeg);
        if (iPos === iNeg) { errorEl.textContent = "Choose two different columns for the controls and the cases."; return; }
        const neg = parsed.groups[iNeg], pos = parsed.groups[iPos];
        const dir = st.direction;
        const res = R.analyze(neg, pos, { direction: dir });
        const all = neg.concat(pos), lo = Math.min(...all), hi = Math.max(...all);
        slider.input.min = String(lo); slider.input.max = String(hi); slider.input.step = String((hi - lo) / 400 || 1);
        const cut = st.cutoff !== null && isFinite(st.cutoff) ? Math.min(hi, Math.max(lo, st.cutoff)) : res.youden.cutoff;
        slider.set(cut); slider.disabled(false);
        const prevPct = parseFloat(st.prevalence);
        const conf = R.confusion(neg, pos, cut, { direction: dir, prevalence: prevPct > 0 && prevPct < 100 ? prevPct / 100 : undefined });
        const ge = dir === "lower" ? "\u2264" : "\u2265";
        const isOpt = st.cutoff === null || cut === res.youden.cutoff;

        // ---- figure ----
        const v = look.v;
        const fig = P.figure(F.figureOpts(v, { xLabel: v.xLabel, yLabel: v.yLabel }));
        fig.xAxis(0, 1, "linear", { exact: true, tickCount: 6 }); fig.yAxis(0, 1, "linear", { exact: true, tickCount: 6 }); fig.axes();
        const fs = fig.fontSize, c0 = fig.colors[0], c1 = fig.colors[1 % fig.colors.length];
        fig.line([[0, 0], [1, 1]], { color: "#8a8a90", dash: "5 4", width: 1 });
        fig.line(res.points.map((p) => [p.fpr, p.sens]), { color: c0, width: 2.4 });
        fig.point(res.youden.fp / res.n, res.youden.sens, { size: 5.2, fill: c1, stroke: "#ffffff", strokeWidth: 1.2, shape: "diamond" });
        if (!isOpt) fig.point(1 - conf.spec, conf.sens, { size: 5, fill: "#ffffff", stroke: "#1a1a1a", strokeWidth: 1.6 });
        const aucLabel = "AUC = " + fmt(res.auc, 3) + " (95% CI " + fmt(res.delong.lo, 3) + "\u2013" + fmt(res.delong.hi, 3) + ")";
        fig.text(aucLabel, { x: fig.pad.left + fig.plotWidth - fs * 0.6, y: fig.pad.top + fig.plotHeight - fs * 2.2, "text-anchor": "end", "font-size": fs, "font-weight": 600, "data-role": "annotation" });
        fig.text("Youden cutoff " + ge + " " + fmt(res.youden.cutoff, 4), { x: fig.pad.left + fig.plotWidth - fs * 0.6, y: fig.pad.top + fig.plotHeight - fs * 0.7, "text-anchor": "end", "font-size": fs * 0.9, fill: XK.plot.readableInk(c1), "data-role": "annotation" });
        stage.appendChild(fig.svg);

        // ---- source data ----
        source = {
          what: "The curve joins one point per observed value used as a cutoff; the dashed line is chance (AUC 0.5) and the diamond marks the Youden-optimal cutoff.",
          groups: [{ name: names[iNeg], n: neg.length, values: [] }, { name: names[iPos], n: pos.length, values: [] }],
          testText: "AUC was tested against 0.5 with the Mann\u2013Whitney test.",
          columns: ["Cutoff", "Sensitivity", "Specificity", "One_minus_specificity", "True_positives", "False_positives", "Youden_J"],
          rows: res.points.map((p) => [p.cutoff === null ? "none" : p.cutoff, p.sens, p.spec, p.fpr, p.tp, p.fp, p.j]),
          comments: ["Control: " + names[iNeg] + " (n = " + neg.length + "); case: " + names[iPos] + " (n = " + pos.length + "); " + (dir === "lower" ? "lower" : "higher") + " values indicate cases; rule: value " + ge + " cutoff is positive.",
            aucLabel + "; DeLong SE " + fmt(res.delong.se, 4) + "; Hanley-McNeil 95% CI " + fmt(res.hanley.lo, 3) + "-" + fmt(res.hanley.hi, 3) + "; " + B.fmtP(res.p) + " (AUC = 0.5)",
            "Youden optimum: cutoff " + fmt(res.youden.cutoff, 4) + ", sensitivity " + fmt(res.youden.sens, 3) + ", specificity " + fmt(res.youden.spec, 3) + ", J = " + fmt(res.youden.j, 3),
            st.sample && st.data === SAMPLE ? "Simulated sample data." : ""].filter(Boolean),
        };

        // ---- readout ----
        readout.appendChild(h("h3", null, "1. Area under the curve"));
        readout.appendChild(tbl(["AUC", "DeLong SE", "95% CI (DeLong)", "95% CI (Hanley\u2013McNeil)", "P (AUC = 0.5)"],
          [[fmt(res.auc, 3) + " (" + R.describeAuc(res.auc) + ")", fmt(res.delong.se, 4), fmt(res.delong.lo, 3) + " to " + fmt(res.delong.hi, 3), fmt(res.hanley.lo, 3) + " to " + fmt(res.hanley.hi, 3), pv(res.p)]]));
        const warn = [];
        if (res.auc < 0.5) warn.push("The AUC is below 0.5 with these settings: the cases have lower values than the controls. Switch the direction, or check that the columns are the right way round.");
        if (neg.length < 10 || pos.length < 10) warn.push("With fewer than 10 values in a group (" + neg.length + " controls, " + pos.length + " cases) the intervals are unreliable and the optimal cutoff will not hold up in new samples.");
        if (res.auc === 1 || res.auc === 0) warn.push("The groups do not overlap, so the DeLong interval collapses to a point; read that as \u201cperfect in this sample\u201d, not as certainty.");
        const wEl = XK.benchAlerts(warn); if (wEl) readout.appendChild(wEl);
        const pairName = names[iPos] + " vs " + names[iNeg];
        readout.appendChild(h("div", { class: "tube-save-row" },
          h("span", null, "AUC ", h("b", null, fmt(res.auc, 3)), XK.tubes.saveButton({ name: "AUC " + pairName, value: res.auc, unit: "AUC", toolId: "roc-auc" })),
          h("span", null, "Youden cutoff ", h("b", null, ge + " " + fmt(res.youden.cutoff, 4)), XK.tubes.saveButton({ name: "Cutoff " + pairName, value: res.youden.cutoff, unit: "a.u.", toolId: "roc-auc" }))));
        readout.appendChild(h("h3", null, "2. Optimal cutoff (Youden)"));
        readout.appendChild(h("p", null, "Positive when the value is " + ge + " " + fmt(res.youden.cutoff, 4) + ": sensitivity " + pc(res.youden.sens) + ", specificity " + pc(res.youden.spec) + ", J = " + fmt(res.youden.j, 3) + ". Where several cutoffs share the highest J, the strictest is shown."));
        readout.appendChild(h("h3", null, "3. Confusion matrix at cutoff " + ge + " " + fmt(cut, 4) + (isOpt ? " (Youden optimum)" : "")));
        readout.appendChild(tbl(["", "Test positive", "Test negative", "Total"], [["Case group: " + names[iPos], String(conf.tp), String(conf.fn), String(conf.m)], ["Control group: " + names[iNeg], String(conf.fp), String(conf.tn), String(conf.n)]]));
        readout.appendChild(tbl(["Metric", "Value", "95% CI"], [
          ["Sensitivity", pc(conf.sens), pc(conf.sensCI.lo) + " to " + pc(conf.sensCI.hi)],
          ["Specificity", pc(conf.spec), pc(conf.specCI.lo) + " to " + pc(conf.specCI.hi)],
          ["Positive predictive value", pc(conf.ppv), conf.prevalenceGiven ? "at prevalence " + pc(conf.prevalence) : "at sample prevalence " + pc(conf.prevalence)],
          ["Negative predictive value", pc(conf.npv), conf.prevalenceGiven ? "at prevalence " + pc(conf.prevalence) : "at sample prevalence " + pc(conf.prevalence)],
          ["Accuracy", pc(conf.accuracy), ""],
          ["Likelihood ratio +", isFinite(conf.lrPos) ? fmt(conf.lrPos, 2) : "\u221e", ""], ["Likelihood ratio \u2212", isFinite(conf.lrNeg) ? fmt(conf.lrNeg, 3) : "\u221e", ""],
          ["Fisher\u2019s exact test (2 \u00d7 2)", pv(conf.fisherP), "odds ratio " + (isFinite(conf.oddsRatio) ? fmt(conf.oddsRatio, 2) : "undefined")],
        ]));
        if (!conf.prevalenceGiven) readout.appendChild(h("p", { class: "fig-hint" }, "Predictive values use the case fraction of this sample (" + pc(conf.prevalence) + "). If the groups were sampled separately, enter the real prevalence above."));
        readout.appendChild(h("p", { class: "fig-hint" }, "Scope: " + SCOPE));

        methodsRow.set(() => XK.methodsCite.build((cite) => ["Diagnostic performance was assessed with receiver operating characteristic (ROC) analysis of " + pos.length + " cases and " + neg.length + " controls (" + (dir === "lower" ? "lower" : "higher")
          + " values indicating cases). The area under the curve (AUC) was computed by the trapezoidal rule, equal to the Mann\u2013Whitney statistic " + cite("mannwhitney") + ", with its standard error and 95% confidence interval from the method of DeLong et al. " + cite("delong")
          + " and the Hanley\u2013McNeil standard error " + cite("hanley") + " for comparison; AUC was tested against 0.5 with the two-sided Mann\u2013Whitney test. The optimal cutoff maximised Youden\u2019s J (sensitivity + specificity \u2212 1) " + cite("youden")
          + ", and sensitivity and specificity are reported with Wilson 95% confidence intervals. Association of the dichotomised test with group was tested with Fisher\u2019s exact test. The cutoff was chosen on the same samples used to evaluate it, so its performance may be optimistic."]));
        readout.appendChild(methodsRow.el);
        const fBar = XK.formulaBar("ROC: AUC " + fmt(res.auc, 3) + " (95% CI " + fmt(res.delong.lo, 3) + "-" + fmt(res.delong.hi, 3) + "), " + B.fmtP(res.p) + "; cutoff " + ge + " " + fmt(cut, 4) + ": sensitivity " + pc(conf.sens) + ", specificity " + pc(conf.spec) + ", PPV " + pc(conf.ppv) + ", NPV " + pc(conf.npv)); if (fBar) readout.appendChild(fBar);
      }

      draw();
    },
  });
})(XK);
