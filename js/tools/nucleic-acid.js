/* Nucleic acid quantification (A260) and mass <-> moles <-> copies. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, layout, compute } = XK.ui;
  const U = XK.units, N = XK.nucleic;

  XK.registerTool({
    id: "nucleic-acid", title: "DNA & RNA quantity", symbol: "Na", category: "Cloning & Sequences",
    summary: "Concentration from A260 with purity checks, and mass ↔ moles ↔ copy number.",
    keywords: "a260 nanodrop qubit picogreen fluorometer dna rna concentration absorbance concentration purity 260/280 260/230 copy number pmol ng moles plasmid",
    render(root) {
      // ---- A260 ----
      const upd1 = () => runA();
      const kind = selectField({ label: "Sample type", value: "dsDNA", onChange: upd1, options: [
        { value: "dsDNA", label: "Double-stranded DNA (50 ng/µL per A260)" },
        { value: "ssDNA", label: "Single-stranded DNA (33 ng/µL per A260)" },
        { value: "RNA", label: "RNA (40 ng/µL per A260)" }] });
      const a260 = numberField({ label: "A260", value: "0.25", hint: "1 cm path (NanoDrop values are already normalized)", onChange: upd1 });
      const a280 = numberField({ label: "A280 (optional)", value: "0.135", onChange: upd1 });
      const a230 = numberField({ label: "A230 (optional)", value: "0.12", onChange: upd1 });
      const dil = numberField({ label: "Dilution factor", value: "1", hint: "e.g. 2 µL sample in 98 µL water = 50", onChange: upd1 });
      root.appendChild(h("h3", { class: "section-title" }, "Concentration from absorbance"));
      const resA = layout(root, { inputs: [kind.el, a260.el, h("div", { class: "row-2" }, a280.el, a230.el), dil.el] });
      function runA() {
        compute(resA, () => {
          if (isNaN(a260.value())) return { empty: "Enter the A260 reading." };
          const k = kind.value();
          const conc = N.a260Concentration({ a260: a260.value(), factor: N.A260_FACTOR[k], dilution: isNaN(dil.value()) ? 1 : dil.value() });
          const rows = [];
          const r1 = a260.value() / a280.value(), r2 = a260.value() / a230.value();
          if (isFinite(r1) && a280.value() > 0) rows.push(["260/280", U.fmt(r1, 3) + " · " + N.purityNote(k, r1, "260/280")]);
          if (isFinite(r2) && a230.value() > 0) rows.push(["260/230", U.fmt(r2, 3) + " · " + N.purityNote(k, r2, "260/230")]);
          rows.push(["Same as", U.fmt(conc, 4) + " µg/mL"]);
          const a = a260.value(), dilution = isNaN(dil.value()) ? 1 : dil.value();
          const alerts = [];
          // Beer's law holds over a limited absorbance range on these instruments. Outside it the
          // reading is still a number and no longer a concentration.
          if (a > 0 && a < 0.05) alerts.push({ level: "err",
            text: "A260 of " + U.fmt(a, 3) + " is below 0.05, where the reading is mostly instrument noise. "
              + "The figure below is not a measurement - use a fluorometric assay (Qubit or PicoGreen), which reads "
              + "two orders of magnitude lower." });
          else if (a > 1.5) alerts.push({ level: "err",
            text: "A260 of " + U.fmt(a, 3) + " is above 1.5, beyond the linear range of most spectrophotometers, so the "
              + "true concentration is higher than this. Dilute and read again rather than scaling this figure up." });
          alerts.push(...XK.benchAlerts.purity(r1, r2, k === "RNA" ? "rna" : "dna"));

          return { primary: { label: "Concentration", value: U.fmt(conc, 4) + " ng/µL" }, rows,
            formula: "Concentration = A260 " + U.fmt(a, 4) + " x " + N.A260_FACTOR[k] + " ng/uL per A260 ("
              + k + ") x dilution " + U.fmt(dilution) + " = " + U.fmt(conc, 4) + " ng/uL",
            alerts,
            note: chainNote(conc, null) };
        });
      }
      /** A measured ng/µL is what a ligation or a copy number asks for next, so offer to carry it across. */
      function chainNote(conc, text) {
        const base = () => XK.pipeData.fromNucleicAcid({ conc, length: len.value(), kind: kind.value() });
        if (!base()) return text;
        const row = XK.pipeSendRow([
          { target: "ligation", label: "Ligation", build: base },
          { target: "copy-number", label: "Copy number", build: base }]);
        return h("span", null, text ? text + " " : "", row);
      }

      // ---- mass / moles / copies ----
      const upd2 = () => runM();
      const kind2 = selectField({ label: "Molecule", value: "dsDNA", onChange: upd2, options: [
        { value: "dsDNA", label: "Double-stranded DNA (length in bp)" }, { value: "ssDNA", label: "Single-stranded DNA (length in nt)" },
        { value: "RNA", label: "Single-stranded RNA (length in nt)" }] });
      const len = numberField({ label: "Length", value: "5000", units: { "bp / nt": 1 }, hint: "e.g. a 5 kb plasmid", onChange: upd2 });
      const mass = numberField({ label: "Mass", value: "1", units: U.MASS, unit: "µg", placeholder: "or enter moles below", onChange: upd2 });
      const moles = numberField({ label: "Moles", value: "", units: U.AMOUNT, unit: "pmol", placeholder: "or enter mass above", onChange: upd2 });
      root.appendChild(h("h3", { class: "section-title" }, "Mass, moles and copies"));
      const resM = layout(root, {
        inputs: [kind2.el, len.el, mass.el, moles.el],
        method: "<p><b>A260</b>: concentration (ng/µL) = A260 × factor × dilution, with factor 50 (dsDNA), 33 (ssDNA) or 40 (RNA).</p>" +
          "<p><b>Molecular weight</b> (average, as in common biochemistry calculators): dsDNA = bp × 617.96 + 36.04; " +
          "ssDNA = nt × 308.97 + 18.02; ssRNA = nt × 320.5 + 159.0 g/mol. Moles = mass ÷ MW; copies = moles × 6.022 &times; 10<sup>23</sup>.</p>",
      });
      function runM() {
        compute(resM, () => {
          if (isNaN(len.value())) return { empty: "Enter the length." };
          const useMass = !isNaN(mass.value());
          if (!useMass && isNaN(moles.value())) return { empty: "Enter a mass or an amount in moles." };
          const r = useMass ? N.massToMoles(kind2.value(), len.value(), mass.base()) : N.molesToMass(kind2.value(), len.value(), moles.base());
          const mol = useMass ? r.mol : moles.base();
          return {
            primary: useMass ? { label: "Amount", value: U.best(mol, U.AMOUNT).text } : { label: "Mass", value: U.best(r.mass, U.MASS).text },
            rows: [["Copies (molecules)", U.fmt(r.copies, 4)], ["Molecular weight", U.fmt(r.mw, 6) + " g/mol"]],
            note: useMass && !isNaN(moles.value()) ? "Mass is used; clear it to calculate from moles." : null,
          };
        });
      }
      runA(); runM();
    },
  });
})(window.XK);
