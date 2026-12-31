/* Michaelis-Menten kinetics: what an inhibitor does to the curve, and what a run of readings says
   about Km and Vmax.

   Two things people come here for, and they are not the same job. One is to see why a competitive
   inhibitor and an uncompetitive one look alike on the hyperbola and nothing alike on the double
   reciprocal — that wants sliders and no data. The other is to get Km and Vmax out of a morning's
   readings — that wants a fit and an honest standard error. They share the drawing code and nothing
   else, so they are two modes rather than one crowded page.

   The fit is S.fitMM in js/lib/stats.js, checked against scipy.optimize.curve_fit. The
   Lineweaver-Burk line is drawn, and is used to seed the fit, but is never the answer: see the note
   under the plot and the FAQ on the page. */
(function (XK) {
  "use strict";
  const { h, segmented } = XK.ui;

  // A textbook-ish run: Km near 5, Vmax near 100, with the scatter a real assay has.
  const SAMPLE = "[S] (µM)\tv (µmol/min)\n0.5\t8.4\n1\t18.1\n2\t27.0\n5\t52.3\n10\t64.1\n20\t83.7\n50\t88.2\n100\t99.0";

  const INHIBITORS = [
    { value: "none", label: "No inhibitor" },
    { value: "competitive", label: "Competitive" },
    { value: "noncompetitive", label: "Non-competitive" },
    { value: "uncompetitive", label: "Uncompetitive" },
  ];

  /** Apparent constants under an inhibitor at [I]/Ki = r. */
  function apparent(type, vmax, km, r) {
    const f = 1 + r;
    if (type === "competitive") return { vmax, km: km * f };
    if (type === "noncompetitive") return { vmax: vmax / f, km };
    if (type === "uncompetitive") return { vmax: vmax / f, km: km / f };
    return { vmax, km };
  }

  XK.registerTool({
    id: "enzyme-kinetics",
    method: "<p>Michaelis&ndash;Menten: <code>v = V<sub>max</sub>[S]/(K<sub>m</sub> + [S])</code>. Competitive inhibition scales K<sub>m</sub> by (1 + [I]/K<sub>i</sub>), uncompetitive scales both K<sub>m</sub> and V<sub>max</sub> by 1/(1 + [I]/K<sub>i</sub>), and non-competitive scales V<sub>max</sub> by 1/(1 + [I]/K<sub>i</sub>). In fit mode V<sub>max</sub> and K<sub>m</sub> come from nonlinear least squares on v versus [S] (seeded by the double-reciprocal line, never reported from it); the standard errors are asymptotic.</p><p class=\"note\">Scope: initial rates under steady state with one substrate; zero concentrations are left out of the fit.</p>",
    title: "Enzyme kinetics & inhibitors",
    symbol: "Km",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "stats", "figui", "grid", "datatable"],
    remember: false,
    summary: "See what an inhibitor does to a Michaelis-Menten curve, or fit Km and Vmax to your own readings.",
    keywords: "michaelis menten enzyme kinetics km vmax lineweaver burk double reciprocal competitive noncompetitive uncompetitive inhibitor ki initial velocity substrate saturation curve fit biochemistry",
    render(root) {
      const F = XK.figui, S = XK.stats, P = XK.plot;
      const store = XK.store("enzyme-kinetics", {
        mode: "simulate", chart: "mm",
        vmax: 100, km: 15, inhibitor: "competitive", ratio: 1.5,
        data: SAMPLE, showLB: false,
        look: { xLabel: "[S] (µM)", yLabel: "v (µmol/min)", palette: "bright" },
      });
      const st = store.data;
      // A link such as "#/enzyme-kinetics?vmax=200&km=10" sets the simulator; this tool keeps its own
      // store, so the shell's generic field restore does not apply to it.
      const lp = XK.linkParams;
      if (lp && lp.get) {
        let hit = false;
        [["vmax", "vmax"], ["km", "km"], ["ki-ratio", "ratio"]].forEach(([k, f]) => {
          if (lp.has(k) && isFinite(Number(lp.get(k))) && lp.get(k).trim() !== "") { st[f] = Number(lp.get(k)); hit = true; }
        });
        if (INHIBITORS.some((i) => i.value === lp.get("inhibitor"))) { st.inhibitor = lp.get("inhibitor"); hit = true; }
        if (hit) { st.mode = "simulate"; store.touch(); }
      }

      const stage = h("div", { class: "fig-stage" });
      const readout = h("div", { class: "card" });
      const errorEl = h("p", { class: "fig-error" });
      let source = null;   // for Source Data (.csv) and Copy Legend
      const save = () => { store.touch(); draw(); };

      // ---- which job are we doing ----
      const mode = segmented({ label: "", value: st.mode, onChange: (v) => { st.mode = v; save(); refresh(); },
        options: [{ value: "simulate", label: "Simulator" }, { value: "fit", label: "Your data" }] });

      // ---- simulator controls ----
      const vmaxS = F.slider("Vmax", { min: 10, max: 500, step: 1, value: st.vmax,
        format: (v) => v + " µmol/min", onChange: (v) => { st.vmax = v; save(); } });
      const kmS = F.slider("Km", { min: 0.5, max: 100, step: 0.5, value: st.km,
        format: (v) => v + " µM", onChange: (v) => { st.km = v; save(); } });
      const ratioS = F.slider("[I] / Ki", { min: 0, max: 5, step: 0.1, value: st.ratio,
        format: (v) => v.toFixed(1), onChange: (v) => { st.ratio = v; save(); } });
      const inhSel = F.field("Inhibitor", F.select(st.inhibitor, INHIBITORS, (e) => {
        st.inhibitor = e.target.value; ratioS.disabled(st.inhibitor === "none"); save();
      }));
      // "Non-competitive" does not fit a column of the controls grid on a phone.
      inhSel.classList.add("fig-wide");
      ratioS.disabled(st.inhibitor === "none");

      const chartSeg = segmented({ label: "", value: st.chart, onChange: (v) => { st.chart = v; save(); },
        options: [{ value: "mm", label: "Michaelis-Menten" }, { value: "lb", label: "Lineweaver-Burk" }] });

      const simCard = h("section", { class: "card" },
        h("div", { class: "fig-opts" }, vmaxS.el, kmS.el, inhSel, ratioS.el));

      // ---- data controls ----
      const dataField = XK.dataTable.create({ name: "enzyme-kinetics", label: "Readings", text: st.data, minRows: 8, ensureHeader: true, positional: true,
        columns: [
          { key: "S", label: "[S] (µM)", type: "number", required: true, placeholder: "10", aliases: ["substrate", "conc", "concentration", "s", "x"], example: ["5", "20"] },
          { key: "v", label: "v (µmol/min)", type: "number", required: true, placeholder: "52.3", aliases: ["rate", "velocity", "v0", "y"], example: ["52.3", "83.7"] }],
        onChange: () => { st.data = dataField.value; save(); } });
      const setData = (text) => { dataField.value = text; st.data = text; save(); };
      const lbCheck = h("div", null,
        h("div", { class: "fig-checks" },
          F.checkbox("Also draw the double reciprocal", st.showLB, (e) => { st.showLB = e.target.checked; save(); })),
        h("p", { class: "fig-hint" }, "A diagnostic view, drawn below the curve. The export buttons save the curve, which is the figure worth publishing."));

      const dataCard = h("section", { class: "card fig-data" },
        h("div", { class: "field" }, h("label", null, "Readings"), dataField.el),
        h("p", { class: "fig-hint" }, "Substrate concentration in the first column, initial rate in the second. " +
          "A concentration of zero is left out of the fit. Paste straight from a sheet."),
        lbCheck);

      const look = F.appearance(st.look, (v) => { st.look = v; save(); }, {
        xLabel: "[S] (µM)", yLabel: "v (µmol/min)", noLegend: false,
      });

      F.frame(root, {
        controls: [h("section", { class: "card" }, mode.el), simCard, dataCard, look.el],
        stage: [h("div", { class: "fig-actions chart-switch" }, chartSeg.el), stage,
          F.exportBar(() => stage.firstChild, "enzyme-kinetics", [], { source: () => source }), errorEl, readout],
        sample: { id: "enzyme-kinetics", load: () => showData(SAMPLE), clear: () => showData(""),
          tip: "Vmax is the plateau and Km the [S] at half of it, from a nonlinear fit with standard errors. Export the curve as SVG or PNG." },
      });
      /** Switch to the data mode (clicking its radio runs the mode handler), then write the table. */
      function showData(text) {
        const r = mode.el.querySelector('input[value="fit"]');
        if (r && !r.checked) r.click();
        setData(text);
      }

      function refresh() {
        const sim = st.mode === "simulate";
        simCard.style.display = sim ? "" : "none";
        dataCard.style.display = sim ? "none" : "";
        chartSeg.el.parentElement.style.display = sim ? "" : "none";
      }

      // ---------- drawing ----------
      function curve(fig, vmax, km, lo, hi, style) {
        const pts = [];
        for (let k = 0; k <= 220; k++) { const x = lo + (hi - lo) * k / 220; pts.push([x, (vmax * x) / (km + x)]); }
        fig.line(pts, style);
      }

      function drawSimulator(v) {
        const base = { vmax: st.vmax, km: st.km };
        const app = apparent(st.inhibitor, st.vmax, st.km, st.ratio);
        const inhibited = st.inhibitor !== "none" && st.ratio > 0;
        // The reciprocal plot has reciprocal axes, whatever the appearance panel's labels say.
        const opts = st.chart === "lb" ? { ...v, xLabel: "1 / [S]", yLabel: "1 / v" } : v;
        const fig = P.figure(F.figureOpts(opts));
        const col = fig.colors[0], grey = "#9a9aa2";

        if (st.chart === "mm") {
          // Out to five times the larger Km, which is where the curve is visibly flattening.
          const hi = Math.max(base.km, app.km) * 8;
          const top = Math.max(base.vmax, app.vmax);
          fig.xAxis(0, hi); fig.yAxis(0, top * 1.1); fig.axes();
          const [xlo, xhi] = fig.xRange();
          if (inhibited) curve(fig, base.vmax, base.km, xlo, xhi, { color: grey, width: 2, dash: "5 4" });
          curve(fig, app.vmax, app.km, xlo, xhi, { color: col, width: 2.5 });
          // Vmax as the ceiling the curve never reaches, and Km where it is half way there.
          fig.line([[xlo, app.vmax], [xhi, app.vmax]], { color: col, width: 1, dash: "3 4" });
          fig.line([[app.km, 0], [app.km, app.vmax / 2]], { color: col, width: 1, dash: "3 4" });
          fig.line([[xlo, app.vmax / 2], [app.km, app.vmax / 2]], { color: col, width: 1, dash: "3 4" });
          fig.point(app.km, app.vmax / 2, { size: 4, fill: col, stroke: "#fff", strokeWidth: 1 });
          if (v.legend !== false && inhibited) {
            fig.legend([{ label: "No inhibitor", color: grey, line: true }, { label: INHIBITORS.find((i) => i.value === st.inhibitor).label, color: col, line: true }],
              { align: "right" });
          }
        } else {
          // 1/v = (Km/Vmax)(1/S) + 1/Vmax. Drawn across the reciprocals of a sensible substrate range
          // so the x intercept at -1/Km is on screen, which is the whole point of the plot.
          const sMin = Math.min(base.km, app.km) / 4, sMax = Math.max(base.km, app.km) * 8;
          const xHi = 1 / sMin, xLo = -1 / Math.min(base.km, app.km) * 1.3;
          const yAt = (p, x) => (p.km / p.vmax) * x + 1 / p.vmax;
          const yHi = Math.max(yAt(base, xHi), yAt(app, xHi)) * 1.05;
          fig.xAxis(xLo, xHi); fig.yAxis(0, yHi); fig.axes();
          const [lo, hi] = fig.xRange();
          const seg = (p, style) => fig.line([[lo, yAt(p, lo)], [hi, yAt(p, hi)]], style);
          if (inhibited) seg(base, { color: grey, width: 2, dash: "5 4" });
          seg(app, { color: col, width: 2.5 });
          fig.line([[0, 0], [0, yHi]], { color: "#c7c7cc", width: 1 });
          fig.point(0, 1 / app.vmax, { size: 4, fill: col, stroke: "#fff", strokeWidth: 1 });
          fig.point(-1 / app.km, 0, { size: 4, fill: col, stroke: "#fff", strokeWidth: 1 });
          if (v.legend !== false && inhibited) {
            fig.legend([{ label: "No inhibitor", color: grey, line: true }, { label: INHIBITORS.find((i) => i.value === st.inhibitor).label, color: col, line: true }],
              { align: "left", x: fig.pad.left + 6 });
          }
        }
        stage.appendChild(fig.svg);
        {
          const ptsC = [];
          const lo0 = st.chart === "mm" ? 0 : 0, hi0 = Math.max(base.km, app.km) * 8;
          for (let k = 0; k <= 40; k++) { const x = lo0 + (hi0 - lo0) * k / 40; ptsC.push([x, (app.vmax * x) / (app.km + x)]); }
          source = {
            what: "Simulated Michaelis\u2013Menten curve (Vmax " + P.fmtVal(app.vmax) + ", Km " + P.fmtVal(app.km) + (inhibited ? "; " + INHIBITORS.find((i) => i.value === st.inhibitor).label + " inhibition at [I]/Ki = " + st.ratio.toFixed(1) : "") + "). No data were measured.",
            columns: ["Substrate", "Rate_simulated"], rows: ptsC,
            comments: ["Simulated from the model; these are not measurements."],
            nText: "No replicates: the curve is calculated from the parameters.",
          };
        }

        const name = INHIBITORS.find((i) => i.value === st.inhibitor).label;
        const rows = [
          ["Vmax", P.fmtVal(app.vmax) + (inhibited && app.vmax !== base.vmax ? ` (from ${P.fmtVal(base.vmax)})` : "")],
          ["Km", P.fmtVal(app.km) + (inhibited && app.km !== base.km ? ` (from ${P.fmtVal(base.km)})` : "")],
          ["Vmax / Km", P.fmtVal(app.vmax / app.km)],
        ];
        readout.appendChild(h("div", { class: "table-wrap" }, h("table", null,
          h("thead", null, h("tr", null, h("th", null, "Apparent"), h("th", null, inhibited ? name + " at [I]/Ki = " + st.ratio.toFixed(1) : "No inhibitor"))),
          h("tbody", null, rows.map((r) => h("tr", null, h("td", null, r[0]), h("td", null, r[1])))))));
        readout.appendChild(h("p", { class: "fig-hint", style: "margin-top:10px" }, EXPLAIN[st.inhibitor]));
      }

      const EXPLAIN = {
        none: "Move Km and Vmax and watch where the curve bends. Km is the substrate concentration giving half of Vmax, so a small Km means the enzyme is already working hard at low substrate.",
        competitive: "The inhibitor competes for the same site, so enough substrate still wins: Vmax is unchanged and Km rises. On the double reciprocal the lines meet on the y axis, because 1/Vmax is the same for all of them.",
        noncompetitive: "The inhibitor binds somewhere else and takes enzyme out of play whatever the substrate does: Vmax falls and Km is unchanged. On the double reciprocal the lines meet on the x axis, at −1/Km.",
        uncompetitive: "The inhibitor only binds the enzyme-substrate complex, so more substrate makes things worse, not better: Vmax and Km fall by the same factor. On the double reciprocal the lines are parallel — the slope Km/Vmax never changes.",
      };

      function drawFit(v) {
        const rows = F.parseGrid(st.data);
        const pts = [];
        for (const r of rows) {
          const x = F.num(r[0]), y = F.num(r[1]);
          if (isFinite(x) && isFinite(y)) pts.push({ x, y });
        }
        if (pts.length < 3) {
          errorEl.textContent = "Paste a substrate column and a rate column — at least three readings.";
          return;
        }
        let fit;
        try { fit = S.fitMM(pts.map((p) => p.x), pts.map((p) => p.y)); }
        catch (e) { errorEl.textContent = e.message; return; }

        const fig = P.figure(F.figureOpts(v));
        const col = fig.colors[0];
        const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
        const hi = Math.max(...xs);
        fig.xAxis(0, hi * 1.05); fig.yAxis(0, Math.max(...ys, fit.vmax) * 1.1); fig.axes();
        const [xlo, xhi] = fig.xRange();
        curve(fig, fit.vmax, fit.km, xlo, xhi, { color: col, width: 2.5 });
        fig.line([[xlo, fit.vmax], [xhi, fit.vmax]], { color: col, width: 1, dash: "3 4" });
        fig.line([[fit.km, 0], [fit.km, fit.vmax / 2]], { color: col, width: 1, dash: "3 4" });
        for (const p of pts) fig.point(p.x, p.y, { size: 4.5, fill: col, stroke: "#fff", strokeWidth: 1 });
        stage.appendChild(fig.svg);
        {
          // Readings at the same substrate concentration form one group.
          const by = new Map();
          for (const p of pts) { if (!by.has(p.x)) by.set(p.x, []); by.get(p.x).push(p.y); }
          source = {
            what: "Symbols are the measured initial rates; the line is the Michaelis\u2013Menten equation fitted to the readings themselves (Km " + P.fmtVal(fit.km) + ", Vmax " + P.fmtVal(fit.vmax) + ").",
            groups: Array.from(by.entries()).sort((a, b) => a[0] - b[0]).map(([x, ys]) => { const d = S.describe(ys); return { name: "[S] = " + x, values: ys, mean: d.mean, sd: d.sd, sem: d.sem, n: d.n }; }),
            errorBar: "none",
            nText: F.perText(Array.from(by.values()).map((ys) => ({ n: ys.length })), "substrate concentration"),
            comments: ["Fit: Km = " + P.fmtVal(fit.km) + (isFinite(fit.seKm) ? " +/- " + P.fmtVal(fit.seKm) + " SE" : "") + ", Vmax = " + P.fmtVal(fit.vmax) + (isFinite(fit.seVmax) ? " +/- " + P.fmtVal(fit.seVmax) + " SE" : "") + ", r2 = " + P.fmtVal(fit.r2, 5) + ", " + fit.n + " readings, " + fit.df + " df"],
            testText: "Km and Vmax were fitted by nonlinear least squares to the individual readings; no hypothesis test was applied.",
          };
        }

        if (st.showLB) {
          const lbPts = pts.filter((p) => p.x > 0 && p.y > 0);
          if (lbPts.length >= 2) {
            const lb = P.figure(F.figureOpts({ ...v, xLabel: "1 / [S]", yLabel: "1 / v" }));
            const rx = lbPts.map((p) => 1 / p.x), ry = lbPts.map((p) => 1 / p.y);
            lb.xAxis(Math.min(0, ...rx), Math.max(...rx) * 1.05); lb.yAxis(0, Math.max(...ry) * 1.1); lb.axes();
            const [lo2, hi2] = lb.xRange();
            const yAt = (x) => (fit.km / fit.vmax) * x + 1 / fit.vmax;
            lb.line([[lo2, yAt(lo2)], [hi2, yAt(hi2)]], { color: col, width: 2 });
            for (let i = 0; i < lbPts.length; i++) lb.point(rx[i], ry[i], { size: 4, fill: col, stroke: "#fff", strokeWidth: 1 });
            stage.appendChild(lb.svg);
          }
        }

        const pm = (val, se) => P.fmtVal(val) + (isFinite(se) ? " ± " + P.fmtVal(se) : "");
        readout.appendChild(h("div", { class: "table-wrap" }, h("table", null,
          h("thead", null, h("tr", null, h("th", null, ""), h("th", null, "Estimate ± SE"), h("th", null, "95% CI"))),
          h("tbody", null, [
            h("tr", null, h("td", null, "Km"), h("td", null, pm(fit.km, fit.seKm)),
              h("td", null, fit.ci95Km ? P.fmtVal(fit.ci95Km[0]) + " – " + P.fmtVal(fit.ci95Km[1]) : "—")),
            h("tr", null, h("td", null, "Vmax"), h("td", null, pm(fit.vmax, fit.seVmax)),
              h("td", null, fit.ci95Vmax ? P.fmtVal(fit.ci95Vmax[0]) + " – " + P.fmtVal(fit.ci95Vmax[1]) : "—")),
            h("tr", null, h("td", null, "r²"), h("td", null, P.fmtVal(fit.r2, 5)), h("td", null, `${fit.n} readings, ${fit.df} df`)),
          ]))));

        const notes = [];
        if (hi < fit.km * 3) {
          notes.push(`The highest substrate here is ${P.fmtVal(hi)}, which is only ${(hi / fit.km).toFixed(1)}× the fitted Km. ` +
            "The curve never gets near its plateau, so Vmax is being guessed at from the rising part — add points above about 5× Km before quoting it.");
        }
        if (isFinite(fit.seKm) && fit.seKm > fit.km * 0.25) {
          notes.push("The standard error on Km is more than a quarter of Km itself: the readings do not pin it down. More points around Km, or less scatter, would do more than a different fitting method.");
        }
        notes.push("Km and Vmax are fitted to the readings themselves, not to the straight line. The double reciprocal is drawn because it is the picture everyone knows, but taking reciprocals gives the lowest and noisiest concentrations most of the leverage, so a line through them can sit well away from the curve that actually fits.");
        readout.appendChild(h("p", { class: "fig-hint", style: "margin-top:10px" }, notes[notes.length - 1]));
        readout.appendChild(h("p", { class: "fig-hint" }, "Limits: single-substrate Michaelis-Menten on initial rates only. Product inhibition, substrate inhibition, tight binding and depleted substrate all bend the curve; check progress curves for linearity first."));
        const warn = notes.slice(0, -1).concat(fit.r2 < 0.95 ? [{ level: "warn", text: "r\u00b2 is " + P.fmtVal(fit.r2, 3) + ": the Michaelis-Menten model describes these readings poorly. Substrate inhibition, a non-initial-rate reading or an outlier would all do this." }] : [])
          .concat(fit.df < 3 ? ["Only " + fit.df + " degrees of freedom: the standard errors are very uncertain. Add substrate concentrations."] : []);
        const wEl = XK.benchAlerts(warn); if (wEl) readout.insertBefore(wEl, readout.firstChild);
        const fBar = XK.formulaBar("v = Vmax [S] / (Km + [S]); Km = " + pm(fit.km, fit.seKm).replace("\u00b1", "+/-")
          + ", Vmax = " + pm(fit.vmax, fit.seVmax).replace("\u00b1", "+/-") + ", r2 = " + P.fmtVal(fit.r2, 5) + ", n = " + fit.n);
        if (fBar) readout.appendChild(fBar);
        const mRow = XK.methodsCite.row();
        mRow.set(() => XK.methodsCite.build(() => [
          "Initial rates (" + fit.n + " substrate concentrations) were fitted to the Michaelis\u2013Menten equation v = Vmax[S]/(Km + [S]) by nonlinear least squares, giving Km = " + pm(fit.km, fit.seKm)
            + " and Vmax = " + pm(fit.vmax, fit.seVmax) + " (r\u00b2 = " + P.fmtVal(fit.r2, 4) + "; \u00b1 is the standard error of the fit).",
          "The model assumes single-substrate kinetics on initial rates and does not describe substrate or product inhibition. The enzyme, buffer and assay were [enzyme, conditions, detection].",
        ]));
        readout.appendChild(mRow.el);
      }

      function draw() {
        errorEl.textContent = ""; stage.innerHTML = ""; readout.innerHTML = ""; source = null;
        const v = look.v;
        if (st.mode === "simulate") drawSimulator(v); else drawFit(v);
      }

      refresh();
      draw();
    },
  });
})(XK);
