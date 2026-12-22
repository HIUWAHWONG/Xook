/* Dilution calculator: C1·V1 = C2·V2. */
(function (XK) {
  "use strict";
  const { h, numberField, layout, compute } = XK.ui;
  const U = XK.units, S = XK.solutions;

  XK.registerTool({
    id: "dilution", title: "Stock dilution (C1V1)", symbol: "Di", category: "Solutions & buffers",
    summary: "C1·V1 = C2·V2: how much stock to add, and how much diluent.",
    keywords: "dilution c1v1 c2v2 c1 v1 c2 v2 dilute stock working solution x primer buffer",
    render(root) {
      const upd = () => run();
      const c1 = numberField({ label: "Stock concentration (C1)", value: "100", units: U.CONC, unit: "µM", onChange: upd });
      const v1 = numberField({ label: "Stock volume (V1)", value: "", units: U.VOLUME, unit: "µL", placeholder: "leave empty to calculate", onChange: upd });
      const c2 = numberField({ label: "Final concentration (C2)", value: "10", units: U.CONC, unit: "µM", onChange: upd });
      const v2 = numberField({ label: "Final volume (V2)", value: "100", units: U.VOLUME, unit: "µL", onChange: upd });
      // A concentration handed over from the molarity calculator, consumed once.
      const given = XK.handoff.take("dilution");
      if (given) { XK.handoff.apply(c1, given.c1); v1.set(""); }

      const result = layout(root, {
        inputs: [h("p", { class: "lead" }, "Leave one box empty: it will be calculated."), c1.el, v1.el, c2.el, v2.el],
        method: "<p><b>C1 × V1 = C2 × V2</b></p><p>Concentration units are converted for you within the same kind " +
          "(molar, mass per volume, X, %, U per volume). The diluent volume is V2 − V1.</p>",
      });
      function run() {
        compute(result, () => {
          const vals = [c1, v1, c2, v2].map((f) => f.value());
          if (vals.filter((x) => isNaN(x)).length !== 1) return { empty: "Fill in three values and leave one empty." };
          const r = S.dilution({ c1: c1.value(), c1Unit: c1.unit(), v1: v1.base(), c2: c2.value(), c2Unit: c2.unit(), v2: v2.base() });
          const showConc = (base, unit) => U.fmt(U.concFromBase(base, unit)) + " " + unit;
          const label = { c1: "Stock concentration", v1: "Add stock", c2: "Final concentration", v2: "Final volume" }[r.solved];
          const v1Text = U.best(r.v1, U.VOLUME).text;
          const dilText = U.best(r.diluent, U.VOLUME).text;
          const v2Text = U.best(r.v2, U.VOLUME).text;
          const c1Text = showConc(r.c1, c1.unit());
          const c2Text = showConc(r.c2, c2.unit());
          const value = { c1: c1Text, v1: v1Text, c2: c2Text, v2: v2Text }[r.solved];
          const alerts = [];
          const g = XK.guard && XK.guard.pipetteVolume(r.v1 * 1e6), gd = XK.guard && XK.guard.pipetteVolume(r.diluent * 1e6), gs = XK.guard && XK.guard.stockVsTarget(r.c1, r.c2, "");
          if (g) alerts.push(g.text);
          if (gd && (!g || gd.text !== g.text)) alerts.push(gd.text);
          if (gs) alerts.push("The stock (" + c1Text + ") is not above the final concentration (" + c2Text + "), so it cannot be diluted to it.");
          if (!g && r.v1 > 0 && r.v1 < 1e-6) alerts.push("Stock volume V1 is under 1 µL (" + v1Text + "), hard to pipette accurately. Consider an intermediate 10× serial dilution.");
          if (!gd && r.diluent > 0 && r.diluent < 1e-6) alerts.push("Diluent volume is under 1 µL (" + dilText + "); increase final volume V2 for better accuracy.");
          const formula = `${c1Text} × ${v1Text} = ${c2Text} × ${v2Text} (1 : ${U.fmt(r.factor)})`;
          return { primary: { label, value }, alerts, formula,
            rows: [["Stock", v1Text], ["Diluent", dilText], ["Final volume", v2Text], ["Dilution", "1 : " + U.fmt(r.factor)]] };
        });
      }          
      run();
    },
  });
})(window.XK);
