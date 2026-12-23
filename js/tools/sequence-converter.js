/* DNA / RNA transcription and reverse complement converter: six conversions, a base-pairing view and optional translation. The rules are in js/lib/seq-convert.js. */
(function (XK) {
  "use strict";
  const { h, textArea, selectField } = XK.ui;

  XK.registerTool({
    id: "sequence-converter",
    title: "DNA/RNA sequence converter",
    symbol: "Sq",
    category: "Sequences",
    needs: ["seqconvert"],
    summary: "Convert a DNA or RNA sequence to its complement, reverse, reverse complement, mRNA and cDNA, with a base-pairing view and optional translation.",
    keywords: "reverse complement transcription reverse transcription dna to rna rna to dna mrna cdna complement reverse iupac degenerate fasta 5 prime 3 prime antisense sense primer",
    render(root) {
      const C = XK.seqConvert;
      const demo = ">demo_coding_strand\nATGGCTAGCAAAGGAGAAGAACTTTTCACTGGAGTTGTCCCAATTCTT";
      const seqField = textArea({ label: "Sequence (DNA or RNA)", rows: 5, value: demo, placeholder: "Paste DNA or RNA, FASTA allowed...", onChange: () => run() });
      seqField.input.classList.add("tk-ta");
      const strandField = selectField({ label: "Your sequence is the", value: "coding",
        options: [{ value: "coding", label: "Coding (sense) strand" }, { value: "template", label: "Template (antisense) strand" }], onChange: () => run() });
      const frameField = selectField({ label: "Translation", value: "off",
        options: [{ value: "off", label: "Off" }, { value: "0", label: "Frame +1" }, { value: "1", label: "Frame +2" }, { value: "2", label: "Frame +3" }], onChange: () => run() });
      const status = XK.seq.statusEl();
      const results = h("div", { class: "sc-results" });
      const pairOut = h("div", { class: "sc-pair-wrap" });
      const alertsEl = h("div");

      function copy(text, btn) {
        const done = () => { btn.textContent = "Copied"; btn.classList.add("ok"); setTimeout(() => { btn.textContent = "Copy"; btn.classList.remove("ok"); }, 1200); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => {});
        else done();
      }
      function card(title, dir, text, note) {
        const btn = h("button", { type: "button", class: "btn", style: "padding:2px 8px;font-size:.74rem" }, "Copy");
        btn.addEventListener("click", () => copy(text, btn));
        const unit = /U/.test(text) && !/T/.test(text) ? "nt" : "bp";
        return h("div", { class: "sc-card" }, [
          h("div", { class: "tk-lbl" }, [h("span", {}, [h("b", {}, title), " ", h("span", { class: "hint" }, dir)]), " ", btn]),
          h("div", { class: "tk-out" }, text || "-"),
          note ? h("div", { class: "hint" }, note) : null,
          text ? h("div", { class: "hint" }, text.length + " " + unit + " \u00b7 GC " + (C.stats(C.clean(text).seq).gc || 0).toFixed(1) + "%") : null
        ]);
      }

      function run() {
        XK.seq.update(status, seqField.value(), { alphabet: "ACGTURYSWKMBDHVN" });
        results.textContent = ""; pairOut.textContent = ""; alertsEl.textContent = "";
        const c = C.clean(seqField.value());
        const alerts = [];
        if (c.mixed) alerts.push("The sequence contains both T and U; it is read as DNA.");
        if (c.removed) alerts.push({ level: "err", text: c.removed + " character" + (c.removed === 1 ? "" : "s") + " that are not nucleotide codes were removed." });
        if (c.headers > 1) alerts.push(c.headers + " FASTA headers were ignored and the records run together: convert one sequence at a time.");
        const a = XK.benchAlerts(alerts); if (a) alertsEl.appendChild(a);
        if (!c.seq) { results.appendChild(h("p", { class: "hint" }, "Paste a DNA or RNA sequence to see the conversions.")); return; }
        const strand = strandField.value();
        const frame = frameField.value();
        const r = C.convert(c.seq, { alphabet: c.kind, strand });
        const s = r.stats;
        const nt = c.kind === "RNA" ? "U" : "T";
        results.appendChild(h("div", { class: "sc-stats" }, [
          h("b", {}, s.length + (c.kind === "RNA" ? " nt" : " bp")), " \u00b7 GC " + s.gc.toFixed(1) + "% \u00b7 A " + s.A + " \u00b7 " + nt + " " + s.T
          + " \u00b7 G " + s.G + " \u00b7 C " + s.C + (s.other ? " \u00b7 other " + s.other : "")
        ]));
        results.append(
          card("Original", "5\u2032\u21923\u2032 (" + c.kind + ")", r.original),
          card("Complement", "3\u2032\u21925\u2032", r.complement, "Pairs under the original, not reversed."),
          card("Reverse", "3\u2032\u21925\u2032", r.reverse, "Same bases, opposite direction (no complement)."),
          card("Reverse complement", "5\u2032\u21923\u2032", r.reverseComplement, "Use this for a reverse primer or the antisense strand."),
          card("Transcribed mRNA", "5\u2032\u21923\u2032", r.mrna, strand === "template" ? "Template strand: reverse complement, T\u2192U." : "Coding strand: same sequence with T\u2192U."),
          card("cDNA, sense spelling", "5\u2032\u21923\u2032", r.cdnaSense, "The mRNA read as DNA (U\u2192T)."),
          card("cDNA, first strand (antisense)", "5\u2032\u21923\u2032", r.cdnaAntisense, "Reverse transcription of the mRNA: its reverse complement.")
        );
        if (frame !== "off") {
          const aa = r.protein[+frame];
          results.appendChild(card("Translation, frame +" + (+frame + 1), "N\u2192C", aa, "Standard genetic code on the mRNA; * is a stop, X an ambiguous codon."));
        }
        const pre = h("pre", { class: "sc-pair tk-out", "aria-label": "Double-strand base pairing" });
        const lines = [];
        for (const b of C.pairView(c.seq, 60)) {
          const pos = String(b.start).padStart(6, " ");
          const blank = "      ";
          lines.push(pos + " 5' " + C.spell(b.top, c.kind) + " 3'", blank + "   " + b.mid, blank + " 3' " + C.spell(b.bot, c.kind) + " 5'", "");
        }
        pre.textContent = lines.join("\n");
        pairOut.append(h("div", { class: "tk-lbl" }, [h("b", {}, "Base pairing"), " ", h("span", { class: "hint" }, "| Watson-Crick pair, . degenerate base")]), pre);
        const f = XK.formulaBar("Sequence: " + s.length + (c.kind === "RNA" ? " nt" : " bp") + ", GC = " + (s.G + s.C) + "/" + s.length + " = " + s.gc.toFixed(1) + "%");
        if (f) results.appendChild(f);
        const blast = XK.seq.blastButton(c.seq);
        if (blast) results.appendChild(blast);
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card sc-input" }, [
          seqField.el, status,
          h("div", { class: "tk-r" }, [strandField.el, frameField.el]),
          h("div", { class: "tk-r" }, [h("button", { class: "btn", type: "button", onclick: () => { seqField.input.value = ""; run(); } }, "Clear")]),
          alertsEl, results, pairOut
        ]),
        h("div", { class: "card" }, [
          h("h3", {}, "How it is calculated"),
          h("p", {}, "Pairs are A\u2013T (A\u2013U in RNA) and G\u2013C. The complement is shown 3\u2032\u21925\u2032; the reverse complement is the complement read 5\u2032\u21923\u2032. mRNA from a coding strand is the same sequence with U for T; from a template strand it is the reverse complement. First-strand cDNA from the mRNA is its reverse complement. Degenerate IUPAC bases are kept and complemented by the IUPAC rule."),
          h("p", { class: "hint" }, "Scope: sequence rules on the standard genetic code. It does not find genes, introns or promoters, and the pairing view is the complement rule drawn out, not a folded structure.")
        ])
      ]));
      if (XK.tourContent) root.appendChild(XK.tourContent.methodsEl(XK.tourContent.SC_METHODS));
      run();
    }
  });
})(window.XK);
