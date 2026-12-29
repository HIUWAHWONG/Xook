/* Cell counting (hemocytometer) and seeding. */
(function (XK) {
  "use strict";
  const { h, numberField, layout, compute } = XK.ui;
  const U = XK.units, B = XK.bench;

  XK.registerTool({
    id: "cells", title: "Cell count & seeding", symbol: "Ce", category: "Solutions & Cell Culture",
    summary: "Cells per mL and viability from a hemocytometer, and how much to seed.",
    keywords: "hemocytometer haemocytometer trypan blue viability cell density seeding plate wells passage split",
    needs: ["cellgrid"],
    render(root) {
      const upd = () => { runCount(); runSeed(); if (typeof board !== "undefined" && !isNaN(dil.value())) board.setDilution(dil.value()); };
      const live = numberField({ label: "Live cells counted", value: "200", onChange: upd });
      const dead = numberField({ label: "Dead cells counted (optional)", value: "20", hint: "Blue cells with trypan blue", onChange: upd });
      const squares = numberField({ label: "Large squares counted", value: "4", hint: "Corner squares of 1 mm × 1 mm", onChange: upd });
      const dil = numberField({ label: "Dilution factor", value: "2", hint: "1:1 with trypan blue = 2", onChange: upd });
      root.appendChild(h("h3", { class: "section-title" }, "Count"));
      // Counts handed over from the tally counter, consumed once.
      const given = XK.handoff.take("cells");
      if (given) { XK.handoff.apply(live, given.live); XK.handoff.apply(dead, given.dead); }

      // Tap-count board: per-square counts, mean, cells/mL and square-to-square CV; "Use these counts" fills the fields above.
      const board = XK.cellGrid.hemocytometer({ size: 4 });
      const useBtn = h("button", { type: "button", class: "btn", title: "Fill Live cells counted and Large squares counted from the squares you counted" }, "Use these counts");
      useBtn.addEventListener("click", () => {
        const s = board.summary;
        if (!s.n) return;
        live.set(String(s.sum)); squares.set(String(s.n)); upd();
      });
      const resC = layout(root, { inputs: [h("div", { class: "row-2" }, live.el, dead.el), h("div", { class: "row-2" }, squares.el, dil.el),
        h("div", { class: "field" }, h("label", { class: "field-label" }, "Tap-count the squares (live cells)"), board.el, h("div", { class: "result-actions" }, useBtn))] });
      let counted = NaN;
      function runCount() {
        compute(resC, () => {
          if (isNaN(live.value()) || isNaN(squares.value()) || isNaN(dil.value())) { counted = NaN; return { empty: "Enter your counts." }; }
          const r = B.hemocytometer({ live: live.value(), dead: dead.value(), squares: squares.value(), dilution: dil.value() });
          counted = r.liveMl;
          const alerts = [];
          // Outside 20-200 per square the count is dominated by its own scatter at one end and by
          // overlapping cells at the other, and the way out is a different dilution, not a recount.
          if (r.perSquare > 0 && r.perSquare < 20) alerts.push("Only " + U.fmt(r.perSquare, 3)
            + " cells per square. Below about 20 the Poisson scatter on the count is a large share of the answer: "
            + "count more squares, or dilute less (try " + U.fmt(Math.max(1, dil.value() * r.perSquare / 60), 2)
            + "x instead of " + U.fmt(dil.value(), 2) + "x).");
          else if (r.perSquare > 200) alerts.push("About " + U.fmt(r.perSquare, 3)
            + " cells per square. Above 200 they overlap and are undercounted, so the figure reads low: dilute about "
            + U.fmt(r.perSquare / 100, 2) + "x further and count again.");
          if (!isNaN(r.viability) && r.viability < 80) alerts.push({ level: "warn",
            text: "Viability is " + U.fmt(r.viability, 3) + "%. Below about 80% the culture is in trouble, and seeding "
              + "from it gives a plate whose growth will not match the numbers below." });
          return { primary: { label: "Live cells", value: U.fmt(r.liveMl, 3) + " cells/mL" },
            rows: [["Viability", isNaN(r.viability) ? "–" : U.fmt(r.viability, 3) + " %"], ["All cells", U.fmt(r.totalMl, 3) + " cells/mL"],
              ["Live per square", U.fmt(r.perSquare, 3)]],
            formula: "Cells/mL = live " + U.fmt(live.value()) + " / " + U.fmt(squares.value()) + " squares x dilution "
              + U.fmt(dil.value()) + " x 10^4 = " + U.fmt(r.liveMl, 4) + " cells/mL"
              + (isNaN(r.viability) ? "" : "; viability = " + U.fmt(live.value()) + " / " + U.fmt(live.value() + dead.value())
                + " = " + U.fmt(r.viability, 3) + "%"),
            alerts };
        });
      }
      // ---- seeding ----
      const conc = numberField({ label: "Cell suspension", value: "", units: { "cells/mL": 1 }, placeholder: "uses the count above when empty", onChange: upd });
      const perWell = numberField({ label: "Cells per well / dish", value: "50000", onChange: upd });
      const wells = numberField({ label: "Wells / dishes", value: "24", onChange: upd });
      const vol = numberField({ label: "Volume per well", value: "0.5", units: { mL: 1, "µL": 1e-3 }, unit: "mL", onChange: upd });
      const extra = numberField({ label: "Extra", value: "10", units: { "%": 1 }, onChange: upd });
      // Plate format presets: typical adherent seeding densities and working volumes; edit any number after choosing.
      const PLATES = { "6": { cells: 250000, ml: 2 }, "12": { cells: 120000, ml: 1 }, "24": { cells: 50000, ml: 0.5 }, "48": { cells: 80000, ml: 0.3 }, "96": { cells: 10000, ml: 0.1 } };
      const fmtSel = XK.ui.selectField({ label: "Plate format preset", value: "24",
        options: [{ value: "6", label: "6-well plate" }, { value: "12", label: "12-well plate" }, { value: "24", label: "24-well plate" }, { value: "48", label: "48-well plate" }, { value: "96", label: "96-well plate" }, { value: "custom", label: "Custom" }],
        hint: "typical adherent density; edit the numbers freely",
        onChange: () => { const p = PLATES[fmtSel.value()]; if (!p) return; perWell.set(String(p.cells)); vol.set(String(p.ml)); vol.select.value = "mL"; upd(); } });
      const layoutPreview = XK.cellGrid.plateLayout();
      root.appendChild(h("h3", { class: "section-title" }, "Cell Seeding Calculator (6-, 12-, 24- and 96-well plating density)"));
      const resS = layout(root, {
        inputs: [fmtSel.el, conc.el, h("div", { class: "row-2" }, perWell.el, wells.el), h("div", { class: "row-2" }, vol.el, extra.el), layoutPreview.el],
        method: "<p><b>Hemocytometer</b>: cells/mL = (cells counted ÷ large squares) × dilution factor &times; 10<sup>4</sup> " +
          "(one large square holds 0.1 µL). Viability = live ÷ (live + dead).</p>" +
          "<p><b>Seeding</b>: total cells = cells per well × wells × (1 + extra %); suspension = total cells ÷ cells per mL; " +
          "medium = total volume − suspension.</p>",
      });
      // ---- split ratio ----
      const ratio = numberField({ label: "Split ratio (1 : N)", value: "5", hint: "1:5 means one part cells to five parts final volume", onChange: () => runSplit() });
      const flaskSel = XK.ui.selectField({ label: "Vessel preset", value: "t75",
        options: [{ value: "t25", label: "T-25 flask (5 mL)" }, { value: "t75", label: "T-75 flask (12 mL)" }, { value: "t175", label: "T-175 flask (25 mL)" }, { value: "d10", label: "10 cm dish (10 mL)" }, { value: "custom", label: "Custom" }],
        onChange: () => { const m = { t25: 5, t75: 12, t175: 25, d10: 10 }[flaskSel.value()]; if (m) { newVol.set(String(m)); runSplit(); } } });
      const newVol = numberField({ label: "Final volume per new vessel", value: "12", units: { mL: 1 }, onChange: () => runSplit() });
      const newN = numberField({ label: "Number of new vessels", value: "3", onChange: () => runSplit() });
      root.appendChild(h("h3", { class: "section-title" }, "Cell Culture Split Ratio Calculator (1:2 to 1:20 subculture)"));
      const resP = layout(root, {
        inputs: [ratio.el, flaskSel.el, h("div", { class: "row-2" }, newVol.el, newN.el)],
        method: "<p>A split of 1:N takes one part of the resuspended cells and brings it to N parts with fresh medium. Cells per new vessel: suspension = final volume &divide; N, medium = final volume &minus; suspension. For 1:5 into 12&nbsp;mL, that is 2.4&nbsp;mL of suspension and 9.6&nbsp;mL of medium. Common splits are 1:3 to 1:10 for fast adherent lines; set the ratio from how confluent the flask is and how fast the line grows.</p>",
      });
      function runSplit() {
        compute(resP, () => {
          const n = ratio.value(), V = newVol.value(), k = newN.value();
          if ([n, V].some(isNaN) || n < 1) return { empty: "Enter a split ratio of 1 or more and a final volume." };
          const sus = V / n, med = V - sus, count = isNaN(k) || k < 1 ? 1 : k;
          return {
            primary: { label: "Per new vessel", value: U.fmt(sus, 3) + " mL cells + " + U.fmt(med, 3) + " mL medium" },
            rows: [["Split", "1 : " + U.fmt(n)], ["Total suspension for " + count + " vessel" + (count > 1 ? "s" : ""), U.fmt(sus * count, 3) + " mL"],
              ["Total fresh medium", U.fmt(med * count, 3) + " mL"]],
            formula: "Suspension = final volume " + U.fmt(V) + " mL / " + U.fmt(n) + " = " + U.fmt(sus, 4) + " mL; medium = " + U.fmt(V, 4) + " - " + U.fmt(sus, 4) + " = " + U.fmt(med, 4) + " mL",
            alerts: [XK.benchAlerts.pipette(sus * 1000, "The cell suspension to take")].filter(Boolean),
            benchNotes: ["Resuspend the cells well before taking the volume; a clumpy suspension makes uneven flasks.",
              "A split ratio is an estimate: the cells per flask also depend on how confluent the parent flask was.", "Label the new vessel with the line, passage number and date."],
            closing: true };
        });
      }
      runSplit();
      function runSeed() {
        // Preview: the chosen plate format, or for a custom plan the smallest format that holds the wells.
        const nW = wells.value();
        const fmtKey = XK.cellGrid.plateGeometry(+fmtSel.value()) ? +fmtSel.value() : [6, 12, 24, 48, 96].find((k) => k >= nW);
        layoutPreview.set(isNaN(nW) || !fmtKey ? { format: 0 } : { format: fmtKey, wells: nW, cellsPerWell: perWell.value(), volumeUl: vol.base() });
        compute(resS, () => {
          const c = isNaN(conc.value()) ? counted : conc.value();
          if (isNaN(c)) return { empty: "Count your cells above, or enter the concentration." };
          if ([perWell.value(), wells.value(), vol.value()].some(isNaN)) return { empty: "Enter cells per well, wells and volume." };
          const r = B.seeding({ cellsPerMl: c, cellsPerWell: perWell.value(), wells: wells.value(), volumePerWell: vol.base(), extraPct: extra.value() });
          const alerts = [XK.benchAlerts.pipette(r.suspension * 1000, "The cell suspension to take")];
          if (r.suspension > r.totalVolume) alerts.push({ level: "err",
            text: "This needs " + U.fmt(r.suspension, 3) + " mL of suspension to make " + U.fmt(r.totalVolume, 3)
              + " mL of mix, which is not a dilution. The suspension is too dilute for " + U.fmt(perWell.value(), 4)
              + " cells in " + U.fmt(vol.base(), 4) + " µL: concentrate it, or seed fewer cells per well." });
          return {
            primary: { label: "Mix", value: U.fmt(r.suspension, 3) + " mL cells + " + U.fmt(r.medium, 3) + " mL medium" },
            rows: [["Total volume", U.fmt(r.totalVolume, 3) + " mL"], ["Final density", U.fmt(r.targetPerMl, 3) + " cells/mL"],
              ["Cells needed", U.fmt(r.totalCells, 3)], ["Then", "add " + U.best(vol.base() * 1e-3, U.VOLUME).text + " to each well"]],
            formula: "Cells needed = " + U.fmt(perWell.value(), 4) + " per well x " + U.fmt(wells.value())
              + " wells x " + (1 + (extra.value() || 0) / 100).toFixed(2) + " = " + U.fmt(r.totalCells, 4)
              + "; suspension = " + U.fmt(r.totalCells, 4) + " / " + U.fmt(c, 4) + " cells/mL = " + U.fmt(r.suspension, 4)
              + " mL, made up to " + U.fmt(r.totalVolume, 4) + " mL with medium",
            alerts: alerts.filter(Boolean),
            continuePayload: wells.value() >= 1 && wells.value() <= 384 && XK.pipeData ? () => XK.pipeData.fromSeeding({ cellsPerWell: perWell.value(), wells: wells.value(), volumeUl: vol.base(), cellsPerMl: r.targetPerMl }) : null,
            // Hand the seeding plan to the plate map designer, which takes over the well volume and checks the well count.
            note: XK.pipeSendRow && wells.value() >= 1 && wells.value() <= 384 ? XK.pipeSendRow([{ target: "plate-map-designer", label: "Plate map designer",
              build: () => XK.pipeData.fromSeeding({ cellsPerWell: perWell.value(), wells: wells.value(), volumeUl: vol.base(), cellsPerMl: r.targetPerMl }) }]) : null,
          };
        });
      }
      upd();
    },
  });
})(window.XK);
