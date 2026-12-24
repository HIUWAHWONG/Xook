/* Multi-panel figure assembler: figures pinned from the other figure tools (the basket in
   localStorage "xook_figure_basket") are placed on a journal-width grid. Stacked panels in a column are
   moved so their y-axis spines line up at the same x; corner letters share one bold type size on a 2 mm
   gutter grid. The geometry is in js/lib/figassemble.js; this file is the page. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  XK.registerTool({
    id: "figure-assembler",
    title: "Multi-panel figure assembler",
    symbol: "Fa",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "figui", "figassemble"],
    remember: false,
    summary: "Place up to eight pinned figures on a Nature, Cell, Science or PNAS grid with y-axis spines aligned, then export an Illustrator SVG or a 600 dpi PNG.",
    keywords: "figure assembler multi panel figure composer layout nature cell science pnas panel letters a b c d spine alignment illustrator svg 600 dpi publication figure",
    method: "<p>Each pinned figure is an SVG in millimetres with a known width, height and the position of its y axis (its <em>spine</em>). In a column of stacked panels the largest scaled left margin is taken as the spine, and every narrower panel is moved right by the difference, so all the spines sit at the same x. One scale is used for all panels, the largest at which they fit their cells (at most 125%), so type stays the same size across the figure; the readout shows the scale and the smallest type that results. Corner letters are bold at the journal frame&rsquo;s size, on a 2&nbsp;mm gutter grid.</p><p class=\"note\">Scope: panels that carry no axis (heatmaps, blots, diagrams) are placed without spine alignment. A panel scaled below about 85% or above 115% has type that no longer matches the journal preset it was drawn with, so redraw it at the cell width instead.</p>",
    render(root) {
      const F = XK.figui, A = XK.figassemble, B = XK.figbasket;
      const store = XK.store("figure-assembler", { frame: "nature_double", customMm: 183, layout: "2x2", guides: true });
      const st = store.data;

      const stage = h("div", { class: "fig-stage" });
      const listEl = h("div", { class: "fa-list" });
      const infoEl = h("div", { class: "card fa-info" });
      let quiet = false;        // true while this page changes the basket itself
      const mut = (fn) => { quiet = true; try { return fn(); } finally { quiet = false; } };

      const frameSel = F.select(st.frame, Object.keys(A.FRAMES).map((k) => ({ value: k, label: A.FRAMES[k].label })), (e) => { st.frame = e.target.value; save(); });
      const customIn = F.textInput(String(st.customMm), "183", (e) => { st.customMm = e.target.value; save(); });
      const layoutSel = F.select(st.layout, Object.keys(A.LAYOUTS).map((k) => ({ value: k, label: A.LAYOUTS[k].label })), (e) => { st.layout = e.target.value; save(); });
      const guides = F.checkbox("Show spine alignment guides", st.guides, (e) => { st.guides = e.target.checked; save(); });
      const customField = F.field("Width (mm)", customIn);
      const save = () => { store.touch(); refresh(); };

      const pf = F.preflightPill(() => stage.querySelector("svg"), () => ({ dpi: 600, palette: "default" }));
      const btn = (label, fn, cls) => { const b = h("button", { type: "button", class: "btn " + (cls || "") }, label); b.addEventListener("click", fn); return b; };
      const fileIn = h("input", { type: "file", accept: ".svg,image/svg+xml", hidden: "", "data-no-remember": "" });
      fileIn.addEventListener("change", async () => { const f = fileIn.files && fileIn.files[0]; fileIn.value = ""; if (f) await importProject(f); });

      const frameOf = () => {
        const base = A.FRAMES[st.frame] || A.FRAMES.nature_double;
        const w = parseFloat(st.customMm);
        return st.frame === "custom" ? Object.assign({}, base, { width_mm: isFinite(w) && w >= 40 && w <= 400 ? w : 183 }) : base;
      };
      const panelsOf = () => B.read().map((it) => ({ id: it.id, svg: it.svg, widthMm: it.widthMm, heightMm: it.heightMm, spineMm: it.spineMm || 0, trimMm: it.trimMm || 0, title: it.title, tool: it.tool, basename: it.basename }));
      const stateOf = (panels) => ({ tool: "figure-assembler", frame: st.frame, customMm: st.customMm, layout: st.layout, widthMm: frameOf().width_mm, panels });

      function build(opts) {
        const panels = panelsOf();
        if (!panels.length) return null;
        const fr = frameOf();
        return Object.assign(A.assemble(panels, Object.assign({ frame: fr, widthMm: fr.width_mm, layout: st.layout }, opts)), { panels });
      }
      const toEl = (text) => document.importNode(new DOMParser().parseFromString(text, "image/svg+xml").documentElement, true);

      const download = () => {
        const r = build({ guides: false });
        if (!r) return;
        if (XK.noteBadge) XK.noteBadge({ figure: true });
        XK.data.download("Figure_assembled.svg", '<?xml version="1.0" encoding="UTF-8"?>\n' + F.embedState(r.svg, stateOf(r.panels)), "image/svg+xml;charset=utf-8");
      };
      const downloadPNG = async () => {
        const r = build({ guides: false, px: true });
        if (!r) return;
        try { await XK.plot.savePNG(toEl(r.svg), "Figure_assembled_600dpi.png", 600 / 96); }
        catch (e) { XK.toast(e.message || "The figure could not be rendered"); }
      };
      async function importProject(file) {
        const state = F.readSvgState(await file.text());
        if (!state) { XK.toast("That SVG has no Xook figure state: only figures exported from Xook can be re-edited"); return; }
        if (state.tool !== "figure-assembler" || !Array.isArray(state.panels)) { await F.importSVGFile(file); return; }
        const items = state.panels.slice(0, B.MAX).map((p) => Object.assign({}, p, { added: new Date().toISOString() }));
        if (!mut(() => B.write(items))) { XK.toast("Browser storage is full: the project could not be restored"); return; }
        Object.assign(st, { frame: state.frame || st.frame, customMm: state.customMm || st.customMm, layout: state.layout || st.layout });
        frameSel.value = st.frame; layoutSel.value = st.layout; customIn.value = String(st.customMm);
        store.touch(); refresh();
        XK.toast("Restored " + items.length + " panel" + (items.length === 1 ? "" : "s") + " from the SVG project");
      }

      F.frame(root, {
        controls: [
          h("section", { class: "card" },
            h("p", { class: "fig-hint" }, "Pin figures with + Pin to Figure on any figure tool (up to " + B.MAX + "). Panels fill the grid in the order shown."),
            h("div", { class: "fig-opts" }, F.field("Journal frame", frameSel), customField, F.field("Layout", layoutSel)),
            h("div", { class: "fig-checks" }, guides),
            h("div", { class: "fig-actions" }, btn("Import .svg to Re-Edit", () => fileIn.click()), fileIn, btn("Clear basket", () => { mut(() => B.clear()); refresh(); }))),
          listEl,
        ],
        stage: [stage, pf.el, h("div", { class: "fig-actions" }, btn("Download Illustrator SVG", download, "btn-primary"), btn("PNG (600 dpi)", downloadPNG)), infoEl],
      });

      function thumb(it) {
        return h("img", { class: "fa-thumb", alt: it.title || "Pinned figure", src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(it.svg), draggable: "false" });
      }
      function renderList() {
        const items = B.read();
        listEl.textContent = "";
        if (!items.length) {
          listEl.appendChild(h("div", { class: "card" }, h("p", { class: "fig-hint" }, "Nothing pinned yet. Open a figure tool, for example the Bar & dot plot, and press + Pin to Figure.")));
          return;
        }
        const fr = frameOf();
        items.forEach((it, i) => {
          const trim = F.textInput(String(it.trimMm || 0), "0", () => {});
          trim.setAttribute("inputmode", "decimal"); trim.setAttribute("aria-label", "Height trim for panel " + A.letterFor(fr, i) + " in mm"); trim.setAttribute("data-no-remember", "");
          trim.addEventListener("input", () => {
            const list = B.read(), k = list.findIndex((x) => x.id === it.id);
            const v = parseFloat(trim.value);
            if (k >= 0) { list[k].trimMm = isFinite(v) && v > 0 ? v : 0; mut(() => B.write(list)); refreshPreview(); }
          });
          const card = h("div", { class: "card fa-item", draggable: "true", "data-id": it.id },
            thumb(it),
            h("div", { class: "fa-meta" },
              h("strong", null, A.letterFor(fr, i) + " \u00b7 " + (it.title || it.tool || "Figure")),
              h("span", { class: "fig-hint" }, it.widthMm.toFixed(1) + " \u00d7 " + it.heightMm.toFixed(1) + " mm" + (it.spineMm > 0 ? " \u00b7 spine " + it.spineMm.toFixed(2) + " mm" : " \u00b7 no axis"))),
            h("div", { class: "fa-ctl" },
              btn("\u2190", () => { mut(() => B.move(it.id, -1)); refresh(); }), btn("\u2192", () => { mut(() => B.move(it.id, 1)); refresh(); }),
              h("label", { class: "fa-trim" }, "Trim (mm)", trim),
              btn("Remove", () => { mut(() => B.remove(it.id)); refresh(); })));
          card.querySelectorAll("button")[0].setAttribute("aria-label", "Move panel earlier");
          card.querySelectorAll("button")[1].setAttribute("aria-label", "Move panel later");
          card.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", it.id); e.dataTransfer.effectAllowed = "move"; });
          card.addEventListener("dragover", (e) => { e.preventDefault(); card.classList.add("is-over"); });
          card.addEventListener("dragleave", () => card.classList.remove("is-over"));
          card.addEventListener("drop", (e) => {
            e.preventDefault(); card.classList.remove("is-over");
            const from = e.dataTransfer.getData("text/plain");
            const list = B.read(), a = list.findIndex((x) => x.id === from), b = list.findIndex((x) => x.id === it.id);
            if (a < 0 || b < 0 || a === b) return;
            list.splice(b, 0, list.splice(a, 1)[0]);
            mut(() => B.write(list)); refresh();
          });
          listEl.appendChild(card);
        });
      }

      function refreshPreview() {
        const r = build({ guides: st.guides });
        stage.textContent = ""; infoEl.textContent = "";
        if (!r) { infoEl.hidden = true; pf.refresh(); return; }
        infoEl.hidden = false;
        stage.appendChild(toEl(r.svg));
        const p = r.plan, fr = frameOf();
        const cols = Object.keys(p.columns).sort();
        infoEl.appendChild(h("p", { class: "fig-hint" }, fr.width_mm.toFixed(1) + " \u00d7 " + p.heightMm.toFixed(1) + " mm \u00b7 panels at " + Math.round(p.scale * 100) + "% of their drawn size"
          + (cols.length ? " \u00b7 " + cols.map((c) => "column " + (+c + 1) + " spine at " + p.columns[c].spineX.toFixed(2) + " mm (max left margin " + p.columns[c].maxMarginLeftMm.toFixed(2) + " mm)").join("; ") : " \u00b7 no panel with an axis to align")));
        const warn = [];
        const cap = A.LAYOUTS[st.layout].cells.length;
        if (r.panels.length > cap) warn.push(r.panels.length - cap + " pinned panel" + (r.panels.length - cap === 1 ? " is" : "s are") + " not placed: the " + A.LAYOUTS[st.layout].label + " layout has " + cap + " cells.");
        if (p.scale < 0.85) warn.push("Panels are shrunk to " + Math.round(p.scale * 100) + "%, so their type is smaller than the preset they were drawn with. Redraw them at the cell width (" + p.cellWidthMm.toFixed(0) + " mm) for exact sizes.");
        const small = p.cells.filter((c) => c.minPt !== null && c.minPt < 5);
        if (small.length) warn.push("Type under 5 pt in " + small.map((c) => A.letterFor(fr, c.index)).join(", ") + " (" + Math.min(...small.map((c) => c.minPt)).toFixed(1) + " pt at this scale).");
        const w = XK.benchAlerts(warn); if (w) infoEl.appendChild(w);
        pf.refresh();
      }
      function refresh() { customField.style.display = st.frame === "custom" ? "" : "none"; renderList(); refreshPreview(); }
      window.addEventListener("xk-basket", () => { if (root.isConnected && !quiet) { renderList(); refreshPreview(); } });
      refresh();
    },
  });
})(XK);
