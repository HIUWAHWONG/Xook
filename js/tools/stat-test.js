/* Stat Test: assumption checks, a test advisor, two-group, multi-group and two-way tests with post-hoc
   comparisons, a publication figure with P value brackets and a ready Statistical Analysis paragraph.
   The maths lives in js/lib/biostats.js and is checked against SciPy and statsmodels in tests/biostats.test.js. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const ONE_DEFAULT = "Control\tLow dose\tHigh dose\n100.2\t118.4\t146.1\n94.8\t121.9\t152.7\n103.5\t112.6\t139.8\n97.1\t125.3\t149.4\n101.9\t116.0\t158.2\n96.4\t120.7\t143.5";
  const TWO_DEFAULT = ["Genotype\tTime\tValue",
    "WT\t0 h\t10.2", "WT\t0 h\t9.8", "WT\t0 h\t10.6", "WT\t0 h\t10.1",
    "WT\t6 h\t11.4", "WT\t6 h\t12.0", "WT\t6 h\t11.1", "WT\t6 h\t11.8",
    "WT\t24 h\t13.2", "WT\t24 h\t12.7", "WT\t24 h\t13.6", "WT\t24 h\t13.0",
    "KO\t0 h\t10.5", "KO\t0 h\t10.0", "KO\t0 h\t10.9", "KO\t0 h\t10.3",
    "KO\t6 h\t13.1", "KO\t6 h\t12.6", "KO\t6 h\t13.7", "KO\t6 h\t13.0",
    "KO\t24 h\t18.4", "KO\t24 h\t17.5", "KO\t24 h\t19.1", "KO\t24 h\t18.0"].join("\n");

  const TEST_OPTIONS = [{ value: "auto", label: "Automatic (advisor)" },
    { value: "student", label: "Student's t test" }, { value: "welch", label: "Welch's t test" }, { value: "paired", label: "Paired t test" },
    { value: "mannwhitney", label: "Mann-Whitney U" }, { value: "wilcoxon", label: "Wilcoxon signed-rank" },
    { value: "anova", label: "One-way ANOVA" }, { value: "welch-anova", label: "Welch's ANOVA" }, { value: "bf-anova", label: "Brown-Forsythe ANOVA" }, { value: "kruskal", label: "Kruskal-Wallis" }];
  const POST_OPTIONS = [{ value: "auto", label: "Automatic" }, { value: "tukey", label: "Tukey's HSD (all pairs)" }, { value: "dunnett", label: "Dunnett (vs control)" },
    { value: "gameshowell", label: "Games-Howell (all pairs)" }, { value: "dunn", label: "Dunn (rank-based)" }, { value: "pairt", label: "Pairwise Welch t tests" }, { value: "none", label: "None" }];

  XK.registerTool({
    id: "stat-test",
    method: "<p>Assumptions are checked first: the Shapiro&ndash;Wilk test on each group (on the paired differences for a paired design), using Royston&rsquo;s approximation to W and its normal transformation for the P value, and the Brown&ndash;Forsythe test (Levene&rsquo;s test on distances from the median) for equal variances. The advisor then proposes a test from the number of groups, the design, normality and variance, and every choice can be overridden.</p><p>Two groups: Student&rsquo;s, Welch&rsquo;s or paired t test (two-sided, with the 95% confidence interval of the difference), Mann&ndash;Whitney U (exact distribution when there are no ties and n<sub>1</sub>&nbsp;+&nbsp;n<sub>2</sub>&nbsp;&le;&nbsp;40, otherwise the normal approximation with tie and continuity corrections) and the Wilcoxon signed-rank test (exact for n&nbsp;&le;&nbsp;50 without ties; zero differences are dropped). Three or more groups: one-way ANOVA, Welch&rsquo;s ANOVA, the Brown&ndash;Forsythe ANOVA (F*) or Kruskal&ndash;Wallis (tie-corrected H against the chi-square distribution), followed by Tukey&ndash;Kramer, Games&ndash;Howell, Dunnett (exact multivariate t, any group sizes), Dunn or pairwise Welch t comparisons. For Dunn and pairwise t tests the table lists the raw P with the Bonferroni, Holm&ndash;Bonferroni and Benjamini&ndash;Hochberg (false discovery rate) adjustments side by side, and the brackets use the one you select. Two factors: a Type III two-way ANOVA with sum-to-zero coding and simple-effect comparisons that use the pooled error with &Scaron;&iacute;d&aacute;k, Tukey or Bonferroni adjustment.</p><p class=\"note\">Scope: the Tukey, Games&ndash;Howell and Dunnett P values come from numerical integration of the studentized range and multivariate t distributions (accurate to about 10<sup>&minus;6</sup>); the Kruskal&ndash;Wallis and Dunn P values and the large-sample rank tests rely on normal and chi-square approximations that are rough below about five values per group. With fewer than eight values per group the normality and variance checks cannot show that an assumption holds. Repeated-measures designs with three or more conditions are not covered.</p>",
    title: "Stat Test Analyzer",
    symbol: "St",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "stats", "biostats", "figui", "grid", "datatable"],
    remember: false,
    summary: "Checks normality and variance, recommends a t test, ANOVA or rank test with post-hoc comparisons, and draws the figure with P values.",
    keywords: "statistics hypothesis test t test welch student paired mann whitney wilcoxon anova welch anova kruskal wallis tukey dunnett dunn bonferroni holm benjamini hochberg fdr multiple testing correction games howell shapiro wilk normality levene brown forsythe two-way anova post hoc multiple comparisons p value significance asterisk bracket violin box scatter bar",
    render(root) {
      const F = XK.figui, S = XK.stats, P = XK.plot, B = XK.biostats, PD = XK.pipeData;
      const store = XK.store("stat-test", {
        design: "one", data: ONE_DEFAULT, data2: TWO_DEFAULT, paired: false, test: "auto", post: "auto", control: "", dunnAdjust: "holm",
        pStyle: "exact", plot: "scatter", error: "sd", brackets: "sig", scope: "B within A", method: "sidak",
        look: { yLabel: "Response", palette: "okabe", legend: false },
      });
      const st = store.data;

      const stage = h("div", { class: "fig-stage" });
      const readout = h("div", { class: "card" });
      const errorEl = h("p", { class: "fig-error" });
      const methodsRow = XK.methodsCite.row();
      let source = null;
      let lastRep = null;

      const oneField = XK.dataTable.create({ name: "stat-test", label: "Data (one column per group)", text: st.data, minRows: 6,
        allowDynamicColumns: true, dynamicLabel: "Group", dynamicName: (i) => "Group " + i, minDynamic: 2, addLabel: "Add group",
        dynamicExample: [[100, 118], [94, 122]],
        onChange: () => { st.data = oneField.value; store.touch(); draw(); } });
      const twoField = XK.dataTable.create({ name: "stat-test-two", label: "Data (one row per measurement)", text: st.data2, minRows: 8,
        columns: [{ key: "A", label: "Factor A", type: "text", required: true, placeholder: "WT", aliases: ["genotype", "group", "treatment", "factor1"], example: ["WT", "WT"] },
          { key: "B", label: "Factor B", type: "text", required: true, placeholder: "0 h", aliases: ["time", "dose", "condition", "factor2"], example: ["0 h", "6 h"] },
          { key: "Value", label: "Value", type: "number", required: true, placeholder: "10.2", aliases: ["y", "response", "measurement"], example: ["10.2", "11.4"] }],
        onChange: () => { st.data2 = twoField.value; store.touch(); draw(); } });
      const oneWrap = h("div", { class: "field" }, h("label", null, "Data"), oneField.el);
      const twoWrap = h("div", { class: "field" }, h("label", null, "Data"), twoField.el);

      // The hidden attribute loses to display rules on grid and flex containers, so hide with display.
      const hide = (el, on) => { el.style.display = on ? "none" : ""; };
      const upd = (key) => (e) => { st[key] = e.target.type === "checkbox" ? e.target.checked : e.target.value; store.touch(); draw(); };
      const designSel = F.select(st.design, [{ value: "one", label: "One factor (compare groups)" }, { value: "two", label: "Two factors (A \u00d7 B)" }], (e) => { st.design = e.target.value; store.touch(); showDesign(); draw(); });
      const testSel = F.select(st.test, TEST_OPTIONS, upd("test"));
      const postSel = F.select(st.post, POST_OPTIONS, upd("post"));
      const controlSel = F.select(st.control, [{ value: "", label: "First group" }], upd("control"));
      const dunnSel = F.select(st.dunnAdjust, [{ value: "holm", label: "Holm" }, { value: "bonferroni", label: "Bonferroni" }, { value: "bh", label: "Benjamini\u2013Hochberg (FDR)" }, { value: "none", label: "None" }], upd("dunnAdjust"));
      const pairedBox = F.checkbox("Paired (same subject in both groups)", st.paired, upd("paired"));
      const plotSel = F.select(st.plot, [{ value: "scatter", label: "Scatter with mean" }, { value: "bar", label: "Bars with points" }, { value: "box", label: "Box plot" }, { value: "violin", label: "Violin with points" }], upd("plot"));
      const errSel = F.select(st.error, [{ value: "sd", label: "SD" }, { value: "sem", label: "SEM" }, { value: "ci", label: "95% CI" }, { value: "none", label: "None" }], upd("error"));
      const pSel = F.select(st.pStyle, [{ value: "exact", label: "Exact (P = 0.0032)" }, { value: "stars", label: "Asterisks (* / ** / ***)" }], upd("pStyle"));
      const brSel = F.select(st.brackets, [{ value: "sig", label: "Significant only" }, { value: "all", label: "All pairs" }, { value: "none", label: "None" }], upd("brackets"));
      const scopeSel = F.select(st.scope, [{ value: "B within A", label: "Levels of B within each A" }, { value: "A within B", label: "Levels of A within each B" }, { value: "all", label: "All cells" }], upd("scope"));
      const methodSel = F.select(st.method, [{ value: "sidak", label: "\u0160\u00edd\u00e1k" }, { value: "tukey", label: "Tukey" }, { value: "bonferroni", label: "Bonferroni" }], upd("method"));

      const oneOpts = h("div", { class: "fig-opts" }, F.field("Test", testSel), F.field("Post-hoc comparisons", postSel), F.field("Control group (Dunnett)", controlSel), F.field("Correction (Dunn / pairwise t)", dunnSel));
      const twoOpts = h("div", { class: "fig-opts" }, F.field("Compare", scopeSel), F.field("Adjustment", methodSel));
      const pairWrap = h("div", { class: "fig-checks" }, pairedBox);
      const datasetSel = F.select("0", [{ value: "0", label: "" }], (e) => applyDataset(+e.target.value));
      const datasetField = h("div", { class: "fig-opts" }, F.field("Imported dataset", datasetSel));
      hide(datasetField, true);
      const importNote = h("p", { class: "fig-hint" });
      hide(importNote, true);

      function showDesign() {
        const one = st.design === "one";
        hide(oneWrap, !one); hide(twoWrap, one); hide(oneOpts, !one); hide(twoOpts, one); hide(pairWrap, !one);
      }

      // ---- data sent from the FCS, qPCR plate, plate reader and densitometry tools ----
      let imported = null;
      function applyDataset(i) {
        if (!imported) return;
        const ds = imported.datasets[i], m = PD.groupsMatrix(ds);
        if (!m) return;
        st.design = "one"; designSel.value = "one";
        oneField.setMatrix(m);
        st.data = oneField.value; store.touch();
        st.paired = false; pairedBox.checked = false;
        const yBox = look && look.el.querySelectorAll ? Array.from(look.el.querySelectorAll("label.fig-field")).find((l) => /^Y axis label/.test(l.textContent)) : null;
        if (ds.yLabel) { look.v.yLabel = ds.yLabel; st.look = Object.assign({}, st.look, { yLabel: ds.yLabel }); if (yBox && yBox.querySelector("input")) yBox.querySelector("input").value = ds.yLabel; }
        importNote.textContent = (imported.note || "") + (ds.note ? " " + ds.note : "") + (ds.unit ? " Values are in " + ds.unit + "." : "");
        hide(importNote, !importNote.textContent);
        showDesign(); draw();
      }
      const piped = XK.consumePipe("stat-test", root);
      if (piped && piped.payload && piped.payload.kind === "group-values" && piped.payload.datasets && piped.payload.datasets.length) {
        imported = piped.payload;
        st.design = "one"; st.paired = false; st.test = "auto"; st.post = "auto";
        const first = imported.datasets[0];
        oneField.setMatrix(PD.groupsMatrix(first));
        st.data = oneField.value;
        if (first.yLabel) st.look = Object.assign({}, st.look, { yLabel: first.yLabel });
        store.touch();
        designSel.value = "one"; testSel.value = "auto"; postSel.value = "auto";
      }

      const look = F.appearance(st.look, (v) => { st.look = v; store.touch(); draw(); }, {
        yLabel: "Response", noLegend: false,
        extraChecks: () => [],
      });
      if (imported) {
        datasetSel.textContent = "";
        imported.datasets.forEach((d, i) => datasetSel.appendChild(h("option", { value: String(i) }, d.label)));
        datasetSel.value = "0";
        hide(datasetField, imported.datasets.length < 2);
        const first = imported.datasets[0];
        importNote.textContent = (imported.note || "") + (first.note ? " " + first.note : "") + (first.unit ? " Values are in " + first.unit + "." : "");
        hide(importNote, !importNote.textContent);
      }

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            h("div", { class: "fig-opts" }, F.field("Design", designSel)),
            datasetField, importNote, oneWrap, twoWrap,
            h("p", { class: "fig-hint" }, "One column per group with the name on the first line, or for two factors one row per measurement. Paste a block straight from a spreadsheet."),
            pairWrap, oneOpts, twoOpts,
            h("div", { class: "fig-opts" }, F.field("Plot", plotSel), F.field("Error bars", errSel), F.field("P values", pSel), F.field("Brackets", brSel))),
          look.el,
        ],
        stage: [stage, F.exportBar(() => stage.firstChild, "stat-test", [], { source: () => source }), errorEl, readout],
        sample: {
          id: "stat-test",
          load: () => {
            st.design = "one"; designSel.value = "one"; st.paired = false; pairedBox.checked = false; st.test = "auto"; st.post = "auto"; testSel.value = "auto"; postSel.value = "auto";
            oneField.value = st.data = ONE_DEFAULT; store.touch(); showDesign(); draw();
          },
          clear: () => { oneField.value = st.data = ""; twoField.value = st.data2 = ""; store.touch(); draw(); },
          tip: "Assumption checks pick the test; read the effect size beside P and the adjustment. Export the figure or copy Methods." },
      });
      showDesign();

      // ---------- helpers ----------
      const fmtN = (v) => (isFinite(v) ? P.fmtVal(v) : "\u2014");
      const pCell = (p) => (isFinite(p) ? (p < 0.0001 ? "< 0.0001" : p.toPrecision(2)) : "\u2014");
      const quartile = (arr, q) => {
        const s = arr.slice().sort((a, b) => a - b), pos = (s.length - 1) * q, lo = Math.floor(pos);
        return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (pos - lo);
      };
      const errOf = (d) => (st.error === "sd" ? d.sd : st.error === "sem" ? d.sem : st.error === "ci" ? (d.n > 1 ? S.tCrit(0.05, d.n - 1) * d.sem : 0) : 0) || 0;
      const bracketLabel = (p) => (st.pStyle === "stars" ? B.fmtP(p, "stars") : B.fmtP(p));
      const safeCite = (cite) => (...keys) => {
        const ok = keys.filter((k) => k && XK.methodsCite.REFS[k]);
        return ok.length ? cite.apply(null, ok) : "";
      };
      const tbl = (head, rows) => h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, head.map((t) => h("th", null, t)))),
        h("tbody", null, rows.map((r) => h("tr", { class: r.cls || null }, (r.cells || r).map((c) => h("td", null, c)))))));
      const SCOPE = "Tukey, Games\u2013Howell and Dunnett P values come from numerical integration; Kruskal\u2013Wallis, Dunn and large-sample rank tests are approximations, rough below about five values per group; with fewer than eight values per group the normality and variance checks cannot show that an assumption holds.";

      /** Gaussian kernel density of one group over its range (Silverman bandwidth); polygon points as [y, half-width in 0..1]. */
      function kde(values) {
        const n = values.length, lo = Math.min(...values), hi = Math.max(...values);
        const s = S.sd(values), iqr = quartile(values, 0.75) - quartile(values, 0.25);
        let bw = 0.9 * Math.min(s || Infinity, iqr / 1.34 || Infinity) * Math.pow(n, -0.2);
        if (!isFinite(bw) || !(bw > 0)) bw = (hi - lo) / 10 || 1;
        const pts = [];
        const steps = 48;
        let peak = 0;
        for (let i = 0; i <= steps; i++) {
          const y = lo + (hi - lo) * i / steps || lo;
          let d = 0;
          for (const v of values) d += Math.exp(-0.5 * ((y - v) / bw) ** 2);
          pts.push([y, d]); peak = Math.max(peak, d);
        }
        return pts.map(([y, d]) => [y, d / peak]);
      }

      function drawGroups(fig, groups, names, describe, colorOf, idxOf) {
        groups.forEach((g, i) => {
          const c = colorOf(i), d = describe[i], x = idxOf(i);
          if (st.plot === "bar") fig.bar(x, d.mean, { fill: c, opacity: 0.85, radius: 2 });
          if (st.plot === "violin" && g.length > 1) {
            const half = fig.bandWidth() * 0.4, cx = fig.X(x);
            const pts = kde(g);
            const right = pts.map(([y, w]) => (cx + w * half).toFixed(2) + "," + fig.Y(y).toFixed(2));
            const left = pts.slice().reverse().map(([y, w]) => (cx - w * half).toFixed(2) + "," + fig.Y(y).toFixed(2));
            fig.add("polygon", { points: right.concat(left).join(" "), fill: c, "fill-opacity": 0.28, stroke: c, "stroke-width": 1.2 }, "data");
          }
          if (st.plot === "box" && g.length > 1) {
            const q1 = quartile(g, 0.25), med = quartile(g, 0.5), q3 = quartile(g, 0.75), lo = Math.min(...g), hi = Math.max(...g);
            fig.segment(x, lo, q1, { color: c }); fig.segment(x, q3, hi, { color: c });
            fig.hline(x, lo, { color: c, frac: 0.35, width: 1.2 }); fig.hline(x, hi, { color: c, frac: 0.35, width: 1.2 });
            fig.rect(x, q1, q3, { fill: c, opacity: 0.22, stroke: c, strokeWidth: 1.3, radius: 2 });
            fig.hline(x, med, { color: c, width: 2.2 });
          }
          if (st.plot !== "box" && st.error !== "none" && g.length > 1) {
            const e = errOf(d);
            fig.errorBar(x, d.mean - e, d.mean + e, { color: st.plot === "bar" ? "#1a1a1a" : c, cap: fig.bandWidth() * 0.18 });
          }
          if (st.plot === "box" ? true : true) {
            const offs = fig.swarm(g, { size: 3.6, frac: st.plot === "violin" ? 0.35 : 0.6 });
            g.forEach((y, k) => fig.point(x, y, { offset: offs[k], size: 3.6, fill: st.plot === "bar" ? "#1a1a1a" : c, opacity: st.plot === "bar" ? 0.55 : 0.85 }));
          }
          if (st.plot === "scatter" || st.plot === "violin") fig.hline(x, d.mean, { color: "#1a1a1a", width: 2, frac: 0.55 });
        });
      }

      // ---------- one factor ----------
      function drawOne() {
        const parsed = F.columnGroups(st.data);
        const items = [];
        parsed.groups.forEach((g, i) => { if (g.length) items.push({ name: parsed.names[i] || "Group " + (i + 1), values: g }); });
        // Keep the control menu in step with the group names.
        const wantNames = ["", ...items.map((x) => x.name)];
        if (String(wantNames) !== String(Array.from(controlSel.options).map((o) => o.value))) {
          controlSel.textContent = "";
          controlSel.appendChild(h("option", { value: "" }, "First group"));
          items.forEach((x) => controlSel.appendChild(h("option", { value: x.name }, x.name)));
          controlSel.value = items.some((x) => x.name === st.control) ? st.control : "";
        }
        if (items.length < 2) { errorEl.textContent = "Paste at least two columns of numbers, with the group name on the first line."; return; }
        pairedBox.parentNode && (pairedBox.parentNode.style.display = items.length === 2 ? "" : "none");
        const controlIdx = Math.max(0, items.findIndex((x) => x.name === st.control));
        let rep;
        try { rep = B.analyze({ groups: items, paired: st.paired && items.length === 2, test: st.test, post: st.post, control: controlIdx, dunnAdjust: st.dunnAdjust }); }
        catch (e) { errorEl.textContent = e.message; return; }
        lastRep = rep;
        const names = rep.names, groups = rep.values, d = rep.describe, k = rep.k;

        // ---- figure ----
        const pairs = k === 2 ? [{ i: 0, j: 1, padj: rep.main.p, p: rep.main.p }] : rep.pairs;
        const shown = st.brackets === "none" ? [] : pairs.filter((p) => isFinite(p.padj) && (st.brackets === "all" || p.padj < 0.05)).map((p) => ({ i: Math.min(p.i, p.j), j: Math.max(p.i, p.j), padj: p.padj }));
        const all = [].concat(...groups);
        let yMax = Math.max(...all, ...d.map((x) => x.mean + errOf(x)));
        let yMin = Math.min(...all, ...d.map((x) => x.mean - errOf(x)));
        if (st.plot === "bar" && yMin > 0) yMin = 0;
        const span = yMax - yMin || 1;
        if (shown.length) yMax += span * 0.1 * Math.min(shown.length, 5);
        const v = look.v;
        const fig = P.figure(F.figureOpts(v, { xLabel: v.xLabel }));
        fig.xBand(names, 0.35); fig.yAxis(yMin, yMax); fig.axes({ rotateX: names.join("").length > 34 });
        drawGroups(fig, groups, names, d, (i) => fig.colors[i % fig.colors.length], (i) => i);
        if (rep.paired) {   // a line per pair, so the pairing stays visible
          for (let r = 0; r < groups[0].length; r++) fig.line([[0, groups[0][r]], [1, groups[1][r]]], { color: "#8a8a90", width: 1 });
        }
        shown.sort((a, b) => (a.j - a.i) - (b.j - b.i));
        let level = 0;
        for (const p of shown) {
          const top = Math.max(...groups.slice(p.i, p.j + 1).map((g, q) => Math.max(...g, d[p.i + q].mean + errOf(d[p.i + q]))));
          fig.bracket(p.i, p.j, Math.min(top + span * (0.05 + 0.085 * level++), fig.yRange()[1]), bracketLabel(p.padj));
        }
        stage.appendChild(fig.svg);

        // ---- source data ----
        const mainP = rep.main.p;
        source = {
          what: { scatter: "Dots show individual values; the line marks the group mean.", bar: "Bars show the group mean with individual values overlaid.",
            box: "Boxes show the median and quartiles (linear interpolation), whiskers the minimum and maximum, with individual values overlaid.",
            violin: "Violins show a Gaussian kernel density of each group over its range, with individual values and the group mean." }[st.plot],
          groups: names.map((n, i) => ({ name: n, values: groups[i], mean: d[i].mean, sd: d[i].sd, sem: d[i].sem, n: d[i].n })),
          errorBar: st.plot !== "box" && st.error !== "none" ? { sd: "SD", sem: "SEM", ci: "95% CI" }[st.error] : "none",
          tests: [{ label: k === 2 ? names[0] + " vs " + names[1] : "All groups", test: rep.testName, p: mainP, n: all.length }]
            .concat(k >= 3 ? rep.pairs.map((p) => ({ label: names[p.i] + " vs " + names[p.j], test: rep.postName, p: p.p, padj: p.padj })) : []),
          testText: rep.testName + (k >= 3 && rep.postName ? ", then " + rep.postName + (rep.dunnAdjust ? " with " + B.ADJUST_NAMES[rep.dunnAdjust] + " adjustment" : "") : "") + " (two-sided).",
          starKey: "*P < 0.05, **P < 0.01, ***P < 0.001, ****P < 0.0001; ns, not significant" + (k >= 3 ? " (adjusted P)." : "."),
          comments: ["Normality (Shapiro-Wilk): " + rep.normality.map((r) => r.name + " W = " + fmtN(r.W) + ", P = " + pCell(r.p)).join("; "),
            rep.variance ? "Equal variances (Brown-Forsythe): F = " + fmtN(rep.variance.F) + ", P = " + pCell(rep.variance.p) : ""].filter(Boolean),
        };

        // ---- readout ----
        readout.appendChild(h("h3", null, "1. Assumption checks"));
        readout.appendChild(tbl(["Group", "n", "Mean", "SD", "Shapiro\u2013Wilk W", "P"],
          (rep.paired ? rep.normality.map((r) => ({ cells: [r.name, String(r.n), "", "", fmtN(r.W), pCell(r.p)], cls: r.p < 0.05 ? "is-missing" : null }))
            : names.map((n, i) => { const r = rep.normality[i]; return { cells: [n, String(d[i].n), fmtN(d[i].mean), fmtN(d[i].sd), fmtN(r.W), pCell(r.p)], cls: r.p < 0.05 ? "is-missing" : null }; }))));
        if (rep.variance) readout.appendChild(h("p", { class: "fig-hint" }, "Brown\u2013Forsythe test of equal variances: F(" + rep.variance.df1 + ", " + rep.variance.df2 + ") = " + fmtN(rep.variance.F) + ", " + B.fmtP(rep.variance.p) + "."));
        readout.appendChild(h("h3", null, "2. Advisor"));
        readout.appendChild(h("p", null, h("strong", null, "Recommended: " + (B.TEST_NAMES[rep.advice.test] || "")),
          (rep.advice.post ? " with " + B.POST_NAMES[rep.advice.post] + " comparisons" : "") + ". " + rep.advice.why.join(" ")));
        if (rep.overridden) readout.appendChild(h("p", { class: "fig-hint" }, "You chose " + rep.testName + " instead of the recommendation."));
        else if (st.test !== "auto" && st.test !== rep.test) readout.appendChild(h("p", { class: "fig-hint" }, "That test does not apply to " + k + " group" + (k === 1 ? "" : "s") + "; " + rep.testName + " was used."));
        const warn = rep.advice.caution.slice();
        names.forEach((n, i) => { if (d[i].n < 3) warn.push(n + " has only " + d[i].n + " value" + (d[i].n === 1 ? "" : "s") + ": a test on fewer than three replicates says very little."); });
        if (rep.paired) warn.push("Pairs are matched by row: row 1 of the first column with row 1 of the second.");
        const wEl = XK.benchAlerts(warn); if (wEl) readout.appendChild(wEl);

        readout.appendChild(h("h3", null, "3. Result"));
        const m = rep.main;
        let line;
        if (["student", "welch", "paired"].includes(rep.test)) line = rep.testName + ": t(" + (rep.test === "welch" ? m.df.toFixed(2) : m.df) + ") = " + fmtN(m.t) + ", " + B.fmtP(m.p) + "; mean difference " + fmtN(m.diff) + " (95% CI " + fmtN(m.ciLow) + " to " + fmtN(m.ciHigh) + ")";
        else if (rep.test === "mannwhitney") line = "Mann\u2013Whitney U = " + fmtN(m.Umin) + " (" + m.method + "), " + B.fmtP(m.p) + "; medians " + fmtN(d[0].median) + " and " + fmtN(d[1].median);
        else if (rep.test === "wilcoxon") line = "Wilcoxon signed-rank W = " + fmtN(m.W) + ", n = " + m.n + (m.zeros ? " (" + m.zeros + " zero difference" + (m.zeros === 1 ? "" : "s") + " dropped)" : "") + " (" + m.method + "), " + B.fmtP(m.p);
        else if (rep.test === "kruskal") line = "Kruskal\u2013Wallis H(" + m.df + ") = " + fmtN(m.H) + ", " + B.fmtP(m.p);
        else line = rep.testName + ": F(" + m.df1 + ", " + (Number.isInteger(m.df2) ? m.df2 : m.df2.toFixed(2)) + ") = " + fmtN(m.F) + ", " + B.fmtP(m.p);
        readout.appendChild(h("p", null, line + "."));
        if (k >= 3 && rep.pairs.length) {
          readout.appendChild(h("p", { class: "fig-hint" }, rep.postName + (rep.post === "dunnett" ? " against " + names[rep.control] : "") + ":"));
          if (rep.post === "dunn" || rep.post === "pairt") {
            // Raw P and the three corrections side by side; the stars and brackets use the chosen one.
            const chosen = { bonferroni: "Bonferroni", holm: "Holm", bh: "BH (FDR)", none: "raw" }[rep.dunnAdjust];
            readout.appendChild(tbl(["Comparison", rep.post === "dunn" ? "Rank-mean difference" : "Mean difference", "Raw P", "Bonferroni", "Holm", "BH (FDR)", "Stars (" + chosen + ")"],
              rep.pairs.map((p) => ({ cells: [names[p.i] + " vs " + names[p.j], fmtN(p.diff), pCell(p.p), pCell(p.pBonferroni), pCell(p.pHolm), pCell(p.pBH), B.fmtP(p.padj, "stars")] }))));
            readout.appendChild(h("p", { class: "fig-hint" }, "Bonferroni multiplies each P by the number of comparisons; Holm is its step-down refinement and controls the same family-wise error rate with more power; Benjamini\u2013Hochberg controls the false discovery rate and is the most permissive, so use it for exploratory screens."));
          } else {
            readout.appendChild(tbl(["Comparison", "Mean difference", "Adjusted P", ""],
              rep.pairs.map((p) => ({ cells: [names[p.i] + " vs " + names[p.j], fmtN(p.diff), pCell(p.padj), B.fmtP(p.padj, "stars")] }))));
          }
        }
        readout.appendChild(h("p", { class: "fig-hint" }, "Scope: " + SCOPE));
        methodsRow.set(() => XK.methodsCite.build((cite) => [B.methodsText(rep, { approx: "" }, safeCite(cite)) + (st.plot === "box" ? " Boxes show the median and quartiles, with whiskers to the minimum and maximum." : "")]));
        readout.appendChild(methodsRow.el);
        const text = rep.testName + " on " + names.map((n, i) => n + " (n = " + d[i].n + ", mean " + fmtN(d[i].mean) + " \u00b1 " + fmtN(d[i].sd) + " SD)").join(", ") + ": " + line
          + (k >= 3 ? "; " + rep.pairs.map((p) => names[p.i] + " vs " + names[p.j] + " " + B.fmtP(p.padj)).join("; ") : "");
        const fBar = XK.formulaBar(text); if (fBar) readout.appendChild(fBar);
      }

      // ---------- two factors ----------
      function drawTwo() {
        const rows = F.parseGrid(st.data2).filter((r) => r.length >= 3);
        const header = rows.length && !isFinite(F.num(rows[0][2])) ? rows.shift() : ["Factor A", "Factor B", "Value"];
        const recs = [];
        for (const r of rows) { const y = F.num(r[2]); if (isFinite(y) && String(r[0]).trim() && String(r[1]).trim()) recs.push({ a: String(r[0]).trim(), b: String(r[1]).trim(), y }); }
        if (recs.length < 4) { errorEl.textContent = "Paste rows of Factor A, Factor B and Value (at least two levels of each)."; return; }
        let fit, post;
        try { fit = B.twoWayAnova(recs); } catch (e) { errorEl.textContent = e.message; return; }
        fit.factorA = String(header[0] || "A").trim(); fit.factorB = String(header[1] || "B").trim();
        post = B.twoWayPost(fit, st.scope, st.method);
        const cells = fit.cells, nb = fit.levelsB.length;
        const resid = [].concat(...cells.map((c) => c.values.map((v) => v - c.mean)));
        const sw = B.shapiroWilk(resid), lev = B.levene(cells.map((c) => c.values));

        const shown = st.brackets === "none" ? [] : post.comparisons.filter((c) => st.brackets === "all" || c.padj < 0.05);
        const flat = cells.map((c) => c.a + " " + c.b);
        const all = recs.map((r) => r.y);
        const dsc = cells.map((c) => ({ n: c.n, mean: c.mean, sd: c.sd, sem: c.n > 1 ? c.sd / Math.sqrt(c.n) : NaN }));
        let yMax = Math.max(...all, ...dsc.map((x) => x.mean + errOf(x))), yMin = Math.min(...all, ...dsc.map((x) => x.mean - errOf(x)));
        if (st.plot === "bar" && yMin > 0) yMin = 0;
        const span = yMax - yMin || 1;
        if (shown.length) yMax += span * 0.1 * Math.min(shown.length, 6);
        const fig = P.figure(F.figureOpts(look.v, { xLabel: look.v.xLabel }));
        fig.xBand(flat, 0.25); fig.yAxis(yMin, yMax); fig.axes({ rotateX: true });
        drawGroups(fig, cells.map((c) => c.values), flat, dsc, (i) => fig.colors[cells[i].ib % fig.colors.length], (i) => i);
        if (look.v.legend) fig.legend(fit.levelsB.map((lv, i) => ({ label: fit.factorB + ": " + lv, color: fig.colors[i % fig.colors.length] })));
        shown.sort((a, b) => Math.abs(cells.indexOf(a.c2) - cells.indexOf(a.c1)) - Math.abs(cells.indexOf(b.c2) - cells.indexOf(b.c1)));
        let level = 0;
        for (const c of shown) {
          const i = cells.indexOf(c.c1), j = cells.indexOf(c.c2), lo = Math.min(i, j), hi = Math.max(i, j);
          const top = Math.max(...cells.slice(lo, hi + 1).map((q, n) => Math.max(...q.values, dsc[lo + n].mean + errOf(dsc[lo + n]))));
          fig.bracket(lo, hi, Math.min(top + span * (0.05 + 0.085 * level++), fig.yRange()[1]), bracketLabel(c.padj));
        }
        stage.appendChild(fig.svg);

        source = {
          what: "Each position is one combination of " + fit.factorA + " and " + fit.factorB + "; points are individual values.",
          groups: cells.map((c, i) => ({ name: flat[i], values: c.values, mean: c.mean, sd: dsc[i].sd, sem: dsc[i].sem, n: c.n })),
          errorBar: st.plot !== "box" && st.error !== "none" ? { sd: "SD", sem: "SEM", ci: "95% CI" }[st.error] : "none",
          tests: fit.table.map((r) => ({ label: r.name === "A" ? fit.factorA : r.name === "B" ? fit.factorB : fit.factorA + " \u00d7 " + fit.factorB, test: "Two-way ANOVA (Type III)", p: r.p, n: fit.N }))
            .concat(post.comparisons.map((c) => ({ label: c.c1.a + " " + c.c1.b + " vs " + c.c2.a + " " + c.c2.b, test: "Simple effect, " + { sidak: "\u0160\u00edd\u00e1k", tukey: "Tukey", bonferroni: "Bonferroni" }[st.method], p: c.p, padj: c.padj }))),
          testText: "Two-way ANOVA (Type III sums of squares), then simple-effect comparisons with the pooled error and a " + { sidak: "\u0160\u00edd\u00e1k", tukey: "Tukey", bonferroni: "Bonferroni" }[st.method] + " adjustment.",
          starKey: "*P < 0.05, **P < 0.01, ***P < 0.001, ****P < 0.0001; ns, not significant (adjusted P).",
          comments: ["Normality of residuals (Shapiro-Wilk): W = " + fmtN(sw.W) + ", P = " + pCell(sw.p), "Equal variances across cells (Brown-Forsythe): P = " + pCell(lev.p)],
        };

        readout.appendChild(h("h3", null, "1. Assumption checks"));
        readout.appendChild(h("p", null, "Residuals (value minus its cell mean): Shapiro\u2013Wilk W = " + fmtN(sw.W) + ", " + B.fmtP(sw.p) + ". Equal variances across the " + cells.length + " cells (Brown\u2013Forsythe): " + B.fmtP(lev.p) + "."));
        const warn = [];
        if (isFinite(sw.p) && sw.p < 0.05) warn.push("The residuals do not look normal. This tool has no rank-based two-way test: transform the data or interpret with care.");
        if (isFinite(lev.p) && lev.p < 0.05) warn.push("The variances differ between cells; the ANOVA assumes they are equal.");
        if (Math.min(...cells.map((c) => c.n)) < 3) warn.push("Some cells have fewer than three values, so the error estimate rests on very little data.");
        if (!fit.replicated) warn.push("There is one value per combination, so the interaction cannot be separated from error and was left out.");
        if (new Set(cells.map((c) => c.n)).size > 1) warn.push("The design is unbalanced; Type III sums of squares are used.");
        warn.push("Normality and variance checks have little power with fewer than eight values per cell.");
        const wEl = XK.benchAlerts(warn); if (wEl) readout.appendChild(wEl);
        readout.appendChild(h("h3", null, "2. Two-way ANOVA (Type III)"));
        const nameOf = (n) => (n === "A" ? fit.factorA : n === "B" ? fit.factorB : fit.factorA + " \u00d7 " + fit.factorB);
        readout.appendChild(tbl(["Source", "SS", "df", "MS", "F", "P"],
          fit.table.map((r) => ({ cells: [nameOf(r.name), fmtN(r.ss), String(r.df), fmtN(r.ms), fmtN(r.F), B.fmtP(r.p)] }))
            .concat([{ cells: ["Residual", fmtN(fit.residual.ss), String(fit.residual.df), fmtN(fit.residual.ms), "", ""] }])));
        readout.appendChild(h("h3", null, "3. Simple effects"));
        readout.appendChild(h("p", { class: "fig-hint" }, "Each comparison uses the pooled error (MSE = " + fmtN(fit.msE) + ", df = " + fit.dfRes + "). The family of comparisons used for the " + { sidak: "\u0160\u00edd\u00e1k", tukey: "Tukey", bonferroni: "Bonferroni" }[st.method] + " adjustment is the set listed together."));
        readout.appendChild(tbl(["Family", "Comparison", "Difference", "Adjusted P", ""],
          post.comparisons.map((c) => ({ cells: [c.family, c.c1.a + " " + c.c1.b + " vs " + c.c2.a + " " + c.c2.b, fmtN(c.diff), pCell(c.padj), B.fmtP(c.padj, "stars")] }))));
        readout.appendChild(h("p", { class: "fig-hint" }, "Scope: " + SCOPE));
        const adjName = { sidak: "\u0160\u00edd\u00e1k", tukey: "Tukey", bonferroni: "Bonferroni" }[st.method];
        methodsRow.set(() => XK.methodsCite.build((cite) => {
          const c = safeCite(cite);
          return ["Group sizes ranged from " + Math.min(...cells.map((x) => x.n)) + " to " + Math.max(...cells.map((x) => x.n)) + " per combination of " + fit.factorA + " and " + fit.factorB + " (N = " + fit.N + "). "
            + "Normality of the residuals was assessed with the Shapiro\u2013Wilk test " + c("royston") + " and homogeneity of variance across cells with the Brown\u2013Forsythe test. "
            + "The effects of " + fit.factorA + ", " + fit.factorB + (fit.replicated ? " and their interaction" : "") + " were tested with a two-way analysis of variance using Type III sums of squares with sum-to-zero coding. "
            + "Simple effects were compared with t tests on the pooled error term (" + fit.dfRes + " degrees of freedom), adjusted by the " + adjName + " method for the comparisons listed together" + (st.method === "tukey" ? " " + c("tukey") : "") + ". "
            + "Tests were two-sided and P < 0.05 was considered significant."];
        }));
        readout.appendChild(methodsRow.el);
        const fBar = XK.formulaBar("Two-way ANOVA (Type III) " + fit.table.map((r) => nameOf(r.name) + " F(" + r.df + ", " + fit.residual.df + ") = " + fmtN(r.F) + ", " + B.fmtP(r.p)).join("; ")); if (fBar) readout.appendChild(fBar);
      }

      function draw() {
        errorEl.textContent = ""; stage.textContent = ""; readout.textContent = "";
        source = null; lastRep = null;
        methodsRow.set(() => "");
        if (st.design === "two") drawTwo(); else drawOne();
      }

      // Hand the current groups to other tools only as plain numbers.
      draw();
    },
  });
})(XK);
