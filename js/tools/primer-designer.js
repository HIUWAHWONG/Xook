/* PCR and qPCR primer design over a template.

   The thermodynamics and the search are XK.nucleic.designPrimers, which is tested; this file is the
   form around it and the picture of where the primers land.

   What it does not do is specificity. Every candidate here is judged on itself — melting
   temperature, composition, what it does to itself and to its partner — and on nothing else in the
   genome it came from. A pair can be perfect by all of that and still prime in four other places.
   That check is a search against the whole genome, which is not something a browser can do, so the
   page says so plainly and points at Primer-BLAST rather than implying the job is finished. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, textArea, segmented } = XK.ui;
  const SVGNS = "http://www.w3.org/2000/svg";

  // A 500 bp stretch of ordinary sequence to open with, so the tool shows its own output.
  const SAMPLE =
    "ATGGCTAGCAAAGGAGAAGAACTTTTCACTGGAGTTGTCCCAATTCTTGTTGAATTAGATGGTGATGTTAATGGGCACAAATTTTCTGTCAGTGGAGAGG" +
    "GTGAAGGTGATGCAACATACGGAAAACTTACCCTTAAATTTATTTGCACTACTGGAAAACTACCTGTTCCATGGCCAACACTTGTCACTACTTTCTCTTA" +
    "TGGTGTTCAATGCTTTTCAAGATACCCAGATCATATGAAACGGCATGACTTTTTCAAGAGTGCCATGCCCGAAGGTTATGTACAGGAAAGAACTATATTT" +
    "TTCAAAGATGACGGGAACTACAAGACACGTGCTGAAGTCAAGTTTGAAGGTGATACCCTTGTTAATAGAATCGAGTTAAAAGGTATTGATTTTAAAGAAG" +
    "ATGGAAACATTCTTGGACACAAATTGGAATACAACTATAACTCACACAATGTATACATCATGGCAGACAAACAAAAGAATGGAATCAAAGTTAACTTCAA";

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

  function svg(tag, attrs, children) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
    for (const c of [].concat(children || [])) if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    return el;
  }

  XK.registerTool({
    id: "primer-designer",
    title: "PCR & qPCR primer designer",
    symbol: "Pd",
    category: "Cloning & Sequences",
    needs: ["plot", "figui", "plasmidedit"],
    remember: false,
    summary: "Design PCR or qPCR primer pairs over a template, with Tm, GC, dimer risk and where they land.",
    keywords: "primer design pcr qpcr real time primer3 alternative forward reverse amplicon product size tm gc clamp dimer hairpin template sequence oligo melting temperature",
    render(root) {
      const F = XK.figui, N = XK.nucleic, P = XK.plot;
      const store = XK.store("primer-designer", {
        template: SAMPLE, mode: "pcr", regionStart: "", regionEnd: "",
        lenMin: "18", lenMax: "24", tmTarget: "60", tmTol: "", gcMin: "40", gcMax: "60", clamp: true,
      });
      const st = store.data;

      const stage = h("div", { class: "fig-stage pd-stage" });
      const readout = h("div", { class: "card pd-readout" });
      const errorEl = h("p", { class: "fig-error" });
      const save = () => { store.touch(); run(); };
      const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : undefined; };

      const seqField = textArea({ label: "Template (5'→3')", value: st.template, rows: 7,
        placeholder: "Paste the sequence to amplify. FASTA headers and spaces are ignored.",
        onChange: () => { st.template = seqField.value(); save(); } });
      const seqNote = XK.seq.statusEl();
      XK.plasmidEdit && XK.plasmidEdit.banner(root, () => ({ name: "pcr_template", seq: XK.seqClean(st.template || "", { alphabet: "ACGT" }).seq, circular: false, features: [] }), null, "primer-designer");

      const modeSeg = segmented({ label: "", value: st.mode, onChange: (v) => { st.mode = v; save(); },
        options: [{ value: "pcr", label: "Standard PCR" }, { value: "qpcr", label: "qPCR" }] });

      const mk = (key, label, units, hint) => {
        const f = numberField({ label, value: st[key], units: units || undefined, hint,
          placeholder: "default", onChange: () => { st[key] = f.raw(); save(); } });
        return f;
      };
      const regionA = mk("regionStart", "Region from", null, "optional");
      const regionB = mk("regionEnd", "Region to", null, "optional");
      const lenA = mk("lenMin", "Primer length from", { nt: 1 });
      const lenB = mk("lenMax", "to", { nt: 1 });
      const tmT = mk("tmTarget", "Target Tm", { "°C": 1 });
      const tmTol = mk("tmTol", "Allowed spread", { "°C": 1 }, "blank uses the preset");
      const gcA = mk("gcMin", "GC from", { "%": 1 });
      const gcB = mk("gcMax", "to", { "%": 1 });
      const clampBox = h("div", { class: "fig-checks" },
        F.checkbox("Require a G or C at the 3' end", st.clamp, (e) => { st.clamp = e.target.checked; save(); }));

      const advanced = h("details", { class: "card fig-appearance pd-conditions" },
        h("summary", null, "Conditions"),
        h("div", { class: "fig-opts" }, lenA.el, lenB.el, tmT.el, tmTol.el, gcA.el, gcB.el, regionA.el, regionB.el),
        clampBox);

      F.frame(root, {
        controls: [
          h("section", { class: "card pd-template" }, modeSeg.el,
            h("div", { style: "margin-top:12px" }, seqField.el), seqNote),
          advanced,
        ],
        stage: [stage, F.exportBar(() => stage.firstChild, "primers"), errorEl],
        // The table is the deliverable and the sequences in it are what people read, so it gets the
        // full width under the figure rather than the narrow column beside the form.
        below: readout,
      });

      // ---------- the picture ----------
      function diagram(seq, out) {
        const W = 680, rowH = 30, top = 54, H = top + out.pairs.length * rowH + 44;
        const L = 48, R = W - 24, span = R - L;
        const x = (i) => L + (i / Math.max(1, seq.length - 1)) * span;
        const g = svg("svg", { xmlns: SVGNS, viewBox: `0 0 ${W} ${H}`, width: W, height: H,
          "font-family": "system-ui, -apple-system, 'Segoe UI', sans-serif", "font-size": 11 });
        g.appendChild(svg("rect", { width: W, height: H, fill: "#fff" }));

        // the template, with the chosen region picked out
        if (out.region.start > 1 || out.region.end < seq.length) {
          g.appendChild(svg("rect", { x: x(out.region.start - 1), y: top - 22, width: Math.max(1, x(out.region.end - 1) - x(out.region.start - 1)),
            height: 16, fill: "#e8f0ff" }));
        }
        g.appendChild(svg("line", { x1: L, x2: R, y1: top - 14, y2: top - 14, stroke: "#1d1d1f", "stroke-width": 2 }));
        for (const pos of [1, Math.round(seq.length / 2), seq.length]) {
          g.appendChild(svg("line", { x1: x(pos - 1), x2: x(pos - 1), y1: top - 14, y2: top - 8, stroke: "#8e8e93" }));
          g.appendChild(svg("text", { x: x(pos - 1), y: top - 1, "text-anchor": "middle", fill: "#6e6e73" }, String(pos)));
        }
        g.appendChild(svg("text", { x: L, y: top - 26, fill: "#6e6e73" }, `Template, ${seq.length} bp`));

        out.pairs.forEach((p, i) => {
          const y = top + 18 + i * rowH;
          const col = P.PALETTES && P.PALETTES.bright ? P.PALETTES.bright[i % P.PALETTES.bright.length] : "#0a66ff";
          const fx1 = x(p.forward.start), fx2 = x(p.forward.end);
          const rx1 = x(p.reverse.start), rx2 = x(p.reverse.end);
          g.appendChild(svg("line", { x1: fx2, x2: rx1, y1: y, y2: y, stroke: col, "stroke-width": 1, "stroke-dasharray": "3 3", opacity: 0.5 }));
          // Forward arrow, pointing right; reverse arrow, pointing left. The point is the 3' end.
          g.appendChild(svg("path", { d: `M${fx1},${y - 5}L${fx2 - 5},${y - 5}L${fx2},${y}L${fx2 - 5},${y + 5}L${fx1},${y + 5}Z`, fill: col }));
          g.appendChild(svg("path", { d: `M${rx2},${y - 5}L${rx1 + 5},${y - 5}L${rx1},${y}L${rx1 + 5},${y + 5}L${rx2},${y + 5}Z`, fill: col }));
          g.appendChild(svg("text", { x: 8, y: y + 4, fill: col, "font-weight": 600 }, String(i + 1)));
          g.appendChild(svg("text", { x: (fx2 + rx1) / 2, y: y - 9, "text-anchor": "middle", fill: "#6e6e73" }, p.product + " bp"));
        });
        g.appendChild(svg("text", { x: L, y: H - 12, fill: "#6e6e73" },
          "Arrows point 5'→3'; the point of each arrow is the 3' end, where the polymerase extends."));
        return g;
      }

      // ---------- the table ----------
      function copyBtn(text, label) {
        const b = h("button", { type: "button", class: "btn-copy" }, label);
        b.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(text); } catch (e) { /* no clipboard */ }
          const was = b.textContent; b.textContent = "Copied"; b.classList.add("ok");
          setTimeout(() => { b.textContent = was; b.classList.remove("ok"); }, 1400);
        });
        return b;
      }

      function table(out) {
        const head = ["#", "Primer", "Sequence 5'→3'", "Position", "Length", "GC", "Tm", "Product", "Dimer risk"];
        const rows = [];
        out.pairs.forEach((p, i) => {
          for (const [which, side] of [["F", p.forward], ["R", p.reverse]]) {
            rows.push(h("tr", { class: which === "F" ? "pd-first" : null },
              h("td", null, which === "F" ? String(i + 1) : ""),
              h("td", null, which === "F" ? "Forward" : "Reverse"),
              h("td", { class: "pd-seq-cell" }, h("code", { class: "pd-seq" }, side.seq), copyBtn(side.seq, "Copy")),
              h("td", null, which === "F" ? `${side.start + 1}–${side.end + 1}` : `${side.end + 1}–${side.start + 1}`),
              h("td", null, String(side.length)),
              h("td", null, side.gc.toFixed(0) + "%"),
              h("td", null, side.tm.toFixed(1) + " °C"),
              h("td", null, which === "F" ? p.product + " bp" : ""),
              h("td", null, which === "F" ? h("span", { class: "pd-risk pd-" + p.risk }, p.risk) : "")));
          }
        });
        return h("div", { class: "table-wrap" }, h("table", { class: "pd-table" },
          h("thead", null, h("tr", null, head.map((c) => h("th", null, c)))),
          h("tbody", null, rows)));
      }

      // ---------- why nothing was found ----------
      const ADVICE = {
        tm: ["the melting temperature", "Widen the allowed spread, or move the target Tm towards what this sequence can reach — an AT-rich template cannot make 60 °C in 24 bases."],
        gc: ["the GC content", "Widen the GC range. A template far from 50% GC cannot produce primers at 40–60%."],
        run: ["runs of one base", "Allow a longer run, or pick a different region: this stretch is full of homopolymers."],
        clamp: ["the 3' end", "Turn off the G/C clamp requirement, or allow more G and C in the last five bases."],
        hairpin: ["hairpins", "Allow a more stable hairpin, or choose another region — this one folds on itself."],
        selfDimer: ["self dimers", "Allow a more stable self dimer, or move the region."],
        crossDimer: ["dimers between the pair", "Allow a more stable cross dimer, or widen the product range so other partners become possible."],
        endStability: ["3' end stability", "Allow a more stable 3' end, or shorten the primers."],
      };

      function run() {
        errorEl.textContent = ""; stage.innerHTML = ""; readout.innerHTML = "";
        const cleaned = XK.seqClean(seqField.value(), { alphabet: "ACGT" });
        const seq = cleaned.seq;
        XK.seq.update(seqNote, seqField.value(), { alphabet: "ACGT" });
        if (!seq.length) { seqNote.textContent = "Paste a template to design against."; seqNote.hidden = false; }
        if (!seq.length) return;

        let out;
        try {
          out = N.designPrimers(seq, {
            mode: st.mode,
            regionStart: num(st.regionStart), regionEnd: num(st.regionEnd),
            lenMin: num(st.lenMin) || 18, lenMax: num(st.lenMax) || 24,
            tmTarget: num(st.tmTarget) === undefined ? 60 : num(st.tmTarget),
            tmTol: num(st.tmTol),
            gcMin: num(st.gcMin) === undefined ? 40 : num(st.gcMin),
            gcMax: num(st.gcMax) === undefined ? 60 : num(st.gcMax),
            requireClamp: st.clamp,
          });
        } catch (e) { errorEl.textContent = e.message; return; }

        if (!out.pairs.length) {
          const worst = Object.entries(out.rejected).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0];
          const extreme = out.templateGC < 25 || out.templateGC > 75;
          readout.appendChild(h("p", { class: "error", role: "alert" },
            "No pair meets every condition." + (worst ? " Most candidates were turned away on " + ADVICE[worst[0]][0] + "." : "")));
          const list = [];
          if (extreme) {
            list.push(`This template is ${out.templateGC.toFixed(0)}% GC, which is far enough from 50% that the usual conditions cannot be met. ` +
              "Move the target Tm towards what the sequence can reach and widen the GC range before anything else.");
          }
          if (worst) list.push(ADVICE[worst[0]][1]);
          list.push(`${out.candidates.forward} forward and ${out.candidates.reverse} reverse candidates survived; ${out.considered} pairs were in range for product length.`);
          readout.appendChild(h("ul", { class: "steps" }, list.map((t) => h("li", null, t))));
          readout.appendChild(h("div", { class: "table-wrap" }, h("table", null,
            h("thead", null, h("tr", null, h("th", null, "Turned away on"), h("th", null, "Candidates"))),
            h("tbody", null, Object.entries(out.rejected).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
              .map(([k, n]) => h("tr", null, h("td", null, ADVICE[k][0]), h("td", null, String(n))))))));
          return;
        }

        stage.appendChild(diagram(seq, out));
        readout.appendChild(table(out));
        // Hairpin, self-dimer and F x R cross-dimer energies for every listed primer, plus the bulk order sheet.
        const oligoList = [];
        out.pairs.forEach((p, i) => { oligoList.push({ name: "P" + (i + 1) + "_F", seq: p.forward.seq }, { name: "P" + (i + 1) + "_R", seq: p.reverse.seq }); });
        const diagEl = XK.seq.diagPanel(oligoList, "primer-order.csv", (a, b) => a.slice(0, -2) === b.slice(0, -2));
        diagEl.classList.add("pd-diag");
        readout.appendChild(diagEl);

        // The top pair, through the shared checks, plus whatever the paste lost. This tool writes
        // its own markup, so the components are appended rather than returned.
        const top = out.pairs[0];
        const pairAlerts = [].concat(
          XK.benchAlerts.tm([["The forward primer", top.forward.tm], ["The reverse primer", top.reverse.tm]]),
          cleaned.alerts);
        const aEl = XK.benchAlerts(pairAlerts);
        if (aEl) readout.appendChild(aEl);
        const fEl = XK.formulaBar(
          "Top pair: forward " + top.forward.seq.length + " nt, Tm " + top.forward.tm.toFixed(1) + " C, "
          + top.forward.gc.toFixed(0) + "% GC; reverse " + top.reverse.seq.length + " nt, Tm "
          + top.reverse.tm.toFixed(1) + " C, " + top.reverse.gc.toFixed(0) + "% GC; "
          + "dTm " + top.dTm.toFixed(1) + " C; product "
          + top.product + " bp (template " + seq.length + " bp, " + out.templateGC.toFixed(0) + "% GC)");
        if (fEl) readout.appendChild(fEl);

        const warn = [];
        const risky = out.pairs.filter((p) => p.risk !== "low");
        if (risky.length === out.pairs.length) {
          warn.push("Every pair here carries some dimer risk; this template does not offer a clean one. Check the top pair in the primer dimer tool before ordering.");
        }
        if (out.templateGC < 35 || out.templateGC > 65) {
          warn.push(`The template is ${out.templateGC.toFixed(0)}% GC, so these primers sit at the edge of the usual conditions. Expect to optimise the annealing temperature.`);
        }
        readout.appendChild(h("p", { class: "fig-hint", style: "margin-top:10px" },
          warn.concat([
            "Every primer here is judged on itself and on its partner, and on nothing else in the genome it came from. " +
            "A pair can look perfect and still prime in several other places. Before ordering for anything more complicated " +
            "than a plasmid, run the pair through NCBI Primer-BLAST against the right genome — that check needs the whole " +
            "genome and cannot be done in a browser.",
          ]).join(" ")));

        // Both primers of the top pair as one multi-FASTA query, so specificity can be checked in one click.
        const blast = XK.seq.blastButton([{ name: "forward", seq: top.forward.seq }, { name: "reverse", seq: top.reverse.seq }]);
        if (blast) readout.appendChild(blast);
        const links = h("p", { class: "fig-hint" },
          "Take a closer look: ",
          h("a", { href: "#/oligo" }, "Primer & oligo"), " for Tm under your own salt and primer concentrations, or ",
          h("a", { href: "#/dimer" }, "Primer dimer & hairpin"), " to see where a pair sticks together.");
        readout.appendChild(links);
        if (XK.pipeSendRow) {
          readout.appendChild((() => {
            // One primer-pair payload serves the thermocycler, the gel simulator and the ligation calculator.
            const pair = () => ({ kind: "primer-pair", tmF: top.forward.tm, tmR: top.reverse.tm, bp: top.product, units: { tmF: { dim: "temp", unit: "\u00b0C" }, tmR: { dim: "temp", unit: "\u00b0C" }, bp: { dim: "length", unit: "bp" } } });
            return XK.pipeSendRow([{ target: "thermocycler-builder", label: "Thermocycler Builder", build: pair },
              { target: "pcr-mix", label: "PCR master mix", build: pair },
              { target: "gel-sim", label: "Gel simulator", build: pair }, { target: "ligation", label: "Ligation calculator", build: pair }]);
          })());
        }
      }

      run();
      // Long templates make the left column tall: keep the map and readout in view beside it.
      const figWrap = root.querySelector(".fig-wrap");
      if (figWrap) figWrap.classList.add("sticky-main");
      if (XK.tourContent) root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"), XK.tourContent.methodsEl(XK.tourContent.PRIMER_METHODS)));
    },
  });
})(XK);
