/* Kaplan-Meier survival analysis: product-limit curves with Greenwood intervals, median survival, the log-rank test,
   the log-rank hazard ratio, censor ticks, an aligned number-at-risk table and a ready Statistical Analysis paragraph.
   The maths lives in js/lib/survival.js and is checked against lifelines and SciPy in tests/survival-roc.test.js. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  XK.registerTool({
    id: "survival-analysis",
    method: "<p>Each group gets a Kaplan&ndash;Meier product-limit curve. Status 1 is an event and 0 a censored observation. The standard error is Greenwood&rsquo;s, and the 95% band is either the log-log (exponential Greenwood) interval, which stays inside 0 and 1, or the plain interval S &plusmn; 1.96 SE clipped to 0 and 1. Median survival is the first time the curve reaches 0.5 or below, and its interval is read where the lower and upper bands first reach 0.5. Groups are compared with the log-rank (Mantel&ndash;Cox) test; the hazard ratio is the log-rank estimate exp((O &minus; E) / V) with a Wald interval.</p><p class=\"note\">Scope: censoring must be unrelated to the outcome. The log-rank test is most powerful when the hazards are proportional; the hazard ratio here is not a Cox model estimate and nothing is adjusted for covariates. With fewer than about five events per group the intervals and the P value are rough.</p>",
    title: "Kaplan-Meier Survival Analysis",
    symbol: "KM",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "stats", "biostats", "survival", "figui", "grid", "datatable"],
    remember: false,
    summary: "Plots Kaplan-Meier curves with censor ticks, confidence bands and a number-at-risk table, and reports median survival, the log-rank test and the hazard ratio.",
    keywords: "kaplan meier survival curve log-rank mantel cox hazard ratio median survival censored overall survival progression-free survival pfs os event time greenwood confidence interval number at risk xenograft mouse survival time to event",
    render(root) {
      const F = XK.figui, P = XK.plot, S = XK.survival, B = XK.biostats;
      const store = XK.store("survival-analysis", {
        data: S.SAMPLES.xenograft.data, unit: S.SAMPLES.xenograft.unit, sample: "xenograft", ci: "loglog", bands: false, ticks: true, risk: true, showP: true, at: "", ref: "",
        look: { yLabel: "Survival probability", palette: "okabe", legend: true },
      });
      const st = store.data;

      const stage = h("div", { class: "fig-stage" });
      const readout = h("div", { class: "card" });
      const errorEl = h("p", { class: "fig-error" });
      const methodsRow = XK.methodsCite.row();
      let source = null;

      const dataField = XK.dataTable.create({ name: "survival-analysis", label: "Data (one row per subject)", text: st.data, minRows: 8,
        columns: [{ key: "Time", label: "Time", type: "number", required: true, placeholder: "24", aliases: ["time", "days", "months", "os", "pfs", "futime"], example: ["24", "31"] },
          { key: "Status", label: "Status", type: "number", required: true, placeholder: "1", aliases: ["event", "status", "censor", "death"], example: ["1", "0"] },
          { key: "Group", label: "Group", type: "text", required: false, placeholder: "Vehicle", aliases: ["group", "arm", "treatment", "cohort"], example: ["Vehicle", "Treatment"] }],
        onChange: () => { st.data = dataField.value; st.sample = ""; store.touch(); draw(); } });

      const upd = (key) => (e) => { st[key] = e.target.type === "checkbox" ? e.target.checked : e.target.value; store.touch(); draw(); };
      const unitIn = F.textInput(st.unit, "days", upd("unit"));
      const ciSel = F.select(st.ci, [{ value: "loglog", label: "Log-log (exponential Greenwood)" }, { value: "plain", label: "Plain (S \u00b1 1.96 SE)" }], upd("ci"));
      const refSel = F.select(st.ref, [{ value: "", label: "First group" }], upd("ref"));
      const atIn = F.textInput(st.at, "e.g. 30", upd("at"));
      const checks = h("div", { class: "fig-checks" },
        F.checkbox("Show 95% bands", st.bands, upd("bands")), F.checkbox("Censor ticks", st.ticks, upd("ticks")),
        F.checkbox("Number at risk table", st.risk, upd("risk")), F.checkbox("Log-rank P on figure", st.showP, upd("showP")));

      const loadSample = (key) => {
        const s = S.SAMPLES[key];
        st.data = s.data; st.unit = s.unit; st.sample = key; st.ref = ""; unitIn.value = s.unit;
        dataField.value = s.data; store.touch(); draw();
      };
      const pfsBtn = h("button", { type: "button", class: "btn" }, "Sample: cohort PFS");
      pfsBtn.addEventListener("click", () => loadSample("pfs"));
      const look = F.appearance(st.look, (v) => { st.look = v; store.touch(); draw(); }, { yLabel: "Survival probability", xLabel: "" });

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            h("div", { class: "field" }, h("label", null, "Data"), dataField.el),
            h("div", { class: "result-actions" }, pfsBtn),
            h("p", { class: "fig-hint" }, "One row per subject: the time to the event or to the last follow-up, a status of 1 (event) or 0 (censored), and the group. Both samples are simulated."),
            h("div", { class: "fig-opts" }, F.field("Time unit", unitIn), F.field("Confidence band", ciSel), F.field("Reference group (hazard ratio)", refSel), F.field("Report survival at time", atIn)),
            checks),
          look.el,
        ],
        stage: [stage, F.exportBar(() => stage.firstChild, "kaplan-meier", [], { source: () => source }), errorEl, readout],
        sample: { id: "survival-analysis", load: () => loadSample("xenograft"),
          clear: () => { st.data = ""; st.sample = ""; st.ref = ""; dataField.value = ""; store.touch(); draw(); },
          tip: "Steps drop at events, ticks mark censored subjects; log-rank P compares whole curves. Export SVG or PNG." },
      });

      // ---------- helpers ----------
      const fmt = (v, d) => (isFinite(v) ? (+v.toFixed(d === undefined ? 3 : d)).toString() : "\u2014");
      const fmtT = (t) => S.fmtTime(t);
      const pct = (v) => (isFinite(v) ? (v * 100).toFixed(1) + "%" : "\u2014");
      const tbl = (head, rows) => h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, head.map((t) => h("th", null, t)))),
        h("tbody", null, rows.map((r) => h("tr", null, r.map((c) => h("td", null, c)))))));
      const SCOPE = "censoring is assumed unrelated to the outcome; the log-rank test is most powerful for proportional hazards; the hazard ratio is the log-rank estimate, not a Cox model, and nothing is adjusted for covariates; with fewer than about five events per group the intervals and the P value are rough.";
      const CI_NAME = { loglog: "log-log (exponential Greenwood)", plain: "plain Greenwood" };

      /** Step-function polyline for one group, ending at its last follow-up time. */
      function stepPoints(g, key, tEnd) {
        const pts = [[0, key === "S" ? 1 : 1]];
        let prev = 1;
        for (const s of g.km.steps.slice(1)) {
          const v = key === "S" ? s.S : key === "lo" ? s.lo : s.hi;
          if (s.nEvent > 0) { pts.push([s.t, prev]); pts.push([s.t, v]); prev = v; }
        }
        pts.push([tEnd, prev]);
        return pts;
      }
      const bandPoints = (g, tEnd) => {
        const lo = stepPoints(g, "lo", tEnd), hi = stepPoints(g, "hi", tEnd);
        return lo.map((p, i) => [p[0], p[1], hi[i][1]]);
      };

      function draw() {
        errorEl.textContent = ""; stage.textContent = ""; readout.textContent = "";
        source = null; methodsRow.set(() => "");
        const parsed = S.parseTable(st.data);
        if (parsed.records.length < 2) { errorEl.textContent = "Paste at least two rows of Time, Status and Group."; return; }
        const level = 0.95, at = parseFloat(st.at);
        const res = S.analyze(parsed.records, { ci: st.ci, level, at: at > 0 ? at : 0 });
        const groups = res.groups, k = groups.length;
        if (String(Array.from(refSel.options).map((o) => o.value)) !== String(["", ...groups.map((g) => g.name)])) {
          refSel.textContent = "";
          refSel.appendChild(h("option", { value: "" }, "First group"));
          groups.forEach((g) => refSel.appendChild(h("option", { value: g.name }, g.name)));
        }
        refSel.value = groups.some((g) => g.name === st.ref) ? st.ref : "";
        const unit = String(st.unit || "").trim();
        const v = look.v;
        const xLabel = v.xLabel || (unit ? "Time (" + unit + ")" : "Time");
        const tMax = Math.max(...parsed.records.map((r) => r.time));

        // ---- figure: measure the margins first, then reserve room for the number-at-risk table ----
        const nice = P.niceTicks(0, tMax, 6);
        const riskTimes = nice.ticks.filter((t) => t >= 0 && t <= nice.max);
        const baseOpts = F.figureOpts(v, { xLabel: st.risk ? "" : xLabel });
        const probe = P.figure(baseOpts); probe.xAxis(0, tMax); probe.yAxis(0, 1);
        const fs = probe.fontSize, labelFs = probe.print ? probe.print.labelPx : fs * 1.05;
        const tl = probe.print ? probe.print.tickLenPx : (baseOpts.tickLength || 5), gap = probe.print ? 3 : 4;
        const family = probe.fontFamily;
        let padOpt = null;
        const rowH = fs * 1.35;
        if (st.risk) {
          const nameW = Math.max(...groups.map((g) => P.measureTextMm(g.name, fs / P.PX_PER_PT, "normal", family))) * P.PX_PER_MM;
          const extraBottom = labelFs * 1.5 + labelFs * 1.5 + k * rowH + fs * 0.6;
          padOpt = { bottom: probe.pad.bottom + extraBottom, left: Math.max(probe.pad.left, nameW + 8 + labelFs * 1.9 + fs * 1.4) };
        }
        const fig = P.figure(padOpt ? Object.assign({}, baseOpts, { pad: padOpt }) : baseOpts);
        fig.xAxis(0, tMax); fig.yAxis(0, 1); fig.axes();
        const lw = fig.print ? fig.print.strokePx : (fig.opts.lineWidth || 1.2);
        const tickHalf = fs * 0.42;
        groups.forEach((g, i) => {
          const c = fig.colors[i % fig.colors.length], tEnd = Math.max(...g.times);
          if (st.bands && g.km.events > 0) fig.band(bandPoints(g, tEnd), { fill: c, opacity: 0.16 });
          fig.line(stepPoints(g, "S", tEnd), { color: c, width: 2.2 });
          if (st.ticks) for (const m of g.km.censorMarks) {
            const x = fig.X(m.t), y = fig.Y(m.S);
            fig.add("line", { x1: x, x2: x, y1: y - tickHalf, y2: y + tickHalf, stroke: c, "stroke-width": lw * 1.1, "stroke-linecap": "butt" }, "data");
          }
        });
        if (v.legend && k > 1) fig.legend(groups.map((g, i) => ({ label: g.name, color: fig.colors[i % fig.colors.length], line: true })));
        if (st.showP && res.test) {
          const a = res.test, label = "Log-rank " + B.fmtP(a.p) + (k === 2 && res.hrs.length ? "; HR " + fmt(res.hrs[0].hr, 2) : "");
          fig.text(label, { x: fig.pad.left + fs * 0.7, y: fig.pad.top + fig.plotHeight - fs * 0.8, "font-size": fs, "data-role": "annotation" });
        }
        const bottomAxis = fig.pad.top + fig.plotHeight;
        if (st.risk) {
          const tickBottom = bottomAxis + tl + gap + fs * 1.15;
          const xl = tickBottom + labelFs * 1.2;
          fig.text(xLabel, { x: fig.pad.left + fig.plotWidth / 2, y: xl, "text-anchor": "middle", "font-size": labelFs, "font-weight": 600, "data-role": "xlabel" });
          const y0 = xl + labelFs * 1.5;
          fig.text("Number at risk", { x: fig.pad.left, y: y0, "font-size": fs, "font-weight": 700, "data-role": "risk-title" });
          groups.forEach((g, i) => {
            const y = y0 + (i + 1) * rowH, c = fig.colors[i % fig.colors.length];
            fig.text(g.name, { x: fig.pad.left - tl - gap - fs * 1.4, y, "text-anchor": "end", "font-size": fs, fill: XK.plot.readableInk(c), "font-weight": 600 });
            for (const t of riskTimes) fig.text(String(S.numberAtRisk(g.times, t)), { x: fig.X(t), y, "text-anchor": "middle", "font-size": fs, "data-role": "risk" });
          });
        }
        stage.appendChild(fig.svg);

        // ---- readout ----
        const rows = groups.map((g) => {
          const km = g.km;
          const med = km.median === null ? "not reached" : fmtT(km.median) + " (" + fmtT(km.medianLo) + " to " + fmtT(km.medianHi) + ")";
          const row = [g.name, String(km.n), String(km.events), String(km.censored), med];
          if (g.atTime) row.push(g.atTime.beyond ? "beyond last event" : pct(g.atTime.S) + " (" + pct(g.atTime.lo) + " to " + pct(g.atTime.hi) + ")");
          return row;
        });
        readout.appendChild(h("h3", null, "1. Survival by group"));
        readout.appendChild(tbl(["Group", "n", "Events", "Censored", "Median survival" + (unit ? " (" + unit + ")" : "") + ", 95% CI"].concat(at > 0 ? ["S(" + at + ")"] : []), rows));
        const medians = groups.filter((g) => g.km.median !== null);
        if (medians.length) readout.appendChild(h("div", { class: "tube-save-row" }, h("span", null, "Median survival:"), medians.map((g) =>
          h("span", null, g.name + " ", h("b", null, fmtT(g.km.median) + (unit ? " " + unit : "")),
            XK.tubes.saveButton({ name: g.name + " median survival", value: g.km.median, unit: unit || "time", toolId: "survival-analysis" })))));
        const warn = [];
        if (parsed.dropped.length) warn.push(parsed.dropped.length + " row" + (parsed.dropped.length === 1 ? " was" : "s were") + " left out: row " + parsed.dropped.slice(0, 3).map((d) => d.row + " (" + d.why + ")").join(", ") + (parsed.dropped.length > 3 ? ", \u2026" : "") + ".");
        groups.forEach((g) => {
          if (g.km.events === 0) warn.push(g.name + " has no events, so its median cannot be estimated and it adds nothing to the log-rank test.");
          else if (g.km.events < 5) warn.push(g.name + " has only " + g.km.events + " event" + (g.km.events === 1 ? "" : "s") + ": its intervals are wide and approximate.");
          if (g.km.median === null && g.km.events > 0) warn.push("The curve of " + g.name + " stays above 0.5, so its median is not reached.");
        });
        if (k > 8) warn.push("Eight or more groups make the figure hard to read; consider comparing fewer curves.");
        const wEl = XK.benchAlerts(warn); if (wEl) readout.appendChild(wEl);

        let line = "";
        if (res.test) {
          readout.appendChild(h("h3", null, "2. Log-rank test"));
          const a = res.test;
          line = "Log-rank (Mantel\u2013Cox) \u03c7\u00b2(" + a.df + ") = " + fmt(a.chi2, 3) + ", " + B.fmtP(a.p);
          readout.appendChild(h("p", null, line + "."));
          readout.appendChild(tbl(["Group", "Observed events", "Expected events", "O / E"], a.groups.map((g) => [g.name, String(g.O), fmt(g.E, 2), fmt(g.O / g.E, 2)])));
          if (res.pairs.length) {
            readout.appendChild(h("p", { class: "fig-hint" }, "Pairwise log-rank tests, Holm-adjusted over the " + res.pairs.length + " pairs:"));
            readout.appendChild(tbl(["Comparison", "\u03c7\u00b2 (1 df)", "P", "Adjusted P"], res.pairs.map((p) => [p.a + " vs " + p.b, fmt(p.chi2, 3), B.fmtP(p.p).replace("P ", "").replace(/^= /, ""), B.fmtP(p.padj).replace("P ", "").replace(/^= /, "")])));
          }
          const ref = groups.find((g) => g.name === st.ref) || groups[0];
          const hrs = groups.filter((g) => g !== ref).map((g) => S.hazardRatio(ref, g, { level })).filter(Boolean);
          if (hrs.length) {
            readout.appendChild(h("h3", null, "3. Hazard ratio (log-rank estimate)"));
            readout.appendChild(tbl(["Group", "Reference", "Hazard ratio", "95% CI"], hrs.map((x) => [x.group, x.ref, fmt(x.hr, 2), fmt(x.lo, 2) + " to " + fmt(x.hi, 2)])));
            readout.appendChild(h("p", { class: "fig-hint" }, "A ratio below 1 means the group fails more slowly than the reference. Estimator: exp((O \u2212 E) / V) from the two-group log-rank statistic; it is not a Cox model estimate."));
            line += "; " + hrs.map((x) => "HR " + x.group + " vs " + x.ref + " " + fmt(x.hr, 2) + " (95% CI " + fmt(x.lo, 2) + " to " + fmt(x.hi, 2) + ")").join("; ");
            res.hrList = hrs;
          }
        }
        readout.appendChild(h("p", { class: "fig-hint" }, "Scope: " + SCOPE));

        // ---- source data ----
        const sampleNote = st.sample && S.SAMPLES[st.sample] && st.data === S.SAMPLES[st.sample].data ? S.SAMPLES[st.sample].note : "";
        source = {
          what: "Step curves show the Kaplan\u2013Meier estimate of survival for each group; vertical ticks mark censored subjects" + (st.bands ? " and shaded bands the 95% confidence interval (" + CI_NAME[st.ci] + ")" : "") + ".",
          groups: groups.map((g) => ({ name: g.name, n: g.km.n, values: [] })),
          testText: res.test ? "Groups were compared with the log-rank test." : "No test was applied (one group).",
          columns: ["Group", "Time", "N_at_risk", "Events", "Censored", "Survival", "SE", "CI_lower", "CI_upper"],
          rows: [].concat(...groups.map((g) => g.km.steps.map((s) => [g.name, s.t, s.nRisk, s.nEvent, s.nCens, s.S, s.se, s.lo, s.hi]))),
          comments: ["Kaplan-Meier estimate with Greenwood standard errors; confidence interval: " + CI_NAME[st.ci] + ", 95%.", unit ? "Time unit: " + unit : "", sampleNote,
            res.test ? "Log-rank chi-square(" + res.test.df + ") = " + fmt(res.test.chi2, 4) + ", " + B.fmtP(res.test.p) : ""].filter(Boolean),
        };

        // ---- methods, log ----
        methodsRow.set(() => XK.methodsCite.build((cite) => {
          const tot = groups.reduce((a, g) => a + g.km.n, 0), ev = groups.reduce((a, g) => a + g.km.events, 0);
          let t = "Survival was estimated with the Kaplan\u2013Meier product-limit method " + cite("kaplanmeier") + " (" + tot + " subjects, " + ev + " events"
            + (k > 1 ? " in " + k + " groups" : "") + "); subjects without an event at last follow-up were censored. Pointwise 95% confidence intervals use Greenwood\u2019s variance with the "
            + CI_NAME[st.ci] + " transformation, and median survival is the first time the estimate falls to 0.5 or below, with its interval taken where the confidence limits first reach 0.5. ";
          if (res.test) t += "Groups were compared with the two-sided log-rank (Mantel\u2013Cox) test " + cite("mantel") + (res.pairs.length ? ", with pairwise log-rank tests adjusted by the Holm method" : "")
            + ". " + (res.hrList ? "Hazard ratios are the log-rank estimates exp((O \u2212 E) / V) with Wald 95% confidence intervals (not Cox model estimates; no covariates were adjusted for). " : "");
          t += "Tests were two-sided and P < 0.05 was considered significant. Proportional hazards were not formally tested.";
          return [t];
        }));
        readout.appendChild(methodsRow.el);
        const text = "Kaplan-Meier: " + groups.map((g) => g.name + " n = " + g.km.n + ", events " + g.km.events + ", median " + fmtT(g.km.median) + (unit ? " " + unit : "")).join("; ") + (line ? ". " + line : "");
        const fBar = XK.formulaBar(text); if (fBar) readout.appendChild(fBar);
        if (sampleNote) readout.appendChild(h("p", { class: "fig-hint" }, sampleNote));
      }

      draw();
    },
  });
})(XK);
