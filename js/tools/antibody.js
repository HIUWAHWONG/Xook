/* Antibody dilution calculator for Western Blot, IF, IHC, and Flow Cytometry. */
(function (XK) {
  "use strict";
  const { h, numberField, layout, compute } = XK.ui;
  const U = XK.units;

  const MASS_CONC = [
    { unit: "mg/mL", factor: 1e-3 },
    { unit: "µg/mL", factor: 1e-6 },
    { unit: "ng/mL", factor: 1e-9 },
  ];

  XK.registerTool({
    id: "antibody",
    title: "Antibody dilution",
    symbol: "Ab",
    category: "Solutions & Cell Culture",
    summary: "Calculate antibody stock and blocking buffer volumes by dilution ratio (1:X) or working concentration.",
    keywords: "antibody western blot wb flow cytometry facs if ihc dilution ratio blocking buffer",
    render(root) {
      const upd = () => run();

      const modeSel = h("select", { class: "xk-select", onchange: () => toggleMode() }, [
        h("option", { value: "ratio" }, "Dilution ratio (e.g., 1 : 1000)"),
        h("option", { value: "conc" }, "Target concentration (e.g., 1 µg/mL)"),
      ]);
      const modeField = h("div", { class: "xk-field" }, [
        h("label", { class: "xk-label" }, "Calculation mode"),
        modeSel,
      ]);

      const ratioInput = numberField({ label: "Dilution value", value: "1000", onChange: upd });
      // Factor mode reads the box as 1 in X total; mixing mode as 1 : Y parts diluent. Switching converts the box so the dilution stays the same.
      const toggle = XK.ui.ratioToggle((mode, prev) => {
        const v = ratioInput.value();
        if (!isNaN(v)) ratioInput.set(String(XK.guard.fromFactor(XK.guard.toFactor(v, prev), mode)));
        run();
      });
      let planOpen = false;
      const stockConc = numberField({ label: "Antibody stock concentration", value: "0.5", units: MASS_CONC, unit: "mg/mL", onChange: upd });
      const workConc = numberField({ label: "Target working concentration", value: "0.5", units: MASS_CONC, unit: "µg/mL", onChange: upd });
      const finalVol = numberField({ label: "Total working volume needed", value: "5", units: U.VOLUME, unit: "mL", onChange: upd });

      // Quick presets for the dilutions asked for most often; they set the mode, the ratio and the volume, all editable after.
      const PRESETS = { "wb1000-5": [1000, 5], "wb1000-10": [1000, 10], "wb5000-5": [5000, 5], "wb5000-10": [5000, 10], "if200-1": [200, 1], "fc100-0.1": [100, 0.1] };
      const preset = XK.ui.selectField({ label: "Quick preset", value: "custom", hint: "common starting dilutions; confirm against the datasheet",
        options: [{ value: "custom", label: "Custom" }, { value: "wb1000-5", label: "Western blot 1:1000 into 5 mL" }, { value: "wb1000-10", label: "Western blot 1:1000 into 10 mL" },
          { value: "wb5000-5", label: "Western blot 1:5000 into 5 mL" }, { value: "wb5000-10", label: "Western blot 1:5000 into 10 mL" },
          { value: "if200-1", label: "Immunofluorescence 1:200 into 1 mL" }, { value: "fc100-0.1", label: "Flow cytometry 1:100 into 100 \u00b5L" }],
        onChange: () => {
          const p = PRESETS[preset.value()]; if (!p) return;
          modeSel.value = "ratio"; toggle.select.value = "factor"; toggle.sync();
          ratioInput.set(String(p[0]));
          if (p[1] < 1) { finalVol.set(String(p[1] * 1000)); finalVol.select.value = "\u00b5L"; } else { finalVol.set(String(p[1])); finalVol.select.value = "mL"; }
          toggleMode();
        } });
      const result = layout(root, {
        inputs: [
          h("p", { class: "lead" }, "Prepare primary or secondary antibody working solutions for Western blot, IF, or flow cytometry."),
          preset.el,
          modeField,
          toggle.el,
          ratioInput.el,
          stockConc.el,
          workConc.el,
          finalVol.el,
        ],
        method:
          "<p><b>Ratio mode:</b> V<sub>antibody</sub> = V<sub>total</sub> &divide; Dilution Factor. " +
          "<b>Concentration mode:</b> V<sub>antibody</sub> = (C<sub>working</sub> &times; V<sub>total</sub>) &divide; C<sub>stock</sub>.</p>" +
          "<p>Always briefly spin down antibody vials before pipetting and mix gently in blocking buffer (e.g., 5% BSA or non-fat milk in TBST/PBST).</p>",
      });

      function toggleMode() {
        const isRatio = modeSel.value === "ratio";
        ratioInput.el.style.display = isRatio ? "" : "none";
        toggle.el.style.display = isRatio ? "" : "none";
        stockConc.el.style.display = isRatio ? "none" : "";
        workConc.el.style.display = isRatio ? "none" : "";
        run();
      }

      function run() {
        compute(result, () => {
          const vTotal = finalVol.base();
          if (isNaN(vTotal) || vTotal <= 0) return { empty: "Enter a valid positive total working volume." };

          let factor = 0;
          if (modeSel.value === "ratio") {
            factor = XK.guard.toFactor(ratioInput.value(), toggle.mode());
            if (isNaN(factor) || factor <= 1) return { empty: toggle.mode() === "mix" ? "Enter a mixing ratio above 0 (e.g., 999 for 1 : 999)." : "Enter a dilution factor greater than 1 (e.g., 1000 for 1:1000)." };
          } else {
            const c1 = stockConc.base();
            const c2 = workConc.base();
            if (isNaN(c1) || c1 <= 0 || isNaN(c2) || c2 <= 0) return { empty: "Enter positive stock and target concentrations." };
            if (c2 >= c1) return { error: "Target concentration must be lower than stock concentration." };
            factor = c1 / c2;
          }

          const vAb = vTotal / factor;
          const vBuf = vTotal - vAb;

          return {
            primary: { label: "Add antibody stock", value: U.best(vAb, U.VOLUME).text },
            rows: [
              ["Antibody stock", U.best(vAb, U.VOLUME).text],
              ["Diluent / Blocking buffer", U.best(vBuf, U.VOLUME).text],
              ["Total working volume", U.best(vTotal, U.VOLUME).text],
              ["Effective dilution", "1 : " + U.fmt(factor)],
            ],
            formula: "V(antibody) = V(total) " + U.fmt(vTotal * 1000, 4) + " mL / dilution factor " + U.fmt(factor, 4)
              + " = " + U.fmt(vAb * 1e6, 4) + " uL; diluent = " + U.fmt(vBuf * 1000, 4) + " mL",
            extra: XK.guard.dilutionExtras({ takeUl: vAb * 1e6, totalUl: vTotal * 1e6, what: "Antibody", open: planOpen, onToggle: (o) => { planOpen = o; run(); } }),
            alerts: [factor > 20000 ? "A 1:" + U.fmt(factor) + " dilution is far beyond the usual range for a primary antibody: check the stock concentration and units." : null,
              vTotal > 0.5 ? "Over 500 mL of working solution: check that the volume is in mL, not µL." : null].filter(Boolean),
          };
        });
      }

      toggleMode();
    },
  });
})(window.XK);
