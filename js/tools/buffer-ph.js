/* Buffer pH by Henderson-Hasselbalch, and the part that equation leaves out.

   pH = pKa + log10([base]/[acid]) gives what to weigh. What it does not say is that the pKa moves
   with temperature, so a Tris buffer titrated to 8.0 on the bench is 8.5 in the cold room and 7.7
   in the incubator. The ratio is fixed once the solids are weighed; only the pKa moves, and the pH
   follows it one for one. That is a different experiment from the one written down, and nothing
   about the buffer looks wrong while it happens. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, layout, compute } = XK.ui;

  XK.registerTool({
    id: "buffer-ph",
    title: "Buffer pH & recipe",
    symbol: "pH",
    category: "Solutions & Cell Culture",
    summary: "Work out what to weigh for a buffer at a given pH, and what that pH becomes at the temperature you use it.",
    keywords: "buffer ph henderson hasselbalch pka tris hepes mes mops pipes phosphate acetate citrate glycine carbonate temperature coefficient cold room 4 degrees 37 incubator recipe weigh",
    render(root) {
      const S = XK.solutions;
      const st = { buffer: "tris", pH: "8.0", molar: "50", molarUnit: "0.001", volume: "1000", prepT: "22", useT: "4" };
      const upd = () => run();
      const mk = (key, label, units, hint) => {
        const f = numberField({ label, value: st[key], units: units || undefined, hint,
          onChange: () => { st[key] = f.raw(); upd(); } });
        return f;
      };

      const buffer = selectField({ label: "Buffer", value: st.buffer,
        options: S.BUFFERS.map((b) => ({ value: b.id, label: `${b.name} — pKa ${b.pKa[b.useIndex || 0]}, useful ${b.range[0]}–${b.range[1]}` })),
        onChange: () => { st.buffer = buffer.value(); upd(); } });
      const pH = mk("pH", "Target pH");
      const molar = mk("molar", "Total concentration");
      const molarUnit = selectField({ label: "", value: st.molarUnit,
        options: [{ value: "1", label: "M" }, { value: "0.001", label: "mM" }],
        onChange: () => { st.molarUnit = molarUnit.value(); upd(); } });
      const volume = mk("volume", "Volume", { "mL": 1 });
      const prepT = mk("prepT", "Titrated at", { "°C": 1 }, "where your pH meter is");
      const useT = mk("useT", "Used at", { "°C": 1 }, "cold room, bench, incubator");

      const result = layout(root, {
        inputs: [buffer.el, h("div", { class: "stack-fields" }, pH.el, volume.el),
          h("div", { class: "row-2" }, molar.el, molarUnit.el),
          h("div", { class: "row-2" }, prepT.el, useT.el)],
        method:
          "<p>Henderson-Hasselbalch: pH = pKa + log<sub>10</sub>([base] / [acid]). Rearranged, the fraction in the base form is " +
          "10<sup>(pH&minus;pK<sub>a</sub>)</sup> / (1 + 10<sup>(pH&minus;pK<sub>a</sub>)</sup>), and the two masses follow from the total concentration and the volume.</p>" +
          "<p><b>Temperature is the part the equation leaves out.</b> A buffer's pKa moves with temperature, and once the two " +
          "solids are weighed the ratio between them is fixed — so when the buffer is used somewhere colder or warmer, only " +
          "the pKa moves and the pH follows it exactly. Tris moves −0.028 per degree: titrated to 8.0 at 22 °C it is 8.5 in " +
          "a 4 °C cold room and 7.7 at 37 °C. HEPES moves half as much, and phosphate barely moves at all, which is much of " +
          "why they are used where temperature changes.</p>" +
          "<p>The capacity shown is the Van Slyke value, β = 2.303 × C × Ka&middot;[H<sup>+</sup>] / (Ka + [H<sup>+</sup>])<sup>2</sup>, in moles of strong base per " +
          "litre per pH unit. It is highest at the pKa and falls away fast: more than a pH unit from the pKa, a buffer is " +
          "mostly just a salt.</p>",
      });

      function run() {
        compute(result, () => {
          const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : NaN; };
          const b = S.BUFFERS.find((x) => x.id === st.buffer);
          let r;
          try {
            r = S.bufferRecipe({ buffer: b, pH: num(st.pH), totalMolar: num(st.molar) * parseFloat(st.molarUnit),
              volumeML: num(st.volume), prepTempC: num(st.prepT), useTempC: num(st.useT) });
          } catch (e) { return { error: e.message }; }

          const g = (x) => (x < 0.1 ? (x * 1000).toFixed(1) + " mg" : x.toFixed(3) + " g");
          const drift = r.pHAtUse - r.pH;
          const notes = [];
          if (Math.abs(drift) >= 0.1) {
            notes.push(`Titrated to pH ${r.pH} at ${r.prepTempC} °C, this buffer is pH ${r.pHAtUse.toFixed(2)} at ${r.useTempC} °C — ` +
              `${drift > 0 ? "higher" : "lower"} by ${Math.abs(drift).toFixed(2)}. The ratio you weighed out does not change; the pKa does, ` +
              `and the pH follows it. To land on ${r.pH} at ${r.useTempC} °C, titrate to ${(r.pH - drift).toFixed(2)} at ${r.prepTempC} °C — ` +
              "or titrate the buffer at the temperature it will be used.");
          }
          if (r.distanceFromPKa > 1) {
            notes.push(`pH ${r.pH} is ${r.distanceFromPKa.toFixed(2)} units from this buffer's pKa, where it has lost most of its capacity. ` +
              `${b.name} is useful from about ${b.range[0]} to ${b.range[1]}; outside that, pick a buffer whose pKa is nearer.`);
          }
          if (r.fracBase > 0.98 || r.fracBase < 0.02) {
            notes.push("At this pH one of the two forms is almost absent, so small weighing errors move the pH a long way.");
          }

          return {
            primary: { label: `${b.name} at pH ${r.pH}`, value: `${g(r.base.grams)} + ${g(r.acid.grams)}` },
            rows: [
              [r.base.name, `${g(r.base.grams)}  (${(r.base.molar * 1000).toFixed(1)} mM)`],
              [r.acid.name, `${g(r.acid.grams)}  (${(r.acid.molar * 1000).toFixed(1)} mM)`],
              ["Base : acid", `${(r.fracBase * 100).toFixed(1)} : ${((1 - r.fracBase) * 100).toFixed(1)}`],
              [`pKa at ${r.prepTempC} °C`, r.pKaPrep.toFixed(3)],
              [`pH at ${r.useTempC} °C`, r.pHAtUse.toFixed(2) + (Math.abs(drift) >= 0.01 ? `  (${drift > 0 ? "+" : ""}${drift.toFixed(2)})` : "")],
              ["Buffer capacity", r.capacity.toFixed(4) + " mol/L per pH unit"],
            ],
            note: null,
            // The drift and range warnings are the ones that decide whether the buffer works, so they
            // are alerts rather than a footnote.
            alerts: notes.map((t) => (/lost most of its capacity/.test(t) ? { level: "warn", text: t } : t)),
            equation: "pH = pKa + log10([base] / [acid])", basis: "Henderson–Hasselbalch equation (textbook relation, so no paper is linked). pKa is shifted for temperature; ionic strength is not modelled.",
            formula: "Base fraction = 10^(pH - pKa) / (1 + 10^(pH - pKa)) = 10^(" + r.pH + " - " + r.pKaPrep.toFixed(3) + ") / (1 + ...) = "
              + (r.fracBase * 100).toFixed(1) + "%; " + r.base.name + " " + g(r.base.grams) + " + " + r.acid.name + " " + g(r.acid.grams)
              + " in " + num(st.volume) + " mL at " + (num(st.molar) * parseFloat(st.molarUnit) * 1000).toFixed(1) + " mM total",
          };
        });
      }
      run();
    },
  });
})(window.XK);
