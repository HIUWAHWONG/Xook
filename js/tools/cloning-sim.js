/* In-silico cloning simulator: seamless (Gibson-style) and restriction-ligation assembly, with a map and a gel. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) n.setAttribute(k, String(v));
    if (text !== undefined) n.textContent = String(text);
    return n;
  };
  const fmt = (n) => Number(n).toLocaleString("en-US");

  XK.registerTool({
    id: "cloning-sim",
    title: "In-silico cloning simulator",
    symbol: "Cl",
    category: "Cloning & Sequences",
    needs: ["plot", "figui", "gel", "cloning", "plasmidedit", "constructbar"],
    summary: "Assemble a vector and inserts on screen, then check the map, reading frame and a diagnostic gel before you cut or order anything.",
    keywords: "gibson assembly simulator in-silico cloning restriction ligation simulator colony pcr gel "
      + "hifi in-fusion seamless cloning virtual cloning plasmid map reading frame frameshift junction overlap",
    render(root) {
      const F = XK.figui, C = XK.cloning, G = XK.gelPhysics;
      const T = XK.ui.theme();
      const names = C.ENZYME_NAMES;

      // ---- controls ----
      const modeSel = F.select("seamless", [{ value: "seamless", label: "Seamless assembly (Gibson / HiFi / In-Fusion)" },
        { value: "restriction", label: "Restriction ligation (two enzymes)" }], () => { syncMode(); run(); });
      const nameIn = F.textInput("pDemo-His-EGFP", "construct name", () => run());
      const ta = (value, placeholder, rows) => { const t = h("textarea", { class: "tk-ta", rows: rows || 3, spellcheck: "false", placeholder }); t.value = value; t.addEventListener("input", () => run()); return t; };
      const vecLin = ta("", "Linearised vector, 5'→3' (FASTA allowed)", 4);
      const frag = [1, 2, 3].map((i) => ta("", i === 1 ? "Fragment with 12–40 bp homology arms" : "Optional fragment " + i, 3));
      const vecCirc = ta("", "Circular plasmid sequence, 5'→3'", 4);
      const insRes = ta("", "Insert with the enzyme sites at its ends", 3);
      [vecLin, ...frag, vecCirc, insRes].forEach((t) => XK.seqTrack.mountWhenReady(t, {}));
      const enzOpts = names.map((n) => ({ value: n, label: n }));
      const enz1 = F.select("EcoRI", enzOpts, () => run());
      const enz2 = F.select("BamHI", enzOpts, () => run());
      const orfIn = h("input", { type: "number", min: "1", step: "1", placeholder: "auto" });
      orfIn.addEventListener("input", () => run());
      const demoBtn = h("button", { type: "button", class: "btn btn-primary" }, "Load demo construct");

      const seamlessBox = h("div", { class: "fig-side cl-seamless" },
        F.field("Linearised vector (5'→3')", vecLin),
        F.field("Fragment 1", frag[0]), F.field("Fragment 2 (optional)", frag[1]), F.field("Fragment 3 (optional)", frag[2]));
      const restrBox = h("div", { class: "fig-side cl-restr" },
        F.field("Circular vector plasmid", vecCirc), F.field("Insert with enzyme sites", insRes),
        F.field("Enzyme 1", enz1), F.field("Enzyme 2", enz2));

      const gelMode = F.select("digest", [{ value: "digest", label: "Diagnostic digest" },
        { value: "pcr", label: "Colony PCR across the junctions" }], () => { syncGel(); run(); });
      const diagOpts = [{ value: "", label: "Auto (suggested)" }].concat(enzOpts);
      const diag1 = F.select("", diagOpts, () => run());
      const diag2 = F.select("none", [{ value: "none", label: "None" }].concat(enzOpts), () => run());
      const fOff = h("input", { type: "number", min: "0", step: "10", value: "100" });
      const rOff = h("input", { type: "number", min: "0", step: "10", value: "100" });
      fOff.addEventListener("input", () => run()); rOff.addEventListener("input", () => run());
      const viewSel = F.select("circular", [{ value: "circular", label: "Circular map" }, { value: "linear", label: "Linear map" }], () => run());
      const ladderSel = F.select("1kb-plus", [{ value: "1kb-plus", label: "1 kb Plus ladder (100 bp\u201310 kb)" }, { value: "1kb", label: "1 kb ladder (500 bp\u201310 kb)" },
        { value: "100bp", label: "100 bp ladder (100 bp\u20131.5 kb)" }], () => run());
      const pct = F.select("1", [0.7, 1, 1.5, 2].map((p) => ({ value: String(p), label: p + "% agarose" })), () => run());
      const digestBox = h("div", { class: "fig-side cl-digest" }, F.field("Diagnostic enzyme 1", diag1), F.field("Diagnostic enzyme 2", diag2));
      const pcrBox = h("div", { class: "fig-side" }, F.field("Forward primer upstream (bp)", fOff), F.field("Reverse primer downstream (bp)", rOff));

      function syncMode() {
        const s = modeSel.value === "seamless";
        seamlessBox.style.display = s ? "" : "none"; restrBox.style.display = s ? "none" : "";
      }
      function syncGel() { const d = gelMode.value === "digest"; digestBox.style.display = d ? "" : "none"; pcrBox.style.display = d ? "none" : ""; }
      function setSeq(box, v) { box.value = v || ""; }
      function loadFill(f) {
        modeSel.value = f.mode;
        nameIn.value = f.name || nameIn.value;
        if (f.mode === "seamless") {
          setSeq(vecLin, f.vector);
          frag.forEach((t, i) => setSeq(t, f.fragments[i] ? (typeof f.fragments[i] === "string" ? f.fragments[i] : f.fragments[i].seq) : ""));
        } else {
          setSeq(vecCirc, f.vector); setSeq(insRes, f.insert || "");
          if (f.e1) enz1.value = f.e1; if (f.e2) enz2.value = f.e2;
        }
        diag1.value = ""; diag2.value = "none";
        syncMode();
      }
      demoBtn.addEventListener("click", () => { loadFill(C.demo(modeSel.value)); run(); });

      // ---- outputs ----
      const mapStage = h("div", { class: "fig-stage cl-mapstage" });
      const gelStage = h("div", { class: "fig-stage cl-gelstage" });
      const alertBox = h("div", { class: "tk-alerts" });
      const info = h("div", { class: "cl-info cl-junctions" });
      const methodsRow = XK.methodsCite.row();
      let mapSvg = null, gelSvg = null, last = null;
      XK.plasmidEdit && XK.plasmidEdit.banner(root, () => {
        if (last && last.res && last.res.ok) {
          return { name: nameIn.value || "assembly", seq: last.res.seq, circular: true,
            features: (last.res.features || []).map((f) => ({ type: "misc_feature", label: f.name || f.type || "part", start: f.start, end: f.end, strand: f.strand === -1 ? -1 : 1 })) };
        }
        const raw = modeSel.value === "seamless" ? vecLin.value : vecCirc.value;
        return { name: nameIn.value || "vector", seq: XK.seqClean(raw, { alphabet: "ACGT" }).seq, circular: modeSel.value !== "seamless", features: [] };
      }, null, "cloning-sim");

      function download(name, text, type) {
        const url = URL.createObjectURL(new Blob([text], { type: type || "text/plain" }));
        const a = h("a", { href: url, download: name });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      const safeName = () => (nameIn.value.trim().replace(/[^A-Za-z0-9._-]+/g, "_") || "construct");
      const fastaBtn = h("button", { type: "button", class: "btn" }, "Download FASTA");
      fastaBtn.addEventListener("click", () => { if (last && last.res.ok) download(safeName() + ".fasta", C.fasta(safeName(), last.res.seq)); });
      const copyBtn = h("button", { type: "button", class: "btn" }, "Copy FASTA");
      copyBtn.addEventListener("click", async () => {
        if (!(last && last.res.ok)) return;
        let ok = true;
        try { await navigator.clipboard.writeText(C.fasta(safeName(), last.res.seq)); } catch (e) { ok = false; }
        copyBtn.textContent = ok ? "Copied" : "Copy failed";
        setTimeout(() => { copyBtn.textContent = "Copy FASTA"; }, 1500);
      });

      // ---- the plasmid map ----
      // Round tick spacing (1, 2 or 5 x 10^k) giving about 8 labelled ticks.
      function tickStep(n) {
        const raw = n / 8, mag = Math.pow(10, Math.floor(Math.log10(raw)));
        for (const m of [1, 2, 5, 10]) if (m * mag >= raw) return m * mag;
        return 10 * mag;
      }
      // Coordinates of the open reading frame the frame check found (0-based start, end exclusive), or null.
      function orfSpan(o) {
        if (!o || !o.found) return null;
        const end = o.stopAt >= 0 ? o.stopAt + 3 : o.start + (o.aaLength || 0) * 3;
        return end > o.start ? { start: o.start, end: Math.min(end, 1e9) } : null;
      }
      function drawMap(res, enzymes, orf) {
        const linear = viewSel.value === "linear";
        return linear ? drawLinearMap(res, enzymes, orf) : drawCircularMap(res, enzymes, orf);
      }
      function drawLinearMap(res, enzymes, orf) {
        const W = 760, n = res.length, L = 40, R = W - 40, yb = 150, H = 330;
        const g = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, xmlns: NS, class: "cl-map cl-map-linear",
          "font-family": "system-ui, -apple-system, sans-serif" });
        g.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: "#fff" }));
        const x = (bp) => L + (bp / n) * (R - L);
        g.appendChild(el("text", { x: L, y: 22, "font-size": 14, "font-weight": 700, fill: "#1d1d1f" }, (nameIn.value.trim() || "construct") + " \u00b7 " + fmt(n) + " bp (circular, drawn from position 1)"));
        g.appendChild(el("rect", { x: L, y: yb - 4, width: R - L, height: 8, fill: "#c9ccd1" }));
        const step = tickStep(n);
        for (let t = 0; t <= n; t += step) {
          g.appendChild(el("line", { x1: x(t), y1: yb + 10, x2: x(t), y2: yb + 16, stroke: "#6e6e73" }));
          g.appendChild(el("text", { x: x(t), y: yb + 28, "font-size": 10, fill: "#6e6e73", "text-anchor": "middle" }, fmt(t || 1)));
        }
        const cols = T.series; let ci = 0, row = 0;
        const legend = [{ name: "Backbone", col: "#c9ccd1" }];
        for (const f of res.features) {
          if (f.type === "backbone") continue;
          const col = cols[ci++ % cols.length];
          legend.push({ name: f.name + " (" + fmt(f.end - f.start) + " bp, " + (f.strand < 0 ? "reverse" : "forward") + ")", col });
          const x0 = x(f.start), x1 = x(Math.min(f.end, n)), tip = Math.min(10, (x1 - x0) / 2);
          const pts = f.strand < 0
            ? [[x0, yb], [x0 + tip, yb - 11], [x1, yb - 11], [x1, yb + 11], [x0 + tip, yb + 11]]
            : [[x0, yb - 11], [x1 - tip, yb - 11], [x1, yb], [x1 - tip, yb + 11], [x0, yb + 11]];
          g.appendChild(el("polygon", { fill: col, points: pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ") }));
        }
        if (orf) {
          g.appendChild(el("rect", { x: x(orf.start), y: yb - 26, width: Math.max(2, x(orf.end) - x(orf.start)), height: 8, fill: "none", stroke: "#2e9e6b", "stroke-width": 2, class: "cl-orf" }));
          g.appendChild(el("text", { x: x(orf.start), y: yb - 31, "font-size": 10, fill: "#2e9e6b" }, "ORF " + fmt(orf.start + 1) + "\u2013" + fmt(orf.end)));
        }
        res.junctions.forEach((j, i) => {
          g.appendChild(el("line", { x1: x(j.pos), y1: yb - 16, x2: x(j.pos), y2: yb + 16, stroke: "#1d1d1f", "stroke-width": 1.6 }));
          g.appendChild(el("text", { x: x(j.pos), y: yb + 46 + (i % 2) * 12, "font-size": 10.5, fill: "#1d1d1f", "text-anchor": "middle" }, "J" + (i + 1) + " \u00b7 " + fmt(j.pos || n) + (j.length ? " (" + j.length + " bp overlap)" : "")));
        });
        for (const en of enzymes) {
          for (const c of C.cutPositions(res.seq, en, true)) {
            g.appendChild(el("line", { x1: x(c), y1: yb - 36, x2: x(c), y2: yb - 8, stroke: T.bad, "stroke-width": 1.4 }));
            const ty = yb - 40 - (row++ % 3) * 11;
            g.appendChild(el("text", { x: x(c), y: ty, "font-size": 9.5, fill: T.bad, "text-anchor": "middle" }, en + " " + fmt(c || n)));
          }
        }
        legend.forEach((l, i) => {
          g.appendChild(el("rect", { x: 20, y: H - 18 - (legend.length - 1 - i) * 16, width: 10, height: 10, fill: l.col }));
          g.appendChild(el("text", { x: 36, y: H - 9 - (legend.length - 1 - i) * 16, "font-size": 11, fill: "#1d1d1f" }, l.name));
        });
        return g;
      }
      function drawCircularMap(res, enzymes, orf) {
        const W = 560, H = 470, cx = W / 2, cy = 235, R = 140, n = res.length;
        const g = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, xmlns: NS, class: "cl-map cl-map-circular",
          "font-family": "system-ui, -apple-system, sans-serif" });
        g.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: "#fff" }));
        const ang = (bp) => (bp / n) * Math.PI * 2 - Math.PI / 2;
        const pt = (bp, r) => [cx + Math.cos(ang(bp)) * r, cy + Math.sin(ang(bp)) * r];
        const arc = (a, b, r) => {
          const [x0, y0] = pt(a, r), [x1, y1] = pt(b, r);
          return "M" + x0.toFixed(2) + " " + y0.toFixed(2) + " A" + r + " " + r + " 0 " + ((b - a) / n > 0.5 ? 1 : 0) + " 1 " + x1.toFixed(2) + " " + y1.toFixed(2);
        };
        g.appendChild(el("circle", { cx, cy, r: R, fill: "none", stroke: "#c9ccd1", "stroke-width": 8 }));
        // Coordinate ticks inside the ring.
        const step = tickStep(n);
        for (let t = 0; t < n; t += step) {
          const [x0, y0] = pt(t, R - 5), [x1, y1] = pt(t, R - 11), [lx, ly] = pt(t, R - 22);
          g.appendChild(el("line", { x1: x0, y1: y0, x2: x1, y2: y1, stroke: "#6e6e73" }));
          g.appendChild(el("text", { x: lx, y: ly + 3, "font-size": 8.5, fill: "#6e6e73", "text-anchor": "middle" }, fmt(t || 1)));
        }
        const cols = T.series;
        let ci = 0;
        const legend = [{ name: "Backbone", col: "#c9ccd1" }];
        for (const f of res.features) {
          if (f.type === "backbone") continue;
          const col = cols[ci++ % cols.length];
          legend.push({ name: f.name + " (" + fmt(f.end - f.start) + " bp, " + (f.strand < 0 ? "reverse" : "forward") + ")", col });
          g.appendChild(el("path", { d: arc(f.start, Math.min(f.end, n - 0.01), R), fill: "none", stroke: col, "stroke-width": 14 }));
          // Arrowhead at the end the strand reads towards.
          const tipBp = f.strand < 0 ? f.start : f.end, dir = f.strand < 0 ? -1 : 1;
          const a = ang(tipBp), ux = -Math.sin(a) * dir, uy = Math.cos(a) * dir;
          const [px, py] = pt(tipBp, R), nx = Math.cos(a), ny = Math.sin(a);
          g.appendChild(el("polygon", { fill: col, points: [
            [px + ux * 12, py + uy * 12], [px + nx * 12, py + ny * 12], [px - nx * 12, py - ny * 12]].map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ") }));
        }
        if (orf) {
          g.appendChild(el("path", { d: arc(orf.start, Math.min(orf.end, n - 0.01), R + 12), fill: "none", stroke: "#2e9e6b", "stroke-width": 3, class: "cl-orf" }));
          legend.push({ name: "ORF " + fmt(orf.start + 1) + "\u2013" + fmt(orf.end) + " (outer green arc)", col: "#2e9e6b" });
        }
        const label = (bp, r, text, opts) => {
          const [x, y] = pt(bp, r), right = Math.cos(ang(bp)) >= 0;
          g.appendChild(el("text", Object.assign({ x, y: y + 3, "font-size": 11, fill: "#1d1d1f", "text-anchor": right ? "start" : "end" }, opts || {}), text));
        };
        res.junctions.forEach((j, i) => {
          const [x0, y0] = pt(j.pos, R - 12), [x1, y1] = pt(j.pos, R + 14);
          g.appendChild(el("line", { x1: x0, y1: y0, x2: x1, y2: y1, stroke: "#1d1d1f", "stroke-width": 1.6 }));
          label(j.pos, R + 24, "J" + (i + 1) + " \u00b7 " + fmt(j.pos || n) + (j.length ? " (" + j.length + " bp overlap)" : ""));
        });
        for (const en of enzymes) {
          for (const c of C.cutPositions(res.seq, en, true)) {
            const [x0, y0] = pt(c, R - 14), [x1, y1] = pt(c, R - 6);
            g.appendChild(el("line", { x1: x0, y1: y0, x2: x1, y2: y1, stroke: T.bad, "stroke-width": 1.6 }));
            label(c, R - 32, en + " " + fmt(c || n), { "font-size": 9.5, fill: T.bad, "text-anchor": Math.cos(ang(c)) >= 0 ? "end" : "start" });
          }
        }
        g.appendChild(el("text", { x: cx, y: cy - 8, "font-size": 15, "font-weight": 700, "text-anchor": "middle", fill: "#1d1d1f" }, nameIn.value.trim() || "construct"));
        g.appendChild(el("text", { x: cx, y: cy + 12, "font-size": 13, "text-anchor": "middle", fill: "#6e6e73" }, fmt(n) + " bp"));
        legend.forEach((l, i) => {
          g.appendChild(el("rect", { x: 20, y: H - 18 - (legend.length - 1 - i) * 16, width: 10, height: 10, fill: l.col }));
          g.appendChild(el("text", { x: 36, y: H - 9 - (legend.length - 1 - i) * 16, "font-size": 11, fill: "#1d1d1f" }, l.name));
        });
        return g;
      }

      // ---- the gel ----
      function drawGel(lanes, title) {
        const W = 520, Hh = 400, TOP = 46, LEFT = 74, BOTTOM = 30;
        const opts = { mode: "dna", percent: Number(pct.value), volts: 100, minutes: 45 };
        const gelCm = G.GEL_CM.dna, front = Math.min(gelCm, G.frontCm(opts.volts, opts.minutes, "dna", opts.percent));
        const ladder = G.LADDERS.dna[ladderSel.value] || G.LADDERS.dna["1kb-plus"];
        const all = [{ name: ladder.label.replace(/ DNA Ladder$/, "").replace(" Ladder", ""), ladder: true, bands: G.lane(ladder.sizes.map((s) => ({ size: s, label: String(s), amount: null })), opts) }]
          .concat(lanes.map((l) => ({ name: l.name, bands: G.lane(l.sizes.map((s) => ({ size: s, amount: s })), opts) })));
        const g = el("svg", { viewBox: "0 0 " + W + " " + Hh, width: W, height: Hh, xmlns: NS, class: "cl-gel",
          "font-family": "system-ui, -apple-system, sans-serif" });
        g.appendChild(el("rect", { width: W, height: Hh, fill: "#0e1013" }));
        const gelW = W - LEFT - 16, gelH = Hh - TOP - BOTTOM;
        g.appendChild(el("rect", { x: LEFT, y: TOP, width: gelW, height: gelH, rx: 4, fill: "#15181c" }));
        const y = (cm) => TOP + (cm / gelCm) * gelH;
        const laneW = gelW / all.length, bandW = Math.min(52, laneW - 40);
        g.appendChild(el("text", { x: LEFT, y: 18, "font-size": 11, fill: "#9aa0a6" }, title));
        all.forEach((lane, i) => {
          const cx = LEFT + i * laneW + laneW / 2;
          g.appendChild(el("text", { x: cx, y: 36, "font-size": 11, fill: "#cfd3d8", "text-anchor": "middle" }, lane.name));
          g.appendChild(el("rect", { x: cx - bandW / 2, y: TOP - 9, width: bandW, height: 7, rx: 1.5, fill: "#0a0c0e", stroke: "#2b3036" }));
          const strongest = Math.max(1, ...lane.bands.map((b) => b.amount || 0));
          let lastY = -99;
          for (const b of lane.bands.slice().sort((p, q) => p.cm - q.cm)) {
            if (!b.onGel) continue;
            const op = lane.ladder ? 0.6 : 0.3 + 0.7 * Math.sqrt((b.amount || 0) / strongest);
            g.appendChild(el("rect", { x: cx - bandW / 2, y: y(b.cm) - 2.4, width: bandW, height: 4.8, rx: 1.4, fill: "#eaf2ff", "fill-opacity": op.toFixed(3) }));
            if (lane.ladder) {
              if (y(b.cm) - lastY >= 9) { lastY = y(b.cm); g.appendChild(el("text", { x: cx - bandW / 2 - 6, y: y(b.cm) + 3, "font-size": 9, fill: "#8b9197", "text-anchor": "end" }, fmt(b.size))); }
            } else {
              g.appendChild(el("text", { x: cx + bandW / 2 + 5, y: y(b.cm) + 3, "font-size": 9.5, fill: "#e6e9ec" }, fmt(b.size) + " bp"));
            }
          }
          if (!lane.ladder && !lane.bands.some((b) => b.onGel)) g.appendChild(el("text", { x: cx, y: y(1), "font-size": 9.5, fill: "#8b9197", "text-anchor": "middle" }, "no band"));
        });
        g.appendChild(el("line", { x1: LEFT, y1: y(front), x2: LEFT + gelW, y2: y(front), stroke: "#4b7bec", "stroke-width": 2, "stroke-dasharray": "5 4" }));
        g.appendChild(el("text", { x: LEFT, y: Hh - 10, "font-size": 9.5, fill: "#6b7177" }, pct.value + "% agarose · 100 V · 45 min"));
        return g;
      }

      // ---- run ----
      function selectedEnzymes(res) {
        const out = [];
        const a = diag1.value || C.suggestEnzyme(res);
        if (a) out.push(a);
        if (diag2.value !== "none" && !out.includes(diag2.value)) out.push(diag2.value);
        return out;
      }
      function run() {
        const clean = (v) => XK.seqClean(v, { alphabet: "ACGT" });
        const alerts = [];
        let res;
        if (modeSel.value === "seamless") {
          const v = clean(vecLin.value);
          const fs = frag.map((t, i) => ({ name: "Fragment " + (i + 1), c: clean(t.value) })).filter((f) => f.c.seq);
          for (const c of [v].concat(fs.map((f) => f.c))) alerts.push(...c.alerts);
          res = C.assembleSeamless(v.seq, fs.map((f) => ({ name: f.name, seq: f.c.seq })));
        } else {
          const v = clean(vecCirc.value), i = clean(insRes.value);
          alerts.push(...v.alerts, ...i.alerts);
          res = C.assembleRestriction(v.seq, i.seq, enz1.value, enz2.value);
        }
        mapStage.textContent = ""; gelStage.textContent = ""; info.textContent = ""; methodsRow.set(() => "");
        fastaBtn.disabled = copyBtn.disabled = !res.ok;
        last = { res };
        if (!res.ok) {
          mapSvg = gelSvg = null;
          mapStage.appendChild(h("p", { class: "muted" }, res.error));
          alertBox.textContent = "";
          const a0 = XK.benchAlerts(alerts.concat(res.alerts));
          if (a0) alertBox.appendChild(a0);
          return;
        }
        const orfGiven = parseInt(orfIn.value, 10);
        const chk = C.checkProduct(res, isFinite(orfGiven) ? orfGiven : null);
        alerts.push(...res.alerts, ...chk.alerts);
        const enzymes = selectedEnzymes(res);
        let diagCut = null;
        if (gelMode.value === "digest" && enzymes.length && !enzymes.some((e) => C.cutPositions(res.seq, e, true).length)) {
          alerts.push("The chosen diagnostic enzyme" + (enzymes.length > 1 ? "s do" : " does") + " not cut the construct, so the lane shows an uncut plasmid.");
        }

        mapSvg = drawMap(res, gelMode.value === "digest" ? enzymes : [], orfSpan(chk.orf));
        mapStage.appendChild(mapSvg);

        let lanes, title, gelText;
        if (gelMode.value === "digest") {
          const d = C.diagnosticDigest(res, enzymes);
          lanes = [{ name: "Empty vector", sizes: d.empty }, { name: "Positive clone", sizes: d.positive }];
          title = enzymes.length ? "Digest: " + enzymes.join(" + ") : "Uncut";
          gelText = title + " — empty vector " + d.empty.map(fmt).join(", ") + " bp; positive clone " + d.positive.map(fmt).join(", ") + " bp.";
          diagCut = d;
        } else {
          const p = C.colonyPCR(res, parseInt(fOff.value, 10) || 0, parseInt(rOff.value, 10) || 0);
          lanes = [{ name: "Empty vector", sizes: [p.empty] }, { name: "Positive clone", sizes: [p.positive] }];
          title = "Colony PCR across the cloning site";
          gelText = title + " — empty vector " + fmt(p.empty) + " bp; positive clone " + fmt(p.positive) + " bp.";
          if (p.positive - p.empty < 100 && p.positive !== p.empty) alerts.push("The two PCR products differ by only " + Math.abs(p.positive - p.empty) + " bp and will be hard to tell apart on a gel.");
          if (p.positive === p.empty) alerts.push("Empty vector and positive clone give the same PCR size, so this primer pair cannot tell them apart.");
        }
        gelSvg = drawGel(lanes, title);
        gelStage.appendChild(gelSvg);
        const dgNote = gelMode.value === "digest" ? G.problems(
          [{ name: "x", bands: G.lane(lanes[1].sizes, { mode: "dna", percent: Number(pct.value), volts: 100, minutes: 45 }) }],
          { mode: "dna", percent: Number(pct.value), volts: 100, minutes: 45 }) : [];
        for (const p of dgNote) alerts.push(typeof p === "string" ? p : p.text);

        // result summary
        const gcv = C.gc(res.seq);
        const rows = [["Assembled length", fmt(res.length) + " bp circular (GC " + gcv.toFixed(1) + "%)"]];
        if (res.mode === "seamless") {
          res.junctions.forEach((j, i) => rows.push(["Junction " + (i + 1) + " (" + j.label + ")",
            j.length + " bp overlap, Tm " + j.tm.toFixed(1) + " °C, GC " + j.gc.toFixed(0) + "%" + (j.reversed ? ", reverse" : "")]));
        } else {
          rows.push(["Vector cut", res.leftEnzyme + " / " + res.rightEnzyme + ", " + fmt(res.stuffer) + " bp stuffer removed"]);
          rows.push(["Insert piece", fmt(res.insertPiece) + " bp" + (res.reversed ? " (reverse-complemented)" : "")]);
        }
        const o = chk.orf;
        rows.push(["Reading frame", !o ? "n/a" : !o.found ? "no ATG found" : (o.inFrame ? "in frame" : "out of frame") + " from position " + (o.start + 1)
          + (o.found ? ", " + o.aaLength + " aa" + (o.stopAt >= 0 ? " to a stop codon" : "") : "")]);
        // To-scale bar: backbone plus each inserted fragment, with the assembled total.
        const inserts = res.mode === "seamless" ? (res.features || []).slice(1).map((f, i) => ({ bp: f.end - f.start, label: f.name || "Fragment " + (i + 1) }))
          : [{ bp: res.insertPiece, label: "Insert piece" }];
        const backboneBp = res.mode === "seamless" ? (res.backbone && res.backbone.length) : res.length - res.insertPiece;
        info.appendChild(XK.constructBar.el({ segments: XK.constructBar.fromVectorInserts({ bp: backboneBp, label: "Vector backbone" }, inserts), totalLabel: "Total" }));
        info.appendChild(h("dl", { class: "rows" }, rows.map(([k, v]) => [h("dt", null, k), h("dd", null, v)])));
        info.appendChild(h("p", { class: "hint" }, "Scope: an idealised rehearsal on exact sequence matches and theoretical cut sites. Real assembly efficiency depends on fragment secondary structure, "
          + "end quality and competent-cell efficiency; confirm every construct by junction sequencing."));
        info.appendChild(h("p", { class: "hint" }, gelText));
        const fBar = XK.formulaBar("In-silico " + (res.mode === "seamless" ? "seamless assembly" : "restriction ligation (" + res.leftEnzyme + "/" + res.rightEnzyme + ")")
          + ": " + fmt(res.length) + " bp circular construct" + (res.mode === "seamless" ? ", " + res.junctions.map((j) => j.length + " bp overlap").join(" + ") : "")
          + (o && o.found ? "; " + (o.inFrame ? "in frame, " + o.aaLength + " aa" : "frameshift") : "") + ". " + gelText);
        if (fBar) info.appendChild(fBar);

        alertBox.textContent = "";
        const aEl = XK.benchAlerts(alerts);
        if (aEl) alertBox.appendChild(aEl);

        // Copy Methods: built from what is on screen when the button is pressed.
        methodsRow.set(() => XK.methodsCite.build((cite) => {
          const r = last.res;
          if (r.mode === "seamless") {
            return [
              "A " + fmt(r.backbone.length) + " bp linearised vector and " + (r.features.length - 1) + " insert fragment(s) were assembled in silico by exact end-overlap matching ("
                + r.junctions.map((j) => j.length + " bp").join(", ") + " overlaps), giving a " + fmt(r.length) + " bp circular construct, as in overlap-based isothermal assembly "
                + cite("gibson") + ". Overlap melting temperatures were estimated with nearest-neighbour thermodynamics " + cite("santalucia") + " ("
                + r.junctions.map((j) => j.tm.toFixed(1) + " °C").join(", ") + ").",
              "This is an idealised sequence simulation, not a measurement of assembly efficiency. The assembly kit and reaction conditions used were [kit, incubation], and the construct was verified by [junction sequencing].",
            ];
          }
          return [
            "A " + fmt(r.vectorSeq.length) + " bp vector was digested in silico with " + r.leftEnzyme + " and " + r.rightEnzyme + " and ligated to a " + fmt(r.insertPiece)
              + " bp insert cut with the same enzymes, giving a " + fmt(r.length) + " bp construct. Cut sites and sticky ends are theoretical, taken from a built-in table of common enzymes " + cite("roberts2015") + ".",
            "The enzymes' supplier, buffer and the ligase used were [supplier, buffer, ligase], and the construct was verified by [junction sequencing].",
          ];
        }));
      }

      // ---- layout ----
      const side = h("div", { class: "fig-side" },
        F.field("Cloning mode", modeSel), h("div", null, demoBtn), F.field("Construct name", nameIn),
        seamlessBox, restrBox,
        F.field("ORF start in the construct (bp, optional)", orfIn),
        F.field("Map view", viewSel), F.field("Verification gel", gelMode), digestBox, pcrBox, F.field("Gel", pct), F.field("DNA ladder", ladderSel));
      const stage = h("div", null, mapStage, F.exportBar(() => mapSvg || h("svg"), "cloning-map"),
        gelStage, F.exportBar(() => gelSvg || h("svg"), "cloning-gel"),
        alertBox, info,
        h("div", { class: "fig-actions" }, fastaBtn, copyBtn),
        methodsRow.el);
      F.frame(root, { controls: side, stage });
      // Long fragment inputs make the left column tall: keep the map and gel in view beside it.
      const figWrap = root.querySelector(".fig-wrap");
      if (figWrap) figWrap.classList.add("sticky-main");
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"),
        h("div", { class: "method-body", html:
          "<p><b>Seamless assembly.</b> Fragments are joined where the end of one exactly matches the start of the next over 12&ndash;80 bp (the longest exact match wins), "
          + "trying each fragment as written and reverse-complemented; the last fragment must overlap the vector start to close the circle. Overlap T<sub>m</sub> is nearest-neighbour (50 mM Na<sup>+</sup>, 250 nM).</p>"
          + "<p><b>Restriction ligation.</b> Both enzymes must cut the vector once; the larger piece is the backbone. The insert is cut between the same two sites, "
          + "reverse-complemented if its sites run the other way, and joined where the sticky ends match.</p>"
          + "<p><b>Reading frame.</b> From the ORF start you give (or the nearest upstream ATG that reads into the insert) the sequence is translated to its first stop. "
          + "Gel positions use the same simple migration model as the gel simulator.</p>"
          + "<p>It rehearses ideal sequence only. It does not model secondary structure, Dam/Dcm methylation, star activity or kit efficiency.</p>" })));
      if (XK.tourContent) root.appendChild(XK.tourContent.methodsEl(XK.tourContent.CLONING_METHODS));

      // A packet from Gibson primers or Restriction digest fills the matching mode.
      const piped = XK.consumePipe("cloning-sim", root);
      const fill = piped && XK.pipeData.cloningFill(piped.payload);
      if (fill) {
        modeSel.value = fill.kind;
        if (fill.kind === "seamless") { setSeq(vecLin, fill.vector); frag.forEach((t, i) => setSeq(t, fill.fragments[i] ? fill.fragments[i].seq : "")); }
        else { setSeq(vecCirc, fill.vector); if (fill.enzymes[0] && names.includes(fill.enzymes[0])) enz1.value = fill.enzymes[0]; if (fill.enzymes[1] && names.includes(fill.enzymes[1])) enz2.value = fill.enzymes[1]; }
        if (fill.note) root.insertBefore(h("p", { class: "hint" }, fill.note), root.firstChild.nextSibling);
      } else {
        loadFill(C.demo("seamless"));
      }
      syncMode(); syncGel(); run();
    },
  });
})(window.XK);
