/* DNA / RNA sequence converter workspace: input and strand mode on the left, a clickable strand diagram and compact output cards on the right. The rules are in js/lib/seq-convert.js. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const SVGNS = "http://www.w3.org/2000/svg";
  let uid = 0;

  const MODES = [
    { value: "coding", title: "Coding (sense) DNA", dir: "5\u2032 \u2192 3\u2032", arrows: "fwd" },
    { value: "template", title: "Template (antisense) DNA", dir: "3\u2032 \u2192 5\u2032", arrows: "rev" },
    { value: "rna", title: "Single-stranded RNA", dir: "5\u2032 \u2192 3\u2032", arrows: "rna" },
  ];
  const FRAMES = [["off", "Off"], ["0", "Frame +1"], ["1", "Frame +2"], ["2", "Frame +3"], ["all", "All 3 Frames"], ["six", "All 6 Frames"]];

  /** A small direction-arrow icon for a strand-mode card (inline SVG, monochrome). */
  function modeIcon(kind) {
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 64 22"); svg.setAttribute("width", "64"); svg.setAttribute("height", "22");
    svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false");
    const line = (y, rev, wavy) => (wavy ? '<path d="M4 ' + y + 'q4-5 8 0t8 0t8 0t8 0t8 0t8 0" />' : '<path d="M4 ' + y + 'H54"/>') +
      (rev ? '<path d="M10 ' + (y - 3.5) + 'L4 ' + y + 'l6 3.5"/>' : '<path d="M52 ' + (y - 3.5) + 'L58 ' + y + 'l-6 3.5"/>');
    svg.innerHTML = kind === "fwd" ? line(7, false) + line(15, true) : kind === "rev" ? line(7, true) + line(15, false) : line(11, false, true);
    svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.5"); svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
    return svg;
  }

  XK.registerTool({
    id: "sequence-converter",
    title: "DNA / RNA Converter",
    symbol: "Sq",
    category: "Sequences",
    needs: ["seqconvert"],
    summary: "Reverse complement, complement, DNA \u2194 mRNA transcription, and 6-frame translation.",
    keywords: "dna reverse complement orf gc content six frame translation reverse complement transcription reverse transcription dna to rna rna to dna mrna cdna complement reverse iupac degenerate fasta 5 prime 3 prime antisense sense primer",
    render(root) {
      const C = XK.seqConvert;
      const demo = ">demo_coding_strand\nATGGCTAGCAAAGGAGAAGAACTTTTCACTGGAGTTGTCCCAATTCTT";
      // Compact page chrome: the shared header is tightened for this tool only (see the .sc-page rules in app.css).
      setTimeout(() => { const pg = root.closest && root.closest(".page"); if (pg) pg.classList.add("sc-page"); }, 0);

      // Sequence box with a quick-action bar in the label row.
      const taId = "sc-seq-" + ++uid;
      const ta = h("textarea", { id: taId, class: "tk-ta sc-seq", rows: 5, spellcheck: "false", placeholder: "Paste DNA or RNA, FASTA allowed..." });
      ta.value = demo;
      ta.addEventListener("input", () => run());
      const badge = h("span", { class: "sc-badge", "aria-live": "polite" });
      const pill = (txt, fn, title) => h("button", { type: "button", class: "sc-pill", title, onclick: fn }, txt);
      const pasteBtn = pill("Paste", () => {
        if (navigator.clipboard && navigator.clipboard.readText) navigator.clipboard.readText().then((t) => { ta.value = t; run(); }, () => { ta.focus(); });
        else ta.focus();
      }, "Paste from the clipboard");
      const labelBar = h("div", { class: "sc-labelbar" }, [
        h("label", { for: taId }, "Sequence (DNA or RNA)"), badge,
        h("span", { class: "sc-quick" }, [pill("Demo", () => { ta.value = demo; run(); }, "Load an example coding strand"), pill("Clear", () => { ta.value = ""; run(); }, "Empty the box"), pasteBtn])
      ]);
      const status = XK.seq.statusEl();

      // Input-strand selector: three icon cards (real radio inputs, so keyboard and the Share link work).
      const modeName = "scm" + ++uid;
      const modeWrap = h("div", { class: "sc-modes", role: "radiogroup", "aria-label": "Your sequence is the" });
      MODES.forEach((m, i) => {
        const id = modeName + m.value;
        const input = h("input", { type: "radio", name: modeName, id, value: m.value, checked: i === 0 });
        input.addEventListener("change", () => run());
        modeWrap.append(input, h("label", { for: id, class: "sc-mode" }, [modeIcon(m.arrows), h("b", {}, m.dir), h("span", {}, m.title)]));
      });
      const frameName = "scf" + ++uid;
      const frameWrap = h("div", { class: "sc-frames", role: "radiogroup", "aria-label": "Translation" });
      FRAMES.forEach(([v, lbl], i) => {
        const id = frameName + v;
        const input = h("input", { type: "radio", name: frameName, id, value: v, checked: i === 0 });
        input.addEventListener("change", () => run());
        frameWrap.append(input, h("label", { for: id }, lbl));
      });
      const val = (wrap) => (wrap.querySelector("input:checked") || {}).value;

      const diagram = h("div", { class: "sc-diagram", role: "group", "aria-label": "Strand and base-pairing diagram" });
      const results = h("div", { class: "sc-results" });
      const grid = h("div", { class: "sc-cards" });
      const pairOut = h("details", { class: "sc-pair-wrap" });
      const alertsEl = h("div");
      let activeKey = null;

      function flash(btn, txt) { const o = btn.dataset.l || btn.textContent; btn.dataset.l = o; btn.textContent = txt; btn.classList.add("ok"); setTimeout(() => { btn.textContent = o; btn.classList.remove("ok"); }, 1200); }
      function copy(text, btn) {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => flash(btn, "Copied"), () => {});
        else flash(btn, "Copied");
      }
      function select(key, from) {
        activeKey = key;
        grid.querySelectorAll(".sc-card").forEach((el) => el.classList.toggle("sc-on", el.dataset.key === key));
        diagram.querySelectorAll("[data-key]").forEach((el) => el.classList.toggle("sc-on", el.dataset.key === key));
        if (from === "svg") { const el = grid.querySelector('.sc-card[data-key="' + key + '"]'); if (el) { if (el.scrollIntoView) el.scrollIntoView({ block: "nearest", behavior: "smooth" }); el.focus({ preventScroll: true }); } }
      }
      let fastaName = "sequence";
      function card(key, title, dir, text, note) {
        const copyBtn = h("button", { type: "button", class: "sc-pill", onclick: (e) => { e.stopPropagation(); copy(text, copyBtn); } }, "Copy");
        const faBtn = h("button", { type: "button", class: "sc-pill", title: "Copy as FASTA", onclick: (e) => { e.stopPropagation(); copy(C.fasta(fastaName + "_" + key, text), faBtn); } }, "FASTA");
        const unit = /U/.test(text) && !/T/.test(text) ? "nt" : "bp";
        const protein = key.indexOf("aa") === 0;
        const el = h("div", { class: "sc-card", "data-key": key, tabindex: "-1" }, [
          h("div", { class: "sc-card-h" }, [h("span", {}, [h("b", {}, title), " ", h("span", { class: "hint" }, dir)]), h("span", { class: "sc-quick" }, text ? [copyBtn, faBtn] : [])]),
          h("div", { class: "tk-out sc-seqout" }, text || "-"),
          h("div", { class: "hint sc-meta" }, (text ? (protein ? text.length + " aa" : text.length + " " + unit + " \u00b7 GC " + (C.stats(C.clean(text).seq).gc || 0).toFixed(1) + "%") + (note ? " \u00b7 " : "") : "") + (note || ""))
        ]);
        el.addEventListener("click", () => select(key, "card"));
        return el;
      }

      /** The strand diagram: input over its complement, with the three derived products below. Blocks are clickable. */
      function drawDiagram(c, r, mode) {
        const L = (key, x, y, w, label, cls) => '<g class="sc-blk ' + (cls || "") + '" data-key="' + key + '" role="button" tabindex="0" aria-label="' + label + '"><rect x="' + x + '" y="' + y + '" width="' + w + '" height="26" rx="6"/><text x="' + (x + w / 2) + '" y="' + (y + 17) + '" text-anchor="middle">' + label + "</text></g>";
        const topName = mode === "template" ? "Template strand (input)" : mode === "rna" ? "RNA (input)" : "Coding strand (input)";
        const n = Math.min(10, c.seq.length), top = c.seq.slice(0, n), bot = C.complement(top);
        let rungs = "";
        for (let i = 0; i < n; i++) {
          const x = 200 + i * 22, gc = top[i] === "G" || top[i] === "C", ok = "ACGT".includes(top[i]);
          rungs += '<text x="' + x + '" y="60" text-anchor="middle" class="sc-base">' + C.spell(top[i], mode === "rna" ? "RNA" : "DNA") + "</text>" +
            (ok ? '<path class="sc-rung" d="M' + (x - 2.5) + " 66V78" + (gc ? "M" + x + " 66V78" : "") + "M" + (x + 2.5) + ' 66V78"/>' : '<text x="' + x + '" y="76" text-anchor="middle" class="sc-base">.</text>') +
            '<text x="' + x + '" y="94" text-anchor="middle" class="sc-base">' + C.spell(bot[i], mode === "rna" ? "RNA" : "DNA") + "</text>";
        }
        const arrow = (x1, y1, x2, y2, label, lx, ly) => '<path class="sc-arr" d="M' + x1 + " " + y1 + "L" + x2 + " " + y2 + '" marker-end="url(#sc-ah)"/><text x="' + lx + '" y="' + ly + '" class="sc-alabel">' + label + "</text>";
        diagram.innerHTML = '<svg viewBox="0 0 520 220" role="img" aria-label="Input strand paired with its complement; products below">' +
          '<defs><marker id="sc-ah" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="currentColor"/></marker></defs>' +
          '<text x="8" y="22" class="sc-end">5\u2032</text>' + L("orig", 24, 8, 470, topName + " \u2192", "sc-b1") + '<text x="504" y="22" class="sc-end">3\u2032</text>' +
          rungs +
          '<text x="8" y="136" class="sc-end">3\u2032</text>' + L("comp", 24, 122, 470, "\u2190 Complement (3\u2032 \u2192 5\u2032)", "sc-b2") + '<text x="504" y="136" class="sc-end">5\u2032</text>' +
          arrow(120, 150, 70, 178, "reverse", 28, 166) + L("rc", 6, 184, 150, "Reverse complement 5\u2032\u21923\u2032", "sc-b3") +
          arrow(260, 150, 260, 178, "transcription", 268, 166) + L("mrna", 196, 184, 130, "mRNA 5\u2032\u21923\u2032", "sc-b4") +
          arrow(484, 150, 484, 178, "reverse transcription", 376, 166) + L("cdnaA", 352, 184, 160, "cDNA 5\u2032\u21923\u2032", "sc-b5") +
          "</svg>";
        diagram.querySelectorAll("[data-key]").forEach((el) => {
          el.addEventListener("click", () => select(el.dataset.key, "svg"));
          el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(el.dataset.key, "svg"); } });
        });
      }

      function run() {
        XK.seq.update(status, ta.value, { alphabet: "ACGTURYSWKMBDHVN" });
        results.textContent = ""; grid.textContent = ""; pairOut.textContent = ""; alertsEl.textContent = ""; diagram.textContent = "";
        const c = C.clean(ta.value);
        const mode = val(modeWrap), frame = val(frameWrap);
        const alerts = [];
        if (c.mixed) alerts.push("The sequence contains both T and U; it is read as " + (mode === "rna" ? "RNA." : "DNA."));
        else if (mode === "rna" && c.kind === "DNA") alerts.push("RNA mode: the T in your sequence is read as U.");
        if (c.removed) alerts.push({ level: "err", text: c.removed + " character" + (c.removed === 1 ? "" : "s") + " that are not nucleotide codes were removed." });
        if (c.headers > 1) alerts.push(c.headers + " FASTA headers were ignored and the records run together: convert one sequence at a time.");
        const a = XK.benchAlerts(alerts); if (a) alertsEl.appendChild(a);
        const hdr = (ta.value.match(/^>\s*(\S+)/m) || [])[1];
        fastaName = hdr || "xook";
        if (!c.seq) {
          badge.textContent = "";
          results.appendChild(h("p", { class: "hint" }, "Paste a DNA or RNA sequence to see the conversions."));
          return;
        }
        const r = C.convert(c.seq, { alphabet: c.kind, strand: mode });
        const s = r.stats;
        const unit = r.alphabet === "RNA" ? "nt" : "bp";
        badge.textContent = s.length + " " + unit + " \u00b7 GC " + s.gc.toFixed(1) + "%";
        const nt = r.alphabet === "RNA" ? "U" : "T";
        results.appendChild(h("div", { class: "sc-stats" }, [h("b", {}, s.length + " " + unit), " \u00b7 GC " + s.gc.toFixed(1) + "% \u00b7 A " + s.A + " \u00b7 " + nt + " " + s.T + " \u00b7 G " + s.G + " \u00b7 C " + s.C + (s.other ? " \u00b7 other " + s.other : "")]));
        drawDiagram(c, r, mode);
        const origTitle = mode === "template" ? "Original (template)" : mode === "rna" ? "Original (RNA)" : "Original (coding)";
        grid.append(
          card("rc", "Reverse Complement", "5\u2032\u21923\u2032", r.reverseComplement, mode === "template" ? "This is the coding strand." : "Use for a reverse primer or the antisense strand."),
          card("orig", origTitle, "5\u2032\u21923\u2032", r.original),
          card("comp", "Complement", "3\u2032\u21925\u2032", r.complement, "Pairs under the original, not reversed."),
          card("rev", "Reverse", "3\u2032\u21925\u2032", r.reverse, "Same bases, opposite direction."),
          card("mrna", "mRNA", "5\u2032\u21923\u2032", r.mrna, mode === "template" ? "Reverse complement, T\u2192U." : mode === "rna" ? "The input itself." : "Same sequence, T\u2192U."),
          card("cdnaA", "cDNA, first strand", "5\u2032\u21923\u2032", r.cdnaAntisense, "Reverse complement of the mRNA."),
          card("cdnaS", "cDNA, sense spelling", "5\u2032\u21923\u2032", r.cdnaSense, "The mRNA read as DNA (U\u2192T).")
        );
        const frames = frame === "off" ? [] : frame === "all" || frame === "six" ? [0, 1, 2] : [+frame];
        frames.forEach((f) => grid.appendChild(card("aa" + f, "Translation, frame +" + (f + 1), "N\u2192C", r.protein[f], "* is a stop, X an ambiguous codon.")));
        if (frame === "six") [0, 1, 2].forEach((f) => grid.appendChild(card("aar" + f, "Translation, frame \u2212" + (f + 1), "N\u2192C", r.proteinReverse[f], "Opposite strand. * is a stop, X an ambiguous codon.")));
        results.appendChild(grid);
        if (activeKey) select(activeKey, "keep");

        const pre = h("pre", { class: "sc-pair tk-out", "aria-label": "Double-strand base pairing" });
        const lines = [];
        for (const b of C.pairView(c.seq, 60)) {
          const pos = String(b.start).padStart(6, " "), blank = "      ";
          lines.push(pos + " 5' " + C.spell(b.top, c.kind) + " 3'", blank + "   " + b.mid, blank + " 3' " + C.spell(b.bot, c.kind) + " 5'", "");
        }
        pre.textContent = lines.join("\n");
        pairOut.append(h("summary", {}, "Full base-pairing text view"), h("div", { class: "hint" }, "| Watson-Crick pair, . degenerate base"), pre);
        results.appendChild(pairOut);
        const f = XK.formulaBar("Sequence: " + s.length + " " + unit + ", GC = " + (s.G + s.C) + "/" + s.length + " = " + s.gc.toFixed(1) + "%");
        if (f) results.appendChild(f);
        const blast = XK.seq.blastButton(c.seq);
        if (blast) results.appendChild(blast);
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "sc-grid" }, [
          h("div", { class: "card sc-input" }, [
            labelBar, ta, status,
            h("div", { class: "sc-sub" }, "Your sequence is the"), modeWrap,
            h("div", { class: "sc-sub" }, "Translation"), frameWrap,
            alertsEl
          ]),
          h("div", { class: "card sc-out" }, [diagram, results])
        ]),
        h("div", { class: "card" }, [
          h("h3", {}, "How it is calculated"),
          h("p", {}, "Pairs are A\u2013T (A\u2013U in RNA) and G\u2013C. The complement is shown 3\u2032\u21925\u2032; the reverse complement is the complement read 5\u2032\u21923\u2032. mRNA from a coding strand or from RNA input is the same sequence with U for T; from a template strand it is the reverse complement. First-strand cDNA from the mRNA is its reverse complement. Degenerate IUPAC bases are kept and complemented by the IUPAC rule."),
          h("p", { class: "hint" }, "Scope: sequence rules on the standard genetic code. It does not find genes, introns or promoters, and the diagram is the complement rule drawn out, not a folded structure.")
        ])
      ]));
      if (XK.tourContent) root.appendChild(XK.tourContent.methodsEl(XK.tourContent.SC_METHODS));
      run();
    }
  });
})(window.XK);
