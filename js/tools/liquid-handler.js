/* Automated liquid handler simulator: dry-run a pipetting protocol on a virtual deck, then export it. */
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
  const num = (v, dp) => (typeof v === "number" && isFinite(v) ? String(+v.toFixed(dp === undefined ? 2 : dp)) : "");
  const sig = (v) => (typeof v === "number" && isFinite(v) ? String(+v.toPrecision(4)) : "");
  const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s));

  // Light to dark blue: the final concentration of a well.
  const RAMP = [[222, 236, 255], [9, 52, 140]];
  const ramp = (t) => "rgb(" + RAMP[0].map((a, i) => Math.round(a + (RAMP[1][i] - a) * t)).join(",") + ")";

  XK.registerTool({
    id: "liquid-handler", title: "Automated liquid handler simulator", symbol: "Lh", category: "Proteins, Assays & Plots",
    needs: ["plot", "figui", "grid", "datatable", "liquid-handler"],
    summary: "Dry-run a pipetting protocol on a virtual deck, then export an Opentrons script or CSV worklist.",
    keywords: "liquid handler simulator opentrons ot-2 flex worklist dead volume tip change dmso pipetting robot "
      + "automation virtual deck dilution plate drug screen protocol python csv hamilton tecan",
    render(root) {
      const F = XK.figui, L = XK.liquidHandler;
      const store = XK.store("liquid-handler", { sources: "", transfers: "", concUnit: "uM", pipette: L.DEFAULT_PIPETTE, dmso: String(L.DMSO_LIMIT_PCT), mode: "single", autoMix: true });
      const st = store.data;
      let sim = null, svg = null;

      // ---- inputs: two tables over the column contracts, plus the few settings that change the verdict ----
      const sourcesTable = XK.dataTable.create({
        name: "liquid-handler-sources", label: "Source tubes", text: st.sources, minRows: 6, textRows: 9,
        columns: [
          { key: "ID", label: "ID", type: "text", required: true, placeholder: "D1", aliases: ["tubeid", "key"], example: ["MED", "D1"] },
          { key: "Reagent", label: "Reagent", type: "text", placeholder: "Drug X", aliases: ["name", "contents"], example: ["Medium", "Drug X"] },
          { key: "Tube", label: "Tube", type: "text", placeholder: "1.5 mL", aliases: ["tubetype", "container"], example: ["15 mL", "1.5 mL"] },
          { key: "Position", label: "Position", type: "text", placeholder: "auto", aliases: ["pos", "rackwell"], example: ["", ""] },
          { key: "Volume_uL", label: "Volume_uL", type: "number", required: true, placeholder: "100", aliases: ["volume", "vol", "fill"], example: ["8000", "100"] },
          { key: "Conc", label: "Conc", type: "number", placeholder: "blank = diluent", aliases: ["concentration"], example: ["", "100"] },
          { key: "DMSO_pct", label: "DMSO_pct", type: "number", placeholder: "0", aliases: ["dmso", "dmsopercent"], example: ["0", "1"] },
          { key: "Liquid_Class", label: "Liquid_Class", type: "text", placeholder: "Aqueous", aliases: ["liquidclass", "class"], example: ["Aqueous", "Aqueous"] },
        ],
        onChange: () => onTables() });
      const transfersTable = XK.dataTable.create({
        name: "liquid-handler-transfers", label: "Transfer steps", text: st.transfers, minRows: 6, textRows: 9,
        columns: [
          { key: "Source", label: "Source", type: "text", required: true, placeholder: "D1", aliases: ["from", "src"], example: ["MED", "D1"] },
          { key: "Dest", label: "Dest", type: "text", required: true, placeholder: "A1:A3", aliases: ["destination", "to", "wells", "well"], example: ["A1:H3", "A1:A3"] },
          { key: "Volume_uL", label: "Volume_uL", type: "number", required: true, placeholder: "20", aliases: ["volume", "vol", "ul"], example: ["180", "20"] },
        ],
        onChange: () => onTables() });
      const pipetteOptions = Object.keys(L.PIPETTES).map((k) => ({ value: k, label: L.PIPETTES[k].label }));
      const pipetteSel = F.select(L.PIPETTES[st.pipette] ? st.pipette : L.DEFAULT_PIPETTE, pipetteOptions, () => { st.pipette = pipetteSel.value; store.touch(); run(); });
      pipetteSel.setAttribute("aria-label", "Robot and pipette");
      pipetteSel.id = pipetteSel.name = "lh-pipette";
      const dmsoIn = F.textInput(st.dmso || String(L.DMSO_LIMIT_PCT), "0.1", () => { st.dmso = dmsoIn.value; store.touch(); run(); });
      dmsoIn.setAttribute("aria-label", "DMSO limit");
      dmsoIn.id = dmsoIn.name = "lh-dmso-limit";
      dmsoIn.inputMode = "decimal";
      const modeSel = F.select(st.mode === "distribute" ? "distribute" : "single",
        [{ value: "single", label: "Single transfer" }, { value: "distribute", label: "Multi-dispense (distribute)" }],
        () => { st.mode = modeSel.value; store.touch(); run(); });
      modeSel.setAttribute("aria-label", "Transfer mode");
      modeSel.id = modeSel.name = "lh-transfer-mode";
      const mixBox = F.checkbox("Auto-mix (wells with several liquids or reused as a source)", st.autoMix !== false, () => { st.autoMix = mixInput.checked; store.touch(); run(); });
      const mixInput = mixBox.querySelector("input");
      mixInput.setAttribute("aria-label", "Auto-mix");
      mixInput.id = mixInput.name = "lh-auto-mix";
      const unitIn = F.textInput(st.concUnit || "uM", "uM", () => { st.concUnit = unitIn.value; store.touch(); run(); });
      unitIn.setAttribute("aria-label", "Concentration unit");
      unitIn.id = unitIn.name = "lh-conc-unit";

      const exampleBtn = h("button", { type: "button", class: "btn" }, "Load worked example");
      exampleBtn.addEventListener("click", () => {
        const ex = L.exampleTables();
        sourcesTable.value = ex.sources; transfersTable.value = ex.transfers; unitIn.value = ex.concUnit; st.concUnit = ex.concUnit;
        onTables();
      });
      const clearBtn = h("button", { type: "button", class: "btn" }, "Clear");
      clearBtn.addEventListener("click", () => { sourcesTable.value = ""; transfersTable.value = ""; onTables(); });

      // ---- the parts of the page the run fills in ----
      const stage = h("div", { class: "fig-stage" });
      const alertHost = h("div");
      const summaryHost = h("div");
      const exportNote = h("p", { class: "hint" });
      const methodsRow = XK.methodsCite.row();
      const formulaHost = h("div");
      const logHost = h("div");
      const applyBtn = h("button", { type: "button", class: "btn btn-primary" }, "Add recommended dead-volume overage");
      applyBtn.addEventListener("click", () => {
        const text = L.applyOverage(sourcesTable.value, sim);
        if (text === null) return;
        sourcesTable.value = text;
        onTables();
        XK.toast("Fill volumes raised to the recommended overage");
      });
      const ackBox = F.checkbox("Acknowledge solvent warning", false, () => renderExport(sim));
      const ackInput = ackBox.querySelector("input");
      ackBox.hidden = true;
      const previewPre = h("pre", { class: "lh-script", tabindex: "0", style: "max-height:22em;overflow:auto;font-size:12px;white-space:pre;margin:0" });
      const copyScriptBtn = h("button", { type: "button", class: "btn" }, "Copy script");
      const previewNote = h("p", { class: "hint" });
      const previewBox = h("details", { class: "card method" }, h("summary", null, "Preview Opentrons Python script"),
        h("div", { class: "method-body" }, h("p", { class: "tally-actions" }, copyScriptBtn), previewNote, previewPre));
      copyScriptBtn.addEventListener("click", async () => {
        try { exportText("py"); } catch (e) { XK.toast(e.message); return; }
        try { await navigator.clipboard.writeText(previewPre.textContent); XK.toast("Script copied"); }
        catch (e) { XK.toast("Copy blocked by the browser: select the script and copy it by hand"); }
      });
      const pyBtn = h("button", { type: "button", class: "btn" }, "Opentrons Python (.py)");
      const csvBtn = h("button", { type: "button", class: "btn" }, "CSV worklist (.csv)");
      pyBtn.addEventListener("click", () => exportFile("py"));
      csvBtn.addEventListener("click", () => exportFile("csv"));

      const exportText = (kind) => (kind === "py"
        ? L.compilePython(sim, { version: XK.version, acknowledgeRisks: ackInput.checked })
        : L.compileCsv(sim, { acknowledgeRisks: ackInput.checked }));
      function exportFile(kind) {
        try {
          const text = exportText(kind);
          if (kind === "py") XK.data.download("liquid-handler-protocol.py", text, "text/x-python;charset=utf-8");
          else XK.data.download("liquid-handler-worklist.csv", text, "text/csv;charset=utf-8");
        } catch (e) { XK.toast(e.message); }
      }

      function onTables() {
        st.sources = sourcesTable.value; st.transfers = transfersTable.value; store.touch();
        run();
      }

      // ---- the virtual deck ----
      function drawDeck(res) {
        const T = XK.ui.theme();
        const W = 860;
        const TUBE_W = 54, PER_ROW = 7, TUBE_H = 92, ROW_H = 134;
        const left = 24, plateX = 24 + PER_ROW * TUBE_W + 44, CELL = 28;
        const racks = L.TUBES;
        const groups = Object.keys(racks).map((type) => ({ type, items: res.sources.filter((s) => s.tube === type) })).filter((g) => g.items.length);

        // Height of the tube column: a title, then one row per seven tubes, for each rack in use.
        let y = 58;
        const tubeBlocks = [];
        for (const g of groups) {
          tubeBlocks.push({ g, y });
          y += 22 + Math.ceil(g.items.length / PER_ROW) * ROW_H + 6;
        }
        const plateH = 58 + 8 * CELL + 70;
        const H = Math.max(y, plateH) + 16;
        const g = el("svg", { xmlns: NS, viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img",
          "aria-label": "Virtual deck: source tubes with their remaining liquid and the 96-well plate with final concentrations",
          "font-family": "system-ui, -apple-system, Segoe UI, sans-serif" });
        g.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: T.page, "data-role": "bg" }));
        g.appendChild(el("text", { x: left, y: 28, "font-size": 14, "font-weight": 600, fill: T.ink, "data-role": "title" }, "Virtual deck"));
        g.appendChild(el("text", { x: left, y: 44, "font-size": 10, fill: T.muted },
          res.pipette.label + " · tips used " + res.tips.used + " · " + res.summary.transfers + " transfers"));

        // Source tubes: start level (light), level after the run (solid), dead volume (grey band).
        for (const blk of tubeBlocks) {
          const rack = racks[blk.g.type];
          g.appendChild(el("text", { x: left, y: blk.y + 12, "font-size": 11, "font-weight": 600, fill: T.ink },
            rack.label + " rack · slot " + res.deck.tubes[blk.g.type] + " · dead volume " + rack.deadUl + " µL"));
          const scale = Math.max.apply(null, blk.g.items.map((s) => Math.max(s.startUl, 1)));
          blk.g.items.forEach((s, i) => {
            const col = i % PER_ROW, row = Math.floor(i / PER_ROW);
            const x = left + col * TUBE_W + 14, top = blk.y + 22 + row * ROW_H;
            
            const px = (v) => Math.max(0, Math.min(TUBE_H, v / scale * TUBE_H));
            const bad = s.status === "short";
            const tube = el("g", { "data-tube": s.id });
            tube.appendChild(el("title", null, s.id + " (" + s.reagent + (s.liquidClass !== "Aqueous" ? ", " + s.liquidClass.toLowerCase() : "") + "): loaded " + num(s.startUl) + " µL, left " + num(s.endUl) + " µL, needs "
              + num(s.demandUl) + " µL + " + s.deadUl + " µL dead volume = " + s.recommendedFillUl + " µL"));
            tube.appendChild(el("rect", { x, y: top, width: 26, height: TUBE_H, rx: 4, fill: "none", stroke: bad ? T.bad : T.muted, "stroke-width": bad ? 2 : 1 }));
            tube.appendChild(el("rect", { x: x + 1, y: top + TUBE_H - px(s.startUl), width: 24, height: px(s.startUl), fill: bad ? "#f6c9c9" : "#cfe0fb" }));
            tube.appendChild(el("rect", { x: x + 1, y: top + TUBE_H - px(Math.max(s.endUl, 0)), width: 24, height: px(Math.max(s.endUl, 0)), fill: bad ? T.bad : T.accent }));
            tube.appendChild(el("rect", { x: x + 1, y: top + TUBE_H - px(s.deadUl), width: 24, height: px(s.deadUl), fill: "#8e8e93", "fill-opacity": 0.55 }));
            tube.appendChild(el("text", { x: x + 13, y: top + TUBE_H + 13, "font-size": 11, "font-weight": 700, fill: bad ? T.bad : T.ink, "text-anchor": "middle" }, clip(s.id, 6)));
            tube.appendChild(el("text", { x: x + 13, y: top + TUBE_H + 25, "font-size": 9, fill: T.muted, "text-anchor": "middle" }, clip(s.reagent, 9)));
            tube.appendChild(el("text", { x: x + 13, y: top + TUBE_H + 36, "font-size": 9, fill: T.muted, "text-anchor": "middle" }, s.position || "?"));
            tube.appendChild(el("text", { x: x + 13, y: top + TUBE_H + 47, "font-size": 9, fill: bad ? T.bad : T.muted, "text-anchor": "middle" }, num(s.startUl, 0) + "→" + num(Math.max(s.endUl, 0), 0)));
            g.appendChild(tube);
          });
        }

        // The destination plate, coloured by the final concentration of what was added.
        g.appendChild(el("text", { x: plateX, y: 28, "font-size": 11, "font-weight": 600, fill: T.ink }, "96-well plate · slot " + res.deck.plate + " · final concentration"));
        const totals = {};
        let lo = Infinity, hi = -Infinity;
        for (const w of Object.values(res.wells)) {
          const c = Object.keys(w.analytes).reduce((a, k) => a + w.analytes[k], 0);
          if (w.volUl > 0 && c > 0) { totals[w.name] = c; lo = Math.min(lo, c); hi = Math.max(hi, c); }
        }
        const unit = unitIn.value.trim() || "uM";
        const shade = (c) => (hi / lo < 1.0001 ? 0.6 : (Math.log(c) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)));
        const gx = plateX + 22, gy = 70;
        for (let c = 0; c < L.PLATE_COLS; c++) g.appendChild(el("text", { x: gx + c * CELL + CELL / 2, y: gy - 6, "font-size": 9.5, fill: T.muted, "text-anchor": "middle" }, c + 1));
        for (let r = 0; r < 8; r++) g.appendChild(el("text", { x: gx - 8, y: gy + r * CELL + CELL / 2 + 3.5, "font-size": 9.5, fill: T.muted, "text-anchor": "end" }, L.PLATE_ROWS[r]));
        for (let r = 0; r < 8; r++) for (let c = 0; c < L.PLATE_COLS; c++) {
          const name = L.wellName(r, c), w = res.wells[name];
          const cx = gx + c * CELL + CELL / 2, cy = gy + r * CELL + CELL / 2;
          const well = el("g", { "data-well": name });
          let fill = "none", tip = name + ": empty";
          if (w && w.volUl > 0) {
            fill = totals[name] ? ramp(Math.max(0, Math.min(1, shade(totals[name])))) : "#eef1f5";
            tip = name + ": " + num(w.volUl) + " µL"
              + Object.keys(w.analytes).map((k) => ", " + k + " " + sig(w.analytes[k]) + " " + unit).join("")
              + ", DMSO " + sig(w.dmsoPct) + "%" + (w.risk ? " (above the " + sig(res.options.dmsoLimitPct) + "% limit)" : "");
          }
          if (w && w.blocked) tip = name + ": a transfer into this well is blocked (overflow)";
          well.appendChild(el("title", null, tip));
          well.appendChild(el("circle", { cx, cy, r: 11, fill, stroke: T.line, "stroke-width": 1 }));
          if (w && w.risk) well.appendChild(el("circle", { cx, cy, r: 12.6, fill: "none", stroke: T.bad, "stroke-width": 2.6 }));
          if (w && w.blocked) {
            well.appendChild(el("path", { d: "M" + (cx - 6) + " " + (cy - 6) + "L" + (cx + 6) + " " + (cy + 6) + "M" + (cx + 6) + " " + (cy - 6) + "L" + (cx - 6) + " " + (cy + 6), stroke: T.bad, "stroke-width": 2.4, "stroke-linecap": "round" }));
          }
          g.appendChild(well);
        }
        // Legend.
        const ly = gy + 8 * CELL + 16;
        const gradId = "lh-grad";
        const defs = el("defs");
        const grad = el("linearGradient", { id: gradId, x1: 0, x2: 1, y1: 0, y2: 0 });
        grad.appendChild(el("stop", { offset: "0", "stop-color": ramp(0) }));
        grad.appendChild(el("stop", { offset: "1", "stop-color": ramp(1) }));
        defs.appendChild(grad); g.appendChild(defs);
        g.appendChild(el("rect", { x: gx, y: ly, width: 110, height: 9, fill: "url(#" + gradId + ")", stroke: T.line, "stroke-width": 0.6 }));
        const range = isFinite(lo) ? sig(lo) + " – " + sig(hi) + " " + unit + " (log scale)" : "no analyte added yet";
        g.appendChild(el("text", { x: gx + 118, y: ly + 8, "font-size": 9.5, fill: T.muted }, range));
        g.appendChild(el("circle", { cx: gx + 6, cy: ly + 30, r: 6, fill: "#eef1f5", stroke: T.line }));
        g.appendChild(el("text", { x: gx + 18, y: ly + 33.5, "font-size": 9.5, fill: T.muted }, "medium or vehicle only"));
        g.appendChild(el("circle", { cx: gx + 150, cy: ly + 30, r: 6, fill: "none", stroke: T.bad, "stroke-width": 2.4 }));
        g.appendChild(el("text", { x: gx + 162, y: ly + 33.5, "font-size": 9.5, fill: T.muted }, "DMSO above " + sig(res.options.dmsoLimitPct) + "%"));
        g.appendChild(el("path", { d: "M" + (gx + 262) + " " + (ly + 25) + "l10 10M" + (gx + 272) + " " + (ly + 25) + "l-10 10", stroke: T.bad, "stroke-width": 2.2, "stroke-linecap": "round" }));
        g.appendChild(el("text", { x: gx + 280, y: ly + 33.5, "font-size": 9.5, fill: T.muted }, "overflow, step blocked"));
        return g;
      }

      // ---- the readouts ----
      function table(head, rows) {
        return h("div", { class: "table-wrap" }, h("table", null,
          h("thead", null, h("tr", null, head.map((c) => h("th", null, c)))),
          h("tbody", null, rows.map((r) => h("tr", null, r.map((c) => h("td", null, c)))))));
      }

      function renderReadouts(res, limit) {
        const alerts = res.errors.map((e) => ({ level: "err", text: e.message }));
        res.warnings.forEach((w) => alerts.push(w.message));
        // Boundary guardrail: transfers under 0.5 uL, unless the pipette-minimum warning already says so.
        if (XK.guard && !res.warnings.some((w) => w.code === "low-volume")) { const g = XK.guard.smallTransfers(res.transfers.map((t) => t.volumeUl)); if (g) alerts.push(g.text); }
        res.risks.slice(0, 3).forEach((r) => alerts.push({ level: "err", text: r.message }));
        if (res.risks.length > 3) alerts.push({ level: "err", text: (res.risks.length - 3) + " more well" + (res.risks.length - 3 === 1 ? "" : "s") + " above the DMSO limit (red rings on the plate)." });
        alertHost.textContent = "";
        const box = XK.benchAlerts(alerts);
        if (box) alertHost.appendChild(box);

        summaryHost.textContent = "";
        const rows = [
          ["Transfers run / planned", res.summary.executed + " / " + res.summary.transfers],
          ["Tips used", res.tips.used + (res.tips.saved ? " (" + res.tips.saved + " fewer than one per transfer)" : "")],
          ["Tip racks needed", res.tips.used ? res.summary.tipRacks + " (" + res.pipette.tiprack.replace(/^opentrons_(flex_)?/, "").replace(/_/g, " ") + ")" : "0"],
          ["Estimated runtime", res.events.length ? "about " + num(res.summary.runtimeMin, 1) + " min (rough: fixed time per action plus volume at the default flow rate)" : "none"],
          ["Tip changes forced", res.tips.forced ? res.tips.forced + ": " + res.tips.reasons.slice(0, 3).map((r) => "step " + r.step + ", " + r.text).join("; ") + (res.tips.reasons.length > 3 ? "; …" : "") : "none"],
          ["Wells filled", String(res.summary.wellsUsed)],
          ["Mixing and aspirations", res.summary.mixes + " mix step" + (res.summary.mixes === 1 ? "" : "s") + ", " + res.summary.aspirates + " aspirate" + (res.summary.aspirates === 1 ? "" : "s")],
          ["Wells above the DMSO limit", res.summary.risks ? res.summary.risks + " (limit " + sig(limit) + "% v/v)" : "none (limit " + sig(limit) + "% v/v)"],
        ];
        summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Dry-run result"),
          h("dl", { class: "rows" }, rows.map(([k, v]) => [h("dt", null, k), h("dd", null, v)]))));
        if (res.sources.length) {
          summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Source tubes and dead volume"),
            table(["ID", "Reagent", "Position", "Loaded (µL)", "Taken (µL)", "Dead (µL)", "Recommended fill (µL)", "Left (µL)"],
              res.sources.map((s) => [s.id, s.reagent, s.tube + " " + (s.position || "?"), num(s.startUl), num(s.demandUl), String(s.deadUl),
                s.recommendedFillUl + (s.shortfallUl > 0 ? " (add " + num(s.shortfallUl) + ")" : ""), num(Math.max(0, s.endUl))]))));
        }
        const flagged = Object.values(res.wells).filter((w) => w.risk);
        if (flagged.length) {
          summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Wells above the DMSO limit"),
            table(["Well", "DMSO", "Volume (µL)", "Adjustment"], flagged.slice(0, 12).map((w) => [w.name, sig(w.dmsoPct) + "%", num(w.volUl), w.advice.text]))));
        }
      }

      function renderExport(res) {
        const blockers = L.exportBlockers(res, { acknowledgeRisks: ackInput.checked });
        // Solvent risks only need a tick; any fatal error keeps the exports locked whatever the box says.
        ackBox.hidden = !(res.risks.length && !res.errors.length);
        pyBtn.disabled = csvBtn.disabled = copyScriptBtn.disabled = blockers.length > 0;
        // The preview shows exactly what the .py download would contain, and is empty while the export is locked.
        if (blockers.length) { previewPre.textContent = ""; previewNote.textContent = "The script appears here once the export is allowed."; }
        else {
          try { previewPre.textContent = exportText("py"); previewNote.textContent = "The same script as the download. Paste it into the Opentrons App or simulator."; }
          catch (e) { previewPre.textContent = ""; previewNote.textContent = e.message; }
        }
        const short = res.sources.some((s) => s.shortfallUl > 0);
        applyBtn.hidden = !short;
        exportNote.textContent = blockers.length
          ? (res.errors.length === 0 && res.risks.length ? "Export is off until you acknowledge the solvent warning." : res.events.length ? "Export is off until the fatal errors above are fixed" + (short ? ": add the recommended overage to confirm the fill volumes." : ".") : "Add source tubes and transfer steps, or load the worked example.")
          : "Export is allowed: no fatal error. " + (res.risks.length ? "Solvent warning acknowledged for " + res.risks.length + " well" + (res.risks.length === 1 ? "" : "s") + "; the CSV lists the DMSO percent per step. " : "")
            + "Dispensing is modelled above the liquid, with no mixing. Run the robot's own simulator and a water test first.";
      }

      function renderLog(res) {
        logHost.textContent = "";
        if (!res.events.length) return;
        const shown = res.events.slice(0, 300);
        logHost.appendChild(h("details", { class: "card method" }, h("summary", null, "Step-by-step log (" + res.events.length + " instructions)"),
          h("div", { class: "method-body" },
            h("ol", { class: "steps" }, shown.map((e) => h("li", null, L.describe(e)))),
            res.events.length > shown.length ? h("p", { class: "hint" }, "The first " + shown.length + " are shown; the export has all " + res.events.length + ".") : null)));
      }

      function run() {
        const limit = parseFloat(dmsoIn.value);
        const opts = { pipette: pipetteSel.value, dmsoLimitPct: limit > 0 ? limit : L.DMSO_LIMIT_PCT, wellMaxUl: L.PLATE_MAX_UL,
          transferMode: modeSel.value, autoMix: mixInput.checked };
        sim = L.analyze(sourcesTable.value, transfersTable.value, opts);
        svg = drawDeck(sim);
        stage.textContent = "";
        stage.appendChild(svg);
        renderReadouts(sim, opts.dmsoLimitPct);
        renderExport(sim);
        renderLog(sim);

        formulaHost.textContent = "";
        if (sim.events.length) {
          const text = "Dry run on " + sim.pipette.label + ": " + sim.summary.executed + "/" + sim.summary.transfers + " transfers, " + sim.tips.used + " tips ("
            + sim.tips.forced + " forced changes), " + sim.errors.length + " fatal errors, " + sim.summary.risks + " wells above " + sig(opts.dmsoLimitPct) + "% DMSO";
          const bar = XK.formulaBar(text);
          if (bar) formulaHost.appendChild(bar);
        }
        methodsRow.set(() => (sim && sim.events.length ? methodsText(sim, opts) : ""));
      }

      function methodsText(res, opts) {
        return XK.methodsCite.build(() => [
          "A liquid-handling protocol of " + res.summary.transfers + " transfers was checked by a dry run in Xook before it was exported. The volume of every source tube and destination well was tracked step by step; "
            + "a step was blocked if it would draw a tube below its dead volume (" + L.TUBES["1.5 mL"].deadUl + " µL for a 1.5 mL tube, " + L.TUBES["15 mL"].deadUl + " µL for a 15 mL tube) or fill a well above " + L.PLATE_MAX_UL + " µL. "
            + "A tip was reused only when the next liquid carried at least as much of every reagent and of DMSO as the tip had already contacted, and was otherwise replaced (" + res.tips.used + " tips used). "
            + "The final DMSO fraction of every well was calculated from the volumes added, assuming additive volumes, and compared with a limit of " + sig(opts.dmsoLimitPct) + "% (v/v).",
          (opts.autoMix ? "Wells that received several DMSO-containing liquids or served as a source were mixed (" + res.summary.mixes + " mix steps), and a tip that had been in a plate well was never put into a source tube. " : "A tip that had been in a plate well was never put into a source tube. ")
            + (opts.transferMode === "distribute" ? "Equal consecutive transfers from one aqueous tube were run as multi-dispense. " : "")
            + "Viscous and volatile sources were compiled with slower flow and a pause, or a blow-out, as generic settings.",
          "The steps were exported as an Opentrons Python API protocol or a CSV worklist for [robot model, pipette, labware and firmware to be confirmed]. The dry run does not model evaporation or robot calibration, and the flow-rate factors, pauses and runtime estimate are generic, not measured for [the liquids used].",
        ]);
      }

      // ---- a hand-over from the dilution, plate or master mix tools ----
      const piped = XK.consumePipe("liquid-handler", root);
      const fill = piped && XK.pipeData.liquidHandlerFill(piped.payload);
      if (fill) {
        sourcesTable.value = fill.sources; transfersTable.value = fill.transfers;
        if (fill.concUnit) unitIn.value = fill.concUnit;
        st.sources = fill.sources; st.transfers = fill.transfers; st.concUnit = unitIn.value; store.touch();
      }

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            h("div", { class: "field" }, h("label", null, "Source tubes"), sourcesTable.el),
            h("p", { class: "fig-hint" }, "One tube per row. Leave Position blank to fill the rack automatically. Conc blank means a diluent that never forces a tip change. Liquid_Class is optional: Aqueous (default), Viscous (slower flow, pause after aspirating) or Volatile (blow-out)."),
            h("div", { class: "field" }, h("label", null, "Transfer steps"), transfersTable.el),
            h("p", { class: "fig-hint" }, "Dest takes wells such as A1, A1:A3 or A1:H3, comma separated; each well gets its own transfer. Use plate:A1 as the source to pipette from a plate well."),
            h("div", { class: "fig-opts" },
              F.field("Robot & pipette", pipetteSel), F.field("DMSO limit (% v/v)", dmsoIn), F.field("Concentration unit", unitIn), F.field("Transfer mode", modeSel), mixBox),
            h("p", { class: "tally-actions" }, exampleBtn, clearBtn)),
        ],
        stage: [stage, F.exportBar(() => svg, "liquid-handler-deck"), alertHost,
          ackBox, h("div", { class: "result-actions" }, applyBtn, pyBtn, csvBtn), previewBox, exportNote, methodsRow.el, formulaHost, summaryHost, logHost],
      });

      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"),
        h("div", { class: "method-body", html:
          "<p>The protocol is replayed one transfer at a time. Each tube keeps its remaining volume and each well its volume, the amount of every reagent "
          + "and its DMSO, so a later step that takes liquid from a well sees what earlier steps put there.</p>"
          + "<p><b>Dead volume.</b> A tube is never drawn below its dead volume (15 &micro;L for a 1.5 mL tube, 100 &micro;L for a 15 mL tube): "
          + "such a step is blocked and the fill that would pass is reported as the total taken plus the dead volume. A well is blocked above 200 &micro;L.</p>"
          + "<p><b>Tips.</b> A tip is reused while the next liquid carries at least as much of every reagent, and of DMSO, as the tip has already touched "
          + "(low to high concentration, same reagent). A different reagent or a high-to-low step drops the tip and picks up a new one.</p>"
          + "<p><b>DMSO.</b> The final fraction of a well is the DMSO volume added divided by the total volume, compared with the limit (default 0.1% v/v).</p>"
          + "<p><b>Well carry-over.</b> A tip that has taken liquid from a plate well, or been dipped into one to mix, is replaced before the next source tube, so a stock is never contaminated by well liquid.</p>"
          + "<p><b>Liquid class.</b> The optional Liquid_Class column (Aqueous, Viscous, Volatile) changes the exported Python only: Viscous aspirates and dispenses at 30% of the default flow rate and pauses 1.5 s after aspirating; Volatile blows out after each dispense. These are generic starting points, not calibrated values.</p>"
          + "<p><b>Auto-mix.</b> A well that receives several liquids with DMSO, or that a later step takes liquid from, is mixed three times (half its volume, within the pipette range) after its last filling step. Without auto-mix such wells are flagged.</p>"
          + "<p><b>Multi-dispense.</b> Consecutive equal transfers from one aqueous tube share one aspirate, up to the pipette maximum; mixed, viscous and volatile steps are not grouped.</p>"
          + "<p><b>Runtime and tip racks.</b> The runtime adds a fixed time per tip, move and mix to volume divided by the pipette&#39;s nominal flow rate, so treat it as a rough planning figure. Tip racks are the tips used divided by 96, rounded up.</p>"
          + "<p>Scope: volumes are assumed additive, dispensing is above the liquid unless mixing, and evaporation and robot calibration are not modelled. "
          + "It rehearses protocol logic; confirm the script in the Opentrons simulator and with a water test before using reagents.</p>" })));

      run();
    },
  });
})(window.XK);
