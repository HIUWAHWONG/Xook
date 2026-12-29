/* Protein-to-DNA Codon Optimizer (E. coli & Human High-Frequency Codons). */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const ECOLI_BEST = {
    A:"GCG", R:"CGT", N:"AAC", D:"GAT", C:"TGC", Q:"CAG", E:"GAA", G:"GGC",
    H:"CAT", I:"ATT", L:"CTG", K:"AAA", M:"ATG", F:"TTT", P:"CCG", S:"AGC",
    T:"ACC", W:"TGG", Y:"TAT", V:"GTG", "*":"TAA"
  };
  const HUMAN_BEST = {
    A:"GCC", R:"CGG", N:"AAC", D:"GAC", C:"TGC", Q:"CAG", E:"GAG", G:"GGC",
    H:"CAC", I:"ATC", L:"CTG", K:"AAG", M:"ATG", F:"TTC", P:"CCC", S:"AGC",
    T:"ACC", W:"TGG", Y:"TAC", V:"GTG", "*":"TGA"
  };

  XK.registerTool({
    id: "codon-opt",
    title: "Codon optimizer",
    symbol: "Co",
    category: "Cloning & Sequences",
    summary: "Reverse-translate amino acid sequences using optimal high-frequency codons for E. coli or Human expression.",
    keywords: "codon optimization reverse translate e coli human protein expression gene synthesis",
    render(root) {
      const alertBox = h("div", { class: "tk-alerts" });
      const aaBox = h("textarea", {
        class: "tk-ta",
        placeholder: "Paste amino acid sequence (single-letter codes, e.g., MVSKGEELFT...)...",
        value: "MVSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTLTYGVQCFSRYPDHMKQHDFFKSAMPEGYVQERTIFFKDDGNYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNYNSHNVYIMADKQKNGIKVNFKIRHNIEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSALSKDPNEKRDHMVLLEFVTAAGITLGMDELYK*",
        oninput: () => run()
      });
      const hostSel = h("select", { onchange: () => run() }, [
        h("option", { value: "human" }, "Homo sapiens (Human / Mammalian HEK293)"),
        h("option", { value: "ecoli" }, "Escherichia coli (E. coli BL21)")
      ]);
      const infoLine = h("div", { style: "font-size:.85rem;font-weight:600;margin-bottom:.4rem" }, "");
      const outDna = h("div", { class: "tk-out" });
      const seqStatus = XK.seq.statusEl({ preset: "coding", protein: true });

      function run() {
        // A protein sequence, so the ambiguity note - which is about nucleotides - is turned off.
        XK.seq.update(seqStatus, aaBox.value, { protein: true });
        const cleaned = XK.seqClean(aaBox.value, { alphabet: "ACDEFGHIKLMNPQRSTVWY*", reportAmbiguous: false });
        const aa = cleaned.seq;
        alertBox.textContent = "";
        outDna.textContent = "";
        infoLine.textContent = "";
        if (!aa) {
          const empty = XK.benchAlerts(cleaned.alerts);
          if (empty) alertBox.appendChild(empty);
          return;
        }
        const table = hostSel.value === "ecoli" ? ECOLI_BEST : HUMAN_BEST;
        // A residue with no codon in the table used to become NNN silently, which leaves a sequence
        // that looks orderable and is not.
        const noCodon = [...new Set([...aa].filter((ch) => !table[ch]))];
        let dna = "";
        for (const ch of aa) dna += table[ch] || "NNN";
        const gc = ((dna.match(/[GC]/g) || []).length / Math.max(1, dna.length)) * 100;
        infoLine.textContent = `Optimized DNA Length: ${dna.length} bp (${aa.length} residues)  |  GC Content: ${gc.toFixed(1)}%`;
        outDna.textContent = dna;

        const alerts = cleaned.alerts.slice();
        if (noCodon.length) alerts.push({ level: "err",
          text: "No codon for " + noCodon.join(", ") + " in this table, so " + noCodon.length
            + " position(s) came out as NNN. Replace those residues before ordering." });
        if (gc < 30 || gc > 70) alerts.push("The optimised sequence is " + gc.toFixed(1)
          + "% GC, outside the 30-70% most synthesis vendors accept without a surcharge, and outside what "
          + "amplifies readily. Codon choice alone cannot always fix this - consider a different host table.");
        const aEl = XK.benchAlerts(alerts);
        if (aEl) alertBox.appendChild(aEl);
        const fEl = XK.formulaBar("Codon optimisation (" + (hostSel.value === "ecoli" ? "E. coli" : "human")
          + " most-frequent codons): " + aa.length + " residues x 3 = " + dna.length + " bp, GC "
          + gc.toFixed(1) + "%");
        if (fEl) alertBox.appendChild(fEl);
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          aaBox,
          seqStatus,
          h("div", { class: "tk-r" }, [
            hostSel,
            h("button", { class: "btn btn btn-primary", type: "button", onclick: () => run() }, "Optimize Sequence"),
            h("button", { class: "btn", type: "button", onclick: () => navigator.clipboard.writeText(outDna.textContent) }, "Copy DNA")
          ]),
          infoLine,
          outDna,
          alertBox
        ])
      ]));
      run();
    }
  });
})(window.XK);
