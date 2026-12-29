/* Primer resuspension: how much TE or water to add to a dried oligo for a target stock, and oligo concentration from A260. */
(function (XK) {
  "use strict";
  XK.registerTool({
    id: "primer-resuspension",
    title: "Primer resuspension calculator",
    symbol: "Pr",
    category: "Cloning & Sequences",
    summary: "How much TE or water to add to a dried primer for a 100 \u00b5M stock, plus oligo concentration from an A260 reading.",
    keywords: "primer resuspension calculator oligo concentration calculator nmol 100 um stock te buffer water lyophilized oligo a260 od260 working dilution 10 um",
    needs: ["solcalc"],
    render(root) {
      const S = XK.solcalc;
      S.mount(root, {
        fields: [
          { key: "mode", kind: "select", label: "Task", value: "resuspend", options: [{ value: "resuspend", label: "Resuspend a dried oligo" }, { value: "a260", label: "Concentration from A260" }] },
          { key: "amount", kind: "number", label: "Amount on the tube", value: "25", show: (v) => v.mode === "resuspend" },
          { key: "unit", kind: "select", label: "Amount unit", value: "nmol", options: [{ value: "nmol", label: "nmol" }, { value: "ug", label: "\u00b5g" }, { value: "od", label: "OD260 units" }], show: (v) => v.mode === "resuspend" },
          { key: "stock", kind: "number", label: "Stock concentration", value: "100", units: { "\u00b5M": 1 }, show: (v) => v.mode === "resuspend" },
          { key: "diluent", kind: "select", label: "Diluent", value: "te", options: [{ value: "te", label: "TE buffer, pH 8.0" }, { value: "water", label: "Nuclease-free water" }], show: (v) => v.mode === "resuspend" },
          { key: "work", kind: "number", label: "Working concentration", value: "10", units: { "\u00b5M": 1 }, hint: "optional", show: (v) => v.mode === "resuspend" },
          { key: "workVol", kind: "number", label: "Working volume", value: "100", units: { "\u00b5L": 1 }, hint: "optional", show: (v) => v.mode === "resuspend" },
          { key: "a260", kind: "number", label: "A260 reading", value: "0.25", show: (v) => v.mode === "a260" },
          { key: "dil", kind: "number", label: "Dilution factor", value: "100", hint: "1 if the sample was read neat", show: (v) => v.mode === "a260" },
          { key: "length", kind: "number", label: "Oligo length", value: "20", units: { nt: 1 }, hint: "used for MW unless you enter it" },
          { key: "mw", kind: "number", label: "Molecular weight", value: "", units: { "g/mol": 1 }, hint: "optional; from the synthesis sheet" },
        ],
        compute: (v) => S.primerResuspension(v),
        method: "<p><b>Resuspension:</b> volume (&micro;L) = amount (nmol) &divide; concentration (&micro;M) &times; 1000, so 25&nbsp;nmol made up to 100&nbsp;&micro;M takes 250&nbsp;&micro;L. If you know the mass or OD260 units instead, they are converted to nmol with the molecular weight, taken as about 309 g/mol per nucleotide unless you enter it, and 33&nbsp;&micro;g per OD260 unit.</p><p><b>A260:</b> &micro;g/mL = A260 &times; dilution &times; 33, then &micro;M = &micro;g/mL &times; 1000 &divide; MW.</p><p class=\"note\">Scope: the 33 &micro;g per A260 unit and 309 g/mol per nucleotide are single-stranded DNA averages. For accuracy, use the extinction coefficient and molecular weight on your synthesis sheet; this is not suited to modified or labelled oligos without them.</p>",
      });
    },
  });
})(window.XK);
