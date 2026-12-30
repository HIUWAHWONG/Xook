/* PCR master mix: scale per-reaction volumes to n reactions plus extra. */
(function (XK) {
  "use strict";
  const { h, numberField, workbench, pills, valuePills, compute } = XK.ui;
  const U = XK.units, B = XK.bench;

  const DEFAULTS = [["2X PCR master mix", 12.5], ["Forward primer (10 µM)", 1], ["Reverse primer (10 µM)", 1]];
  const OVERAGE = ["5", "10", "15"], VOLS = ["20", "25", "50"];

  XK.registerTool({
    id: "pcr-mix", title: "PCR master mix", symbol: "Mm", category: "Cloning & Sequences",
    needs: ["benchdiagrams", "cloningdiagrams"],
    summary: "Scale a PCR or qPCR recipe to any number of reactions, with water filled in.",
    keywords: "pcr qpcr master mix reaction recipe pipetting reagent setup",
    render(root) {
      const upd = () => run();
      const n = numberField({ label: "Reactions", value: "10", hint: "Include controls (no-template, positive)", onChange: upd });
      const extra = numberField({ label: "Extra", value: "10", units: { "%": 1 }, hint: "Covers pipetting loss", onChange: upd });
      const rxn = numberField({ label: "Reaction volume", value: "25", units: { "µL": 1 }, onChange: upd });
      const tpl = numberField({ label: "Template per reaction", value: "2", units: { "µL": 1 }, hint: "Added to each tube separately", onChange: upd });
      // Optional cycling conditions: they change no volume here, they travel on to the thermocycler builder.
      const ta = numberField({ label: "Target annealing temp (Ta)", value: "", units: { "\u00b0C": 1 }, placeholder: "optional", hint: "Optional: sent on to the thermocycler builder", onChange: upd });
      const amp = numberField({ label: "Amplicon size", value: "", units: { bp: 1 }, placeholder: "optional", hint: "Optional: sets the extension time downstream", onChange: upd });
      let activePreset = "mix2x";
      const list = h("div", { class: "components" });
      const addRow = (name, vol) => {
        const nameIn = h("input", { type: "text", value: name, "aria-label": "Component", placeholder: "Component" });
        const volIn = h("input", { type: "text", inputmode: "decimal", value: vol === "" ? "" : String(vol), "aria-label": "µL per reaction", placeholder: "µL" });
        const del = h("button", { type: "button", class: "btn-icon", title: "Remove", "aria-label": "Remove component" }, "×");
        const row = h("div", { class: "component-row" }, nameIn, h("div", { class: "input-group has-unit" }, volIn, h("span", { class: "unit-tag" }, "µL")), del);
        const edited = () => { activePreset = null; upd(); };
        nameIn.addEventListener("input", edited); volIn.addEventListener("input", edited);
        del.addEventListener("click", () => { row.remove(); activePreset = null; run(); });
        list.appendChild(row);
      };
      DEFAULTS.forEach(([a, b]) => addRow(a, b));
      const addBtn = h("button", { type: "button", class: "btn-light" }, "+ Add component");
      addBtn.addEventListener("click", () => { addRow("", ""); list.lastChild.querySelector("input").focus(); });
      // A primer pair from the primer designer fills Ta and the amplicon size; the pill says so.
      const piped = XK.consumePipe("pcr-mix", root);
      const fill = piped && XK.pipeData.pcrFill(piped.payload);
      if (fill) {
        if (fill.ta !== null) ta.set(String(fill.ta));
        if (fill.bp !== null) amp.set(String(fill.bp));
        if (fill.rxnVolume !== null) rxn.set(String(fill.rxnVolume));
      }
      const tconc = numberField({ label: "Template concentration (ng/µL, optional)", value: "", placeholder: "optional: shows ng per reaction", onChange: upd });
      const pstock = numberField({ label: "Primer stock", value: "10", units: { "µM": 1 }, hint: "Used to show the final primer concentration", onChange: upd });
      // Pills drive the numeric fields underneath, which stay editable for any other value.
      const extraPills = valuePills(extra, OVERAGE, "Overage", (v) => v + "%", upd);
      const volPills = valuePills(rxn, VOLS, "Reaction volume", (v) => v + " µL", (v) => {
        if (activePreset && v !== "custom") { list.textContent = ""; D0().presetRows(activePreset, rxn.value()).forEach(([a, b]) => addRow(a, b)); }
        run();
      });
      const presetPills = pills("Polymerase preset", Object.keys(D0().PRESETS).map((k) => ({ value: k, label: D0().PRESETS[k].label })), (k) => {
        list.textContent = "";
        D0().presetRows(k, rxn.value()).forEach(([a, b]) => addRow(a, b));
        activePreset = k; run();
      }, "wb-preset");
      function D0() { return XK.cloningDiagrams; }
      const cyc = h("details", { class: "wb-fold" }, h("summary", null, "Cycling details (optional, sent to the thermocycler builder)"), h("div", { class: "row-2" }, ta.el, amp.el));
      const wb = workbench(root, {
        inputs: [n.el,
          h("div", { class: "wb-row" }, [h("span", { class: "wb-rowlabel" }, "Overage"), extraPills.el]), extra.el,
          h("div", { class: "wb-row" }, [h("span", { class: "wb-rowlabel" }, "Reaction volume"), volPills.el]), rxn.el,
          h("div", { class: "row-2" }, tpl.el, tconc.el),
          h("div", { class: "wb-row" }, [h("span", { class: "wb-rowlabel" }, "Polymerase preset"), presetPills.el]),
          h("div", { class: "field" }, h("span", { class: "field-label" }, "Components per reaction"), list, addBtn),
          pstock.el, cyc],
        method: "<p>Each total = volume per reaction × reactions × (1 + extra %). Water brings every reaction up to the reaction volume " +
          "minus the template. Pipette the mix into each tube (reaction volume − template), then add template.</p>" +
          "<p>The presets are generic starting recipes per 25 µL scaled to your reaction volume (primers at about 0.4–0.5 µM each, 0.2 mM each dNTP where listed). " +
          "Use the concentrations your polymerase supplier recommends; edit any row to match. The final primer concentration shown is volume × stock ÷ reaction volume.</p>" +
          "<p class=\"hint\">Scope: volume arithmetic only; it does not check that the components are compatible or that the recipe suits your template. " +
          "Temperatures and times in the drawing are typical values, and the drawing is a schematic, not to scale.</p>",
      });
      const result = wb.result;
      function run() {
        presetPills.set(activePreset || "");
        extraPills.sync(); volPills.sync();
        compute(result, () => {
          const components = Array.from(list.children).map((row) => {
            const [nameIn, volIn] = row.querySelectorAll("input");
            return { name: nameIn.value.trim() || "Component", perRxn: U.num(volIn.value) };
          });
          if (isNaN(n.value()) || isNaN(rxn.value())) { draw(null); return { empty: "Enter the number of reactions and the reaction volume." }; }
          const bad = components.filter((c) => isNaN(c.perRxn) || c.perRxn < 0);
          if (bad.length) { draw(null); return { error: "Every component needs a volume of zero or more: check " + bad.map((c) => c.name).join(", ") + "." }; }
          let r;
          try { r = B.masterMix({ components, reactions: n.value(), extraPct: extra.value(), rxnVolume: rxn.value(), templateVolume: tpl.value() }); }
          catch (e) {
            draw(null);
            // Components exceed the reaction volume (negative water): offer the one-click scale-up.
            const used = components.reduce((t, c) => t + (c.perRxn > 0 ? c.perRxn : 0), 0) + (tpl.value() > 0 ? tpl.value() : 0);
            if (/more than the reaction volume/.test(e.message) && rxn.value() < 50 && used <= 50) {
              return { error: e.message + " The water volume would be negative.", fixLabel: "Scale Reaction to 50 \u00b5L", onFix: () => { rxn.set("50"); upd(); } };
            }
            throw e;
          }
          const ordered = D0().pipettingOrder(r.rows);
          // A volume under 1 uL: ten times the reaction (and so every component) lifts it into pipettable range.
          const scaleFix = rxn.value() * 10 <= 500 ? { label: "Scale Up Volume 10X", run: () => {
            list.querySelectorAll(".component-row").forEach((row) => { const v = row.querySelectorAll("input")[1]; const x = U.num(v.value); if (x > 0) v.value = String(+(x * 10).toPrecision(6)); });
            rxn.set(String(+(rxn.value() * 10).toPrecision(6))); if (tpl.value() > 0) tpl.set(String(+(tpl.value() * 10).toPrecision(6))); upd(); } } : null;
          draw({ rows: ordered.map((x) => ({ name: x.name, perRxn: x.perRxn })), template: r.templateVolume, rxn: rxn.value(), ta: ta.value(), bp: amp.value() });
          // Final primer concentration (volume x stock / reaction volume) and template mass, shown when they can be known.
          const ps = pstock.value(), extras = [];
          const primers = r.rows.filter((x) => /primer/i.test(x.name) && x.perRxn > 0);
          if (ps > 0 && primers.length) extras.push(["Final primer concentration", primers.map((x) => U.fmt(x.perRxn * ps / rxn.value()) + " µM").join(" / ")]);
          if (r.templateVolume > 0 && tconc.value() > 0) extras.push(["Template per reaction", U.fmt(r.templateVolume * tconc.value()) + " ng"]);
          const order = ordered.filter((x) => x.perRxn > 0).map((x) => x.name.replace(/\s*\(.*$/, ""));
          return {
            rows: extras,
            recipe: { reactionUl: rxn.value() },
            primary: { label: "Mix per tube", value: U.fmt(r.mixPerRxn) + " µL" + (r.templateVolume ? " + " + U.fmt(r.templateVolume) + " µL template" : "") },
            table: { head: ["Component", "Per reaction", "Master mix"],
              rows: ordered.map((x) => [x.name, U.fmt(x.perRxn) + " µL", U.fmt(x.total) + " µL"])
                .concat([["Total", U.fmt(r.mixPerRxn) + " µL", U.fmt(r.mixTotal) + " µL"]]) },
            note: h("span", null, XK.pipeSendRow([{ target: "thermocycler-builder", label: "Thermocycler Builder",
              build: () => XK.pipeData.fromPcrConditions({ ta: ta.value(), bp: amp.value(), rxnVolume: rxn.value() }) }]), " ",
              "Pipetting order: " + order.join(" \u2192 ") + (r.templateVolume > 0 ? "; then aliquot " + U.fmt(r.mixPerRxn) + " \u00b5L per tube and add " + U.fmt(r.templateVolume) + " \u00b5L template to each. " : ". "),
              "Master mix volumes are for " + U.fmt(r.reactionsWithExtra) + " reactions (" + n.value() + " + " + (extra.value() || 0) + "% extra). ",
              n.value() <= 96 ? XK.pipeSendRow([{ target: "liquid-handler", label: "Liquid handler simulator", build: () => XK.pipeData.fromMasterMix({
                components: r.rows, reactions: n.value(), extraPct: extra.value(), rxnVolume: rxn.value() }) }]) : null),
            // Per reaction, not per master mix: the master mix volume is usually fine while the
            // component that makes it up is not pipettable on its own.
            equation: "mix per tube = sum of component volumes; master mix = mix per tube x (N + overage)", basis: "Volume bookkeeping (a definition, so there is no paper to cite). The recipe itself comes from your polymerase datasheet.",
            formula: "Mix per tube = " + components.filter((c) => c.perRxn > 0).map((c) => U.fmt(c.perRxn)).join(" + ")
              + " = " + U.fmt(r.mixPerRxn) + " uL; master mix = " + U.fmt(r.mixPerRxn) + " uL x "
              + U.fmt(r.reactionsWithExtra) + " = " + U.fmt(r.mixTotal) + " uL",
            methods: () => XK.methodsCite.build(() => [
              "PCR master mix for " + n.value() + " reactions of " + U.fmt(rxn.value()) + " \u00b5L each was prepared with " + (extra.value() || 0) + "% overage (" + U.fmt(r.reactionsWithExtra)
                + " reaction equivalents). Per reaction: " + r.rows.filter((x) => x.perRxn > 0).map((x) => U.fmt(x.perRxn) + " \u00b5L " + x.name.replace(/\s*\(.*$/, "")).join(", ")
                + (r.templateVolume > 0 ? "; " + U.fmt(r.templateVolume) + " \u00b5L template was added to each tube" : "") + ". The polymerase, primers and cycling conditions were [polymerase, primer sequences, thermocycler program].",
            ]),
            alerts: [
              ...r.rows.map((x) => XK.benchAlerts.pipette(x.perRxn, x.name, { fix: scaleFix })),
              XK.benchAlerts.pipette(r.templateVolume, "The template", { fix: scaleFix }),
              // N >= 4 with no overage: the last tubes come up short by the dead volume of the pipette tip.
              n.value() >= 4 && !(extra.value() > 0) ? { level: "warn", text: "No extra volume is added for " + n.value() + " reactions, so the last tube is likely to come up short.",
                fixLabel: "Apply N + 1 Overage", onFix: () => { extra.set(String(Math.ceil(100 / n.value()))); extraPills.sync(); upd(); } } : null,
            ].filter(Boolean),
          };
        });
      }
      function draw(o) { wb.diagram.innerHTML = o ? D0().pcrFigure(o) : XK.benchDiagrams.empty("Enter the reaction volume to draw the tube."); }
      run();
    },
  });
})(window.XK);
