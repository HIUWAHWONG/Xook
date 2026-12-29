/* Complete cell culture medium: how much base medium to remove from a bottle before supplements go in. */
(function (XK) {
  "use strict";
  XK.registerTool({
    id: "complete-media",
    title: "Complete media calculator",
    symbol: "Cm",
    category: "Solutions & Cell Culture",
    summary: "Add FBS, Pen-Strep, L-glutamine and HEPES to DMEM or RPMI, and see the exact volume to remove from the bottle first.",
    keywords: "complete cell culture medium dmem rpmi 10% fbs 1% pen strep penicillin streptomycin l-glutamine hepes supplement remove volume 500 ml bottle growth medium recipe",
    needs: ["solcalc"],
    render(root) {
      const S = XK.solcalc;
      S.mount(root, {
        fields: [
          { key: "base", kind: "select", label: "Base medium", value: "DMEM", options: S.BASE_MEDIA.map((m) => ({ value: m, label: m })) },
          { key: "mode", kind: "select", label: "Mode", value: "bottle", options: [{ value: "bottle", label: "Supplement a bottle" }, { value: "prepare", label: "Prepare a set volume" }] },
          { key: "bottle", kind: "number", label: "Bottle volume", value: "500", units: { mL: 1 }, show: (v) => v.mode === "bottle" },
          { key: "prepVol", kind: "number", label: "Volume to prepare", value: "100", units: { mL: 1 }, show: (v) => v.mode === "prepare" },
          { key: "fbs", kind: "number", label: "FBS", value: "10", units: { "%": 1 } },
          { key: "ps", kind: "number", label: "Penicillin-Streptomycin", value: "1", units: { "%": 1 }, hint: "from a 100X stock" },
          { key: "glut", kind: "check", label: "Add L-glutamine", value: false },
          { key: "glutFinal", kind: "number", label: "L-glutamine final", value: "2", units: { mM: 1 }, show: (v) => v.glut, hint: "from a 200 mM stock" },
          { key: "hepes", kind: "check", label: "Add HEPES", value: false },
          { key: "hepesFinal", kind: "number", label: "HEPES final", value: "10", units: { mM: 1 }, show: (v) => v.hepes, hint: "from a 1 M stock" },
          { key: "neaa", kind: "check", label: "Add non-essential amino acids", value: false },
          { key: "overage", kind: "overage", label: "+10% Pipetting Overage", value: false, show: (v) => v.mode === "prepare" },
        ],
        compute: (v) => S.completeMedia(Object.assign({ glutStock: 200 }, v)),
        method: "<p>Each supplement is its final fraction of the total volume: 10% FBS is 50 mL in 500 mL, a 100X Pen-Strep stock goes in at 1%, and a stock at C<sub>s</sub> reaching a final C<sub>f</sub> goes in at C<sub>f</sub>/C<sub>s</sub> of the volume (2 mM from 200 mM is 1%).</p><p>In bottle mode the supplements together replace an equal volume of base medium, so the bottle stays at its label volume and every percentage stays exact: volume to remove = bottle &times; sum of supplement fractions. The figures are the usual recipe; follow your own protocol where it differs.</p>",
      });
    },
  });
})(window.XK);
