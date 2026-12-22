/* PCR master mix: scale per-reaction volumes to n reactions plus extra. */
(function (XK) {
  "use strict";
  const { h, numberField, layout, compute } = XK.ui;
  const U = XK.units, B = XK.bench;

  const DEFAULTS = [["2X PCR master mix", 12.5], ["Forward primer (10 µM)", 1], ["Reverse primer (10 µM)", 1]];

  XK.registerTool({
    id: "pcr-mix", title: "PCR master mix", symbol: "Mm", category: "Cloning & PCR",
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
      const list = h("div", { class: "components" });
      const addRow = (name, vol) => {
        const nameIn = h("input", { type: "text", value: name, "aria-label": "Component", placeholder: "Component" });
        const volIn = h("input", { type: "text", inputmode: "decimal", value: vol === "" ? "" : String(vol), "aria-label": "µL per reaction", placeholder: "µL" });
        const del = h("button", { type: "button", class: "btn-icon", title: "Remove", "aria-label": "Remove component" }, "×");
        const row = h("div", { class: "component-row" }, nameIn, h("div", { class: "input-group has-unit" }, volIn, h("span", { class: "unit-tag" }, "µL")), del);
        nameIn.addEventListener("input", upd); volIn.addEventListener("input", upd);
        del.addEventListener("click", () => { row.remove(); run(); });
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
      const result = layout(root, {
        inputs: [h("div", { class: "row-2" }, n.el, extra.el), h("div", { class: "row-2" }, rxn.el, tpl.el), h("div", { class: "row-2" }, ta.el, amp.el),
          h("div", { class: "field" }, h("span", { class: "field-label" }, "Components per reaction"), list, addBtn)],
        method: "<p>Each total = volume per reaction × reactions × (1 + extra %). Water brings every reaction up to the reaction volume " +
          "minus the template. Pipette the mix into each tube (reaction volume − template), then add template.</p>",
      });
      function run() {
        compute(result, () => {
          const components = Array.from(list.children).map((row) => {
            const [nameIn, volIn] = row.querySelectorAll("input");
            return { name: nameIn.value.trim() || "Component", perRxn: U.num(volIn.value) };
          });
          if (isNaN(n.value()) || isNaN(rxn.value())) return { empty: "Enter the number of reactions and the reaction volume." };
          const bad = components.filter((c) => isNaN(c.perRxn) || c.perRxn < 0);
          if (bad.length) return { error: "Every component needs a volume of zero or more: check " + bad.map((c) => c.name).join(", ") + "." };
          const r = B.masterMix({ components, reactions: n.value(), extraPct: extra.value(), rxnVolume: rxn.value(), templateVolume: tpl.value() });
          return {
            primary: { label: "Mix per tube", value: U.fmt(r.mixPerRxn) + " µL" + (r.templateVolume ? " + " + U.fmt(r.templateVolume) + " µL template" : "") },
            table: { head: ["Component", "Per reaction", "Master mix"],
              rows: r.rows.map((x) => [x.name, U.fmt(x.perRxn) + " µL", U.fmt(x.total) + " µL"])
                .concat([["Total", U.fmt(r.mixPerRxn) + " µL", U.fmt(r.mixTotal) + " µL"]]) },
            note: h("span", null, XK.pipeSendRow([{ target: "thermocycler-builder", label: "Thermocycler Builder",
              build: () => XK.pipeData.fromPcrConditions({ ta: ta.value(), bp: amp.value(), rxnVolume: rxn.value() }) }]), " ",
              "Master mix volumes are for " + U.fmt(r.reactionsWithExtra) + " reactions (" + n.value() + " + " + (extra.value() || 0) + "% extra). ",
              n.value() <= 96 ? XK.pipeSendRow([{ target: "liquid-handler", label: "Liquid handler simulator", build: () => XK.pipeData.fromMasterMix({
                components: r.rows, reactions: n.value(), extraPct: extra.value(), rxnVolume: rxn.value() }) }]) : null),
            // Per reaction, not per master mix: the master mix volume is usually fine while the
            // component that makes it up is not pipettable on its own.
            formula: "Mix per tube = " + components.filter((c) => c.perRxn > 0).map((c) => U.fmt(c.perRxn)).join(" + ")
              + " = " + U.fmt(r.mixPerRxn) + " uL; master mix = " + U.fmt(r.mixPerRxn) + " uL x "
              + U.fmt(r.reactionsWithExtra) + " = " + U.fmt(r.mixTotal) + " uL",
            alerts: [
              ...r.rows.map((x) => XK.benchAlerts.pipette(x.perRxn, x.name)),
              XK.benchAlerts.pipette(r.templateVolume, "The template"),
            ].filter(Boolean),
          };
        });
      }
      run();
    },
  });
})(window.XK);
