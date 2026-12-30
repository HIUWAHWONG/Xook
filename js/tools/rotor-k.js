/* Moving a spin from one rotor to another.

   "Spin 30 minutes at 100,000 × g" is a sentence about somebody else's rotor. Two rotors reaching
   the same × g do not pellet the same thing in the same time, because the particle has further to
   travel in the longer tube. The k-factor is what makes them comparable, and the correction almost
   everyone misses is that a catalogue k is quoted at the rotor's top speed: run the same rotor at
   half speed and it takes four times as long, not twice. */
(function (XK) {
  "use strict";
  const { h, numberField, layout, compute } = XK.ui;

  // Radii and top speeds from the manufacturers' tables, for the rotors that turn up most.
  const ROTORS = [
    { name: "SW 32 Ti (swinging)", rMax: 15.49, rMin: 6.27, rpmMax: 32000 },
    { name: "SW 41 Ti (swinging)", rMax: 15.33, rMin: 6.72, rpmMax: 41000 },
    { name: "SW 55 Ti (swinging)", rMax: 10.80, rMin: 6.03, rpmMax: 55000 },
    { name: "Type 45 Ti (fixed)", rMax: 10.38, rMin: 3.57, rpmMax: 45000 },
    { name: "Type 70 Ti (fixed)", rMax: 9.17, rMin: 3.91, rpmMax: 70000 },
    { name: "TLA-100.3 (fixed)", rMax: 4.87, rMin: 2.60, rpmMax: 100000 },
    { name: "TLA-110 (fixed)", rMax: 4.00, rMin: 2.60, rpmMax: 110000 },
  ];

  XK.registerTool({
    id: "rotor-k",
    title: "Rotor k-factor & spin time",
    symbol: "kF",
    category: "Solutions & Cell Culture",
    summary: "Convert a spin between rotors by k-factor, with the correction for running below top speed.",
    keywords: "k factor clearing factor rotor centrifuge ultracentrifuge equivalent spin time conversion sedimentation coefficient svedberg sw41 sw32 type 70 ti tla pelleting rcf",
    render(root) {
      const B = XK.bench;
      const st = { aMax: "15.33", aMin: "6.72", aRpmMax: "41000", aRpm: "41000", aMin_: "", minutes: "60",
        bMax: "10.38", bMin: "3.57", bRpmMax: "45000", bRpm: "45000" };
      const upd = () => run();
      const mk = (key, label, units, hint) => {
        const f = numberField({ label, value: st[key], units: units || undefined, hint,
          onChange: () => { st[key] = f.raw(); upd(); } });
        return f;
      };

      const chips = h("div", { class: "chips rotor-chips" }, ROTORS.map((r) => {
        const c = h("button", { type: "button", class: "chip" }, r.name.split(" (")[0]);
        c.addEventListener("click", () => {
          st.bMax = String(r.rMax); st.bMin = String(r.rMin); st.bRpmMax = String(r.rpmMax); st.bRpm = String(r.rpmMax);
          bMax.input.value = st.bMax; bMin.input.value = st.bMin;
          bRpmMax.input.value = st.bRpmMax; bRpm.input.value = st.bRpm;
          upd();
        });
        return c;
      }));

      const aMax = mk("aMax", "r max", { "cm": 1 }), aMin = mk("aMin", "r min", { "cm": 1 });
      const aRpmMax = mk("aRpmMax", "Rotor's top speed", { "rpm": 1 }), aRpm = mk("aRpm", "Speed used", { "rpm": 1 });
      const minutes = mk("minutes", "Time", { "min": 1 });
      const bMax = mk("bMax", "r max", { "cm": 1 }), bMin = mk("bMin", "r min", { "cm": 1 });
      const bRpmMax = mk("bRpmMax", "Rotor's top speed", { "rpm": 1 }), bRpm = mk("bRpm", "Speed to use", { "rpm": 1 });

      const result = layout(root, {
        inputs: [
          h("div", null, h("div", { class: "field-label" }, "The spin you have"),
            h("div", { class: "row-2" }, aMax.el, aMin.el),
            h("div", { class: "row-2" }, aRpmMax.el, aRpm.el), minutes.el),
          h("div", null, h("div", { class: "field-label" }, "The rotor you are moving it to"),
            chips,
            h("div", { class: "row-2" }, bMax.el, bMin.el),
            h("div", { class: "row-2" }, bRpmMax.el, bRpm.el)),
        ],
        method:
          "<p>k = 2.53 &times; 10<sup>11</sup> × ln(r<sub>max</sub> / r<sub>min</sub>) &divide; rpm<sup>2</sup>. It is the time in hours to pellet a 1 S particle " +
          "at the rotor's top speed, so a smaller k is a faster rotor. Time to pellet is k ÷ s, with s the sedimentation " +
          "coefficient in svedbergs, and the same separation in another rotor takes t<sub>2</sub> = t<sub>1</sub> &times; k<sub>2</sub> &divide; k<sub>1</sub>.</p>" +
          "<p><b>The correction people miss.</b> A published k is quoted at the rotor's maximum speed. Running that rotor " +
          "slower changes it by the square of the ratio: k&prime; = k &times; (rpm<sub>max</sub> / rpm)<sup>2</sup>. Half speed is four times the " +
          "time, not twice. Comparing two catalogue k values while running one of the rotors below its maximum gives an " +
          "answer out by exactly that square, and the numbers look reasonable the whole way.</p>" +
          "<p>Matching × g is not the same as matching k: a swinging-bucket rotor with a long tube has further to travel " +
          "than a fixed-angle one at the same force, so the same × g for the same time pellets less.</p>",
      });

      function run() {
        compute(result, () => {
          const n = (v) => { const x = parseFloat(v); return isFinite(x) ? x : NaN; };
          let r;
          try {
            r = B.equivalentSpin({
              from: { rMaxCm: n(st.aMax), rMinCm: n(st.aMin), rpmMax: n(st.aRpmMax), rpm: n(st.aRpm), minutes: n(st.minutes) },
              to: { rMaxCm: n(st.bMax), rMinCm: n(st.bMin), rpmMax: n(st.bRpmMax), rpm: n(st.bRpm) },
            });
          } catch (e) { return { error: e.message }; }

          const hm = (m) => (m >= 90 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${m.toFixed(0)} min`);
          const notes = [];
          const aSlow = n(st.aRpm) < n(st.aRpmMax), bSlow = n(st.bRpm) < n(st.bRpmMax);
          if (aSlow || bSlow) {
            notes.push("At least one rotor is running below its top speed, so its catalogue k does not apply: it has been " +
              "corrected by (top speed / running speed)^2, which is " +
              [aSlow ? `${((n(st.aRpmMax) / n(st.aRpm)) ** 2).toFixed(2)}× for the first` : null,
                bSlow ? `${((n(st.bRpmMax) / n(st.bRpm)) ** 2).toFixed(2)}× for the second` : null]
                .filter(Boolean).join(" and ") + ". Using the published k here instead would be out by that factor.");
          }
          const gRatio = r.rcfTo / r.rcfFrom;
          if (Math.abs(Math.log(gRatio / r.ratio)) > 0.15) {
            notes.push(`The force differs by ${gRatio.toFixed(2)}× but the time by ${r.ratio.toFixed(2)}×, because the two rotors ` +
              "have different path lengths. Matching × g alone would give the wrong spin here, which is the reason for using k.");
          }
          notes.push("This converts the time, not the separation: a gradient fractionation keeps its resolution only if the " +
            "path length and tube are comparable too.");

          return {
            primary: { label: "Equivalent spin", value: hm(r.minutes) },
            rows: [
              ["k of the first rotor, at its running speed", r.kFrom.toFixed(1)],
              ["k of the second rotor, at its running speed", r.kTo.toFixed(1)],
              ["Time ratio", r.ratio.toFixed(3) + "×"],
              ["Force, first rotor", Math.round(r.rcfFrom).toLocaleString() + " × g"],
              ["Force, second rotor", Math.round(r.rcfTo).toLocaleString() + " × g"],
            ],
            alerts: notes.slice(),
            formula: "k = 2.53e11 x ln(rmax/rmin) / rpm^2; equivalent time t2 = t1 x k2 / k1 = "
              + hm(r.minutes),
            note: null,
          };
        });
      }
      run();
    },
  });
})(window.XK);
