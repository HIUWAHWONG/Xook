/* Western blot and gel panel composer: crop, whole-image linear adjustment, splice dividers, lane and
   kDa labels, and a second "un-cropped source blots" sheet for the supplement. Everything stays in the
   browser: images are read with the File API and drawn with canvas and SVG, nothing is uploaded. */
(function (XK) {
  "use strict";
  const { h, layout, compute } = XK.ui;
  const NS = "http://www.w3.org/2000/svg", XLINK = "http://www.w3.org/1999/xlink";

  /** Build an SVG element: sv("rect", {x: 1}, child, "text"). */
  function sv(tag, attrs) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) el.setAttribute(k, v);
    for (let i = 2; i < arguments.length; i++) {
      const c = arguments[i];
      if (c !== null && c !== undefined) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }
  const setHref = (el, url) => { el.setAttribute("href", url); el.setAttributeNS(XLINK, "xlink:href", url); };

  XK.registerTool({
    id: "blot-composer", title: "Western blot panel composer", symbol: "Wb", category: "Proteins, Assays & Plots",
    summary: "Crop and label blot strips into a journal-ready panel, with splice dividers and an un-cropped source sheet.",
    keywords: "western blot gel panel composer figure gel image crop splice lane label kda marker brightness contrast uncropped source data nature cell jbc plos journal",
    needs: ["plot", "figui", "blotgeo"],
    render(root) {
      const F = XK.figui, G = XK.blotGeo;
      let svg = null, nextId = 1, raf = 0;
      const strips = [];

      const stage = h("div", { class: "fig-stage" });
      const stripBox = h("div", { class: "blot-strips" });
      const result = layout(root, { inputs: [] });

      // ---- panel-wide controls ----
      const labelsIn = F.textInput("Ctrl, KD-1, KD-2, +Drug", "Ctrl, KD-1, KD-2, +Drug", () => refresh());
      // Lane names sent from the protein assay tool (XK.sendTo) replace the default labels.
      const piped = XK.consumePipe("blot-composer", root);
      const sentLabels = piped && XK.pipeData.laneLabels(piped.payload);
      const sentNote = piped && XK.pipeData.laneNote(piped.payload);
      if (sentLabels) labelsIn.value = sentLabels;
      const laneSize = F.select("40", [{ value: "28", label: "Narrow" }, { value: "40", label: "Medium" },
        { value: "56", label: "Wide" }], () => refresh());
      const spliceStyle = F.select("dash", [{ value: "dash", label: "Dashed line" }, { value: "white", label: "White gap" }],
        () => refresh());
      const fileIn = h("input", { type: "file", accept: "image/*", multiple: true, class: "blot-file",
        "aria-label": "Blot images" });
      fileIn.addEventListener("change", async () => {
        for (const f of fileIn.files) await addFile(f);
        fileIn.value = "";
      });
      const demoBtn = h("button", { type: "button", class: "btn btn-primary" }, "Load demo blots");
      demoBtn.addEventListener("click", loadDemo);
      const clearBtn = h("button", { type: "button", class: "btn" }, "Clear all");
      clearBtn.addEventListener("click", () => { strips.length = 0; renderCards(); refresh(); });
      const srcBtn = h("button", { type: "button", class: "btn" }, "Un-cropped source blots (PNG)");
      srcBtn.addEventListener("click", exportSource);
      // Compliance pair: a physically sized panel plus the annotated raw membrane, for journals that ask for both.
      const presetSel = F.select("nature_single", Object.keys(F.JOURNAL).map((k) => ({ value: k, label: F.JOURNAL[k].label })), () => {});
      presetSel.setAttribute("data-no-remember", "");
      const letterIn = F.textInput("a", "a", () => {});
      const pairBtn = h("button", { type: "button", class: "btn btn-primary" }, "Export Compliance Pair");
      pairBtn.addEventListener("click", exportPair);

      const controls = [
        h("div", { class: "card" },
          h("div", { class: "fig-actions" }, demoBtn, clearBtn),
          h("p", { class: "fig-hint" }, "Images are read in your browser and never uploaded."),
          F.field("Add blot images", fileIn),
          F.field("Lane labels", labelsIn),
          h("p", { class: "fig-hint" }, "Comma separated, left to right. Every strip shares these lanes." + (sentNote ? " " + sentNote : "")),
          F.field("Lane width", laneSize),
          F.field("Splice divider style", spliceStyle)),
        h("div", { class: "card" },
          h("strong", null, "Compliance pair"),
          h("p", { class: "fig-hint" }, "A clean panel at the journal's real size (SVG and 600 dpi PNG) and the raw, un-cropped membrane at 600 dpi with the crop marked by a dashed red box, lane numbers and the kDa ladder."),
          F.field("Journal size", presetSel), F.field("Panel letter", letterIn),
          h("div", { class: "fig-actions" }, pairBtn)),
        stripBox,
      ];

      F.frame(root, {
        controls,
        stage: [stage, F.exportBar(() => svg || emptySVG(), "blot-panel", [srcBtn])],
        below: result.closest(".card") || result,
      });

      // ---------- loading ----------
      function addStrip(src, name, extra) {
        const s = Object.assign({ id: nextId++, name, src, W: src.width, H: src.height,
          bright: 0, contrast: 1, markers: "", splice: false, spliceAt: "", baked: null }, extra);
        s.url = src.toDataURL("image/png");
        s.crop = G.clampCrop(s.crop || { x: 0, y: 0, w: s.W, h: s.H }, s.W, s.H);
        strips.push(s);
        return s;
      }

      async function addFile(file) {
        const url = URL.createObjectURL(file);
        try {
          const img = new Image();
          await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error("Not an image: " + file.name)); img.src = url; });
          const cv = h("canvas");
          cv.width = img.naturalWidth; cv.height = img.naturalHeight;
          cv.getContext("2d").drawImage(img, 0, 0);
          addStrip(cv, file.name.replace(/\.[^.]+$/, ""), { file: file.name });
          renderCards(); refresh();
        } catch (e) {
          result.textContent = "";
          result.appendChild(h("p", { class: "error", role: "alert" }, e.message));
        } finally { URL.revokeObjectURL(url); }
      }

      function grayCanvas(d) {
        const cv = h("canvas");
        cv.width = d.w; cv.height = d.h;
        const ctx = cv.getContext("2d"), im = ctx.createImageData(d.w, d.h);
        for (let i = 0; i < d.gray.length; i++) { const v = d.gray[i]; im.data[i * 4] = v; im.data[i * 4 + 1] = v; im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
        ctx.putImageData(im, 0, 0);
        return cv;
      }

      /** A simulated pair of blots, so the whole layout can be tried without any image to hand. */
      function loadDemo() {
        strips.length = 0;
        const target = G.demoBlot({ w: 720, h: 200, amps: [0.85, 0.4, 0.3, 0.95], bandY: 100, bandH: 8, seed: 7,
          ladder: [{ kda: 250, y: 30 }, { kda: 130, y: 52 }, { kda: 70, y: 78 }, { kda: 55, y: 100 }, { kda: 35, y: 135 }, { kda: 25, y: 165 }] });
        const gapdh = G.demoBlot({ w: 720, h: 160, amps: [0.8, 0.82, 0.78, 0.8], bandY: 80, bandH: 7, seed: 11,
          ladder: [{ kda: 70, y: 40 }, { kda: 55, y: 55 }, { kda: 40, y: 70 }, { kda: 35, y: 82 }, { kda: 25, y: 118 }] });
        const mk = (ms) => ms.map((m) => m.kda + "@" + m.y).join(", ");
        addStrip(grayCanvas(target), "Target (55 kDa)", { crop: target.crop, markers: mk(target.markers), demo: true });
        addStrip(grayCanvas(gapdh), "GAPDH (37 kDa)", { crop: gapdh.crop, markers: mk(gapdh.markers), demo: true, contrast: 1 });
        labelsIn.value = "Ctrl, KD-1, KD-2, +Drug";
        renderCards(); refresh();
      }

      // ---------- per-strip card ----------
      function renderCards() {
        stripBox.textContent = "";
        strips.forEach((s, i) => stripBox.appendChild(stripCard(s, i)));
      }

      function stripCard(s, index) {
        const num = (label, key) => {
          const input = h("input", { type: "number", step: "1", min: "0", "aria-label": label });
          input.value = String(s.crop[key]);
          input.addEventListener("input", () => {
            s.crop = G.clampCrop(Object.assign({}, s.crop, { [key]: Number(input.value) }), s.W, s.H);
            s.baked = null; syncCrop(); refresh();
          });
          s.inputs = s.inputs || {};
          s.inputs[key] = input;
          return F.field(label, input);
        };
        const syncCrop = () => {
          for (const k of ["x", "y", "w", "h"]) if (s.inputs[k] && document.activeElement !== s.inputs[k]) s.inputs[k].value = String(s.crop[k]);
          if (s.rect) {
            s.rect.setAttribute("x", s.crop.x); s.rect.setAttribute("y", s.crop.y);
            s.rect.setAttribute("width", s.crop.w); s.rect.setAttribute("height", s.crop.h);
            s.grip.setAttribute("cx", s.crop.x + s.crop.w); s.grip.setAttribute("cy", s.crop.y + s.crop.h);
          }
        };

        // Crop editor: the whole source image with a draggable box and a corner handle.
        const unit = Math.max(s.W, s.H) / 220;
        const img = sv("image", { x: 0, y: 0, width: s.W, height: s.H });
        setHref(img, s.url);
        s.rect = sv("rect", { fill: "rgba(224,90,43,.12)", stroke: "#d12f2f", "stroke-width": 1.5 * unit,
          "stroke-dasharray": 4 * unit + " " + 3 * unit, style: "cursor:move" });
        s.grip = sv("circle", { r: 5 * unit, fill: "#d12f2f", style: "cursor:nwse-resize" });
        const editor = sv("svg", { viewBox: "0 0 " + s.W + " " + s.H, class: "blot-editor", role: "img",
          "aria-label": "Crop box for " + s.name, style: "touch-action:none" }, img, s.rect, s.grip);
        let drag = null;
        const at = (e) => {
          const p = editor.createSVGPoint();
          p.x = e.clientX; p.y = e.clientY;
          const q = p.matrixTransform(editor.getScreenCTM().inverse());
          return { x: q.x, y: q.y };
        };
        const start = (mode) => (e) => {
          e.preventDefault(); e.stopPropagation();
          const p = at(e);
          drag = { mode, px: p.x, py: p.y, c: Object.assign({}, s.crop) };
          editor.setPointerCapture(e.pointerId);
        };
        s.rect.addEventListener("pointerdown", start("move"));
        s.grip.addEventListener("pointerdown", start("size"));
        editor.addEventListener("pointermove", (e) => {
          if (!drag) return;
          const p = at(e), dx = p.x - drag.px, dy = p.y - drag.py;
          s.crop = G.clampCrop(drag.mode === "move"
            ? { x: drag.c.x + dx, y: drag.c.y + dy, w: drag.c.w, h: drag.c.h }
            : { x: drag.c.x, y: drag.c.y, w: drag.c.w + dx, h: drag.c.h + dy }, s.W, s.H);
          s.baked = null; syncCrop(); refresh();
        });
        const end = () => { drag = null; };
        editor.addEventListener("pointerup", end); editor.addEventListener("pointercancel", end);

        const nameIn = F.textInput(s.name, "Protein name", (e) => { s.name = e.target.value; refresh(); });
        const markersIn = F.textInput(s.markers, "250@30, 130@52, 70@78", (e) => { s.markers = e.target.value; refresh(); });
        const spliceAt = F.textInput(s.spliceAt, "2", (e) => { s.spliceAt = e.target.value; refresh(); });
        const spliceChk = F.checkbox("Non-adjacent lanes joined: draw splice divider", s.splice,
          (e) => { s.splice = e.target.checked; refresh(); });
        const bright = F.slider("Brightness", { min: -100, max: 100, step: 1, value: s.bright,
          format: (v) => (v > 0 ? "+" : "") + v, onChange: (v) => { s.bright = v; s.baked = null; refresh(); } });
        const contrast = F.slider("Contrast", { min: 0.2, max: 3, step: 0.05, value: s.contrast,
          format: (v) => "×" + v.toFixed(2), onChange: (v) => { s.contrast = v; s.baked = null; refresh(); } });

        const btn = (label, fn) => { const b = h("button", { type: "button", class: "btn" }, label); b.addEventListener("click", fn); return b; };
        const move = (d) => () => {
          const j = index + d;
          if (j < 0 || j >= strips.length) return;
          [strips[index], strips[j]] = [strips[j], strips[index]];
          renderCards(); refresh();
        };
        const del = () => { strips.splice(index, 1); renderCards(); refresh(); };

        const card = h("details", { class: "card blot-strip", open: true },
          h("summary", null, "Strip " + (index + 1) + ": " + (s.name || "unnamed") + " (" + s.W + " × " + s.H + " px)"),
          h("div", { class: "fig-opts" },
            F.field("Strip name", nameIn),
            F.field("Ladder markers (kDa@y px)", markersIn)),
          h("p", { class: "fig-hint" }, "Drag the red box to move the crop, or its corner dot to resize. y is in source pixels."),
          h("div", { class: "blot-editor-wrap" }, editor),
          h("div", { class: "fig-opts blot-crop-grid" }, num("Crop x", "x"), num("Crop y", "y"), num("Crop width", "w"), num("Crop height", "h")),
          bright.el, contrast.el,
          h("p", { class: "fig-hint" }, "One linear brightness and contrast for the whole image. There is no local or gamma adjustment."),
          spliceChk, F.field("Splice after lane(s)", spliceAt),
          h("div", { class: "fig-actions" }, btn("Move up", move(-1)), btn("Move down", move(1)), btn("Remove", del)));
        syncCrop();
        return card;
      }

      // ---------- drawing ----------
      function emptySVG() {
        return sv("svg", { xmlns: NS, width: 260, height: 60, viewBox: "0 0 260 60" },
          sv("rect", { width: 260, height: 60, fill: "#fff" }),
          sv("text", { x: 130, y: 34, "text-anchor": "middle", "font-family": "Arial, sans-serif", "font-size": 12, fill: "#6e6e73" },
            "Load demo blots or add images"));
      }

      /** The crop with the strip's linear adjustment baked in, as a PNG data URL (cached until it changes). */
      function bake(s, targetW) {
        const key = [s.crop.x, s.crop.y, s.crop.w, s.crop.h, s.bright, s.contrast, targetW].join("|");
        if (s.baked && s.baked.key === key) return s.baked.url;
        const w = Math.max(1, Math.min(s.crop.w, targetW)), hh = Math.max(1, Math.round(w * s.crop.h / s.crop.w));
        const cv = h("canvas");
        cv.width = w; cv.height = hh;
        const ctx = cv.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(s.src, s.crop.x, s.crop.y, s.crop.w, s.crop.h, 0, 0, w, hh);
        const im = ctx.getImageData(0, 0, w, hh), lut = G.linearLut(s.bright, s.contrast), d = im.data;
        for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
        ctx.putImageData(im, 0, 0);
        s.baked = { key, url: cv.toDataURL("image/png") };
        return s.baked.url;
      }

      const lanes = () => G.parseLabels(labelsIn.value);

      function drawPanel() {
        stage.textContent = "";
        if (!strips.length) { svg = null; stage.appendChild(emptySVG()); return; }
        const labels = lanes(), n = Math.max(1, labels.length), laneW = Number(laneSize.value) || 40;
        const nameW = Math.max(...strips.map((s) => (s.name || "").length)) * 6.4;
        const longest = Math.max(0, ...labels.map((l) => l.length)) * 6.2;
        const rotate = longest > laneW - 4;
        const lay = G.panelLayout(strips.map((s) => ({ cw: s.crop.w, ch: s.crop.h })),
          { laneCount: n, laneW, left: Math.round(Math.min(220, Math.max(70, 52 + nameW))), top: rotate ? 24 + longest * 0.72 : 30 });
        const font = { "font-family": "Arial, Helvetica, sans-serif", fill: "#111" };
        const kids = [sv("rect", { width: lay.width, height: lay.height, fill: "#fff" })];

        // Lane labels, centred over each lane; slanted when they would touch their neighbours.
        G.laneCentres(n, lay.stripW, lay.left).forEach((cx, i) => {
          if (!labels[i]) return;
          const y = lay.top - 8;
          kids.push(rotate
            ? sv("text", Object.assign({ x: cx, y, "font-size": 11, "text-anchor": "start", transform: "rotate(-45 " + cx + " " + y + ")" }, font), labels[i])
            : sv("text", Object.assign({ x: cx, y, "font-size": 11, "text-anchor": "middle" }, font), labels[i]));
        });

        strips.forEach((s, i) => {
          const it = lay.items[i];
          const im = sv("image", { x: it.x, y: it.y, width: it.w, height: it.h, preserveAspectRatio: "none" });
          setHref(im, bake(s, Math.round(it.w * 3)));
          kids.push(im, sv("rect", { x: it.x, y: it.y, width: it.w, height: it.h, fill: "none", stroke: "#111", "stroke-width": 0.8 }));
          kids.push(sv("text", Object.assign({ x: it.x - 38, y: it.y + it.h / 2 + 4, "font-size": 11, "text-anchor": "end" }, font), s.name || ""));
          const ms = G.markersInCrop(G.parseMarkers(s.markers), s.crop);
          if (ms.length) kids.push(sv("text", Object.assign({ x: it.x - 7, y: it.y - 3, "font-size": 8.5, "text-anchor": "end", fill: "#555" }, font, { fill: "#555" }), "kDa"));
          for (const m of ms) {
            const y = it.y + m.fy * it.h;
            kids.push(sv("line", { x1: it.x - 5, x2: it.x, y1: y, y2: y, stroke: "#111", "stroke-width": 0.8 }),
              sv("text", Object.assign({ x: it.x - 7, y: y + 3.2, "font-size": 9.5, "text-anchor": "end" }, font), String(m.kda)));
          }
          if (s.splice) {
            for (const k of G.parseSplices(s.spliceAt, n)) {
              const x = G.spliceX(k, n, it.w, it.x);
              kids.push(spliceStyle.value === "white"
                ? sv("rect", { x: x - 1.5, y: it.y - 0.5, width: 3, height: it.h + 1, fill: "#fff" })
                : sv("line", { x1: x, x2: x, y1: it.y, y2: it.y + it.h, stroke: "#111", "stroke-width": 1.2, "stroke-dasharray": "3 2" }));
            }
          }
        });
        svg = sv("svg", { xmlns: NS, "xmlns:xlink": XLINK, width: lay.width, height: lay.height, viewBox: "0 0 " + lay.width + " " + lay.height,
          role: "img", "aria-label": "Composed blot panel" }, ...kids);
        stage.appendChild(svg);
      }

      // ---------- supplementary sheet ----------
      function sourceCanvas() {
        const labels = lanes(), n = Math.max(1, labels.length);
        const lay = G.sourceLayout(strips.map((s) => ({ W: s.W, H: s.H })));
        const cv = h("canvas");
        cv.width = lay.width; cv.height = lay.height;
        const ctx = cv.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
        const red = "#d12f2f";
        strips.forEach((s, i) => {
          const it = lay.items[i], k = it.scale, c = s.crop;
          ctx.fillStyle = "#111"; ctx.font = "bold 13px Arial, sans-serif"; ctx.textAlign = "left";
          ctx.fillText("Un-cropped source " + (i + 1) + ": " + (s.name || "unnamed") + (s.file ? " (" + s.file + ")" : ""), 8, it.headY + 14);
          ctx.font = "11px Arial, sans-serif"; ctx.fillStyle = "#555";
          ctx.fillText(s.W + " × " + s.H + " px" + (k < 1 ? ", shown at " + Math.round(k * 100) + "%" : "")
            + "; crop x=" + c.x + ", y=" + c.y + ", w=" + c.w + ", h=" + c.h + " (red dashed box); no adjustment applied here", 8, it.headY + 25);
          ctx.drawImage(s.src, 0, 0, s.W, s.H, it.x, it.y, it.w, it.h);
          ctx.strokeStyle = "#111"; ctx.lineWidth = 1; ctx.strokeRect(it.x - 0.5, it.y - 0.5, it.w + 1, it.h + 1);
          for (const m of G.parseMarkers(s.markers)) {
            const y = it.y + m.y * k;
            if (y < it.y || y > it.y + it.h) continue;
            ctx.strokeStyle = "#111"; ctx.beginPath(); ctx.moveTo(it.x - 5, y); ctx.lineTo(it.x, y); ctx.stroke();
            ctx.fillStyle = "#111"; ctx.font = "10px Arial, sans-serif"; ctx.textAlign = "right";
            ctx.fillText(String(m.kda), it.x - 7, y + 3.5);
          }
          ctx.save();
          ctx.strokeStyle = red; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
          ctx.strokeRect(it.x + c.x * k, it.y + c.y * k, c.w * k, c.h * k);
          ctx.restore();
          ctx.fillStyle = red; ctx.font = "11px Arial, sans-serif"; ctx.textAlign = "center";
          G.laneCentres(n, c.w * k, it.x + c.x * k).forEach((cx, j) => {
            if (!labels[j]) return;
            const top = it.y + c.y * k;
            ctx.beginPath(); ctx.strokeStyle = red; ctx.lineWidth = 1; ctx.moveTo(cx, top); ctx.lineTo(cx, top - 4); ctx.stroke();
            ctx.fillText(labels[j], cx, Math.max(it.y + 10, top - 7));
          });
          if (s.splice) for (const j of G.parseSplices(s.spliceAt, n)) {
            const x = G.spliceX(j, n, c.w * k, it.x + c.x * k);
            ctx.save(); ctx.strokeStyle = red; ctx.setLineDash([2, 3]); ctx.beginPath();
            ctx.moveTo(x, it.y + c.y * k); ctx.lineTo(x, it.y + (c.y + c.h) * k); ctx.stroke(); ctx.restore();
          }
        });
        return cv;
      }

      // ---------- compliance pair ----------
      const safe = (t) => String(t || "").replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "");
      /** The whole source image scaled down to at most `targetW` pixels wide, as a PNG data URL. */
      function rawURL(s, targetW) {
        const w = Math.max(1, Math.min(s.W, Math.round(targetW))), hh = Math.max(1, Math.round(w * s.H / s.W));
        const cv = h("canvas");
        cv.width = w; cv.height = hh;
        const ctx = cv.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(s.src, 0, 0, s.W, s.H, 0, 0, w, hh);
        return cv.toDataURL("image/png");
      }
      /** An SVG text drawn onto a white canvas at `dpi` (the SVG's own size is in CSS pixels) and written as a PNG tagged with that dpi. */
      async function rasterize(svgText, wPx, hPx, dpi) {
        const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml;charset=utf-8" }));
        try {
          const img = new Image();
          await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("The figure could not be rendered")); img.src = url; });
          const cv = h("canvas"), k = dpi / 96;
          cv.width = Math.round(wPx * k); cv.height = Math.round(hPx * k);
          const ctx = cv.getContext("2d");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          const blob = await new Promise((res) => cv.toBlob(res, "image/png"));
          const bytes = G.pngWithDpi(new Uint8Array(await blob.arrayBuffer()), dpi);
          return new Blob([bytes], { type: "image/png" });
        } finally { URL.revokeObjectURL(url); }
      }
      async function exportPair() {
        if (!strips.length) { XK.toast("Load or add blot images first"); return; }
        const preset = F.JOURNAL[presetSel.value] || F.JOURNAL.nature_single, labels = lanes(), n = Math.max(1, labels.length);
        const base = safe(strips[0].name) || "blot";
        const splices = (s) => (s.splice ? G.parseSplices(s.spliceAt, n) : []);
        const measure = (t, pt, wgt) => XK.plot.measureTextMm(t, pt, wgt, preset.font);
        const dpi = 600;
        pairBtn.disabled = true;
        try {
          // 1. The clean panel: SVG in millimetres, and the same drawing at 600 dpi.
          const pxWidth = Math.round(preset.width_mm / 25.4 * dpi);
          const mk = (px) => G.panelSVG({ preset, widthMm: preset.width_mm, lanes: labels, letter: letterIn.value.trim().slice(0, 2), spliceStyle: spliceStyle.value, measure, px,
            strips: strips.map((s) => ({ name: s.name || "", cw: s.crop.w, ch: s.crop.h, markers: G.markersInCrop(G.parseMarkers(s.markers), s.crop), splices: splices(s),
              href: bake(s, Math.round(pxWidth)) })) });
          const panel = mk(false), panelPx = mk(true);
          XK.data.download(base + "_Panel.svg", '<?xml version="1.0" encoding="UTF-8"?>\n' + panel.svg, "image/svg+xml;charset=utf-8");
          const png = await rasterize(panelPx.svg, panelPx.widthMm * 96 / 25.4, panelPx.heightMm * 96 / 25.4, dpi);
          XK.data.download(base + "_Panel_600dpi.png", png);
          // 2. The raw membrane with the crop marked, at 600 dpi on a sheet at least 120 mm wide.
          const sheetMm = Math.max(120, preset.width_mm);
          const imgPx = Math.round((sheetMm / 25.4 * dpi) * 0.85);
          const sheetPx = G.complianceSheetSVG({ sheetWidthMm: sheetMm, lanes: labels, font: preset.font, px: true,
            strips: strips.map((s) => ({ name: s.name || "", file: s.file, W: s.W, H: s.H, crop: s.crop, markers: G.parseMarkers(s.markers), splices: splices(s), href: rawURL(s, imgPx) })) });
          const raw = await rasterize(sheetPx.svg, sheetPx.widthPt * 96 / 72, sheetPx.heightPt * 96 / 72, dpi);
          XK.data.download(base + "_Raw_Uncropped_Compliance.png", raw);
          XK.toast("Exported the panel (SVG and 600 dpi PNG) and the raw un-cropped sheet");
        } catch (e) { XK.toast(e.message || "The compliance pair could not be exported"); }
        finally { pairBtn.disabled = false; }
      }

      function exportSource() {
        if (!strips.length) return;
        sourceCanvas().toBlob((b) => { if (b) XK.data.download("blot-source-uncropped.png", b); });
      }

      // ---------- results ----------
      function run() {
        compute(result, () => {
          if (!strips.length) return { empty: "Load the demo blots, or add your own images, to compose a panel." };
          const labels = lanes(), n = Math.max(1, labels.length);
          const alerts = [];
          if (!labels.length) alerts.push("No lane labels yet: add them, left to right, separated by commas.");
          const spliced = strips.filter((s) => s.splice);
          for (const s of spliced) {
            if (!G.parseSplices(s.spliceAt, n).length) alerts.push({ level: "err",
              text: (s.name || "A strip") + " is marked as spliced but has no valid position: give a lane number between 1 and "
                + Math.max(1, n - 1) + " after which the divider goes." });
          }
          if (spliced.length) alerts.push("Lanes from different parts of a gel were joined. Journals such as Nature, Cell, JBC and PLOS ONE require a "
            + "visible divider where non-adjacent lanes are spliced (drawn here), a statement of it in the legend, and the full un-cropped blot in the "
            + "supplement: use the un-cropped source button.");
          const heavy = strips.filter((s) => s.contrast > 2 || s.contrast < 0.5 || Math.abs(s.bright) > 60);
          if (heavy.length) alerts.push("Strong brightness or contrast on " + heavy.map((s) => s.name || "a strip").join(", ")
            + ". Adjustments must be linear, applied to the whole image and must not hide or remove background or bands; keep them mild.");
          const laneW = Number(laneSize.value) || 40;
          const up = strips.filter((s) => G.isUpsampled(s.crop.w, n * laneW, 3));
          if (up.length) alerts.push(up.map((s) => s.name || "A strip").join(", ")
            + " has fewer source pixels than the 300 dpi export needs, so it is enlarged. Crop a little wider or use a higher-resolution scan.");

          const head = ["Strip", "Source (px)", "Crop x, y, w, h", "Brightness", "Contrast"];
          const body = strips.map((s) => [s.name || "unnamed", s.W + " × " + s.H,
            [s.crop.x, s.crop.y, s.crop.w, s.crop.h].join(", "), (s.bright > 0 ? "+" : "") + s.bright, "×" + s.contrast.toFixed(2)]);
          const formula = "Blot panel (" + labels.join(", ") + "): "
            + strips.map((s) => G.describeStrip(s.name || "unnamed", s.W, s.H, s.crop, s.bright, s.contrast)).join(" | ")
            + (spliced.length ? " | splice dividers: " + spliced.map((s) => (s.name || "strip") + " after lane " + G.parseSplices(s.spliceAt, n).join(", ")).join("; ") : "");
          const methods = () => XK.methodsCite.build(() => {
            const adj = strips.map((s) => ({ name: s.name || "unnamed", b: s.bright, c: s.contrast })).filter((a) => a.b !== 0 || a.c !== 1);
            const sp = spliced.map((s) => ({ name: s.name || "strip", at: G.parseSplices(s.spliceAt, n) })).filter((s) => s.at.length);
            return ["Blot images were cropped and arranged into a panel of " + strips.length + " strip" + (strips.length === 1 ? "" : "s") + " by " + n + " lane" + (n === 1 ? "" : "s")
              + " (" + labels.join(", ") + "). Crop regions, in source pixels, were " + strips.map((s) => (s.name || "unnamed") + " (x = " + s.crop.x + ", y = " + s.crop.y + ", width = " + s.crop.w + ", height = " + s.crop.h + ")").join("; ") + ". "
              + (adj.length ? "Brightness and contrast were adjusted linearly and uniformly over each whole image (" + adj.map((a) => a.name + ": brightness " + (a.b > 0 ? "+" : "") + a.b + ", contrast \u00d7" + a.c.toFixed(2)).join("; ")
                + "); no local or non-linear (gamma) adjustment was made. " : "No brightness or contrast adjustment was applied. ")
              + (sp.length ? "Lanes from non-adjacent positions were joined and the splice is marked by a " + (spliceStyle.value === "white" ? "white gap" : "dashed line") + " ("
                + sp.map((s) => s.name + ", after lane " + s.at.join(" and ")).join("; ") + ")." : "No lanes were spliced.")];
          });
          return {
            methods, alerts, formula,
            primary: { label: "Panel", value: strips.length + " strip" + (strips.length === 1 ? "" : "s") + " × " + n + " lane" + (n === 1 ? "" : "s") },
            table: { head, rows: body },
            note: "Crops and linear adjustment are recorded above for the legend. Export the panel for the main figure and the un-cropped sheet for the supplement.",
          };
        });
      }

      function refresh() {
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; drawPanel(); run(); });
      }

      drawPanel(); run();
    },
  });
})(window.XK);
