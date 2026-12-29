/* Gibson Assembly / Seamless Cloning Overlap Primer Designer. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const COMP = { A: "T", T: "A", C: "G", G: "C" };
  function rc(s) {
    let r = "";
    for (let i = s.length - 1; i >= 0; i--) r += COMP[s[i]] || "N";
    return r;
  }
  // Nearest-neighbour Tm (SantaLucia 1998; 250 nM oligo, 50 mM Na+) of the template-binding part of a primer.
  function simpleTm(s) { return XK.nucleic.tmNearestNeighbor(s, { oligoNM: 250, naMM: 50 }).tm; }

  XK.registerTool({
    id: "gibson",
    title: "Gibson cloning primers",
    symbol: "Gb",
    category: "Cloning & Sequences",
    needs: ["plasmidedit", "constructbar"],
    summary: "Automatically design forward and reverse overlap primers for Gibson Assembly or In-Fusion seamless cloning.",
    keywords: "gibson assembly in-fusion seamless cloning overlap primer design homology arm",
    render(root) {
      const T = XK.ui.theme();
      const vecUp = h("textarea", { class: "tk-ta gb-up", placeholder: "Vector sequence immediately UPSTREAM of insertion site (5'->3', >=20 bp)...", value: "GCTAGCGTTTAAACTTAAGCTTGGTACCGAGCTCGGATCC" });
      const insBox = h("textarea", { class: "tk-ta gb-ins", placeholder: "Insert DNA sequence to amplify (5'->3')...", value: "ATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAACGGCCACAAGTTCAGCGTGTCCGGCGAGGGCGAGGGCGATGCCACCTACGGCAAGCTGACCCTGAAGTTCATCTGCACCACCGGCAAGCTGCCCGTGCCCTGGCCCACCCTCGTGACCACCCTGACCTACGGCGTGCAGTGCTTCAGCCGCTACCCCGACCACATGAAGCAGCACGACTTCTTCAAGTAA" });
      const vecDn = h("textarea", { class: "tk-ta", placeholder: "Vector sequence immediately DOWNSTREAM of insertion site (5'->3', >=20 bp)...", value: "CTCGAGTCTAGAGGGCCCGTTTAAACCCGCTGATCAGCCT" });

      XK.plasmidEdit && XK.plasmidEdit.banner(root, () => {
        const cl = (v) => XK.seqClean(v, { alphabet: "ACGT" }).seq;
        const up = cl(vecUp.value), ins = cl(insBox.value), dn = cl(vecDn.value);
        return { name: "gibson_design", seq: up + ins + dn, circular: false,
          features: ins ? [{ type: "misc_feature", label: "Insert", start: up.length, end: up.length + ins.length, strand: 1, color: "#1f9d63" }] : [] };
      });
      const ovLen = h("input", { type: "number", value: "20", min: "15", max: "40" });
      const annealLen = h("input", { type: "number", value: "20", min: "15", max: "35" });
      const outBox = h("div", { class: "tk-res gb-out" });
      const statUp = XK.seq.statusEl(), statIns = XK.seq.statusEl(), statDn = XK.seq.statusEl();  // each also mounts a Sequence Track
      const paintStatus = () => {
        XK.seq.update(statUp, vecUp.value, { alphabet: "ACGT" });
        XK.seq.update(statIns, insBox.value, { alphabet: "ACGT" });
        XK.seq.update(statDn, vecDn.value, { alphabet: "ACGT" });
      };
      for (const box of [vecUp, insBox, vecDn]) box.addEventListener("input", paintStatus);

      function run() {
        paintStatus();
        // The local clean() kept every letter, so a protein sequence or a stray column went into the
        // primer as if it were DNA. seqClean keeps only bases and says what it took out.
        const cUp = XK.seqClean(vecUp.value, { alphabet: "ACGT" });
        const cIns = XK.seqClean(insBox.value, { alphabet: "ACGT" });
        const cDn = XK.seqClean(vecDn.value, { alphabet: "ACGT" });
        const up = cUp.seq, ins = cIns.seq, dn = cDn.seq;
        const ol = Math.max(15, parseInt(ovLen.value, 10) || 20);
        const al = Math.max(15, parseInt(annealLen.value, 10) || 20);
        if (up.length < ol || dn.length < ol || ins.length < al) {
          outBox.textContent = `Please provide at least ${ol} bp of upstream/downstream vector sequence and ${al} bp of insert sequence.`;
          return;
        }
        const CB = XK.constructBar;
        const barEl = CB.el({ totalLabel: "Total (sequences entered)", segments: [
          { role: "vector", bp: up.length, label: "Upstream vector" }, { role: "blue", bp: ins.length, label: "Insert" }, { role: "vector", bp: dn.length, label: "Downstream vector" }] });
        const fwdArm = up.slice(-ol);
        const fwdBind = ins.slice(0, al);
        const fwdPrimer = fwdArm + fwdBind;

        const revArm = rc(dn.slice(0, ol));
        const revBind = rc(ins.slice(-al));
        const revPrimer = revArm + revBind;

        outBox.innerHTML =
          `<div><strong>Forward Primer (5' → 3', ${fwdPrimer.length} nt):</strong><br>` +
          `<span style="color:${T.accent}">${fwdArm.toLowerCase()}</span><strong>${fwdBind}</strong> (Annealing Tm ≈ ${simpleTm(fwdBind).toFixed(1)} °C)</div><br>` +
          `<div><strong>Reverse Primer (5' → 3', ${revPrimer.length} nt):</strong><br>` +
          `<span style="color:${T.bad}">${revArm.toLowerCase()}</span><strong>${revBind}</strong> (Annealing Tm ≈ ${simpleTm(revBind).toFixed(1)} °C)</div>` +
          `<div style="font-size:.76rem;opacity:.75;margin-top:.5rem">Lowercase = vector homology overlap; Uppercase bold = insert-specific annealing region. Tm: nearest-neighbour (SantaLucia 1998) for the annealing region only, 250 nM primer and 50 mM Na<sup>+</sup>.</div>`;

        // This tool writes its own markup rather than going through showResult, so the shared
        // components are appended here instead of being returned as part of a result.
        outBox.insertBefore(barEl, outBox.firstChild);
        const fwdTm = simpleTm(fwdBind), revTm = simpleTm(revBind);
        const alerts = [
          ...XK.benchAlerts.tm([["Forward annealing region", fwdTm], ["Reverse annealing region", revTm]]),
          ...[].concat(cUp.alerts, cIns.alerts, cDn.alerts),
        ];
        const aEl = XK.benchAlerts(alerts);
        if (aEl) outBox.appendChild(aEl);
        const fEl = XK.formulaBar(
          "Gibson primers: " + ol + " bp vector homology + " + al + " bp annealing. "
          + "Forward " + fwdPrimer.length + " nt, annealing Tm " + fwdTm.toFixed(1) + " C; "
          + "reverse " + revPrimer.length + " nt, annealing Tm " + revTm.toFixed(1) + " C.");
        if (fEl) outBox.appendChild(fEl);
        const mRow = XK.methodsCite.row("gibson");
        mRow.set(() => XK.methodsCite.build((cite) => [
          "Primers for overlap-based isothermal assembly " + cite("gibson") + " were designed in silico: each primer carries a " + ol + " nt homology arm to the neighbouring vector sequence followed by a " + al
            + " nt insert-specific annealing region (forward " + fwdPrimer.length + " nt, reverse " + revPrimer.length + " nt). Annealing-region melting temperatures were calculated with nearest-neighbour thermodynamics "
            + cite("santalucia") + " at 250 nM oligonucleotide and 50 mM Na+ (" + fwdTm.toFixed(1) + " and " + revTm.toFixed(1) + " \u00b0C).",
          "Tm values are predictions under those fixed salt and strand conditions; the polymerase, assembly master mix and incubation were [polymerase, assembly kit, temperature and time].",
        ]));
        outBox.appendChild(mRow.el);
        // Hairpin, self-dimer and cross-dimer energies of the two full-length primers, and the order sheet.
        const dEl = XK.seq.diagPanel([{ name: "Gib_F", seq: fwdPrimer }, { name: "Gib_R", seq: revPrimer }], "gibson-primers.csv");
        dEl.classList.add("gb-diag");
        outBox.appendChild(dEl);
        // Bench card and consumables list: this tool draws its own markup, so it hands over a plain result.
        if (XK.benchBom) {
          XK.benchBom.setCard(outBox, { rows: [["Forward primer (" + fwdPrimer.length + " nt)", fwdPrimer], ["Reverse primer (" + revPrimer.length + " nt)", revPrimer],
            ["Annealing Tm, forward / reverse", fwdTm.toFixed(1) + " / " + revTm.toFixed(1) + " \u00b0C"]],
          note: "Overlap " + ol + " bp, annealing " + al + " bp. Lowercase bases are the vector overlap; Tm is nearest-neighbour for the annealing region only.",
          alerts });
          outBox.appendChild(XK.benchBom.row("gibson", "Gibson assembly primers"));
        }
        outBox.appendChild(XK.pipeSendRow([{ target: "cloning-sim", label: "In-silico cloning simulator",
          build: () => XK.pipeData.fromGibson(up, ins, dn, ol) }]));
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          h("label", { style: "font-size:.8rem;font-weight:600" }, "1. Upstream Vector Sequence (5' → 3')"), vecUp, statUp,
          h("label", { style: "font-size:.8rem;font-weight:600" }, "2. Insert Sequence (5' → 3')"), insBox, statIns,
          h("label", { style: "font-size:.8rem;font-weight:600" }, "3. Downstream Vector Sequence (5' → 3')"), vecDn, statDn,
          h("div", { class: "tk-r gb-settings" }, [
            h("div", { class: "field" }, [h("label", { style: "font-size:.8rem;font-weight:600" }, "Overlap Length (bp)"), ovLen]),
            h("div", { class: "field" }, [h("label", { style: "font-size:.8rem;font-weight:600" }, "Annealing Length (bp)"), annealLen]),
            h("button", { class: "btn", type: "button", onclick: () => run() }, "Design Gibson Primers")
          ]),
          outBox
        ])
      ]));
      run();
      if (XK.tourContent) root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"), XK.tourContent.methodsEl(XK.tourContent.GIBSON_METHODS)));
    }
  });
})(window.XK);
