/* Plate map designer: lay out a 96 / 384-well plate, then export the pipetting worklist. */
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
  const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + "\u2026" : String(s));
  const KIND_OPTIONS = [{ value: "sample", label: "Sample" }, { value: "positive", label: "Positive control" },
    { value: "negative", label: "Negative control" }, { value: "blank", label: "Blank" }];
  const KIND_MARK = { positive: "+", negative: "\u2212", blank: "B" };

  XK.registerTool({
    id: "plate-map-designer", title: "Plate map designer", symbol: "Pm", category: "Proteins, Assays & Plots",
    needs: ["plot", "figui", "platemap"],
    summary: "Design a 96 or 384-well plate map, step through it at the bench and export a robot-ready pipetting worklist.",
    keywords: "plate map layout 96 well 384 well serial dilution replicates controls blank worklist csv json opentrons pylabrobot "
      + "pipetting guided stepper bench plate template dose response assay design",
    render(root) {
      const F = XK.figui, P = XK.plateMap;
      let plate = P.emptyPlate(96);
      let sel = new Set();
      let history = [];
      let svg = null, wellEls = {}, headEls = { row: [], col: [] };
      let stepIdx = 0, steps = [];

      // ---- inputs ----
      const formatSel = F.select("96", [{ value: "96", label: P.FORMATS[96].label }, { value: "384", label: P.FORMATS[384].label }], () => onFormat());
      formatSel.id = formatSel.name = "pm-format";
      const selIn = F.textInput("", "e.g. A1:C12, E4", () => onSelText());
      selIn.id = selIn.name = "pm-selected";
      const selHint = h("p", { class: "fig-hint" }, "Click or drag on the plate, click a row letter or column number, or type wells. Shift or Ctrl adds to the selection.");
      const nameIn = F.textInput("Sample", "Sample", () => {});
      nameIn.id = nameIn.name = "pm-name";
      const kindSel = F.select("sample", KIND_OPTIONS, () => {});
      kindSel.id = kindSel.name = "pm-kind";
      const concIn = F.textInput("", "e.g. 100", () => {});
      concIn.id = concIn.name = "pm-conc"; concIn.inputMode = "decimal";
      const unitIn = F.textInput("\u00b5M", "\u00b5M", () => {});
      unitIn.id = unitIn.name = "pm-unit";
      const volIn = F.textInput("100", "100", () => {});
      volIn.id = volIn.name = "pm-vol"; volIn.inputMode = "decimal";
      // A seeding plan sent from Cell count & seeding (XK.sendTo): the well volume is taken over and the well count is checked.
      const piped = XK.consumePipe("plate-map-designer", root), seed = piped && XK.pipeData.seedingFill(piped.payload);
      if (seed && piped.payload.volumeUl > 0) volIn.value = String(+piped.payload.volumeUl.toPrecision(6));
      const dirSel = F.select("across", [{ value: "across", label: "Across (each column is a step)" }, { value: "down", label: "Down (each row is a step)" }], () => {});
      dirSel.id = dirSel.name = "pm-dir";
      const foldIn = F.textInput("2", "2", () => {}); foldIn.id = foldIn.name = "pm-fold"; foldIn.inputMode = "decimal";
      const dilRepSel = F.select("1", ["1", "2", "3", "4"].map((v) => ({ value: v, label: v })), () => {});
      dilRepSel.id = dilRepSel.name = "pm-dil-reps";
      const repSel = F.select("3", ["2", "3", "4"].map((v) => ({ value: v, label: v })), () => {});
      repSel.id = repSel.name = "pm-reps";
      const mixIn = F.textInput("0", "0", () => refreshOutputs()); mixIn.id = mixIn.name = "pm-mix"; mixIn.inputMode = "numeric";
      const orderSel = F.select("row", [{ value: "row", label: "Row by row" }, { value: "column", label: "Column by column" }], () => refreshOutputs());
      orderSel.id = orderSel.name = "pm-order";
      const stepBox = F.checkbox("Guided stepper (bench mode)", false, () => onStepper());
      const stepInput = stepBox.querySelector("input");
      stepInput.id = stepInput.name = "pm-stepper";
      const stepBySel = F.select("reagent", [{ value: "reagent", label: "Solution" }, { value: "row", label: "Row" }, { value: "column", label: "Column" }], () => { stepIdx = 0; refreshOutputs(); });
      stepBySel.id = stepBySel.name = "pm-step-by";
      const layoutTa = h("textarea", { rows: 8, spellcheck: "false", class: "pm-layout", id: "pm-layout", name: "pm-layout", placeholder: "Label\tType\tConc\tUnit\tVolume_uL\tWells" });
      layoutTa.addEventListener("input", () => onLayoutText());
      const layoutNote = h("p", { class: "fig-hint" });

      const btn = (label, fn, cls) => { const b = h("button", { type: "button", class: "btn" + (cls ? " " + cls : "") }, label); b.addEventListener("click", fn); return b; };
      const num = (v) => { const x = parseFloat(String(v).replace(",", ".")); return isFinite(x) ? x : NaN; };

      // ---- the plate as an editable value ----
      function commit(next, silent) {
        history.push(plate);
        if (history.length > 30) history.shift();
        plate = next;
        stepIdx = 0;
        if (!silent) layoutTa.value = P.layoutText(plate);
        draw();
        refreshOutputs();
      }
      function undo() {
        if (!history.length) { XK.toast("Nothing to undo"); return; }
        plate = history.pop();
        layoutTa.value = P.layoutText(plate);
        draw();
        refreshOutputs();
      }
      const selected = () => P.sortWells([...sel], plate.format);
      const needSel = () => { if (!sel.size) { XK.toast("Select some wells first"); return false; } return true; };
      const volume = () => num(volIn.value);
      const say = (r) => {
        if (r.errors && r.errors.length) { XK.toast(r.errors[0]); return false; }
        if (r.note) XK.toast(r.note);
        return true;
      };

      function onFormat() {
        const f = +formatSel.value;
        const kept = {};
        let dropped = 0;
        for (const n of Object.keys(plate.wells)) { if (P.parseWell(n, f)) kept[n] = plate.wells[n]; else dropped++; }
        sel = new Set([...sel].filter((n) => P.parseWell(n, f)));
        history = [];
        plate = { format: f, wells: kept };
        layoutTa.value = P.layoutText(plate);
        if (dropped) XK.toast(dropped + " well" + (dropped === 1 ? "" : "s") + " outside the " + f + "-well plate " + (dropped === 1 ? "was" : "were") + " removed");
        draw(); syncSel(); refreshOutputs();
      }
      function onLayoutText() {
        const r = P.parseLayout(layoutTa.value, +formatSel.value);
        layoutNote.textContent = r.errors.length ? r.errors.slice(0, 3).join(" ") : (layoutTa.value.trim() ? "Layout read: " + Object.keys(r.plate.wells).length + " wells." : "");
        commit(r.plate, true);
      }

      // ---- the assign / quick-fill actions ----
      function assignSelected() {
        if (!needSel()) return;
        const vol = volume();
        if (!(vol > 0)) { XK.toast("Enter the volume per well in \u00b5L"); return; }
        const kind = kindSel.value, conc = num(concIn.value);
        const name = nameIn.value.trim() || P.CONTROL_LABELS[kind] || "Sample";
        commit(P.assign(plate, selected().map((w) => ({ well: w, label: name, kind, conc: conc > 0 ? conc : null, unit: conc > 0 ? unitIn.value : "", volUl: vol }))));
      }
      function fillSerial() {
        if (!needSel()) return;
        const r = P.serialLayout(selected(), { format: plate.format, direction: dirSel.value, start: num(concIn.value), fold: num(foldIn.value),
          replicates: +dilRepSel.value, name: nameIn.value, unit: unitIn.value, volUl: volume() });
        if (!say(r)) return;
        commit(P.assign(plate, r.assign));
      }
      function fillReplicates() {
        if (!needSel()) return;
        const r = P.replicateLayout(selected(), { format: plate.format, n: +repSel.value, prefix: nameIn.value, first: 1, order: orderSel.value,
          conc: num(concIn.value), unit: unitIn.value, volUl: volume() });
        if (!say(r)) return;
        commit(P.assign(plate, r.assign));
      }
      function fillControl(kind) {
        if (!needSel()) return;
        const r = P.controlLayout(selected(), { format: plate.format, kind, volUl: volume() });
        if (!say(r)) return;
        commit(P.assign(plate, r.assign));
      }
      function clearSelected() { if (needSel()) commit(P.clearWells(plate, selected())); }
      function clearPlate() { if (Object.keys(plate.wells).length) commit(P.emptyPlate(plate.format)); }

      // ---- selection ----
      function syncSel() { selIn.value = P.compressWells([...sel], plate.format); paintSel(); }
      function onSelText() {
        const r = P.parseWells(selIn.value, plate.format);
        sel = new Set(r.wells);
        selHint.textContent = r.errors.length ? r.errors[0] : "Click or drag on the plate, click a row letter or column number, or type wells. Shift or Ctrl adds to the selection.";
        paintSel();
      }

      // ---- the figure ----
      const stage = h("div", { class: "fig-stage pm-stage" });
      const T = () => XK.ui.theme();
      function colours(legend) {
        const t = T(), map = {};
        let i = 0;
        for (const e of legend) {
          if (e.kind === "positive") map[e.key] = t.good;
          else if (e.kind === "negative") map[e.key] = t.warn;
          else if (e.kind === "blank") map[e.key] = "#8e8e93";
          else map[e.key] = t.series[i++ % t.series.length];
        }
        return map;
      }
      function draw() {
        const t = T(), f = P.FORMATS[plate.format], big = plate.format === 384;
        const CELL = big ? 25 : 42, R = big ? 9.4 : 17;
        const left = 30, top = 42, gridW = f.cols * CELL, gridH = f.rows * CELL;
        const W = left + gridW + 16;
        const legend = P.legend(plate), col = colours(legend);
        const legCols = big || legend.length > 8 ? 2 : 1, legRow = 17, legPer = Math.ceil(legend.length / legCols);
        const legH = legend.length ? 28 + legPer * legRow : 0;
        const H = top + gridH + 14 + legH;
        const g = el("svg", { xmlns: NS, viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", class: "pm-svg",
          "aria-label": plate.format + "-well plate map", "font-family": "system-ui, -apple-system, Segoe UI, sans-serif" });
        g.style.touchAction = "none"; g.style.userSelect = "none";
        g.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: t.page, "data-role": "bg" }));
        g.appendChild(el("text", { x: left, y: 16, "font-size": 12, "font-weight": 600, fill: t.ink, "data-role": "title" }, plate.format + "-well plate map"));
        wellEls = {}; headEls = { row: [], col: [] };
        for (let c = 0; c < f.cols; c++) {
          const x = el("text", { x: left + c * CELL + CELL / 2, y: top - 7, "font-size": big ? 9 : 11, fill: t.muted, "text-anchor": "middle", "data-col": c, style: "cursor:pointer" }, c + 1);
          headEls.col.push(x); g.appendChild(x);
        }
        for (let r = 0; r < f.rows; r++) {
          const x = el("text", { x: left - 9, y: top + r * CELL + CELL / 2 + 4, "font-size": big ? 9 : 11, fill: t.muted, "text-anchor": "end", "data-row": r, style: "cursor:pointer" }, P.ROW_LETTERS[r]);
          headEls.row.push(x); g.appendChild(x);
        }
        // Concentration rank within a label, on a log scale, sets how strongly a well is coloured.
        const range = {};
        legend.forEach((e) => { range[e.key] = e; });
        for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) {
          const name = P.wellName(r, c), w = plate.wells[name];
          const cx = left + c * CELL + CELL / 2, cy = top + r * CELL + CELL / 2;
          const grp = el("g", { "data-well": name, style: "cursor:pointer" });
          let fill = "none", opacity = 1, label = "", tip = name + ": empty";
          if (w && w.volUl > 0) {
            const key = w.kind + "|" + w.label, e = range[key];
            fill = col[key];
            if (w.conc !== null && e && e.maxConc > e.minConc) opacity = 0.3 + 0.7 * (Math.log(w.conc) - Math.log(e.minConc)) / (Math.log(e.maxConc) - Math.log(e.minConc));
            label = w.kind !== "sample" ? KIND_MARK[w.kind] : (w.conc !== null ? P.fmt(+w.conc.toPrecision(3)) : clip(w.label, 3));
            tip = name + ": " + P.reagentName(w) + ", " + P.fmtUl(w.volUl) + " \u00b5L" + (w.kind !== "sample" ? " (" + w.kind + ")" : "");
            if (w.volUl > f.maxUl) tip += " \u2014 above the " + f.maxUl + " \u00b5L well limit";
          }
          grp.appendChild(el("title", null, tip));
          grp.appendChild(el("circle", { cx, cy, r: R, fill: t.page, stroke: "none" }));
          grp.appendChild(el("circle", { cx, cy, r: R, fill, "fill-opacity": opacity, stroke: t.line, "stroke-width": 1, "data-role": "well" }));
          if (w && w.volUl > f.maxUl) grp.appendChild(el("circle", { cx, cy, r: R + 1.8, fill: "none", stroke: t.bad, "stroke-width": 2 }));
          if (label && !big) grp.appendChild(el("text", { x: cx, y: cy + 3, "font-size": 9, "font-weight": 600, fill: opacity > 0.62 ? "#fff" : t.ink, "text-anchor": "middle", "pointer-events": "none" }, clip(label, 5)));
          grp.appendChild(el("circle", { cx, cy, r: R + 1, fill: "none", stroke: "none", "data-role": "ring", "pointer-events": "none" }));
          wellEls[name] = grp; g.appendChild(grp);
        }
        // Legend inside the figure so it travels with the SVG and PNG downloads.
        if (legend.length) {
          const ly = top + gridH + 22;
          g.appendChild(el("text", { x: left, y: ly, "font-size": 10, "font-weight": 600, fill: t.ink }, "Legend"));
          const colW = (gridW) / legCols;
          legend.forEach((e, i) => {
            const cc = Math.floor(i / legPer), rr = i % legPer, x = left + cc * colW, y = ly + 14 + rr * legRow;
            g.appendChild(el("circle", { cx: x + 5, cy: y - 3, r: 5, fill: col[e.key], stroke: t.line, "stroke-width": 0.8 }));
            const info = [e.conc ? e.conc + (e.unit ? " " + e.unit : "") : null, e.volume, e.wells + (e.wells === 1 ? " well" : " wells")].filter(Boolean).join(" \u00b7 ");
            g.appendChild(el("text", { x: x + 15, y, "font-size": 9.5, fill: t.ink }, clip(e.label, 22) + "  ", ""));
            g.lastChild.appendChild(el("tspan", { fill: t.muted }, info));
          });
        }
        svg = g;
        stage.textContent = "";
        stage.appendChild(g);
        wireSelection(g, f);
        paintSel();
      }

      function wireSelection(g, f) {
        let anchor = null, base = null, dragging = false;
        const wellAt = (x, y) => {
          const n = document.elementFromPoint(x, y);
          const w = n && n.closest ? n.closest("[data-well]") : null;
          return w && g.contains(w) ? P.parseWell(w.getAttribute("data-well"), plate.format) : null;
        };
        const rect = (a, b) => new Set(P.rectWells(plate.format, a.r, a.c, b.r, b.c));
        const union = (a, b) => new Set([...a, ...b]);
        g.addEventListener("pointerdown", (e) => {
          const add = e.shiftKey || e.ctrlKey || e.metaKey;
          const t = e.target.closest ? e.target.closest("[data-well],[data-row],[data-col]") : null;
          if (!t) { if (!add) { sel = new Set(); syncSel(); } return; }
          e.preventDefault();
          base = add ? new Set(sel) : new Set();
          if (t.hasAttribute("data-row")) { sel = union(base, rect({ r: +t.getAttribute("data-row"), c: 0 }, { r: +t.getAttribute("data-row"), c: f.cols - 1 })); syncSel(); return; }
          if (t.hasAttribute("data-col")) { sel = union(base, rect({ r: 0, c: +t.getAttribute("data-col") }, { r: f.rows - 1, c: +t.getAttribute("data-col") })); syncSel(); return; }
          anchor = P.parseWell(t.getAttribute("data-well"), plate.format);
          dragging = true;
          sel = union(base, rect(anchor, anchor)); syncSel();
          try { g.setPointerCapture(e.pointerId); } catch (err) { /* capture is optional */ }
        });
        g.addEventListener("pointermove", (e) => {
          if (!dragging) return;
          const w = wellAt(e.clientX, e.clientY);
          if (!w) return;
          sel = union(base, rect(anchor, w)); syncSel();
        });
        const stop = (e) => { dragging = false; try { g.releasePointerCapture(e.pointerId); } catch (err) { /* not captured */ } };
        g.addEventListener("pointerup", stop);
        g.addEventListener("pointercancel", stop);
      }

      function paintSel() {
        if (!svg) return;
        const t = T();
        const cur = stepInput.checked && steps[stepIdx] ? new Set(steps[stepIdx].wells) : null;
        for (const n of Object.keys(wellEls)) {
          const ring = wellEls[n].querySelector("[data-role=ring]"), on = sel.has(n), hot = cur && cur.has(n);
          ring.setAttribute("stroke", hot ? t.ink : on ? t.accent : "none");
          ring.setAttribute("stroke-width", hot ? 3.2 : on ? 2.6 : 0);
          wellEls[n].setAttribute("opacity", cur && !hot ? 0.22 : 1);
        }
        headEls.row.forEach((x, r) => x.setAttribute("font-weight", [...sel].some((n) => P.parseWell(n, plate.format).r === r) ? 700 : 400));
        headEls.col.forEach((x, c) => x.setAttribute("font-weight", [...sel].some((n) => P.parseWell(n, plate.format).c === c) ? 700 : 400));
      }

      // ---- the guided stepper ----
      const stepHost = h("div", { class: "card pm-stepper", tabindex: "0", "aria-live": "polite" });
      stepHost.style.display = "none";
      function onStepper() { stepIdx = 0; refreshOutputs(); }
      function renderStepper() {
        stepHost.textContent = "";
        stepHost.style.display = stepInput.checked ? "" : "none";
        if (!stepInput.checked) return;
        if (!steps.length) { stepHost.appendChild(h("p", { class: "muted" }, "Fill some wells to step through them.")); return; }
        stepIdx = Math.max(0, Math.min(steps.length - 1, stepIdx));
        const s = steps[stepIdx];
        const go = (d) => { stepIdx = Math.max(0, Math.min(steps.length - 1, stepIdx + d)); renderStepper(); paintSel(); };
        const prev = btn("Back", () => go(-1), "btn-arrow-back"), next = btn(stepIdx === steps.length - 1 ? "Done" : "Next", () => go(1), "btn-primary" + (stepIdx === steps.length - 1 ? "" : " btn-arrow"));
        prev.disabled = stepIdx === 0;
        stepHost.appendChild(h("div", { class: "pm-step-count" }, "Step " + (stepIdx + 1) + " of " + steps.length));
        stepHost.appendChild(h("p", { class: "pm-step-text", style: "font-size:18px;line-height:1.4;margin:6px 0 10px" }, s.text));
        stepHost.appendChild(h("div", { class: "result-actions" }, prev, next));
        stepHost.appendChild(h("p", { class: "fig-hint" }, "The wells for this step are ringed; every other well is dimmed. Arrow keys also move between steps."));
      }
      stepHost.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") { stepIdx = Math.min(steps.length - 1, stepIdx + 1); }
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { stepIdx = Math.max(0, stepIdx - 1); }
        else return;
        e.preventDefault(); renderStepper(); paintSel();
      });

      // ---- readouts and exports ----
      const alertHost = h("div"), summaryHost = h("div"), formulaHost = h("div"), sendHost = h("div");
      const exportNote = h("p", { class: "hint" });
      const csvBtn = btn("Worklist CSV", () => exportWorklist("csv"));
      const jsonBtn = btn("Worklist JSON", () => exportWorklist("json"));
      const copyBtn = btn("Copy plate map", copyMap);
      const printBtn = btn("Print plate map", printMap);
      const undoBtn = btn("Undo", undo);
      const wl = () => P.worklist(plate, { mixCycles: num(mixIn.value) || 0, order: orderSel.value });
      function exportWorklist(kind) {
        if (!P.summary(plate).wellsUsed) { XK.toast("Fill some wells first"); return; }
        const w = wl();
        if (kind === "csv") XK.data.download("plate-map-worklist.csv", P.toCsv(w), "text/csv;charset=utf-8");
        else XK.data.download("plate-map-worklist.json", P.toJson(plate, w, { version: XK.version }), "application/json;charset=utf-8");
      }
      async function copyMap() {
        const text = P.plateText(plate);
        try { await navigator.clipboard.writeText(text); XK.toast("Plate map copied as a tab-separated grid"); }
        catch (e) { XK.toast("Copy blocked by the browser"); }
      }
      function printMap() {
        if (!svg) return;
        const sum = P.summary(plate);
        const rows = sum.sources.map((s) => "<tr><td>" + esc(s.reagent) + "</td><td>" + s.n + "</td><td>" + P.fmtUl(s.totalUl / s.n) + "</td><td>" + P.fmtUl(s.loadUl) + "</td><td>" + s.labware.replace("_", " ") + " " + s.well + "</td></tr>").join("");
        const body = "<h1>Plate map (" + plate.format + "-well)</h1>" + svg.outerHTML
          + "<table><thead><tr><th>Solution</th><th>Wells</th><th>&micro;L per well</th><th>&micro;L to prepare</th><th>Position</th></tr></thead><tbody>" + rows + "</tbody></table>";
        const css = "body{font:13px system-ui,sans-serif;margin:16px}svg{max-width:100%;height:auto}table{border-collapse:collapse;margin-top:12px}td,th{border:1px solid #bbb;padding:3px 8px;text-align:left}h1{font-size:16px}";
        if (!XK.data.printWindow("Plate map", css, body)) XK.toast("Allow pop-ups to print the plate map");
      }
      const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

      function table(head, rows) {
        return h("div", { class: "table-wrap" }, h("table", null,
          h("thead", null, h("tr", null, head.map((c) => h("th", null, c)))),
          h("tbody", null, rows.map((r) => h("tr", null, r.map((c) => h("td", null, c)))))));
      }
      const mlText = (ul) => (ul >= 1000 ? P.fmt(+(ul / 1000).toPrecision(4)) + " mL" : P.fmt(+ul.toPrecision(4)) + " \u00b5L");

      function refreshOutputs() {
        const sum = P.summary(plate);
        if (P.rememberPlate) P.rememberPlate(plate);
        steps = P.stepperSteps(plate, { by: stepBySel.value });
        undoBtn.disabled = !history.length;
        const empty = !sum.wellsUsed;
        csvBtn.disabled = jsonBtn.disabled = copyBtn.disabled = printBtn.disabled = empty;

        const alerts = [];
        if (seed && sum.wellsUsed && sum.wellsUsed !== seed.wells) alerts.push("The seeding plan fills " + seed.wells + " well" + (seed.wells === 1 ? "" : "s") + " (" + seed.note + "), but this plate map uses " + sum.wellsUsed + ".");
        if (sum.overfull.length) alerts.push({ level: "warn", text: sum.overfull.length + " well" + (sum.overfull.length === 1 ? "" : "s") + " hold more than the " + sum.maxUl + " \u00b5L a " + plate.format + "-well plate takes (red rings): " + P.compressWells(sum.overfull, plate.format) + "." });
        const small = Object.keys(plate.wells).filter((n) => plate.wells[n].volUl > 0 && plate.wells[n].volUl < 1);
        if (small.length) alerts.push("Volumes under 1 \u00b5L in " + P.compressWells(small, plate.format) + " are below what most pipettes deliver accurately.");
        const lowest = Math.min.apply(null, Object.keys(plate.wells).map((n) => plate.wells[n].volUl).filter((v) => v >= 1));
        if (isFinite(lowest)) { const a = XK.benchAlerts.pipette(lowest, "The smallest transfer"); if (a) alerts.push(a); }
        if (sum.sources.length > 24) alerts.push(sum.sources.length + " different solutions need more than one 24-position tube rack (the worklist adds tuberack_2, tuberack_3, ...).");
        alertHost.textContent = "";
        const box = XK.benchAlerts(alerts);
        if (box) alertHost.appendChild(box);

        summaryHost.textContent = "";
        formulaHost.textContent = "";
        sendHost.textContent = "";
        exportNote.textContent = empty ? "Select wells and assign a sample, a dilution series or a control to start." : "";
        if (!empty) {
          const k = sum.kinds;
          const parts = [k.sample && k.sample + " sample", k.positive && k.positive + " positive", k.negative && k.negative + " negative", k.blank && k.blank + " blank"].filter(Boolean);
          const rows = [
            ["Wells used", sum.wellsUsed + " of " + sum.wellsTotal + " (" + parts.join(", ") + ")"],
            ["Distinct solutions", String(sum.sources.length)],
            ["Total volume dispensed", mlText(sum.totalUl)],
            ["To prepare (+" + Math.round(sum.buffer * 100) + "% dead-volume buffer)", mlText(sum.loadUl)],
          ];
          summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Plate summary"),
            h("dl", { class: "rows" }, rows.map(([a, b]) => [h("dt", null, a), h("dd", null, b)]))));
          summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Solutions to prepare"),
            table(["ID", "Solution", "Wells", "\u00b5L per well", "Needed (\u00b5L)", "To prepare (\u00b5L)", "Rack position"],
              sum.sources.map((s) => [s.id, s.reagent, String(s.n), P.fmtUl(s.totalUl / s.n), P.fmtUl(s.totalUl), P.fmtUl(+s.loadUl.toFixed(1)), s.labware.replace("_", " ") + " " + s.well]))));
          const text = plate.format + "-well plate map: " + sum.wellsUsed + " wells (" + parts.join(", ") + "), " + sum.sources.length + " solutions, "
            + mlText(sum.totalUl) + " dispensed, " + mlText(sum.loadUl) + " to prepare with " + Math.round(sum.buffer * 100) + "% buffer";
          const bar = XK.formulaBar(text);
          if (bar) formulaHost.appendChild(bar);
          const items = [];
          if (plate.format === 96 && sum.sources.length <= 24) {
            items.push({ target: "liquid-handler", label: "Liquid handler simulator", build: () => ({ kind: "plate-map", unit: unitIn.value, wells: sum.wellsUsed, totalUl: sum.totalUl, units: { totalUl: { dim: "volume", unit: "\u00b5L" } },
              sources: sum.sources.map((s) => ({ id: s.id, reagent: s.reagent, conc: s.conc, kind: s.kind, loadUl: s.loadUl,
                transfers: groupByVolume(s) })) }) });
          }
          // The robot compiler reads the same worklist JSON the download button writes.
          items.push({ target: "robot-protocol-compiler", label: "Robot Compiler", build: () => ({ kind: "plate-map-worklist", json: JSON.parse(P.toJson(plate, wl(), { version: XK.version })), wells: sum.wellsUsed, totalUl: sum.totalUl,
            units: { totalUl: { dim: "volume", unit: "\u00b5L" } } }) });
          // Doses of the sample wells, ready for a dose-response fit (the responses come from the plate reader).
          if (XK.pipeData.fromPlateDoses(plate, unitIn.value)) items.push({ target: "doseresponse", label: "Dose-response & IC50", build: () => XK.pipeData.fromPlateDoses(plate, unitIn.value) });
          // The analyzer takes the layout as its well map: blanks, controls and labelled standards.
          items.push({ target: "plate-reader-analyzer", label: "Plate Reader Analyzer", build: () => ({ kind: "plate-map-layout", plate: { format: plate.format, wells: plate.wells } }) });
          if (items.length && XK.pipeSendRow) sendHost.appendChild(XK.pipeSendRow(items));
        }
        renderStepper();
        paintSel();
      }
      // Wells of one solution grouped by their volume, so each group is one transfer line in the liquid handler.
      function groupByVolume(s) {
        const by = {};
        s.wells.forEach((n) => { const v = plate.wells[n].volUl; (by[v] = by[v] || []).push(n); });
        return Object.keys(by).map((v) => ({ volUl: +v, wells: P.compressWells(by[v], plate.format) }));
      }

      // ---- layout of the page ----
      const row = (...c) => h("div", { class: "fig-opts" }, c);
      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            h("h2", { class: "card-title" }, "Plate and selection"),
            row(F.field("Plate format", formatSel), F.field("Selected wells", selIn)),
            selHint,
            h("p", { class: "tally-actions" },
              btn("Select all", () => { sel = new Set(P.rectWells(plate.format, 0, 0, P.FORMATS[plate.format].rows - 1, P.FORMATS[plate.format].cols - 1)); syncSel(); }),
              btn("Clear selection", () => { sel = new Set(); syncSel(); }))),
          h("section", { class: "card fig-data" },
            h("h2", { class: "card-title" }, "Assign to the selection"),
            row(F.field("Sample name", nameIn), F.field("Type", kindSel)),
            row(F.field("Concentration", concIn), F.field("Unit", unitIn), F.field("Volume per well (\u00b5L)", volIn)),
            h("p", { class: "tally-actions" }, btn("Assign to selected wells", assignSelected, "btn-primary"), btn("Clear selected wells", clearSelected), undoBtn, btn("Clear plate", clearPlate))),
          h("section", { class: "card fig-data" },
            h("h2", { class: "card-title" }, "Quick fill"),
            h("p", { class: "fig-hint" }, "Serial dilution: the concentration above is the top point and each step divides it by the fold factor. Select a block: each column (or row) is one step, and every block of replicate rows (or columns) is one series."),
            row(F.field("Series direction", dirSel), F.field("Fold factor", foldIn), F.field("Dilution replicates", dilRepSel)),
            h("p", { class: "tally-actions" }, btn("Fill serial dilution", fillSerial)),
            h("p", { class: "fig-hint" }, "Replicate groups: the selection is cut into groups of the chosen size (named Sample 1, Sample 2, ... from the name above), in the fill order set below."),
            row(F.field("Replicates per sample", repSel)),
            h("p", { class: "tally-actions" }, btn("Fill replicate groups", fillReplicates)),
            h("p", { class: "fig-hint" }, "Controls use the volume above."),
            h("p", { class: "tally-actions" }, btn("Positive control", () => fillControl("positive")), btn("Negative control", () => fillControl("negative")), btn("Blank", () => fillControl("blank")))),
          h("section", { class: "card fig-data" },
            h("h2", { class: "card-title" }, "Worklist and bench"),
            row(F.field("Mix cycles after dispense", mixIn), F.field("Fill order", orderSel)),
            row(stepBox, F.field("Step through by", stepBySel))),
          h("details", { class: "card method" }, h("summary", null, "Edit layout as text"),
            h("div", { class: "method-body" },
              h("p", { class: "fig-hint" }, "One line per label, type, concentration and volume, with its wells as ranges. Paste a layout here to load it; the Share link carries it."),
              h("div", { class: "field" }, h("label", { for: "pm-layout" }, "Plate layout (text)"), layoutTa), layoutNote)),
        ],
        stage: [stage, F.exportBar(() => svg, "plate-map"), alertHost, stepHost,
          h("div", { class: "result-actions" }, csvBtn, jsonBtn, copyBtn, printBtn), exportNote, sendHost, formulaHost, summaryHost],
      });

      // Marks the workbench so the desktop CSS can lay the four control cards out beside and below the plate.
      const figWrap = root.querySelector(".fig-wrap");
      if (figWrap) figWrap.classList.add("pm-fig");
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"),
        h("div", { class: "method-body", html:
          "<p>Each filled well has a label, a type, a concentration and a volume. A <b>solution</b> is one label at one concentration; every solution gets one tube position in a 24-position rack (A1, B1, C1, D1, A2, &hellip;). "
          + "The worklist is one transfer per filled well, ordered solution by solution.</p>"
          + "<p><b>Serial dilution.</b> Each step divides the concentration by the fold factor: step <i>n</i> = top &divide; fold<sup><i>n</i></sup>. The block you select sets the layout: with <i>Across</i>, every column is a step and every group of replicate rows is a series.</p>"
          + "<p><b>Volumes.</b> The total to prepare is the sum of the well volumes plus a 10% buffer for dead volume and pipetting loss. The buffer is a planning allowance, not the measured dead volume of a tube or reservoir.</p>"
          + "<p><b>Worklist columns.</b> Step, Reagent, Source_Labware, Source_Well, Dest_Plate, Dest_Well, Volume_uL and Mix_Cycles, as CSV or JSON. They map directly onto the transfer calls of Opentrons or PyLabRobot, and the "
          + "<a href=\"liquid-handler-calculator\">liquid handler simulator</a> reads the same layout (96-well plates) to check dead volume, tip changes and solvent limits before a run.</p>"
          + "<p>Scope: the plate map lays out working solutions that already exist; it does not prepare them, and it does not model tip changes, liquid class or the dead volume of a particular labware. A well is flagged above 200 &micro;L (96-well) or 100 &micro;L (384-well), generic working limits.</p>" })));

      draw();
      refreshOutputs();
    },
  });
})(window.XK);
