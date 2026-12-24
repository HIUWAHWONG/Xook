/* Multiple Sequence Alignment (MSA) Color Highlighter & Consensus Plotter. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const BASE_COLORS = {
    A: "#bbf7d0", T: "#fecaca", U: "#fecaca", C: "#bfdbfe", G: "#fef08a",
    "-": "#f3f4f6", N: "#e5e7eb"
  };

  function parseFasta(raw) {
    const entries = [];
    let cur = null;
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      if (t.startsWith(">")) {
        cur = { name: t.slice(1).trim() || `Seq_${entries.length + 1}`, seq: "" };
        entries.push(cur);
      } else {
        if (!cur) { cur = { name: `Seq_${entries.length + 1}`, seq: "" }; entries.push(cur); }
        cur.seq += t.replace(/\s+/g, "").toUpperCase();
      }
    }
    return entries;
  }

  XK.registerTool({
    id: "msa-viewer",
    title: "Sequence alignment plot",
    symbol: "Al",
    category: "Cloning & Sequences",
    summary: "Visualize aligned FASTA sequences with color-coded bases, mismatch highlighting, and consensus PNG export.",
    keywords: "sequence alignment msa fasta consensus mutation highlight sanger sequencing plot",
    render(root) {
      const fastaBox = h("textarea", {
        class: "tk-ta",
        placeholder: "Paste aligned FASTA sequences...",
        value: ">WildType_Ref\nATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAAC\n>Clone_1_Sanger\nATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAAC\n>Clone_2_Mutant\nATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGAGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAAC\n>Clone_3_Del\nATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGG---AGCTGGACGGCGACGTAAAC",
        oninput: () => draw()
      });

      const modeSel = h("select", { onchange: () => draw() }, [
        h("option", { value: "diff" }, "Highlight mismatches vs 1st sequence"),
        h("option", { value: "all" }, "Color all bases (A / T / C / G)")
      ]);

      const alertBox = h("div", { class: "tk-alerts" });
      const cv = h("canvas", { class: "tk-cv", width: 680, height: 220 });

      function draw() {
        const seqs = parseFasta(fastaBox.value);
        alertBox.textContent = "";
        if (!seqs.length) {
          alertBox.appendChild(h("p", { class: "muted" }, "Paste an alignment in FASTA format: a > line per sequence, "
            + "with gaps as dashes."));
          return;
        }
        const maxLen = Math.max(...seqs.map(s => s.seq.length));

        /* An alignment has equal-length rows by definition. Unequal ones used to be padded to the
         * longest and drawn ragged, which looks like a result. Characters outside IUPAC and the gap
         * symbols are reported too, since they shift every column after them. */
        const notes = [];
        if (seqs.length === 1) notes.push("Only one sequence, so there is nothing to compare it against. "
          + "Paste the rest of the alignment.");
        const ragged = seqs.filter((x) => x.seq.length !== seqs[0].seq.length);
        if (ragged.length) notes.push({ level: "err",
          text: ragged.length + " of " + seqs.length + " sequences differ in length from "
            + seqs[0].name + " (" + seqs[0].seq.length + " columns): "
            + ragged.slice(0, 4).map((x) => x.name + " " + x.seq.length).join(", ")
            + (ragged.length > 4 ? ", ..." : "")
            + ". This is not an aligned block - the columns do not correspond, so neither does anything below." });
        const ALLOWED = "ACGTURYSWKMBDHVN-.";
        for (const x of seqs) {
          const bad = [...new Set([...x.seq].filter((c) => !ALLOWED.includes(c)))];
          if (bad.length) notes.push({ level: "err",
            text: x.name + " contains " + bad.join(", ") + ", which is neither a nucleotide code nor a gap." });
        }
        const aEl = XK.benchAlerts(notes);
        if (aEl) alertBox.appendChild(aEl);

        // Identity against the first sequence, over the columns where at least one is a base.
        if (seqs.length > 1 && !ragged.length) {
          const ref = seqs[0].seq;
          const ids = seqs.slice(1).map((x) => {
            let same = 0, counted = 0;
            for (let i = 0; i < ref.length; i++) {
              const a = ref[i], b = x.seq[i];
              if ((a === "-" || a === ".") && (b === "-" || b === ".")) continue;
              counted++;
              if (a === b) same++;
            }
            return { name: x.name, pct: counted ? (same / counted) * 100 : 0, same, counted };
          });
          const fEl = XK.formulaBar("Identity to " + seqs[0].name + " over " + ref.length + " columns: "
            + ids.map((x) => x.name + " " + x.same + "/" + x.counted + " = " + x.pct.toFixed(1) + "%").join("; "));
          if (fEl) alertBox.appendChild(fEl);
        }
        const wrapCols = 60;
        const blocks = Math.ceil(maxLen / wrapCols);
        const rowH = 20, cellW = 9.5, leftW = 135;
        const blockH = (seqs.length + 2) * rowH + 18;

        cv.width = leftW + wrapCols * cellW + 24;
        cv.height = Math.max(140, blocks * blockH + 20);

        const ctx = cv.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, cv.width, cv.height);

        const mode = modeSel.value;
        const refSeq = seqs[0].seq;

        for (let b = 0; b < blocks; b++) {
          const start = b * wrapCols;
          const end = Math.min(maxLen, start + wrapCols);
          const y0 = 16 + b * blockH;

          ctx.fillStyle = "#6b7280";
          ctx.font = "10px monospace";
          ctx.textAlign = "left";
          ctx.fillText(String(start + 1), leftW, y0 + 10);
          ctx.textAlign = "right";
          ctx.fillText(String(end), leftW + (end - start) * cellW, y0 + 10);

          seqs.forEach((item, sIdx) => {
            const ry = y0 + 16 + sIdx * rowH;
            ctx.fillStyle = "#111827";
            ctx.font = "bold 11px monospace";
            ctx.textAlign = "right";
            ctx.fillText(item.name.slice(0, 16), leftW - 10, ry + 14);

            for (let pos = start; pos < end; pos++) {
              const ch = item.seq[pos] || " ";
              const cx = leftW + (pos - start) * cellW;
              let bg = null;
              if (mode === "all") {
                bg = BASE_COLORS[ch] || "#f3f4f6";
              } else if (sIdx > 0 && ch !== " " && ch !== refSeq[pos]) {
                bg = "#fca5a5";
              }
              if (bg) {
                ctx.fillStyle = bg;
                ctx.fillRect(cx, ry + 2, cellW, rowH - 2);
              }
              ctx.fillStyle = "#111827";
              ctx.font = "12px monospace";
              ctx.textAlign = "center";
              ctx.fillText(ch, cx + cellW / 2, ry + 14);
            }
          });

          const consY = y0 + 16 + seqs.length * rowH;
          ctx.fillStyle = "#4b5563";
          ctx.font = "11px monospace";
          ctx.textAlign = "right";
          ctx.fillText("Consensus", leftW - 10, consY + 14);

          for (let pos = start; pos < end; pos++) {
            const chars = seqs.map(s => s.seq[pos]).filter(Boolean);
            const allSame = chars.length === seqs.length && chars.every(c => c === chars[0] && c !== "-");
            ctx.textAlign = "center";
            ctx.fillText(allSame ? "*" : " ", leftW + (pos - start) * cellW + cellW / 2, consY + 14);
          }
        }
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          fastaBox,
          h("div", { class: "tk-r" }, [
            modeSel,
            h("button", { class: "btn btn btn-primary", type: "button", onclick: () => draw() }, "Plot Alignment"),
            h("button", { class: "btn", type: "button", onclick: () => { const a = document.createElement("a"); a.href = (XK.credit && XK.credit.enabled() ? XK.credit.onCanvas(cv) : cv).toDataURL(); a.download = "Xook_Alignment.png"; a.click(); } }, "Download PNG"),
            XK.credit ? XK.credit.toggle(h) : null
          ]),
          h("div", { style: "overflow-x:auto" }, [cv]),
          alertBox
        ])
      ]));
      draw();
    }
  });
})(window.XK);
