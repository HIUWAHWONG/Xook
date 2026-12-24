/* UpSet plot: set intersections when there are too many sets for circles.

   Lex, Gehlenborg, Strobelt, Vuillemot & Pfister, IEEE TVCG 20(12) 2014, and the Points of View
   column in Nature Methods 11, 779 (2014). The idea is to stop trying to draw the regions and
   instead name them: a matrix row per set, a column per combination, and a bar for how big that
   combination is. Four sets is where a Venn diagram starts failing and this starts working.

   The regions are disjoint, which is the thing people misread. The bar over a column with two dots
   is what is in those two sets and in none of the others, not the whole of their overlap. That is
   what lets the bars add up to the number of distinct elements. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, segmented, textArea } = XK.ui;
  const NS = "http://www.w3.org/2000/svg";

  const SAMPLE = [
    { name: "Hypoxia", items: "VEGFA\nSLC2A1\nPGK1\nLDHA\nCA9\nBNIP3\nEGLN3\nADM\nPDK1\nANKRD37\nMYC\nHK2\nALDOA\nENO1\nP4HA1" },
    { name: "Serum starved", items: "CDKN1A\nGADD45A\nTP53\nMYC\nFOXO3\nSESN2\nDDIT3\nTRIB3\nATF4\nASNS\nPCK2\nCHAC1\nVEGFA\nHK2" },
    { name: "TGF-beta", items: "SERPINE1\nSMAD7\nJUNB\nSKIL\nTGFB1\nCTGF\nCDKN1A\nTHBS1\nMYC\nID1\nSNAI1\nFN1\nCOL1A1" },
    { name: "Rapamycin", items: "DDIT4\nSESN2\nATF4\nTRIB3\nASNS\nCHAC1\nFOXO3\nCDKN1A\nEIF4EBP1\nRPS6KB1\nULK1\nMAP1LC3B" },
    { name: "Glucose starved", items: "DDIT3\nATF4\nASNS\nTRIB3\nCHAC1\nSESN2\nPCK2\nSLC2A1\nHK2\nLDHA\nPGK1\nALDOA\nENO1\nXBP1" },
  ];

  const el = (tag, attrs, kids) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) n.setAttribute(k, String(v));
    for (const c of [].concat(kids || [])) if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    return n;
  };

  XK.registerTool({
    id: "upset-plot",
    title: "UpSet plot",
    symbol: "Us",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "figui", "sets"],
    remember: false,
    summary: "Compare 3 to 8 gene or sample lists as an UpSet plot, and read off the genes in any intersection.",
    keywords: "upset plot set intersection multiple gene lists venn alternative four five six sets overlap lex gehlenborg nature methods matrix bar chart shared unique genes",
    render(root) {
      const F = XK.figui, Sets = XK.sets, P = XK.plot;
      const store = XK.store("upset-plot", {
        names: SAMPLE.map((s) => s.name),
        lists: SAMPLE.map((s) => s.items),
        count: 5, caseInsensitive: true, sort: "size", topN: "20", includeEmpty: false, look: "accent",
      });
      const st = store.data;

      // Gene lists sent from DE analysis (XK.sendTo): they take the first sets. Sets that still hold the
      // built-in sample genes are cleared so they do not mix with real data; anything the user typed stays.
      const piped = XK.consumePipe("upset-plot", root);
      if (piped && piped.payload && Array.isArray(piped.payload.lists)) {
        const sent = piped.payload.lists.slice(0, 8);
        for (let i = 0; i < Math.max(3, st.count, sent.length); i++) {
          if (sent[i]) { st.names[i] = sent[i].name; st.lists[i] = sent[i].genes.join("\n"); }
          else if (!st.lists[i] || (SAMPLE[i] && st.lists[i] === SAMPLE[i].items)) { st.names[i] = "Set " + (i + 1); st.lists[i] = ""; }
        }
        st.count = Math.max(3, st.count, sent.length);
        store.touch();
      }
           let current = null, selected = null, parsed = [], activeIdx = 0;

      const stage = h("div", { class: "fig-stage" });
      const detail = h("div", { class: "card" });
      const errorEl = h("p", { class: "fig-error" });
      const save = () => { store.touch(); run(); };

      const listsWrap = h("div", { class: "upset-acc" });
      function buildFields() {
        listsWrap.innerHTML = "";
        const T = XK.ui.theme();
        if (activeIdx >= st.count) activeIdx = 0;
        for (let i = 0; i < st.count; i++) {
          const isOpen = i === activeIdx;
          const color = T.series[i % T.series.length];
          const setName = (st.names[i] || "").trim() || ("Set " + (i + 1));
          const cnt = Sets.parseList(st.lists[i] || "", { caseInsensitive: st.caseInsensitive }).items.length;
          const nameSpan = h("span", { class: "upset-name-lbl" }, setName);
          const pillSpan = h("span", { class: "upset-pill" }, cnt + (cnt === 1 ? " item" : " items"));
          const headerBtn = h("button", { type: "button", class: "upset-bar", "aria-expanded": String(isOpen) },
            h("span", { class: "upset-dot", style: "background:" + color }), nameSpan, pillSpan, h("span", { class: "upset-chev" }, "\u25bc"));
          headerBtn.addEventListener("click", () => { if (activeIdx !== i) { activeIdx = i; buildFields(); } });
          const itemCard = h("div", { class: "upset-item" + (isOpen ? " is-open" : "") }, headerBtn);
          if (isOpen) {
            const nameInput = h("input", { type: "text", value: st.names[i] || "Set " + (i + 1), placeholder: "Set name" });
            nameInput.addEventListener("input", () => { st.names[i] = nameInput.value; nameSpan.textContent = nameInput.value.trim() || ("Set " + (i + 1)); save(); });
            const ta = textArea({ label: "", value: st.lists[i] || "", rows: 4, placeholder: "Paste gene names — one per line, or comma separated",
              onChange: () => { st.lists[i] = ta.value(); pillSpan.textContent = Sets.parseList(st.lists[i], { caseInsensitive: st.caseInsensitive }).items.length + " items"; save(); } });
            itemCard.appendChild(h("div", { class: "upset-body" }, nameInput, ta.el));
          }
          listsWrap.appendChild(itemCard);
        }
      }

       const count = selectField({ label: "Sets", value: String(st.count),
        options: [3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: n + " sets" })),
        onChange: () => { const n = parseInt(count.value(), 10); for (let i = st.count; i < n; i++) { st.names[i] = st.names[i] || "Set " + (i + 1); st.lists[i] = st.lists[i] || ""; } st.count = n; buildFields(); save(); } });

      const tsvWrap = h("div", { class: "upset-tsv-box is-hidden" });
      const tsvArea = h("textarea", { rows: 4, spellcheck: "false", placeholder: "Paste multi-column TSV/CSV from Excel (first row = set names)..." });
      const applyTsvBtn = h("button", { type: "button", class: "btn btn-primary" }, "Import columns");
      const closeTsvBtn = h("button", { type: "button", class: "btn" }, "Cancel");
      applyTsvBtn.addEventListener("click", () => {
        const lines = tsvArea.value.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
        if (lines.length < 2) return;
        const sep = lines[0].includes("\t") ? "\t" : ",";
        const grid = lines.map((l) => l.split(sep).map((c) => c.trim()));
        const cols = Math.min(8, Math.max(...grid.map((r) => r.length)));
        if (cols < 3) return;
        st.count = cols; st.names = []; st.lists = [];
        for (let c = 0; c < cols; c++) { st.names.push(grid[0][c] || ("Set " + (c + 1))); st.lists.push(grid.slice(1).map((r) => r[c]).filter(Boolean).join("\n")); }
        count.select.value = String(st.count); activeIdx = 0; tsvArea.value = ""; tsvWrap.classList.add("is-hidden"); buildFields(); save();
      });
      closeTsvBtn.addEventListener("click", () => tsvWrap.classList.add("is-hidden"));
      tsvWrap.appendChild(h("div", null, tsvArea, h("div", { class: "fig-actions", style: "margin-top:8px" }, applyTsvBtn, closeTsvBtn)));

      const pasteTsvBtn = h("button", { type: "button", class: "btn" }, "Paste TSV / table");
      pasteTsvBtn.addEventListener("click", () => { tsvWrap.classList.toggle("is-hidden"); if (!tsvWrap.classList.contains("is-hidden")) tsvArea.focus(); });
      const sampleBtn = h("button", { type: "button", class: "btn" }, "Load sample data");
      sampleBtn.addEventListener("click", () => { st.count = SAMPLE.length; st.names = SAMPLE.map((s) => s.name); st.lists = SAMPLE.map((s) => s.items); count.select.value = String(st.count); activeIdx = 0; buildFields(); save(); });

      const sort = segmented({ label: "", value: st.sort, options: [{ value: "size", label: "By size" }, { value: "degree", label: "By degree" }], onChange: (v) => { st.sort = v; selected = null; save(); } });
      const topN = numberField({ label: "Show at most", value: st.topN, units: { "bars": 1 }, onChange: () => { st.topN = topN.raw(); selected = null; save(); } });
      const look = selectField({ label: "Colour", value: st.look, options: [{ value: "accent", label: "Accent" }, { value: "mono", label: "Black and white (journal)" }], onChange: () => { st.look = look.value(); save(); } });
      const toggles = h("div", { class: "fig-checks" },
        F.checkbox("Match regardless of case", st.caseInsensitive, (e) => { st.caseInsensitive = e.target.checked; selected = null; buildFields(); save(); }),
        F.checkbox("Keep empty combinations", st.includeEmpty, (e) => { st.includeEmpty = e.target.checked; selected = null; save(); }));

      buildFields();
      F.frame(root, {
        controls: [
          h("section", { class: "card" }, h("div", { class: "upset-head" }, count.el, pasteTsvBtn), tsvWrap, listsWrap, h("div", { class: "fig-actions" }, sampleBtn)),
          h("details", { class: "card fig-appearance" }, h("summary", null, "Display"), h("div", { class: "fig-opts" }, sort.el, topN.el, look.el), toggles),
        ],
        stage: [stage, F.exportBar(() => stage.firstChild, "upset"), errorEl],
        below: detail,
      });
         
       


      // ---------- drawing ----------
      function draw(res) {
        const T = XK.ui.theme();
        const mono = st.look === "mono";
        const bar = mono ? "#1d1d1f" : T.accent;
        const dotOn = mono ? "#1d1d1f" : T.accent;
        const dotOff = "#d8d8dd";
        const rows = res.intersections;
        const n = res.names.length;

        const cell = 26, nameW = 118, setBarW = 92, gap = 14;
        const topH = 190, matrixH = n * cell, bottomPad = 16;
        const leftW = nameW + setBarW + gap;
        const plotW = Math.max(rows.length * cell, cell);
        const W = leftW + plotW + 34, H = topH + matrixH + bottomPad + 22;

        const svg = el("svg", { xmlns: NS, viewBox: `0 0 ${W} ${H}`, width: W, height: H,
          "font-family": "system-ui, -apple-system, 'Segoe UI', sans-serif", "font-size": 11 });
        svg.appendChild(el("rect", { width: W, height: H, fill: "#fff" }));

        const maxSize = Math.max(1, ...rows.map((r) => r.size));
        const barTop = 26, barH = topH - barTop - 10;
        const yOf = (v) => barTop + barH - (v / maxSize) * barH;
        const xOf = (i) => leftW + i * cell + cell / 2;

        // y axis for the intersection bars, with a couple of ticks so the heights can be read
        svg.appendChild(el("line", { x1: leftW - 6, x2: leftW - 6, y1: barTop, y2: barTop + barH, stroke: T.line }));
        for (const frac of [0, 0.5, 1]) {
          const v = maxSize * frac, y = yOf(v);
          svg.appendChild(el("line", { x1: leftW - 10, x2: leftW - 6, y1: y, y2: y, stroke: T.line }));
          svg.appendChild(el("text", { x: leftW - 13, y: y + 4, "text-anchor": "end", fill: T.muted }, String(Math.round(v))));
        }
        svg.appendChild(el("text", { x: leftW - 13, y: barTop - 10, "text-anchor": "end", fill: T.muted, "font-weight": 600 }, "Intersection size"));

        // zebra striping across the matrix: with eight rows the eye loses which dot is which set
        for (let s = 0; s < n; s++) {
          if (s % 2 === 0) continue;
          svg.appendChild(el("rect", { x: nameW - 6, y: topH + s * cell, width: W - nameW - 24, height: cell,
            fill: mono ? "#f2f2f4" : "rgba(10,102,255,.05)" }));
        }

        // set names and set-size bars
        const maxSet = Math.max(1, ...res.setSizes);
        res.names.forEach((name, s) => {
          const cy = topH + s * cell + cell / 2;
          svg.appendChild(el("text", { x: nameW - 12, y: cy + 4, "text-anchor": "end", fill: T.ink }, name.slice(0, 18)));
          const w = (res.setSizes[s] / maxSet) * setBarW;
          svg.appendChild(el("rect", { x: nameW + (setBarW - w), y: cy - 7, width: Math.max(1, w), height: 14,
            fill: mono ? "#8e8e93" : T.muted, rx: 2 }));
          // The count goes inside the bar when there is room. Outside, it runs left into the set's
          // name as soon as the bar is long, which is exactly when the name is longest too.
          const inside = w > 28;
          svg.appendChild(el("text", {
            x: inside ? nameW + setBarW - 5 : nameW + setBarW - w - 5, y: cy + 4,
            "text-anchor": "end", "font-size": 10,
            fill: inside ? "#fff" : T.muted, "font-weight": inside ? 600 : 400,
          }, String(res.setSizes[s])));
        });
        svg.appendChild(el("text", { x: nameW + setBarW, y: topH + matrixH + 16, "text-anchor": "end", fill: T.muted, "font-weight": 600 }, "Set size"));

        // one column per intersection
        rows.forEach((r, i) => {
          const x = xOf(i), isSel = selected === r.mask;
          const g = el("g", { class: "upset-col", style: "cursor:pointer" });
          // an invisible strip so the whole column is the hit area, not just the bar
          g.appendChild(el("rect", { x: x - cell / 2, y: barTop, width: cell, height: barH + matrixH + (topH - barTop - barH),
            fill: isSel ? (mono ? "rgba(0,0,0,.07)" : "rgba(10,102,255,.09)") : "transparent" }));
          const bw = cell - 9, bh = Math.max(r.size > 0 ? 1.5 : 0, barTop + barH - yOf(r.size));
          g.appendChild(el("rect", { x: x - bw / 2, y: yOf(r.size), width: bw, height: bh, fill: bar, rx: 1.5 }));
          g.appendChild(el("text", { x, y: yOf(r.size) - 5, "text-anchor": "middle", fill: T.ink, "font-size": 10, "font-weight": 600 },
            String(r.size)));

          // the dots, and the line joining the sets in this combination
          const on = r.sets;
          if (on.length > 1) {
            g.appendChild(el("line", { x1: x, x2: x, y1: topH + on[0] * cell + cell / 2, y2: topH + on[on.length - 1] * cell + cell / 2,
              stroke: dotOn, "stroke-width": 2.5 }));
          }
          for (let s = 0; s < n; s++) {
            g.appendChild(el("circle", { cx: x, cy: topH + s * cell + cell / 2, r: 5.5,
              fill: on.includes(s) ? dotOn : dotOff }));
          }
          g.appendChild(el("title", {}, `${r.sets.map((s) => res.names[s]).join(" ∩ ")} — ${r.size} ${r.size === 1 ? "element" : "elements"}`));
          g.addEventListener("click", () => { selected = selected === r.mask ? null : r.mask; render(); });
          svg.appendChild(g);
        });
        return svg;
      }

      // ---------- the genes behind a bar ----------
      function showDetail(res) {
        detail.innerHTML = "";
        const row = res.intersections.find((r) => r.mask === selected);
        if (!row) {
          detail.appendChild(h("p", { class: "fig-hint" },
            "Click a bar to list the elements it stands for, ready to paste into an enrichment tool."));
          return;
        }
        const names = row.sets.map((s) => res.names[s]);
        const text = row.items.join("\n");
        const copy = h("button", { type: "button", class: "btn" }, "Copy " + row.size + " names");
        copy.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(text); } catch (e) { /* no clipboard */ }
          copy.textContent = "Copied"; setTimeout(() => { copy.textContent = "Copy " + row.size + " names"; }, 1400);
        });
        const also = Sets.sharedBy(parsed, row.sets, { caseInsensitive: st.caseInsensitive });
        detail.appendChild(h("div", { class: "fig-actions", style: "justify-content:space-between;align-items:baseline" },
          h("div", null, h("b", null, names.join(" ∩ ")),
            h("span", { class: "fig-hint", style: "margin-left:8px" },
              `${row.size} ${row.size === 1 ? "element" : "elements"} in these ${names.length === 1 ? "sets" : names.length + " sets"} and no others`)),
          copy));
        detail.appendChild(h("div", { class: "tk-out", style: "margin-top:10px" }, text || "(none)"));
        if (also.length !== row.size) {
          detail.appendChild(h("p", { class: "fig-hint", style: "margin-top:10px" },
            `${also.length} elements are in all of ${names.join(", ")} counting those that are also in other sets. ` +
            "The bar shows the " + row.size + " that are in these and nothing else, because the bars are a partition — " +
            "they add up to the number of distinct elements, which a Venn diagram's overlaps do not."));
        }
      }

      function render() {
        if (!current) return;
        stage.innerHTML = "";
        stage.appendChild(draw(current));
        // Notes for the reader and a plain-text summary for the notebook, kept under the figure.
        const warn = [];
        const empty = parsed.filter((x) => !x.items.length).map((x) => x.name);
        if (empty.length) warn.push("Empty list" + (empty.length === 1 ? "" : "s") + " ignored: " + empty.join(", ") + ".");
        if (current.hidden > 0) warn.push(current.hidden + " smaller combination" + (current.hidden === 1 ? " is" : "s are") + " not drawn (" + current.hiddenElements + " of " + current.elements + " elements). Raise the bar limit to see them.");
        if (parsed.filter((x) => x.items.length).length > 6) warn.push("More than six sets: bars multiply quickly, so read the top intersections rather than every one.");
        const aEl = XK.benchAlerts(warn); if (aEl) stage.appendChild(aEl);
        const top = current.intersections[0];
        const fBar = XK.formulaBar(parsed.filter((x) => x.items.length).map((x) => x.name + " n = " + x.items.length).join("; ")
          + "; " + current.elements + " distinct elements" + (top ? "; largest intersection: " + top.sets.map((i) => current.names[i]).join(" & ") + " = " + top.size : ""));
        if (fBar) stage.appendChild(fBar);
        showDetail(current);
      }

      function run() {
        errorEl.textContent = ""; stage.innerHTML = ""; detail.innerHTML = ""; current = null;
        parsed = [];
        for (let i = 0; i < st.count; i++) {
          const p = Sets.parseList(st.lists[i] || "", { caseInsensitive: st.caseInsensitive });
          parsed.push({ name: (st.names[i] || "Set " + (i + 1)).trim() || "Set " + (i + 1), items: p.items });
        }
        const filled = parsed.filter((s) => s.items.length);
        if (filled.length < 2) {
          errorEl.textContent = "Paste at least two lists — or load the sample data to see what this draws.";
          return;
        }
        let res;
        try {
          res = Sets.intersections(parsed, { caseInsensitive: st.caseInsensitive, includeEmpty: st.includeEmpty,
            sort: st.sort, limit: Math.max(1, parseInt(st.topN, 10) || 20) });
        } catch (e) { errorEl.textContent = e.message; return; }
        if (!res.intersections.length) { errorEl.textContent = "No intersections to draw."; return; }
        current = res;
        render();
        if (res.hidden > 0) {
          detail.appendChild(h("p", { class: "fig-hint", style: "margin-top:12px" },
            `${res.hidden} smaller ${res.hidden === 1 ? "combination is" : "combinations are"} not drawn, holding ${res.hiddenElements} ` +
            `of the ${res.elements} distinct elements. Raise the bar limit to see them.`));
        }
      }

      run();
    },
  });
})(XK);
