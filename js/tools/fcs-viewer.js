/* FCS workbench: open .fcs files, gate them on one canvas, and report counts and MFI for every tube.
 *
 * Layout: a horizontal strip of sample tubes, a breadcrumb trail of the gating path, one plot, and a
 * batch table. A gate drawn on the active tube is a template: it is evaluated on every loaded tube that
 * has the same detectors. Counts, percentages and MFI are computed on every event; the plot shows at
 * most 25,000 events, picked deterministically. Everything is read and computed in this browser.
 */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const NS = "http://www.w3.org/2000/svg";
  const sv = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs || {}) if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, String(attrs[k]));
    if (text !== undefined) n.textContent = String(text);
    return n;
  };
  const ROLES = [["sample", "Sample"], ["fmo", "FMO / isotype control"], ["single", "Single-stain control"], ["unstained", "Unstained control"]];
  const TUBE_COLOURS = ["#2b6cb0", "#d9534f", "#2e9e6b", "#8e5bd0", "#d98a1f", "#1b9aaa", "#7a7f87", "#c2457c"];
  const W = 640, H = 560, M = { l: 74, t: 22, r: 22, b: 66 };
  const PW = W - M.l - M.r, PH = H - M.t - M.b;

  XK.registerTool({
    id: "fcs-viewer", title: "FCS flow cytometry analyzer", symbol: "Fc", category: "Data & plots",
    needs: ["plot", "figui", "grid", "fcs", "fcsgate"],
    remember: false,
    summary: "Open .fcs files in your browser, gate them across tubes, compensate and report counts, % parent and MFI.",
    keywords: "fcs flow cytometry analyzer viewer gating gate polygon quadrant singlets doublets pbmc facs compensation spillover single stain fmo mfi median fluorescence cv asinh biexponential scatter pseudocolor density contour histogram overlay annexin propidium iodide immunophenotyping time qc batch statistics",
    render(root) {
      const F = XK.figui, P = XK.fcs, G = XK.fcsGate;
      const state = {
        tubes: [], active: -1, nextId: 1, gates: [], activeGate: null, gateSeq: 0,
        xName: "", yName: "", mode: "pseudocolor", norm: "mode", globalCof: 150,
        kind: {}, cof: {}, comp: false, compSource: "embedded", custom: null, customNote: "",
        mfi: "", tool: "none", draft: null, metric: "pctParent", unit: "",
      };
      let svgEl = null, lastRows = [], statsStamp = 0;
      const cache = new Map();   // tube id -> {key, columns}
      const maskCache = new Map();

      // ---------- small helpers ----------
      const btn = (label, fn, cls, title) => { const b = h("button", { type: "button", class: "btn" + (cls ? " " + cls : ""), title: title || null }, label); b.addEventListener("click", fn); return b; };
      const toast = (m) => { if (XK.toast) XK.toast(m); };
      const errorEl = h("p", { class: "fig-error", role: "alert" });
      const statusEl = h("p", { class: "hint" });
      const activeTube = () => state.tubes[state.active] || null;
      const chanIndex = (ds, name) => ds.channels.findIndex((c) => c.name === name);
      const defaultKind = (c) => (c.isScatter || c.isTime ? "linear" : "asinh");
      const kindOf = (c) => state.kind[c.name] || defaultKind(c);
      const cofOf = (c) => state.cof[c.name] > 0 ? state.cof[c.name] : state.globalCof;
      const spec = (c) => ({ kind: kindOf(c), cof: cofOf(c) });

      // ---------- columns (raw or compensated) per tube ----------
      function compMatrix(t) {
        if (!state.comp) return null;
        if (state.compSource === "embedded") return t.ds.spill;
        return state.custom;
      }
      function columnsOf(t) {
        const m = compMatrix(t);
        const key = m ? JSON.stringify(m.names) + String(m.matrix.length) + state.compSource + (state.custom ? state.customNote : "") : "raw";
        const hit = cache.get(t.id);
        if (hit && hit.key === key) return hit;
        let columns = t.ds.columns, applied = false, reason = "";
        if (m) {
          const r = P.compensate(t.ds.columns, t.ds.channels, m);
          columns = r.columns; applied = r.applied; reason = r.reason || "";
        } else if (state.comp) reason = "this tube carries no spillover matrix";
        const entry = { key, columns, applied, reason };
        cache.set(t.id, entry);
        return entry;
      }
      const invalidate = () => { maskCache.clear(); };

      // ---------- masks ----------
      function masksFor(t) {
        const c = columnsOf(t);
        const key = t.id + "|" + c.key + "|" + JSON.stringify(state.gates);
        const hit = maskCache.get(t.id);
        if (hit && hit.key === key) return hit.masks;
        const masks = G.gateMasks(state.gates, c.columns, t.ds.channels, t.ds.count);
        maskCache.set(t.id, { key, masks });
        return masks;
      }
      const popMask = (t, gateId) => (gateId ? masksFor(t).get(gateId).mask : null);

      // ---------- file input ----------
      function addTube(ds, name, role) {
        const t = { id: "t" + state.nextId++, name: name || ds.name || "tube", ds, role: role || "sample", stain: -1, notes: ds.warnings || [] };
        state.tubes.push(t);
        if (state.active < 0) state.active = 0;
        return t;
      }
      function readFiles(files) {
        errorEl.textContent = "";
        const list = Array.from(files || []);
        if (!list.length) return;
        let left = list.length;
        const done = () => { if (--left === 0) { afterTubes(); } };
        for (const f of list) {
          if (!/\.(fcs|lmd)$/i.test(f.name) && f.type && !/octet|fcs/.test(f.type)) { errorEl.textContent += "Skipped " + f.name + ": not an .fcs file. "; done(); continue; }
          const r = new FileReader();
          r.onload = () => {
            try {
              const ds = P.parse(r.result);
              addTube(ds, f.name.replace(/\.[^.]+$/, ""), "sample");
            } catch (e) { errorEl.textContent += f.name + ": " + e.message + " "; }
            done();
          };
          r.onerror = () => { errorEl.textContent += "The browser could not read " + f.name + ". "; done(); };
          r.readAsArrayBuffer(f);
        }
      }
      function loadDemo(id) {
        const d = G.demoDatasets()[id];
        state.tubes = []; state.active = -1; state.gates = []; state.activeGate = null; state.nextId = 1; state.gateSeq = 0;
        state.custom = null; cache.clear(); invalidate();
        d.tubes.forEach((t) => addTube(t.ds, t.name, t.role));
        state.comp = !!state.tubes[0].ds.spill;
        compBox.querySelector("input").checked = state.comp;
        state.demoNote = d.note;
        afterTubes(true);
      }
      function afterTubes(fresh) {
        const t = activeTube();
        if (!t) return;
        const names = t.ds.channels.map((c) => c.name);
        if (fresh || !names.includes(state.xName)) {
          const fsc = names.find((n) => /^FSC[-_ ]?A$/i.test(n)) || names[0];
          const ssc = names.find((n) => /^SSC[-_ ]?A$/i.test(n)) || names[1] || names[0];
          state.xName = fsc; state.yName = ssc;
        }
        if (!names.includes(state.mfi)) state.mfi = (t.ds.channels.find((c) => !c.isScatter && !c.isTime) || t.ds.channels[0]).name;
        fillSelects();
        refreshAll();
      }

      // ---------- controls ----------
      const fileIn = h("input", { type: "file", accept: ".fcs,.lmd", multiple: "multiple", class: "fcs-file" });
      fileIn.setAttribute("data-no-remember", "1");
      fileIn.addEventListener("change", () => { readFiles(fileIn.files); fileIn.value = ""; });
      const drop = h("div", { class: "ab1-drop fcs-drop" }, h("b", null, "Drop one or more .fcs files here"),
        h("span", null, "FCS 2.0, 3.0 and 3.1. Read in this browser and never sent anywhere."), fileIn);
      ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("is-over"); }));
      ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("is-over"); }));
      drop.addEventListener("drop", (e) => { if (e.dataTransfer && e.dataTransfer.files) readFiles(e.dataTransfer.files); });

      const sel = (value, opts, fn) => { const s = F.select(value, opts, fn); return s; };
      const xSel = sel("", [], () => { state.xName = xSel.value; syncKinds(); redraw(); });
      const ySel = sel("", [], () => { state.yName = ySel.value; syncKinds(); redraw(); });
      const modeSel = sel("pseudocolor", [{ value: "pseudocolor", label: "Pseudocolor density" }, { value: "contour", label: "Contour" }, { value: "hist", label: "Overlaid histogram (all tubes)" }], () => { state.mode = modeSel.value; redraw(); });
      const KIND_OPTS = [{ value: "linear", label: "Linear" }, { value: "log10", label: "Log10" }, { value: "asinh", label: "asinh(x / cofactor)" }];
      const xKind = sel("asinh", KIND_OPTS, () => { const c = chanOf(state.xName); if (c) state.kind[c.name] = xKind.value; redraw(); });
      const yKind = sel("asinh", KIND_OPTS, () => { const c = chanOf(state.yName); if (c) state.kind[c.name] = yKind.value; redraw(); });
      const numIn = (value, ph, fn) => { const i = F.textInput(value, ph, fn); i.inputMode = "decimal"; return i; };
      const gCof = numIn("150", "150", () => { const v = Number(gCof.value); if (v > 0) { state.globalCof = v; redraw(true); } });
      const xCof = numIn("", "global", () => { const c = chanOf(state.xName), v = Number(xCof.value); if (c) { if (v > 0) state.cof[c.name] = v; else delete state.cof[c.name]; redraw(true); } });
      const yCof = numIn("", "global", () => { const c = chanOf(state.yName), v = Number(yCof.value); if (c) { if (v > 0) state.cof[c.name] = v; else delete state.cof[c.name]; redraw(true); } });
      const normSel = sel("mode", [{ value: "mode", label: "Normalised to mode" }, { value: "area", label: "Normalised to unit area" }], () => { state.norm = normSel.value; redraw(); });
      const mfiSel = sel("", [], () => { state.mfi = mfiSel.value; renderStats(); });
      const compBox = F.checkbox("Apply Compensation", false, (e) => { state.comp = e.target.checked; invalidate(); refreshAll(); });
      const compSrc = sel("embedded", [{ value: "embedded", label: "Matrix stored in each file ($SPILLOVER)" }, { value: "custom", label: "Single-stain or imported matrix" }], () => { state.compSource = compSrc.value; invalidate(); refreshAll(); });
      const chanOf = (name) => { const t = activeTube(); return t ? t.ds.channels.find((c) => c.name === name) : null; };
      function chanOptions() { const t = activeTube(); return t ? t.ds.channels.map((c) => ({ value: c.name, label: c.label })) : []; }
      function setOptions(s, opts, value) {
        s.textContent = "";
        opts.forEach((o) => s.appendChild(h("option", { value: o.value }, o.label)));
        if (opts.some((o) => o.value === value)) s.value = value;
      }
      function fillSelects() {
        const o = chanOptions();
        setOptions(xSel, o, state.xName); setOptions(ySel, o, state.yName); setOptions(mfiSel, o, state.mfi);
        syncKinds();
      }
      function syncKinds() {
        const cx = chanOf(state.xName), cy = chanOf(state.yName);
        if (cx) { xKind.value = kindOf(cx); xCof.value = state.cof[cx.name] > 0 ? String(state.cof[cx.name]) : ""; }
        if (cy) { yKind.value = kindOf(cy); yCof.value = state.cof[cy.name] > 0 ? String(state.cof[cy.name]) : ""; }
      }

      // ---------- tube strip ----------
      const strip = h("div", { class: "fcs-strip", role: "tablist", "aria-label": "Sample tubes" });
      const tubeCard = h("div", { class: "card fcs-tubecard" });
      function renderStrip() {
        strip.textContent = "";
        if (!state.tubes.length) { strip.appendChild(h("span", { class: "hint" }, "No tubes yet. Drop .fcs files or load a demo.")); return; }
        state.tubes.forEach((t, i) => {
          const b = h("button", { type: "button", role: "tab", class: "fcs-tube" + (i === state.active ? " is-active" : ""), "aria-selected": i === state.active ? "true" : "false" },
            h("span", { class: "fcs-tube-dot", style: "background:" + TUBE_COLOURS[i % TUBE_COLOURS.length] }),
            h("span", { class: "fcs-tube-name" }, t.name),
            h("span", { class: "fcs-tube-meta" }, t.ds.count.toLocaleString("en-US") + " events \u00b7 " + (ROLES.find((r) => r[0] === t.role) || ROLES[0])[1]));
          b.addEventListener("click", () => { state.active = i; afterTubes(false); });
          strip.appendChild(b);
        });
      }
      function renderTubeCard() {
        tubeCard.textContent = "";
        const t = activeTube();
        if (!t) return;
        const role = sel(t.role, ROLES.map((r) => ({ value: r[0], label: r[1] })), () => { t.role = role.value; if (t.role === "single" && t.stain < 0) t.stain = guessStain(t); invalidate(); renderStrip(); renderTubeCard(); renderComp(); renderStats(); redraw(); });
        const nameIn = F.textInput(t.name, "", () => { t.name = nameIn.value; renderStrip(); });
        const rows = [h("div", { class: "fig-opts" }, F.field("Tube name", nameIn), F.field("Tube role", role))];
        if (t.role === "single") {
          const chs = t.ds.channels.filter((c) => !c.isScatter && !c.isTime);
          const st = sel(t.stain >= 0 ? t.ds.channels[t.stain].name : "", chs.map((c) => ({ value: c.name, label: c.label })), () => { t.stain = chanIndex(t.ds, st.value); renderComp(); });
          rows.push(h("div", { class: "fig-opts" }, F.field("Stained channel", st)));
        }
        const bits = [t.ds.version, t.ds.cytometer, t.ds.date, "byte order " + t.ds.byteOrder, "type " + t.ds.dataType, t.ds.spill ? "$SPILLOVER present (" + t.ds.spill.names.length + " channels)" : "no spillover matrix"].filter(Boolean);
        rows.push(h("p", { class: "fig-hint" }, bits.join(" \u00b7 ")));
        if (t.ds.simulated) rows.push(h("p", { class: "fig-hint" }, "Simulated tube: generated by Xook for practice, not measured on a cytometer and not patient data."));
        const warn = (t.notes || []).concat(columnsOf(t).reason && state.comp ? ["Compensation not applied: " + columnsOf(t).reason + "."] : []);
        if (warn.length) rows.push(h("details", { class: "fcs-notes" }, h("summary", null, warn.length + " note" + (warn.length === 1 ? "" : "s") + " from the reader"), h("ul", null, warn.map((w) => h("li", null, w)))));
        rows.push(h("p", { class: "tally-actions" }, btn("Remove this tube", () => { state.tubes.splice(state.active, 1); cache.delete(t.id); state.active = Math.min(state.active, state.tubes.length - 1); invalidate(); if (state.tubes.length) afterTubes(false); else refreshAll(); })));
        rows.forEach((r) => tubeCard.appendChild(r));
      }
      function guessStain(t) {
        // The stain is most likely the fluorescence channel with the brightest 99th percentile.
        let best = -1, bv = -Infinity;
        t.ds.channels.forEach((c, i) => { if (c.isScatter || c.isTime) return; const v = G.quantile(t.ds.columns[i], null, 0.99); if (v > bv) { bv = v; best = i; } });
        return best;
      }

      // ---------- compensation card ----------
      const compCard = h("div", { class: "card fcs-comp" });
      function renderComp() {
        compCard.textContent = "";
        const singles = state.tubes.filter((t) => t.role === "single");
        const unst = state.tubes.find((t) => t.role === "unstained");
        const out = [h("h3", null, "Compensation"), compBox, F.field("Matrix source", compSrc)];
        out.push(h("p", { class: "fig-hint" }, "Tag tubes as Single-stain control (and one as Unstained control) in the tube panel, then compute a matrix. E_comp = E_raw \u00d7 S\u207b\u00b9 is applied to the linear values."));
        const compute = btn("Compute spillover from " + singles.length + " single-stain tube" + (singles.length === 1 ? "" : "s"), () => {
          errorEl.textContent = "";
          try {
            const chans = state.tubes[0].ds.channels;
            const stains = singles.map((t) => ({ name: t.name, channel: t.stain, columns: columnsRaw(t), count: t.ds.count }));
            if (stains.some((s) => !(s.channel >= 0))) throw new Error("Choose the stained channel for every single-stain tube.");
            const r = G.spilloverFromSingleStains(stains, unst ? { columns: unst.ds.columns, count: unst.ds.count } : null, chans, { cofactor: state.globalCof });
            state.custom = { names: r.names, matrix: r.matrix };
            state.customNote = "computed " + Date.now();
            state.compSource = "custom"; compSrc.value = "custom"; state.comp = true; compBox.querySelector("input").checked = true;
            state.lastSpill = r;
            invalidate(); refreshAll();
          } catch (e) { errorEl.textContent = e.message; }
        }, "btn-primary", "Median of the positive events minus the median of the negative events, per channel, divided by the same difference in the stained channel");
        compute.disabled = singles.length < 1;
        out.push(h("p", { class: "tally-actions" }, compute,
          btn("Export matrix (.json)", () => { const m = state.compSource === "custom" ? state.custom : (activeTube() && activeTube().ds.spill); if (!m) { errorEl.textContent = "There is no matrix to export yet."; return; } XK.data.download("compensation-matrix.json", G.compToJSON(m, { software: "Xook " + (XK.version || "") }), "application/json;charset=utf-8"); }),
          importBtn()));
        const m = state.compSource === "custom" ? state.custom : (activeTube() && activeTube().ds.spill);
        if (m) out.push(matrixTable(m));
        if (state.lastSpill && state.lastSpill.warnings.length) out.push(h("ul", { class: "fig-hint" }, state.lastSpill.warnings.map((w) => h("li", null, w))));
        out.push(h("p", { class: "fig-hint" }, "Scope: a matrix computed from single stains is an estimate. It assumes linear detectors and a bright, well-separated positive in each control, so check it against the matrix stored in the file or from the instrument."));
        out.forEach((o) => compCard.appendChild(o));
      }
      const columnsRaw = (t) => t.ds.columns;
      function importBtn() {
        const f = h("input", { type: "file", accept: ".json,application/json", hidden: "hidden" });
        f.setAttribute("data-no-remember", "1");
        f.addEventListener("change", () => {
          const file = f.files && f.files[0]; if (!file) return;
          const r = new FileReader();
          r.onload = () => { try { state.custom = G.compFromJSON(String(r.result)); state.customNote = "imported " + file.name; state.compSource = "custom"; compSrc.value = "custom"; state.comp = true; compBox.querySelector("input").checked = true; errorEl.textContent = ""; invalidate(); refreshAll(); } catch (e) { errorEl.textContent = e.message; } };
          r.readAsText(file); f.value = "";
        });
        const b = btn("Import matrix (.json)", () => f.click());
        return h("span", null, b, f);
      }
      function matrixTable(m) {
        return h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix" },
          h("thead", null, h("tr", null, h("th", null, "Stain \u2192 detector"), m.names.map((n) => h("th", null, n)))),
          h("tbody", null, m.matrix.map((r, i) => h("tr", null, h("th", null, m.names[i]), r.map((v) => h("td", { style: "font-variant-numeric:tabular-nums" }, (+v.toFixed(4)).toString())))))));
      }

      // ---------- gates ----------
      const gateList = h("div", { class: "fcs-gates" });
      const crumbs = h("nav", { class: "fcs-crumbs", "aria-label": "Gating path" });
      const toolBtns = {};
      const TOOLS = [["rect", "Rectangle"], ["poly", "Polygon"], ["quad", "Quadrant"], ["interval", "Interval (1D)"]];
      const toolRow = h("div", { class: "fcs-tools" });
      TOOLS.forEach(([id, label]) => { toolBtns[id] = btn(label, () => setTool(state.tool === id ? "none" : id), "", "Draw a " + label.toLowerCase() + " gate on the plot"); toolRow.appendChild(toolBtns[id]); });
      function setTool(id) {
        state.tool = id; state.draft = null;
        Object.keys(toolBtns).forEach((k) => toolBtns[k].classList.toggle("is-on", k === id));
        const hint = { rect: "Drag a rectangle on the plot.", poly: "Click vertices; double-click or click the first point to close. Esc cancels.", quad: "Click once to place the quadrant cross.", interval: "Drag along the X axis to mark an interval.", none: "" }[id];
        statusEl.textContent = hint;
        drawOverlay();
      }
      const gid = () => "g" + (++state.gateSeq) + "_" + Math.random().toString(36).slice(2, 6);
      function uniqueName(base) { let n = 1; const names = state.gates.map((g) => g.name); let nm = base; while (names.includes(nm)) nm = base + " " + (++n); return nm; }
      function addGate(g) {
        g.id = g.id || gid();
        g.name = uniqueName(g.name);
        g.parent = state.activeGate;
        state.gates.push(g);
        return g;
      }
      function commitGate(g, keepParent) {
        addGate(g);
        if (!keepParent) state.activeGate = g.id;
        invalidate(); setTool("none"); refreshAll();
      }
      function removeGate(id) {
        const kill = new Set([id]);
        let grew = true;
        while (grew) { grew = false; for (const g of state.gates) if (!kill.has(g.id) && kill.has(g.parent)) { kill.add(g.id); grew = true; } }
        const parent = (state.gates.find((g) => g.id === id) || {}).parent || null;
        state.gates = state.gates.filter((g) => !kill.has(g.id));
        if (kill.has(state.activeGate)) state.activeGate = parent;
        invalidate(); refreshAll();
      }
      function renderGateList() {
        gateList.textContent = "";
        if (!state.gates.length) { gateList.appendChild(h("p", { class: "fig-hint" }, "No gates yet. Use Quick-Suggest Starter Gates or pick a drawing tool.")); return; }
        const depth = (g) => { let d = 0, p = g; while (p && p.parent && d < 20) { p = state.gates.find((x) => x.id === p.parent); d++; } return d; };
        const order = [];
        const walk = (pid) => state.gates.filter((g) => (g.parent || null) === pid).forEach((g) => { order.push(g); walk(g.id); });
        walk(null);
        for (const g of order) {
          const nm = F.textInput(g.name, "", () => { g.name = nm.value || g.name; invalidate(); renderCrumbs(); renderStats(); drawOverlay(); });
          nm.setAttribute("aria-label", "Name of gate " + g.name);
          const row = h("div", { class: "fcs-gate" + (g.id === state.activeGate ? " is-active" : ""), style: "margin-left:" + depth(g) * 14 + "px" },
            btn("\u25B8", () => { state.activeGate = g.id; refreshAll(); }, "fcs-gate-go", "Show only the events inside this gate"), nm,
            h("span", { class: "fcs-gate-type" }, g.type === "time" ? "Time QC" : g.type),
            btn("\u00d7", () => removeGate(g.id), "fcs-gate-del", "Delete this gate and its children"));
          gateList.appendChild(row);
        }
        gateList.appendChild(h("p", { class: "fig-hint" }, "New gates are drawn inside the selected population (\u25B8)."));
      }
      function renderCrumbs() {
        crumbs.textContent = "";
        const t = activeTube();
        if (!t) return;
        const items = G.breadcrumb(state.gates, state.activeGate, masksFor(t), t.ds.count);
        items.forEach((it, i) => {
          if (i) crumbs.appendChild(h("span", { class: "fcs-crumb-sep", "aria-hidden": "true" }, "\u2192"));
          const label = it.name + " (" + (isFinite(it.pct) ? (it.pct >= 99.995 ? "100" : it.pct.toFixed(1)) : "n/a") + "%)";
          const b = h("button", { type: "button", class: "fcs-crumb" + (it.id === state.activeGate ? " is-current" : ""), "aria-current": it.id === state.activeGate ? "step" : null }, label);
          b.addEventListener("click", () => { state.activeGate = it.id; refreshAll(); });
          crumbs.appendChild(b);
        });
      }
      const starterBtn = btn("Quick-Suggest Starter Gates", () => {
        errorEl.textContent = "";
        const t = activeTube(); if (!t) { errorEl.textContent = "Open a tube first."; return; }
        const s = G.starterGates(columnsOf(t).columns, t.ds.channels, t.ds.count);
        if (!s.gates.length) { errorEl.textContent = s.notes.join(" "); return; }
        state.gates = state.gates.filter((g) => !/^g_(cells|singlets)$/.test(g.id)).concat(s.gates);
        state.activeGate = s.gates[s.gates.length - 1].id;
        const c = chanOf(s.gates[0].x), d = chanOf(s.gates[0].y);
        if (c) state.kind[c.name] = "linear";
        if (d) state.kind[d.name] = "linear";
        const sg = s.gates[s.gates.length - 1];
        state.xName = sg.x; state.yName = sg.y;
        invalidate(); fillSelects(); refreshAll();
        statusEl.textContent = "Starter gates are a first guess scaled to this file. Adjust them by eye: drag a new gate over them or delete and redraw. " + s.notes.join(" ");
      }, "btn-primary", "Scaffold Cells (FSC-A / SSC-A) and Singlets (FSC-A / FSC-H) gates in one click");
      const timeBtn = btn("Time QC gate", () => {
        errorEl.textContent = "";
        const t = activeTube(); if (!t) return;
        const ti = t.ds.channels.findIndex((c) => c.isTime);
        if (ti < 0) { errorEl.textContent = "This file has no Time channel."; return; }
        const s = G.suggestTimeGate(columnsOf(t).columns[ti], 50);
        if (!s) { errorEl.textContent = "The Time channel is too short to judge."; return; }
        if (!s.cut) { statusEl.textContent = "Event rate is steady across the whole acquisition, so no Time gate was added."; return; }
        const tc = t.ds.channels[ti];
        const prevParent = state.activeGate;
        state.activeGate = null;
        const g = addGate({ name: "Time QC", type: "time", x: tc.name, tx: { kind: "linear", cof: 150 }, interval: { lo: s.lo, hi: s.hi } });
        void prevParent;
        state.activeGate = g.id;
        invalidate(); refreshAll();
        statusEl.textContent = "Time QC keeps " + s.keptBins + " of " + s.bins + " time bins whose event rate is within 0.5\u20131.5\u00d7 the median. Check it in the histogram view of the Time channel.";
      }, "", "Keep the longest stretch of the run with a steady event rate, to drop clogs and bubbles");
      const tplExport = btn("Export template (.json)", () => { if (!state.gates.length) { errorEl.textContent = "Draw a gate first."; return; } XK.data.download("fcs-gating-template.json", G.templateToJSON(state.gates, { software: "Xook " + (XK.version || ""), active: state.activeGate }), "application/json;charset=utf-8"); });
      const tplFile = h("input", { type: "file", accept: ".json,application/json", hidden: "hidden" });
      tplFile.setAttribute("data-no-remember", "1");
      tplFile.addEventListener("change", () => {
        const f = tplFile.files && tplFile.files[0]; if (!f) return;
        const r = new FileReader();
        r.onload = () => { try { state.gates = G.templateFromJSON(String(r.result)); state.activeGate = null; errorEl.textContent = ""; invalidate(); refreshAll(); } catch (e) { errorEl.textContent = e.message; } };
        r.readAsText(f); tplFile.value = "";
      });
      const tplImport = btn("Import template (.json)", () => tplFile.click());

      // ---------- plotting ----------
      const stage = h("div", { class: "fig-stage fcs-stage" });
      const legendEl = h("p", { class: "fig-hint" });

      function axisFor(t, col, c) {
        const sp = spec(c);
        const v = G.axisView(col, sp.kind, sp.cof, c.range);
        return { sp, f: G.transformFn(sp.kind, sp.cof), lo: v[0], hi: v[1], ticks: G.axisTicks(sp.kind, sp.cof, v[0], v[1]) };
      }
      function tickLabel(parent, tk, x, y, anchor) {
        const t = sv("text", { x, y, "text-anchor": anchor, "font-size": 11, fill: "#222", style: "font-variant-numeric: tabular-nums" });
        if (tk.text !== undefined) t.textContent = tk.text;
        else {
          t.appendChild(document.createTextNode((tk.sign < 0 ? "\u2212" : "") + "10"));
          t.appendChild(sv("tspan", { dy: -5, "font-size": 8 }, String(tk.exp)));
        }
        parent.appendChild(t);
      }
      function drawAxes(g, ax, ay, xLabel, yLabel, hist) {
        const X = (v) => M.l + ((v - ax.lo) / (ax.hi - ax.lo)) * PW, Y = (v) => M.t + PH - ((v - ay.lo) / (ay.hi - ay.lo)) * PH;
        g.appendChild(sv("rect", { x: M.l, y: M.t, width: PW, height: PH, fill: "#fff", stroke: "#1a1a1a", "stroke-width": 1 }));
        for (const tk of ax.ticks) {
          const x = X(tk.pos);
          g.appendChild(sv("line", { x1: x, x2: x, y1: M.t + PH, y2: M.t + PH + (tk.major ? 6 : 3), stroke: "#1a1a1a", "stroke-width": 1 }));
          if (tk.major) tickLabel(g, tk, x, M.t + PH + 20, "middle");
        }
        if (!hist) for (const tk of ay.ticks) {
          const y = Y(tk.pos);
          g.appendChild(sv("line", { x1: M.l - (tk.major ? 6 : 3), x2: M.l, y1: y, y2: y, stroke: "#1a1a1a", "stroke-width": 1 }));
          if (tk.major) tickLabel(g, tk, M.l - 9, y + 4, "end");
        }
        g.appendChild(sv("text", { x: M.l + PW / 2, y: H - 14, "text-anchor": "middle", "font-size": 13, fill: "#111" }, xLabel));
        g.appendChild(sv("text", { x: 18, y: M.t + PH / 2, "text-anchor": "middle", "font-size": 13, fill: "#111", transform: "rotate(-90 18 " + (M.t + PH / 2) + ")" }, yLabel));
        return { X, Y };
      }
      const ramp = (t) => "hsl(" + Math.round(240 - 240 * t) + ",85%," + Math.round(52 - 6 * t) + "%)";

      function redraw(rescale) {
        void rescale;
        invalidate();
        draw(); renderCrumbs(); renderStats();
      }
      function refreshAll() {
        renderStrip(); renderTubeCard(); renderComp(); renderGateList(); renderCrumbs(); draw(); renderStats();
      }

      let overlay = null, view = null;
      function draw() {
        stage.textContent = "";
        svgEl = null; view = null;
        const t = activeTube();
        if (!t) {
          stage.appendChild(h("div", { class: "fcs-empty" }, h("p", null, "Open an .fcs file, or start with a simulated demo dataset."),
            h("p", { class: "tally-actions" }, btn("Human PBMC immunophenotyping (simulated)", () => loadDemo("pbmc"), "btn-primary"), btn("Annexin V / PI apoptosis (simulated)", () => loadDemo("apoptosis")))));
          return;
        }
        const cols = columnsOf(t).columns;
        const cx = chanOf(state.xName), cy = chanOf(state.yName);
        if (!cx || !cy) return;
        const xi = chanIndex(t.ds, cx.name), yi = chanIndex(t.ds, cy.name);
        const svg = sv("svg", { xmlns: NS, width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "font-family": "Arial, Helvetica, sans-serif", class: "fcs-plot" });
        svg.appendChild(sv("rect", { width: W, height: H, fill: "#ffffff" }));
        const g = sv("g", {});
        svg.appendChild(g);
        const mask = popMask(t, state.activeGate);
        const popName = state.activeGate ? (state.gates.find((q) => q.id === state.activeGate) || {}).name : "All events";
        const ax = axisFor(t, cols[xi], cx);
        let ay;
        if (state.mode === "hist") {
          ay = { lo: 0, hi: state.norm === "mode" ? 1.08 : 1, ticks: [] };
          const sc = drawAxes(g, ax, { lo: 0, hi: 1, ticks: [] }, cx.label, state.norm === "mode" ? "Normalised to mode" : "Normalised to unit area", true);
          view = { ax, ay: { lo: 0, hi: 1 }, X: sc.X, Y: sc.Y, hist: true };
          const hs = [];
          state.tubes.forEach((q, i) => {
            const qx = chanIndex(q.ds, cx.name); if (qx < 0) return;
            const qm = popMask(q, state.activeGate);
            const hist = G.histogram(columnsOf(q).columns[qx], qm, ax.f, ax.lo, ax.hi, 160, state.norm);
            hs.push({ q, i, hist });
          });
          const top = Math.max.apply(null, hs.map((o) => Math.max.apply(null, Array.from(o.hist)))) || 1;
          view.ay = { lo: 0, hi: top * 1.08 };
          view.Y = (v) => M.t + PH - (v / view.ay.hi) * PH;
          hs.forEach((o) => {
            const d = Array.from(o.hist).map((v, k) => (k ? "L" : "M") + (M.l + ((k + 0.5) / 160) * PW).toFixed(1) + "," + view.Y(v).toFixed(1)).join("");
            g.appendChild(sv("path", { d: d + "L" + (M.l + PW) + "," + (M.t + PH) + "L" + M.l + "," + (M.t + PH) + "Z", fill: TUBE_COLOURS[o.i % TUBE_COLOURS.length], "fill-opacity": o.i === state.active ? 0.22 : 0.1, stroke: "none" }));
            g.appendChild(sv("path", { d, fill: "none", stroke: TUBE_COLOURS[o.i % TUBE_COLOURS.length], "stroke-width": o.i === state.active ? 2 : 1.4 }));
          });
          hs.forEach((o, k) => {
            const lx = M.l + 12, ly = M.t + 16 + k * 15;
            g.appendChild(sv("rect", { x: lx, y: ly - 9, width: 10, height: 10, fill: TUBE_COLOURS[o.i % TUBE_COLOURS.length] }));
            g.appendChild(sv("text", { x: lx + 15, y: ly, "font-size": 11, fill: "#222" }, o.q.name + (o.q.role === "fmo" ? " (FMO)" : "")));
          });
          fmoLines(g, t, cx, null, ax, null, view);
        } else {
          ay = axisFor(t, cols[yi], cy);
          const sc = drawAxes(g, ax, ay, cx.label, cy.label, false);
          view = { ax, ay, X: sc.X, Y: sc.Y };
          const idx = G.subsampleIndices(t.ds.count);
          const xs = [], ys = [];
          for (let k = 0; k < idx.length; k++) {
            const e = idx[k];
            if (mask && !mask[e]) continue;
            const a = ax.f(cols[xi][e]), b = ay.f(cols[yi][e]);
            if (a >= ax.lo && a <= ax.hi && b >= ay.lo && b <= ay.hi) { xs.push(a); ys.push(b); }
          }
          const dens = G.densityGrid(xs, ys, ax.lo, ax.hi, ay.lo, ay.hi, 96, 96);
          if (state.mode === "contour") {
            [0.08, 0.2, 0.4, 0.65, 0.85].forEach((lv, k) => {
              const segs = G.contourSegments(dens, dens.max * lv);
              const d = segs.map((s) => "M" + (M.l + (s[0] / dens.nx) * PW).toFixed(1) + "," + (M.t + PH - (s[1] / dens.ny) * PH).toFixed(1) + "L" + (M.l + (s[2] / dens.nx) * PW).toFixed(1) + "," + (M.t + PH - (s[3] / dens.ny) * PH).toFixed(1)).join("");
              if (d) g.appendChild(sv("path", { d, fill: "none", stroke: ramp(0.15 + k * 0.2), "stroke-width": 1.3, "stroke-linecap": "round" }));
            });
          } else {
            const CLASSES = 22, paths = Array.from({ length: CLASSES }, () => []);
            for (let k = 0; k < xs.length; k++) {
              const gx = Math.min(dens.nx - 1, Math.floor(((xs[k] - ax.lo) / (ax.hi - ax.lo)) * dens.nx)), gy = Math.min(dens.ny - 1, Math.floor(((ys[k] - ay.lo) / (ay.hi - ay.lo)) * dens.ny));
              const c = Math.min(CLASSES - 1, Math.floor(Math.sqrt(dens.grid[gy * dens.nx + gx] / dens.max) * CLASSES));
              paths[c].push("M" + view.X(xs[k]).toFixed(1) + " " + view.Y(ys[k]).toFixed(1) + "h0");
            }
            const dots = sv("g", { "stroke-linecap": "round", "stroke-width": 2.1, fill: "none" });
            paths.forEach((p, c) => { if (p.length) dots.appendChild(sv("path", { d: p.join(""), stroke: ramp(c / (CLASSES - 1)) })); });
            g.appendChild(dots);
          }
          fmoLines(g, t, cx, cy, ax, ay, view);
        }
        drawGates(g, t, cx, cy);
        g.appendChild(sv("text", { x: M.l + PW, y: M.t - 7, "text-anchor": "end", "font-size": 11, fill: "#444" },
          t.name + " \u00b7 " + popName + (state.comp && columnsOf(t).applied ? " \u00b7 compensated" : "")));
        overlay = sv("g", { class: "fcs-overlay" });
        svg.appendChild(overlay);
        const hit = sv("rect", { x: M.l, y: M.t, width: PW, height: PH, fill: "transparent", class: "fcs-hit", style: "cursor:" + (state.tool === "none" ? "default" : "crosshair") });
        svg.appendChild(hit);
        wirePointer(hit, svg);
        svgEl = svg;
        stage.appendChild(svg);
        const shown = Math.min(t.ds.count, G.SUBSAMPLE_ABOVE);
        legendEl.textContent = t.ds.count > G.SUBSAMPLE_ABOVE
          ? "Drawing " + shown.toLocaleString("en-US") + " of " + t.ds.count.toLocaleString("en-US") + " events (an even subsample). Counts, percentages and MFI use every event."
          : "All " + t.ds.count.toLocaleString("en-US") + " events are drawn.";
      }

      /** FMO ghost: the 99th percentile of the FMO tube (inside the same gate path) as a dashed line, plus a faint contour. */
      function fmoLines(g, t, cx, cy, ax, ay, v) {
        const fmo = state.tubes.find((q) => q.role === "fmo");
        if (!fmo || fmo === t) return;
        const fx = chanIndex(fmo.ds, cx.name), fy = cy ? chanIndex(fmo.ds, cy.name) : -1;
        if (fx < 0 || (cy && fy < 0)) return;
        const fcols = columnsOf(fmo).columns;
        let fm = popMask(fmo, state.activeGate), n = 0;
        if (fm) for (let i = 0; i < fm.length; i++) n += fm[i];
        if (fm && n < 100) fm = null;
        const line = (x1, y1, x2, y2) => g.appendChild(sv("line", { x1, y1, x2, y2, stroke: "#c23b3b", "stroke-width": 1.4, "stroke-dasharray": "6 4" }));
        const tx = ax.f(G.quantile(fcols[fx], fm, 0.99));
        if (tx >= ax.lo && tx <= ax.hi) { line(v.X(tx), M.t, v.X(tx), M.t + PH); g.appendChild(sv("text", { x: v.X(tx) + 4, y: M.t + PH - 6, "font-size": 10, fill: "#c23b3b" }, "FMO 99th")); }
        if (cy) {
          const ty = ay.f(G.quantile(fcols[fy], fm, 0.99));
          if (ty >= ay.lo && ty <= ay.hi) { line(M.l, v.Y(ty), M.l + PW, v.Y(ty)); g.appendChild(sv("text", { x: M.l + 4, y: v.Y(ty) - 4, "font-size": 10, fill: "#c23b3b" }, "FMO 99th")); }
          if (state.mode !== "hist") {
            const idx = G.subsampleIndices(fmo.ds.count), xs = [], ys = [];
            for (let k = 0; k < idx.length; k++) { const e = idx[k]; if (fm && !fm[e]) continue; xs.push(ax.f(fcols[fx][e])); ys.push(ay.f(fcols[fy][e])); }
            const d = G.densityGrid(xs, ys, ax.lo, ax.hi, ay.lo, ay.hi, 64, 64);
            const segs = G.contourSegments(d, d.max * 0.3);
            const path = segs.map((s) => "M" + (M.l + (s[0] / d.nx) * PW).toFixed(1) + "," + (M.t + PH - (s[1] / d.ny) * PH).toFixed(1) + "L" + (M.l + (s[2] / d.nx) * PW).toFixed(1) + "," + (M.t + PH - (s[3] / d.ny) * PH).toFixed(1)).join("");
            if (path) g.appendChild(sv("path", { d: path, fill: "none", stroke: "#888", "stroke-opacity": 0.7, "stroke-width": 1, "stroke-dasharray": "2 3" }));
          }
        }
      }

      /** Gates that are children of the shown population and live on these axes, with their share of the parent. */
      function drawGates(g, t, cx, cy) {
        if (!view) return;
        const masks = masksFor(t);
        const same = (a, b) => a && b && a.kind === b.kind && (a.kind !== "asinh" || Math.abs(a.cof - b.cof) < 1e-9);
        const quads = [];
        for (const q of state.gates) {
          if ((q.parent || null) !== (state.activeGate || null)) continue;
          if (q.x !== cx.name) continue;
          if (view.hist) { if (q.type !== "interval" && q.type !== "time") continue; }
          else if (q.y !== (cy && cy.name)) continue;
          if (!same(q.tx, spec(cx)) || (!view.hist && q.ty && !same(q.ty, spec(cy)))) continue;
          const m = masks.get(q.id);
          const pct = m && m.parentCount ? (m.count / m.parentCount) * 100 : NaN;
          const label = q.name + " " + (isFinite(pct) ? pct.toFixed(1) : "n/a") + "%";
          const stroke = { stroke: "#111", "stroke-width": 1.6, fill: "rgba(20,24,31,0.05)" };
          const X = view.X, Y = view.Y;
          if (q.type === "rect") { g.appendChild(sv("rect", Object.assign({ x: X(q.rect.x0), y: Y(q.rect.y1), width: X(q.rect.x1) - X(q.rect.x0), height: Y(q.rect.y0) - Y(q.rect.y1) }, stroke))); lab(g, label, X(q.rect.x0) + 4, Y(q.rect.y1) + 13); }
          else if (q.type === "poly") { g.appendChild(sv("polygon", Object.assign({ points: q.poly.map((p) => X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1)).join(" ") }, stroke))); lab(g, label, X(q.poly[0][0]) + 4, Y(q.poly[0][1]) - 6); }
          else if (q.type === "interval" || q.type === "time") { g.appendChild(sv("rect", Object.assign({ x: X(q.interval.lo), y: M.t + 4, width: Math.max(1, X(q.interval.hi) - X(q.interval.lo)), height: PH - 4 }, stroke))); lab(g, label, X(q.interval.lo) + 4, M.t + 18); }
          else if (q.type === "quad") quads.push({ q, label });
        }
        if (quads.length) {
          const q0 = quads[0].q;
          g.appendChild(sv("line", { x1: view.X(q0.quad.sx), x2: view.X(q0.quad.sx), y1: M.t, y2: M.t + PH, stroke: "#111", "stroke-width": 1.6 }));
          g.appendChild(sv("line", { x1: M.l, x2: M.l + PW, y1: view.Y(q0.quad.sy), y2: view.Y(q0.quad.sy), stroke: "#111", "stroke-width": 1.6 }));
          for (const o of quads) {
            const n = o.q.quad.q, left = n === 1 || n === 4, top = n === 1 || n === 2;
            g.appendChild(sv("text", { x: left ? M.l + 6 : M.l + PW - 6, y: top ? M.t + 16 : M.t + PH - 8, "text-anchor": left ? "start" : "end", "font-size": 11, fill: "#111", "font-weight": 600, style: "font-variant-numeric: tabular-nums" }, o.label));
          }
        }
      }
      function lab(g, text, x, y) { g.appendChild(sv("text", { x, y, "font-size": 11, fill: "#111", "font-weight": 600, style: "font-variant-numeric: tabular-nums" }, text)); }

      // ---------- pointer handling ----------
      function wirePointer(hit, svg) {
        const toData = (e) => {
          const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
          const m = svg.getScreenCTM(); const p = m ? pt.matrixTransform(m.inverse()) : { x: e.clientX, y: e.clientY };
          const px = Math.min(M.l + PW, Math.max(M.l, p.x)), py = Math.min(M.t + PH, Math.max(M.t, p.y));
          return { px, py, x: view.ax.lo + ((px - M.l) / PW) * (view.ax.hi - view.ax.lo), y: view.hist ? 0 : view.ay.hi - ((py - M.t) / PH) * (view.ay.hi - view.ay.lo) };
        };
        const baseGate = (type) => {
          const cx = chanOf(state.xName), cy = chanOf(state.yName);
          return { type, name: { rect: "Rect", poly: "Polygon", quad: "Q", interval: "Interval" }[type], x: cx.name, y: type === "interval" ? undefined : cy.name, tx: spec(cx), ty: type === "interval" ? undefined : spec(cy) };
        };
        hit.addEventListener("pointerdown", (e) => {
          if (state.tool === "none" || !view) return;
          const p = toData(e);
          if (state.tool === "rect" || state.tool === "interval") { state.draft = { type: state.tool, a: p, b: p }; try { hit.setPointerCapture(e.pointerId); } catch (x) { /* synthetic events */ } drawOverlay(); }
          else if (state.tool === "poly") {
            if (!state.draft) state.draft = { type: "poly", pts: [] };
            const first = state.draft.pts[0];
            if (first && state.draft.pts.length >= 3 && Math.hypot(first.px - p.px, first.py - p.py) < 9) { finishPoly(baseGate); return; }
            state.draft.pts.push(p); state.draft.cur = p; drawOverlay();
          } else if (state.tool === "quad") {
            if (view.hist) { errorEl.textContent = "A quadrant needs two axes. Switch the plot type to pseudocolor or contour."; return; }
            const cx = chanOf(state.xName), cy = chanOf(state.yName);
            const parent = state.activeGate;
            [1, 2, 3, 4].forEach((n) => { const gt = baseGate("quad"); gt.name = ["Q1 (\u2212/+)", "Q2 (+/+)", "Q3 (+/\u2212)", "Q4 (\u2212/\u2212)"][n - 1]; gt.quad = { sx: p.x, sy: p.y, q: n }; gt.tx = spec(cx); gt.ty = spec(cy); addGate(gt); });
            void parent;
            invalidate(); setTool("none"); refreshAll();
          }
        });
        hit.addEventListener("pointermove", (e) => {
          if (!state.draft || !view) return;
          const p = toData(e);
          if (state.draft.type === "poly") state.draft.cur = p; else state.draft.b = p;
          drawOverlay();
        });
        hit.addEventListener("pointerup", (e) => {
          const d = state.draft;
          if (!d || d.type === "poly") return;
          const p = toData(e); d.b = p;
          const x0 = Math.min(d.a.x, d.b.x), x1 = Math.max(d.a.x, d.b.x), y0 = Math.min(d.a.y, d.b.y), y1 = Math.max(d.a.y, d.b.y);
          if (Math.abs(d.a.px - d.b.px) < 4 && (d.type === "interval" || Math.abs(d.a.py - d.b.py) < 4)) { state.draft = null; drawOverlay(); return; }
          const gt = baseGate(d.type);
          if (d.type === "rect") gt.rect = { x0, x1, y0, y1 };
          else gt.interval = { lo: x0, hi: x1 };
          commitGate(gt);
        });
        hit.addEventListener("dblclick", () => { if (state.tool === "poly" && state.draft && state.draft.pts.length >= 3) finishPoly(baseGate); });
      }
      function finishPoly(baseGate) {
        const d = state.draft;
        // The double-click that closes the polygon also fires a click, which added one duplicate vertex.
        const pts = d.pts.filter((p, i) => i === 0 || Math.hypot(p.px - d.pts[i - 1].px, p.py - d.pts[i - 1].py) > 3);
        if (pts.length < 3) { state.draft = null; drawOverlay(); return; }
        const gt = baseGate("poly"); gt.poly = pts.map((p) => [p.x, p.y]);
        commitGate(gt);
      }
      function drawOverlay() {
        if (!overlay) return;
        overlay.textContent = "";
        const d = state.draft;
        if (!d || !view) return;
        const st = { stroke: "#e07b00", "stroke-width": 1.8, fill: "rgba(224,123,0,0.12)", "stroke-dasharray": "5 3" };
        if (d.type === "rect") overlay.appendChild(sv("rect", Object.assign({ x: Math.min(d.a.px, d.b.px), y: Math.min(d.a.py, d.b.py), width: Math.abs(d.a.px - d.b.px), height: Math.abs(d.a.py - d.b.py) }, st)));
        else if (d.type === "interval") overlay.appendChild(sv("rect", Object.assign({ x: Math.min(d.a.px, d.b.px), y: M.t, width: Math.abs(d.a.px - d.b.px), height: PH }, st)));
        else if (d.type === "poly") {
          const pts = d.pts.concat(d.cur ? [d.cur] : []);
          overlay.appendChild(sv("polyline", { points: pts.map((p) => p.px + "," + p.py).join(" "), fill: "none", stroke: "#e07b00", "stroke-width": 1.8 }));
          d.pts.forEach((p, i) => overlay.appendChild(sv("circle", { cx: p.px, cy: p.py, r: i === 0 ? 5 : 3, fill: "#e07b00" })));
        }
      }
      document.addEventListener("keydown", function esc(e) {
        if (!root.isConnected) { document.removeEventListener("keydown", esc); return; }
        if (e.key === "Escape" && state.draft) { state.draft = null; drawOverlay(); }
        if (e.key === "Enter" && state.tool === "poly" && state.draft && state.draft.pts.length >= 3) { const cx = chanOf(state.xName), cy = chanOf(state.yName); finishPoly((type) => ({ type, name: "Polygon", x: cx.name, y: cy.name, tx: spec(cx), ty: spec(cy) })); }
      });

      // ---------- batch statistics ----------
      const statsHost = h("div", { class: "card fcs-stats" });
      const f1 = (v, d) => (isFinite(v) ? (+v.toFixed(d)).toLocaleString("en-US", { maximumFractionDigits: d }) : "\u2013");
      function computeRows() {
        const rows = [];
        for (const t of state.tubes) {
          const ci = chanIndex(t.ds, state.mfi);
          const c = columnsOf(t);
          rows.push.apply(rows, G.tubeRows(t.name, state.gates, c.columns, t.ds.channels, t.ds.count, ci));
        }
        return rows;
      }
      function renderStats() {
        statsHost.textContent = "";
        if (!state.tubes.length) { lastRows = []; return; }
        const t = activeTube();
        const mfiC = chanOf(state.mfi);
        lastRows = computeRows();
        const rows = lastRows;
        statsHost.appendChild(h("h3", null, "Batch statistics"));
        statsHost.appendChild(h("p", { class: "fig-hint" }, "MFI channel: " + (mfiC ? mfiC.label : "none") + (state.comp ? " (compensated where a matrix applies)" : " (uncompensated)") + ". Every event is counted; the plot subsample is not used here."));
        const head = ["Sample", "Gate", "Events", "% Parent", "% Total", "Mean MFI", "Median MFI", "CV%"];
        statsHost.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "fcs-table" },
          h("thead", null, h("tr", null, head.map((c) => h("th", null, c)))),
          h("tbody", null, rows.map((r) => h("tr", { class: r.ok === false ? "is-missing" : null },
            h("td", null, r.sample), h("td", null, r.gate + (r.ok === false ? " (channel not in tube)" : "")),
            h("td", { style: "font-variant-numeric:tabular-nums" }, r.events.toLocaleString("en-US")),
            h("td", { style: "font-variant-numeric:tabular-nums" }, f1(r.pctParent, 2)), h("td", { style: "font-variant-numeric:tabular-nums" }, f1(r.pctTotal, 2)),
            h("td", { style: "font-variant-numeric:tabular-nums" }, f1(r.mean, 1)), h("td", { style: "font-variant-numeric:tabular-nums" }, f1(r.median, 1)),
            h("td", { style: "font-variant-numeric:tabular-nums" }, f1(r.cv, 1))))))));
        const metric = F.select(state.metric, [{ value: "pctParent", label: "% of parent" }, { value: "pctTotal", label: "% of total events" }], () => { state.metric = metric.value; });
        const sendBtn = btn("Send Gate Stats to Barplot", () => {
          const samples = new Set(state.tubes.filter((q) => q.role === "sample").map((q) => q.name));
          const payload = XK.pipeData.fromGateStats(lastRows.filter((r) => samples.has(r.sample)), state.metric);
          if (!payload) { errorEl.textContent = "Draw at least one gate on a sample tube first."; return; }
          XK.sendTo("barplot", payload, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" });
        }, "btn-primary btn-arrow", "Open the bar plot with one bar per sample and gate; the unit (%) travels with the numbers");
        const testBtn = btn("Send to Stat Test", () => {
          const samples = new Set(state.tubes.filter((q) => q.role === "sample").map((q) => q.name));
          const payload = XK.pipeData.fromGateGroups(lastRows.filter((r) => samples.has(r.sample)), { channel: mfiC ? mfiC.label : "" });
          if (!payload) { errorEl.textContent = "A test needs at least two groups with replicates: load several sample tubes whose names end in a number (Ctrl_1, Ctrl_2, Treated_1, Treated_2) and draw a gate."; return; }
          XK.sendTo("stat-test", payload, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" });
        }, "btn-arrow", "Open the Stat Test analyzer with % of parent and MFI per gate; tubes whose names end in a number are pooled into one group");
        const rocBtn = btn("Send to ROC / AUC", () => {
          const gate = state.activeGate ? state.gates.find((g) => g.id === state.activeGate) : null;
          const items = [];
          for (const q of state.tubes) {
            if (q.role === "single") continue;
            const ci = chanIndex(q.ds, state.mfi);
            if (ci < 0) continue;
            const col = columnsOf(q).columns[ci], mask = gate && masksFor(q).get(gate.id) ? masksFor(q).get(gate.id).mask : null;
            const vals = [];
            for (let i = 0; i < q.ds.count; i++) if (!mask || mask[i]) vals.push(col[i]);
            items.push({ name: q.name, values: vals });
          }
          const payload = XK.pipeData.fromValueGroups(items, { label: (mfiC ? mfiC.label : "Channel") + (gate ? " in " + gate.name : ", all events"), yLabel: (mfiC ? mfiC.label : "Intensity") + " (a.u.)", unit: "a.u.",
            note: "Event intensities of " + (mfiC ? mfiC.label : "the MFI channel") + (gate ? " inside the gate \u201c" + gate.name + "\u201d" : " (all events)") + ", one column per tube. Events from one tube are not independent samples." });
          if (!payload || payload.datasets[0].groups.length < 2) { errorEl.textContent = "Load at least two tubes (for example a negative control and a positive sample) that carry the MFI channel."; return; }
          XK.sendTo("roc-auc", payload, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" });
        }, "btn-arrow", "Open the ROC analyzer with the events of the MFI channel, one column per tube; choose which tube is the control and which the case group there");
        statsHost.appendChild(h("div", { class: "result-actions" },
          btn("Batch Stats (.csv)", () => XK.data.download("fcs-batch-stats.csv", G.batchCSV(lastRows, mfiC && mfiC.label), "text/csv;charset=utf-8")),
          F.field("Barplot value", metric), sendBtn, testBtn, rocBtn));
        const last = state.gates.length ? state.gates.find((g) => g.id === state.activeGate) || state.gates[state.gates.length - 1] : null;
        if (t && last) {
          const r = rows.find((q) => q.sample === t.name && q.id === last.id);
          if (r) {
            const bar = XK.formulaBar("FCS gating, " + t.name + ": " + last.name + " " + f1(r.pctParent, 2) + "% of parent (" + r.events.toLocaleString("en-US") + " of " + t.ds.count.toLocaleString("en-US") + " events)"
              + (mfiC ? "; median " + mfiC.label + " " + f1(r.median, 1) + ", CV " + f1(r.cv, 1) + "%" : ""));
            if (bar) statsHost.appendChild(bar);
          }
        }
        methodsRow.set(() => methodsText());
      }
      const methodsRow = XK.methodsCite.row();
      function methodsText() {
        const ts = state.tubes, t = activeTube();
        return XK.methodsCite.build(() => [
          "Flow cytometry list-mode files (" + (t ? t.ds.version : "FCS") + ", " + ts.length + " tube" + (ts.length === 1 ? "" : "s") + ") were read and analysed in the browser with Xook. "
          + (state.comp ? "Compensation was applied as E_comp = E_raw \u00d7 S\u207b\u00b9 using " + (state.compSource === "custom" ? (state.customNote.indexOf("imported") === 0 ? "an imported matrix" : "a spillover matrix estimated from single-stain controls (median of positive minus negative events)") : "the $SPILLOVER matrix stored in each file") + ". " : "No compensation was applied. ")
          + "Axes were displayed as " + [...new Set(Object.values(state.kind).concat(["asinh"]))].join("/") + " (asinh cofactor " + state.globalCof + " unless set per channel); the transforms change the display and gate geometry only, and MFI is reported on linear values.",
          "Gates (" + (state.gates.map((g) => g.name + " [" + g.type + "]").join(", ") || "none") + ") were drawn on a reference tube and applied unchanged to every tube. Counts, % parent, % total, mean and median MFI and CV (SD / mean) were calculated from all events; at most 25,000 events per plot were drawn, chosen by a fixed stratified subsample. [Name the cytometer, fluorochromes and acquisition settings.]",
        ]);
      }

      // ---------- how it is calculated ----------
      const how = h("details", { class: "card fcs-how" }, h("summary", null, "How it\u2019s calculated"),
        h("p", null, "The reader follows the open ISAC FCS 2.0, 3.0 and 3.1 layout: header, TEXT, DATA. If the header\u2019s data offsets are 0 (files over 100 MB), they come from $BEGINDATA and $ENDDATA. The TEXT delimiter is read from the first byte and doubled delimiters are unescaped. Byte order, float, double and integer data (with bit-masking from $PnR), and ASCII data are supported. Log-amplified integer channels are converted to linear units."),
        h("p", null, "Compensation multiplies the linear values of the matrix channels by the inverse of the spillover matrix (Gauss-Jordan). A matrix estimated from single-stain tubes uses, for each stain, (median of positive events \u2212 median of negative events) in every channel divided by the same difference in the stained channel."),
        h("p", null, "Axes: Linear, Log10 (values at or below 1 sit on the axis floor) or asinh(x / cofactor), default cofactor 150. Time QC keeps the longest run of time bins whose event rate is 0.5\u20131.5\u00d7 the median. The FMO line is the 99th percentile of the FMO tube inside the same gate path."),
        h("p", { class: "fig-hint" }, "Scope: Xook reads open .fcs files and exports open .csv, .json, .svg and .png only. It is a lightweight viewer for checking, gating and reporting a handful of tubes; it is not a validated clinical analysis system, and files from instruments that deviate from the standard may need a different export."));

      // ---------- frame ----------
      const demoRow = h("p", { class: "tally-actions" }, btn("Demo: PBMC + FMO (simulated)", () => loadDemo("pbmc")), btn("Demo: Annexin V / PI (simulated)", () => loadDemo("apoptosis")));
      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" }, drop, demoRow, errorEl),
          h("section", { class: "card" }, h("h3", null, "Plot"),
            h("div", { class: "fig-opts" }, F.field("Plot type", modeSel), F.field("X channel", xSel), F.field("Y channel", ySel)),
            h("div", { class: "fig-opts" }, F.field("X scale", xKind), F.field("X cofactor", xCof), F.field("Y scale", yKind), F.field("Y cofactor", yCof)),
            h("div", { class: "fig-opts" }, F.field("Global asinh cofactor", gCof), F.field("Histogram normalisation", normSel), F.field("MFI channel", mfiSel))),
          compCard,
          h("section", { class: "card" }, h("h3", null, "Gates"), gateList,
            h("p", { class: "tally-actions" }, tplExport, tplImport, tplFile)),
        ],
        stage: [strip, crumbs, h("div", { class: "fcs-toolbar" }, starterBtn, timeBtn, toolRow), statusEl, stage, legendEl,
          F.exportBar(() => svgEl, "fcs-plot", [], { source: () => sourceData() }),
          tubeCard],
        below: h("div", null, statsHost, h("div", { class: "card" }, methodsRow.el), how),
      });
      function sourceData() {
        const f = (v) => (isFinite(v) ? +v.toFixed(4) : "");
        return { columns: ["Sample", "Gate", "Events", "% Parent", "% Total", "Mean MFI", "Median MFI", "CV%"],
          rows: lastRows.map((r) => [r.sample, r.gate, r.events, f(r.pctParent), f(r.pctTotal), f(r.mean), f(r.median), f(r.cv)]),
          comments: ["MFI channel: " + state.mfi, "Compensation: " + (state.comp ? state.compSource : "none"), "Statistics use all events"] };
      }

      refreshAll();
    },
  });
})(window.XK);
