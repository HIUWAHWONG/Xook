/* Restriction Enzyme Site Finder & Fragment Size Predictor. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const ENZYMES = [
    ["EcoRI", "GAATTC"], ["BamHI", "GGATCC"], ["HindIII", "AAGCTT"], ["XhoI", "CTCGAG"],
    ["NheI", "GCTAGC"], ["NotI", "GCGGCCGC"], ["XbaI", "TCTAGA"], ["SpeI", "ACTAGT"],
    ["SalI", "GTCGAC"], ["PstI", "CTGCAG"], ["KpnI", "GGTACC"], ["SacI", "GAGCTC"],
    ["NcoI", "CCATGG"], ["NdeI", "CATATG"], ["AgeI", "ACCGGT"], ["BsaI", "GGTCTC"]
  ];

  XK.registerTool({
    id: "restriction",
    title: "Restriction digest",
    symbol: "Re",
    category: "Cloning & PCR",
    summary: "Find common restriction enzyme cut sites and predict linear or circular plasmid fragment sizes (bp).",
    keywords: "restriction enzyme digest cloning ecori bamhi hindiii xhoi bsai plasmid map fragments",
    render(root) {
      const alertArea = h("div", { class: "tk-alerts" });
      const seqBox = h("textarea", {
        class: "tk-ta",
        placeholder: "Paste plasmid or insert DNA sequence (FASTA supported)...",
        value: "GCTAGCGAATTCATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGATCCGCGGCCGCTAACTCGAG",
        oninput: () => run()
      });
      const topoSel = h("select", { onchange: () => run() }, [
        h("option", { value: "circular" }, "Circular DNA (Plasmid)"),
        h("option", { value: "linear" }, "Linear DNA (PCR Product / Insert)")
      ]);
      const filterSel = h("select", { onchange: () => run() }, [
        h("option", { value: "all" }, "Show all 16 common enzymes"),
        h("option", { value: "single" }, "Single cutters only (1 site)"),
        h("option", { value: "non" }, "Non-cutters only (0 sites)")
      ]);

      const tblArea = h("div");
      const seqStatus = XK.seq.statusEl();

      let formulaHost = null;
      function run() {
        // Stripping only non-letters left stray letters in the sequence, which shifted every site
        // position after them. seqClean keeps bases and reports the rest.
        XK.seq.update(seqStatus, seqBox.value, { alphabet: "ACGT" });
        const cleaned = XK.seqClean(seqBox.value, { alphabet: "ACGT" });
        const seq = cleaned.seq;
        tblArea.innerHTML = "";
        alertArea.textContent = "";
        const aEl = XK.benchAlerts(cleaned.alerts);
        if (aEl) alertArea.appendChild(aEl);
        if (formulaHost) formulaHost.textContent = "";
        if (!seq) return;
        if (seq.length < 20) alertArea.appendChild(XK.benchAlerts(["Only " + seq.length + " bp: most enzymes need flanking bases beyond the recognition site to cut, so a short oligo will not digest as shown."]));
        const isCirc = topoSel.value === "circular";
        const filt = filterSel.value;

        const rows = [];
        for (const [name, motif] of ENZYMES) {
          const sites = [];
          const searchStr = isCirc ? seq + seq.slice(0, motif.length - 1) : seq;
          let pos = searchStr.indexOf(motif, 0);
          while (pos !== -1 && pos < seq.length) {
            sites.push(pos + 1);
            pos = searchStr.indexOf(motif, pos + 1);
          }
          if (filt === "single" && sites.length !== 1) continue;
          if (filt === "non" && sites.length !== 0) continue;

          let frags = [];
          if (sites.length === 0) {
            frags = [seq.length];
          } else if (isCirc) {
            if (sites.length === 1) frags = [seq.length];
            else {
              for (let i = 0; i < sites.length - 1; i++) frags.push(sites[i + 1] - sites[i]);
              frags.push(seq.length - sites[sites.length - 1] + sites[0]);
            }
          } else {
            const pts = [0, ...sites, seq.length];
            for (let i = 0; i < pts.length - 1; i++) if (pts[i + 1] - pts[i] > 0) frags.push(pts[i + 1] - pts[i]);
          }
          frags.sort((a, b) => b - a);
          rows.push({ name, motif, count: sites.length, sites: sites.join(",") || "-", frags: frags.join(",") + " bp" });
        }

        tblArea.innerHTML = `<div style="font-size:.85rem;font-weight:600;margin-bottom:.4rem">Sequence Length: ${seq.length} bp (${isCirc ? "Circular" : "Linear"})</div>` +
          `<table class="tk-tb"><thead><tr><th>Enzyme</th><th>Site</th><th>Cuts</th><th>Positions (1-based)</th><th>Fragment Sizes</th></tr></thead><tbody>` +
          rows.map(r => `<tr><td><b>${r.name}</b></td><td><code>${r.motif}</code></td><td>${r.count}</td><td>${r.sites}</td><td>${r.frags}</td></tr>`).join("") +
          `</tbody></table>`;
        // A notebook line naming the enzymes that cut exactly once, the usual cloning choice.
        const singles = rows.filter((r) => r.count === 1).map((r) => r.name);
        if (filt === "non") return;
        if (!formulaHost) { formulaHost = h("div", { class: "tk-formula" }); tblArea.parentNode.appendChild(formulaHost); }
        formulaHost.textContent = "";
        const fBar = XK.formulaBar(seq.length + " bp " + (isCirc ? "circular" : "linear") + " sequence; single cutters: "
          + (singles.length ? singles.join(", ") : "none among the listed enzymes"),
          [{ label: "Length", num: seq.length, unit: "bp" }, { label: "Single cutters", num: singles.length, unit: "" }]);
        if (fBar) formulaHost.appendChild(fBar);
        // Hand the sequence on as a vector, with the first two single cutters as its cloning enzymes.
        const cloneable = singles.filter((n) => n !== "BsaI")   /* the simulator has no Type IIS model */;
        formulaHost.appendChild(XK.pipeSendRow([{ target: "cloning-sim", label: "In-silico cloning simulator",
          build: () => XK.pipeData.fromRestriction(seq, cloneable) }]));
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          seqBox,
          seqStatus,
          alertArea,
          h("div", { class: "tk-r" }, [topoSel, filterSel, h("button", { class: "btn", type: "button", onclick: () => run() }, "Scan Sites")]),
          tblArea
        ])
      ]));
      run();
    }
  });
})(window.XK);
