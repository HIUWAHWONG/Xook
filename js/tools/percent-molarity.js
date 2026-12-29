/* Percentage strengths and molarity, in both directions, plus the dilution that follows.

   The bottle says 37%. The protocol says 1 M. The step between them is where the mistake happens,
   because "percent" is three different quantities and concentrated acids are labelled with the one
   that needs the bottle's density. Reading 37% HCl as grams per 100 mL instead of per 100 g puts
   the answer out by 18%, and nothing about the arithmetic looks wrong while it happens. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, segmented, layout, compute } = XK.ui;

  const KINDS = [
    { value: "wv", label: "% w/v — g per 100 mL" },
    { value: "ww", label: "% w/w — g per 100 g" },
    { value: "vv", label: "% v/v — mL per 100 mL" },
  ];
  const HAZARD = {
    acid: "Always add the acid to the water, never water to concentrated acid. The heat of mixing is enough to boil the first drops and throw acid back out of the vessel.",
    base: "Always add the base to the water, never water to a concentrated base. Dissolving it gives off enough heat to spit.",
  };

  XK.registerTool({
    id: "percent-molarity",
    title: "Percent ↔ molarity",
    symbol: "%M",
    category: "Solutions & Cell Culture",
    summary: "Convert between % w/v, % w/w and % v/v and molar concentration, then work out the dilution.",
    keywords: "percent to molar molarity conversion w/v w/w v/v concentrated acid hcl sulfuric nitric phosphoric glacial acetic ammonium hydroxide sds glycerol ethanol stock solution dilution density",
    render(root) {
      const S = XK.solutions;
      const st = { reagent: "hcl", dir: "toMolar", percent: "37", kind: "ww", density: "1.18",
        mw: "36.46", molar: "", target: "1", targetUnit: "1", finalML: "100" };

      const upd = () => run();

      const preset = selectField({ label: "Reagent", value: st.reagent,
        options: [{ value: "", label: "Enter my own" },
          ...S.REAGENTS.map((r) => ({ value: r.id, label: `${r.name} (${r.formula})` }))],
        onChange: () => {
          st.reagent = preset.value();
          const r = S.REAGENTS.find((x) => x.id === st.reagent);
          if (r) {
            st.percent = String(r.percent); st.kind = r.kind; st.mw = String(r.mw);
            st.density = r.density === null ? "" : String(r.density);
            pct.input.value = st.percent; mw.input.value = st.mw;
            dens.input.value = st.density; kind.select.value = st.kind;
            refresh();
          }
          upd();
        } });

      const dir = segmented({ label: "", value: st.dir,
        options: [{ value: "toMolar", label: "Percent → molar" }, { value: "toPercent", label: "Molar → percent" }],
        onChange: (v) => { st.dir = v; refresh(); upd(); } });

      const mkNum = (key, label, units, hint) => {
        const f = numberField({ label, value: st[key], units: units || undefined, hint,
          onChange: () => { st[key] = f.raw(); upd(); } });
        return f;
      };
      const pct = mkNum("percent", "Percentage", { "%": 1 });
      const molarIn = mkNum("molar", "Concentration", { M: 1 });
      const mw = mkNum("mw", "Molecular weight", { "g/mol": 1 });
      const dens = mkNum("density", "Density", { "g/mL": 1 });
      const kind = selectField({ label: "Kind of percentage", value: st.kind, options: KINDS,
        onChange: () => { st.kind = kind.value(); refresh(); upd(); } });

      const target = mkNum("target", "Target concentration");
      const targetUnit = selectField({ label: "", value: st.targetUnit,
        options: [{ value: "1", label: "M" }, { value: "0.001", label: "mM" }, { value: "0.000001", label: "µM" }],
        onChange: () => { st.targetUnit = targetUnit.value(); upd(); } });
      const finalML = mkNum("finalML", "Final volume", { "mL": 1 });

      function refresh() {
        // w/v is the only one that needs no density: it is already per volume of solution.
        dens.el.style.display = st.kind === "wv" ? "none" : "";
        dens.el.querySelector("label").textContent = st.kind === "ww" ? "Density of the solution" : "Density of the pure solute";
        pct.el.style.display = st.dir === "toMolar" ? "" : "none";
        molarIn.el.style.display = st.dir === "toMolar" ? "none" : "";
      }

      const result = layout(root, {
        inputs: [preset.el, dir.el, kind.el,
          h("div", { class: "row-2" }, pct.el, molarIn.el, mw.el, dens.el),
          h("div", null, h("div", { class: "field-label" }, "Make a weaker solution from it"),
            h("div", { class: "row-2" }, target.el, targetUnit.el), finalML.el),
        ],
        method:
          "<p><b>% w/v</b> is grams per 100 mL of solution, so molarity is 10 × percent ÷ molecular weight. " +
          "<b>% w/w</b> is grams per 100 g of solution, so the solution's own density is needed: 10 × percent × density ÷ MW. " +
          "<b>% v/v</b> is millilitres of solute per 100 mL of solution, so the <i>solute's</i> density converts that volume to grams: " +
          "10 × percent × density ÷ MW.</p>" +
          "<p>Every concentrated acid on a shelf is labelled w/w. 37% hydrochloric acid is 37 g of HCl in 100 g of a solution " +
          "that weighs 1.18 g per mL &mdash; not in 100 mL. Taken as w/v it comes out at 10.1 M instead of 12.0 M, and nothing " +
          "about the arithmetic looks wrong while it happens.</p>" +
          "<p>The dilution underneath is C<sub>1</sub>V<sub>1</sub> = C<sub>2</sub>V<sub>2</sub>: stock volume = target × final volume ÷ stock. The solvent is whatever is left.</p>",
      });

      function run() {
        compute(result, () => {
          const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : NaN; };
          const MW = num(st.mw), D = num(st.density);
          if (!(MW > 0)) return { empty: "Enter a molecular weight, or pick a reagent." };

          let molar, percent, gPerL;
          try {
            if (st.dir === "toMolar") {
              const r = S.percentToMolar({ percent: num(st.percent), kind: st.kind, density: D, mw: MW });
              molar = r.molar; percent = num(st.percent); gPerL = r.gramsPerLitre;
            } else {
              const r = S.molarToPercent({ molar: num(st.molar), kind: st.kind, density: D, mw: MW });
              percent = r.percent; molar = num(st.molar); gPerL = r.gramsPerLitre;
            }
          } catch (e) { return { error: e.message }; }

          // The headline already carries whichever direction was asked for, so the rows show the other.
          const rows = [
            st.dir === "toMolar"
              ? ["Percentage", percent.toFixed(2) + "% " + ({ wv: "w/v", ww: "w/w", vv: "v/v" })[st.kind]]
              : ["Molar concentration", molar >= 0.1 ? molar.toFixed(3) + " M" : (molar * 1000).toFixed(2) + " mM"],
            ["Grams per litre", gPerL.toFixed(1) + " g/L"],
            ["Molecular weight", MW + " g/mol"],
          ];
          if (st.kind !== "wv") rows.push(["Density used", D + " g/mL"]);

          const notes = [];
          const reagent = S.REAGENTS.find((x) => x.id === st.reagent);
          if (reagent && reagent.hazard) notes.push(HAZARD[reagent.hazard]);

          let table = null;
          const tConc = num(st.target) * parseFloat(st.targetUnit), vol = num(st.finalML);
          if (tConc > 0 && vol > 0) {
            try {
              const d = S.fromStock({ stockMolar: molar, targetMolar: tConc, finalVolumeML: vol });
              table = { head: ["To make", "Take", "Add solvent"],
                rows: [[`${vol} mL of ${tConc >= 0.1 ? tConc + " M" : (tConc * 1000).toFixed(3) + " mM"}`,
                  d.stockML < 1 ? (d.stockML * 1000).toFixed(1) + " µL" : d.stockML.toFixed(2) + " mL",
                  d.solventML.toFixed(2) + " mL"]] };
              rows.push(["Dilution", "1 in " + d.foldDilution.toFixed(0)]);
              const gp = XK.guard && XK.guard.pipetteVolume(d.stockML * 1000), gs = XK.guard && XK.guard.stockVsTarget(molar, tConc, "M");
              if (gp) notes.push(gp.text);
              if (gs) notes.push(gs.text);
              if (d.stockML < 0.01 && !gp) {
                notes.push(`That is ${(d.stockML * 1000).toFixed(1)} µL of stock, which no pipette measures reliably straight from a bottle. Make an intermediate dilution first.`);
              }
            } catch (e) { return { primary: { label: "Stock", value: molar.toFixed(3) + " M" }, rows, error: e.message }; }
          }

          return {
            primary: { label: st.dir === "toMolar" ? "Molar concentration" : "Percentage",
              value: st.dir === "toMolar"
                ? (molar >= 0.1 ? molar.toFixed(3) + " M" : (molar * 1000).toFixed(2) + " mM")
                : percent.toFixed(2) + "%" },
            rows, table, note: null,
            recipe: table && table.rows.length ? { components: [{ name: "Stock solution", text: table.rows[0][1] }, { name: "Solvent to final volume", text: table.rows[0][2] }],
              totalUl: vol * 1000 } : null,
            alerts: notes.concat(percent > 100 ? ["A percentage above 100 is not possible for a w/v, w/w or v/v solution."] : [])
              .concat(st.kind !== "wv" && !(D > 0) ? ["w/w and v/v need the solution density; enter it, or use w/v."] : []),
            formula: "M = (percent " + percent.toFixed(2) + "% " + ({ wv: "w/v", ww: "w/w", vv: "v/v" })[st.kind] + " x 10"
              + (st.kind !== "wv" ? " x density " + D : "") + ") / MW " + MW + " = " + molar.toPrecision(4) + " mol/L ("
              + gPerL.toFixed(1) + " g/L)",
          };
        });
      }

      refresh();
      run();
    },
  });
})(window.XK);
