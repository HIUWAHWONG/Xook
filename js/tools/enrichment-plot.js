/* Enrichment dot & bar plot: draw the table a GO / KEGG over-representation tool already produced.

   Point area is proportional to the gene count and colour follows -log10(FDR); the bar mode keeps
   the same colour and uses the bar length for the chosen measure. All parsing and mapping is in
   js/lib/enrichment.js. Nothing is tested or recomputed here. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, segmented } = XK.ui;
  const NS = "http://www.w3.org/2000/svg";

  // Illustrative values written for this example, not the output of any real analysis.
  const EXAMPLE = [
    ["ID", "Description", "GeneRatio", "BgRatio", "pvalue", "p.adjust", "qvalue", "Count"],
    ["GO:0006954", "inflammatory response", "58/412", "620/18400", "2.1e-22", "8.4e-20", "6.0e-20", "58"],
    ["GO:0071345", "cellular response to cytokine stimulus", "49/412", "710/18400", "3.5e-14", "5.6e-12", "4.0e-12", "49"],
    ["GO:0032496", "response to lipopolysaccharide", "36/412", "420/18400", "1.2e-12", "1.3e-10", "9.3e-11", "36"],
    ["GO:0030593", "neutrophil chemotaxis", "17/412", "98/18400", "4.0e-10", "3.2e-08", "2.3e-08", "17"],
    ["GO:0050727", "regulation of inflammatory response", "33/412", "480/18400", "7.7e-09", "4.9e-07", "3.5e-07", "33"],
    ["GO:0001819", "positive regulation of cytokine production", "41/412", "690/18400", "1.5e-08", "7.6e-07", "5.4e-07", "41"],
    ["GO:0150078", "positive regulation of neuroinflammatory response", "6/412", "21/18400", "6.1e-05", "0.0011", "8.0e-04", "6"],
    ["GO:0140013", "meiotic nuclear division", "14/412", "260/18400", "0.012", "0.083", "0.060", "14"],
    ["hsa04060", "Cytokine-cytokine receptor interaction", "32/190", "295/8100", "3.3e-17", "9.8e-15", "7.2e-15", "32"],
    ["hsa04668", "TNF signaling pathway", "22/190", "112/8100", "8.1e-16", "1.2e-13", "8.8e-14", "22"],
    ["hsa04064", "NF-kappa B signaling pathway", "17/190", "104/8100", "2.4e-10", "2.4e-08", "1.7e-08", "17"],
    ["hsa04657", "IL-17 signaling pathway", "13/190", "94/8100", "1.9e-07", "1.4e-05", "1.0e-05", "13"],
    ["hsa04110", "Cell cycle", "19/190", "124/8100", "6.5e-11", "9.7e-09", "7.1e-09", "19"],
    ["hsa03030", "DNA replication", "9/190", "36/8100", "3.0e-08", "2.0e-06", "1.4e-06", "9"],
    ["hsa04115", "p53 signaling pathway", "11/190", "73/8100", "5.2e-07", "3.2e-05", "2.3e-05", "11"],
    ["hsa04114", "Oocyte meiosis", "10/190", "129/8100", "1.1e-03", "0.021", "0.015", "10"],
    ["hsa04218", "Cellular senescence", "14/190", "156/8100", "2.2e-05", "4.4e-04", "3.2e-04", "14"],
    ["GO:0000280", "nuclear division", "27/412", "380/18400", "9.4e-09", "5.1e-07", "3.6e-07", "27"],
    ["GO:0051301", "cell division", "31/412", "560/18400", "5.8e-07", "2.9e-05", "2.1e-05", "31"],
  ].map((r) => r.join("\t")).join("\n");

  const el = (tag, attrs, kids) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) n.setAttribute(k, String(v));
    for (const c of [].concat(kids || [])) if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    return n;
  };

  const AXES = {
    richFactor: { label: "Rich factor", key: (r) => r.richFactor },
    geneRatio: { label: "Gene ratio", key: (r) => r.geneRatio },
    count: { label: "Gene count", key: (r) => r.count },
    nlp: { label: "−log10(FDR)", key: (r) => r.nlp },
  };

  XK.registerTool({
    id: "enrichment-plot",
    title: "Enrichment dot & bar plot",
    symbol: "En",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "figui", "grid", "datatable", "enrichment"],
    remember: false,
    summary: "Turn a GO or KEGG enrichment table into a publication-ready bubble plot or bar plot, locally.",
    keywords: "GO enrichment KEGG dot plot GSEA clusterProfiler Metascape DAVID Enrichr g:Profiler Galaxy DESeq2 pathway bubble plot rich factor gene ratio lollipop bar plot FDR",
    render(root) {
      const F = XK.figui, E = XK.enrichment;
      const store = XK.store("enrichment-plot", {
        text: "", xAxis: "richFactor", mode: "dot", sortBy: "nlp", topN: "12", maxP: "0.05",
        scale: "blue-red", labelChars: "44", longNames: "truncate",
      });
      const st = store.data;

      // Data handed over by another tool: a table as text, or {text}.
      const piped = XK.consumePipe("enrichment-plot", root);
      if (piped && piped.payload) {
        const t = typeof piped.payload === "string" ? piped.payload : piped.payload.text;
        if (typeof t === "string" && t.trim()) { st.text = t; store.touch(); }
      }

      const stage = h("div", { class: "fig-stage" });
      const alertsBox = h("div");
      const note = XK.dataTable.cleanNote();
      const notes = h("div");
      const errorEl = h("p", { class: "fig-error" });
      let current = null;
      /** Source Data and legend for the terms on screen: exactly what the input table said, nothing recomputed. */
      const buildSource = () => {
        if (!current) return null;
        const rows = current.rows;
        return {
          what: "Terms from the supplied enrichment table, " + (st.mode === "dot" ? "as a dot plot" : st.style === "bar" ? "as a bar plot" : "as a lollipop plot") + ": the top " + rows.length + " of "
            + current.passing + " terms passing the threshold, sorted by " + (AXES[st.sortBy] || AXES.nlp).label + "; colour shows \u2212log10 of the " + (rows.some((r) => r.adjusted) ? "FDR" : "P value") + " and size the gene count.",
          columns: ["Term", "Gene_Count", "Gene_Ratio", "Rich_Factor", "P_or_FDR", "Adjusted", "Minus_log10_P_or_FDR"],
          rows: rows.map((r) => [r.term, r.count, r.geneRatio, r.richFactor, r.p, r.adjusted ? "yes" : "no", r.nlp]),
          comments: ["P values are as supplied in the input table: Xook does not recompute them."],
          nText: "Gene counts are taken from the table.",
          errorBar: "none",
          testText: "Enrichment statistics were computed by the tool that produced the input table; Xook plots them and ran no test of its own.",
        };
      };
      const save = () => { store.touch(); run(); };

      // The table input: a Visual Grid and a paste box over one text. The contract names the columns;
      // aliases let the headers of clusterProfiler, DAVID, Enrichr and the rest bind to them, and any
      // other layout (Metascape log columns, extra header lines) is used exactly as pasted.
      const dt = XK.dataTable.create({
        name: "enrichment", label: "Enrichment table (tab or comma separated, with header row)", text: st.text, minRows: 8, textRows: 9,
        textPlaceholder: "Paste a table exported from clusterProfiler, DAVID, Metascape, Enrichr or g:Profiler",
        columns: [
          { key: "Term", label: "Term", type: "text", required: true, placeholder: "inflammatory response", aliases: E.HEADERS.term, example: ["inflammatory response", "cell division"] },
          { key: "GeneRatio", label: "GeneRatio", type: "ratio", placeholder: "58/412 or 0.14", aliases: E.HEADERS.geneRatio, example: ["58/412", "31/412"] },
          { key: "Count", label: "Count", type: "number", placeholder: "58", aliases: E.HEADERS.count, allow: /^\d+\s*\/\s*\d+$/, example: ["58", "31"] },
          { key: "FDR", label: "FDR", type: "number", required: true, placeholder: "8.4e-20", aliases: E.HEADERS.adj.concat(E.HEADERS.raw), example: ["8.4e-20", "2.9e-05"] },
        ],
        onChange: () => { st.text = dt.value; save(); } });
      const exampleBtn = h("button", { type: "button", class: "btn" }, "Load worked example");
      exampleBtn.addEventListener("click", () => { dt.value = EXAMPLE; st.text = EXAMPLE; save(); });
      const clearBtn = h("button", { type: "button", class: "btn" }, "Clear");
      clearBtn.addEventListener("click", () => { dt.value = ""; st.text = ""; save(); });

      const mode = segmented({ label: "", value: st.mode, options: [{ value: "dot", label: "Dot plot" }, { value: "bar", label: "Lollipop / bar" }],
        onChange: (v) => { st.mode = v; save(); } });
      const style = segmented({ label: "", value: st.style || "lollipop", options: [{ value: "lollipop", label: "Lollipop" }, { value: "bar", label: "Bar" }],
        onChange: (v) => { st.style = v; save(); } });
      const xAxis = selectField({ label: "X axis / bar length", value: st.xAxis,
        options: Object.keys(AXES).map((k) => ({ value: k, label: AXES[k].label })), onChange: () => { st.xAxis = xAxis.value(); save(); } });
      const sortBy = selectField({ label: "Sort by", value: st.sortBy,
        options: [{ value: "nlp", label: "−log10(FDR)" }, { value: "richFactor", label: "Rich factor" }, { value: "count", label: "Gene count" }],
        onChange: () => { st.sortBy = sortBy.value(); save(); } });
      const topN = selectField({ label: "Show top", value: st.topN,
        options: [5, 10, 12, 15, 20, 25].map((n) => ({ value: String(n), label: n + " terms" })), onChange: () => { st.topN = topN.value(); save(); } });
      const maxP = numberField({ label: "FDR below", value: st.maxP, hint: "Terms at or above this are hidden. Leave empty to keep all.",
        onChange: () => { st.maxP = maxP.raw(); save(); } });
      const scale = selectField({ label: "Colour scale", value: st.scale,
        options: [{ value: "blue-red", label: "Blue → Red" }, { value: "viridis", label: "Viridis" }, { value: "teal-coral", label: "Teal → Coral" }],
        onChange: () => { st.scale = scale.value(); save(); } });
      const labelChars = numberField({ label: "Label width", value: st.labelChars, units: { "characters": 1 },
        onChange: () => { st.labelChars = labelChars.raw(); save(); } });
      const longNames = selectField({ label: "Long names", value: st.longNames,
        options: [{ value: "truncate", label: "Truncate with …" }, { value: "wrap", label: "Wrap onto two lines" }],
        onChange: () => { st.longNames = longNames.value(); save(); } });

      F.frame(root, {
        controls: [
          h("section", { class: "card" }, h("div", { class: "field" }, h("label", null, "Enrichment table"), dt.el),
            h("p", { class: "fig-hint" }, "Reads exports from g:Profiler, Enrichr, DAVID, clusterProfiler and Metascape. A Galaxy DESeq2 table lists genes, not terms: send its significant genes to one of these first."),
            h("div", { class: "fig-actions" }, exampleBtn, clearBtn)),
          h("details", { class: "card fig-appearance", open: "" }, h("summary", null, "Plot"),
            h("div", { class: "fig-opts" }, mode.el, style.el, xAxis.el, sortBy.el, topN.el, maxP.el, scale.el, labelChars.el, longNames.el)),
        ],
        stage: [note.el, alertsBox, stage, F.exportBar(() => stage.querySelector("svg"), "enrichment", [], { source: buildSource }), errorEl, notes],
      });

      // ---------- drawing ----------
      function draw(res) {
        const T = XK.ui.theme();
        const rows = res.rows;
        const dot = st.mode === "dot";
        const ax = AXES[st.xAxis] && rows.some((r) => AXES[st.xAxis].key(r) != null) ? st.xAxis : (["richFactor", "geneRatio", "count", "nlp"].find((k) => rows.some((r) => AXES[k].key(r) != null)) || "count");
        const val = (r) => { const v = AXES[ax].key(r); return v == null ? 0 : v; };
        const chars = Math.max(10, Math.min(120, parseInt(st.labelChars, 10) || 44));
        const wrap = st.longNames === "wrap";
        const labels = rows.map((r) => E.fitLabel(r.term, chars, st.longNames));
        const longest = Math.max(1, ...labels.map((ls) => Math.max(...ls.map((l) => l.length))));
        const FS = 11, charW = 6.1;
        const rowH = wrap && labels.some((ls) => ls.length > 1) ? 32 : 24;
        const left = Math.round(longest * charW) + 18, plotW = 330, right = 150;
        const top = 16, plotH = rows.length * rowH, axisH = 46;
        const W = left + plotW + right, H = top + plotH + axisH;
        const svg = el("svg", { xmlns: NS, viewBox: `0 0 ${W} ${H}`, width: W, height: H,
          "font-family": "system-ui, -apple-system, 'Segoe UI', sans-serif", "font-size": FS });
        svg.appendChild(el("rect", { width: W, height: H, fill: "#fff" }));

        // x scale: bars start at zero, dots are framed around the data so a narrow range stays readable
        const vals = rows.map(val);
        let lo = dot && ax !== "count" ? Math.min(...vals) : 0, hi = Math.max(...vals);
        if (dot) { const pad = (hi - lo) * 0.12 || hi * 0.1 || 1; lo = Math.max(0, lo - pad); hi += pad; }
        else hi = hi * 1.05 || 1;
        const nt = XK.plot.niceTicks(lo, hi, 5);
        const x0 = dot ? Math.min(lo, nt.min) : 0, x1 = Math.max(hi, nt.max);
        const xOf = (v) => left + ((v - x0) / (x1 - x0 || 1)) * plotW;
        const yOf = (i) => top + i * rowH + rowH / 2;

        // grid and axis
        for (const t of nt.ticks) {
          if (t < x0 - 1e-9 || t > x1 + 1e-9) continue;
          svg.appendChild(el("line", { x1: xOf(t), x2: xOf(t), y1: top, y2: top + plotH, stroke: T.faint }));
          svg.appendChild(el("line", { x1: xOf(t), x2: xOf(t), y1: top + plotH, y2: top + plotH + 4, stroke: T.ink }));
          svg.appendChild(el("text", { x: xOf(t), y: top + plotH + 17, "text-anchor": "middle", fill: T.ink }, XK.plot.fmtTick(t, nt.step)));
        }
        svg.appendChild(el("line", { x1: left, x2: left + plotW, y1: top + plotH, y2: top + plotH, stroke: T.ink }));
        svg.appendChild(el("line", { x1: left, x2: left, y1: top, y2: top + plotH, stroke: T.ink }));
        svg.appendChild(el("text", { x: left + plotW / 2, y: top + plotH + 38, "text-anchor": "middle", fill: T.ink, "font-weight": 600 }, AXES[ax].label));

        const range = E.colorRange(rows);
        const colorOf = (r) => (range && r.nlp != null ? E.colorAt(st.scale, (r.nlp - range.min) / (range.max - range.min)) : "#9a9aa2");
        const maxCount = Math.max(0, ...rows.map((r) => r.count || 0));
        const rMax = Math.min(10, rowH / 2 - 2);
        let clamped = false;
        const radiusOf = (r) => { const v = E.radius(r.count, maxCount, rMax); if (v < 1.5) { clamped = true; return 1.5; } return v; };

        rows.forEach((r, i) => {
          const y = yOf(i), tip = `${r.term}: ${r.count != null ? r.count + " genes; " : ""}${r.richFactor != null ? "rich factor " + XK.plot.fmtVal(r.richFactor, 3) + "; " : ""}${r.p != null ? (r.adjusted ? "FDR " : "P ") + XK.plot.fmtVal(r.p, 3) : ""}`;
          const lines = labels[i];
          const txt = el("text", { x: left - 8, y: y + (lines.length > 1 ? -2 : 4), "text-anchor": "end", fill: T.ink }, null);
          lines.forEach((l, k) => txt.appendChild(el("tspan", { x: left - 8, dy: k === 0 ? 0 : 12 }, l)));
          svg.appendChild(txt);
          svg.appendChild(el("title", {}, tip));
          if (dot) {
            svg.appendChild(el("circle", { cx: xOf(val(r)), cy: y, r: radiusOf(r), fill: colorOf(r), stroke: "#333", "stroke-width": 0.4, "fill-opacity": 0.92 }, el("title", {}, tip)));
          } else if (st.style === "bar") {
            const bh = Math.min(rowH - 6, 16);
            svg.appendChild(el("rect", { x: left, y: y - bh / 2, width: Math.max(1, xOf(val(r)) - left), height: bh, fill: colorOf(r) }, el("title", {}, tip)));
          } else {
            svg.appendChild(el("line", { x1: left, x2: xOf(val(r)), y1: y, y2: y, stroke: colorOf(r), "stroke-width": 2 }));
            svg.appendChild(el("circle", { cx: xOf(val(r)), cy: y, r: 5, fill: colorOf(r), stroke: "#333", "stroke-width": 0.4 }, el("title", {}, tip)));
          }
        });

        // colour bar
        const lx = left + plotW + 28;
        let ly = top;
        if (range) {
          const defs = el("defs", {}, el("linearGradient", { id: "enr-grad", x1: 0, x2: 0, y1: 1, y2: 0 },
            [0, 0.25, 0.5, 0.75, 1].map((t) => el("stop", { offset: t, "stop-color": E.colorAt(st.scale, t) }))));
          svg.appendChild(defs);
          svg.appendChild(el("text", { x: lx, y: ly + 8, fill: T.ink, "font-weight": 600 }, "−log10(FDR)"));
          const bh = Math.min(110, Math.max(60, plotH * 0.5));
          svg.appendChild(el("rect", { x: lx, y: ly + 16, width: 14, height: bh, fill: "url(#enr-grad)", stroke: T.ink, "stroke-width": 0.5 }));
          const ct = XK.plot.niceTicks(range.min, range.max, 3);
          for (const t of ct.ticks) {
            if (t < range.min - 1e-9 || t > range.max + 1e-9) continue;
            const yy = ly + 16 + bh - ((t - range.min) / (range.max - range.min)) * bh;
            svg.appendChild(el("line", { x1: lx + 14, x2: lx + 18, y1: yy, y2: yy, stroke: T.ink }));
            svg.appendChild(el("text", { x: lx + 22, y: yy + 4, fill: T.ink }, XK.plot.fmtTick(t, ct.step)));
          }
          ly += 16 + bh + 28;
        }
        // size legend (dot mode only: the bars carry no size)
        if (dot && maxCount > 0) {
          svg.appendChild(el("text", { x: lx, y: ly + 8, fill: T.ink, "font-weight": 600 }, "Gene count"));
          let yy = ly + 20;
          for (const c of E.legendCounts(maxCount)) {
            const rr = Math.max(1.5, E.radius(c, maxCount, rMax));
            svg.appendChild(el("circle", { cx: lx + 10, cy: yy + 6, r: rr, fill: "none", stroke: "#333", "stroke-width": 0.8 }));
            svg.appendChild(el("text", { x: lx + 28, y: yy + 10, fill: T.ink }, String(c)));
            yy += Math.max(16, rr * 2 + 6);
          }
        }
        return { svg, clamped, ax };
      }

      function run() {
        errorEl.textContent = ""; stage.innerHTML = ""; alertsBox.innerHTML = ""; notes.innerHTML = ""; current = null;
        style.el.style.display = st.mode === "bar" ? "" : "none";
        note.set("");
        if (!st.text.trim()) { errorEl.textContent = "Paste an enrichment table, or load the worked example to see what this draws."; return; }
        const parsed = E.parseTable(st.text);
        if (!parsed.rows.length) { errorEl.textContent = parsed.warnings[0] || "No rows could be read."; return; }
        // Terms with an NA significance are skipped when the others have one; repeated terms keep their best P value.
        let usable = parsed.rows;
        const parts = [];
        if (usable.some((r) => r.nlp != null)) {
          const withP = usable.filter((r) => r.nlp != null);
          if (withP.length < usable.length) parts.push((usable.length - withP.length) + " row" + (usable.length - withP.length === 1 ? "" : "s") + " with NA P value skipped");
          usable = withP;
        }
        const dd = XK.dataTable.dedupe(usable, (r) => r.term.toLowerCase(), (r) => (r.nlp == null ? -Infinity : r.nlp));
        if (dd.removed) parts.unshift(dd.removed + " duplicate term row" + (dd.removed === 1 ? "" : "s") + " deduplicated");
        usable = dd.items;
        note.set(parts.length ? "Auto-cleaned: " + parts.join(", ") : "");
        const maxPv = parseFloat(st.maxP);
        const res = E.select(usable, { maxP: isFinite(maxPv) && maxPv > 0 ? maxPv : null, by: st.sortBy, n: parseInt(st.topN, 10) || 12 });
        if (!res.rows.length) { errorEl.textContent = "No term passes FDR < " + st.maxP + ". Raise the threshold or clear it."; return; }
        current = res;
        const out = draw(res);
        stage.appendChild(out.svg);
        const warn = parsed.warnings.slice();
        if (out.ax !== st.xAxis) warn.push(AXES[st.xAxis].label + " is not in this table, so " + AXES[out.ax].label.toLowerCase() + " is used on the x axis.");
        if (res.passing > res.rows.length) warn.push(res.passing + " terms pass the threshold; the top " + res.rows.length + " are drawn.");
        if (out.clamped) warn.push("Very small counts are drawn at a minimum size, so their area is slightly larger than proportional.");
        if (st.text === EXAMPLE) warn.push("Illustrative example values written for this demo. They are not the result of a real analysis.");
        const a = XK.benchAlerts(warn); if (a) alertsBox.appendChild(a);
        const f = XK.formulaBar("Enrichment plot (" + (st.mode === "dot" ? "dot" : st.style === "bar" ? "bar" : "lollipop") + "): top " + res.rows.length + " of " + res.passing
          + " terms" + (isFinite(maxPv) && maxPv > 0 ? " at FDR < " + maxPv : "") + ", sorted by " + (AXES[st.sortBy] || AXES.nlp).label + "; top term: " + res.rows[0].term
          + (res.rows[0].nlp != null ? " (−log10 FDR " + XK.plot.fmtVal(res.rows[0].nlp, 3) + ")" : ""),
          [{ label: "Terms passing", num: res.passing, unit: "terms" }, { label: "Terms drawn", num: res.rows.length, unit: "terms" }]);
        if (f) notes.appendChild(f);
        // Copy Methods: this tool plots a table; the enrichment test itself is the user's own software.
        const mRow = XK.methodsCite.row();
        mRow.set(() => XK.methodsCite.build(() => {
          const kind = st.mode === "dot" ? "a dot plot" : st.style === "bar" ? "a bar plot" : "a lollipop plot";
          const sortLabel = (AXES[st.sortBy] || AXES.nlp).label;
          return ["Functional enrichment results, computed with [enrichment software, version, background gene set and statistical test] and exported as a table, were visualised as " + kind + ". "
            + (isFinite(maxPv) && maxPv > 0 ? "Terms with " + (parsed.adjusted ? "an adjusted P value (FDR)" : "a P value") + " below " + maxPv + " were retained" : "No significance filter was applied")
            + " (" + res.passing + " terms), ranked by " + sortLabel + ", and the top " + res.rows.length + " are shown. "
            + (st.mode === "dot" ? "Point area is proportional to the gene count and colour shows \u2212log10(" + (parsed.adjusted ? "FDR" : "P value") + "). " : "Bar length shows " + AXES[out.ax].label + " and colour shows \u2212log10(" + (parsed.adjusted ? "FDR" : "P value") + "). ")
            + (st.mode === "dot" ? "The x axis shows " + AXES[out.ax].label + ". " : "")
            + "Xook only draws the table: it does not test for enrichment or correct P values."];
        }));
        notes.appendChild(mRow.el);
        notes.appendChild(h("p", { class: "fig-hint" },
          "Scope: this draws the statistics your enrichment tool already computed and does not test anything itself. Use FDR-corrected values from a defined background, and note that point area shows gene count and colour shows −log10(FDR)."));
      }
      run();
    },
  });
})(window.XK);
