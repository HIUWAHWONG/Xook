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
      /**
       * Speeds past what the hardware will do.
       *
       * A microfuge tops out near 21,000 x g and a swinging-bucket plate rotor far lower, so these
       * are about the rotor rather than the sample - at these numbers the tube or the bucket fails
       * first.
       */
      function speedAlerts(g, rpm, radius) {
        const out = [];
        if (g > 21000) out.push({ level: "err", text: U.fmt(Math.round(g), 6) + " x g is past what a fixed-angle "
          + "microfuge rotor is rated for (about 21,000 x g). Check the rotor's own limit before running this." });
        if (rpm > 20000) out.push({ level: "err", text: U.fmt(Math.round(rpm), 6) + " rpm is past the rating of most "
          + "benchtop rotors; a swinging-bucket plate rotor is usually limited to about 4,000 rpm." });
        if (radius > 20 && rpm > 4000) out.push("A radius this large is a swinging-bucket or plate rotor, which is "
          + "rated far below " + U.fmt(Math.round(rpm), 6) + " rpm. Check the rotor, not just the force.");
        return out;
      }

      function run() {
        compute(result, () => {
          const r = radius.base();
          if (isNaN(r)) return { empty: "Enter the rotor radius." };
          // A radius is measured from the spindle to the bottom of the tube, in centimetres. Values
          // outside this range are a unit mistake, and the force scales with the radius directly.
          if (r <= 0) return { error: "The rotor radius has to be greater than zero." };
          if (r > 40) return { error: "A radius of " + U.fmt(r) + " cm is larger than any benchtop rotor. "
            + "Measure from the spindle to the bottom of the tube, in centimetres - millimetres here give a tenfold error." };
          if (last === "rpm" && !isNaN(rpm.value())) {
            const g = B.rpmToRcf(rpm.value(), r);
            return { primary: { label: "Force", value: U.fmt(Math.round(g), 6) + " × g" },
              rows: [["Speed", U.fmt(rpm.value(), 6) + " rpm"], ["Radius", U.fmt(r) + " cm"]],
              formula: "RCF = 1.118e-5 x " + U.fmt(r) + " cm x (" + U.fmt(rpm.value(), 6) + " rpm)^2 = "
                + U.fmt(Math.round(g), 6) + " x g",
              alerts: speedAlerts(g, rpm.value(), r) };
          }
          if (!isNaN(rcf.value())) {
            const s = B.rcfToRpm(rcf.value(), r);
            return { primary: { label: "Speed", value: U.fmt(Math.round(s), 6) + " rpm" },
              rows: [["Force", U.fmt(rcf.value(), 6) + " × g"], ["Radius", U.fmt(r) + " cm"]],
              formula: "rpm = sqrt(" + U.fmt(rcf.value(), 6) + " x g / (1.118e-5 x " + U.fmt(r) + " cm)) = "
                + U.fmt(Math.round(s), 6) + " rpm",
              alerts: speedAlerts(rcf.value(), s, r) };
          }
          return { empty: "Enter a speed in rpm or a force in × g." };
        });
      }
      run();
    },
  });
})(window.LK);
