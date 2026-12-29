/* Protein Molecular Weight, Isoelectric Point (pI) & Extinction Coefficient Calculator. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  // Average residue masses, from the IUPAC amino-acid weights used by ExPASy and Biopython
  // (free amino acid minus one water). The whole chain then takes one water back.
  // Average residue masses: the IUPAC free amino-acid weights that ExPASy and Biopython use,
  // each less one average water. The finished chain takes one water back. The average water is
  // 18.0153, not the monoisotopic 18.0106 — over a few hundred peptide bonds the difference
  // between the two is most of a dalton.
  const AA_MW = {
    A: 71.0779, R: 156.1857, N: 114.1026, D: 115.0874, C: 103.1429,
    E: 129.1140, Q: 128.1292, G: 57.0513, H: 137.1393, I: 113.1576,
    L: 113.1576, K: 128.1723, M: 131.1960, F: 147.1738, P: 97.1152,
    S: 87.0773, T: 101.1039, W: 186.2099, Y: 163.1732, V: 99.1310,
  };
  const WATER = 18.0153;

  // Bjellqvist pKa values — the set ExPASy ProtParam uses, so the pI here is the pI people get
  // when they check the same sequence there. The two termini shift depending on which residue
  // they are, which is the part most calculators leave out.
  const PK_POS = { Nterm: 7.5, K: 10.0, R: 12.0, H: 5.98 };
  const PK_NEG = { Cterm: 3.55, D: 4.05, E: 4.45, C: 9.0, Y: 10.0 };
  const PK_NTERM = { A: 7.59, M: 7.0, S: 6.93, P: 8.36, T: 6.82, V: 7.44, E: 7.7 };
  const PK_CTERM = { D: 4.55, E: 4.75 };

  /** Net charge of the chain at a given pH. */
  function chargeAt(counts, ph, nTermPk, cTermPk) {
    let q = 1 / (1 + Math.pow(10, ph - nTermPk)) - 1 / (1 + Math.pow(10, cTermPk - ph));
    for (const k of ["K", "R", "H"]) q += (counts[k] || 0) / (1 + Math.pow(10, ph - PK_POS[k]));
    for (const k of ["D", "E", "C", "Y"]) q -= (counts[k] || 0) / (1 + Math.pow(10, PK_NEG[k] - ph));
    return q;
  }

  /** The pH at which the net charge is zero, found by bisection. */
  function calcPI(seq) {
    const counts = {};
    for (const c of seq) counts[c] = (counts[c] || 0) + 1;
    const nTermPk = PK_NTERM[seq[0]] !== undefined ? PK_NTERM[seq[0]] : PK_POS.Nterm;
    const cTermPk = PK_CTERM[seq[seq.length - 1]] !== undefined ? PK_CTERM[seq[seq.length - 1]] : PK_NEG.Cterm;
    let lo = 0, hi = 14;
    for (let i = 0; i < 60; i++) {
      const ph = (lo + hi) / 2;
      if (chargeAt(counts, ph, nTermPk, cTermPk) > 0) lo = ph; else hi = ph;
    }
    return (lo + hi) / 2;
  }

  XK.registerTool({
    id: "protein-mw",
    method: "<p>Mass = sum of average residue masses + one water (18.0153 Da). pI is the pH where the net charge from the listed pK<sub>a</sub> values is zero, found by bisection. A<sub>280</sub> extinction coefficient = n<sub>Trp</sub>&middot;5500 + n<sub>Tyr</sub>&middot;1490 (+ n<sub>cystine</sub>&middot;125 when oxidised) M<sup>&minus;1</sup>cm<sup>&minus;1</sup>.</p><p class=\"note\">Scope: a theoretical value from sequence only; it ignores modifications, signal peptides and the folded state, so a measured mass or pI can differ. The pK<sub>a</sub> set is the one used by ExPASy ProtParam; no publication is cited because it was not checked here.</p>",
    title: "Protein MW & pI",
    symbol: "Pr",
    category: "Proteins, Assays & Plots",
    summary: "Calculate protein molecular weight (kDa), pI and A280 extinction coefficient, then turn an A280 reading into a protein concentration.",
    keywords: "protein molecular weight kda isoelectric point pi extinction coefficient a280 amino acid a280 protein concentration calculator absorbance 280 nm mg/ml beer lambert nanodrop",
    needs: ["solcalc"],
    render(root) {
      const alertBox = h("div", { class: "tk-alerts" });
      const seqBox = h("textarea", {
        class: "tk-ta",
        placeholder: "Paste single-letter amino acid sequence (FASTA supported)...",
        value: ">EGFP_Demo\nMVSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTLTYGVQCFSRYPDHMKQHDFFKSAMPEGYVQERTIFFKDDGNYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNYNSHNVYIMADKQKNGIKVNFKIRHNIEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSALSKDPNEKRDHMVLLEFVTAAGITLGMDELYK",
        oninput: () => run()
      });
      XK.seqTrack.mountWhenReady(seqBox, { protein: true });
      const grid = h("div", { class: "tk-grid" });
      // A280 protein concentration: the reading, path length, dilution and which extinction coefficient to use.
      const S = XK.solcalc, last = { mw: NaN, extRed: NaN, extOx: NaN };
      const aRes = h("div", { class: "result", "aria-live": "polite" });
      const aIn = XK.ui.numberField({ label: "A280 reading", value: "0.5", onChange: () => runA() });
      const aPath = XK.ui.numberField({ label: "Path length", value: "1", units: { cm: 1 }, onChange: () => runA() });
      const aDil = XK.ui.numberField({ label: "Sample dilution factor", value: "1", onChange: () => runA() });
      const aSrc = XK.ui.selectField({ label: "Extinction coefficient", value: "reduced", options: [{ value: "reduced", label: "From sequence, reduced" }, { value: "cystine", label: "From sequence, with cystines" }, { value: "manual", label: "Enter my own" }], onChange: () => runA() });
      const aExt = XK.ui.numberField({ label: "Own coefficient", value: "", units: { "M^-1 cm^-1": 1 }, hint: "used when 'Enter my own' is selected", onChange: () => runA() });
      function runA() {
        XK.ui.compute(aRes, () => S.a280({ a280: aIn.value(), path: aPath.value(), dil: aDil.value(), source: aSrc.value(),
          extManual: aExt.value(), extRed: last.extRed, extOx: last.extOx, mw: last.mw }));
      }

      function run() {
        // A protein sequence, so the nucleotide ambiguity note is off.
        const cleaned = XK.seqClean(seqBox.value, { alphabet: "ACDEFGHIKLMNPQRSTVWY*", reportAmbiguous: false });
        const seq = cleaned.seq.replace(/\*+$/, "");
        grid.innerHTML = "";
        alertBox.textContent = "";
        const cEl = XK.benchAlerts(cleaned.alerts);
        if (cEl) alertBox.appendChild(cEl);
        if (!seq) { last.mw = last.extRed = last.extOx = NaN; runA(); return; }
        let mw = WATER;
        let nW = 0, nY = 0, nC = 0;
        for (const aa of seq) {
          mw += AA_MW[aa] || 110;
          if (aa === "W") nW++;
          if (aa === "Y") nY++;
          if (aa === "C") nC++;
        }
        last.mw = mw;
        const pi = calcPI(seq);
        const extRed = nW * 5500 + nY * 1490;
        const extOx = extRed + Math.floor(nC / 2) * 125;
        last.extRed = extRed; last.extOx = extOx;
        runA();

        const cards = [
          ["Length", `${seq.length} aa`],
          ["Molecular Weight", `${(mw / 1000).toFixed(2)} kDa (${mw.toFixed(1)} Da)`],
          ["Theoretical pI", pi.toFixed(2)],
          ["Extinction Coeff. (Reduced)", `${extRed.toLocaleString()} M^-1 cm^-1`],
          ["Extinction Coeff. (Cystines)", `${extOx.toLocaleString()} M^-1 cm^-1`]
        ];
        grid.innerHTML = cards.map(([k, v]) => `<div class="tk-box"><div style="font-size:1.08rem;font-weight:700">${v}</div><div style="font-size:.76rem;opacity:.75;margin-top:2px">${k}</div></div>`).join("");

        const alerts = [];
        // An unknown residue used to be given the average 110 Da without a word, which quietly
        // shifts the mass and leaves pI and the extinction coefficient wrong as well.
        const unknown = [...new Set([...seq].filter((aa) => !AA_MW[aa]))];
        if (unknown.length) alerts.push({ level: "err",
          text: unknown.join(", ") + " has no mass in this table, so " + unknown.length
            + " position(s) were counted as the 110 Da average. The mass, pI and extinction coefficient are all "
            + "approximate until those residues are resolved." });
        if (extRed === 0) alerts.push("No tryptophan or tyrosine, so the extinction coefficient is zero and this "
          + "protein cannot be quantified by A280 at all. Use a colorimetric assay instead.");
        else if (nW === 0) alerts.push("No tryptophan: an extinction coefficient from tyrosine alone carries a "
          + "larger error, so A280 here is an estimate rather than a measurement.");
        const aEl = XK.benchAlerts(alerts);
        if (aEl) alertBox.appendChild(aEl);
        const fEl = XK.formulaBar("Protein " + seq.length + " aa: MW " + mw.toFixed(1) + " Da ("
          + (mw / 1000).toFixed(2) + " kDa), pI " + pi.toFixed(2) + "; e280 reduced = "
          + nW + " W x 5500 + " + nY + " Y x 1490 = " + extRed + " M^-1 cm^-1; with "
          + Math.floor(nC / 2) + " cystines = " + extOx + " M^-1 cm^-1");
        if (fEl) alertBox.appendChild(fEl);
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [seqBox, grid, alertBox]),
        h("div", { class: "card" }, [h("h2", { class: "card-title" }, "A280 protein concentration calculator"),
          h("div", { class: "row-2" }, aIn.el, aPath.el), h("div", { class: "row-2" }, aDil.el, aSrc.el), aExt.el, aRes])
      ]));
      run();
    }
  });
})(window.XK);
