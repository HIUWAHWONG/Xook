/* Cell counting (hemocytometer) and seeding. */
(function (XK) {
  "use strict";
  const { h, numberField, layout, compute } = XK.ui;
  const U = XK.units, B = XK.bench;

  XK.registerTool({
    id: "cells", title: "Cell count & seeding", symbol: "Ce", category: "Solutions & Cell Culture",
    summary: "Cells per mL and viability from a hemocytometer, and how much to seed.",
    keywords: "hemocytometer haemocytometer trypan blue viability cell density seeding plate wells passage split",
    render(root) {
      const upd = () => { runCount(); runSeed(); };
      const live = numberField({ label: "Live cells counted", value: "200", onChange: upd });
      const dead = numberField({ label: "Dead cells counted (optional)", value: "20", hint: "Blue cells with trypan blue", onChange: upd });
      const squares = numberField({ label: "Large squares counted", value: "4", hint: "Corner squares of 1 mm × 1 mm", onChange: upd });
      const dil = numberField({ label: "Dilution factor", value: "2", hint: "1:1 with trypan blue = 2", onChange: upd });
      root.appendChild(h("h3", { class: "section-title" }, "Count"));
      // Counts handed over from the tally counter, consumed once.
      const given = XK.handoff.take("cells");
      if (given) { XK.handoff.apply(live, given.live); XK.handoff.apply(dead, given.dead); }

      const resC = layout(root, { inputs: [h("div", { class: "row-2" }, live.el, dead.el), h("div", { class: "row-2" }, squares.el, dil.el)] });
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
      root.appendChild(h("h3", { class: "section-title" }, "Seeding"));
      const resS = layout(root, {
        inputs: [conc.el, h("div", { class: "row-2" }, perWell.el, wells.el), h("div", { class: "row-2" }, vol.el, extra.el)],
        method: "<p><b>Hemocytometer</b>: cells/mL = (cells counted ÷ large squares) × dilution factor &times; 10<sup>4</sup> " +
          "(one large square holds 0.1 µL). Viability = live ÷ (live + dead).</p>" +
          "<p><b>Seeding</b>: total cells = cells per well × wells × (1 + extra %); suspension = total cells ÷ cells per mL; " +
          "medium = total volume − suspension.</p>",
      });
      function runSeed() {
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
