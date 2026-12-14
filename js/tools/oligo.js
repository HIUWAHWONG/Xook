/* Oligo analyzer: length, GC %, Tm, molecular weight, reverse complement. */
(function (LK) {
  "use strict";
  const { h, numberField, textArea, layout, compute } = LK.ui;
  const U = LK.units, N = LK.nucleic;

  LK.registerTool({
    id: "oligo", title: "Primer & oligo", symbol: "Ol", category: "Cloning & PCR",
    summary: "Tm, GC content, molecular weight and reverse complement of a DNA oligo.",
    keywords: "primer tm melting temperature gc content reverse complement oligo sequence nearest neighbor mw",
    render(root) {
      const upd = () => run();
      const seq = textArea({ label: "Sequence (5' → 3')", value: "AGCGGATAACAATTTCACACAGG", rows: 3,
        placeholder: "Paste a sequence; spaces, numbers and FASTA headers are ignored", onChange: upd });
      const oligo = numberField({ label: "Oligo concentration", value: "250", units: { nM: 1 }, onChange: upd });
      const na = numberField({ label: "Na+ (monovalent salt)", value: "50", units: { mM: 1 }, onChange: upd });
      const result = layout(root, {
        inputs: [seq.el, h("div", { class: "row-2" }, oligo.el, na.el)],
        method: "<p><b>Tm</b>: nearest-neighbor model with the SantaLucia (1998) unified parameters and the SantaLucia salt " +
          "correction ΔS + 0.368·(N−1)·ln[Na<sup>+</sup>]; Tm = ΔH / (ΔS + R·ln(C/4)) − 273.15 for two non-complementary strands at C each. " +
          "Values are checked against Biopython's <code>Tm_NN</code>. Mg<sup>2+</sup> and dNTPs in a PCR buffer raise the real Tm; compare primers " +
          "with each other under the same settings.</p><p><b>Basic Tm</b> (Wallace rule): 2·(A+T) + 4·(G+C), for short oligos only.</p>" +
          "<p><b>Molecular weight</b>: unmodified single-stranded DNA with a 5'-OH: " +
          "A×313.21 + T×304.2 + C×289.18 + G×329.21 − 61.96 g/mol.</p>",
      });
      function run() {
        compute(result, () => {
          const s = N.clean(seq.value());
          if (!s.length) return { empty: "Paste a sequence to analyze it." };
          const bad = N.invalidChars(s, "ACGTRYSWKMBDHVN");
          if (bad.length) return { error: "Not a DNA sequence: unexpected letter(s) " + bad.join(", ") + "." };
          const c = N.counts(s);
          let tmText, tmNote = null;
          try {
            const t = N.tmNearestNeighbor(s, { oligoNM: oligo.value(), naMM: na.value() });
            tmText = U.fmt(t.tm, 3) + " °C";
            if (t.selfComplementary) tmNote = "This sequence is self-complementary (palindromic); it can pair with itself.";
          } catch (e) { tmText = "–"; tmNote = e.message; }
          const ok = N.invalidChars(s, "ACGT").length === 0;
          return {
            primary: { label: "Tm (nearest-neighbor)", value: tmText },
            rows: [["Length", s.length + " nt"], ["GC content", U.fmt(N.gcPercent(s), 3) + " %"],
              ["Basic Tm (Wallace)", !ok ? "–" : s.length < 14 ? N.tmWallace(s) + " °C" : "for oligos under 14 nt"],
              ["Molecular weight", ok ? U.fmt(N.oligoMW(s), 6) + " g/mol" : "–"],
              ["Bases", "A " + c.A + " · C " + c.C + " · G " + c.G + " · T " + c.T + (c.other ? " · other " + c.other : "")],
              ["Reverse complement", h("code", { class: "seq" }, N.reverseComplement(s))],
              ["Complement", h("code", { class: "seq" }, N.complement(s))]],
            note: tmNote,
          };
        });
      }
      run();
    },
  });
})(window.LK);
