/* Gene list overlap as a 2- or 3-set Venn diagram.

   The arithmetic (parsing, case folding, de-duplication, the disjoint regions, CSV) lives in
   js/lib/sets.js so it can be tested without a browser; this file is the interface and the drawing.
   The diagram is plain SVG so a click or hover can be mapped to a region by testing which circles
   contain the pointer, and so the exported file is the same vector figure that is on screen. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const NS = "http://www.w3.org/2000/svg";

  const EXAMPLES = {
    2: {
      names: ["RNA-seq Up", "ChIP-seq Targets"],
      lists: [
        "VEGFA\nMMP9\nIL6\nMYC\nHIF1A\nSTAT3\nBCL2\nCCND1\nSPP1\nSOX2",
        "VEGFA\nHIF1A\nEPO\nLDHA\nPGK1\nSLC2A1\nMYC\nBNIP3\nCA9",
      ],
    },
    3: {
      names: ["Treatment Up", "Hypoxia Signature", "Drug Screen Hits"],
      lists: [
        "VEGFA\nMMP9\nIL6\nMYC\nHIF1A\nSTAT3\nBCL2\nCCND1\nSPP1\nSOX2",
        "VEGFA\nHIF1A\nEPO\nLDHA\nPGK1\nSLC2A1\nMYC\nBNIP3\nCA9",
        "VEGFA\nMYC\nSTAT3\nBCL2\nEGFR\nKRAS\nMTOR",
      ],
    },
  };

  // Circle geometry and where each region's count is written, keyed by region mask (bit i = set i).
  const GEOM = {
    2: {
      W: 560, H: 340, r: 120,
      circles: [[215, 190], [345, 190]],
      labels: { 1: [160, 192], 2: [400, 192], 3: [280, 192] },
      titles: [[150, 40], [410, 40]],
    },
    3: {
      W: 560, H: 390, r: 95,
      circles: [[230, 165], [330, 165], [280, 245]],
      labels: { 1: [195, 145], 2: [365, 145], 4: [280, 292], 3: [280, 130], 5: [225, 228], 6: [335, 228], 7: [280, 192] },
      titles: [[165, 40], [395, 40], [280, 378]],
    },
  };

  const svgEl = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) n.setAttribute(k, String(v));
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

  XK.registerTool({
    id: "venn",
    needs: ["plot", "figui", "sets"],
    remember: false,
    title: "Gene Venn diagram",
    symbol: "Vn",
    category: "Proteins, Assays & Plots",
    summary: "Compare 2 or 3 gene lists to find intersections, unique genes, and export publication-ready Venn diagrams.",
    keywords: "venn diagram gene list overlap intersection unique rna-seq deg compare",
    render(root) {
      const F = XK.figui, Sets = XK.sets, P = XK.plot;
      const store = XK.store("venn", {
        mode: 2, names: ["List A", "List B", "List C"], lists: ["", "", ""], ci: true, palette: "muted",
      });
      const st = store.data;
      let result = null, selectedMask = 0, hoverMask = 0, geom = null, overlay = null, svg = null;

      // Gene lists sent from DE analysis (XK.sendTo): the first goes into List A, a second into List B.
      const piped = XK.consumePipe("venn", root);
      if (piped && piped.payload && Array.isArray(piped.payload.lists)) {
        piped.payload.lists.slice(0, 3).forEach((l, i) => { st.names[i] = l.name; st.lists[i] = l.genes.join("\n"); });
        store.touch();
      }

      const stage = h("div", { class: "fig-stage" });
      const detail = h("div", { class: "card" });
      const alertsBox = h("div");
      const summary = h("div", { class: "fig-actions" });
      const hint = h("p", { class: "hint" }, "Paste two lists, or load an example, to draw the diagram.");

      // ---------- input cards ----------
      const cards = [0, 1, 2].map((i) => {
        const name = h("input", { type: "text", "aria-label": "Name of list " + "ABC"[i], value: st.names[i], placeholder: "List " + "ABC"[i] });
        const ta = h("textarea", { class: "tk-ta", rows: 7, spellcheck: "false", "aria-label": "Genes in " + "List " + "ABC"[i],
          placeholder: "Paste genes for List " + "ABC"[i] + ", one per line or comma separated" });
        ta.value = st.lists[i];
        const badge = h("span", { class: "upset-pill" });
        const box = h("div", { class: "tk-box" }, h("div", { style: "display:flex;gap:.5rem;align-items:center;margin-bottom:.4rem" }, name, badge), ta);
        name.addEventListener("input", () => { st.names[i] = name.value; save(); });
        ta.addEventListener("input", () => { st.lists[i] = ta.value; save(); });
        return { box, name, ta, badge };
      });

      function refreshBadges() {
        cards.forEach((c, i) => {
          const p = Sets.parseList(st.lists[i], { caseInsensitive: st.ci });
          c.badge.textContent = p.items.length + " unique" + (p.duplicates ? ", " + p.duplicates + " duplicate" + (p.duplicates === 1 ? "" : "s") : "");
        });
      }
      function applyMode() {
        cards[2].box.classList.toggle("is-hidden", st.mode !== 3);
      }

      const modeSeg = XK.ui.segmented({ label: "", value: String(st.mode),
        options: [{ value: "2", label: "2 Sets" }, { value: "3", label: "3 Sets" }],
        onChange: (v) => { st.mode = +v; selectedMask = 0; applyMode(); save(); } });
      const ciBox = F.checkbox("Ignore case (TP53 = tp53)", st.ci, (e) => { st.ci = e.target.checked; selectedMask = 0; save(); });
      const paletteSel = F.select(st.palette, ["muted", "bright", "grey", "ocean", "warm"].map((k) => ({ value: k, label: k === "muted" ? "Soft academic" : k[0].toUpperCase() + k.slice(1) })),
        (e) => { st.palette = e.target.value; save(); });
      const loadExample = (n) => {
        const ex = EXAMPLES[n];
        st.mode = n;
        ex.names.forEach((nm, i) => { st.names[i] = nm; cards[i].name.value = nm; });
        ex.lists.forEach((l, i) => { st.lists[i] = l; cards[i].ta.value = l; });
        modeSeg.el.querySelector('input[value="' + n + '"]').checked = true;
        selectedMask = 0;
        applyMode(); save();
      };

      const ex2 = h("button", { class: "btn", type: "button" }, "2-set example");
      const ex3 = h("button", { class: "btn", type: "button" }, "3-set example");
      ex2.addEventListener("click", () => loadExample(2));
      ex3.addEventListener("click", () => loadExample(3));

      const inputCard = h("div", { class: "card" },
        h("div", { class: "tk-r", style: "justify-content:space-between;margin-bottom:.75rem" }, modeSeg.el, h("div", { class: "fig-actions" }, ex2, ex3)),
        h("div", { class: "tk-grid" }, cards.map((c) => c.box)),
        h("div", { class: "tk-r" }, ciBox, F.field("Colours", paletteSel)));

      // ---------- output ----------
      const exportBar = F.exportBar(() => cleanSVG(), "venn");
      const outCard = h("div", { class: "card is-hidden" }, stage, exportBar, alertsBox);

      /** The figure as exported: without the hover and selection overlay. */
      function cleanSVG() {
        // The export bar asks for the figure while it is built, before the first draw().
        if (!svg) return null;
        const c = svg.cloneNode(true);
        c.querySelectorAll("[data-ui]").forEach((n) => n.remove());
        return c;
      }

      /** Which region (mask) lies under a point in SVG coordinates; 0 when outside every circle. */
      function maskAt(x, y) {
        let m = 0;
        geom.circles.forEach(([cx, cy], i) => { if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= geom.r * geom.r) m |= 1 << i; });
        return m;
      }
      function pointer(e) {
        const r = svg.getBoundingClientRect();
        return [(e.clientX - r.left) * geom.W / (r.width || geom.W), (e.clientY - r.top) * geom.H / (r.height || geom.H)];
      }

      /** Shade one region: the circles it is inside are white in a mask, the others black. */
      function shade(mask, opacity, id) {
        const m = svgEl("mask", { id });
        m.appendChild(svgEl("rect", { width: geom.W, height: geom.H, fill: "#000" }));
        geom.circles.forEach(([cx, cy], i) => m.appendChild(svgEl("circle", { cx, cy, r: geom.r, fill: mask & (1 << i) ? "#fff" : "#000" })));
        return [m, svgEl("rect", { width: geom.W, height: geom.H, fill: "#000", opacity, mask: "url(#" + id + ")", "pointer-events": "none" })];
      }
      function paintOverlay() {
        if (!overlay) return;
        overlay.innerHTML = "";
        if (selectedMask) overlay.append(...shade(selectedMask, 0.2, "venn-sel"));
        if (hoverMask && hoverMask !== selectedMask) overlay.append(...shade(hoverMask, 0.1, "venn-hov"));
      }

      function draw() {
        const n = result.n, g = geom = GEOM[n];
        const pal = P.PALETTES[st.palette] || P.PALETTES.muted;
        svg = svgEl("svg", { xmlns: NS, width: g.W, height: g.H, viewBox: "0 0 " + g.W + " " + g.H, role: "img",
          "font-family": "Arial, Helvetica, sans-serif", style: "max-width:100%;height:auto;cursor:pointer" });
        svg.appendChild(svgEl("rect", { width: g.W, height: g.H, fill: "#fff" }));
        g.circles.forEach(([cx, cy], i) => svg.appendChild(svgEl("circle", { cx, cy, r: g.r, fill: pal[i], "fill-opacity": 0.42, stroke: pal[i], "stroke-width": 1.5 })));
        result.names.forEach((nm, i) => svg.appendChild(svgEl("text", { x: g.titles[i][0], y: g.titles[i][1], "text-anchor": "middle", "font-size": 14, "font-weight": 700, fill: "#1d1d1f" },
          clip(nm, 24) + " (" + result.setSizes[i] + ")")));
        result.regions.forEach((rg) => {
          const [x, y] = g.labels[rg.mask];
          const pct = result.union ? (100 * rg.size / result.union).toFixed(rg.size && rg.size * 1000 < result.union ? 2 : 1) : "0.0";
          svg.appendChild(svgEl("text", { x, y, "text-anchor": "middle", "font-size": n === 2 ? 20 : 16, "font-weight": 700, fill: "#1d1d1f" }, String(rg.size)));
          svg.appendChild(svgEl("text", { x, y: y + 15, "text-anchor": "middle", "font-size": 11, fill: "#444" }, pct + "%"));
        });
        overlay = svgEl("g", { "data-ui": "1" });
        svg.appendChild(overlay);
        svg.addEventListener("mousemove", (e) => { const m = maskAt(...pointer(e)); if (m !== hoverMask) { hoverMask = m; paintOverlay(); } });
        svg.addEventListener("mouseleave", () => { hoverMask = 0; paintOverlay(); });
        svg.addEventListener("click", (e) => { const m = maskAt(...pointer(e)); if (m) select(m); });
        stage.innerHTML = "";
        stage.appendChild(svg);
        paintOverlay();
      }

      function flash(btn, text) {
        const old = btn.textContent; btn.textContent = text;
        setTimeout(() => { btn.textContent = old; }, 1400);
      }
      const regionOf = (mask) => result.regions.find((r) => r.mask === mask);

      function renderDetail() {
        detail.innerHTML = "";
        const rg = regionOf(selectedMask);
        if (!rg) { detail.appendChild(h("p", { class: "hint" }, "Click a circle or a number in the diagram to list its genes.")); return; }
        const pct = result.union ? (100 * rg.size / result.union).toFixed(1) : "0.0";
        const copy = h("button", { class: "btn", type: "button" }, "Copy list");
        copy.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(rg.items.join("\n")); flash(copy, "Copied"); } catch (_) { flash(copy, "Copy failed"); }
        });
        const csv = h("button", { class: "btn", type: "button" }, "Export CSV");
        csv.addEventListener("click", () => XK.data.download("venn-region.csv", Sets.regionCSV(rg), "text/csv;charset=utf-8"));
        const all = h("button", { class: "btn", type: "button" }, "Export all regions CSV");
        all.addEventListener("click", () => XK.data.download("venn-all-regions.csv", Sets.allRegionsCSV(result), "text/csv;charset=utf-8"));
        detail.append(
          h("div", { class: "tk-r", style: "justify-content:space-between;margin-bottom:.5rem" }, h("strong", null, rg.label + " (" + rg.size + ", " + pct + "%)"),
            h("div", { class: "fig-actions" }, copy, csv, all)),
          h("div", { class: "tk-list", style: "list-style:none;padding-left:0" }, rg.items.length ? rg.items.join(", ") : "None"));
      }
      function renderSummary() {
        summary.innerHTML = "";
        result.regions.slice().reverse().forEach((rg) => {
          const b = h("button", { class: "btn" + (rg.mask === selectedMask ? " btn-primary" : ""), type: "button" }, rg.label + ": " + rg.size);
          b.addEventListener("click", () => select(rg.mask));
          summary.appendChild(b);
        });
      }
      function select(mask) {
        selectedMask = mask;
        renderSummary(); renderDetail(); paintOverlay();
      }

      function run() {
        const n = st.mode;
        refreshBadges();
        const sets = [0, 1, 2].slice(0, n).map((i) => ({ name: (st.names[i] || "").trim() || "List " + "ABC"[i], items: st.lists[i] }));
        const filled = sets.every((s) => Sets.parseList(s.items).items.length > 0);
        outCard.classList.toggle("is-hidden", !filled);
        detail.classList.toggle("is-hidden", !filled);
        hint.classList.toggle("is-hidden", filled);
        if (!filled) { result = null; return; }
        result = Sets.venn(sets, { caseInsensitive: st.ci });
        if (!regionOf(selectedMask)) selectedMask = result.regions[result.regions.length - 1].mask;
        draw();

        // Duplicates inside a list collapse into one gene, which changes the totals the reader expects;
        // say how many went, and flag the identifier mix-ups that make overlaps vanish.
        const dup = result.duplicates.reduce((t, d) => t + d, 0);
        const mangled = [];
        sets.forEach((s) => mangled.push(...Sets.excelDateGenes(Sets.parseList(s.items).items)));
        const warn = [];
        if (dup > 0) warn.push(dup + " duplicate entr" + (dup === 1 ? "y was" : "ies were") + " merged within the lists, so the counts are of unique genes.");
        if (mangled.length) warn.push("Excel may have turned gene names into dates (" + [...new Set(mangled)].slice(0, 4).join(", ") + "): MARCH1 becomes 1-Mar and SEPT9 becomes 9-Sep. These will not match the symbols in your other lists; fix them at the source.");
        if (result.regions[result.regions.length - 1].size === 0) warn.push("Nothing is shared by all the lists. If you expected overlap, check that every list uses the same identifiers (gene symbols or Ensembl IDs, not a mix) and the same species.");
        alertsBox.innerHTML = "";
        const aEl = XK.benchAlerts(warn); if (aEl) alertsBox.appendChild(aEl);
        const fBar = XK.formulaBar(result.names.map((nm, i) => nm + " n = " + result.setSizes[i]).join("; ") + "; union = " + result.union + "; "
          + result.regions.map((r) => r.label + " = " + r.size).join("; "));
        if (fBar) alertsBox.appendChild(fBar);
        alertsBox.appendChild(summary);
        renderSummary(); renderDetail();
      }
      function save() { store.touch(); run(); }

      applyMode();
      root.append(h("div", { class: "tk-w" }, inputCard, hint, outCard, detail));
      run();
    }
  });
})(window.XK);
