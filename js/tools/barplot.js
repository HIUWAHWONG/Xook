/* Bar, dot and box plots with error bars and significance brackets — the figure most
   experiments end up as. Paste one column per group. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const DEFAULT = "Control\tTreated\tTreated + inhibitor\n100\t168\t118\n94\t181\t109\n108\t175\t126\n97\t190\t103\n103\t172\t121\n99\t186\t112";

  XK.registerTool({
    id: "barplot",
    method: "<p>Two groups: Welch&#39;s t test (unequal variances, Welch&ndash;Satterthwaite df; Welch, <em>Biometrika</em> 34, 28&ndash;35, 1947), paired t test, or Mann&ndash;Whitney U (normal approximation with tie and continuity correction). More than two groups: one-way ANOVA, then pairwise comparisons with Holm&ndash;Bonferroni correction by default (Holm, <em>Scand. J. Stat.</em> 6, 65&ndash;70, 1979), or Bonferroni, Benjamini&ndash;Hochberg false discovery rate (<em>J. R. Stat. Soc. B</em> 57, 289&ndash;300, 1995), Tukey&rsquo;s HSD or Dunn&rsquo;s rank-based test. Error bars show what the option on screen says.</p><p class=\"note\">Scope: with very small n the p value is only as good as the normality assumption (t tests) or the normal approximation (Mann&ndash;Whitney).</p>",
    title: "Bar & dot plot",
    symbol: "Bp",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "stats", "biostats", "figui", "grid", "datatable"],
    remember: false,
    summary: "Mean ± SD/SEM with every data point, a t test or ANOVA, significance brackets, and a figure you can export.",
    keywords: "bar chart graph error bars sem sd 95 ci dot plot scatter box plot column significance asterisk p value t test anova mann whitney holm figure svg",
    render(root) {
      const F = XK.figui, S = XK.stats, P = XK.plot;
      const store = XK.store("barplot", {
        data: DEFAULT, style: "bar", error: "sd", points: true, test: "auto", correction: "holm", brackets: "sig", paired: false,
        look: { yLabel: "Response (% of control)", palette: "okabe", legend: false },
      });
      const st = store.data;

      const stage = h("div", { class: "fig-stage" });
      const readout = h("div", { class: "card" });
      const errorEl = h("p", { class: "fig-error" });
      const methodsRow = XK.methodsCite.row();
      let source = null;   // what the last figure showed, for Source Data (.csv) and Copy Legend

      // One column per group, replicates down the rows; "+ Add group" appends a column.
      const dataField = XK.dataTable.create({ name: "barplot", label: "Data (one column per group)", text: st.data, minRows: 6,
        allowDynamicColumns: true, dynamicLabel: "Group", dynamicName: (i) => "Group " + i, minDynamic: 3, addLabel: "Add group",
        dynamicExample: [[100, 168, 118], [94, 181, 109]],
        onChange: () => { st.data = dataField.value; store.touch(); draw(); } });
      const styleSel = F.select(st.style, [{ value: "bar", label: "Bars" }, { value: "dot", label: "Dots" }, { value: "box", label: "Box plot" }],
        (e) => { st.style = e.target.value; store.touch(); draw(); });
      const errSel = F.select(st.error, [{ value: "sd", label: "SD" }, { value: "sem", label: "SEM" }, { value: "ci", label: "95% CI" }, { value: "none", label: "None" }],
        (e) => { st.error = e.target.value; store.touch(); draw(); });
      const testSel = F.select(st.test, [{ value: "auto", label: "Automatic" }, { value: "t", label: "t test" },
        { value: "mann-whitney", label: "Mann-Whitney" }, { value: "tukey", label: "Tukey HSD (3+ groups)" },
        { value: "dunn", label: "Dunn (3+ groups, rank-based)" }, { value: "none", label: "None" }],
        (e) => { st.test = e.target.value; store.touch(); draw(); });
      const corrSel = F.select(st.correction, [{ value: "holm", label: "Holm\u2013Bonferroni" }, { value: "bonferroni", label: "Bonferroni" },
        { value: "bh", label: "Benjamini\u2013Hochberg (FDR)" }, { value: "none", label: "None" }],
        (e) => { st.correction = e.target.value; store.touch(); draw(); });
      const brSel = F.select(st.brackets, [{ value: "sig", label: "Significant only" }, { value: "all", label: "All pairs" }, { value: "none", label: "None" }],
        (e) => { st.brackets = e.target.value; store.touch(); draw(); });

      // A fold-change table sent from the qPCR plate analyzer: one bar per sample/gene, no replicate stats.
      const piped = XK.consumePipe("barplot", root), matrix = piped && XK.pipeData.barplotMatrix(piped.payload);
      if (matrix) {
        dataField.setMatrix(matrix);
        Object.assign(st, { data: dataField.value, style: "bar", error: "none", test: "none", brackets: "none", points: false, paired: false });
        st.look = Object.assign({}, st.look, { yLabel: piped.payload.yLabel || "Relative expression (fold change)", legend: false });
        styleSel.value = st.style; errSel.value = st.error; testSel.value = st.test; brSel.value = st.brackets;
        store.touch();
      }

      // Replicate values by group (the gel densitometry hand-over): the table's own layout, so the bar plot keeps its SD bars, points and test.
      const gv = piped && piped.payload && piped.payload.kind === "group-values" && piped.payload.datasets && piped.payload.datasets[0];
      if (gv && XK.pipeData.groupsMatrix(gv)) {
        dataField.setMatrix(XK.pipeData.groupsMatrix(gv));
        Object.assign(st, { data: dataField.value, style: "bar", error: "sd", test: "auto", brackets: "sig", points: true, paired: false });
        st.look = Object.assign({}, st.look, { yLabel: gv.yLabel || "Value", legend: false });
        styleSel.value = st.style; errSel.value = st.error; testSel.value = st.test; brSel.value = st.brackets;
        store.touch();
      }

      const look = F.appearance(st.look, (v) => { st.look = v; store.touch(); draw(); }, {
        yLabel: "Response", noLegend: true,
        extraChecks: (v, redraw) => [
          F.checkbox("Show every data point", st.points, (e) => { st.points = e.target.checked; store.touch(); redraw(); }),
          F.checkbox("Paired/repeated measures", st.paired, (e) => { st.paired = e.target.checked; store.touch(); redraw(); }),
        ],
      });

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            h("div", { class: "field" }, h("label", null, "Data"), dataField.el),
            h("p", { class: "fig-hint" }, "One column per group; the top row holds the names. Paste a block straight from a spreadsheet."),
            h("div", { class: "fig-opts" },
              F.field("Style", styleSel), F.field("Error bars", errSel),
              F.field("Test", testSel), F.field("Correction", corrSel), F.field("Brackets", brSel))),
          look.el,
        ],
        stage: [stage, F.exportBar(() => stage.firstChild, "figure", [], { source: () => source }), errorEl, readout],
      });

      function draw() {
        errorEl.textContent = "";
        stage.innerHTML = ""; readout.innerHTML = "";
        source = null;
        methodsRow.set(() => "");
        const v = look.v;
        const parsed = F.columnGroups(st.data);
        const names = [], groups = [];
        parsed.groups.forEach((g, i) => { if (g.length) { groups.push(g); names.push(parsed.names[i] || "Group " + (i + 1)); } });
        if (!groups.length) { errorEl.textContent = "Paste at least one column of numbers, with the group name on the first line."; return; }

        const d = groups.map(S.describe);
        const err = (i) => (st.error === "sd" ? d[i].sd : st.error === "sem" ? d[i].sem : st.error === "ci" ? d[i].ci95 : 0);
        const quartile = (arr, q) => { // linear interpolation, as in R's type 7
          const s = arr.slice().sort((a, b) => a - b), pos = (s.length - 1) * q, lo = Math.floor(pos);
          return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (pos - lo);
        };
        const boxes = groups.map((g) => ({ q1: quartile(g, 0.25), med: quartile(g, 0.5), q3: quartile(g, 0.75), lo: Math.min(...g), hi: Math.max(...g) }));

        // ---- tests ----
        let overall = null, pairs = [];
        if (st.test !== "none" && groups.filter((g) => g.length > 1).length >= 2) {
          const B = XK.biostats, k3 = groups.length > 2;
          const opts = { test: st.test === "mann-whitney" ? "mann-whitney" : undefined, paired: st.paired && st.test !== "mann-whitney" };
          if (k3) overall = S.anova(groups);
          if (k3 && st.test === "tukey") {
            pairs = B.tukeyHSD(groups).pairs.map((p) => ({ i: p.i, j: p.j, p: p.p, padj: p.padj, test: "Tukey HSD" }));
          } else if (k3 && st.test === "dunn") {
            pairs = B.dunn(groups, st.correction).pairs.map((p) => ({ i: p.i, j: p.j, p: p.p, padj: p.padj, test: "Dunn" }));
          } else {
            pairs = S.pairwise(groups, Object.assign({ correction: "none" }, opts));
            if (k3) { const adj = B.adjustP(pairs.map((p) => p.p), st.correction); pairs.forEach((p, n) => { p.padj = adj[n]; }); }
          }
        }
        const shown = st.brackets === "none" ? [] : pairs.filter((p) => st.brackets === "all" || p.padj < 0.05);
        const nativePost = groups.length > 2 && st.test === "tukey";
        const adjName = nativePost ? "Tukey" : { holm: "Holm\u2013Bonferroni", bonferroni: "Bonferroni", bh: "Benjamini\u2013Hochberg FDR", none: "no" }[st.correction];
        const adjShort = nativePost ? "Tukey" : { holm: "Holm", bonferroni: "Bonferroni", bh: "BH", none: "unadjusted" }[st.correction];

        // ---- axis range ----
        const all = [].concat(...groups);
        let yMax = Math.max(...all, ...d.map((x, i) => x.mean + err(i)));
        let yMin = Math.min(...all, ...d.map((x, i) => x.mean - err(i)));
        if (st.style === "bar" && yMin > 0) yMin = 0;                 // a bar must start somewhere honest
        const span = yMax - yMin || 1;
        if (shown.length) yMax += span * 0.1 * Math.min(shown.length, 4);

        const fig = P.figure(F.figureOpts(v, { xLabel: v.xLabel }));
        fig.xBand(names, 0.35);
        fig.yAxis(yMin, yMax);
        fig.axes({ rotateX: names.join("").length > 34 });

        groups.forEach((g, i) => {
          const c = fig.colors[i % fig.colors.length];
          const b = boxes[i];
          if (st.style === "bar") fig.bar(i, d[i].mean, { fill: c, opacity: 0.85, radius: 2 });
          if (st.style === "box") {
            fig.segment(i, b.lo, b.q1, { color: c });        // whiskers to the extremes
            fig.segment(i, b.q3, b.hi, { color: c });
            fig.hline(i, b.lo, { color: c, frac: 0.35, width: 1.2 });
            fig.hline(i, b.hi, { color: c, frac: 0.35, width: 1.2 });
            fig.rect(i, b.q1, b.q3, { fill: c, opacity: 0.22, stroke: c, strokeWidth: 1.3, radius: 2 });
            fig.hline(i, b.med, { color: c, width: 2.2 });
          }
          if (st.style !== "box" && st.error !== "none" && g.length > 1) {
            const e = err(i);
            fig.errorBar(i, d[i].mean - e, d[i].mean + e, { color: st.style === "dot" ? c : "#1a1a1a", cap: fig.bandWidth() * 0.18, upperOnly: false });
          }
          if (st.style !== "box" && (st.style === "dot" || st.points)) {
            // Beeswarm: replicates that would overlap move sideways, within 60% of the bar's width.
            const offs = fig.swarm(g, { size: 3.6, frac: 0.6 });
            g.forEach((y, k) => fig.point(i, y, { offset: offs[k], size: 3.6,
              fill: st.style === "dot" ? c : "#1a1a1a", opacity: st.style === "dot" ? 0.85 : 0.55 }));
          }
          if (st.style === "dot") fig.hline(i, d[i].mean, { color: "#1a1a1a", width: 2, frac: 0.55 });
        });

        // ---- brackets, stacked so they never overlap ----
        shown.sort((a, b) => (a.j - a.i) - (b.j - b.i));
        let level = 0;
        for (const p of shown) {
          const top = Math.max(...groups.slice(p.i, p.j + 1).map((g, k) => Math.max(...g, d[p.i + k].mean + err(p.i + k))));
          const y = top + span * (0.05 + 0.085 * level++);
          fig.bracket(p.i, p.j, Math.min(y, fig.yRange()[1]), S.stars(p.padj));
        }
        stage.appendChild(fig.svg);

        // ---- Source Data and legend: only what was computed and drawn above ----
        {
          const mw = st.test === "mann-whitney", pairedT = st.paired && !mw;
          const dn = groups.length > 2 && st.test === "dunn", tk = nativePost;
          const kind = tk ? "Tukey\u2019s honestly significant difference test" : dn ? "Dunn\u2019s rank-based test" : mw ? "two-sided Mann\u2013Whitney U tests (normal approximation with tie and continuity correction)"
            : pairedT ? "two-sided paired t tests" : "two-sided Welch\u2019s t tests (unequal variances)";
          const barsDrawn = st.style !== "box" && st.error !== "none" && groups.some((g) => g.length > 1);
          source = {
            what: st.style === "bar" ? "Bars show the group mean" + (st.points ? ", with individual replicates overlaid" : "") + "."
              : st.style === "dot" ? "Dots show individual replicates; the line marks the group mean."
              : "Boxes show the median and quartiles (linear interpolation), with whiskers to the minimum and maximum.",
            groups: names.map((n, i) => ({ name: n, values: groups[i], mean: d[i].mean, sd: d[i].sd, sem: d[i].sem, n: d[i].n })),
            errorBar: barsDrawn ? { sd: "SD", sem: "SEM", ci: "95% CI" }[st.error] : "none",
            tests: (overall ? [{ label: "All groups", test: "One-way ANOVA", p: overall.p, n: all.length }] : [])
              .concat(pairs.map((p) => ({ label: names[p.i] + " vs " + names[p.j], test: p.test || "", p: p.p, padj: p.padj }))),
            testText: !pairs.length ? "" : (groups.length > 2 ? "A one-way ANOVA across all groups was followed by pairwise comparisons with " + kind + " and " + adjName + (tk ? " adjustment." : " correction.")
              : "The two groups were compared with " + kind.replace(/tests/, "test").replace(/^two/, "a two") + "."),
            starKey: pairs.length && st.brackets !== "none" ? "*P < 0.05, **P < 0.01, ***P < 0.001, ****P < 0.0001; ns, not significant" + (groups.length > 2 ? " (" + adjShort + "-adjusted P)." : ".") : "",
          };
        }

        // ---- numbers ----
        readout.appendChild(h("div", { class: "table-wrap" }, h("table", null,
          h("thead", null, h("tr", null, h("th", null, "Group"), h("th", null, "n"), h("th", null, "Mean"),
            h("th", null, "SD"), h("th", null, "SEM"), h("th", null, "95% CI"))),
          h("tbody", null, names.map((n, i) => h("tr", null,
            h("td", null, n), h("td", null, String(d[i].n)), h("td", null, P.fmtVal(d[i].mean)),
            h("td", null, P.fmtVal(d[i].sd)), h("td", null, P.fmtVal(d[i].sem)),
            h("td", null, d[i].n > 1 ? P.fmtVal(d[i].mean - d[i].ci95) + " – " + P.fmtVal(d[i].mean + d[i].ci95) : "—")))))));

        const warn = [];
        names.forEach((n, i) => { if (d[i].n < 3) warn.push(n + " has only " + d[i].n + " value" + (d[i].n === 1 ? "" : "s") + ": a mean and a test on fewer than three replicates say very little. Show the points and avoid error bars or p values."); });
        if (pairs.length && d.some((x) => x.n < 5) && !d.some((x) => x.n < 3)) warn.push("With fewer than 5 per group the tests have little power and cannot check their own assumptions: treat p values as rough guides.");
        const wEl = XK.benchAlerts(warn); if (wEl) readout.appendChild(wEl);
        // Copy Methods: only what the code above applied, in the settings chosen now.
        methodsRow.set(() => XK.methodsCite.build((cite) => {
          const shape = st.style === "bar" ? "Bars show the group mean" : st.style === "dot" ? "Dots show the individual values, with a line at the group mean"
            : "Boxes show the median and quartiles (linear interpolation), with whiskers to the minimum and maximum";
          const bars = st.style === "box" ? "" : st.error === "none" ? ", without error bars"
            : ", with error bars showing the " + (st.error === "sd" ? "standard deviation" : st.error === "sem" ? "standard error of the mean" : "95% confidence interval of the mean (t distribution)");
          const pts = st.style === "bar" && st.points ? " Individual data points are overlaid." : "";
          const n = "Group sizes were " + names.map((x, i) => x + " n = " + d[i].n).join(", ") + ".";
          let stat;
          if (!pairs.length) stat = "No statistical test was applied.";
          else {
            const mw = st.test === "mann-whitney", pairedT = st.paired && !mw;
            const tk = nativePost, dn = groups.length > 2 && st.test === "dunn";
            const kind = tk ? "Tukey\u2019s honestly significant difference test (Tukey\u2013Kramer for unequal group sizes)" : dn ? "Dunn\u2019s rank-based test " + cite("dunn")
              : mw ? "two-sided Mann\u2013Whitney U tests (normal approximation with tie and continuity correction) " + cite("mannwhitney")
              : pairedT ? "two-sided paired t tests" : "two-sided Welch\u2019s t tests (unequal variances) " + cite("welch");
            stat = (groups.length > 2
              ? "A one-way ANOVA across all groups was calculated, and groups were compared pairwise with " + kind + (tk ? " with Tukey adjustment" : " with " + adjName + " correction" + ({ holm: " " + cite("holm"), bh: " " + cite("bh") }[st.correction] || "")) + "."
              : "The two groups were compared with a " + kind.replace(/tests/, "test") + ".")
            + " Significance is marked * P < 0.05, ** P < 0.01, *** P < 0.001, **** P < 0.0001; ns, not significant"
              + (st.brackets === "none" ? " (brackets not drawn)." : st.brackets === "all" ? " (all pairs shown)." : " (significant pairs shown).");
          }
          return [shape + bars + "." + pts + " " + n + " " + stat];
        }));
        readout.appendChild(methodsRow.el);
        const fText = names.map((n, i) => n + ": " + P.fmtVal(d[i].mean) + " +/- " + P.fmtVal(d[i].sd) + " SD (n = " + d[i].n + ")").join("; ")
          + (overall ? "; one-way ANOVA F(" + overall.df1 + ", " + overall.df2 + ") = " + P.fmtVal(overall.F) + ", p " + (overall.p < 0.0001 ? "< 0.0001" : "= " + fmtP(overall.p)) : "")
          + pairs.map((p) => "; " + names[p.i] + " vs " + names[p.j] + " (" + (p.test || "test") + ") p = " + fmtP(p.padj)).join("");
        const fBar = XK.formulaBar(fText); if (fBar) readout.appendChild(fBar);
        if (overall) readout.appendChild(h("p", { class: "fig-hint", style: "margin-top:12px" },
          `One-way ANOVA: F(${overall.df1}, ${overall.df2}) = ${P.fmtVal(overall.F)}, p ${overall.p < 0.0001 ? "< 0.0001" : "= " + fmtP(overall.p)}`));
        if (pairs.length) {
          readout.appendChild(h("div", { class: "table-wrap", style: "margin-top:10px" }, h("table", null,
            h("thead", null, h("tr", null, h("th", null, "Comparison"), h("th", null, "Test"), h("th", null, "p"),
              h("th", null, pairs[0].padj !== pairs[0].p ? "p (" + adjShort + ")" : " "))),
            h("tbody", null, pairs.map((p) => h("tr", null,
              h("td", null, names[p.i] + " vs " + names[p.j]),
              h("td", null, p.test || "—"),
              h("td", null, fmtP(p.p)),
              h("td", null, p.padj !== p.p ? fmtP(p.padj) + " " + S.stars(p.padj) : S.stars(p.p))))))));
          readout.appendChild(h("p", { class: "fig-hint" },
            groups.length > 2
              ? "With more than two groups the pairwise p values are adjusted (" + adjName + "); the brackets use the adjusted value. Report the test, n, and what the error bars show."
              : "Report the test, n, and what the error bars show."));
        }
      }
      const fmtP = (p) => (!isFinite(p) ? "—" : p < 0.0001 ? "< 0.0001" : p.toPrecision(2));
      draw();
    },
  });
})(XK);
