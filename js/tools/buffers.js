/* Common wet-lab buffer recipe scaler. */
(function (XK) {
  "use strict";
  const { h, numberField, layout, compute } = XK.ui;
  const U = XK.units;

  const RECIPES = {
    pbs1x: {
      name: "1X PBS (pH 7.4)",
      items: [
        ["NaCl (MW 58.44)", 8.0, "g"],
        ["KCl (MW 74.55)", 0.2, "g"],
        ["Na2HPO4 (MW 141.96)", 1.44, "g"],
        ["KH2PO4 (MW 136.09)", 0.24, "g"],
      ],
      note: "Dissolve in ~80% final volume of ddH2O, adjust pH to 7.4 with HCl, then bring to final volume.",
    },
    pbs10x: {
      name: "10X PBS Stock (pH 7.4)",
      items: [
        ["NaCl (MW 58.44)", 80.0, "g"],
        ["KCl (MW 74.55)", 2.0, "g"],
        ["Na2HPO4 (MW 141.96)", 14.4, "g"],
        ["KH2PO4 (MW 136.09)", 2.4, "g"],
      ],
      note: "Dissolve in ~800 mL ddH2O per liter, adjust pH to 7.4 (dilutes to ~7.4 at 1X), and top up with ddH2O.",
    },
    tae50x: {
      name: "50X TAE Electrophoresis Stock",
      items: [
        ["Tris base (MW 121.14)", 242.0, "g"],
        ["Glacial acetic acid", 57.1, "mL"],
        ["0.5 M EDTA (pH 8.0)", 100.0, "mL"],
      ],
      note: "Dissolve Tris in ~600 mL ddH2O per liter first, add acetic acid and EDTA, then adjust to final volume.",
    },
    tae1x: {
      name: "1X TAE Running Buffer",
      items: [
        ["Tris base (MW 121.14)", 4.84, "g"],
        ["Glacial acetic acid", 1.142, "mL"],
        ["0.5 M EDTA (pH 8.0)", 2.0, "mL"],
      ],
      note: "Final concentrations: 40 mM Tris, 20 mM acetic acid, 1 mM EDTA.",
    },
    tris1m: {
      name: "1 M Tris-HCl (pH 8.0)",
      items: [
        ["Tris base (MW 121.14)", 121.14, "g"],
        ["Concentrated HCl (~12 N)", 42.0, "mL"],
      ],
      note: "Dissolve Tris in ~800 mL ddH2O per liter, cool to room temperature before fine-tuning pH to 8.0 with HCl.",
    },
    ripa: {
      name: "RIPA Lysis Buffer (Base)",
      items: [
        ["1 M Tris-HCl (pH 7.4)", 50.0, "mL"],
        ["5 M NaCl", 30.0, "mL"],
        ["NP-40 (or IGEPAL CA-630)", 10.0, "mL"],
        ["Sodium deoxycholate", 5.0, "g"],
        ["10% SDS stock", 10.0, "mL"],
      ],
      note: "Store base buffer at 4 °C. Add protease and phosphatase inhibitor cocktails fresh right before cell lysis.",
    },
  };

  XK.registerTool({
    id: "buffers",
    title: "Buffer recipes",
    symbol: "Bf",
    category: "Solutions & Cell Culture",
    summary: "Scale standard lab buffer recipes (1X/10X PBS, 1X/50X TAE, Tris-HCl, RIPA) to any target volume.",
    keywords: "buffer recipe pbs tae tris ripa lysis electrophoresis stock weight grams",
    render(root) {
      const upd = () => run();

      const bufSel = h(
        "select",
        { class: "xk-select", onchange: upd },
        Object.keys(RECIPES).map((k) => h("option", { value: k }, RECIPES[k].name))
      );
      const selField = h("div", { class: "xk-field" }, [
        h("label", { class: "xk-label" }, "Select buffer recipe"),
        bufSel,
      ]);

      const vol = numberField({ label: "Target final volume", value: "1", units: U.VOLUME, unit: "L", onChange: upd });

      const result = layout(root, {
        inputs: [
          h("p", { class: "lead" }, "Automatically scale reagent weights and stock volumes for routine laboratory buffers."),
          selField,
          vol.el,
        ],
        method:
          "<p>All reagent quantities scale linearly from standard 1-liter reference formulations. " +
          "Always verify final pH at working temperature after all solutes have completely dissolved.</p>",
      });

      function run() {
        compute(result, () => {
          const vLiters = vol.base();
          if (isNaN(vLiters) || vLiters <= 0) return { empty: "Enter a positive target volume." };

          const recipe = RECIPES[bufSel.value];
          const rows = recipe.items.map(([name, perLiter, unit]) => [
            name,
            U.fmt(perLiter * vLiters) + " " + unit,
          ]);

          return {
            primary: { label: recipe.name, value: U.best(vLiters, U.VOLUME).text },
            rows,
            note: recipe.note,
            formula: recipe.name + " x " + U.fmt(vLiters, 4) + " L: " + recipe.items.map(([name, perLiter, unit]) =>
              name.replace(/ \(MW [^)]*\)/, "") + " " + U.fmt(perLiter * vLiters, 4) + " " + unit).join("; "),
            alerts: [
              vLiters > 20 ? "Over 20 L: check the unit. Make large volumes of a stock (10X or 50X) and dilute, since weighing and dissolving this much at once is rarely practical." : null,
              vLiters < 0.01 ? "Under 10 mL: weighing a few milligrams of solid is error-prone. Make a larger batch, or dilute from a stock." : null,
            ].filter(Boolean),
          };
        });
      }

      run();
    },
  });
})(window.XK);
