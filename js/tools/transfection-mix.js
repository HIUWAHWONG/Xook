/* The two tubes of a lipid or PEI transfection, scaled to however many wells are going on.

   Tube A is DNA in serum-free medium, Tube B is reagent in serum-free medium; they stand apart,
   are combined, stand again, and go on the cells. The arithmetic is multiplication, and the thing
   worth getting right is the overage: drawing six well-volumes out of exactly six well-volumes
   leaves the last well short, because some of it stays on the walls and in the tip. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, layout, compute, copyButton } = XK.ui;

  XK.registerTool({
    id: "transfection-mix",
    title: "Transfection mix",
    symbol: "Tf",
    category: "Solutions & Cell Culture",
    summary: "Scale a Lipofectamine or PEI transfection to any number of wells, with the two tubes written out.",
    keywords: "transfection mix lipofectamine 2000 3000 pei dna reagent ratio opti-mem serum free master mix 6 well 12 well 24 well 96 well dish plasmid",
    render(root) {
      const B = XK.bench;
      const st = { vessel: "6w", wells: "6", dna: "2.5", diluent: "125", ratio: "3", overage: "10" };
      const upd = () => run();
      const mk = (key, label, units, hint) => {
        const f = numberField({ label, value: st[key], units: units || undefined, hint,
          onChange: () => { st[key] = f.raw(); upd(); } });
        return f;
      };

      const vessel = selectField({ label: "Vessel", value: st.vessel,
        options: B.VESSELS.map((v) => ({ value: v.id, label: v.name })),
        onChange: () => {
          st.vessel = vessel.value();
          const v = B.VESSELS.find((x) => x.id === st.vessel);
          st.dna = String(v.dnaUg); st.diluent = String(v.diluentUL);
          dna.input.value = st.dna; diluent.input.value = st.diluent;
          upd();
        } });
      const wells = mk("wells", "How many wells", { "wells": 1 });
      const dna = mk("dna", "DNA per well", { "µg": 1 });
      const diluent = mk("diluent", "Serum-free medium per tube, per well", { "µL": 1 });
      const ratio = selectField({ label: "DNA : reagent", value: st.ratio,
        options: [{ value: "1", label: "1 µg : 1 µL" }, { value: "2", label: "1 µg : 2 µL" },
          { value: "3", label: "1 µg : 3 µL" }, { value: "4", label: "1 µg : 4 µL" }],
        onChange: () => { st.ratio = ratio.value(); upd(); } });
      const overage = mk("overage", "Overage", { "%": 1 }, "extra mix so the last well is not short");

      const copyBtn = h("button", { type: "button", class: "btn" }, "Copy the worksheet");
      let worksheet = "";
      copyBtn.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(worksheet); } catch (e) { /* no clipboard */ }
        copyBtn.textContent = "Copied"; setTimeout(() => { copyBtn.textContent = "Copy the worksheet"; }, 1400);
      });

      const result = layout(root, {
        inputs: [vessel.el, h("div", { class: "row-2" }, wells.el, overage.el),
          h("div", { class: "row-2" }, dna.el, diluent.el), ratio.el],
        method:
          "<p>Everything scales with the growth area of the vessel, which is why the per-well numbers look arbitrary " +
          "until you divide by it: the presets are the usual Lipofectamine and PEI figures, about 0.25 µg of DNA per cm². " +
          "Adjust them for your own cells and plasmid; they are a starting point, not a rule.</p>" +
          "<p>Tube A is DNA in serum-free medium. Tube B is reagent in the same volume of serum-free medium. Stand both " +
          "about 5 minutes, combine B into A, stand 15–20 minutes, then add the combined volume dropwise to the cells.</p>" +
          "<p>The overage is pipetting, not biology. Six well-volumes drawn from exactly six well-volumes leaves the last " +
          "well short, because some stays on the walls and in the tip; 10% covers it for a handful of wells and 15–20% " +
          "is more honest across a whole plate.</p>",
      });

      function run() {
        compute(result, () => {
          const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : NaN; };
          const v = B.VESSELS.find((x) => x.id === st.vessel);
          let m;
          try {
            m = B.transfectionMix({ wells: num(st.wells), dnaUgPerWell: num(st.dna),
              diluentULPerWell: num(st.diluent), ratio: parseFloat(st.ratio), overagePercent: num(st.overage) });
          } catch (e) { return { error: e.message }; }

          const uL = (x) => (x >= 1000 ? (x / 1000).toFixed(2) + " mL" : x.toFixed(1) + " µL");
          const table = {
            head: ["", "Serum-free medium", "Add", "Per well"],
            rows: [
              ["Tube A — DNA", uL(m.tubeA.diluentUL), m.tubeA.dnaUg.toFixed(2) + " µg plasmid", m.perWell.dnaUg + " µg"],
              ["Tube B — reagent", uL(m.tubeB.diluentUL), uL(m.tubeB.reagentUL) + " reagent", uL(m.perWell.reagentUL)],
              ["A + B, combined", uL(m.combinedUL), "stand 15–20 min", uL(m.perWellCombinedUL)],
            ],
          };
          worksheet = [
            `Transfection worksheet — ${v.name} × ${m.wells} (${st.overage}% overage, prepared as ${m.factor.toFixed(1)})`,
            `Tube A: ${uL(m.tubeA.diluentUL)} serum-free medium + ${m.tubeA.dnaUg.toFixed(2)} µg plasmid DNA`,
            `Tube B: ${uL(m.tubeB.diluentUL)} serum-free medium + ${uL(m.tubeB.reagentUL)} transfection reagent`,
            "Stand both 5 min, combine B into A, stand 15-20 min,",
            `then add ${uL(m.perWellCombinedUL)} dropwise per well.`,
          ].join("\n");

          const notes = B.transfectionNotes({ vessel: v, dnaUgPerWell: num(st.dna), ratio: parseFloat(st.ratio) });
          return {
            primary: { label: "Prepare enough for", value: m.factor.toFixed(1) + " wells" },
            rows: [
              ["Vessel", `${v.name}, ${v.areaCm2} cm² per well`],
              ["DNA density", (num(st.dna) / v.areaCm2).toFixed(2) + " µg/cm²"],
              ["Total plasmid needed", m.tubeA.dnaUg.toFixed(2) + " µg"],
              ["Total reagent needed", uL(m.tubeB.reagentUL)],
            ],
            // Checklist and tube view: tube A and tube B are the two things pipetted, in the order of the worksheet.
            recipe: { components: [
              { name: "Tube A: serum-free medium", ul: m.tubeA.diluentUL }, { name: "Tube A: plasmid DNA", text: m.tubeA.dnaUg.toFixed(2) + " \u00b5g" },
              { name: "Tube B: serum-free medium", ul: m.tubeB.diluentUL }, { name: "Tube B: transfection reagent", ul: m.tubeB.reagentUL } ], totalUl: m.combinedUL },
            table,
            // The worksheet, as separate actions: the two stands are waits, so each gets a timer.
            bench: [
              "Tube A \u2014 " + uL(m.tubeA.diluentUL) + " serum-free medium + " + m.tubeA.dnaUg.toFixed(2) + " \u00b5g plasmid DNA",
              "Tube B \u2014 " + uL(m.tubeB.diluentUL) + " serum-free medium + " + uL(m.tubeB.reagentUL) + " transfection reagent",
              "Stand both tubes 5 min",
              "Combine B into A \u2014 " + uL(m.combinedUL) + " in all \u2014 and stand 15-20 min",
              "Add " + uL(m.perWellCombinedUL) + " dropwise to each of the " + m.wells + " wells",
            ],
            // The existing notes, plus the two things that make a plate die rather than express.
            alerts: [
              ...notes.map((n) => n.text),
              (num(st.dna) / v.areaCm2) > 0.5 ? { level: "warn",
                text: (num(st.dna) / v.areaCm2).toFixed(2) + " \u00b5g/cm\u00b2 of DNA is above the 0.5 \u00b5g/cm\u00b2 "
                  + "most protocols stay under. Past that the DNA itself is toxic and the extra goes into cell death "
                  + "rather than expression: " + (v.areaCm2 * 0.5).toFixed(2) + " \u00b5g per well is the usual ceiling here." } : null,
              parseFloat(st.ratio) > 4 ? { level: "warn",
                text: "A reagent-to-DNA ratio of " + parseFloat(st.ratio).toFixed(1) + ":1 is past 4:1, where the "
                  + "cationic lipid or PEI is doing more damage to the membrane than it is delivering. Titrate the ratio "
                  + "down before raising the DNA." } : null,
              XK.benchAlerts.pipette(m.tubeB.reagentUL, "The reagent volume"),
              XK.benchAlerts.pipette(m.tubeA.dnaUg > 0 ? m.tubeA.diluentUL : 0, "Tube A's diluent"),
            ].filter(Boolean),
            formula: "DNA density = " + num(st.dna) + " \u00b5g / " + v.areaCm2 + " cm2 = "
              + (num(st.dna) / v.areaCm2).toFixed(3) + " \u00b5g/cm2; reagent = " + num(st.dna) + " \u00b5g x "
              + parseFloat(st.ratio).toFixed(1) + " = " + (num(st.dna) * parseFloat(st.ratio)).toFixed(2)
              + " \u00b5L per well; prepared for " + m.factor.toFixed(1) + " wells (" + st.overage + "% over "
              + m.wells + ")",
            note: notes.map((n) => n.text).join(" "),
          };
        });
        result.appendChild(copyBtn);
      }

      run();
    },
  });
})(window.XK);
