/* Antibiotic stock and working dilution: powder to weigh and stock to add, with usual presets. */
(function (XK) {
  "use strict";
  XK.registerTool({
    id: "antibiotic-working",
    title: "Antibiotic working dilution",
    symbol: "Aw",
    category: "Solutions & Cell Culture",
    summary: "Powder mass for a stock and the 1000X dilution into media, with presets for ampicillin, kanamycin, puromycin and others.",
    keywords: "antibiotic stock working dilution 1000x ampicillin 100 mg/ml kanamycin 50 mg/ml chloramphenicol 34 mg/ml puromycin hygromycin g418 powder mass potency selection",
    needs: ["solcalc"],
    render(root) {
      const S = XK.solcalc, A = S.ANTIBIOTICS;
      S.mount(root, {
        fields: [
          { key: "drug", kind: "select", label: "Antibiotic", value: "amp", options: Object.keys(A).map((k) => ({ value: k, label: A[k].name })) },
          { key: "stock", kind: "number", label: "Stock concentration", value: String(A.amp.stock), units: { "mg/mL": 1 } },
          { key: "work", kind: "number", label: "Working concentration", value: String(A.amp.work), units: { "\u00b5g/mL": 1 } },
          { key: "stockVol", kind: "number", label: "Stock volume to make", value: "10", units: { mL: 1 } },
          { key: "mediumVol", kind: "number", label: "Medium volume", value: "500", units: { mL: 1 } },
          { key: "potency", kind: "number", label: "Powder potency", value: "100", units: { "%": 1 }, hint: "from the lot sheet" },
          { key: "overage", kind: "overage", label: "+10% Pipetting Overage", value: false },
        ],
        onChange: (key, v, api) => { if (key === "drug") { api.set("stock", A[v.drug].stock); api.set("work", A[v.drug].work); } },
        compute: (v) => S.antibiotic(v),
        method: "<p>Powder (mg) = stock (mg/mL) &times; stock volume (mL) &divide; potency. Stock to add (&micro;L) = working (&micro;g/mL) &times; medium volume (mL) &divide; stock (mg/mL). A 100 mg/mL stock diluted to 100 &micro;g/mL is the usual 1000X.</p><p>Working concentrations are common starting points; for selection of mammalian cells run a kill curve on the parental line.</p>",
      });
    },
  });
})(window.XK);
