/* DNA / RNA sequence converter workspace: input and strand mode on the left, a clickable strand diagram and four output cards on the right; the left column also carries the composition and properties card. The rules are in js/lib/seq-convert.js. */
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
    category: "Cloning & Sequences",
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
      const ta = h("textarea", { id: taId, class: "tk-ta sc-seq", rows: 4, spellcheck: "false", placeholder: "Paste DNA or RNA, FASTA allowed..." });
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
        h("span", { class: "sc-quick" }, [pill("Clear", () => { ta.value = ""; run(); }, "Empty the box"), pasteBtn])
      ]);
      const status = XK.seq.statusEl({ preset: "coding" });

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
      pairOut.open = true;
      const alertsEl = h("div");
      const comp = h("div", { class: "card sc-comp", "aria-label": "Composition and properties" });
      const aaWrap = h("div", { class: "sc-cards sc-aa" });
      let activeKey = null, revMode = "rev";

      function flash(btn, txt) { const o = btn.dataset.l || btn.textContent; btn.dataset.l = o; btn.textContent = txt; btn.classList.add("ok"); setTimeout(() => { btn.textContent = o; btn.classList.remove("ok"); }, 1200); }
      function copy(text, btn) {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => flash(btn, "Copied"), () => {});
        else flash(btn, "Copied");
      }
      function select(key, from) {
        activeKey = key;
        results.querySelectorAll(".sc-card").forEach((el) => el.classList.toggle("sc-on", el.dataset.key === key));
        diagram.querySelectorAll("[data-key]").forEach((el) => el.classList.toggle("sc-on", el.dataset.key === key));
        if (from === "svg") { const el = results.querySelector('.sc-card[data-key="' + key + '"]'); if (el) { if (el.scrollIntoView) el.scrollIntoView({ block: "nearest", behavior: "smooth" }); el.focus({ preventScroll: true }); } }
      }
      let fastaName = "sequence";
      function card(key, title, dir, text, note, extra, fkey) {
        const copyBtn = h("button", { type: "button", class: "sc-pill", onclick: (e) => { e.stopPropagation(); copy(text, copyBtn); } }, "Copy");
        const faBtn = h("button", { type: "button", class: "sc-pill", title: "Copy as FASTA", onclick: (e) => { e.stopPropagation(); copy(C.fasta(fastaName + "_" + (fkey || key), text), faBtn); } }, "FASTA");
        const unit = /U/.test(text) && !/T/.test(text) ? "nt" : "bp";
        const protein = key.indexOf("aa") === 0;
        const el = h("div", { class: "sc-card", "data-key": key, tabindex: "-1" }, [
          h("div", { class: "sc-card-h" }, [h("span", {}, [h("b", {}, title), " ", h("span", { class: "hint" }, dir)]), h("span", { class: "sc-quick" }, (extra ? [extra] : []).concat(text ? [copyBtn, faBtn] : []))]),
          h("div", { class: "tk-out sc-seqout" }, text || "-"),
          h("div", { class: "hint sc-meta" }, (text ? (protein ? text.length + " aa" : text.length + " " + unit + " \u00b7 GC " + (C.stats(C.clean(text).seq).gc || 0).toFixed(1) + "%") + (note ? " \u00b7 " : "") : "") + (note || ""))
        ]);
        el.addEventListener("click", () => select(key, "card"));
        return el;
      }

      /** One-line schematic: the input strand and the four products it leads to. The product chips are clickable and jump to their card. */
      function drawDiagram(c, r, mode) {
        const unit = r.alphabet === "RNA" ? "nt" : "bp";
        const inName = mode === "template" ? "Template" : mode === "rna" ? "RNA" : "Coding";
        const chip = (key, label) => h("button", { type: "button", class: "sc-chip", "data-key": key, onclick: () => select(key, "svg") }, label);
        const arrow = () => h("span", { class: "sc-arrow", "aria-hidden": "true" }, h("span", { class: "arr", "aria-hidden": "true" }));
        diagram.textContent = "";
        diagram.append(
          h("span", { class: "sc-chip sc-chip-in" }, ["5\u2032 ", h("b", {}, inName), " 3\u2032 \u00b7 " + c.seq.length + " " + unit]),
          arrow(), chip("comp", "Complement"), chip("rc", "Reverse complement"), chip("mrna", "mRNA"), chip("rev", revMode === "cdna" ? "cDNA" : "Reverse")
        );
      }

      /** Composition and properties card: GC bar, base counts, single-strand molecular weight, estimated Tm and quick actions. */
      function drawComposition(c, r, mode) {
        comp.textContent = "";
        comp.append(h("h3", { class: "sc-comp-h" }, "Composition & Properties"));
        if (!c.seq) {
          comp.append(h("p", { class: "hint" }, "Base counts, GC%, molecular weight and Tm appear here once there is a sequence."), actions(null, mode));
          return;
        }
        const N = XK.nucleic, s = r.stats, pc = C.percents(s), nt = r.alphabet === "RNA" ? "U" : "T", gc = s.gc;
        const bar = h("div", { class: "sc-gcbar", role: "img", "aria-label": "GC content " + gc.toFixed(1) + " percent" }, [h("span", { style: "width:" + gc.toFixed(1) + "%" })]);
        comp.append(h("div", { class: "sc-gcrow" }, [h("b", {}, "GC " + gc.toFixed(1) + "%"), h("span", { class: "hint" }, "AT " + (100 - gc - pc.other).toFixed(1) + "%" + (s.other ? " \u00b7 other " + pc.other.toFixed(1) + "%" : ""))]), bar);
        const tile = (lbl, n, pct) => h("div", { class: "sc-base-tile" }, [h("b", {}, lbl), h("span", { class: "sc-n" }, String(n)), h("span", { class: "hint" }, pct.toFixed(1) + "%")]);
        comp.append(h("div", { class: "sc-bases", "aria-label": "Base counts" }, [tile("A", s.A, pc.A), tile(nt, s.T, pc.T), tile("G", s.G, pc.G), tile("C", s.C, pc.C)]));
        const mw = C.molecularWeight(c.seq, r.alphabet);
        let tmTxt = null, tmWhy = "";
        if (/[^ACGT]/.test(c.seq)) tmWhy = "needs A, C, G and T only";
        else if (c.seq.length < C.TM_MIN || c.seq.length > C.TM_MAX) tmWhy = "shown for " + C.TM_MIN + "\u2013" + C.TM_MAX + " nt";
        else { try { tmTxt = N.tmNearestNeighbor(c.seq, { oligoNM: 250, naMM: 50 }).tm.toFixed(1) + " \u00b0C"; } catch (e) { tmWhy = "not available"; } }
        const row = (k, v, hint) => h("div", { class: "sc-prop" }, [h("span", {}, k), h("b", {}, v), hint ? h("span", { class: "hint" }, hint) : null]);
        comp.append(h("div", { class: "sc-props" }, [
          row("Single-strand MW", mw === null ? "n/a" : (mw >= 1000 ? (mw / 1000).toFixed(2) + " kDa" : mw.toFixed(1) + " Da"), mw === null ? "needs A, C, G and " + nt + " only" : mw >= 1000 ? mw.toLocaleString("en-US", { maximumFractionDigits: 1 }) + " Da" : null),
          row("Estimated Tm", tmTxt || "n/a", tmTxt ? null : tmWhy)
        ]));
        comp.append(h("p", { class: "hint sc-scope" }, "Estimates, not measurements. MW: unmodified single strand, 5\u2032-OH and 3\u2032-OH, average masses. Tm: nearest-neighbour (SantaLucia 1998), perfect-complement DNA duplex, 250 nM oligo, 50 mM Na+, " + C.TM_MIN + "\u2013" + C.TM_MAX + " nt; not valid for longer sequences or other salts." + (r.alphabet === "RNA" ? " For RNA input the Tm is that of the DNA equivalent." : "")));
        comp.append(actions(c, mode));
      }
      function actions(c, mode) {
        const wrap = h("div", { class: "sc-actions" });
        const b = (txt, fn, title) => h("button", { type: "button", class: "sc-pill", title, onclick: fn }, txt);
        wrap.append(
          b("Strip Numbers & Spaces", () => { ta.value = C.stripNumbers(ta.value); run(); }, "Remove FASTA headers, digits and whitespace"),
          b("Uppercase", () => { ta.value = ta.value.toUpperCase(); run(); }, "Convert every letter to upper case"),
          b("Load Demo", () => { ta.value = demo; run(); }, "Load an example coding strand")
        );
        const send = h("button", { type: "button", class: "btn btn-arrow sc-send", disabled: !c || !c.seq, title: "Open the coding strand in the Plasmid Editor Workbench", onclick: () => {
          const seq = C.codingStrand(c.seq, mode);
          if (XK.sendTo) XK.sendTo("plasmid-editor", { kind: "plasmid-construct", name: (fastaName || "sequence").slice(0, 60), seq, circular: false, features: [] });
          else location.hash = "#/plasmid-editor";
        } }, "Send to Plasmid Editor");
        wrap.append(send);
        return wrap;
      }

      function run() {
        XK.seq.update(status, ta.value, { alphabet: "ACGTURYSWKMBDHVN" });
        results.textContent = ""; grid.textContent = ""; aaWrap.textContent = ""; pairOut.textContent = ""; alertsEl.textContent = ""; diagram.textContent = "";
        const c = C.clean(ta.value);
        const mode = val(modeWrap), frame = val(frameWrap);
        const alerts = [];
        if (c.mixed) alerts.push("The sequence contains both T and U; it is read as " + (mode === "rna" ? "RNA." : "DNA."));
        else if (mode === "rna" && c.kind === "DNA") alerts.push("RNA mode: the T in your sequence is read as U.");
        else if (c.kind === "RNA" && mode !== "rna") alerts.push("U found and no T: the sequence is read as RNA, so the outputs are spelled with U.");
        if (c.removed) alerts.push({ level: "info", text: c.removed + " character" + (c.removed === 1 ? "" : "s") + " that are not nucleotide codes were removed." });
        if (c.headers > 1) alerts.push(c.headers + " FASTA headers were ignored and the records run together: convert one sequence at a time.");
        const a = XK.benchAlerts(alerts); if (a) alertsEl.appendChild(a);
        const hdr = (ta.value.match(/^>\s*(\S+)/m) || [])[1];
        fastaName = hdr || "xook";
        if (!c.seq) {
          badge.textContent = "";
          drawComposition(c, null, mode);
          results.appendChild(h("p", { class: "hint" }, "Paste a DNA or RNA sequence to see the conversions."));
          return;
        }
        const r = C.convert(c.seq, { alphabet: c.kind, strand: mode });
        const s = r.stats;
        const unit = r.alphabet === "RNA" ? "nt" : "bp";
        badge.textContent = s.length + " " + unit + " \u00b7 GC " + s.gc.toFixed(1) + "%";
        drawDiagram(c, r, mode);
        drawComposition(c, r, mode);
        const revToggle = h("button", { type: "button", class: "sc-pill sc-toggle", "aria-pressed": String(revMode === "cdna"), title: "Show the first-strand cDNA (reverse complement of the mRNA) instead of the plain reverse", onclick: (e) => { e.stopPropagation(); revMode = revMode === "cdna" ? "rev" : "cdna"; run(); } }, "cDNA 5\u2032\u21923\u2032");
        grid.append(
          card("rc", "Reverse Complement", "(5\u2032\u21923\u2032)", r.reverseComplement, mode === "template" ? "This is the coding strand." : "Use for a reverse primer or the antisense strand."),
          card("comp", "Complement", "(3\u2032\u21925\u2032)", r.complement, "Pairs under the original, not reversed."),
          card("mrna", "mRNA Transcript", "(5\u2032\u21923\u2032)", r.mrna, mode === "template" ? "Reverse complement, T\u2192U." : mode === "rna" ? "The input itself." : "Same sequence, T\u2192U."),
          revMode === "cdna"
            ? card("rev", "cDNA First Strand", "(5\u2032\u21923\u2032)", r.cdnaAntisense, "Reverse complement of the mRNA.", revToggle, "cdna")
            : card("rev", "Reverse", "(3\u2032\u21925\u2032)", r.reverse, "Same bases, opposite direction.", revToggle)
        );
        const frames = frame === "off" ? [] : frame === "all" || frame === "six" ? [0, 1, 2] : [+frame];
        frames.forEach((f) => aaWrap.appendChild(card("aa" + f, "Amino Acid Translation, frame +" + (f + 1), "N\u2192C", r.protein[f], "* is a stop, X an ambiguous codon.")));
        if (frame === "six") [0, 1, 2].forEach((f) => aaWrap.appendChild(card("aar" + f, "Amino Acid Translation, frame \u2212" + (f + 1), "N\u2192C", r.proteinReverse[f], "Opposite strand. * is a stop, X an ambiguous codon.")));
        aaWrap.classList.toggle("sc-aa-one", frames.length === 1 && frame !== "six");
        results.appendChild(grid);
        if (aaWrap.childNodes.length) results.appendChild(aaWrap);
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
          h("div", { class: "sc-left" }, [
            h("div", { class: "card sc-input" }, [
              labelBar, ta, status,
              h("div", { class: "sc-sub" }, "Your sequence is the"), modeWrap,
              h("div", { class: "sc-sub" }, "Translation"), frameWrap,
              alertsEl
            ]),
            comp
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
