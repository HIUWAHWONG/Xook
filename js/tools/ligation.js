/* DNA ligation molar ratio calculator. */
(function (XK) {
  "use strict";
  const { h, numberField, layout, compute } = XK.ui;
  const U = XK.units;

  XK.registerTool({
    id: "ligation",
    title: "DNA ligation",
    symbol: "Li",
    category: "Cloning & PCR",
    summary: "Calculate insert DNA mass (ng) and volume (µL) required for vector-to-insert molar ratios.",
    keywords: "ligation nanodrop concentration cloning vector insert molar ratio bp ng t4 dna ligase gibson assembly",
    render(root) {
      const upd = () => run();

      const vecLen = numberField({ label: "Vector length (bp)", value: "5400", onChange: upd });
      const vecMass = numberField({ label: "Vector mass (ng)", value: "50", onChange: upd });
      const insLen = numberField({ label: "Insert length (bp)", value: "1200", onChange: upd });
      const ratio = numberField({ label: "Insert : Vector molar ratio (e.g., 3 for 3:1)", value: "3", onChange: upd });
      const insConc = numberField({ label: "Insert concentration (ng/µL, optional)", value: "", placeholder: "optional: calculates µL", onChange: upd });

      // A concentration measured in the DNA & RNA quantity tool, consumed once.
      const given = XK.handoff.take("ligation");
      if (given) XK.handoff.apply(insConc, given.insConc);
      // A measured concentration and length sent from DNA & RNA quantity (XK.sendTo), consumed once.
      const piped = XK.consumePipe("ligation", root), fill = piped && XK.pipeData.ligationFill(piped.payload);
      if (fill) { insConc.set(fill.insConc); if (fill.insLen) insLen.set(fill.insLen); }

      const result = layout(root, {
        inputs: [
          h("p", { class: "lead" }, "Determine the exact nanograms of insert DNA needed for standard T4 DNA ligation or Gibson assembly."),
          vecLen.el,
          vecMass.el,
          insLen.el,
          ratio.el,
          insConc.el,
        ],
        method:
          "<p><b>Insert mass (ng) = Vector mass (ng) &times; (Insert bp &divide; Vector bp) &times; Molar Ratio</b></p>" +
          "<p>Standard cohesive-end (sticky) ligations typically use a <b>3:1</b> insert-to-vector molar ratio, while blunt-end ligations often require <b>5:1 to 7:1</b>.</p>",
      });

      function run() {
        compute(result, () => {
          const vl = vecLen.value();
          const vm = vecMass.value();
          const il = insLen.value();
          const r = ratio.value();
          const ic = insConc.value();

          if ([vl, vm, il, r].some((x) => isNaN(x))) {
            return { empty: "Enter the vector length and mass, the insert length, and the molar ratio." };
          }
          // Each of these divides or scales the answer, so a zero or a negative one does not give a
          // small result - it gives a meaningless one.
          if (vl <= 0 || il <= 0) return { error: "A length has to be greater than zero: the ratio of the two lengths is what scales the insert." };
          if (vm <= 0) return { error: "The vector mass has to be greater than zero." };
          if (r <= 0) return { error: "The molar ratio has to be greater than zero." };
          if (!isNaN(ic) && ic <= 0) return { error: "The insert concentration has to be greater than zero, or left empty." };

          const insertMass = vm * (il / vl) * r;
          const rows = [
            ["Insert DNA mass", U.fmt(insertMass) + " ng"],
            ["Vector DNA mass", U.fmt(vm) + " ng"],
            ["Molar ratio (Insert : Vector)", U.fmt(r) + " : 1"],
            ["Total DNA in reaction", U.fmt(vm + insertMass) + " ng"],
          ];

          let primaryLabel = "Required insert mass";
          let primaryValue = U.fmt(insertMass) + " ng";

          if (!isNaN(ic) && ic > 0) {
            const volUl = insertMass / ic;
            rows.splice(1, 0, ["Insert volume to add", U.fmt(volUl) + " µL"]);
            primaryLabel = "Insert mass & volume";
            primaryValue = U.fmt(insertMass) + " ng (" + U.fmt(volUl) + " µL)";
          }

          const alerts = [];
          if (!isNaN(ic) && ic > 0) alerts.push(XK.benchAlerts.pipette(insertMass / ic, "The insert volume"));
          if (insertMass < 5) alerts.push("Only " + U.fmt(insertMass) + " ng of insert: at this scale the pipetting error is "
            + "a large share of what goes in. Scaling the vector up to 100 ng keeps the same ratio with volumes you can measure.");

          return {
            primary: { label: primaryLabel, value: primaryValue },
            rows,
            // The arithmetic with the numbers in it, for the notebook entry.
            formula: "Insert (ng) = vector " + U.fmt(vm) + " ng x (insert " + U.fmt(il) + " bp / vector " + U.fmt(vl)
              + " bp) x ratio " + U.fmt(r) + " = " + U.fmt(insertMass) + " ng"
              + (!isNaN(ic) && ic > 0 ? "; volume = " + U.fmt(insertMass) + " ng / " + U.fmt(ic) + " ng/uL = "
                + U.fmt(insertMass / ic) + " uL" : ""),
            alerts: alerts.filter(Boolean),
          };
        });
      }

      run();
    },
  });
})(window.XK);
