/* The two steps of the 96-Well Assay & IC50 Suite that are not a calculator of their own:
 *   assay-layout    the plate map designer, with the dilution preparation volumes of its series under it;
 *   assay-normalize a pasted reader matrix mapped through that layout, blank and vehicle normalised, handed on to the fit.
 * The maths is in js/lib/assay-suite.js (XK.assay); the plate editor is the plate map designer and the curve fit is the
 * dose-response tool, both unchanged. */
(function (XK) {
  "use strict";
  const { h, numberField, textArea, layout, showResult } = XK.ui;
  const fmt = (v, n) => (typeof v === "number" && isFinite(v) ? String(+v.toPrecision(n || 4)) : "\u2014");
  const KEY_EXAMPLE = "xk.assay.example";

  // ---------------------------------------------------------------- Step 1
  XK.registerPanel({
    id: "assay-layout", title: "Plate layout and dilutions", symbol: "Pl", category: "Proteins, Assays & Plots",
    summary: "Paint the plate and prepare the dilution series.",
    keywords: "plate layout serial dilution preparation volumes",
    remember: false,
    render(root, link) {
      const A = XK.assay, P = XK.plateMap, U = XK.pipeUnits;
      const designHost = h("div", { class: "ws-design" });
      const prepHost = h("section", { class: "card ws-card", "aria-live": "polite" });
      const jump = h("button", { type: "button", class: "btn" }, "Go to dilution volumes");
      jump.addEventListener("click", () => { if (prepHost.scrollIntoView) prepHost.scrollIntoView({ block: "start", behavior: "smooth" }); });
      const exampleBtn = h("button", { type: "button", class: "btn btn-secondary" }, "Load example plate (simulated)");
      root.appendChild(h("div", { class: "ws-toolbar" }, exampleBtn, jump));
      root.appendChild(designHost);
      root.appendChild(prepHost);

      const stock = numberField({ label: "Stock concentration", value: "10", units: { "mM": 1e3, "\u00b5M": 1, "nM": 1e-3 }, unit: "mM", onChange: () => draw() });
      const exampleNote = h("p", { class: "ws-note" }, "The example is a simulated assay: two compounds in triplicate over eight 3-fold steps, with vehicle, kill-control and blank columns. It loads the layout here and readings for Step 2. It is for trying the workflow, not a measurement.");

      exampleBtn.addEventListener("click", () => {
        const plate = A.examplePlate();
        try { localStorage.setItem(KEY_EXAMPLE, JSON.stringify({ matrix: A.exampleMatrixText(plate), ts: Date.now() })); } catch (e) { /* private mode */ }
        const ta = designHost.querySelector("#pm-layout");
        if (ta) { ta.value = P.layoutText(plate); ta.dispatchEvent(new Event("input", { bubbles: true })); }
        else { P.rememberPlate(plate); draw(); }
        XK.toast("Example plate loaded; its simulated readings wait in Step 2");
      });

      function draw() {
        prepHost.textContent = "";
        prepHost.appendChild(h("h2", { class: "card-title" }, "Dilution preparation"));
        const plate = P.recalledPlate();
        const sers = plate ? A.series(plate) : [];
        prepHost.appendChild(h("div", { class: "ws-toolbar" }, stock.el));
        if (!sers.length) {
          prepHost.appendChild(h("p", { class: "fig-hint" }, "Fill a dilution series on the plate above (select a block, enter the top concentration and the fold, then Fill serial dilution) and the tube volumes appear here."));
          prepHost.appendChild(exampleNote);
          return;
        }
        const stockUM = stock.base();
        for (const s of sers) {
          const f = U && A.molar(s.unit) ? stockUM / A.MOLAR_TO_UM[s.unit.trim()] : NaN;
          if (!(f > 0)) {
            prepHost.appendChild(h("p", { class: "fig-hint" }, s.label + ": the preparation volumes need a molar unit (nM, \u00b5M, mM); this series is in " + (s.unit || "no unit") + "."));
            continue;
          }
          const plan = A.prepPlan(s, { stock: f });
          prepHost.appendChild(h("h3", { class: "ws-sub" }, s.label + " \u2014 " + s.points.length + " concentrations" + (s.constant ? ", " + fmt(s.fold, 3) + "-fold" : "")));
          if (plan.tubes.length) {
            prepHost.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "ws-table" },
              h("thead", null, h("tr", null, ["Tube", "Concentration", "Total (\u00b5L)", "From", "Take (\u00b5L)", "Diluent (\u00b5L)"].map((c) => h("th", null, c)))),
              h("tbody", null, plan.tubes.map((t, i) => h("tr", null,
                h("td", null, String(i + 1)), h("td", null, fmt(t.conc, 4) + " " + s.unit), h("td", null, fmt(t.needUl, 4)),
                h("td", null, t.from), h("td", null, fmt(t.stockUl || t.transferUl, 3)), h("td", null, fmt(t.diluentUl, 4))))))));
          }
          if (plan.warnings.length) prepHost.appendChild(XK.benchAlerts(plan.warnings));
        }
        prepHost.appendChild(h("p", { class: "ws-note" }, "Each tube holds what its wells draw plus a 10% allowance for dead volume and loss (a planning allowance, not a measured dead volume), and every tube but the last also supplies the next one. Volumes are of the working solution pipetted into each well, so enter the concentration you want in the well, or double it if you add it to an equal volume of cells in medium."));
        prepHost.appendChild(exampleNote);
      }
      let timer = null;
      // The listener drops itself the first time it fires after the step has been replaced.
      const onLayout = () => {
        if (!root.isConnected) { document.removeEventListener("xk:plate-layout", onLayout); return; }
        clearTimeout(timer); timer = setTimeout(draw, 120);
      };
      document.addEventListener("xk:plate-layout", onLayout);
      draw();
      if (!XK.embedTool) { designHost.textContent = "The plate editor could not be loaded."; return; }
      XK.embedTool("plate-map-designer", designHost, link || null, "assay-plate-workbench").then(() => draw()).catch((e) => { designHost.textContent = "The plate editor could not be loaded: " + e.message; });
    },
  });

  // ---------------------------------------------------------------- Step 2
  const NORMAL_METHOD = "<p><b>Mapping.</b> The layout from Step 1 says what is in each well: Blank, Negative control (vehicle or untreated), Positive control (kill control) or Sample with a compound name and concentration.</p>" +
    "<p><b>Normalisation.</b> blank = mean of the Blank wells, subtracted from every well. vehicle = mean blanked signal of the Negative wells, the 100% level. <b>% of vehicle = (well &minus; blank) / (vehicle &minus; blank) &times; 100.</b> With the kill control ticked as 0%: <b>% = (well &minus; kill) / (vehicle &minus; kill) &times; 100</b>, both levels blanked.</p>" +
    "<p><b>Z&prime;</b> = 1 &minus; 3 (SD<sub>vehicle</sub> + SD<sub>kill</sub>) / |mean<sub>vehicle</sub> &minus; mean<sub>kill</sub>|, shown when both controls are present (Zhang, Chung &amp; Oldenburg, <i>J. Biomol. Screen.</i> 4, 67&ndash;73, 1999). It describes the assay window, not the compounds.</p>" +
    "<p class=\"note\">Scope: the percentages assume the reader signal falls as the effect rises (viability, reporter or enzyme activity) and stays inside the linear range of the readout; a saturated or edge-affected well is not corrected for.</p>";

  XK.registerPanel({
    id: "assay-normalize", title: "Plate reader normalisation", symbol: "Pn", category: "Proteins, Assays & Plots",
    summary: "Map a reader matrix through the layout and express every well as percent of vehicle.",
    keywords: "plate reader matrix blank viability normalization",
    remember: true,
    render(root) {
      const A = XK.assay, P = XK.plateMap, PA = XK.plateAnalysis;
      const matrix = textArea({ label: "Plate readings \u2014 8 rows of 12", rows: 9, placeholder: "Paste the absorbance, luminescence or fluorescence grid from the reader", onChange: () => run() });
      const useKill = h("input", { type: "checkbox", id: "assay-usekill" });
      useKill.addEventListener("change", () => run());
      const killRow = h("label", { class: "check-row", for: "assay-usekill" }, useKill, " Use the Positive control wells as 0%");
      const layoutNote = h("p", { class: "fig-hint" });
      const example = h("button", { type: "button", class: "btn" }, "Load example readings (simulated)");
      const send = h("button", { type: "button", class: "btn btn-primary btn-arrow", disabled: true }, "Fit IC50 curves");
      let last = null;
      example.addEventListener("click", () => {
        let ex = null;
        try { ex = JSON.parse(localStorage.getItem(KEY_EXAMPLE) || "null"); } catch (e) { ex = null; }
        if (!ex || !ex.matrix) { XK.toast("Load the example plate in Step 1 first"); return; }
        matrix.input.value = ex.matrix; run();
      });
      send.addEventListener("click", () => {
        if (!last || !last.payload) return;
        XK.sendTo("doseresponse", last.payload, { id: "assay-plate-workbench", title: "96-Well Assay & IC50 Suite", summary: last.payload.compounds.length + " compounds" });
      });
      const result = layout(root, {
        inputs: [h("p", { class: "ws-toolbar" }, example), layoutNote, matrix.el, killRow, h("p", { class: "ws-toolbar" }, send)],
        method: NORMAL_METHOD,
      });

      function run() {
        const plate = P.recalledPlate();
        layoutNote.textContent = plate ? "Layout from Step 1: " + Object.keys(plate.wells).length + " wells on a " + plate.format + "-well plate." : "No layout yet. Design the plate in Step 1, or load the example there.";
        last = null; send.disabled = true;
        if (!matrix.value().trim()) { showResult(result, { empty: "Paste the plate readings to see each well as a percentage of the vehicle." }); return; }
        const m = PA.parseMatrix(matrix.value());
        if (m.errors.length && !m.values.length) { showResult(result, { error: m.errors[0] }); return; }
        const norm = A.normalize(m, plate, { useKill: useKill.checked });
        if (norm.error) { showResult(result, { error: norm.error }); return; }
        const grid = A.doseGrid(norm);
        const alerts = norm.warnings.concat(m.errors);
        if (norm.z !== null) {
          if (norm.z < 0) alerts.push({ level: "err", text: "Z\u2032 is " + fmt(norm.z, 3) + ": the vehicle and kill controls overlap, so the assay cannot separate effects from noise." });
          else if (norm.z < 0.5) alerts.push("Z\u2032 is " + fmt(norm.z, 3) + ", below the usual 0.5 for a robust assay; expect wide confidence intervals.");
        }
        const rows = [];
        for (const c of norm.curves) for (const p of c.points) rows.push([c.label, fmt(p.conc, 4) + " " + c.unit, String(p.n), fmt(p.mean, 4), p.sd === null ? "\u2014" : fmt(p.sd, 3)]);
        last = { norm, payload: grid ? A.toPipe(norm, grid, { useKill: useKill.checked }) : null };
        send.disabled = !last.payload;
        showResult(result, {
          primary: { label: "Vehicle level (100%)", value: fmt(norm.vehicle.mean, 4) + (norm.vehicle.cv !== null ? " (CV " + fmt(norm.vehicle.cv, 3) + "%)" : "") },
          rows: [["Blank (subtracted)", fmt(norm.blank, 4)], ["Kill control", norm.kill ? fmt(norm.kill.mean, 4) + " (n = " + norm.kill.n + ")" : "not marked"], ["Z\u2032", norm.z === null ? "needs vehicle and kill wells" : fmt(norm.z, 3)],
            ["Sample wells used", String(norm.wellsUsed)]],
          table: { head: ["Compound", "Concentration", "n", "Mean (% of vehicle)", "SD"], rows },
          alerts,
          note: "Percent of vehicle = (well \u2212 blank) / (vehicle \u2212 blank) \u00d7 100" + (norm.useKill ? ", rescaled so the kill control is 0%." : ".") });
      }
      run();
      const onLayout = () => {
        if (!root.isConnected) { document.removeEventListener("xk:plate-layout", onLayout); return; }
        run();
      };
      document.addEventListener("xk:plate-layout", onLayout);
    },
  });
})(window.XK);
