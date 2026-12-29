/* Primer dimers and hairpins: where two primers (or a primer and itself) stick together,
   how strongly, and whether it happens at the 3' end, which is the end that extends. */
(function (XK) {
  "use strict";
  const { h, textArea } = XK.ui;
  const N = XK.nucleic;

  /** The two strands drawn one above the other, each with its own 5'/3' labels. */
  function alignmentText(a, al) {
    const padTop = Math.max(0, -al.offset), padBottom = Math.max(0, al.offset);
    return " ".repeat(padTop) + "5'-" + a + "-3'\n"
      + " ".repeat(padTop + 3) + al.marks.map((m) => (m ? "|" : " ")).join("") + "\n"
      + " ".repeat(padBottom) + "3'-" + al.bRev + "-5'";
  }

  const verdict = (dg, threePrime) => {
    if (!isFinite(dg) || dg > -5) return { text: "fine", cls: "ok" };
    if (dg > -9) return { text: threePrime ? "watch — it is at a 3' end" : "watch", cls: "warn" };
    return { text: threePrime ? "likely a problem — 3' end" : "strong", cls: "bad" };
  };

  XK.registerTool({
    id: "dimer",
    title: "Primer dimer & hairpin",
    symbol: "Pd",
    category: "Cloning & Sequences",
    summary: "Check a primer pair for self-dimers, cross-dimers and hairpins, with the binding free energy and where it sits.",
    keywords: "primer dimer self dimer cross dimer hairpin secondary structure delta g free energy 3 prime end pcr troubleshooting no product oligoanalyzer primer design check",
    render(root) {
      const store = XK.store("dimer", { f: "ACCACAGTCCATGCCATCAC", r: "TCCACCACCCTGTTGCTGTA" });
      const st = store.data;
      const out = h("div", { class: "result" });

      const fField = textArea({ label: "Forward primer", rows: 2, value: st.f,
        onChange: () => { st.f = fField.value(); store.touch(); run(); } });
      const rField = textArea({ label: "Reverse primer (optional)", rows: 2, value: st.r,
        onChange: () => { st.r = rField.value(); store.touch(); run(); } });

      [fField, rField].forEach((f) => XK.seqTrack.mountWhenReady(f.el.querySelector("textarea"), { preset: "primer" }));
      root.appendChild(h("div", { class: "tool-grid" },
        h("section", { class: "card inputs" }, h("h2", { class: "card-title" }, "Primers"), fField.el, rField.el,
          h("p", { class: "fig-hint" }, "Written 5'→3', as you would order them.")),
        h("section", { class: "card result-card" }, h("h2", { class: "card-title" }, "Structures"), out)));
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"),
        h("div", { class: "method-body", html:
          "<p>Each primer is slid against the other (and against itself) in every register. Runs of matching base pairs are scored with the " +
          "<b>SantaLucia (1998) nearest-neighbour</b> free energies at 37 °C, plus a helix initiation term; the register with the lowest ΔG is shown.</p>" +
          "<p>A hairpin needs a stem of at least 3 bp and a loop of at least 3 nt; the loop penalty is from SantaLucia &amp; Hicks (2004).</p>" +
          "<p><b>Reading the numbers.</b> Above about −5 kcal/mol is not worth worrying about. Between −5 and −9 is worth a look. " +
          "Below −9 the structure is stable at annealing temperatures. What matters more than the number is <i>where</i> it binds: " +
          "a dimer that pairs the <b>3' ends</b> can be extended by the polymerase and turns into primer-dimer product, " +
          "while the same ΔG in the middle of the primer usually does nothing.</p>" +
          "<p>Mismatches and bulges inside a duplex are not parameterised here — runs are scored separately and a mismatch simply breaks the run, " +
          "so a structure held together by several short runs is scored more loosely than a tool like OligoAnalyzer would score it. " +
          "Use this to spot and compare candidates, not as a final thermodynamic value.</p>" })));


      function section(title, body) { return h("div", { class: "dimer-block" }, h("h3", null, title), body); }

      function report(title, al, a) {
        if (!al) return section(title, h("p", { class: "muted" }, "Nothing that pairs."));
        const v = verdict(al.dg, al.threePrimeA || al.threePrimeB);
        return section(title, [
          h("p", { class: "dimer-dg " + v.cls }, "ΔG " + al.dg.toFixed(1) + " kcal/mol — " + v.text),
          h("pre", { class: "dimer-align" }, alignmentText(a, al)),
        ]);
      }

      function run() {
        out.innerHTML = "";
        // The local clean() dropped anything that was not ACGT without a word, so a paste with a
        // header or an ambiguity code quietly became a different primer.
        const cf = XK.seqClean(st.f, { alphabet: "ACGT" }), cr = XK.seqClean(st.r, { alphabet: "ACGT" });
        const f = cf.seq, r = cr.seq;
        if (f.length < 6) { out.appendChild(h("p", { class: "muted" }, "Paste a primer of at least six bases (A, C, G, T).")); return; }
        const blocks = [];
        // Tm matters here as much as the secondary structure: a pair that cannot share an annealing
        // temperature will give non-specific product whatever its dimer energies look like.
        const tmOf = (x) => (x.length >= 14 ? N.tmNearestNeighbor(x, {}).tm : NaN);
        let tmAlerts = [];
        try {
          tmAlerts = XK.benchAlerts.tm([["The forward primer", tmOf(f)]].concat(r.length >= 6 ? [["The reverse primer", tmOf(r)]] : []));
        } catch (e) { /* a sequence the Tm model will not take; the dimer report still stands */ }
        const aEl = XK.benchAlerts([].concat(tmAlerts, cf.alerts, r.length ? cr.alerts : []));
        if (aEl) out.appendChild(aEl);
        blocks.push(report("Forward self-dimer", N.dimer(f, f), f));
        const hpF = N.hairpin(f);
        blocks.push(section("Forward hairpin", hpF
          ? [h("p", { class: "dimer-dg " + verdict(hpF.dg, false).cls }, "ΔG " + hpF.dg.toFixed(1) + " kcal/mol — " + verdict(hpF.dg, false).text),
            h("p", { class: "fig-hint" }, `${hpF.stem} bp stem, ${hpF.loop} nt loop, bases ${hpF.start + 1}–${hpF.end + 1}`)]
          : h("p", { class: "muted" }, "No hairpin with a 3 bp stem.")));
        if (r.length >= 6) {
          blocks.push(report("Reverse self-dimer", N.dimer(r, r), r));
          const hpR = N.hairpin(r);
          blocks.push(section("Reverse hairpin", hpR
            ? [h("p", { class: "dimer-dg " + verdict(hpR.dg, false).cls }, "ΔG " + hpR.dg.toFixed(1) + " kcal/mol — " + verdict(hpR.dg, false).text),
              h("p", { class: "fig-hint" }, `${hpR.stem} bp stem, ${hpR.loop} nt loop, bases ${hpR.start + 1}–${hpR.end + 1}`)]
            : h("p", { class: "muted" }, "No hairpin with a 3 bp stem.")));
          blocks.push(report("Cross-dimer (forward + reverse)", N.dimer(f, r), f));
        }
        blocks.forEach((b) => out.appendChild(b));
        const worst = Math.min(...[N.dimer(f, f), r.length >= 6 ? N.dimer(f, r) : null, r.length >= 6 ? N.dimer(r, r) : null]
          .filter(Boolean).map((x) => x.dg));
        // One plain-text line for the notebook entry, with the same figures as the report above.
        const dgOf = (x) => (x ? x.dg.toFixed(1) : "n/a");
        const fBar = XK.formulaBar("Worst dG (37 C, SantaLucia 1998) = " + worst.toFixed(1) + " kcal/mol; fwd self-dimer "
          + dgOf(N.dimer(f, f)) + ", fwd hairpin " + (hpF ? hpF.dg.toFixed(1) : "none")
          + (r.length >= 6 ? ", rev self-dimer " + dgOf(N.dimer(r, r)) + ", cross-dimer " + dgOf(N.dimer(f, r)) : ""));
        if (fBar) out.appendChild(fBar);
        out.appendChild(h("p", { class: "note" }, worst > -5
          ? "Nothing here should stop the reaction. If the PCR still fails, look at the annealing temperature and the template."
          : "If you see a bright band under about 100 bp on the gel, this is the usual cause. Redesign the end that pairs, or move the primer a few bases along the template."));
      }
      run();
    },
  });
})(window.XK);
