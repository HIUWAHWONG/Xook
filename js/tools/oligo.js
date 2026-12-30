/* Oligo analyzer: length, GC %, Tm, molecular weight, reverse complement. */
(function (XK) {
  "use strict";
  const { h, numberField, textArea, layout, compute } = XK.ui;
  const U = XK.units, N = XK.nucleic;

  XK.registerTool({
    id: "oligo", title: "Primer & oligo", symbol: "Ol", category: "Cloning & Sequences",
    summary: "Tm, GC content, molecular weight and reverse complement of a DNA oligo.",
    keywords: "primer tm melting temperature gc content reverse complement oligo sequence nearest neighbor mw",
    render(root) {
      const upd = () => run();
      const seqStatus = XK.seq.statusEl({ preset: "primer" });
      const seq = textArea({ label: "Sequence (5' → 3')", value: "AGCGGATAACAATTTCACACAGG", rows: 3,
        placeholder: "Paste a sequence; spaces, numbers and FASTA headers are ignored", onChange: upd });
      const oligo = numberField({ label: "Oligo concentration", value: "250", units: { nM: 1 }, onChange: upd });
      const na = numberField({ label: "Na+ (monovalent salt)", value: "50", units: { mM: 1 }, onChange: upd });
      const result = layout(root, {
        inputs: [seq.el, seqStatus, h("div", { class: "row-2" }, oligo.el, na.el)],
        method: "<p><b>Tm</b>: nearest-neighbor model with the SantaLucia (1998) unified parameters and the SantaLucia salt " +
          "correction ΔS + 0.368·(N−1)·ln[Na<sup>+</sup>]; Tm = ΔH / (ΔS + R·ln(C/4)) − 273.15 for two non-complementary strands at C each. " +
          "Values are checked against Biopython's <code>Tm_NN</code>. Mg<sup>2+</sup> and dNTPs in a PCR buffer raise the real Tm; compare primers " +
          "with each other under the same settings.</p><p><b>Basic Tm</b> (Wallace rule): 2·(A+T) + 4·(G+C), for short oligos only.</p>" +
          "<p><b>Molecular weight</b>: unmodified single-stranded DNA with a 5'-OH: " +
          "A×313.21 + T×304.2 + C×289.18 + G×329.21 − 61.96 g/mol.</p>",
      });
      function run() {
        compute(result, () => {
          // seqClean takes the FASTA header, the viewer line numbers and the spaces off a paste and
          // says what it dropped, rather than letting any of it reach the Tm as a NaN.
          XK.seq.update(seqStatus, seq.value());
          const cleaned = XK.seqClean(seq.value());
          const s = cleaned.seq;
          if (!s.length) return { empty: "Paste a sequence to analyze it." };
          if (cleaned.invalid.length) return { error: "Not a DNA sequence: unexpected letter(s) " + cleaned.invalid.join(", ") + "." };
          const c = N.counts(s);
          let tmText, tmNote = null;
          try {
            const t = N.tmNearestNeighbor(s, { oligoNM: oligo.value(), naMM: na.value() });
            tmText = U.fmt(t.tm, 3) + " °C";
            if (t.selfComplementary) tmNote = "This sequence is self-complementary (palindromic); it can pair with itself.";
          } catch (e) { tmText = "–"; tmNote = e.message; }
          const ok = N.invalidChars(s, "ACGT").length === 0;
          const alerts = cleaned.alerts.slice();
          let formula = null;
          try {
            const t = N.tmNearestNeighbor(s, { oligoNM: oligo.value(), naMM: na.value() });
            alerts.push(...XK.benchAlerts.tm([["This oligo", t.tm]]));
            formula = "Tm = " + U.fmt(t.tm, 4) + " C for " + s.length + " nt, " + U.fmt(N.gcPercent(s), 3)
              + "% GC, at " + U.fmt(oligo.value()) + " nM oligo and " + U.fmt(na.value()) + " mM Na+ "
              + "(nearest-neighbour, SantaLucia 1998, salt-corrected)";
          } catch (e) { /* already reported through tmNote below */ }
          const methods = ok && formula ? () => XK.methodsCite.build((cite) => ["Melting temperature (Tm) of the " + s.length + "-nt oligonucleotide was calculated with the nearest-neighbor thermodynamic model using the unified parameters of SantaLucia "
            + cite("santalucia") + ", at " + U.fmt(oligo.value()) + " nM oligonucleotide and " + U.fmt(na.value()) + " mM Na+, using the SantaLucia salt correction to the entropy term. "
            + "Mg2+ and dNTPs were not included, so the value is for comparing oligos under the same conditions rather than a prediction for a PCR buffer."]) : null;
          return {
            methods,
            primary: { label: "Tm (nearest-neighbor)", value: tmText },
            formula, refs: formula ? ["santalucia"] : null,
            equation: formula ? "Tm = dH x 1000 / (dS + R ln(CT/4)) - 273.15; dS(salt) = dS + 0.368 x (N - 1) x ln[Na+]" : null,
            basis: formula ? "Two-state model for a perfectly matched DNA duplex; no Mg2+ or dNTP correction." : null,
            alerts,
            links: ok ? [XK.seq.blastLink(s)] : [],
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
})(window.XK);
