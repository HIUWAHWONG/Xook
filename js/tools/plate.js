/* Microplate layout designer: drag to select wells, label them, export CSV / grid / PNG. */
(function (XK) {
  "use strict";
  const { h, selectField, layout } = XK.ui;
  const P = XK.plate, D = XK.data;

  XK.registerTool({
    id: "plate", title: "Plate layout", symbol: "Pl", category: "Solutions & Cell Culture",
    remember: false,
    summary: "Design a 96- or 384-well plate by dragging, then export CSV for your instrument.",
    keywords: "96 well 384 plate map layout qpcr elisa plate reader sample map design template",
    render(root) {
      const store = XK.store("plate", { format: 96, name: "Plate 1", layout: {} });
      const st = store.data;
      if (!st.layout) st.layout = {};
      let sel = new Set(), anchor = null, dragging = false;

      // ---- controls ----
      const fmt = selectField({ label: "Format", value: String(st.format), options: Object.keys(P.FORMATS).sort((a, b) => a - b).map((k) => ({ value: k, label: k + "-well" })),
        onChange: () => { st.format = parseInt(fmt.value(), 10); sel.clear(); store.touch(); draw(); } });
      const type = selectField({ label: "Content", value: "sample", options: Object.entries(P.TYPES).map(([k, v]) => ({ value: k, label: v.label })),
        onChange: () => { nameIn.placeholder = P.TYPES[type.value()].prefix; } });
      const lbl = (text, control, cls) => h("div", { class: "pa-field" + (cls ? " " + cls : "") }, h("span", { class: "pa-label" }, text), control);
      const nameIn = h("input", { type: "text", placeholder: "S", "aria-label": "Name" });
      const numbered = h("input", { type: "checkbox", id: "pl-num", checked: true });
      const startIn = h("input", { type: "text", value: "1", "aria-label": "Start number", class: "num-sm" });
      const repIn = h("input", { type: "text", value: "1", "aria-label": "Replicates", class: "num-sm" });
      const dirSel = h("select", { "aria-label": "Fill direction" }, h("option", { value: "row" }, "Across rows"), h("option", { value: "col" }, "Down columns"));

      const info = h("span", { class: "plate-info" });
      const grid = h("div", { class: "plate-grid-wrap" });
      const alertHost = h("div", { class: "plate-alerts" });

      // Design mistakes that only show up after the plate has been run.
      function plateAlerts() {
        const { rows, cols } = P.dims(st.format);
        const entries = Object.entries(st.layout);
        const warn = [];
        if (!entries.length) return warn;
        const types = new Set(entries.map(([, v]) => v.type));
        const hasSamples = types.has("sample") || types.has("standard");
        if (hasSamples && !types.has("blank") && !types.has("negative") && !types.has("ntc")) warn.push("No blank, negative or no-template control on the plate: without one there is no way to tell background from signal.");
        if (types.has("standard") && !types.has("sample")) warn.push("Standards but no samples: check that the unknown wells have been labelled.");
        const edge = entries.filter(([k, v]) => {
          const w = P.parseWell(k); return w && v.type === "sample" && (w.r === 0 || w.r === rows - 1 || w.c === 0 || w.c === cols - 1);
        }).length;
        if (edge > 0 && entries.length < rows * cols * 0.75) warn.push(edge + " sample well" + (edge === 1 ? " is" : "s are") + " on the plate edge, where evaporation and temperature gradients bias the readings. Fill the edge with buffer or controls if the layout allows.");
        const out = entries.filter(([k]) => { const w = P.parseWell(k); return !w || w.r >= rows || w.c >= cols; }).length;
        if (out) warn.push({ level: "warn", text: out + " labelled well" + (out === 1 ? " is" : "s are") + " outside this plate format and will be dropped from the export." });
        const names = {};
        entries.forEach(([k, v]) => { const n = v.name || ""; if (n) names[n] = (names[n] || 0) + 1; });
        const singles = Object.values(names).filter((n) => n === 1).length;
        if (types.has("sample") && singles === Object.keys(names).length && Object.keys(names).length > 3) warn.push("Every sample appears in a single well: with no replicates a pipetting slip cannot be told from a real difference.");
        return warn;
      }

      function apply() {
        if (!sel.size) { XK.toast("Select wells on the plate first"); return; }
        const wells = Array.from(sel).map((n) => P.parseWell(n)).filter(Boolean);
        const assigned = P.assign(wells, { type: type.value(), name: nameIn.value, numbered: numbered.checked,
          start: parseInt(startIn.value, 10) || 1, replicates: parseInt(repIn.value, 10) || 1, direction: dirSel.value });
        for (const w of assigned) st.layout[P.wellName(w.r, w.c)] = { type: w.type, name: w.name };
        if (numbered.checked) {
          const used = Math.ceil(assigned.length / Math.max(1, parseInt(repIn.value, 10) || 1));
          startIn.value = String((parseInt(startIn.value, 10) || 1) + used);
        }
        sel.clear(); store.touch(); draw();
      }
      function clearSel() {
        if (!sel.size) { XK.toast("Select wells to clear"); return; }
        for (const n of sel) delete st.layout[n];
        sel.clear(); store.touch(); draw();
      }

      // ---- plate drawing ----
      function draw() {
        const { rows, cols } = P.dims(st.format);
        grid.innerHTML = "";
        const table = h("div", { class: "plate", style: `--cols:${cols}` });
        table.appendChild(h("div", { class: "pw corner" }));
        for (let c = 0; c < cols; c++) {
          const b = h("button", { type: "button", class: "pw head", title: "Select column " + (c + 1) }, String(c + 1));
          b.addEventListener("click", (e) => selectLine(P.rect({ r: 0, c }, { r: rows - 1, c }, "col"), e.shiftKey));
          table.appendChild(b);
        }
        for (let r = 0; r < rows; r++) {
          const b = h("button", { type: "button", class: "pw head", title: "Select row " + P.ROWS[r] }, P.ROWS[r]);
          b.addEventListener("click", (e) => selectLine(P.rect({ r, c: 0 }, { r, c: cols - 1 }, "row"), e.shiftKey));
          table.appendChild(b);
          for (let c = 0; c < cols; c++) {
            const name = P.wellName(r, c), v = st.layout[name];
            const cell = h("button", { type: "button", class: "pw well" + (v ? " t-" + v.type : "") + (sel.has(name) ? " is-sel" : ""),
              title: name + (v ? " · " + v.name : ""), "data-w": name, "aria-label": name + (v ? ", " + v.name : ", empty") },
              h("span", { class: "pw-label" }, v ? v.name : ""));
            cell.addEventListener("pointerdown", (e) => { e.preventDefault(); dragging = true; anchor = { r, c };
              if (!e.shiftKey && !e.ctrlKey && !e.metaKey) sel.clear();
              addRect({ r, c }); paint(); });
            cell.addEventListener("pointerenter", () => { if (dragging && anchor) { addRect({ r, c }); paint(); } });
            table.appendChild(cell);
          }
        }
        grid.appendChild(table);
        paint();
      }
      function addRect(to) { for (const w of P.rect(anchor, to, "row")) sel.add(P.wellName(w.r, w.c)); }
      function selectLine(wells, add) {
        if (!add) sel.clear();
        for (const w of wells) sel.add(P.wellName(w.r, w.c));
        paint();
      }
      function paint() {
        for (const el of grid.querySelectorAll(".well")) el.classList.toggle("is-sel", sel.has(el.dataset.w));
        const s = P.summary(st.layout);
        const { rows, cols } = P.dims(st.format);
        alertHost.innerHTML = "";
        const aEl = XK.benchAlerts(plateAlerts()); if (aEl) alertHost.appendChild(aEl);
        info.textContent = `${Object.keys(st.layout).length} of ${rows * cols} wells used` + (sel.size ? ` · ${sel.size} selected` : "") +
          (s.length ? " · " + s.map((x) => `${x.wells} ${x.label.toLowerCase()}`).join(", ") : "");
      }
      // A drag that ends anywhere should stop selecting.
      const stop = () => { dragging = false; anchor = null; };
      window.addEventListener("pointerup", stop);
      window.addEventListener("pointercancel", stop);

      // ---- exports ----
      function pngSVG() {
        const { rows, cols } = P.dims(st.format);
        const cell = 46, pad = 30, W = pad + cols * cell + 10, H = pad + rows * cell + 34;
        const colors = { sample: "#0a66ff", standard: "#7a3ff2", positive: "#1f9d63", negative: "#e07a10", ntc: "#d12f2f", blank: "#9a9aa2" };
        const parts = [`<rect width="${W}" height="${H}" fill="#fff"/>`,
          `<text x="${pad}" y="18" font-size="15" font-weight="600" fill="#1d1d1f">${esc(st.name || "Plate")} · ${st.format}-well</text>`];
        for (let c = 0; c < cols; c++) parts.push(`<text x="${pad + c * cell + cell / 2}" y="${pad + 14}" font-size="11" fill="#6e6e73" text-anchor="middle">${c + 1}</text>`);
        for (let r = 0; r < rows; r++) parts.push(`<text x="${pad - 8}" y="${pad + 24 + r * cell + cell / 2}" font-size="11" fill="#6e6e73" text-anchor="end">${P.ROWS[r]}</text>`);
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const v = st.layout[P.wellName(r, c)];
          const x = pad + c * cell + cell / 2, y = pad + 24 + r * cell + cell / 2, rad = cell / 2 - 3;
          parts.push(`<circle cx="${x}" cy="${y}" r="${rad}" fill="${v ? colors[v.type] || "#5b6170" : "#fff"}" stroke="${v ? "none" : "#d2d2d7"}"/>`);
          if (v) parts.push(`<text x="${x}" y="${y + 3.5}" font-size="${v.name.length > 5 ? 8 : 10}" fill="#fff" text-anchor="middle">${esc(v.name.slice(0, 8))}</text>`);
        }
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
      }
      const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      async function exportPNG() {
        const host = h("div", { style: "position:fixed;left:-9999px;top:0" });
        host.innerHTML = pngSVG();
        document.body.appendChild(host);
        await D.savePNG(host.firstChild, (st.name || "plate").replace(/\s+/g, "_") + ".png", 2);
        host.remove();
      }

      const nameField = h("input", { type: "text", value: st.name || "", placeholder: "Plate name", "aria-label": "Plate name" });
      nameField.addEventListener("input", () => { st.name = nameField.value; store.touch(); });

      root.appendChild(D.dataBar(store, {}));
      root.appendChild(h("div", { class: "card plate-card" },
        h("div", { class: "plate-toolbar" }, nameField, fmt.el, h("span", { class: "spacer" }),
          h("button", { type: "button", class: "btn", onclick: () => { sel = new Set(allWells()); paint(); } }, "Select all"),
          h("button", { type: "button", class: "btn", onclick: () => { sel.clear(); paint(); } }, "Deselect")),
        grid,
        alertHost,
        h("div", { class: "plate-assign" },
          lbl("Content", type.select),
          lbl("Name", nameIn, "pa-name"),
          h("label", { class: "check pa-check" }, numbered, h("span", null, "Number")),
          lbl("From", startIn, "pa-num"),
          lbl("Copies", repIn, "pa-num"),
          lbl("Fill", dirSel),
          h("div", { class: "pa-buttons" },
            h("button", { type: "button", class: "btn btn-primary", onclick: apply }, "Apply"),
            h("button", { type: "button", class: "btn btn-danger", onclick: clearSel }, "Clear"))),
        h("div", { class: "plate-foot" }, info,
          h("div", { class: "row-inline" },
            h("button", { type: "button", class: "btn", onclick: () => D.download((st.name || "plate") + ".csv", P.toCSV(st.layout, st.format, false)) }, "CSV"),
            h("button", { type: "button", class: "btn", onclick: () => { navigator.clipboard.writeText(P.toGrid(st.layout, st.format)).then(() => XK.toast("Plate grid copied — paste into Excel")); } }, "Copy grid"),
            h("button", { type: "button", class: "btn", onclick: exportPNG }, "PNG"),
            XK.pipeSendRow([{ target: "liquid-handler", label: "Liquid handler simulator", build: () => {
              const payload = XK.pipeData.fromPlateLayout(st.layout, st.format);
              if (!payload) XK.toast("Label wells on a 96-well plate first");
              return payload; } }]),
            h("button", { type: "button", class: "btn btn-danger", onclick: () => { if (confirm("Clear the whole plate?")) { st.layout = {}; sel.clear(); store.touch(); draw(); } } }, "Clear plate")))));

      function allWells() {
        const { rows, cols } = P.dims(st.format);
        const out = [];
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push(P.wellName(r, c));
        return out;
      }
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How to use it"),
        h("div", { class: "method-body", html:
          "<p>Drag across wells to select a block, or click a row or column header. Hold Shift to add to the selection. " +
          "Choose what the wells hold, give a name, and press <b>Apply</b>. With <i>Number them</i> on, a group of three replicates becomes S1 S1 S1 S2 S2 S2, " +
          "and the start number moves on so the next block continues the series.</p>" +
          "<p><b>CSV</b> gives one row per filled well (Well, Row, Column, Type, Name) for plate readers and qPCR instruments. " +
          "<b>Copy grid</b> puts a plate-shaped table on the clipboard to paste straight into Excel. <b>PNG</b> saves the picture for a notebook or protocol.</p>" +
          "<p>Your plate is kept in this browser. Use <b>Save</b> above to keep it in a file you can put on a shared drive or attach to a protocol.</p>" })));
      draw();
    },
  });
})(window.XK);
