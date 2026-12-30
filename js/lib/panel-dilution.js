/* Dilution calculator: C1·V1 = C2·V2. */
(function (XK) {
  "use strict";
  const { h, numberField, workbench, pills, unitPills, compute } = XK.ui;
  const U = XK.units, S = XK.solutions;

  XK.registerPanel({
    id: "dilution", title: "Stock dilution (C1V1)", symbol: "Di", category: "Solutions & Cell Culture",
    summary: "C1·V1 = C2·V2: how much stock to add, and how much diluent.",
    needs: ["benchdiagrams", "equationlock"],
    keywords: "dilution c1v1 c2v2 c1 v1 c2 v2 dilute stock working solution x primer buffer",
    render(root) {
      const upd = () => run();
      const CONC_PILLS = ["M", "mM", "µM", "nM", "mg/mL", "µg/mL", "X", "% (w/v)"], VOL_PILLS = ["mL", "µL"];
      const c1 = numberField({ label: "Stock concentration (C1)", value: "100", units: U.CONC, unit: "µM", onChange: upd });
      const v1 = numberField({ label: "Stock volume (V1)", value: "", units: U.VOLUME, unit: "µL", placeholder: "leave empty to calculate", onChange: upd });
      const c2 = numberField({ label: "Final concentration (C2)", value: "10", units: U.CONC, unit: "µM", onChange: upd });
      const v2 = numberField({ label: "Final volume (V2)", value: "100", units: U.VOLUME, unit: "µL", onChange: upd });
      // A concentration handed over from the molarity calculator, consumed once.
      const given = XK.handoff.take("dilution");
      if (given) { XK.handoff.apply(c1, given.c1); v1.set(""); }

      unitPills(c1, CONC_PILLS); unitPills(c2, CONC_PILLS); unitPills(v1, VOL_PILLS); unitPills(v2, VOL_PILLS);

      // Solve-for lock: the empty box is the one being calculated, so choosing a variable clears its box and refills the one it replaces.
      const boxes = { v1, c1, c2, v2 };
      const memo = { v1: "10", c1: "100", c2: "10", v2: "100" };
      const emptyKey = () => { const e = Object.keys(boxes).filter((k) => isNaN(boxes[k].value())); return e.length === 1 ? e[0] : null; };
      const lock = XK.equationLock.attach({ lockInput: false, solved: emptyKey(),
        vars: [{ key: "c1", field: c1, name: "C1" }, { key: "v1", field: v1, name: "V1" }, { key: "c2", field: c2, name: "C2" }, { key: "v2", field: v2, name: "V2" }],
        onSolve: (k) => {
          const cur = emptyKey();
          if (cur === k) return;
          for (const key of Object.keys(boxes)) if (key !== k && !isNaN(boxes[key].value())) memo[key] = boxes[key].raw();
          if (cur) boxes[cur].set(memo[cur]);
          boxes[k].set("");
          run();
        } });

      const wb = workbench(root, {
        inputs: [c1.el, v1.el, c2.el, v2.el],
        method: "<p><b>C1 × V1 = C2 × V2</b></p><p>Concentration units are converted for you within the same kind " +
          "(molar, mass per volume, X, %, U per volume). The diluent volume is V2 − V1.</p>" +
          "<p class=\"hint\">Scope: ideal mixing, so volumes are taken to add up. Strong acids, concentrated salts, glycerol or organic solvents contract or " +
          "mix non-ideally; bring those to volume in a flask. The drawing is a schematic, not to scale.</p>",
      });
      const result = wb.result;
      const D = () => XK.benchDiagrams;
      let planOpen = false;   // the 2-step plan stays open while the inputs change
      function run() {
        lock.set(emptyKey());
        compute(result, () => {
          const vals = [c1, v1, c2, v2].map((f) => f.value());
          if (vals.filter((x) => isNaN(x)).length !== 1) { drawing(null); return { empty: "Fill in three values and leave one empty." }; }
          let r;
          try { r = S.dilution({ c1: c1.value(), c1Unit: c1.unit(), v1: v1.base(), c2: c2.value(), c2Unit: c2.unit(), v2: v2.base() }); }
          catch (e) { drawing(null); throw e; }
          const showConc = (base, unit) => U.fmt(U.concFromBase(base, unit)) + " " + unit;
          const label = { c1: "Stock concentration", v1: "Add stock", c2: "Final concentration", v2: "Final volume" }[r.solved];
          const v1Text = U.best(r.v1, U.VOLUME).text;
          const dilText = U.best(r.diluent, U.VOLUME).text;
          const v2Text = U.best(r.v2, U.VOLUME).text;
          const c1Text = showConc(r.c1, c1.unit());
          const c2Text = showConc(r.c2, c2.unit());
          const value = { c1: c1Text, v1: v1Text, c2: c2Text, v2: v2Text }[r.solved];
          drawing({ v1: r.v1, diluent: r.diluent, v2: r.v2, labels: { c1: c1Text, c2: c2Text, v1: v1Text, dil: dilText, v2: v2Text } });
          const alerts = [];
          const g = XK.guard && XK.guard.pipetteVolume(r.v1 * 1e6), gd = XK.guard && XK.guard.pipetteVolume(r.diluent * 1e6), gs = XK.guard && XK.guard.stockVsTarget(r.c1, r.c2, "");
          // A stock transfer under 1 uL gets the amber callout and the two-step plan below, not a second line here.
          if (gd && (!g || gd.text !== g.text)) alerts.push(gd.text);
          if (gs) alerts.push("The stock (" + c1Text + ") is not above the final concentration (" + c2Text + "), so it cannot be diluted to it.");
          if (!gd && r.diluent > 0 && r.diluent < 1e-6) alerts.push("Diluent volume is under 1 µL (" + dilText + "); increase final volume V2 for better accuracy.");
          const formula = `${c1Text} × ${v1Text} = ${c2Text} × ${v2Text} (1 : ${U.fmt(r.factor)})`;
          const extra = r.v1 > 0 && r.v2 > r.v1 ? XK.guard.dilutionExtras({ takeUl: r.v1 * 1e6, totalUl: r.v2 * 1e6, what: "Stock", open: planOpen,
            onToggle: (o) => { planOpen = o; run(); } }) : null;
          return { primary: { label, value }, alerts, extra, formula, equation: "C1 x V1 = C2 x V2; diluent = V2 - V1", basis: "Conservation of solute amount (a definition, so there is no paper to cite). Assumes volumes are additive.",
            // The bench card: what to pipette, in the order it is done.
            steps: ["Pipette " + v1Text + " of stock (" + c1Text + ").", "Add " + dilText + " of diluent.",
              "Mix to " + v2Text + " at " + c2Text + ", a 1 : " + U.fmt(r.factor) + " dilution."],
            rows: [["Stock", v1Text], ["Diluent", dilText], ["Final volume", v2Text], ["Dilution", "1 : " + U.fmt(r.factor)]] };
        });
      }
      // The mixing schematic; null clears it to a hint.
      function drawing(o) { wb.diagram.innerHTML = o ? D().dilution(o) : D().empty("Fill in three values to draw the mixing schematic."); }
      run();
    },
  });
})(window.XK);
