/* Flow cytometry staining buffer: PBS with BSA or FBS, EDTA and optional azide for a batch. */
(function (XK) {
  "use strict";
  XK.registerTool({
    id: "facs-buffer",
    title: "FACS staining buffer calculator",
    symbol: "Fb",
    category: "Solutions & Cell Culture",
    summary: "Masses and volumes for PBS with BSA or FBS, EDTA and optional sodium azide, for a batch of flow cytometry buffer.",
    keywords: "facs buffer flow cytometry staining buffer pbs bsa fbs edta sodium azide batch recipe 2% fbs 2 mm edta cell sorting wash",
    needs: ["solcalc"],
    render(root) {
      const S = XK.solcalc;
      S.mount(root, {
        fields: [
          { key: "vol", kind: "number", label: "Batch volume", value: "500", units: { mL: 1 } },
          { key: "protein", kind: "select", label: "Protein", value: "fbs", options: [{ value: "fbs", label: "FBS (v/v)" }, { value: "bsa", label: "BSA (w/v)" }, { value: "none", label: "None" }] },
          { key: "proteinPct", kind: "number", label: "Protein percent", value: "2", units: { "%": 1 }, show: (v) => v.protein !== "none" },
          { key: "edta", kind: "number", label: "EDTA", value: "2", units: { mM: 1 }, hint: "from a 0.5 M pH 8.0 stock; 0 leaves it out" },
          { key: "azide", kind: "check", label: "Add sodium azide", value: false },
          { key: "azidePct", kind: "number", label: "Azide percent", value: "0.05", units: { "%": 1 }, show: (v) => v.azide },
          { key: "overage", kind: "overage", label: "+10% Pipetting Overage", value: false },
        ],
        onChange: (key, v, api) => { if (key === "protein") api.set("proteinPct", v.protein === "bsa" ? "0.5" : "2"); },
        compute: (v) => S.facs(v),
        method: "<p>Every liquid is its percentage of the batch volume; 0.5 M EDTA at a final c mM is c / 500 of the volume; a 10% azide stock at p% final is p / 10 of the volume. BSA is weighed (percent w/v = grams per 100 mL). PBS makes up the balance.</p>",
      });
    },
  });
})(window.XK);
