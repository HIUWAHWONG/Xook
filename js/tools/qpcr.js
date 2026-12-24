/* qPCR Relative Quantification (2^-ddCt) & Primer Amplification Efficiency Calculator. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  function parseNums(str) {
    return str.split(/[\s,;]+/).map(s => parseFloat(s.trim())).filter(v => !isNaN(v));
  }

  function stats(arr) {
    const n = arr.length;
    const mean = arr.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(arr.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
    return { mean, sd };
  }

  XK.registerTool({
    id: "qpcr",
    method: "<p>&Delta;Ct = Ct<sub>target</sub> &minus; Ct<sub>reference</sub> in each sample, &Delta;&Delta;Ct = &Delta;Ct<sub>treated</sub> &minus; &Delta;Ct<sub>control</sub>, fold change = 2<sup>&minus;&Delta;&Delta;Ct</sup> (Livak &amp; Schmittgen, <em>Methods</em> 25, 402&ndash;408, 2001; doi:10.1006/meth.2001.1262). The range is 2<sup>&minus;(&Delta;&Delta;Ct &plusmn; s)</sup> with s from the treated replicates.</p><p class=\"note\">Scope: assumes about 100% efficiency for both genes; with different efficiencies use the plate analyzer. The range is not a statistical test.</p>",
    title: "qPCR fold change & efficiency",
    symbol: "qP",
    category: "Proteins, Assays & Plots",
    summary: "Calculate relative gene expression fold change (2^-ΔΔCt) with SD and check qPCR primer efficiency from slope.",
    keywords: "qpcr rt-pcr quantstudio cfx lightcycler ddct fold change ct threshold cycle primer efficiency slope",
    render(root) {
      const T = XK.ui.theme();
      const cTarg = h("input", { name: "ct-control-target", value: "24.12, 24.25, 24.08" });
      const cRef = h("input", { name: "ct-control-reference", value: "18.05, 18.12, 18.01" });
      const tTarg = h("input", { name: "ct-treated-target", value: "21.30, 21.42, 21.25" });
      const tRef = h("input", { name: "ct-treated-reference", value: "18.10, 18.08, 18.15" });
      // Replicates usually come out of a plate-reader export, so a pasted column of Ct values is
      // turned into the comma-separated list these fields parse.
      [cTarg, cRef, tTarg, tRef].forEach((el) => XK.pasteNumbers(el));
      // Shared-link values are applied after render and only fire input/change events, so listening
      // for "change" recalculates once a link fills the fields. Manual typing still waits for the
      // field to commit, so a half-typed list never flashes the validation error.
      [cTarg, cRef, tTarg, tRef].forEach((el) => el.addEventListener("change", () => runDDCT()));

      const ddOut = h("div", { class: "tk-grid" });
      const ddExtra = h("div", { class: "tk-alerts" });
      const ddErr = h("div", { class: "fig-error" }, "");

      function runDDCT() {
        ddErr.textContent = "";
        const a = parseNums(cTarg.value), b = parseNums(cRef.value);
        const c = parseNums(tTarg.value), d = parseNums(tRef.value);
        if ([a, b, c, d].some(x => x.length === 0)) {
          ddErr.textContent = "Enter at least one valid Ct number in all four fields.";
          return;
        }
        const sCT = stats(a), sCR = stats(b), sTT = stats(c), sTR = stats(d);
        const dCtCtrl = sCT.mean - sCR.mean;
        const dCtTreat = sTT.mean - sTR.mean;
        const ddCt = dCtTreat - dCtCtrl;
        const fold = Math.pow(2, -ddCt);

        // Livak & Schmittgen (2001): the spread is the treated sample's own dCt. The control is the
        // calibrator, the fixed point the rest are measured against, so its replicate spread is not
        // added in - which is why the control's fold change comes out as exactly 1 with no bar.
        const sdTreat = Math.sqrt(sTT.sd ** 2 + sTR.sd ** 2);
        const foldLow = Math.pow(2, -(ddCt + sdTreat));
        const foldHigh = Math.pow(2, -(ddCt - sdTreat));

        ddOut.innerHTML = [
          ["Control ΔCt", dCtCtrl.toFixed(2)],
          ["Treatment ΔCt", dCtTreat.toFixed(2)],
          ["ΔΔCt", ddCt.toFixed(2)],
          ["Relative Fold Change", `${fold.toFixed(2)}× (${foldLow.toFixed(2)}–${foldHigh.toFixed(2)})`]
        ].map(([k, v]) => `<div class="tk-box"><div style="font-size:1.1rem;font-weight:700">${v}</div><div style="font-size:.76rem;opacity:.75">${k}</div></div>`).join("");

        // Appended to a container of its own: ddOut is rebuilt with innerHTML on every run, which
        // would take the formula bar's copy listener with it.
        ddExtra.textContent = "";
        const alerts = [];
        const spread = [["control target", sCT], ["control reference", sCR],
          ["treated target", sTT], ["treated reference", sTR]]
          .filter(([, st]) => st.n > 1 && st.sd > 0.5);
        if (spread.length) alerts.push("Replicates spread by more than 0.5 Ct in the " + spread.map((x) => x[0]).join(", ")
          + " set. At 0.5 Ct the fold change moves by about 1.4x on that set alone, so tighten the pipetting before "
          + "reading anything into this result.");
        const anyHigh = [a, b, c, d].flat().filter((x) => x > 35);
        if (anyHigh.length) alerts.push({ level: "err",
          text: anyHigh.length + " Ct value(s) above 35. That is at or past the limit of detection for most assays, "
            + "where a single template molecule decides the well, so a fold change computed from it is not a "
            + "measurement. Re-run with more template." });
        const aEl = XK.benchAlerts(alerts);
        if (aEl) ddExtra.appendChild(aEl);
        const methods = () => XK.methodsCite.build((cite) => ["Relative expression of the target gene was calculated from raw Ct values by the comparative Ct (2^\u2212\u0394\u0394Ct) method " + cite("livak")
          + ", normalised to one reference gene and expressed relative to the control sample, assuming equal (100%) amplification efficiency for target and reference. "
          + "Ct replicates were averaged (control target n = " + a.length + ", control reference n = " + b.length + ", treated target n = " + c.length + ", treated reference n = " + d.length + "). "
          + "The range shown is 2^\u2212(\u0394\u0394Ct \u00b1 s), where s combines the standard deviations of the treated target and reference replicates; it is not a statistical test."]);
        const mEl = h("div", { class: "result-actions methods-row" }, XK.methodsCite.button(methods));
        const fEl = XK.formulaBar(
          "dCt control = " + sCT.mean.toFixed(2) + " - " + sCR.mean.toFixed(2) + " = " + dCtCtrl.toFixed(2)
          + "; dCt treated = " + sTT.mean.toFixed(2) + " - " + sTR.mean.toFixed(2) + " = " + dCtTreat.toFixed(2)
          + "; ddCt = " + dCtTreat.toFixed(2) + " - " + dCtCtrl.toFixed(2) + " = " + ddCt.toFixed(2)
          + "; fold = 2^(-" + ddCt.toFixed(2) + ") = " + fold.toFixed(2)
          + "x (range " + foldLow.toFixed(2) + "-" + foldHigh.toFixed(2) + " from the treated SD)");
        if (fEl) ddExtra.appendChild(fEl);
        ddExtra.appendChild(mEl);
      }

      const slopeIn = h("input", { type: "number", step: "0.01", value: "-3.32", oninput: () => runEff() });
      const effOut = h("div", { style: "font-size:.92rem;font-weight:600;margin-top:.5rem" }, "");

      function runEff() {
        const sl = parseFloat(slopeIn.value);
        if (isNaN(sl) || sl >= 0) {
          effOut.textContent = "Enter a negative standard curve slope (ideal value is -3.32).";
          return;
        }
        const eff = (Math.pow(10, -1 / sl) - 1) * 100;
        const status = eff >= 90 && eff <= 110 ? "Optimal (90%–110%)" : "Outside ideal 90%–110% range";
        effOut.innerHTML = `Amplification Efficiency: <span style="color:${eff >= 90 && eff <= 110 ? T.good : T.bad}">${eff.toFixed(1)}%</span> (${status})`;
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          h("strong", {
            style: "display:block;margin-bottom:.6rem",
            html: "1. Relative Gene Expression (Livak 2<sup>&minus;&Delta;&Delta;Ct</sup> Method)"
          }),
          // The control row was lost in an earlier edit to this block, which left the tool with only
          // the treated fields and no way to reach a result at all.
          h("div", { class: "tk-r" }, [
            h("div", { class: "field" }, [h("label", {}, "Control — Target Gene Ct (replicates)"), cTarg]),
            h("div", { class: "field" }, [h("label", {}, "Control — Reference Gene Ct"), cRef])
          ]),
          h("div", { class: "tk-r" }, [
            h("div", { class: "field" }, [h("label", {}, "Treatment — Target Gene Ct (replicates)"), tTarg]),
            h("div", { class: "field" }, [h("label", {}, "Treatment — Reference Gene Ct"), tRef]),
            h("button", { class: "btn btn btn-primary", type: "button", onclick: () => runDDCT() }, "Calculate Fold Change")
          ]),
          ddErr,
          ddOut,
          ddExtra
        ]),
        h("div", { class: "card" }, [
          h("strong", { style: "display:block;margin-bottom:.6rem" }, "2. Primer Amplification Efficiency (from Standard Curve Slope)"),
          h("div", { class: "tk-r" }, [
            h("div", { class: "field" }, [h("label", {}, "Standard Curve Slope (Ct vs Log10 Copy/Dilution)"), slopeIn])
          ]),
          effOut
        ])
      ]));
      runDDCT();
      runEff();
    }
  });
})(window.XK);
