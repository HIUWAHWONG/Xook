/* RIPA working lysis buffer: base buffer plus fresh inhibitors for a number of samples. */
(function (XK) {
  "use strict";
  XK.registerTool({
    id: "ripa-lysis",
    title: "RIPA lysis buffer calculator",
    symbol: "Ri",
    category: "Solutions & Cell Culture",
    summary: "Base RIPA plus PMSF, protease and phosphatase inhibitor cocktails for a number of samples, in microlitres.",
    keywords: "ripa lysis buffer working solution pmsf protease inhibitor cocktail phosphatase inhibitor 100x sample count volume per sample western blot lysate",
    needs: ["solcalc"],
    render(root) {
      const S = XK.solcalc;
      S.mount(root, {
        fields: [
          { key: "samples", kind: "number", label: "Number of samples", value: "6" },
          { key: "perSample", kind: "number", label: "Lysis volume per sample", value: "150", units: { "\u00b5L": 1 } },
          { key: "pmsf", kind: "check", label: "PMSF (100 mM stock)", value: true },
          { key: "protease", kind: "check", label: "Protease inhibitor cocktail", value: true },
          { key: "phosphatase", kind: "check", label: "Phosphatase inhibitor cocktail", value: true },
          { key: "cocktailX", kind: "select", label: "Cocktail stock strength", value: "100", options: S.COCKTAIL_X.map((x) => ({ value: String(x), label: x + "X" })) },
          { key: "overage", kind: "overage", label: "+10% Pipetting Overage", value: true },
        ],
        compute: (v) => S.ripa(Object.assign({}, v, { cocktailX: parseFloat(v.cocktailX) })),
        method: "<p>Total = samples &times; volume per sample &times; overage. An additive at strength nX is total / n; PMSF at 100 mM in alcohol gives 1 mM at 1/100. The base buffer is whatever is left of the total.</p><p>Final concentrations follow the usual 1X use of the cocktails; check your product's insert if it uses a different strength.</p>",
      });
    },
  });
})(window.XK);
