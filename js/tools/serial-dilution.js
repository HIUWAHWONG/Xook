/* Serial dilution series. */
(function (LK) {
  "use strict";
  const { h, numberField, layout, compute } = LK.ui;
  const U = LK.units, S = LK.solutions;

  LK.registerTool({
    id: "serial-dilution", title: "Serial dilution", symbol: "Sd", category: "Solutions & buffers",
    summary: "A dilution series: concentration, transfer and diluent volume for every tube.",
    keywords: "series standard curve log titration fold 1:10 1:2",
    render(root) {
      const upd = () => run();
      const stock = numberField({ label: "Starting concentration", value: "1", units: U.CONC, unit: "mg/mL", onChange: upd });
      const factor = numberField({ label: "Dilution factor per step", value: "10", hint: "10 = 1:10 at every step", onChange: upd });
      const steps = numberField({ label: "Number of dilutions", value: "6", onChange: upd });
      const vol = numberField({ label: "Volume in each tube", value: "1", units: U.VOLUME, unit: "mL", onChange: upd });
      const result = layout(root, {
        inputs: [stock.el, factor.el, steps.el, vol.el],
        method: "<p>Transfer = volume ÷ factor; diluent = volume − transfer. Tube <i>n</i> = start ÷ factor<sup>n</sup>.</p>" +
          "<p>Put the diluent in every tube first, then transfer from the stock to tube 1, mix, tube 1 to tube 2, and so on. " +
          "Each tube holds the stated volume before its transfer to the next tube; the last tube keeps it all.</p>",
      });
      function run() {
        compute(result, () => {
          const n = steps.value();
          if ([stock.value(), factor.value(), n, vol.value()].some(isNaN)) return { empty: "Fill in the inputs to see the series." };
          const unit = stock.unit();
          const rows = S.serialDilution({ stock: stock.value(), factor: factor.value(), steps: n, volume: vol.base() });
          return {
            primary: { label: "In every tube", value: U.best(rows[0].diluent, U.VOLUME).text + " diluent + " + U.best(rows[0].transfer, U.VOLUME).text + " from the previous tube" },
            table: { head: ["Tube", "Concentration", "Total dilution"],
              rows: rows.map((r) => [String(r.tube), U.fmt(r.conc) + " " + unit, "1 : " + U.fmt(r.totalFactor)]) },
            // At the bench the series is an order of operations, not a table: the diluent goes into
            // every tube first, and each transfer is one action with one volume to read.
            bench: ["Put " + U.best(rows[0].diluent, U.VOLUME).text + " of diluent into each of the "
              + rows.length + " tube" + (rows.length === 1 ? "" : "s")].concat(rows.map((r) =>
              "Tube " + r.tube + " \u2014 " + U.best(r.transfer, U.VOLUME).text + " from "
                + (r.tube === 1 ? "the stock" : "tube " + (r.tube - 1)) + ", then mix \u2014 gives "
                + U.fmt(r.conc) + " " + unit)),
          };
        });
      }
      run();
    },
  });
})(window.LK);
