/* Concentrated acids and bases: the molarity of what is in the bottle, and how much of it to take. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, layout, compute } = XK.ui;
  const U = XK.units;

  /**
   * Stock reagents as supplied, with the strength printed on a typical bottle.
   *
   * Density and assay vary between suppliers and grades, so these are starting points to be
   * checked against the label in front of you - which is why every figure stays editable. Ammonia
   * is given as NH3, the way its assay is stated, not as NH4OH: using 35.04 g/mol there is the
   * usual way to end up with a figure half what it should be.
   */
  const PRESETS = [
    { id: "hcl", label: "Hydrochloric acid 37%", pct: 37, rho: 1.19, mw: 36.46, formula: "HCl" },
    { id: "h2so4", label: "Sulfuric acid 98%", pct: 98, rho: 1.84, mw: 98.08, formula: "H2SO4" },
    { id: "hno3", label: "Nitric acid 70%", pct: 70, rho: 1.41, mw: 63.01, formula: "HNO3" },
    { id: "h3po4", label: "Phosphoric acid 85%", pct: 85, rho: 1.685, mw: 97.99, formula: "H3PO4" },
    { id: "acoh", label: "Acetic acid, glacial 99.7%", pct: 99.7, rho: 1.049, mw: 60.05, formula: "CH3COOH" },
    { id: "nh3", label: "Ammonia 28% (as NH3)", pct: 28, rho: 0.90, mw: 17.03, formula: "NH3" },
    { id: "naoh", label: "Sodium hydroxide 50% w/w", pct: 50, rho: 1.52, mw: 40.00, formula: "NaOH" },
    { id: "custom", label: "Custom — read it off the bottle", pct: null, rho: null, mw: null, formula: "" },
  ];

  XK.registerTool({
    id: "acid-base-molarity", title: "Acid & base molarity", symbol: "Ac", category: "Solutions & Cell Culture",
    summary: "What the concentrated bottle actually is in mol/L, and the volume to take for a target.",
    keywords: "concentrated acid base molarity hcl sulfuric nitric phosphoric acetic ammonia naoh w/w density stock",
    render(root) {
      const upd = () => run();

      const preset = selectField({ label: "Reagent", options: PRESETS.map((p) => ({ value: p.id, label: p.label })),
        value: "hcl", onChange: () => { applyPreset(); run(); } });
      const pct = numberField({ label: "Assay (% w/w)", value: "37", units: { "%": 1 }, onChange: upd });
      const rho = numberField({ label: "Density", value: "1.19", units: { "g/mL": 1 }, onChange: upd });
      const mw = numberField({ label: "Molecular weight", value: "36.46", units: { "g/mol": 1 }, onChange: upd });

      const cTarget = numberField({ label: "Target concentration", value: "1", units: U.MOLAR, unit: "M", onChange: upd });
      const vTarget = numberField({ label: "Target volume", value: "1", units: U.VOLUME, unit: "L", onChange: upd });

      function applyPreset() {
        const p = PRESETS.find((x) => x.id === preset.value());
        if (!p || p.pct === null) return;      // custom: leave whatever is there
        pct.set(String(p.pct)); rho.set(String(p.rho)); mw.set(String(p.mw));
      }

      const result = layout(root, {
        inputs: [preset.el, pct.el, rho.el, mw.el,
          h("p", { class: "lead" }, "Check these three against the label: assay and density differ between suppliers and grades."),
          cTarget.el, vTarget.el],
        method: "<p><b>M = (10 × % w/w × density) ÷ molecular weight</b></p>" +
          "<p>The 10 converts g/mL and a percentage into g per litre. Then " +
          "<b>V<sub>conc</sub> = (C<sub>target</sub> × V<sub>target</sub>) ÷ M<sub>stock</sub></b>.</p>" +
          "<p><b>Add the acid to the water, never the reverse.</b> Diluting concentrated sulfuric acid releases " +
          "enough heat to boil the water it lands in. The volume to add is given for a flask already part-filled.</p>",
      });

      function run() {
        compute(result, () => {
          const w = pct.value(), d = rho.value(), m = mw.value();
          if ([w, d, m].some((x) => !isFinite(x))) return { empty: "Fill in the assay, the density and the molecular weight." };
          if (!(w > 0 && w <= 100)) return { error: "The assay is a percentage by weight, between 0 and 100." };
          if (!(d > 0) || !(m > 0)) return { error: "Density and molecular weight have to be greater than zero." };

          const molar = (10 * w * d) / m;                       // mol/L of the bottle
          const gPerL = (10 * w * d);                           // grams of solute per litre of solution
          const rows = [["Grams per litre", U.fmt(gPerL, 4) + " g/L"],
            ["Molecular weight", U.fmt(m, 4) + " g/mol"]];

          const cT = cTarget.base(), vT = vTarget.base();
          const alerts = [];
          let formula = "Stock molarity = 10 x " + U.fmt(w) + "% x " + U.fmt(d) + " g/mL / " + U.fmt(m) + " g/mol = " + U.fmt(molar, 4) + " M";
          if (isFinite(cT) && isFinite(vT) && cT > 0 && vT > 0) {
            if (cT > molar) {
              rows.push(["Target", U.fmt(cTarget.value(), 4) + " " + cTarget.unit() + " in " + U.best(vT, U.VOLUME).text]);
              return { primary: { label: "Stock molarity", value: U.fmt(molar, 4) + " M" }, rows,
                alerts: [{ level: "err", text: "The target is stronger than the bottle, so it cannot be reached by diluting it." }],
                formula: "Stock = 10 x " + U.fmt(w) + "% x " + U.fmt(d) + " g/mL / " + U.fmt(m) + " g/mol = " + U.fmt(molar, 4) + " M" };
            }
            const vConc = (cT * vT) / molar;                    // litres of the concentrate
            rows.push(["Target", U.fmt(cTarget.value(), 4) + " " + cTarget.unit() + " in " + U.best(vT, U.VOLUME).text],
              ["Take", U.best(vConc, U.VOLUME).text + " of concentrate"],
              ["Make up to", U.best(vT, U.VOLUME).text + " with water"],
              ["Dilution", "1 : " + U.fmt(vT / vConc)]);
            formula += "; take = " + U.fmt(cT, 4) + " M x " + U.fmt(vT * 1000, 4) + " mL / " + U.fmt(molar, 4) + " M = "
              + U.fmt(vConc * 1000, 4) + " mL, make up to " + U.fmt(vT * 1000, 4) + " mL";
            alerts.push(XK.benchAlerts.pipette(vConc * 1e6, "The concentrate to take"));
            if (preset.value() === "h2so4" || preset.value() === "naoh" || molar > 12) alerts.push("Add the concentrate slowly to most of the water, never the reverse: diluting it releases heat.");
          }
          if (w > 98 && d > 1.5) alerts.push("At this assay the solution is very viscous and fuming: weigh rather than measure by volume, and work in a fume hood.");
          return { primary: { label: "Stock molarity", value: U.fmt(molar, 4) + " M" }, rows, note: chainNote(molar), formula, alerts: alerts.filter(Boolean) };
        });
      }

      /** The bottle's molarity is the C1 of the next dilution, so hand it over rather than retyping. */
      function chainNote(molar) {
        if (!(molar > 0)) return null;
        const link = h("a", { class: "chain-link", href: "#/dilution" }, "→ Dilute (C1·V1)");
        link.addEventListener("click", (e) => {
          e.preventDefault();
          XK.handoff.send("dilution", { c1: { value: U.fmt(molar, 4), unit: "M" } });
        });
        return h("span", null, link);
      }

      applyPreset();
      run();
    },
  });
})(window.XK);
