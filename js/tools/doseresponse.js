/* Dose-response: fit a four-parameter curve to one or more compounds and read off IC50 / EC50. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const DEFAULT = "Dose (µM)\tCompound A\tCompound B\n0.01\t99\t101\n0.03\t97\t98\n0.1\t91\t96\n0.3\t74\t90\n1\t49\t78\n3\t24\t52\n10\t10\t26\n30\t4\t11\n100\t3\t5";

  XK.registerTool({
    id: "doseresponse",
    method: "<p>Four-parameter logistic, <code>y = bottom + (top &minus; bottom)/(1 + (mid/x)<sup>hill</sup>)</code>, fitted to all individual readings by unweighted least squares (Nelder&ndash;Mead simplex, restarted once; Nelder &amp; Mead, <em>Comput. J.</em> 7, 308&ndash;313, 1965). The 95% CI is asymptotic on log<sub>10</sub>(mid) from the numerical Jacobian with Student&#39;s t, df = n &minus; p. Doses of zero are left out. Absolute IC<sub>50</sub> is the dose at which the fitted curve crosses response 50, meaningful for data in percent of control (Sebaugh, <em>Pharm. Stat.</em> 10, 128&ndash;134, 2011).</p><p class=\"note\">Scope: needs plateaus on both sides (or held values) for a trustworthy mid-point; an IC<sub>50</sub> outside the tested doses is an extrapolation.</p>",
    title: "Dose-response & IC50",
    symbol: "IC",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "stats", "figui", "grid", "datatable", "synergy"],
    remember: false,
    summary: "Fit a four-parameter curve to dose-response data and get IC50 or EC50 with its 95% confidence interval.",
    keywords: "ic50 ec50 dose response curve four parameter logistic 4pl hill slope inhibition viability drug screen mtt cck8 cck-8 potency sigmoid",
    render(root) {
      const F = XK.figui, S = XK.stats, P = XK.plot;
      const store = XK.store("doseresponse", {
        data: DEFAULT, fixBottom: false, fixTop: false, normalise: false, showPoints: true, errorBars: true,
        look: { xLabel: "Dose (µM)", yLabel: "Response (% of control)", palette: "bright" },
      });
      const st = store.data;

      // Normalized viability sent from the plate reader parser (XK.sendTo): prefill the grid and fit at once.
      const piped = XK.consumePipe("doseresponse", root), fill = piped && (XK.pipeData.doseresponseFill(piped.payload) || XK.pipeData.doseSeriesFill(piped.payload));
      if (fill) {
        st.data = fill.data; st.normalise = false;
        st.look = Object.assign({}, st.look, fill.yLabel ? { xLabel: fill.xLabel || "Dose", yLabel: fill.yLabel } : { xLabel: "Dose (\u00b5M)" });
        store.touch();
      }

      const stage = h("div", { class: "fig-stage" });
      const readout = h("div", { class: "card" });
      const errorEl = h("p", { class: "fig-error" });
      const methodsRow = XK.methodsCite.row("doseresponse");
      let source = null;   // for Source Data (.csv) and Copy Legend

      // A dose column and one response column per compound; a repeated dose row is a replicate.
      const dataField = XK.dataTable.create({ name: "doseresponse", label: "Data", text: st.data, minRows: 8, ensureHeader: true,
        columns: [{ key: "Dose", label: "Dose (µM)", type: "number", required: true, placeholder: "0.1", aliases: ["dose", "concentration", "conc", "x"], example: ["0.1", "1"] }],
        allowDynamicColumns: true, dynamicLabel: "Compound", dynamicName: (i) => "Compound " + String.fromCharCode(64 + Math.min(i, 26)),
        minDynamic: 2, addLabel: "Add compound", dynamicExample: [[95, 98], [48, 70]],
        onChange: () => { st.data = dataField.value; store.touch(); draw(); } });

      const look = F.appearance(st.look, (v) => { st.look = v; store.touch(); draw(); }, {
        xLabel: "Dose (µM)", yLabel: "Response (% of control)",
        extraChecks: (v, redraw) => [
          F.checkbox("Normalise to 0–100%", st.normalise, (e) => { st.normalise = e.target.checked; store.touch(); redraw(); }),
          F.checkbox("Hold the bottom plateau", st.fixBottom, (e) => { st.fixBottom = e.target.checked; store.touch(); redraw(); }),
          F.checkbox("Hold the top plateau", st.fixTop, (e) => { st.fixTop = e.target.checked; store.touch(); redraw(); }),
          F.checkbox("Show every replicate", st.showPoints, (e) => { st.showPoints = e.target.checked; store.touch(); redraw(); }),
          F.checkbox("Error bars", st.errorBars, (e) => { st.errorBars = e.target.checked; store.touch(); redraw(); }),
        ],
      });

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            h("div", { class: "field" }, h("label", null, "Data"), dataField.el),
            h("p", { class: "fig-hint" }, "First column the dose, then one column per compound. Repeat a dose on another row to add replicates. A dose of 0 is kept out of the fit, which needs a log scale.")),
          look.el,
        ],
        stage: [stage, F.exportBar(() => stage.firstChild, "dose-response", [], { source: () => source }), errorEl, readout],
        sample: { id: "doseresponse", load: () => { dataField.value = st.data = DEFAULT; store.touch(); draw(); },
          clear: () => { dataField.value = st.data = ""; store.touch(); draw(); },
          tip: "IC50 or EC50 is the curve midpoint with a 95% CI; doses must bracket it. Export SVG or PNG, or copy Methods." },
      });

      // Absolute IC50: the dose where the fitted curve crosses 50 on the response scale (50% of the control window), read off the fit.
      function absText(f) {
        const r = XK.synergy ? XK.synergy.ic50(f, 50) : null;
        return r && r.absoluteReached ? P.fmtVal(r.absolute) : "not reached";
      }
      function draw() {
        errorEl.textContent = ""; stage.innerHTML = ""; readout.innerHTML = "";
        source = null;
        methodsRow.set(() => "");
        const v = look.v;
        const rows = F.parseGrid(st.data);
        if (rows.length < 4) { errorEl.textContent = "Paste a dose column and at least one response column."; return; }
        let names = null, start = 0;
        if (!isFinite(F.num(rows[0][0]))) { names = rows[0].slice(1); start = 1; }
        const nCurves = Math.max(...rows.slice(start).map((r) => r.length)) - 1;
        if (nCurves < 1) { errorEl.textContent = "Each line needs a dose and at least one response."; return; }
        const curves = [];
        for (let c = 0; c < nCurves; c++) {
          const pts = [];
          for (let r = start; r < rows.length; r++) {
            const x = F.num(rows[r][0]), y = F.num(rows[r][c + 1]);
            if (isFinite(x) && isFinite(y)) pts.push({ x, y });
          }
          if (pts.length) curves.push({ name: (names && names[c]) || "Curve " + (c + 1), pts });
        }
        if (!curves.length) { errorEl.textContent = "No numbers found. Paste the data again, or check the column separator."; return; }

        // Normalise each curve to its own plateaus, when asked.
        for (const cv of curves) {
          cv.values = cv.pts.map((p) => p.y);
          if (st.normalise) {
            const lo = Math.min(...cv.values), hi = Math.max(...cv.values);
            if (hi > lo) cv.pts = cv.pts.map((p) => ({ x: p.x, y: (p.y - lo) / (hi - lo) * 100 }));
          }
          // group replicates by dose
          const byDose = new Map();
          for (const p of cv.pts) { if (!byDose.has(p.x)) byDose.set(p.x, []); byDose.get(p.x).push(p.y); }
          cv.doses = Array.from(byDose.entries()).map(([x, ys]) => ({ x, ys, ...S.describe(ys) })).sort((a, b) => a.x - b.x);
          try {
            cv.fit = S.fit4PL(cv.pts.map((p) => p.x), cv.pts.map((p) => p.y), {
              fixBottom: st.fixBottom ? (st.normalise ? 100 : undefined) : undefined,
              fixTop: st.fixTop ? (st.normalise ? 0 : undefined) : undefined,
            });
          } catch (e) { cv.error = e.message; }
        }

        const positives = [].concat(...curves.map((c) => c.pts.map((p) => p.x))).filter((x) => x > 0);
        if (!positives.length) { errorEl.textContent = "All doses are zero, so there is nothing to fit."; return; }
        const allY = [].concat(...curves.map((c) => c.pts.map((p) => p.y)));
        const fig = P.figure(F.figureOpts(v));
        fig.xAxis(Math.min(...positives), Math.max(...positives), "log");
        fig.yAxis(Math.min(...allY), Math.max(...allY));
        fig.axes();
        const [lo, hi] = fig.xRange();
        curves.forEach((cv, i) => {
          const col = fig.colors[i % fig.colors.length];
          if (cv.fit) {
            const line = [];
            for (let k = 0; k <= 180; k++) {
              const x = Math.pow(10, Math.log10(lo) + (Math.log10(hi) - Math.log10(lo)) * k / 180);
              line.push([x, cv.fit.predict(x)]);
            }
            fig.line(line, { color: col, width: 2 });
          }
          for (const d of cv.doses) {
            if (d.x <= 0) continue;
            if (st.showPoints && d.ys.length > 1) d.ys.forEach((y) => fig.point(d.x, y, { size: 3, fill: col, opacity: 0.4 }));
            if (st.errorBars && d.ys.length > 1) fig.errorBar(d.x, d.mean - d.sd, d.mean + d.sd, { cap: 4, color: col });
            fig.point(d.x, d.mean, { size: 4.5, fill: col, stroke: "#fff", strokeWidth: 1, shape: fig.shapes[i % fig.shapes.length] });
          }
        });
        if (v.legend !== false && curves.length > 1) {
          fig.legend(curves.map((c, i) => ({ label: c.name, color: fig.colors[i % fig.colors.length], line: true })), { align: "left", x: fig.pad.left + 6 });
        }
        stage.appendChild(fig.svg);

        const label = curves.some((c) => c.fit && c.fit.decreasing) ? "IC50" : "EC50";
        readout.appendChild(h("div", { class: "table-wrap" }, h("table", null,
          h("thead", null, h("tr", null, h("th", null, "Curve"), h("th", null, label), h("th", null, "95% CI"),
            h("th", { title: "Dose at which the fitted curve crosses 50 on the response scale (50% of the control window)" }, "Absolute " + label),
            h("th", null, "Hill slope"), h("th", null, "Bottom"), h("th", null, "Top"), h("th", null, "r²"))),
          h("tbody", null, curves.map((cv) => cv.fit ? h("tr", null,
            h("td", null, cv.name),
            h("td", null, P.fmtVal(cv.fit.mid)),
            h("td", null, cv.fit.ci95 ? P.fmtVal(cv.fit.ci95[0]) + " – " + P.fmtVal(cv.fit.ci95[1]) : "—"),
            h("td", null, absText(cv.fit)),
            h("td", null, P.fmtVal(cv.fit.hill)),
            h("td", null, P.fmtVal(cv.fit.bottom)),
            h("td", null, P.fmtVal(cv.fit.top)),
            h("td", null, P.fmtVal(cv.fit.r2, 4)))
            : h("tr", null, h("td", null, cv.name), h("td", { colspan: "7" }, cv.error || "could not be fitted")))))));
        const warn = [], lines = [];
        curves.forEach((cv) => {
          if (!cv.fit) return;
          const f = cv.fit, doses = cv.pts.map((p) => p.x).filter((x) => x > 0);
          lines.push(cv.name + ": " + label + " = " + P.fmtVal(f.mid) + (f.ci95 ? " (95% CI " + P.fmtVal(f.ci95[0]) + "-" + P.fmtVal(f.ci95[1]) + ")" : "")
            + ", absolute " + label + " " + absText(f) + ", Hill " + P.fmtVal(f.hill) + ", r2 " + P.fmtVal(f.r2, 4) + ", 4PL, n = " + cv.pts.length);
          if (f.mid < Math.min(...doses) || f.mid > Math.max(...doses)) warn.push(cv.name + ": the " + label + " of " + P.fmtVal(f.mid) + " lies outside the tested doses (" + P.fmtVal(Math.min(...doses)) + " to " + P.fmtVal(Math.max(...doses)) + "), so it is an extrapolation. Test doses on both sides of it.");
          if (cv.pts.length < 6) warn.push(cv.name + ": only " + cv.pts.length + " points for a four-parameter fit. Six or more doses, spaced evenly on a log scale, are needed.");
          if (f.r2 < 0.9) warn.push({ level: "err", text: cv.name + ": r\u00b2 is " + P.fmtVal(f.r2, 3) + ", so the curve does not describe the readings well. Check for an outlier or a pasted column in the wrong order." });
        });
        const wEl = XK.benchAlerts(warn); if (wEl) readout.appendChild(wEl);
        // Source Data and legend: the doses and replicates as drawn, and the fit as fit4PL returned it.
        {
          const barsDrawn = !!st.errorBars && curves.some((c) => c.doses.some((d) => d.ys.length > 1));
          source = {
            what: "Symbols show the mean response at each dose" + (st.showPoints ? " with individual replicates as faint points" : "") + "; lines are four-parameter logistic fits"
              + (st.normalise ? " to data normalised to each curve\u2019s own minimum and maximum (0\u2013100%)" : "") + ".",
            groups: [].concat(...curves.map((cv) => cv.doses.filter((d) => d.x > 0).map((d) => ({ name: cv.name + " @ " + d.x, values: d.ys, mean: d.mean, sd: d.sd, sem: d.sem, n: d.n })))),
            errorBar: barsDrawn ? "SD" : "none",
            nText: F.perText([].concat(...curves.map((cv) => cv.doses.filter((d) => d.x > 0))), "dose"),
            comments: curves.filter((c) => c.fit).map((c) => c.name + ": " + label + " = " + P.fmtVal(c.fit.mid) + (c.fit.ci95 ? " (95% CI " + P.fmtVal(c.fit.ci95[0]) + " to " + P.fmtVal(c.fit.ci95[1]) + ")" : "")
              + ", Hill slope " + P.fmtVal(c.fit.hill) + ", bottom " + P.fmtVal(c.fit.bottom) + ", top " + P.fmtVal(c.fit.top) + ", r2 " + P.fmtVal(c.fit.r2, 4) + ", 4PL"),
            testText: "Curves were fitted with a four-parameter logistic model by nonlinear least squares on all individual readings; no hypothesis test between curves was applied.",
          };
        }
        const fBar = XK.formulaBar(lines.join(" | ")); if (fBar) readout.appendChild(fBar);
        // Copy Methods: the fit exactly as fit4PL ran it, with the options chosen now.
        methodsRow.set(() => XK.methodsCite.build((cite) => {
          const fitted = curves.filter((c) => c.fit);
          if (!fitted.length) return [];
          const held = st.normalise && (st.fixBottom || st.fixTop)
            ? " After normalisation, the " + [st.fixBottom ? "low-dose plateau was held at 100%" : "", st.fixTop ? "high-dose plateau at 0%" : ""].filter(Boolean).join(" and the ") + "."
            : "";
          const norm = st.normalise ? "Each curve was first rescaled to its own minimum (0%) and maximum (100%). " : "";
          return [norm + "Dose\u2013response data (" + fitted.map((c) => c.name + ", " + c.pts.length + " readings").join("; ") + ") were fitted with a four-parameter logistic model, "
            + "y = Bottom + (Top \u2212 Bottom) / (1 + (" + label + "/x)^Hill), by unweighted nonlinear least squares on all individual readings "
            + "(Nelder\u2013Mead simplex minimisation, restarted once " + cite("nelder") + "). Doses of zero were left out of the fit." + held + " "
            + "The relative " + label + " is the fitted mid-point between the two plateaus; the absolute " + label + " is the dose at which the fitted curve crosses 50 on the response scale, taken as 50% of the control window (valid when the data are percent of control) " + cite("sebaugh2011") + ". "
            + "The 95% confidence interval of each relative " + label + " is the asymptotic interval on log10(" + label + ") from the fit\u2019s numerical Jacobian, "
            + "using Student\u2019s t distribution with n \u2212 p degrees of freedom."];
        }));
        readout.appendChild(methodsRow.el);
        readout.appendChild(h("p", { class: "fig-hint", style: "margin-top:10px" },
          `${label} is the dose half way between the fitted plateaus, in the same units as the doses you pasted. ` +
          "A confidence interval much wider than the dose range, or a Hill slope far from 1, usually means the curve has no real plateau: " +
          "add doses at the ends rather than trusting the number."));
      }
      draw();
    },
  });
})(XK);
