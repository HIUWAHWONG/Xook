/* Transformation efficiency, in colonies per microgram of plasmid.

   The number is easy and the two corrections are what people leave out: only part of the recovery
   goes on the plate, and the aliquot may have been diluted first. Miss either and the result is
   ten or a hundred fold low, which is how a perfectly good batch of competent cells gets thrown
   away and made again. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, layout, compute } = XK.ui;

  XK.registerTool({
    id: "transformation-efficiency",
    title: "Transformation efficiency",
    symbol: "Te",
    category: "Cloning & Sequences",
    summary: "Work out CFU per µg of DNA from a plate count, correcting for how much of the recovery you plated.",
    keywords: "transformation efficiency competent cells cfu per ug plasmid e coli heat shock electroporation plating colony count dilution recovery soc library",
    render(root) {
      const B = XK.bench;
      const st = { dna: "100", dnaUnit: "0.001", recovery: "1000", plated: "100", dilution: "1", colonies: "250" };
      const upd = () => run();
      // Realistic bench-top presets in microlitres, applied by the shared chip row (js/lib/bench-ux.js).
      const withPresets = (f, list) => { f.el.dataset.presetUl = list; return f; };
      const mk = (key, label, units, hint) => {
        const f = numberField({ label, value: st[key], units: units || undefined, hint,
          onChange: () => { st[key] = f.raw(); upd(); } });
        return f;
      };

      const dna = mk("dna", "DNA transformed");
      const dnaUnit = selectField({ label: "", value: st.dnaUnit,
        options: [{ value: "0.001", label: "pg" }, { value: "1", label: "ng" }, { value: "1000", label: "µg" }],
        onChange: () => { st.dnaUnit = dnaUnit.value(); upd(); } });
      const recovery = withPresets(mk("recovery", "Recovery volume", { "µL": 1 }, "the whole transformation after outgrowth"), "250,500,1000");
      const plated = withPresets(mk("plated", "Volume plated", { "µL": 1 }), "50,100,200");
      const dilution = mk("dilution", "Dilution before plating", { "×": 1 }, "1 if you plated it neat");
      const colonies = mk("colonies", "Colonies counted", { CFU: 1 });

      const result = layout(root, {
        inputs: [h("div", { class: "row-2" }, dna.el, dnaUnit.el),
          h("div", { class: "row-2" }, recovery.el, plated.el),
          h("div", { class: "row-2" }, dilution.el, colonies.el)],
        method:
          "<p>Efficiency = colonies × dilution ÷ (µg of DNA × the fraction of the recovery you plated).</p>" +
          "<p>Both corrections matter. Plating 100 µL of a 1 mL recovery puts a tenth of the DNA on the plate, so the " +
          "colonies counted came from a tenth of what went in; and if that aliquot was diluted tenfold first, each colony " +
          "stands for ten. Leaving either out understates the result by that factor.</p>" +
          "<p>The count bands below are about plate counting, not transformation. Under about 30 colonies the Poisson " +
          "scatter on a single plate is wide enough that the number is an order of magnitude rather than a measurement; " +
          "over about 300 they merge and are undercounted. Both are reasons to plate again at a different volume.</p>",
      });

      function run() {
        compute(result, () => {
          const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : NaN; };
          const dnaNg = num(st.dna) * parseFloat(st.dnaUnit);
          let r;
          try {
            r = B.transformationEfficiency({ dnaNg, recoveryUL: num(st.recovery), platedUL: num(st.plated),
              dilutionFactor: num(st.dilution), colonies: num(st.colonies) });
          } catch (e) { return { error: e.message }; }

          const { notes, grade } = B.transformationNotes(r);
          const sci = (v) => {
            if (!(v > 0)) return "0";
            const e = Math.floor(Math.log10(v));
            const mantissa = v / Math.pow(10, e);
            return `${mantissa.toFixed(2)} × 10^${e}`;
          };
          const plain = (v) => (v >= 1e6 ? Math.round(v / 1e3).toLocaleString() + ",000" : Math.round(v).toLocaleString());

          const dnaUg = dnaNg / 1000;
          return {
            primary: { label: "Transformation efficiency", value: sci(r.efficiency) + " CFU/µg" },
            // Written out in full because the two factors people leave out - the plated fraction and
            // the dilution - are exactly the ones a reviewer will look for.
            formula: "CFU/ug = colonies " + num(st.colonies) + " x dilution " + num(st.dilution)
              + " x (recovery " + num(st.recovery) + " uL / plated " + num(st.plated) + " uL) / DNA "
              + (dnaUg < 0.001 ? dnaUg.toExponential(3) : String(dnaUg)) + " ug = " + sci(r.efficiency) + " CFU/ug",
            rows: [
              ["Also written", plain(r.efficiency) + " CFU per µg"],
              ["Fraction of the recovery plated", (r.fractionPlated * 100).toFixed(1) + "%"],
              ["DNA actually on that plate", r.dnaPlatedNg < 1 ? (r.dnaPlatedNg * 1000).toFixed(1) + " pg" : r.dnaPlatedNg.toFixed(3) + " ng"],
              ["If you had plated all of it", Math.round(r.totalTransformants).toLocaleString() + " colonies"],
              ["Grade", grade.label],
            ],
            table: {
              head: ["Preparation", "Usual range (CFU/µg)", ""],
              rows: B.COMPETENCE_GRADES.filter((g) => g.min > 0).map((g) => [
                g.label,
                g.min >= 1e9 ? "> 1e9" : g.min >= 1e7 ? "1e7 – 1e9" : "1e5 – 1e7",
                grade.label === g.label ? "← yours" : ""]),
            },
            note: grade.note,
            // Count-band and low-efficiency warnings, plus the plated-fraction trap: a tiny plated
            // volume or a long dilution chain multiplies pipetting error straight into the result.
            alerts: notes.map((n) => n.text)
              .concat(num(st.dilution) < 1 ? ["A dilution factor below 1 would mean the sample was concentrated: enter 10 for a 1:10 dilution, not 0.1."] : [])
              .concat(r.fractionPlated < 0.01 ? ["Only " + (r.fractionPlated * 100).toFixed(2) + "% of the recovery was plated, so each colony stands for more than 100 in the tube and one pipetting slip moves the result a lot."] : []),
          };
        });
      }

      run();
    },
  });
})(window.XK);
