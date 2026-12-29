/* 4% paraformaldehyde: dilution of a 16% or 32% ampoule, or preparation from powder. */
(function (XK) {
  "use strict";
  XK.registerTool({
    id: "pfa-fixative",
    title: "4% PFA fixative calculator",
    symbol: "Pf",
    category: "Solutions & Cell Culture",
    summary: "Dilute a 16% or 32% paraformaldehyde ampoule into PBS, or make 4% PFA from powder with NaOH and HCl steps.",
    keywords: "4% pfa paraformaldehyde fixative 16% 32% ampoule methanol-free dilution powder naoh hcl ph 7.4 immunofluorescence fixation",
    needs: ["solcalc"],
    render(root) {
      const S = XK.solcalc;
      S.mount(root, {
        fields: [
          { key: "mode", kind: "select", label: "Starting from", value: "ampoule", options: [{ value: "ampoule", label: "16% or 32% ampoule" }, { value: "powder", label: "PFA powder" }] },
          { key: "stock", kind: "select", label: "Ampoule strength", value: "16", options: [{ value: "16", label: "16%" }, { value: "32", label: "32%" }], show: (v) => v.mode === "ampoule" },
          { key: "target", kind: "number", label: "Target PFA", value: "4", units: { "%": 1 } },
          { key: "vol", kind: "number", label: "Final volume", value: "50", units: { mL: 1 } },
          { key: "overage", kind: "overage", label: "+10% Pipetting Overage", value: false },
        ],
        compute: (v) => S.pfa(Object.assign({}, v, { stock: parseFloat(v.stock) })),
        method: "<p>From an ampoule: V<sub>stock</sub> = C<sub>final</sub> &times; V<sub>final</sub> / C<sub>stock</sub>, with 1X PBS making up the rest. From powder: mass = percentage &times; volume / 100 (4% is 4 g per 100 mL), dissolved at about 60 &deg;C with a little NaOH and brought to pH 7.2&ndash;7.4.</p>",
      });
    },
  });
})(window.XK);
