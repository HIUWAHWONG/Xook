/* Robot protocol compiler: lay out an Opentrons deck, compile a worklist, dry-run it, export a Python script. */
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

  const SLOT_W = 300, SLOT_H = 196, GAP = 14;
  const SPEEDS = [["Slow", 800], ["Normal", 300], ["Fast", 90], ["Turbo", 20]];

  XK.registerTool({
    id: "robot-protocol-compiler", title: "Robot protocol compiler", symbol: "Rb", category: "Proteins, Assays & Plots",
    needs: ["plot", "figui", "grid", "datatable", "robot", "beadcleanup", "thermocycler"],
    summary: "Lay out an Opentrons deck, compile a worklist into an Opentrons or PyLabRobot script and dry-run every move first.",
    keywords: "opentrons ot-2 flex pylabrobot python protocol api deck layout worklist compiler robot automation liquid handler dry run tip rack "
      + "tube rack reservoir magnetic module heater shaker plate map bead cleanup serial dilution master mix cherry pick apiLevel 2.16",
    render(root) {
      const F = XK.figui, R = XK.robot;
      const store = XK.store("robot-protocol-compiler", { worklist: "", deckText: "", deck: "ot2", left: "p300", right: "p20", tipMode: "source", format: "opentrons", comments: true, title: "" });
      const st = store.data;
      if (!R.DECKS[st.deck]) st.deck = "ot2";
      // A thermal profile handed over by the thermocycler builder (normalised); the script gets a Thermocycler Module block when it is set.
      const reserved = () => (st.thermo ? R.THERMO_SLOTS[st.deck] || [] : []);   // slots the Thermocycler Module covers, kept free by Auto-layout
      const thermoOf = () => (st.thermo && XK.thermo ? XK.thermo.normalize(st.thermo) : null);
      let res = null, selSlot = "", timer = null, shown = 0, layoutInfo = null, protoTitle = st.title || "";
      const dyn = { used: new Set(), filled: new Set() };
      const wellEls = {}, pos = {};                       // wellEls[slot][well] = node, pos[slot|well] = {x, y}
      let headEl = null, slotEls = {}, lastActive = [];

      // ---- settings ----
      const deckSel = F.select(st.deck, Object.keys(R.DECKS).map((k) => ({ value: k, label: R.DECKS[k].label })), () => onDeck());
      deckSel.id = deckSel.name = "rc-deck"; deckSel.setAttribute("aria-label", "Robot deck");
      const pipOptions = () => [{ value: "none", label: "None" }].concat(R.pipettesFor(st.deck).map((p) => ({ value: p.id, label: p.label })));
      const leftSel = F.select(st.left, pipOptions(), () => { st.left = leftSel.value; store.touch(); run(); });
      const rightSel = F.select(st.right, pipOptions(), () => { st.right = rightSel.value; store.touch(); run(); });
      leftSel.id = leftSel.name = "rc-left"; rightSel.id = rightSel.name = "rc-right";
      leftSel.setAttribute("aria-label", "Left pipette"); rightSel.setAttribute("aria-label", "Right pipette");
      const tipSel = F.select(R.TIP_MODES[st.tipMode] ? st.tipMode : "source", Object.keys(R.TIP_MODES).map((k) => ({ value: k, label: R.TIP_MODES[k] })), () => { st.tipMode = tipSel.value; store.touch(); run(); });
      tipSel.id = tipSel.name = "rc-tipmode"; tipSel.setAttribute("aria-label", "Tip handling");
      // Liquid class profiles saved by the Liquid class tuner: "auto" follows the profile it applied last.
      const lcNames = Object.keys(R.readLiquidClasses());
      const lcSel = F.select(st.liquidMode && (st.liquidMode === "auto" || st.liquidMode === "none" || lcNames.indexOf(st.liquidMode) >= 0) ? st.liquidMode : "auto",
        [{ value: "auto", label: R.readLiquidDefault() ? "Applied profile: " + R.readLiquidDefault() : "None applied yet" }, { value: "none", label: "None (robot defaults)" }].concat(lcNames.map((n) => ({ value: n, label: n }))),
        () => { st.liquidMode = lcSel.value; store.touch(); run(); });
      lcSel.id = lcSel.name = "rc-liquid"; lcSel.setAttribute("aria-label", "Liquid class for rows without one");
      const liquidDefault = () => (lcSel.value === "none" ? "" : lcSel.value === "auto" ? R.readLiquidDefault() : lcSel.value);
      const fmtSel = F.select(st.format === "pylabrobot" ? "pylabrobot" : "opentrons",
        [{ value: "opentrons", label: "Opentrons Python API v2 (apiLevel " + R.API_LEVEL + ")" }, { value: "pylabrobot", label: "PyLabRobot (async LiquidHandler)" }], () => { st.format = fmtSel.value; store.touch(); renderScript(); });
      fmtSel.id = fmtSel.name = "rc-format"; fmtSel.setAttribute("aria-label", "Script format");
      const commentsBox = F.checkbox("Comments in the script", st.comments !== false, () => { st.comments = commentsInput.checked; store.touch(); renderScript(); });
      const commentsInput = commentsBox.querySelector("input");
      commentsInput.id = commentsInput.name = "rc-comments"; commentsInput.setAttribute("aria-label", "Comments in the script");

      function syncPipettes() {
        const keep = (sel, cur) => { sel.textContent = ""; pipOptions().forEach((o) => sel.appendChild(h("option", { value: o.value }, o.label))); sel.value = [...sel.options].some((o) => o.value === cur) ? cur : "none"; };
        keep(leftSel, st.left); keep(rightSel, st.right);
        st.left = leftSel.value; st.right = rightSel.value;
      }
      function onDeck() {
        st.deck = deckSel.value;
        const d = R.DEFAULT_PIPETTES[st.deck];
        st.left = d.left; st.right = d.right;
        syncPipettes();
        // A layout written for the other deck would only show errors: start from the worklist's own layout.
        st.deckText = ""; deckBox.value = "";
        if (R.parseWorklistText(table.value).rows.length) autoLayout(true); else { store.touch(); run(); }
      }

      // ---- the worklist table ----
      const table = XK.dataTable.create({
        name: "robot-worklist", label: "Worklist", text: st.worklist, minRows: 6, textRows: 10,
        columns: [
          { key: "Action", label: "Action", type: "text", placeholder: "transfer", aliases: ["op"], example: ["transfer", "transfer"] },
          { key: "Reagent", label: "Reagent", type: "text", placeholder: "Master mix", aliases: ["solution", "name"], example: ["Diluent", "Sample 1"] },
          { key: "Source_Labware", label: "Source_Labware", type: "text", placeholder: "tuberack_1", aliases: ["sourceplate", "source", "from"], example: ["reservoir_1", "tuberack_1"] },
          { key: "Source_Well", label: "Source_Well", type: "text", placeholder: "A1", aliases: ["srcwell", "fromwell"], example: ["A1", "A1"] },
          { key: "Dest_Labware", label: "Dest_Labware", type: "text", placeholder: "Plate_1", aliases: ["destplate", "destination", "to"], example: ["Plate_1", "Plate_1"] },
          { key: "Dest_Well", label: "Dest_Well", type: "text", placeholder: "B1", aliases: ["destwell", "towell"], example: ["A1", "A2"] },
          { key: "Volume_uL", label: "Volume_uL", type: "number", placeholder: "50", aliases: ["volume", "vol"], example: ["50", "20"] },
          { key: "Mix_Cycles", label: "Mix_Cycles", type: "number", placeholder: "0", aliases: ["mix"], example: ["0", "3"] },
          { key: "Liquid_Class", label: "Liquid_Class", type: "text", placeholder: "default", aliases: ["liquidclass", "class"], example: ["", ""] },
          { key: "Seconds", label: "Seconds", type: "number", placeholder: "for delay rows", aliases: ["duration"], example: ["", ""] },
          { key: "Note", label: "Note", type: "text", placeholder: "", aliases: ["notes", "comment"], example: ["", ""] },
        ],
        onChange: () => { st.worklist = table.value; store.touch(); run(); } });

      // ---- the deck text ----
      const deckBox = h("textarea", { rows: "8", spellcheck: "false", "aria-label": "Deck layout", class: "rc-deck-text", placeholder: "1: plate96 Plate_1\n4: tubes15 tuberack_1 A1=Master_mix:900\n11: tips300" });
      deckBox.id = deckBox.name = "rc-deck-layout";
      deckBox.value = st.deckText || "";
      deckBox.addEventListener("input", () => { st.deckText = deckBox.value; store.touch(); run(); });
      const setDeckText = (t) => { st.deckText = t; deckBox.value = t; store.touch(); };

      // ---- outputs ----
      const stage = h("div", { class: "fig-stage" });
      const deckHost = h("div", { class: "rc-deck-host" });
      const inspector = h("div", { class: "rc-inspector" });
      const player = h("div", { class: "rc-player" });
      const alertHost = h("div"), summaryHost = h("div"), formulaHost = h("div"), scriptHost = h("div"), noteHost = h("p", { class: "hint" });
      const scopeLine = h("p", { class: "hint" }, "Dry run, not a simulation: it replays the order of moves, tips and volumes this worklist compiles to. It does not model timing, tip clearance or liquid-level detection, so run the exported script through the vendor simulator and a water test first.");

      // ---- deck drawing ----
      const slotXY = (s) => {
        const d = R.DECKS[st.deck];
        for (let r = 0; r < d.grid.length; r++) { const c = d.grid[r].indexOf(s); if (c >= 0) return { x: GAP + c * (SLOT_W + GAP), y: GAP + r * (SLOT_H + GAP) }; }
        return { x: 0, y: 0 };
      };
      const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + "\u2026" : String(s));

      function drawLabware(g, slot, e, x0, y0, tip) {
        const def = R.LABWARE[e.lw], w = SLOT_W - 24, hgt = SLOT_H - 40, ox = x0 + 12, oy = y0 + 28;
        const cells = [];
        const add = (well, node, cx, cy) => { (wellEls[slot] = wellEls[slot] || {})[well] = node; pos[slot + "|" + well] = { x: cx, y: cy }; g.appendChild(node); };
        if (def.kind === "reservoir") {
          const n = def.cols, cw = w / n;
          for (let c = 0; c < n; c++) {
            const well = "A" + (c + 1), cnt = e.contents && e.contents[well];
            const node = el("rect", { x: ox + c * cw + 2, y: oy + 4, width: cw - 4, height: hgt - 8, rx: 4, class: "rc-well rc-trough" });
            if (cnt) node.appendChild(el("title", null, well + ": " + cnt.label + (cnt.volUl != null ? " (" + R.fmt(cnt.volUl) + " \u00b5L)" : "")));
            add(well, node, ox + c * cw + cw / 2, oy + hgt / 2);
            g.appendChild(el("text", { x: ox + c * cw + cw / 2, y: oy + hgt + 2, "text-anchor": "middle", class: "rc-wlabel" }, n > 1 ? c + 1 : ""));
            if (cnt) g.appendChild(el("text", { x: ox + c * cw + cw / 2, y: oy + hgt / 2, "text-anchor": "middle", class: "rc-wtext", transform: n > 1 ? "rotate(-90 " + (ox + c * cw + cw / 2) + " " + (oy + hgt / 2) + ")" : null }, clip(cnt.label, n > 1 ? 14 : 28)));
          }
          return;
        }
        const rows = def.rows, cols = def.cols;
        const pitch = Math.min(w / cols, hgt / rows), r = pitch * (def.kind === "tubes" ? 0.4 : 0.34);
        const gx = ox + (w - pitch * cols) / 2, gy = oy + (hgt - pitch * rows) / 2;
        const order = def.kind === "tips" ? R.wellsColumnWise(def) : R.wellNames(def);
        order.forEach((well) => {
          const rr = R.ROW_LETTERS.indexOf(well[0]), cc = parseInt(well.slice(1), 10) - 1, cx = gx + cc * pitch + pitch / 2, cy = gy + rr * pitch + pitch / 2;
          const cnt = e.contents && e.contents[well];
          const node = el("circle", { cx, cy, r, class: "rc-well" + (def.kind === "tips" ? " rc-tip" : "") + (def.kind === "tubes" ? " rc-tube" : "") + (cnt ? " rc-has" : "") });
          if (cnt) node.appendChild(el("title", null, well + ": " + cnt.label + (cnt.volUl != null ? " (" + R.fmt(cnt.volUl) + " \u00b5L)" : "")));
          add(well, node, cx, cy);
        });
        if (def.kind === "tubes") {
          for (let rr = 0; rr < rows; rr++) g.appendChild(el("text", { x: gx - 4, y: gy + rr * pitch + pitch / 2 + 3, "text-anchor": "end", class: "rc-wlabel" }, R.ROW_LETTERS[rr]));
          for (let cc = 0; cc < cols; cc++) g.appendChild(el("text", { x: gx + cc * pitch + pitch / 2, y: gy - 3, "text-anchor": "middle", class: "rc-wlabel" }, cc + 1));
        } else if (def.kind !== "tips" && cols <= 12) {
          for (let cc = 0; cc < cols; cc++) g.appendChild(el("text", { x: gx + cc * pitch + pitch / 2, y: gy - 3, "text-anchor": "middle", class: "rc-wlabel" }, cc + 1));
          for (let rr = 0; rr < rows; rr++) g.appendChild(el("text", { x: gx - 3, y: gy + rr * pitch + pitch / 2 + 3, "text-anchor": "end", class: "rc-wlabel" }, R.ROW_LETTERS[rr]));
        }
        void cells; void tip;
      }

      function drawDeck() {
        const d = R.DECKS[st.deck], parsed = res ? res.deck : R.parseDeck(st.deckText, st.deck);
        const W = GAP + 3 * (SLOT_W + GAP), H = GAP + 4 * (SLOT_H + GAP);
        const svg = el("svg", { viewBox: "0 0 " + W + " " + H, class: "rc-deck", role: "img", "aria-label": d.robotType + " deck layout" });
        Object.keys(wellEls).forEach((k) => delete wellEls[k]); Object.keys(pos).forEach((k) => delete pos[k]); slotEls = {};
        svg.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, rx: 14, class: "rc-deckbg" }));
        d.grid.flat().forEach((s) => {
          const { x, y } = slotXY(s), e = parsed.slots[s];
          const g = el("g", { class: "rc-slot" + (selSlot === s ? " is-sel" : ""), "data-slot": s, tabindex: s === d.trash ? null : "0", role: s === d.trash ? null : "button",
            "aria-label": s === d.trash ? "Trash" : "Slot " + s + (e ? ": " + R.LABWARE[e.lw].label : ": empty") });
          g.appendChild(el("rect", { x, y, width: SLOT_W, height: SLOT_H, rx: 10, class: "rc-slotbg" + (s === d.trash ? " rc-trash" : "") }));
          const head = s === d.trash ? s + " \u00b7 Trash" : s + (e ? " \u00b7 " + (R.LABWARE[e.lw].kind === "tips" ? R.LABWARE[e.lw].label : clip(e.role, 20) + " (" + R.LABWARE[e.lw].short + ")") : " \u00b7 empty");
          g.appendChild(el("text", { x: x + 12, y: y + 19, class: "rc-slotlabel" }, head));
          if (e && s !== d.trash) drawLabware(g, s, e, x, y);
          else if (s !== d.trash) g.appendChild(el("text", { x: x + SLOT_W / 2, y: y + SLOT_H / 2 + 4, "text-anchor": "middle", class: "rc-empty" }, "Click to assign labware"));
          if (s !== d.trash) {
            const pick = () => { selSlot = s; drawInspector(); drawDeck(); paint(shown, true); };
            g.addEventListener("click", pick);
            g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pick(); } });
          }
          slotEls[s] = g;
          svg.appendChild(g);
        });
        headEl = el("g", { class: "rc-head", style: "opacity:0" });
        headEl.appendChild(el("circle", { r: 9, class: "rc-headdot" }));
        headEl.appendChild(el("text", { y: -13, "text-anchor": "middle", class: "rc-headtxt" }, ""));
        svg.appendChild(headEl);
        deckHost.textContent = ""; deckHost.appendChild(svg);
        return svg;
      }

      // ---- slot inspector ----
      function parseContents(s) {
        const out = {};
        String(s || "").split(/[\n;,]+/).map((t) => t.trim()).filter(Boolean).forEach((t) => {
          const m = /^([A-Pa-p]\d{1,2})\s*[=:]\s*(.+)$/.exec(t);
          if (!m) return;
          const parts = m[2].split(":"), vol = parts.length > 1 ? parseFloat(parts[parts.length - 1]) : NaN;
          out[R.normWell(m[1])] = { label: (isFinite(vol) ? parts.slice(0, -1).join(":") : m[2]).trim(), volUl: isFinite(vol) ? vol : null };
        });
        return out;
      }
      const contentsText = (c) => Object.keys(c || {}).map((w) => w + "=" + c[w].label + (c[w].volUl != null ? ":" + R.fmt(c[w].volUl) : "")).join(", ");

      function commitSlot(slot, lw, role, contents) {
        const parsed = R.parseDeck(st.deckText, st.deck);
        if (!lw || lw === "empty") delete parsed.slots[slot];
        else parsed.slots[slot] = { slot, lw, role: R.LABWARE[lw].kind === "tips" ? "" : role, contents: R.LABWARE[lw].kind === "tips" ? {} : contents };
        setDeckText(R.serializeDeck(parsed));
        run();
      }
      function drawInspector() {
        inspector.textContent = "";
        const d = R.DECKS[st.deck];
        if (!selSlot || d.order.indexOf(selSlot) < 0) { inspector.appendChild(h("p", { class: "hint" }, "Click a slot on the deck to assign tip racks, tube racks, plates, reservoirs or a module.")); return; }
        const parsed = R.parseDeck(st.deckText, st.deck), e = parsed.slots[selSlot];
        const opts = [{ value: "empty", label: "Empty" }].concat(R.labwareFor(st.deck).map((l) => ({ value: l.id, label: l.label })));
        const lwSel = F.select(e ? e.lw : "empty", opts, () => { const nm = e && e.lw !== "empty" ? roleIn.value : ""; commitSlot(selSlot, lwSel.value, nm, parseContents(contentsIn.value)); drawInspector(); });
        lwSel.setAttribute("aria-label", "Labware in slot " + selSlot); lwSel.id = lwSel.name = "rc-slot-labware";
        const roleIn = F.textInput(e ? e.role : "", "e.g. Plate_1", () => {});
        roleIn.setAttribute("aria-label", "Labware name"); roleIn.id = roleIn.name = "rc-slot-name";
        roleIn.addEventListener("change", () => { if (e) commitSlot(selSlot, lwSel.value, roleIn.value.trim().replace(/\s+/g, "_"), parseContents(contentsIn.value)); });
        const contentsIn = h("input", { type: "text", placeholder: "A1=Master mix:900, B1=Water:1000", "aria-label": "Tube or well contents" });
        contentsIn.id = contentsIn.name = "rc-slot-contents"; contentsIn.value = e ? contentsText(e.contents) : "";
        contentsIn.addEventListener("change", () => { if (e) commitSlot(selSlot, lwSel.value, roleIn.value.trim().replace(/\s+/g, "_"), parseContents(contentsIn.value)); });
        const kind = e ? R.LABWARE[e.lw].kind : "";
        inspector.appendChild(h("div", { class: "fig-opts" }, F.field("Slot " + selSlot + " labware", lwSel),
          kind && kind !== "tips" ? F.field("Labware name", roleIn) : null,
          kind && kind !== "tips" ? F.field("Contents (well=label:\u00b5L)", contentsIn) : null));
      }

      // ---- tubes import ----
      function volUl(v, unit) {
        const n = parseFloat(v); if (!isFinite(n)) return null;
        const u = String(unit || "").replace(/[\u00b5\u03bc]/g, "u").replace(/\s+/g, "").toLowerCase();
        return u === "ul" ? n : u === "ml" ? n * 1000 : u === "l" ? n * 1e6 : u === "nl" ? n / 1000 : null;
      }
      function importTubes() {
        const tubes = XK.tubes ? XK.tubes.all() : [];
        if (!tubes.length) { XK.toast("The Tubes rack is empty. Save a result with Tube first."); return; }
        const parsed = R.parseDeck(st.deckText, st.deck), d = R.DECKS[st.deck];
        let slot = d.order.filter((s) => parsed.slots[s] && R.LABWARE[parsed.slots[s].lw].kind === "tubes")[0];
        if (!slot) {
          slot = d.order.filter((s) => !parsed.slots[s])[0];
          if (!slot) { XK.toast("The deck is full: free a slot for a tube rack."); return; }
          parsed.slots[slot] = { slot, lw: "tubes15", role: "", contents: {} };
        }
        const e = parsed.slots[slot], def = R.LABWARE[e.lw], free = R.wellNames(def).filter((w) => !e.contents[w]);
        let n = 0;
        tubes.forEach((t) => { const w = free.shift(); if (!w) return; e.contents[w] = { label: t.name, volUl: volUl(t.value, t.unit) }; n++; });
        // A fresh slot gets its default name when the text is read back.
        setDeckText(R.serializeDeck(R.parseDeck(R.serializeDeck(parsed), st.deck)));
        selSlot = slot; drawInspector(); run();
        XK.toast(n + " tube" + (n === 1 ? "" : "s") + " placed in slot " + slot + (n < tubes.length ? " (rack full)" : ""));
      }

      // ---- templates, files, worklists ----
      function useProgram(p, label) {
        if (p.error) { XK.toast(p.error); return; }
        table.value = R.rowsToText(p.rows); st.worklist = table.value;
        if (p.deckText) setDeckText(p.deckText);
        if (p.left) { st.left = p.left; st.right = p.right || "none"; syncPipettes(); leftSel.value = st.left; rightSel.value = st.right; st.left = leftSel.value; st.right = rightSel.value; }
        protoTitle = p.title || label || ""; st.title = protoTitle;
        layoutInfo = (p.notes || []).join(" ");
        selSlot = "";
        store.touch(); run(); drawInspector();
      }
      function template(id) {
        const t = R.TEMPLATES[id].build(st.deck, {}, { beadCleanup: XK.beadCleanup });
        useProgram(t, R.TEMPLATES[id].label);
      }
      function autoLayout(quiet) {
        const p = R.parseWorklistText(table.value);
        if (!p.rows.length) { if (!quiet) XK.toast("Add worklist rows first."); store.touch(); run(); return; }
        const hasMagnet = p.rows.some((r) => /magnet/i.test(r.Action || ""));
        const magnetRole = hasMagnet ? String(p.rows.filter((r) => /magnet/i.test(r.Action || ""))[0].Source_Labware || "").trim() : "";
        const a = R.autoDeck(p.rows, { deck: st.deck, magnetRole, reserve: reserved() });
        setDeckText(a.deckText); st.left = a.left; st.right = a.right; syncPipettes(); leftSel.value = st.left; rightSel.value = st.right; st.left = leftSel.value; st.right = rightSel.value;
        layoutInfo = a.notes.join(" "); selSlot = ""; store.touch(); run(); drawInspector();
      }
      function importText(text, name) {
        const imp = R.importWorklist(text);
        if (imp.error) { XK.toast(imp.error); return; }
        if (!imp.rows.length) { XK.toast("No worklist rows found in " + (name || "that file") + "."); return; }
        const deckKnown = imp.meta && imp.meta.deckText;
        table.value = R.rowsToText(imp.rows); st.worklist = table.value;
        protoTitle = imp.title || ""; st.title = protoTitle;
        if (deckKnown) { setDeckText(imp.meta.deckText); store.touch(); run(); }
        else if (imp.meta && imp.meta.loads === undefined && imp.meta.sources) {
          // A plate map: tubes are named by their rack position, so give the layout the reagent names and volumes.
          const mag = "";
          const a = R.autoDeck(imp.rows, { deck: st.deck, magnetRole: mag, reserve: reserved(), loads: imp.meta.sources.map((s) => ({ labware: s.labware, well: s.well, label: s.reagent, volUl: s.loadUl })) });
          setDeckText(a.deckText); st.left = a.left; st.right = a.right; syncPipettes(); leftSel.value = st.left; rightSel.value = st.right; st.left = leftSel.value; st.right = rightSel.value;
          layoutInfo = a.notes.join(" "); store.touch(); run();
        } else {
          const j = typeof text === "string" && text.trim()[0] === "{" ? JSON.parse(text) : null;
          if (j && j.schema === "xook.bead-cleanup-steps/1") { const f = R.fromBeadCleanupDeck(j, st.deck); useProgram(f, "SPRI bead cleanup"); return; }
          autoLayout(true);
        }
        selSlot = ""; drawInspector();
      }
      const fileIn = h("input", { type: "file", accept: ".json,.csv,.tsv,.txt", hidden: "", "data-no-remember": "" });
      fileIn.addEventListener("change", () => {
        const f = fileIn.files && fileIn.files[0]; if (!f) return;
        const rd = new FileReader();
        rd.onload = () => { importText(String(rd.result || ""), f.name); fileIn.value = ""; };
        rd.readAsText(f);
      });
      const btn = (label, fn, cls, title) => { const b = h("button", { type: "button", class: "btn" + (cls ? " " + cls : ""), title: title || null }, label); b.addEventListener("click", fn); return b; };

      // ---- the dry-run player ----
      const playBtn = btn("Play", () => { if (timer) stop(); else play(); }, "btn-primary");
      const backBtn = btn("Back", () => { stop(); setShown(shown - 1); });
      const stepBtn = btn("Step", () => { stop(); setShown(shown + 1); });
      const resetBtn = btn("Restart", () => { stop(); setShown(0); });
      const scrub = h("input", { type: "range", min: "0", max: "0", step: "1", value: "0", "aria-label": "Dry-run position", "data-no-remember": "", class: "rc-scrub" });
      scrub.addEventListener("input", () => { stop(); setShown(+scrub.value); });
      const speedSel = F.select("300", SPEEDS.map((s) => ({ value: String(s[1]), label: s[0] })), () => { if (timer) { stop(); play(); } });
      speedSel.setAttribute("aria-label", "Dry-run speed"); speedSel.setAttribute("data-no-remember", "");
      const status = h("p", { class: "rc-status", "aria-live": "polite" }, "Ready.");
      player.appendChild(h("div", { class: "result-actions" }, playBtn, backBtn, stepBtn, resetBtn, F.field("Speed", speedSel)));
      player.appendChild(scrub);
      player.appendChild(status);
      function play() {
        if (!res || !res.commands.length) return;
        if (shown >= res.commands.length) setShown(0);
        playBtn.textContent = "Pause";
        timer = setInterval(() => { if (shown >= res.commands.length) { stop(); return; } setShown(shown + 1); }, +speedSel.value || 300);
      }
      function stop() { if (timer) { clearInterval(timer); timer = null; } playBtn.textContent = "Play"; }
      function setShown(n) {
        const max = res ? res.commands.length : 0;
        n = Math.max(0, Math.min(max, n));
        const prev = shown; shown = n; scrub.value = String(n);
        paint(n, n !== prev + 1);
        if (n >= max && timer) stop();
      }

      const key = (slot, well) => slot + "|" + well;
      function wellCls(slot, well) {
        const e = res && res.deck.slots[slot], def = e && R.LABWARE[e.lw];
        if (!def) return "rc-well";
        const k = key(slot, well);
        return "rc-well" + (def.kind === "tips" ? " rc-tip" : "") + (def.kind === "tubes" ? " rc-tube" : "") + (e.contents && e.contents[well] ? " rc-has" : "")
          + (dyn.used.has(k) ? " is-used" : "") + (dyn.filled.has(k) ? " is-filled" : "");
      }
      function setWell(slot, well) { const n = wellEls[slot] && wellEls[slot][well]; if (n) n.setAttribute("class", wellCls(slot, well) + (n.classList.contains("rc-trough") ? " rc-trough" : "")); }
      function apply(c) {
        if (c.type === "pickup" && c.slot) { dyn.used.add(key(c.slot, c.well)); setWell(c.slot, c.well); }
        else if (c.type === "dispense") { dyn.filled.add(key(c.slot, c.well)); setWell(c.slot, c.well); }
      }
      function paint(n, rebuild) {
        if (!res) return;
        lastActive.forEach(([node, cls]) => node.classList.remove(cls)); lastActive = [];
        if (rebuild) {
          const old = [...dyn.used].map((k) => k.split("|")).concat([...dyn.filled].map((k) => k.split("|")));
          dyn.used.clear(); dyn.filled.clear();
          for (let i = 0; i < n; i++) apply(res.commands[i]);
          old.forEach((p) => setWell(p[0], p[1]));
          dyn.used.forEach((k) => { const p = k.split("|"); setWell(p[0], p[1]); });
          dyn.filled.forEach((k) => { const p = k.split("|"); setWell(p[0], p[1]); });
        } else if (n > 0) apply(res.commands[n - 1]);
        const c = n > 0 ? res.commands[n - 1] : null;
        const mark = (node, cls) => { if (node) { node.classList.add(cls); lastActive.push([node, cls]); } };
        let target = null;
        if (c) {
          const slot = c.slot, p = slot && c.well ? pos[key(slot, c.well)] : null;
          if (c.type === "aspirate") { mark(slotEls[slot], "act-src"); mark(wellEls[slot] && wellEls[slot][c.well], "act-src"); }
          else if (c.type === "dispense" || c.type === "mix") { mark(slotEls[slot], "act-dst"); mark(wellEls[slot] && wellEls[slot][c.well], "act-dst"); }
          else if (c.type === "pickup") { mark(slotEls[slot], "act-tip"); mark(wellEls[slot] && wellEls[slot][c.well], "act-tip"); }
          else if (c.type === "magnet" && c.slot) mark(slotEls[slot], "act-mag");
          if (p) target = { p, label: c.pipette ? c.pipette.toUpperCase() : "" };
        }
        if (headEl) {
          if (target) {
            headEl.style.opacity = "1"; headEl.style.transform = "translate(" + target.p.x + "px," + target.p.y + "px)";
            headEl.querySelector("text").textContent = target.label;
          } else headEl.style.opacity = c ? headEl.style.opacity : "0";
        }
        const total = res.commands.length;
        status.textContent = n === 0 ? (total ? "Ready: " + total + " robot commands. Press Play or Step." : "Nothing to run yet.") : "Step " + n + " of " + total + (c && c.row ? " (worklist row " + c.row + ")" : "") + ": " + c.text;
      }

      // ---- script and summary ----
      function renderScript() {
        scriptHost.textContent = "";
        if (!res) return;
        const fmtId = st.format === "pylabrobot" ? "pylabrobot" : "opentrons";
        const tp = thermoOf();
        const g = R.generate(res, fmtId, { comments: st.comments !== false, title: protoTitle || "Xook robot protocol", thermo: tp });
        const tcRow = tp ? h("p", { class: "fig-hint rc-thermo" }, "Thermocycler Module step: lid " + tp.lid + " \u00b0C, " + tp.stages.length + " stage" + (tp.stages.length === 1 ? "" : "s") + ", run time " + XK.thermo.hms(XK.thermo.timeline(tp).totalSec) + ". The module covers " + (st.deck === "flex" ? "slots A1 and B1" : "slots 7, 8, 10 and 11") + ", so Auto-layout keeps them free. ",
          btn("Remove thermocycler step", () => { st.thermo = null; store.touch(); renderScript(); }, "btn-ghost", "Leave the thermal profile out of the script")) : null;
        const pre = h("pre", { class: "lh-script rc-script", tabindex: "0" });
        const copy = btn("Copy script", async () => {
          try { await navigator.clipboard.writeText(pre.textContent); XK.toast("Script copied"); } catch (e) { XK.toast("Copy blocked by the browser: select the script and copy it by hand"); }
        });
        const dl = btn("Download .py", () => XK.data.download(fmtId === "pylabrobot" ? "xook-pylabrobot-protocol.py" : "xook-opentrons-protocol.py", g.text, "text/x-python;charset=utf-8"));
        const wl = btn("Worklist (.csv)", () => XK.data.download("xook-robot-worklist.csv", R.rowsToCsv(R.parseWorklistText(table.value).rows), "text/csv;charset=utf-8"));
        const bridge = btn("Send to Hardware Bridge", () => XK.sendTo("hardware-bridge", { kind: "robot-script", language: "python", format: fmtId,
          title: protoTitle || "Xook robot protocol", filename: fmtId === "pylabrobot" ? "xook-pylabrobot-protocol.py" : "xook-opentrons-protocol.py", text: g.text,
          totalUl: res && res.summary ? res.summary.totalUl : null, units: { totalUl: { dim: "volume", unit: "\u00b5L" } } }), "btn-primary btn-arrow",
          "Open the Hardware Bridge with this script, ready for a dry-run preview and a send to a local companion");
        const wj = btn("Worklist (.json)", () => XK.data.download("xook-robot-worklist.json", R.worklistJson(R.parseWorklistText(table.value).rows, st.deckText, { version: XK.version, deck: st.deck }), "application/json;charset=utf-8"));
        if (g.error) { pre.textContent = g.error; copy.disabled = dl.disabled = bridge.disabled = true; } else pre.textContent = g.text;
        const lines = g.text ? g.text.split("\n").length - 1 : 0;
        scriptHost.appendChild(h("section", { class: "card" }, h("h2", { class: "card-title" }, "Script"),
          h("div", { class: "fig-opts" }, F.field("Format", fmtSel), commentsBox), tcRow,
          h("p", { class: "tally-actions" }, copy, dl, wl, wj, bridge),
          h("p", { class: "hint" }, g.error ? g.error : (fmtId === "pylabrobot"
            ? lines + " lines. Replace OT_ROBOT_IP with your robot's address; the script is written for PyLabRobot 0.2 and an OT-2. Magnet and pause steps wait for you to press Enter."
            : lines + " lines for " + R.DECKS[st.deck].robotType + ", apiLevel " + R.API_LEVEL + ". Check it with opentrons_simulate before the robot runs it.")),
          pre));
      }
      const mins = (s) => (s >= 3600 ? (s / 3600).toFixed(1) + " h" : s >= 60 ? Math.round(s / 60) + " min" : s + " s");
      function table2(head, rows) {
        return h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, head.map((c) => h("th", null, c)))),
          h("tbody", null, rows.map((r) => h("tr", null, r.map((c) => h("td", null, c)))))));
      }
      function renderSummary() {
        summaryHost.textContent = ""; formulaHost.textContent = "";
        if (!res) return;
        const s = res.summary;
        if (!s.commands) return;
        const tipRows = s.tips.map((t) => [t.label, String(t.used), String(t.racksOnDeck), t.racksNeeded > t.racksOnDeck ? "Add " + (t.racksNeeded - t.racksOnDeck) + " rack(s)" : t.left + " tips left"]);
        const rows = [["Transfers", String(s.transfers)], ["Liquid moved", R.fmt(+s.totalUl.toFixed(1)) + " \u00b5L"], ["Tips used", String(s.tipsTotal)], ["Robot commands", String(s.commands)],
          ["Rough run time", "\u2248 " + mins(s.estSeconds) + " (guide only)"]];
        summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Protocol summary"), h("dl", { class: "rows" }, rows.map(([a, b]) => [h("dt", null, a), h("dd", null, b)]))));
        if (tipRows.length) summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Tip consumption"), table2(["Tip rack", "Tips used", "Racks on deck", "Status"], tipRows)));
        if (s.reagents.length) {
          summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Reagents to load"),
            table2(["Source", "Contents", "Drawn (\u00b5L)", "Loaded / advice"], s.reagents.slice(0, 40).map((r) => [r.role + " " + r.well, r.label || "", R.fmt(+r.totalUl.toFixed(1)), r.loadUl != null ? R.fmt(r.loadUl) + " \u00b5L loaded" : r.hint || ""]))));
        }
        const text = R.logLine(res, { format: st.format, title: protoTitle });
        const bar = XK.formulaBar(text);
        if (bar) formulaHost.appendChild(bar);
      }
      function renderAlerts() {
        alertHost.textContent = "";
        if (!res) return;
        const items = res.errors.map((e) => ({ level: "err", text: e.text })).concat(res.warnings.map((w) => w.text));
        // Boundary guardrail: transfers under 0.5 uL, unless the pipette-minimum warning above already says so.
        if (XK.guard && !items.some((t) => typeof t === "string" && /minimum of the/.test(t))) {
          const g = XK.guard.smallTransfers(R.parseWorklistText(table.value).rows.filter((r) => /^transfer$/i.test(r.Action || "transfer")).map((r) => parseFloat(r.Volume_uL)));
          if (g) items.push(g.text);
        }
        const shownItems = items.slice(0, 14);
        if (items.length > 14) shownItems.push("\u2026and " + (items.length - 14) + " more.");
        const box = XK.benchAlerts(shownItems);
        if (box) alertHost.appendChild(box);
      }

      function run() {
        stop();
        const parsedRows = R.parseWorklistText(table.value);
        res = R.compile(parsedRows.rows, { deck: st.deck, deckText: st.deckText, left: st.left, right: st.right, tipMode: st.tipMode, liquid: R.readLiquidClasses(), liquidDefault: liquidDefault() });
        parsedRows.errors.forEach((t) => res.errors.push({ row: 0, text: t }));
        shown = 0; scrub.max = String(res.commands.length); scrub.value = "0";
        dyn.used.clear(); dyn.filled.clear(); lastActive = [];
        drawDeck();
        noteHost.textContent = layoutInfo || "";
        renderAlerts(); renderSummary(); renderScript();
        paint(0, true);
        playBtn.disabled = backBtn.disabled = stepBtn.disabled = resetBtn.disabled = scrub.disabled = !res.commands.length;
        // keep the deck-text box and the dropdowns in step with what was parsed
        if (document.activeElement !== deckBox) deckBox.value = st.deckText || "";
      }

      // ---- layout of the page ----
      const row = (...c) => h("div", { class: "fig-opts" }, c);
      const sendHost = h("div");
      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            h("h2", { class: "card-title" }, "Robot and pipettes"),
            row(F.field("Robot deck", deckSel), F.field("Tip handling", tipSel)),
            row(F.field("Left pipette", leftSel), F.field("Right pipette", rightSel)),
            row(F.field("Liquid class for rows without one", lcSel)),
            h("p", { class: "fig-hint" }, "Tuned flow rates, air gaps and delays come from the Liquid class tuner (Apply to Robot Compiler). A Liquid_Class value in the worklist overrides this.")),
          h("section", { class: "card fig-data" },
            h("h2", { class: "card-title" }, "Worklist"),
            h("p", { class: "tally-actions" }, btn("Serial dilution", () => template("serial-dilution"), null, "96-well 2-fold serial dilution"), btn("PCR master mix", () => template("pcr-mastermix"), null, "Master mix and template into 24 wells"),
              btn("SPRI bead cleanup", () => template("spri-cleanup"), null, "0.8X cleanup of 8 samples on a Magnetic Module"), btn("Open file\u2026", () => fileIn.click(), null, "A plate map, cherry-pick or bead cleanup JSON, or a worklist CSV"), fileIn),
            h("p", { class: "fig-hint" }, "One row per action. Transfer rows move liquid; Action can also be delay (with Seconds), magnet_on, magnet_off, pause or comment. Labware is named by the name on its deck slot."),
            table.el,
            h("p", { class: "tally-actions" }, btn("Clear worklist", () => { table.value = ""; st.worklist = ""; protoTitle = ""; st.title = ""; layoutInfo = ""; store.touch(); run(); }))),
          h("section", { class: "card fig-data" },
            h("h2", { class: "card-title" }, "Deck layout"),
            h("p", { class: "tally-actions" }, btn("Auto-layout from worklist", () => autoLayout(false), null, "Place the labware and tip racks the worklist needs"), btn("Import from Tubes", importTubes, null, "Put the tubes saved in Tubes into a rack")),
            inspector,
            h("details", { class: "card method" }, h("summary", null, "Deck layout as text"),
              h("div", { class: "method-body" }, h("p", { class: "fig-hint" }, "One line per slot: slot, labware, optional name, optional well=label:\u00b5L. Edit it here or on the deck."), F.field("Deck layout", deckBox)))),
        ],
        stage: [stage, deckHost, noteHost, player, scopeLine, alertHost, sendHost, formulaHost, summaryHost, scriptHost],
      });

      // ---- a hand-over from the plate map designer or the bead cleanup simulator ----
      const piped = XK.consumePipe("robot-protocol-compiler", root);
      // A tuned liquid class is already saved in storage and picked up by the compiler; the packet only explains where it came from.
      const liquidOnly = !!(piped && piped.payload && piped.payload.kind === "liquid-class");
      if (liquidOnly) XK.toast("Liquid class \u201c" + piped.payload.name + "\u201d is the default profile.");
      // A thermal profile adds a Thermocycler Module block to the script and leaves the worklist alone.
      const thermoOnly = !!(piped && piped.payload && piped.payload.kind === "thermal-profile");
      if (thermoOnly) {
        const prof = XK.thermo.fromPipe(piped.payload);
        if (prof) { st.thermo = prof; store.touch(); } else XK.toast("That thermal profile could not be read.");
      }
      if (piped && !liquidOnly && !thermoOnly) {
        const p = R.fromPipe(piped.payload);
        if (p.error || !p.rows.length) XK.toast(p.error || "That hand-over held no worklist rows.");
        else {
          table.value = R.rowsToText(p.rows); st.worklist = table.value; protoTitle = p.title || ""; st.title = protoTitle;
          const j = piped.payload && piped.payload.json;
          const f = j && j.schema === "xook.bead-cleanup-steps/1" ? R.fromBeadCleanupDeck(j, st.deck) : null;
          if (f) { setDeckText(f.deckText); st.left = f.left; st.right = f.right; layoutInfo = f.notes.join(" "); }
          else {
            const a = R.autoDeck(p.rows, { deck: st.deck, reserve: reserved(), loads: (p.meta && p.meta.sources || []).map((s) => ({ labware: s.labware, well: s.well, label: s.reagent, volUl: s.loadUl })) });
            setDeckText(a.deckText); st.left = a.left; st.right = a.right; layoutInfo = a.notes.join(" ");
          }
          syncPipettes(); leftSel.value = st.left; rightSel.value = st.right; st.left = leftSel.value; st.right = rightSel.value; store.touch();
        }
      } else if (!st.worklist && !st.deckText) {
        // First visit: start from the serial dilution so the deck is not empty.
        const t = R.TEMPLATES["serial-dilution"].build(st.deck, {}, {});
        table.value = R.rowsToText(t.rows); st.worklist = table.value; setDeckText(t.deckText); st.left = t.left; st.right = t.right; protoTitle = t.title; st.title = t.title; layoutInfo = t.notes.join(" ");
        syncPipettes(); leftSel.value = st.left; rightSel.value = st.right; st.left = leftSel.value; st.right = rightSel.value; store.touch();
      }
      drawInspector();
      run();

      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's compiled"),
        h("div", { class: "method-body", html:
          "<p><b>Worklist to commands.</b> Each transfer row becomes pick up tip, aspirate, dispense and an optional mix. A volume above the pipette&rsquo;s maximum is split into equal passes; a volume below its minimum is flagged. "
          + "Of the two mounted pipettes, the smaller one whose range holds the volume is used. Tips are taken from the rack in the order an Opentrons robot uses them (A1, B1 &hellip; H1, A2 &hellip;).</p>"
          + "<p><b>Tip handling.</b> The default changes the tip when the source well changes or a transfer includes mixing; <i>every transfer</i> changes it each time, and <i>one tip per pipette</i> never does. Tips are dropped before every wait, magnet or pause step.</p>"
          + "<p><b>Checks.</b> Labware names, wells, pipette ranges, tip supply, the volume asked of a source well that has a declared volume, and well capacity are checked. Mix volume is about half of what the well should hold, kept inside the pipette range.</p>"
          + "<p><b>Scripts.</b> The Opentrons script uses Protocol API " + R.API_LEVEL + " and has been run through the Opentrons simulator for the OT-2 and the Flex. The PyLabRobot script targets an OT-2 with PyLabRobot 0.2, models tubes as simple tubes, and uses a similar PyLabRobot plate where no exact match exists, so check the resource names against your labware.</p>"
          + "<p>Scope: this checks the arithmetic and the sequence, not the physics. Liquid classes, calibration, labware offsets and tip clearance are the robot software&rsquo;s job; always run the vendor simulation and a water test before using real reagents.</p>" })));
    },
  });
})(window.XK);
