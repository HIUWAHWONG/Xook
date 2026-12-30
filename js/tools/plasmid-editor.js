/* Plasmid Editor Workbench: a one-page, browser-only plasmid editor (map, dual-strand sequence, digest, cloning wizards, Sanger alignment). */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const NS = "http://www.w3.org/2000/svg";
  const fmt = (n) => Number(n).toLocaleString("en-US");
  const GUT = 58;            // left gutter of the sequence view (px)
  const ROW = 18;            // height of a sequence row (px)
  const MAX_VIEW = 60000;    // longest sequence drawn in the base view

  XK.registerTool({
    id: "plasmid-editor",
    title: "Plasmid editor workbench",
    symbol: "Pe",
    category: "Cloning & Sequences",
    needs: ["abif", "gel", "plasmidedit", "plasmidclone", "plasmidview"],
    remember: false,
    summary: "Open, edit and annotate a plasmid in one page: circular map, base editor with translation, digest, ligation, Gibson, Golden Gate, mutagenesis and Sanger trace alignment.",
    keywords: "plasmid editor genbank gb gbk fasta auto annotate features restriction map circular linear in-silico cloning golden gate gibson "
      + "site-directed mutagenesis sanger ab1 alignment primers virtual gel multi-construct vector design",
    render(root) {
      const E = XK.plasmidEdit, C = XK.plasmidClone, V = XK.plasmidView;
      const T = XK.ui.theme();
      let uid = 0;

      // ------------------------------------------------------------------ state
      const tabs = [];
      let curId = null, cw = 8, selAnchor = null, dragging = false, tip = null;
      const state = { enz: "unique", translate: true, side: "features", wizard: "ligation" };
      const cur = () => tabs.find((t) => t.id === curId) || tabs[0];
      const stamp = (c) => E.clone(c);

      function addTab(c, label, history) {
        const t = { id: "t" + ++uid, c, sel: null, caret: 0, undo: [], redo: [], anchorCut: null, flip: false, notice: "",
          history: history || [{ label: label || "Original", c: stamp(c) }], hi: 0 };
        if (!history) t.hi = 0; else t.hi = t.history.length - 1;
        tabs.push(t);
        curId = t.id;
        return t;
      }
      // Closed cloning products that Undo removed, so Redo can reopen them (see undo()).
      const tabRedo = [];
      function setConstruct(t, c, label, coalesce) {
        if (!coalesce) { t.undo.push({ c: t.c, sel: t.sel, caret: t.caret }); if (t.undo.length > 100) t.undo.shift(); }
        t.redo = [];
        tabRedo.length = 0;
        t.c = c;
        if (label) { t.history.push({ label, c: stamp(c) }); t.hi = t.history.length - 1; if (t.history.length > 14) { t.history.shift(); t.hi = t.history.length - 1; } }
        refreshUndo();
      }

      // ------------------------------------------------------------------ DOM scaffold
      const mk = (cls, ...kids) => h("div", { class: cls }, ...kids);
      const btn = (label, onclick, cls, title) => h("button", { type: "button", class: "btn pe-btn" + (cls ? " " + cls : ""), onclick, title: title || null }, label);
      const noRemember = { "data-no-remember": "" };
      const tabBar = h("div", { class: "pe-tabs", role: "tablist", "aria-label": "Open constructs" });
      const toolbar = mk("pe-toolbar");
      const noticeEl = h("div", { class: "pe-notice", role: "status", "aria-live": "polite" });
      const mapBox = mk("pe-mapbox");
      const mapOpts = mk("pe-mapopts");
      const historyEl = mk("pe-history");
      const statusEl = h("div", { class: "pe-status", "aria-live": "polite" });
      const actionsEl = mk("pe-actions");
      const seqBox = h("div", { class: "pe-seq", tabindex: "0", role: "textbox", "aria-multiline": "true", "aria-label": "Sequence editor. Type A, C, G or T to insert at the cursor; Backspace deletes." });
      const sideTabs = h("div", { class: "pe-sidetabs", role: "tablist" });
      const sideBody = mk("pe-sidebody");
      const measure = h("span", { class: "pe-measure", "aria-hidden": "true" }, "ACGTACGTACGTACGTACGT");
      const fileIn = h("input", { type: "file", accept: ".gb,.gbk,.gbff,.genbank,.fa,.fasta,.fna,.txt", multiple: "", class: "pe-file", ...noRemember, "aria-label": "Open GenBank or FASTA files" });

      const dropHint = mk("pe-drop", "Drop .gb, .gbk or FASTA files anywhere here to open them as tabs.");
      const wrap = mk("pe-root",
        mk("pe-top", tabBar, toolbar),
        noticeEl,
        mk("pe-grid",
          mk("pe-left card", mapOpts, mapBox, historyEl),
          mk("pe-right",
            mk("pe-seqcard card", statusEl, actionsEl, seqBox, measure),
            mk("pe-insp card", sideTabs, sideBody))),
        dropHint, fileIn);
      root.appendChild(wrap);
      const banner = XK.consumePipe ? XK.consumePipe("plasmid-editor", wrap) : null;

      // ------------------------------------------------------------------ small helpers
      function say(text, level) {
        noticeEl.textContent = "";
        if (!text) return;
        const a = XK.benchAlerts([level === "err" ? { level: "err", text } : text]);
        if (a) noticeEl.appendChild(a);
      }
      function download(name, text, type) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([text], { type: type || "text/plain" }));
        a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }
      function copy(text, okMsg) {
        const done = () => say(okMsg || "Copied.");
        try { navigator.clipboard.writeText(text).then(done, () => say("Copy was blocked by the browser.", "err")); }
        catch (e) { say("Copy was blocked by the browser.", "err"); }
      }
      const safeName = (s) => String(s || "construct").replace(/[^\w.-]+/g, "_");
      const selLen = (t) => (t.sel ? (t.sel.start <= t.sel.end ? t.sel.end - t.sel.start : t.c.seq.length - t.sel.start + t.sel.end) : 0);

      // ------------------------------------------------------------------ enzyme display
      function enzymeSet(t) {
        const c = t.c, mode = state.enz;
        if (mode === "none") return [];
        const names = mode === "mcs" ? E.MCS_ENZYMES : E.ENZYME_NAMES;
        const out = [];
        for (const nm of names) {
          const k = E.cuts(c.seq, c.circular, nm);
          const ok = mode === "unique" ? k.length === 1 : mode === "two" ? k.length === 2 : mode === "mcs" ? k.length >= 1 && k.length <= 2 : k.length >= 1 && k.length <= 3;
          if (ok) out.push({ name: nm, cuts: k });
        }
        // Enzymes that cut at the same place (SmaI/XmaI share a site) are both shown.
        return out;
      }

      // ------------------------------------------------------------------ selection
      function select(t, start, end, opts) {
        const n = t.c.seq.length;
        t.sel = start === null ? null : { start: Math.max(0, Math.min(n, start)), end: Math.max(0, Math.min(n, end)) };
        if (t.sel && t.sel.start === t.sel.end) { t.caret = t.sel.start; t.sel = null; }
        else if (t.sel) t.caret = t.sel.end;
        paintSelection();
        renderMap();
        updateStatus();
        if (opts && opts.scroll && t.sel) scrollTo(t.sel.start);
      }
      function scrollTo(pos) {
        const t = cur();
        const line = seqBox.querySelector('.pe-line[data-a="' + (Math.floor(pos / (t.W || 60)) * (t.W || 60)) + '"]');
        if (line) seqBox.scrollTop = Math.max(0, line.offsetTop - 30);
      }
      function updateStatus() {
        const t = cur(), c = t.c;
        statusEl.textContent = "";
        if (!t.sel) {
          statusEl.appendChild(h("span", { class: "pe-stat" }, [h("b", null, c.name), " \u00b7 " + fmt(c.seq.length) + " bp \u00b7 " + (c.circular ? "circular" : "linear") + " \u00b7 GC " + E.gcPct(c.seq).toFixed(1) + "% \u00b7 cursor at " + (t.caret + 1)]));
          actionsEl.querySelectorAll("button[data-needs-sel]").forEach((b) => { b.disabled = true; });
          return;
        }
        const i = E.selectionInfo(c, t.sel.start, t.sel.end);
        const parts = [["Range", (t.sel.start + 1) + ".." + t.sel.end], ["Length", fmt(i.length) + " bp"]];
        if (i.length >= 3) parts.push(["AA", i.length % 3 === 0 ? (i.length / 3) + " aa" : (Math.floor(i.length / 3)) + " aa +" + (i.length % 3) + " nt"]);
        parts.push(["GC", i.gc.toFixed(1) + "%"]);
        parts.push(["Tm", i.tm === null ? "\u2013" : i.tm.toFixed(1) + " \u00b0C"]);
        parts.push(["kDa", i.kDa === null ? "\u2013" : i.kDa.toFixed(2)]);
        statusEl.appendChild(h("span", { class: "pe-stat" }, parts.map(([k, v]) => h("span", { class: "pe-stat-item" }, [h("small", null, k), " ", h("b", null, v)]))));
        if (i.aa && i.aa.length <= 80 && i.length % 3 === 0) statusEl.appendChild(h("div", { class: "pe-aa", title: "Translation of the selection from its first base" }, i.aa));
        actionsEl.querySelectorAll("button[data-needs-sel]").forEach((b) => { b.disabled = false; });
      }

      // ------------------------------------------------------------------ map
      function enzTip(name, ev) {
        if (!tip) { tip = h("div", { class: "pe-tip", role: "tooltip" }); mapBox.appendChild(tip); }
        if (!name) { tip.style.display = "none"; return; }
        const d = E.overhangDiagram(name), e = E.ENZYMES[name];
        tip.textContent = "";
        tip.appendChild(h("b", null, name));
        tip.appendChild(h("pre", null, d.top + "\n" + d.bottom));
        tip.appendChild(h("div", { class: "pe-tip-kind" }, d.kind + (d.overhang ? " " + d.overhang : "") + (e.typeIIS ? " \u00b7 cuts outside its site" : "")));
        tip.style.display = "block";
        const box = mapBox.getBoundingClientRect();
        const r = ev && ev.currentTarget && ev.currentTarget.getBoundingClientRect ? ev.currentTarget.getBoundingClientRect() : box;
        tip.style.left = Math.max(4, Math.min(box.width - 190, r.left - box.left + 12)) + "px";
        tip.style.top = Math.max(4, r.top - box.top + 18) + "px";
      }
      function onFeature(i) {
        const t = cur(), f = t.c.features[i];
        select(t, f.start, f.end <= f.start && f.start > f.end ? f.end : f.end, { scroll: true });
        if (f.start > f.end) { t.sel = { start: f.start, end: f.end }; paintSelection(); renderMap(); updateStatus(); scrollTo(f.start); }
        say(f.label + ": " + (f.start + 1) + ".." + (f.end || t.c.seq.length) + " (" + fmt(E.featureLen(t.c, f)) + " bp, " + (f.strand === -1 ? "minus" : "plus") + " strand)");
      }
      function onEnzyme(name, cut, ev) {
        const t = cur(), n = t.c.seq.length, e = E.ENZYMES[name];
        if (ev && ev.shiftKey && t.anchorCut && (t.anchorCut.top !== cut.top || t.anchorCut.name !== name)) {
          let a = t.anchorCut.top, b = cut.top;
          if (a > b) { const x = a; a = b; b = x; }
          // First pair gives a to b; the same pair again gives the other way round the circle.
          const same = t.pairKey === a + ":" + b;
          let s = a, z = b;
          if (t.c.circular && same) { t.flip = !t.flip; } else t.flip = false;
          t.pairKey = a + ":" + b;
          if (t.flip) { s = b; z = a; }
          t.sel = { start: s, end: z }; t.caret = z;
          paintSelection(); renderMap(); updateStatus(); scrollTo(s);
          const len = s <= z ? z - s : n - s + z;
          say("Fragment between " + t.anchorCut.name + " (" + (t.anchorCut.top + 1) + ") and " + name + " (" + (cut.top + 1) + "): " + fmt(len) + " bp"
            + (t.c.circular ? ". Shift-click the same pair again for the other arc." : "."));
          return;
        }
        t.anchorCut = { name, top: cut.top };
        t.pairKey = null;
        select(t, cut.at, cut.at + e.site.length, { scroll: true });
        say(name + " cuts after base " + cut.top + " (top strand). Shift-click a second site to select the fragment between the two cuts.");
      }
      function renderMap() {
        const t = cur();
        mapBox.textContent = "";
        tip = null;
        const svg = V.mapSVG(t.c, { view: t.c.circular ? "circular" : "linear", enzymes: enzymeSet(t), sel: t.sel, onFeature, onEnzyme, onEnzymeHover: enzTip });
        mapBox.appendChild(svg);
        mapBox.appendChild(h("p", { class: "pe-maphint" }, "Click a feature or an enzyme to jump to its bases. Hover an enzyme for its cut. Shift-click two enzymes to select the fragment between them."));
      }
      function renderMapOpts() {
        mapOpts.textContent = "";
        const t = cur();
        const sel = h("select", { "aria-label": "Show restriction sites", onchange: (e) => { state.enz = e.target.value; renderMap(); renderSeq(); }, ...noRemember },
          [["unique", "Unique cutters (1)"], ["two", "Two cutters"], ["mcs", "MCS enzymes (1\u20132 cuts)"], ["all", "All cutters (up to 3)"], ["none", "No enzymes"]].map(([v, l]) => h("option", { value: v, selected: v === state.enz }, l)));
        const topo = h("div", { class: "segmented", role: "radiogroup", "aria-label": "Topology" }, ["circular", "linear"].map((v) => {
          const id = "pe-top-" + v + uid;
          const inp = h("input", { type: "radio", name: "pe-topo" + uid, id, checked: (t.c.circular ? "circular" : "linear") === v, ...noRemember });
          inp.addEventListener("change", () => { const c = E.clone(t.c); c.circular = v === "circular"; setConstruct(t, c); t.sel = null; renderAll(); });
          return [inp, h("label", { for: id }, v === "circular" ? "Circular" : "Linear")];
        }).flat());
        mapOpts.append(h("label", { class: "pe-lbl" }, ["Sites ", sel]), topo,
          btn("Set origin here", () => {
            if (!t.c.circular) { say("Switch to a circular map to move the origin.", "err"); return; }
            const at = t.sel ? t.sel.start : t.caret;
            if (!at) { say("The origin is already at base 1. Click in the sequence or select bases first."); return; }
            const c = E.rotate(t.c, at);
            setConstruct(t, c, "Origin moved to " + (at + 1));
            t.sel = null; t.caret = 0; renderAll();
            say("Base " + (at + 1) + " is now base 1.");
          }, "", "Rotate the circular origin to the selected base or the cursor"));
      }
      function renderHistory() {
        const t = cur();
        historyEl.textContent = "";
        historyEl.appendChild(h("span", { class: "pe-lbl" }, "History"));
        const list = h("div", { class: "pe-hist" });
        t.history.forEach((n, i) => {
          if (i) list.appendChild(h("span", { class: "pe-arrow", "aria-hidden": "true" }, h("span", { class: "arr", "aria-hidden": "true" })));
          list.appendChild(h("button", { type: "button", class: "pe-node" + (i === t.hi ? " on" : ""), title: "Restore this snapshot (" + fmt(n.c.seq.length) + " bp)",
            onclick: () => { t.undo.push({ c: t.c, sel: t.sel, caret: t.caret }); t.c = stamp(n.c); t.hi = i; t.sel = null; renderAll(); say("Restored \u201c" + n.label + "\u201d."); } }, n.label));
        });
        historyEl.appendChild(list);
      }

      // ------------------------------------------------------------------ sequence view
      const lineCache = [];
      function renderSeq() {
        const t = cur(), c = t.c, n = c.seq.length;
        seqBox.textContent = "";
        lineCache.length = 0;
        if (!n) { seqBox.appendChild(h("p", { class: "pe-empty" }, "Empty construct. Paste or type bases here, or open a file.")); return; }
        if (n > MAX_VIEW) { seqBox.appendChild(h("p", { class: "pe-empty" }, "This sequence is " + fmt(n) + " bp; the base view is limited to " + fmt(MAX_VIEW) + " bp. The map, digest and wizards still work.")); return; }
        const m = measure.getBoundingClientRect().width;
        if (m > 0) cw = m / 20;
        const avail = (seqBox.clientWidth || 700) - GUT - 16;
        let W = Math.floor(avail / cw / 10) * 10;
        W = Math.max(10, Math.min(120, W));
        t.W = W;
        const enz = enzymeSet(t);
        const cutList = [];
        enz.forEach((e) => e.cuts.forEach((k) => cutList.push({ name: e.name, top: k.top, bot: k.bot, at: k.at })));
        const cds = c.features.map((f, i) => ({ f, i })).filter((x) => x.f.type === "CDS");
        const codons = [];
        if (state.translate) cds.forEach(({ f, i }) => {
          const pos = E.featurePositions(c, f);
          for (let k = 0; k + 2 < pos.length; k += 3) {
            const bases = pos.slice(k, k + 3);
            const triplet = bases.map((p) => (f.strand === -1 ? E.rc(c.seq[p]) : c.seq[p])).join("");
            codons.push({ fi: i, k: k / 3, mid: bases[1], aa: E.codon(triplet), lo: Math.min(...bases), hi: Math.max(...bases) + 1 });
          }
        });
        for (let a = 0; a < n; a += W) {
          const b = Math.min(n, a + W), len = b - a;
          const line = h("div", { class: "pe-line", "data-a": a });
          let y = 0;
          const abs = (cls, x, yy, w, hh, text, extra) => { const d = h("div", { class: "pe-abs " + (cls || ""), ...(extra || {}) }, text === undefined ? null : text); d.style.left = x + "px"; d.style.top = yy + "px"; if (w) d.style.width = w + "px"; if (hh) d.style.height = hh + "px"; return d; };
          const X = (p) => GUT + (p - a) * cw;
          // enzyme labels
          const here = cutList.filter((k) => (k.top >= a && k.top < b));
          if (here.length) {
            let lastEnd = -99;
            here.sort((p, q) => p.top - q.top).forEach((k) => {
              const x = X(k.top);
              if (x < lastEnd + 4) return;
              const lab = abs("pe-enzlab", x - 1, y, null, 12, k.name);
              lab.dataset.enz = k.name; lab.title = k.name + " cuts after base " + k.top;
              line.appendChild(lab); lastEnd = x + k.name.length * cw * 0.72;
            });
            y += 13;
          }
          // ruler
          const ruler = abs("pe-ruler", 0, y, GUT + W * cw, 12);
          for (let p = Math.ceil((a + 1) / 10) * 10; p <= b; p += 10) {
            const tk = abs("pe-tick", X(p) - 14, 0, 28, 12, String(p)); tk.style.textAlign = "center"; ruler.appendChild(tk);
          }
          line.appendChild(ruler); y += 13;
          const topY = y, botY = y + ROW;
          line.appendChild(abs("pe-num", 0, topY, GUT - 6, ROW, String(a + 1)));
          // selection highlight
          const segs = [];
          if (t.sel) { const s = t.sel; if (s.start <= s.end) segs.push([s.start, s.end]); else { segs.push([s.start, n]); segs.push([0, s.end]); } }
          for (const [s, z] of segs) {
            const lo = Math.max(s, a), hi = Math.min(z, b);
            if (hi > lo) line.appendChild(abs("pe-hl", X(lo), topY, (hi - lo) * cw, ROW * 2));
          }
          // strands
          const top = c.seq.slice(a, b);
          let bottom = ""; for (const ch of top) bottom += ({ A: "T", T: "A", C: "G", G: "C" })[ch] || "N";
          line.appendChild(abs("pe-strand pe-top", GUT, topY, len * cw, ROW, top));
          line.appendChild(abs("pe-strand pe-bot", GUT, botY, len * cw, ROW, bottom));
          // cut marks between the strands
          const cuts = cutList.filter((k) => (k.top >= a - 1 && k.top <= b + 1) || (k.bot >= a - 1 && k.bot <= b + 1));
          if (cuts.length) {
            const svg = document.createElementNS(NS, "svg");
            svg.setAttribute("class", "pe-cutsvg"); svg.setAttribute("width", GUT + W * cw); svg.setAttribute("height", ROW * 2);
            svg.style.top = topY + "px";
            cuts.forEach((k) => {
              const xt = Math.max(GUT, Math.min(GUT + len * cw, X(k.top))), xb = Math.max(GUT, Math.min(GUT + len * cw, X(k.bot)));
              const p = document.createElementNS(NS, "path");
              p.setAttribute("d", "M" + xt + " 1 V" + ROW + " H" + xb + " V" + (ROW * 2 - 1));
              p.setAttribute("class", "pe-cutpath");
              svg.appendChild(p);
            });
            line.appendChild(svg);
          }
          y = botY + ROW + 2;
          // feature bars on lanes
          const fs = c.features.map((f, i) => ({ f, i })).filter(({ f }) => {
            const segs2 = f.start <= f.end ? [[f.start, f.end]] : [[f.start, n], [0, f.end]];
            return segs2.some(([s, z]) => z > a && s < b);
          });
          const laneEnd = [];
          fs.forEach(({ f, i }) => {
            const segs2 = f.start <= f.end ? [[f.start, f.end]] : [[f.start, n], [0, f.end]];
            const first = segs2.find(([s, z]) => z > a && s < b);
            const s0 = Math.max(first[0], a), z0 = Math.min(first[1], b);
            let k = laneEnd.findIndex((e) => e <= s0);
            if (k < 0) { k = laneEnd.length; laneEnd.push(0); }
            laneEnd[k] = z0;
            const bar = abs("pe-bar" + (f.strand === -1 ? " rev" : ""), X(s0), y + k * 16, (z0 - s0) * cw, 14, f.label, { "data-fi": i, title: f.label + " " + (f.start + 1) + ".." + (f.end || n), role: "button" });
            bar.style.background = E.colorOf(f);
            line.appendChild(bar);
          });
          y += laneEnd.length * 16;
          // translation rows (one per CDS in view)
          const seen = [];
          codons.filter((q) => q.mid >= a && q.mid < b).forEach((q) => { if (!seen.includes(q.fi)) seen.push(q.fi); });
          seen.forEach((fi) => {
            const rowEl = abs("pe-trans", 0, y, GUT + W * cw, 15);
            rowEl.appendChild(abs("pe-translbl", 0, 0, GUT - 6, 15, c.features[fi].label));
            codons.filter((q) => q.fi === fi && q.mid >= a && q.mid < b).forEach((q) => {
              const d = abs("pe-aa-" + (q.aa === "M" ? "start" : q.aa === "*" ? "stop" : "n"), X(q.mid) - cw * 0.5, 0, cw * 3 > 0 ? cw * 2 : cw, 15, q.aa, { "data-lo": q.lo, "data-hi": q.hi, title: (E.AA_NAME[q.aa] || q.aa) + " " + (q.k + 1) });
              d.style.left = (X(q.mid) - cw * 1) + "px"; d.style.width = cw * 3 + "px";
              rowEl.appendChild(d);
            });
            line.appendChild(rowEl); y += 16;
          });
          // caret
          if (!t.sel && t.caret >= a && t.caret <= b && (t.caret < b || b === n)) line.appendChild(abs("pe-caret", X(t.caret) - 1, topY - 1, 2, ROW * 2 + 2));
          line.style.height = (y + 8) + "px";
          line.style.width = (GUT + W * cw + 4) + "px";
          lineCache.push(line);
          seqBox.appendChild(line);
        }
      }
      function paintSelection() { renderSeq(); }

      function posFromEvent(ev, line) {
        const t = cur();
        const a = +line.dataset.a, r = line.getBoundingClientRect();
        const x = ev.clientX - r.left - GUT;
        const len = Math.min(t.W, t.c.seq.length - a);
        return a + Math.max(0, Math.min(len, Math.round(x / cw)));
      }
      seqBox.addEventListener("pointerdown", (ev) => {
        const t = cur();
        const tgt = ev.target;
        if (tgt.closest && tgt.closest(".pe-bar")) { const i = +tgt.closest(".pe-bar").dataset.fi; onFeature(i); seqBox.focus(); return; }
        const aa = tgt.closest && tgt.closest("[data-lo]");
        if (aa) { select(t, +aa.dataset.lo, +aa.dataset.hi, {}); say("Codon bases " + (+aa.dataset.lo + 1) + ".." + aa.dataset.hi + " (" + (aa.title || "") + ")"); seqBox.focus(); return; }
        const en = tgt.closest && tgt.closest(".pe-enzlab");
        if (en) { const k = E.cuts(t.c.seq, t.c.circular, en.dataset.enz)[0]; if (k) onEnzyme(en.dataset.enz, k, ev); return; }
        const line = tgt.closest && tgt.closest(".pe-line");
        if (!line) return;
        const p = posFromEvent(ev, line);
        selAnchor = ev.shiftKey && (t.sel || t.caret !== undefined) ? (t.sel ? t.sel.start : t.caret) : p;
        dragging = true;
        select(t, Math.min(selAnchor, p), Math.max(selAnchor, p));
        t.caret = p;
        seqBox.focus();
        try { seqBox.setPointerCapture(ev.pointerId); } catch (e) { /* not capturable */ }
        ev.preventDefault();
      });
      seqBox.addEventListener("pointermove", (ev) => {
        if (!dragging) return;
        const el2 = document.elementFromPoint(ev.clientX, ev.clientY);
        const line = el2 && el2.closest && el2.closest(".pe-line");
        if (!line) return;
        const t = cur(), p = posFromEvent(ev, line);
        const lo = Math.min(selAnchor, p), hi = Math.max(selAnchor, p);
        if (!t.sel || t.sel.start !== lo || t.sel.end !== hi) { t.sel = lo === hi ? null : { start: lo, end: hi }; t.caret = p; paintSelection(); updateStatus(); }
      });
      const endDrag = () => { if (dragging) { dragging = false; renderMap(); } };
      seqBox.addEventListener("pointerup", endDrag);
      seqBox.addEventListener("pointercancel", endDrag);

      // ------------------------------------------------------------------ editing
      function applyEdit(start, end, text, label, typed) {
        const t = cur();
        const c = E.edit(t.c, start, end, text);
        const dropped = c.removedFeatures || [];
        delete c.removedFeatures;
        // Bases typed one after another count as one undo step.
        const now = Date.now();
        const co = !!(typed && !t.sel && t.lastType && now - t.lastType.at < 1200 && t.lastType.caret === start);
        setConstruct(t, c, null, co);
        t.lastType = typed ? { at: now, caret: start + E.clean(text).length } : null;
        t.sel = null; t.caret = start + E.clean(text).length;
        renderAll(true);
        if (dropped.length) say("Removed feature" + (dropped.length > 1 ? "s" : "") + " that no longer exist: " + dropped.join(", ") + ". Undo brings them back.");
        else if (label) say(label);
      }
      // Undo and Redo work per tab: base edits, feature edits, circular/linear changes, origin shifts, auto-annotation,
      // primer and Sanger annotations and history restores all go through setConstruct. A cloning product opens as its own
      // tab and never changes its source tab. Pressing Undo on a product tab that has no edits of its own closes that tab
      // and returns to its source; Redo reopens it. Tabs opened any other way (files, demos, selections) are not undone.
      function undo(redo) {
        const t = cur();
        t.lastType = null;
        if (redo) {
          const r = tabRedo[tabRedo.length - 1];
          if (r && r.tab.parentId === t.id) {
            tabRedo.pop();
            tabs.splice(Math.min(r.index, tabs.length), 0, r.tab);
            curId = r.tab.id;
            renderAll(true); say("Reopened \u201c" + r.tab.c.name + "\u201d.");
            return;
          }
        }
        if (!redo && !t.undo.length && t.parentId && tabs.length > 1) {
          const parent = tabs.find((x) => x.id === t.parentId);
          if (parent) {
            const index = tabs.indexOf(t);
            tabs.splice(index, 1);
            tabRedo.push({ tab: t, index });
            curId = parent.id;
            renderAll(true); say("Closed the cloning product \u201c" + t.c.name + "\u201d. Redo reopens it.");
            return;
          }
        }
        if (!redo) tabRedo.length = 0;
        const from = redo ? t.redo : t.undo, to = redo ? t.undo : t.redo;
        const s = from.pop();
        if (!s) { say(redo ? "Nothing to redo." : "Nothing to undo."); return; }
        to.push({ c: t.c, sel: t.sel, caret: t.caret });
        t.c = s.c; t.sel = s.sel; t.caret = s.caret;
        renderAll(true);
      }
      function undoBtn(redo) {
        const t = cur(), n = (redo ? t.redo : t.undo).length;
        const b = h("button", { type: "button", class: "btn pe-btn pe-undo", "data-undo": redo ? "redo" : "undo", onclick: () => undo(redo) }, [redo ? "Redo" : "Undo", h("small", { class: "pe-undo-n" }, "")]);
        paintUndo(b, redo, t);
        return b;
      }
      function paintUndo(b, redo, t) {
        const n = (redo ? t.redo : t.undo).length;
        const closable = !redo && !n && t.parentId && tabs.length > 1;
        const reopen = redo && tabRedo.length && tabRedo[tabRedo.length - 1].tab.parentId === t.id;
        b.disabled = !(n || closable || reopen);
        b.title = (redo ? "Redo (Ctrl+Y)" : "Undo (Ctrl+Z)") + (n ? ", " + n + " step" + (n > 1 ? "s" : "") : "");
        b.querySelector(".pe-undo-n").textContent = n ? " " + n : "";
      }
      function refreshUndo() {
        const t = cur();
        if (!t) return;
        wrap.querySelectorAll("[data-undo]").forEach((b) => paintUndo(b, b.getAttribute("data-undo") === "redo", t));
      }
      // Ctrl/Cmd+Z undoes; Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z redoes. Text fields keep their native undo.
      const onUndoKey = (ev) => {
        if (!document.body.contains(wrap)) { document.removeEventListener("keydown", onUndoKey); return; }
        if (ev.defaultPrevented || ev.altKey || !(ev.ctrlKey || ev.metaKey)) return;
        const a = document.activeElement || {};
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || "") || a.isContentEditable) return;
        const k = (ev.key || "").toLowerCase();
        if (k === "z") { ev.preventDefault(); undo(ev.shiftKey); }
        else if (k === "y") { ev.preventDefault(); undo(true); }
      };
      document.addEventListener("keydown", onUndoKey);
      seqBox.addEventListener("keydown", (ev) => {
        const t = cur(), n = t.c.seq.length;
        const mod = ev.ctrlKey || ev.metaKey;
        if (mod && /^[zyZY]$/.test(ev.key)) return; // handled by the workspace shortcut
        if (mod && (ev.key === "a" || ev.key === "A")) { ev.preventDefault(); select(t, 0, n); return; }
        if (mod && (ev.key === "c" || ev.key === "C")) { if (t.sel) { ev.preventDefault(); copy(E.selectionInfo(t.c, t.sel.start, t.sel.end).seq, "Copied the selected bases."); } return; }
        if (mod) return;
        const s = t.sel ? t.sel.start : t.caret, z = t.sel ? t.sel.end : t.caret;
        if (/^[acgtnACGTN]$/.test(ev.key)) { ev.preventDefault(); applyEdit(Math.min(s, z), Math.max(s, z), ev.key.toUpperCase(), null, true); return; }
        if (ev.key === "Backspace") { ev.preventDefault(); if (s !== z) applyEdit(Math.min(s, z), Math.max(s, z), ""); else if (s > 0) applyEdit(s - 1, s, ""); return; }
        if (ev.key === "Delete") { ev.preventDefault(); if (s !== z) applyEdit(Math.min(s, z), Math.max(s, z), ""); else if (s < n) applyEdit(s, s + 1, ""); return; }
        const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -(t.W || 60), ArrowDown: t.W || 60, Home: -t.caret, End: n - t.caret }[ev.key];
        if (move !== undefined) {
          ev.preventDefault();
          const np = Math.max(0, Math.min(n, t.caret + move));
          if (ev.shiftKey) { const anchor = t.sel ? (t.caret === t.sel.end ? t.sel.start : t.sel.end) : t.caret; select(t, Math.min(anchor, np), Math.max(anchor, np)); t.caret = np; }
          else { t.sel = null; t.caret = np; paintSelection(); renderMap(); updateStatus(); }
        }
      });
      seqBox.addEventListener("paste", (ev) => {
        const text = (ev.clipboardData && ev.clipboardData.getData("text")) || "";
        const bases = E.clean(text.replace(/^>.*$/gm, ""));
        if (!bases) return;
        ev.preventDefault();
        const t = cur(), s = t.sel ? t.sel.start : t.caret, z = t.sel ? t.sel.end : t.caret;
        applyEdit(Math.min(s, z), Math.max(s, z), bases, "Pasted " + fmt(bases.length) + " bases.");
      });

      // ------------------------------------------------------------------ toolbar and actions
      const credit = XK.credit ? XK.credit.toggle(h) : null;
      function mapSvgForExport() {
        const t = cur();
        const svg = V.mapSVG(t.c, { view: t.c.circular ? "circular" : "linear", enzymes: enzymeSet(t), light: true });
        return svg;
      }
      function exportSVG() {
        const svg = mapSvgForExport();
        if (XK.credit && XK.credit.enabled()) XK.credit.addToSVG(svg);
        download(safeName(cur().c.name) + "_map.svg", '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svg), "image/svg+xml");
      }
      function exportPNG() {
        const svg = mapSvgForExport();
        const w = +svg.getAttribute("width"), hgt = +svg.getAttribute("height");
        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }));
        const img = new Image();
        img.onload = () => {
          let cv = document.createElement("canvas"); cv.width = w * 2; cv.height = hgt * 2;
          const ctx = cv.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
          URL.revokeObjectURL(url);
          if (XK.credit && XK.credit.enabled()) cv = XK.credit.onCanvas(cv);
          const a = document.createElement("a"); a.href = cv.toDataURL("image/png"); a.download = safeName(cur().c.name) + "_map.png"; a.click();
        };
        img.onerror = () => say("The browser could not draw the map to an image.", "err");
        img.src = url;
      }
      function openFiles(files) {
        Array.from(files).forEach((f) => {
          f.text().then((txt) => {
            const recs = E.parseAny(txt);
            if (!recs.length) { say("No sequence found in " + f.name + ".", "err"); return; }
            recs.forEach((r) => { const c = r; if (!c.name || c.name === "sequence") c.name = f.name.replace(/\.\w+$/, ""); addTab(c, "Opened " + f.name); });
            renderAll();
            say("Opened " + recs.length + " construct" + (recs.length > 1 ? "s" : "") + " from " + f.name + (recs[0].meta && recs[0].meta.warn ? ". " + recs[0].meta.warn : "."));
          }, () => say("Could not read " + f.name + ".", "err"));
        });
      }
      fileIn.addEventListener("change", () => { openFiles(fileIn.files); fileIn.value = ""; });
      wrap.addEventListener("dragover", (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) { e.preventDefault(); wrap.classList.add("pe-dragging"); } });
      wrap.addEventListener("dragleave", () => wrap.classList.remove("pe-dragging"));
      wrap.addEventListener("drop", (e) => { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); wrap.classList.remove("pe-dragging"); openFiles(e.dataTransfer.files); } });

      function renderToolbar() {
        toolbar.textContent = "";
        const t = cur();
        const demoSel = h("select", { "aria-label": "Add a demo construct", ...noRemember, onchange: (e) => {
          const v = e.target.value; e.target.value = "";
          if (!v) return;
          if (v === "blank") { addTab({ name: "new_construct", seq: "", circular: true, features: [], meta: { header: [] } }, "Blank"); }
          else if (v === "gg") { C.demoGoldenGate().forEach((c) => addTab(c, "Original")); say("Added a Golden Gate demo: a BsaI destination vector and two parts. Open Clone, then Golden Gate."); }
          else { const d = E.demos()[+v]; addTab(d, "Original"); }
          renderAll();
        } }, [h("option", { value: "" }, "+ New or demo"), h("option", { value: "blank" }, "Blank construct"),
          h("option", { value: "0" }, "pUC-style vector (demo)"), h("option", { value: "1" }, "CMV-EGFP vector (demo)"), h("option", { value: "2" }, "Lentiviral-style puromycin vector (demo)"),
          h("option", { value: "3" }, "EGFP insert, EcoRI/BamHI (demo)"), h("option", { value: "gg" }, "Golden Gate set: vector + 2 parts (demo)")]);
        toolbar.append(
          btn("Open file", () => fileIn.click(), "", "Open GenBank or FASTA files as tabs"),
          demoSel,
          btn("Auto-annotate", () => {
            const r = E.applyAnnotation(t.c);
            if (!r.added.length) { say("No new library features found. Matching tolerates a few mismatches, but not insertions or deletions."); return; }
            setConstruct(t, r.construct, "Auto-annotated");
            renderAll();
            say("Added " + r.added.length + " feature" + (r.added.length > 1 ? "s" : "") + ": " + r.added.map((f) => f.label).join(", ") + ". These are suggestions from a small built-in library; check each against your plasmid\u2019s record.");
          }, "btn-primary", "Detect common promoters, tags, markers and origins"),
          undoBtn(false), undoBtn(true),
          h("span", { class: "pe-sep" }),
          btn("GenBank", () => download(safeName(t.c.name) + ".gb", E.toGenBank(t.c), "chemical/seq-na-genbank"), "", "Download as a GenBank file with features"),
          btn("FASTA", () => download(safeName(t.c.name) + ".fasta", E.toFasta(t.c), "text/plain")),
          btn("Map SVG", exportSVG), btn("Map PNG", exportPNG),
          credit);
      }
      function renderActions() {
        actionsEl.textContent = "";
        const t = cur();
        const need = (label, fn, title) => { const b = btn(label, fn, "", title); b.setAttribute("data-needs-sel", ""); b.disabled = !t.sel; return b; };
        const insIn = h("input", { type: "text", class: "pe-insert", placeholder: "Bases to insert or replace with", "aria-label": "Bases to insert or replace the selection with", spellcheck: "false", autocomplete: "off", ...noRemember });
        actionsEl.append(
          need("Copy", () => copy(E.selectionInfo(t.c, t.sel.start, t.sel.end).seq, "Copied the selected bases.")),
          need("Copy reverse complement", () => copy(E.rc(E.selectionInfo(t.c, t.sel.start, t.sel.end).seq), "Copied the reverse complement.")),
          need("Create feature", () => openFeatureForm()),
          need("Design primers", () => { state.side = "primers"; renderSide(); const r = designFromSelection(); if (r) sideBody.querySelector(".pe-primerout") && sideBody.querySelector(".pe-primerout").scrollIntoView({ block: "nearest" }); }),
          need("New tab from selection", () => { const s = E.sliceConstruct(t.c, t.sel.start, t.sel.end, false); addTab(s, "Extracted"); renderAll(); say("Extracted " + fmt(s.seq.length) + " bp into a new tab."); }),
          h("span", { class: "pe-editrow" }, [insIn,
            btn("Replace", () => { const s = t.sel ? t.sel.start : t.caret, z = t.sel ? t.sel.end : t.caret; applyEdit(Math.min(s, z), Math.max(s, z), insIn.value, "Applied."); }, "", "Replace the selection with these bases, or insert at the cursor"),
            btn("Delete", () => { if (!t.sel) { say("Select bases to delete first."); return; } applyEdit(t.sel.start, t.sel.end, ""); }),
            undoBtn(false), undoBtn(true)]));
        const form = h("div", { class: "pe-featform", hidden: "" });
        actionsEl.appendChild(form);
        actionsEl._form = form;
      }
      function openFeatureForm() {
        const t = cur(), form = actionsEl._form;
        form.hidden = false; form.textContent = "";
        const name = h("input", { type: "text", value: "new_feature", "aria-label": "Feature name", ...noRemember });
        const type = h("select", { "aria-label": "Feature type", ...noRemember }, ["misc_feature", "CDS", "promoter", "terminator", "rep_origin", "polyA_signal", "regulatory", "primer_bind", "protein_bind"].map((v) => h("option", { value: v }, v)));
        const strand = h("select", { "aria-label": "Strand", ...noRemember }, [["1", "Plus (forward)"], ["-1", "Minus (reverse)"]].map(([v, l]) => h("option", { value: v }, l)));
        const color = h("input", { type: "color", value: "#7a3ff2", "aria-label": "Feature colour", ...noRemember });
        type.addEventListener("change", () => { color.value = E.TYPE_COLOR[type.value] || "#7a3ff2"; });
        form.append(name, type, strand, color,
          btn("Add feature", () => {
            const c = E.clone(t.c);
            c.features.push(E.newFeature({ type: type.value, label: name.value.trim() || "feature", start: t.sel.start, end: t.sel.end, strand: +strand.value, color: color.value }));
            setConstruct(t, c); form.hidden = true; renderAll(true); say("Feature added.");
          }, "btn-primary"), btn("Cancel", () => { form.hidden = true; }));
        name.focus(); name.select();
      }

      // ------------------------------------------------------------------ tabs
      function renderTabs() {
        tabBar.textContent = "";
        tabs.forEach((t) => {
          const on = t.id === curId;
          const b = h("button", { type: "button", role: "tab", class: "pe-tab" + (on ? " on" : ""), "aria-selected": on ? "true" : "false", title: t.c.name + ", " + fmt(t.c.seq.length) + " bp",
            onclick: () => { curId = t.id; renderAll(); } }, [h("span", { class: "pe-tab-name" }, t.c.name), h("small", null, fmt(t.c.seq.length) + " bp")]);
          const x = h("span", { class: "pe-tab-x", role: "button", tabindex: "0", "aria-label": "Close " + t.c.name, title: "Close this tab" }, "\u00d7");
          const close = (e) => { e.stopPropagation(); if (tabs.length === 1) { say("Keep at least one tab open."); return; } const i = tabs.indexOf(t); tabs.splice(i, 1); if (curId === t.id) curId = tabs[Math.max(0, i - 1)].id; renderAll(); };
          x.addEventListener("click", close);
          x.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); close(e); } });
          b.appendChild(x);
          tabBar.appendChild(b);
        });
      }

      // ------------------------------------------------------------------ inspector
      const SIDE = [["features", "Features"], ["digest", "Digest & gel"], ["clone", "Clone"], ["primers", "Primers"], ["sanger", "Sanger"]];
      function renderSide() {
        sideTabs.textContent = "";
        SIDE.forEach(([id, label]) => sideTabs.appendChild(h("button", { type: "button", role: "tab", class: "pe-stab" + (state.side === id ? " on" : ""), "aria-selected": state.side === id ? "true" : "false",
          onclick: () => { state.side = id; renderSide(); } }, label)));
        sideBody.textContent = "";
        ({ features: sideFeatures, digest: sideDigest, clone: sideClone, primers: sidePrimers, sanger: sideSanger })[state.side]();
      }
      const field = (label, control, hint) => h("label", { class: "pe-field" }, [h("span", null, label), control, hint ? h("small", null, hint) : null]);
      const selectEl = (opts, value, onchange, label) => h("select", { "aria-label": label || null, onchange, ...noRemember }, opts.map(([v, l]) => h("option", { value: v, selected: String(v) === String(value) }, l)));
      const table = (head, rows, cls) => h("table", { class: "pe-table " + (cls || "") }, [h("thead", null, h("tr", null, head.map((x) => h("th", null, x)))), h("tbody", null, rows.map((r) => h("tr", null, r.map((x) => h("td", null, x)))))]);

      // --- features
      function sideFeatures() {
        const t = cur(), c = t.c;
        if (!c.features.length) { sideBody.appendChild(h("p", { class: "pe-empty" }, "No features yet. Use Auto-annotate, or select bases and choose Create feature.")); return; }
        const rows = c.features.map((f, i) => {
          const name = h("input", { type: "text", value: f.label, "aria-label": "Name of feature " + (i + 1), ...noRemember });
          name.addEventListener("change", () => { const cc = E.clone(c); cc.features[i].label = name.value; setConstruct(t, cc); renderMap(); renderSeq(); });
          const col = h("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(E.colorOf(f)) ? E.colorOf(f) : "#6e6e73", "aria-label": "Colour of " + f.label, ...noRemember });
          col.addEventListener("change", () => { const cc = E.clone(c); cc.features[i].color = col.value; setConstruct(t, cc); renderMap(); renderSeq(); });
          return [name, f.type, (f.start + 1) + ".." + (f.end || c.seq.length), f.strand === -1 ? "\u2212" : "+", fmt(E.featureLen(c, f)), col,
            h("span", { class: "pe-rowbtns" }, [btn("Go", () => onFeature(i), "", "Select this feature"),
              btn("Remove", () => { const cc = E.clone(c); cc.features.splice(i, 1); setConstruct(t, cc); renderAll(true); }, "", "Remove this annotation (the bases stay)")])];
        });
        sideBody.appendChild(h("div", { class: "pe-scroll" }, table(["Name", "Type", "Range", "Strand", "bp", "Colour", ""], rows)));
      }

      // --- digest and virtual gel
      function gelSVG(lanesIn) {
        const G = XK.gelPhysics, H = 210, top = 22, laneW = 54, W = 30 + (lanesIn.length) * laneW;
        const svg = document.createElementNS(NS, "svg");
        svg.setAttribute("viewBox", "0 0 " + W + " " + (H + 30)); svg.setAttribute("class", "pe-gel"); svg.setAttribute("role", "img");
        svg.setAttribute("aria-label", "Simulated 1% agarose gel with a DNA ladder");
        const add = (tag, a, text) => { const n = document.createElementNS(NS, tag); Object.entries(a).forEach(([k, v]) => n.setAttribute(k, v)); if (text !== undefined) n.textContent = text; svg.appendChild(n); return n; };
        add("rect", { x: 0, y: 0, width: W, height: H + 30, rx: 8, fill: "#1d2430" });
        const opts = { mode: "dna", percent: 1, volts: 100, minutes: 45 };
        const scale = (H - top - 8) / G.GEL_CM.dna;
        lanesIn.forEach((ln, li) => {
          const x = 18 + li * laneW;
          add("rect", { x: x + 4, y: top - 8, width: laneW - 14, height: 6, rx: 1, fill: "#0e131b" });
          add("text", { x: x + laneW / 2 - 5, y: H + 20, "text-anchor": "middle", "font-size": 9, fill: "#cbd5e1" }, ln.label);
          G.lane(ln.sizes, opts).forEach((b) => {
            if (!b.onGel) return;
            const weight = ln.ladder ? 0.55 : Math.max(0.45, Math.min(1, b.size / 2500));
            add("rect", { x: x + 4, y: top + b.cm * scale, width: laneW - 14, height: ln.ladder ? 2 : 3.2, rx: 1, fill: "#e8f1ff", "fill-opacity": weight });
            if (ln.ladder && (b.size === 500 || b.size === 1000 || b.size === 3000 || b.size === 10000)) add("text", { x: x - 3, y: top + b.cm * scale + 3, "text-anchor": "end", "font-size": 7, fill: "#94a3b8" }, b.size >= 1000 ? (b.size / 1000) + "k" : b.size);
          });
        });
        return svg;
      }
      function sideDigest() {
        const t = cur(), c = t.c;
        const all = E.ENZYME_NAMES;
        const counts = {};
        all.forEach((nm) => { counts[nm] = E.cuts(c.seq, c.circular, nm).length; });
        const opt = (blank) => [[blank ? "" : all[0], blank ? "None" : all[0]]].concat(all.filter((x) => blank || x !== all[0]).map((nm) => [nm, nm + " (" + counts[nm] + (counts[nm] === 1 ? " cut)" : " cuts)")]));
        const full = all.map((nm) => [nm, nm + " (" + counts[nm] + (counts[nm] === 1 ? " cut)" : " cuts)")]);
        const firstCutter = E.MCS_ENZYMES.find((nm) => counts[nm] === 1) || E.MCS_ENZYMES.find((nm) => counts[nm] > 1) || "EcoRI";
        const e1 = selectEl(full, state.d1 && counts[state.d1] > 0 ? state.d1 : firstCutter, () => run(), "Enzyme 1");
        const e2 = selectEl([["", "None (single digest)"]].concat(full), state.d2 === undefined ? "" : state.d2, () => run(), "Enzyme 2");
        const out = h("div", { class: "pe-digest-out" });
        function run() {
          state.d1 = e1.value; state.d2 = e2.value;
          const names = [e1.value, e2.value].filter(Boolean);
          out.textContent = "";
          const frags = E.digest(c, names);
          const uncut = [c.seq.length];
          const cutN = names.reduce((s, nm) => s + counts[nm], 0);
          if (!frags.length) { out.appendChild(h("p", { class: "pe-empty" }, names.join(" + ") + " does not cut this " + (c.circular ? "circular" : "linear") + " sequence.")); }
          else {
            const sorted = frags.slice().sort((a, b) => b.size - a.size);
            const rows = sorted.map((f, i) => {
              const L = E.endOf(f, "L"), R = E.endOf(f, "R");
              const end = (e, enz) => (enz || "end") + (e.kind === "blunt" ? " blunt" : " " + e.kind + " " + e.seq);
              return [String(i + 1), fmt(f.size) + " bp", (f.startAbs + 1) + " +", end(L, f.leftEnz), end(R, f.rightEnz),
                btn("Select", () => { select(t, f.startAbs, (f.startAbs + f.size) % c.seq.length || c.seq.length, { scroll: true }); }, "", "Select this fragment in the sequence")];
            });
            out.appendChild(h("div", { class: "pe-digest-grid" }, [
              h("div", { class: "pe-scroll" }, table(["#", "Size", "Starts at", "Left end", "Right end", ""], rows)),
              gelSVG([{ label: "Ladder", sizes: XK.gelPhysics.LADDERS.dna["1kb-plus"].sizes, ladder: true }, { label: "Digest", sizes: frags.map((f) => f.size) }, { label: "Uncut", sizes: uncut }])]));
            out.appendChild(h("p", { class: "pe-note" }, "Simulated 1% agarose, 100 V, 45 min. Band brightness is only a rough guide to mass. Sizes are top-strand lengths; sticky ends are listed per fragment. " + (c.circular && cutN === 1 ? "A single cut opens the circle to one linear fragment." : "")));
          }
        }
        sideBody.append(h("div", { class: "pe-row2" }, [field("Enzyme 1", e1), field("Enzyme 2", e2)]), out);
        run();
      }

      // --- clone wizards
      function fragChoices(c, names) {
        const frags = E.digest(c, names.filter(Boolean)).sort((a, b) => b.size - a.size);
        return frags;
      }
      function fragLabel(f, i) { return (i + 1) + ": " + fmt(f.size) + " bp (" + (f.leftEnz || "end") + " to " + (f.rightEnz || "end") + ")"; }
      function openProduct(c, label, parents) {
        const t = cur();
        const hist = [{ label: "Original", c: stamp(t.c) }].concat(parents || [], [{ label, c: stamp(c) }]);
        const nt = addTab(c, label, hist);
        nt.parentId = t.id;
        renderAll();
      }
      function sideClone() {
        const wz = [["ligation", "Restriction & ligation"], ["gibson", "Gibson / homology"], ["golden", "Golden Gate"], ["mutate", "Site-directed mutagenesis"]];
        sideBody.appendChild(h("div", { class: "pe-wiz-nav", role: "tablist" }, wz.map(([id, l]) => h("button", { type: "button", role: "tab", class: "pe-wtab" + (state.wizard === id ? " on" : ""), "aria-selected": state.wizard === id ? "true" : "false",
          onclick: () => { state.wizard = id; renderSide(); } }, l))));
        const body = h("div", { class: "pe-wiz" });
        sideBody.appendChild(body);
        ({ ligation: wizLigation, gibson: wizGibson, golden: wizGolden, mutate: wizMutate })[state.wizard](body);
      }
      function others() { return tabs.filter((x) => x.id !== curId); }
      function enzPair(label, defA, defB, onchange) {
        const full = E.ENZYME_NAMES.map((nm) => [nm, nm]);
        const a = selectEl(full, defA, onchange, label + " enzyme 1"), b = selectEl([["", "None"]].concat(full), defB, onchange, label + " enzyme 2");
        return { a, b, el: h("div", { class: "pe-row2" }, [field(label + " enzyme 1", a), field(label + " enzyme 2 (optional)", b)]) };
      }
      function wizLigation(body) {
        const t = cur();
        const o = others();
        body.appendChild(h("p", { class: "pe-note" }, "Cut this construct (the backbone) and another tab (the insert) with the same enzymes, pick one fragment from each, and check that the sticky ends fit in either orientation."));
        if (!o.length) { body.appendChild(h("p", { class: "pe-empty" }, "Open a second construct to use as the insert (New, then the EGFP insert demo).")); return; }
        const bbEnz = enzPair("Backbone", state.l1 || "EcoRI", state.l2 === undefined ? "BamHI" : state.l2, () => refresh());
        const defIns = (o.find((x) => !x.c.circular) || o[o.length - 1]).id;   // an insert is usually a linear piece
        const insSel = selectEl(o.map((x) => [x.id, x.c.name + " (" + fmt(x.c.seq.length) + " bp)"]), state.lIns && o.some((x) => x.id === state.lIns) ? state.lIns : defIns, () => refresh(), "Insert construct");
        const insEnz = enzPair("Insert", state.l1 || "EcoRI", state.l2 === undefined ? "BamHI" : state.l2, () => refresh());
        const bbFrag = selectEl([], "", () => run(), "Backbone fragment"), insFrag = selectEl([], "", () => run(), "Insert fragment");
        const out = h("div", { class: "pe-wiz-out" });
        body.append(bbEnz.el, field("Insert from", insSel), insEnz.el, h("div", { class: "pe-row2" }, [field("Backbone fragment", bbFrag), field("Insert fragment", insFrag)]), out);
        function fill(selEl, frags, prefer) {
          selEl.textContent = "";
          frags.forEach((f, i) => selEl.appendChild(h("option", { value: i, selected: i === prefer }, fragLabel(f, i))));
        }
        let bbF = [], insF = [];
        function refresh() {
          state.l1 = bbEnz.a.value; state.l2 = bbEnz.b.value; state.lIns = insSel.value;
          bbF = fragChoices(t.c, [bbEnz.a.value, bbEnz.b.value]);
          const src = tabs.find((x) => x.id === insSel.value);
          insF = src ? fragChoices(src.c, [insEnz.a.value, insEnz.b.value]) : [];
          fill(bbFrag, bbF, 0);
          // Prefer the insert fragment that has a different end enzyme on each side, as a directional insert does.
          const pref = Math.max(0, insF.findIndex((f) => f.leftEnz && f.rightEnz && f.leftEnz !== f.rightEnz));
          fill(insFrag, insF, pref);
          run();
        }
        function run() {
          out.textContent = "";
          const bf = bbF[+bbFrag.value], inf = insF[+insFrag.value];
          if (!bf || !inf) { out.appendChild(XK.benchAlerts([{ level: "err", text: "One of the constructs is not cut by these enzymes, so there is no fragment to use." }])); return; }
          const r = C.ligationOptions(bf, inf, t.c.name + "_" + (tabs.find((x) => x.id === insSel.value) || { c: { name: "ins" } }).c.name);
          const lines = [];
          const show = (name, res) => {
            const box = h("div", { class: "pe-opt " + (res.ok ? "ok" : "bad") });
            box.appendChild(h("b", null, name + ": " + (res.ok ? "ends are compatible" : "ends do not fit")));
            res.junctions.forEach((j) => box.appendChild(h("div", { class: "pe-junc" }, (j.left) + " end + " + (j.right) + " end: " + (j.compatible ? (j.rightEnd.kind === "blunt" ? "blunt" : j.rightEnd.kind + " overhang " + j.rightEnd.seq) : "incompatible (" + C.endLabel(j.rightEnd) + " vs " + C.endLabel(j.leftEnd) + ")"))));
            if (res.ok) {
              box.appendChild(h("div", null, "Product: " + fmt(res.construct.seq.length) + " bp, circular."));
              (res.warnings || []).forEach((w) => box.appendChild(h("div", { class: "pe-warnline" }, w)));
              box.appendChild(btn("Open product in new tab", () => {
                openProduct(res.construct, "Ligated", [{ label: "Digested (" + [bbEnz.a.value, bbEnz.b.value].filter(Boolean).join(" + ") + ")", c: { name: bf.leftEnz + "-backbone", seq: E.topText(bf), circular: false, features: bf.features, meta: { header: [] } } }]);
                say("Ligation product opened as a new tab.");
              }, "btn-primary"));
            }
            return box;
          };
          lines.push(show("Insert as drawn", r.forward), show("Insert reversed", r.reverse));
          out.append(...lines);
          if (r.forward.ok && r.reverse.ok) out.appendChild(XK.benchAlerts(["Both orientations fit, so the insert can ligate either way round. Use two different, incompatible enzymes for a directional clone."]));
          if (!r.forward.ok && !r.reverse.ok) out.appendChild(XK.benchAlerts([{ level: "err", text: "Incompatible overhangs: this backbone and insert cannot be ligated in either orientation with these ends." }]));
          if (r.backboneReCloses) out.appendChild(XK.benchAlerts(["The backbone\u2019s own two ends are compatible, so it can re-close without an insert (dephosphorylate it or use two incompatible enzymes)."]));
        }
        refresh();
      }
      function wizGibson(body) {
        const t = cur();
        const o = others();
        body.appendChild(h("p", { class: "pe-note" }, "Linearise this construct (the backbone) with one or two enzymes, choose an insert, and get forward and reverse primers that carry an 18\u201325 bp overlap onto the backbone ends. The product closes the backbone around the insert."));
        const enz = enzPair("Linearise with", state.g1 || "EcoRI", state.g2 === undefined ? "BamHI" : state.g2, () => refresh());
        const srcOpts = o.map((x) => ["tab:" + x.id, x.c.name + " (whole sequence, " + fmt(x.c.seq.length) + " bp)"]);
        if (t.sel) srcOpts.push(["sel", "Selection in this tab (" + fmt(selLen(t)) + " bp)"]);
        if (!srcOpts.length) { body.appendChild(h("p", { class: "pe-empty" }, "Open a second construct to use as the insert, or select bases in this tab.")); return; }
        const wantSrc = state.gSrc && srcOpts.some((x) => x[0] === state.gSrc) ? state.gSrc : "tab:" + (o.find((x) => !x.c.circular) || o[o.length - 1] || { id: "" }).id;
        const src = selectEl(srcOpts, srcOpts.some((x) => x[0] === wantSrc) ? wantSrc : srcOpts[0][0], () => run(), "Insert source");
        const ov = h("input", { type: "number", min: "18", max: "25", value: state.gOv || "20", "aria-label": "Overlap length in bp", ...noRemember });
        ov.addEventListener("input", () => run());
        const bbFrag = selectEl([], "", () => run(), "Backbone fragment");
        const out = h("div", { class: "pe-wiz-out" });
        body.append(enz.el, h("div", { class: "pe-row2" }, [field("Backbone fragment", bbFrag), field("Overlap (bp)", ov, "18\u201325 recommended")]), field("Insert", src), out);
        let frags = [];
        function refresh() {
          state.g1 = enz.a.value; state.g2 = enz.b.value;
          frags = fragChoices(t.c, [enz.a.value, enz.b.value]);
          bbFrag.textContent = "";
          frags.forEach((f, i) => bbFrag.appendChild(h("option", { value: i }, fragLabel(f, i))));
          run();
        }
        function run() {
          state.gSrc = src.value; state.gOv = ov.value;
          out.textContent = "";
          const bf = frags[+bbFrag.value];
          if (!bf) { out.appendChild(XK.benchAlerts([{ level: "err", text: "These enzymes do not cut this construct, so there is no linear backbone." }])); return; }
          let insert;
          if (src.value === "sel") { const s = E.sliceConstruct(t.c, t.sel.start, t.sel.end, false); insert = { seq: s.seq, features: s.features, name: "selection" }; }
          else { const x = tabs.find((q) => "tab:" + q.id === src.value); insert = { seq: x.c.seq, features: x.c.features, name: x.c.name }; }
          const r = C.gibson({ seq: E.topText(bf), features: bf.features }, insert, { overlap: +ov.value || 20, name: t.c.name + "_" + insert.name + "_gibson" });
          if (!r.ok) { out.appendChild(XK.benchAlerts([{ level: "err", text: r.error }])); return; }
          if (r.warnings.length) out.appendChild(XK.benchAlerts(r.warnings));
          const rows = r.primers.map((p) => [p.name, h("code", { class: "pe-seqcell" }, [h("span", { class: "pe-tail" }, p.seq.slice(0, p.tail)), p.seq.slice(p.tail)]), p.seq.length + " nt", p.tail + " + " + p.anneal, p.annealTm === null ? "\u2013" : p.annealTm.toFixed(1) + " \u00b0C", btn("Copy", () => copy(p.seq, "Copied " + p.name + "."))]);
          out.appendChild(h("div", { class: "pe-scroll" }, table(["Primer", "Sequence 5\u2032\u21923\u2032 (overlap tail shaded)", "Length", "Tail + anneal", "Anneal Tm", ""], rows)));
          out.appendChild(h("p", { class: "pe-note" }, "Insert PCR product: " + fmt(r.ampliconSize) + " bp. Assembled construct: " + fmt(r.productSize) + " bp. Annealing Tm uses the nearest-neighbour model at 50 mM Na+ and 250 nM primer; the tail is not counted."));
          out.appendChild(btn("Open assembled construct in new tab", () => {
            openProduct(r.product, "Assembled", [{ label: "Linearised (" + [enz.a.value, enz.b.value].filter(Boolean).join(" + ") + ")", c: { name: t.c.name + "_linear", seq: E.topText(bf), circular: false, features: bf.features, meta: { header: [] } } }]);
            say("Assembled construct opened as a new tab.");
          }, "btn-primary"));
        }
        refresh();
      }
      function wizGolden(body) {
        const t = cur();
        body.appendChild(h("p", { class: "pe-note" }, "Choose a Type IIS enzyme and the constructs to join (a destination vector and the parts). Each is cut, pieces that still carry a site are discarded, and the rest are ordered by their 4-nt overhangs into one circle."));
        const enz = selectEl(E.GOLDEN_GATE.map((x) => [x, x]), state.ggEnz || "BsaI", () => refresh(), "Type IIS enzyme");
        const list = h("div", { class: "pe-checks" });
        const out = h("div", { class: "pe-wiz-out" });
        body.append(field("Enzyme", enz), list, out, btn("Add the Golden Gate demo set", () => { C.demoGoldenGate().forEach((c) => addTab(c, "Original")); say("Added a BsaI destination vector and two parts."); renderAll(); }));
        const chosen = state.ggSel || (state.ggSel = {});
        function refresh() {
          state.ggEnz = enz.value;
          list.textContent = "";
          tabs.forEach((x) => {
            const k = E.cuts(x.c.seq, x.c.circular, enz.value).length;
            const cb = h("input", { type: "checkbox", ...noRemember, checked: chosen[x.id] === undefined ? k > 0 : chosen[x.id], onchange: () => { chosen[x.id] = cb.checked; } });
            list.appendChild(h("label", { class: "pe-check" }, [cb, " " + x.c.name + " \u00b7 " + fmt(x.c.seq.length) + " bp \u00b7 " + k + " " + enz.value + " site" + (k === 1 ? "" : "s") + (x.id === curId ? " (this tab)" : "")]));
          });
          list.appendChild(btn("Assemble", run, "btn-primary"));
        }
        function run() {
          out.textContent = "";
          const parts = tabs.filter((x) => { const k = E.cuts(x.c.seq, x.c.circular, enz.value).length; return chosen[x.id] === undefined ? k > 0 : chosen[x.id]; });
          if (parts.length < 1) { out.appendChild(XK.benchAlerts([{ level: "err", text: "Tick at least one construct." }])); return; }
          const r = C.goldenGate(parts.map((x) => x.c), enz.value, parts.map((x) => x.c.name).join("+") + "_GG");
          if (r.errors && r.errors.length) out.appendChild(XK.benchAlerts(r.errors.map((e) => ({ level: "err", text: e }))));
          if (r.notes && r.notes.length) out.appendChild(XK.benchAlerts(r.notes));
          if (r.order) {
            out.appendChild(h("div", { class: "pe-scroll" }, table(["Order", "Part", "Left overhang", "Right overhang", "Orientation"], r.order.map((p, i) => [String(i + 1), p.label, p.left || "blunt", p.right || "blunt", p.reversed ? "reversed" : "as drawn"]))));
            out.appendChild(h("p", { class: "pe-note" }, "Joins are checked end to end, including the last part back to the first. Each overhang appears once on each side of its junction."));
            const sc = r.overhangScreen;
            if (sc) {
              const al = [];
              sc.palindromes.forEach((x) => al.push({ level: "warn", text: "Overhang " + x + " is palindromic and can pair with itself." }));
              sc.collisions.forEach((x) => al.push({ level: "warn", text: "Overhangs " + x[0] + " and " + x[1] + " are reverse complements of each other." }));
              sc.nearMatches.forEach((x) => al.push({ level: "warn", text: "Overhangs " + x[0] + " and " + x[1] + " differ at one position and may mis-ligate." }));
              sc.homopolymers.forEach((x) => al.push({ level: "warn", text: "Overhang " + x + " is a single repeated base, which ligates poorly." }));
              if (al.length) out.appendChild(XK.benchAlerts(al));
              const sg = C.suggestOverhangs(sc.overhangs.length, [], 2);
              out.appendChild(h("p", { class: "pe-note" }, "Overhang screen (heuristic, no measured ligation data): checks palindromes, duplicates, reverse-complement pairs and one-base near-matches. Not suited to judging mismatch ligation by base and position; use measured fidelity tables for that. Example non-interfering set of " + sg.overhangs.length + ": " + sg.overhangs.join(", ") + "."));
            }
          }
          if (r.ok && r.construct) {
            out.appendChild(h("p", null, "Product: " + fmt(r.construct.seq.length) + " bp, circular, no " + enz.value + " site left."));
            out.appendChild(btn("Open product in new tab", () => { openProduct(r.construct, "Golden Gate", parts.map((x) => ({ label: "Part: " + x.c.name, c: stamp(x.c) }))); say("Golden Gate product opened as a new tab."); }, "btn-primary"));
          }
        }
        refresh();
      }
      function wizMutate(body) {
        const t = cur(), c = t.c;
        body.appendChild(h("p", { class: "pe-note" }, "Pick a coding feature and a codon, choose the new amino acid, and get a mutated construct plus primers. The codon with the fewest base changes is used."));
        const cdsIdx = c.features.map((f, i) => i).filter((i) => c.features[i].type === "CDS" || E.featureLen(c, c.features[i]) % 3 === 0);
        if (!cdsIdx.length) { body.appendChild(h("p", { class: "pe-empty" }, "No coding feature here. Auto-annotate, or select an open reading frame and create a CDS feature.")); return; }
        const fsel = selectEl(cdsIdx.map((i) => [i, c.features[i].label + " (" + (c.features[i].start + 1) + ".." + (c.features[i].end || c.seq.length) + ", " + Math.floor(E.featureLen(c, c.features[i]) / 3) + " codons)"]), state.mf !== undefined && cdsIdx.includes(+state.mf) ? state.mf : cdsIdx[0], () => run(), "Coding feature");
        const num = h("input", { type: "number", min: "1", value: state.mn || "2", "aria-label": "Codon number", ...noRemember });
        num.addEventListener("input", () => run());
        const aa = selectEl(Object.keys(C.SYN).map((k) => [k, k === "*" ? "* (stop)" : k + " (" + E.AA_NAME[k] + ")"]), state.ma || "A", () => run(), "New amino acid");
        const style = selectEl([["overlap", "Complementary pair (QuikChange-style)"], ["back-to-back", "Back-to-back, non-overlapping"]], state.ms || "overlap", () => run(), "Primer style");
        const info = h("p", { class: "pe-note" });
        const out = h("div", { class: "pe-wiz-out" });
        body.append(field("Coding feature", fsel), h("div", { class: "pe-row2" }, [field("Codon number", num), field("Change to", aa)]), field("Primer style", style), info, out);
        function run() {
          state.mf = fsel.value; state.mn = num.value; state.ma = aa.value; state.ms = style.value;
          out.textContent = "";
          const f = c.features[+fsel.value];
          const pos = E.featurePositions(c, f), k = +num.value;
          if (k >= 1 && k * 3 <= pos.length) { const cd = [0, 1, 2].map((j) => (f.strand === -1 ? E.rc(c.seq[pos[(k - 1) * 3 + j]]) : c.seq[pos[(k - 1) * 3 + j]])).join(""); info.textContent = "Codon " + k + " is " + cd + ", " + (E.AA_NAME[E.codon(cd)] || "?") + "."; } else info.textContent = "";
          const r = C.mutagenesis(c, +fsel.value, k, aa.value, style.value);
          if (!r.ok) { out.appendChild(XK.benchAlerts([{ level: "err", text: r.error }])); return; }
          if (r.warnings.length) out.appendChild(XK.benchAlerts(r.warnings));
          out.appendChild(h("p", null, [h("b", null, r.label), " : " + r.oldCodon + " \u2192 " + r.newCodon + " (" + r.changed + " base" + (r.changed > 1 ? "s" : "") + " changed)"]));
          out.appendChild(h("div", { class: "pe-scroll" }, table(["Primer", "Sequence 5\u2032\u21923\u2032", "Length", "Tm (perfect match)", ""], r.primers.map((p) => [p.name, h("code", { class: "pe-seqcell" }, p.seq), p.seq.length + " nt", p.tm === null ? "\u2013" : p.tm.toFixed(1) + " \u00b0C", btn("Copy", () => copy(p.seq, "Copied " + p.name + "."))]))));
          out.appendChild(h("p", { class: "pe-note" }, r.note));
          out.appendChild(btn("Open mutated construct in new tab", () => { openProduct(r.construct, "Mutated " + r.label); say("Mutated construct opened as a new tab."); }, "btn-primary"));
        }
        run();
      }

      // --- primers
      function designFromSelection() {
        const t = cur(), out = sideBody.querySelector(".pe-primerout");
        if (!out) return null;
        out.textContent = "";
        if (!t.sel) { out.appendChild(h("p", { class: "pe-empty" }, "Select a region (at least 40 bp) in the sequence, then press Design.")); return null; }
        const ft = sideBody.querySelector(".pe-ftail") ? sideBody.querySelector(".pe-ftail").value : "", rt = sideBody.querySelector(".pe-rtail") ? sideBody.querySelector(".pe-rtail").value : "";
        const s = t.sel.start, z = t.sel.start <= t.sel.end ? t.sel.end : t.sel.end + t.c.seq.length;
        const sub = t.sel.start <= t.sel.end ? t.c : { seq: t.c.seq + t.c.seq, circular: false };
        const r = C.designPrimers(sub, s, z, { fTail: ft, rTail: rt });
        if (!r.ok) { out.appendChild(XK.benchAlerts([{ level: "err", text: r.error }])); return null; }
        const rows = r.primers.map((p) => [p.name, h("code", { class: "pe-seqcell" }, [h("span", { class: "pe-tail" }, p.seq.slice(0, p.tail)), p.seq.slice(p.tail)]), p.seq.length + " nt", p.annealTm.toFixed(1) + " \u00b0C", p.gc.toFixed(0) + "%", btn("Copy", () => copy(p.seq, "Copied primer " + p.name + "."))]);
        out.appendChild(h("div", { class: "pe-scroll" }, table(["Primer", "Sequence 5\u2032\u21923\u2032 (tail shaded)", "Length", "Anneal Tm", "GC", ""], rows)));
        out.appendChild(h("p", { class: "pe-note" }, "Product " + fmt(r.product) + " bp. Primers are 18\u201332 nt, grown until the annealing part reaches about 60 \u00b0C (nearest-neighbour, 50 mM Na+, 250 nM). Check for hairpins and dimers in the primer designer before ordering."));
        return r;
      }
      function sidePrimers() {
        const t = cur();
        const ta = h("textarea", { class: "tk-ta pe-primers", rows: 4, spellcheck: "false", placeholder: "One primer per line: name then sequence, or just the sequence.\nM13_fwd GTAAAACGACGGCCAGT", ...noRemember });
        ta.value = state.primerText || "";
        const out = h("div", { class: "pe-primerscan" });
        const scan = () => {
          state.primerText = ta.value;
          out.textContent = "";
          const lines = ta.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          if (!lines.length) return;
          const rows = [], found = [];
          lines.forEach((ln, i) => {
            const m = /^(\S+)\s+([A-Za-z\s]+)$/.exec(ln);
            const name = m ? m[1] : "primer_" + (i + 1), seq = E.clean(m ? m[2] : ln);
            if (seq.length < 12) { rows.push([name, seq.length + " nt", "too short (needs 12 or more)", "", "", ""]); return; }
            const sites = C.primerSites(t.c, seq);
            if (!sites.length) rows.push([name, seq.length + " nt", "no binding site", "", "", ""]);
            sites.forEach((s) => { found.push({ name, s }); rows.push([name, seq.length + " nt", (s.start + 1) + ".." + s.end + (s.strand === -1 ? " (reverse)" : " (forward)"), s.matched + " nt", s.tail ? s.tail + " nt tail" : "none", E.tmOf(E.span(t.c.seq, s.start, s.end, true)) === null ? "\u2013" : E.tmOf(E.span(t.c.seq, s.start, s.end, true)).toFixed(1) + " \u00b0C"]); });
          });
          out.appendChild(h("div", { class: "pe-scroll" }, table(["Primer", "Length", "Binds at", "3\u2032 match", "5\u2032 tail", "Tm (bound part)"], rows)));
          out.appendChild(h("p", { class: "pe-note" }, "A site is the longest exact match of the primer\u2019s 3\u2032 end (12 nt or more); anything 5\u2032 of it is reported as a non-annealing tail. Mismatches inside the binding part are not tolerated here."));
          if (found.length) out.appendChild(btn("Show binding sites as features", () => {
            const c = E.clone(t.c);
            found.forEach(({ name, s }) => c.features.push(E.newFeature({ type: "primer_bind", label: name, start: s.start, end: s.end, strand: s.strand, color: "#b3267a" })));
            setConstruct(t, c, "Primers added"); renderAll(true); say("Added " + found.length + " primer binding feature" + (found.length > 1 ? "s" : "") + ".");
          }));
        };
        const ftail = h("input", { type: "text", class: "pe-ftail", placeholder: "e.g. GAATTC", "aria-label": "Forward primer 5' tail", spellcheck: "false", ...noRemember });
        const rtail = h("input", { type: "text", class: "pe-rtail", placeholder: "e.g. GGATCC", "aria-label": "Reverse primer 5' tail", spellcheck: "false", ...noRemember });
        sideBody.append(
          h("h3", { class: "pe-h3" }, "Find primer binding sites"), ta, btn("Scan", scan, "btn-primary"), out,
          h("h3", { class: "pe-h3" }, "Design primers for the selection"),
          h("div", { class: "pe-row2" }, [field("Forward 5\u2032 tail (optional)", ftail), field("Reverse 5\u2032 tail (optional)", rtail)]),
          btn("Design from selection", () => designFromSelection(), "btn-primary"), h("div", { class: "pe-primerout" }));
        if (ta.value) scan();
      }

      // --- sanger
      let sanger = null;   // {trace, aln, name}
      function drawTrace(trace, aln, refPos) {
        const w = C.traceAt(trace, aln, refPos, 7);
        if (!w) return h("p", { class: "pe-empty" }, "No read base covers this position.");
        const COLOR = { A: "#1e9e4a", C: "#2563d9", G: "#1a1a1a", T: "#d4342c" };
        const COMP = { A: "T", T: "A", C: "G", G: "C" };
        const Wd = 520, Hh = 150, top = 14, bot = 112;
        const x0 = w.x0, x1 = w.x1, span = Math.max(1, x1 - x0);
        const X = (x) => (w.reversed ? Wd - ((x - x0) / span) * Wd : ((x - x0) / span) * Wd);
        const svg = document.createElementNS(NS, "svg");
        svg.setAttribute("viewBox", "0 0 " + Wd + " " + Hh); svg.setAttribute("class", "pe-trace"); svg.setAttribute("role", "img");
        svg.setAttribute("aria-label", "Chromatogram around reference base " + (refPos + 1));
        const add = (tag, a, text) => { const n = document.createElementNS(NS, tag); Object.entries(a).forEach(([k, v]) => n.setAttribute(k, v)); if (text !== undefined) n.textContent = text; svg.appendChild(n); return n; };
        let max = 1;
        for (const b of "ACGT") for (let x = Math.floor(x0); x <= x1; x++) max = Math.max(max, trace.traces[b][x] || 0);
        for (const b of "ACGT") {
          let d = "";
          for (let x = Math.floor(x0); x <= x1; x++) d += (d ? "L" : "M") + X(x).toFixed(1) + " " + (bot - ((trace.traces[b][x] || 0) / max) * (bot - top)).toFixed(1);
          add("path", { d, fill: "none", stroke: COLOR[w.reversed ? COMP[b] : b], "stroke-width": 1.4 });
        }
        w.cols.forEach((col) => {
          const x = X(trace.locs[col.readIdx]);
          const base = w.reversed ? COMP[col.base] || col.base : col.base;
          if (col === w.focus) add("rect", { x: x - 9, y: 2, width: 18, height: Hh - 4, fill: "#f0a640", "fill-opacity": 0.22 });
          add("text", { x, y: bot + 14, "text-anchor": "middle", "font-size": 11, "font-weight": 700, fill: COLOR[base] || "#444" }, col.type === "I" ? base : base);
          add("text", { x, y: bot + 28, "text-anchor": "middle", "font-size": 10, fill: col.type === "X" ? "#d12f2f" : "#6b7280" }, col.type === "I" ? "-" : col.refBase);
        });
        add("text", { x: 4, y: bot + 14, "font-size": 8, fill: "#6b7280" }, "read");
        add("text", { x: 4, y: bot + 28, "font-size": 8, fill: "#6b7280" }, "ref");
        return svg;
      }
      function sideSanger() {
        const t = cur();
        const fileEl = h("input", { type: "file", accept: ".ab1,.abi,.fsa", ...noRemember, "aria-label": "Open an .ab1 trace" });
        const out = h("div", { class: "pe-sanger-out" });
        const traceBox = h("div", { class: "pe-tracebox" });
        function show() {
          out.textContent = "";
          traceBox.textContent = "";
          if (!sanger) { out.appendChild(h("p", { class: "pe-note" }, "Drop an .ab1 file here or choose one. The read is aligned to this construct on either strand, and mismatches and indels are listed with the trace at each.")); return; }
          const a = sanger.aln;
          if (!a.ok) { out.appendChild(XK.benchAlerts([{ level: "err", text: a.error }])); return; }
          out.appendChild(h("p", null, [h("b", null, sanger.name), " aligned to " + (a.strand === 1 ? "the top strand" : "the bottom strand (read is reverse complemented)") + " at " + (a.refStart + 1) + ".." + a.refEnd + ". Identity " + (a.identity * 100).toFixed(1) + "% over " + fmt(a.alignedBases) + " columns; " + a.mismatches.length + " mismatch" + (a.mismatches.length === 1 ? "" : "es") + ", " + a.insertions.length + " insertion" + (a.insertions.length === 1 ? "" : "s") + ", " + a.deletions.length + " deletion" + (a.deletions.length === 1 ? "" : "s") + "."]));
          const diffs = a.columns.filter((x) => x.type !== "M");
          if (!diffs.length) out.appendChild(h("p", { class: "pe-note" }, "No differences in the aligned part of the read."));
          else {
            const rows = diffs.slice(0, 60).map((d) => [d.type === "X" ? "mismatch" : d.type === "I" ? "insertion in read" : "deletion in read", String(d.pos + 1), d.type === "I" ? "\u2013" : d.refBase, d.type === "D" ? "\u2013" : d.base,
              btn("Show", () => { select(t, d.pos, d.pos + 1, { scroll: true }); traceBox.textContent = ""; traceBox.appendChild(drawTrace(sanger.trace, a, d.pos)); })]);
            out.appendChild(h("div", { class: "pe-scroll" }, table(["Difference", "Ref position", "Ref", "Read", ""], rows)));
            if (diffs.length > 60) out.appendChild(h("p", { class: "pe-note" }, "First 60 of " + diffs.length + " differences shown. A read with many differences is usually a poor-quality end; trim it in your sequencing software first."));
            out.appendChild(btn("Mark differences on the map", () => {
              const c = E.clone(t.c);
              diffs.slice(0, 60).forEach((d) => c.features.push(E.newFeature({ type: "misc_feature", label: (d.type === "X" ? d.refBase + (d.pos + 1) + d.base : d.type === "I" ? "ins" + (d.pos + 1) : "del" + (d.pos + 1)), start: d.pos, end: Math.min(c.seq.length, d.pos + 1), strand: 1, color: "#d12f2f" })));
              setConstruct(t, c, "Sanger differences"); renderAll(true);
            }));
          }
          out.appendChild(h("p", { class: "pe-note" }, "Local alignment of the base calls with +2 / \u22123 / \u22124 match, mismatch and gap scores. It is a check of your own clone, not a variant caller: low-quality read ends and mixed peaks can look like mismatches, so read the trace."));
          const first = a.columns.find((x) => x.type !== "M" && x.readIdx !== null);
          if (first) traceBox.appendChild(drawTrace(sanger.trace, a, first.pos));
          out.appendChild(traceBox);
        }
        function load(trace, name) {
          const aln = C.alignRead(t.c.seq, t.c.circular, trace.bases);
          sanger = { trace, aln, name };
          show();
        }
        fileEl.addEventListener("change", () => {
          const f = fileEl.files[0]; if (!f) return;
          f.arrayBuffer().then((buf) => { try { load(XK.abif.parse(buf), f.name); } catch (e) { out.textContent = ""; out.appendChild(XK.benchAlerts([{ level: "err", text: "Could not read " + f.name + ": " + e.message }])); } });
        });
        const drop = h("div", { class: "pe-sdrop" }, [h("b", null, "Drop an .ab1 file here"), " or ", fileEl]);
        drop.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); });
        drop.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); const f = e.dataTransfer.files[0]; if (f) f.arrayBuffer().then((buf) => { try { load(XK.abif.parse(buf), f.name); } catch (er) { out.textContent = ""; out.appendChild(XK.benchAlerts([{ level: "err", text: "Could not read " + f.name + ": " + er.message }])); } }); });
        const demo = btn("Try a synthetic read", () => {
          const n = t.c.seq.length;
          if (n < 600) { say("The construct is too short for the demo read.", "err"); return; }
          const from = Math.max(0, Math.floor(n / 3)), piece = t.c.seq.slice(from, from + 420).split("");
          const m = 200; piece[m] = piece[m] === "A" ? "G" : "A";
          load(XK.abif.synthetic(piece.join(""), { name: "synthetic read (not real data)" }), "Synthetic read (demo, one planted mismatch)");
        }, "", "Builds a clean synthetic trace from this construct with one base changed");
        sideBody.append(drop, demo, out);
        show();
      }

      // ------------------------------------------------------------------ render all
      function renderAll(keepSide) {
        renderTabs(); renderToolbar(); renderMapOpts(); renderMap(); renderHistory(); renderActions(); renderSeq(); updateStatus();
        renderSide(); refreshUndo();
      }

      // ------------------------------------------------------------------ start
      let incoming = null;
      if (banner && banner.payload) incoming = E.fromPayload(banner.payload);
      // A hand-over from a standalone tool may name the side tab (and clone wizard) that matches it.
      const focus = banner && banner.payload && banner.payload.focus;
      if (focus && SIDE.some((x) => x[0] === focus.side)) state.side = focus.side;
      if (focus && ["ligation", "gibson", "golden", "mutate"].indexOf(focus.wizard) >= 0) state.wizard = focus.wizard;
      if (incoming) {
        if (!incoming.features.length) {
          const r = E.annotate(incoming);
          incoming.features = r.added;
        }
        addTab(incoming, "From " + (banner.sourceTitle || "another tool"));
      }
      E.demos().slice(0, 3).forEach((d) => addTab(d, "Original"));
      curId = incoming ? tabs[0].id : tabs[0].id;
      renderAll();
      // Re-flow the base view when its width changes (window resize, font load, sidebar toggle).
      let lastW = 0, rt = 0;
      const reflow = () => { if (!document.body.contains(wrap)) return; const w = seqBox.clientWidth; if (w && Math.abs(w - lastW) > 4) { lastW = w; renderSeq(); } };
      if (window.ResizeObserver) new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(reflow, 60); }).observe(seqBox);
      else window.addEventListener("resize", reflow);
    }
  });
})(window.XK);
