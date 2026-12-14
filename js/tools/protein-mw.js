/* Protein Molecular Weight, Isoelectric Point (pI) & Extinction Coefficient Calculator. */
(function (LK) {
  "use strict";
  const { h } = LK.ui;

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

  LK.registerTool({
    id: "protein-mw",
    title: "Protein MW & pI",
    symbol: "Pr",
    category: "DNA, RNA & protein",
    summary: "Calculate protein molecular weight (kDa), theoretical isoelectric point (pI), and A280 extinction coefficient.",
    keywords: "protein molecular weight kda isoelectric point pi extinction coefficient a280 amino acid",
    render(root) {
      const seqBox = h("textarea", {
        class: "tk-ta",
        placeholder: "Paste single-letter amino acid sequence (FASTA supported)...",
        value: ">EGFP_Demo\nMVSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTLTYGVQCFSRYPDHMKQHDFFKSAMPEGYVQERTIFFKDDGNYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNYNSHNVYIMADKQKNGIKVNFKIRHNIEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSALSKDPNEKRDHMVLLEFVTAAGITLGMDELYK",
        oninput: () => run()
      });
      const grid = h("div", { class: "tk-grid" });

      function run() {
        const seq = seqBox.value.replace(/^>.*$/gm, "").replace(/[^A-Za-z]/g, "").toUpperCase().replace(/\*+$/, "");
        grid.innerHTML = "";
        if (!seq) return;
        let mw = WATER;
        let nW = 0, nY = 0, nC = 0;
        for (const aa of seq) {
          mw += AA_MW[aa] || 110;
          if (aa === "W") nW++;
          if (aa === "Y") nY++;
          if (aa === "C") nC++;
        }
        const pi = calcPI(seq);
        const extRed = nW * 5500 + nY * 1490;
        const extOx = extRed + Math.floor(nC / 2) * 125;

        const cards = [
          ["Length", `${seq.length} aa`],
          ["Molecular Weight", `${(mw / 1000).toFixed(2)} kDa (${mw.toFixed(1)} Da)`],
          ["Theoretical pI", pi.toFixed(2)],
          ["Extinction Coeff. (Reduced)", `${extRed.toLocaleString()} M^-1 cm^-1`],
          ["Extinction Coeff. (Cystines)", `${extOx.toLocaleString()} M^-1 cm^-1`]
        ];
        grid.innerHTML = cards.map(([k, v]) => `<div class="tk-box"><div style="font-size:1.08rem;font-weight:700">${v}</div><div style="font-size:.76rem;opacity:.75;margin-top:2px">${k}</div></div>`).join("");
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [seqBox, grid])
      ]));
      run();
    }
  });
})(window.LK);
