/* Standard curve: fit a line or a four-parameter curve to standards, then read unknowns off it.
   BCA, Bradford, ELISA, and anything else measured against a dilution series. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const DEFAULT_STANDARDS = "Conc (µg/mL)\tA562\tA562\n0\t0.065\t0.071\n25\t0.158\t0.166\n125\t0.470\t0.455\n250\t0.812\t0.835\n500\t1.390\t1.410\n750\t1.860\t1.905\n1000\t2.230\t2.260";
  const DEFAULT_UNKNOWNS = "Lysate A\t0.642\nLysate B\t1.104\nLysate C\t0.388";

  /** Rows of "name<TAB>reading"; the last number on the line is the reading. */
  function parseUnknowns(text) {
    const F = XK.figui;
    return F.parseGrid(text).map((cells, i) => {
      let idx = -1;
      for (let c = cells.length - 1; c >= 0; c--) if (isFinite(F.num(cells[c]))) { idx = c; break; }
      if (idx < 0) return null;
      const name = cells.slice(0, idx).join(" ").trim() || "Sample " + (i + 1);
      return { name, y: F.num(cells[idx]) };
    }).filter(Boolean);
  }

  XK.registerTool({
    id: "stdcurve",
    method: "<p>Straight line: ordinary least squares on every replicate, <code>y = slope&middot;x + intercept</code>, r&sup2; = 1 &minus; SS<sub>res</sub>/SS<sub>tot</sub>; unknowns are read back as x = (y &minus; intercept)/slope. 4PL: <code>y = bottom + (top &minus; bottom)/(1 + (mid/x)<sup>hill</sup>)</code> fitted by nonlinear least squares, unknowns by the inverse x = mid&middot;((y &minus; bottom)/(top &minus; y))<sup>1/hill</sup>, multiplied by the dilution factor.</p><p class=\"note\">Scope: unknowns are valid only inside the range of the standards; readings outside it are flagged, not extrapolated.</p>",
    title: "Standard curve",
    symbol: "SC",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "stats", "figui", "grid", "datatable"],
    remember: false,
    summary: "Fit a standard curve (linear or 4PL), read unknown concentrations off it, and export the figure.",
    keywords: "standard curve bca bradford elisa protein assay linear regression 4pl four parameter logistic interpolate unknown concentration r2 absorbance plate reader",
    render(root) {
      const F = XK.figui, S = XK.stats, P = XK.plot;
      const store = XK.store("stdcurve", {
        standards: DEFAULT_STANDARDS, unknowns: DEFAULT_UNKNOWNS,
        fit: "linear", blank: false, dilution: "1", logX: false, showPoints: true, showUnknowns: true,
        look: { xLabel: "Concentration (µg/mL)", yLabel: "Absorbance", palette: "bright" },
      });
      const st = store.data;
      // A link such as "#/stdcurve?standards=...&fit=linear" fills the tables; this tool keeps its own
      // store, so the shell's generic field restore does not apply to it. Rows are separated by %0A,
      // columns by %09.
      const lp = XK.linkParams;
      if (lp && lp.get) {
        let hit = false;
        ["standards", "unknowns"].forEach((k) => { if (lp.get(k)) { st[k] = lp.get(k); hit = true; } });
        if (["linear", "4pl"].includes(lp.get("fit"))) { st.fit = lp.get("fit"); hit = true; }
        if (lp.has("dilution") && isFinite(Number(lp.get("dilution")))) { st.dilution = lp.get("dilution"); hit = true; }
        if (hit) store.touch();
      }
      // Grids handed over from the plate reader parser, consumed once.
      const given = XK.handoff.take("stdcurve");
      if (given) {
        if (given.standards) st.standards = given.standards;
        if (given.unknowns) st.unknowns = given.unknowns;
        store.touch();
      }

      const stage = h("div", { class: "fig-stage" });
      const readout = h("div", { class: "card" });
      const errorEl = h("p", { class: "fig-error" });
      let source = null;   // for Source Data (.csv) and Copy Legend

      // Standards: a concentration and one or more readings. Unknowns: a name and a reading.
      const stdField = XK.dataTable.create({ name: "standard-curve", label: "Standards", text: st.standards, minRows: 6, ensureHeader: true,
        columns: [{ key: "Conc", label: "Conc (µg/mL)", type: "number", required: true, placeholder: "250", aliases: ["concentration", "conc", "standard", "x"], example: ["0", "250"] }],
        allowDynamicColumns: true, dynamicLabel: "Reading", dynamicName: () => "A562", minDynamic: 2, addLabel: "Add replicate", dynamicExample: [[0.065, 0.071], [0.812, 0.835]],
        onChange: () => { st.standards = stdField.value; store.touch(); draw(); } });
      const unkField = XK.dataTable.create({ name: "standard-curve-unknowns", label: "Unknowns", text: st.unknowns, minRows: 3, ensureHeader: true, positional: true,
        columns: [
          { key: "Sample", label: "Sample", type: "text", placeholder: "Lysate A", aliases: ["name", "unknown", "id"], example: ["Lysate A", "Lysate B"] },
          { key: "Reading", label: "Reading", type: "number", required: true, placeholder: "0.642", aliases: ["a562", "od", "absorbance", "signal"], example: ["0.642", "1.104"] }],
        onChange: () => { st.unknowns = unkField.value; store.touch(); draw(); } });

      const fitSel = F.select(st.fit, [{ value: "linear", label: "Straight line" }, { value: "4pl", label: "Four-parameter (4PL)" }],
        (e) => { st.fit = e.target.value; store.touch(); draw(); });
      const dilIn = F.textInput(st.dilution, "1", (e) => { st.dilution = e.target.value; store.touch(); draw(); });

      const look = F.appearance(st.look, (v) => { st.look = v; store.touch(); draw(); }, {
        xLabel: "Concentration (µg/mL)", yLabel: "Absorbance", noLegend: true,
        extraChecks: (v, redraw) => [
          F.checkbox("Log x axis", st.logX, (e) => { st.logX = e.target.checked; store.touch(); redraw(); }),
          F.checkbox("Show every replicate", st.showPoints, (e) => { st.showPoints = e.target.checked; store.touch(); redraw(); }),
          F.checkbox("Mark unknowns", st.showUnknowns, (e) => { st.showUnknowns = e.target.checked; store.touch(); redraw(); }),
          F.checkbox("Subtract the blank", st.blank, (e) => { st.blank = e.target.checked; store.touch(); redraw(); }),
        ],
      });

      const controls = [
        h("section", { class: "card fig-data" },
          h("div", { class: "field" }, h("label", null, "Standards"), stdField.el),
          h("p", { class: "fig-hint" }, "One standard per row: concentration, then one or more readings."),
          h("div", { class: "fig-opts" }, F.field("Fit", fitSel), F.field("Dilution factor", dilIn)),
          h("div", { class: "field" }, h("label", null, "Unknowns"), unkField.el),
          h("p", { class: "fig-hint" }, "One unknown per row: a name, then its reading.")),
        look.el,
      ];
      const setTables = (standards, unknowns) => { stdField.value = st.standards = standards; unkField.value = st.unknowns = unknowns; store.touch(); draw(); };
      F.frame(root, { controls, stage: [stage, F.exportBar(() => stage.firstChild, "standard-curve",
        [copyBtn()], { source: () => source }), errorEl, readout],
        sample: { id: "stdcurve", load: () => setTables(DEFAULT_STANDARDS, DEFAULT_UNKNOWNS), clear: () => setTables("", ""),
          tip: "A good curve has r\u00b2 near 1; unknowns outside the standards are flagged, not extrapolated. Export SVG, PNG or copy results." } });

      let lastRows = [];
      function copyBtn() {
        const b = h("button", { type: "button", class: "btn" }, "Copy results");
        b.addEventListener("click", async () => {
          const text = lastRows.map((r) => r.join("\t")).join("\n");
          try { await navigator.clipboard.writeText(text); XK.toast("Results copied"); } catch (e) { XK.toast("Could not copy"); }
        });
        return b;
      }

      function draw() {
        errorEl.textContent = "";
        stage.innerHTML = "";
        readout.innerHTML = "";
        source = null;
        const v = look.v;
        let pairs = F.xyPairs(st.standards);
        if (pairs.length < 3) { errorEl.textContent = "Enter at least three standards: a concentration and a reading on each line."; return; }
        pairs.sort((a, b) => a.x - b.x);

        // Blank subtraction uses the mean of the lowest standard.
        let offset = 0;
        if (st.blank && pairs[0].x === 0) offset = S.mean(pairs[0].ys);
        const pts = pairs.map((p) => ({ x: p.x, ys: p.ys.map((y) => y - offset) }));
        const fitPts = st.fit === "4pl" || st.logX ? pts.filter((p) => p.x > 0) : pts;
        const flatX = [], flatY = [];
        for (const p of fitPts) for (const y of p.ys) { flatX.push(p.x); flatY.push(y); }

        let fit, curve, equation, extra = [];
        const dil = parseFloat(st.dilution) || 1;
        try {
          if (st.fit === "4pl") {
            fit = S.fit4PL(flatX, flatY);
            equation = `y = ${P.fmtVal(fit.bottom)} + (${P.fmtVal(fit.top)} − ${P.fmtVal(fit.bottom)}) / (1 + (${P.fmtVal(fit.mid)}/x)^${P.fmtVal(fit.hill)})`;
            extra = [["Hill slope", P.fmtVal(fit.hill)], ["Midpoint", P.fmtVal(fit.mid)]];
            curve = { predict: fit.predict, inverse: (y) => fit.doseFor(y), r2: fit.r2 };
          } else {
            fit = S.linfit(flatX, flatY);
            equation = `y = ${P.fmtVal(fit.slope)}x ${fit.intercept < 0 ? "−" : "+"} ${P.fmtVal(Math.abs(fit.intercept))}`;
            extra = [["Slope", P.fmtVal(fit.slope)], ["Intercept", P.fmtVal(fit.intercept)], ["Residual SD", P.fmtVal(fit.sy)]];
            curve = { predict: fit.predict, inverse: fit.inverse, r2: fit.r2 };
          }
        } catch (e) { errorEl.textContent = e.message; return; }

        const unknowns = parseUnknowns(st.unknowns).map((u) => {
          const y = u.y - offset;
          const x = curve.inverse(y);
          return { name: u.name, reading: u.y, y, conc: x * dil, raw: x,
            outside: !isFinite(x) || x < pts[0].x || x > pts[pts.length - 1].x };
        });

        // ---- figure ----
        const xsAll = pts.map((p) => p.x), ysAll = [].concat(...pts.map((p) => p.ys));
        const xMin = st.logX ? Math.min(...xsAll.filter((x) => x > 0)) : Math.min(0, ...xsAll);
        const xMax = Math.max(...xsAll);
        const yMin = Math.min(0, ...ysAll), yMax = Math.max(...ysAll, ...unknowns.filter((u) => !u.outside).map((u) => u.y));
        const fig = P.figure(F.figureOpts(v));
        fig.xAxis(xMin, xMax, st.logX ? "log" : "linear");
        fig.yAxis(yMin, yMax);
        fig.axes();
        const [lo, hi] = fig.xRange();
        const steps = 160, line = [];
        for (let i = 0; i <= steps; i++) {
          const x = st.logX ? Math.pow(10, Math.log10(Math.max(lo, 1e-12)) + (Math.log10(hi) - Math.log10(Math.max(lo, 1e-12))) * i / steps)
            : lo + (hi - lo) * i / steps;
          const y = curve.predict(x);
          if (isFinite(y)) line.push([x, y]);
        }
        fig.line(line, { color: fig.colors[0], width: 2 });
        for (const p of pts) {
          if (st.logX && p.x <= 0) continue;
          const d = S.describe(p.ys);
          if (st.showPoints && p.ys.length > 1) p.ys.forEach((y) => fig.point(p.x, y, { size: 3, fill: fig.colors[0], opacity: 0.45 }));
          if (p.ys.length > 1) fig.errorBar(p.x, d.mean - d.sd, d.mean + d.sd, { cap: 4, color: fig.colors[0] });
          fig.point(p.x, d.mean, { size: 4.5, fill: fig.colors[0], stroke: "#fff", strokeWidth: 1 });
        }
        if (st.showUnknowns) for (const u of unknowns) {
          if (u.outside || (st.logX && u.raw <= 0)) continue;
          fig.point(u.raw, u.y, { size: 5, shape: "diamond", fill: fig.colors[1], stroke: "#fff", strokeWidth: 1 });
        }
        if (v.legend !== false && unknowns.length && st.showUnknowns) {
          fig.legend([{ label: "Standards", color: fig.colors[0] }, { label: "Unknowns", color: fig.colors[1] }], { align: "left", x: fig.pad.left });
        }
        stage.appendChild(fig.svg);
        {
          const barsDrawn = pts.some((p) => p.ys.length > 1);
          source = {
            what: "Symbols show the mean of replicate standards" + (st.showPoints ? " (individual readings as faint points)" : "") + ", the line is the " + (st.fit === "4pl" ? "four-parameter logistic" : "linear") + " standard curve"
              + (unknowns.length && st.showUnknowns ? ", and diamonds are unknowns read off it" : "") + (offset ? "; readings are blank-subtracted" : "") + ".",
            groups: pts.map((p) => { const d = S.describe(p.ys); return { name: "Standard " + p.x, values: p.ys, mean: d.mean, sd: d.sd, sem: d.sem, n: d.n }; }),
            errorBar: barsDrawn ? "SD" : "none",
            nText: F.perText(pts.map((p) => ({ n: p.ys.length })), "standard concentration"),
            comments: ["Curve: " + equation + "; r2 = " + P.fmtVal(curve.r2, 5)].concat(unknowns.map((u) => "Unknown " + u.name + ": reading " + P.fmtVal(u.reading) + ", concentration " + P.fmtVal(u.conc) + (u.outside ? " (outside the standards)" : ""))),
            testText: "The curve was fitted by " + (st.fit === "4pl" ? "nonlinear least squares (four-parameter logistic)" : "ordinary least squares") + " to all individual readings; no hypothesis test was applied.",
          };
        }

        // ---- numbers ----
        readout.appendChild(h("div", { class: "fig-readout" },
          h("div", { class: "fig-stat" }, h("b", null, P.fmtVal(curve.r2, 5)), h("span", null, "r²")),
          ...extra.map(([k, val]) => h("div", { class: "fig-stat" }, h("b", null, val), h("span", null, k)))));
        readout.appendChild(h("p", { class: "fig-hint", style: "margin-top:10px" }, equation));
        const warn = [];
        if (curve.r2 < 0.98) warn.push({ level: curve.r2 < 0.95 ? "err" : "warn", text: "r\u00b2 is " + P.fmtVal(curve.r2, 4) + ". A good standard curve is above 0.99: look for a mis-pipetted standard, a saturated top point, or a model that does not suit the assay." });
        if (pts.length < 5) warn.push("Only " + pts.length + " standard concentrations: five or more are needed to see curvature and to spot one bad point.");
        const nOut = unknowns.filter((u) => u.outside).length;
        if (nOut) warn.push(nOut + " of " + unknowns.length + " unknowns fall outside the standards, so their concentration is an extrapolation. Dilute those samples and read them again.");
        const wEl = XK.benchAlerts(warn); if (wEl) readout.appendChild(wEl);
        const fBar = XK.formulaBar("Standard curve: " + equation + " (r2 = " + P.fmtVal(curve.r2, 5) + ", " + pts.length + " standards); "
          + "unknown = (reading - intercept) / slope x dilution " + dil);
        if (fBar) readout.appendChild(fBar);
        const mRow = XK.methodsCite.row();
        mRow.set(() => XK.methodsCite.build(() => [
          "A standard curve of " + pts.length + " concentrations" + (offset ? " (blank-subtracted using the mean of the zero standard)" : "") + " was fitted to all individual readings by "
            + (st.fit === "4pl" ? "nonlinear least squares with a four-parameter logistic model" : "ordinary least squares with a straight line") + " (" + equation.replace(/\s+/g, " ") + "; r\u00b2 = " + P.fmtVal(curve.r2, 4) + "). "
            + (unknowns.length ? "Unknown concentrations were read off the inverse of the fit" + (dil !== 1 ? " and multiplied by the dilution factor " + dil : "") + "; " + nOut + " of " + unknowns.length + " lay outside the range of the standards and are extrapolations. " : ""),
          "The assay and instrument were [assay, wavelength or detection, instrument].",
        ]));
        readout.appendChild(mRow.el);
        if (unknowns.length) {
          readout.appendChild(h("div", { class: "table-wrap", style: "margin-top:12px" }, h("table", null,
            h("thead", null, h("tr", null, h("th", null, "Sample"), h("th", null, "Reading"), h("th", null, "Concentration"))),
            h("tbody", null, unknowns.map((u) => h("tr", null,
              h("td", null, u.name), h("td", null, P.fmtVal(u.reading)),
              h("td", null, isFinite(u.conc) ? P.fmtVal(u.conc) + (u.outside ? " (outside the standards)" : "") : "off the curve")))))));
        }
        // The curve carries no concentration unit, so nothing is sent; the next tool opens for the samples to be entered there.
        if (unknowns.length && XK.continueFlow) { const cf = XK.continueFlow.node({ toolId: "stdcurve" }); if (cf) readout.appendChild(cf); }
        lastRows = [["Sample", "Reading", "Concentration"]].concat(unknowns.map((u) => [u.name, u.reading, isFinite(u.conc) ? Number(u.conc.toPrecision(5)) : ""]));
        if (unknowns.some((u) => u.outside)) {
          readout.appendChild(h("p", { class: "fig-hint" },
            "A reading outside the range of the standards is extrapolated, not measured. Dilute the sample and read it again."));
        }
      }
      draw();
    },
  });
})(XK);
