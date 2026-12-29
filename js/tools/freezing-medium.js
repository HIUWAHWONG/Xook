/* Cell freezing medium: FBS, DMSO and medium for a number of cryovials, with overage. */
(function (XK) {
  "use strict";
  XK.registerTool({
    id: "freezing-medium",
    title: "Freezing medium calculator",
    symbol: "Fm",
    category: "Solutions & Cell Culture",
    summary: "Volumes of FBS, DMSO and medium to freeze a set number of cryovials, with the extra volume built in.",
    keywords: "cell freezing medium cryopreservation 90% fbs 10% dmso cryovial cryo freeze down serum-free recipe overage",
    needs: ["solcalc"],
    render(root) {
      const S = XK.solcalc;
      S.mount(root, {
        fields: [
          { key: "preset", kind: "select", label: "Recipe", value: "fbs90", options: Object.keys(S.FREEZE_PRESETS).map((k) => ({ value: k, label: S.FREEZE_PRESETS[k].label })) },
          { key: "fbs", kind: "number", label: "FBS", value: "20", units: { "%": 1 }, show: (v) => v.preset === "custom" },
          { key: "dmso", kind: "number", label: "DMSO", value: "10", units: { "%": 1 }, show: (v) => v.preset === "custom" },
          { key: "vials", kind: "number", label: "Number of cryovials", value: "10" },
          { key: "perVial", kind: "number", label: "Volume per vial", value: "1", units: { mL: 1 } },
          { key: "overage", kind: "overage", label: "+10% Pipetting Overage", value: true },
        ],
        compute: (v) => S.freezing(v),
        method: "<p>Total volume = vials &times; volume per vial &times; overage factor (1.1 with the switch on). Each component is its percentage of the total; the medium is the balance.</p><p>Typical freezing media hold 5&ndash;10% DMSO. Counting cells and the cell density per vial are separate questions: use the cell count tool for that.</p>",
      });
    },
  });
})(window.XK);
