/* Cell counting (hemocytometer) and seeding. */
(function (LK) {
  "use strict";
  const { h, numberField, layout, compute } = LK.ui;
  const U = LK.units, B = LK.bench;

  LK.registerTool({
    id: "cells", title: "Cell count & seeding", symbol: "Ce", category: "Cell culture & bench",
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
      const given = LK.handoff.take("cells");
      if (given) { LK.handoff.apply(live, given.live); LK.handoff.apply(dead, given.dead); }

      const resC = layout(root, { inputs: [h("div", { class: "row-2" }, live.el, dead.el), h("div", { class: "row-2" }, squares.el, dil.el)] });
      let counted = NaN;
      function runCount() {
        compute(resC, () => {
          if (isNaN(live.value()) || isNaN(squares.value()) || isNaN(dil.value())) { counted = NaN; return { empty: "Enter your counts." }; }
          const r = B.hemocytometer({ live: live.value(), dead: dead.value(), squares: squares.value(), dilution: dil.value() });
          counted = r.liveMl;
          return { primary: { label: "Live cells", value: U.fmt(r.liveMl, 3) + " cells/mL" },
            rows: [["Viability", isNaN(r.viability) ? "–" : U.fmt(r.viability, 3) + " %"], ["All cells", U.fmt(r.totalMl, 3) + " cells/mL"],
              ["Live per square", U.fmt(r.perSquare, 3)]],
            note: r.perSquare < 20 || r.perSquare > 200 ? "For a reliable count aim for about 20–200 cells per square; adjust the dilution." : null };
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
          return {
            primary: { label: "Mix", value: U.fmt(r.suspension, 3) + " mL cells + " + U.fmt(r.medium, 3) + " mL medium" },
            rows: [["Total volume", U.fmt(r.totalVolume, 3) + " mL"], ["Final density", U.fmt(r.targetPerMl, 3) + " cells/mL"],
              ["Cells needed", U.fmt(r.totalCells, 3)], ["Then", "add " + U.best(vol.base() * 1e-3, U.VOLUME).text + " to each well"]],
          };
        });
      }
      upd();
    },
  });
})(window.LK);
