/* Viable count from a spread plate: CFU/mL back-calculated through the dilution. */
(function (XK) {
  "use strict";
  const { h, numberField, textArea, layout, compute } = XK.ui;
  const U = XK.units;

  // 25-250 is the classic range; 30-300 is the one most protocols print, so that is what is used.
  const LOW = 30, HIGH = 300;

  XK.registerTool({
    id: "cfu", title: "CFU/mL", symbol: "CF", category: "Solutions & Cell Culture",
    summary: "Viable count from colony counts, the dilution plated and the volume spread.",
    keywords: "cfu colony forming units viable count spread plate dilution bacteria titre titer tntc",
    render(root) {
      const upd = () => run();

      const colonies = textArea({ label: "Colony counts", value: "148",
        placeholder: "one plate per line, or paste a column", rows: 3, onChange: upd });
      // A column copied out of a counting sheet arrives tab- or newline-separated.
      XK.pasteNumbers(colonies.input);

      const dil = h("input", { type: "text", id: "cfu-dil", value: "1e-5", spellcheck: "false" });
      dil.addEventListener("input", upd);
      const dilField = h("div", { class: "field" },
        h("label", { for: "cfu-dil" }, "Dilution plated"),
        dil,
        h("div", { class: "hint" }, "1e-5, 10^-5 or 100000 — all read as the same plate"));

      const vol = numberField({ label: "Volume plated", value: "100", units: { "µL": 1e-3, mL: 1 }, unit: "µL", onChange: upd });

      const given = XK.handoff.take("cfu");
      if (given && given.colonies) colonies.input.value = String(given.colonies.value);

      const result = layout(root, {
        inputs: [colonies.el, dilField, vol.el],
        method: "<p><b>CFU/mL = mean colonies ÷ (volume plated in mL × dilution plated)</b></p>" +
          "<p>Write the dilution the way it is on the tube. <code>1e-5</code>, <code>10^-5</code> and " +
          "<code>1:100000</code> are the same thing; a plain <code>100000</code> is read as that fold dilution.</p>" +
          "<p>Counts outside " + LOW + "–" + HIGH + " colonies are flagged. Below " + LOW + " the Poisson error on " +
          "the count itself is large; above " + HIGH + " colonies merge and compete, so the plate reads low. " +
          "Neither is corrected for — the right answer is the plate from the next dilution.</p>",
      });

      /**
       * The dilution, however it was written on the tube.
       *
       * Returns the factor as a number below 1: a 10^-5 dilution is 1e-5. A value above 1 is read as
       * a fold dilution (100000 means 10^-5), because that is how a dilution series is usually
       * labelled, and no one plates a sample more concentrated than the original.
       */
      function dilutionFactor(text) {
        const s = String(text || "").trim().replace(/\s+/g, "");
        if (!s) return NaN;
        let m = s.match(/^(\d+(?:\.\d+)?)?(?:\s*[x×*]\s*)?10\s*\^?\s*(-?\d+)$/i);
        if (m) return (m[1] ? Number(m[1]) : 1) * Math.pow(10, Number(m[2]));
        m = s.match(/^1\s*[:/]\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)$/i);
        if (m) return 1 / Number(m[1]);
        const n = Number(s);
        if (!isFinite(n) || n <= 0) return NaN;
        return n > 1 ? 1 / n : n;
      }

      /** Mean and sample standard deviation, or null when there is nothing to average. */
      function stats(xs) {
        if (!xs.length) return null;
        const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
        if (xs.length < 2) return { mean, sd: null, n: 1 };
        const v = xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (xs.length - 1);
        return { mean, sd: Math.sqrt(v), n: xs.length };
      }

      function run() {
        compute(result, () => {
          const counts = String(colonies.value()).split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean).map(Number);
          if (!counts.length || counts.some((x) => !isFinite(x) || x < 0)) return { empty: "Enter at least one colony count." };
          const f = dilutionFactor(dil.value);
          if (!isFinite(f) || f <= 0) return { error: "Write the dilution as 1e-5, 10^-5, 1:100000 or 100000." };
          const mL = vol.base();
          if (!(mL > 0)) return { error: "The volume plated has to be greater than zero." };

          const s = stats(counts);
          const perML = s.mean / (mL * f);
          const rows = [["Mean colonies", U.fmt(s.mean, 4) + (s.n > 1 ? " (n = " + s.n + ")" : "")]];
          if (s.sd !== null) rows.push(["SD of counts", U.fmt(s.sd, 3)],
            ["CV", U.fmt((s.sd / s.mean) * 100, 3) + " %"]);
          rows.push(["Dilution plated", "10^" + U.fmt(Math.log10(f), 3) + " (1 : " + U.fmt(1 / f) + ")"],
            ["Volume plated", U.fmt(mL, 4) + " mL"],
            ["CFU per plate basis", U.fmt(perML * mL, 4) + " CFU"],
            ["CFU/g or /mL of original", sci(perML)]);

          // The flag is about the plate that was counted, not about the arithmetic, which is exact
          // either way - so it is a warning, and the number is still shown.
          const outside = counts.filter((c) => c < LOW || c > HIGH);
          let note = null;
          if (outside.length) {
            const tooFew = counts.every((c) => c < LOW), tooMany = counts.every((c) => c > HIGH);
            note = tooFew ? "Fewer than " + LOW + " colonies: the count carries a large Poisson error. Plate more, or a lower dilution."
              : tooMany ? "More than " + HIGH + " colonies: colonies merge and compete at this density, so the plate reads low. Use a higher dilution."
                : outside.length + " of " + counts.length + " plates fall outside " + LOW + "–" + HIGH + " colonies; the ones inside that range are the reliable ones.";
          }
          // showResult has no warning slot, so the flag goes in the note, where it is shown next to
          // the number rather than instead of it: the arithmetic is right either way, it is the
          // plate that is outside the countable range.
          return { primary: { label: "Viable count", value: sci(perML) + " CFU/mL" }, rows,
            formula: "CFU/mL = mean colonies " + U.fmt(s.mean, 4) + " / (volume " + U.fmt(mL, 4)
              + " mL x dilution " + (f < 0.01 ? f.toExponential(2) : String(f)) + ") = " + sci(perML) + " CFU/mL",
            alerts: note ? [{ level: counts.every((c) => c < LOW) || counts.every((c) => c > HIGH) ? "err" : "warn", text: note }] : [] };
        });
      }

      /** Scientific notation, because a viable count spans too many decades to read as digits. */
      function sci(x) {
        if (!(x > 0)) return "0";
        const e = Math.floor(Math.log10(x));
        return U.fmt(x / Math.pow(10, e), 3) + " × 10^" + e;
      }

      run();
    },
  });
})(window.XK);
