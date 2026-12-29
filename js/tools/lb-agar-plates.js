/* LB broth and agar plates: weights, total volume and antibiotic for a number of dishes. */
(function (XK) {
  "use strict";
  XK.registerTool({
    id: "lb-agar-plates",
    title: "LB agar plates calculator",
    symbol: "Lb",
    category: "Solutions & Cell Culture",
    summary: "Tryptone, yeast extract, NaCl and agar for a number of 10 cm or 6 cm plates, plus the antibiotic to add after cooling.",
    keywords: "lb agar plates pouring calculator lb broth tryptone yeast extract nacl agar 15 g/l petri dish 10 cm 6 cm ampicillin kanamycin 100 mg/ml antibiotic plate",
    needs: ["solcalc"],
    render(root) {
      const S = XK.solcalc, AB = S.LB_ANTIBIOTICS;
      S.mount(root, {
        fields: [
          { key: "mode", kind: "select", label: "Make", value: "plates", options: [{ value: "plates", label: "Agar plates" }, { value: "broth", label: "Liquid LB broth" }] },
          { key: "size", kind: "select", label: "Dish size", value: "10", options: [{ value: "10", label: "10 cm dish" }, { value: "6", label: "6 cm dish" }], show: (v) => v.mode === "plates" },
          { key: "plates", kind: "number", label: "Number of plates", value: "20", show: (v) => v.mode === "plates" },
          { key: "mlPerPlate", kind: "number", label: "Volume per plate", value: "25", units: { mL: 1 }, show: (v) => v.mode === "plates" },
          { key: "broth", kind: "number", label: "Broth volume", value: "500", units: { mL: 1 }, show: (v) => v.mode === "broth" },
          { key: "lbType", kind: "select", label: "LB type", value: "lennox", options: Object.keys(S.LB_TYPES).map((k) => ({ value: k, label: S.LB_TYPES[k].label })) },
          { key: "agarPct", kind: "number", label: "Agar", value: "1.5", units: { "%": 1 }, show: (v) => v.mode === "plates" },
          { key: "abx", kind: "select", label: "Antibiotic", value: "amp", options: Object.keys(AB).map((k) => ({ value: k, label: AB[k].label })) },
          { key: "abxStock", kind: "number", label: "Antibiotic stock", value: "100", units: { "mg/mL": 1 } },
          { key: "work", kind: "number", label: "Antibiotic working", value: "100", units: { "\u00b5g/mL": 1 } },
          { key: "overage", kind: "overage", label: "+10% Pipetting Overage", value: true },
        ],
        onChange: (key, v, api) => {
          if (key === "size") api.set("mlPerPlate", S.PLATE_ML[v.size]);
          if (key === "abx" && v.abx !== "custom") { api.set("abxStock", AB[v.abx].stock || ""); api.set("work", AB[v.abx].work || ""); }
        },
        compute: (v) => S.lbAgar(v),
        method: "<p>Total volume = plates &times; mL per plate &times; overage. Per litre, Lennox LB holds 10 g tryptone, 5 g yeast extract and 5 g NaCl (Miller uses 10 g NaCl), and agar plates add 15 g agar (1.5%). Antibiotic (&micro;L) = working (&micro;g/mL) &times; total (mL) &divide; stock (mg/mL).</p><p>About 25 mL fills a 10 cm dish and 7 mL a 6 cm dish; edit the volume if you pour thicker.</p>",
      });
    },
  });
})(window.XK);
