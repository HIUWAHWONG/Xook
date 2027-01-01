/* Flow cytometry panel & compensation: pick 2-8 fluorophores for your antigens, see an estimated
   spillover heat map, get bench alerts and a compensation controls checklist. The maths (including
   user-typed spillover overrides) lives in js/lib/flowpanel.js; this file is only the screen. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const F = XK.figui, P = XK.plot, FP = XK.flowPanel;

  /** White to amber to red as the estimated spillover rises; 20% and above is full red. */
  function heatColor(s) {
    const t = Math.max(0, Math.min(1, s / 20));
    const mix = (a, b, k) => Math.round(a + (b - a) * k);
    const lo = [247, 247, 250], mid = [250, 196, 90], hi = [214, 62, 62];
    const [from, to, k] = t < 0.5 ? [lo, mid, t / 0.5] : [mid, hi, (t - 0.5) / 0.5];
    return "rgb(" + [0, 1, 2].map((i) => mix(from[i], to[i], k)).join(",") + ")";
  }

  const SVGNS = "http://www.w3.org/2000/svg";
  const svgEl = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k])); return e; };

  /** Geometry shared by the drawing and the interactive overlay. */
  function layout(cs) {
    const n = cs.length, narrow = typeof window !== "undefined" && window.innerWidth <= 600;
    const cell = narrow ? (n <= 5 ? 58 : n <= 7 ? 50 : 46) : (n <= 5 ? 74 : n <= 7 ? 62 : 54);
    const left = narrow ? 104 : 130, top = 118;
    // The rotated column headers run up and to the right: leave room after the last column for the longest name.
    const longest = cs.reduce((m, c) => Math.max(m, c.dye ? c.dye.name.length : 0), 0);
    const right = Math.max(24, Math.ceil(longest * 6.4 * 0.72 - cell / 2) + 12);
    return { n, cell, left, top, W: left + cell * n + right, H: top + cell * n + 58 };
  }

  const def = {
    id: "flow-panel",
    host: "fcs-viewer|panel",
    title: "Panel & Spillover",
    symbol: "Fp",
    category: "Flow & Single-Cell",
    needs: ["plot", "figui", "flowpanel"],
    remember: false,
    summary: "Pick fluorophores for 2-8 antigens, see estimated spillover as a heat map, get bench alerts and a compensation controls checklist.",
    keywords: "flow cytometry facs panel design fluorophore spillover spreading compensation matrix fmo single stain beads tandem dye bv421 fitc pe apc pecy7 percp brightness antigen density multicolor",
    render(root) {
      const store = XK.store("flow-panel", { channels: FP.EXAMPLE.map((c) => Object.assign({}, c)), yg: false });
      const st = store.data;
      if (!Array.isArray(st.channels) || st.channels.length < FP.MIN_CHANNELS) st.channels = FP.EXAMPLE.map((c) => Object.assign({}, c));
      st.overrides = FP.sanitiseOverrides(st.overrides);   // user-typed spillover values, keyed by dye pair
      let exportSvg = null;

      const rowsHost = h("div", { class: "fp-rows" });
      const stage = h("div", { class: "fig-stage" });
      const notes = h("div", { class: "fp-notes" });
      const check = h("div", { class: "card fp-check" });
      const dyeInfo = h("details", { class: "card" });

      const opts = () => ({ yg: !!st.yg, overrides: st.overrides });
      const dyeOptions = FP.DYES.map((d) => ({ value: d.id, label: d.name }));

      function buildRows() {
        rowsHost.textContent = "";
        rowsHost.appendChild(h("div", { class: "fp-row fp-row-head", "aria-hidden": "true" },
          h("span"), h("span", null, "Fluorophore"), h("span", null, "Antigen"), h("span", null, "Abundance"), h("span")));
        st.channels.forEach((ch, i) => {
          const n = i + 1;
          const dye = F.select(ch.dye, dyeOptions, (e) => { ch.dye = e.target.value; store.touch(); update(); });
          const antigen = F.textInput(ch.antigen, "e.g. CD4", (e) => { ch.antigen = e.target.value; store.touch(); update(); });
          const abun = F.select(ch.abundance, FP.ABUNDANCE, (e) => { ch.abundance = e.target.value; store.touch(); update(); });
          dye.setAttribute("aria-label", "Channel " + n + " fluorophore");
          antigen.setAttribute("aria-label", "Channel " + n + " antigen");
          abun.setAttribute("aria-label", "Channel " + n + " abundance");
          const rm = h("button", { type: "button", class: "btn fp-x", "aria-label": "Remove channel " + n, title: "Remove channel " + n }, "\u00d7");
          rm.disabled = st.channels.length <= FP.MIN_CHANNELS;
          rm.addEventListener("click", () => { st.channels.splice(i, 1); store.touch(); buildRows(); update(); });
          rowsHost.appendChild(h("div", { class: "fp-row" }, h("span", { class: "fp-n" }, String(n)), dye, antigen, abun, rm));
        });
        add.disabled = st.channels.length >= FP.MAX_CHANNELS;
      }

      const add = h("button", { type: "button", class: "btn btn-primary" }, "Add channel");
      add.addEventListener("click", () => {
        if (st.channels.length >= FP.MAX_CHANNELS) return;
        const used = new Set(st.channels.map((c) => c.dye));
        const next = FP.DYES.find((d) => !used.has(d.id)) || FP.DYES[0];
        st.channels.push({ dye: next.id, antigen: "", abundance: "Medium" });
        store.touch(); buildRows(); update();
      });
      const reset = h("button", { type: "button", class: "btn" }, "Load example panel");
      reset.addEventListener("click", () => { st.channels = FP.EXAMPLE.map((c) => Object.assign({}, c)); st.overrides = {}; store.touch(); buildRows(); update(); });
      // The same panel (with any typed spillover values) can be opened in the FCS workbench; hidden when this tool is already mounted there.
      const openSuite = h("button", { type: "button", class: "btn btn-arrow" }, "Open in Full Workbench");
      openSuite.addEventListener("click", () => XK.sendTo("fcs-viewer", { kind: "fcs-suite", mode: "panel",
        panel: { channels: st.channels.map((c) => ({ dye: c.dye, antigen: c.antigen, abundance: c.abundance })), overrides: st.overrides, yg: !!st.yg } }));
      const inSuite = !!(root.closest && root.closest(".fcs-suite-tool"));
      const ygBox = F.checkbox("Instrument has a 561 nm yellow-green laser", st.yg, (e) => { st.yg = e.target.checked; store.touch(); update(); });

      // The typed spillover values ride in the Share link through this one hidden field (js/lib/share.js packs
      // form fields by label); the matrix itself is drawn, so without it a link would drop them. Only the dye
      // pairs of the current panel are written.
      const shareField = h("input", { type: "text", class: "fp-share", hidden: "", tabindex: "-1", "aria-label": "Spillover edits" });
      shareField.addEventListener("input", () => { st.overrides = FP.parseOverrides(shareField.value); store.touch(); update(); });
      const resetEdits = h("button", { type: "button", class: "btn fp-reset", hidden: "" }, "Reset edits");
      resetEdits.addEventListener("click", () => { st.overrides = {}; store.touch(); update(); });
      const matrixHead = h("div", { class: "fp-matrix-head" },
        h("span", { class: "fig-hint" }, "Click a cell to type your own spillover value (%)."), resetEdits);
      const matrixHost = h("div", { class: "fp-matrix" });

      /** The figure itself, without any interactive layer: this is what is exported. */
      function drawMatrix(M, cs, custom) {
        const { n, cell, left, top, W, H } = layout(cs);
        const nCustom = custom.reduce((k, r) => k + r.filter(Boolean).length, 0);
        const { svg: el, ctx } = P.svgContext(W, H, { font: P.FONTS.sans });
        ctx.fillStyle = "#1a1a1a"; ctx.font = "bold 14px sans"; ctx.textAlign = "left";
        ctx.fillText("Estimated spillover (% of own-channel signal)", 12, 22);
        ctx.font = "11px sans"; ctx.fillStyle = "#555";
        ctx.fillText("Row = dye that spills; column = detector it spills into. Model estimate, not a measurement.", 12, 40);
        if (nCustom) ctx.fillText(nCustom + " cell" + (nCustom === 1 ? "" : "s") + " typed by the user or imported from a file (blue dot).", 12, 56);
        cs.forEach((c, j) => {
          const x = left + j * cell + cell / 2;
          ctx.save(); ctx.translate(x, top - 8); ctx.rotate(-Math.PI / 4);
          ctx.fillStyle = "#1a1a1a"; ctx.font = "12px sans"; ctx.textAlign = "left";
          ctx.fillText(c.dye.name, 0, 0); ctx.restore();
        });
        cs.forEach((a, i) => {
          ctx.fillStyle = "#1a1a1a"; ctx.font = "12px sans"; ctx.textAlign = "right";
          ctx.fillText(a.dye.name, left - 8, top + i * cell + cell / 2 + 4);
          cs.forEach((b, j) => {
            const x = left + j * cell, y = top + i * cell;
            if (i === j) { ctx.fillStyle = "#e4e6ea"; ctx.fillRect(x, y, cell - 2, cell - 2); return; }
            const s = M[i][j];
            ctx.fillStyle = heatColor(s); ctx.fillRect(x, y, cell - 2, cell - 2);
            if (s >= FP.SPILL_HIGH) { ctx.strokeStyle = "#8a1c1c"; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, cell - 4, cell - 4); }
            ctx.fillStyle = s >= 14 ? "#ffffff" : "#1a1a1a"; ctx.font = "12px sans"; ctx.textAlign = "center";
            ctx.fillText(FP.pct(s), x + (cell - 2) / 2, y + cell / 2 + 3);
            if (custom[i][j]) {   // a user-set value: a small dot in the top-right corner, also in exports
              ctx.fillStyle = s >= 14 ? "#ffffff" : "#1f4fb4";
              ctx.beginPath(); ctx.arc(x + cell - 10, y + 9, 3.2, 0, Math.PI * 2); ctx.fill();
            }
          });
        });
        // Legend strip
        const ly = top + n * cell + 12;
        ctx.textAlign = "left"; ctx.font = "11px sans"; ctx.fillStyle = "#555";
        ctx.fillText("0%", left, ly + 24);
        for (let k = 0; k < 10; k++) { ctx.fillStyle = heatColor((k + 0.5) * 2); ctx.fillRect(left + 24 + k * 16, ly + 8, 16, 14); }
        ctx.fillStyle = "#555"; ctx.fillText("20%+  (outlined: " + FP.SPILL_HIGH + "% or more)", left + 24 + 10 * 16 + 6, ly + 24);
        if (nCustom) {
          ctx.fillStyle = "#1f4fb4"; ctx.beginPath(); ctx.arc(left + 3, ly + 38, 3.2, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#555"; ctx.fillText("value typed or imported from a file (replaces the model estimate)", left + 12, ly + 42);
        }
        return el;
      }

      /** Commit, or cancel, the typed value for the dye pair (i, j). Empty or equal to the model estimate removes the override. */
      function commitCell(cs, model, i, j, text) {
        const key = FP.overrideKey(cs[i].dye.id, cs[j].dye.id), v = FP.parsePercent(text);
        if (String(text).trim() === "") delete st.overrides[key];
        else if (v == null) return false;
        else if (Math.abs(v - model[i][j]) < 0.005) delete st.overrides[key];
        else st.overrides[key] = v;
        store.touch(); update();
        return true;
      }

      /** On-screen copy of the figure: the same drawing plus invisible hit cells, a crosshair and the inline editor. */
      function interactiveView(figure, M, model, custom, cs) {
        const { n, cell, left, top, W } = layout(cs);
        const view = figure.cloneNode(true);
        view.setAttribute("class", "fp-svg");
        const cross = svgEl("g", { class: "fp-cross", "pointer-events": "none" });
        const rowBand = svgEl("rect", { class: "fp-band", x: 4, width: left + n * cell - 4, height: cell - 2 });
        const colBand = svgEl("rect", { class: "fp-band", y: top, width: cell - 2, height: n * cell });
        cross.append(rowBand, colBand);
        view.appendChild(cross);
        const hideCross = () => { cross.style.display = "none"; };
        hideCross();
        let editing = false;
        function edit(i, j) {
          if (editing) return;
          editing = true;
          const scale = view.getBoundingClientRect().width / W || 1;
          const input = h("input", { type: "text", class: "fp-cell-input", inputmode: "decimal", autocomplete: "off",
            "aria-label": "Spillover " + cs[i].dye.name + " into " + cs[j].dye.name + " (percent)", "data-no-remember": "" });
          input.value = String(+M[i][j].toFixed(2));
          Object.assign(input.style, { left: (left + j * cell) * scale + "px", top: (top + i * cell) * scale + "px",
            width: (cell - 2) * scale + "px", height: (cell - 2) * scale + "px" });
          matrixHost.appendChild(input);
          input.focus(); input.select();
          let done = false;
          const finish = (commit, fromBlur) => {
            if (done) return;
            if (commit && !commitCell(cs, model, i, j, input.value)) {
              if (!fromBlur) { input.classList.add("fp-bad"); input.select(); return; }   // keep the editor open on Enter
            }
            done = true;
            editing = false;
            if (input.isConnected) input.remove();
          };
          input.addEventListener("input", () => input.classList.remove("fp-bad"));
          input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") { e.preventDefault(); finish(true, false); }
            else if (e.key === "Escape") { e.preventDefault(); finish(false, false); }
          });
          input.addEventListener("blur", () => finish(true, true));
        }
        cs.forEach((a, i) => cs.forEach((b, j) => {
          if (i === j) return;
          const tip = custom[i][j] ? "Custom value (Model estimate: " + FP.pct(model[i][j]) + ")"
            : "Click to edit (model estimate: " + FP.pct(model[i][j]) + ")";
          const hit = svgEl("rect", { class: "fp-hit" + (custom[i][j] ? " is-custom" : ""), x: left + j * cell, y: top + i * cell,
            width: cell - 2, height: cell - 2, fill: "transparent", tabindex: "0", role: "button",
            "aria-label": "Edit spillover " + a.dye.name + " into " + b.dye.name + ", now " + FP.pct(M[i][j]) + (custom[i][j] ? " (custom value)" : "") });
          const t = svgEl("title", {}); t.textContent = tip; hit.appendChild(t);
          hit.addEventListener("click", () => edit(i, j));
          hit.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); edit(i, j); } });
          const show = () => {
            rowBand.setAttribute("y", top + i * cell); colBand.setAttribute("x", left + j * cell);
            cross.style.display = "";
          };
          hit.addEventListener("mouseenter", show); hit.addEventListener("focus", show);
          hit.addEventListener("mouseleave", hideCross); hit.addEventListener("blur", hideCross);
          view.appendChild(hit);
        }));
        return view;
      }

      function buildChecklist(cl) {
        check.textContent = "";
        const copy = h("button", { type: "button", class: "btn btn-primary" }, "Copy checklist");
        copy.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(cl.text); } catch (_) {}
          copy.textContent = "Copied";
          setTimeout(() => { copy.textContent = "Copy checklist"; }, 1400);
        });
        const WARN_BG = "background:rgba(214,138,0,.18)";
        const essential = cl.rows.filter((r) => r.priority === "Essential").length;
        const dlg = h("dialog", { class: "fp-dialog", "aria-label": "Compensation controls checklist" });
        const close = h("button", { type: "button", class: "btn btn-secondary" }, "Close");
        dlg.append(
          h("div", { class: "fp-dialog-head" }, h("h2", null, "Compensation controls checklist"), close),
          h("div", { class: "fp-dialog-body" }, h("div", { class: "table-wrap" }, h("table", null,
            h("thead", null, h("tr", null, ["#", "Tube", "Type", "Use", "Priority", "Note"].map((t) => h("th", null, t)))),
            h("tbody", null, cl.rows.map((r, k) => h("tr", { style: r.priority === "Essential" ? WARN_BG : "" },
              h("td", null, String(k + 1)), h("td", null, r.name), h("td", null, r.type), h("td", null, r.method),
              h("td", null, r.priority), h("td", null, r.note))))))),
          h("div", { class: "fp-dialog-foot" }, copy));
        // Esc is handled by the dialog itself; a click on the backdrop (the dialog element) closes it too.
        close.addEventListener("click", () => dlg.close());
        dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
        const open = h("button", { type: "button", class: "btn btn-secondary fp-check-open", "aria-haspopup": "dialog" },
          "Compensation controls checklist", h("span", { class: "fp-check-badge" }, String(cl.rows.length)));
        open.addEventListener("click", () => { if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", ""); });
        check.append(open, h("span", { class: "fp-check-sum" }, essential + " essential, " + (cl.rows.length - essential) + " other"), dlg);
      }

      function buildDyeInfo() {
        dyeInfo.textContent = "";
        dyeInfo.append(h("summary", null, "Fluorophore database (approximate values)"),
          h("div", { class: "table-wrap" }, h("table", null,
            h("thead", null, h("tr", null, ["Dye", "Laser", "Excitation / emission peak (nm)", "Detector (nm)", "Brightness 1-5", "Tandem"].map((t) => h("th", null, t)))),
            h("tbody", null, FP.DYES.map((d) => {
              const det = FP.detectorFor(d, {});
              const ex = d.ex.reduce((m, c) => (c.w * 1 > m.w ? c : m), d.ex[0]).p;
              const em = d.em.reduce((m, c) => (c.w > m.w ? c : m), d.em[0]).p;
              const yg = d.det[561] ? " (561: " + d.det[561].c + "/" + d.det[561].w + ")" : "";
              return h("tr", null, h("td", null, d.name), h("td", null, String(d.laser)), h("td", null, ex + " / " + em),
                h("td", null, det.c + "/" + det.w + yg), h("td", null, String(d.brightness)), h("td", null, d.tandem ? "yes" : ""));
            })))),
          h("p", { class: "fig-hint" }, "Peaks and detector filters are typical catalogue values rounded; brightness is a qualitative 1-5 grade (5 brightest) and varies with vendor, clone and antigen density. Treat all of it as a starting point and check your own instrument configuration and the vendor spectrum viewer."));
      }

      function update() {
        const o = opts();
        const cs = st.channels.map(FP.normaliseChannel);
        stage.textContent = ""; notes.textContent = ""; exportSvg = null; matrixHost.textContent = "";
        const live = cs.every((c) => c.dye);
        const shown = FP.serialiseOverrides(live ? FP.pruneOverrides(st.overrides, st.channels) : st.overrides);
        if (shareField.value !== shown) shareField.value = shown;
        if (cs.length < FP.MIN_CHANNELS) { stage.appendChild(h("p", { class: "fig-error" }, "Add at least two channels.")); return; }
        const M = FP.spilloverMatrix(st.channels, o), model = FP.modelMatrix(st.channels, o), custom = FP.customCells(st.channels, o);
        const nCustom = FP.countCustom(st.channels, o);
        resetEdits.hidden = nCustom === 0;
        resetEdits.textContent = "Reset edits";
        exportSvg = drawMatrix(M, cs, custom);
        matrixHost.appendChild(interactiveView(exportSvg, M, model, custom, cs));
        stage.append(matrixHead, matrixHost);

        const sc = FP.scorePanel(st.channels, o);
        const alerts = FP.panelAlerts(st.channels, o).map((a) => ({ level: a.level, text: a.text }));
        const cl = FP.compensationChecklist(st.channels, o);
        const worst = sc.worst[0];
        notes.append(
          h("div", { class: "card" }, h("strong", null, "Panel score " + sc.score + " / 100 (" + sc.grade + ")"),
            h("p", { class: "fig-hint" }, "A rough ranking of how forgiving the panel is: spillover into low-abundance markers from bright dyes costs the most. "
              + (worst ? "Worst estimated pair: " + cs[worst.from].dye.name + " \u2192 " + cs[worst.to].dye.name + " " + FP.pct(worst.spill) + "."
                : "No pair above 1% spillover.")
              + (nCustom ? " " + nCustom + " cell" + (nCustom === 1 ? " is a value you typed" : "s are values you typed") + ", not a model estimate." : ""))),
          XK.benchAlerts(alerts) || h("p", { class: "fig-hint" }, "No bench alerts for this panel."));
        buildChecklist(cl);
        const fEl = XK.formulaBar(FP.summaryLine(st.channels, o));
        if (fEl) notes.appendChild(fEl);
        const mRow = XK.methodsCite.row();
        mRow.set(() => XK.methodsCite.build((cite) => [
          "A " + cs.length + "-colour panel (" + cs.map((c) => (c.dye && c.dye.name) || "?").join(", ") + ") was designed in silico: pairwise spillover between fluorophores was estimated from catalogue emission data and detector filter settings, "
            + "and the panel was scored for how forgiving it is to bright-dye spillover into low-abundance markers (score " + sc.score + "/100)" + (nCustom ? "; " + nCustom + " spillover value(s) were entered by hand" : "") + ".",
          "These values are model estimates, not measurements. Spillover and its spreading were then [measured with single-stained controls on the instrument] " + cite("nguyen2013") + ", and the instrument and filter set were [instrument, configuration].",
        ]));
        notes.appendChild(mRow.el);
      }

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            h("p", { class: "fig-hint" }, "Choose 2 to 8 channels. Abundance is how strongly the antigen is expressed: High, Medium, Low, or Tertiary (the lowest tier: rare or very dim)."),
            rowsHost, shareField,
            h("p", { class: "list-actions fp-list-actions" }, add, reset),
            inSuite ? null : h("p", { class: "list-actions list-actions-single" }, openSuite),
            ygBox),
        ],
        stage: [stage, F.exportBar(() => exportSvg || h("svg"), "flow-spillover-matrix"), notes, check, dyeInfo],
      });

      buildDyeInfo();
      buildRows();
      update();
    },
  };
  XK.registerTool(def);
  (XK.toolDefs = XK.toolDefs || {})[def.id] = def;
})(window.XK);
