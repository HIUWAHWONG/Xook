/* DNA Reverse Complement, GC Content & 6-Frame Translation Tool. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const COMP = { A: "T", T: "A", C: "G", G: "C", U: "A", R: "Y", Y: "R", S: "S", W: "W", K: "M", M: "K", B: "V", D: "H", H: "D", V: "B", N: "N" };
  const CODONS = {
    TTT:"F",TTC:"F",TTA:"L",TTG:"L",CTT:"L",CTC:"L",CTA:"L",CTG:"L",
    ATT:"I",ATC:"I",ATA:"I",ATG:"M",GTT:"V",GTC:"V",GTA:"V",GTG:"V",
    TCT:"S",TCC:"S",TCA:"S",TCG:"S",CCT:"P",CCC:"P",CCA:"P",CCG:"P",
    ACT:"T",ACC:"T",ACA:"T",ACG:"T",GCT:"A",GCC:"A",GCA:"A",GCG:"A",
    TAT:"Y",TAC:"Y",TAA:"*",TAG:"*",CAT:"H",CAC:"H",CAA:"Q",CAG:"Q",
    AAT:"N",AAC:"N",AAA:"K",AAG:"K",GAT:"D",GAC:"D",GAA:"E",GAG:"E",
    TGT:"C",TGC:"C",TGA:"*",TGG:"W",CGT:"R",CGC:"R",CGA:"R",CGG:"R",
    AGT:"S",AGC:"S",AGA:"R",AGG:"R",GGT:"G",GGC:"G",GGA:"G",GGG:"G"
  };

  /**
   * The pasted sequence, as DNA.
   *
   * RNA is accepted and read as DNA, so a transcript can be pasted straight in. The old version
   * stripped only non-letters, which left any other letter in the sequence - and a stray letter
   * shifts every ORF boundary after it.
   */
  function cleanSeq(raw) {
    const c = XK.seqClean(raw, { alphabet: "ACGTU" });
    return { seq: c.seq.replace(/U/g, "T"), rna: /U/.test(c.seq), alerts: c.alerts };
  }

  function revComp(seq) {
    let out = "";
    for (let i = seq.length - 1; i >= 0; i--) out += COMP[seq[i]] || "N";
    return out;
  }

  function translate(seq, offset) {
    let aa = "";
    for (let i = offset; i + 3 <= seq.length; i += 3) {
      aa += CODONS[seq.slice(i, i + 3)] || "X";
    }
    return aa;
  }

  XK.registerTool({
    id: "seq-tools",
    title: "DNA reverse complement & ORF",
    symbol: "Rc",
    category: "Sequences",
    summary: "Compute reverse complement, GC%, and 6-frame amino acid translations locally in your browser.",
    keywords: "reverse complement dna sequence translate protein orf codon gc content fasta",
    render(root) {
      const inBox = h("textarea", {
        class: "tk-ta",
        placeholder: "Paste DNA/RNA sequence or FASTA format...",
        value: ">Demo_Insert\nATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAACGGCCACAAGTTCAGCGTGTCCGGCGAGGGCGAGGGCGATGCCACCTACGGCAAGCTGACCCTGAAGTTCATCTGCACCACCGGCAAGCTGCCCGTGCCCTGGCCCACCCTCGTGACCACCCTGACCTACGGCGTGCAGTGCTTCAGCCGCTACCCCGACCACATGAAGCAGCACGACTTCTTCAAGTCCGCCATGCCCGAAGGCTACGTCCAGGAGCGCACCATCTTCTTCAAGGACGACGGCAACTACAAGACCCGCGCCGAGGTGAAGTTCGAGGGCGACACCCTGGTGAACCGCATCGAGCTGAAGGGCATCGACTTCAAGGAGGACGGCAACATCCTGGGGCACAAGCTGGAGTACAACTACAACAGCCACAACGTCTATATCATGGCCGACAAGCAGAAGAACGGCATCAAGGTGAACTTCAAGATCCGCCACAACATCGAGGACGGCAGCGTGCAGCTCGCCGACCACTACCAGCAGAACACCCCCATCGGCGACGGCCCCGTGCTGCTGCCCGACAACCACTACCTGAGCACCCAGTCCGCCCTGAGCAAAGACCCCAACGAGAAGCGCGATCACATGGTCCTGCTGGAGTTCGTGACCGCCGCCGGGATCACTCTCGGCATGGACGAGCTGTACAAGTAA",
        oninput: () => run()
      });

      const seqStatus = XK.seq.statusEl();
      const statsLine = h("div", { style: "font-size:.88rem;font-weight:600" }, "");
      const outArea = h("div");

      function block(title, text) {
        const btn = h("button", { class: "btn", style: "padding:2px 7px;font-size:.74rem", type: "button", onclick: () => navigator.clipboard.writeText(text) }, "Copy");
        return h("div", {}, [
          h("div", { class: "tk-lbl" }, [h("span", {}, title), btn]),
          h("div", { class: "tk-out" }, text || "-")
        ]);
      }

      function run() {
        XK.seq.update(seqStatus, inBox.value, { alphabet: "ACGTU" });
        const cleaned = cleanSeq(inBox.value);
        const seq = cleaned.seq;
        outArea.innerHTML = "";
        const alerts = cleaned.alerts.slice();
        if (cleaned.rna) alerts.push("The sequence contains U, so it has been read as RNA and reported as DNA.");
        const aEl = XK.benchAlerts(alerts);
        if (aEl) outArea.appendChild(aEl);
        if (!seq) { statsLine.textContent = "Paste a valid nucleotide sequence above."; return; }
        const gc = ((seq.match(/[GC]/g) || []).length / seq.length) * 100;
        const rc = revComp(seq);
        statsLine.textContent = `Length: ${seq.length} bp  |  GC Content: ${gc.toFixed(1)}%`;
        const fEl = XK.formulaBar("Sequence: " + seq.length + " bp, GC = "
          + (seq.match(/[GC]/g) || []).length + "/" + seq.length + " = " + gc.toFixed(1) + "%");
        if (fEl) outArea.appendChild(fEl);

        outArea.append(
          block("Reverse Complement (5' -> 3')", rc),
          block("Forward Frame +1 Translation", translate(seq, 0)),
          block("Forward Frame +2 Translation", translate(seq, 1)),
          block("Forward Frame +3 Translation", translate(seq, 2)),
          block("Reverse Frame -1 Translation", translate(rc, 0))
        );
        const blast = XK.seq.blastButton(seq);
        if (blast) outArea.appendChild(blast);
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          inBox,
          seqStatus,
          h("div", { class: "tk-r" }, [
            h("button", { class: "btn btn btn-primary", type: "button", onclick: () => run() }, "Analyze Sequence"),
            h("button", { class: "btn", type: "button", onclick: () => { inBox.value = ""; run(); } }, "Clear")
          ]),
          statsLine,
          outArea
        ])
      ]));
      run();
    }
  });
})(window.XK);
