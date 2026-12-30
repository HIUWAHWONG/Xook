/* Protein-to-DNA codon optimizer: host usage tables, balanced or strict choice, restriction-site avoidance. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  XK.registerTool({
    id: "codon-opt",
    title: "Codon optimizer",
    symbol: "Co",
    category: "Cloning & Sequences",
    summary: "Reverse-translate amino acid sequences using optimal high-frequency codons for E. coli or Human expression.",
    keywords: "codon optimization reverse translate e coli human protein expression gene synthesis",
    needs: ["codonopt"],
    render(root) {
      const CO = XK.codonOpt;
      let seed = 1;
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
      const modeSel = h("select", { "aria-label": "Optimization strategy", onchange: () => run() }, [
        h("option", { value: "balanced" }, "Balanced (Weighted Sampling)"),
        h("option", { value: "strict" }, "Maximum Frequency (Strict)")
      ]);
      const rerollBtn = h("button", { class: "btn", type: "button", title: "Draw a new synonymous-codon variant",
        onclick: () => { seed = (seed * 1664525 + 1013904223) >>> 0; run(); } }, "Re-roll");
      const siteBoxes = Object.keys(CO.SITES).map((name) => {
        const cb = h("input", { type: "checkbox", value: name, onchange: () => run() });
        return h("label", { style: "display:inline-flex;align-items:center;gap:6px;margin:0 12px 4px 0;font-size:.85rem" },
          [cb, name + " (" + CO.SITES[name] + ")"]);
      });
      const sitesRow = h("div", { style: "margin-top:.6rem" }, [
        h("div", { style: "font-size:.85rem;font-weight:600;margin-bottom:4px" }, "Avoid restriction sites (optional)"),
        h("div", { style: "display:flex;flex-wrap:wrap" }, siteBoxes)
      ]);
      const badgeEl = h("span", { class: "badge" }, "");
      const infoLine = h("div", { style: "font-size:.85rem;font-weight:600;margin-bottom:.4rem" }, "");
      const outDna = h("div", { class: "tk-out" });
      const dnaBanner = h("div", { class: "co-banner", hidden: true });
      let lastDna = "";
      let view = "continuous";
      const viewBtns = [["continuous", "Continuous"], ["triplets", "Triplets"]].map(([key, label]) =>
        h("button", { type: "button", class: "co-seg", "aria-pressed": key === view ? "true" : "false",
          onclick: () => { view = key; viewBtns.forEach((b, i) => b.setAttribute("aria-pressed", String(i === (key === "continuous" ? 0 : 1)))); paint(); } }, label));
      const copyBtn = h("button", { class: "btn", type: "button", title: "Copy the continuous DNA sequence", onclick: () => {
        // Always copies clean, continuous bases regardless of the display mode.
        const done = () => { copyBtn.textContent = "Copied!"; setTimeout(() => { copyBtn.textContent = "Copy DNA"; }, 1500); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(lastDna).then(done, () => {});
      } }, "Copy DNA");

      // Draws the output in the chosen view: plain bases, or space-separated codons with start/stop marked.
      function paint() {
        outDna.textContent = "";
        if (view === "continuous") { outDna.textContent = lastDna; return; }
        const frag = document.createDocumentFragment();
        const codons = lastDna.match(/.{1,3}/g) || [];
        codons.forEach((c, i) => {
          const cls = i === 0 && c === "ATG" ? "co-start" : (c === "TAA" || c === "TAG" || c === "TGA") ? "co-stop" : "";
          frag.appendChild(cls ? h("span", { class: cls }, c) : document.createTextNode(c));
          if (i < codons.length - 1) frag.appendChild(document.createTextNode(" "));
        });
        outDna.appendChild(frag);
      }
      const seqStatus = XK.seq.statusEl({ preset: "coding", protein: true });

      function run() {
        // A protein sequence, so the ambiguity note - which is about nucleotides - is turned off.
        XK.seq.update(seqStatus, aaBox.value, { protein: true });
        const cleaned = XK.seqClean(aaBox.value, { alphabet: "ACDEFGHIKLMNPQRSTVWY*", reportAmbiguous: false });
        const aa = cleaned.seq;
        alertBox.textContent = "";
        outDna.textContent = "";
        lastDna = "";
        infoLine.textContent = "";
        // Raw DNA pasted into a protein box would be read as Ala/Cys/Gly/Thr, so offer to translate it first.
        dnaBanner.textContent = "";
        dnaBanner.hidden = !CO.looksLikeDna(aaBox.value);
        if (!dnaBanner.hidden) {
          dnaBanner.append("This looks like DNA or RNA, not amino acids. ",
            h("button", { type: "button", class: "co-link", onclick: () => { aaBox.value = CO.translateDna(aaBox.value); run(); } }, "Translate to protein first"));
        }
        if (!aa) {
          const empty = XK.benchAlerts(cleaned.alerts);
          if (empty) alertBox.appendChild(empty);
          return;
        }
        const mode = modeSel.value;
        const avoid = siteBoxes.map((l) => l.firstChild).filter((c) => c.checked).map((c) => c.value);
        rerollBtn.disabled = mode === "strict";
        const res = CO.optimize(aa, { host: hostSel.value, mode, seed, avoid });
        const dna = res.dna, gc = res.gc;
        infoLine.textContent = `Optimized DNA Length: ${dna.length} bp (${aa.length} residues)  |  GC Content: ${gc.toFixed(1)}%  `;
        const ready = CO.readiness(gc, res.longestRun);
        badgeEl.className = "badge " + (ready.level === "ok" ? "ok" : "warn");
        badgeEl.textContent = ready.label;
        badgeEl.title = ready.reasons.join("; ");
        infoLine.appendChild(badgeEl);
        lastDna = dna;
        paint();

        const alerts = cleaned.alerts.slice();
        if (res.noCodon.length) alerts.push({ level: "err",
          text: "No codon for " + res.noCodon.join(", ") + " in this table, so " + res.noCodon.length
            + " position(s) came out as NNN. Replace those residues before ordering." });
        if (ready.level === "warn") alerts.push("Synthesis check: " + ready.reasons.join("; ")
          + ". Codon choice alone cannot always fix this - try Re-roll or a different host table.");
        if (res.unresolved.length) alerts.push("Could not remove " + res.unresolved.length
          + " selected restriction site(s) (" + [...new Set(res.unresolved.map((u) => u.name))].join(", ")
          + ") by synonymous substitution; fix them by editing the flanking sequence.");
        const aEl = XK.benchAlerts(alerts);
        if (aEl) alertBox.appendChild(aEl);
        const fEl = XK.formulaBar("Codon optimisation (" + (hostSel.value === "ecoli" ? "E. coli" : "human") + ", "
          + (mode === "strict" ? "most-frequent codons" : "weighted sampling, seed " + seed)
          + (avoid.length ? ", avoiding " + avoid.join("/") : "") + "): "
          + aa.length + " residues x 3 = " + dna.length + " bp, GC " + gc.toFixed(1) + "%");
        if (fEl) alertBox.appendChild(fEl);
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          aaBox,
          seqStatus,
          dnaBanner,
          h("div", { class: "tk-r" }, [hostSel, modeSel]),
          sitesRow,
          h("div", { class: "co-actions" }, [
            h("button", { class: "btn btn-primary", type: "button", onclick: () => run() }, "Optimize Sequence"),
            rerollBtn
          ]),
          infoLine,
          h("div", { class: "co-outhead" }, [h("div", { class: "co-segs", role: "group", "aria-label": "Output view" }, viewBtns), copyBtn]),
          outDna,
          alertBox
        ])
      ]));
      run();
    }
  });
})(window.XK);
