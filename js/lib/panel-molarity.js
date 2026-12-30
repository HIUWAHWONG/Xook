/* Molarity calculator: mass = concentration × volume × molecular weight. */
(function (XK) {
  "use strict";
  const { h, numberField, layout, compute } = XK.ui;
  const U = XK.units, S = XK.solutions;

  XK.registerPanel({
    id: "molarity", title: "Molarity", symbol: "Mo", category: "Solutions & Cell Culture",
    needs: ["equationlock"],
    summary: "Mass needed for a solution, or its volume or concentration.",
    keywords: "molar mass weigh grams solution make stock mw formula weight",
    render(root) {
      let solveFor = "mass";
      const upd = () => run();
      const mw = numberField({ label: "Molecular weight", value: "58.44", units: { "g/mol": 1 }, hint: "Formula weight from the bottle; e.g. NaCl 58.44", onChange: upd });
      const conc = numberField({ label: "Concentration", value: "1", units: U.MOLAR, unit: "M", onChange: upd });
      const vol = numberField({ label: "Volume", value: "500", units: U.VOLUME, unit: "mL", onChange: upd });
      const mass = numberField({ label: "Mass", value: "", units: U.MASS, unit: "g", onChange: upd });
      const lock = XK.equationLock.attach({ solved: solveFor,
        vars: [{ key: "conc", field: conc, name: "Concentration" }, { key: "vol", field: vol, name: "Volume" }, { key: "mass", field: mass, name: "Mass" }],
        onSolve: (k) => { solveFor = k; run(); } });
      const refresh = () => run();
      const result = layout(root, {
        inputs: [mw.el, conc.el, vol.el, mass.el],
        method: "<p><b>mass (g) = concentration (mol/L) × volume (L) × molecular weight (g/mol)</b></p>" +
          "<p>Use the formula weight on the label, including any water of hydration (e.g. CaCl<sub>2</sub>&middot;2H<sub>2</sub>O = 147.01 g/mol, not 110.98).</p>",
      });
      /** The answer here is usually the stock a dilution starts from, so offer to carry it over. */
      function chainNote(molar, unit, text) {
        if (!(molar > 0)) return text;
        const link = h("a", { class: "chain-link", href: "#/dilution" }, "\u2192 Dilute (C1\u00b7V1)");
        link.addEventListener("click", (e) => {
          e.preventDefault();
          // base() multiplies by the unit factor, so divide by the same one rather than going
          // through concFromBase, which reads a different unit table.
          XK.handoff.send("dilution", { c1: { value: U.fmt(molar / U.MOLAR[unit]), unit } });
        });
        return h("span", null, text ? text + " " : "", link);
      }

      function run() {
        compute(result, () => {
          const v = { mw: mw.value(), conc: conc.base(), volume: vol.base(), mass: mass.base() };
          if (solveFor === "mass") v.mass = null; else if (solveFor === "vol") v.volume = null; else v.conc = null;
          if ([v.mw, v.conc, v.volume, v.mass].filter((x) => x !== null && isNaN(x)).length) return { empty: "Fill in the inputs to see the result." };
          const r = S.molarity(v);
          const massText = U.best(r.mass, U.MASS).text;
          const volText = U.best(r.volume, U.VOLUME).text;
          const concText = U.best(r.conc, U.MOLAR).text;
          const primary = solveFor === "mass" ? { label: "Weigh out", value: massText }
            : solveFor === "vol" ? { label: "Final volume", value: volText }
            : { label: "Concentration", value: concText };
          const alerts = [];
          if (r.mass > 0 && r.mass < 1e-3) alerts.push("Mass is under 1 mg (" + massText + "), below reliable analytical balance range. Prepare a 10×–100× stock and dilute instead.");
          if (r.volume > 0 && r.volume < 1e-6) alerts.push("Volume is under 1 µL (" + volText + "), where standard micropipette error increases.");
          const formula = solveFor === "mass" ? `${U.fmt(r.conc)} M × ${U.fmt(r.volume)} L × ${U.fmt(v.mw)} g/mol = ${massText}`
            : solveFor === "vol" ? `${U.fmt(r.mass)} g / (${U.fmt(r.conc)} M × ${U.fmt(v.mw)} g/mol) = ${volText}`
            : `${U.fmt(r.mass)} g / (${U.fmt(r.volume)} L × ${U.fmt(v.mw)} g/mol) = ${concText}`;
          // Checklist: weigh the solute, then bring it to volume (shown when both amounts are known).
          const recipe = r.mass > 0 && r.volume > 0 ? { components: [{ name: "Solute (weigh)", text: massText }, { name: "Solvent, to final volume", text: volText }] } : null;
          return { primary, alerts, formula, recipe, equation: "mass = M x V x MW", basis: "Definition of molarity (a definition, so there is no paper to cite). Use the formula weight on the label, hydrate included.",
            rows: [["Amount of substance", U.best(r.moles, U.AMOUNT).text],
              ["Mass", massText], ["Volume", volText], ["Concentration", concText]],
            note: chainNote(r.conc, conc.unit(), solveFor === "mass"
              ? "Dissolve in less than the final volume, then bring up to volume." : null) };
        });
      }    
      refresh();
    },
  });
})(window.XK);
