/* Client-side Circular Plasmid Map Generator & PNG Exporter. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  XK.registerTool({
    id: "plasmid-map",
    title: "Plasmid map maker",
    symbol: "Pm",
    category: "Cloning & PCR",
    summary: "Draw publication-ready circular plasmid maps with directional gene features, promoters, and scale ticks.",
    keywords: "plasmid map vector diagram circular cloning promoter resistance png maker",
    needs: ["plasmidedit"],
    render(root) {
      const T = XK.ui.theme();
      const nameIn = h("input", { value: "pLV-CMV-EGFP-Puro", oninput: () => draw() });
      const sizeIn = h("input", { type: "number", value: "7450", min: "500", oninput: () => draw() });
      const featBox = h("textarea", {
        class: "tk-ta",
        placeholder: "Format: Name, Start_bp, End_bp, Strand(+ or -), Color_Hex",
        // Written out rather than taken from the theme: this is text in a box the user edits, and
        // a colour is only a colour here once it is a value they can change.
        value: "CMV Promoter, 220, 810, +, #0a66ff\nEGFP, 860, 1580, +, #1f9d63\nWPRE, 1650, 2240, +, #7a3ff2\nPGK Promoter, 2320, 2820, +, #0e8fa8\nPuroR, 2850, 3450, +, #d12f2f\n3' LTR, 3600, 4230, +, #6e6e73\npUC Ori, 4650, 5320, -, #e07a10\nAmpR, 5480, 6340, -, #d12f2f\n5' LTR, 6650, 7280, +, #6e6e73",
        oninput: () => draw()
      });

      const cv = h("canvas", { class: "tk-cv", width: 640, height: 520 });
      // Everything this tool used to do silently - clamping a size, snapping a feature back inside
      // the plasmid, skipping a malformed line - is reported here instead.
      const alertBox = h("div", { class: "tk-alerts" });

      function draw() {
        const ctx = cv.getContext("2d"), W = cv.width, H = cv.height;
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);

        const asked = parseInt(sizeIn.value, 10);
        const total = Math.max(500, asked || 5000);
        const notes = [];
        if (isFinite(asked) && asked !== total) notes.push({ level: "err",
          text: "A plasmid of " + asked + " bp cannot be drawn, so this map is 500 bp. Enter the real size." });
        else if (!isFinite(asked)) notes.push("No plasmid size entered, so this map assumes 5,000 bp.");
        const cx = W / 2, cy = H / 2 + 10, R = 155;

        ctx.strokeStyle = T.ink;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.stroke();

        const step = total <= 3000 ? 500 : total <= 10000 ? 1000 : 2000;
        ctx.fillStyle = T.muted;
        ctx.font = "11px sans-serif";
        for (let bp = 0; bp < total; bp += step) {
          const ang = (bp / total) * Math.PI * 2 - Math.PI / 2;
          const x1 = cx + Math.cos(ang) * (R - 5), y1 = cy + Math.sin(ang) * (R - 5);
          const x2 = cx + Math.cos(ang) * (R + 5), y2 = cy + Math.sin(ang) * (R + 5);
          ctx.strokeStyle = T.muted; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

          const lx = cx + Math.cos(ang) * (R - 22), ly = cy + Math.sin(ang) * (R - 22);
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(bp === 0 ? "1" : `${(bp / 1000).toFixed(bp % 1000 === 0 ? 0 : 1)}k`, lx, ly);
        }

        const lines = featBox.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        const palette = [T.accent, T.good, T.bad, T.series[3], T.warn, T.series[4]];

        lines.forEach((line, idx) => {
          const parts = line.split(",").map(s => s.trim());
          if (parts.length < 3) { notes.push({ level: "err", text: "Line " + (idx + 1) + " needs at least a name, a start and an end: \u201c" + line + "\u201d." }); return; }
          const label = parts[0];
          const rawStart = parseFloat(parts[1]), rawEnd = parseFloat(parts[2]);
          if (!isFinite(rawStart) || !isFinite(rawEnd)) { notes.push({ level: "err", text: label + ": the start and end have to be numbers of base pairs." }); return; }
          const start = Math.max(0, Math.min(total, rawStart));
          const end = Math.max(0, Math.min(total, rawEnd));
          if (start !== rawStart || end !== rawEnd) notes.push(label + " runs from " + rawStart + " to " + rawEnd
            + " bp, outside a " + total + " bp plasmid, so it has been drawn against the nearest end.");
          const strand = parts[3] === "-" ? "-" : "+";
          const color = parts[4] && parts[4].startsWith("#") ? parts[4] : palette[idx % palette.length];

          const a1 = (start / total) * Math.PI * 2 - Math.PI / 2;
          const a2 = (end / total) * Math.PI * 2 - Math.PI / 2;
          if (Math.abs(a2 - a1) < 0.01) {
            notes.push(label + " spans " + Math.abs(end - start) + " bp of " + total
              + ", too small an arc to draw at this scale; it is listed but not shown.");
            return;
          }

          ctx.strokeStyle = color;
          ctx.lineWidth = 14;
          ctx.lineCap = "butt";
          ctx.beginPath();
          ctx.arc(cx, cy, R, a1, a2, false);
          ctx.stroke();

          const tipAng = strand === "+" ? a2 : a1;
          const dir = strand === "+" ? 1 : -1;
          const tx = cx + Math.cos(tipAng) * R, ty = cy + Math.sin(tipAng) * R;
          const tang = tipAng + (Math.PI / 2) * dir;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(tx + Math.cos(tang) * 8, ty + Math.sin(tang) * 8);
          ctx.lineTo(tx + Math.cos(tipAng) * 11 - Math.cos(tang) * 4, ty + Math.sin(tipAng) * 11 - Math.sin(tang) * 4);
          ctx.lineTo(tx - Math.cos(tipAng) * 11 - Math.cos(tang) * 4, ty - Math.sin(tipAng) * 11 - Math.sin(tang) * 4);
          ctx.closePath();
          ctx.fill();

          const mid = (a1 + a2) / 2;
          const p1x = cx + Math.cos(mid) * (R + 10), p1y = cy + Math.sin(mid) * (R + 10);
          const p2x = cx + Math.cos(mid) * (R + 36), p2y = cy + Math.sin(mid) * (R + 36);
          const rightSide = Math.cos(mid) >= 0;
          const p3x = p2x + (rightSide ? 16 : -16);

          ctx.strokeStyle = T.muted; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(p1x, p1y); ctx.lineTo(p2x, p2y); ctx.lineTo(p3x, p2y); ctx.stroke();

          ctx.fillStyle = T.ink;
          ctx.font = "bold 11px sans-serif";
          ctx.textAlign = rightSide ? "left" : "right";
          ctx.textBaseline = "middle";
          ctx.fillText(`${label} (${Math.round(start)}..${Math.round(end)})`, p3x + (rightSide ? 4 : -4), p2y);
        });

        ctx.fillStyle = T.ink;
        ctx.font = "bold 15px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(nameIn.value || "Plasmid", cx, cy - 8);
        ctx.fillStyle = T.muted;
        ctx.font = "12px sans-serif";
        ctx.fillText(`${total.toLocaleString()} bp`, cx, cy + 12);
        alertBox.textContent = "";
        const aEl = XK.benchAlerts(notes);
        if (aEl) alertBox.appendChild(aEl);
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          h("div", { class: "tk-r" }, [
            h("div", { class: "field" }, [h("label", {}, "Plasmid Name"), nameIn]),
            h("div", { class: "field" }, [h("label", {}, "Total Length (bp)"), sizeIn]),
            h("button", { class: "btn btn btn-primary", type: "button", onclick: () => draw() }, "Redraw Map"),
            h("button", { class: "btn", type: "button", onclick: () => { const a = document.createElement("a"); a.href = (XK.credit && XK.credit.enabled() ? XK.credit.onCanvas(cv) : cv).toDataURL(); a.download = `${nameIn.value || "Plasmid"}_Map.png`; a.click(); } }, "Download PNG"),
            XK.credit ? XK.credit.toggle(h) : null
          ]),
          h("label", { style: "font-size:.8rem;font-weight:600;display:block;margin-bottom:.3rem" }, "Features (Name, Start, End, Strand +/-, Color)"),
          featBox,
          h("div", { style: "text-align:center;margin-top:.75rem" }, [cv]),
          alertBox
        ])
      ]));
      // The map keeps features by position only; the editor opens with placeholder N bases of the same length so the features carry across.
      XK.plasmidEdit && XK.plasmidEdit.banner(root, () => {
        const total = Math.max(500, parseInt(sizeIn.value, 10) || 5000);
        const features = [];
        featBox.value.split(/\r?\n/).forEach((l) => {
          const p = l.split(",").map((x) => x.trim());
          const a = parseFloat(p[1]), b = parseFloat(p[2]);
          if (p.length < 3 || !isFinite(a) || !isFinite(b)) return;
          const s = Math.max(0, Math.min(total, Math.min(a, b))), e = Math.max(0, Math.min(total, Math.max(a, b)));
          if (e > s) features.push({ type: "misc_feature", label: p[0], start: s, end: e, strand: p[3] === "-" ? -1 : 1, color: p[4] && /^#[0-9a-f]{6}$/i.test(p[4]) ? p[4] : "" });
        });
        return { name: nameIn.value || "plasmid", seq: "N".repeat(total), circular: true, features };
      }, "This map has features but no sequence, so the editor opens with placeholder N bases of the same length. Paste the real sequence there.");
      draw();
    }
  });
})(window.XK);
