/* Restriction digest: compact two-column workbench with a cut map, a mini agarose gel, a fragment table and the reaction mix. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, workbench, pills, valuePills, unitPills, compute } = XK.ui;
  const U = XK.units;

  // A reproducible synthetic 3 kb plasmid-like sequence with a single EcoRI, BamHI and HindIII site; it is not a real plasmid.
  function demoSeq() {
    let x = 7, out = "";
    const fill = (n) => { for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; out += "ACGT"[(x >> 16) & 3]; } };
    fill(900); out += "GAATTC"; fill(700); out += "GGATCC"; fill(500); out += "AAGCTT"; fill(600);
    return out;
  }

  XK.registerTool({
    id: "restriction",
    title: "Restriction digest",
    symbol: "Re",
    category: "Cloning & Sequences",
    needs: ["benchdiagrams", "gel", "cloningdiagrams", "plasmidedit"],
    summary: "Find common restriction enzyme cut sites and predict linear or circular plasmid fragment sizes (bp).",
    keywords: "restriction enzyme digest cloning ecori bamhi hindiii xhoi bsai plasmid map fragments",
    render(root) {
      const D = () => XK.cloningDiagrams;
      const DEMO = demoSeq();
      const upd = () => run();
      const seqBox = h("textarea", { class: "tk-ta wb-seq", id: "rd-seq", rows: 5, spellcheck: "false", "aria-label": "DNA sequence",
        placeholder: "Paste plasmid or insert DNA sequence (FASTA supported)..." });
      seqBox.value = DEMO;
      seqBox.addEventListener("input", upd);
      const seqStatus = XK.seq.statusEl({ preset: "digest" });
      const seqLen = h("span", { class: "wb-badge", "aria-live": "polite" });
      const quick = (t, fn, title) => h("button", { type: "button", class: "wb-pill", title, onclick: fn }, t);
      const seqBar = h("div", { class: "wb-labelbar" }, [h("label", { for: "rd-seq" }, "DNA sequence"), seqLen,
        h("span", { class: "wb-quick" }, [quick("Demo", () => { seqBox.value = DEMO; run(); }, "A synthetic 3 kb plasmid-like sequence"), quick("Clear", () => { seqBox.value = ""; run(); }, "Empty the box")])]);

      // Topology: pills drive a hidden select so the Share link and saved inputs keep working.
      const topo = selectField({ label: "Topology", options: [{ value: "circular", label: "Circular DNA (Plasmid)" }, { value: "linear", label: "Linear DNA (PCR Product / Insert)" }], value: "circular", onChange: upd });
      topo.el.classList.add("wb-hidefield");
      const topoPills = pills("Topology", [{ value: "circular", label: "Circular" }, { value: "linear", label: "Linear" }], (v) => { topo.select.value = v; run(); }, "wb-topo");
      const opts = D().ENZYMES.map((e) => ({ value: e[0], label: e[0] + " (" + e[1] + ")" }));
      XK.plasmidEdit && XK.plasmidEdit.banner(root, () => ({ name: "restriction_sequence", seq: XK.seqClean(seqBox.value, { alphabet: "ACGT" }).seq, circular: topo.select.value === "circular", features: [] }), null, "restriction");
      const enz1 = selectField({ label: "Enzyme 1", options: opts, value: "EcoRI", onChange: upd });
      const enz2 = selectField({ label: "Enzyme 2 (optional)", options: [{ value: "", label: "None (single digest)" }].concat(opts), value: "BamHI", onChange: upd });
      const mass = numberField({ label: "DNA mass", value: "1", units: { ng: 1, "µg": 1000 }, unit: "µg", onChange: upd });
      const conc = numberField({ label: "DNA concentration (ng/µL)", value: "100", placeholder: "optional: calculates µL", onChange: upd });
      const vol = numberField({ label: "Reaction volume", value: "50", units: { "µL": 1 }, unit: "µL", onChange: upd });
      unitPills(mass, ["ng", "µg"]);
      const volPills = valuePills(vol, ["20", "50"], "Reaction volume", (v) => v + " µL", upd);

      const wb = workbench(root, {
        inputs: [
          h("div", { class: "wb-row wb-seqrow" }, [seqBar, seqBox, seqStatus]),
          topo.el,
          h("div", { class: "wb-row" }, [h("span", { class: "wb-rowlabel" }, "Topology"), topoPills.el]),
          h("div", { class: "row-2" }, enz1.el, enz2.el),
          h("div", { class: "row-2" }, mass.el, conc.el),
          h("div", { class: "wb-row" }, [h("span", { class: "wb-rowlabel" }, "Reaction volume"), volPills.el]),
          vol.el,
        ],
        method:
          "<p>Cut positions are the top-strand cut of each recognition site (offsets as in the cloning simulator); fragment size is the distance between consecutive cuts, " +
          "and on a circular molecule the last fragment wraps around the origin. <b>Mass %</b> is the fragment&#39;s share of the DNA, since mass is proportional to length.</p>" +
          "<p>Reaction mix: 10X buffer at one tenth of the volume, 1 &micro;L of each enzyme, DNA volume = mass &divide; concentration, water to volume. " +
          "Use the buffer and enzyme amounts your supplier recommends if they differ.</p>" +
          "<p class=\"hint\">Scope: an exact-match search for the listed recognition sites on the sequence you paste; it ignores methylation sensitivity, star activity, " +
          "star sites and incomplete digestion. BsaI is a Type IIS enzyme and cuts outside its site. The gel is a schematic from a simple mobility model, not a prediction of band positions; " +
          "an uncut supercoiled plasmid also runs faster than its size suggests. The drawing is a schematic, not to scale.</p>",
      });
      const result = wb.result;

      // The all-enzyme scan stays available below the workbench.
      const filterSel = h("select", { "aria-label": "Enzyme filter", onchange: () => scanAll() }, [
        h("option", { value: "all" }, "Show all 16 common enzymes"),
        h("option", { value: "single" }, "Single cutters only (1 site)"),
        h("option", { value: "non" }, "Non-cutters only (0 sites)"),
      ]);
      const tblArea = h("div", { class: "table-wrap" });
      const scan = h("details", { class: "card wb-scan" }, [h("summary", null, "All 16 enzymes: cut sites and fragment sizes"), h("div", { class: "tk-r" }, [filterSel]), tblArea]);
      root.appendChild(scan);

      function clean() {
        // Stripping only non-letters left stray letters in the sequence, which shifted every site
        // position after them. seqClean keeps bases and reports the rest.
        XK.seq.update(seqStatus, seqBox.value, { alphabet: "ACGT" });
        return XK.seqClean(seqBox.value, { alphabet: "ACGT" });
      }
      function scanAll() {
        const cleaned = clean(), seq = cleaned.seq, circ = topo.select.value === "circular", filt = filterSel.value;
        tblArea.textContent = "";
        if (!seq) return;
        const rows = [];
        for (const e of D().ENZYMES) {
          const c = D().cutsFor(seq, circ, e[0]);
          if (filt === "single" && c.sites.length !== 1) continue;
          if (filt === "non" && c.sites.length !== 0) continue;
          const d = D().digest(seq, circ, [e[0]]);
          rows.push(h("tr", null, [h("td", null, h("b", null, e[0])), h("td", null, h("code", null, e[1])), h("td", null, String(c.sites.length)),
            h("td", null, c.sites.join(",") || "-"), h("td", null, d.fragments.map((f) => f.size).join(",") + " bp")]));
        }
        tblArea.appendChild(h("table", { class: "tk-tb" }, [h("thead", null, h("tr", null, ["Enzyme", "Site", "Cuts", "Positions (1-based)", "Fragment Sizes"].map((t) => h("th", null, t)))), h("tbody", null, rows)]));
      }

      function run() {
        const cleaned = clean(), seq = cleaned.seq, circ = topo.select.value === "circular";
        topoPills.set(topo.select.value);
        volPills.sync();
        seqLen.textContent = seq ? D().group(seq.length) + " bp" : "";
        scanAll();
        compute(result, () => {
          const names = [enz1.select.value, enz2.select.value].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
          if (!seq) { figure(null); return { empty: "Paste a DNA sequence to find cut sites and fragment sizes." }; }
          const d = D().digest(seq, circ, names);
          figure({ digest: d, enzymes: names });
          const alerts = (XK.benchAlerts && cleaned.alerts ? [].concat(cleaned.alerts) : []);
          if (seq.length < 20) alerts.push("Only " + seq.length + " bp: most enzymes need flanking bases beyond the recognition site to cut, so a short oligo will not digest as shown.");
          const nCut = d.cuts.length;
          const sites = d.perEnzyme.map((p) => p.name + " " + p.sites.length + (p.sites.length === 1 ? " site" : " sites"));
          const missing = d.perEnzyme.filter((p) => !p.sites.length).map((p) => p.name);
          if (missing.length) alerts.push(missing.join(" and ") + (missing.length === 1 ? " has" : " have") + " no recognition site in this sequence, so it does not cut.");
          if (circ && nCut === 1) alerts.push("One cut linearises the plasmid: a single band the full length of the DNA.");
          if (d.fragments.length > 1 && d.fragments.some((f) => f.size < 100)) alerts.push("A fragment under 100 bp runs near the dye front and stains faintly; use a higher-percentage gel to see it.");

          // Reaction mix.
          const ng = mass.base(), tv = vol.value(), cc = conc.value();
          let mix = null, mixErr = null;
          try { mix = D().digestMix({ ng, totalUl: tv, conc: cc, enzymes: names }); } catch (e) { mixErr = e.message; }
          if (mix) mix.alerts.forEach((a) => alerts.push(a));
          const rowsOut = mix ? mix.rows.map((r) => [r.name, isNaN(r.ul) ? "to " + U.fmt(tv) + " µL" : U.fmt(Math.max(0, r.ul)) + " µL"]).concat([["Total", U.fmt(tv) + " µL"]]) : [];
          if (mixErr) alerts.push(mixErr);

          const lines = d.fragments.map((f, i) => [String(i + 1), D().group(f.size), f.pct.toFixed(1) + "%", d.cuts.length ? (d.circular || f.from > 0 ? f.from : "start") + " \u2192 " + (f.to >= seq.length && !circ ? "end" : f.to) : "-"]);
          const primary = names.length && nCut ? { label: names.join(" + ") + " digest of " + D().group(seq.length) + " bp", value: d.fragments.map((f) => D().group(f.size)).join(" + ") + " bp" }
            : { label: "No cut", value: D().group(seq.length) + " bp, uncut" };
          // Hand the sequence on as a vector, with the first two single cutters as its cloning enzymes.
          const singles = D().ENZYMES.map((e) => e[0]).filter((n) => D().cutsFor(seq, circ, n).sites.length === 1);
          const cloneable = singles.filter((n) => n !== "BsaI");   /* the simulator has no Type IIS model */
          return {
            primary,
            rows: rowsOut.length ? rowsOut : [["Sites", sites.join("; ")]],
            table: { head: ["#", "Size (bp)", "Mass %", "Between cuts (position)"], rows: lines },
            note: h("span", null, sites.join(" \u00b7 ") + ". ", XK.pipeSendRow([{ target: "cloning-sim", label: "In-silico cloning simulator", build: () => XK.pipeData.fromRestriction(seq, cloneable) }])),
            formula: seq.length + " bp " + (circ ? "circular" : "linear") + " sequence; " + (names.join(" + ") || "no enzyme") + " cut at "
              + (d.cuts.length ? d.cuts.join(", ") : "no position") + "; fragments " + d.fragments.map((f) => f.size).join(", ") + " bp; single cutters: "
              + (singles.length ? singles.join(", ") : "none among the listed enzymes"),
            alerts,
            methods: () => XK.methodsCite.build((cite) => [
              "The " + seq.length + " bp " + (circ ? "circular" : "linear") + " sequence was digested in silico with " + (names.join(" and ") || "no enzyme") + ", using recognition sites from a built-in table of common enzymes " + cite("roberts2015")
                + (d.cuts.length ? ", giving " + d.fragments.length + " fragment(s) of " + d.fragments.map((f) => f.size).join(", ") + " bp." : "; no cut site was found.")
                + (mix ? " The digest was planned as " + U.fmt(ng) + " ng DNA in " + U.fmt(tv) + " \u00b5L." : ""),
              "Cut positions are theoretical and ignore methylation sensitivity and star activity; the enzymes' supplier, buffer and incubation were [supplier, buffer, temperature and time].",
            ]),
          };
        });
      }
      function figure(o) { wb.diagram.innerHTML = o ? D().digestFigure(o) : XK.benchDiagrams.empty("Paste a sequence to draw the cut map and the gel."); }
      run();
    },
  });
})(window.XK);
