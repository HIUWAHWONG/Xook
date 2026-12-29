/* Sample size and statistical power: how many per group, and what a planned experiment can detect. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  XK.registerTool({
    id: "power",
    method: "<p>Two means: power of a two-sided two-sample t test, <code>power = P(|T&prime;| &gt; t<sub>crit</sub>)</code> with T&prime; noncentral t, df = n<sub>1</sub> + n<sub>2</sub> &minus; 2, noncentrality <em>&delta;</em> = d&middot;&radic;(n<sub>1</sub>n<sub>2</sub>/(n<sub>1</sub>+n<sub>2</sub>)) and d = (mean<sub>2</sub> &minus; mean<sub>1</sub>)/SD (equal SD assumed). Two proportions: normal-approximation z test with pooled variance under H<sub>0</sub> and unpooled variance under H<sub>1</sub>. Sample size is the smallest n whose power reaches the target.</p><p class=\"note\">Scope: assumes normal data with equal variance (means) or large enough counts for the normal approximation (proportions); a pilot SD or effect size is an estimate, not a measurement. No literature value is cited because none was checked against a source.</p>",
    title: "Sample size & power",
    symbol: "Pw",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "stats", "figui"],
    remember: false,
    summary: "How many samples per group you need, or the power of the n you have — for two means or two proportions.",
    keywords: "sample size power analysis statistical power n per group cohen d effect size alpha beta t test proportions chi square animal protocol iacuc grant gpower minimum detectable difference",
    render(root) {
      const F = XK.figui, S = XK.stats, P = XK.plot;
      const store = XK.store("power", {
        mode: "means", solve: "n", mean1: "100", mean2: "120", sd: "18", n: "10",
        p1: "0.30", p2: "0.55", alpha: "0.05", power: "0.80", ratio: "1", attrition: "0",
        look: { xLabel: "n per group", yLabel: "Power", palette: "bright", legend: false },
      });
      const st = store.data;
      // A link such as "#/power?mean-group-a=50&mean-group-b=60" fills the fields; this tool keeps its
      // own store, so the shell's generic field restore does not apply to it.
      const lp = XK.linkParams;
      if (lp && lp.get) {
        const keys = { "mean-group-a": "mean1", "mean-group-b": "mean2", "standard-deviation": "sd", "proportion-group-a": "p1",
          "proportion-group-b": "p2", alpha: "alpha", "power-wanted": "power", "n-per-group": "n", "group-b-a": "ratio", attrition: "attrition" };
        let hit = false;
        Object.keys(keys).forEach((k) => { if (lp.has(k) && isFinite(Number(lp.get(k)))) { st[keys[k]] = lp.get(k); hit = true; } });
        if (["means", "props"].includes(lp.get("comparison"))) { st.mode = lp.get("comparison"); hit = true; }
        if (["n", "power"].includes(lp.get("work-out"))) { st.solve = lp.get("work-out"); hit = true; }
        if (hit) store.touch();
      }

      const stage = h("div", { class: "fig-stage" });
      const readout = h("div", { class: "card" });
      const errorEl = h("p", { class: "fig-error" });

      const num = (key, label, step) => {
        const i = h("input", { type: "text", inputmode: "decimal", "aria-label": label });
        i.value = st[key];
        i.addEventListener("input", () => { st[key] = i.value; store.touch(); draw(); });
        void step;
        return F.field(label, i);
      };
      const modeSel = F.select(st.mode, [{ value: "means", label: "Two means (t test)" }, { value: "props", label: "Two proportions" }],
        (e) => { st.mode = e.target.value; store.touch(); rebuild(); });
      const solveSel = F.select(st.solve, [{ value: "n", label: "Sample size" }, { value: "power", label: "Power of my n" }],
        (e) => { st.solve = e.target.value; store.touch(); rebuild(); });

      const inputs = h("div", { class: "fig-opts" });
      const card = h("section", { class: "card" },
        h("div", { class: "fig-opts" }, F.field("Comparison", modeSel), F.field("Work out", solveSel)), inputs);

      const look = F.appearance(st.look, (v) => { st.look = v; store.touch(); draw(); }, { xLabel: "n per group", yLabel: "Power", noLegend: true });
      F.frame(root, { controls: [card, look.el], stage: [stage, F.exportBar(() => stage.firstChild, "power-curve"), errorEl, readout] });

      function rebuild() {
        inputs.innerHTML = "";
        const fields = st.mode === "means"
          ? [num("mean1", "Mean, group A"), num("mean2", "Mean, group B"), num("sd", "Standard deviation")]
          : [num("p1", "Proportion, group A"), num("p2", "Proportion, group B")];
        fields.push(num("alpha", "α (two-sided)"));
        fields.push(st.solve === "n" ? num("power", "Power wanted") : num("n", "n per group"));
        fields.push(num("ratio", "Group B : A"));
        if (st.solve === "n") fields.push(num("attrition", "Attrition %"));
        fields.forEach((f) => inputs.appendChild(f));
        draw();
      }

      /** Power of a two-sample t test, from the noncentral t distribution. */
      function powerMeans(n1, n2, d, alpha) {
        const df = n1 + n2 - 2;
        if (df < 1) return 0;
        const nc = d * Math.sqrt(1 / (1 / n1 + 1 / n2));
        const tc = S.tCrit(alpha, df);
        return 1 - S.nctCDF(tc, df, nc) + S.nctCDF(-tc, df, nc);
      }
      /** Power of a two-proportion z test (pooled variance under the null). */
      function powerProps(n1, n2, p1, p2, alpha) {
        const pbar = (p1 * n1 + p2 * n2) / (n1 + n2);
        const se0 = Math.sqrt(pbar * (1 - pbar) * (1 / n1 + 1 / n2));
        const se1 = Math.sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2);
        if (!(se1 > 0)) return 0;
        const z = S.normInv(1 - alpha / 2);
        const diff = Math.abs(p1 - p2);
        return S.normCDF((diff - z * se0) / se1) + S.normCDF((-diff - z * se0) / se1);
      }

      function draw() {
        errorEl.textContent = ""; stage.innerHTML = ""; readout.innerHTML = "";
        const v = look.v, n = (k) => parseFloat(st[k]);
        const alpha = n("alpha"), ratio = n("ratio") > 0 ? n("ratio") : 1;
        if (!(alpha > 0 && alpha < 1)) { errorEl.textContent = "α must be between 0 and 1 (0.05 is the usual choice)."; return; }

        let d = NaN, effectText = "";
        if (st.mode === "means") {
          const diff = Math.abs(n("mean1") - n("mean2")), sd = n("sd");
          if (!(sd > 0)) { errorEl.textContent = "Enter a standard deviation above zero — usually from a pilot experiment or the literature."; return; }
          if (!(diff > 0)) { errorEl.textContent = "The two means are the same, so there is nothing to detect."; return; }
          d = diff / sd;
          effectText = `a difference of ${P.fmtVal(diff)} with a standard deviation of ${P.fmtVal(sd)} (Cohen's d = ${P.fmtVal(d)})`;
        } else {
          const p1 = n("p1"), p2 = n("p2");
          if (!(p1 >= 0 && p1 <= 1 && p2 >= 0 && p2 <= 1)) { errorEl.textContent = "Proportions are between 0 and 1 (0.30 means 30%)."; return; }
          if (p1 === p2) { errorEl.textContent = "The two proportions are the same, so there is nothing to detect."; return; }
          effectText = `${(p1 * 100).toFixed(0)}% against ${(p2 * 100).toFixed(0)}%`;
        }
        const powerAt = (n1) => (st.mode === "means" ? powerMeans(n1, Math.max(2, Math.round(n1 * ratio)), d, alpha)
          : powerProps(n1, Math.max(2, Math.round(n1 * ratio)), n("p1"), n("p2"), alpha));

        let n1 = null, achieved = null, target = null;
        if (st.solve === "n") {
          target = n("power");
          if (!(target > 0 && target < 1)) { errorEl.textContent = "Power is between 0 and 1 (0.80 is the usual choice)."; return; }
          for (let k = 2; k <= 100000; k++) { if (powerAt(k) >= target) { n1 = k; break; } }
          if (!n1) { errorEl.textContent = "Even 100 000 per group would not reach that power. Check the effect size."; return; }
          achieved = powerAt(n1);
        } else {
          n1 = Math.round(n("n"));
          if (!(n1 >= 2)) { errorEl.textContent = "Enter at least 2 per group."; return; }
          achieved = powerAt(n1);
        }
        const n2 = Math.max(2, Math.round(n1 * ratio));
        const att = Math.max(0, Math.min(90, parseFloat(st.attrition) || 0));
        const enrol1 = Math.ceil(n1 / (1 - att / 100)), enrol2 = Math.ceil(n2 / (1 - att / 100));

        // ---- figure: power against n ----
        const top = Math.max(n1 * 2.2, n1 + 6);
        const pts = [];
        const stepSize = Math.max(1, Math.round(top / 70));
        for (let k = 2; k <= top; k += stepSize) pts.push([k, powerAt(k)]);
        const fig = P.figure(F.figureOpts(v));
        fig.xAxis(2, top, "linear");
        fig.yAxis(0, 1);
        fig.axes();
        if (target) {
          const [xlo, xhi] = fig.xRange();
          fig.line([[xlo, target], [xhi, target]], { color: "#9b9ba1", width: 1, dash: "4 3" });
        }
        fig.line(pts, { color: fig.colors[0], width: 2.2 });
        fig.segment(n1, 0, achieved, { color: fig.colors[1], width: 1 });
        fig.point(n1, achieved, { size: 5, fill: fig.colors[1], stroke: "#fff", strokeWidth: 1.2 });
        fig.text(`n = ${n1}`, { x: fig.X(n1) + 6, y: fig.Y(achieved) - 6, "font-size": v.fontSize, "font-weight": 600, fill: XK.plot.readableInk(fig.colors[1]) });
        stage.appendChild(fig.svg);

        // ---- numbers ----
        readout.appendChild(h("div", { class: "fig-readout" },
          h("div", { class: "fig-stat" }, h("b", null, String(n1) + (ratio !== 1 ? " / " + n2 : "")), h("span", null, ratio !== 1 ? "n per group (A / B)" : "n per group")),
          h("div", { class: "fig-stat" }, h("b", null, String(n1 + n2)), h("span", null, "Total")),
          h("div", { class: "fig-stat" }, h("b", null, (achieved * 100).toFixed(1) + "%"), h("span", null, "Power")),
          ...(st.mode === "means" ? [h("div", { class: "fig-stat" }, h("b", null, P.fmtVal(d)), h("span", null, "Cohen's d"))] : [])));
        if (att > 0) readout.appendChild(h("p", { class: "fig-hint", style: "margin-top:10px" },
          `Allowing for ${att}% attrition, start with ${enrol1}${ratio !== 1 ? " and " + enrol2 : " per group"} (${enrol1 + enrol2} in total).`));

        const sentence = st.mode === "means"
          ? `A sample of ${n1} per group gives ${(achieved * 100).toFixed(0)}% power to detect ${effectText} with a two-sided two-sample t test at α = ${alpha}.`
          : `A sample of ${n1} per group gives ${(achieved * 100).toFixed(0)}% power to detect a difference between ${effectText} with a two-sided test of two proportions at α = ${alpha}.`;
        const box = h("p", { class: "fig-hint", style: "margin-top:12px" }, sentence);
        readout.appendChild(box);
        const copy = h("button", { type: "button", class: "btn", style: "margin-top:10px" }, "Copy this sentence");
        copy.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(sentence); XK.toast("Copied — paste it into your protocol"); } catch (e) { XK.toast("Could not copy"); }
        });
        readout.appendChild(copy);
        const warn = [];
        if (n1 < 5) warn.push("Only " + n1 + " per group: at this size the t test has almost no power against anything but a huge effect, and the normality assumption cannot be checked.");
        if (achieved < 0.8) warn.push("Power is " + (achieved * 100).toFixed(0) + "%, under the usual 80%: a real effect of this size is missed more often than one time in five.");
        if (alpha > 0.1) warn.push("An alpha of " + alpha + " accepts a false positive more than one time in ten; 0.05 is the usual choice.");
        if (n1 > 1000) warn.push(n1 + " per group is a very large study for a bench experiment. Check the units of the means and the standard deviation, or whether a bigger effect is the real target.");
        if (st.mode === "props" && (Math.min(n("p1"), n("p2")) * n1 < 5)) warn.push("Fewer than 5 expected events in a group: the normal approximation is poor, so use an exact test instead.");
        const wEl = XK.benchAlerts(warn); if (wEl) readout.insertBefore(wEl, readout.firstChild);
        const fBar = XK.formulaBar("n per group = " + n1 + (ratio !== 1 ? " (B: " + n2 + ")" : "") + ", power " + (achieved * 100).toFixed(1)
          + "%, alpha " + alpha + ", " + (st.mode === "means" ? "t test, Cohen d = " + P.fmtVal(d) : "two proportions " + effectText)
          + (att > 0 ? "; enrol " + enrol1 + " per group for " + att + "% attrition" : ""));
        if (fBar) readout.appendChild(fBar);
        readout.appendChild(h("p", { class: "fig-hint", style: "margin-top:12px" },
          st.mode === "means"
            ? "The power comes from the noncentral t distribution, as in G*Power — not a normal approximation, which understates power at small n. The number is only as good as the standard deviation you put in: take it from a pilot experiment or from published work with the same readout."
            : "Based on the normal approximation to two binomial proportions, pooled under the null. With fewer than about five expected events per group, prefer an exact test and a statistician."));
      }
      rebuild();
    },
  });
})(XK);
