/* CRISPR-Cas9 (SpCas9 NGG) sgRNA Guide Finder & Quality Scorer. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const COMP = { A: "T", T: "A", C: "G", G: "C" };
  function rc(s) {
    let r = "";
    for (let i = s.length - 1; i >= 0; i--) r += COMP[s[i]] || "N";
    return r;
  }

  function scoreGuide(g20) {
    let score = 50;
    const gc = ((g20.match(/[GC]/g) || []).length / 20) * 100;
    if (gc >= 40 && gc <= 70) score += 25;
    else if (gc >= 30 && gc <= 80) score += 10;
    else score -= 20;

    if (g20[19] === "G") score += 15;
    if (g20[19] === "C") score += 5;
    if (g20[19] === "T") score -= 10;
    if (g20.includes("TTTT")) score -= 35;
    return { score: Math.max(0, Math.min(100, score)), gc };
  }

  XK.registerTool({
    id: "crispr",
    title: "CRISPR sgRNA finder",
    symbol: "Cr",
    category: "Sequences",
    summary: "Scan DNA sequences for SpCas9 (5'-NGG) sgRNA targets on both strands with GC% and efficiency heuristics.",
    keywords: "crispr cas9 sgrna grna pam ngg guide design knockout cloning",
    render(root) {
      const T = XK.ui.theme();
      const seqBox = h("textarea", {
        class: "tk-ta",
        placeholder: "Paste target exon DNA sequence (FASTA supported)...",
        value: ">Target_Exon\nATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAACGGCCACAAGTTCAGCGTGTCCGGCGAGGGCGAGGGCGATGCCACCTACGGCAAGCTGACCCTGAAGTTCATCTGCACCACCGGCAAGCTGCCCGTGCCCTGGCCCACCCTCGTGACCACCCTGACCTACGGCGTGCAGTGCTTCAGCCGCTACCCCGACCACATGAAGCAGCACGACTTCTTCAAGTCCGCCATGCCCGAAGGCTACGTCCAGGAGCGCACCATCTTCTTCAAGGACGACGGCAACTACAAGACCCGCGCCGAGGTGAAGTTCGAGGGCGACACCCTGGTGAACCGCATCGAGCTGAAGGGCATCGACTTCAAGGAGGACGGCAACATCCTGGGGCACAAGCTGGAGTACAACTACAACAGCCACAACGTCTATATCATGGCCGACAAGCAGAAGAACGGCATCAAGGTGAACTTCAAGATCCGCCACAACATCGAGGACGGCAGCGTGCAGCTCGCCGACCACTACCAGCAGAACACCCCCATCGGCGACGGCCCCGTGCTGCTGCCCGACAACCACTACCTGAGCACCCAGTCCGCCCTGAGCAAAGACCCCAACGAGAAGCGCGATCACATGGTCCTGCTGGAGTTCGTGACCGCCGCCGGGATCACTCTCGGCATGGACGAGCTGTACAAGTAA",
        oninput: () => run()
      });
      const outDiv = h("div");
      const seqStatus = XK.seq.statusEl();

      function run() {
        XK.seq.update(seqStatus, seqBox.value, { alphabet: "ACGT" });
        const cleaned = XK.seqClean(seqBox.value, { alphabet: "ACGT" });
        const seq = cleaned.seq;
        outDiv.innerHTML = "";
        const cEl = XK.benchAlerts(cleaned.alerts);
        if (cEl) outDiv.appendChild(cEl);
        // Returning silently left the user looking at an empty panel with no idea why.
        if (!seq.length) return;
        if (seq.length < 23) {
          outDiv.appendChild(h("p", { class: "muted" }, "A guide plus its PAM is 23 bases, so there is nothing to "
            + "search in " + seq.length + ". Paste a longer target."));
          return;
        }

        const hits = [];
        for (let i = 0; i <= seq.length - 23; i++) {
          const win = seq.slice(i, i + 23);
          if (win[21] === "G" && win[22] === "G") {
            const g20 = win.slice(0, 20);
            const st = scoreGuide(g20);
            hits.push({ pos: i + 1, strand: "+", g20, pam: win.slice(20), gc: st.gc, score: st.score, warn: g20.includes("TTTT") ? "Poly-T" : "OK" });
          }
          const rcWin = rc(win);
          if (rcWin[21] === "G" && rcWin[22] === "G") {
            const g20 = rcWin.slice(0, 20);
            const st = scoreGuide(g20);
            hits.push({ pos: i + 1, strand: "-", g20, pam: rcWin.slice(20), gc: st.gc, score: st.score, warn: g20.includes("TTTT") ? "Poly-T" : "OK" });
          }
        }
        hits.sort((a, b) => b.score - a.score);

        if (!hits.length) {
          outDiv.appendChild(h("p", { class: "muted" }, "No NGG PAM in " + seq.length + " bases on either strand. "
            + "SpCas9 needs one, so either the target has none or the sequence pasted is not the region you meant."));
          return;
        }
        const top = hits[0];
        const fEl = XK.formulaBar("Top guide: " + top.g20 + " + PAM " + top.pam + " at " + top.pos + " ("
          + top.strand + " strand), GC " + top.gc.toFixed(0) + "%, score " + top.score
          + " of " + hits.length + " NGG sites in " + seq.length + " bp");
        const gcAlerts = [];
        if (top.gc < 40 || top.gc > 80) gcAlerts.push("The top guide is " + top.gc.toFixed(0)
          + "% GC, outside the 40-80% that cuts reliably: a lower-scoring guide in range is usually the better bet.");
        if (top.warn !== "OK") gcAlerts.push("The top guide contains a run of four or more T, which terminates "
          + "transcription from a U6 promoter. Pick one without it if the guide is to be expressed from a plasmid.");
        const gEl = XK.benchAlerts(gcAlerts);
        if (gEl) outDiv.appendChild(gEl);
        if (fEl) outDiv.appendChild(fEl);

        // Into a child of its own: innerHTML += re-serialises every sibling, which would throw away
        // the copy button's listener on the formula bar above.
        const tableWrap = h("div", {});
        outDiv.appendChild(tableWrap);
        tableWrap.innerHTML = `<div style="font-size:.86rem;font-weight:600;margin-bottom:.4rem">Found ${hits.length} SpCas9 (NGG) targets (Top 25 shown):</div>` +
          `<div style="overflow-x:auto"><table class="tk-tb"><thead><tr><th>Pos</th><th>Strand</th><th>20-nt Spacer (5'→3')</th><th>PAM</th><th>GC%</th><th>Score</th><th>Note</th><th>Send</th></tr></thead><tbody>` +
          hits.slice(0, 25).map((x, i) => `<tr><td>${x.pos}</td><td><b>${x.strand}</b></td><td><code>${x.g20}</code></td><td><b>${x.pam}</b></td><td>${x.gc.toFixed(0)}%</td><td><b>${x.score}</b></td><td style="color:${x.warn === "OK" ? T.good : T.bad}">${x.warn}</td><td><button type="button" class="btn ce-send" data-i="${i}" title="Open the Sanger CRISPR editing analyzer with this guide">Send to → crispr-edit</button></td></tr>`).join("") +
          `</tbody></table></div>`;
        // Hand one guide to the Sanger editing analyzer (XK.sendTo); listeners are attached after the table is built.
        tableWrap.querySelectorAll(".ce-send").forEach((btn) => btn.addEventListener("click", () => {
          const hit = hits[Number(btn.dataset.i)];
          const payload = XK.pipeData.fromGuide({ guide: hit.g20, pam: hit.pam, strand: hit.strand, pos: hit.pos });
          if (payload) XK.sendTo("crispr-edit", payload);
        }));
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          seqBox,
          seqStatus,
          h("div", { class: "tk-r" }, [h("button", { class: "btn", type: "button", onclick: () => run() }, "Design sgRNAs")]),
          outDiv
        ])
      ]));
      run();
    }
  });
})(window.XK);
