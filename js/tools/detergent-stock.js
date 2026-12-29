/* Viscous detergent stocks: SDS, Triton X-100 and Tween-20 as w/v or v/v. */
(function (XK) {
  "use strict";
  XK.registerTool({
    id: "detergent-stock",
    title: "Detergent stock calculator",
    symbol: "Ds",
    category: "Solutions & Cell Culture",
    summary: "Make 10% SDS, Triton X-100 or Tween-20 stocks as w/v or v/v, with low-foam mixing instructions.",
    keywords: "detergent stock 10% sds triton x-100 tween-20 w/v v/v viscous low foam mixing percent solution recipe",
    needs: ["solcalc"],
    render(root) {
      const S = XK.solcalc, D = S.DETERGENTS;
      S.mount(root, {
        fields: [
          { key: "det", kind: "select", label: "Detergent", value: "sds", options: Object.keys(D).map((k) => ({ value: k, label: D[k].name })) },
          { key: "pct", kind: "number", label: "Target percent", value: "10", units: { "%": 1 } },
          { key: "vol", kind: "number", label: "Final volume", value: "100", units: { mL: 1 } },
          { key: "basis", kind: "select", label: "Basis", value: "wv", options: [{ value: "wv", label: "w/v (by weight)" }, { value: "vv", label: "v/v (by volume)" }] },
        ],
        onChange: (key, v, api) => { if (key === "det") api.set("basis", v.det === "sds" ? "wv" : "vv"); },
        compute: (v) => S.detergent(v),
        method: "<p>w/v: mass (g) = percent &times; volume (mL) &divide; 100, then water to volume. v/v: detergent volume = percent &times; volume &divide; 100. A liquid detergent can be weighed instead of pipetted: mass = volume &times; density (Triton X-100 about 1.07 g/mL, Tween-20 about 1.095 g/mL).</p>",
      });
    },
  });
})(window.XK);
