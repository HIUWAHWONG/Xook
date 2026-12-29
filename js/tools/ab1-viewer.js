/* Sanger chromatogram viewer: reads an .ab1 in the browser, nothing uploaded. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const U = XK.units;

  // The conventional Sanger colours: green A, blue C, black G, red T.
  const COLOUR = { A: "#1e9e4a", C: "#2563d9", G: "#1a1a1a", T: "#d4342c" };
  const SAMPLE_SEQ = "ATGGCGTCTAGCCTGAAGGTCTGCGTAACCGGATTCGAACCTGCATGGTCAAGTTCCGGAGACTTAGCCGTAAG";
  const SAMPLE_HET = [27, 52];

  XK.registerTool({
    id: "ab1-viewer", title: "Chromatogram viewer", symbol: "Ab", category: "Cloning & Sequences",
    needs: ["abif", "plot", "figui", "plasmidedit"],
    remember: false,
    summary: "Open an .ab1 trace in the browser: peaks, base calls, quality, and mixed positions.",
    keywords: "ab1 abif sanger chromatogram trace viewer sequencing base call quality phred heterozygous double peak secondary peak",
    render(root) {
      const F = XK.figui, P = XK.plot, A = XK.abif;
      let trace = A.synthetic(SAMPLE_SEQ, { het: SAMPLE_HET, name: "example trace (not a real read)" });
      let start = 0, span = 40, svg = null, threshold = 0.25;

      XK.plasmidEdit && XK.plasmidEdit.banner(root, () => ({ name: (trace.sample || "sanger_read").replace(/[^\w.-]+/g, "_"), seq: trace.bases, circular: false, features: [] }), "Open this read as a linear construct in the Plasmid Editor Workbench, where it can also be aligned to a reference.");
      const stage = h("div", { class: "fig-stage" });
      const readout = h("div", { class: "card" });
      const status = h("p", { class: "hint" });
      const errorEl = h("p", { class: "fig-error" });

      const file = h("input", { type: "file", accept: ".ab1,.abi,.fsa", class: "ab1-file" });
      const drop = h("div", { class: "ab1-drop" },
        h("b", null, "Drop an .ab1 file here"),
        h("span", null, "or choose one — it is read in this browser and never sent anywhere"), file);

      const openBuffer = (buf, name) => {
        errorEl.textContent = "";
        try {
          trace = A.parse(buf);
          trace.sample = trace.sample || name;
          start = 0;
          draw();
        } catch (e) {
          errorEl.textContent = "Could not read that file: " + e.message;
        }
      };
      const readFile = (f) => {
        const r = new FileReader();
        r.onload = () => openBuffer(r.result, f.name);
        r.onerror = () => { errorEl.textContent = "The browser could not read that file."; };
        r.readAsArrayBuffer(f);
      };
      file.addEventListener("change", () => { if (file.files && file.files[0]) readFile(file.files[0]); });
      ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => {
        e.preventDefault(); drop.classList.add("is-over");
      }));
      ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => {
        e.preventDefault(); drop.classList.remove("is-over");
      }));
      drop.addEventListener("drop", (e) => {
        const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) readFile(f);
      });

      const spanSel = F.select("40", [{ value: "20", label: "20 bases" }, { value: "40", label: "40 bases" },
        { value: "80", label: "80 bases" }, { value: "0", label: "the whole read" }],
      (e) => { span = Number(e.target.value); start = 0; draw(); });
      const thrSel = F.select("0.25", [{ value: "0.15", label: "15%" }, { value: "0.2", label: "20%" },
        { value: "0.25", label: "25%" }, { value: "0.35", label: "35%" }],
      (e) => { threshold = Number(e.target.value); draw(); });

      const nav = (label, fn, cls) => { const b = h("button", { type: "button", class: "btn" + (cls ? " " + cls : "") }, label); b.addEventListener("click", fn); return b; };
      const prev = nav("Back", () => { start = Math.max(0, start - view().span); draw(); }, "btn-arrow-back");
      const next = nav("Forward", () => { start = Math.min(Math.max(0, trace.locs.length - view().span), start + view().span); draw(); }, "btn-arrow");

      const seqBox = h("pre", { class: "ab1-seq" });
      const copySeq = nav("Copy sequence", () => {
        if (navigator.clipboard) navigator.clipboard.writeText(trace.bases).then(() => XK.toast("Sequence copied"), () => {});
      });

      const copyFasta = nav("Copy FASTA", () => {
        const text = ">" + (trace.sample || "read") + "\n" + trace.bases.replace(/(.{60})/g, "$1\n").replace(/\n$/, "") + "\n";
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => XK.toast("FASTA copied"), () => {});
      });

      F.frame(root, {
        controls: [drop, errorEl,
          F.field("Window", spanSel), F.field("Call a second peak from", thrSel),
          h("p", { class: "list-actions" }, prev, next), status],
        stage: [stage, F.exportBar(() => svg, "chromatogram")],
        below: h("div", null, readout, h("div", { class: "card ab1-calls" },
          h("div", { class: "ab1-calls-head" }, h("h3", null, "Base calls"), h("div", { class: "ab1-calls-acts" }, copySeq, copyFasta)), seqBox)),
      });

      /** The slice of calls on screen. */
      function view() {
        const n = trace.locs.length;
        const s = span > 0 ? Math.min(span, n) : n;
        return { from: Math.min(start, Math.max(0, n - s)), span: s, n };
      }

      function draw() {
        const v = view();
        stage.textContent = "";
        if (!v.n) { errorEl.textContent = "That file has no base calls."; return; }

        const from = v.from, to = Math.min(v.n, from + v.span);
        const x0 = trace.locs[from], x1 = trace.locs[to - 1];
        const keys = ["A", "C", "G", "T"];
        let top = 0;
        for (const k of keys) for (let x = x0; x <= x1; x++) top = Math.max(top, trace.traces[k][x] || 0);

        const fig = P.figure({ width: 860, height: 300, xLabel: "", yLabel: "Signal",
          pad: { top: 46, right: 14, bottom: 54, left: 56 } });
        fig.xAxis(x0, x1).yAxis(0, top * 1.08 || 1);
        for (const k of keys) {
          const pts = [];
          for (let x = x0; x <= x1; x++) pts.push([x, trace.traces[k][x] || 0]);
          fig.line(pts, { color: COLOUR[k], width: 1.4 });
        }
        fig.axes({ xTicks: [] });

        const mixed = A.mixedBases(trace, threshold);
        const mixedAt = new Set(mixed.map((m) => m.index));
        // The call letters sit on the baseline under their peak, coloured like the trace, with the
        // mixed ones ringed: a reader scanning for ambiguity should not have to read a table first.
        for (let i = from; i < to; i++) {
          const at = trace.locs[i], base = (trace.bases[i] || "N").toUpperCase();
          const px = fig.X(at), baseY = fig.Y(0);
          if (mixedAt.has(i)) fig.svg.appendChild(svgNode("rect", { x: px - 5, y: baseY + 4, width: 10, height: 16,
            rx: 3, fill: "#f0b429", "fill-opacity": 0.35 }));
          fig.svg.appendChild(svgNode("text", { x: px, y: baseY + 17, "text-anchor": "middle",
            "font-size": 12, "font-family": "monospace", fill: COLOUR[base] || "#666" }, base));
          // Quality as a short bar below the letter, so a bad stretch is visible at a glance.
          const q = trace.quals[i];
          if (isFinite(q)) fig.svg.appendChild(svgNode("rect", { x: px - 3, y: baseY + 22,
            width: 6, height: Math.max(0.5, (Math.min(q, 60) / 60) * 18),
            fill: q >= 30 ? "#1e9e4a" : q >= 20 ? "#f0b429" : "#d4342c", "fill-opacity": 0.8 }));
        }
        fig.svg.appendChild(svgNode("text", { x: 56, y: 18, "font-size": 12, fill: "#444" },
          (String(trace.sample || "").length > 28 ? String(trace.sample).slice(0, 27) + "\u2026" : trace.sample) + " \u00b7 calls " + (from + 1) + "\u2013" + to + " of " + v.n));
        keys.forEach((k, i) => {
          // The legend is anchored to the right edge so a long sample name never runs into the A swatch.
          fig.svg.appendChild(svgNode("rect", { x: 676 + i * 42, y: 8, width: 10, height: 10, fill: COLOUR[k] }));
          fig.svg.appendChild(svgNode("text", { x: 690 + i * 42, y: 17, "font-size": 12, fill: "#444" }, k));
        });

        svg = fig.svg;
        stage.appendChild(svg);

        const quals = trace.quals.filter((q) => isFinite(q));
        const mean = quals.length ? quals.reduce((a, b) => a + b, 0) / quals.length : NaN;
        const q20 = quals.filter((q) => q >= 20).length, q30 = quals.filter((q) => q >= 30).length;
        readout.textContent = "";
        readout.appendChild(h("h3", null, "Read"));
        readout.appendChild(h("table", { class: "tk-table" }, h("tbody", null,
          row("Base calls", String(v.n)),
          row("Mean quality", isFinite(mean) ? U.fmt(mean, 3) : "—"),
          row("Q20 or better", quals.length ? q20 + " (" + U.fmt((q20 / quals.length) * 100, 3) + " %)" : "—"),
          row("Q30 or better", quals.length ? q30 + " (" + U.fmt((q30 / quals.length) * 100, 3) + " %)" : "—"),
          row("Channel order", trace.order),
          row("Mixed positions", mixed.length
            ? mixed.slice(0, 12).map((m) => (m.index + 1) + m.primary + "/" + m.secondary).join(", ")
              + (mixed.length > 12 ? " … (" + mixed.length + " in all)" : "")
            : "none above " + Math.round(threshold * 100) + " %"))));
        // A read's quality is what gets recorded alongside a sequence, so it goes in a copyable line.
        const qAlerts = [];
        if (quals.length) {
          const pctQ20 = (q20 / quals.length) * 100;
          if (pctQ20 < 50) qAlerts.push({ level: "warn", text: "Only " + pctQ20.toFixed(0)
            + "% of calls reach Q20. A read this poor should be re-run rather than trimmed into shape." });
          else if (pctQ20 < 80) qAlerts.push(pctQ20.toFixed(0) + "% of calls reach Q20: usable after trimming the ends, "
            + "but treat single-base differences in the low-quality stretches as unconfirmed.");
        }
        if (mixed.length > Math.max(5, v.n * 0.1)) qAlerts.push(mixed.length + " of " + v.n
          + " positions carry a second peak at this threshold. That many usually means a mixed template or two "
          + "products in the reaction, not that many heterozygous sites.");
        const qEl = XK.benchAlerts(qAlerts);
        if (qEl) readout.appendChild(qEl);
        const fEl = XK.formulaBar("Sanger read " + (trace.sample || "") + ": " + v.n + " calls, mean quality "
          + (isFinite(mean) ? mean.toFixed(1) : "n/a") + ", Q20 " + q20 + "/" + quals.length
          + (quals.length ? " (" + ((q20 / quals.length) * 100).toFixed(1) + "%)" : "")
          + ", Q30 " + q30 + "/" + quals.length
          + (quals.length ? " (" + ((q30 / quals.length) * 100).toFixed(1) + "%)" : "")
          + ", " + mixed.length + " mixed positions at " + Math.round(threshold * 100) + "%");
        if (fEl) readout.appendChild(fEl);

        readout.appendChild(h("p", { class: "note" }, trace.synthetic
          ? "This is a made-up trace so the page has something to show. Drop a real .ab1 in to replace it."
          : "A second peak is a flag to look at the trace yourself, not a genotype: a dye blob, a slipped repeat "
            + "and the end of a read all look like this."));

        seqBox.textContent = trace.bases.replace(/(.{10})(?=.)/g, "$1 ");
        status.textContent = span > 0 && v.n > v.span ? "Showing " + (from + 1) + "–" + to + " of " + v.n + " calls." : "";
      }

      function row(k, val) { return h("tr", null, h("th", null, k), h("td", null, val)); }
      function svgNode(name, attrs, text) {
        const el = document.createElementNS("http://www.w3.org/2000/svg", name);
        for (const k in attrs) if (attrs[k] !== null && attrs[k] !== undefined) el.setAttribute(k, String(attrs[k]));
        if (text !== undefined) el.textContent = text;
        return el;
      }

      draw();
    },
  });
})(window.XK);
