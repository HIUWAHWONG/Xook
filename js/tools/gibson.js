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
  function simpleTm(s) {
    const gc = (s.match(/[GC]/g) || []).length;
    return 64.9 + (41 * (gc - 16.4)) / Math.max(1, s.length);
  }

  XK.registerTool({
    id: "gibson",
    title: "Gibson cloning primers",
    symbol: "Gb",
    category: "Cloning & PCR",
    summary: "Automatically design forward and reverse overlap primers for Gibson Assembly or In-Fusion seamless cloning.",
    keywords: "gibson assembly in-fusion seamless cloning overlap primer design homology arm",
    render(root) {
      const T = XK.ui.theme();
      const vecUp = h("textarea", { class: "tk-ta", placeholder: "Vector sequence immediately UPSTREAM of insertion site (5'->3', >=20 bp)...", value: "GCTAGCGTTTAAACTTAAGCTTGGTACCGAGCTCGGATCC" });
      const insBox = h("textarea", { class: "tk-ta", placeholder: "Insert DNA sequence to amplify (5'->3')...", value: "ATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAACGGCCACAAGTTCAGCGTGTCCGGCGAGGGCGAGGGCGATGCCACCTACGGCAAGCTGACCCTGAAGTTCATCTGCACCACCGGCAAGCTGCCCGTGCCCTGGCCCACCCTCGTGACCACCCTGACCTACGGCGTGCAGTGCTTCAGCCGCTACCCCGACCACATGAAGCAGCACGACTTCTTCAAGTAA" });
      const vecDn = h("textarea", { class: "tk-ta", placeholder: "Vector sequence immediately DOWNSTREAM of insertion site (5'->3', >=20 bp)...", value: "CTCGAGTCTAGAGGGCCCGTTTAAACCCGCTGATCAGCCT" });

      const ovLen = h("input", { type: "number", value: "20", min: "15", max: "40" });
      const annealLen = h("input", { type: "number", value: "20", min: "15", max: "35" });
      const outBox = h("div", { class: "tk-res" });
      const statUp = XK.seq.statusEl(), statIns = XK.seq.statusEl(), statDn = XK.seq.statusEl();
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
          `<div style="font-size:.76rem;opacity:.75;margin-top:.5rem">Lowercase = vector homology overlap; Uppercase bold = insert-specific annealing region.</div>`;

        // This tool writes its own markup rather than going through showResult, so the shared
        // components are appended here instead of being returned as part of a result.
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
        outBox.appendChild(XK.pipeSendRow([{ target: "cloning-sim", label: "In-silico cloning simulator",
          build: () => XK.pipeData.fromGibson(up, ins, dn, ol) }]));
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          h("label", { style: "font-size:.8rem;font-weight:600" }, "1. Upstream Vector Sequence (5' → 3')"), vecUp, statUp,
          h("label", { style: "font-size:.8rem;font-weight:600" }, "2. Insert Sequence (5' → 3')"), insBox, statIns,
          h("label", { style: "font-size:.8rem;font-weight:600" }, "3. Downstream Vector Sequence (5' → 3')"), vecDn, statDn,
          h("div", { class: "tk-r" }, [
            h("div", { class: "field" }, [h("label", { style: "font-size:.8rem;font-weight:600" }, "Overlap Length (bp)"), ovLen]),
            h("div", { class: "field" }, [h("label", { style: "font-size:.8rem;font-weight:600" }, "Annealing Length (bp)"), annealLen]),
            h("button", { class: "btn", type: "button", onclick: () => run() }, "Design Gibson Primers")
          ]),
          outBox
        ])
      ]));
      run();
    }
  });
})(window.XK);
