/* Plasmid map maker: a live split-pane map with a structured feature editor and SVG / PNG / PDF / GenBank export. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  // Feature types the row editor offers. `gb` is the GenBank feature key used on export.
  const TYPES = {
    promoter: { label: "Promoter", gb: "promoter", color: "#0a66ff" },
    cds: { label: "CDS / Gene", gb: "CDS", color: "#1f9d63" },
    resistance: { label: "Resistance", gb: "CDS", color: "#d12f2f", note: "antibiotic resistance marker" },
    origin: { label: "Origin", gb: "rep_origin", color: "#e07a10" },
    terminator: { label: "Terminator", gb: "terminator", color: "#6e6e73" },
    tag: { label: "Tag / LTR", gb: "misc_feature", color: "#7a3ff2" }
  };
  // Illustrative layouts only: positions are rounded and meant for a first draft, not as reference records.
  const PRESETS = {
    "pLV-CMV-EGFP-Puro": { total: 7450, text: "CMV Promoter, 220, 810, +, #0a66ff, promoter\nEGFP, 860, 1580, +, #1f9d63, cds\nWPRE, 1650, 2240, +, #7a3ff2, tag\nPGK Promoter, 2320, 2820, +, #0e8fa8, promoter\nPuroR, 2850, 3450, +, #d12f2f, resistance\n3' LTR, 3600, 4230, +, #6e6e73, tag\npUC Ori, 4650, 5320, -, #e07a10, origin\nAmpR, 5480, 6340, -, #d12f2f, resistance\n5' LTR, 6650, 7280, +, #6e6e73, tag" },
    "pUC19": { total: 2686, text: "lacZ alpha, 146, 469, -, , cds\nMCS, 396, 454, +, , tag\npUC Ori, 867, 1455, -, , origin\nAmpR, 1626, 2486, -, , resistance\nAmpR Promoter, 2487, 2591, -, , promoter" },
    "pET-28a": { total: 5369, text: "T7 Tag, 207, 239, -, , tag\nHis6 Tag, 270, 287, -, , tag\nT7 Promoter, 370, 386, -, , promoter\nlacI, 773, 1852, +, , cds\nori, 2300, 2890, -, , origin\nKanR, 3000, 3815, -, , resistance\nf1 Ori, 4100, 4555, +, , origin\nT7 Terminator, 4900, 4950, +, , terminator" }
  };

  function guessType(name) {
    const n = String(name || "");
    if (/promoter|\bprom\b|^p[A-Z0-9]{2,}$/i.test(n) && !/ori\b/i.test(n)) return "promoter";
    if (/\bori\b|origin|replic/i.test(n)) return "origin";
    if (/term|poly\s?a|pA\b/i.test(n)) return "terminator";
    if (/resist|amp|kan|puro|neo|hyg|zeo|bsd|cm[r]?\b|tet[rA]?\b|\bR$/i.test(n)) return "resistance";
    if (/ltr|tag|flag|myc|\bha\b|his|wpre|mcs|linker|t7 |sv40|f1/i.test(n)) return "tag";
    return "cds";
  }
  const typeFromGB = (f) => {
    const t = f.type, lab = f.label || "";
    if (t === "promoter") return "promoter";
    if (t === "rep_origin") return "origin";
    if (t === "terminator" || t === "polyA_signal") return "terminator";
    if (t === "CDS" || t === "gene") return /resist|amp|kan|puro|neo|hyg|zeo|bsd|\bR$/i.test(lab) ? "resistance" : "cds";
    return "tag";
  };

  XK.registerTool({
    id: "plasmid-map",
    title: "Plasmid map maker",
    symbol: "Pm",
    category: "Cloning & Sequences",
    summary: "Draw publication-ready plasmid maps live, with directional features, scale ticks and SVG, PNG, PDF and GenBank export.",
    keywords: "plasmid map vector diagram circular linear cloning promoter resistance svg png pdf genbank maker",
    needs: ["plasmidedit", "plasmidview", "blotgeo", "pdfsvg"],
    render(root) {
      const st = { seq: "", selected: -1, hover: -1, feats: [] };
      const V = XK.plasmidView, E = XK.plasmidEdit;

      // ---- left pane: identity, topology, presets ----
      const nameIn = h("input", { value: "pLV-CMV-EGFP-Puro", id: "pm-name", autocomplete: "off" });
      const sizeIn = h("input", { type: "number", value: "7450", min: "500", id: "pm-size" });
      const topoSel = h("select", { id: "pm-topo" }, [h("option", { value: "circular" }, "Circular"), h("option", { value: "linear" }, "Linear")]);
      const presetSel = h("select", { id: "pm-preset", "data-no-remember": "" }, [h("option", { value: "" }, "Load a preset...")].concat(Object.keys(PRESETS).map((k) => h("option", { value: k }, k))));
      const featBox = h("textarea", { class: "tk-ta pm-bulk-ta", id: "pm-bulk", rows: 7, spellcheck: "false",
        placeholder: "Name, Start, End, Strand (+ or -), Color, Type\nor paste a GenBank / FASTA record here",
        value: PRESETS["pLV-CMV-EGFP-Puro"].text });
      const fileIn = h("input", { type: "file", accept: ".gb,.gbk,.genbank,.fa,.fasta,.fna,.txt", class: "pm-file" });
      const enzChk = h("input", { type: "checkbox", id: "pm-enz", "data-no-remember": "" });
      const rowsBox = h("div", { class: "pm-rows" });
      const alertBox = h("div", { class: "tk-alerts" });
      const seqNote = h("div", { class: "pm-seqnote" });
      const stage = h("div", { class: "pm-map", "aria-live": "off" });

      // ---- the structured feature rows ----
      const num = (v) => (v === "" || v === null || v === undefined ? NaN : parseFloat(v));
      function parseText(text) {
        return String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
          const p = line.split(",").map((s) => s.trim());
          const type = TYPES[(p[5] || "").toLowerCase()] ? p[5].toLowerCase() : guessType(p[0]);
          return { name: p[0] || "", start: p[1] === undefined ? "" : p[1], end: p[2] === undefined ? "" : p[2], strand: p[3] === "-" ? "-" : "+",
            color: /^#[0-9a-f]{6}$/i.test(p[4] || "") ? p[4] : "", type, bad: p.length < 3 };
        });
      }
      function toText() {
        return st.feats.map((f) => [f.name, f.start, f.end, f.strand, f.color, f.type].join(", ")).join("\n");
      }
      function syncText() { featBox.value = toText(); }
      const colorOf = (f) => f.color || TYPES[f.type].color;

      function rowFor(f, i) {
        const upd = () => { syncText(); draw(); };
        const name = h("input", { class: "pm-name", value: f.name, "aria-label": "Feature name", "data-no-remember": "", autocomplete: "off",
          oninput: () => { f.name = name.value; upd(); } });
        const start = h("input", { class: "pm-num", type: "number", min: "1", value: f.start, "aria-label": "Feature start (bp)", "data-no-remember": "",
          oninput: () => { f.start = start.value; upd(); } });
        const end = h("input", { class: "pm-num", type: "number", min: "1", value: f.end, "aria-label": "Feature end (bp)", "data-no-remember": "",
          oninput: () => { f.end = end.value; upd(); } });
        const strand = h("select", { class: "pm-strand", "aria-label": "Feature strand", "data-no-remember": "",
          onchange: () => { f.strand = strand.value; upd(); } }, [h("option", { value: "+" }, "+"), h("option", { value: "-" }, "\u2212")]);
        strand.value = f.strand;
        const color = h("input", { type: "color", class: "pm-color", value: colorOf(f), "aria-label": "Feature colour", "data-no-remember": "",
          oninput: () => { f.color = color.value; upd(); } });
        const type = h("select", { class: "pm-type", "aria-label": "Feature type", "data-no-remember": "",
          onchange: () => { const wasDefault = !f.color; f.type = type.value; if (wasDefault) f.color = ""; color.value = colorOf(f); upd(); } },
        Object.keys(TYPES).map((k) => h("option", { value: k }, TYPES[k].label)));
        type.value = f.type;
        const del = h("button", { type: "button", class: "pm-del", "aria-label": "Delete feature", title: "Delete feature",
          onclick: () => { st.feats.splice(i, 1); if (st.selected === i) st.selected = -1; else if (st.selected > i) st.selected--; rebuildRows(); syncText(); draw(); } }, "\u00d7");
        const row = h("div", { class: "pm-row", "data-i": i }, [
          h("div", { class: "pm-r1" }, [name, color, del]),
          h("div", { class: "pm-r2" }, [h("span", { class: "pm-l" }, "Start"), start, h("span", { class: "pm-l" }, "End"), end, strand, type])
        ]);
        row.addEventListener("mouseenter", () => highlight(i, true));
        row.addEventListener("mouseleave", () => highlight(-1, true));
        row.addEventListener("focusin", () => { st.selected = i; markRows(); highlight(i, false); });
        return row;
      }
      function rebuildRows() {
        rowsBox.textContent = "";
        st.feats.forEach((f, i) => rowsBox.appendChild(rowFor(f, i)));
        markRows();
      }
      function markRows() {
        Array.from(rowsBox.children).forEach((r, i) => r.classList.toggle("pm-sel", i === st.selected));
      }

      // ---- compile the editor state into a construct for the shared map renderer ----
      let valid = [];
      function compile() {
        const notes = [];
        const asked = parseInt(sizeIn.value, 10);
        const total = Math.max(500, asked || 5000);
        if (isFinite(asked) && asked !== total) notes.push({ level: "err", text: "A plasmid of " + asked + " bp cannot be drawn, so this map is 500 bp. Enter the real size." });
        else if (!isFinite(asked)) notes.push("No plasmid size entered, so this map assumes 5,000 bp.");
        const circular = topoSel.value !== "linear";
        const features = [];
        valid = [];
        st.feats.forEach((f, idx) => {
          const label = f.name || "Feature " + (idx + 1);
          const a = num(f.start), b = num(f.end);
          if (f.bad && !isFinite(a)) { notes.push({ level: "err", text: "Feature " + (idx + 1) + " needs a name, a start and an end: \u201c" + label + "\u201d." }); return; }
          if (!isFinite(a) || !isFinite(b)) { notes.push({ level: "err", text: label + ": the start and end have to be numbers of base pairs." }); return; }
          let s = Math.max(1, Math.min(total, Math.round(a))), e = Math.max(1, Math.min(total, Math.round(b)));
          if (s !== Math.round(a) || e !== Math.round(b)) notes.push(label + " runs from " + a + " to " + b + " bp, outside a " + total + " bp plasmid, so it has been drawn against the nearest end.");
          if (s > e && !circular) { const t = s; s = e; e = t; notes.push(label + ": start is after end, which only makes sense on a circular plasmid, so the two were swapped."); }
          const span = s <= e ? e - s + 1 : total - s + 1 + e;
          if (span / total < 0.0019) { notes.push(label + " spans " + span + " bp of " + total + ", too small an arc to draw at this scale; it is listed but not shown."); return; }
          const T = TYPES[f.type] || TYPES.tag;
          features.push({ type: T.gb, label, start: s - 1, end: e, strand: f.strand === "-" ? -1 : 1, color: colorOf(f), q: T.note ? { note: [T.note] } : {} });
          valid.push(idx);
        });
        const hasSeq = st.seq && st.seq.length === total;
        if (st.seq && !hasSeq) { notes.push("The imported sequence is " + st.seq.length + " bp but the length is now " + total + " bp, so the sequence was dropped; exports use n placeholders."); }
        return { total, circular, hasSeq, notes, c: { name: nameIn.value || "Plasmid", circular, seq: hasSeq ? st.seq : { length: total }, features, meta: {} } };
      }

      let cur = null;
      function enzymesFor(k) {
        if (!enzChk.checked || !k.hasSeq) return [];
        const out = [];
        E.MCS_ENZYMES.forEach((nm) => { const cs = E.cuts(k.c.seq, k.circular, nm); if (cs.length === 1) out.push({ name: nm, cuts: [{ top: cs[0].top }] }); });
        return out;
      }
      function draw() {
        const k = (cur = compile());
        enzChk.disabled = !k.hasSeq;
        enzChk.parentNode.title = k.hasSeq ? "" : "Unique cutters need a sequence: paste or import a GenBank or FASTA record.";
        const svg = V.mapSVG(k.c, { view: k.circular ? "circular" : "linear", enzymes: enzymesFor(k), onFeature: (i) => selectFromMap(i) });
        if (k.hasSeq && k.circular) {
          const vb = svg.getAttribute("viewBox").split(" ").map(Number);
          const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
          t.setAttribute("x", vb[2] / 2); t.setAttribute("y", vb[3] / 2 + 28); t.setAttribute("text-anchor", "middle"); t.setAttribute("font-size", 11);
          t.setAttribute("fill", XK.ui.theme().muted); t.textContent = "GC " + E.gcPct(k.c.seq).toFixed(1) + "%";
          svg.appendChild(t);
        }
        stage.textContent = "";
        stage.appendChild(svg);
        applyHighlight();
        seqNote.textContent = k.hasSeq ? "Sequence loaded (" + k.total.toLocaleString() + " bp): GenBank export carries the real bases." : "No sequence loaded: this map is built from coordinates only, so a GenBank export holds n placeholders, not real bases.";
        alertBox.textContent = "";
        const aEl = XK.benchAlerts(k.notes);
        if (aEl) alertBox.appendChild(aEl);
      }
      // Map <-> row highlight: hover is transient, selection stays until another row or arc is chosen.
      function applyHighlight() {
        const svg = stage.firstChild;
        if (!svg) return;
        const active = st.hover >= 0 ? st.hover : st.selected;
        const vi = valid.indexOf(active);
        svg.querySelectorAll("g.pe-feat").forEach((g) => { g.style.opacity = vi < 0 ? "" : (+g.getAttribute("data-i") === vi ? "1" : "0.28"); });
        svg.querySelectorAll("g.pe-flab").forEach((g, n) => { g.style.opacity = vi < 0 ? "" : "0.55"; });
        rowsBox.querySelectorAll(".pm-row").forEach((r, i) => r.classList.toggle("pm-hot", i === active));
      }
      function highlight(i, transient) { if (transient) st.hover = i; applyHighlight(); }
      function selectFromMap(vi) {
        const i = valid[vi];
        if (i === undefined) return;
        st.selected = i; st.hover = -1; markRows(); applyHighlight();
        const row = rowsBox.children[i];
        if (row) { row.scrollIntoView({ block: "nearest", behavior: "smooth" }); const inp = row.querySelector(".pm-name"); if (inp) inp.focus({ preventScroll: true }); }
      }

      // ---- bulk paste / import ----
      function loadFeatures(text) { st.feats = parseText(text); st.selected = -1; rebuildRows(); }
      function importRecord(text) {
        const recs = E.parseAny(text).filter((r) => r.seq && r.seq.length);
        if (!recs.length) return false;
        const r = recs[0];
        st.seq = r.seq;
        nameIn.value = r.name || "Plasmid";
        sizeIn.value = String(r.seq.length);
        topoSel.value = r.circular ? "circular" : "linear";
        if (r.features.length) {
          st.feats = r.features.filter((f) => f.start !== f.end || f.end > 0).map((f) => {
            const type = typeFromGB(f);
            return { name: f.label, start: String(f.start + 1), end: String(f.end || r.seq.length), strand: f.strand === -1 ? "-" : "+", color: f.color && f.color.toLowerCase() !== TYPES[type].color ? f.color : "", type, bad: false };
          });
        } else if (!st.feats.length) st.feats = [];
        st.selected = -1; rebuildRows(); syncText();
        return true;
      }
      featBox.addEventListener("input", () => {
        const t = featBox.value;
        if (/^\s*(LOCUS\s|>)/.test(t)) { if (importRecord(t)) { draw(); return; } }
        loadFeatures(t);
        draw();
      });
      fileIn.addEventListener("change", () => {
        const f = fileIn.files && fileIn.files[0];
        if (!f) return;
        const rd = new FileReader();
        rd.onload = () => { const t = String(rd.result || ""); if (!importRecord(t)) { featBox.value = t; loadFeatures(t); } draw(); fileIn.value = ""; };
        rd.readAsText(f);
      });
      [nameIn, sizeIn].forEach((el) => el.addEventListener("input", draw));
      topoSel.addEventListener("change", draw);
      enzChk.addEventListener("change", draw);
      presetSel.addEventListener("change", () => {
        const p = PRESETS[presetSel.value];
        if (!p) return;
        nameIn.value = presetSel.value; sizeIn.value = String(p.total); topoSel.value = "circular"; st.seq = "";
        featBox.value = p.text; loadFeatures(p.text); draw();
        presetSel.value = "";
      });

      // ---- export ----
      const bgSel = h("select", { id: "pm-bg", "aria-label": "PNG background", "data-no-remember": "" }, [h("option", { value: "white" }, "White background"), h("option", { value: "transparent" }, "Transparent")]);
      const safeName = () => String(nameIn.value || "Plasmid").replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "") || "Plasmid";
      function download(blob, file) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = file; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
      /** A stand-alone print-palette SVG of the current map; the credit strip is added when the option is on. */
      function exportSVG(transparent) {
        const k = compile();
        const svg = V.mapSVG(k.c, { view: k.circular ? "circular" : "linear", enzymes: enzymesFor(k), light: true });
        if (k.hasSeq && k.circular) {
          const vb = svg.getAttribute("viewBox").split(" ").map(Number);
          const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
          t.setAttribute("x", vb[2] / 2); t.setAttribute("y", vb[3] / 2 + 28); t.setAttribute("text-anchor", "middle"); t.setAttribute("font-size", 11);
          t.setAttribute("fill", "#6b7280"); t.textContent = "GC " + E.gcPct(k.c.seq).toFixed(1) + "%";
          svg.appendChild(t);
        }
        const bg = svg.firstChild;
        if (transparent && bg && bg.tagName === "rect") svg.removeChild(bg);
        if (XK.credit && XK.credit.enabled()) XK.credit.addToSVG(svg, { background: !transparent });
        return svg;
      }
      const svgText = (svg) => '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svg);
      function exportPNG() {
        const transparent = bgSel.value === "transparent";
        const svg = exportSVG(transparent);
        const w = parseFloat(svg.getAttribute("width")), hh = parseFloat(svg.getAttribute("height")), scale = 300 / 96;
        const img = new Image();
        const url = URL.createObjectURL(new Blob([svgText(svg)], { type: "image/svg+xml" }));
        img.onload = () => {
          const cv = document.createElement("canvas");
          cv.width = Math.round(w * scale); cv.height = Math.round(hh * scale);
          const ctx = cv.getContext("2d");
          if (!transparent) { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cv.width, cv.height); }
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          URL.revokeObjectURL(url);
          cv.toBlob((b) => {
            b.arrayBuffer().then((buf) => download(new Blob([XK.blotGeo.pngWithDpi(new Uint8Array(buf), 300)], { type: "image/png" }), safeName() + "_map_300dpi.png"));
          }, "image/png");
        };
        img.src = url;
      }
      function exportGB() {
        const k = compile();
        const seq = k.hasSeq ? k.c.seq : "n".repeat(k.total);
        const header = ["DEFINITION  " + k.c.name + (k.hasSeq ? "." : ", feature map."), "ACCESSION   ."];
        if (!k.hasSeq) header.push("COMMENT     Feature map exported from Xook (xook.uk). No sequence was supplied, so ORIGIN holds n placeholders, not real bases.");
        const text = E.toGenBank({ name: k.c.name, circular: k.circular, seq, features: k.c.features, meta: { header } });
        download(new Blob([text], { type: "text/plain" }), safeName() + (k.hasSeq ? "" : "_features") + ".gb");
      }
      const exportBar = h("div", { class: "pm-export" }, [
        h("button", { type: "button", class: "btn pm-x-svg", onclick: () => download(new Blob([svgText(exportSVG(bgSel.value === "transparent"))], { type: "image/svg+xml" }), safeName() + "_map.svg") }, "Download SVG"),
        h("button", { type: "button", class: "btn pm-x-png", onclick: exportPNG }, "Download PNG (300 DPI)"),
        bgSel,
        h("button", { type: "button", class: "btn pm-x-pdf", onclick: () => download(new Blob([XK.pdfSvg.toPDF(exportSVG(false))], { type: "application/pdf" }), safeName() + "_map.pdf") }, "Download PDF"),
        h("button", { type: "button", class: "btn pm-x-gb", onclick: exportGB }, "Export GenBank (.gb)"),
        XK.credit ? XK.credit.toggle(h) : null
      ]);

      // ---- layout ----
      const addBtn = h("button", { type: "button", class: "btn pm-add", onclick: () => {
        const total = Math.max(500, parseInt(sizeIn.value, 10) || 5000);
        const last = st.feats.length ? num(st.feats[st.feats.length - 1].end) : 0;
        const s = Math.min(total - 1, (isFinite(last) ? last : 0) + 1);
        st.feats.push({ name: "New feature", start: String(s), end: String(Math.min(total, s + 299)), strand: "+", color: "", type: "tag", bad: false });
        st.selected = st.feats.length - 1; rebuildRows(); syncText(); draw();
        const inp = rowsBox.lastChild.querySelector(".pm-name"); inp.focus(); inp.select();
      } }, "+ Add Feature");
      const bulk = h("details", { class: "pm-bulk" }, [
        h("summary", {}, "Bulk paste / import .gb or FASTA"),
        h("label", { for: "pm-bulk", class: "pm-bl" }, "Features (Name, Start, End, Strand +/-, Color, Type)"),
        featBox,
        h("div", { class: "pm-bulk-row" }, [h("label", { class: "btn pm-fileLabel" }, ["Import file", fileIn]), h("span", { class: "pm-hint" }, "A GenBank or FASTA record pasted above also works. Edits here and in the rows stay in step.")])
      ]);
      const pane = h("div", { class: "pm-left" }, [
        h("div", { class: "pm-head" }, [
          h("div", { class: "field" }, [h("label", { for: "pm-name" }, "Plasmid Name"), nameIn]),
          h("div", { class: "pm-two" }, [
            h("div", { class: "field" }, [h("label", { for: "pm-size" }, "Total Length (bp)"), sizeIn]),
            h("div", { class: "field" }, [h("label", { for: "pm-topo" }, "Topology"), topoSel])
          ]),
          h("div", { class: "field" }, [h("label", { for: "pm-preset" }, "Preset construct (illustrative layouts)"), presetSel]),
          h("label", { class: "fig-check pm-enzrow" }, [enzChk, h("span", {}, "Show unique restriction sites")]),
          seqNote
        ]),
        h("div", { class: "pm-feats" }, [
          h("div", { class: "pm-feat-h" }, [h("strong", {}, "Features"), addBtn]),
          rowsBox, bulk, alertBox
        ])
      ]);
      const right = h("div", { class: "pm-right" }, [h("div", { class: "pm-sticky" }, [stage, exportBar])]);
      root.append(h("div", { class: "tk-w pm-root" }, [h("div", { class: "card pm-grid" }, [pane, right])]));

      // The map keeps features by position; the editor opens with the real sequence when one was imported, else placeholder N bases.
      XK.plasmidEdit && XK.plasmidEdit.banner(root, () => {
        const k = compile();
        return { name: k.c.name, seq: k.hasSeq ? st.seq : "N".repeat(k.total), circular: k.circular,
          features: k.c.features.map((f) => ({ type: "misc_feature", label: f.label, start: f.start, end: f.end, strand: f.strand, color: f.color })) };
      }, "Features carry across. Without an imported sequence the editor opens with placeholder N bases of the same length, so paste the real sequence there.");

      loadFeatures(featBox.value);
      draw();
    }
  });
})(window.XK);
