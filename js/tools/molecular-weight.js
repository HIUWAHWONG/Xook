/* Molecular weight from a chemical formula, and the grams that follow from it.

   The reason this exists rather than a lookup table is hydrates. The bottle on the shelf is usually
   the hydrate, the protocol usually quotes the anhydrous weight, and MgCl2·6H2O against MgCl2 is a
   factor of 2.1. Nothing about weighing out the wrong one looks wrong until the experiment does. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, textArea, layout, compute } = XK.ui;

  const COMMON = [
    ["NaCl", "Sodium chloride"], ["KCl", "Potassium chloride"], ["MgCl2·6H2O", "Magnesium chloride hexahydrate"],
    ["CaCl2·2H2O", "Calcium chloride dihydrate"], ["Na2HPO4·7H2O", "Sodium phosphate dibasic heptahydrate"],
    ["NaH2PO4·H2O", "Sodium phosphate monobasic monohydrate"], ["Tris·HCl", null],
    ["C4H11NO3", "Tris base"], ["C6H12O6", "D-glucose"], ["C12H22O11", "Sucrose"],
    ["CuSO4·5H2O", "Copper sulfate pentahydrate"], ["FeSO4·7H2O", "Iron(II) sulfate heptahydrate"],
    ["(NH4)2SO4", "Ammonium sulfate"], ["Na2B4O7·10H2O", "Borax"], ["EDTA·2Na·2H2O", null],
    ["C10H16N2O8", "EDTA free acid"], ["NaOH", "Sodium hydroxide"], ["NaHCO3", "Sodium bicarbonate"],
  ].filter((x) => !/·HCl$|·2Na/.test(x[0]));

  XK.registerTool({
    id: "molecular-weight",
    title: "Molecular weight",
    symbol: "MW",
    category: "Solutions & Cell Culture",
    needs: ["chem"],
    summary: "Molecular weight from a chemical formula, hydrates included, and the grams to weigh out.",
    keywords: "molecular weight molar mass formula weight calculator hydrate anhydrous pentahydrate hexahydrate chemical formula grams to weigh molarity percent composition",
    render(root) {
      const C = XK.chem;
      const st = { formula: "CuSO4·5H2O", molar: "100", molarUnit: "0.001", volume: "500" };
      const upd = () => run();

      const formula = textArea({ label: "Formula", value: st.formula, rows: 1,
        placeholder: "CuSO4·5H2O, Ca(NO3)2, K3[Fe(CN)6] …",
        onChange: () => { st.formula = formula.value(); upd(); } });
      formula.el.classList.add("mw-formula");
      // Preset pills: hairline-bordered, highlighted while the input matches the preset.
      const pills = COMMON.map(([f, name]) => {
        const c = h("button", { type: "button", class: "mw-preset", title: name || f }, f.replace(/·/g, "·\u200B"));
        c.addEventListener("click", () => { st.formula = f; formula.input.value = f; upd(); });
        return [f, c];
      });
      const syncPills = () => {
        const cur = String(st.formula).trim();
        for (const [f, c] of pills) { const on = f === cur; c.classList.toggle("is-active", on); c.setAttribute("aria-pressed", on ? "true" : "false"); }
      };
      const chips = h("div", { class: "mw-presets" },
        h("span", { class: "mw-presets-label" }, "Common formulas"),
        h("div", { class: "mw-presets-grid" }, pills.map((p) => p[1])));
      const mk = (key, label, units) => {
        const f = numberField({ label, value: st[key], units: units || undefined,
          onChange: () => { st[key] = f.raw(); upd(); } });
        return f;
      };
      const molar = mk("molar", "Make up at");
      const molarUnit = selectField({ label: "", value: st.molarUnit,
        options: [{ value: "1", label: "M" }, { value: "0.001", label: "mM" }, { value: "0.000001", label: "µM" }],
        onChange: () => { st.molarUnit = molarUnit.value(); upd(); } });
      const volume = mk("volume", "Volume", { "mL": 1 });

      const result = layout(root, {
        inputs: [formula.el, chips, h("div", { class: "row-2" }, molar.el, molarUnit.el), volume.el],
        method:
          "<p>Standard atomic weights, IUPAC 2021, summed over the formula. Brackets nest to any depth — Ca(NO<sub>3</sub>)<sub>2</sub>, " +
          "K<sub>3</sub>[Fe(CN)<sub>6</sub>] — and the dot that separates a salt from its water is understood, written as ·, •, * or a full stop. " +
          "A fractional count works too, for the bottles that need it: CaSO<sub>4</sub>&middot;0.5H<sub>2</sub>O.</p>" +
          "<p><b>Hydrates are what this is for.</b> The bottle on the shelf is usually the hydrate and the protocol usually " +
          "quotes the anhydrous weight. MgCl<sub>2</sub>&middot;6H<sub>2</sub>O is 203.3 against 95.2 for MgCl<sub>2</sub> — weigh by the wrong one and the solution " +
          "is 2.1× out, with nothing to show for it until the experiment fails. Both figures are given whenever a formula " +
          "carries water.</p>" +
          "<p>Grams to weigh = molecular weight × concentration × volume.</p>",
      });

      function run() {
        syncPills();
        compute(result, () => {
          const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : NaN; };
          if (!String(st.formula).trim()) return { empty: "Enter a chemical formula." };
          let r;
          try { r = C.molecularWeight(st.formula); } catch (e) { return { error: e.message }; }

          const rows = [["Molecular weight", r.mw.toFixed(4) + " g/mol"]];
          if (r.hydrate) {
            rows.push(["Anhydrous", r.anhydrousMW.toFixed(4) + " g/mol"]);
            if (r.waterCount) rows.push(["Water", `${r.waterCount} × H2O = ${(r.mw - r.anhydrousMW).toFixed(2)} g/mol, ${(((r.mw - r.anhydrousMW) / r.mw) * 100).toFixed(1)}% of the weight`]);
          }
          rows.push(["Atoms", String(r.atoms)]);

          let table = null;
          const conc = num(st.molar) * parseFloat(st.molarUnit), vol = num(st.volume);
          let primary = { label: "Molecular weight", value: r.mw.toFixed(3) + " g/mol" };
          if (conc > 0 && vol > 0) {
            const grams = C.massFor({ mw: r.mw, molar: conc, litres: vol / 1000 });
            primary = { label: `For ${vol} mL of ${conc >= 0.1 ? conc + " M" : (conc * 1000).toFixed(3) + " mM"}`,
              value: grams < 0.1 ? (grams * 1000).toFixed(1) + " mg" : grams.toFixed(4) + " g" };
            rows.unshift(["Molecular weight", r.mw.toFixed(4) + " g/mol"]);
            rows.splice(1, 1);
            if (r.hydrate) {
              const dry = C.massFor({ mw: r.anhydrousMW, molar: conc, litres: vol / 1000 });
              table = { head: ["If your bottle is", "Weigh"],
                rows: [[r.parts.join(" · ") + " (hydrate)", grams < 0.1 ? (grams * 1000).toFixed(1) + " mg" : grams.toFixed(4) + " g"],
                  [r.parts[0] + " (anhydrous)", dry < 0.1 ? (dry * 1000).toFixed(1) + " mg" : dry.toFixed(4) + " g"]] };
            }
          }

          const comp = { head: ["Element", "Atoms", "Mass", "% of weight"],
            rows: r.breakdown.map((b) => [b.element, String(b.count), b.mass.toFixed(3) + " g/mol", b.percent.toFixed(2) + "%"]) };

          const notes = [];
          if (r.hydrate) {
            notes.push(`This formula carries water. Check which bottle you have: the hydrate is ${r.mw.toFixed(2)} g/mol and the anhydrous salt is ` +
              `${r.anhydrousMW.toFixed(2)}, a factor of ${(r.mw / r.anhydrousMW).toFixed(2)}. The label on the bottle, not the protocol, decides which to weigh.`);
          }
          // One table is shown, so the hydrate comparison wins when there is one: knowing which
          // bottle to weigh from matters more than the percent composition, which rarely changes
          // what anyone does next.
          if (table) for (const b of r.breakdown.slice(0, 4)) {
            table.rows.push(["", ""]);
            break;
          }
          if (table) table.rows = table.rows.filter((row) => row[0] !== "");
          const alerts = notes.slice();
          let formula = "MW " + st.formula.trim() + " = " + r.mw.toFixed(3) + " g/mol";
          if (conc > 0 && vol > 0) {
            const grams = C.massFor({ mw: r.mw, molar: conc, litres: vol / 1000 });
            formula += "; mass = " + r.mw.toFixed(3) + " g/mol x " + conc + " mol/L x " + (vol / 1000) + " L = " + grams.toPrecision(4) + " g";
            if (grams < 0.01) alerts.push("Only " + (grams * 1000).toFixed(2) + " mg to weigh: below about 10 mg a balance error is a large share of it. Make a larger batch, or a stock and dilute.");
            if (grams > 1000) alerts.push("Over 1 kg to weigh: check the volume is in mL and the concentration unit is right.");
            if (conc > 10) alerts.push("A " + (conc >= 1 ? conc.toFixed(1) + " M" : conc) + " solution is beyond the solubility of almost every solid: check the concentration unit (M or mM).");
          } else if (st.molar !== "" && !(conc > 0)) alerts.push("Concentration has to be greater than zero to give a mass.");
          return { primary, rows, table: table || comp, note: null, alerts, formula };
        });
      }
      run();
    },
  });
})(window.XK);
