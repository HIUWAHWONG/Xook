/* DNA ligation molar ratio calculator: compact two-column workbench with a ligation schematic and a pipetting recipe. */
(function (XK) {
  "use strict";
  const { h, numberField, workbench, pills, valuePills, compute } = XK.ui;
  const U = XK.units;

  XK.registerTool({
    id: "ligation",
    title: "DNA ligation",
    symbol: "Li",
    category: "Cloning & Sequences",
    needs: ["benchdiagrams", "gel", "cloningdiagrams", "constructbar"],
    summary: "Calculate insert DNA mass (ng) and volume (µL) required for vector-to-insert molar ratios.",
    keywords: "ligation nanodrop concentration cloning vector insert molar ratio bp ng t4 dna ligase gibson assembly",
    render(root) {
      const upd = () => run();
      const D = () => XK.cloningDiagrams;

      const vecLen = numberField({ label: "Vector length (bp)", value: "5400", onChange: upd });
      const vecMass = numberField({ label: "Vector mass (ng)", value: "50", onChange: upd });
      const insLen = numberField({ label: "Insert length (bp)", value: "1200", onChange: upd });
      const ratio = numberField({ label: "Insert : Vector molar ratio (e.g., 3 for 3:1)", value: "3", onChange: upd });
      const total = numberField({ label: "Total reaction volume", value: "20", units: { "µL": 1 }, unit: "µL", onChange: upd });
      const vecConc = numberField({ label: "Vector concentration (ng/µL, optional)", value: "50", placeholder: "optional: calculates µL", onChange: upd });
      const insConc = numberField({ label: "Insert concentration (ng/µL, optional)", value: "", placeholder: "optional: calculates µL", onChange: upd });

      // A concentration measured in the DNA & RNA quantity tool, consumed once.
      const given = XK.handoff.take("ligation");
      if (given) XK.handoff.apply(insConc, given.insConc);
      // A measured concentration and length sent from DNA & RNA quantity (XK.sendTo), consumed once.
      const piped = XK.consumePipe("ligation", root), fill = piped && XK.pipeData.ligationFill(piped.payload);
      if (fill) { insConc.set(fill.insConc); if (fill.insLen) insLen.set(fill.insLen); }

      // Pills drive the numeric fields below them; Custom (or an unusual value) shows the field. The ratio pills read vector : insert.
      const RATIOS = ["1", "3", "5", "7"];
      const ratioPills = valuePills(ratio, RATIOS, "Vector : insert molar ratio", (r) => "1:" + r + (r === "3" ? " Standard" : ""), upd);
      const volPills = valuePills(total, ["10", "20"], "Total reaction volume", (v) => v + " µL", upd);
      const presets = pills("Quick demo presets", [
        { value: "a", label: "5.4 kb + 1.2 kb, 1:3", title: "Typical sticky-end subcloning" },
        { value: "b", label: "Small insert 300 bp, 1:5", title: "A short insert needs more copies per vector" },
        { value: "c", label: "Blunt 1:7", title: "Blunt-end ligations usually need a higher ratio" }], (v) => {
        const P = { a: ["5400", "50", "1200", "3"], b: ["3000", "50", "300", "5"], c: ["3000", "50", "800", "7"] }[v];
        vecLen.set(P[0]); vecMass.set(P[1]); insLen.set(P[2]); ratio.set(P[3]); run();
      }, "wb-presets");

      const wb = workbench(root, {
        inputs: [
          h("div", { class: "wb-row" }, [h("span", { class: "wb-rowlabel" }, "Demo presets"), presets.el]),
          h("div", { class: "row-2" }, vecLen.el, vecMass.el),
          insLen.el,
          h("div", { class: "wb-row" }, [h("span", { class: "wb-rowlabel" }, "Vector : insert ratio"), ratioPills.el]),
          ratio.el,
          h("div", { class: "wb-row" }, [h("span", { class: "wb-rowlabel" }, "Reaction volume"), volPills.el]),
          total.el,
          h("div", { class: "row-2" }, vecConc.el, insConc.el),
        ],
        method:
          "<p><b>Insert mass (ng) = Vector mass (ng) &times; (Insert bp &divide; Vector bp) &times; Molar Ratio</b></p>" +
          "<p>Amounts in fmol use 660 g/mol per base pair of double-stranded DNA: fmol = ng &times; 10<sup>6</sup> &divide; (660 &times; bp). " +
          "Standard cohesive-end (sticky) ligations typically use a <b>3:1</b> insert-to-vector molar ratio, while blunt-end ligations often require <b>5:1 to 7:1</b>.</p>" +
          "<p>The recipe is a generic T4 DNA ligase reaction: 10X ligase buffer at one tenth of the volume, ligase at 1 &micro;L per 20 &micro;L, water to volume. " +
          "Follow your ligase supplier&#39;s own amounts if they differ.</p>" +
          "<p class=\"hint\">Scope: ideal molar arithmetic from the lengths and masses you enter; it does not predict ligation efficiency, which depends on end compatibility, " +
          "phosphorylation, buffer age and temperature. The drawing is a schematic, not to scale.</p>",
      });
      const result = wb.result;

      function run() {
        ratioPills.sync(); volPills.sync();
        compute(result, () => {
          const vl = vecLen.value(), vm = vecMass.value(), il = insLen.value(), r = ratio.value(), ic = insConc.value(), vc = vecConc.value();
          let tv = total.value();
          if ([vl, vm, il, r].some((x) => isNaN(x))) { draw(null); return { empty: "Enter the vector length and mass, the insert length, and the molar ratio." }; }
          // Each of these divides or scales the answer, so a zero or a negative one does not give a
          // small result - it gives a meaningless one.
          if (vl <= 0 || il <= 0) { draw(null); return { error: "A length has to be greater than zero: the ratio of the two lengths is what scales the insert." }; }
          if (vm <= 0) { draw(null); return { error: "The vector mass has to be greater than zero." }; }
          if (r <= 0) { draw(null); return { error: "The molar ratio has to be greater than zero." }; }
          if (!isNaN(ic) && ic <= 0) { draw(null); return { error: "The insert concentration has to be greater than zero, or left empty." }; }
          if (!isNaN(vc) && vc <= 0) { draw(null); return { error: "The vector concentration has to be greater than zero, or left empty." }; }
          if (isNaN(tv) || tv <= 0) tv = 20;

          const p = D().ligationPlan({ vecLen: vl, vecNg: vm, insLen: il, ratio: r, totalUl: tv, vecConc: vc, insConc: ic });
          const insertMass = p.insNg;
          draw({ vecLen: vl, insLen: il, ratio: r, vecFmol: p.vecFmol, insFmol: p.insFmol, vecNg: vm, insNg: insertMass });
          const rows = [
            ["Insert DNA mass", U.fmt(insertMass) + " ng (" + U.fmt(p.insFmol) + " fmol)"],
            ["Vector DNA mass", U.fmt(vm) + " ng (" + U.fmt(p.vecFmol) + " fmol)"],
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

          const methods = () => XK.methodsCite.build(() => [
            "Ligation reactions were set up at an insert-to-vector molar ratio of " + U.fmt(r) + ":1, using " + U.fmt(vm) + " ng of a " + U.fmt(vl) + " bp vector and "
              + U.fmt(insertMass) + " ng of a " + U.fmt(il) + " bp insert (mass calculated from the lengths, assuming an average of " + D().BP_MASS + " g/mol per base pair of double-stranded DNA) in a total volume of "
              + U.fmt(tv) + " \u00b5L with 1\u00d7 T4 DNA ligase buffer and ligase. The ligase, its units and the incubation were [ligase, units, temperature and time].",
          ]);
          const alerts = [];
          if (!isNaN(ic) && ic > 0) alerts.push(XK.benchAlerts.pipette(insertMass / ic, "The insert volume"));
          if (!isNaN(ic) && ic > 0 && insertMass / ic < 0.5) alerts.push("< 0.5 \u00b5L: dilute insert 1:10 for accurate pipetting");
          if (!isNaN(vc) && vc > 0) alerts.push(XK.benchAlerts.pipette(vm / vc, "The vector volume"));
          if (insertMass < 5) alerts.push("Only " + U.fmt(insertMass) + " ng of insert: at this scale the pipetting error is "
            + "a large share of what goes in. Scaling the vector up to 100 ng keeps the same ratio with volumes you can measure.");
          if (!isNaN(p.waterUl) && p.waterUl < -1e-9) alerts.push("The DNA, buffer and ligase add up to " + U.fmt(tv - p.waterUl) + " µL, more than the " + U.fmt(tv)
            + " µL reaction. Use more concentrated DNA, less vector, or a larger reaction.");

          // The recipe card: what goes in the tube. A DNA volume needs its concentration.
          const dash = "enter concentration";
          const recipe = [
            ["Vector DNA", isNaN(p.vecUl) ? dash : U.fmt(p.vecUl) + " µL"],
            ["Insert DNA", isNaN(p.insUl) ? dash : U.fmt(p.insUl) + " µL"],
            ["10X T4 DNA ligase buffer", U.fmt(p.bufferUl) + " µL"],
            ["T4 DNA ligase", U.fmt(p.ligaseUl) + " µL"],
            ["Nuclease-free water", isNaN(p.waterUl) ? "to " + U.fmt(tv) + " µL" : U.fmt(Math.max(0, p.waterUl)) + " µL"],
            ["Total", U.fmt(tv) + " µL"],
          ];
          const tsv = ["Component\tVolume"].concat(recipe.map((x) => x[0] + "\t" + x[1])).join("\n");
          const copy = h("button", { type: "button", class: "btn-light wb-copyrecipe" }, "Copy Recipe");
          copy.addEventListener("click", async () => {
            try { await navigator.clipboard.writeText(tsv); } catch (e) { const t = h("textarea"); t.value = tsv; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (_) {} t.remove(); }
            copy.textContent = "Copied"; setTimeout(() => { copy.textContent = "Copy Recipe"; }, 1400);
          });

          return {
            primary: { label: primaryLabel, value: primaryValue },
            rows,
            table: { head: ["Component", "Volume"], rows: recipe },
            note: h("span", { class: "wb-note-row" }, copy, "Generic T4 DNA ligase mix; follow your supplier's amounts if they differ."),
            // The arithmetic with the numbers in it, for the notebook entry.
            formula: "Insert (ng) = vector " + U.fmt(vm) + " ng x (insert " + U.fmt(il) + " bp / vector " + U.fmt(vl)
              + " bp) x ratio " + U.fmt(r) + " = " + U.fmt(insertMass) + " ng"
              + (!isNaN(ic) && ic > 0 ? "; volume = " + U.fmt(insertMass) + " ng / " + U.fmt(ic) + " ng/uL = "
                + U.fmt(insertMass / ic) + " uL" : ""),
            alerts: alerts.filter(Boolean),
            methods,
          };
        });
      }
      // The to-scale construct bar sits under the schematic: vector and insert lengths in bp, and the assembled size.
      const bar = XK.constructBar.el({ segments: [] });
      function draw(o) {
        wb.diagram.innerHTML = o ? D().ligation(o) : XK.benchDiagrams.empty("Enter the vector, the insert and the ratio to draw the ligation.");
        bar.update({ segments: o ? XK.constructBar.fromVectorInserts({ bp: o.vecLen }, [{ bp: o.insLen }]) : [], totalLabel: "Total" });
        wb.diagram.appendChild(bar);
      }

      run();
    },
  });
})(window.XK);
