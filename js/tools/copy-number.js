/* DNA / RNA Copy Number Calculator (ng to copies & stock dilution). */
(function (XK) {
  "use strict";
  const { h, numberField, layout, compute } = XK.ui;
  const U = XK.units;

  const AVOGADRO = 6.02214076e23;
  const TYPES = {
    dsdna: { label: "Double-stranded DNA (dsDNA, 660 g/mol/bp)", mwPerBase: 660 },
    ssdna: { label: "Single-stranded DNA (ssDNA, 330 g/mol/nt)", mwPerBase: 330 },
    ssrna: { label: "Single-stranded RNA (ssRNA, 340 g/mol/nt)", mwPerBase: 340 }
  };

  XK.registerTool({
    id: "copy-number",
    title: "DNA copy number",
    symbol: "Cn",
    category: "Cloning & Sequences",
    summary: "Convert DNA/RNA mass (ng, µg, pg) and fragment length (bp/nt) into exact molecule copy numbers.",
    keywords: "nanodrop qubit dna copy number copies ng plasmid qpcr standard curve aav lentivirus",
    render(root) {
      const upd = () => run();
      const typeSel = h(
        "select",
        { class: "xk-select", onchange: upd },
        Object.keys(TYPES).map(k => h("option", { value: k }, TYPES[k].label))
      );
      const typeField = h("div", { class: "xk-field" }, [h("label", { class: "xk-label" }, "Nucleic acid type"), typeSel]);
      const len = numberField({ label: "Template length (bp or nt)", value: "5400", onChange: upd });
      const mass = numberField({ label: "Nucleic acid mass", value: "10", units: U.MASS, unit: "ng", onChange: upd });
      const targetConc = numberField({ label: "Target standard stock (copies/µL, optional)", value: "1e9", placeholder: "e.g. 1e9", onChange: upd });

      // A concentration and length sent from DNA & RNA quantity (XK.sendTo): 1 µL of that stock, consumed once.
      const piped = XK.consumePipe("copy-number", root), fill = piped && XK.pipeData.copyNumberFill(piped.payload);
      if (fill) {
        typeSel.value = fill.type;
        mass.set(fill.massNg);
        if (fill.length) len.set(fill.length);
      }

      const result = layout(root, {
        inputs: [
          h("p", { class: "lead" }, "Calculate exact template copy numbers for qPCR standard curves, viral titers, or transfections."),
          typeField, len.el, mass.el, targetConc.el
        ],
        method:
          "<p><b>Copies = [Mass (g) &times; 6.022 &times; 10<sup>23</sup>] &divide; [Length (bp) &times; Avg. MW per base]</b></p>" +
          "<p>Standard average molecular weights: dsDNA = 660 g/mol/bp, ssDNA = 330 g/mol/nt, ssRNA = 340 g/mol/nt.</p>"
      });

      function run() {
        compute(result, () => {
          const bp = len.value();
          const grams = mass.base();
          if (isNaN(bp) || bp <= 0 || isNaN(grams) || grams <= 0) {
            return { empty: "Enter positive values for template length and mass." };
          }
          const mw = bp * TYPES[typeSel.value].mwPerBase;
          const moles = grams / mw;
          const copies = moles * AVOGADRO;

          const rows = [
            ["Total copies", copies.toExponential(3) + " copies"],
            ["Moles of template", U.best(moles, U.AMOUNT).text],
            ["Molecular weight", U.fmt(mw / 1000) + " kDa (" + U.fmt(mw) + " g/mol)"]
          ];

          const tc = targetConc.value();
          if (!isNaN(tc) && tc > 0) {
            const totalVolUl = copies / tc;
            rows.push(["Resuspend / dilute to", U.best(totalVolUl * 1e-6, U.VOLUME).text + " for " + tc.toExponential(2) + " copies/µL"]);
          }

          const alerts = [];
          if (!isNaN(tc) && tc > 0) {
            // A standard curve wants microlitre volumes; the extremes of this calculation do not
            // give them, and the number alone does not show that.
            const totalVolUl = copies / tc;
            alerts.push(XK.benchAlerts.pipette(totalVolUl, "The volume to resuspend in"));
            if (totalVolUl > 1e6) alerts.push("Reaching " + tc.toExponential(2) + " copies/uL from this much template "
              + "would take " + U.best(totalVolUl * 1e-6, U.VOLUME).text + ". Work from a smaller mass, or a serial dilution.");
          }
          return {
            primary: { label: "Template copy number", value: copies.toExponential(3) + " copies" },
            rows,
            formula: "Copies = mass " + mass.value() + " " + mass.unit() + " / (" + bp + " bp x "
              + TYPES[typeSel.value].mwPerBase + " g/mol per base = " + U.fmt(mw) + " g/mol) x 6.022e23 = "
              + copies.toExponential(3) + " copies",
            alerts: alerts.filter(Boolean),
          };
        });
      }
      run();
    }
  });
})(window.XK);
