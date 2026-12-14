/* qPCR Relative Quantification (2^-ddCt) & Primer Amplification Efficiency Calculator. */
(function (LK) {
  "use strict";
  const { h } = LK.ui;

  function parseNums(str) {
    return str.split(/[\s,;]+/).map(s => parseFloat(s.trim())).filter(v => !isNaN(v));
  }

  function stats(arr) {
    const n = arr.length;
    const mean = arr.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(arr.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
    return { mean, sd };
  }

  LK.registerTool({
    id: "qpcr",
    title: "qPCR fold change & efficiency",
    symbol: "qP",
    category: "DNA, RNA & protein",
    summary: "Calculate relative gene expression fold change (2^-ΔΔCt) with SD and check qPCR primer efficiency from slope.",
    keywords: "qpcr rt-pcr ddct fold change ct threshold cycle primer efficiency slope",
    render(root) {
      const T = LK.ui.theme();
      const cTarg = h("input", { name: "ct-control-target", value: "24.12, 24.25, 24.08" });
      const cRef = h("input", { name: "ct-control-reference", value: "18.05, 18.12, 18.01" });
      const tTarg = h("input", { name: "ct-treated-target", value: "21.30, 21.42, 21.25" });
      const tRef = h("input", { name: "ct-treated-reference", value: "18.10, 18.08, 18.15" });
      // Replicates usually come out of a plate-reader export, so a pasted column of Ct values is
      // turned into the comma-separated list these fields parse.
      [cTarg, cRef, tTarg, tRef].forEach((el) => LK.pasteNumbers(el));

      const ddOut = h("div", { class: "tk-grid" });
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
          ddOut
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
})(window.LK);
