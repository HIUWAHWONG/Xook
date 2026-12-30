/* CRISPR sgRNA finder: SpCas9 (5'-NGG) and Cas12a (5'-TTTV) sites on both strands, a rule-of-thumb on-target score,
   a mismatch specificity within the pasted sequence, and annealed cloning oligos. The maths is in js/lib/crispr-guide.js. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const G = XK.crisprGuide, E = XK.crisprEdit;

  XK.registerTool({
    id: "crispr",
    title: "CRISPR sgRNA finder",
    symbol: "Cr",
    category: "Cloning & Sequences",
    needs: ["crisprcalc", "crisprguide"],
    summary: "Scan DNA for SpCas9 (5'-NGG) or Cas12a (5'-TTTV) guide targets on both strands, with GC%, on-target and mismatch scores and cloning oligos.",
    keywords: "crispr cas9 cas12a sgrna grna pam ngg tttv guide design knockout cloning oligo bbsi bsmbi off-target mismatch",
    render(root) {
      const T = XK.ui.theme();
      const seqBox = h("textarea", {
        class: "tk-ta cr-seq",
        placeholder: "Paste target exon DNA sequence (FASTA supported)...",
        value: ">Target_Exon\nATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAACGGCCACAAGTTCAGCGTGTCCGGCGAGGGCGAGGGCGATGCCACCTACGGCAAGCTGACCCTGAAGTTCATCTGCACCACCGGCAAGCTGCCCGTGCCCTGGCCCACCCTCGTGACCACCCTGACCTACGGCGTGCAGTGCTTCAGCCGCTACCCCGACCACATGAAGCAGCACGACTTCTTCAAGTCCGCCATGCCCGAAGGCTACGTCCAGGAGCGCACCATCTTCTTCAAGGACGACGGCAACTACAAGACCCGCGCCGAGGTGAAGTTCGAGGGCGACACCCTGGTGAACCGCATCGAGCTGAAGGGCATCGACTTCAAGGAGGACGGCAACATCCTGGGGCACAAGCTGGAGTACAACTACAACAGCCACAACGTCTATATCATGGCCGACAAGCAGAAGAACGGCATCAAGGTGAACTTCAAGATCCGCCACAACATCGAGGACGGCAGCGTGCAGCTCGCCGACCACTACCAGCAGAACACCCCCATCGGCGACGGCCCCGTGCTGCTGCCCGACAACCACTACCTGAGCACCCAGTCCGCCCTGAGCAAAGACCCCAACGAGAAGCGCGATCACATGGTCCTGCTGGAGTTCGTGACCGCCGCCGGGATCACTCTCGGCATGGACGAGCTGTACAAGTAA",
        oninput: () => run()
      });
      const nucSel = h("select", { class: "cr-nuclease", "aria-label": "Nuclease" },
        Object.keys(G.NUCLEASES).map((k) => h("option", { value: k }, G.NUCLEASES[k].label)));
      nucSel.addEventListener("change", () => run());
      const enzSel = h("select", { "aria-label": "Cloning enzyme" },
        h("option", { value: "BbsI" }, "BbsI (e.g. pX330-style vectors)"), h("option", { value: "BsmBI" }, "BsmBI (e.g. lentiviral U6 vectors)"));
      const outDiv = h("div", { class: "cr-results" });
      const oligoDiv = h("div", { class: "cr-oligos" });
            let hits = [], sel = 0, hover = -1, seqText = "";
      // Sequence map: badges only for the top 3 ranked guides, the selected row and the hovered row.
      function guideTags() {
        const idx = [0, 1, 2, sel, hover].filter((i, k, a) => i >= 0 && i < hits.length && a.indexOf(i) === k);
        return idx.map((i) => {
          const x = hits[i], len = x.spacer.length + x.pam.length, s0 = x.pos - 1;
          const cut = x.nuclease === "cas12a" ? null : (x.strand === "-" ? s0 + 6 : s0 + 17);
          return { s: s0, e: s0 + len, label: "#" + (i + 1), cls: "guide", key: i, active: i === sel || i === hover,
            cuts: cut === null ? undefined : [{ b: cut, strand: "top" }],
            title: "Guide #" + (i + 1) + ": " + x.spacer + " + PAM " + x.pam + " (" + x.strand + " strand), score " + x.score };
        });
      }
      const seqStatus = XK.seq.statusEl({ preset: "crispr", alphabet: "ACGT", annotate: false, tags: guideTags, onPick: (k) => pickRow(+k, false) });
      const refreshTrack = () => { if (seqBox._sqTrack) seqBox._sqTrack.refresh(); };
      function pickRow(i, fromTable) {
        if (!hits[i]) return;
        sel = i;
        outDiv.querySelectorAll(".cr-row").forEach((r, k) => r.classList.toggle("is-sel", k === i));
        drawOligos(); refreshTrack();
        const x = hits[i], tr = seqBox._sqTrack;
        if (fromTable && tr) tr.select(x.pos - 1, x.pos - 1 + x.spacer.length + x.pam.length);
      }

      function copyBtn(label, text) {
        const b = h("button", { type: "button", class: "btn" }, label);
        b.addEventListener("click", () => {
          const done = () => { b.textContent = "Copied"; setTimeout(() => { b.textContent = label; }, 1200); };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => {});
          else done();
        });
        return b;
      }
      function csvOf(o) {
        return "Name,Sequence_5to3\nsg_" + o.guide.slice(0, 8) + "_F," + o.forward + "\nsg_" + o.guide.slice(0, 8) + "_R," + o.reverse + "\n";
      }
      function drawOligos() {
        oligoDiv.textContent = "";
        const hit = hits[sel];
        if (!hit) return;
        const o = E.cloningOligos(hit.spacer, enzSel.value);
        oligoDiv.appendChild(h("h3", null, "Annealed cloning oligos"));
        oligoDiv.appendChild(h("p", { class: "note" }, "Guide " + hit.spacer + " (" + hit.strand + " strand, position " + hit.pos + "). Both enzymes use CACC / AAAC overhangs on common U6 vectors; "
          + (o.addedG ? "a 5\u2032 G (and the matching C) was added because the spacer does not start with G." : "the spacer already starts with G, so no extra base is added.")
          + " Check your vector map for its own overhangs, and open it with " + o.enzyme + "."));
        oligoDiv.appendChild(h("table", { class: "tk-table" }, h("tbody", null,
          h("tr", null, h("th", null, "Forward"), h("td", null, h("code", null, "5\u2032-" + o.forward + "-3\u2032"))),
          h("tr", null, h("th", null, "Reverse"), h("td", null, h("code", null, "5\u2032-" + o.reverse + "-3\u2032"))))));
        const dl = h("button", { type: "button", class: "btn" }, "Download oligos (.csv)");
        dl.addEventListener("click", () => {
          const url = URL.createObjectURL(new Blob([csvOf(o)], { type: "text/csv" }));
          const a = h("a", { href: url, download: "sgrna-oligos.csv" }); document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
        });
        oligoDiv.appendChild(h("p", { class: "tally-actions" }, copyBtn("Copy forward", o.forward), copyBtn("Copy reverse", o.reverse),
          copyBtn("Copy both", o.forward + "\n" + o.reverse), dl));
      }
      enzSel.addEventListener("change", drawOligos);

      function run() {
        XK.seq.update(seqStatus, seqBox.value, { alphabet: "ACGT" });
        const cleaned = XK.seqClean(seqBox.value, { alphabet: "ACGT" });
        const seq = cleaned.seq;
        const nz = G.NUCLEASES[nucSel.value];
        outDiv.textContent = ""; oligoDiv.textContent = ""; hits = []; sel = 0; hover = -1; seqText = seq;
        const cEl = XK.benchAlerts(cleaned.alerts);
        if (cEl) outDiv.appendChild(cEl);
        // Returning silently left the user looking at an empty panel with no idea why.
        if (!seq.length) return;
        const need = G.SPACER + nz.pamLen;
        if (seq.length < need) {
          outDiv.appendChild(h("p", { class: "muted" }, "A guide plus its PAM is " + need + " bases, so there is nothing to search in " + seq.length + ". Paste a longer target."));
          return;
        }
        hits = G.findSites(seq, nz.id);
        hits.forEach((x) => { const o = G.offTargets(seq, x); x.spec = o.specificity; x.similar = o.sites.length; });
        // Best on-target score first; ties go to the more specific guide.
        hits.sort((a, b) => b.score - a.score || (b.spec || 0) - (a.spec || 0));
        if (!hits.length) {
          outDiv.appendChild(h("p", { class: "muted" }, "No " + nz.pamLabel + " PAM in " + seq.length + " bases on either strand. "
            + "This nuclease needs one, so either the target has none or the sequence pasted is not the region you meant."));
          return;
        }
        const top = hits[0];
        const fEl = XK.formulaBar("Top guide: " + top.spacer + " + PAM " + top.pam + " at " + top.pos + " (" + top.strand + " strand, " + nz.label + "), GC "
          + top.gc.toFixed(0) + "%, on-target rule score " + top.score + (top.spec === null ? "" : ", specificity within the sequence " + top.spec.toFixed(0))
          + "; " + hits.length + " sites in " + seq.length + " bp");
        const gcAlerts = [];
        if (top.gc < 40 || top.gc > 80) gcAlerts.push("The top guide is " + top.gc.toFixed(0) + "% GC, outside the 40-80% that cuts reliably: a lower-scoring guide in range is usually the better bet.");
        if (top.polyT) gcAlerts.push("The top guide contains a run of four or more T, which terminates transcription from a U6 promoter. Pick one without it if the guide is to be expressed from a plasmid.");
        const gEl = XK.benchAlerts(gcAlerts);
        if (gEl) outDiv.appendChild(gEl);
        if (fEl) outDiv.appendChild(fEl);

        outDiv.appendChild(h("p", { class: "cr-count" }, "Found " + hits.length + " " + nz.label + " targets (top 25 shown). Click a row to build its cloning oligos."));
        const rows = hits.slice(0, 25).map((x, i) => {
          const send = h("button", { type: "button", class: "btn btn-arrow ce-send", title: "Open the Sanger CRISPR editing analyzer with this guide" }, "Send to crispr-edit");
          send.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const payload = XK.pipeData.fromGuide({ guide: x.spacer, pam: x.pam, strand: x.strand, pos: x.pos });
            if (payload) XK.sendTo("crispr-edit", payload);
          });
          const tr = h("tr", { class: i === 0 ? "cr-row is-sel" : "cr-row", style: "cursor:pointer" },
            h("td", null, String(x.pos)), h("td", null, h("b", null, x.strand)), h("td", null, h("code", null, x.spacer)), h("td", null, h("b", null, x.pam)),
            h("td", null, x.gc.toFixed(0) + "%"), h("td", null, h("b", null, String(x.score))),
            h("td", { title: "Other NGG sites in the pasted sequence with 1-4 mismatches" }, x.spec === null ? "n/a" : x.spec.toFixed(0) + (x.similar ? " (" + x.similar + ")" : "")),
            h("td", { style: "color:" + (x.polyT ? T.bad : T.good) }, x.polyT ? "Poly-T" : "OK"), h("td", null, send));
          tr.addEventListener("click", () => pickRow(i, true));
          tr.addEventListener("mouseenter", () => { hover = i; refreshTrack(); });
          tr.addEventListener("mouseleave", () => { hover = -1; refreshTrack(); });
          return tr;
        });
        outDiv.appendChild(h("div", { style: "overflow-x:auto" }, h("table", { class: "tk-tb" },
          h("thead", null, h("tr", null, ["Pos", "Strand", "20-nt spacer (5\u2032\u21923\u2032)", "PAM", "GC%", "On-target (rule)", "Specificity (in sequence)", "Note", "Send"].map((t) => h("th", null, t)))),
          h("tbody", null, rows))));
        outDiv.appendChild(h("p", { class: "note" }, "Scores are a rule of thumb, not a prediction of cutting. Specificity only searches the sequence pasted here (SpCas9 only; the number of similar sites is in brackets), never a genome: check a genome-wide tool before ordering."));
        drawOligos();
        refreshTrack();
      }

      const how = h("details", { class: "card cr-how" }, h("summary", null, "How it\u2019s calculated"), XK.tourContent.methodsEl(XK.tourContent.CRISPR_METHODS));
      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          h("label", null, "Nuclease ", nucSel),
          seqBox,
          seqStatus,
          h("div", { class: "tk-r" }, [h("button", { class: "btn", type: "button", onclick: () => run() }, "Design sgRNAs"), h("label", null, "Cloning enzyme ", enzSel)]),
          outDiv, oligoDiv
        ]),
        how
      ]));
      run();
    }
  });
})(window.XK);
