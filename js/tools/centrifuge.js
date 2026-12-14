/* Centrifuge: rpm <-> relative centrifugal force (× g). */
(function (LK) {
  "use strict";
  const { h, numberField, layout, compute } = LK.ui;
  const U = LK.units, B = LK.bench;

  LK.registerTool({
    id: "centrifuge", title: "Centrifuge speed", symbol: "Rg", category: "Cell culture & bench",
    summary: "Convert rpm to × g (RCF) and back for your rotor.",
    keywords: "rpm rcf g force xg spin rotor radius centrifugation",
    render(root) {
      let last = "rpm";
      const radius = numberField({ label: "Rotor radius", value: "8.5", units: { cm: 1, mm: 0.1 }, unit: "cm",
        hint: "Distance from the center to the bottom of the tube; on the rotor or in its manual (microcentrifuges ≈ 7–9 cm)", onChange: () => run() });
      const rpm = numberField({ label: "Speed", value: "13000", units: { rpm: 1 }, onChange: () => { last = "rpm"; run(); } });
      const rcf = numberField({ label: "Force", value: "", units: { "× g": 1 }, placeholder: "or enter × g to get rpm", onChange: () => { last = "rcf"; run(); } });
      const result = layout(root, {
        inputs: [radius.el, rpm.el, rcf.el],
        method: "<p><b>RCF (× g) = 1.118 &times; 10<sup>&minus;5</sup> &times; r (cm) &times; rpm<sup>2</sup></b>, and rpm = &radic;(RCF &divide; (1.118 &times; 10<sup>&minus;5</sup> &times; r)).</p>" +
          "<p>Protocols that give × g transfer between centrifuges; rpm only means the same thing on the same rotor.</p>",
      });
      function run() {
        compute(result, () => {
          const r = radius.base();
          if (isNaN(r)) return { empty: "Enter the rotor radius." };
          if (last === "rpm" && !isNaN(rpm.value())) {
            const g = B.rpmToRcf(rpm.value(), r);
            return { primary: { label: "Force", value: U.fmt(Math.round(g), 6) + " × g" }, rows: [["Speed", U.fmt(rpm.value(), 6) + " rpm"], ["Radius", U.fmt(r) + " cm"]] };
          }
          if (!isNaN(rcf.value())) {
            const s = B.rcfToRpm(rcf.value(), r);
            return { primary: { label: "Speed", value: U.fmt(Math.round(s), 6) + " rpm" }, rows: [["Force", U.fmt(rcf.value(), 6) + " × g"], ["Radius", U.fmt(r) + " cm"]] };
          }
          return { empty: "Enter a speed in rpm or a force in × g." };
        });
      }
      run();
    },
  });
})(window.LK);
