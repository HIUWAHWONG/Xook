/* FCS workbench: open .fcs files, gate them on one canvas, and report counts and MFI for every tube.
 *
 * Layout: a 310 px left panel with three tabs (Plot, Compensation, Gates), a strip of sample tubes
 * (rename, role tag, remove, "+ Add .fcs"), a breadcrumb trail of the gating path, one sticky plot, and a
 * batch table. A gate drawn on the active tube is a template: it is evaluated on every loaded tube that
 * has the same detectors. Counts, percentages and MFI are computed on every event; the plot shows at
 * most 25,000 events, picked deterministically. Everything is read and computed in this browser.
 *
 * Statistics reported per tube and gate, on the compensated linear values of the MFI channel (the
 * formulas live in js/lib/fcs-gate.js: channelStats and stainIndex):
 *   gMFI         = exp( (1 / k) x sum ln x_i ) over the k events with x_i > 0, "N/A" when k = 0
 *   rCV%         = 1.4826 x MAD / median x 100, MAD = median(|x_i - median|)
 *   Stain Index  = (median_in - median_out) / (2 x rSD_out), rSD = 1.4826 x MAD, for 1D interval gates only
 * Gate editing works in the gate's own display space (the axis transform it was drawn in), so a gate
 * dragged on an asinh axis stays an asinh-space gate and is tested against asinh-scaled events.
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
  const ROLES = [["sample", "Sample"], ["fmo", "FMO"], ["unstained", "Unstained"], ["single", "Single-Stain"]];
  // Okabe-Ito (colour-vision-safe) order, with grey in place of the pale yellow that vanishes on white.
  const TUBE_COLOURS = ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#56B4E9", "#CC79A7", "#7a7f87", "#000000"];
  const W = 640, H = 560, M = { l: 74, t: 22, r: 22, b: 66 };
  let PW = W - M.l - M.r, PH = H - M.t - M.b;
  /** Marginal projections sit outside the plot box, so the top and right margins grow by this much while they are shown. */
  const MARG = 48;
  function setMargins(withMarginals) {
    M.t = withMarginals ? 22 + MARG : 22; M.r = withMarginals ? 22 + MARG : 22;
    PW = W - M.l - M.r; PH = H - M.t - M.b;
  }

  XK.registerTool({
    id: "fcs-viewer", title: "FCS flow cytometry analyzer", symbol: "Fc", category: "Flow & Single-Cell",
    needs: ["plot", "stats", "biostats", "figui", "grid", "fcs", "fcsgate", "fcsfit", "fcscluster", "fcsvirtual", "taskqueue", "fcsexplorer", "fcscompare", "fcsstats", "fcsstyle", "pptx", "pdfsvg", "fcsfigure", "fcscompose", "flowpanel", "fcssuite"],
    remember: false,
    summary: "Open .fcs files in your browser, gate them across FCS samples, compensate and report counts, % parent and MFI.",
    keywords: "fcs flow cytometry analyzer viewer gating gate polygon quadrant singlets doublets pbmc facs compensation spillover single stain fmo mfi median fluorescence cv asinh biexponential scatter pseudocolor density contour histogram overlay annexin propidium iodide immunophenotyping time qc batch statistics backgating boolean gate cell cycle sub-g1 dna content proliferation cfse celltrace dye dilution division index",
    render(root) {
      const F = XK.figui, P = XK.fcs, G = XK.fcsGate, FIT = XK.fcsFit;
      const state = {
        tubes: [], active: -1, nextId: 1, gates: [], activeGate: null, gateSeq: 0,
        xName: "", yName: "", mode: "pseudocolor", layout: "overlap", norm: "mode", globalCof: 150,
        kind: {}, cof: {}, comp: false, compSource: "embedded", custom: null, customNote: "",
        mfi: "", tool: "none", draft: null, metric: "pctParent", unit: "",
        tab: "plot", selGate: null, ptSize: 2, showLabels: true, style: XK.fcsStyle.clean((() => { try { return JSON.parse(localStorage.getItem("xk.fcs.style")); } catch (e) { return null; } })()), manual: {},
        fit: { mode: "off", chan: "", g1: "", gens: 8, p0Tube: "auto", p0: "", af: "" },
        align: { enabled: false, method: "linear", nq: 101, model: null, key: 0, note: "" },
        negW: {}, overlay: "", overlayPrev: "", magnet: { frac: 20, adapt: false }, marginals: true, derived: [], unmixKey: "", unmix: { enabled: false, method: "ols", af: false, model: null, af_: null }, pick: {}, ssm: null, cl: { sel: new Set(), scope: "active", vcap: 5000, seed: 42, chans: {}, k: 10, cap: 10000, colour: "cluster", marker: "", busy: false, res: null, method: "leiden", resolution: 0.5, traj: { root: 0, off: {}, marks: null } },
      };
      let svgEl = null, lastRows = [], statsStamp = 0;
      const cache = new Map();   // tube id -> {key, columns}
      const maskCache = new Map();

      // ---------- small helpers ----------
      // 14px stroked line icons (currentColor) shared by the sample strip and the plot bars.
      const ICON_PATH = { more: "M3.5 8h.01M8 8h.01M12.5 8h.01", sliders: "M3 4.5h6M12 4.5h1M3 11.5h1M7 11.5h6M10.5 3v3M5.5 10v3", table: "M2.5 3.5h11v9h-11zM2.5 7h11M6.5 3.5v9", image: "M2.5 3h11v10h-11zM2.5 11l3.5-3.5 3 3 1.5-1.5 3 3M10.5 6.2v.1", back: "M13 8H3M7 4 3 8l4 4", chevron: "M6 3.5 10.5 8 6 12.5", chevD: "M4 6.2 8 10l4-3.8", layers: "M8 2 2 5l6 3 6-3-6-3zM2 8l6 3 6-3M2 11l6 3 6-3", undo: "M5.5 3.5 3 6l2.5 2.5M3 6h6.5a3.5 3.5 0 0 1 0 7H6", redo: "M10.5 3.5 13 6l-2.5 2.5M13 6H6.5a3.5 3.5 0 0 0 0 7H10", help: "M8 14.2A6.2 6.2 0 1 0 8 1.8a6.2 6.2 0 0 0 0 12.4zM6.1 6.2a1.9 1.9 0 1 1 2.8 1.7c-.6.3-.9.8-.9 1.4M8 11.6v.02", slash: "M6 13 10 3" };
      const icon = (name, size) => { const ic = sv("svg", { viewBox: "0 0 16 16", width: size || 14, height: size || 14, class: "fcs-ico", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" }); ic.appendChild(sv("path", { d: ICON_PATH[name] })); return ic; };
      const btn = (label, fn, cls, title) => { const b = h("button", { type: "button", class: "btn" + (cls ? " " + cls : ""), title: title || null }, label); b.addEventListener("click", fn); return b; };
      const toast = (m) => { if (XK.toast) XK.toast(m); };
      const errorEl = h("p", { class: "fig-error", role: "alert" });
      const statusEl = h("p", { class: "hint" });
      const activeTube = () => state.tubes[state.active] || null;
      const chanIndex = (ds, name) => ds.channels.findIndex((c) => c.name === name);
      const defaultKind = (c) => (c.isScatter || c.isTime || c.synthetic ? "linear" : "asinh");
      const kindOf = (c) => state.kind[c.name] || defaultKind(c);
      const cofOf = (c) => state.cof[c.name] > 0 ? state.cof[c.name] : state.globalCof;
      // Biexponential axes: Neg-Width W (decades) is estimated per channel from the 5th percentile of its negative values
      // (Parks et al. 2006) until the user moves the slider. Display only; every statistic uses the linear values.
      const negAuto = new Map();
      const negAutoOf = (c) => {
        const t = activeTube() || state.tubes[0];
        if (!t || !c) return { W: 0.5, auto: false, n: 0, r: NaN };
        const key = t.id + "|" + c.name + "|" + (state.comp ? 1 : 0);
        let e = negAuto.get(key);
        if (!e) {
          const i = chanIndex(t.ds, c.name);
          e = i >= 0 ? G.estimateNegWidth(columnsOf(t).columns[i], null) : { W: 0.5, auto: false, n: 0, r: NaN };
          if (negAuto.size > 400) negAuto.clear();
          negAuto.set(key, e);
        }
        return e;
      };
      const negWOf = (c) => state.negW[c.name] > 0 ? state.negW[c.name] : negAutoOf(c).W;
      const spec = (c) => { const k = kindOf(c); return { kind: k, cof: k === "biex" ? negWOf(c) : cofOf(c) }; };

      // ---------- columns (raw or compensated) per tube ----------
      function compMatrix(t) {
        if (!state.comp) return null;
        if (state.compSource === "embedded") return t.ds.spill;
        return state.custom;
      }
      /** Unmixing model when spectral unmixing is on and this sample has the same detectors, else null. */
      function unmixFor(t) {
        const u = state.unmix;
        if (!u.enabled || !u.model) return null;
        const ch = t.ds.channels;
        return u.model.detectors.every((d, k) => ch[d] && ch[d].name === u.model.detNames[k]) ? u.model : null;
      }
      function columnsBase(t) {
        const un = unmixFor(t);
        if (un) {
          const ukey = "unmix|" + state.unmixKey, uh = cache.get(t.id);
          if (uh && uh.key === ukey) return uh;
          const r = G.applyUnmixing(un, t.ds.columns, t.ds.count);
          const e = { key: ukey, columns: r.columns, applied: true, reason: "", af: r.af };
          cache.set(t.id, e);
          return e;
        }
        const m = compMatrix(t);
        const key = m ? JSON.stringify(m.names) + String(m.matrix.length) + state.compSource + (state.custom ? state.customNote : "") : "raw";
        const hit = cache.get(t.id);
        if (hit && hit.key === key) return hit;
        let columns = t.ds.columns, applied = false, reason = "";
        if (m) {
          const r = P.compensate(t.ds.columns, t.ds.channels, m);
          columns = r.columns; applied = r.applied; reason = r.reason || "";
        } else if (state.comp) reason = "this FCS sample carries no spillover matrix";
        const entry = { key, columns, applied, reason };
        cache.set(t.id, entry);
        return entry;
      }
      // ---------- batch alignment (quantile / spline) applied after compensation ----------
      const alignCache = new Map();
      /** Columns of a sample after compensation or unmixing and, when switched on, the batch alignment of its channels. */
      function columnsOf(t) {
        const b = columnsBase(t), al = state.align;
        if (!al.enabled || !al.model || !t.batch) return b;
        const maps = Object.keys(al.model).filter((nm) => al.model[nm].batches[t.batch] && chanIndex(t.ds, nm) >= 0);
        if (!maps.length) return b;
        const key = b.key + "|al" + al.key, hit = alignCache.get(t.id);
        if (hit && hit.key === key && hit.ds === t.ds) return hit;
        const columns = b.columns.slice();
        maps.forEach((nm) => {
          const i = chanIndex(t.ds, nm), cof = al.model[nm].cof, f = G.transformFn("asinh", cof), inv = G.inverseFn("asinh", cof), map = al.model[nm].batches[t.batch].map, src = b.columns[i], out = new Float32Array(src.length);
          for (let e = 0; e < src.length; e++) out[e] = inv(map(f(src[e])));
          columns[i] = out;
        });
        const entry = Object.assign({}, b, { key, columns, aligned: true, ds: t.ds });
        alignCache.set(t.id, entry);
        return entry;
      }
      /** Fit the alignment: pool the reference samples of every batch (asinh space), build one quantile map per fluorescence channel. */
      function buildAlign() {
        const al = state.align, CL = XK.fcsCluster;
        const tagged = state.tubes.filter((q) => q.batch), batches = Array.from(new Set(tagged.map((q) => q.batch)));
        const refsOf = (b) => tagged.filter((q) => q.batch === b && q.ref);
        const lacking = batches.filter((b) => !refsOf(b).length);
        if (batches.length < 2) { al.note = "Give at least two batches a name in the table first."; return false; }
        if (lacking.length) { al.note = "Tick a reference sample for every batch (missing: " + lacking.join(", ") + ")."; return false; }
        const refTubes = tagged.filter((q) => q.ref), first = refTubes[0];
        const names = first.ds.channels.filter((c) => !c.isScatter && !c.isTime && !c.synthetic && refTubes.every((q) => chanIndex(q.ds, c.name) >= 0)).map((c) => c.name);
        if (!names.length) { al.note = "The reference samples share no fluorescence channel."; return false; }
        const model = {}, CAP = 120000;
        names.forEach((nm) => {
          const cof = cofOf(chanOf(nm) || { name: nm }), f = G.transformFn("asinh", cof), refs = {};
          batches.forEach((b) => {
            const vals = [];
            refsOf(b).forEach((q) => { const col = columnsBase(q).columns[chanIndex(q.ds, nm)], stepN = Math.max(1, Math.ceil(col.length * refsOf(b).length / CAP)); for (let e = 0; e < col.length; e += stepN) vals.push(f(col[e])); });
            refs[b] = vals;
          });
          const m = CL.alignmentModel(refs, al.nq, al.method);
          if (Object.keys(m.batches).length === batches.length) model[nm] = { cof, goal: m.goal, batches: m.batches };
        });
        if (!Object.keys(model).length) { al.note = "Not enough reference events to build the alignment."; return false; }
        al.model = model; al.key++; al.note = "Fitted on " + Object.keys(model).length + " channels, " + batches.length + " batches (" + batches.join(", ") + ").";
        alignCache.clear();
        return true;
      }
      const thrSortedCache = new Map();
      const invalidate = () => { maskCache.clear(); thrSortedCache.clear(); };
      /** Effective threshold value (axis space) of a threshold gate for the active sample: its own override, else the shared one. */
      const thrEff = (q, t) => { t = t || activeTube(); return q.thr.per && t && q.thr.per[t.id] != null ? q.thr.per[t.id] : q.thr.v; };
      const thrGroup = (q) => state.gates.filter((g) => g.thr && g.thr.id === q.thr.id);
      /** The gates as seen by one sample: threshold lines carry per-sample overrides (set by the snap buttons). */
      function gatesFor(t) {
        const base = G.applyGateOverrides(state.gates, t.id);
        if (!base.some((g) => g.thr && g.thr.per && g.thr.per[t.id] != null)) return base;
        return base.map((g) => {
          if (!(g.thr && g.thr.per && g.thr.per[t.id] != null)) return g;
          const r = G.thresholdRects(g.thr.axis, g.thr.per[t.id]);
          return Object.assign({}, g, { rect: g.thr.side === "pos" ? r.pos : r.neg });
        });
      }
      /**
       * Per-sample gate overrides: run fn with the active sample's own geometry swapped into the gates, so that drawing, the handles
       * and dragging work on it unchanged; whatever fn does to that geometry is stored back and the global geometry is restored.
       */
      function withOv(fn) {
        const t = activeTube(), hit = t ? state.gates.filter((g) => g.ovr && g.ovr[t.id]) : [];
        if (!hit.length) return fn();
        const saved = hit.map((g) => G.gateGeom(g));
        hit.forEach((g, i) => { G.GEOM_KEYS.forEach((k) => { delete g[k]; }); Object.assign(g, JSON.parse(JSON.stringify(g.ovr[t.id]))); });
        try { return fn(); }
        finally { hit.forEach((g, i) => { g.ovr[t.id] = G.gateGeom(g); G.GEOM_KEYS.forEach((k) => { delete g[k]; }); Object.assign(g, saved[i]); }); }
      }

      // ---------- masks ----------
      function masksFor(t) {
        const c = columnsOf(t);
        const key = t.id + "|" + c.key + "|" + state.unmixKey + "|" + JSON.stringify(state.gates);
        const hit = maskCache.get(t.id);
        if (hit && hit.key === key) return hit.masks;
        const masks = G.gateMasks(gatesFor(t), c.columns, t.ds.channels, t.ds.count);
        maskCache.set(t.id, { key, masks });
        return masks;
      }
      const popMask = (t, gateId) => (gateId ? masksFor(t).get(gateId).mask : null);

      // ---------- file input ----------
      function addTube(ds, name, role) {
        const t = { id: "t" + state.nextId++, name: name || ds.name || "tube", ds, role: role || "sample", stain: -1, group: "", batch: "", ref: false, notes: ds.warnings || [] };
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
              if (XK.trackMetric) XK.trackMetric("fcs_parsed_local", "fcs-viewer");
              addTube(ds, f.name.replace(/\.[^.]+$/, ""), "sample");
            } catch (e) { errorEl.textContent += f.name + ": " + e.message + " "; }
            done();
          };
          r.onerror = () => { errorEl.textContent += "The browser could not read " + f.name + ". "; done(); };
          r.readAsArrayBuffer(f);
        }
      }
      function loadDemo(id) {
        const d = G.demoDatasets()[id] || FIT.demoDatasets()[id];
        state.fit.mode = "off"; fitModeSel.value = "off";
        state.tubes = []; state.active = -1; state.gates = []; state.activeGate = null; state.nextId = 1; state.gateSeq = 0;
        state.custom = null; cache.clear(); invalidate();
        d.tubes.forEach((t) => addTube(t.ds, t.name, t.role));
        histReset();
        state.comp = !!state.tubes[0].ds.spill;
        compBox.querySelector("input").checked = state.comp;
        state.demoNote = d.note;
        afterTubes(true);
        if (d.fit) { if (d.fit.p0Tube >= 0 && state.tubes[d.fit.p0Tube]) { state.fit.p0Tube = state.tubes[d.fit.p0Tube].id; } setFitMode(d.fit.mode, d.fit.chan); }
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
      const addIn = h("input", { type: "file", accept: ".fcs,.lmd", multiple: "multiple", hidden: "hidden" });
      addIn.setAttribute("data-no-remember", "1");
      addIn.addEventListener("change", () => { readFiles(addIn.files); addIn.value = ""; });
      const addBtn = h("button", { type: "button", class: "btn fcs-add", title: "Open more .fcs files as new FCS samples" }, XK.ui.glyph("plus", 14), h("span", null, "Add"));
      addBtn.addEventListener("click", () => addIn.click());
      const drop = XK.ui.dropzone({ title: "Drop .fcs files here", hint: "FCS 2.0 / 3.0 / 3.1 \u00b7 Processed locally in your browser (never uploaded)",
        button: "Select .fcs Files", accept: ".fcs,.lmd", multiple: true, label: "Open .fcs files", onFiles: (fs) => readFiles(fs) });

      const sel = (value, opts, fn) => { const s = F.select(value, opts, fn); return s; };
      const xSel = sel("", [], () => { state.xName = xSel.value; syncKinds(); redraw(); });
      const swapBtn = h("button", { type: "button", class: "btn fcs-swap", title: "Swap the X and Y channels", "aria-label": "Swap X and Y axes" }, XK.ui.glyph("swap", 14));
      swapBtn.addEventListener("click", () => { const a = state.xName; state.xName = state.yName; state.yName = a; fillSelects(); redraw(); });
      const ptSlider = F.slider("Point size", { min: 1, max: 4, step: 0.5, value: 2, format: (v) => v + " px", onChange: (v) => { state.ptSize = v; draw(); } });
      const labelsBox = F.checkbox("Show gate labels", true, (e) => { state.showLabels = e.target.checked; draw(); });
      const ySel = sel("", [], () => { state.yName = ySel.value; syncKinds(); redraw(); });
      const modeSel = sel("pseudocolor", [{ value: "pseudocolor", label: "Pseudocolor" }, { value: "contour", label: "Contour + outliers" }, { value: "filled", label: "Filled density" }, { value: "zebra", label: "Zebra" }, { value: "mono", label: "Monochrome dot" }, { value: "kde", label: "KDE" }, { value: "hist", label: "Overlaid histogram (all FCS samples)" }, { value: "cdf", label: "Cumulative distribution (CDF)" }, { value: "kinetics", label: "Time kinetics (median vs time)" }], () => { state.mode = modeSel.value; redraw(); });
      const layoutSel = sel("overlap", [{ value: "overlap", label: "Overlapped" }, { value: "stagger", label: "Staggered offset" }], () => { state.layout = layoutSel.value; redraw(); });
      const stagSlider = F.slider("Staggered offset", { min: 0.2, max: 1.2, step: 0.05, value: 0.62, format: (v) => Math.round(v * 100) + "% of peak", onChange: (v) => { state.stagStep = v; draw(); } });
      const layoutField = F.field("Histogram layout", layoutSel);
      // ---------- plot-type pills with mini icons ----------
      const ICON = {
        pseudocolor: () => [["circle", { cx: 5, cy: 11, r: 1.6, fill: "#2b6cb0" }], ["circle", { cx: 8, cy: 8, r: 1.6, fill: "#2e9e6b" }], ["circle", { cx: 10, cy: 6, r: 1.6, fill: "#d98a1f" }], ["circle", { cx: 7, cy: 9.5, r: 1.6, fill: "#d9534f" }], ["circle", { cx: 12, cy: 4.5, r: 1.2, fill: "#2b6cb0" }]],
        contour: () => [["ellipse", { cx: 8, cy: 8, rx: 6.5, ry: 4.5, fill: "none", stroke: "#2b6cb0", "stroke-width": 1.2 }], ["ellipse", { cx: 8, cy: 8, rx: 3.8, ry: 2.4, fill: "none", stroke: "#2e9e6b", "stroke-width": 1.2 }], ["circle", { cx: 14, cy: 2.5, r: 0.9, fill: "#333" }]],
        zebra: () => [["ellipse", { cx: 8, cy: 8, rx: 6.5, ry: 4.8, fill: "#8f8f8f", stroke: "#222", "stroke-width": 0.8 }], ["ellipse", { cx: 8, cy: 8, rx: 4.4, ry: 3.2, fill: "#fff", stroke: "#222", "stroke-width": 0.8 }], ["ellipse", { cx: 8, cy: 8, rx: 2.2, ry: 1.6, fill: "#8f8f8f", stroke: "#222", "stroke-width": 0.8 }]],
        kde: () => [["rect", { x: 2, y: 2, width: 12, height: 12, fill: "#2b6cb0", "fill-opacity": 0.25 }], ["rect", { x: 4.5, y: 4.5, width: 7, height: 7, fill: "#2e9e6b", "fill-opacity": 0.7 }], ["rect", { x: 6.5, y: 6.5, width: 3, height: 3, fill: "#d9534f" }]],
        stagger: () => [["path", { d: "M1 14 Q4 4 7 14 M1 8 Q5 -1 9 8", fill: "none", stroke: "#2b6cb0", "stroke-width": 1.3 }], ["path", { d: "M5 14 Q9 7 13 14", fill: "none", stroke: "#d9534f", "stroke-width": 1.3 }]],
        overlap: () => [["path", { d: "M1 14 Q5 1 9 14", fill: "#2b6cb0", "fill-opacity": 0.3, stroke: "#2b6cb0", "stroke-width": 1.2 }], ["path", { d: "M5 14 Q9 3 15 14", fill: "#d9534f", "fill-opacity": 0.3, stroke: "#d9534f", "stroke-width": 1.2 }]],
        cdf: () => [["path", { d: "M1.5 14 C6 14 6 2 14.5 2", fill: "none", stroke: "#2b6cb0", "stroke-width": 1.5 }], ["path", { d: "M1.5 14 C8 14 9 4 14.5 2", fill: "none", stroke: "#d9534f", "stroke-width": 1.2 }]],
        kinetics: () => [["path", { d: "M1.5 10 L5 9 L8 6 L11 7 L14.5 3", fill: "none", stroke: "#2e9e6b", "stroke-width": 1.5 }], ["path", { d: "M1 14.5 H15 M1.5 14.5 V1.5", fill: "none", stroke: "#555", "stroke-width": 0.8 }]],
      };
      const PILLS_2D = [["pseudocolor", "Pseudocolor", "pseudocolor", null, "Pseudocolor density"], ["contour", "Contour", "contour", null, "Contour + Outliers"], ["zebra", "Zebra", "zebra", null, "Zebra (banded density)"], ["kde", "KDE", "kde", null, "KDE Heatmap"], ["hist", "Overlay / Ridge", "stagger", null, "Compare the X channel across every loaded FCS sample: transparent overlay or staggered ridge (set the layout under Axes & Display)"]];
      const PILLS_1D = [["hist", "Ridgeline", "stagger", "stagger", "Staggered Ridgeline (all FCS samples)"], ["hist", "Overlay", "overlap", "overlap", "Overlapped histograms (all FCS samples)"], ["cdf", "CDF", "cdf", null, "Cumulative distribution (CDF)"], ["kinetics", "Time", "kinetics", null, "Time Kinetics (median vs time)"]];
      const pillBtns = [];
      function pillGroup(title, defs) {
        const row = h("div", { class: "fcs-pills", role: "group", "aria-label": title });
        defs.forEach(([mode, label, icon, layout, longName]) => {
          const ic = sv("svg", { viewBox: "0 0 16 16", width: 16, height: 16, "aria-hidden": "true", focusable: "false" });
          ICON[icon]().forEach(([tag, a]) => ic.appendChild(sv(tag, a)));
          const b = h("button", { type: "button", class: "fcs-pill", title: longName || label }, ic, h("span", null, label));
          b.addEventListener("click", () => {
            state.mode = mode; modeSel.value = mode;
            if (layout) { state.layout = layout; layoutSel.value = layout; }
            redraw();
          });
          pillBtns.push({ b, mode, layout });
          row.appendChild(b);
        });
        return h("div", { class: "fcs-pillgroup" }, h("span", { class: "fcs-pill-title" }, title), row);
      }
      function syncPills() {
        if (styleSync) styleSync();
        strip.classList.toggle("is-overlay", state.mode === "hist" || state.mode === "cdf");
        pillBtns.forEach(({ b, mode, layout }) => {
          const on = state.mode === mode && (!layout || state.layout === layout);
          b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        quickBtns2.forEach(([mode, b]) => { const on = state.mode === mode; b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
        let moreOn = false;
        moreBtns.forEach(({ b, mode, layout }) => { const on = state.mode === mode && (!layout || state.layout === layout); b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); if (on) moreOn = true; });
        moreSum.classList.toggle("is-on", moreOn);
      }
      // Compact Plot style: four 2D styles in one segmented row, the 1D and time styles in a "More" dropdown.
      const pillMore = h("details", { class: "fcs-pillmore" }, h("summary", { class: "fcs-pillmore-sum" }, "More 1D/Time"));
      const moreRow = pillGroup("More plot styles", PILLS_1D);
      moreRow.firstChild.hidden = true;
      pillMore.appendChild(moreRow.lastChild);
      const mainRow = pillGroup("Plot style", PILLS_2D);
      mainRow.lastChild.classList.add("fcs-pills-seg");
      pillMore.addEventListener("click", (ev) => { if (ev.target.closest(".fcs-pill")) setTimeout(() => { pillMore.open = false; }, 0); });
      const pillBox = h("div", { class: "fcs-pillbox" }, mainRow, pillMore);
      // The three everyday 2D styles are also one click away in the plot header.
      const quickSeg = h("div", { class: "fcs-seg", role: "group", "aria-label": "Quick plot style" });
      const quickBtns2 = [["pseudocolor", "Pseudocolor"], ["contour", "Contour"], ["zebra", "Zebra"], ["hist", "Overlay / Ridge"]].map(([mode, label]) => {
        const b = h("button", { type: "button", class: "fcs-seg-btn", "aria-pressed": "false" }, label);
        b.addEventListener("click", () => { state.mode = mode; modeSel.value = mode; redraw(); });
        quickSeg.appendChild(b);
        return [mode, b];
      });
      // "More" menu of the segmented plot-style pills: KDE, Histogram, ECDF first, then the remaining 1D and time styles.
      const MORE_STYLES = [["kde", "KDE", null], ["hist", "Histogram (overlay)", "overlap"], ["hist", "Ridgeline histogram", "stagger"], ["cdf", "ECDF", null], ["kinetics", "Time kinetics", null], ["filled", "Filled density", null]];
      const moreSum = h("summary", { class: "fcs-seg-btn fcs-seg-more", title: "More plot styles: KDE, Histogram, ECDF, Time kinetics" }, "More", icon("chevD", 12));
      const morePanel = h("div", { class: "fcs-gatemenu-panel fcs-stylemore-panel" });
      const styleMore = h("details", { class: "fcs-gatemenu fcs-stylemore" }, moreSum, morePanel);
      const moreBtns = MORE_STYLES.map(([mode, label, layout]) => {
        const b = h("button", { type: "button", class: "fcs-menuitem btn", "aria-pressed": "false" }, label);
        b.addEventListener("click", () => {
          state.mode = mode; modeSel.value = mode;
          if (layout) { state.layout = layout; layoutSel.value = layout; }
          styleMore.open = false; redraw();
        });
        morePanel.appendChild(b);
        return { b, mode, layout };
      });
      quickSeg.appendChild(styleMore);
      const bgQuick = F.checkbox("Backgate Overlay (all gates)", false, (e) => { state.gates.forEach((q) => { if (q.type !== "bool") q.backgate = e.target.checked; }); renderGateList(); redraw(); });
      const KIND_OPTS = [{ value: "linear", label: "Lin" }, { value: "log10", label: "Log" }, { value: "asinh", label: "asinh" }, { value: "biex", label: "Biexp" }];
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
        // Before any file is loaded the axis pickers show a muted placeholder instead of an empty white box.
        [[xSel, "X Channel"], [ySel, "Y Channel"]].forEach(([sel, txt]) => { sel.disabled = !o.length; if (!o.length) sel.appendChild(h("option", { value: "" }, txt)); });
        fillFitSelects();
        fillCluster();
        fillHull();
        syncKinds();
      }
      function syncKinds() {
        const cx = chanOf(state.xName), cy = chanOf(state.yName);
        if (cx) { xKind.value = kindOf(cx); xCof.value = state.cof[cx.name] > 0 ? String(state.cof[cx.name]) : ""; }
        if (cy) { yKind.value = kindOf(cy); yCof.value = state.cof[cy.name] > 0 ? String(state.cof[cy.name]) : ""; }
      }

      // ---------- tube strip ----------
      const strip = h("div", { class: "fcs-strip", role: "tablist", "aria-label": "FCS samples" });
      const tubeCard = h("div", { class: "fcs-tubecard" });
      function removeTube(i) {
        const t = state.tubes[i]; if (!t) return;
        state.tubes.splice(i, 1); cache.delete(t.id); maskCache.delete(t.id);
        state.active = Math.max(0, Math.min(state.active > i ? state.active - 1 : state.active, state.tubes.length - 1));
        if (!state.tubes.length) state.active = -1;
        invalidate();
        if (state.tubes.length) afterTubes(false); else refreshAll();
      }
      function setRole(t, role) {
        t.role = role;
        if (t.role === "single" && t.stain < 0) t.stain = guessStain(t);
        invalidate(); renderStrip(); renderTubeCard(); renderComp(); renderStats(); draw();
      }
      const COND_COLOURS = ["#2563EB", "#D97706", "#0D9488", "#7C3AED", "#DC2626", "#334155"];
      function condColour(name) { let n = 0; for (let i = 0; i < name.length; i++) n = (n * 31 + name.charCodeAt(i)) >>> 0; return COND_COLOURS[n % COND_COLOURS.length]; }
      function renderStrip() {
        strip.textContent = "";
        stripTitle.textContent = "FCS Samples (" + state.tubes.length + ")";
        const LIMIT = 8, over = state.tubes.length > LIMIT;
        state.tubes.forEach((t, i) => {
          const active = i === state.active;
          if (over && !state.stripAll && i >= LIMIT && !active) return;
          const dot = h("span", { class: "fcs-tube-dot", style: "background:" + TUBE_COLOURS[i % TUBE_COLOURS.length] });
          let nameEl;
          if (t.renaming) {
            nameEl = h("input", { type: "text", class: "fcs-tube-edit", "aria-label": "FCS sample name" });
            nameEl.setAttribute("data-no-remember", "1");
            nameEl.value = t.name;
            let done = false;
            const commit = (keep) => { if (done) return; done = true; t.renaming = false; if (keep) { const v = nameEl.value.trim(); if (v) t.name = v; } renderStrip(); renderTubeCard(); renderStats(); draw(); };
            nameEl.addEventListener("keydown", (e) => { if (e.key === "Enter") commit(true); else if (e.key === "Escape") commit(false); e.stopPropagation(); });
            nameEl.addEventListener("blur", () => commit(true));
            nameEl.addEventListener("click", (e) => e.stopPropagation());
            setTimeout(() => { nameEl.focus(); nameEl.select(); }, 0);
          } else {
            nameEl = h("button", { type: "button", class: "fcs-tube-name", title: active ? "Click to rename this FCS sample" : "Open this FCS sample" }, t.name);
            nameEl.addEventListener("click", (e) => { e.stopPropagation(); if (active) { t.renaming = true; renderStrip(); } else { state.active = i; afterTubes(false); } });
          }
          // Every chip carries its role selector and remove button, so roles can be audited at a glance and the chip never changes size.
          let role = null, del = null;
          {
            role = sel(t.role, ROLES.map((r) => ({ value: r[0], label: r[1] })), () => setRole(t, role.value));
            role.className = "fcs-tube-role";
            role.setAttribute("aria-label", "Role of FCS sample " + t.name);
            role.addEventListener("click", (e) => e.stopPropagation());
            del = h("button", { type: "button", class: "fcs-tube-del", title: "Remove FCS sample " + t.name, "aria-label": "Remove FCS sample " + t.name }, XK.ui.glyph("close", 12));
            del.addEventListener("click", (e) => { e.stopPropagation(); removeTube(i); });
          }
          // Overlay / Ridge and CDF draw every FCS sample; this tick (shown only in those modes) leaves one out. The active sample always draws.
          const ovTick = h("input", { type: "checkbox", class: "fcs-tube-ov", title: "Include this FCS sample in the overlay", "aria-label": "Overlay FCS sample " + t.name });
          ovTick.setAttribute("data-no-remember", "1");
          ovTick.checked = !t.ovOff || active; ovTick.disabled = active;
          ovTick.addEventListener("click", (e) => e.stopPropagation());
          ovTick.addEventListener("change", () => { t.ovOff = !ovTick.checked; redraw(); });
          const cond = t.group || (t.tags && t.tags.Group) || "";
          const condDot = cond ? h("span", { class: "fcs-cond-dot", style: "background:" + condColour(cond), title: "Condition: " + cond }) : null;
          const pill = h("div", { class: "fcs-tube" + (active ? " is-active" : "") + (state.selMode && t.sel ? " is-sel" : "") + " role-" + t.role, role: "tab", tabindex: "0", "aria-selected": active ? "true" : "false", title: t.name + " (" + t.ds.count.toLocaleString("en-US") + " events)" },
            ovTick, dot, condDot, nameEl, role, del);
          pill.addEventListener("click", () => { if (state.selMode) { t.sel = !t.sel; renderStrip(); if (cohortSync) cohortSync(); } else if (!active) { state.active = i; afterTubes(false); } });
          pill.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === pill && !active) { e.preventDefault(); state.active = i; afterTubes(false); } });
          strip.appendChild(pill);
        });
        if (over) {
          const tg = btn(state.stripAll ? "Collapse" : "Show all (" + state.tubes.length + ")", () => { state.stripAll = !state.stripAll; renderStrip(); }, "fcs-strip-toggle", state.stripAll ? "Show only the first 8 FCS samples" : "Show all " + state.tubes.length + " FCS samples");
          strip.appendChild(tg);
        }
        fillCmp(); renderConcat();
      }
      function renderTubeCard() {
        tubeCard.textContent = "";
        const t = activeTube();
        if (!t) return;
        tubeCard.appendChild(h("h3", null, "FCS sample details: " + t.name));
        if (t.role === "single") {
          const chs = t.ds.channels.filter((c) => !c.isScatter && !c.isTime);
          const st = sel(t.stain >= 0 ? t.ds.channels[t.stain].name : "", chs.map((c) => ({ value: c.name, label: c.label })), () => { t.stain = chanIndex(t.ds, st.value); renderComp(); });
          tubeCard.appendChild(h("div", { class: "fcs-opts1" }, F.field("Stained channel", st)));
        }
        const bits = [t.ds.version, t.ds.cytometer, t.ds.date, "byte order " + t.ds.byteOrder, "type " + t.ds.dataType, t.ds.spill ? "$SPILLOVER present (" + t.ds.spill.names.length + " channels)" : "no spillover matrix"].filter(Boolean);
        tubeCard.appendChild(h("p", { class: "fig-hint" }, bits.join(" \u00b7 ")));
        if (t.ds.simulated) tubeCard.appendChild(h("p", { class: "fig-hint" }, "Simulated FCS sample: generated by Xook for practice, not measured on a cytometer and not patient data."));
        const warn = (t.notes || []).concat(columnsOf(t).reason && state.comp ? ["Compensation not applied: " + columnsOf(t).reason + "."] : []);
        if (warn.length) tubeCard.appendChild(h("details", { class: "fcs-notes" }, h("summary", null, warn.length + " note" + (warn.length === 1 ? "" : "s") + " from the reader"), h("ul", null, warn.map((w) => h("li", null, w)))));
      }
      function guessStain(t) {
        // The stain is most likely the fluorescence channel with the brightest 99th percentile.
        let best = -1, bv = -Infinity;
        t.ds.channels.forEach((c, i) => { if (c.isScatter || c.isTime) return; const v = G.quantile(t.ds.columns[i], null, 0.99); if (v > bv) { bv = v; best = i; } });
        return best;
      }

      // ---------- compensation card ----------
      const compCard = h("div", { class: "fcs-comp" });
      /** Status line for the spillover matrix: which detectors are compensated, or why nothing is. */
      function spillStatus() {
        const t = activeTube();
        if (!t) return null;
        if (unmixFor(t)) return { on: true, short: "Unmixing active", text: "Spectral unmixing active (" + state.unmix.model.method.toUpperCase() + ", " + state.unmix.model.names.join(", ") + "): stained channels show unmixed abundances, not compensated values." };
        const own = state.compSource === "custom" ? state.custom : t.ds.spill;
        if (state.comp) {
          const c = columnsOf(t);
          if (c.applied && own) return { on: true, short: own.names.length + "-ch Spillover", text: "Spillover matrix active: " + own.names.join(", ") + (state.compSource === "custom" ? " (single-stain or imported matrix)" : " (from $SPILLOVER in the file)") };
          return { on: false, short: "Comp. not applied", text: "Compensation is on but not applied: " + (c.reason || "no matrix") + "." };
        }
        if (t.ds.spill) return { on: false, short: t.ds.spill.names.length + "-ch Spillover", text: "Spillover matrix found in the file (" + t.ds.spill.names.join(", ") + "), not applied. Tick Apply Compensation to use it." };
        return { on: false, short: "No spillover", text: "No spillover matrix in this file. Values are uncompensated." };
      }
      function spillBadge() {
        const st = spillStatus();
        return h("p", { class: "fcs-badge" + (st && st.on ? " is-on" : ""), role: "status" }, st ? st.text : "");
      }
      function renderComp() {
        compCard.textContent = "";
        if (state.qcView === "ssm") { compCard.append(h("h3", null, "Compensation"), compViewBar()); ssmPanel().forEach((o) => compCard.appendChild(o)); return; }
        const singles = state.tubes.filter((t) => t.role === "single");
        const unst = state.tubes.find((t) => t.role === "unstained");
        const out = [h("h3", null, "Compensation"), compViewBar(), spillBadge(), compBox, F.field("Matrix source", compSrc)];
        out.push(h("p", { class: "fig-hint" }, "Tag FCS samples as Single-stain control (and one as Unstained control) in the FCS sample panel, then compute a matrix. E_comp = E_raw \u00d7 S\u207b\u00b9 is applied to the linear values."));
        const compute = btn("Compute Spillover (" + singles.length + " control" + (singles.length === 1 ? "" : "s") + ")", () => {
          errorEl.textContent = "";
          try {
            const chans = state.tubes[0].ds.channels;
            const stains = singles.map((t) => ({ name: t.name, channel: t.stain, columns: columnsRaw(t), count: t.ds.count }));
            if (stains.some((s) => !(s.channel >= 0))) throw new Error("Choose the stained channel for every single-stain FCS sample.");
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
      const TOOLS = [["rect", "Rectangle", "R"], ["poly", "Polygon", "P"], ["lasso", "Freehand Lasso", "L"], ["magnet", "Magnetic Density", "M"], ["ellipse", "Rotatable Ellipse", "E"], ["quad", "Quadrant"], ["fquad", "Flexible Quadrant"], ["interval", "Interval (1D)"], ["thrh", "2D Threshold Line: Horizontal (Y)"], ["thrv", "2D Threshold Line: Vertical (X)"]];
      const ON_BAR = ["rect", "poly", "quad", "ellipse", "interval", "lasso", "fquad"];
      const TOOL_HINTS = {
        rect: "Click and drag to draw a rectangle. Esc cancels.",
        poly: "Click to place polygon vertices; double-click or press Enter to close; Esc to cancel.",
        lasso: "Press and drag a loop around the events; on release it is simplified (Ramer\u2013Douglas\u2013Peucker) into a polygon whose vertices you can drag.",
        magnet: "Click or drag on a cluster: the gate snaps to the nearest density peak and follows the iso-density contour at the chosen level. Release to keep it.",
        ellipse: "Drag a box to place an ellipse; then drag its handles to resize it and the round handle to rotate it.",
        quad: "Click once to place the quadrant cross.",
        fquad: "Click once to place the cross; then drag the centre to move it, or any arm handle to change that boundary\u2019s angle.",
        interval: "Click and drag along the X axis to mark an interval.",
        thrh: "Move over the plot: a dashed preview line shows its value and the Above / Below split. Click to place a horizontal Y threshold.",
        thrv: "Move over the plot: a dashed preview line shows its value and the Above / Below split. Click to place a vertical X threshold.",
        none: "",
      };
      /** Small "?" next to the toolbar: the long instruction for the current tool lives in its hover text, not on the page. */
      const hintTip = h("span", { class: "fcs-tip", tabindex: "0", role: "img" }, "?");
      function setHint(text) { hintTip.title = text; hintTip.setAttribute("aria-label", text); }
      const tipOf = (text) => { const e = h("span", { class: "fcs-tip", tabindex: "0", role: "img", title: text, "aria-label": text }, "?"); return e; };
      const EDIT_HINT = "Drag a handle to reshape the selected gate, drag inside it to move it, press Delete to remove it, double-click its label to rename.";
      // The drawing tools sit behind one compact menu so the toolbar stays short.
      const toolSummary = h("summary", { class: "btn fcs-gatemenu-sum", title: "Gate utilities: magnetic density, 1D split, complement, Time QC, remove all, shortcuts", "aria-label": "Gate utilities" }, h("span", { class: "fcs-gatemenu-label" }, "More"), icon("more", 14));
      const toolPanel = h("div", { class: "fcs-gatemenu-panel", role: "menu" });
      const toolRow = h("details", { class: "fcs-tools fcs-gatemenu" }, toolSummary, toolPanel);
      TOOLS.forEach(([id, label, key]) => {
        if (ON_BAR.includes(id)) return;
        toolBtns[id] = btn(key ? label + "  (" + key + ")" : label, () => { setTool(state.tool === id ? "none" : id); toolRow.open = false; }, "fcs-menuitem", "Draw a " + label.toLowerCase() + " gate on the plot");
        toolPanel.appendChild(toolBtns[id]);
      });
      toolPanel.appendChild(h("hr", { class: "fcs-menusep" }));
      toolPanel.appendChild(btn("1D Bisector / Auto-Valley split", () => { toolRow.open = false; autoValley(); }, "fcs-menuitem", "Split the X channel into Negative and Positive gates at the density valley between two modes, or at the control 99th percentile when there is no valley"));
      toolPanel.appendChild(btn("Complement of selected gate (NOT)", () => { toolRow.open = false; complementOf(state.selGate || state.activeGate); }, "fcs-menuitem", "Create a gate holding every event of the parent that is not in the selected gate"));
      function closeMenu(e) { if (!toolRow.contains(e.target)) toolRow.open = false; else if (toolRow.open) document.addEventListener("click", closeMenu, { once: true }); }
      toolRow.addEventListener("toggle", () => { if (toolRow.open) setTimeout(() => document.addEventListener("click", closeMenu, { once: true }), 0); });
      const magnetSlider = F.slider("Contour level", { min: 5, max: 50, step: 1, value: 20, format: (v) => v + "% of peak", onChange: (v) => { state.magnet.frac = v; if (state.draft && state.draft.type === "magnet") { updateMagnet(state.draft.p); drawOverlay(); } } });
      const adaptBox = F.checkbox("Per-sample density adapt", false, (e) => { state.magnet.adapt = e.target.checked; });
      adaptBox.title = "Re-centre this polygon on each sample\u2019s own density peak (shift limited to 12% of the axis range)";
      const magnetOpts = h("div", { class: "fcs-magnet-opts", hidden: "hidden" }, magnetSlider.el, adaptBox);
      magnetOpts.querySelectorAll("input").forEach((i) => i.setAttribute("data-no-remember", "1"));
      const QUICK_IDS = ON_BAR.concat(["thrh", "thrv"]);
      const quickTools = {};
      function setTool(id) {
        state.tool = id; state.draft = null; state.thrHover = null;
        Object.keys(quickTools).forEach((k) => { const on = k === "thr" ? id === "thrh" || id === "thrv" : k === id; quickTools[k].classList.toggle("is-on", on); quickTools[k].setAttribute("aria-pressed", on ? "true" : "false"); });
        if (id !== "none") state.selGate = null;
        Object.keys(toolBtns).forEach((k) => { toolBtns[k].classList.toggle("is-on", k === id); toolBtns[k].setAttribute("aria-pressed", k === id ? "true" : "false"); });
        const cur = TOOLS.find((q) => q[0] === id);
        toolSummary.firstChild.textContent = cur && !QUICK_IDS.includes(id) ? cur[1] : "More";
        toolRow.classList.toggle("is-active", id !== "none" && !QUICK_IDS.includes(id));
        if (quickTools.thr) quickTools.thr.firstChild.textContent = id === "thrv" ? "Threshold Cutoff \u2502" : id === "thrh" ? "Threshold Cutoff \u2500" : "Threshold Cutoff";
        magnetOpts.hidden = id !== "magnet";
        setHint(TOOL_HINTS[id] || EDIT_HINT);
        statusEl.textContent = "";
        renderSteps();
        draw();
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
        statusEl.textContent = "Gate added.";
      }
      function removeGate(id) {
        const kill = new Set([id]);
        let grew = true;
        while (grew) { grew = false; for (const g of state.gates) if (!kill.has(g.id) && (kill.has(g.parent) || (g.type === "bool" && (kill.has(g.a) || kill.has(g.b))))) { kill.add(g.id); grew = true; } }
        const parent = (state.gates.find((g) => g.id === id) || {}).parent || null;
        state.gates = state.gates.filter((g) => !kill.has(g.id));
        if (kill.has(state.activeGate)) state.activeGate = parent;
        if (kill.has(state.selGate)) state.selGate = null;
        invalidate(); refreshAll();
      }
      /** The four quadrants placed by one click share a parent, axes and cross position; they move and delete together. */
      function quadGroup(q) {
        return state.gates.filter((g) => g.type === "quad" && g.parent === q.parent && g.x === q.x && g.y === q.y && g.quad.sx === q.quad.sx && g.quad.sy === q.quad.sy);
      }
      function deleteSelected() {
        const q = state.gates.find((g) => g.id === state.selGate);
        if (!q) return;
        (q.type === "quad" ? quadGroup(q) : q.thr ? thrGroup(q) : [q]).forEach((g) => { if (state.gates.some((x) => x.id === g.id)) removeGate(g.id); });
        state.selGate = null;
        invalidate(); refreshAll();
      }
      // ---------- undo / redo of gate edits ----------
      const hist = { past: [], future: [], cur: "[]" };
      const histSnap = () => JSON.stringify(state.gates);
      function histReset() { hist.past = []; hist.future = []; hist.cur = histSnap(); updateHistBtns(); }
      /** Called after every finished edit: when the gates differ from the last snapshot, that snapshot becomes one undo step. */
      function histCommit() {
        const sn = histSnap();
        if (sn === hist.cur) return;
        hist.past.push(hist.cur); if (hist.past.length > 100) hist.past.shift();
        hist.future.length = 0; hist.cur = sn; updateHistBtns();
      }
      function histRestore(sn) {
        state.gates = JSON.parse(sn); hist.cur = sn;
        if (state.activeGate && !state.gates.some((g) => g.id === state.activeGate)) state.activeGate = null;
        if (state.selGate && !state.gates.some((g) => g.id === state.selGate)) state.selGate = null;
        invalidate(); refreshAll();
      }
      function undo() { if (!hist.past.length) return; hist.future.push(hist.cur); histRestore(hist.past.pop()); statusEl.textContent = "Undone."; }
      function redo() { if (!hist.future.length) return; hist.past.push(hist.cur); histRestore(hist.future.pop()); statusEl.textContent = "Redone."; }
      const undoBtn = btn("", undo, "fcs-undo fcs-iconbtn", "Undo the last gate edit (Ctrl+Z)");
      const redoBtn = btn("", redo, "fcs-redo fcs-iconbtn", "Redo (Ctrl+Y)");
      [[undoBtn, "undo", "Undo"], [redoBtn, "redo", "Redo"]].forEach(([b, g, w]) => { b.setAttribute("aria-label", w); b.appendChild(icon(g)); });
      function updateHistBtns() { undoBtn.disabled = !hist.past.length; redoBtn.disabled = !hist.future.length; }
      updateHistBtns();
      document.addEventListener("keydown", function histKeys(e) {
        if (!root.isConnected) { document.removeEventListener("keydown", histKeys); return; }
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const k = e.key.toLowerCase();
        if (k !== "z" && k !== "y") return;
        const tag = (e.target && e.target.tagName) || "";
        const typing = tag === "INPUT" ? !/^(range|checkbox|radio|color|button|file)$/i.test(e.target.type || "text") : /^(TEXTAREA|SELECT)$/.test(tag);
        if (typing || (e.target && e.target.isContentEditable) || !activeTube() || state.tab === "studio" || state.tab === "cluster" || state.tab === "fit") return;
        e.preventDefault();
        if (k === "y" || e.shiftKey) redo(); else undo();
      });
      function selectGate(id) {
        if (state.selGate === id) return;
        state.selGate = id; state.selVertex = null;
        renderGateList(); updateDeleteBtn(); draw(); renderThrBar();
        if (id && state.tool === "none") setHint(EDIT_HINT);
      }
      /** Bring a gate back onto the plot for editing: show its parent population on its own axes and select it. */
      function revealGate(id, keepFocus) {
        const g = state.gates.find((q) => q.id === id);
        if (!g) return;
        if (g.type === "bool") { state.selGate = id; state.tab = "gates"; applyTab(); renderGateList(); updateDeleteBtn(); return; }
        state.activeGate = g.parent || null;
        const cx = chanOf(g.x), cy = g.y ? chanOf(g.y) : null;
        if (cx) { state.xName = cx.name; if (g.tx) { state.kind[cx.name] = g.tx.kind; if (g.tx.kind === "asinh" && g.tx.cof > 0) state.cof[cx.name] = g.tx.cof; if (g.tx.kind === "biex" && g.tx.cof > 0) state.negW[cx.name] = g.tx.cof; } }
        if (cy) { state.yName = cy.name; if (g.ty) { state.kind[cy.name] = g.ty.kind; if (g.ty.kind === "asinh" && g.ty.cof > 0) state.cof[cy.name] = g.ty.cof; if (g.ty.kind === "biex" && g.ty.cof > 0) state.negW[cy.name] = g.ty.cof; } }
        const oneD = g.type === "interval" || g.type === "time";
        if (oneD && !is1D(state.mode)) { state.mode = "hist"; modeSel.value = "hist"; }
        if (!oneD && is1D(state.mode)) { state.mode = "pseudocolor"; modeSel.value = "pseudocolor"; }
        state.selGate = id; state.tool = "none";
        Object.keys(toolBtns).forEach((k) => toolBtns[k].classList.remove("is-on"));
        setHint(EDIT_HINT);
        fillSelects(); refreshAll();
        if (keepFocus) { const el = gateList.querySelector('[data-gate="' + id + '"] input[type="text"]'); if (el) el.focus(); }
      }
      function editGateName(id) {
        state.tab = "gates"; applyTab();
        const el = gateList.querySelector('[data-gate="' + id + '"] input[type="text"]');
        if (el) { el.focus(); el.select(); }
      }
      /** A pin next to a gate that has its own boundary for one or more samples; filled when the sample on screen uses it. */
      function pinBadge(g) {
        const ids = G.overrideIds(g); if (!ids.length) return null;
        const t = activeTube(), here = !!(t && g.ovr[t.id]);
        const names = ids.map((id) => (state.tubes.find((o) => o.id === id) || {}).name).filter(Boolean);
        const b = h("span", { class: "fcs-pin" + (here ? " is-here" : ""), title: "Custom boundary on " + names.join(", ") + (here ? " (this sample)" : "") + "; other samples use the global gate", "aria-label": "Sample-specific boundary" }, XK.ui.glyph("pin", 13));
        return b;
      }
      /** Dashed empty-state box with a one-click starter (the same Cells and Singlets scaffold as Auto Gates). */
      function emptyGates() {
        const b = btn("+ Auto-Gate Cells & Singlets", () => starterBtn.click(), "btn-primary fcs-empty-go", "Add starter Cells (FSC-A / SSC-A) and Singlets (FSC-A / FSC-H) gates scaled to this file");
        b.disabled = !state.tubes.length;
        return h("div", { class: "fcs-nogates fcs-emptybox" }, h("p", null, "No gates yet"), h("p", { class: "fig-hint" }, "Draw one on the plot, or start from a first guess:"), b);
      }
      function renderGateList() {
        gateList.textContent = "";
        if (!state.gates.length) { gateList.appendChild(emptyGates()); fillBoolSelects(); return; }
        const depth = (g) => { let d = 0, p = g; while (p && p.parent && d < 20) { p = state.gates.find((x) => x.id === p.parent); d++; } return d; };
        const order = [];
        const walk = (pid) => state.gates.filter((g) => (g.parent || null) === pid).forEach((g) => { order.push(g); walk(g.id); });
        walk(null);
        for (const g of order) {
          const nm = F.textInput(g.name, "", () => { g.name = nm.value || g.name; invalidate(); renderCrumbs(); renderStats(); draw(); histCommit(); });
          nm.setAttribute("aria-label", "Name of gate " + g.name);
          nm.addEventListener("focus", () => {
            const cx = chanOf(state.xName), cy = chanOf(state.yName);
            if (g.type !== "bool" && cx && view && !gateShown(g, cx, cy)) { revealGate(g.id, true); return; }
            if (state.selGate !== g.id) { state.selGate = g.id; updateDeleteBtn(); gateList.querySelectorAll(".fcs-gate").forEach((r) => r.classList.toggle("is-selected", r.getAttribute("data-gate") === g.id)); draw(); }
          });
          const color = h("input", { type: "color", class: "fcs-gate-color", value: g.color || "#111111", title: "Outline colour of this gate", "aria-label": "Colour of gate " + g.name });
          color.setAttribute("data-no-remember", "1");
          color.addEventListener("input", () => { g.color = color.value; draw(); });
          color.addEventListener("change", () => histCommit());
          const go = btn(XK.ui.glyph("chevron", 14), () => { state.activeGate = g.id; refreshAll(); }, "fcs-gate-go fcs-hover", "Show only the events inside this gate; new gates are drawn inside it");
          go.setAttribute("aria-label", "Gate on " + g.name);
          const del = btn(XK.ui.glyph("trash", 14), () => { state.selGate = g.id; deleteSelected(); }, "fcs-gate-del fcs-icon fcs-hover", "Delete this gate and its children");
          del.setAttribute("aria-label", "Delete gate " + g.name);
          const bg = btn(XK.ui.glyph("layers", 14), () => { g.backgate = !g.backgate; if (!g.backgate) delete g.backgate; renderGateList(); draw(); }, "fcs-icon fcs-bg fcs-hover" + (g.backgate ? " is-on" : ""),
            "Backgate overlay: draw this gate\u2019s events in an accent colour on every scatter plot, to check that the parent gates did not clip them");
          bg.setAttribute("aria-pressed", g.backgate ? "true" : "false");
          bg.setAttribute("aria-label", "Backgate overlay for " + g.name);
          const typeLabel = g.type === "time" ? "Time QC" : g.type === "bool" ? (G.BOOL_OPS[g.op] || "NOT") : g.type;
          const pct = h("span", { class: "fcs-gate-pct", "data-pct": g.id, title: typeLabel + (g.type === "bool" ? ": share of all events" : ": % of the parent population") }, "");
          const row = h("div", { class: "fcs-gate" + (g.id === state.activeGate ? " is-active" : "") + (g.id === state.selGate ? " is-selected" : ""), "data-gate": g.id, style: "padding-left:" + (g.type === "bool" ? 0 : depth(g) * 12) + "px", title: g.type === "bool" ? G.boolLabel(g, state.gates) : null },
            color, nm, pinBadge(g), pct, h("span", { class: "fcs-gate-acts" }, g.type === "bool" ? null : btn("+ NOT", () => complementOf(g.id), "fcs-not fcs-hover", "Create the complement of " + g.name + ": every event of its parent that is not in it"), go, bg, del));
          gateList.appendChild(row);
        }
        updateGatePcts();
        fillBoolSelects();
      }
      /** The % Parent pill of every row of the gate tree (share of all events for a Boolean gate). */
      function updateGatePcts() {
        const t = activeTube(); if (!t) return;
        const ms = masksFor(t);
        gateList.querySelectorAll(".fcs-gate-pct").forEach((el) => {
          const g = state.gates.find((q) => q.id === el.getAttribute("data-pct")), m = g && ms.get(g.id);
          if (!m) { el.textContent = ""; return; }
          const pm = g.parent ? ms.get(g.parent) : null, den = pm ? pm.count : t.ds.count;
          el.textContent = den ? pctTxt((m.count / den) * 100) : "n/a";
        });
      }
      const sampleTitle = h("span", { class: "fcs-sampletitle" });
      // Population selector: the current population (with its share of all events) opens a menu of every gate.
      const gatePopSelLabel = h("span", { class: "fcs-popsel-l" });
      const gatePopSelPanel = h("div", { class: "fcs-pop-panel fcs-popsel-panel", role: "listbox", "aria-label": "Population" });
      const gatePopSel = h("details", { class: "fcs-pop fcs-popsel" }, h("summary", { class: "fcs-crumb is-current fcs-pop-sum", title: "Choose the population shown in the plot" }, gatePopSelLabel, icon("chevD", 12)), gatePopSelPanel);
      gatePopSel.addEventListener("toggle", () => { if (gatePopSel.open) document.querySelectorAll("details.fcs-pop[open]").forEach((o) => { if (o !== gatePopSel) o.open = false; }); });
      function renderCrumbs() {
        crumbs.textContent = "";
        const t = activeTube();
        sampleTitle.textContent = t ? t.name : "";
        sampleTitle.title = t ? "Sample shown in the plot below" + (state.comp && columnsOf(t).applied ? " (compensated)" : "") : "";
        if (!t) { gatePopSelLabel.textContent = ""; gatePopSelPanel.textContent = ""; return; }
        const items = G.breadcrumb(state.gates, state.activeGate, masksFor(t), t.ds.count);
        items.forEach((it, i) => {
          const label = it.name + " (" + (isFinite(it.pct) ? (it.pct >= 99.995 ? "100" : it.pct.toFixed(1)) : "n/a") + "%)";
          if (i < items.length - 1) {
            const b = h("button", { type: "button", class: "fcs-crumb" }, label);
            b.title = "Show this population";
            b.addEventListener("click", () => { state.activeGate = it.id; state.selGate = null; refreshAll(); });
            crumbs.appendChild(b);
            crumbs.appendChild(h("span", { class: "fcs-crumb-sep", "aria-hidden": "true" }, "/"));
          } else { gatePopSelLabel.textContent = label; gatePopSelLabel.title = label; }
        });
        crumbs.appendChild(gatePopSel);
        // Child gates of the shown population, then the shortcut that starts a new one.
        const ms = masksFor(t), parentId = state.activeGate || null;
        state.gates.filter((g) => (g.parent || null) === parentId && g.type !== "bool" && !g.thr).forEach((g) => {
          const e = ms.get(g.id), pct = e && e.parentCount ? (e.count / e.parentCount) * 100 : NaN;
          const c = h("button", { type: "button", class: "fcs-crumb fcs-crumb-child", title: "Open gate " + g.name }, g.name + " (" + (isFinite(pct) ? pct.toFixed(1) : "n/a") + "%)");
          c.addEventListener("click", () => { state.activeGate = g.id; state.selGate = null; refreshAll(); });
          crumbs.appendChild(h("span", { class: "fcs-crumb-sep", "aria-hidden": "true" }, "\u203a"));
          crumbs.appendChild(c);
        });
        const drawG = h("button", { type: "button", class: "fcs-crumb fcs-crumb-add", title: "Draw a new gate inside the shown population" }, XK.ui.glyph("plus", 12), h("span", null, "Draw Gate"));
        drawG.addEventListener("click", () => setTool("rect"));
        crumbs.appendChild(drawG);
        gatePopSelPanel.textContent = "";
        const pick = (id) => { gatePopSel.open = false; state.activeGate = id; state.selGate = null; refreshAll(); };
        const depth = (g) => { let d = 0, q = g; while (q && q.parent && d < 12) { q = state.gates.find((x) => x.id === q.parent); d++; } return d; };
        const opt = (id, name, d) => { const b = h("button", { type: "button", class: "fcs-menuitem btn" + (id === state.activeGate ? " is-on" : ""), role: "option", "aria-selected": id === state.activeGate ? "true" : "false", style: d ? "padding-left:" + (10 + d * 12) + "px" : null }, name); b.addEventListener("click", () => pick(id)); gatePopSelPanel.appendChild(b); };
        opt(null, "All events", 0);
        state.gates.forEach((g) => opt(g.id, g.name, depth(g) + 1));
        if (state.activeGate) { const e = h("button", { type: "button", class: "fcs-menuitem btn fcs-popsel-edit", title: "Edit this gate on its parent plot" }, "Edit this gate"); e.addEventListener("click", () => { gatePopSel.open = false; revealGate(state.activeGate); }); gatePopSelPanel.appendChild(e); }
      }
      const starterBtn = btn("Auto Gates", () => {
        errorEl.textContent = "";
        const t = activeTube(); if (!t) { errorEl.textContent = "Open an FCS sample first."; return; }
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
      }, "btn-primary", "Quick-suggest starter gates: scaffold Cells (FSC-A / SSC-A) and Singlets (FSC-A / FSC-H) in one click");
      const deleteBtn = h("button", { type: "button", class: "btn fcs-delete", title: "Delete the selected gate (Delete key)", disabled: "disabled" }, XK.ui.glyph("trash", 14), h("span", { class: "fcs-delete-label" }, "Delete"));
      deleteBtn.addEventListener("click", () => deleteSelected());
      function updateDeleteBtn() { deleteBtn.disabled = !state.selGate; }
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
      const tplExport = btn("Save Gate Template", () => { if (!state.gates.length) { errorEl.textContent = "Draw a gate first."; return; } XK.data.download("fcs-gating-template.json", G.templateToJSON(state.gates.map((g) => { const c = g.ovr ? Object.assign({}, g) : g; if (g.ovr) delete c.ovr; return c.thr && c.thr.per ? Object.assign({}, c, { thr: { axis: c.thr.axis, v: c.thr.v, id: c.thr.id, side: c.thr.side } }) : c; }), { software: "Xook " + (XK.version || ""), active: state.activeGate, axes: { kind: state.kind, cof: state.cof, globalCof: state.globalCof } }), "application/json;charset=utf-8"); }, "", "Save the gate hierarchy, channels, geometry and axis transforms as an open .json file");
      const tplFile = h("input", { type: "file", accept: ".json,application/json", hidden: "hidden" });
      tplFile.setAttribute("data-no-remember", "1");
      tplFile.addEventListener("change", () => {
        const f = tplFile.files && tplFile.files[0]; if (!f) return;
        const r = new FileReader();
        r.onload = () => { try { applyTemplate(G.templateParse(String(r.result))); } catch (e) { errorEl.textContent = e.message; } };
        r.readAsText(f); tplFile.value = "";
      });
      const tplImport = btn("Load Gate Template", () => tplFile.click(), "", "Apply a saved gate template to every loaded FCS sample and recalculate all statistics");
      /** Apply a parsed template: map its channels onto the active sample, restore its axis settings, recalculate every sample. */
      function applyTemplate(tp) {
        errorEl.textContent = "";
        const t = activeTube();
        const m = t ? G.mapTemplate(tp.gates, t.ds.channels) : { gates: tp.gates, missing: [], renamed: 0 };
        state.gates = m.gates; state.activeGate = null; state.selGate = null;
        Object.assign(state.kind, tp.axes.kind); Object.assign(state.cof, tp.axes.cof);
        if (tp.axes.globalCof) { state.globalCof = tp.axes.globalCof; gCof.value = String(tp.axes.globalCof); }
        invalidate(); fillSelects(); refreshAll();
        const lacking = state.tubes.filter((q) => G.mapTemplate(m.gates, q.ds.channels).missing.length).map((q) => q.name);
        statusEl.textContent = "Template loaded: " + m.gates.length + " gate" + (m.gates.length === 1 ? "" : "s") + " applied to " + state.tubes.length + " FCS sample" + (state.tubes.length === 1 ? "" : "s") + (m.renamed ? "; " + m.renamed + " channel name" + (m.renamed === 1 ? "" : "s") + " matched by name or stain" : "")
          + (m.missing.length ? ". Not found in the active sample: " + m.missing.join(", ") : "") + (lacking.length ? ". Missing channels in: " + lacking.join(", ") : "") + ".";
      }

      // ---------- Boolean gates (set algebra on two populations) ----------
      const boolOp = sel("and", Object.keys(G.BOOL_OPS).map((k) => ({ value: k, label: G.BOOL_OPS[k] })), () => {});
      const boolA = sel("", [], () => {}), boolB = sel("", [], () => {});
      const boolName = F.textInput("", "auto name", () => {});
      boolName.setAttribute("aria-label", "Name of the Boolean gate");
      function fillBoolSelects() {
        const o = state.gates.map((g) => ({ value: g.id, label: g.name }));
        const keepA = boolA.value, keepB = boolB.value;
        setOptions(boolA, o, keepA); setOptions(boolB, o, keepB);
        if (o.length > 1 && boolA.value === boolB.value) boolB.value = o.find((x) => x.value !== boolA.value).value;
        boolCreate.disabled = o.length < 2;
      }
      const boolCreate = btn("Create Boolean gate", () => {
        errorEl.textContent = "";
        if (!boolA.value || !boolB.value || boolA.value === boolB.value) { errorEl.textContent = "Choose two different gates for the Boolean gate."; return; }
        const g = { id: gid(), type: "bool", op: boolOp.value, a: boolA.value, b: boolB.value, parent: null, name: "" };
        g.name = uniqueName(boolName.value.trim() || G.boolLabel(g, state.gates));
        state.gates.push(g);
        boolName.value = "";
        invalidate(); refreshAll();
        statusEl.textContent = "Boolean gate added.";
      }, "btn-primary", "Combine two gates event by event: AND keeps events in both, OR keeps events in either, AND NOT keeps events in A that are not in B");
      const boolCard = h("div", { class: "fcs-bool" }, h("h3", null, "Boolean gate"),
        h("div", { class: "fcs-opts1" }, F.field("Gate A", boolA), F.field("Operation", boolOp), F.field("Gate B", boolB), F.field("Name", boolName)),
        h("p", { class: "tally-actions" }, boolCreate));

      // ---------- plotting ----------
      const plotStage = h("div", { class: "fig-stage fcs-stage" });
      let stage = plotStage;
      const legendEl = h("p", { class: "fig-hint" });

      function axisFor(t, col, c) {
        const sp = spec(c);
        let v = G.axisView(col, sp.kind, sp.cof, c.range);
        const f = G.transformFn(sp.kind, sp.cof), man = state.manual[c.name];
        // Manual limits are typed in raw data units and mapped through the axis transform.
        if (man) { const lo = f(man[0]), hi = f(man[1]); if (isFinite(lo) && isFinite(hi) && hi > lo) v = [lo, hi]; }
        return { sp, f, lo: v[0], hi: v[1], ticks: G.axisTicks(sp.kind, sp.cof, v[0], v[1]) };
      }
      function tickLabel(parent, tk, x, y, anchor, fs) {
        fs = fs || 11;
        const t = sv("text", { x, y, "text-anchor": anchor, "font-size": fs, fill: "#222", style: "font-variant-numeric: tabular-nums" });
        if (tk.text !== undefined) t.textContent = tk.text;
        else {
          t.appendChild(document.createTextNode((tk.sign < 0 ? "\u2212" : "") + "10"));
          t.appendChild(sv("tspan", { dy: -fs * 0.45, "font-size": fs * 0.73 }, String(tk.exp)));
        }
        parent.appendChild(t);
      }
      function drawAxes(g, ax, ay, xLabel, yLabel, hist) {
        const X = (v) => M.l + ((v - ax.lo) / (ax.hi - ax.lo)) * PW, Y = (v) => M.t + PH - ((v - ay.lo) / (ay.hi - ay.lo)) * PH;
        g.appendChild(sv("rect", { x: M.l, y: M.t, width: PW, height: PH, fill: "#fff", stroke: "#1a1a1a", "stroke-width": 1 }));
        if (state.style.grid) {
          for (const tk of ax.ticks) if (tk.major) g.appendChild(sv("line", { x1: X(tk.pos), x2: X(tk.pos), y1: M.t, y2: M.t + PH, stroke: "#E5E7EB", "stroke-width": 1, class: "fcs-grid" }));
          if (!hist) for (const tk of ay.ticks) if (tk.major) g.appendChild(sv("line", { x1: M.l, x2: M.l + PW, y1: Y(tk.pos), y2: Y(tk.pos), stroke: "#E5E7EB", "stroke-width": 1, class: "fcs-grid" }));
        }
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
        if (state.style.axisTitles) {
          g.appendChild(sv("text", { x: M.l + PW / 2, y: H - 14, "text-anchor": "middle", "font-size": state.style.fs + 1, fill: "#111" }, xLabel));
          g.appendChild(sv("text", { x: 18, y: M.t + PH / 2, "text-anchor": "middle", "font-size": state.style.fs + 1, fill: "#111", transform: "rotate(-90 18 " + (M.t + PH / 2) + ")" }, yLabel));
        }
        return { X, Y };
      }
      const KDE_BINS = 80;
      const CMP_COLOURS = ["#4a5f8f", "#c0173a"];
      const ramp = (t) => XK.fcsStyle.colourAt(state.style.palette, t);

      const is1D = (m) => m === "hist" || m === "cdf";
      /**
       * Paint the density layer of a 2D plot into g. xs/ys are the plotted events in display space, dens the kernel density of
       * the whole parent population, box the plot rectangle. Shared by the main plot and the Figure Studio panels.
       */
      function paintDensity(g, o) {
        const { mode, xs, ys, dens, ax, ay, X, Y, box, pt } = o, rampF = o.ramp || ramp;
        const gx = (px) => (box.l + (px / dens.nx) * box.w).toFixed(1), gy = (py) => (box.t + box.h - (py / dens.ny) * box.h).toFixed(1);
        const ringsD = (rings) => rings.map((r) => r.map((p, k) => (k ? "L" : "M") + gx(p[0]) + "," + gy(p[1])).join("") + "Z").join("");
        const LV = mode === "contour" ? XK.fcsStyle.contourLevels(state.style.step) : G.CONTOUR_LEVELS, n0 = g.childNodes.length;
        const binOf = (a, b) => [Math.min(dens.nx - 1, Math.floor(((a - ax.lo) / (ax.hi - ax.lo)) * dens.nx)), Math.min(dens.ny - 1, Math.floor(((b - ay.lo) / (ay.hi - ay.lo)) * dens.ny))];
        const outliers = () => {
          // Events whose local density is below the lowest (5% of peak) contour.
          const floor = dens.max * LV[0], dots = [];
          for (let k = 0; k < xs.length; k++) { const bn = binOf(xs[k], ys[k]); if (dens.grid[bn[1] * dens.nx + bn[0]] < floor) dots.push("M" + X(xs[k]).toFixed(1) + " " + Y(ys[k]).toFixed(1) + "h0"); }
          if (dots.length) g.appendChild(sv("path", { d: dots.join(""), fill: "none", stroke: "#333", "stroke-opacity": 0.75, "stroke-width": Math.max(1.5, pt - 0.5), "stroke-linecap": "round", class: "fcs-outliers" }));
        };
        if (mode === "filled") {
          const fg = sv("g", { class: "fcs-filled" });
          LV.forEach((lv, k) => {
            const d = ringsD(G.contourRings(dens, dens.max * lv));
            if (d) fg.appendChild(sv("path", { d, fill: rampF(k / (LV.length - 1)), "fill-rule": "evenodd", stroke: "none" }));
          });
          g.appendChild(fg);
        } else if (mode === "zebra") {
          // Alternating light and dark iso-density bands: density reads in black and white, with sparse events as dots.
          const zg = sv("g", { class: "fcs-zebra" });
          LV.forEach((lv, k) => {
            const d = ringsD(G.contourRings(dens, dens.max * lv));
            if (d) zg.appendChild(sv("path", { d, fill: k % 2 ? "#ffffff" : "#8f8f8f", "fill-rule": "evenodd", stroke: "#222", "stroke-width": 0.6, "stroke-linejoin": "round" }));
          });
          g.appendChild(zg);
          outliers();
        } else if (mode === "kde") {
          // Smoothed density as a heatmap: one square per grid cell, grouped by colour class into a few paths.
          const CLASSES = 24, paths = Array.from({ length: CLASSES }, () => []);
          const cw = box.w / dens.nx, ch = box.h / dens.ny;
          for (let by = 0; by < dens.ny; by++) for (let bx = 0; bx < dens.nx; bx++) {
            const v = dens.grid[by * dens.nx + bx] / dens.max;
            if (!(v > 0.01)) continue;
            const c = Math.min(CLASSES - 1, Math.floor(Math.sqrt(v) * CLASSES));
            paths[c].push("M" + (box.l + bx * cw).toFixed(1) + " " + (box.t + box.h - (by + 1) * ch).toFixed(1) + "h" + (cw + 0.3).toFixed(2) + "v" + (ch + 0.3).toFixed(2) + "h-" + (cw + 0.3).toFixed(2) + "z");
          }
          const kg = sv("g", { class: "fcs-kde", stroke: "none" });
          paths.forEach((p, c) => { if (p.length) kg.appendChild(sv("path", { d: p.join(""), fill: rampF(c / (CLASSES - 1)) })); });
          g.appendChild(kg);
        } else if (mode === "contour") {
          const cg = sv("g", { class: "fcs-contours" });
          LV.forEach((lv, k) => {
            const d = ringsD(G.contourRings(dens, dens.max * lv));
            if (d) cg.appendChild(sv("path", { d, fill: "none", stroke: rampF(0.1 + (k / (LV.length - 1)) * 0.9), "stroke-width": 1.3, "stroke-linejoin": "round" }));
          });
          g.appendChild(cg);
          outliers();
        } else if (mode === "mono") {
          // Monochrome dots: every event in one dark colour, for greyscale print and colour-vision safety.
          const d = [];
          for (let k = 0; k < xs.length; k++) d.push("M" + X(xs[k]).toFixed(1) + " " + Y(ys[k]).toFixed(1) + "h0");
          g.appendChild(sv("path", { d: d.join(""), fill: "none", stroke: "#1F2937", "stroke-width": pt, "stroke-linecap": "round", class: "fcs-mono" }));
        } else {
          const CLASSES = 22, paths = Array.from({ length: CLASSES }, () => []);
          for (let k = 0; k < xs.length; k++) {
            const bn = binOf(xs[k], ys[k]);
            const c = Math.min(CLASSES - 1, Math.floor(Math.sqrt(dens.grid[bn[1] * dens.nx + bn[0]] / dens.max) * CLASSES));
            paths[c].push("M" + X(xs[k]).toFixed(1) + " " + Y(ys[k]).toFixed(1) + "h0");
          }
          const dots = sv("g", { "stroke-linecap": "round", "stroke-width": pt, fill: "none" });
          paths.forEach((p, c) => { if (p.length) dots.appendChild(sv("path", { d: p.join(""), stroke: rampF(c / (CLASSES - 1)) })); });
          g.appendChild(dots);
        }
        if (state.style.opacity < 1) for (let k = n0; k < g.childNodes.length; k++) g.childNodes[k].setAttribute("opacity", String(state.style.opacity));
      }
      const plotCache = new Map();
      let rasterArgs = null;
      /** A signature of the population that is on screen: the active gate and everything it is built from. */
      function popSig(gateId) {
        const seen = new Set(), out = [];
        const walk = (id) => {
          if (!id || seen.has(id)) return;
          seen.add(id);
          const g = state.gates.find((x) => x.id === id);
          if (!g) return;
          out.push(JSON.stringify(g)); walk(g.parent);
          if (g.type === "bool") { walk(g.a); walk(g.b); }
        };
        walk(gateId);
        return out.join(";");
      }
      /**
       * Dot plots: the events are painted once into an offscreen canvas and placed in the SVG as an aligned image, so a gate drag
       * never repaints tens of thousands of dots. exportSvg() swaps the image for the same dots as vector marks.
       */
      function paintRaster(g, hit, o) {
        const dpr = Math.min(2, window.devicePixelRatio || 1), CLASSES = 22;
        const key = [o.mode, o.pt, PW, PH, dpr, o.X(o.ax.lo), o.X(o.ax.hi), state.style.palette, state.style.opacity].join("|");
        let url = hit.raster.get(key);
        if (!url) {
          const cv = document.createElement("canvas");
          cv.width = Math.round(PW * dpr); cv.height = Math.round(PH * dpr);
          const cx = cv.getContext("2d");
          cx.scale(dpr, dpr); cx.globalAlpha = state.style.opacity;
          const dens = o.dens, r = Math.max(0.5, o.pt / 2), cls = Array.from({ length: CLASSES }, () => []);
          for (let k = 0; k < o.xs.length; k++) {
            const bx = Math.min(dens.nx - 1, Math.floor(((o.xs[k] - o.ax.lo) / (o.ax.hi - o.ax.lo)) * dens.nx)), by = Math.min(dens.ny - 1, Math.floor(((o.ys[k] - o.ay.lo) / (o.ay.hi - o.ay.lo)) * dens.ny));
            cls[Math.min(CLASSES - 1, Math.floor(Math.sqrt(dens.grid[by * dens.nx + bx] / dens.max) * CLASSES))].push(k);
          }
          cls.forEach((list, c) => {
            if (!list.length) return;
            cx.fillStyle = o.mode === "mono" ? "#1F2937" : ramp(c / (CLASSES - 1));
            cx.beginPath();
            for (const k of list) { const px = o.X(o.xs[k]) - M.l, py = o.Y(o.ys[k]) - M.t; cx.moveTo(px + r, py); cx.arc(px, py, r, 0, 6.2832); }
            cx.fill();
          });
          url = cv.toDataURL("image/png");
          hit.raster.set(key, url);
          if (hit.raster.size > 3) hit.raster.delete(hit.raster.keys().next().value);
        }
        rasterArgs = o;
        g.appendChild(sv("image", { href: url, x: M.l, y: M.t, width: PW, height: PH, preserveAspectRatio: "none", class: "fcs-raster", style: "pointer-events:none;image-rendering:auto" }));
      }
      function redraw(rescale) {
        void rescale;
        invalidate();
        draw(); renderCrumbs(); renderStats(); renderSteps(); updateGatePcts(); histCommit();
      }
      // ---------- FCS Integrity Guard: a warning badge whenever the reader had to repair a file ----------
      const integrityEl = h("div", { class: "fcs-loaded-only", "aria-live": "polite" });
      function renderIntegrity() {
        integrityEl.textContent = "";
        const items = [];
        state.tubes.forEach((t) => (t.ds.repairs || []).forEach((m) => items.push(t.name + ": " + m)));
        if (!items.length) { integrityEl.hidden = true; return; }
        integrityEl.hidden = false;
        integrityEl.appendChild(h("div", { class: "fcs-integrity", role: "status" },
          XK.ui.glyph("info", 14), h("b", null, "FCS Integrity Guard: " + items.length + " auto-repair" + (items.length === 1 ? "" : "s")),
          h("span", null, "The file was read after fixing the items below. Verify the compensation matrix and channel names before you rely on the numbers."),
          h("ul", null, items.slice(0, 12).map((m) => h("li", null, m)), items.length > 12 ? h("li", null, "and " + (items.length - 12) + " more") : null)));
      }
      function refreshAll() {
        renderIntegrity(); renderStrip(); renderTubeCard(); renderComp(); renderGateList(); renderCrumbs(); draw(); renderStats();
        renderSteps(); updateBadge(); updateDeleteBtn(); updateAnomaly(); renderThrBar(); syncCompBar(); updateNav(); histCommit();
      }

      const COARSE = window.matchMedia ? window.matchMedia("(pointer: coarse)") : { matches: false };
      let overlay = null, view = null;
      let pvReady = false;
      function draw() { withOv(drawCore); if (pvReady) updatePreview(); if (cohortSync) cohortSync(); }
      function drawCore() {
        stage.textContent = "";
        svgEl = null; view = null;
        setMargins(false);
        const t = activeTube();
        root.classList.toggle("fcs-is-empty", !t);
        if (!t) {
          stage.appendChild(h("div", { class: "fcs-empty" }, drop));
          return;
        }
        if (state.tab === "studio") { renderStudio(); return; }
        if (state.tab === "comp") { renderQC(); return; }
        if (state.tab === "cluster") { drawCluster(); return; }
        if (state.fit.mode !== "off") { drawFit(t); return; }
        const cols = columnsOf(t).columns;
        layoutField.hidden = true; stagSlider.el.hidden = true;
        syncPills();
        cmpField.hidden = is1D(state.mode) || state.mode === "kinetics";
        if (state.mode === "kinetics" && !t.ds.channels.some((c) => c.isTime)) {
          stage.appendChild(h("div", { class: "fcs-empty" }, h("p", { class: "hint" }, "Time Kinetics needs a Time channel, and this FCS sample has none. Pick another plot type.")));
          legendEl.textContent = "";
          return;
        }
        const cx = chanOf(state.xName), cy = chanOf(state.yName);
        if (!cx || !cy) return;
        const xi = chanIndex(t.ds, cx.name), yi = chanIndex(t.ds, cy.name);
        setMargins(!!state.marginals && !is1D(state.mode) && state.mode !== "kinetics");
        syncAxisCtl();
        const svg = sv("svg", { xmlns: NS, width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "font-family": "Arial, Helvetica, sans-serif", class: "fcs-plot" });
        svg.appendChild(sv("rect", { width: W, height: H, fill: "#ffffff" }));
        const g = sv("g", {});
        svg.appendChild(g);
        const mask = popMask(t, state.activeGate);
        const popName = state.activeGate ? (state.gates.find((q) => q.id === state.activeGate) || {}).name : "All events";
        let ax = axisFor(t, cols[xi], cx);
        let ay;
        if (is1D(state.mode)) {
          const cdf = state.mode === "cdf";
          ay = { lo: 0, hi: state.norm === "mode" ? 1.08 : 1, ticks: [] };
          const sc = cdf ? drawAxes(g, ax, { lo: 0, hi: 1.08, ticks: [0, 0.5, 1].map((v) => ({ pos: v, major: true, text: v === 1 ? "1.0" : String(v) })) }, cx.label, "Cumulative fraction of events", false)
            : drawAxes(g, ax, { lo: 0, hi: 1, ticks: [] }, cx.label, state.norm === "mode" ? "Normalised to mode" : "Normalised to unit area", true);
          view = { ax, ay: { lo: 0, hi: 1 }, X: sc.X, Y: sc.Y, hist: true };
          const hs = [];
          state.tubes.forEach((q, i) => {
            const qx = chanIndex(q.ds, cx.name); if (qx < 0) return;
            if (q.ovOff && q !== t) return;
            const qm = popMask(q, state.activeGate);
            let hist = G.histogram(columnsOf(q).columns[qx], qm, ax.f, ax.lo, ax.hi, 160, cdf ? "area" : state.norm);
            if (cdf) { let run = 0; const acc = Float64Array.from(hist, (v) => (run += v)); hist = acc.map((v) => v / (run || 1)); }
            hs.push({ q, i, hist });
          });
          const stag = !cdf && state.layout === "stagger" && hs.length > 1;
          stagSlider.el.hidden = !stag;
          const top = Math.max.apply(null, hs.map((o) => Math.max.apply(null, Array.from(o.hist)))) || 1;
          const step = top * (state.stagStep > 0 ? state.stagStep : 0.62), offs = hs.map((o, k) => (stag ? k * step : 0));
          view.ay = { lo: 0, hi: stag ? top * 1.08 + step * (hs.length - 1) : top * 1.08 };
          view.Y = (v) => M.t + PH - (v / view.ay.hi) * PH;
          const order = stag ? hs.map((o, k) => k).reverse() : hs.map((o, k) => k);
          order.forEach((k) => {
            const o = hs[k], off = offs[k], col = TUBE_COLOURS[o.i % TUBE_COLOURS.length];
            const d = Array.from(o.hist).map((v, j) => (j ? "L" : "M") + (M.l + ((j + 0.5) / 160) * PW).toFixed(1) + "," + view.Y(v + off).toFixed(1)).join("");
            const base = view.Y(off).toFixed(1);
            if (!cdf) g.appendChild(sv("path", { d: d + "L" + (M.l + PW) + "," + base + "L" + M.l + "," + base + "Z", fill: col, "fill-opacity": 0.28, stroke: "none" }));
            g.appendChild(sv("path", { d, fill: "none", stroke: col, "stroke-width": 1.5, "stroke-linejoin": "round" }));
            if (stag) {
              g.appendChild(sv("line", { x1: M.l, x2: M.l + PW, y1: base, y2: base, stroke: col, "stroke-opacity": 0.35, "stroke-width": 0.8 }));
              const cs = G.channelStats(columnsOf(o.q).columns[chanIndex(o.q.ds, cx.name)], popMask(o.q, state.activeGate));
              const med = cs.median, gm = cs.gmean;
              g.appendChild(sv("text", { x: M.l + 8, y: view.Y(off) - 5, "font-size": 11, "font-weight": 600, fill: "#222" }, o.q.name + (o.q.role === "fmo" ? " (FMO)" : "")));
              const mx = ax.f(med);
              if (mx >= ax.lo && mx <= ax.hi) g.appendChild(sv("line", { x1: view.X(mx), x2: view.X(mx), y1: view.Y(off), y2: view.Y(off) - 14, stroke: col, "stroke-width": 1.4 }));
              g.appendChild(sv("text", { x: M.l + PW - 6, y: view.Y(off) - 5, "text-anchor": "end", "font-size": 10.5, fill: "#444", style: "font-variant-numeric: tabular-nums" },
                "Median " + f1(med, 1) + (isFinite(gm) ? " \u00b7 gMFI " + f1(gm, 1) : "")));
            }
          });
          if (!stag) hs.forEach((o, k) => {
            const lx = M.l + 12, ly = M.t + 16 + k * 15;
            g.appendChild(sv("rect", { x: lx, y: ly - 9, width: 10, height: 10, fill: TUBE_COLOURS[o.i % TUBE_COLOURS.length] }));
            const med = G.channelStats(columnsOf(o.q).columns[chanIndex(o.q.ds, cx.name)], popMask(o.q, state.activeGate)).median;
            g.appendChild(sv("text", { x: lx + 15, y: ly, "font-size": 11, fill: "#222", style: "font-variant-numeric: tabular-nums" }, o.q.name + (o.q.role === "fmo" ? " (FMO)" : "") + (isFinite(med) ? " \u00b7 median " + f1(med, 1) : "")));
          });
          fmoLines(g, t, cx, null, ax, null, view);
        } else if (state.mode === "kinetics") {
          // Median of the Y channel in equal time bins, one line per FCS sample: drift, clogs and bleaching show as slopes or steps.
          const ti = t.ds.channels.findIndex((c) => c.isTime);
          const series = [];
          let tmax = 0;
          state.tubes.forEach((q, i) => {
            const qt = q.ds.channels.findIndex((c) => c.isTime), qy = chanIndex(q.ds, cy.name);
            if (qt < 0 || qy < 0) return;
            const qc = columnsOf(q).columns, qm = popMask(q, state.activeGate), step = q.ds.timeStep > 0 ? q.ds.timeStep : 1;
            let lo = Infinity, hi = -Infinity;
            for (let e = 0; e < q.ds.count; e++) { const v = qc[qt][e]; if (v < lo) lo = v; if (v > hi) hi = v; }
            if (!(hi > lo)) return;
            const BN = 60, bins = Array.from({ length: BN }, () => []);
            for (let e = 0; e < q.ds.count; e++) { if (qm && !qm[e]) continue; bins[Math.min(BN - 1, Math.floor(((qc[qt][e] - lo) / (hi - lo)) * BN))].push(qc[qy][e]); }
            const pts = [];
            bins.forEach((b, k) => { if (b.length >= 20) { b.sort((u, v) => u - v); pts.push([((k + 0.5) / BN) * (hi - lo) * step, b[b.length >> 1]]); } });
            tmax = Math.max(tmax, (hi - lo) * step);
            series.push({ q, i, pts });
          });
          ax = { sp: { kind: "linear", cof: 1 }, f: (v) => v, lo: 0, hi: tmax > 0 ? tmax : 1, ticks: G.axisTicks("linear", 1, 0, tmax > 0 ? tmax : 1) };
          ay = axisFor(t, cols[yi], cy);
          const sc = drawAxes(g, ax, ay, "Time (s)", cy.label + " (median per time bin)", false);
          view = { ax, ay, X: sc.X, Y: sc.Y, kinetics: true };
          series.forEach((o, k) => {
            const col = TUBE_COLOURS[o.i % TUBE_COLOURS.length];
            const d = o.pts.map((p, j) => (j ? "L" : "M") + sc.X(p[0]).toFixed(1) + "," + sc.Y(Math.max(ay.lo, Math.min(ay.hi, ay.f(p[1])))).toFixed(1)).join("");
            if (d) g.appendChild(sv("path", { d, fill: "none", stroke: col, "stroke-width": o.i === state.active ? 2 : 1.4 }));
            const lx = M.l + 12, ly = M.t + 16 + k * 15;
            g.appendChild(sv("rect", { x: lx, y: ly - 9, width: 10, height: 10, fill: col }));
            g.appendChild(sv("text", { x: lx + 15, y: ly, "font-size": 11, fill: "#222" }, o.q.name));
          });
          void ti;
        } else {
          ay = axisFor(t, cols[yi], cy);
          const sc = drawAxes(g, ax, ay, cx.label, cy.label, false);
          view = { ax, ay, X: sc.X, Y: sc.Y };
          // The display subsample, the kernel density of the whole parent population and (for dot plots) the painted pixels are cached
          // under a key that names everything they depend on, so dragging a gate only repaints the light SVG layer above them.
          const dataKey = [t.id, columnsOf(t).key, state.unmixKey, state.xName, state.yName, ax.lo, ax.hi, ay.lo, ay.hi, JSON.stringify([ax.sp, ay.sp]), popSig(state.activeGate)].join("|");
          let hit = plotCache.get(dataKey);
          if (!hit) {
            const idx = G.subsampleIndices(t.ds.count);
            const xs = [], ys = [];
            for (let k = 0; k < idx.length; k++) {
              const e = idx[k];
              if (mask && !mask[e]) continue;
              const a = ax.f(cols[xi][e]), b = ay.f(cols[yi][e]);
              if (a >= ax.lo && a <= ax.hi && b >= ay.lo && b <= ay.hi) { xs.push(a); ys.push(b); }
            }
            // Density comes from every event of the parent population, not from the display subsample.
            const ex = [], ey = [];
            for (let e = 0; e < t.ds.count; e++) {
              if (mask && !mask[e]) continue;
              const a = ax.f(cols[xi][e]), b = ay.f(cols[yi][e]);
              if (a >= ax.lo && a <= ax.hi && b >= ay.lo && b <= ay.hi) { ex.push(a); ey.push(b); }
            }
            hit = { idx, xs, ys, exN: ex.length, dens: G.kdeGrid(ex, ey, ax.lo, ax.hi, ay.lo, ay.hi, KDE_BINS, KDE_BINS), raster: new Map() };
            plotCache.set(dataKey, hit);
            if (plotCache.size > 8) plotCache.delete(plotCache.keys().next().value);
          }
          const { idx, xs, ys, dens } = hit;
          const ex = { length: hit.exN };
          view.dens = dens;
          const gx = (px) => (M.l + (px / dens.nx) * PW).toFixed(1), gy = (py) => (M.t + PH - (py / dens.ny) * PH).toFixed(1);
          const ringsD = (rings) => rings.map((r) => r.map((p, k) => (k ? "L" : "M") + gx(p[0]) + "," + gy(p[1])).join("") + "Z").join("");
          const LV = G.CONTOUR_LEVELS;
          const cmpT = state.tubes.find((q) => q.id === state.overlay && q !== t && chanIndex(q.ds, cx.name) >= 0 && chanIndex(q.ds, cy.name) >= 0);
          if (cmpT) {
            // Compare overlay: grey events of the active sample, then iso-density contours of both samples in contrasting colours.
            const grey = [];
            for (let k = 0; k < xs.length; k++) grey.push("M" + view.X(xs[k]).toFixed(1) + " " + view.Y(ys[k]).toFixed(1) + "h0");
            g.appendChild(sv("path", { d: grey.join(""), fill: "none", stroke: "#c9ced6", "stroke-width": Math.max(1, state.ptSize - 1), "stroke-linecap": "round", class: "fcs-cmp-dots" }));
            const cols2 = columnsOf(cmpT).columns, m2 = popMask(cmpT, state.activeGate), x2 = chanIndex(cmpT.ds, cx.name), y2 = chanIndex(cmpT.ds, cy.name);
            const ex2 = [], ey2 = [];
            for (let e = 0; e < cmpT.ds.count; e++) {
              if (m2 && !m2[e]) continue;
              const a = ax.f(cols2[x2][e]), b = ay.f(cols2[y2][e]);
              if (a >= ax.lo && a <= ax.hi && b >= ay.lo && b <= ay.hi) { ex2.push(a); ey2.push(b); }
            }
            const dens2 = G.kdeGrid(ex2, ey2, ax.lo, ax.hi, ay.lo, ay.hi, KDE_BINS, KDE_BINS);
            [[dens, CMP_COLOURS[0], t.name], [dens2, CMP_COLOURS[1], cmpT.name]].forEach(([dd, col]) => {
              const cg = sv("g", { class: "fcs-contours fcs-cmp-contours", stroke: col, fill: "none", "stroke-linejoin": "round" });
              LV.forEach((lv, k) => {
                const d = ringsD(G.contourRings(dd, dd.max * lv));
                if (d) cg.appendChild(sv("path", { d, "stroke-width": 0.9 + k * 0.28, "stroke-opacity": 0.55 + 0.09 * k }));
              });
              g.appendChild(cg);
            });
            [[t, CMP_COLOURS[0], ex.length], [cmpT, CMP_COLOURS[1], ex2.length]].forEach(([q, col, cnt], k) => {
              const lx = M.l + 12, ly = M.t + 16 + k * 15;
              g.appendChild(sv("rect", { x: lx, y: ly - 9, width: 10, height: 10, fill: col }));
              g.appendChild(sv("text", { x: lx + 15, y: ly, "font-size": 11, fill: "#222" }, q.name + " (" + cnt.toLocaleString("en-US") + " events)"));
            });
          } else {
            const dArgs = { mode: state.mode, xs, ys, dens, ax, ay, X: view.X, Y: view.Y, box: { l: M.l, t: M.t, w: PW, h: PH }, pt: state.ptSize };
            const thrQ = state.gates.find((q) => q.thr && q.thr.side === "pos" && gateShown(q, cx, cy));
            if (thrQ) paintSplit(g, thrQ, t, dArgs);
            else if (!["filled", "zebra", "kde", "contour"].includes(state.mode)) paintRaster(g, hit, dArgs);
            else paintDensity(g, dArgs);
          }
          if (state.marginals) drawMarginals(g, cols, xi, yi, ax, ay, mask);
          drawBackgates(g, t, cols, idx, xi, yi, ax, ay);
          fmoLines(g, t, cx, cy, ax, ay, view);
        }
        g.appendChild(sv("text", { x: M.l + PW - (M.t > 30 ? 6 : 0), y: M.t > 30 ? M.t + 14 : M.t - 7, "text-anchor": "end", "font-size": 11, fill: "#444", "paint-order": "stroke", stroke: "#fff", "stroke-width": 3, class: "fcs-plot-title" },
          t.name + " \u00b7 " + popName + (state.comp && columnsOf(t).applied ? " \u00b7 compensated" : "")));
        overlay = sv("g", { class: "fcs-overlay" });
        svg.appendChild(overlay);
        if (drag && drag.moved) drawOverlay();
        const hit = sv("rect", { x: M.l, y: M.t, width: PW, height: PH, fill: "transparent", class: "fcs-hit", style: view.kinetics ? "pointer-events:none" : "cursor:" + (state.tool === "none" ? "default" : "crosshair") });
        svg.appendChild(hit);
        wirePointer(hit, svg);
        const gateLayer = sv("g", { class: "fcs-gate-layer", style: state.tool === "none" ? "" : "pointer-events:none" });
        svg.appendChild(gateLayer);
        drawGates(gateLayer, t, cx, cy);
        const handleLayer = sv("g", { class: "fcs-handles", style: state.tool === "none" ? "" : "pointer-events:none" });
        svg.appendChild(handleLayer);
        const selected = state.gates.find((q) => q.id === state.selGate);
        if (selected && gateShown(selected, cx, cy)) drawHandles(handleLayer, selected);
        svgEl = svg;
        stage.appendChild(svg);
        const shown = Math.min(t.ds.count, G.SUBSAMPLE_ABOVE);
        legendEl.textContent = t.ds.count > G.SUBSAMPLE_ABOVE
          ? "Drawing " + shown.toLocaleString("en-US") + " of " + t.ds.count.toLocaleString("en-US") + " events (an even subsample). Counts, percentages and MFI use every event."
          : "All " + t.ds.count.toLocaleString("en-US") + " events are drawn.";
        renderSpark();
      }

      const BG_COLOURS = ["#e6007e", "#00a6d6", "#f5a000", "#7a2cff"];
      /**
       * Backgate overlay: the events of every gate whose layers button is on, drawn in an accent colour on top of the
       * current scatter plot (from the same deterministic subsample). The legend says how many of the gate's events
       * lie outside the population shown, which is exactly what a too-tight parent gate would clip.
       */
      function drawBackgates(g, t, cols, idx, xi, yi, ax, ay) {
        const list = state.gates.filter((q) => q.backgate);
        if (!list.length) return;
        const masks = masksFor(t), pop = popMask(t, state.activeGate);
        list.forEach((q, k) => {
          const m = masks.get(q.id);
          if (!m) return;
          const col = BG_COLOURS[k % BG_COLOURS.length];
          const parts = [];
          for (let j = 0; j < idx.length; j++) {
            const e = idx[j];
            if (!m.mask[e]) continue;
            const a = ax.f(cols[xi][e]), b = ay.f(cols[yi][e]);
            if (a >= ax.lo && a <= ax.hi && b >= ay.lo && b <= ay.hi) parts.push("M" + view.X(a).toFixed(1) + " " + view.Y(b).toFixed(1) + "h0");
          }
          if (parts.length) g.appendChild(sv("path", { d: parts.join(""), fill: "none", stroke: col, "stroke-width": state.ptSize + 1, "stroke-linecap": "round" }));
          let out = 0;
          if (pop) for (let i = 0; i < t.ds.count; i++) if (m.mask[i] && !pop[i]) out++;
          const ly = M.t + 16 + k * 15;
          g.appendChild(sv("circle", { cx: M.l + 12, cy: ly - 4, r: 4.5, fill: col }));
          g.appendChild(sv("text", { x: M.l + 22, y: ly, "font-size": 11, fill: "#222" },
            "Backgate: " + q.name + " (" + m.count.toLocaleString("en-US") + " events" + (pop ? ", " + (m.count ? (100 * out / m.count).toFixed(1) : "0.0") + "% outside this population" : "") + ")"));
        });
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

      /** True when gate q is a child of the shown population and lives on the axes (and scales) now plotted. */
      function gateShown(q, cx, cy) {
        const same = (a, b) => a && b && a.kind === b.kind && (a.kind !== "asinh" && a.kind !== "biex" || Math.abs(a.cof - b.cof) < 1e-9);
        if ((q.parent || null) !== (state.activeGate || null)) return false;
        if (q.x !== cx.name || view.kinetics) return false;
        if (view.hist) { if (q.type !== "interval" && q.type !== "time") return false; }
        else if (q.y !== (cy && cy.name)) return false;
        if (!same(q.tx, spec(cx)) || (!view.hist && q.ty && !same(q.ty, spec(cy)))) return false;
        return true;
      }
      let lastDown = { id: null, at: 0 };
      /** Pointer down on a gate: select it, and arm a drag that moves it once the pointer travels a few pixels. */
      /** Double-click on a polygon edge: add a vertex there. Returns false when the pointer is not within 8 px of an edge. */
      function insertVertexAt(q, e) {
        if (!view || !svgEl) return false;
        const r = svgEl.getBoundingClientRect(), sc = W / r.width, px = (e.clientX - r.left) * sc, py = (e.clientY - r.top) * sc;
        let best = null;
        withOv(() => {
          const P = q.poly.map((v) => [view.X(v[0]), view.Y(v[1])]);
          for (let i = 0; i < P.length; i++) {
            const a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2)), d = Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
            if (d <= 8 && (!best || d < best.d)) best = { d, i, t };
          }
          if (best) {
            const a = q.poly[best.i], b = q.poly[(best.i + 1) % q.poly.length];
            q.poly.splice(best.i + 1, 0, [a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t]);
          }
        });
        if (!best) return false;
        state.selVertex = best.i + 1; lastDown = { id: "", at: 0 };
        maskCache.clear(); redraw(); renderThrBar();
        statusEl.textContent = "Vertex added to " + q.name + ".";
        return true;
      }
      function gateDown(e, q) {
        if (state.tool !== "none") return;
        e.preventDefault(); e.stopPropagation();
        const now = Date.now(), again = lastDown.id === q.id && now - lastDown.at < 450;
        lastDown = { id: q.id, at: now };
        if (again) { if (q.type === "poly" && insertVertexAt(q, e)) return; editGateName(q.id); return; }
        beginDrag(e, q, { kind: "move" });
        selectGate(q.id);
      }
      function lab(layer, text, x, y, colour, q, anchor) {
        const t = sv("text", { x, y, "text-anchor": anchor || "start", "font-size": state.style.fs - 1, fill: colour || "#111", "font-weight": 600, style: "font-variant-numeric: tabular-nums; cursor: pointer", "data-gate": q.id }, text);
        t.addEventListener("pointerdown", (e) => gateDown(e, q));
        layer.appendChild(t);
      }

      // ---------- 2D threshold line ----------
      const THR_NEG = "#64748b", THR_POS = "#0a66ff";
      const slateRamp = (f) => "hsl(215," + Math.round(14 + 6 * f) + "%," + Math.round(80 - 30 * f) + "%)";
      const accentRamp = (f) => "hsl(217,100%," + Math.round(74 - 34 * f) + "%)";
      /** Pixel position of a threshold on the main plot, clamped to the plot box. */
      function thrPixel(q, v) {
        return q.thr.axis === "y" ? Math.min(M.t + PH, Math.max(M.t, view.Y(v))) : Math.min(M.l + PW, Math.max(M.l, view.X(v)));
      }
      /** Draw the density once per side of the line: negative events in muted slate, positive events in the accent colour. */
      function paintSplit(g, q, t, args) {
        const v = thrEff(q, t), pv = thrPixel(q, v), hy = q.thr.axis === "y";
        const sides = hy
          ? [["neg", { x: M.l, y: pv, width: PW, height: M.t + PH - pv }, slateRamp], ["pos", { x: M.l, y: M.t, width: PW, height: pv - M.t }, accentRamp]]
          : [["neg", { x: M.l, y: M.t, width: pv - M.l, height: PH }, slateRamp], ["pos", { x: pv, y: M.t, width: M.l + PW - pv, height: PH }, accentRamp]];
        sides.forEach(([k, box, ramp2]) => {
          const id = "fcs-thrclip-" + k;
          const cp = sv("clipPath", { id });
          cp.appendChild(sv("rect", box));
          const sub = sv("g", { "clip-path": "url(#" + id + ")" });
          sub.appendChild(cp);
          g.appendChild(sub);
          paintDensity(sub, Object.assign({}, args, { ramp: ramp2 }));
        });
      }
      /** Axis-space value to the raw (linear) value, for display in the channel's own units. */
      const thrRaw = (c, v) => G.inverseFn(spec(c).kind, spec(c).cof)(v);
      /** Sorted raw values of one channel inside the shown population, cached until the next invalidate. */
      function thrSorted(t, ci) {
        const key = t.id + "|" + ci + "|" + (state.activeGate || "") + "|" + columnsOf(t).key + "|" + state.unmixKey;
        let a = thrSortedCache.get(key);
        if (!a) { a = G.sortedValues(columnsOf(t).columns[ci], popMask(t, state.activeGate)); thrSortedCache.set(key, a); }
        return a;
      }
      /** Share of the sorted values at or above raw threshold r (events equal to r count as above), as % Above / % Below. */
      function splitPct(sorted, r) {
        let lo = 0, hi = sorted.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < r) lo = mid + 1; else hi = mid; }
        const n = sorted.length;
        return { below: n ? (lo / n) * 100 : NaN, above: n ? ((n - lo) / n) * 100 : NaN };
      }
      const fmtRaw = (v) => (isFinite(v) ? G.fmtLinear(v) : "n/a");
      /** The region, line and corner callouts of one half of a threshold pair. */
      function drawThreshold(layer, q, t, m, pct) {
        const v = thrEff(q, t), hy = q.thr.axis === "y", pos = q.thr.side === "pos", pv = thrPixel(q, v);
        const col = q.color || (pos ? THR_POS : THR_NEG), sel = state.selGate === q.id;
        if (pos) {
          // The line carries the interaction: a wide transparent stroke is the hit area.
          const a = hy ? { x1: M.l, x2: M.l + PW, y1: pv, y2: pv } : { x1: pv, x2: pv, y1: M.t, y2: M.t + PH };
          layer.appendChild(sv("line", Object.assign({ stroke: col, "stroke-width": sel ? 2.4 : 1.8, "data-gate": q.id, class: "fcs-thr-line" }, a)));
          const hitL = sv("line", Object.assign({ stroke: "transparent", "stroke-width": 12, "data-gate": q.id, style: "cursor:" + (hy ? "ns-resize" : "ew-resize") }, a));
          hitL.addEventListener("pointerdown", (e) => gateDown(e, q));
          layer.appendChild(hitL);
        }
        const ci = chanIndex(t.ds, q[q.thr.axis]), c = t.ds.channels[ci];
        const med = m && m.count && ci >= 0 ? G.quantile(columnsOf(t).columns[ci], m.mask, 0.5) : NaN;
        const txt = (pos ? "Positive" : "Negative") + "  " + (isFinite(pct) ? pct.toFixed(1) : "n/a") + "% Parent  \u00b7  median " + fmtRaw(med);
        const right = !hy && pos, x = right ? M.l + PW - 6 : M.l + 6;
        const y = hy ? (pos ? M.t + 14 : M.t + PH - 8) : (pos ? M.t + 14 : M.t + 14);
        layer.appendChild(sv("text", { x, y, "text-anchor": right ? "end" : "start", "font-size": 11, "font-weight": 600, fill: pos ? "#0a4fd1" : "#475569", "pointer-events": "none", class: "fcs-thr-callout", style: "paint-order:stroke;stroke:#fff;stroke-width:3px;stroke-linejoin:round;font-variant-numeric:tabular-nums" }, txt));
        void c;
      }
      /** Change a threshold: the active sample's own value when it has one, else the shared value. */
      function setThrValue(q, v) {
        const t = activeTube();
        if (q.thr.per && t && q.thr.per[t.id] != null) thrGroup(q).forEach((g) => { g.thr.per[t.id] = v; });
        else G.setThreshold(state.gates, q.thr.id, v);
      }
      function placeThreshold(axis, v) {
        const cx = chanOf(state.xName), cy = chanOf(state.yName);
        if (!cx || !cy) return;
        const id = "T" + gid(), ch = axis === "y" ? cy : cx, r = G.thresholdRects(axis, v);
        let posG = null;
        [["neg", "Negative", THR_NEG], ["pos", "Positive", THR_POS]].forEach(([side, label, color]) => {
          const g = addGate({ name: (ch.label || ch.name) + " " + label, type: "rect", x: cx.name, y: cy.name, tx: spec(cx), ty: spec(cy), rect: side === "pos" ? r.pos : r.neg, color, thr: { axis, v, id, side } });
          if (side === "pos") posG = g;
        });
        state.thrHover = null;
        invalidate(); setTool("none");
        state.selGate = posG.id;
        refreshAll();
        statusEl.textContent = "Threshold placed at " + fmtRaw(thrRaw(ch, v)) + ".";
      }
      /** Which threshold the pointer would place: by the active tool, or when it is within 9 px of the X or Y axis. */
      function thrAxisAt(p) {
        if (state.tool === "thrh") return "y";
        if (state.tool === "thrv") return "x";
        if (state.tool !== "none") return null;
        if (p.px - M.l < 9) return "y";
        if (M.t + PH - p.py < 9) return "x";
        return null;
      }

      // ----- controls under the toolbar for the selected threshold -----
      const thrBar = h("div", { class: "fcs-thrbar fcs-loaded-only", hidden: "hidden" });
      const thrInput = F.textInput("", "", () => {});
      thrInput.setAttribute("data-no-remember", "1");
      /** The selected threshold gate, or null. */
      const selThr = () => { const q = state.gates.find((g) => g.id === state.selGate); return q && q.thr ? q : null; };
      function nudgeThr(q, dir, big) {
        const t = activeTube(), c = chanOf(q[q.thr.axis]);
        if (!t || !c) return;
        const ax = axisFor(t, columnsOf(t).columns[chanIndex(t.ds, c.name)], c);
        setThrValue(q, thrEff(q, t) + dir * (ax.hi - ax.lo) * (big ? 0.02 : 0.002));
        thrChanged();
      }
      function thrChanged() { invalidate(); redraw(); renderThrBar(); }
      // ---------- per-sample gate override bar ----------
      const ovrBar = h("div", { class: "fcs-ovrbar fcs-loaded-only", hidden: "hidden" });
      /** Switch the selected gate's custom boundary for the active sample on or off (a quadrant cross moves as one group). */
      function setOverride(q, on) {
        const t = activeTube(); if (!t) return;
        (q.type === "quad" ? quadGroup(q) : [q]).forEach((g) => {
          if (on) { g.ovr = g.ovr || {}; if (!g.ovr[t.id]) g.ovr[t.id] = G.gateGeom(g); }
          else if (g.ovr) { delete g.ovr[t.id]; if (!Object.keys(g.ovr).length) delete g.ovr; }
        });
        invalidate(); refreshAll();
        statusEl.textContent = on ? "Override on: edits to " + q.name + " now move only the boundary used for " + t.name + "." : "Reverted to the global boundary of " + q.name + " for " + t.name + ".";
      }
      function renderOvrBar() {
        const q = state.gates.find((g) => g.id === state.selGate), t = activeTube();
        ovrBar.hidden = !q || !t || q.thr || q.type === "bool" || state.tab === "studio" || state.tab === "cluster" || state.tab === "fit" || state.tab === "comp";
        ovrBar.textContent = "";
        if (ovrBar.hidden) return;
        const on = !!(q.ovr && q.ovr[t.id]);
        const cb = h("input", { type: "checkbox", role: "switch", class: "fcs-switch-in", "aria-label": "Override for this sample" });
        cb.setAttribute("data-no-remember", "1"); cb.checked = on;
        cb.addEventListener("change", () => setOverride(q, cb.checked));
        const names = state.tubes.filter((o) => q.ovr && q.ovr[o.id]).map((o) => o.name);
        ovrBar.append(h("label", { class: "fcs-switch", title: "Move this gate for the sample on screen only; every other sample keeps the global boundary" }, cb, h("span", { class: "fcs-switch-track", "aria-hidden": "true" }), h("span", null, "Override for This Sample")),
          btn("Revert to Global", () => setOverride(q, false), "fcs-ovr-revert", "Drop this sample\u2019s custom boundary and use the global gate again"),
          h("span", { class: "fig-hint fcs-ovr-note" }, on ? "Custom boundary for " + t.name + ". " : "Global boundary. ", names.length ? "Pinned on " + names.length + " sample" + (names.length === 1 ? "" : "s") + ": " + names.join(", ") + "." : ""));
      }
      function renderThrBar() {
        renderOvrBar();
        const q = selThr(), t = activeTube();
        thrBar.hidden = !q || !t || state.tab === "studio" || state.tab === "cluster" || state.tab === "fit" || state.tab === "comp";
        if (thrBar.hidden) return;
        const c = chanOf(q[q.thr.axis]), v = thrEff(q, t), hy = q.thr.axis === "y", own = q.thr.per && q.thr.per[t.id] != null;
        thrBar.textContent = "";
        const inp = h("input", { type: "text", inputmode: "decimal", class: "fcs-thr-input", value: String(+thrRaw(c, v).toPrecision(6)), "aria-label": "Threshold value in " + (c.label || c.name) + " units" });
        inp.setAttribute("data-no-remember", "1");
        inp.addEventListener("change", () => {
          const raw = parseFloat(inp.value.replace(/,/g, ""));
          if (!isFinite(raw)) { errorEl.textContent = "Type a number for the threshold."; return; }
          setThrValue(q, G.transformFn(spec(c).kind, spec(c).cof)(raw)); errorEl.textContent = ""; thrChanged();
        });
        const nb = (glyph, dir, label) => { const b = btn("", () => nudgeThr(q, dir, false), "fcs-icon", label); b.appendChild(h("span", { class: "arr " + glyph, "aria-hidden": "true" })); b.setAttribute("aria-label", label); return b; };
        const snapFmo = btn("Snap to FMO 99%", () => snapThr(q, "fmo"), "fcs-pill", "Align to the 99th percentile of the FMO or isotype control FCS sample inside the same population");
        const snapVal = btn("Snap to Density Valley", () => snapThr(q, "valley"), "fcs-pill", "Kernel density estimate along the axis; moves the line to the trough between the negative and positive modes");
        const all = btn("Apply to All Samples", () => applyThrAll(q), "fcs-pill", "Use this value for every loaded FCS sample and drop per-sample snaps");
        thrBar.append(h("span", { class: "fcs-thr-label" }, "Threshold " + (c.label || c.name)), inp,
          nb(hy ? "arr-u" : "arr-l", hy ? 1 : -1, hy ? "Nudge up" : "Nudge left"), nb(hy ? "arr-d" : "arr-r", hy ? -1 : 1, hy ? "Nudge down" : "Nudge right"),
          snapFmo, snapVal, all);
        if (own) thrBar.append(h("span", { class: "fcs-thr-own" }, "own value for " + t.name));
      }
      function snapThr(q, how) {
        errorEl.textContent = "";
        const t = activeTube(), c = chanOf(q[q.thr.axis]);
        if (!t || !c) return;
        const ci = chanIndex(t.ds, c.name), cols = columnsOf(t).columns, sp = spec(c), tf = G.transformFn(sp.kind, sp.cof), ax = axisFor(t, cols[ci], c);
        const pop = popMask(t, q.parent || null);
        let v = NaN, label = "";
        if (how === "fmo") {
          const fmo = state.tubes.find((o) => o.role === "fmo" && o !== t && chanIndex(o.ds, c.name) >= 0);
          if (!fmo) { errorEl.textContent = "Tag another FCS sample with the FMO role (or isotype) first."; return; }
          let fm = popMask(fmo, q.parent || null), n = 0;
          if (fm) for (let i = 0; i < fm.length; i++) n += fm[i];
          if (fm && n < 100) fm = null;
          v = tf(G.quantile(columnsOf(fmo).columns[chanIndex(fmo.ds, c.name)], fm, 0.99)); label = "the 99th percentile of " + fmo.name;
        } else {
          const r = G.kdeValley(cols[ci], pop, tf, ax.lo, ax.hi);
          if (!r) { errorEl.textContent = "No density valley: " + (c.label || c.name) + " has a single mode here. Try the FMO snap or drag the line."; return; }
          v = r.x; label = "the density valley between two modes";
        }
        if (!isFinite(v)) { errorEl.textContent = "That snap gave no finite value for " + (c.label || c.name) + "."; return; }
        if (state.tubes.length > 1) thrGroup(q).forEach((g) => { g.thr.per = g.thr.per || {}; g.thr.per[t.id] = v; });
        else G.setThreshold(state.gates, q.thr.id, v);
        thrChanged();
        statusEl.textContent = "Snapped to " + label + (state.tubes.length > 1 ? " for " + t.name + " only; Apply to All Samples shares it." : ".");
      }
      function applyThrAll(q) {
        const t = activeTube(), v = thrEff(q, t);
        thrGroup(q).forEach((g) => { delete g.thr.per; });
        G.setThreshold(state.gates, q.thr.id, v);
        thrChanged();
        statusEl.textContent = "Threshold " + fmtRaw(thrRaw(chanOf(q[q.thr.axis]), v)) + " now applies to all " + state.tubes.length + " loaded FCS sample" + (state.tubes.length === 1 ? "" : "s") + ".";
      }
      /** Draw the gates shown on this plot, each with its \u201cName \u00b7 % Parent\u201d label (when labels are on). */
      /** A thin white halo keeps a gate outline crisp over any density colour. */
      const HALO = "filter:drop-shadow(0 0 1px rgba(255,255,255,0.9))";
      function drawGates(layer, t, cx, cy) {
        if (!view) return;
        const masks = masksFor(t);
        const quads = [];
        const X = view.X, Y = view.Y;
        for (const q of state.gates) {
          if (!gateShown(q, cx, cy)) continue;
          const m = masks.get(q.id);
          const pct = m && m.parentCount ? (m.count / m.parentCount) * 100 : NaN;
          const pctTxt1 = (isFinite(pct) ? pct.toFixed(1) : "n/a") + "%";
          const label = state.showLabels && state.style.parent ? q.name + " \u00b7 " + pctTxt1 : state.showLabels ? q.name : state.style.parent ? pctTxt1 : "";
          if (q.thr) { drawThreshold(layer, q, t, m, pct); continue; }
          const col = q.color || "#111111";
          const st = { stroke: col, "stroke-width": 1.5, fill: col, "fill-opacity": 0.05, "data-gate": q.id, style: "cursor:" + (state.selGate === q.id ? "move" : "pointer") + ";" + HALO };
          let shape = null, lx = 0, ly = 0;
          if (q.type === "rect") { shape = sv("rect", Object.assign({ x: X(q.rect.x0), y: Y(q.rect.y1), width: X(q.rect.x1) - X(q.rect.x0), height: Y(q.rect.y0) - Y(q.rect.y1) }, st)); lx = X(q.rect.x0) + 4; ly = Y(q.rect.y1) + 13; }
          else if (q.type === "poly") { shape = sv("polygon", Object.assign({ points: q.poly.map((p) => X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1)).join(" ") }, st)); lx = X(q.poly[0][0]) + 4; ly = Y(q.poly[0][1]) - 6; }
          else if (q.type === "interval" || q.type === "time") { const il = Math.max(M.l, X(q.interval.lo)), ir = Math.min(M.l + PW, X(q.interval.hi)); shape = sv("rect", Object.assign({ x: il, y: M.t + 4, width: Math.max(1, ir - il), height: PH - 4 }, st)); lx = il + 4; ly = M.t + 18;
            (q.extra || []).forEach((r) => { const el = Math.max(M.l, X(r.lo)), er = Math.min(M.l + PW, X(r.hi)); if (er > el) layer.appendChild(sv("rect", { x: el, y: M.t + 4, width: Math.max(1, er - el), height: PH - 4, stroke: col, "stroke-width": 1.2, fill: col, "fill-opacity": 0.05, "pointer-events": "none" })); }); }
          else if (q.type === "ellipse") {
            const ring = G.ellipsePolygon(q.ellipse, 72);
            shape = sv("polygon", Object.assign({ points: ring.map((pt) => X(pt[0]).toFixed(1) + "," + Y(pt[1]).toFixed(1)).join(" ") }, st));
            const top = ring.reduce((a, b) => (b[1] > a[1] ? b : a)); lx = X(top[0]) + 4; ly = Y(top[1]) - 6;
          }
          else if (q.type === "quad") { quads.push({ q, label, col }); continue; }
          if (!shape) continue;
          shape.addEventListener("pointerdown", (e) => gateDown(e, q));
          layer.appendChild(shape);
          if (label) lab(layer, label, lx, ly, col, q);
        }
        // Quadrants placed by one click share one cross; draw each cross once, then its four labels.
        const crosses = new Map();
        for (const o of quads) { const k = o.q.parent + "|" + o.q.quad.sx + "|" + o.q.quad.sy; if (!crosses.has(k)) crosses.set(k, o); }
        crosses.forEach((o) => {
          const qd = o.q.quad, sx = view.X(qd.sx), sy = view.Y(qd.sy);
          // Each of the four arms runs from the centre to the plot edge along its own direction (the classic cross by default).
          G.quadRays(qd).forEach((r) => {
            const e = G.rayToBox(qd.sx, qd.sy, r[0], r[1], view.ax.lo, view.ax.hi, view.ay.lo, view.ay.hi);
            const a = { x1: sx, y1: sy, x2: view.X(e[0]), y2: view.Y(e[1]) };
            layer.appendChild(sv("line", Object.assign({ stroke: o.col, "stroke-width": 1.5, style: HALO }, a)));
            const hit = sv("line", Object.assign({ stroke: "transparent", "stroke-width": 12, style: "cursor:pointer", "data-gate": o.q.id }, a));
            hit.addEventListener("pointerdown", (ev) => gateDown(ev, o.q));
            layer.appendChild(hit);
          });
        });
        if (state.style.quad) for (const o of quads) {
          const n = o.q.quad.q, left = n === 1 || n === 4, top = n === 1 || n === 2;
          lab(layer, o.label, left ? M.l + 6 : M.l + PW - 6, top ? M.t + 16 : M.t + PH - 8, o.col, o.q, left ? "start" : "end");
        }
      }
      /** Resize / move handles of the selected gate. They are on-screen aids only and never reach an exported figure. */
      function drawHandles(layer, q) {
        const X = view.X, Y = view.Y;
        const put = (x, y, spec, cursor, wide, tall) => {
          const w = wide || (spec.kind === "vertex" ? 6 : 9), hh = tall || (spec.kind === "vertex" ? 6 : 9);
          const grab = spec.kind === "vertex" || spec.kind === "edge" || spec.kind === "ray";
          const n = sv("rect", { x: x - w / 2, y: y - hh / 2, width: w, height: hh, rx: spec.kind === "vertex" ? 0 : 2, fill: "#fff", stroke: "#1f2937", "stroke-width": 1.2, style: "pointer-events:none", class: "fcs-handle" + (spec.kind === "vertex" && state.selVertex === spec.i ? " is-sel" : "") });
          // Invisible hit area: a 12 px radius around the visible handle so a grab never falls through to the gate body.
          const hit = sv("circle", { cx: x, cy: y, r: 12, fill: "transparent", style: "cursor:" + (grab && spec.kind !== "edge" ? "grab" : cursor), class: "fcs-handle-hit" });
          if (COARSE.matches) hit.setAttribute("r", "36"); // touch: 36 px invisible hit radius
          hit.addEventListener("pointerenter", () => n.classList.add("is-hot"));
          hit.addEventListener("pointerleave", () => n.classList.remove("is-hot"));
          hit.addEventListener("pointerdown", (e) => {
            e.preventDefault(); e.stopPropagation();
            if (spec.kind === "vertex") {
              hit.style.cursor = "grabbing";
              state.selVertex = spec.i;
              layer.querySelectorAll(".fcs-handle.is-sel").forEach((x) => x.classList.remove("is-sel"));
              n.classList.add("is-sel");
              setHint("Vertex selected: drag to move it, press Delete or Backspace to remove it, double-click an edge to add one.");
            }
            beginDrag(e, q, spec);
          });
          layer.append(n, hit);
        };
        if (q.thr) {
          const v = thrEff(q), hy = q.thr.axis === "y";
          put(hy ? M.l + PW / 2 : X(v), hy ? Y(v) : M.t + PH / 2, { kind: "edge", fx: "", fy: "" }, hy ? "ns-resize" : "ew-resize", hy ? 28 : 8, hy ? 8 : 28);
        } else if (q.type === "rect") {
          const r = q.rect, mx = (r.x0 + r.x1) / 2, my = (r.y0 + r.y1) / 2;
          const cur = { "x0|y0": "nwse-resize", "x1|y1": "nwse-resize", "x1|y0": "nesw-resize", "x0|y1": "nesw-resize", "x0|": "ew-resize", "x1|": "ew-resize", "|y0": "ns-resize", "|y1": "ns-resize" };
          [["x0", "y0"], ["x1", "y0"], ["x0", "y1"], ["x1", "y1"], ["x0", ""], ["x1", ""], ["", "y0"], ["", "y1"]].forEach(([fx, fy]) => {
            put(fx ? X(r[fx]) : X(mx), fy ? Y(r[fy]) : Y(my), { kind: "edge", fx, fy }, cur[fx + "|" + fy]);
          });
        } else if (q.type === "interval" || q.type === "time") {
          ["lo", "hi"].forEach((k) => put(X(q.interval[k]), M.t + PH / 2, { kind: "edge", fx: k, fy: "" }, "ew-resize", 8, 28));
        } else if (q.type === "poly") {
          q.poly.forEach((v, i) => put(X(v[0]), Y(v[1]), { kind: "vertex", i }, "move"));
        } else if (q.type === "ellipse") {
          const e = q.ellipse, c = Math.cos(e.angle), sn = Math.sin(e.angle);
          put(X(e.cx), Y(e.cy), { kind: "move" }, "move", 10, 10);
          put(X(e.cx + e.rx * c), Y(e.cy + e.rx * sn), { kind: "erx" }, "ew-resize");
          put(X(e.cx - e.ry * sn), Y(e.cy + e.ry * c), { kind: "ery" }, "ns-resize");
          const rot = sv("circle", { cx: X(e.cx - e.rx * c), cy: Y(e.cy - e.rx * sn), r: 6, fill: "#fff", stroke: "#e07b00", "stroke-width": 1.6, style: "cursor:grab", class: "fcs-handle" });
          rot.addEventListener("pointerdown", (ev) => { ev.preventDefault(); ev.stopPropagation(); beginDrag(ev, q, { kind: "erot" }); });
          layer.appendChild(rot);
        } else if (q.type === "quad") {
          put(X(q.quad.sx), Y(q.quad.sy), { kind: "move" }, "move", 12, 12);
          if (q.quad.rays) G.quadRays(q.quad).forEach((r, i) => {
            const e = G.rayToBox(q.quad.sx, q.quad.sy, r[0], r[1], view.ax.lo, view.ax.hi, view.ay.lo, view.ay.hi);
            const x0 = X(q.quad.sx), y0 = Y(q.quad.sy);
            put(x0 + 0.55 * (X(e[0]) - x0), y0 + 0.55 * (Y(e[1]) - y0), { kind: "ray", i }, "grab", 9, 9);
          });
        }
      }

      // ---------- smart gates: complement, auto-valley, magnetic density, cluster hull ----------
      function complementOf(id) {
        errorEl.textContent = "";
        const q = state.gates.find((x) => x.id === id);
        if (!q) { errorEl.textContent = "Select a gate first (click it on the plot or in the Gates list)."; return; }
        const hasParent = q.type !== "bool" && q.parent && state.gates.some((x) => x.id === q.parent);
        const g = hasParent ? { type: "bool", op: "andnot", a: q.parent, b: q.id } : { type: "bool", op: G.NOT_OP, a: q.id, b: q.id };
        g.id = gid(); g.parent = null; g.name = uniqueName("NOT " + q.name);
        state.gates.push(g);
        invalidate(); refreshAll();
        statusEl.textContent = "Complement added: " + (hasParent ? "every event of the parent of \u201c" + q.name + "\u201d that is outside it" : "every event outside \u201c" + q.name + "\u201d") + ". It is a Boolean gate, so % Parent is the share of all events.";
      }
      /** One-click Negative / Positive split of the X channel at the density valley (or the control 99th percentile, or an Otsu split). */
      function autoValley() {
        errorEl.textContent = "";
        const t = activeTube(), cx = chanOf(state.xName);
        if (!t || !cx) { errorEl.textContent = "Open an FCS sample first."; return; }
        const cols = columnsOf(t).columns, xi = chanIndex(t.ds, cx.name), sp = spec(cx), tf = G.transformFn(sp.kind, sp.cof);
        const ax = axisFor(t, cols[xi], cx), mask = popMask(t, state.activeGate);
        const opts = { cofactor: sp.cof };
        const fmo = state.tubes.find((q) => q.role === "fmo" && q !== t && chanIndex(q.ds, cx.name) >= 0);
        if (fmo) {
          let fm = popMask(fmo, state.activeGate), n = 0;
          if (fm) for (let i = 0; i < fm.length; i++) n += fm[i];
          opts.fmoCol = columnsOf(fmo).columns[chanIndex(fmo.ds, cx.name)]; opts.fmoMask = fm && n >= 100 ? fm : null;
        }
        const r = G.autoSplit(cols[xi], mask, tf, ax.lo, ax.hi, opts);
        if (!r) { errorEl.textContent = "No split found: the population has too few events or no spread in " + cx.label + "."; return; }
        const fin = (v, d) => (isFinite(v) ? v : d);
        const lo = Math.min(ax.lo, fin(tf(G.quantile(cols[xi], mask, 0)), ax.lo)), hi = Math.max(ax.hi, fin(tf(G.quantile(cols[xi], mask, 1)), ax.hi));
        const mk = (name, a, b) => addGate({ name, type: "interval", x: cx.name, tx: spec(cx), interval: { lo: a, hi: b } });
        mk("Negative", lo, r.x); mk("Positive", r.x, hi);
        state.selGate = null; state.mode = "hist"; modeSel.value = "hist";
        invalidate(); setTool("none"); refreshAll();
        const how = { valley: "the density valley between two modes", fmo: "the 99th percentile of the FMO control (the histogram has one mode)", otsu: "an Otsu split (the histogram has one mode and there is no control)" }[r.method];
        statusEl.textContent = "Negative / Positive split of " + cx.label + " at " + how + ". Drag the interval edges to adjust; the two gates share the cut.";
      }
      /** Preview of the magnetic gate at a pointer position, stored on the draft. */
      function updateMagnet(p) {
        const d = state.draft;
        if (!d || !view || !view.dens) return;
        d.p = p;
        d.res = G.magneticContour(view.dens, p.x, p.y, state.magnet.frac / 100, 48);
      }
      function commitMagnet() {
        const d = state.draft;
        if (!d || !d.res) { state.draft = null; drawOverlay(); statusEl.textContent = "No density under the pointer. Click on a cluster."; return; }
        const gt = { type: "poly", name: "Density", x: chanOf(state.xName).name, y: chanOf(state.yName).name, tx: spec(chanOf(state.xName)), ty: spec(chanOf(state.yName)), poly: d.res.poly, magnet: { frac: state.magnet.frac } };
        if (state.magnet.adapt) gt.adapt = { x: d.res.peak.x, y: d.res.peak.y, range: { x0: view.ax.lo, x1: view.ax.hi, y0: view.ay.lo, y1: view.ay.hi } };
        commitGate(gt);
        statusEl.textContent = "Magnetic density gate added at " + state.magnet.frac + "% of the peak density" + (gt.adapt ? ", re-centred on each sample\u2019s own peak" : "") + ". Its vertices are editable.";
      }
      /** The convex hull of one SOM cluster's events on a chosen channel pair, as an editable polygon gate. */
      function clusterHull() {
        errorEl.textContent = "";
        const r = state.cl.res;
        if (!r) { errorEl.textContent = "Run SOM + UMAP first."; return; }
        const k = Number(hullCl.value), nx = hullX.value, ny = hullY.value;
        if (!nx || !ny || nx === ny) { errorEl.textContent = "Choose two different channels for the hull."; return; }
        const t = activeTube();
        let si = t ? r.info.tubes.indexOf(t.name) : -1;
        if (si < 0) si = 0;
        const tube = state.tubes.find((q) => q.name === r.info.tubes[si]);
        if (!tube) { errorEl.textContent = "The clustered sample is no longer loaded."; return; }
        const xi = chanIndex(tube.ds, nx), yi = chanIndex(tube.ds, ny), cx = chanOf(nx), cy = chanOf(ny);
        if (xi < 0 || yi < 0 || !cx || !cy) { errorEl.textContent = "Those channels are not in the clustered sample."; return; }
        const cols = columnsOf(tube).columns, fx = G.transformFn(spec(cx).kind, spec(cx).cof), fy = G.transformFn(spec(cy).kind, spec(cy).cof), pts = [];
        for (let i = 0; i < r.info.n; i++) if (r.cluster[i] === k && r.sampleOf[i] === si) { const e = r.rows[i]; pts.push([fx(cols[xi][e]), fy(cols[yi][e])]); }
        const hull = G.convexHull(pts);
        if (hull.length < 3) { errorEl.textContent = "Cluster C" + (k + 1) + " has too few events in " + tube.name + " to form a polygon."; return; }
        const parent = r.info.gateId && state.gates.some((q) => q.id === r.info.gateId) ? r.info.gateId : null;
        const g = { id: gid(), name: "", type: "poly", parent, x: nx, y: ny, tx: spec(cx), ty: spec(cy), poly: hull };
        g.name = uniqueName("C" + (k + 1) + " hull");
        state.gates.push(g);
        invalidate();
        state.tab = "plot"; applyTab();
        revealGate(g.id);
        statusEl.textContent = "Convex hull of cluster C" + (k + 1) + " (" + pts.length.toLocaleString("en-US") + " clustered events of " + tube.name + ", " + hull.length + " vertices) on " + cx.label + " vs " + cy.label + ". It includes the cluster\u2019s outliers; drag vertices to tighten it.";
      }

      // ---------- flow anomaly scan ----------
      const ANOMALY_TIP = "Detect and gate out unstable flow rate / clogs over Time";
      const anomalyEl = h("button", { type: "button", class: "btn fcs-anomaly", hidden: "hidden", title: ANOMALY_TIP }, "\u26a0\ufe0e Flow Rate QC");
      function anomalyOf(t) {
        if (t.anomaly !== undefined) return t.anomaly;
        const ds = t.ds, ti = ds.channels.findIndex((c) => c.isTime);
        t.anomaly = null;
        if (ti < 0 || ds.count < 500) return null;
        const idx = G.subsampleIndices(ds.count, 200000), pick = (col) => { const a = new Float64Array(idx.length); for (let i = 0; i < idx.length; i++) a[i] = col[idx[i]]; return a; };
        const chans = ds.channels.map((c, i) => ({ c, i })).filter((o) => !o.c.isScatter && !o.c.isTime && !o.c.synthetic).map((o) => ({ name: o.c.label || o.c.name, col: pick(ds.columns[o.i]) }));
        t.anomaly = G.rollingMadQC(pick(ds.columns[ti]), chans, { bins: 50 });
        return t.anomaly;
      }
      function updateAnomaly() {
        const t = activeTube(), a = t ? anomalyOf(t) : null;
        const trimmed = state.gates.some((g) => g.type === "time" && /^Time QC/.test(g.name));
        const show = !!(a && a.flag && a.keep && !trimmed);
        anomalyEl.hidden = !show;
        anomalyEl.title = ANOMALY_TIP;
        if (show) anomalyEl.title = ANOMALY_TIP + ". Unsteady acquisition: " + a.bins.length + " of " + a.nb + " time bins flagged (" + a.reasons.join(", ") + "). Click to keep the steady stretches with a Time QC gate.";
      }
      /** Add a Time QC gate that keeps every steady stretch of the active sample (Auto Time-QC); returns the gate or null. */
      function cleanTimeAnomalies() {
        const t = activeTube(), a = t ? anomalyOf(t) : null;
        if (!a || !a.clean.length) { statusEl.textContent = "No steady stretch was found to keep."; return null; }
        const tc = t.ds.channels.find((c) => c.isTime);
        state.activeGate = null;
        const g = addGate({ name: "Time QC (anomaly trim)", type: "time", x: tc.name, tx: { kind: "linear", cof: 150 }, interval: { lo: a.clean[0].lo, hi: a.clean[0].hi }, extra: a.clean.slice(1).map((r) => ({ lo: r.lo, hi: r.hi })) });
        state.activeGate = g.id;
        invalidate(); refreshAll();
        statusEl.textContent = "Kept " + (a.nb - a.bins.length) + " of " + a.nb + " time bins in " + a.clean.length + " steady stretch" + (a.clean.length === 1 ? "" : "es") + ". A screen for clogs, bubbles and drift, not a diagnosis: check it in the Time Kinetics plot. The gate uses this sample\u2019s time values.";
        return g;
      }
      anomalyEl.addEventListener("click", cleanTimeAnomalies);

      // ---------- gate dragging ----------
      let drag = null, dragFrame = 0;
      /** Pointer position on a plot, as pixels (clamped to the plot box) and as data values in the plotted axis space. */
      function pointerData(svg, e) {
        const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
        const m = svg.getScreenCTM(); const p = m ? pt.matrixTransform(m.inverse()) : { x: e.clientX, y: e.clientY };
        const px = Math.min(M.l + PW, Math.max(M.l, p.x)), py = Math.min(M.t + PH, Math.max(M.t, p.y));
        return { px, py, x: view.ax.lo + ((px - M.l) / PW) * (view.ax.hi - view.ax.lo), y: view.hist ? 0 : view.ay.hi - ((py - M.t) / PH) * (view.ay.hi - view.ay.lo) };
      }
      function beginDrag(e, q, sp) {
        if (!view || !svgEl) return;
        const members = q.type === "quad" ? quadGroup(q) : q.thr ? thrGroup(q) : [q];
        const snap = withOv(() => members.map((g) => JSON.parse(JSON.stringify({ rect: g.rect, poly: g.poly, interval: g.interval, quad: g.quad, ellipse: g.ellipse }))));
        drag = { q, members, snap, sp, thrV0: q.thr ? thrEff(q) : 0, start: pointerData(svgEl, e), cx: e.clientX, cy: e.clientY, moved: false };
        window.addEventListener("pointermove", onDragMove);
        window.addEventListener("pointerup", onDragEnd);
        window.addEventListener("pointercancel", onDragEnd);
      }
      /** New ray directions after dragging ray i towards pointer p: the angle follows the pointer but stays 5 degrees clear of its neighbours. */
      function rayDrag(quad, i, p) {
        const rays = G.quadRays(quad).map((r) => r.slice()), deg = (v) => (Math.atan2(v[1], v[0]) * 180) / Math.PI;
        const prev = rays[(i + 3) % 4], next = rays[(i + 1) % 4], base = deg(prev), rel = (a) => (((a - base) % 360) + 360) % 360;
        let a = rel(deg([p.x - quad.sx, p.y - quad.sy]));
        const lim = rel(deg(next));
        if (!(lim > 10)) return rays;
        a = Math.min(lim - 5, Math.max(5, a));
        const t = ((base + a) * Math.PI) / 180;
        rays[i] = [Math.cos(t), Math.sin(t)];
        return rays;
      }
      /** Apply one drag step to a gate from its snapshot: p = pointer, dx/dy = distance travelled in axis units. */
      function applyDrag(d, p) {
        const dx = p.x - d.start.x, dy = p.y - d.start.y, sp = d.sp;
        if (d.q.thr) { const ax = d.q.thr.axis; setThrValue(d.q, sp.kind === "move" ? d.thrV0 + (ax === "y" ? dy : dx) : p[ax]); return; }
        const minW = (view.ax.hi - view.ax.lo) * 0.004, minH = view.hist ? 0 : (view.ay.hi - view.ay.lo) * 0.004;
        d.members.forEach((g, k) => {
          const s0 = d.snap[k];
          if (g.type === "rect") {
            const r = Object.assign({}, s0.rect);
            if (sp.kind === "move") { r.x0 += dx; r.x1 += dx; r.y0 += dy; r.y1 += dy; }
            else {
              if (sp.fx === "x0") r.x0 = Math.min(p.x, r.x1 - minW);
              if (sp.fx === "x1") r.x1 = Math.max(p.x, r.x0 + minW);
              if (sp.fy === "y0") r.y0 = Math.min(p.y, r.y1 - minH);
              if (sp.fy === "y1") r.y1 = Math.max(p.y, r.y0 + minH);
            }
            g.rect = r;
          } else if (g.type === "interval" || g.type === "time") {
            const iv = Object.assign({}, s0.interval);
            if (sp.kind === "move") { iv.lo += dx; iv.hi += dx; }
            else if (sp.fx === "lo") iv.lo = Math.min(p.x, iv.hi - minW);
            else if (sp.fx === "hi") iv.hi = Math.max(p.x, iv.lo + minW);
            g.interval = iv;
          } else if (g.type === "poly") {
            g.poly = G.dragPolygon(s0.poly, sp, dx, dy, p);
          } else if (g.type === "quad") {
            if (sp.kind === "ray") g.quad = Object.assign({}, s0.quad, { rays: rayDrag(s0.quad, sp.i, p) });
            else g.quad = Object.assign({}, s0.quad, { sx: s0.quad.sx + dx, sy: s0.quad.sy + dy });
          } else if (g.type === "ellipse") {
            const e = Object.assign({}, s0.ellipse), c = Math.cos(e.angle), sn = Math.sin(e.angle);
            const mx = view.ax.hi - view.ax.lo, my = view.ay.hi - view.ay.lo, minR = Math.min(mx, my) * 0.004;
            if (sp.kind === "move") { e.cx += dx; e.cy += dy; }
            else if (sp.kind === "erx") e.rx = Math.max(minR, (p.x - e.cx) * c + (p.y - e.cy) * sn);
            else if (sp.kind === "ery") e.ry = Math.max(minR, -(p.x - e.cx) * sn + (p.y - e.cy) * c);
            else if (sp.kind === "erot") e.angle = Math.atan2(e.cy - p.y, e.cx - p.x);
            g.ellipse = e;
          }
        });
      }
      function onDragMove(e) {
        if (!drag || !svgEl || !view) return;
        if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 3) return;
        drag.moved = true;
        const pd = pointerData(svgEl, e);
        withOv(() => applyDrag(drag, pd));
        if (!dragFrame) dragFrame = requestAnimationFrame(() => {
          dragFrame = 0;
          maskCache.clear();
          // The floating pill carries the live numbers; the full statistics table is refreshed when the drag ends.
          draw(); renderCrumbs();
        });
      }
      function onDragEnd() {
        window.removeEventListener("pointermove", onDragMove);
        window.removeEventListener("pointerup", onDragEnd);
        window.removeEventListener("pointercancel", onDragEnd);
        const moved = drag && drag.moved;
        drag = null;
        if (dragFrame) { cancelAnimationFrame(dragFrame); dragFrame = 0; }
        if (moved) { redraw(); renderThrBar(); }
      }

      // ---------- pointer handling ----------
      function wirePointer(hit, svg) {
        const toData = (e) => pointerData(svg, e);
        const baseGate = (type) => {
          const cx = chanOf(state.xName), cy = chanOf(state.yName);
          return { type, name: { rect: "Rect", poly: "Polygon", quad: "Q", interval: "Interval" }[type] || type, x: cx.name, y: type === "interval" ? undefined : cy.name, tx: spec(cx), ty: type === "interval" ? undefined : spec(cy) };
        };
        hit.addEventListener("pointerdown", (e) => {
          if (state.thrHover && view && !view.hist) { const hv = state.thrHover, p = toData(e); placeThreshold(hv.axis, hv.axis === "y" ? p.y : p.x); return; }
          if ((state.tool === "thrh" || state.tool === "thrv") && view && view.hist) { errorEl.textContent = "A 2D threshold needs two axes. Switch the plot type to pseudocolor, contour or filled density."; return; }
          if (state.tool === "none" && state.selGate) { state.selGate = null; renderGateList(); updateDeleteBtn(); statusEl.textContent = ""; draw(); return; }
          if (state.tool === "none" || !view) return;
          const p = toData(e);
          if (state.tool === "rect" || state.tool === "interval") { state.draft = { type: state.tool, a: p, b: p }; try { hit.setPointerCapture(e.pointerId); } catch (x) { /* synthetic events */ } drawOverlay(); }
          else if (state.tool === "poly") {
            if (!state.draft) state.draft = { type: "poly", pts: [] };
            const first = state.draft.pts[0];
            if (first && state.draft.pts.length >= 3 && Math.hypot(first.px - p.px, first.py - p.py) < 9) { finishPoly(baseGate); return; }
            state.draft.pts.push(p); state.draft.cur = p; drawOverlay();
          } else if (state.tool === "lasso") {
            if (view.hist) { errorEl.textContent = "The lasso needs two axes. Switch the plot type to pseudocolor, contour or filled density."; return; }
            state.draft = { type: "lasso", pts: [p] }; try { hit.setPointerCapture(e.pointerId); } catch (x) { /* synthetic events */ } drawOverlay();
          } else if (state.tool === "ellipse") {
            if (view.hist) { errorEl.textContent = "An ellipse needs two axes. Switch the plot type to pseudocolor, contour or filled density."; return; }
            state.draft = { type: "ellipse", a: p, b: p }; try { hit.setPointerCapture(e.pointerId); } catch (x) { /* synthetic events */ } drawOverlay();
          } else if (state.tool === "magnet") {
            if (view.hist || !view.dens) { errorEl.textContent = "Magnetic density needs a 2D density plot. Switch the plot type to pseudocolor, contour or filled density."; return; }
            state.draft = { type: "magnet", p }; updateMagnet(p); try { hit.setPointerCapture(e.pointerId); } catch (x) { /* synthetic events */ } drawOverlay();
          } else if (state.tool === "quad" || state.tool === "fquad") {
            if (view.hist) { errorEl.textContent = "A quadrant needs two axes. Switch the plot type to pseudocolor, contour or filled density."; return; }
            const cx = chanOf(state.xName), cy = chanOf(state.yName);
            const parent = state.activeGate;
            [1, 2, 3, 4].forEach((n) => { const gt = baseGate("quad"); gt.name = ["Q1 (\u2212/+)", "Q2 (+/+)", "Q3 (+/\u2212)", "Q4 (\u2212/\u2212)"][n - 1]; gt.quad = { sx: p.x, sy: p.y, q: n }; if (state.tool === "fquad") gt.quad.rays = [[1, 0], [0, 1], [-1, 0], [0, -1]]; gt.tx = spec(cx); gt.ty = spec(cy); addGate(gt); });
            void parent;
            invalidate(); setTool("none"); refreshAll();
          }
        });
        hit.addEventListener("pointerleave", () => { if (state.thrHover) { state.thrHover = null; drawOverlay(); } });
        hit.addEventListener("pointermove", (e) => {
          if (view && !view.hist && !view.kinetics && !state.draft && e.pointerType !== "touch") {
            const p = toData(e), ax = thrAxisAt(p), prev = state.thrHover;
            if (ax) { state.thrHover = { axis: ax, px: p.px, py: p.py, x: p.x, y: p.y }; drawOverlay(); } else if (prev) { state.thrHover = null; drawOverlay(); }
            return;
          }
          if (!state.draft || !view) return;
          const p = toData(e);
          const dr = state.draft;
          if (dr.type === "poly") dr.cur = p;
          else if (dr.type === "magnet") updateMagnet(p);
          else if (dr.type === "lasso") { const last = dr.pts[dr.pts.length - 1]; if (Math.hypot(p.px - last.px, p.py - last.py) >= 2) dr.pts.push(p); }
          else dr.b = p;
          drawOverlay();
        });
        hit.addEventListener("pointerup", (e) => {
          const d = state.draft;
          if (!d || d.type === "poly") return;
          if (d.type === "magnet") { updateMagnet(toData(e)); commitMagnet(); return; }
          if (d.type === "lasso") {
            // Ramer-Douglas-Peucker in pixel space (3 px tolerance); each point keeps its data coordinates in slots 2 and 3.
            const ring = G.rdpClosed(d.pts.map((q) => [q.px, q.py, q.x, q.y]), 3);
            if (ring.length < 3 || d.pts.length < 6) { state.draft = null; drawOverlay(); statusEl.textContent = "Draw a larger loop with the lasso."; return; }
            const gt = baseGate("poly"); gt.name = "Lasso"; gt.how = "lasso"; gt.poly = ring.map((q) => [q[2], q[3]]);
            commitGate(gt);
            return;
          }
          if (d.type === "ellipse") {
            const q = toData(e); d.b = q;
            if (Math.abs(d.a.px - q.px) < 6 || Math.abs(d.a.py - q.py) < 6) { state.draft = null; drawOverlay(); return; }
            const gt = baseGate("poly"); gt.type = "ellipse"; gt.name = "Ellipse"; delete gt.poly;
            gt.ellipse = { cx: (d.a.x + q.x) / 2, cy: (d.a.y + q.y) / 2, rx: Math.abs(d.a.x - q.x) / 2, ry: Math.abs(d.a.y - q.y) / 2, angle: 0 };
            commitGate(gt);
            return;
          }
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
        drawLive();
        const d = state.draft;
        if (!d || !view) return;
        const st = { stroke: "#e07b00", "stroke-width": 1.8, fill: "rgba(224,123,0,0.12)", "stroke-dasharray": "5 3" };
        if (d.type === "rect") overlay.appendChild(sv("rect", Object.assign({ x: Math.min(d.a.px, d.b.px), y: Math.min(d.a.py, d.b.py), width: Math.abs(d.a.px - d.b.px), height: Math.abs(d.a.py - d.b.py) }, st)));
        else if (d.type === "interval") overlay.appendChild(sv("rect", Object.assign({ x: Math.min(d.a.px, d.b.px), y: M.t, width: Math.abs(d.a.px - d.b.px), height: PH }, st)));
        else if (d.type === "lasso") overlay.appendChild(sv("polyline", { points: d.pts.map((q) => q.px + "," + q.py).join(" "), fill: "rgba(224,123,0,0.08)", stroke: "#e07b00", "stroke-width": 1.8 }));
        else if (d.type === "ellipse") {
          const el = { cx: (d.a.x + d.b.x) / 2, cy: (d.a.y + d.b.y) / 2, rx: Math.abs(d.a.x - d.b.x) / 2, ry: Math.abs(d.a.y - d.b.y) / 2, angle: 0 };
          if (el.rx > 0 && el.ry > 0) overlay.appendChild(sv("polygon", Object.assign({ points: G.ellipsePolygon(el, 72).map((q) => view.X(q[0]).toFixed(1) + "," + view.Y(q[1]).toFixed(1)).join(" ") }, st)));
        } else if (d.type === "magnet") {
          overlay.appendChild(sv("circle", { cx: view.X(d.p.x), cy: view.Y(d.p.y), r: 3, fill: "none", stroke: "#e07b00", "stroke-width": 1.4 }));
          if (d.res) {
            overlay.appendChild(sv("polygon", Object.assign({ points: d.res.poly.map((q) => view.X(q[0]).toFixed(1) + "," + view.Y(q[1]).toFixed(1)).join(" ") }, st)));
            overlay.appendChild(sv("circle", { cx: view.X(d.res.peak.x), cy: view.Y(d.res.peak.y), r: 4.5, fill: "#e07b00", stroke: "#fff", "stroke-width": 1.2 }));
          }
        } else if (d.type === "poly") {
          const pts = d.pts.concat(d.cur ? [d.cur] : []);
          overlay.appendChild(sv("polyline", { points: pts.map((p) => p.px + "," + p.py).join(" "), fill: "none", stroke: "#e07b00", "stroke-width": 1.8 }));
          d.pts.forEach((p, i) => overlay.appendChild(sv("circle", { cx: p.px, cy: p.py, r: i === 0 ? 5 : 3, fill: "#e07b00" })));
        }
      }
      document.addEventListener("keydown", function esc(e) {
        if (!root.isConnected) { document.removeEventListener("keydown", esc); return; }
        if (e.key === "Escape" && state.draft) { state.draft = null; drawOverlay(); }
        if ((e.key === "Delete" || e.key === "Backspace") && state.selGate && !state.draft) {
          const tag = (e.target && e.target.tagName) || "";
          const typing = tag === "INPUT" ? !/^(range|checkbox|radio|color|button|file)$/i.test(e.target.type || "text") : /^(TEXTAREA|SELECT)$/.test(tag);
          if (typing || (e.target && e.target.isContentEditable)) return;
          e.preventDefault();
          const sg = state.gates.find((g) => g.id === state.selGate);
          if (sg && sg.type === "poly" && state.selVertex != null) {
            const vi = state.selVertex; state.selVertex = null;
            if (sg.poly.length > 3) { withOv(() => { sg.poly.splice(vi, 1); }); maskCache.clear(); redraw(); renderThrBar(); statusEl.textContent = "Vertex removed from " + sg.name + "."; }
            else statusEl.textContent = "A polygon needs at least 3 vertices. Press Delete again to remove the whole gate.";
            return;
          }
          deleteSelected();
        }
        if (e.key === "Enter" && state.tool === "poly" && state.draft && state.draft.pts.length >= 3) { const cx = chanOf(state.xName), cy = chanOf(state.yName); finishPoly((type) => ({ type, name: "Polygon", x: cx.name, y: cy.name, tx: spec(cx), ty: spec(cy) })); }
      });

      // ---------- marginal 1D projections on 2D plots ----------
      const marginBox = F.checkbox("Marginal 1D projections on 2D plots", true, (e) => { setMarginals(e.target.checked); });
      marginBox.title = "Smoothed 1D density curves attached to the top (X) and right (Y) edges of the plot; a gate or cutoff line is projected onto them while you drag";
      marginBox.querySelectorAll("input").forEach((i) => i.setAttribute("data-no-remember", "1"));
      const marginBtn = h("button", { type: "button", class: "btn fcs-marginbtn is-on", "aria-pressed": "true", title: "Show or hide the 1D density projections along the top and right edges of the 2D plot" }, "Marginals");
      marginBtn.addEventListener("click", () => setMarginals(!state.marginals));
      function setMarginals(on) {
        state.marginals = !!on;
        marginBtn.classList.toggle("is-on", state.marginals); marginBtn.setAttribute("aria-pressed", state.marginals ? "true" : "false");
        marginBox.querySelectorAll("input").forEach((i) => { i.checked = state.marginals; });
        draw();
      }
      /** Light 3-point smoothing of a mode-normalised histogram, rescaled so the tallest bin is 1. */
      function smoothHist(a) {
        const n = a.length, o = new Float64Array(n);
        let mx = 0;
        for (let i = 0; i < n; i++) { o[i] = (a[Math.max(0, i - 1)] + 2 * a[i] + a[Math.min(n - 1, i + 1)]) / 4; if (o[i] > mx) mx = o[i]; }
        if (mx > 0) for (let i = 0; i < n; i++) o[i] /= mx;
        return o;
      }
      function drawMarginals(g, cols, xi, yi, ax, ay, mask) {
        const BINS = 100, T = MARG - 10;
        const hx = smoothHist(G.histogram(cols[xi], mask, ax.f, ax.lo, ax.hi, BINS, "mode")), hy = smoothHist(G.histogram(cols[yi], mask, ay.f, ay.lo, ay.hi, BINS, "mode"));
        view.marg = { BINS, T, hx, hy };
        const top = Array.from(hx).map((v, j) => (M.l + ((j + 0.5) / BINS) * PW).toFixed(1) + "," + (M.t - 3 - v * T).toFixed(1));
        const right = Array.from(hy).map((v, j) => (M.l + PW + 3 + v * T).toFixed(1) + "," + (M.t + PH - ((j + 0.5) / BINS) * PH).toFixed(1));
        const st = { fill: "#6b7380", "fill-opacity": 0.28, stroke: "#4b5260", "stroke-width": 1, "pointer-events": "none", class: "fcs-marginal" };
        g.appendChild(sv("polygon", Object.assign({ points: M.l + "," + (M.t - 3) + " " + top.join(" ") + " " + (M.l + PW) + "," + (M.t - 3) }, st)));
        g.appendChild(sv("polygon", Object.assign({ points: (M.l + PW + 3) + "," + (M.t + PH) + " " + right.join(" ") + " " + (M.l + PW + 3) + "," + M.t }, st)));
      }
      /** Points of one marginal curve between two axis-space values (linear interpolation between bin centres), as an SVG polygon string. */
      function marginalBand(axis, lo, hi) {
        const mg = view && view.marg; if (!mg) return "";
        const x = axis === "x", sc = x ? view.ax : view.ay, h1 = x ? mg.hx : mg.hy, n = mg.BINS;
        const f0 = Math.max(0, Math.min(1, (Math.min(lo, hi) - sc.lo) / (sc.hi - sc.lo))), f1 = Math.max(0, Math.min(1, (Math.max(lo, hi) - sc.lo) / (sc.hi - sc.lo)));
        if (f1 - f0 < 1e-6) return "";
        const val = (f) => { const u = Math.max(0, Math.min(n - 1, f * n - 0.5)), i = Math.floor(u), k = Math.min(n - 1, i + 1); return h1[i] + (h1[k] - h1[i]) * (u - i); };
        const fs = [f0]; for (let j = 0; j < n; j++) { const c = (j + 0.5) / n; if (c > f0 && c < f1) fs.push(c); } fs.push(f1);
        const pt = (f, v) => x ? (M.l + f * PW).toFixed(1) + "," + (M.t - 3 - v * mg.T).toFixed(1) : (M.l + PW + 3 + v * mg.T).toFixed(1) + "," + (M.t + PH - f * PH).toFixed(1);
        const base = (f) => x ? (M.l + f * PW).toFixed(1) + "," + (M.t - 3) : (M.l + PW + 3).toFixed(1) + "," + (M.t + PH - f * PH).toFixed(1);
        return fs.map((f) => pt(f, val(f))).join(" ") + " " + base(f1) + " " + base(f0);
      }

      // ----- live cutoff / gate preview: projection on the marginals, dimmed outside events and a floating readout -----
      const LIVE_COL = "#0a4fd1";
      let liveCache = { key: "", at: 0, res: null };
      const nfmt = (n) => Math.round(n).toLocaleString("en-US");
      const pctTxt = (v) => (isFinite(v) ? (v >= 99.95 ? "100" : v.toFixed(1)) : "n/a") + "%";
      /** The path of "everything outside the region" (outer plot box plus the region as a hole), painted as a white veil. */
      function dimOutside(regionD) {
        overlay.appendChild(sv("path", { d: "M" + M.l + " " + M.t + "h" + PW + "v" + PH + "h" + (-PW) + "Z" + regionD, fill: "#fff", "fill-opacity": 0.78, "fill-rule": "evenodd", "pointer-events": "none", class: "fcs-dim" }));
      }
      /** Floating readout near the gate: frosted glass where the browser supports it, a near-opaque white card otherwise. */
      function livePill(text, x, y, title) {
        const w = Math.ceil(text.length * 6.3 + 16), px = Math.max(M.l + 2, Math.min(M.l + PW - w - 2, x)), py = Math.max(M.t + 16, Math.min(M.t + PH - 6, y));
        const fo = sv("foreignObject", { x: px, y: py - 15, width: w, height: 22, "pointer-events": "none", class: "fcs-livepill" });
        const box = document.createElement("div");
        box.className = "fcs-livepill-box";
        box.textContent = text;
        if (title) box.title = "MFI channel: " + title;
        fo.appendChild(box);
        overlay.appendChild(fo);
      }
      function liveBand(axis, lo, hi) {
        const pts = marginalBand(axis, lo, hi);
        if (pts) overlay.appendChild(sv("polygon", { points: pts, fill: LIVE_COL, "fill-opacity": 0.32, stroke: LIVE_COL, "stroke-width": 1, "pointer-events": "none", class: "fcs-liveband" }));
      }
      /** A dashed cutoff line that runs across the plot and on through its marginal strip. */
      function liveLine(axis, px) {
        const a = axis === "y" ? { x1: M.l, x2: M.l + PW + (view.marg ? MARG - 4 : 0), y1: px, y2: px } : { x1: px, x2: px, y1: M.t - (view.marg ? MARG - 4 : 0), y2: M.t + PH };
        overlay.appendChild(sv("line", Object.assign({ stroke: LIVE_COL, "stroke-width": 1.5, "stroke-dasharray": "6 4", "pointer-events": "none" }, a)));
      }
      /** Above / Below split of a cutoff value (axis space) in the shown population, with event counts. */
      function thrLive(t, axis, v) {
        const c = chanOf(axis === "y" ? state.yName : state.xName), ci = c ? chanIndex(t.ds, c.name) : -1;
        if (ci < 0) return null;
        const sorted = thrSorted(t, ci), raw = thrRaw(c, v), sp = splitPct(sorted, raw), n = sorted.length;
        return { c, raw, n, above: sp.above, below: sp.below, nAbove: Math.round((sp.above / 100) * n), nBelow: Math.round((sp.below / 100) * n) };
      }
      function drawThrLive(t, axis, v, dim) {
        if (!view || view.hist || view.kinetics) return;
        const r = thrLive(t, axis, v); if (!r) return;
        const lim = axis === "y" ? view.ay : view.ax;
        const px = axis === "y" ? view.Y(v) : view.X(v);
        if (dim) {
          dimOutside(axis === "y" ? "M" + M.l + " " + M.t + "h" + PW + "v" + Math.max(0, px - M.t) + "h" + (-PW) + "Z" : "M" + px + " " + M.t + "h" + Math.max(0, M.l + PW - px) + "v" + PH + "h" + (-Math.max(0, M.l + PW - px)) + "Z");
        }
        liveBand(axis, v, lim.hi);
        liveLine(axis, px);
        const txt = "Above " + pctTxt(r.above) + " (" + nfmt(r.nAbove) + ")  \u00b7  Below " + pctTxt(r.below) + " (" + nfmt(r.nBelow) + ")";
        if (axis === "y") livePill(txt, M.l + 8, px - 7); else livePill(txt, px + 8, M.t + 16);
      }
      /** A temporary gate-shaped object for the shape being drawn or dragged, or null. */
      function liveShape() {
        const cx = chanOf(state.xName), cy = chanOf(state.yName);
        if (!cx) return null;
        const base = { x: cx.name, y: cy ? cy.name : undefined, tx: spec(cx), ty: cy ? spec(cy) : undefined, parent: state.activeGate };
        if (drag && drag.moved && drag.q && !drag.q.thr && drag.q.type !== "quad" && drag.q.type !== "bool") return { real: drag.q };
        const d = state.draft;
        if (!d || !view) return null;
        if (d.type === "rect") return Object.assign({ type: "rect", rect: { x0: Math.min(d.a.x, d.b.x), x1: Math.max(d.a.x, d.b.x), y0: Math.min(d.a.y, d.b.y), y1: Math.max(d.a.y, d.b.y) } }, base);
        if (d.type === "interval") return Object.assign({ type: "interval", interval: { lo: Math.min(d.a.x, d.b.x), hi: Math.max(d.a.x, d.b.x) } }, base, { y: undefined, ty: undefined });
        if (d.type === "ellipse") return Object.assign({ type: "ellipse", ellipse: { cx: (d.a.x + d.b.x) / 2, cy: (d.a.y + d.b.y) / 2, rx: Math.abs(d.a.x - d.b.x) / 2, ry: Math.abs(d.a.y - d.b.y) / 2, angle: 0 } }, base);
        if (d.type === "lasso" && d.pts.length >= 3) return Object.assign({ type: "poly", poly: d.pts.map((q) => [q.x, q.y]) }, base);
        if (d.type === "poly" && d.pts.length >= 2) return Object.assign({ type: "poly", poly: d.pts.concat(d.cur ? [d.cur] : []).map((q) => [q.x, q.y]) }, base);
        if (d.type === "magnet" && d.res) return Object.assign({ type: "poly", poly: d.res.poly }, base);
        return null;
      }
      /** Data-space outline (list of [x, y] points) and per-axis extent of a shape, for the veil and the marginal bands. */
      function shapeOutline(q) {
        if (q.type === "rect") { const r = q.rect; return { ring: [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]], xr: [r.x0, r.x1], yr: [r.y0, r.y1] }; }
        if (q.type === "interval" || q.type === "time") { const v = q.interval; return { ring: [[v.lo, view.ay.lo], [v.hi, view.ay.lo], [v.hi, view.ay.hi], [v.lo, view.ay.hi]], xr: [v.lo, v.hi], yr: null }; }
        if (q.type === "ellipse") { const ring = G.ellipsePolygon(q.ellipse, 72); const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]); return { ring, xr: [Math.min.apply(null, xs), Math.max.apply(null, xs)], yr: [Math.min.apply(null, ys), Math.max.apply(null, ys)] }; }
        if (q.type === "poly" && q.poly && q.poly.length >= 2) { const xs = q.poly.map((p) => p[0]), ys = q.poly.map((p) => p[1]); return { ring: q.poly, xr: [Math.min.apply(null, xs), Math.max.apply(null, xs)], yr: [Math.min.apply(null, ys), Math.max.apply(null, ys)] }; }
        return null;
      }
      /** Events in a shape and in its parent, counted exactly; throttled to about ten updates a second while the pointer moves. */
      /** Median of the MFI channel (linear values) of the events in a mask: shown in the floating gate pill while a gate is drawn or dragged. */
      function liveMfi(t, mask) {
        const i = chanIndex(t.ds, state.mfi);
        return i < 0 || !mask ? NaN : G.medianOf(columnsOf(t).columns[i], mask);
      }
      function liveCount(t, shape) {
        if (shape.real) {
          const ms = masksFor(t), m = ms.get(shape.real.id), pm = shape.real.parent ? ms.get(shape.real.parent) : null;
          return m ? { n: m.count, of: pm ? pm.count : t.ds.count, mfi: liveMfi(t, m.mask) } : null;
        }
        const key = t.id + "|" + JSON.stringify(shape) + "|" + state.activeGate;
        const now = Date.now();
        if (liveCache.key === key) return liveCache.res;
        if (liveCache.res && now - liveCache.at < 90) return liveCache.res;
        const chain = []; let g = state.gates.find((q) => q.id === state.activeGate);
        for (let d = 0; g && d < 64; d++) { chain.unshift(g); g = state.gates.find((q) => q.id === g.parent); }
        const tmp = Object.assign({}, shape, { id: "__live", name: "live" });
        const ms = G.gateMasks(chain.map((q) => Object.assign({}, q, q.ovr && q.ovr[t.id])).concat([tmp]), columnsOf(t).columns, t.ds.channels, t.ds.count);
        const m = ms.get("__live"), pm = state.activeGate ? ms.get(state.activeGate) : null;
        liveCache = { key, at: now, res: m ? { n: m.count, of: pm ? pm.count : t.ds.count, mfi: liveMfi(t, m.mask) } : null };
        return liveCache.res;
      }
      function drawLive() {
        const t = activeTube();
        if (!view || !t || view.hist || view.kinetics) return;
        if (state.thrHover) { drawThrLive(t, state.thrHover.axis, state.thrHover.axis === "y" ? state.thrHover.y : state.thrHover.x, state.tool !== "none"); return; }
        if (drag && drag.moved && drag.q.thr) { drawThrLive(t, drag.q.thr.axis, thrEff(drag.q, t), true); return; }
        const shape = liveShape(); if (!shape) return;
        const q = shape.real || shape, o = shapeOutline(q);
        if (!o) return;
        const d = o.ring.map((p, i) => (i ? "L" : "M") + view.X(p[0]).toFixed(1) + " " + view.Y(p[1]).toFixed(1)).join("") + "Z";
        dimOutside(d);
        if (o.xr) { liveBand("x", o.xr[0], o.xr[1]); [o.xr[0], o.xr[1]].forEach((v) => liveLine("x", view.X(v))); }
        if (o.yr) { liveBand("y", o.yr[0], o.yr[1]); [o.yr[0], o.yr[1]].forEach((v) => liveLine("y", view.Y(v))); }
        const c = liveCount(t, shape);
        if (c) {
          const nm = (shape.real && shape.real.name) || "Gate", mfiCh = chanOf(state.mfi);
          livePill(nm + " : " + pctTxt(c.of ? (c.n / c.of) * 100 : NaN) + (isFinite(c.mfi) ? " \u00b7 MFI " + Math.round(c.mfi).toLocaleString("en-US") : "") + "  (" + nfmt(c.n) + " of " + nfmt(c.of) + ")", view.X(o.xr[0]) + 4, (o.yr ? view.Y(o.yr[1]) : M.t) + 16, mfiCh ? mfiCh.label : "");
        }
      }

      // ---------- all-channel spark-histogram strip ----------
      const sparkBody = h("div", { class: "fcs-spark-body" });
      const sparkHost = h("details", { class: "card fcs-spark fcs-loaded-only" }, h("summary", null, h("span", null, "All-channel histograms"), h("span", { class: "fig-hint" }, " click = X axis, Shift-click = Y axis")), sparkBody);
      sparkHost.addEventListener("toggle", () => renderSpark());
      const sparkCache = new Map();
      function renderSpark() {
        sparkBody.textContent = "";
        const t = activeTube();
        if (!sparkHost.open || !t || sparkHost.hidden) return;
        const cols = columnsOf(t).columns, mask = popMask(t, state.activeGate);
        const base = t.id + "|" + columnsOf(t).key + "|" + (state.activeGate || "") + "|" + JSON.stringify(state.gates).length;
        const SW = 92, SH = 44, BINS = 48;
        t.ds.channels.forEach((c, i) => {
          if (c.isTime) return;
          const ax = axisFor(t, cols[i], c), key = base + "|" + c.name + "|" + ax.sp.kind + ax.sp.cof;
          let hist = sparkCache.get(key);
          if (!hist) { hist = G.histogram(cols[i], mask, ax.f, ax.lo, ax.hi, BINS, "mode"); sparkCache.set(key, hist); if (sparkCache.size > 600) sparkCache.delete(sparkCache.keys().next().value); }
          const svg = sv("svg", { viewBox: "0 0 " + SW + " " + SH, width: SW, height: SH, role: "img", "aria-hidden": "true" });
          const d = Array.from(hist).map((v, j) => (j ? "L" : "M") + (((j + 0.5) / BINS) * SW).toFixed(1) + "," + (SH - 2 - v * (SH - 6)).toFixed(1)).join("");
          svg.appendChild(sv("path", { d: d + "L" + SW + "," + (SH - 2) + "L0," + (SH - 2) + "Z", fill: "#2b6cb0", "fill-opacity": 0.25, stroke: "#2b6cb0", "stroke-width": 1 }));
          const b = h("button", { type: "button", class: "fcs-sparkcell" + (c.name === state.xName ? " is-x" : "") + (c.name === state.yName ? " is-y" : ""), title: c.label + ": click for X axis, Shift-click for Y axis" }, svg, h("span", null, c.label));
          b.addEventListener("click", (e) => {
            if (e.shiftKey) state.yName = c.name; else state.xName = c.name;
            fillSelects(); redraw();
          });
          sparkBody.appendChild(b);
        });
      }

      // ---------- per-channel Stain Index (QC & Comp) ----------
      function stainIndexRows(t) {
        const cols = columnsOf(t).columns, mask = popMask(t, state.activeGate);
        const unst = state.tubes.find((q) => q.role === "unstained" && q !== t);
        const um = unst ? popMask(unst, state.activeGate) : null;
        const rows = [];
        t.ds.channels.forEach((c, i) => {
          if (c.isScatter || c.isTime || c.synthetic) return;
          let th = NaN, method = "Otsu split";
          const ui = unst ? chanIndex(unst.ds, c.name) : -1;
          if (ui >= 0) { th = G.quantile(columnsOf(unst).columns[ui], um, 0.995); method = "unstained 99.5th"; }
          const r = G.channelStainIndex(cols[i], mask, th, cofOf(c));
          rows.push({ ch: c, r, method });
        });
        return rows;
      }
      function stainIndexCard(t) {
        const rows = stainIndexRows(t), f = (v, d) => (isFinite(v) ? f1(v, d) : "\u2013");
        const csv = () => ["Channel,Stain,Negative median,Positive median,rSD negative,Stain Index,Split"].concat(rows.map((o) => [o.ch.label, o.ch.stain || "", f(o.r.mfiNeg, 1), f(o.r.mfiPos, 1), f(o.r.rsdNeg, 1), f(o.r.si, 2), o.method].map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(","))).join("\n") + "\n";
        return h("div", { class: "card fcs-qc-card" }, h("h3", null, "Stain Index per channel"),
          h("p", { class: "fig-hint" }, "SI = (MFI positive \u2212 MFI negative) / (2 \u00d7 rSD negative) on linear values, medians for MFI and rSD = 1.4826 \u00d7 MAD of the negative events (Maecker et al., Cytometry Part A 2004, doi:10.1002/cyto.a.20092). Population: " + t.name + ", " + (state.activeGate ? (state.gates.find((q) => q.id === state.activeGate) || {}).name : "all events") + (state.comp ? ", compensated" : ", uncompensated") + "."),
          rows.length ? h("div", { class: "table-wrap" }, h("table", { class: "fcs-table" },
            h("thead", null, h("tr", null, ["Channel", "Neg. median", "Pos. median", "rSD neg.", "Stain Index", "Split"].map((c) => h("th", null, c)))),
            h("tbody", null, rows.map((o) => h("tr", null, h("td", null, o.ch.label), h("td", { style: "font-variant-numeric:tabular-nums" }, f(o.r.mfiNeg, 1)), h("td", { style: "font-variant-numeric:tabular-nums" }, f(o.r.mfiPos, 1)),
              h("td", { style: "font-variant-numeric:tabular-nums" }, f(o.r.rsdNeg, 1)), h("td", { style: "font-variant-numeric:tabular-nums" }, f(o.r.si, 2)), h("td", null, o.method)))))) : h("p", { class: "hint" }, "No fluorescence channels in this sample."),
          rows.length ? h("p", { class: "result-actions" }, btn("Stain Index (.csv)", () => XK.data.download("fcs-stain-index.csv", csv(), "text/csv;charset=utf-8"))) : null,
          h("p", { class: "fig-hint" }, "Scope: the split into negative and positive is automatic (an Otsu split on the asinh axis, or the unstained control\u2019s 99.5th percentile when one is tagged), so a channel without a clear positive population gives a meaningless SI (shown as \u2013 below 30 events per side). Compare SI between channels or panels of the same instrument settings only."));
      }

      // ---------- derived formula columns in the batch table ----------
      const derivedHost = h("div", { class: "fcs-derived" });
      const dvType = sel("ratio", [{ value: "ratio", label: "Gate ratio (A / B)" }, { value: "custom", label: "Custom formula" }, { value: "abs", label: "Absolute count (cells / \u00b5L, beads)" }, { value: "fold", label: "Fold change vs control" }], () => syncDerivedForm());
      const dvName = F.textInput("", "auto name", () => {});
      const dvA = sel("", [], () => {}), dvB = sel("", [], () => {}), dvMetric = sel("pct", [{ value: "pct", label: "% of parent" }, { value: "events", label: "Event count" }, { value: "mfi", label: "Median MFI" }], () => {});
      const dvCtrl = sel("", [], () => {});
      const dvExpr = F.textInput("", "[CD4] / [CD8]", () => {});
      const dvBeads = numIn("50000", "beads added", () => {}), dvVol = numIn("50", "sample \u00b5L", () => {});
      const dvFields = { ratio: [F.field("Numerator gate", dvA), F.field("Denominator gate", dvB)], custom: [F.field("Formula", dvExpr), h("p", { class: "fig-hint" }, "Use [Gate] for a gate\u2019s event count, [Gate:pct] for % of parent, [Gate:total] for % of total, [Gate:mfi] / [Gate:gmfi] for the MFI channel; + \u2212 \u00d7 / ^ ( ) and log2, log10, ln, sqrt, abs.")],
        abs: [F.field("Cell gate", dvA), F.field("Counting-bead gate", dvB), F.field("Beads added per sample", dvBeads), F.field("Sample volume (\u00b5L)", dvVol)], fold: [F.field("Quantity", dvMetric), F.field("Gate", dvA), F.field("Control sample", dvCtrl)] };
      const dvForm = h("div", { class: "fcs-opts1 fcs-derived-form", hidden: "hidden" });
      dvForm.append(F.field("Type", dvType), F.field("Name", dvName));
      const dvDyn = h("div", { class: "fcs-opts1" });
      dvForm.append(dvDyn);
      function syncDerivedForm() {
        dvDyn.textContent = "";
        dvFields[dvType.value].forEach((n) => dvDyn.appendChild(n));
      }
      dvForm.querySelectorAll("input").forEach((i) => i.setAttribute("data-no-remember", "1"));
      Object.values(dvFields).forEach((a) => a.forEach((n) => n.querySelectorAll && n.querySelectorAll("input").forEach((i) => i.setAttribute("data-no-remember", "1"))));
      const dvAdd = btn("+ Add Formula Column", () => { dvForm.hidden = !dvForm.hidden; if (!dvForm.hidden) { fillDerivedSelects(); syncDerivedForm(); } }, "", "Add a column computed from gates: a ratio, an absolute count from counting beads, fold change against a control, or your own formula");
      const dvCommit = btn("Add column", () => {
        errorEl.textContent = "";
        const ty = dvType.value, nm = (n) => "[" + n + "]";
        let def;
        if (ty === "ratio") def = { kind: "ratio", name: dvName.value.trim() || dvA.value + " / " + dvB.value, expr: nm(dvA.value) + " / " + nm(dvB.value) };
        else if (ty === "custom") def = { kind: "custom", name: dvName.value.trim() || dvExpr.value.trim(), expr: dvExpr.value.trim() };
        else if (ty === "abs") {
          if (!(Number(dvBeads.value) > 0) || !(Number(dvVol.value) > 0)) { errorEl.textContent = "Enter the number of beads added and the sample volume (both above zero)."; return; }
          def = { kind: "abs", name: dvName.value.trim() || "Cells / \u00b5L (" + dvA.value + ")", expr: G.absoluteCountExpr(dvA.value, dvB.value, Number(dvBeads.value), Number(dvVol.value)) };
        } else {
          const suffix = { pct: ":pct", events: "", mfi: ":mfi" }[dvMetric.value];
          def = { kind: "fold", name: dvName.value.trim() || "Fold change " + dvA.value, expr: "[" + dvA.value + suffix + "]", control: dvCtrl.value };
        }
        if (!def.expr || (def.kind !== "fold" && !def.expr.replace(/[\[\]]/g, "").trim())) { errorEl.textContent = "Enter a formula."; return; }
        try { G.formulaEval(def.expr, () => 1); } catch (e) { errorEl.textContent = e.message; return; }
        if (state.derived.some((d) => d.name === def.name)) def.name = def.name + " (2)";
        state.derived.push(def);
        dvName.value = ""; dvForm.hidden = true;
        renderStats();
      }, "btn-primary");
      dvForm.appendChild(h("p", { class: "tally-actions" }, dvCommit));
      function fillDerivedSelects() {
        const gates = [{ value: "All events", label: "All events" }].concat(state.gates.filter((g) => g.type !== "bool" || true).map((g) => ({ value: g.name, label: g.name })));
        const ka = dvA.value, kb = dvB.value;
        setOptions(dvA, gates, ka); setOptions(dvB, gates, kb);
        if (!kb && gates.length > 1) dvB.value = gates[Math.min(2, gates.length - 1)].value;
        if (!ka && gates.length > 1) dvA.value = gates[1].value;
        setOptions(dvCtrl, state.tubes.map((q) => ({ value: q.name, label: q.name })), dvCtrl.value);
      }
      function derivedResult() {
        if (!state.derived.length) return null;
        const byTube = new Map(), names = [];
        for (const r of lastRows) { if (!byTube.has(r.sample)) { byTube.set(r.sample, []); names.push(r.sample); } byTube.get(r.sample).push(r); }
        try { return G.derivedColumns(names, byTube, state.derived); } catch (e) { return null; }
      }
      function renderDerived() {
        derivedHost.textContent = "";
        derivedHost.appendChild(h("h3", null, "Derived columns"));
        const res = derivedResult();
        if (res) {
          const fmt = (v) => (isFinite(v) ? (Math.abs(v) >= 1000 ? f1(v, 0) : f1(v, 3)) : "N/A");
          derivedHost.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "fcs-table" },
            h("thead", null, h("tr", null, h("th", null, "Sample"), state.derived.map((d, i) => h("th", { title: d.expr + (d.control ? " (control: " + d.control + ")" : "") }, d.name + " ",
              (() => { const x = btn(XK.ui.glyph("trash", 12), () => { state.derived.splice(i, 1); renderStats(); }, "fcs-icon", "Remove this column"); x.setAttribute("aria-label", "Remove column " + d.name); return x; })())))),
            h("tbody", null, res.rows.map((r) => h("tr", null, h("td", null, r.sample), res.names.map((n) => h("td", { style: "font-variant-numeric:tabular-nums" }, fmt(r.values[n])))))))));
          derivedHost.appendChild(h("p", { class: "fig-hint" }, "Each column is computed per FCS sample from the gate statistics above, event counts included. Absolute count = cell events / bead events \u00d7 beads added / sample volume; it assumes every bead was counted and the volumes are exact. Fold change = value / the control sample\u2019s value."));
        } else derivedHost.appendChild(h("p", { class: "fig-hint" }, "Add a formula column for gate ratios (CD4 / CD8), bead-calibrated cells per \u00b5L, or fold change against a control sample."));
        const sendable = res && res.rows.length;
        const csv = () => ["Sample"].concat(res.names).map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(",") + "\n" + res.rows.map((r) => [r.sample].concat(res.names.map((n) => (isFinite(r.values[n]) ? +r.values[n].toPrecision(6) : ""))).map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(",")).join("\n") + "\n";
        const samples = () => new Set(state.tubes.filter((q) => q.role === "sample").map((q) => q.name));
        derivedHost.appendChild(h("div", { class: "result-actions" }, dvAdd,
          sendable ? btn("Derived columns (.csv)", () => XK.data.download("fcs-derived-columns.csv", csv(), "text/csv;charset=utf-8")) : null,
          sendable ? btn("Send to Barplot", () => {
            const ok = samples(), rows = res.rows.filter((r) => ok.has(r.sample));
            const payload = XK.pipeData.fromFitStats(rows, { labels: res.names, yLabel: "Derived value", unit: "none", metric: "derived" });
            if (!payload) { errorEl.textContent = "No finite derived values to send."; return; }
            XK.sendTo("barplot", payload, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" });
          }, "btn-arrow", "Open the bar plot with one series per derived column and one bar per FCS sample tagged Sample") : null,
          sendable ? btn("Send to Stat Test", () => {
            const ok = samples(), datasets = [];
            let pooled = false;
            for (const n of res.names) {
              const g = XK.pipeData.groupReplicates(res.rows.filter((r) => ok.has(r.sample) && isFinite(r.values[n])).map((r) => ({ name: r.sample, value: r.values[n] })));
              if (g) { pooled = pooled || g.pooled; datasets.push({ label: n, yLabel: n, unit: "none", groups: g.groups }); }
            }
            const payload = XK.pipeData.fromGroupDatasets(datasets, { pooled, note: "Derived formula columns of the FCS workbench; each FCS sample is one replicate and names ending in a number are pooled into one group." });
            if (!payload) { errorEl.textContent = "A test needs at least two groups with replicates: name the FCS samples Ctrl_1, Ctrl_2, Treated_1, Treated_2 and add a column."; return; }
            XK.sendTo("stat-test", payload, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" });
          }, "btn-arrow", "Open the Stat Test analyzer with the derived columns; FCS samples whose names end in a number are pooled into one group") : null));
        derivedHost.appendChild(dvForm);
      }

      // ---------- keyboard-first shortcuts ----------
      const SHORTCUTS = [["Left / Right", "Previous / next FCS sample"], ["Up / Down", "Parent / child gate"], ["R", "Rectangle gate"], ["P", "Polygon gate"], ["L", "Freehand lasso"], ["M", "Magnetic density"], ["E", "Rotatable ellipse"],
        ["Space", "Toggle Compare Overlay"], ["Ctrl+Z / Ctrl+Y", "Undo / redo a gate edit"], ["Delete", "Delete the selected gate"], ["Esc", "Cancel drawing / close this list"], ["?", "Show this list"]];
      const helpBox = h("div", { class: "fcs-help", role: "dialog", "aria-label": "Keyboard shortcuts", hidden: "hidden" },
        h("div", { class: "fcs-help-card card" }, h("h3", null, "Keyboard shortcuts"),
          h("table", { class: "fcs-table" }, h("tbody", null, SHORTCUTS.map(([k, d]) => h("tr", null, h("th", null, h("kbd", null, k)), h("td", null, d))))),
          h("p", { class: "fig-hint" }, "Shortcuts work in Gate & Plot when no text field has focus.")));
      helpBox.addEventListener("click", (e) => { if (e.target === helpBox) helpBox.hidden = true; });
      const helpBtn = btn("\u2328", () => { helpBox.hidden = !helpBox.hidden; }, "fcs-icon fcs-helpbtn", "Keyboard shortcuts (?)");
      helpBtn.setAttribute("aria-label", "Keyboard shortcuts");
      function selectTube(i) {
        if (i < 0 || i >= state.tubes.length || i === state.active) return;
        state.active = i; afterTubes(false);
      }
      function stepGate(dir) {
        const cur = state.activeGate && state.gates.find((g) => g.id === state.activeGate);
        if (dir < 0) { if (!cur) return; state.activeGate = cur.parent || null; }
        else {
          const kid = state.gates.find((g) => g.type !== "bool" && (g.parent || null) === (state.activeGate || null));
          if (!kid) return;
          state.activeGate = kid.id;
        }
        state.selGate = null; refreshAll();
      }
      function toggleOverlay() {
        const t = activeTube();
        if (state.overlay) { state.overlayPrev = state.overlay; state.overlay = ""; }
        else {
          const cand = state.tubes.find((q) => q.id === state.overlayPrev && q !== t) || state.tubes.find((q) => q !== t);
          if (!cand) { statusEl.textContent = "Compare Overlay needs a second FCS sample."; return; }
          state.overlay = cand.id;
        }
        fillCmp(); redraw();
      }
      document.addEventListener("keydown", function keys(e) {
        if (!root.isConnected) { document.removeEventListener("keydown", keys); return; }
        if (state.suiteMode && state.suiteMode !== "analyze") return;   // the Panel and MFI views have their own inputs
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const tag = (e.target && e.target.tagName) || "";
        const typing = tag === "INPUT" ? !/^(range|checkbox|radio|color|button|file)$/i.test(e.target.type || "text") : /^(TEXTAREA|SELECT)$/.test(tag);
        if (typing || (e.target && e.target.isContentEditable)) return;
        if (e.key === "Escape" && !helpBox.hidden) { helpBox.hidden = true; return; }
        if (tag === "INPUT" || tag === "SUMMARY") return;
        if (!activeTube() || document.querySelector(".palette-overlay")) return;
        if (e.key === "?") { e.preventDefault(); helpBox.hidden = !helpBox.hidden; return; }
        if (state.tab === "studio" || state.tab === "cluster" || state.tab === "fit") return;
        const k = e.key, lower = k.length === 1 ? k.toLowerCase() : k;
        const tools = { r: "rect", p: "poly", l: "lasso", m: "magnet", e: "ellipse" };
        const thrSel = selThr();
        if (thrSel && state.tab !== "comp" && ((thrSel.thr.axis === "y" && (k === "ArrowUp" || k === "ArrowDown")) || (thrSel.thr.axis === "x" && (k === "ArrowLeft" || k === "ArrowRight")))) {
          e.preventDefault(); nudgeThr(thrSel, k === "ArrowUp" || k === "ArrowRight" ? 1 : -1, e.shiftKey); return;
        }
        if (state.tab === "comp" && tools[lower]) return;
        if (k === "ArrowLeft" || k === "ArrowRight") { if (tag === "BUTTON" && e.target.getAttribute("role") === "tab") return; e.preventDefault(); selectTube(state.active + (k === "ArrowRight" ? 1 : -1)); }
        else if (k === "ArrowUp" || k === "ArrowDown") { if (state.tab === "comp") return; e.preventDefault(); stepGate(k === "ArrowUp" ? -1 : 1); }
        else if (tools[lower]) { if (state.tab === "comp") return; e.preventDefault(); setTool(state.tool === tools[lower] ? "none" : tools[lower]); }
        else if (k === " " && tag !== "BUTTON" && tag !== "A" && state.tab !== "comp") { e.preventDefault(); toggleOverlay(); }
      });

      // ---------- batch statistics ----------
      const statsHost = h("div", { class: "card fcs-stats" });
      const f1 = (v, d) => (isFinite(v) ? (+v.toFixed(d)).toLocaleString("en-US", { maximumFractionDigits: d }) : "\u2013");
      const na = (v, d) => (isFinite(v) ? f1(v, d) : "N/A");
      function computeRows() {
        const rows = [];
        for (const t of state.tubes) {
          const ci = chanIndex(t.ds, state.mfi);
          const c = columnsOf(t);
          rows.push.apply(rows, G.tubeRows(t.name, gatesFor(t), c.columns, t.ds.channels, t.ds.count, ci));
        }
        return rows;
      }
      // ---------- group summary and hypothesis tests over the batch table ----------
      /** Metrics per FCS sample (tagged Sample): % of parent and median MFI per gate, plus the derived columns. */
      function groupItems(mfiC) {
        const ok = new Set(state.tubes.filter((q) => q.role === "sample").map((q) => q.name)), byName = new Map(), metrics = [];
        const put = (name, metric, v) => { if (!byName.has(name)) byName.set(name, {}); byName.get(name)[metric] = v; if (metrics.indexOf(metric) < 0) metrics.push(metric); };
        for (const r of lastRows) {
          if (!ok.has(r.sample) || r.ok === false) continue;
          if (r.gate !== "All events") put(r.sample, r.gate + " \u00b7 % Parent", r.pctParent);
          if (mfiC) put(r.sample, r.gate + " \u00b7 Median " + mfiC.label, r.median);
        }
        const dres = derivedResult();
        if (dres) for (const r of dres.rows) if (ok.has(r.sample)) dres.names.forEach((n) => put(r.sample, n, r.values[n]));
        const items = [];
        byName.forEach((values, name) => items.push({ name, values }));
        return { items, metrics };
      }
      function groupPanel(mfiC) {
        const det = h("details", { class: "fcs-grp", open: state.grpOpen ? "open" : null }, h("summary", null, XK.ui.glyph("info", 14), h("span", null, "Group Summary & Hypothesis Test")));
        const body = h("div", { class: "fcs-grp-body" });
        det.appendChild(body);
        const build = () => {
          body.textContent = "";
          const { items, metrics } = groupItems(mfiC), PD = XK.pipeData;
          const names = items.map((i) => i.name), groups = new Set(names.map((n) => PD.groupNameOf(n)));
          if (groups.size < 2 || !metrics.length) {
            body.appendChild(h("p", { class: "fig-hint" }, "Groups come from the sample names: samples that differ only by a trailing number (Ctrl_1, Ctrl_2, Treated_1, Treated_2) form one group. Tag at least two groups as Sample, draw a gate, and this table compares them."));
            return;
          }
          const res = G.groupSummary(items, metrics, PD.groupNameOf, XK.biostats);
          const f = (v, d) => (isFinite(v) ? (Math.abs(v) >= 1000 ? v.toFixed(0) : +v.toPrecision(d || 3)).toString() : "\u2013");
          const pCell = (t) => (t && isFinite(t.p) ? XK.biostats.fmtP(t.p) + " " + XK.biostats.fmtP(t.p, "stars") : "\u2013");
          const cols = res.groups;
          body.appendChild(h("p", { class: "fig-hint" }, "Each FCS sample is one replicate (events are never the unit). Mean \u00b1 SD and median (IQR) per group; two groups get Welch\u2019s t test and the Mann\u2013Whitney U test, three or more get one-way ANOVA and the Kruskal\u2013Wallis test, the same code as the Stat Test tool. Stars: ns P \u2265 0.05, * < 0.05, ** < 0.01, *** < 0.001, **** < 0.0001."));
          body.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "fcs-table fcs-grp-table" },
            h("thead", null, h("tr", null, h("th", null, "Metric"), cols.map((g) => h("th", null, g + " (mean \u00b1 SD)")), cols.map((g) => h("th", null, g + " median (IQR)")), h("th", null, "Parametric test"), h("th", null, "Rank test"))),
            h("tbody", null, res.rows.map((r) => {
              const at = (g) => r.per.find((x) => x.group === g);
              return h("tr", null, h("th", null, r.metric),
                cols.map((g) => { const x = at(g); return h("td", { style: "font-variant-numeric:tabular-nums" }, x ? f(x.mean) + (x.n > 1 ? " \u00b1 " + f(x.sd) : "") + " (n=" + x.n + ")" : "\u2013"); }),
                cols.map((g) => { const x = at(g); return h("td", { style: "font-variant-numeric:tabular-nums" }, x ? f(x.median) + " (" + f(x.q1) + "\u2013" + f(x.q3) + ")" : "\u2013"); }),
                h("td", { title: r.param ? r.param.test : "" }, pCell(r.param)), h("td", { title: r.rank ? r.rank.test : "" }, pCell(r.rank)));
            })))));
          body.appendChild(h("p", { class: "fig-hint" }, "Scope: a test appears only when at least one group has two or more samples. With only a few samples per group these P values are weak evidence (a rank test cannot go below about 0.03 with 3 vs 3 samples), nothing is corrected for the number of rows tested, and gates drawn on the same samples after looking at the data are exploratory."));
          const payload = () => {
            const datasets = res.rows.filter((r) => r.k >= 2).map((r) => ({ label: r.metric, yLabel: r.metric, unit: /% Parent/.test(r.metric) ? "%" : "none", groups: r.per.map((x) => ({ name: x.group, values: x.values })) }));
            return PD.fromGroupDatasets(datasets, { pooled: true, note: "Group summary of the FCS workbench; each FCS sample is one replicate and names ending in a number are pooled into one group." });
          };
          body.appendChild(h("div", { class: "result-actions" },
            btn("Group summary (.csv)", () => XK.data.download("fcs-group-summary.csv", G.groupSummaryCSV(res), "text/csv;charset=utf-8")),
            btn("Send to Barplot", () => { const p = payload(); if (!p) { errorEl.textContent = "No metric has two groups with a replicate to send."; return; } XK.sendTo("barplot", p, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" }); }, "btn-arrow", "Open the bar plot with the first metric as one bar per group (mean with its spread)"),
            btn("Send to Stat Test", () => { const p = payload(); if (!p) { errorEl.textContent = "No metric has two groups with a replicate to send."; return; } XK.sendTo("stat-test", p, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" }); }, "btn-arrow", "Open the Stat Test analyzer with every metric above; choose the test and post-hoc procedure there")));
        };
        det.addEventListener("toggle", () => { state.grpOpen = det.open; if (det.open) build(); });
        if (state.grpOpen) build();
        return det;
      }

      function renderStats() {
        if (bstSync) bstSync();
        statsHost.textContent = "";
        if (!state.tubes.length) { lastRows = []; return; }
        const t = activeTube();
        const mfiC = chanOf(state.mfi);
        lastRows = computeRows();
        const rows = lastRows;
        statsHost.appendChild(h("div", { class: "fcs-stats-head" }, h("h3", null, "Batch statistics ", tipOf("MFI channel: " + (mfiC ? mfiC.label : "none") + (state.comp ? " (compensated where a matrix applies)" : " (uncompensated)") + ". Every event is counted; the plot subsample is not used here.")),
          h("label", { class: "fcs-stats-mfi" }, h("span", null, "MFI channel"), mfiSel)));
        const head = ["Sample", "Gate", "Events", "% Parent", "% Root", "Mean MFI", "Median MFI", "gMFI", "CV%", "rCV%", "rSD", "Stain Index"];
        const gateType = (r) => { const g = state.gates.find((q) => q.id === r.id); return g ? g.type : ""; };
        statsHost.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "fcs-table" },
          h("thead", null, h("tr", null, head.map((c) => h("th", null, c)))),
          h("tbody", null, rows.map((r) => h("tr", { class: r.ok === false ? "is-missing" : null },
            h("td", null, r.sample), h("td", { title: r.path || r.gate, style: "white-space:nowrap" }, r.gate + (r.ok === false ? " (channel not in FCS sample)" : ""), r.path && r.path !== r.gate ? h("div", { class: "fcs-gpath" }, r.path) : null),
            h("td", { style: "font-variant-numeric:tabular-nums" }, r.events.toLocaleString("en-US")),
            h("td", { style: "font-variant-numeric:tabular-nums;white-space:nowrap" }, f1(r.pctParent, 2), r.lowEvents && r.gate !== "All events" ? h("span", { class: "fcs-lowev", title: "Only " + (r.parentCount || 0).toLocaleString("en-US") + " parent events: a count of n has a Poisson CV of about 100 / \u221an %, so this percentage is imprecise (this gate: " + (isFinite(r.poissonCV) ? "\u00b1" + r.poissonCV.toFixed(0) + "% on its count" : "n/a") + "). Treat it as indicative only." }, " low n") : null), h("td", { style: "font-variant-numeric:tabular-nums" }, f1(r.pctRoot, 2)),
            h("td", { style: "font-variant-numeric:tabular-nums" }, f1(r.mean, 1)), h("td", { style: "font-variant-numeric:tabular-nums" }, f1(r.median, 1)),
            h("td", { style: "font-variant-numeric:tabular-nums" }, na(r.gmean, 1)),
            h("td", { style: "font-variant-numeric:tabular-nums" }, f1(r.cv, 1)), h("td", { style: "font-variant-numeric:tabular-nums" }, na(r.rcv, 1)), h("td", { style: "font-variant-numeric:tabular-nums" }, na(r.rsd, 1)),
            h("td", { style: "font-variant-numeric:tabular-nums" }, gateType(r) === "interval" ? na(r.si, 2) : "\u2013")))))));
        statsHost.appendChild(h("p", { class: "fig-hint" }, "% Parent = events in the gate / events in its parent gate; % Root = events in the gate / all acquired events of the sample (the root of the tree), so the two use different denominators (Maecker and Trotter 2006). The path under a gate name runs from the gate up to the population drawn on all events. A parent with fewer than 100 events is flagged \u201clow n\u201d: a count n has a Poisson CV of about 100 / \u221an %. gMFI: geometric mean of the events above zero (N/A when there are none). rCV% = 1.4826 \u00d7 MAD / median \u00d7 100. Stain Index = (median in \u2212 median out) / (2 \u00d7 rSD out), rSD = 1.4826 \u00d7 MAD, for 1D interval gates only, in the interval\u2019s channel against the rest of its parent."));
        const metric = F.select(state.metric, [{ value: "pctParent", label: "% of parent" }, { value: "pctTotal", label: "% of root (all events)" }], () => { state.metric = metric.value; });
        const sendBtn = btn("Send Gate Stats to Barplot", () => {
          const samples = new Set(state.tubes.filter((q) => q.role === "sample").map((q) => q.name));
          const payload = XK.pipeData.fromGateStats(lastRows.filter((r) => samples.has(r.sample)), state.metric);
          if (!payload) { errorEl.textContent = "Draw at least one gate on an FCS sample first."; return; }
          XK.sendTo("barplot", payload, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" });
        }, "btn-primary btn-arrow", "Open the bar plot with one bar per sample and gate; the unit (%) travels with the numbers");
        const testBtn = btn("Send to Stat Test", () => {
          const samples = new Set(state.tubes.filter((q) => q.role === "sample").map((q) => q.name));
          const payload = XK.pipeData.fromGateGroups(lastRows.filter((r) => samples.has(r.sample)), { channel: mfiC ? mfiC.label : "" });
          if (!payload) { errorEl.textContent = "A test needs at least two groups with replicates: load several FCS samples whose names end in a number (Ctrl_1, Ctrl_2, Treated_1, Treated_2) and draw a gate."; return; }
          XK.sendTo("stat-test", payload, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" });
        }, "btn-arrow", "Open the Stat Test analyzer with % of parent and MFI per gate; FCS samples whose names end in a number are pooled into one group");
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
            note: "Event intensities of " + (mfiC ? mfiC.label : "the MFI channel") + (gate ? " inside the gate \u201c" + gate.name + "\u201d" : " (all events)") + ", one column per FCS sample. Events from one FCS sample are not independent samples." });
          if (!payload || payload.datasets[0].groups.length < 2) { errorEl.textContent = "Load at least two FCS samples (for example a negative control and a positive sample) that carry the MFI channel."; return; }
          XK.sendTo("roc-auc", payload, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" });
        }, "btn-arrow", "Open the ROC analyzer with the events of the MFI channel, one column per FCS sample; choose which FCS sample is the control and which the case group there");
        statsHost.appendChild(h("div", { class: "result-actions" },
          btn("Batch Stats (.csv)", () => XK.data.download("fcs-batch-stats.csv", G.batchCSV(lastRows, mfiC && mfiC.label), "text/csv;charset=utf-8")),
          btn("Grouped export (.csv)", exportGrouped, "", "Pivot % Parent, % Root, Count, gMFI and Stain Index into side-by-side condition columns with a metadata header, ready to paste into a statistics or graphing program"),
          F.field("Barplot value", metric), sendBtn, testBtn, rocBtn));
        statsHost.appendChild(groupPanel(mfiC));
        // Default log target: the selected gate, else the deepest (most recently drawn) child gate; a dropdown in the bar overrides it.
        const depthOf = (g) => { let d = 0, c = g; while (c && c.parent && d < 50) { c = state.gates.find((q) => q.id === c.parent); d++; } return d; };
        if (state.logGateSeen !== state.activeGate) { state.logGateSeen = state.activeGate; state.logGate = null; }
        let deepest = null;
        state.gates.forEach((g) => { if (!deepest || depthOf(g) >= depthOf(deepest)) deepest = g; });
        const last = state.gates.find((g) => g.id === state.logGate) || state.gates.find((g) => g.id === state.activeGate) || deepest;
        if (t && last) {
          const r = rows.find((q) => q.sample === t.name && q.id === last.id);
          if (r) {
            const text = "FCS gating, " + t.name + ": " + last.name + " " + f1(r.pctParent, 2) + "% of parent (" + r.events.toLocaleString("en-US") + " of " + t.ds.count.toLocaleString("en-US") + " events)"
              + (mfiC ? "; median " + mfiC.label + " " + f1(r.median, 1) + ", gMFI " + na(r.gmean, 1) + ", rCV " + na(r.rcv, 1) + "%" : "");
            const bar = XK.formulaBar(text);
            if (bar) {
              const old = bar.querySelector(".formula-log");
              if (old) old.remove();
              bar.classList.add("fcs-logbar");
              const gSel = F.select(last.id, state.gates.map((g) => ({ value: g.id, label: g.name })), () => { state.logGate = gSel.value; renderStats(); });
              gSel.setAttribute("aria-label", "Gate to log");
              const logBtn = h("button", { type: "button", class: "btn btn-primary fcs-log-btn", title: "Add this gate's numbers to today's Bench Log" }, "+ Log to Bench Log");
              logBtn.addEventListener("click", () => {
                let ok = false;
                try { ok = XK.logHook(text, bar); } catch (_) { ok = false; }
                if (ok && XK.toast) XK.toast("\u2713 Saved to Bench Log", { label: "View Log", fn: () => XK.openLog && XK.openLog() });
              });
              if (typeof XK.logHook === "function") bar.insertBefore(h("div", { class: "fcs-log-ctl" }, h("span", null, "Gate"), gSel, logBtn), bar.firstChild.nextSibling);
              statsHost.appendChild(bar);
            }
            // Compact "+ Save Tube" buttons for the active FCS sample and gate (one number each, with its unit).
            const mk = (metric, val, unit) => XK.tubes.saveButton({ name: () => metric + " " + last.name + " " + t.name, value: val, unit, toolId: "fcs-viewer" });
            const bits = [h("span", null, "% Parent ", h("b", null, f1(r.pctParent, 2) + "%"), mk("% Parent", r.pctParent, "%"))];
            if (mfiC && isFinite(r.median)) bits.push(h("span", null, "Median MFI ", h("b", null, f1(r.median, 1)), mk("Median MFI", r.median, "a.u.")));
            if (mfiC && isFinite(r.gmean)) bits.push(h("span", null, "gMFI ", h("b", null, f1(r.gmean, 1)), mk("gMFI", r.gmean, "a.u.")));
            statsHost.appendChild(h("div", { class: "tube-save-row" }, h("span", null, t.name + " \u00b7 " + last.name + ":"), bits));
          }
        }
        renderDerived();
        statsHost.appendChild(derivedHost);
        methodsRow.set(() => methodsText());
        renderFit();
      }
      const methodsRow = XK.methodsCite.row("fcs-viewer");
      /** Methods sentences for the fit that is on screen: the model as the code applies it, and where it stops being valid. */
      function fitMethods() {
        const f = state.fit, t = activeTube();
        if (f.mode === "off" || !t) return [];
        const res = fitResult(t), c = chanOf(f.chan), ch = c ? c.label : f.chan;
        if (f.mode === "cycle") return ["DNA content (" + ch + ", linear) of the selected population was deconvolved by weighted non-negative least squares on a 256-bin histogram into a Gaussian G0/G1 peak, a Gaussian G2/M peak (mean ratio to G1 bounded to 1.8\u20132.2) and an S-phase component modelled as a flat density between the two means broadened by a Gaussian whose width rises linearly from the G1 to the G2/M width (a zero-order polynomial in the sense of Dean and Jett; not the Watson pragmatic model). Sub-G1 was counted directly as events below the G1 mean minus three SD, and phase shares are shares of the modelled G1 + S + G2/M population"
          + (res && res.ok ? " (G1 CV " + res.cv1.toFixed(1) + "%, G2/G1 ratio " + res.ratio.toFixed(3) + ")" : "") + ". The fit is a model estimate and assumes singlets, stoichiometric DNA staining and a single diploid population."];
        return ["Dye dilution (" + ch + ") of the selected population was fitted in log10 space with a mixture of Gaussian peaks of equal width centred at I_af + (P0 \u2212 I_af) / 2^k for generations k = 0\u2026" + f.gens + " (P0 the undivided peak, I_af the autofluorescence), with non-negative event counts N_k from weighted least squares. Division Index = \u03a3 k N_k/2^k / \u03a3 N_k/2^k, Proliferation Index = the same sum over k \u2265 1 only, and % Divided = the share of N_k/2^k in k \u2265 1"
          + (res && res.ok ? " (peak width " + res.sigma.toFixed(3) + " log10 units)" : "") + ". Generations closer together than two peak widths are not resolved, so their split is model-assigned."];
      }
      function methodsText() {
        const ts = state.tubes, t = activeTube();
        return XK.methodsCite.build(() => [
          "Flow cytometry list-mode files (" + (t ? t.ds.version : "FCS") + ", " + ts.length + " FCS sample" + (ts.length === 1 ? "" : "s") + ") were read and analysed in the browser with Xook. "
          + (state.comp ? "Compensation was applied as E_comp = E_raw \u00d7 S\u207b\u00b9 using " + (state.compSource === "custom" ? (state.customNote.indexOf("imported") === 0 ? "an imported matrix" : state.customNote.indexOf("panel matrix") === 0 ? "a spillover matrix assembled in the Panel & Spillover view (" + state.customNote.replace(/^panel matrix \d+: /, "") + "; cells typed or imported from a file are not model estimates, any other cell is)" : "a spillover matrix estimated from single-stain controls (median of positive minus negative events)") : "the $SPILLOVER matrix stored in each file") + ". " : "No compensation was applied. ")
          + "Axes were displayed as " + [...new Set(Object.values(state.kind).concat(["asinh"]))].join("/") + " (asinh cofactor " + state.globalCof + " unless set per channel" + (Object.values(state.kind).indexOf("biex") >= 0 ? "; biexponential axes used a Neg-Width W estimated per channel from the 5th percentile of the negative events, W = (M \u2212 log10(T / |r|)) / 2 with M = 4.5 and T = 262,144, after Parks et al. 2006 and Moore and Parks 2012" : "") + "); the transforms change the display and gate geometry only, and MFI is reported on linear values.",
          "Gates (" + (state.gates.map((g) => g.name + " [" + (g.type === "bool" ? G.boolLabel(g, state.gates) : g.type) + "]").join(", ") || "none") + ") were drawn on a reference FCS sample and applied unchanged to every FCS sample. Counts, % parent, % total, mean, median and geometric mean MFI (events above zero), CV (SD / mean) and robust CV (1.4826 \u00d7 MAD / median) were calculated from all events, and the Stain Index [(median in \u2212 median out) / (2 \u00d7 robust SD out)] for 1D interval gates; at most 25,000 events per plot were drawn, chosen by a fixed stratified subsample; contour and filled-density plots use a Gaussian-smoothed 80 \u00d7 80 density grid computed from every event of the parent population, with contours at 5, 10, 20, 40, 60 and 80% of the peak density. [Name the cytometer, fluorochromes and acquisition settings.]",
        ].concat(smartMethods(), fitMethods(), clusterMethods()));
      }
      /** Methods sentences for gates made with the density-guided tools and for derived columns, only when they are in use. */
      function smartMethods() {
        const out = [], gs = state.gates;
        const mag = gs.filter((g) => g.magnet), lasso = gs.some((g) => g.how === "lasso"), ell = gs.some((g) => g.type === "ellipse"), flex = gs.some((g) => g.type === "quad" && g.quad.rays), val = gs.some((g) => /^(Negative|Positive)( \d+)?$/.test(g.name) && g.type === "interval"), hull = gs.some((g) => / hull( \d+)?$/.test(g.name));
        const bits = [];
        if (mag.length) bits.push("magnetic density gates (the nearest local maximum of a Gaussian kernel density estimate of the parent population, with the closed marching-squares contour at " + mag.map((g) => g.magnet.frac + "%").filter((v, i, a) => a.indexOf(v) === i).join("/") + " of the peak density, simplified by the Ramer\u2013Douglas\u2013Peucker algorithm" + (mag.some((g) => g.adapt) ? "; re-centred on each sample\u2019s own density peak by at most 12% of the axis range" : "") + ")");
        if (lasso) bits.push("freehand lasso polygons simplified by Ramer\u2013Douglas\u2013Peucker");
        if (ell) bits.push("rotated ellipses");
        if (flex) bits.push("quadrants with independently angled boundaries");
        if (val) bits.push("a positive/negative split at the density valley between two modes (or at a control 99th percentile or Otsu split when the histogram has one mode)");
        if (hull) bits.push("convex hulls (monotone chain) of SOM clusters");
        if (gs.some((g) => g.thr)) bits.push("2D threshold lines (set by hand, at the 99th percentile of a control, or at the kernel-density valley between two modes)");
        if (bits.length) out.push("Some gates were made with geometry- and density-guided tools: " + bits.join("; ") + ". These place a boundary from the data on screen and are not an objective definition of a population; they were reviewed by eye.");
        if (state.unmix.enabled && state.unmix.model) out.push("Spectral unmixing replaced compensation: reference spectra were taken from single-stain controls (median of positive minus median of negative events in every fluorescence detector, scaled to 1 in the stained channel)" + (state.unmix.model.af ? " plus the median spectrum of an unstained control as an autofluorescence component" : "") + ", and abundances were solved by " + (state.unmix.model.method === "wls" ? "weighted" : "ordinary") + " least squares" + (state.unmix.model.method === "wls" ? " with fixed per-detector weights" : "") + ", after the generalized unmixing model of Novo et al. (2013).");
        if (state.gates.some((g) => g.type === "time" && /^Time QC/.test(g.name))) out.push("Unsteady acquisition was screened with a rolling-window median and scaled MAD of the event rate and of each fluorescence channel median over time (50 bins, 11-bin window, 5 scaled MADs), and flagged stretches were excluded with a Time QC gate.");
        if (state.derived.length) out.push("Derived columns (" + state.derived.map((d) => d.name + " = " + d.expr + (d.control ? " relative to " + d.control : "")).join("; ") + ") were computed per FCS sample from event counts and gate statistics.");
        if (state.grpOpen) out.push("Groups of FCS samples (names differing only by a trailing replicate number) were compared per gate and metric using each FCS sample as one replicate: Welch\u2019s t test and the Mann\u2013Whitney U test for two groups, one-way ANOVA and the Kruskal\u2013Wallis test for three or more, two-sided, without correction for the number of metrics compared.");
        return out;
      }

      // ---------- model fits: cell cycle and dye-dilution proliferation ----------
      const fitHost = h("div", { class: "card fcs-fit-res" });
      const debounce = (fn, ms) => { let tm = 0; return () => { clearTimeout(tm); tm = setTimeout(fn, ms); }; };
      const FIT_GUESS = { cycle: /(^|[^A-Za-z])(PI|DAPI|7-?AAD|HOECHST|DRAQ5|DYECYCLE|PROPIDIUM|DNA)/i, prolif: /(CFSE|CELLTRACE|CTV|CFDA|FITC|VIOLET|EDU)/i };
      const fitModeSel = sel("off", [{ value: "off", label: "Off (gating view)" }, { value: "cycle", label: "Cell cycle fit (DNA content)" }, { value: "prolif", label: "Proliferation fit (dye dilution)" }], () => setFitMode(fitModeSel.value));
      const fitChan = sel("", [], () => { state.fit.chan = fitChan.value; refreshFit(); });
      const g1In = numIn("", "auto", debounce(() => { state.fit.g1 = g1In.value; refreshFit(); }, 350));
      const gensSel = sel("8", [4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: String(n) })), () => { state.fit.gens = Number(gensSel.value); refreshFit(); });
      const p0Sel = sel("auto", [{ value: "auto", label: "Auto-detect (brightest peak)" }], () => { state.fit.p0Tube = p0Sel.value; refreshFit(); });
      const p0In = numIn("", "none", debounce(() => { state.fit.p0 = p0In.value; refreshFit(); }, 350));
      const afIn = numIn("", "auto", debounce(() => { state.fit.af = afIn.value; refreshFit(); }, 350));
      const cycleOpts = h("div", { class: "fcs-opts1" }, F.field("G1 peak position (channel units, blank = auto)", g1In));
      const prolifOpts = h("div", { class: "fcs-opts1" }, F.field("Generations (maximum)", gensSel), F.field("Undivided peak from", p0Sel), F.field("Undivided peak intensity (overrides FCS sample)", p0In),
        F.field("Autofluorescence (blank = Unstained FCS sample, else 0)", afIn));
      const fitScope = h("details", { class: "fig-hint fcs-scope" });
      const fitScopeSum = h("summary", null, XK.ui.glyph("info", 14), h("span", null, "Model scope and assumptions"));
      const fitScopeText = h("span", { class: "fcs-scope-text" });
      fitScope.append(fitScopeSum, fitScopeText);
      fitScope.open = window.innerWidth >= 640;
      const fitPane = h("div", null, h("h3", null, "Model fits"), Object.assign(F.field("Fit", fitModeSel), { hidden: true }), F.field("Channel", fitChan), cycleOpts, prolifOpts, fitScope);
      cycleOpts.hidden = true; prolifOpts.hidden = true;
      const FIT_SCOPE = {
        off: "Cell cycle and dye-dilution fits work on the population selected in the gating path, so gate singlets first.",
        cycle: "Scope: a Gaussian G0/G1 and G2/M plus a Gaussian-broadened flat S-phase, fitted to a linear DNA histogram. It is a model, not a count: it needs a clean singlet gate and a CV under about 8%, and it does not separate G0 from G1 or resolve aneuploid populations.",
        prolif: "Scope: halving-intensity Gaussian peaks of equal width in log10 space. It needs a bright undivided peak (ideally an undivided control) and resolves only the first generations; later ones merge into the autofluorescence and are model-assigned.",
      };
      function fillFitSelects() {
        const t = activeTube();
        const chs = t ? t.ds.channels.filter((c) => !c.isScatter && !c.isTime) : [];
        setOptions(fitChan, chs.map((c) => ({ value: c.name, label: c.label })), state.fit.chan);
        if (chs.length && !chs.some((c) => c.name === state.fit.chan)) { state.fit.chan = fitChan.value || chs[0].name; fitChan.value = state.fit.chan; }
        setOptions(p0Sel, [{ value: "auto", label: "Auto-detect (brightest peak)" }].concat(state.tubes.map((q) => ({ value: q.id, label: "FCS sample: " + q.name }))), state.fit.p0Tube);
        if (!state.tubes.some((q) => q.id === state.fit.p0Tube)) { state.fit.p0Tube = "auto"; p0Sel.value = "auto"; }
      }
      function guessFitChannel(mode) {
        const t = activeTube(); if (!t) return "";
        const chs = t.ds.channels.filter((c) => !c.isScatter && !c.isTime);
        const hit = chs.find((c) => FIT_GUESS[mode].test(c.name + " " + (c.stain || "")));
        return (hit || chs[0] || {}).name || "";
      }
      function setFitMode(mode, chan) {
        state.fit.mode = mode; fitModeSel.value = mode;
        if (mode !== "off") state.lastModel = mode;
        if (mode !== "off") state.fit.chan = chan || guessFitChannel(mode);
        fillFitSelects();
        cycleOpts.hidden = mode !== "cycle"; prolifOpts.hidden = mode !== "prolif";
        fitScopeText.textContent = FIT_SCOPE[mode];
        fitScope.open = window.innerWidth >= 640;
        root.classList.toggle("fcs-fit-on", mode !== "off");
        toolbar.hidden = mode !== "off"; stepsEl.hidden = mode !== "off";
        if (mode !== "off") { state.tab = "fit"; applyTab(); statusEl.textContent = ""; }
        refreshAll();
      }
      function refreshFit() { draw(); renderFit(); }

      const fitCache = new Map();
      const medianPositive = (q, chName, mask) => {
        const i = chanIndex(q.ds, chName); if (i < 0) return NaN;
        const col = columnsOf(q).columns[i], vals = [];
        for (let k = 0; k < col.length; k++) if ((!mask || mask[k]) && col[k] > 0) vals.push(col[k]);
        if (vals.length < 20) return NaN;
        vals.sort((a, b) => a - b);
        return vals[Math.floor(vals.length / 2)];
      };
      /** The model fit of one tube under the current settings (cached): {ok, kind, hist, ...} or {ok:false, reason}. */
      function fitResult(t) {
        const f = state.fit;
        if (f.mode === "off" || !t) return null;
        const ref = state.tubes.find((q) => q.id === f.p0Tube);
        const key = [t.id, columnsOf(t).key, f.mode, f.chan, f.g1, f.gens, f.p0Tube, ref ? columnsOf(ref).key : "", f.p0, f.af, state.activeGate, JSON.stringify(state.gates), state.tubes.length].join("|");
        const hit = fitCache.get(t.id);
        if (hit && hit.key === key) return hit.res;
        const ci = chanIndex(t.ds, f.chan);
        let res;
        if (ci < 0) res = { ok: false, reason: "This FCS sample has no " + (f.chan || "selected") + " channel." };
        else {
          const col = columnsOf(t).columns[ci], mask = popMask(t, state.activeGate);
          if (f.mode === "cycle") {
            const rg = FIT.linearRange(col, mask), hst = FIT.histLinear(col, mask, rg[0], rg[1], 256);
            const g1 = Number(f.g1);
            res = FIT.fitCellCycle(hst, { g1Guess: g1 > 0 ? g1 : undefined });
            res.kind = "cycle"; res.hist = hst;
            if (res.ok && (t.ds.channels[ci].log && t.ds.channels[ci].log.decades > 0)) res.warnings.unshift("This channel is stored on a log scale in the file; a DNA content fit needs a linear channel.");
          } else {
            const rg = FIT.log10Range(col, mask);
            if (!rg) res = { ok: false, reason: "Too few events above zero in this channel." };
            else {
              const hst = FIT.histLog10(col, mask, rg[0], rg[1], 200);
              const unst = state.tubes.find((q) => q.role === "unstained" && q !== t);
              let af = Number(f.af);
              if (!(af > 0)) { const m = unst ? medianPositive(unst, f.chan, null) : NaN; af = m > 0 ? m : 0; }
              let p0 = Number(f.p0);
              if (!(p0 > 0) && ref) p0 = medianPositive(ref, f.chan, popMask(ref, state.activeGate));
              res = FIT.fitProliferation(hst, { gens: f.gens, af, p0: p0 > 0 ? p0 : undefined });
              res.kind = "prolif"; res.hist = hst;
              if (!res.ok) res.hist = hst;
            }
          }
        }
        fitCache.set(t.id, { key, res });
        return res;
      }
      const GEN_COLOURS = ["#1f3a93", "#2b6cb0", "#1b9aaa", "#2e9e6b", "#8ab33d", "#d9b21f", "#d98a1f", "#d9531f", "#a8324a"];
      const CYCLE_COLOURS = { g1: "#2b6cb0", s: "#2e9e6b", g2: "#d98a1f" };
      function drawFit(t) {
        const f = state.fit, res = fitResult(t), c = chanOf(f.chan);
        const svg = sv("svg", { xmlns: NS, width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "font-family": "Arial, Helvetica, sans-serif", class: "fcs-plot" });
        svg.appendChild(sv("rect", { width: W, height: H, fill: "#ffffff" }));
        const g = sv("g", {});
        svg.appendChild(g);
        svgEl = svg; view = null; overlay = null;
        const popName = state.activeGate ? (state.gates.find((q) => q.id === state.activeGate) || {}).name : "All events";
        if (f.mode === "cycle" && c && isFlatChannel(columnsOf(t).columns[chanIndex(t.ds, c.name)], t.ds.count, cofOf(c))) {
          const msg = "This channel (" + c.label + ") shows almost no signal in this sample, so a DNA-content fit would not mean anything. Pick the DNA stain channel (for example the propidium iodide or DAPI area channel) or check that the sample was stained.";
          g.appendChild(sv("text", { x: W / 2, y: H / 2 - 8, "text-anchor": "middle", "font-size": 14, fill: "#444" }, "No DNA signal in " + c.label));
          g.appendChild(sv("text", { x: W / 2, y: H / 2 + 14, "text-anchor": "middle", "font-size": 12, fill: "#666" }, "Choose the DNA stain channel, or check the staining."));
          legendEl.textContent = msg;
          stage.appendChild(svg);
          return;
        }
        if (!res || !res.hist) {
          g.appendChild(sv("text", { x: W / 2, y: H / 2, "text-anchor": "middle", "font-size": 14, fill: "#444" }, "No fit for this FCS sample"));
          legendEl.textContent = res ? res.reason : "";
          stage.appendChild(svg);
          return;
        }
        const hst = res.hist, bins = hst.bins, w = (hst.hi - hst.lo) / bins, cyc = res.kind === "cycle";
        const ax = { lo: hst.lo, hi: hst.hi, ticks: cyc ? G.axisTicks("linear", 0, hst.lo, hst.hi) : G.axisTicks("log10", 150, hst.lo, hst.hi) };
        let ymax = 1;
        for (let i = 0; i < bins; i++) ymax = Math.max(ymax, hst.counts[i], res.ok ? res.curves.total[i] : 0);
        ymax *= 1.12;
        const ay = { lo: 0, hi: ymax, ticks: G.axisTicks("linear", 0, 0, ymax) };
        const sc = drawAxes(g, ax, ay, (c ? c.label : f.chan) + (cyc ? "" : " (log10 axis)"), "Events per bin", false);
        const X = sc.X, Y = sc.Y;
        let d = "M" + X(hst.lo).toFixed(1) + "," + Y(0).toFixed(1);
        for (let i = 0; i < bins; i++) d += "L" + X(hst.lo + i * w).toFixed(1) + "," + Y(hst.counts[i]).toFixed(1) + "L" + X(hst.lo + (i + 1) * w).toFixed(1) + "," + Y(hst.counts[i]).toFixed(1);
        g.appendChild(sv("path", { d: d + "L" + X(hst.hi).toFixed(1) + "," + Y(0).toFixed(1) + "Z", fill: "#dfe3e8", stroke: "#8a93a0", "stroke-width": 0.8 }));
        g.appendChild(sv("text", { x: M.l + PW, y: M.t - 7, "text-anchor": "end", "font-size": 11, fill: "#444" }, t.name + " \u00b7 " + popName + " \u00b7 " + (cyc ? "cell cycle fit" : "proliferation fit")));
        if (!res.ok) {
          g.appendChild(sv("text", { x: M.l + PW / 2, y: M.t + 30, "text-anchor": "middle", "font-size": 12, fill: "#a33" }, "Fit not available: " + res.reason.slice(0, 90)));
          legendEl.textContent = res.reason;
          stage.appendChild(svg);
          return;
        }
        const curve = (arr) => Array.from(arr).map((v, i) => (i ? "L" : "M") + X(res.curves.x[i]).toFixed(1) + "," + Y(v).toFixed(1)).join("");
        const area = (arr) => curve(arr) + "L" + X(res.curves.x[bins - 1]).toFixed(1) + "," + Y(0).toFixed(1) + "L" + X(res.curves.x[0]).toFixed(1) + "," + Y(0).toFixed(1) + "Z";
        const items = [];
        if (cyc) {
          [["g1", "G0/G1", res.pct.g1], ["s", "S", res.pct.s], ["g2", "G2/M", res.pct.g2]].forEach(([k, label, pct]) => {
            g.appendChild(sv("path", { d: area(res.curves[k]), fill: CYCLE_COLOURS[k], "fill-opacity": 0.3, stroke: CYCLE_COLOURS[k], "stroke-width": 1.2 }));
            items.push({ colour: CYCLE_COLOURS[k], text: label + "  " + pct.toFixed(1) + "%" });
          });
          const cut = res.subG1.cut;
          if (cut > hst.lo && cut < hst.hi) g.appendChild(sv("line", { x1: X(cut), x2: X(cut), y1: M.t, y2: M.t + PH, stroke: "#8e3b9a", "stroke-width": 1.2, "stroke-dasharray": "5 3" }));
          items.push({ colour: "#8e3b9a", text: "Sub-G1  " + res.subG1.pct.toFixed(1) + "% of events" });
        } else {
          res.curves.gens.forEach((arr, k) => {
            const col = GEN_COLOURS[k % GEN_COLOURS.length];
            g.appendChild(sv("path", { d: area(arr), fill: col, "fill-opacity": 0.25, stroke: col, "stroke-width": 1.2 }));
            const gg = res.generations[k];
            items.push({ colour: col, text: "Gen " + k + "  " + gg.pct.toFixed(1) + "%" });
          });
        }
        g.appendChild(sv("path", { d: curve(res.curves.total), fill: "none", stroke: "#111", "stroke-width": 1.8 }));
        items.push({ colour: "#111", text: "Model total" });
        const narrow = (stage.clientWidth || window.innerWidth) < 520;
        if (narrow) {
          // Narrow screen: a compact three-column strip under the plot, so it never covers a peak, in a larger type size.
          const cols = 3, rowH = 22, rows = Math.ceil(items.length / cols), cw = (W - 24) / cols, y0 = H + 4, tall = H + rows * rowH + 14;
          svg.setAttribute("height", tall); svg.setAttribute("viewBox", "0 0 " + W + " " + tall);
          svg.firstChild.setAttribute("height", tall);
          const lg = sv("g", { class: "fcs-legend-strip" });
          items.forEach((it, k) => {
            const lx = 12 + (k % cols) * cw, ly = y0 + Math.floor(k / cols) * rowH;
            lg.appendChild(sv("rect", { x: lx, y: ly + 3, width: 13, height: 12, fill: it.colour }));
            lg.appendChild(sv("text", { x: lx + 19, y: ly + 14, "font-size": 15, fill: "#222", style: "font-variant-numeric: tabular-nums" }, it.text));
          });
          g.appendChild(lg);
        } else {
          // Legend goes over the emptier half of the plot.
          let left = 0, right = 0;
          for (let i = 0; i < bins; i++) { if (i < bins / 2) left += hst.counts[i]; else right += hst.counts[i]; }
          const lw = 150, lh = items.length * 14 + 8, lx = right <= left ? M.l + PW - lw - 6 : M.l + 8, ly = M.t + 6;
          g.appendChild(sv("rect", { x: lx, y: ly, width: lw, height: lh, rx: 4, fill: "#ffffff", "fill-opacity": 0.88, stroke: "#c9ced6" }));
          items.forEach((it, k) => {
            g.appendChild(sv("rect", { x: lx + 7, y: ly + 6 + k * 14, width: 10, height: 9, fill: it.colour }));
            g.appendChild(sv("text", { x: lx + 23, y: ly + 14 + k * 14, "font-size": 11, fill: "#222", style: "font-variant-numeric: tabular-nums" }, it.text));
          });
        }
        legendEl.textContent = "Fit on " + res.n.toLocaleString("en-US") + " events of " + popName + ". Chi-square per degree of freedom " + f1(res.quality.chi2red, 2) + ", residual RMS " + f1(res.quality.rmsPct, 2) + "% of the tallest bin.";
        stage.appendChild(svg);
      }

      const fitSend = { prolif: "gens" };
      /** Reported values of one fit, keyed by their column label (percentages, ratios and indices). */
      function fitValues(res) {
        if (!res || !res.ok) return null;
        if (res.kind === "cycle") return { "Sub-G1": res.subG1.pct, "G0/G1": res.pct.g1, "S": res.pct.s, "G2/M": res.pct.g2, "G2/G1 ratio": res.ratio, "G1 CV%": res.cv1 };
        const o = {};
        res.generations.forEach((g) => { o["Gen " + g.k] = g.pct; });
        o["Division Index"] = res.metrics.di; o["Proliferation Index"] = res.metrics.pi; o["% Divided"] = res.metrics.pctDivided;
        return o;
      }
      function fitTubes() {
        const s = state.tubes.filter((q) => q.role === "sample");
        return s.length ? s : (activeTube() ? [activeTube()] : []);
      }
      function fitCSV(rows, labels) {
        const q = (v) => { const x = String(v == null ? "" : v); return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
        const lines = [["Sample", "Events", "Fit status"].concat(labels, ["Chi-square / dof"]).map(q).join(",")];
        rows.forEach((r) => lines.push([r.t.name, r.res && r.res.n ? r.res.n : "", r.res && r.res.ok ? "ok" : (r.res ? r.res.reason : "")].concat(labels.map((l) => (r.vals && isFinite(r.vals[l]) ? +r.vals[l].toFixed(4) : "")), [r.res && r.res.ok && isFinite(r.res.quality.chi2red) ? +r.res.quality.chi2red.toFixed(3) : ""]).map(q).join(",")));
        const c = chanOf(state.fit.chan);
        lines.push("", q("Channel: " + (c ? c.label : state.fit.chan)), q(state.fit.mode === "cycle"
          ? "Model: Gaussian G0/G1 and G2/M plus Gaussian-broadened flat S phase; phases are shares of G1+S+G2/M; Sub-G1 is the share of all events below G1 mean minus 3 SD"
          : "Model: halving-intensity Gaussian mixture in log10 space, equal widths; Division Index, Proliferation Index and % Divided from N_k / 2^k"));
        return lines.join("\n") + "\n";
      }
      function renderFit() {
        fitHost.textContent = "";
        const f = state.fit, on = f.mode !== "off" && state.tubes.length > 0;
        fitHost.hidden = !on;
        if (!on) return;
        const cyc = f.mode === "cycle";
        const rows = fitTubes().map((q) => { const res = fitResult(q); return { t: q, res, vals: fitValues(res) }; });
        const labels = cyc ? ["Sub-G1", "G0/G1", "S", "G2/M", "G2/G1 ratio", "G1 CV%"] : (function () { const n = rows.find((r) => r.res && r.res.ok); const k = n ? n.res.gens : f.gens; const a = []; for (let i = 0; i <= k; i++) a.push("Gen " + i); return a.concat(["Division Index", "Proliferation Index", "% Divided"]); })();
        const head = ["Sample", "Events"].concat(labels.map((l) => (/^(Gen |Sub-G1|G0|S$|G2\/M)/.test(l) ? l + " %" : l)), ["\u03c7\u00b2/dof"]);
        fitHost.appendChild(h("h3", null, cyc ? "Cell cycle fit" : "Proliferation fit"));
        const c = chanOf(f.chan);
        fitHost.appendChild(h("p", { class: "fig-hint" }, "Channel: " + (c ? c.label : f.chan) + ". " + (cyc
          ? "G0/G1, S and G2/M are shares of the modelled cell cycle population; Sub-G1 is the share of all events below the G1 mean minus 3 SD."
          : "Generation shares are shares of the events in the fit. Division Index, Proliferation Index and % Divided use N_k / 2^k, so they refer to the original cells.")));
        fitHost.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "fcs-table" },
          h("thead", null, h("tr", null, head.map((x) => h("th", null, x)))),
          h("tbody", null, rows.map((r) => (r.vals
            ? h("tr", null, h("td", null, r.t.name), h("td", { style: "font-variant-numeric:tabular-nums" }, r.res.n.toLocaleString("en-US")),
              labels.map((l) => h("td", { style: "font-variant-numeric:tabular-nums" }, na(r.vals[l], /ratio|Index/.test(l) ? 3 : 1))),
              h("td", { style: "font-variant-numeric:tabular-nums" }, na(r.res.quality.chi2red, 2)))
            : h("tr", { class: "is-missing" }, h("td", null, r.t.name), h("td", { colspan: head.length - 1 }, r.res ? r.res.reason : "No fit"))))))));
        const warn = [];
        rows.forEach((r) => { if (r.res && r.res.ok) r.res.warnings.forEach((w) => { const m = r.t.name + ": " + w; if (!warn.includes(m)) warn.push(m); }); });
        if (warn.length) fitHost.appendChild(h("details", { class: "fcs-notes" }, h("summary", null, warn.length + " note" + (warn.length === 1 ? "" : "s") + " on this fit"), h("ul", null, warn.map((w) => h("li", null, w)))));
        const good = rows.filter((r) => r.vals);
        const sendSel = F.select(fitSend.prolif, [{ value: "gens", label: "Generation percentages (%)" }, { value: "di", label: "Division Index" }, { value: "pi", label: "Proliferation Index" }, { value: "div", label: "% Divided" }], () => { fitSend.prolif = sendSel.value; });
        const sendBar = btn("Send Fit to Barplot", () => {
          let spec;
          if (cyc) spec = { labels: ["Sub-G1", "G0/G1", "S", "G2/M"], yLabel: "% of cells", unit: "%", metric: "cell-cycle" };
          else if (fitSend.prolif === "gens") spec = { labels: labels.filter((l) => /^Gen /.test(l)), yLabel: "% of events in generation", unit: "%", metric: "generation" };
          else { const m = { di: "Division Index", pi: "Proliferation Index", div: "% Divided" }[fitSend.prolif]; spec = { labels: [m], yLabel: m, unit: fitSend.prolif === "div" ? "%" : "", metric: "proliferation" }; }
          const payload = XK.pipeData.fromFitStats(good.map((r) => ({ sample: r.t.name, values: r.vals })), spec);
          if (!payload) { errorEl.textContent = "There is no successful fit to send yet."; return; }
          XK.sendTo("barplot", payload, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" });
        }, "btn-primary btn-arrow", "Open the bar plot with the fitted values, one bar per sample; units travel with the numbers");
        const sendTest = btn("Send Fit to Stat Test", () => {
          const defs = cyc
            ? [["Sub-G1", "% of all events", "%"], ["G0/G1", "% of cycling cells", "%"], ["S", "% of cycling cells", "%"], ["G2/M", "% of cycling cells", "%"]]
            : [["Division Index", "Division Index (mean divisions of original cells)", "divisions"], ["Proliferation Index", "Proliferation Index (mean divisions of dividing cells)", "divisions"], ["% Divided", "% of original cells that divided", "%"]];
          const payload = XK.pipeData.fromFitGroups(good.map((r) => ({ sample: r.t.name, values: r.vals })), defs.map((x) => ({ label: x[0], yLabel: x[1], unit: x[2] })));
          if (!payload) { errorEl.textContent = "A test needs at least two groups with replicates: load several FCS samples whose names end in a number (Control_1, Control_2, Treated_1, Treated_2) and fit them."; return; }
          XK.sendTo("stat-test", payload, { id: "fcs-viewer", title: "FCS flow cytometry analyzer" });
        }, "btn-arrow", "Open the Stat Test analyzer with the fitted values; FCS samples whose names end in a number are pooled into one group");
        fitHost.appendChild(h("div", { class: "result-actions" },
          btn("Fit Results (.csv)", () => XK.data.download(cyc ? "fcs-cell-cycle-fit.csv" : "fcs-proliferation-fit.csv", fitCSV(rows, labels), "text/csv;charset=utf-8")),
          cyc ? null : F.field("Barplot value", sendSel), sendBar, sendTest));
        const at = activeTube(), ar = rows.find((r) => r.t === at) || (at ? { t: at, res: fitResult(at), vals: fitValues(fitResult(at)) } : null);
        if (ar && ar.vals) {
          const bar = XK.formulaBar(cyc
            ? "Cell cycle fit, " + at.name + ": Sub-G1 " + f1(ar.vals["Sub-G1"], 1) + "%, G0/G1 " + f1(ar.vals["G0/G1"], 1) + "%, S " + f1(ar.vals["S"], 1) + "%, G2/M " + f1(ar.vals["G2/M"], 1) + "%, G2/G1 " + f1(ar.vals["G2/G1 ratio"], 3) + ", G1 CV " + f1(ar.vals["G1 CV%"], 1) + "%"
            : "Proliferation fit, " + at.name + ": Division Index " + f1(ar.vals["Division Index"], 2) + ", Proliferation Index " + na(ar.vals["Proliferation Index"], 2) + ", " + f1(ar.vals["% Divided"], 1) + "% divided");
          if (bar) fitHost.appendChild(bar);
        }
      }
      /** Source Data for the fit figure: histogram bins and model curves of the active tube. */
      function fitSource() {
        const t = activeTube(), res = t ? fitResult(t) : null;
        if (!res || !res.hist) return { columns: ["Note"], rows: [["No fit for this FCS sample"]], comments: [] };
        const hst = res.hist, w = (hst.hi - hst.lo) / hst.bins, rnd = (v) => (isFinite(v) ? +v.toFixed(4) : "");
        const cols = ["Bin centre (" + (res.kind === "cycle" ? "linear" : "log10") + ")", "Events"];
        const comp = res.ok ? (res.kind === "cycle" ? [["G0/G1", res.curves.g1], ["S", res.curves.s], ["G2/M", res.curves.g2]] : res.curves.gens.map((a, k) => ["Gen " + k, a])) : [];
        comp.forEach((c) => cols.push("Model " + c[0])); if (res.ok) cols.push("Model total");
        const rows = [];
        for (let i = 0; i < hst.bins; i++) rows.push([rnd(hst.lo + (i + 0.5) * w), hst.counts[i]].concat(comp.map((c) => rnd(c[1][i])), res.ok ? [rnd(res.curves.total[i])] : []));
        const notes = ["FCS sample: " + t.name, "Channel: " + state.fit.chan, "Model: " + (res.kind === "cycle" ? "Gaussian G0/G1 and G2/M plus Gaussian-broadened flat S phase" : "halving-intensity Gaussian mixture, equal widths in log10 space")];
        if (res.ok && res.kind === "cycle") notes.push("G1 mean " + rnd(res.mu1) + ", G1 SD " + rnd(res.sigma1) + ", G2/G1 " + rnd(res.ratio), "Sub-G1 % of events " + rnd(res.subG1.pct));
        if (res.ok && res.kind === "prolif") notes.push("Undivided peak " + rnd(res.p0) + ", autofluorescence " + rnd(res.af) + ", width " + rnd(res.sigma) + " log10", "Division Index " + rnd(res.metrics.di) + ", Proliferation Index " + rnd(res.metrics.pi) + ", % Divided " + rnd(res.metrics.pctDivided));
        return { columns: cols, rows, comments: notes };
      }

      // ---------- how it is calculated ----------
      const how = h("details", { class: "card fcs-how" }, h("summary", null, "How it\u2019s calculated"), XK.tourContent.fcsMethodsEl());

      // ---------- workflow hints ----------
      const stepsEl = h("div", { class: "fcs-steps" });
      const STEPS = [
        ["Debris exclusion", "Gate the main population on FSC-A vs SSC-A, or click Auto Gates."],
        ["Doublet discrimination", "Inside the cell gate, plot FSC-A vs FSC-H (or FSC-W) and gate the singlets."],
        ["Marker analysis", "Switch the axes to compensated fluorescence channels with asinh scaling (cofactor 150), then draw polygon, quadrant or FMO-guided gates."],
      ];
      function currentStep() {
        if (!state.gates.length) return 0;
        const chain = []; let g = state.gates.find((q) => q.id === state.activeGate);
        for (let d = 0; g && d < 64; d++) { chain.push(g); g = state.gates.find((q) => q.id === g.parent); }
        return chain.some((q) => /^FSC[-_ ]?[HW]$/i.test(q.y || "")) ? 2 : 1;
      }
      function renderSteps() {
        stepsEl.textContent = "";
        const cur = currentStep();
        stepsEl.appendChild(h("ol", { class: "fcs-step-list" }, STEPS.map((st, i) => h("li", { class: i === cur ? "is-current" : i < cur ? "is-done" : "" }, st[0]))));
        stepsEl.appendChild(h("p", { class: "fig-hint" }, "Step " + (cur + 1) + " of 3: " + STEPS[cur][1]));
      }
      const badgeEl = h("p", { class: "fcs-badge", role: "status" });
      function updateBadge() {
        const st = spillStatus();
        badgeEl.textContent = st ? (st.short || st.text) : "";
        badgeEl.title = st ? st.text : "";
        badgeEl.classList.toggle("is-on", !!(st && st.on));
        badgeEl.hidden = !st;
      }
      /** The figure as downloaded: the live plot without its hit area, handles or draft overlay. */
      function exportSvg() {
        if (!svgEl) return null;
        const copy = svgEl.cloneNode(true);
        copy.querySelectorAll(".fcs-hit, .fcs-handles, .fcs-overlay").forEach((n) => n.remove());
        copy.querySelectorAll(".fcs-raster").forEach((n) => { if (rasterArgs) { const vg = sv("g", {}); paintDensity(vg, rasterArgs); n.replaceWith(vg); } else n.remove(); });
        copy.querySelectorAll("[data-gate]").forEach((n) => { n.removeAttribute("data-gate"); n.setAttribute("style", (n.getAttribute("style") || "").replace(/cursor:\s*pointer;?/, "")); });
        return copy;
      }

      // ---------- compare overlay selector and sample concatenation ----------
      const cmpSel = sel("", [{ value: "", label: "None" }], () => { state.overlay = cmpSel.value; redraw(); });
      const cmpField = F.field("Compare Overlay (second FCS sample)", cmpSel);
      function fillCmp() {
        const others = state.tubes.filter((q, i) => i !== state.active);
        if (state.overlay && !others.some((q) => q.id === state.overlay)) state.overlay = "";
        setOptions(cmpSel, [{ value: "", label: "None" }].concat(others.map((q) => ({ value: q.id, label: q.name }))), state.overlay);
        cmpSel.value = state.overlay || "";
      }
      const concatHost = h("div", { class: "fcs-concat" });
      function renderConcat() {
        concatHost.textContent = "";
        concatHost.hidden = state.tubes.length < 2;
        if (concatHost.hidden) return;
        const picked = () => state.tubes.filter((q) => state.pick[q.id]);
        const go = btn("Concatenate", () => {
          errorEl.textContent = "";
          try {
            const items = picked().map((q) => ({ name: q.name, ds: q.ds }));
            const ds = P.concatenate(items);
            const nt = addTube(ds, "Concat (" + items.length + " samples)", "sample");
            state.pick = {}; state.active = state.tubes.indexOf(nt);
            invalidate(); afterTubes(false);
            statusEl.textContent = "Concatenated " + ds.count.toLocaleString("en-US") + " events from " + items.length + " FCS samples. Sample_ID (1\u2013" + items.length + ") follows the order in the sample strip.";
          } catch (e) { errorEl.textContent = e.message; }
        }, "btn-primary", "Merge the events of the ticked FCS samples into one virtual FCS sample with a Sample_ID channel");
        const upd = () => { go.disabled = picked().length < 2; };
        const list = h("div", { class: "fcs-concat-list" }, state.tubes.map((q) => {
          const cb = h("input", { type: "checkbox" });
          cb.setAttribute("data-no-remember", "1");
          cb.checked = !!state.pick[q.id];
          cb.addEventListener("change", () => { state.pick[q.id] = cb.checked; upd(); });
          return h("label", { class: "fcs-concat-item" }, cb, h("span", null, q.name + " (" + q.ds.count.toLocaleString("en-US") + " ev.)"));
        }));
        concatHost.append(h("h4", { class: "fcs-pop-h" }, "Concatenate selected samples"), h("p", { class: "fig-hint" }, "Tick two or more FCS samples to merge their events into one virtual sample for group plots or pooled clustering. Only channels present in every sample are kept, and a synthetic Sample_ID channel records where each event came from. Concatenate only samples acquired with the same detector gains (voltages) and analysed with identical transformation parameters (the same asinh cofactors or biexponential Neg-Width), or the pooled axes will not mean the same thing for every event."), list, h("p", { class: "tally-actions" }, go));
        upd();
      }

      // ---------- Spillover Spreading Matrix (Compensation tab) ----------
      function ssmPanel() {
        const out = [];
        const singles = state.tubes.filter((q) => q.role === "single" && q.stain >= 0), unst = state.tubes.find((q) => q.role === "unstained");
        out.push(h("p", { class: "fig-hint" }, "SSM(C\u2192P) = \u221a(\u03c3\u00b2pos,P \u2212 \u03c3\u00b2neg,P) / \u221a(MFIpos,C \u2212 MFIneg,C) from single-stain controls (Nguyen et al. 2013). \u03c3 is the robust spread (84th minus 50th percentile) of the compensated linear values; row = stain C, column = detector P."));
        const go = btn("Compute SSM (" + singles.length + " control" + (singles.length === 1 ? "" : "s") + ")", () => {
          errorEl.textContent = "";
          try {
            if (singles.length < 2) throw new Error("Tag at least two FCS samples as Single-Stain controls and choose each stained channel.");
            const stains = singles.map((q) => ({ name: q.name, channel: q.stain, columns: columnsOf(q).columns, count: q.ds.count }));
            const r = G.spilloverSpreadingMatrix(stains, unst ? { columns: columnsOf(unst).columns, count: unst.ds.count } : null, state.tubes[0].ds.channels, { cofactor: state.globalCof });
            r.compensated = state.comp && stains.every((s, i) => columnsOf(singles[i]).applied);
            state.ssm = r; renderComp();
          } catch (e) { errorEl.textContent = e.message; }
        }, "btn-primary", "Spread of every detector in each single-stain control, per unit of the square root of the stain brightness");
        go.disabled = singles.length < 2;
        out.push(h("p", { class: "tally-actions" }, go, btn("Export SSM (.csv)", () => { if (!state.ssm) { errorEl.textContent = "Compute the SSM first."; return; } XK.data.download("fcs-ssm.csv", G.ssmCSV(state.ssm), "text/csv;charset=utf-8"); })));
        const r = state.ssm;
        if (r) {
          let mx = 0;
          r.matrix.forEach((row) => row.forEach((v) => { if (isFinite(v) && v > mx) mx = v; }));
          const cell = (v) => { const f = isFinite(v) && mx > 0 ? v / mx : 0; return h("td", { style: "font-variant-numeric:tabular-nums;text-align:right;background:hsl(8,75%," + Math.round(97 - 52 * f) + "%);color:" + (f > 0.6 ? "#fff" : "#111"), title: isFinite(v) ? "" : "primary channel" }, isFinite(v) ? (+v.toFixed(2)).toString() : "\u2013"); };
          out.push(h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix fcs-ssm" },
            h("thead", null, h("tr", null, h("th", null, "Stain \u2192 detector"), r.names.map((n) => h("th", null, n)))),
            h("tbody", null, r.matrix.map((row, i) => h("tr", null, h("th", null, r.names[i]), row.map(cell)))))));
          out.push(h("p", { class: "fig-hint" }, "Larger values mean more spreading error into that detector (dimmer populations are harder to resolve there). Computed on " + (r.compensated ? "compensated" : "uncompensated") + " values" + (r.compensated ? "." : "; tick Apply Compensation first for a meaningful spread.")));
          if (r.warnings.length) out.push(h("ul", { class: "fig-hint" }, r.warnings.map((w) => h("li", null, w))));
        }
        out.push(h("p", { class: "fig-hint" }, "Scope: needs a bright, well-separated positive in each control, the same detector settings as the sample, and compensation applied; spreads from small controls are noisy."));
        return out;
      }
      /** Matrix / SSM switch of the Compensation panel. It reads and writes state.qcView, the same value the QC sub-tab bar uses, so the two never disagree. */
      function compViewBar() {
        const mk = (k, label) => {
          const on = k === "ssm" ? state.qcView === "ssm" : state.qcView !== "ssm";
          const b = h("button", { type: "button", class: "btn" + (on ? " btn-primary" : ""), "aria-pressed": on ? "true" : "false" }, label);
          b.addEventListener("click", () => { state.qcView = k; renderComp(); renderQC(); });
          return b;
        };
        return h("p", { class: "tally-actions fcs-compview" }, mk("matrix", "Matrix"), mk("ssm", "Spillover Spreading (SSM)"));
      }

      // ---------- Dimensionality & clustering tab: SOM + UMAP ----------
      const CL_PALETTE = (i) => "hsl(" + Math.round((i * 137.508) % 360) + "," + (62 + (i % 3) * 8) + "%," + (44 + (i % 2) * 8) + "%)";
      const clChanBox = h("div", { class: "fcs-cl-chans" });
      const clFlatEl = h("p", { class: "fig-hint" });
      /** True for a channel with no usable signal: over 95% of events at or below zero, or an almost constant asinh-scaled column. */
      function isFlatChannel(col, count, cof) {
        if (!col || !count) return false;
        let nonpos = 0, sum = 0, sum2 = 0;
        const f = G.transformFn("asinh", cof || 150);
        for (let i = 0; i < count; i++) { const v = col[i]; if (!(v > 0)) nonpos++; const z = f(v); sum += z; sum2 += z * z; }
        const mean = sum / count, sd = Math.sqrt(Math.max(0, sum2 / count - mean * mean));
        return nonpos / count > 0.95 || sd < 0.02;
      }
      const clScope = sel("active", [{ value: "active", label: "Active FCS sample only" }, { value: "all", label: "All FCS samples, pooled" }, { value: "virtual", label: "Virtual concatenation (samples ticked below)" }], () => { state.cl.scope = clScope.value; renderVirtual(); });
      const clCap = sel("10000", [5000, 10000, 15000, 20000].map((n) => ({ value: String(n), label: n.toLocaleString("en-US") + " events" })), () => { state.cl.cap = Number(clCap.value); });
      clCap.value = "10000";
      const clK = sel("10", Array.from({ length: 15 }, (_, i) => ({ value: String(i + 6), label: String(i + 6) })), () => { state.cl.k = Number(clK.value); });
      clK.value = "10";
      const clColour = sel("cluster", [{ value: "cluster", label: "Cluster" }], () => { state.cl.colour = clColour.value; draw(); });
      const clMethod = sel("leiden", [{ value: "som", label: "SOM Grid (choose k)" }, { value: "knn", label: "Louvain (kNN communities)" }, { value: "leiden", label: "Leiden (Connected Communities), recommended" }], () => { state.cl.method = clMethod.value; state.cl.resolution = 0.5; clRes.value = String(state.cl.resolution); syncMethod(); });
      const clRes = sel("0.5", [["0.2", "0.2 (fewest clusters)"], ["0.5", "0.5 (default)"], ["1", "1.0"], ["1.5", "1.5"], ["2", "2.0"], ["2.5", "2.5 (most clusters)"]].map(([value, label]) => ({ value, label })), () => { state.cl.resolution = Number(clRes.value); });
      clRes.value = "1";
      const clKField = F.field("Clusters k", clK), clResField = F.field("Resolution (\u03b3)", clRes);
      function syncMethod() { clKField.hidden = state.cl.method !== "som"; clResField.hidden = state.cl.method === "som"; runBtn.textContent = state.cl.method !== "som" ? "Run UMAP + communities" : "Run SOM + UMAP"; }
      const clProg = h("p", { class: "hint", role: "status" });
      const clHost = h("div", { class: "card fcs-cl-res" });
      clHost.hidden = true;
      let clHandle = null;
      function fillCluster() {
        const t = activeTube();
        clChanBox.textContent = "";
        renderVirtual();
        if (!t) return;
        const chs = t.ds.channels.filter((c) => !c.isScatter && !c.isTime && !c.synthetic);
        const flat = [], colsAll = columnsOf(t).columns;
        chs.forEach((c) => {
          if (state.cl.chans[c.name] === undefined) {
            const fl = isFlatChannel(colsAll[chanIndex(t.ds, c.name)], t.ds.count, cofOf(c));
            state.cl.chans[c.name] = !fl;
            if (fl) flat.push(c.label);
          }
          const cb = h("input", { type: "checkbox" });
          cb.setAttribute("data-no-remember", "1");
          cb.checked = !!state.cl.chans[c.name];
          cb.addEventListener("change", () => { state.cl.chans[c.name] = cb.checked; });
          clChanBox.appendChild(h("label", { class: "fcs-concat-item" }, cb, h("span", null, c.label)));
        });
        if (flat.length) state.cl.flatNote = "Unticked automatically (flat signal: over 95% of events at or below zero, or almost no spread): " + flat.join(", ") + ". Tick them to include.";
        clFlatEl.textContent = state.cl.flatNote || "";
      }
      /** Event indices of one sample inside the active gating population. */
      function popEvents(q) { const mk = popMask(q, state.activeGate), idx = []; for (let e = 0; e < q.ds.count; e++) if (!mk || mk[e]) idx.push(e); return idx; }
      /** Row-major asinh matrix (rows x names) for the given event indices of one sample, in the clustering transform. */
      function matrixFor(q, names, rows) {
        const d = names.length, out = new Float32Array(rows.length * d), cols = columnsOf(q).columns;
        names.forEach((nm, j) => { const f = G.transformFn("asinh", cofOf(chanOf(nm))), col = cols[chanIndex(q.ds, nm)]; for (let i = 0; i < rows.length; i++) out[i * d + j] = f(col[rows[i]]); });
        return out;
      }
      function runCluster() {
        errorEl.textContent = "";
        const CL = XK.fcsCluster, c = state.cl, t0 = activeTube();
        if (!t0) { errorEl.textContent = "Open an FCS sample first."; return; }
        if (c.busy) return;
        const names = t0.ds.channels.filter((ch) => !ch.isScatter && !ch.isTime && !ch.synthetic && c.chans[ch.name]).map((ch) => ch.name);
        if (names.length < 2) { errorEl.textContent = "Tick at least two fluorescence channels."; return; }
        const virt = clScope.value === "virtual";
        const pool = virt ? state.tubes.filter((q) => q.vc) : clScope.value === "all" ? state.tubes : [t0];
        if (virt && pool.length < 2) { errorEl.textContent = "Tick at least two FCS samples in the virtual concatenation table."; return; }
        const used = pool.filter((q) => names.every((n) => chanIndex(q.ds, n) >= 0));
        // Upstream steps (population, sampling, asinh matrix, UMAP) are cached under a key made of everything they depend on, so
        // changing only the clustering method, resolution or colouring reuses them.
        const mkey = JSON.stringify([names, names.map((nm) => cofOf(chanOf(nm))), used.map((q) => [q.name, q.ds.count]), virt ? [c.vcap, c.seed] : [clScope.value, c.cap], state.activeGate, state.gates, state.comp, state.compSource, state.custom, state.unmix.enabled, state.unmixKey, state.align.enabled, state.align.key]);
        let prep = c.cache && c.cache.key === mkey ? c.cache : null, reused = !!prep;
        if (!prep) {
          const per = used.map((q) => popEvents(q));
          const total = per.reduce((a, r) => a + r.length, 0);
          if (total < 50) { errorEl.textContent = "Fewer than 50 events in the selected population."; return; }
          const rows = [], sampleOf = [];
          if (virt) {
            // Equal cap per sample from a seeded draw; the event buffers stay where they are.
            XK.fcsVirtual.stratifiedSample(per, c.vcap, c.seed).forEach((pick, si) => { pick.forEach((e) => { rows.push(e); sampleOf.push(si); }); });
          } else {
            per.forEach((idx, si) => {
              const quota = Math.max(1, Math.min(idx.length, Math.round(c.cap * idx.length / total)));
              CL.subsample(idx.length, quota).forEach((k) => { rows.push(idx[k]); sampleOf.push(si); });
            });
          }
          const n = rows.length, d = names.length, m = new Float32Array(n * d);
          used.forEach((q, si) => {
            const part = []; for (let i = 0; i < n; i++) if (sampleOf[i] === si) part.push(rows[i]);
            const sub = matrixFor(q, names, part);
            let at = 0; for (let i = 0; i < n; i++) if (sampleOf[i] === si) { for (let j = 0; j < d; j++) m[i * d + j] = sub[at * d + j]; at++; }
          });
          prep = c.cache = { key: mkey, mat: { m, n, d }, rows, sampleOf, total, comp: state.comp && used.every((q) => columnsOf(q).applied), som: null, umap: null };
        }
        const { mat, rows, sampleOf, total } = prep, n = mat.n, kk = c.k, knn = c.method !== "som";
        c.busy = true; runBtn.disabled = true; stopBtn.hidden = false;
        const info = { names, short: names.map((nm) => { const ch = chanOf(nm); return (ch && (ch.stain || ch.name)) || nm; }), tubes: used.map((q) => q.name), n, total, k: kk, method: c.method, resolution: c.resolution, comp: prep.comp, gateId: state.activeGate, pop: state.activeGate ? (state.gates.find((q) => q.id === state.activeGate) || {}).name : "all events", cof: names.map((nm) => cofOf(chanOf(nm))), virtual: virt ? { cap: c.vcap, seed: c.seed, members: used.map((q) => q.name), tags: used.map((q) => Object.assign({}, q.tags || {}, q.group ? { Group: q.group } : {})) } : null };
        // One queued task in the background worker (or the main-thread runner when no worker can start).
        const task = (name, type, payload, main) => { clHandle = XK.tasks.submit({ name, type, payload, main, onProgress: (p, l) => { clProg.textContent = (l || name) + " (" + Math.round(p * 100) + "%)"; } }); return clHandle.promise; };
        const slice = (job) => (onP, isC) => CL.run(job, (p, l) => { if (isC()) job.cancelled = true; onP(p, l); });
        const getUmap = () => {
          if (prep.umap) return Promise.resolve(prep.umap);
          const opts = { neighbors: 15, minDist: 0.1, seed: 42 };
          return task("UMAP", "umap", { mat, opts }, slice(CL.umapJob(mat, opts))).then((u) => (prep.umap = u));
        };
        (async () => {
          let cluster, kUsed, extra = {}, u;
          if (knn) {
            u = await getUmap();
            const opts = { resolution: c.resolution, seed: 7, method: c.method === "leiden" ? "leiden" : "louvain" };
            const cc = await task("Communities", "communities", { knnIdx: u.knnIdx, n, k: u.neighbors, opts }, () => Promise.resolve(CL.communityCluster(u.knnIdx, n, u.neighbors, opts)));
            cluster = cc.cluster; kUsed = cc.k; extra = { modularity: cc.modularity };
          } else {
            const somOpts = { xdim: 10, ydim: 10, rlen: 10, seed: 1 };
            const som = prep.som || (prep.som = await task("SOM", "som", { mat, opts: somOpts }, slice(CL.somJob(mat, somOpts))));
            const nodeCl = CL.metacluster(som, kk);
            cluster = new Int32Array(n);
            for (let i = 0; i < n; i++) cluster[i] = nodeCl[som.assign[i]];
            kUsed = Math.max.apply(null, Array.from(cluster)) + 1;
            u = await getUmap();
          }
          const summary = CL.summarize(mat, cluster, kUsed, Int32Array.from(sampleOf), used.length);
          const thr = CL.markerThresholds(mat), pheno = CL.phenotypeLabels(summary.medians, thr, info.short);
          c.res = Object.assign({ info, mat, cluster, kUsed, summary, thr, pheno, embedding: u.embedding, sampleOf: Int32Array.from(sampleOf), rows, traj: null }, extra);
          c.sel.clear();
          clProg.textContent = "Done: " + n.toLocaleString("en-US") + " events, " + kUsed + " clusters." + (reused ? " (upstream steps reused)" : "");
          setColourOptions();
          clColour.value = c.colour;
          fillHull();
          fillTraj();
        })()
          .catch((e) => { clProg.textContent = ""; if (!/Cancelled/.test(e.message)) errorEl.textContent = "Clustering failed: " + e.message; })
          .then(() => { c.busy = false; runBtn.disabled = false; stopBtn.hidden = true; clHandle = null; draw(); renderCluster(); });
      }
      function setColourOptions() {
        const r = state.cl.res, c = state.cl;
        const opts = [{ value: "cluster", label: "Cluster" }];
        if (r && r.traj) opts.push({ value: "pseudotime", label: "Pseudotime" });
        if (r) r.info.names.forEach((nm) => opts.push({ value: "m:" + nm, label: "Marker: " + chanOf(nm).label }));
        setOptions(clColour, opts, c.colour);
        if (!opts.some((o) => o.value === c.colour)) c.colour = "cluster";
      }
      const runBtn = btn("Run SOM + UMAP", () => runCluster(), "btn-primary", "Cluster the events (a 10 \u00d7 10 self-organizing map, or communities of the kNN graph), then embed them in 2D with UMAP; runs in short slices so the page stays usable");
      syncMethod();
      const stopBtn = btn("Cancel", () => { if (clHandle) clHandle.cancel(); });
      stopBtn.hidden = true;
      const hullCl = sel("0", [{ value: "0", label: "C1" }], () => {});
      const hullX = sel("", [], () => {}), hullY = sel("", [], () => {});
      const hullBtn = btn("+ Gate cluster as polygon", () => clusterHull(), "", "Make the convex hull (monotone chain) of the chosen cluster\u2019s events on two channels an editable polygon gate");
      hullBtn.disabled = true;
      function fillHull() {
        const r = state.cl.res, keepX = hullX.value, keepY = hullY.value;
        const co = chanOptions().filter((o) => { const c = chanOf(o.value); return c && !c.isTime && !c.synthetic; });
        setOptions(hullX, co, keepX || state.xName); setOptions(hullY, co, keepY || state.yName);
        setOptions(hullCl, r ? Array.from({ length: r.kUsed }, (_, i) => ({ value: String(i), label: clip(r.pheno[i].label, 44) })) : [{ value: "0", label: "C1" }], hullCl.value);
        hullBtn.disabled = !r;
      }
      const hullBox = h("div", { class: "fcs-hull" }, h("p", { class: "fig-hint" }, "Cluster to gate"),
        h("div", { class: "fcs-opts1" }, F.field("Cluster", hullCl), F.field("X channel", hullX), F.field("Y channel", hullY)), h("p", { class: "tally-actions" }, hullBtn),
        h("p", { class: "fig-hint" }, "Scope: the convex hull of the clustered subsample, outliers included, so it over-covers a concave population. Tighten it by dragging its vertices."));
      // ---- trajectory: principal curve pseudotime on the UMAP ----
      const clip = (str, n) => (str.length > n ? str.slice(0, n - 1) + "\u2026" : str);
      const trRoot = sel("0", [{ value: "0", label: "C1" }], () => { state.cl.traj.root = Number(trRoot.value); });
      const trBoxes = h("div", { class: "fcs-cl-chans" });
      const trBtn = btn("Fit Trajectory (Principal Curve)", () => fitTrajectory(), "", "Fit a smooth one-dimensional curve through the UMAP from the chosen root cluster and give every event a pseudotime between 0 and 1");
      const trClear = btn("Clear trajectory", () => { const r = state.cl.res; if (!r) return; r.traj = null; if (state.cl.colour === "pseudotime") state.cl.colour = "cluster"; setColourOptions(); clColour.value = state.cl.colour; draw(); renderCluster(); });
      trBtn.disabled = true;
      function fillTraj() {
        const r = state.cl.res, keepRoot = trRoot.value;
        trBoxes.textContent = "";
        setOptions(trRoot, r ? Array.from({ length: r.kUsed }, (_, i) => ({ value: String(i), label: clip(r.pheno[i].label, 44) })) : [{ value: "0", label: "C1" }], keepRoot);
        if (r) for (let i = 0; i < r.kUsed; i++) {
          const cb = h("input", { type: "checkbox" });
          cb.setAttribute("data-no-remember", "1");
          cb.checked = !state.cl.traj.off[i];
          cb.addEventListener("change", () => { state.cl.traj.off[i] = !cb.checked; });
          trBoxes.appendChild(h("label", { class: "fcs-concat-item", title: r.pheno[i].label }, cb, h("span", null, "C" + (i + 1))));
        }
        trBtn.disabled = !r;
      }
      function fitTrajectory() {
        errorEl.textContent = "";
        const r = state.cl.res, c = state.cl;
        if (!r) return;
        const root = Number(trRoot.value), n = r.info.n, keep = new Uint8Array(n);
        let nKeep = 0;
        for (let i = 0; i < n; i++) if (!c.traj.off[r.cluster[i]]) { keep[i] = 1; nKeep++; }
        if (c.traj.off[root]) { errorEl.textContent = "The root cluster has to be on the path: tick it in the list."; return; }
        if (nKeep < 50) { errorEl.textContent = "Fewer than 50 events lie on the chosen clusters."; return; }
        const rx = [], ry = [];
        for (let i = 0; i < n; i++) if (r.cluster[i] === root) { rx.push(r.embedding[i * 2]); ry.push(r.embedding[i * 2 + 1]); }
        const med = (a) => { const v = a.slice().sort((p, q) => p - q); return v[Math.floor(v.length / 2)]; };
        let fit = XK.fcsCluster.principalCurve(r.embedding, n, keep, { x: med(rx), y: med(ry) });
        if (!fit) { errorEl.textContent = "The curve could not be fitted to these events."; return; }
        const rp = []; for (let i = 0; i < n; i++) if (r.cluster[i] === root && isFinite(fit.pt[i])) rp.push(fit.pt[i]);
        if (rp.length && med(rp) > 0.5) fit = XK.fcsCluster.reverseCurve(fit);
        r.traj = { fit, root, keep, trends: {}, marks: null };
        c.colour = "pseudotime";
        setColourOptions(); clColour.value = c.colour;
        draw(); renderCluster();
      }
      function trendOf(r, j) {
        const t = r.traj;
        if (!t.trends[j]) {
          const vals = new Float64Array(r.info.n);
          for (let i = 0; i < r.info.n; i++) vals[i] = r.mat.m[i * r.mat.d + j];
          const tr = XK.fcsCluster.pseudotimeTrend(t.fit.pt, vals, 50, 0.06);
          const ys = tr.y.filter(isFinite), lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys);
          t.trends[j] = { x: tr.x, y: tr.y, lo, hi, scaled: tr.y.map((v) => (hi > lo ? (v - lo) / (hi - lo) : 0.5)) };
        }
        return t.trends[j];
      }
      const trBox = h("div", { class: "fcs-hull" }, h("p", { class: "fig-hint" }, "Trajectory"),
        h("div", { class: "fcs-opts1" }, F.field("Root (start) cluster", trRoot)), h("p", { class: "fig-hint" }, "Clusters on the path"), trBoxes,
        h("p", { class: "tally-actions" }, trBtn, trClear),
        h("p", { class: "fig-hint" }, "Scope: one unbranched curve through the clusters ticked above, fitted on the 2D UMAP (not on the original markers), so the order follows the embedding and changes with it. Untick clusters that belong to another lineage. Pseudotime is an ordering, not elapsed time."));
      // ---------- virtual concatenation: sample table with condition tags, per-sample cap and seed ----------
      const clCap2 = sel("5000", [1000, 2000, 5000, 10000, 20000].map((n) => ({ value: String(n), label: n.toLocaleString("en-US") + " events per sample" })), () => { state.cl.vcap = Number(clCap2.value); });
      clCap2.value = String(state.cl.vcap);
      const clSeed = h("input", { type: "number", min: "0", step: "1", value: String(state.cl.seed), inputmode: "numeric" });
      clSeed.setAttribute("data-no-remember", "1");
      clSeed.addEventListener("change", () => { const v = Math.round(Number(clSeed.value)); state.cl.seed = isFinite(v) ? Math.abs(v) % 4294967296 : 42; clSeed.value = String(state.cl.seed); });
      const vcHost = h("div", { class: "fcs-vc" });
      const TAG_COLS = ["Group", "Timepoint", "Donor"];
      function renderVirtual() {
        vcHost.textContent = "";
        vcHost.hidden = state.cl.scope !== "virtual" || !state.tubes.length;
        if (vcHost.hidden) return;
        const tagIn = (q, key) => {
          const inp = h("input", { type: "text", maxlength: "60", value: key === "Group" ? (q.group || "") : ((q.tags || {})[key] || ""), "aria-label": key + " of " + q.name, placeholder: key === "Group" ? XK.pipeData.groupNameOf(q.name) : "" });
          inp.setAttribute("data-no-remember", "1");
          inp.addEventListener("change", () => { const v = inp.value.trim(); if (key === "Group") q.group = v; else { q.tags = q.tags || {}; if (v) q.tags[key] = v; else delete q.tags[key]; } });
          return inp;
        };
        const rows = state.tubes.map((q) => {
          const cb = h("input", { type: "checkbox", "aria-label": "Include " + q.name });
          cb.setAttribute("data-no-remember", "1"); cb.checked = !!q.vc;
          cb.addEventListener("change", () => { q.vc = cb.checked; });
          return h("tr", null, h("td", null, cb), h("td", { title: q.name, class: "fcs-vc-name" }, q.name), h("td", { style: "text-align:right" }, q.ds.count.toLocaleString("en-US")), TAG_COLS.map((k) => h("td", null, tagIn(q, k))));
        });
        vcHost.append(h("p", { class: "fig-hint" }, "Tick the samples to pool and tag each with its condition. The pooled view only references each sample's events; nothing is copied. Each ticked sample contributes at most the cap below, drawn without replacement from a seeded generator, so the same seed gives the same cells."),
          h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix" }, h("thead", null, h("tr", null, h("th", null, ""), h("th", null, "Sample"), h("th", null, "Events"), TAG_COLS.map((k) => h("th", null, k)))), h("tbody", null, rows))),
          h("div", { class: "fcs-opts1" }, F.field("Event cap per sample", clCap2), F.field("Random seed", clSeed)),
          h("p", { class: "fig-hint" }, "A sample with fewer events than the cap keeps all of them. After clustering, Project to all events carries cluster IDs and UMAP positions back to every event."));
      }

      // ---------- k-NN projection of the downsampled result onto every event of the pooled samples ----------
      const projBtn = btn("Project to all events", () => projectAll(), "", "Assign every event of the clustered samples to a cluster and a UMAP position from its nearest neighbours in the downsampled subset (compensated asinh space)");
      const projProg = h("p", { class: "fig-hint", "aria-live": "polite" });
      let projBusy = false, projHandle = null;
      async function projectAll() {
        const r = state.cl.res, CL = XK.fcsCluster, V = XK.fcsVirtual;
        if (!r || projBusy) return;
        const members = r.info.tubes.map((nm) => state.tubes.find((q) => q.name === nm));
        if (members.some((q) => !q)) { errorEl.textContent = "Load every clustered sample before projecting."; return; }
        errorEl.textContent = ""; projBusy = true; projBtn.disabled = true;
        const out = [], K = 5;
        try {
          for (let si = 0; si < members.length; si++) {
            const q = members[si], ev = popEvents(q), query = { m: matrixFor(q, r.info.names, ev), n: ev.length, d: r.info.names.length };
            const popts = { k: K };
            projHandle = XK.tasks.submit({ name: "Projecting " + q.name, type: "project", payload: { ref: r.mat, cluster: r.cluster, embedding: r.embedding, query, opts: popts }, onProgress: (p) => { projProg.textContent = "Projecting " + q.name + " (" + Math.round(p * 100) + "%)"; },
              main: (onP, isC) => { const job = V.projectJob(r.mat, r.cluster, r.embedding, query, popts); return CL.run(job, (p, l) => { if (isC()) job.cancelled = true; onP(p, l); }); } });
            const res = await projHandle.promise;
            out.push({ name: q.name, events: Int32Array.from(ev), cluster: res.cluster, embedding: res.embedding, confidence: res.confidence });
          }
          r.proj = { k: K, tubes: out };
          projProg.textContent = "Projected " + out.reduce((a, o) => a + o.events.length, 0).toLocaleString("en-US") + " events.";
        } catch (e) { projProg.textContent = ""; if (!/Cancelled/.test(e.message)) errorEl.textContent = "Projection failed: " + e.message; }
        projBusy = false; projBtn.disabled = false; renderCluster();
      }
      function projectionCard(r) {
        const card = h("div", { class: "card fcs-proj-card" }, h("h3", null, "Cluster membership of all events"));
        if (!r.proj) { card.append(h("p", { class: "fig-hint" }, "The clusters were found on " + r.info.n.toLocaleString("en-US") + " of " + r.info.total.toLocaleString("en-US") + " events. Project to all events places the rest by their nearest neighbours.")); return card; }
        const names = r.proj.tubes.map((o) => o.name), K = r.kUsed;
        const cnt = r.proj.tubes.map((o) => { const a = new Array(K).fill(0); for (let i = 0; i < o.cluster.length; i++) a[o.cluster[i]]++; return a; });
        const head = h("tr", null, h("th", null, "Cluster"), names.map((nm) => h("th", { title: nm }, nm)));
        const body = []; for (let c = 0; c < K; c++) body.push(h("tr", null, h("td", null, "C" + (c + 1)), cnt.map((a, si) => h("td", { style: "text-align:right;font-variant-numeric:tabular-nums" }, a[c].toLocaleString("en-US") + " (" + (100 * a[c] / Math.max(1, r.proj.tubes[si].events.length)).toFixed(1) + "%)"))));
        card.append(h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix" }, h("thead", null, head), h("tbody", null, body))),
          h("p", { class: "fig-hint" }, "Scope: each event takes the majority cluster of its " + r.proj.k + " nearest neighbours among the clustered subset (Euclidean distance in the same compensated asinh space). Events far from every clustered event are still assigned; this is a label transfer, not a re-clustering."),
          h("p", { class: "tally-actions" }, btn("Download CSV", () => {
            const lines = ["sample,event_index,cluster,umap1,umap2,neighbour_agreement"];
            r.proj.tubes.forEach((o) => { for (let i = 0; i < o.events.length; i++) lines.push([JSON.stringify(o.name), o.events[i], "C" + (o.cluster[i] + 1), o.embedding[2 * i].toFixed(4), o.embedding[2 * i + 1].toFixed(4), o.confidence[i].toFixed(2)].join(",")); });
            XK.data.download("fcs-projected-events.csv", lines.join("\n"), "text/csv;charset=utf-8");
          }, "", "Every projected event with its cluster and UMAP coordinates")));
        return card;
      }
      const clPane = h("div", null, h("h3", null, "Dimensionality & Clustering"),
        h("p", { class: "fig-hint" }, "SOM metaclustering or kNN community detection, plus a 2D UMAP of asinh-transformed fluorescence channels, for the population selected in the gating path."),
        F.field("Events from", clScope), vcHost, F.field("Event cap (even subsample)", clCap), F.field("Clustering method", clMethod), clKField, clResField, h("p", { class: "fig-hint" }, "Channels"), clChanBox, clFlatEl,
        h("p", { class: "tally-actions" }, runBtn, stopBtn, projBtn), clProg, projProg, F.field("Colour UMAP by", clColour), hullBox, trBox,
        h("details", { class: "fig-hint fcs-scope", open: window.innerWidth >= 640 ? "open" : null }, h("summary", null, XK.ui.glyph("info", 14), h("span", null, "Scope and limits")),
          h("span", { class: "fcs-scope-text" }, "Scope: a 10 \u00d7 10 SOM with Ward metaclustering, or Leiden or Louvain communities of a shared-neighbour kNN graph (15 neighbours; our own implementations of both algorithms, so no fixed k is needed but the resolution setting still decides how finely it splits), and a UMAP of an even subsample (default 10,000 events), computed in this browser. Phenotype labels call a marker + or \u2212 from the cluster median against an Otsu threshold and leave out markers without two separated populations. UMAP shows neighbourhood structure only: distances between islands and island sizes are not quantitative, and the layout changes with the subsample. Clusters depend on k and the channels chosen, so treat them as a screening step, not a final phenotype call. Use it on compensated data.")));
      function clusterSvg() {
        const c = state.cl, r = c.res;
        const svg = sv("svg", { xmlns: NS, width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "font-family": "Arial, Helvetica, sans-serif", class: "fcs-plot fcs-umap" });
        svg.appendChild(sv("rect", { width: W, height: H, fill: "#ffffff" }));
        const g = sv("g", {});
        svg.appendChild(g);
        if (!r) {
          g.appendChild(sv("text", { x: W / 2, y: H / 2, "text-anchor": "middle", "font-size": 14, fill: "#444" }, "Choose channels and run the clustering"));
          return svg;
        }
        const e = r.embedding, n = r.info.n;
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (let i = 0; i < n; i++) { x0 = Math.min(x0, e[i * 2]); x1 = Math.max(x1, e[i * 2]); y0 = Math.min(y0, e[i * 2 + 1]); y1 = Math.max(y1, e[i * 2 + 1]); }
        const padx = (x1 - x0) * 0.04 || 1, pady = (y1 - y0) * 0.04 || 1;
        x0 -= padx; x1 += padx; y0 -= pady; y1 += pady;
        const X = (v) => M.l + ((v - x0) / (x1 - x0)) * PW, Y = (v) => M.t + PH - ((v - y0) / (y1 - y0)) * PH;
        g.appendChild(sv("rect", { x: M.l, y: M.t, width: PW, height: PH, fill: "#fff", stroke: "#1a1a1a", "stroke-width": 1 }));
        g.appendChild(sv("text", { x: M.l + PW / 2, y: H - 14, "text-anchor": "middle", "font-size": 13, fill: "#111" }, "UMAP 1"));
        g.appendChild(sv("text", { x: 18, y: M.t + PH / 2, "text-anchor": "middle", "font-size": 13, fill: "#111", transform: "rotate(-90 18 " + (M.t + PH / 2) + ")" }, "UMAP 2"));
        const byPt = c.colour === "pseudotime" && !!r.traj, byMarker = !byPt && c.colour.indexOf("m:") === 0, mj = byMarker ? r.info.names.indexOf(c.colour.slice(2)) : -1;
        const graded = byMarker || byPt, classes = graded ? 24 : r.kUsed, paths = Array.from({ length: classes + 1 }, () => []);
        let lo = 0, hi = 1;
        if (byMarker && mj >= 0) {
          const v = []; for (let i = 0; i < n; i++) v.push(r.mat.m[i * r.mat.d + mj]);
          v.sort((a, b) => a - b); lo = v[Math.floor(v.length * 0.01)]; hi = v[Math.min(v.length - 1, Math.floor(v.length * 0.99))]; if (!(hi > lo)) hi = lo + 1;
        }
        for (let i = 0; i < n; i++) {
          let cl;
          if (byPt) cl = isFinite(r.traj.fit.pt[i]) ? Math.max(0, Math.min(classes - 1, Math.floor(r.traj.fit.pt[i] * classes))) : classes;
          else if (byMarker && mj >= 0) cl = Math.max(0, Math.min(classes - 1, Math.floor(((r.mat.m[i * r.mat.d + mj] - lo) / (hi - lo)) * classes)));
          else cl = r.cluster[i];
          paths[cl].push("M" + X(e[i * 2]).toFixed(1) + " " + Y(e[i * 2 + 1]).toFixed(1) + "h0");
        }
        const dots = sv("g", { "stroke-linecap": "round", "stroke-width": state.ptSize, fill: "none", class: "fcs-umap-dots" });
        paths.forEach((p, k) => { if (p.length) dots.appendChild(sv("path", { d: p.join(""), stroke: k === classes && graded ? "#cfcfcf" : graded ? ramp(k / (classes - 1)) : CL_PALETTE(k), "stroke-opacity": !graded && c.sel.size && !c.sel.has(k) ? 0.12 : null })); });
        g.appendChild(dots);
        if (r.traj) {
          const kn = r.traj.fit.knots, K = kn.length / 2, pts = [];
          for (let k = 0; k < K; k++) pts.push(X(kn[k * 2]).toFixed(1) + "," + Y(kn[k * 2 + 1]).toFixed(1));
          g.appendChild(sv("polyline", { points: pts.join(" "), fill: "none", stroke: "#fff", "stroke-width": 6, "stroke-linejoin": "round", "stroke-linecap": "round" }));
          g.appendChild(sv("polyline", { points: pts.join(" "), fill: "none", stroke: "#111", "stroke-width": 2.6, "stroke-linejoin": "round", "stroke-linecap": "round", class: "fcs-traj" }));
          [0.2, 0.4, 0.6, 0.8, 0.98].forEach((fr) => {
            const k = Math.max(1, Math.min(K - 1, Math.round(fr * (K - 1))));
            const ax = X(kn[k * 2]), ay = Y(kn[k * 2 + 1]), bx = X(kn[(k - 1) * 2]), by = Y(kn[(k - 1) * 2 + 1]), a = Math.atan2(ay - by, ax - bx), sz = 9;
            const pp = [[0, 0], [-sz, sz * 0.5], [-sz, -sz * 0.5]].map(([u, v]) => (ax + u * Math.cos(a) - v * Math.sin(a)).toFixed(1) + "," + (ay + u * Math.sin(a) + v * Math.cos(a)).toFixed(1));
            g.appendChild(sv("polygon", { points: pp.join(" "), fill: "#111", stroke: "#fff", "stroke-width": 1 }));
          });
          g.appendChild(sv("circle", { cx: X(kn[0]), cy: Y(kn[1]), r: 5, fill: "#fff", stroke: "#111", "stroke-width": 2 }));
          g.appendChild(sv("text", { x: X(kn[0]) + 8, y: Y(kn[1]) - 8, "font-size": 11, fill: "#111", stroke: "#fff", "stroke-width": 3, "paint-order": "stroke" }, "start"));
        }
        if (byPt) {
          const bx = M.l + PW - 120, by = M.t + 12;
          for (let k = 0; k < 24; k++) g.appendChild(sv("rect", { x: bx + k * 4, y: by, width: 4, height: 9, fill: ramp(k / 23) }));
          g.appendChild(sv("text", { x: bx, y: by + 22, "font-size": 10, fill: "#333" }, "start"));
          g.appendChild(sv("text", { x: bx + 96, y: by + 22, "text-anchor": "end", "font-size": 10, fill: "#333" }, "end"));
          g.appendChild(sv("text", { x: bx + 96, y: by - 3, "text-anchor": "end", "font-size": 10, fill: "#333" }, "Pseudotime"));
        } else if (byMarker) {
          const bx = M.l + PW - 120, by = M.t + 12;
          for (let k = 0; k < 24; k++) g.appendChild(sv("rect", { x: bx + k * 4, y: by, width: 4, height: 9, fill: ramp(k / 23) }));
          g.appendChild(sv("text", { x: bx, y: by + 22, "font-size": 10, fill: "#333" }, "low"));
          g.appendChild(sv("text", { x: bx + 96, y: by + 22, "text-anchor": "end", "font-size": 10, fill: "#333" }, "high"));
          g.appendChild(sv("text", { x: bx + 96, y: by - 3, "text-anchor": "end", "font-size": 10, fill: "#333" }, chanOf(c.colour.slice(2)).label));
        } else {
          // Legend with the automatic phenotype of each cluster, in a multi-column footer below the plot so it never sits on the dots or the C-numbers.
          const shown = Math.min(r.kUsed, 40), lab = (k) => clip(r.pheno[k].label, 38), maxLen = Math.max.apply(null, Array.from({ length: shown }, (_, k) => lab(k).length));
          const colW = Math.min(300, 40 + 5.8 * maxLen), cols = Math.max(1, Math.floor((W - 20) / colW)), rowsN = Math.ceil(shown / cols), rowH = 16;
          const footH = rowsN * rowH + 12 + (r.kUsed > shown ? 16 : 0), tall = H + footH;
          svg.setAttribute("height", tall); svg.setAttribute("viewBox", "0 0 " + W + " " + tall); svg.firstChild.setAttribute("height", tall);
          const lg = sv("g", { class: "fcs-cl-legend" });
          for (let k = 0; k < shown; k++) {
            const lx = 14 + (k % cols) * colW, ly = H + 6 + (Math.floor(k / cols) + 1) * rowH - 4;
            lg.appendChild(sv("rect", { x: lx, y: ly - 9, width: 9, height: 9, fill: CL_PALETTE(k) }));
            lg.appendChild(sv("text", { x: lx + 13, y: ly, "font-size": 10.5, fill: "#222" }, XK.fcsExplorer.clusterName(r, k) + "  " + lab(k)));
          }
          if (r.kUsed > shown) lg.appendChild(sv("text", { x: 14, y: H + 6 + rowsN * rowH + 12, "font-size": 10, fill: "#555" }, "+" + (r.kUsed - shown) + " more clusters (see the table)"));
          g.appendChild(lg);
          // Cluster number at the median position of its events.
          for (let k = 0; k < r.kUsed; k++) {
            const xs = [], ys = [];
            for (let i = 0; i < n; i++) if (r.cluster[i] === k) { xs.push(e[i * 2]); ys.push(e[i * 2 + 1]); }
            if (xs.length < 5) continue;
            xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
            g.appendChild(sv("text", { x: X(xs[xs.length >> 1]), y: Y(ys[ys.length >> 1]) + 4, "text-anchor": "middle", "font-size": 11, "font-weight": 700, fill: "#111", stroke: "#fff", "stroke-width": 3, "paint-order": "stroke" }, "C" + (k + 1)));
          }
        }
        g.appendChild(sv("text", { x: M.l + PW, y: M.t - 7, "text-anchor": "end", "font-size": 11, fill: "#444" }, "UMAP \u00b7 " + n.toLocaleString("en-US") + " events \u00b7 " + r.info.pop));
        return svg;
      }
      function drawCluster() {
        const svg = clusterSvg();
        svgEl = svg; view = null; overlay = null;
        stage.appendChild(svg);
        const r = state.cl.res;
        legendEl.textContent = r ? "UMAP of " + r.info.n.toLocaleString("en-US") + " of " + r.info.total.toLocaleString("en-US") + " events (an even subsample); " + (r.info.method !== "som" ? "communities" : "SOM clusters") + " are numbered by size. Samples: " + r.info.tubes.join(", ") + "." : "";
      }
      /** Median pseudotime per cluster (NaN for clusters left off the path). */
      function clusterPseudotime(r) {
        const by = Array.from({ length: r.kUsed }, () => []);
        for (let i = 0; i < r.info.n; i++) if (isFinite(r.traj.fit.pt[i])) by[r.cluster[i]].push(r.traj.fit.pt[i]);
        return by.map((v) => { if (!v.length) return NaN; v.sort((a, b) => a - b); return v[v.length >> 1]; });
      }
      function clusterCSVs() {
        const r = state.cl.res, q = (v) => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
        const f = (v) => (isFinite(v) ? +v.toFixed(4) : "");
        const tpt = r.traj ? clusterPseudotime(r) : null;
        const med = [["Cluster", "Phenotype", "Events", "% of events"].concat(tpt ? ["Median pseudotime"] : []).concat(r.info.names).map(q).join(",")].concat(r.summary.medians.map((row, i) => ["C" + (i + 1), r.pheno[i].signature, r.summary.counts[i], f(r.summary.counts[i] / r.info.n * 100)].concat(tpt ? [f(tpt[i])] : []).concat(row.map(f)).map(q).join(","))).join("\n") + "\n";
        const fq = r.summary.freq ? [["Sample"].concat(r.summary.medians.map((_, i) => "C" + (i + 1) + " %")).map(q).join(",")].concat(r.summary.freq.map((row, s) => [r.info.tubes[s]].concat(row.map((v) => f(v))).map(q).join(","))).join("\n") + "\n" : "";
        const emb = [["Sample", "UMAP1", "UMAP2", "Cluster"].concat(r.traj ? ["Pseudotime"] : []).concat(r.info.names).map(q).join(",")].concat(Array.from({ length: r.info.n }, (_, i) => [r.info.tubes[r.sampleOf[i]], f(r.embedding[i * 2]), f(r.embedding[i * 2 + 1]), "C" + (r.cluster[i] + 1)].concat(r.traj ? [f(r.traj.fit.pt[i])] : []).concat(r.info.names.map((_, j) => f(r.mat.m[i * r.mat.d + j]))).map(q).join(","))).join("\n") + "\n";
        let trend = "";
        if (r.traj) {
          const rows = [["Pseudotime"].concat(r.info.short.map((nm) => nm + " (asinh, smoothed)")).map(q).join(",")];
          const tr = r.info.names.map((_, j) => trendOf(r, j));
          for (let i = 0; i < 50; i++) rows.push([f(tr[0].x[i])].concat(tr.map((x) => f(x.y[i]))).map(q).join(","));
          trend = rows.join("\n") + "\n";
        }
        return { med, fq, emb, trend };
      }
      // ---------- 6.0: cluster x marker Z-score heatmap and differential abundance ----------
      /** Z-score heatmap of the cluster medians (asinh values) as one SVG: rows = clusters, columns = markers; exact values in the hover title. */
      function clusterHeatSvg(r, mode, palette) {
        const CL = XK.fcsCluster, zs = CL.zscoreMatrix(r.summary.medians, mode), k = r.kUsed, d = r.mat.d, LIM = 2;
        const cw = 44, chh = 24, left = 150, top = 96, W = left + d * cw + 70, H = top + k * chh + 20;
        const svg = sv("svg", { xmlns: NS, width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Cluster by marker median expression heatmap", "font-family": "Arial, Helvetica, sans-serif", class: "fcs-plot fcs-clheat" });
        svg.appendChild(sv("rect", { width: W, height: H, fill: "#fff" }));
        const colour = (z) => (palette === "viridis" ? CL.viridisColour((Math.max(-LIM, Math.min(LIM, z)) + LIM) / (2 * LIM)) : CL.divergingColour(z, LIM));
        r.info.short.forEach((nm, j) => svg.appendChild(sv("text", { x: left + j * cw + cw / 2, y: top - 8, "font-size": 11, fill: "#222", "text-anchor": "start", transform: "rotate(-45 " + (left + j * cw + cw / 2) + " " + (top - 8) + ")" }, nm)));
        for (let i = 0; i < k; i++) {
          svg.appendChild(sv("text", { x: left - 8, y: top + i * chh + chh / 2 + 4, "font-size": 11, fill: "#222", "text-anchor": "end" }, "C" + (i + 1) + (r.pheno[i].signature ? "  " + r.pheno[i].signature.slice(0, 18) : "")));
          for (let j = 0; j < d; j++) {
            const z = zs.z[i][j], v = r.summary.medians[i][j];
            const cell = sv("rect", { x: left + j * cw, y: top + i * chh, width: cw - 1, height: chh - 1, fill: colour(z), stroke: "#fff", "stroke-width": 0.5 });
            cell.appendChild(sv("title", {}, "C" + (i + 1) + " / " + r.info.short[j] + ": median asinh " + (isFinite(v) ? v.toFixed(3) : "n/a") + ", z = " + z.toFixed(2)));
            svg.appendChild(cell);
            svg.appendChild(sv("text", { x: left + j * cw + cw / 2 - 0.5, y: top + i * chh + chh / 2 + 3.5, "font-size": 9.5, fill: Math.abs(z) > 1.2 ? "#fff" : "#222", "text-anchor": "middle" }, z.toFixed(1)));
          }
        }
        const lx = left + d * cw + 18;
        for (let q = 0; q < 40; q++) svg.appendChild(sv("rect", { x: lx, y: top + q * 3, width: 12, height: 3, fill: colour(LIM - (q / 39) * 2 * LIM) }));
        [[LIM, "+" + LIM], [0, "0"], [-LIM, "\u2212" + LIM]].forEach(([v, lab]) => svg.appendChild(sv("text", { x: lx + 17, y: top + (LIM - v) / (2 * LIM) * 117 + 4, "font-size": 10, fill: "#222" }, lab)));
        svg.appendChild(sv("text", { x: lx, y: top - 8, "font-size": 10, fill: "#222" }, mode === "row" ? "row z" : mode === "none" ? "asinh" : "z"));
        return svg;
      }
      function clusterHeatCard(r) {
        const c = state.cl, card = h("div", { class: "card fcs-clheat-card" }, h("h3", null, "Cluster \u00d7 marker Z-score heatmap"));
        const modeSel = sel(c.heatMode || "col", [{ value: "col", label: "Z-score per marker (columns)" }, { value: "row", label: "Z-score per cluster (rows)" }], () => { c.heatMode = modeSel.value; paint(); });
        const palSel = sel(c.heatPal || "diverging", [{ value: "diverging", label: "Diverging (blue\u2013red)" }, { value: "viridis", label: "Viridis" }], () => { c.heatPal = palSel.value; paint(); });
        const stage = h("div", { class: "fig-stage fcs-clheat-stage" });
        let cur = null;
        const bar = F.exportBar(() => cur, "fcs-cluster-marker-heatmap", []);
        function paint() { stage.textContent = ""; cur = clusterHeatSvg(r, c.heatMode || "col", c.heatPal || "diverging"); stage.appendChild(cur); }
        paint();
        card.append(h("p", { class: "fig-hint" }, "Median asinh value of every marker per " + (r.info.method !== "som" ? "community" : "SOM metacluster") + ", standardised to a Z score (values beyond \u00b12 share the end colour). Hover a cell for the exact median. Z scores compare clusters with each other; they are not absolute expression."),
          h("div", { class: "fcs-opts2" }, F.field("Scaling", modeSel), F.field("Colours", palSel)), stage, bar);
        return card;
      }
      /** Differential abundance: per-cluster percentage of each sample, grouped, with log2 fold change and the group tests. */
      function abundanceCard(r) {
        const c = state.cl, CL = XK.fcsCluster, PD = XK.pipeData, card = h("div", { class: "card fcs-da-card" }, h("h3", null, "Differential cluster abundance"));
        const tubes = r.info.tubes.map((nm) => state.tubes.find((q) => q.name === nm));
        if (!r.summary.freq || r.info.tubes.length < 2) { card.appendChild(h("p", { class: "fig-hint" }, "Load two or more FCS samples and run the clustering on All samples to compare cluster percentages between groups.")); return card; }
        const gOf = (nm, i) => (tubes[i] && tubes[i].group) || PD.groupNameOf(nm);
        const body = h("div", { class: "fcs-da-body" });
        const inputs = h("div", { class: "fcs-da-groups" }, r.info.tubes.map((nm, i) => {
          const inp = F.textInput((tubes[i] && tubes[i].group) || "", gOf(nm, i), () => { if (tubes[i]) tubes[i].group = inp.value.trim(); build(); if (state.cl.cmpRefresh) state.cl.cmpRefresh(); });
          inp.setAttribute("aria-label", "Group of " + nm);
          return h("label", { class: "fcs-da-g" }, h("span", null, nm), inp);
        }));
        function build() {
          body.textContent = "";
          const groupOf = r.info.tubes.map((nm, i) => gOf(nm, i)), groups = Array.from(new Set(groupOf));
          if (groups.length < 2) { body.appendChild(h("p", { class: "fig-hint" }, "Name at least two groups above (for example Control and Treated); samples that differ only by a trailing number share a group by default.")); return; }
          if (!groups.includes(c.daRef)) c.daRef = groups.includes("Control") ? "Control" : groups[0];
          const refSel = sel(c.daRef, groups.map((g) => ({ value: g, label: g })), () => { c.daRef = refSel.value; build(); });
          const res = CL.differentialAbundance(r.summary.freq, groupOf, XK.biostats, c.daRef);
          r.da = res;
          const f = (v, dd) => (isFinite(v) ? +v.toFixed(dd == null ? 2 : dd) : "\u2013");
          const pC = (t) => (t && isFinite(t.p) ? XK.biostats.fmtP(t.p) + " " + XK.biostats.fmtP(t.p, "stars") : "\u2013");
          const others = groups.filter((g) => g !== res.ref);
          body.appendChild(h("div", { class: "fcs-opts2" }, F.field("Reference group", refSel)));
          body.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix fcs-da-table" },
            h("thead", null, h("tr", null, h("th", null, "Cluster"), h("th", null, "Phenotype"), groups.map((g) => h("th", null, g + " % (mean \u00b1 SD, n)")), others.map((g) => h("th", null, "log\u2082 FC " + g + " / " + res.ref)), h("th", null, groups.length === 2 ? "Welch t test" : "ANOVA"), h("th", null, groups.length === 2 ? "Mann\u2013Whitney U" : "Kruskal\u2013Wallis"))),
            h("tbody", null, res.rows.map((row) => h("tr", null,
              h("th", null, h("span", { class: "fcs-cl-dot", style: "background:" + CL_PALETTE(row.cluster) }), XK.fcsExplorer.clusterName(r, row.cluster)),
              h("td", { style: "white-space:nowrap" }, r.pheno[row.cluster].signature || "\u2013"),
              row.per.map((x) => h("td", { style: "font-variant-numeric:tabular-nums" }, f(x.mean) + (x.n > 1 ? " \u00b1 " + f(x.sd) : "") + " (" + x.n + ")")),
              row.log2fc.map((x) => h("td", { style: "text-align:right;font-variant-numeric:tabular-nums;font-weight:" + (Math.abs(x.log2fc) >= 1 ? 600 : 400) }, f(x.log2fc))),
              h("td", { title: row.param ? row.param.test : "" }, pC(row.param)), h("td", { title: row.rank ? row.rank.test : "" }, pC(row.rank))))))));
          body.appendChild(h("p", { class: "fig-hint" }, "Scope: each FCS sample is one replicate (events are never the unit) and a test needs at least two samples in every group. A pseudo-count of 0.01 percentage points keeps empty clusters finite in the fold change. Clusters were found on the pooled events, and no correction is made for the number of clusters tested, so treat small P values as exploratory. With 3 vs 3 samples a rank test cannot go below about 0.1 (two-sided)."));
          body.appendChild(h("div", { class: "result-actions" }, btn("Differential abundance (.csv)", () => XK.data.download("fcs-differential-abundance.csv", CL.differentialCSV(res, res.rows.map((x) => "C" + (x.cluster + 1))), "text/csv;charset=utf-8"))));
        }
        card.append(h("p", { class: "fig-hint" }, "Percent of each sample in every cluster, compared between groups. Name the group of each sample:"), inputs, body);
        build();
        return card;
      }
      // ---------- Cluster Explorer wiring (js/lib/fcs-explorer.js) ----------
      const explorerCtx = {
        res: () => state.cl.res, sel: state.cl.sel, state: state.cl, palette: CL_PALETTE, tubes: () => (state.cl.res ? state.cl.res.info.tubes.map((nm) => state.tubes.find((q) => q.name === nm)) : []),
        groupName: (nm) => XK.pipeData.groupNameOf(nm), help: { h, sel, field: F.field, exportBar: F.exportBar, button: btn },
        onSelect: () => { draw(); renderCluster(); },
        onChange: () => { const r = state.cl.res; if (state.cl.colour === "pseudotime" && !r.traj) state.cl.colour = "cluster"; setColourOptions(); clColour.value = state.cl.colour; fillHull(); fillTraj(); draw(); renderCluster(); },
        onError: (m) => { errorEl.textContent = m; },
        runKnn: (mat, k) => XK.tasks.submit({ name: "Neighbours", type: "knn", payload: { mat, k },
          main: (onP, isC) => { const job = XK.fcsVirtual.knnJob(mat, k); return XK.fcsCluster.run(job, (p, l) => { if (isC()) job.cancelled = true; onP(p, l); }); } }).promise,
      };
      function renderCluster() {
        clHost.textContent = "";
        const r = state.cl.res, on = state.tab === "cluster" && !!r;
        clHost.hidden = !on;
        if (!on) return;
        const CL = XK.fcsCluster, sc = CL.scaleColumns(r.summary.medians), tpt = r.traj ? clusterPseudotime(r) : null;
        XK.fcsExplorer.mount(clHost, explorerCtx).refresh();
        XK.fcsCompare.mount(clHost, explorerCtx).refresh();
        clHost.appendChild(clusterHeatCard(r));
        clHost.appendChild(abundanceCard(r));
        clHost.appendChild(projectionCard(r));
        clHost.appendChild(h("h3", null, "Cluster \u00d7 marker median expression"));
        clHost.appendChild(h("p", { class: "fig-hint" }, "Median asinh-transformed value per " + (r.info.method !== "som" ? "community" : "SOM metacluster") + ", shaded per marker from lowest (light) to highest (dark) cluster. Channels: " + r.info.names.join(", ") + "."));
        const cell = (v, raw) => h("td", { style: "font-variant-numeric:tabular-nums;text-align:right;background:hsl(215,70%," + Math.round(96 - 56 * v) + "%);color:" + (v > 0.55 ? "#fff" : "#111") }, isFinite(raw) ? (+raw.toFixed(2)).toString() : "\u2013");
        clHost.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix fcs-heat" },
          h("thead", null, h("tr", null, h("th", null, "Cluster"), h("th", null, "Phenotype"), h("th", null, "Events"), h("th", null, "%"), r.traj ? h("th", null, "Pseudotime") : null, r.info.names.map((nm) => h("th", null, chanOf(nm) ? chanOf(nm).label : nm)))),
          h("tbody", null, r.summary.medians.map((row, i) => h("tr", null,
            h("th", null, h("span", { class: "fcs-cl-dot", style: "background:" + CL_PALETTE(i) }), "C" + (i + 1)),
            h("td", { style: "white-space:nowrap" }, r.pheno[i].signature || "\u2013"),
            h("td", { style: "text-align:right;font-variant-numeric:tabular-nums" }, r.summary.counts[i].toLocaleString("en-US")),
            h("td", { style: "text-align:right;font-variant-numeric:tabular-nums" }, (r.summary.counts[i] / r.info.n * 100).toFixed(1)),
            r.traj ? h("td", { style: "text-align:right;font-variant-numeric:tabular-nums" }, isFinite(tpt[i]) ? tpt[i].toFixed(2) : "\u2013") : null,
            row.map((v, j) => cell(sc[i][j], v))))))));
        const unres = r.info.short.filter((_, j) => !r.thr[j].resolved);
        clHost.appendChild(h("p", { class: "fig-hint" }, "Phenotype: a marker is + when the cluster median is above that marker\u2019s Otsu threshold on the pooled events, \u2212 when below" + (unres.length ? "; left out because they do not split into two populations: " + unres.join(", ") : "") + ". An automatic label, not a validated immunophenotype; check borderline markers on a gated plot."));
        if (r.summary.freq && r.info.tubes.length > 0) {
          clHost.appendChild(h("h3", null, "Cluster frequency per sample (%)"));
          clHost.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix" },
            h("thead", null, h("tr", null, h("th", null, "Sample"), r.summary.medians.map((_, i) => h("th", null, "C" + (i + 1))))),
            h("tbody", null, r.summary.freq.map((row, s) => h("tr", null, h("th", null, r.info.tubes[s]), row.map((v) => h("td", { style: "text-align:right;font-variant-numeric:tabular-nums" }, v.toFixed(1)))))))));
        }
        if (r.traj) renderTrend(r);
        const dl = (name, key) => XK.data.download(name, clusterCSVs()[key], "text/csv;charset=utf-8");
        clHost.appendChild(h("div", { class: "result-actions" }, btn("Cluster medians (.csv)", () => dl("fcs-cluster-medians.csv", "med")), r.summary.freq ? btn("Cluster frequencies (.csv)", () => dl("fcs-cluster-frequencies.csv", "fq")) : null, btn("UMAP coordinates (.csv)", () => dl("fcs-umap-coordinates.csv", "emb")), r.traj ? btn("Marker trends (.csv)", () => dl("fcs-pseudotime-trends.csv", "trend")) : null));
      }
      function trendSvg(r, idxs) {
        const TW = 640, TH = 280, m = { l: 52, r: 150, t: 16, b: 44 }, w = TW - m.l - m.r, hh = TH - m.t - m.b;
        const svg = sv("svg", { xmlns: NS, width: TW, height: TH, viewBox: "0 0 " + TW + " " + TH, role: "img", "aria-label": "Marker expression against pseudotime", "font-family": "Arial, Helvetica, sans-serif", class: "fcs-plot fcs-trend" });
        svg.appendChild(sv("rect", { width: TW, height: TH, fill: "#fff" }));
        svg.appendChild(sv("rect", { x: m.l, y: m.t, width: w, height: hh, fill: "#fff", stroke: "#1a1a1a" }));
        [0, 0.5, 1].forEach((v) => svg.appendChild(sv("text", { x: m.l + v * w, y: m.t + hh + 15, "text-anchor": "middle", "font-size": 11, fill: "#222" }, String(v))));
        [0, 0.5, 1].forEach((v) => svg.appendChild(sv("text", { x: m.l - 6, y: m.t + hh - v * hh + 4, "text-anchor": "end", "font-size": 11, fill: "#222" }, String(v))));
        svg.appendChild(sv("text", { x: m.l + w / 2, y: TH - 8, "text-anchor": "middle", "font-size": 12, fill: "#111" }, "Pseudotime (0 = root end)"));
        svg.appendChild(sv("text", { x: 14, y: m.t + hh / 2, "text-anchor": "middle", "font-size": 12, fill: "#111", transform: "rotate(-90 14 " + (m.t + hh / 2) + ")" }, "Expression (scaled 0\u20131 per marker)"));
        idxs.forEach((j, q) => {
          const tr = trendOf(r, j), col = CL_PALETTE(j * 3 + 1), pts = tr.x.map((x, i) => (isFinite(tr.scaled[i]) ? (m.l + x * w).toFixed(1) + "," + (m.t + hh - tr.scaled[i] * hh).toFixed(1) : null)).filter(Boolean);
          svg.appendChild(sv("polyline", { points: pts.join(" "), fill: "none", stroke: col, "stroke-width": 2.2, "stroke-linejoin": "round" }));
          svg.appendChild(sv("rect", { x: m.l + w + 14, y: m.t + 6 + q * 16, width: 10, height: 10, fill: col }));
          svg.appendChild(sv("text", { x: m.l + w + 29, y: m.t + 15 + q * 16, "font-size": 11, fill: "#222" }, r.info.short[j]));
        });
        return svg;
      }
      function renderTrend(r) {
        const t = r.traj, d = r.mat.d;
        if (!t.marks) {
          const order = Array.from({ length: d }, (_, j) => j).map((j) => { const tr = trendOf(r, j); return [j, tr.hi - tr.lo]; }).sort((a, b) => b[1] - a[1]);
          t.marks = {};
          order.slice(0, 4).forEach(([j]) => { t.marks[j] = true; });
        }
        const holder = h("div", { class: "fcs-trend-wrap" });
        const draw2 = () => { holder.textContent = ""; const idxs = Array.from({ length: d }, (_, j) => j).filter((j) => t.marks[j]); holder.appendChild(idxs.length ? trendSvg(r, idxs) : h("p", { class: "hint" }, "Tick at least one marker.")); };
        const chips = h("div", { class: "fcs-cl-chans" }, Array.from({ length: d }, (_, j) => {
          const cb = h("input", { type: "checkbox" });
          cb.setAttribute("data-no-remember", "1");
          cb.checked = !!t.marks[j];
          cb.addEventListener("change", () => { t.marks[j] = cb.checked; draw2(); });
          return h("label", { class: "fcs-concat-item" }, cb, h("span", null, r.info.short[j]));
        }));
        draw2();
        clHost.appendChild(h("h3", null, "Marker expression vs. pseudotime"));
        clHost.appendChild(h("p", { class: "fig-hint" }, "Local-linear kernel smooth (bandwidth 0.06) of each marker\u2019s asinh value against pseudotime, scaled to 0\u20131 per marker so trends of different brightness compare. The curve was fitted for " + t.keep.reduce((a, v) => a + v, 0).toLocaleString("en-US") + " events in " + t.fit.iterations + " iterations (mean squared distance to the curve " + t.fit.msd.toFixed(2) + " UMAP units\u00b2)."));
        clHost.appendChild(chips); clHost.appendChild(holder);
        clHost.appendChild(h("p", { class: "result-actions" }, btn("Trend plot (.svg)", () => { const idxs = Array.from({ length: d }, (_, j) => j).filter((j) => t.marks[j]); if (idxs.length) XK.data.download("fcs-pseudotime-trend.svg", new XMLSerializer().serializeToString(trendSvg(r, idxs)), "image/svg+xml"); })));
      }
      function clusterMethods() {
        const r = state.cl.res;
        if (!r) return [];
        return ["High-dimensional analysis used " + r.info.n.toLocaleString("en-US") + " of " + r.info.total.toLocaleString("en-US") + " events (an even subsample of " + r.info.pop + ") from " + r.info.tubes.length + " FCS sample" + (r.info.tubes.length === 1 ? "" : "s") + ", " + r.info.names.join(", ") + " transformed with asinh(x / cofactor) (cofactor " + r.info.cof.join("/") + "). " + (r.info.method !== "som"
          ? "Events were clustered without a preset cluster number: a shared-neighbour graph of the 15 nearest neighbours (edge weight = Jaccard overlap of the closed neighbourhoods) was partitioned by " + (r.info.method === "leiden" ? "Leiden community detection (Traag et al. 2019; modularity with resolution " + r.info.resolution + ", queue-based local moving, refinement into well-connected sub-communities and aggregation; our own implementation)" : "Louvain modularity optimisation (Blondel et al. 2008; resolution " + r.info.resolution + "; our own implementation, not the Leiden algorithm of Traag et al. 2019)") + ", any remaining disconnected community was split, and communities under 0.2% of events were merged into their best-connected neighbour, giving " + r.kUsed + " communities (modularity " + r.modularity.toFixed(3) + ")."
          : "A 10 \u00d7 10 self-organizing map (Kohonen 1982; online training, 10 passes) was built and its nodes were merged into " + r.kUsed + " metaclusters by Ward agglomerative clustering, following the approach of Van Gassen et al. 2015 (not the FlowSOM software).")
          + " Each cluster was labelled automatically: a marker is called positive when the cluster median is above an Otsu threshold of the pooled events, and markers without two separated populations are not named. A 2D UMAP (McInnes et al. 2018; 15 neighbours, minimum distance 0.1, exact neighbours, PCA initialisation) is a visualisation of local structure only; distances between islands are not quantitative."
          + (r.traj ? " A one-dimensional trajectory was fitted on the UMAP coordinates by a principal curve (Hastie and Stuetzle 1989; local-linear kernel smoother, span 10% of the curve length) starting from cluster C" + (r.traj.root + 1) + "; pseudotime is the normalised arc length of each event\u2019s projection onto the curve and is an ordering, not elapsed time." : "")];
      }

      // ---------- MIFlowCyt-style summary (one click: copy or save) ----------
      /** Collect the facts on screen for XK.fcsFigure.miflowcyt: files, detectors, compensation, transforms, gate tree, clustering. */
      function miflowcytInfo() {
        const t = activeTube();
        const info = { software: "Xook (xook.uk)", samples: state.tubes.map((q) => ({ name: q.name, events: q.ds.count, version: q.ds.version, cytometer: q.ds.cytometer, date: q.ds.date })), channels: [], comp: { applied: false }, unmix: null, gates: [], cluster: null };
        if (t) {
          info.channels = t.ds.channels.filter((c) => !c.isTime && !c.synthetic).map((c) => ({ label: c.label || c.name, stain: c.stain || "", kind: kindOf(c), cof: cofOf(c) }));
          const cmx = compMatrix(t);
          if (state.comp && cmx && columnsOf(t).applied) {
            info.comp = { applied: true, size: cmx.names ? cmx.names.length : 0,
              source: state.compSource === "embedded" ? "the spillover matrix stored in each file ($SPILLOVER) applied to the linear values" : "an imported, single-stain-derived or panel-view matrix applied to the linear values", note: state.compSource === "embedded" ? "" : state.customNote };
          }
          const mk = masksFor(t);
          const depth = (g) => { let d = 0, q = g; while (q && q.parent && d < 20) { q = state.gates.find((x) => x.id === q.parent); d++; } return d; };
          const order = [];
          const walk = (par, d) => state.gates.filter((g) => (g.parent || null) === par).forEach((g) => { order.push(g); walk(g.id, d + 1); });
          walk(null, 0);
          state.gates.forEach((g) => { if (!order.includes(g)) order.push(g); });
          info.gates = order.map((g) => { const m = mk.get(g.id); return { name: g.name, kind: g.type === "bool" ? G.boolLabel(g, state.gates) : g.type, depth: depth(g), pctParent: m && m.parentCount ? (m.count / m.parentCount) * 100 : NaN }; });
        }
        if (state.unmix.enabled && state.unmix.model) info.unmix = "spectral unmixing by " + (state.unmix.model.method === "wls" ? "weighted" : "ordinary") + " least squares" + (state.unmix.model.af ? " with an autofluorescence component" : "") + ", replacing compensation";
        const r = state.cl.res;
        if (r) {
          const lines = ["Clustering used " + r.info.n.toLocaleString("en-US") + " of " + r.info.total.toLocaleString("en-US") + " events (" + r.info.pop + ") on " + r.info.names.join(", ") + " after asinh (cofactor " + r.info.cof.join("/") + ")."];
          lines.push(r.info.method === "leiden" ? "Method: Leiden community detection on a 15-nearest-neighbour shared-neighbour graph, resolution " + r.info.resolution + "." : "Method: 10 x 10 self-organizing map merged into " + r.kUsed + " metaclusters (Ward linkage).");
          lines.push("UMAP: 15 neighbours, minimum distance 0.1" + (r.traj ? "; pseudotime by principal curve from cluster C" + (r.traj.root + 1) : "") + ". Clusters are exploratory, not validated populations.");
          info.cluster = { lines };
        }
        return info;
      }
      function miflowcytText() { return XK.fcsFigure.miflowcyt(miflowcytInfo()).text; }
      async function copyMiflowcyt() {
        if (!state.tubes.length) { errorEl.textContent = "Load an FCS sample first."; return; }
        errorEl.textContent = "";
        const text = miflowcytText();
        try { await navigator.clipboard.writeText(text); toast("MIFlowCyt summary copied"); statusEl.textContent = "MIFlowCyt summary copied (" + text.length.toLocaleString("en-US") + " characters). Square brackets mark items the files cannot tell Xook."; }
        catch (e) { XK.data.download("fcs-miflowcyt-summary.txt", text + "\n", "text/plain;charset=utf-8"); toast("Clipboard unavailable: saved as a file instead"); }
      }
      function saveMiflowcyt() {
        if (!state.tubes.length) { errorEl.textContent = "Load an FCS sample first."; return; }
        XK.data.download("fcs-miflowcyt-summary.txt", miflowcytText() + "\n", "text/plain;charset=utf-8");
      }

      // ---------- QC workspace: pairwise matrix, SSM heatmap, event rate ----------
      const qcHost = h("div", { class: "fcs-qc" });
      const qcChanBox = h("div", { class: "fcs-cl-chans" });
      state.qc = { chans: null };
      let qcPairSvg = null;
      function qcDefaultChans(t) {
        const ok = t.ds.channels.filter((c) => !c.isTime && !c.synthetic);
        const fl = ok.filter((c) => !c.isScatter), sc = ok.filter((c) => c.isScatter);
        return sc.slice(0, 1).concat(fl.slice(0, 4)).map((c) => c.name);
      }
      function fillQcChans() {
        qcChanBox.textContent = "";
        const t = activeTube();
        if (!t) return;
        if (!state.qc.chans) state.qc.chans = qcDefaultChans(t);
        t.ds.channels.filter((c) => !c.isTime && !c.synthetic).forEach((c) => {
          const cb = h("input", { type: "checkbox" });
          cb.setAttribute("data-no-remember", "1");
          cb.checked = state.qc.chans.includes(c.name);
          cb.addEventListener("change", () => {
            const set = new Set(state.qc.chans);
            if (cb.checked) set.add(c.name); else set.delete(c.name);
            if (set.size > 6) { set.delete(c.name); cb.checked = false; statusEl.textContent = "The pairwise matrix shows at most 6 channels."; }
            state.qc.chans = t.ds.channels.map((q) => q.name).filter((n) => set.has(n));
            renderQC();
          });
          qcChanBox.appendChild(h("label", { class: "fcs-concat-item" }, cb, h("span", null, FIG.axisLabel(c))));
        });
      }
      /** N x N pairwise channel matrix: histograms on the diagonal, 2D pseudocolour density off it. */
      function pairwiseSvg(t) {
        const chans = (state.qc.chans || []).map((n) => chanIndex(t.ds, n)).filter((i) => i >= 0);
        if (chans.length < 2) return null;
        const N = chans.length, cell = Math.max(96, Math.min(150, Math.floor(660 / N))), pad = 44, Wd = pad + N * cell + 8, Ht = Wd;
        const svg = sv("svg", { xmlns: NS, width: Wd, height: Ht, viewBox: "0 0 " + Wd + " " + Ht, role: "img", "font-family": "Arial, Helvetica, sans-serif", class: "fcs-plot fcs-pairwise" });
        svg.appendChild(sv("rect", { width: Wd, height: Ht, fill: "#ffffff" }));
        const cols = columnsOf(t).columns, mask = popMask(t, state.activeGate);
        const axes = chans.map((ci) => axisSpec(cols[ci], t.ds.channels[ci], spec(t.ds.channels[ci])));
        const idx = G.subsampleIndices(t.ds.count, 2500);
        chans.forEach((cj, row) => chans.forEach((ci, col) => {
          const g = sv("g", {});
          svg.appendChild(g);
          const box = { l: pad + col * cell + 3, t: row * cell + 4, w: cell - 6, h: cell - 8 };
          g.appendChild(sv("rect", { x: box.l, y: box.t, width: box.w, height: box.h, fill: "#fff", stroke: "#1a1a1a", "stroke-width": 0.8 }));
          const ax = axes[col], ay = axes[row];
          const X = (v) => box.l + ((v - ax.lo) / (ax.hi - ax.lo)) * box.w, Y = (v) => box.t + box.h - ((v - ay.lo) / (ay.hi - ay.lo)) * box.h;
          if (row === col) {
            const hist = G.histogram(cols[ci], mask, ax.f, ax.lo, ax.hi, 64, "mode");
            const d = Array.from(hist).map((v, k) => (k ? "L" : "M") + (box.l + ((k + 0.5) / 64) * box.w).toFixed(1) + "," + (box.t + box.h - v * (box.h - 6)).toFixed(1)).join("");
            g.appendChild(sv("path", { d: d + "L" + (box.l + box.w) + "," + (box.t + box.h) + "L" + box.l + "," + (box.t + box.h) + "Z", fill: "#2b6cb0", "fill-opacity": 0.25, stroke: "#2b6cb0", "stroke-width": 1 }));
          } else {
            const xs = [], ys = [], ex = [], ey = [];
            for (let e = 0; e < t.ds.count; e++) {
              if (mask && !mask[e]) continue;
              const a = ax.f(cols[ci][e]), b = ay.f(cols[cj][e]);
              if (a >= ax.lo && a <= ax.hi && b >= ay.lo && b <= ay.hi) { ex.push(a); ey.push(b); }
            }
            for (let k = 0; k < idx.length; k++) {
              const e = idx[k];
              if (mask && !mask[e]) continue;
              const a = ax.f(cols[ci][e]), b = ay.f(cols[cj][e]);
              if (a >= ax.lo && a <= ax.hi && b >= ay.lo && b <= ay.hi) { xs.push(a); ys.push(b); }
            }
            const dens = G.kdeGrid(ex, ey, ax.lo, ax.hi, ay.lo, ay.hi, 48, 48);
            if (dens.max > 0) paintDensity(g, { mode: "pseudocolor", xs, ys, dens, ax, ay, X, Y, box, pt: 1.2 });
          }
          if (row === N - 1) g.appendChild(sv("text", { x: box.l + box.w / 2, y: Ht - 0, "text-anchor": "middle", "font-size": 9.5, fill: "#111", transform: "translate(0,-2)" }, FIG.axisLabel(t.ds.channels[ci])));
          if (col === 0) g.appendChild(sv("text", { x: 12, y: box.t + box.h / 2, "text-anchor": "middle", "font-size": 9.5, fill: "#111", transform: "rotate(-90 12 " + (box.t + box.h / 2) + ")" }, FIG.axisLabel(t.ds.channels[cj])));
        }));
        return svg;
      }
      /** Spillover spreading matrix as an annotated heatmap, from the matrix computed in the Compensation panel. */
      function ssmHeatSvg(r) {
        const n = r.names.length, cell = Math.max(34, Math.min(64, Math.floor(620 / n))), pad = 96, Wd = pad + n * cell + 10, Ht = pad + n * cell + 10;
        const svg = sv("svg", { xmlns: NS, width: Wd, height: Ht, viewBox: "0 0 " + Wd + " " + Ht, role: "img", "font-family": "Arial, Helvetica, sans-serif", class: "fcs-plot fcs-ssm-heat" });
        svg.appendChild(sv("rect", { width: Wd, height: Ht, fill: "#ffffff" }));
        let mx = 0;
        r.matrix.forEach((row) => row.forEach((v) => { if (isFinite(v) && v > mx) mx = v; }));
        r.matrix.forEach((row, i) => row.forEach((v, j) => {
          const f = isFinite(v) && mx > 0 ? v / mx : 0;
          svg.appendChild(sv("rect", { x: pad + j * cell, y: pad + i * cell, width: cell - 1, height: cell - 1, fill: "hsl(8,75%," + Math.round(97 - 52 * f) + "%)" }));
          svg.appendChild(sv("text", { x: pad + j * cell + cell / 2, y: pad + i * cell + cell / 2 + 3.5, "text-anchor": "middle", "font-size": 10, fill: f > 0.6 ? "#fff" : "#111" }, isFinite(v) ? (+v.toFixed(2)).toString() : "\u2013"));
        }));
        r.names.forEach((nm, k) => {
          svg.appendChild(sv("text", { x: pad - 6, y: pad + k * cell + cell / 2 + 3.5, "text-anchor": "end", "font-size": 10, fill: "#111" }, nm));
          svg.appendChild(sv("text", { x: pad + k * cell + cell / 2, y: pad - 6, "text-anchor": "start", "font-size": 10, fill: "#111", transform: "rotate(-45 " + (pad + k * cell + cell / 2) + " " + (pad - 6) + ")" }, nm));
        });
        return svg;
      }
      /** Events per second in equal time bins, per FCS sample; bins outside 50-200% of the sample's median rate are marked. */
      function eventRateSvg() {
        const series = [];
        let tmax = 0, rmax = 0;
        state.tubes.forEach((q, i) => {
          const qt = q.ds.channels.findIndex((c) => c.isTime);
          if (qt < 0) return;
          const col = q.ds.columns[qt], step = q.ds.timeStep > 0 ? q.ds.timeStep : 1;
          let lo = Infinity, hi = -Infinity;
          for (let e = 0; e < q.ds.count; e++) { const v = col[e]; if (v < lo) lo = v; if (v > hi) hi = v; }
          if (!(hi > lo)) return;
          const BN = 50, cnt = new Array(BN).fill(0), bw = ((hi - lo) / BN) * step;
          for (let e = 0; e < q.ds.count; e++) cnt[Math.min(BN - 1, Math.floor(((col[e] - lo) / (hi - lo)) * BN))]++;
          const rate = cnt.map((c) => c / bw), sorted = rate.slice().sort((a, b) => a - b), med = sorted[BN >> 1];
          const an = anomalyOf(q), flags = an && an.nb === BN ? an.flagged.slice() : rate.map((v) => med > 0 && (v < 0.5 * med || v > 2 * med));
          tmax = Math.max(tmax, (hi - lo) * step); rmax = Math.max(rmax, Math.max.apply(null, rate));
          series.push({ q, i, rate, med, flags, span: (hi - lo) * step });
        });
        if (!series.length) return null;
        const Wd = 640, Ht = 300, m = { l: 66, t: 14, r: 14, b: 44 }, pw = Wd - m.l - m.r, ph = Ht - m.t - m.b;
        const svg = sv("svg", { xmlns: NS, width: Wd, height: Ht, viewBox: "0 0 " + Wd + " " + Ht, role: "img", "font-family": "Arial, Helvetica, sans-serif", class: "fcs-plot fcs-eventrate" });
        svg.appendChild(sv("rect", { width: Wd, height: Ht, fill: "#ffffff" }));
        svg.appendChild(sv("rect", { x: m.l, y: m.t, width: pw, height: ph, fill: "#fff", stroke: "#1a1a1a" }));
        const top = rmax * 1.15 || 1, X = (v) => m.l + (v / tmax) * pw, Y = (v) => m.t + ph - (v / top) * ph;
        G.axisTicks("linear", 1, 0, tmax).forEach((tk) => { svg.appendChild(sv("line", { x1: X(tk.pos), x2: X(tk.pos), y1: m.t + ph, y2: m.t + ph + 5, stroke: "#1a1a1a" })); svg.appendChild(sv("text", { x: X(tk.pos), y: m.t + ph + 18, "text-anchor": "middle", "font-size": 11, fill: "#222" }, tk.text)); });
        G.axisTicks("linear", 1, 0, top).forEach((tk) => { if (tk.pos > top) return; svg.appendChild(sv("line", { x1: m.l - 5, x2: m.l, y1: Y(tk.pos), y2: Y(tk.pos), stroke: "#1a1a1a" })); svg.appendChild(sv("text", { x: m.l - 8, y: Y(tk.pos) + 4, "text-anchor": "end", "font-size": 11, fill: "#222" }, tk.text)); });
        svg.appendChild(sv("text", { x: m.l + pw / 2, y: Ht - 8, "text-anchor": "middle", "font-size": 12.5, fill: "#111" }, "Time (s)"));
        svg.appendChild(sv("text", { x: 16, y: m.t + ph / 2, "text-anchor": "middle", "font-size": 12.5, fill: "#111", transform: "rotate(-90 16 " + (m.t + ph / 2) + ")" }, "Events per second"));
        series.forEach((o, k) => {
          const colr = TUBE_COLOURS[o.i % TUBE_COLOURS.length], BN = o.rate.length;
          const d = o.rate.map((v, j) => (j ? "L" : "M") + X(((j + 0.5) / BN) * o.span).toFixed(1) + "," + Y(v).toFixed(1)).join("");
          svg.appendChild(sv("path", { d, fill: "none", stroke: colr, "stroke-width": 1.5 }));
          o.rate.forEach((v, j) => { if (o.flags[j]) svg.appendChild(sv("circle", { cx: X(((j + 0.5) / BN) * o.span), cy: Y(v), r: 3.2, fill: "#fff", stroke: "#c23b3b", "stroke-width": 1.4 })); });
          const lx = m.l + 12, ly = m.t + 16 + k * 15;
          svg.appendChild(sv("rect", { x: lx, y: ly - 9, width: 10, height: 10, fill: colr }));
          svg.appendChild(sv("text", { x: lx + 15, y: ly, "font-size": 11, fill: "#222" }, o.q.name + " (median " + f1(o.med, 0) + " ev/s, " + o.flags.filter(Boolean).length + " flagged)"));
        });
        return svg;
      }

      // ---------- interactive spillover matrix and spectral unmixing (QC & Compensation) ----------
      state.mat = { i: -1, j: -1, mode: "fine", base: 0, seq: 0 };
      const activeMatrix = () => { const t = activeTube(); return state.compSource === "custom" ? state.custom : (t && t.ds.spill) || null; };
      /** Make the matrix editable: copy the file matrix into the custom slot and switch to it. */
      function ensureCustom() {
        if (state.compSource === "custom" && state.custom) return state.custom;
        const t = activeTube(), m = t && t.ds.spill;
        if (!m) return null;
        state.custom = { names: m.names.slice(), matrix: m.matrix.map((r) => r.slice()) };
        state.customNote = "adjusted " + (++state.mat.seq);
        state.compSource = "custom"; compSrc.value = "custom"; state.comp = true; compBox.querySelector("input").checked = true;
        return state.custom;
      }
      /** Small density scatter of two channels of one sample, with the Y median of the X-negative and X-positive events as dashed marks. */
      function previewScatter(t, xi, yi) {
        const W = 380, Ht = 300, box = { l: 52, t: 10, w: W - 66, h: Ht - 56 };
        const svg = sv("svg", { xmlns: NS, width: W, height: Ht, viewBox: "0 0 " + W + " " + Ht, role: "img", "font-family": "Arial, Helvetica, sans-serif", class: "fcs-plot fcs-matprev" });
        svg.appendChild(sv("rect", { width: W, height: Ht, fill: "#ffffff" }));
        const cols = columnsOf(t).columns, mask = popMask(t, state.activeGate), cx = t.ds.channels[xi], cy = t.ds.channels[yi];
        const ax = axisSpec(cols[xi], cx, spec(cx)), ay = axisSpec(cols[yi], cy, spec(cy));
        const X = (v) => box.l + ((v - ax.lo) / (ax.hi - ax.lo)) * box.w, Y = (v) => box.t + box.h - ((v - ay.lo) / (ay.hi - ay.lo)) * box.h;
        svg.appendChild(sv("rect", { x: box.l, y: box.t, width: box.w, height: box.h, fill: "#fff", stroke: "#1a1a1a", "stroke-width": 0.9 }));
        const ex = [], ey = [], xs = [], ys = [], idx = G.subsampleIndices(t.ds.count, 3000), inSet = new Set(idx);
        const thr = ax.f(G.autoThreshold(cols[xi], spec(cx).cof)), negY = [], posY = [];
        for (let e = 0; e < t.ds.count; e++) {
          if (mask && !mask[e]) continue;
          const a = ax.f(cols[xi][e]), b = ay.f(cols[yi][e]);
          if (!(a >= ax.lo && a <= ax.hi && b >= ay.lo && b <= ay.hi)) continue;
          ex.push(a); ey.push(b);
          if (inSet.has(e)) { xs.push(a); ys.push(b); }
          (a >= thr ? posY : negY).push(b);
        }
        const dens = G.kdeGrid(ex, ey, ax.lo, ax.hi, ay.lo, ay.hi, 48, 48);
        if (dens.max > 0) paintDensity(svg, { mode: "pseudocolor", xs, ys, dens, ax, ay, X, Y, box, pt: 1.4 });
        for (const tk of ax.ticks) if (tk.major) { svg.appendChild(sv("line", { x1: X(tk.pos), x2: X(tk.pos), y1: box.t + box.h, y2: box.t + box.h + 4, stroke: "#1a1a1a" })); tickLabel(svg, tk, X(tk.pos), box.t + box.h + 16, "middle", 10); }
        for (const tk of ay.ticks) if (tk.major) { svg.appendChild(sv("line", { x1: box.l - 4, x2: box.l, y1: Y(tk.pos), y2: Y(tk.pos), stroke: "#1a1a1a" })); tickLabel(svg, tk, box.l - 7, Y(tk.pos) + 3.5, "end", 10); }
        const med = (a) => { if (!a.length) return NaN; const q = a.slice().sort((p, r) => p - r); return q[q.length >> 1]; };
        const mn = med(negY), mp = med(posY);
        const mark = (v, x0, x1, col) => { if (isFinite(v)) svg.appendChild(sv("line", { x1: x0, x2: x1, y1: Y(v), y2: Y(v), stroke: col, "stroke-width": 2, "stroke-dasharray": "5 3" })); };
        mark(mn, box.l, X(thr), "#475569"); mark(mp, X(thr), box.l + box.w, "#0a4fd1");
        svg.appendChild(sv("text", { x: box.l + box.w / 2, y: Ht - 6, "text-anchor": "middle", "font-size": 11, fill: "#111" }, FIG.axisLabel(cx)));
        svg.appendChild(sv("text", { x: 13, y: box.t + box.h / 2, "text-anchor": "middle", "font-size": 11, fill: "#111", transform: "rotate(-90 13 " + (box.t + box.h / 2) + ")" }, FIG.axisLabel(cy)));
        const inv = G.inverseFn(spec(cy).kind, spec(cy).cof);
        svg.dataset.note = isFinite(mn) && isFinite(mp) ? "Median of " + (cy.label || cy.name) + ": " + G.fmtLinear(inv(mn)) + " in the negative events, " + G.fmtLinear(inv(mp)) + " in the positive events." : "";
        return svg;
      }
      function matrixCard() {
        const card = h("div", { class: "card fcs-qc-card fcs-matcard" }, h("h3", null, "Spillover matrix"), spillBadge());
        const m = activeMatrix(), t = activeTube();
        if (!m) {
          card.append(h("p", { class: "fig-hint" }, "No spillover matrix is loaded. Compute one from Single-Stain controls, import a .json matrix, or open a file that carries $SPILLOVER; its cells can then be fine-tuned here."));
          return card;
        }
        const st = state.mat, previewHost = h("div", { class: "fig-stage fcs-matprev-host" }), note = h("p", { class: "fig-hint", role: "status" }), ctl = h("div", { class: "fcs-matctl" });
        const cellText = (v) => (+(v * 100).toFixed(2)).toString() + "%";
        const tbl = h("table", { class: "fcs-matrix fcs-matrix-edit" });
        const redrawPreview = () => {
          previewHost.textContent = ""; note.textContent = "";
          if (st.i < 0 || !t) return;
          const mm = activeMatrix(); if (!mm || !mm.names[st.i]) return;
          const ctrl = state.tubes.find((q) => q.role === "single" && q.stain >= 0 && q.ds.channels[q.stain] && q.ds.channels[q.stain].name === mm.names[st.i]);
          const pt = ctrl || t, xi = chanIndex(pt.ds, mm.names[st.i]), yi = chanIndex(pt.ds, mm.names[st.j]);
          if (xi < 0 || yi < 0) return;
          const sv2 = previewScatter(pt, xi, yi);
          previewHost.appendChild(sv2);
          note.textContent = "Preview on " + pt.name + (ctrl ? " (the single-stain control)" : "") + ". " + sv2.dataset.note + " When compensation is right, the two dashed medians sit at the same height.";
        };
        const buildTable = () => {
          const mm = activeMatrix(); tbl.textContent = "";
          tbl.append(h("thead", null, h("tr", null, h("th", null, "Stain \u2192 detector"), mm.names.map((n) => h("th", null, n)))),
            h("tbody", null, mm.matrix.map((r, i) => h("tr", null, h("th", null, mm.names[i]), r.map((v, j) => {
              if (i === j) return h("td", { class: "fcs-mat-diag" }, cellText(v));
              const c = h("td", { class: "fcs-mat-cell" + (i === st.i && j === st.j ? " is-sel" : ""), tabindex: "0", role: "button", title: "Adjust " + mm.names[i] + " into " + mm.names[j], "data-cell": i + "," + j }, cellText(v));
              const pick = () => { st.i = i; st.j = j; st.base = mm.matrix[i][j]; buildTable(); buildCtl(); redrawPreview(); };
              c.addEventListener("click", pick);
              c.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
              return c;
            })))));
        };
        const applyVal = (frac, commit) => {
          const mm = ensureCustom(); if (!mm) return;
          mm.matrix[st.i][st.j] = Math.max(0, frac);
          state.customNote = "adjusted " + (++state.mat.seq);
          invalidate();
          const cell = tbl.querySelector('[data-cell="' + st.i + "," + st.j + '"]'); if (cell) cell.textContent = cellText(mm.matrix[st.i][st.j]);
          redrawPreview();
          if (commit) { renderStats(); updateBadge(); renderComp(); draw(); }
        };
        st.mat0 = st.mat0 || 0;
        const buildCtl = () => {
          ctl.textContent = "";
          const mm = activeMatrix();
          if (st.i < 0 || !mm) { ctl.append(h("p", { class: "fig-hint" }, "Click an off-diagonal cell to adjust how much of one stain is seen in another detector.")); return; }
          const cur = mm.matrix[st.i][st.j];
          const fine = st.mode === "fine";
          const sl = h("input", fine ? { type: "range", min: "-5", max: "5", step: "0.05", value: "0", "aria-label": "Fine-tune spillover by percentage points" } : { type: "range", min: "0", max: "100", step: "0.1", value: String(Math.min(100, cur * 100)), "aria-label": "Spillover percentage" });
          sl.setAttribute("data-no-remember", "1");
          const out = h("span", { class: "fcs-mat-out" }, cellText(cur));
          sl.addEventListener("input", () => { const v = parseFloat(sl.value); const frac = fine ? st.base + v / 100 : v / 100; out.textContent = cellText(Math.max(0, frac)); applyVal(frac, false); });
          sl.addEventListener("change", () => { const v = parseFloat(sl.value); applyVal(fine ? st.base + v / 100 : v / 100, true); });
          const modeBtn = btn(fine ? "Fine \u00b15% (switch to 0\u2013100%)" : "0\u2013100% (switch to fine \u00b15%)", () => { st.mode = fine ? "abs" : "fine"; st.base = activeMatrix().matrix[st.i][st.j]; buildCtl(); }, "fcs-pill");
          const reset = btn("Reset cell", () => { const fm = t && t.ds.spill; if (fm && fm.names[st.i] === mm.names[st.i] && fm.names[st.j] === mm.names[st.j]) { st.base = fm.matrix[st.i][st.j]; applyVal(st.base, true); buildCtl(); } else { errorEl.textContent = "The file matrix does not match this one, so there is nothing to reset to."; } }, "fcs-pill");
          ctl.append(h("p", { class: "fcs-mat-lbl" }, mm.names[st.i] + " \u2192 " + mm.names[st.j] + ": ", out), sl, h("p", { class: "tally-actions" }, modeBtn, reset));
        };
        buildTable(); buildCtl(); redrawPreview();
        const exp = btn("Export matrix (.json)", () => { const mm = activeMatrix(); if (!mm) return; XK.data.download("compensation-matrix.json", G.compToJSON(mm, { software: "Xook " + (XK.version || "") }), "application/json;charset=utf-8"); });
        card.append(h("p", { class: "fig-hint" }, "Each cell is the share of one stain\u2019s signal that spills into another detector. Click a cell, then use the slider to correct under- or over-compensation; the scatter below follows live. Editing a matrix from the file switches the matrix source to Single-stain or imported matrix."),
          h("div", { class: "table-wrap" }, tbl), ctl, previewHost, note, h("p", { class: "tally-actions" }, exp),
          h("p", { class: "fig-hint fcs-scope-line" }, "Scope: manual adjustment changes the numbers, not the physics; judge it against single-stain and FMO controls, and keep the matrix you export."));
        return card;
      }
      /** Build the unmixing model from the tagged Single-Stain and Unstained samples with the settings in state.unmix. */
      function buildUnmix() {
        errorEl.textContent = "";
        const singles = state.tubes.filter((q) => q.role === "single" && q.stain >= 0), unst = state.tubes.find((q) => q.role === "unstained");
        if (!state.tubes.length) return false;
        const chans = state.tubes[0].ds.channels, det = chans.map((c, i) => i).filter((i) => !chans[i].isScatter && !chans[i].isTime && !chans[i].synthetic);
        try {
          const m = G.buildUnmixing(singles.map((q) => ({ name: q.name, channel: q.stain, columns: columnsRaw(q), count: q.ds.count })), unst ? { columns: unst.ds.columns, count: unst.ds.count } : null, chans, { detectors: det, af: state.unmix.af, method: state.unmix.method, cofactor: state.globalCof });
          m.detNames = det.map((i) => chans[i].name);
          state.unmix.model = m; state.unmix.enabled = true; state.unmixKey = "u" + (++state.mat.seq);
          invalidate(); return true;
        } catch (e) { state.unmix.enabled = false; state.unmix.model = null; state.unmixKey = "u" + (++state.mat.seq); invalidate(); errorEl.textContent = e.message; return false; }
      }
      /** Batch Alignment panel: batch names and reference samples, method, fit / switch on, per-channel shift table. */
      function alignCard() {
        const al = state.align, CL = XK.fcsCluster;
        const card = h("div", { class: "card fcs-qc-card fcs-aligncard" }, h("h3", null, "Batch alignment (quantile / spline)"));
        card.appendChild(h("p", { class: "fig-hint" }, "Give each FCS sample a batch name and tick one or more reference (control) samples per batch, ideally the same biological control stained in every batch. Each fluorescence channel is mapped, in asinh space, so that the reference quantiles of every batch land on their common average; all samples of a batch are moved by the same monotone curve. Run it before a pooled UMAP and clustering."));
        const rows = state.tubes.map((q) => {
          const b = F.textInput(q.batch, "e.g. B1", () => { q.batch = b.value.trim(); al.model = null; al.enabled = false; al.key++; renderQC(); });
          b.setAttribute("aria-label", "Batch of " + q.name);
          const r = h("input", { type: "checkbox", "aria-label": "Reference sample " + q.name }); r.setAttribute("data-no-remember", "1"); r.checked = !!q.ref;
          r.addEventListener("change", () => { q.ref = r.checked; al.model = null; al.enabled = false; al.key++; });
          return h("tr", null, h("th", null, q.name), h("td", null, b), h("td", { style: "text-align:center" }, r));
        });
        card.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix" }, h("thead", null, h("tr", null, h("th", null, "Sample"), h("th", null, "Batch"), h("th", null, "Reference"))), h("tbody", null, rows))));
        const methodSel = sel(al.method, [{ value: "linear", label: "Piecewise linear" }, { value: "spline", label: "Monotone cubic spline" }], () => { al.method = methodSel.value; al.model = null; al.enabled = false; al.key++; });
        const nqSel = sel(String(al.nq), [["51", "51 quantiles"], ["101", "101 quantiles"], ["201", "201 quantiles"]].map(([value, label]) => ({ value, label })), () => { al.nq = Number(nqSel.value); al.model = null; al.enabled = false; al.key++; });
        const status = h("p", { class: "hint", role: "status" }, al.note || "");
        const on = F.checkbox("Apply alignment to every plot, gate and clustering", al.enabled, (e) => {
          if (e.target.checked) { if (!buildAlign()) { e.target.checked = false; al.enabled = false; } else al.enabled = true; } else al.enabled = false;
          al.key++; invalidate(); alignCache.clear(); refreshAll(); renderQC();
        });
        on.querySelector("input").setAttribute("data-no-remember", "1");
        card.appendChild(h("div", { class: "fcs-opts2" }, F.field("Curve", methodSel), F.field("Quantiles", nqSel)));
        card.appendChild(h("div", { class: "tally-actions" }, on, btn("Refit", () => { if (buildAlign()) { al.key++; invalidate(); alignCache.clear(); refreshAll(); } renderQC(); }, "", "Rebuild the alignment from the current batch names, references, curve and cofactors")));
        card.appendChild(status);
        if (al.model) {
          const batches = Array.from(new Set(state.tubes.filter((q) => q.batch).map((q) => q.batch))), chs = Object.keys(al.model);
          const med = (a) => a[(a.length - 1) >> 1];
          card.appendChild(h("p", { class: "fig-hint" }, "Shift of each batch at the median of the reference distribution (asinh units; 0 means that batch already matched the common average):"));
          card.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix" }, h("thead", null, h("tr", null, h("th", null, "Channel"), batches.map((b) => h("th", null, b)))),
            h("tbody", null, chs.map((nm) => { const m = al.model[nm], c = chanOf(nm); return h("tr", null, h("th", null, c ? c.label : nm), batches.map((b) => { const bm = m.batches[b]; const v = bm ? bm.map(med(bm.q)) - med(bm.q) : NaN; return h("td", { style: "text-align:right;font-variant-numeric:tabular-nums" }, isFinite(v) ? v.toFixed(2) : "\u2013"); })); })))));
        }
        card.appendChild(h("p", { class: "fig-hint fcs-scope-text" }, "Scope: a simplified, per-channel form of the spline alignment used by CytoNorm (Van Gassen et al. 2020), which also clusters the cells first and aligns each cluster separately. This version assumes the reference sample is comparable across batches and cannot repair a batch that lost a population or a channel; check the result against the unaligned plots. Alignment changes the displayed and clustered values (and so gates, statistics and exports), not the .fcs files."));
        return card;
      }
      function unmixCard() {
        const card = h("div", { class: "card fcs-qc-card fcs-unmixcard" }, h("h3", null, "Spectral unmixing (OLS / WLS)"));
        const u = state.unmix, singles = state.tubes.filter((q) => q.role === "single" && q.stain >= 0), unst = state.tubes.find((q) => q.role === "unstained");
        const chans = state.tubes.length ? state.tubes[0].ds.channels : [], nDet = chans.filter((c) => !c.isScatter && !c.isTime && !c.synthetic).length;
        const methodSel = sel(u.method, [{ value: "ols", label: "Ordinary least squares (OLS)" }, { value: "wls", label: "Weighted least squares (WLS)" }], () => { u.method = methodSel.value; if (u.enabled) { buildUnmix(); refreshAll(); } });
        const afBox = F.checkbox("Extract Autofluorescence (AF) Spectrum", u.af, (e) => { u.af = e.target.checked; if (u.enabled) { buildUnmix(); refreshAll(); } });
        const afIn = afBox.querySelector("input"); afIn.setAttribute("data-no-remember", "1");
        if (!unst) { afIn.disabled = true; afBox.title = "Tag one FCS sample as Unstained to use it as the autofluorescence spectrum"; }
        const onBox = F.checkbox("Unmix instead of compensate", u.enabled, (e) => {
          if (e.target.checked) { if (!buildUnmix()) { e.target.checked = false; } } else { u.enabled = false; state.unmixKey = "u" + (++state.mat.seq); invalidate(); }
          refreshAll();
        });
        onBox.querySelector("input").setAttribute("data-no-remember", "1");
        if (singles.length < 1) onBox.querySelector("input").disabled = true;
        card.append(h("p", { class: "fig-hint" }, nDet + " fluorescence detector" + (nDet === 1 ? "" : "s") + ", " + singles.length + " single-stain control" + (singles.length === 1 ? "" : "s") + (unst ? ", 1 unstained control" : "") + ". " + (nDet > singles.length + (u.af ? 1 : 0) ? "There are more detectors than reference spectra, so least squares is overdetermined and unmixing applies." : "Unmixing needs more detectors than reference spectra.")),
          h("div", { class: "fcs-opts2" }, F.field("Method", methodSel)), afBox, onBox);
        if (u.enabled && u.model) {
          const m = u.model;
          card.append(h("p", { class: "fig-hint" }, "Active: " + m.method.toUpperCase() + " with " + m.names.join(", ") + ". Each reference spectrum is (median of positive events \u2212 median of negative events) across all detectors, scaled to 1 in its own channel" + (m.af ? "; the AF spectrum is the Unstained sample\u2019s median in every detector, scaled to its maximum" : "") + "."));
          if (m.warnings.length) card.append(h("ul", { class: "fig-hint" }, m.warnings.map((w) => h("li", null, w))));
          if (m.af) {
            card.append(h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix" }, h("thead", null, h("tr", null, h("th", null, "FCS sample"), h("th", null, "Median AF abundance"))),
              h("tbody", null, state.tubes.map((q) => { const c = columnsOf(q); return h("tr", null, h("th", null, q.name), h("td", { style: "font-variant-numeric:tabular-nums" }, c.af ? f1(G.quantile(c.af, null, 0.5), 1) : "\u2013")); })))));
          }
        }
        card.append(h("p", { class: "fig-hint fcs-scope-line" }, "Scope: after the least-squares approach of Novo et al., Cytometry Part A 2013. Spectra come from your controls, so they are only as good as those controls; WLS uses fixed per-detector weights (a shot-noise-like model), not per-event noise. Unmixed values are abundances, not compensated intensities, and negative values are kept."));
        return card;
      }
      let qcBars = null;
      function renderQC() {
        qcHost.textContent = "";
        const t = activeTube();
        if (!t) return;
        fillQcChans();
        const view = state.qcView || "matrix";
        const viewBar = h("div", { class: "fcs-modelpills fcs-qcviews", role: "group", "aria-label": "QC view" });
        (MD.cur === "qc" ? [["rate", "Event Rate QC"], ["pair", "Pairwise Channel Matrix"], ["ssm", "Spillover Spreading (SSM)"]] : [["matrix", "Compensation Matrix"], ["ssm", "SSM Heatmap"], ["si", "Stain Index (SI) Table"], ["pair", "N\u00d7N Pairwise Matrix"], ["rate", "Event Rate Time QC"], ["align", "Batch Alignment"]]).forEach(([k, label]) => {
          const b = h("button", { type: "button", class: "fcs-pill" + (k === view ? " is-on" : ""), "aria-pressed": k === view ? "true" : "false" }, label);
          b.addEventListener("click", () => { state.qcView = k; renderQC(); renderComp(); });
          viewBar.appendChild(b);
        });
        qcHost.appendChild(viewBar);
        if (view === "matrix") { qcHost.appendChild(matrixCard()); qcHost.appendChild(unmixCard()); return; }
        if (view === "si") { qcHost.appendChild(stainIndexCard(t)); return; }
        if (view === "align") { qcHost.appendChild(alignCard()); return; }
        const pw = view === "pair" ? pairwiseSvg(t) : null;
        qcPairSvg = pw;
        const pairBar = F.exportBar(() => qcPairSvg, "fcs-pairwise-matrix", []);
        if (view === "pair") qcHost.appendChild(h("div", { class: "card fcs-qc-card" }, h("h3", null, "N \u00d7 N pairwise channel matrix"),
          h("p", { class: "fig-hint" }, "Histograms on the diagonal and pseudocolour density off it, for " + t.name + " (" + (state.activeGate ? (state.gates.find((q) => q.id === state.activeGate) || {}).name : "all events") + "). Pick up to 6 channels in the panel on the left; use it to spot channel pairs that correlate through spillover."),
          pw ? h("div", { class: "fig-stage" }, pw) : h("p", { class: "hint" }, "Tick at least two channels."), pw ? pairBar : null,
          h("details", { class: "fig-hint fcs-scope", open: window.innerWidth >= 640 ? "open" : null }, h("summary", null, XK.ui.glyph("info", 14), h("span", null, "Scope and limits")),
            h("span", { class: "fcs-scope-text" }, "Scope: an overview of at most 2,500 drawn events per panel, with density from every event of the population. It shows relationships by eye and does not estimate spillover; use the Compensation panel for that."))));
        const ssmHost = h("div", { class: "card fcs-qc-card" }, h("h3", null, "Spillover and SSM heatmap"));
        if (state.ssm) {
          const hv = ssmHeatSvg(state.ssm);
          ssmHost.append(h("div", { class: "fig-stage" }, hv), F.exportBar(() => hv, "fcs-ssm-heatmap", []),
            h("p", { class: "fig-hint" }, "Spillover Spreading Matrix after Nguyen et al., Cytometry Part A 2013 (doi:10.1002/cyto.a.22251): row = stain, column = detector; darker cells mean more spreading error. Computed on " + (state.ssm.compensated ? "compensated" : "uncompensated") + " single-stain controls."));
        } else ssmHost.append(h("p", { class: "fig-hint" }, "Tag two or more FCS samples as Single-Stain controls, choose each stained channel, then use Compensation panel \u2192 Spillover Spreading (SSM) \u2192 Compute. The heatmap appears here."));
        if (view === "ssm") qcHost.appendChild(ssmHost);
        if (view !== "rate") return;
        const er = eventRateSvg();
        const erHost = h("div", { class: "card fcs-qc-card" }, h("h3", null, "Event-rate time QC"));
        if (er) erHost.append(h("div", { class: "fig-stage" }, er), F.exportBar(() => er, "fcs-event-rate", []),
          h("p", { class: "fig-hint" }, "Events per second in 50 equal time bins for every FCS sample. Red rings mark bins flagged by the rolling-window MAD scan below. Time is in seconds from $TIMESTEP when the file gives it."));
        else erHost.append(h("p", { class: "fig-hint" }, "None of the loaded FCS samples has a Time channel."));
        if (er) erHost.append(autoTimeQcBlock());
        qcHost.appendChild(erHost);
      }
      /** Auto Time-QC summary: flagged time segments per sample (rolling-window MAD) and the one-click clean-up. */
      function autoTimeQcBlock() {
        const rows = [];
        state.tubes.forEach((q) => {
          const a = anomalyOf(q);
          if (!a) return;
          const step = q.ds.timeStep > 0 ? q.ds.timeStep : 1, t0 = a.lo;
          if (!a.segments.length) rows.push(h("tr", null, h("th", null, q.name), h("td", null, "steady"), h("td", null, "\u2013")));
          else a.segments.forEach((sg, k) => rows.push(h("tr", null, k ? h("th", null, "") : h("th", null, q.name), h("td", { style: "font-variant-numeric:tabular-nums" }, f1((sg.t0 - t0) * step, 1) + " \u2013 " + f1((sg.t1 - t0) * step, 1) + " s"), h("td", null, sg.reasons.join(", ")))));
        });
        const t = activeTube(), a = t ? anomalyOf(t) : null;
        const clean = btn("Clean Time Anomalies (Auto-Gate)", () => { if (cleanTimeAnomalies()) { state.tab = "plot"; applyTab(); draw(); } }, "btn-primary", "Add a Time QC gate to the active sample that keeps only its steady stretches");
        clean.disabled = !a || !a.flag || !a.clean.length;
        return h("div", { class: "fcs-autoqc" }, h("h4", { class: "fcs-pop-h" }, "Auto Time-QC"),
          rows.length ? h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix" }, h("thead", null, h("tr", null, h("th", null, "FCS sample"), h("th", null, "Flagged segment"), h("th", null, "Why"))), h("tbody", null, rows))) : h("p", { class: "fig-hint" }, "No sample has enough events for the scan."),
          h("p", { class: "tally-actions" }, clean),
          h("p", { class: "fig-hint fcs-scope-line" }, "Scope: for the event rate and the median of every fluorescence channel, a window of 11 bins gives a rolling median and scaled MAD (1.4826 \u00d7 MAD). A bin is flagged when it leaves its window by more than 5 scaled MADs (a transient such as a clog or bubble; a channel median must do so in two neighbouring bins), or when the window median sits more than 5 typical-noise units from the run median (a drift or step). It is a screen for unsteady acquisition, not a diagnosis."));
      }

      // ---------- Figure Studio ----------
      const FIG = XK.fcsFigure;
      state.studio = { layout: "strip", mm: 175, rows: 1, cols: 0, gap: 8, byGroup: true, table: false, panelType: "density", letters: true, stats: true, median: false, marker: true, pop: undefined, zoom: "fit", full: false };
      let studioSvg = null;
      const studioHost = h("div", { class: "fcs-studio" });
      const paperHost = h("div", { class: "fcs-paper" });
      const legendBox = h("div", { class: "card fcs-legend-card" });
      const axisSpec = (col, c, sp) => {
        const v = G.axisView(col, sp.kind, sp.cof, c.range);
        return { sp, f: G.transformFn(sp.kind, sp.cof), lo: v[0], hi: v[1], ticks: G.axisTicks(sp.kind, sp.cof, v[0], v[1]) };
      };
      const specMatches = (a, b) => FIG.sameSpec(a || null, b || null);
      /** Parent-population panel spec for one gate-hierarchy node of the active sample. */
      function nodePanel(t, node) {
        const gs = node.gateIds.map((id) => state.gates.find((q) => q.id === id)).filter(Boolean);
        const first = gs[0], hist = first.type === "interval" || first.type === "time";
        const pm = state.mode;
        return { t, parentGate: node.parentGate, x: node.x, y: node.y, tx: node.tx, ty: node.ty, hist, gates: gs, mode: hist ? "hist" : (["pseudocolor", "contour", "filled", "zebra", "kde"].includes(pm) ? pm : "pseudocolor"),
          title: node.parentGate ? (state.gates.find((q) => q.id === node.parentGate) || {}).name || "Population" : "All events" };
      }
      function drawPanel(root, p, r, ctx) {
        const fs = ctx.fs, ml = Math.round(fs * 3.9), mb = Math.round(fs * 3.4), mt = Math.round(fs * 1.9), mr = 6;
        const box = { l: r.x + ml, t: r.y + mt, w: r.w - ml - mr, h: r.h - mt - mb };
        const g = sv("g", { class: "fcs-panel" });
        root.appendChild(g);
        const t = p.t, cols = columnsOf(t).columns;
        const xi = chanIndex(t.ds, p.x), yi = p.y ? chanIndex(t.ds, p.y) : -1;
        const label = (c) => (ctx.marker ? FIG.axisLabel(c) : c.name);
        if (p.title) {
          const room = Math.max(6, Math.floor((r.w - fs * 2.4) / (fs * 0.56)));
          const tt = p.title.length > room ? p.title.slice(0, room - 1) + "\u2026" : p.title;
          g.appendChild(sv("text", { x: r.x + r.w / 2, y: r.y + fs * 1.15, "text-anchor": "middle", "font-size": fs, "font-weight": 700, fill: "#111" }, tt));
        }
        if (ctx.letters) g.appendChild(sv("text", { x: r.x + 1, y: r.y + fs * 1.15, "font-size": fs * 1.35, "font-weight": 700, fill: "#111" }, FIG.panelLetter(ctx.index)));
        const hist = p.hist || p.mode === "hist";
        if (xi < 0 || (!hist && yi < 0)) { g.appendChild(sv("text", { x: box.l + box.w / 2, y: box.t + box.h / 2, "text-anchor": "middle", "font-size": fs, fill: "#666" }, "channel not in this sample")); return; }
        const cx = t.ds.channels[xi], cy = yi >= 0 ? t.ds.channels[yi] : null;
        const ax = p.ax || axisSpec(cols[xi], cx, p.tx || spec(cx));
        const ay = hist ? { lo: 0, hi: 105, ticks: [0, 50, 100].map((v) => ({ pos: v, major: true, text: String(v) })) } : (p.ay || axisSpec(cols[yi], cy, p.ty || spec(cy)));
        const X = (v) => box.l + ((v - ax.lo) / (ax.hi - ax.lo)) * box.w, Y = (v) => box.t + box.h - ((v - ay.lo) / (ay.hi - ay.lo)) * box.h;
        g.appendChild(sv("rect", { x: box.l, y: box.t, width: box.w, height: box.h, fill: "#fff", stroke: "#1a1a1a", "stroke-width": 0.8 }));
        const mask = p.parentGate ? popMask(t, p.parentGate) : null;
        if (hist) {
          const hs = FIG.modal(G.histogram(cols[xi], mask, ax.f, ax.lo, ax.hi, 100, "mode"));
          const d = Array.from(hs).map((v, k) => (k ? "L" : "M") + (box.l + ((k + 0.5) / 100) * box.w).toFixed(1) + "," + Y(v).toFixed(1)).join("");
          g.appendChild(sv("path", { d: d + "L" + (box.l + box.w) + "," + Y(0) + "L" + box.l + "," + Y(0) + "Z", fill: "#2b6cb0", "fill-opacity": 0.25, stroke: "#2b6cb0", "stroke-width": 1 }));
        } else {
          const idx = G.subsampleIndices(t.ds.count, 6000), xs = [], ys = [], ex = [], ey = [];
          for (let e = 0; e < t.ds.count; e++) {
            if (mask && !mask[e]) continue;
            const a = ax.f(cols[xi][e]), b = ay.f(cols[yi][e]);
            if (a >= ax.lo && a <= ax.hi && b >= ay.lo && b <= ay.hi) { ex.push(a); ey.push(b); }
          }
          for (let k = 0; k < idx.length; k++) {
            const e = idx[k];
            if (mask && !mask[e]) continue;
            const a = ax.f(cols[xi][e]), b = ay.f(cols[yi][e]);
            if (a >= ax.lo && a <= ax.hi && b >= ay.lo && b <= ay.hi) { xs.push(a); ys.push(b); }
          }
          const dens = G.kdeGrid(ex, ey, ax.lo, ax.hi, ay.lo, ay.hi, KDE_BINS, KDE_BINS);
          if (dens.max > 0) paintDensity(g, { mode: p.mode, xs, ys, dens, ax, ay, X, Y, box, pt: 1.3 });
        }
        // axes
        const gf = fs - 1.3;
        for (const tk of ax.ticks) {
          const x = X(tk.pos);
          g.appendChild(sv("line", { x1: x, x2: x, y1: box.t + box.h, y2: box.t + box.h + (tk.major ? 3.5 : 2), stroke: "#1a1a1a", "stroke-width": 0.7 }));
          if (tk.major) tickLabel(g, tk, x, box.t + box.h + gf + 4, "middle", gf);
        }
        for (const tk of ay.ticks) {
          const y = Y(tk.pos);
          g.appendChild(sv("line", { x1: box.l - (tk.major ? 3.5 : 2), x2: box.l, y1: y, y2: y, stroke: "#1a1a1a", "stroke-width": 0.7 }));
          if (tk.major) tickLabel(g, tk, box.l - 5, y + gf * 0.35, "end", gf);
        }
        g.appendChild(sv("text", { x: box.l + box.w / 2, y: r.y + r.h - 2, "text-anchor": "middle", "font-size": fs, fill: "#111" }, label(cx)));
        g.appendChild(sv("text", { x: r.x + fs * 0.9, y: box.t + box.h / 2, "text-anchor": "middle", "font-size": fs, fill: "#111", transform: "rotate(-90 " + (r.x + fs * 0.9) + " " + (box.t + box.h / 2) + ")" }, hist ? "% of max" : label(cy)));
        // gates with their statistics
        const masks = masksFor(t), mi = ctx.mfi >= 0 ? ctx.mfi : -1;
        const stat = (q) => {
          const m = masks.get(q.id);
          const pc = m && m.parentCount ? (m.count / m.parentCount) * 100 : NaN;
          const lines = [];
          if (ctx.stats) lines.push(q.name + " " + (isFinite(pc) ? (pc >= 99.995 ? "100" : pc.toFixed(1)) : "n/a") + "%");
          if (ctx.median && mi >= 0 && m) { const cs = G.channelStats(cols[mi], m.mask); lines.push("Median " + f1(cs.median, 0)); }
          return lines;
        };
        const put = (lines, x, y, anchor, col) => {
          const lf = fs - 1.5, lh = fs - 0.5;
          // keep the label block inside the plot box so it never reaches the panel title row
          const maxY = box.t + box.h - 3 - (lines.length - 1) * lh;
          const ty = Math.max(box.t + lf + 2, Math.min(y, maxY));
          lines.forEach((ln, k) => {
            const est = ln.length * lf * 0.56;
            let tx = x;
            if (anchor === "start") tx = Math.max(box.l + 2, Math.min(x, box.l + box.w - est - 2)); else tx = Math.min(box.l + box.w - 2, Math.max(x, box.l + est + 2));
            const bx = anchor === "start" ? tx - 2 : tx - est - 2;
            // white pill behind the label so it never clashes with points or neighbouring gates
            g.appendChild(sv("rect", { x: bx, y: ty + k * lh - lf + 0.5, width: est + 4, height: lf + 2, rx: 2, fill: "#fff", "fill-opacity": 0.82 }));
            g.appendChild(sv("text", { x: tx, y: ty + k * lh, "text-anchor": anchor, "font-size": lf, fill: col, style: "paint-order:stroke;stroke:#fff;stroke-width:2.2px;stroke-linejoin:round" }, ln));
          });
        };
        const drawn = new Set();
        for (const q of p.gates) {
          if (!hist && q.y !== p.y) continue;
          if (!specMatches(q.tx, p.tx || spec(cx)) || (!hist && q.ty && !specMatches(q.ty, p.ty || spec(cy)))) continue;
          const col = q.color || "#111111", st = { stroke: col, "stroke-width": 1.1, fill: col, "fill-opacity": 0.05 };
          let lx = 0, ly = 0, anchor = "start";
          if (q.type === "rect") { g.appendChild(sv("rect", Object.assign({ x: X(q.rect.x0), y: Y(q.rect.y1), width: X(q.rect.x1) - X(q.rect.x0), height: Y(q.rect.y0) - Y(q.rect.y1) }, st))); lx = X(q.rect.x0) + 2; ly = Y(q.rect.y1) + fs; }
          else if (q.type === "poly") { g.appendChild(sv("polygon", Object.assign({ points: q.poly.map((pt) => X(pt[0]).toFixed(1) + "," + Y(pt[1]).toFixed(1)).join(" ") }, st))); const top = q.poly.reduce((a, b) => (b[1] > a[1] ? b : a)); lx = X(top[0]); ly = Y(top[1]) - 3; }
          else if (q.type === "interval" || q.type === "time") { g.appendChild(sv("rect", Object.assign({ x: X(q.interval.lo), y: box.t + 2, width: Math.max(1, X(q.interval.hi) - X(q.interval.lo)), height: box.h - 2 }, st))); lx = X(q.interval.lo) + 2; ly = box.t + fs + 2; }
          else if (q.type === "ellipse") { const ring = G.ellipsePolygon(q.ellipse, 72); g.appendChild(sv("polygon", Object.assign({ points: ring.map((pt) => X(pt[0]).toFixed(1) + "," + Y(pt[1]).toFixed(1)).join(" ") }, st))); const top = ring.reduce((a, b) => (b[1] > a[1] ? b : a)); lx = X(top[0]); ly = Y(top[1]) - 3; }
          else if (q.type === "quad") {
            const key = q.parent + "|" + q.quad.sx + "|" + q.quad.sy;
            if (!drawn.has(key)) {
              drawn.add(key);
              G.quadRays(q.quad).forEach((r) => {
                const e = G.rayToBox(q.quad.sx, q.quad.sy, r[0], r[1], ax.lo, ax.hi, ay.lo, ay.hi);
                g.appendChild(sv("line", { x1: X(q.quad.sx), y1: Y(q.quad.sy), x2: X(e[0]), y2: Y(e[1]), stroke: col, "stroke-width": 1.1 }));
              });
            }
            const n = q.quad.q, left = n === 1 || n === 4, top = n === 1 || n === 2;
            anchor = left ? "start" : "end"; lx = left ? box.l + 3 : box.l + box.w - 3; ly = top ? box.t + fs : box.t + box.h - 4 - (stat(q).length - 1) * (fs - 0.5);
          } else continue;
          put(stat(q), lx, ly, anchor, "#111");
        }
      }
      function arrowHead(root, x, y) { root.appendChild(sv("path", { d: "M" + (x - 5) + "," + (y - 3.5) + "L" + x + "," + y + "L" + (x - 5) + "," + (y + 3.5), fill: "none", stroke: "#555", "stroke-width": 1 })); }

      /** Build the figure for the current Studio settings. Returns {svg, info, note} or {empty}. */
      function buildFigure() {
        const S = state.studio, t = activeTube();
        const fs = 9.3;
        let L, panels = [], note = "", samples = [t];
        if (S.layout === "strip" || S.layout === "tree") {
          const nodes = S.layout === "strip" ? FIG.stripNodes(state.gates, state.activeGate) : FIG.panelNodes(state.gates);
          if (!nodes.length) return { empty: "Draw at least one gate in Gate & Plot (or use Auto Gates), then come back: the Studio lays your gating hierarchy out as a figure." };
          L = S.layout === "strip" ? FIG.stripLayout(nodes.length, S.mm) : FIG.treeLayout(nodes, S.mm);
          panels = nodes.map((n) => nodePanel(t, n));
        } else {
          const cx = chanOf(state.xName), cy = chanOf(state.yName);
          if (!cx || (!cy && S.panelType === "density")) return { empty: "Choose X and Y channels in Gate & Plot first." };
          samples = state.tubes.filter((q) => chanIndex(q.ds, cx.name) >= 0 && (S.panelType === "hist" || chanIndex(q.ds, cy.name) >= 0));
          const condOf = (q) => q.group || (q.tags && q.tags.Group) || "";
          // Keep samples of one condition side by side (stable within a condition).
          if (S.byGroup) samples = samples.map((q, i) => [q, i]).sort((a, b) => (condOf(a[0]) < condOf(b[0]) ? -1 : condOf(a[0]) > condOf(b[0]) ? 1 : a[1] - b[1])).map((x) => x[0]);
          if (!samples.length) return { empty: "No loaded FCS sample has the selected channels." };
          const popId = S.pop === undefined ? state.activeGate : (S.pop || null);
          const hist = S.panelType === "hist";
          const t0 = samples.includes(t) ? t : samples[0];
          const c0 = columnsOf(t0).columns;
          const ax = axisSpec(c0[chanIndex(t0.ds, cx.name)], t0.ds.channels[chanIndex(t0.ds, cx.name)], spec(cx));
          const ay = hist ? null : axisSpec(c0[chanIndex(t0.ds, cy.name)], t0.ds.channels[chanIndex(t0.ds, cy.name)], spec(cy));
          const gs = state.gates.filter((q) => (q.parent || null) === popId && q.type !== "bool" && q.x === cx.name && (hist ? (q.type === "interval" || q.type === "time") : q.y === (cy && cy.name)));
          const mode = hist ? "hist" : (["pseudocolor", "contour", "filled", "zebra", "kde"].includes(state.mode) ? state.mode : "pseudocolor");
          const popName = popId ? (state.gates.find((q) => q.id === popId) || {}).name : "All events";
          L = FIG.matrixLayout(samples.length, S.rows, S.mm, { cols: S.cols, gap: S.gap });
          panels = samples.map((q) => ({ t: q, parentGate: popId, x: cx.name, y: hist ? null : cy.name, tx: spec(cx), ty: hist ? null : spec(cy), ax, ay, hist, gates: gs, mode, title: q.name + (q.group || (q.tags && q.tags.Group) ? " (" + (q.group || q.tags.Group) + ")" : "") }));
          if (L.cellW < 90) note = "Panels are narrow at this width: choose a wider print width or 2 rows.";
          void popName;
        }
        const Wd = L.width, Ht = Math.ceil(L.height + 6);
        const svg = sv("svg", { xmlns: NS, width: S.mm + "mm", height: (Ht / FIG.MM).toFixed(2) + "mm", viewBox: "0 0 " + Wd + " " + Ht, role: "img", "font-family": "Arial, Helvetica, sans-serif", class: "fcs-plot fcs-figure" });
        svg.appendChild(sv("rect", { width: Wd, height: Ht, fill: "#ffffff" }));
        const body = sv("g", { transform: "translate(0,3)" });
        svg.appendChild(body);
        const mfi = state.mfi ? chanIndex(t.ds, state.mfi) : -1;
        L.connectors.forEach((c) => {
          if (c.type === "arrow") { body.appendChild(sv("line", { x1: c.x1, x2: c.x2 - 5, y1: c.y, y2: c.y, stroke: "#555", "stroke-width": 1 })); arrowHead(body, c.x2, c.y); }
          else { body.appendChild(sv("path", { d: c.d, fill: "none", stroke: "#555", "stroke-width": 1 })); arrowHead(body, c.arrow.x, c.arrow.y); }
        });
        panels.forEach((p, i) => {
          const pm = Object.assign({}, p);
          drawPanel(body, pm, L.panels[i], { fs, index: i, letters: S.letters, stats: S.stats, median: S.median, marker: S.marker, mfi: pm.t === t ? mfi : (state.mfi ? chanIndex(pm.t.ds, state.mfi) : -1) });
        });
        // facts for the legend
        const chanSet = [], tfSet = [], gateInfo = [], seenG = new Set();
        panels.forEach((p) => {
          [p.x, p.y].forEach((n) => { if (!n) return; const c = p.t.ds.channels.find((q) => q.name === n); if (c) { const lb = S.marker ? FIG.axisLabel(c) : c.name; if (!chanSet.includes(lb)) chanSet.push(lb); } });
          [[p.x, p.tx], [p.y, p.ty]].forEach(([n, sp]) => { if (!n) return; const c = p.t.ds.channels.find((q) => q.name === n); const s2 = sp || (c ? spec(c) : null); if (!c || !s2) return; const txt = c.name + " " + (s2.kind === "asinh" ? "asinh(x / " + s2.cof + ")" : s2.kind === "biex" ? "biexponential (Neg-Width W = " + (+s2.cof).toFixed(2) + ")" : s2.kind === "log10" ? "log10" : "linear"); if (!tfSet.includes(txt)) tfSet.push(txt); });
          const mk = masksFor(p.t);
          p.gates.forEach((q) => { if (seenG.has(q.id)) return; seenG.add(q.id); const m = mk.get(q.id); const par = q.parent ? (state.gates.find((x) => x.id === q.parent) || {}).name : "all events"; gateInfo.push({ name: q.name, parent: par, pctParent: m && m.parentCount ? (m.count / m.parentCount) * 100 : NaN, events: m ? m.count : 0 }); });
        });
        const cmx = compMatrix(t);
        const info = { layout: S.layout, widthMm: S.mm, panels: panels.length, samples: samples.map((q) => ({ name: q.name, events: q.ds.count })), gates: gateInfo, channels: chanSet, transforms: tfSet,
          compensation: state.comp && cmx && columnsOf(t).applied ? (state.compSource === "embedded" ? "the spillover matrix stored in each file ($SPILLOVER) was applied to the linear values" : "an imported, single-stain-derived or panel-view matrix was applied to the linear values") : "none applied (raw detector values)",
          modal: panels.some((p) => p.hist), stats: { pct: S.stats, median: S.median }, mfiChannel: state.mfi, software: "Xook (xook.uk)" };
        return { svg, info, note };
      }

      const studioZoomLbl = h("span", { class: "fcs-zoomlbl" });
      function applyZoom() {
        const S = state.studio, inner = paperHost.firstChild;
        if (!inner) return;
        const W0 = FIG.widthPx(S.mm);
        inner.style.width = S.zoom === "fit" ? "100%" : Math.round(W0 * S.zoom) + "px";
        // The label always shows the effective scale; "Fit" is a button, not a second readout.
        const eff = S.zoom === "fit" ? (inner.getBoundingClientRect().width || W0) / W0 : S.zoom;
        studioZoomLbl.textContent = Math.round(eff * 100) + "%";
        studioHost.classList.toggle("is-full", S.full);
      }
      const gl = (n) => XK.ui.glyph(n, 14);
      const zbtn = (label, fn, title, icon) => { const b = h("button", { type: "button", class: "btn", title: title || null, "aria-label": title || label }, icon ? gl(icon) : null, label ? (icon ? h("span", { class: "fig-lbl" }, label) : label) : null); b.addEventListener("click", fn); return b; };
      const zoomBy = (k, lo, hi) => { const z = state.studio.zoom === "fit" ? 1 : state.studio.zoom; state.studio.zoom = Math.min(hi, Math.max(lo, +(z * k).toFixed(3))); applyZoom(); };
      const zoomStrip = h("div", { class: "fcs-zoom", role: "group", "aria-label": "Zoom" },
        h("div", { class: "fcs-zoom-strip" },
          zbtn("Fit", () => { state.studio.zoom = "fit"; applyZoom(); }, "Fit to width"),
          zbtn("", () => zoomBy(1 / 1.25, 0.25, 4), "Zoom out", "minus"), studioZoomLbl,
          zbtn("", () => zoomBy(1.25, 0.25, 4), "Zoom in", "plus")),
        zbtn("Fullscreen", () => { state.studio.full = !state.studio.full; applyZoom(); }, "Full-screen preview (Esc to leave)", "expand"));
      const figCaption = () => { const t = activeTube(); return (legendPlain || "").trim() + (t ? "" : ""); };
      /** A copy of the figure with the legend text set under it, for the PDF (text wraps at about 150 characters per line). */
      function captioned(svg, text) {
        const lines = [];
        String(text).split(/\n\s*\n/).forEach((para) => { let cur = ""; para.replace(/\s+/g, " ").trim().split(" ").forEach((w) => { if ((cur + " " + w).trim().length > 150) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim(); }); if (cur) lines.push(cur); lines.push(""); });
        const out = svg.cloneNode(true), vb = out.getAttribute("viewBox").split(/\s+/).map(Number), extra = 10 + lines.length * 9.5;
        out.setAttribute("viewBox", vb[0] + " " + vb[1] + " " + vb[2] + " " + (vb[3] + extra));
        const mm = parseFloat(out.getAttribute("height")); out.setAttribute("height", (mm * (vb[3] + extra) / vb[3]).toFixed(2) + "mm");
        const bg = out.querySelector("rect"); if (bg) bg.setAttribute("height", String(vb[3] + extra));
        lines.forEach((ln, i) => { if (ln) out.appendChild(sv("text", { x: 4, y: vb[3] + 12 + i * 9.5, "font-size": 7, fill: "#333", "font-family": "Arial, Helvetica, sans-serif" }, ln)); });
        return out;
      }
      const pdfBtn = btn("PDF", () => {
        if (!studioSvg) return;
        try { XK.data.download("fcs-figure.pdf", XK.pdfSvg.toPDF(captioned(studioSvg, figCaption())), "application/pdf"); } catch (e) { toast("Could not write the PDF: " + e.message); }
      }, "", "Vector PDF: page size follows the figure, legend text is set under it");
      const pptxBtn = btn(".pptx slide", async () => {
        if (!studioSvg) return;
        try {
          const blob = await XK.plot.svgToPNG(studioSvg, 300 / 96), buf = new Uint8Array(await blob.arrayBuffer());
          const w = parseFloat(studioSvg.getAttribute("width")), h2 = parseFloat(studioSvg.getAttribute("height")), t = activeTube();
          let table = null;
          if (state.studio.table) {
            const rows = computeRows().filter((r) => !t || r.sample === t.name).slice(0, 14), mfiC = chanOf(state.mfi);
            table = [["Gate", "Events", "% of Parent", "% of Total", mfiC ? "MFI (" + (mfiC.label || mfiC.name) + ")" : "MFI"]].concat(rows.map((r) => [r.gate, Math.round(r.events).toLocaleString("en-US"), pctTxt(r.pctParent), pctTxt(r.pctTotal), isFinite(r.median) ? String(Math.round(r.median)) : ""]));
          }
          XK.data.download("fcs-figure.pptx", XK.pptx.build({ title: "FCS gating figure" + (t ? ": " + t.name : ""), caption: figCaption(), png: buf, pngW: w, pngH: h2, table, alt: "Flow cytometry figure" }), "application/vnd.openxmlformats-officedocument.presentationml.presentation");
        } catch (e) { toast("Could not write the slide: " + e.message); }
      }, "", "Editable widescreen slide: title, caption and stats table are native, the figure is a 300 dpi picture");
      const studioBar = F.exportBar(() => studioSvg, "fcs-figure", [pdfBtn, pptxBtn], { toolbar: { center: zoomStrip }, pinLabel: "+ Pin to Tray" });
      const legendBody = h("div", { class: "fcs-legend-text" });
      let legendPlain = "";
      const studioHead = h("div", { class: "fcs-studio-head" }, studioBar);
      const copyLegend = btn("Copy Legend", async () => {
        try { await navigator.clipboard.writeText(legendPlain); toast("Legend copied"); } catch (e) { toast("Could not copy: select the legend text instead"); }
      }, "btn-primary");
      legendBox.append(h("h3", null, "MIFlowCyt methods and figure legend"), legendBody, h("p", { class: "tally-actions" }, copyLegend),
        h("p", { class: "fig-hint" }, "Generated from the files and settings on screen. Square brackets mark what an FCS file cannot tell Xook; fill them in before you submit."));
      studioHost.append(studioHead, paperHost, legendBox);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.studio.full) { state.studio.full = false; applyZoom(); } });
      function renderStudio() {
        stage.textContent = "";
        (composer.open ? composer.body : stage).appendChild(studioHost);
        paperHost.textContent = "";
        studioSvg = null;
        let res;
        try { res = buildFigure(); } catch (e) { res = { empty: "Could not build this figure: " + e.message }; }
        if (res.empty) { paperHost.appendChild(h("div", { class: "fcs-paper-inner" }, h("p", { class: "hint" }, res.empty))); legendBody.textContent = ""; legendPlain = ""; applyZoom(); return; }
        studioSvg = res.svg;
        paperHost.appendChild(h("div", { class: "fcs-paper-inner" }, res.svg));
        legendPlain = FIG.legend(res.info);
        legendBody.textContent = "";
        legendPlain.split("\n\n").forEach((para) => legendBody.appendChild(h("p", null, para)));
        if (res.note) legendBody.appendChild(h("p", { class: "fig-hint" }, res.note));
        applyZoom();
      }
      const studioChanged = () => { if (state.tab === "studio") renderStudio(); };
      const layoutCards = h("div", { class: "fcs-layoutcards", role: "group", "aria-label": "Figure layout" });
      const LAYOUTS = [
        ["strip", "Sequential Gating Strip", "All Events \u2192 Cells \u2192 Singlets \u2192 Target", [["rect", { x: 1, y: 6, width: 6, height: 6 }], ["rect", { x: 9, y: 6, width: 6, height: 6 }], ["rect", { x: 17, y: 6, width: 6, height: 6 }], ["path", { d: "M7.5 9H8.8M15.5 9H16.8" }]]],
        ["tree", "Hierarchical Gating Tree", "Branches with connector lines", [["rect", { x: 1, y: 8, width: 6, height: 6 }], ["rect", { x: 16, y: 2, width: 6, height: 6 }], ["rect", { x: 16, y: 14, width: 6, height: 6 }], ["path", { d: "M7 11H11V5H16M11 11V17H16" }]]],
        ["matrix", "Synchronized Sample Matrix", "1\u00d7N or 2\u00d7N, locked axes", [["rect", { x: 1, y: 2, width: 6, height: 6 }], ["rect", { x: 9, y: 2, width: 6, height: 6 }], ["rect", { x: 17, y: 2, width: 6, height: 6 }], ["rect", { x: 1, y: 11, width: 6, height: 6 }], ["rect", { x: 9, y: 11, width: 6, height: 6 }], ["rect", { x: 17, y: 11, width: 6, height: 6 }]]],
      ];
      const layoutBtns = LAYOUTS.map(([k, name, desc, shapes]) => {
        const ic = sv("svg", { viewBox: "0 0 24 22", width: 36, height: 30, "aria-hidden": "true", focusable: "false", fill: "none", stroke: "currentColor", "stroke-width": 1.2 });
        shapes.forEach(([tag, a]) => ic.appendChild(sv(tag, a)));
        const b = h("button", { type: "button", class: "fcs-layoutcard", "data-layout": k }, ic, h("span", { class: "fcs-lc-text" }, h("b", null, name), h("small", null, desc)));
        b.addEventListener("click", () => { state.studio.layout = k; syncStudioControls(); studioChanged(); });
        layoutCards.appendChild(b);
        return [k, b];
      });
      const widthRow = h("div", { class: "fcs-pills fcs-widths", role: "group", "aria-label": "Print width" });
      const widthBtns = FIG.WIDTHS.map((w) => {
        const b = h("button", { type: "button", class: "fcs-pill" }, h("span", null, w.label));
        b.addEventListener("click", () => { state.studio.mm = w.mm; syncStudioControls(); studioChanged(); });
        widthRow.appendChild(b);
        return [w.mm, b];
      });
      const rowsSel = sel("1", [{ value: "1", label: "1 \u00d7 N (one row)" }, { value: "2", label: "2 \u00d7 N (two rows)" }], () => { state.studio.rows = Number(rowsSel.value); studioChanged(); });
      const ptypeSel = sel("density", [{ value: "density", label: "2D density (X and Y channels)" }, { value: "hist", label: "Histogram, modal 100% (X channel)" }], () => { state.studio.panelType = ptypeSel.value; studioChanged(); });
      const popSel = sel("", [{ value: "", label: "All events" }], () => { state.studio.pop = popSel.value; studioChanged(); });
      const colsSel = sel("0", [{ value: "0", label: "Automatic" }].concat([1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: n + (n === 1 ? " column" : " columns") }))), () => { state.studio.cols = Number(colsSel.value); studioChanged(); });
      const gapSl = F.slider("Panel spacing", { min: 4, max: 24, step: 2, value: 8, format: (v) => v + " px", onChange: (v) => { state.studio.gap = v; studioChanged(); } });
      const matrixFields = h("div", { class: "fcs-opts1" }, F.field("Matrix rows", rowsSel), F.field("Columns", colsSel), gapSl.el, F.field("Panel type", ptypeSel), F.field("Population shown", popSel));
      const chk = (label, key) => F.checkbox(label, state.studio[key], (e) => { state.studio[key] = e.target.checked; studioChanged(); });
      const studioPane = h("section", { class: "card fcs-pane fcs-studio-pane", role: "tabpanel" }, h("h3", null, "Figure Studio"), layoutCards, matrixFields,
        h("p", { class: "fcs-pill-title" }, "Print width"), widthRow,
        h("div", { class: "fig-checks" }, chk("Marker (Fluorochrome) axis labels", "marker"), chk("Gate name + % parent", "stats"), chk("Median MFI of gate", "median"), chk("Panel letters A, B, C\u2026", "letters"), chk("Group samples by condition", "byGroup"), chk("Include stats table in .pptx slide", "table")),
        h("p", { class: "fig-hint" }, "Strip and tree use the active FCS sample and the gates you drew; the matrix uses every loaded sample with the X and Y channels, scales and gates of Gate & Plot. 2D panels follow the 2D plot pill you picked there."));
      studioPane.querySelectorAll("input").forEach((i) => i.setAttribute("data-no-remember", "1"));
      function syncStudioControls() {
        const S = state.studio;
        layoutBtns.forEach(([k, b]) => { b.classList.toggle("is-on", S.layout === k); b.setAttribute("aria-pressed", S.layout === k ? "true" : "false"); });
        widthBtns.forEach(([mm, b]) => { b.classList.toggle("is-on", S.mm === mm); b.setAttribute("aria-pressed", S.mm === mm ? "true" : "false"); });
        matrixFields.hidden = S.layout !== "matrix"; colsSel.value = String(S.cols || 0);
        setOptions(popSel, [{ value: "", label: "All events" }].concat(state.gates.filter((q) => q.type !== "bool").map((q) => ({ value: q.id, label: q.name }))), S.pop === undefined ? (state.activeGate || "") : S.pop);
      }

      // ---------- frame ----------
      // The five demos are equal secondary buttons in a regular grid; the only primary button is the real upload.
      const demoRow = h("div", { class: "fcs-demos-wrap" }, h("p", { class: "fcs-demos-lead" }, "Or try a demo:"),
        h("div", { class: "fcs-demos" }, btn("Multicolor", () => loadDemo("quick"), "btn-secondary"), btn("PBMC + FMO", () => loadDemo("pbmc"), "btn-secondary"),
          btn("Annexin V / PI", () => loadDemo("apoptosis"), "btn-secondary"), btn("Cell Cycle", () => loadDemo("cycle"), "btn-secondary"),
          btn("CFSE Dilution", () => loadDemo("dye"), "btn-secondary")));
      // Five task-oriented workspaces. state.tab keeps the finer-grained id the rest of the tool uses
      // (plot and gates share the Gate & Plot workspace).
      const WS = [["gate", "Analyze & Gate", "plot"], ["qc", "QC & Compensation", "comp"], ["models", "Models & High-Dim", "fit"], ["studio", "Figure Studio", "studio"]];
      const WS_OF = { plot: "gate", gates: "gate", comp: "qc", fit: "models", cluster: "models", studio: "studio" };
      let shellSync = null, cohortSync = null, bstSync = null, styleSync = null;
      const composer = { open: false, body: null, side: null, home: null, prev: "plot" };
      const tabBar = h("div", { class: "fcs-tabs fcs-wsbar fcs-loaded-only", role: "tablist", "aria-label": "Workspace" });
      const tabBtns = {};
      // Three models behind one switcher: the two fits drive state.fit.mode, High-Dim is the SOM + UMAP view.
      const modelPills = [["cycle", "Cell Cycle (DNA)"], ["prolif", "Proliferation (CFSE)"], ["highdim", "High-Dim (UMAP + SOM)"]].map(([k, label]) => {
        const b = h("button", { type: "button", class: "fcs-pill", "aria-pressed": "false" }, h("span", null, label), icon("chevron", 14));
        b.addEventListener("click", () => { if (k === "highdim") { setFitMode("off"); state.tab = "cluster"; state.lastModel = "highdim"; applyTab(); draw(); } else { state.tab = "fit"; setFitMode(k); } });
        return [k, b];
      });
      const boolBox = h("div", { class: "fcs-boolbox" }, boolCard, h("h4", { class: "fcs-pop-h" }, "Gate template (.json)"), h("p", { class: "tally-actions" }, tplExport, tplImport, tplFile));
      const panes = {
        plot: h("section", { class: "fcs-pane-plot", role: "tabpanel", hidden: "hidden" }),
        comp: h("section", { class: "card fcs-pane", role: "tabpanel" }, compCard, tubeCard),
        gates: h("section", { class: "card fcs-pane fcs-pane-gates", role: "tabpanel" }, h("h3", null, "Gates ", tipOf("New gates are drawn inside the selected population (the arrow icon on a row). Click a gate on the plot to select and edit it; the layers icon turns on its backgate overlay.")), gateList,
          btn("+ Boolean / Templates", () => openModal("bool"), "fcs-more-btn", "Boolean gates and gate templates")),
        models: h("section", { class: "card fcs-pane fcs-models", role: "tabpanel" }, h("div", { class: "fcs-modelpills", role: "group", "aria-label": "Model" }, ...modelPills.map((m) => m[1]))),
        fit: h("section", { class: "card fcs-pane", role: "tabpanel" }, fitPane),
        cluster: h("section", { class: "card fcs-pane", role: "tabpanel" }, clPane),
        studio: studioPane,
      };
      function applyTab() {
        const ws = WS_OF[state.tab] || "gate";
        WS.forEach(([k]) => { const on = ws === k; tabBtns[k].setAttribute("aria-selected", on ? "true" : "false"); tabBtns[k].classList.toggle("is-on", on); });
        panes.plot.hidden = panes.gates.hidden = previewCard.hidden = ws !== "gate";
        sparkHost.hidden = ws !== "gate";
        panes.comp.hidden = false; panes.models.hidden = ws !== "models"; panes.fit.hidden = state.tab !== "fit"; panes.cluster.hidden = state.tab !== "cluster"; panes.studio.hidden = ws !== "studio";
        modelPills.forEach(([k, b]) => { const on = k === (state.tab === "cluster" ? "highdim" : state.fit.mode); b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
        WS.forEach(([k]) => root.classList.toggle("fcs-ws-" + k, ws === k));
        if (typeof clHost !== "undefined") renderCluster();
        if (shellSync) shellSync();
      }
      WS.forEach(([k, label, rep]) => {
        const b = h("button", { type: "button", role: "tab", class: "fcs-tab" }, label);
        b.addEventListener("click", () => {
          if (WS_OF[state.tab] === k) return;
          if (k !== "models" && state.fit.mode !== "off") setFitMode("off");
          if (k === "studio") { openModal("compose"); return; }
          if (k === "qc") { openModal("comp"); return; }
          if (k === "models" && MD.cur !== "models") { openModal("models"); return; }
          if (k === "models") { state.tab = state.lastModel === "highdim" ? "cluster" : "fit"; applyTab(); if (state.tab === "fit") setFitMode(state.lastModel || "cycle"); else draw(); return; }
          state.tab = rep; applyTab();
          if (k === "studio") syncStudioControls();
          draw();
        });
        tabBtns[k] = b; tabBar.appendChild(b);
      });
      // ---------- Active Population Preview (left rail): live counts and channel median bars ----------
      const pv = { name: h("span", { class: "fcs-pv-name" }, "All events"), ev: h("b", null, "\u2013"), par: h("b", null, "\u2013"), tot: h("b", null, "\u2013"), mfi: h("b", null, "\u2013"), bars: h("div", { class: "fcs-pv-bars" }), rows: new Map(), chanKey: "", last: "", at: 0, timer: 0 };
      const pvCell = (label, el) => h("div", { class: "fcs-pv-cell" }, el, h("span", null, label));
      const previewCard = h("section", { class: "card fcs-pane fcs-preview", "aria-label": "Active population preview" },
        h("h3", null, "Active Population Preview ", tipOf("Live numbers for the selected gate (or all events). Bars show each fluorescence channel\u2019s median on its own axis scale, from a fixed sample of up to 8,000 events, and move while you drag a gate; exact MFI values are in Batch statistics.")),
        pv.name, h("div", { class: "fcs-pv-stats" }, pvCell("Events", pv.ev), pvCell("% of Parent", pv.par), pvCell("% of Total", pv.tot), pvCell("MFI", pv.mfi)), pv.bars,
        h("p", { class: "fig-hint fcs-pv-note" }, "Medians of a fixed 8,000-event sample; exact values in Batch statistics."));
      const pvAxis = new Map();
      pvReady = true;
      function pvBuildBars(t, cols) {
        pv.bars.textContent = ""; pv.rows.clear();
        t.ds.channels.forEach((c, i) => {
          if (c.isScatter || c.isTime || c.synthetic) return;
          const fill = h("span", { class: "fcs-pv-fill" }), val = h("span", { class: "fcs-pv-val" }, "\u2013");
          const row = h("div", { class: "fcs-pv-row", title: c.label + ": median on the " + (spec(c).kind) + " axis" }, h("span", { class: "fcs-pv-lab" }, c.label.split(" \u00b7 ").pop()), h("span", { class: "fcs-pv-track" }, fill), val);
          pv.bars.appendChild(row); pv.rows.set(i, { fill, val, c });
        });
        if (!pv.rows.size) pv.bars.appendChild(h("p", { class: "fig-hint" }, "No fluorescence channels in this file."));
      }
      /** Fill the preview from a mask (null = every event); n and of are the exact counts. */
      function pvPaint(t, name, mask, n, of) {
        const cs = columnsOf(t), cols = cs.columns;
        pv.name.textContent = name;
        pv.ev.textContent = nfmt(n);
        pv.par.textContent = pctTxt(of ? (n / of) * 100 : NaN);
        pv.tot.textContent = pctTxt(t.ds.count ? (n / t.ds.count) * 100 : NaN);
        {
          const xi0 = chanIndex(t.ds, state.xName), vals = [];
          if (xi0 >= 0) { G.subsampleIndices(t.ds.count, 8000).forEach((e) => { if (!mask || mask[e]) vals.push(cols[xi0][e]); }); vals.sort((a, b) => a - b); }
          pv.mfi.textContent = vals.length ? nfmt(Math.round(vals[vals.length >> 1])) : "\u2013";
          pv.mfi.title = "Median of " + (state.xName || "the X channel") + " in this population";
        }
        const ck = t.id + "|" + cs.key;
        if (pv.chanKey !== ck) { pv.chanKey = ck; pvBuildBars(t, cols); }
        const idx = G.subsampleIndices(t.ds.count, 8000);
        pv.rows.forEach((r, i) => {
          const vals = []; const col = cols[i];
          for (let k = 0; k < idx.length; k++) { const e = idx[k]; if (!mask || mask[e]) vals.push(col[e]); }
          if (!vals.length) { r.fill.style.width = "0%"; r.val.textContent = "\u2013"; return; }
          const sorted = Float64Array.from(vals).sort(), h2 = sorted.length >> 1, med = sorted.length % 2 ? sorted[h2] : (sorted[h2 - 1] + sorted[h2]) / 2;
          const sp = spec(r.c), ak = ck + "|" + r.c.name + "|" + sp.kind + sp.cof;
          let ax = pvAxis.get(ak); if (!ax) { ax = axisFor(t, col, r.c); pvAxis.set(ak, ax); if (pvAxis.size > 400) pvAxis.delete(pvAxis.keys().next().value); }
          const frac = Math.max(0, Math.min(1, (ax.f(med) - ax.lo) / ((ax.hi - ax.lo) || 1)));
          r.fill.style.width = (frac * 100).toFixed(1) + "%"; r.val.textContent = fmtRaw(med);
        });
      }
      /** Preview of the selected gate; throttled to about ten updates a second, with a trailing update so the last position always lands. */
      function updatePreview() {
        const t = activeTube();
        if (!t || !state.tubes.length) { pv.last = ""; return; }
        const gid0 = state.selGate || state.activeGate, g = gid0 ? state.gates.find((q) => q.id === gid0) : null;
        const key = t.id + "|" + columnsOf(t).key + "|" + (g ? g.id : "") + "|" + JSON.stringify(state.gates) + "|" + JSON.stringify(g && g.ovr && g.ovr[t.id] || 0) + "|" + state.kind[state.mfi] + state.globalCof;
        if (key === pv.last) return;
        const run = () => {
          pv.timer = 0; pv.at = Date.now(); pv.last = key;
          const ms = masksFor(t), m = g ? ms.get(g.id) : null, pm = g && g.parent ? ms.get(g.parent) : null;
          if (g && !m) return;
          pvPaint(t, g ? g.name : "All events", m ? m.mask : null, m ? m.count : t.ds.count, g ? (pm ? pm.count : t.ds.count) : t.ds.count);
        };
        const wait = 90 - (Date.now() - pv.at);
        if (wait <= 0 && !pv.timer) run(); else if (!pv.timer) pv.timer = setTimeout(run, Math.max(10, wait));
      }
      // ---------- Quick Actions (left rail) ----------
      /** Re-apply the current gate hierarchy to every loaded sample through the template mapper and warn about unmapped channels. */
      function applyGatesToAll() {
        errorEl.textContent = "";
        if (!state.tubes.length) { errorEl.textContent = "Open an FCS sample first."; return; }
        if (!state.gates.length) { errorEl.textContent = "Draw a gate or click Auto Gates first; there is no gate template to apply."; return; }
        const keepActive = state.activeGate, keepSel = state.selGate;
        const base = state.gates.map((g) => { const c = Object.assign({}, g); delete c.ovr; if (c.thr && c.thr.per) c.thr = { axis: c.thr.axis, v: c.thr.v, id: c.thr.id, side: c.thr.side }; return c; });
        const had = state.gates.reduce((a, g) => a + G.overrideIds(g).length, 0);
        const bad = state.tubes.map((q) => ({ q, m: G.mapTemplate(base, q.ds.channels) })).filter((r) => r.m.missing.length);
        applyTemplate({ gates: base, axes: { kind: state.kind, cof: state.cof, globalCof: state.globalCof } });
        if (state.gates.some((g) => g.id === keepActive)) state.activeGate = keepActive;
        if (state.gates.some((g) => g.id === keepSel)) state.selGate = keepSel;
        refreshAll();
        const ok = state.tubes.length - bad.length;
        statusEl.textContent = "Gate template applied to " + ok + " of " + state.tubes.length + " FCS sample" + (state.tubes.length === 1 ? "" : "s") + (had ? "; " + had + " sample-specific boundar" + (had === 1 ? "y was" : "ies were") + " reset to the shared gates (Undo restores them)" : "") + ".";
        if (bad.length) errorEl.textContent = "Warning: some channels could not be mapped. " + bad.map((r) => r.q.name + " lacks " + r.m.missing.join(", ")).join("; ") + ". Gates on those channels are not evaluated in those samples.";
      }
      /** Grouped wide export: conditions come from sample names (a trailing number is the replicate) or the group label of the sample. */
      function exportGrouped() {
        errorEl.textContent = "";
        if (!state.tubes.length || !state.gates.length) { errorEl.textContent = "Draw at least one gate on an FCS sample first."; return; }
        if (!lastRows.length) lastRows = computeRows();
        const mfiC = chanOf(state.mfi), PD = XK.pipeData, samples = state.tubes.filter((q) => q.role === "sample");
        const gmap = new Map(samples.map((q) => [q.name, q.group || PD.groupNameOf(q.name)]));
        const wide = G.groupedWide(lastRows.filter((r) => gmap.has(r.sample)), (n) => gmap.get(n), samples.map((q) => q.name));
        if (!wide.table.length) { errorEl.textContent = "Tag at least one FCS sample as Sample and draw a gate to export."; return; }
        const meta = [["Export", "Xook grouped export (xook.uk)"], ["Tool", "FCS flow cytometry analyzer"], ["Date", new Date().toISOString().slice(0, 10)],
          ["MFI channel", mfiC ? mfiC.label : "none"], ["Compensation", state.comp ? "applied (" + state.compSource + ")" : "none"],
          ["Statistics", "% Parent = gate / parent events; % Root = gate / all acquired events; Count = events; gMFI = geometric mean of events above zero on linear values; Stain Index on 1D interval gates only"],
          ["Conditions", wide.groups.join("; ")], ["Samples", String(wide.samples.length)], ["Use", "Research Use Only"]];
        XK.data.download("fcs-grouped-export.csv", G.groupedWideCSV(wide, meta), "text/csv;charset=utf-8");
        statusEl.textContent = "Saved fcs-grouped-export.csv (" + wide.table.length + " rows, " + wide.samples.length + " samples in " + wide.groups.length + " condition" + (wide.groups.length === 1 ? "" : "s") + ").";
      }
      function exportGateStats() {
        errorEl.textContent = "";
        if (!state.tubes.length || !state.gates.length) { errorEl.textContent = "Draw at least one gate on an FCS sample first."; return; }
        const mfiC = chanOf(state.mfi);
        if (!lastRows.length) lastRows = computeRows();
        XK.data.download("fcs-batch-stats.csv", G.batchCSV(lastRows, mfiC && mfiC.label), "text/csv;charset=utf-8");
        statusEl.textContent = "Saved fcs-batch-stats.csv (" + lastRows.length + " rows).";
      }
      // ---------- Compose Figure: up to four views on a 1 x 2, 1 x 3 or 2 x 2 publication grid (js/lib/fcs-compose.js) ----------
      const CM = XK.fcsCompose;
      state.compose = { layout: "2x2", ridge: "stagger", slots: null };
      const popLabel = (id) => (id ? ((state.gates.find((q) => q.id === id) || {}).name || "Gate") : "All events");
      const chanLabel = (n) => { const c = chanOf(n); return c ? XK.fcsFigure.axisLabel(c) : n; };
      function composeDefaults() {
        const t = activeTube(); if (!t) return null;
        const fl = t.ds.channels.filter((c) => !c.isScatter && !c.isTime).map((c) => c.name);
        const x = state.xName, y = state.yName, fx = fl[0] || x, fy = fl[1] || fl[0] || y;
        return [{ type: "gate", pop: "", x, y }, { type: "pseudo", pop: state.activeGate || "", x: fx, y: fy }, { type: "ridge", pop: state.activeGate || "", x: state.mfi || fx, y }, { type: "summary", pop: "", x, y }];
      }
      function composeNote(g, cell, text) {
        g.appendChild(sv("text", { x: cell.plot.x + cell.plot.w / 2, y: cell.plot.y + cell.plot.h / 2, "text-anchor": "middle", "font-size": 10, fill: "#555" }, text));
      }
      /** Axis lines, outward ticks and numbers of one panel; tickX / tickY are [{pos (px), tk}] with tk as drawAxes ticks. */
      function composeFrame(g, cell, tickX, tickY, xTitle, yTitle) {
        const P = cell.plot;
        CM.frame(P, tickX, tickY).forEach((d) => g.appendChild(sv(d.tag, d.attrs)));
        tickX.forEach((o) => tickLabel(g, o.tk, o.pos, P.y + P.h + CM.TICK_PX + 11, "middle", 9));
        tickY.forEach((o) => tickLabel(g, o.tk, P.x - CM.TICK_PX - 3, o.pos + 3, "end", 9));
        if (xTitle) g.appendChild(sv("text", { x: P.x + P.w / 2, y: P.y + P.h + 38, "text-anchor": "middle", "font-size": 10, fill: "#111" }, xTitle));
        if (yTitle) g.appendChild(sv("text", { x: cell.x + 12, y: P.y + P.h / 2, "text-anchor": "middle", "font-size": 10, fill: "#111", transform: "rotate(-90 " + (cell.x + 12) + " " + (P.y + P.h / 2) + ")" }, yTitle));
      }
      function composeTitle(g, cell, text) {
        const s = text.length > 52 ? text.slice(0, 51) + "\u2026" : text;
        g.appendChild(sv("text", { x: cell.plot.x, y: cell.y + 18, "font-size": 9.5, fill: "#444", class: "fc-title" }, s));
      }
      function composePlane(g, slot, cell, gates) {
        const t = activeTube(), cols = columnsOf(t).columns, cx = chanOf(slot.x), cy = chanOf(slot.y), xi = chanIndex(t.ds, slot.x), yi = chanIndex(t.ds, slot.y);
        if (!cx || !cy || xi < 0 || yi < 0) { composeNote(g, cell, "Channel not in this sample"); return; }
        const P = cell.plot, mask = popMask(t, slot.pop || null);
        const ax = axisFor(t, cols[xi], cx), ay = axisFor(t, cols[yi], cy);
        const X = (v) => P.x + ((v - ax.lo) / (ax.hi - ax.lo)) * P.w, Y = (v) => P.y + P.h - ((v - ay.lo) / (ay.hi - ay.lo)) * P.h;
        const inView = (a, b) => a >= ax.lo && a <= ax.hi && b >= ay.lo && b <= ay.hi;
        const xs = [], ys = [], ex = [], ey = [];
        G.subsampleIndices(t.ds.count, 12000).forEach((e) => { if (mask && !mask[e]) return; const a = ax.f(cols[xi][e]), b = ay.f(cols[yi][e]); if (inView(a, b)) { xs.push(a); ys.push(b); } });
        for (let e = 0; e < t.ds.count; e++) { if (mask && !mask[e]) continue; const a = ax.f(cols[xi][e]), b = ay.f(cols[yi][e]); if (inView(a, b)) { ex.push(a); ey.push(b); } }
        const dens = G.kdeGrid(ex, ey, ax.lo, ax.hi, ay.lo, ay.hi, KDE_BINS, KDE_BINS);
        const clip = "fc-clip-" + cell.i;
        const cp = sv("clipPath", { id: clip });
        cp.appendChild(sv("rect", { x: P.x, y: P.y, width: P.w, height: P.h }));
        g.appendChild(cp);
        const inner = sv("g", { "clip-path": "url(#" + clip + ")" });
        g.appendChild(inner);
        paintDensity(inner, { mode: "pseudocolor", xs, ys, dens, ax, ay, X, Y, box: { l: P.x, t: P.y, w: P.w, h: P.h }, pt: 1.6 });
        if (gates) {
          const ms = masksFor(t), halo = "filter:drop-shadow(0 0 1px rgba(255,255,255,0.9))";
          state.gates.forEach((q) => {
            if ((q.parent || null) !== (slot.pop || null) || q.x !== cx.name || q.y !== cy.name || q.thr) return;
            const m = ms.get(q.id), pc = m && m.parentCount ? (m.count / m.parentCount) * 100 : NaN, col = q.color || "#111111";
            const label = q.name + " " + (isFinite(pc) ? pc.toFixed(1) : "n/a") + "%";
            if (q.type === "quad") {
              G.quadRays(q.quad).forEach((r) => { const e = G.rayToBox(q.quad.sx, q.quad.sy, r[0], r[1], ax.lo, ax.hi, ay.lo, ay.hi); inner.appendChild(sv("line", { x1: X(q.quad.sx), y1: Y(q.quad.sy), x2: X(e[0]), y2: Y(e[1]), stroke: col, "stroke-width": 1.5, style: halo })); });
              const n = q.quad.q, left = n === 1 || n === 4, top = n === 1 || n === 2;
              g.appendChild(sv("text", { x: left ? P.x + 4 : P.x + P.w - 4, y: top ? P.y + 12 : P.y + P.h - 5, "text-anchor": left ? "start" : "end", "font-size": 9, "font-weight": 700, fill: "#111", style: "font-variant-numeric:tabular-nums" }, label));
              return;
            }
            const o = (q.type === "rect" || q.type === "poly" || q.type === "ellipse") ? shapeOutline(q) : null;
            if (!o) return;
            inner.appendChild(sv("polygon", { points: o.ring.map((p) => X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1)).join(" "), fill: "none", stroke: col, "stroke-width": 1.5, "stroke-linejoin": "round", style: halo }));
            const top = o.ring.reduce((a, b) => (b[1] > a[1] ? b : a));
            g.appendChild(sv("text", { x: Math.min(P.x + P.w - 4, Math.max(P.x + 4, X(top[0]))), y: Math.max(P.y + 10, Y(top[1]) - 4), "text-anchor": "middle", "font-size": 9, "font-weight": 700, fill: "#111", "paint-order": "stroke", stroke: "#fff", "stroke-width": 2.5, style: "font-variant-numeric:tabular-nums" }, label));
          });
        }
        composeFrame(g, cell, ax.ticks.filter((k) => k.major).map((k) => ({ pos: X(k.pos), tk: k })), ay.ticks.filter((k) => k.major).map((k) => ({ pos: Y(k.pos), tk: k })), chanLabel(slot.x), chanLabel(slot.y));
        composeTitle(g, cell, t.name + " \u00b7 " + popLabel(slot.pop));
      }
      function composeRidge(g, slot, cell) {
        const t = activeTube(), cx = chanOf(slot.x), P = cell.plot;
        if (!cx || chanIndex(t.ds, slot.x) < 0) { composeNote(g, cell, "Channel not in this sample"); return; }
        const ax = axisFor(t, columnsOf(t).columns[chanIndex(t.ds, slot.x)], cx);
        const hs = [];
        state.tubes.forEach((q, i) => {
          const qi = chanIndex(q.ds, slot.x); if (qi < 0) return;
          const cols = columnsOf(q).columns, m = popMask(q, slot.pop || null);
          hs.push({ q, i, hist: G.histogram(cols[qi], m, ax.f, ax.lo, ax.hi, 160, "mode"), med: G.channelStats(cols[qi], m).median });
        });
        if (!hs.length) { composeNote(g, cell, "No sample has this channel"); return; }
        const stag = state.compose.ridge === "stagger" && hs.length > 1, step = 0.62, hi = stag ? 1.08 + step * (hs.length - 1) : 1.08;
        const X = (v) => P.x + ((v - ax.lo) / (ax.hi - ax.lo)) * P.w, Y = (v) => P.y + P.h - (v / hi) * P.h;
        const order = stag ? hs.map((o, k) => k).reverse() : hs.map((o, k) => k);
        order.forEach((k) => {
          const o = hs[k], off = stag ? k * step : 0, col = TUBE_COLOURS[o.i % TUBE_COLOURS.length];
          const d = Array.from(o.hist).map((v, j) => (j ? "L" : "M") + (P.x + ((j + 0.5) / 160) * P.w).toFixed(1) + "," + Y(v + off).toFixed(1)).join("");
          const base = Y(off).toFixed(1);
          g.appendChild(sv("path", { d: d + "L" + (P.x + P.w) + "," + base + "L" + P.x + "," + base + "Z", fill: col, "fill-opacity": 0.28, stroke: "none" }));
          g.appendChild(sv("path", { d, fill: "none", stroke: col, "stroke-width": 1.5, "stroke-linejoin": "round" }));
          const txt = o.q.name + (isFinite(o.med) ? " \u00b7 median " + Math.round(o.med).toLocaleString("en-US") : "");
          if (stag) g.appendChild(sv("text", { x: P.x + 5, y: Y(off) - 4, "text-anchor": "start", "font-size": 9, "font-weight": 600, fill: "#222", "paint-order": "stroke", stroke: "#fff", "stroke-width": 2.5, style: "font-variant-numeric:tabular-nums" }, txt));
          else g.appendChild(sv("text", { x: P.x + 8, y: P.y + 12 + k * 12, "font-size": 9, fill: col, "font-weight": 700, style: "font-variant-numeric:tabular-nums" }, txt));
        });
        composeFrame(g, cell, ax.ticks.filter((k) => k.major).map((k) => ({ pos: X(k.pos), tk: k })), [], chanLabel(slot.x), "Normalised to mode");
        composeTitle(g, cell, (stag ? "Ridge" : "Overlay") + " \u00b7 " + popLabel(slot.pop));
      }
      function composeSummary(g, slot, cell) {
        const P = cell.plot, kids = state.gates.filter((q) => (q.parent || null) === (slot.pop || null) && !q.thr).slice(0, 8);
        if (!kids.length || !state.tubes.length) { composeNote(g, cell, "No gates under " + popLabel(slot.pop)); return; }
        const vals = kids.map((q) => state.tubes.map((s) => { const m = masksFor(s).get(q.id); return m && m.parentCount ? (m.count / m.parentCount) * 100 : NaN; }));
        const ay = CM.pctAxis(Math.max.apply(null, [0].concat(vals.flat().filter(isFinite)))), Y = (v) => P.y + P.h - (v / ay.hi) * P.h;
        CM.bars(P, vals, ay.hi).forEach((b) => {
          const col = TUBE_COLOURS[b.s % TUBE_COLOURS.length];
          if (b.h > 0) g.appendChild(sv("rect", { x: b.x, y: b.y, width: b.w, height: b.h, fill: col, "fill-opacity": 0.85 }));
          if (isFinite(b.v) && b.w >= 9) g.appendChild(sv("text", { x: b.x + b.w / 2, y: b.y - 3, "text-anchor": "middle", "font-size": 8, fill: "#222", style: "font-variant-numeric:tabular-nums" }, b.v.toFixed(1)));
        });
        const gw = P.w / kids.length;
        kids.forEach((q, k) => {
          const x = P.x + gw * (k + 0.5), lab = q.name.length > 12 ? q.name.slice(0, 11) + "\u2026" : q.name;
          g.appendChild(sv("line", { x1: x, y1: P.y + P.h, x2: x, y2: P.y + P.h + CM.TICK_PX, stroke: "#111", "stroke-width": CM.AXIS_PX }));
          g.appendChild(sv("text", { x, y: P.y + P.h + CM.TICK_PX + 11, "text-anchor": kids.length > 4 ? "end" : "middle", "font-size": 9, fill: "#111", transform: kids.length > 4 ? "rotate(-35 " + x + " " + (P.y + P.h + CM.TICK_PX + 11) + ")" : null }, lab));
        });
        composeFrame(g, cell, [], ay.ticks.map((v) => ({ pos: Y(v), tk: { text: String(v) } })), "", "% of parent");
        state.tubes.forEach((s, k) => {
          const ly = P.y + 6 + k * 11;
          g.appendChild(sv("rect", { x: P.x + P.w - 96, y: ly - 7, width: 7, height: 7, fill: TUBE_COLOURS[k % TUBE_COLOURS.length] }));
          g.appendChild(sv("text", { x: P.x + P.w - 85, y: ly, "font-size": 8.5, fill: "#222" }, s.name.length > 16 ? s.name.slice(0, 15) + "\u2026" : s.name));
        });
        composeTitle(g, cell, "Population summary \u00b7 " + popLabel(slot.pop));
      }
      /** The composed figure as one SVG on an opaque white background. */
      function composeSvg() {
        const C = state.compose, used = C.slots.filter((s) => s.type !== "none"), lay = CM.layout(C.layout, used.length);
        const svg = sv("svg", { xmlns: NS, width: lay.width, height: lay.height, viewBox: "0 0 " + lay.width + " " + lay.height, role: "img", "font-family": CM.FONT, class: "fcs-composed" });
        svg.appendChild(sv("rect", { x: 0, y: 0, width: lay.width, height: lay.height, fill: "#ffffff", "data-role": "bg" }));
        used.slice(0, lay.cells.length).forEach((slot, k) => {
          const cell = lay.cells[k], g = sv("g", { "data-panel": cell.letter });
          svg.appendChild(g);
          if (slot.type === "gate") composePlane(g, slot, cell, true);
          else if (slot.type === "pseudo") composePlane(g, slot, cell, false);
          else if (slot.type === "ridge") composeRidge(g, slot, cell);
          else composeSummary(g, slot, cell);
          g.appendChild(sv("text", { x: cell.x + 2, y: cell.y + 14, "font-size": 15, "font-weight": 700, fill: "#111", class: "fc-letter" }, cell.letter));
        });
        return svg;
      }
      let composeEl = null;
      function openCompose() {
        errorEl.textContent = "";
        if (!activeTube()) { errorEl.textContent = "Open an FCS sample first."; return; }
        if (composeEl) composeEl.remove();
        const C = state.compose;
        if (!C.slots) C.slots = composeDefaults();
        const t = activeTube(), chOpts = t.ds.channels.filter((c) => !c.isTime).map((c) => ({ value: c.name, label: chanLabel(c.name) }));
        const popOpts = [{ value: "", label: "All events" }].concat(state.gates.map((q) => ({ value: q.id, label: q.name })));
        const preview = h("div", { class: "fcs-compose-preview" });
        const note = h("p", { class: "fig-hint" });
        const repaint = () => {
          preview.textContent = "";
          const used = C.slots.filter((s) => s.type !== "none").length, cap = CM.LAYOUTS[C.layout].max;
          note.textContent = used > cap ? "This layout holds " + cap + " panels; the first " + cap + " are drawn." : "Panels are lettered in order. Axis lines 1.25 px, outward 4 px ticks, white background. 2D panels draw an even subsample of up to 12,000 events; percentages and medians use every event. Research Use Only.";
          try { preview.appendChild(composeSvg()); } catch (e) { preview.appendChild(h("p", { class: "error" }, "Could not draw the figure: " + e.message)); }
        };
        const rows = C.slots.map((slot, k) => {
          const typeSel = sel(slot.type, [{ value: "none", label: "(empty)" }].concat(CM.TYPES.map(([v, l]) => ({ value: v, label: l }))), () => { slot.type = typeSel.value; fields(); repaint(); });
          const popSel = sel(slot.pop, popOpts, () => { slot.pop = popSel.value; repaint(); });
          const xs = sel(slot.x, chOpts, () => { slot.x = xs.value; repaint(); }), ys = sel(slot.y, chOpts, () => { slot.y = ys.value; repaint(); });
          [typeSel, popSel, xs, ys].forEach((e) => e.setAttribute("data-no-remember", "1"));
          typeSel.setAttribute("aria-label", "Panel " + String.fromCharCode(65 + k) + " view");
          const fields = () => { popSel.hidden = slot.type === "none"; xs.hidden = slot.type === "none" || slot.type === "summary"; ys.hidden = !(slot.type === "gate" || slot.type === "pseudo"); };
          fields();
          return h("div", { class: "fcs-compose-slot" }, h("span", { class: "fcs-compose-letter" }, String.fromCharCode(65 + k)), typeSel, popSel, xs, ys);
        });
        const layoutSel2 = sel(C.layout, Object.keys(CM.LAYOUTS).map((k) => ({ value: k, label: CM.LAYOUTS[k].label })), () => { C.layout = layoutSel2.value; repaint(); });
        const ridgeSel = sel(C.ridge, [{ value: "stagger", label: "Staggered ridge" }, { value: "overlay", label: "Transparent overlay" }], () => { C.ridge = ridgeSel.value; repaint(); });
        [layoutSel2, ridgeSel].forEach((e) => e.setAttribute("data-no-remember", "1"));
        const withCredit = (svg) => { const c = svg.cloneNode(true); if (XK.credit && XK.credit.enabled()) XK.credit.addToSVG(c, { background: false }); return c; };
        const dl = btn("Download SVG (vector)", () => XK.data.download("fcs-composed-figure.svg", XK.plot.toSVGString(withCredit(composeSvg())), "image/svg+xml;charset=utf-8"), "btn-primary", "Vector SVG with a white background");
        const png = btn("PNG 300 DPI", () => { XK.plot.savePNG(withCredit(composeSvg()), "fcs-composed-figure_300dpi.png", 300 / 96).catch((e) => { errorEl.textContent = e.message; }); }, "", "300 dpi PNG with a white background");
        const close = btn("Close", () => { composeEl.remove(); composeEl = null; }, "", "Close (Esc)");
        composeEl = h("div", { class: "fcs-compose", role: "dialog", "aria-modal": "true", "aria-label": "Compose Figure" },
          h("div", { class: "fcs-compose-card" },
            h("div", { class: "fcs-compose-head" }, h("h3", null, "Compose Figure"), close),
            h("div", { class: "fcs-compose-ctl" }, F.field("Grid", layoutSel2), F.field("Ridge style", ridgeSel)),
            h("div", { class: "fcs-compose-slots" }, rows),
            note, preview,
            h("div", { class: "result-actions" }, dl, png)));
        composeEl.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close.click(); } });
        document.body.appendChild(composeEl);
        repaint();
        close.focus();
      }
      const quickActions = h("div", { class: "fcs-quickactions", role: "group", "aria-label": "Quick actions" },
        btn("Batch Stats Table", () => openModal("stats"), "fcs-qa", "Counts, % of parent, MFI and group summaries for every sample and gate"),
        btn("Compensation", () => openModal("comp"), "fcs-qa", "View, edit, import or compute the spillover matrix"),
        btn("Single-Cell Explorer", () => { state.lastModel = "highdim"; openModal("models"); }, "fcs-qa", "UMAP, clustering, cluster explorer, condition comparison"),
        btn("Cell Cycle", () => { state.lastModel = "cycle"; openModal("models"); }, "fcs-qa", "DNA-content cell-cycle and dye-dilution proliferation fits"),
        btn("QC Diagnostics", () => openModal("qc"), "fcs-qa", "Event-rate time QC, pairwise channel matrix and spillover spreading"),
        btn("Export & Figure", () => openModal("export"), "fcs-qa fcs-qa-primary", "Figure downloads, composer, gate statistics, session file and summary"));
      const syncGatesBtn = btn("Sync Gates to All Tubes", applyGatesToAll, "fcs-more-btn", "Apply the current gate hierarchy to every loaded FCS sample using the gate-template channel mapping; warns when channels cannot be mapped");
      panes.gates.appendChild(syncGatesBtn);
      const exportActions = h("div", { class: "fcs-export-actions" },
        h("h4", null, "Figure"), btn("Compose Figure", () => openModal("compose"), "btn", "Gating sequence or sample grid with SVG, PNG, PDF and .pptx slide export"),
        h("h4", null, "Data"), h("div", { class: "result-actions" },
          btn("Export Gate Stats (.csv)", exportGateStats, "btn", "Download counts, % parent, % total and MFI for every sample and gate"),
          btn("Save Session (.xookflow)", () => saveFlow(), "btn", "Save the whole analysis as one compressed .xookflow file"),
          btn("Copy Summary", copyMiflowcyt, "btn fcs-miflow", "Copy a MIFlowCyt-style checklist and methods snippet: channels, compensation, asinh cofactors, gate hierarchy and clustering settings")));
      // Always-visible support cards (soft blue, no popup): one right under the Figure Studio export bar, one at the foot of the left controls.
      // The link comes from js/lib/site-config.js. Nothing is sent anywhere; it is a plain anchor.
      function supportStrip(compact) {
        const url = (XK.site && XK.site.supportUrl) || "https://ko-fi.com/xook";
        return h("div", { class: "support-card" + (compact ? " support-card-sm" : "") },
          h("span", null, compact ? "Saved time on a figure or panel? " : "Saved time on a figure or panel? Xook is free and runs locally in your browser. "),
          h("a", { href: url, target: "_blank", rel: "noopener noreferrer", title: "Support Xook on Ko-fi" }, ["Support Xook on Ko-fi", h("span", { class: "arr", "aria-hidden": "true" })]));
      }
      const exportBar = F.exportBar(exportSvg, "fcs-plot", [], { source: () => sourceData() });
      const exportHolder = h("div", { hidden: "hidden" }, exportBar);
      const exportTrigger = btn("Export & Figure", () => openModal("export"), "fcs-export-trigger", "Figure downloads (SVG, PNG, source data, legend), composer, gate statistics and session file");
      exportTrigger.appendChild(icon("chevD", 12));
      [statusEl, legendEl].forEach((n) => n.classList.add("fcs-loaded-only"));
      statusEl.classList.add("fcs-status");
      // Secondary controls live in two compact popovers: Axes & Display (next to the plot toolbar) and Templates & Merge (sample strip).
      const popover = (label, cls, ...body) => {
        const d = h("details", { class: "fcs-pop " + cls }, h("summary", { class: "btn fcs-pop-sum" }, h("span", null, label), icon("chevD", 12)), h("div", { class: "fcs-pop-panel" }, ...body));
        d.addEventListener("toggle", () => { if (d.open) document.querySelectorAll("details.fcs-pop[open]").forEach((o) => { if (o !== d) o.open = false; }); });
        return d;
      };
      document.addEventListener("click", (e) => { document.querySelectorAll("details.fcs-pop[open]").forEach((o) => { if (!o.contains(e.target)) o.open = false; }); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.querySelectorAll("details.fcs-pop[open]").forEach((o) => { o.open = false; }); });
      const sparkBox = F.checkbox("All-channel spark strip", false, (e) => { sparkHost.open = e.target.checked; });
      sparkBox.querySelectorAll("input").forEach((i) => i.setAttribute("data-no-remember", "1"));
      sparkHost.addEventListener("toggle", () => { sparkBox.querySelectorAll("input").forEach((i) => { i.checked = sparkHost.open; }); });
      // ---------- Plot Style & Axis Editor: one popover for look, annotations and per-channel scales ----------
      const styleMenu = (() => {
        const S = state.style;
        const apply = () => { try { localStorage.setItem("xk.fcs.style", JSON.stringify(state.style)); } catch (e) { /* storage unavailable */ } redraw(); };
        const typeSel = sel("pseudocolor", [{ value: "pseudocolor", label: "Pseudocolor Density" }, { value: "contour", label: "Smooth Contour" }, { value: "zebra", label: "Zebra" }, { value: "mono", label: "Monochrome Dot" }], () => { state.mode = typeSel.value; modeSel.value = state.mode; redraw(); });
        const stepSel = sel(String(S.step), [{ value: "5", label: "Every 5% of peak" }, { value: "10", label: "Every 10% of peak" }, { value: "15", label: "Every 15% of peak" }], () => { S.step = Number(stepSel.value); apply(); });
        const stepField = F.field("Contour levels", stepSel);
        const palSel = sel(S.palette, Object.keys(XK.fcsStyle.PALETTES).map((k) => ({ value: k, label: XK.fcsStyle.PALETTES[k].label })), () => { S.palette = palSel.value; apply(); });
        const opSl = F.slider("Opacity", { min: 0.2, max: 1, step: 0.05, value: S.opacity, format: (v) => Math.round(v * 100) + "%", onChange: (v) => { S.opacity = v; apply(); } });
        const fsSl = F.slider("Annotation font size", { min: 10, max: 16, step: 1, value: S.fs, format: (v) => v + " px", onChange: (v) => { S.fs = v; apply(); } });
        const chk = (label, key) => F.checkbox(label, S[key], (e) => { S[key] = e.target.checked; apply(); });
        const gridBox = chk("Background grid", "grid"), parBox = chk("% of Parent on gates", "parent"), quadBox = chk("Quadrant statistics", "quad"), titleBox = chk("Axis titles", "axisTitles");
        // Per-channel scale editor.
        const chSel = sel("", [], () => fillAxis());
        const kSel = sel("asinh", [{ value: "linear", label: "Linear" }, { value: "log10", label: "Log" }, { value: "biex", label: "Biexponential" }, { value: "asinh", label: "asinh" }], () => {});
        const cofIn = numIn("", "auto", () => {}), minIn = numIn("", "auto", () => {}), maxIn = numIn("", "auto", () => {});
        const cofField = F.field("Cofactor / negative width", cofIn);
        function chan() { return chanOf(chSel.value); }
        function fillAxis() {
          const c = chan(); if (!c) return;
          kSel.value = kindOf(c); cofIn.value = kSel.value === "biex" ? String(+negWOf(c).toFixed(2)) : (state.cof[c.name] > 0 ? String(state.cof[c.name]) : "");
          const m = state.manual[c.name]; minIn.value = m ? String(m[0]) : ""; maxIn.value = m ? String(m[1]) : "";
        }
        function put(c, kind, v) {
          state.kind[c.name] = kind;
          if (kind === "biex") { if (v > 0) state.negW[c.name] = Math.max(0.05, Math.min(2, v)); } else if (kind === "asinh" && v > 0) state.cof[c.name] = v;
        }
        const applyBtn = btn("Apply", () => {
          const c = chan(); if (!c) return;
          put(c, kSel.value, Number(cofIn.value));
          const r = XK.fcsStyle.manualRange(minIn.value, maxIn.value);
          if (r) state.manual[c.name] = r; else delete state.manual[c.name];
          syncKinds(); redraw(true);
        }, "btn-primary", "Apply this channel's scale and limits");
        const allBtn = btn("Apply Scale to All Samples", () => {
          // Scales are stored per channel, so every sample already shares them. This also copies the scale to all fluorescence channels.
          const c = chan(); if (!c) return;
          put(c, kSel.value, Number(cofIn.value));
          const t = activeTube(); if (!t) return;
          t.ds.channels.forEach((q) => { if (q.isTime || q === c || /^(FSC|SSC)/i.test(q.name)) return; put(q, kSel.value, Number(cofIn.value)); });
          syncKinds(); redraw(true);
        }, "", "Copy this scale to every fluorescence channel (all samples already share per-channel scales)");
        const resetBtn = btn("Reset", () => { const c = chan(); if (!c) return; delete state.kind[c.name]; delete state.cof[c.name]; delete state.negW[c.name]; delete state.manual[c.name]; negAuto.clear(); fillAxis(); syncKinds(); redraw(true); }, "", "Back to the automatic scale for this channel");
        styleSync = () => { typeSel.value = ["pseudocolor", "contour", "zebra", "mono"].indexOf(state.mode) >= 0 ? state.mode : ""; stepField.hidden = state.mode !== "contour"; };
        const d = popover("Plot Style", "fcs-stylemenu",
          h("h4", { class: "fcs-pop-h" }, "Plot"),
          h("div", { class: "fcs-opts1" }, F.field("Plot type", typeSel), stepField, F.field("Colour palette", palSel), ptSlider.el, opSl.el, gridBox),
          h("h4", { class: "fcs-pop-h" }, "Annotations"),
          h("div", { class: "fcs-opts1" }, labelsBox, parBox, quadBox, titleBox, fsSl.el),
          h("h4", { class: "fcs-pop-h" }, "Axis editor"),
          h("div", { class: "fcs-opts1" }, F.field("Channel", chSel), F.field("Scale", kSel), cofField, h("div", { class: "fcs-opts2" }, F.field("Min (raw)", minIn), F.field("Max (raw)", maxIn)),
            h("div", { class: "fcs-style-acts" }, applyBtn, allBtn, resetBtn)));
        d.fill = () => {
          const t = activeTube(); if (!t) return;
          const opts = t.ds.channels.filter((c) => !c.isTime).map((c) => ({ value: c.name, label: c.label && c.label !== c.name ? c.name + " (" + c.label + ")" : c.name }));
          setOptions(chSel, opts, state.xName); fillAxis(); styleSync();
        };
        return d;
      })();
      const axesMenu = popover("Axes & Display", "fcs-axesmenu",
        h("div", { class: "fcs-opts2" }, F.field("X cofactor", xCof), F.field("Y cofactor", yCof)),
        h("div", { class: "fcs-opts1" }, F.field("Global asinh cofactor", gCof), F.field("Histogram normalisation", normSel), layoutField, stagSlider.el, cmpField, marginBox, bgQuick, sparkBox));

      // ---------- workspace session (.xook.json) ----------
      /** Everything needed to resume an analysis except the events: roles, gates, axes, matrices, unmixing, formulas, Figure Studio. */
      function sessionSnapshot() {
        const byId = new Map(state.tubes.map((q) => [q.id, q.name]));
        const gates = JSON.parse(JSON.stringify(state.gates));
        gates.forEach((g) => {
          if (g.thr && g.thr.per) { const o = {}; Object.keys(g.thr.per).forEach((k) => { if (byId.has(k)) o[byId.get(k)] = g.thr.per[k]; }); g.thr.per = o; }
          if (g.ovr) { const o = {}; Object.keys(g.ovr).forEach((k) => { if (byId.has(k)) o[byId.get(k)] = g.ovr[k]; }); if (Object.keys(o).length) g.ovr = o; else delete g.ovr; }
        });
        return {
          meta: { software: "Xook " + (XK.version || ""), note: "Settings only; no events are stored. Load the same .fcs files, then load this session." },
          samples: state.tubes.map((q) => ({ name: q.name, role: q.role, stain: q.stain >= 0 && q.ds.channels[q.stain] ? q.ds.channels[q.stain].name : null, group: q.group || "", batch: q.batch || "", ref: !!q.ref, tags: Object.assign({}, q.tags || {}), vc: !!q.vc })),
          virtual: { on: state.cl.scope === "virtual", cap: state.cl.vcap, seed: state.cl.seed },
          align: { enabled: state.align.enabled, method: state.align.method, nq: state.align.nq },
          gates, activeGate: state.activeGate,
          axes: { kind: state.kind, cof: state.cof, globalCof: state.globalCof },
          comp: { on: state.comp, source: state.compSource, matrix: state.compSource === "custom" ? state.custom : null, note: state.customNote },
          unmix: { enabled: state.unmix.enabled, method: state.unmix.method, af: state.unmix.af },
          derived: state.derived, studio: JSON.parse(JSON.stringify(state.studio)),
          view: { xName: state.xName, yName: state.yName, mode: state.mode, mfi: state.mfi, norm: state.norm },
        };
      }
      function saveSession() {
        errorEl.textContent = "";
        if (!state.tubes.length && !state.gates.length) { errorEl.textContent = "Open an FCS sample or draw a gate first."; return; }
        XK.data.download("fcs-workspace.xook.json", G.sessionToJSON(sessionSnapshot()), "application/json;charset=utf-8");
      }
      function applySession(se) {
        errorEl.textContent = "";
        const t0 = activeTube(), notes = [];
        // Roles and stained channels go to the loaded samples with the same name.
        let matched = 0;
        se.samples.forEach((sm) => {
          const q = state.tubes.find((o) => o.name === sm.name);
          if (!q) return;
          matched++; q.role = sm.role; q.stain = sm.stain ? chanIndex(q.ds, sm.stain) : -1; q.group = sm.group || ""; q.batch = sm.batch || ""; q.ref = !!sm.ref; q.tags = Object.assign({}, sm.tags || {}); q.vc = !!sm.vc;
        });
        if (se.virtual) { state.cl.vcap = se.virtual.cap; state.cl.seed = se.virtual.seed; if (se.virtual.on) state.cl.scope = "virtual"; clScope.value = state.cl.scope; clCap2.value = String(state.cl.vcap); clSeed.value = String(state.cl.seed); renderVirtual(); }
        if (se.samples.length && matched < se.samples.length) notes.push((se.samples.length - matched) + " saved sample" + (se.samples.length - matched === 1 ? "" : "s") + " not loaded (" + se.samples.filter((sm) => !state.tubes.some((o) => o.name === sm.name)).map((sm) => sm.name).join(", ") + ")");
        const m = t0 ? G.mapTemplate(se.gates, t0.ds.channels) : { gates: se.gates, missing: [], renamed: 0 };
        const idOf = new Map(state.tubes.map((q) => [q.name, q.id]));
        m.gates.forEach((g) => { if (g.thr && g.thr.per) { const o = {}; Object.keys(g.thr.per).forEach((k) => { if (idOf.has(k)) o[idOf.get(k)] = g.thr.per[k]; }); g.thr.per = o; if (!Object.keys(o).length) delete g.thr.per; } });
        m.gates.forEach((g) => { if (g.ovr) { const o = {}; Object.keys(g.ovr).forEach((k) => { if (idOf.has(k)) o[idOf.get(k)] = g.ovr[k]; }); if (Object.keys(o).length) g.ovr = o; else delete g.ovr; } });
        state.gates = m.gates; state.selGate = null;
        state.activeGate = se.activeGate && m.gates.some((g) => g.id === se.activeGate) ? se.activeGate : null;
        state.gateSeq = Math.max(state.gateSeq, m.gates.length + 1);
        state.kind = Object.assign({}, se.axes.kind); state.cof = Object.assign({}, se.axes.cof);
        if (se.axes.globalCof) { state.globalCof = se.axes.globalCof; gCof.value = String(se.axes.globalCof); }
        if (se.comp) {
          state.custom = se.comp.matrix; state.customNote = se.comp.note || "session";
          state.compSource = se.comp.source === "custom" && se.comp.matrix ? "custom" : "embedded"; compSrc.value = state.compSource;
          state.comp = se.comp.on; compBox.querySelector("input").checked = state.comp;
        }
        if (se.unmix) {
          state.unmix.method = se.unmix.method; state.unmix.af = se.unmix.af; state.unmix.enabled = false; state.unmix.model = null;
          if (se.unmix.enabled) { if (buildUnmix()) notes.push("unmixing rebuilt from the tagged controls"); else notes.push("unmixing could not be rebuilt (tag the Single-Stain and Unstained samples)"); }
        }
        if (se.align) {
          const al = state.align; al.method = se.align.method; al.nq = se.align.nq; al.enabled = false; al.model = null; al.key++; alignCache.clear();
          if (se.align.enabled) { if (buildAlign()) al.enabled = true; else notes.push("batch alignment could not be rebuilt (" + al.note + ")"); }
        }
        state.derived = se.derived.slice();
        if (se.studio) Object.assign(state.studio, se.studio);
        const v = se.view || {};
        if (t0) {
          if (typeof v.xName === "string" && chanOf(v.xName)) state.xName = v.xName;
          if (typeof v.yName === "string" && chanOf(v.yName)) state.yName = v.yName;
          if (typeof v.mfi === "string" && chanOf(v.mfi)) state.mfi = v.mfi;
        }
        if (typeof v.mode === "string" && Array.from(modeSel.options).some((o) => o.value === v.mode)) { state.mode = v.mode; modeSel.value = v.mode; }
        if (typeof v.norm === "string" && Array.from(normSel.options).some((o) => o.value === v.norm)) { state.norm = v.norm; normSel.value = v.norm; }
        invalidate(); cache.clear(); fillSelects(); syncStudioControls(); refreshAll();
        if (m.missing.length) notes.push("channels not found in the active sample: " + m.missing.join(", "));
        statusEl.textContent = "Session loaded: " + m.gates.length + " gate" + (m.gates.length === 1 ? "" : "s") + ", " + matched + " sample role" + (matched === 1 ? "" : "s") + (notes.length ? "; " + notes.join("; ") : "") + ".";
      }
      const sesExport = btn("Save Session (.xook.json)", saveSession, "", "Save the whole analysis (sample roles, gates, axes, matrices, unmixing, formulas, Figure Studio) as an open .json file; events are not stored");
      const sesFile = h("input", { type: "file", accept: ".json,.xook.json,application/json", hidden: "hidden" });
      sesFile.setAttribute("data-no-remember", "1");
      sesFile.addEventListener("change", () => {
        const f = sesFile.files && sesFile.files[0]; if (!f) return;
        const r = new FileReader();
        r.onload = () => { try { applySession(G.sessionParse(String(r.result))); } catch (e) { errorEl.textContent = e.message; } };
        r.readAsText(f); sesFile.value = "";
      });
      // ---------- .xookflow: the whole analysis in one gzip-compressed JSON file ----------
      const CL_KEYS = ["scope", "vcap", "seed", "method", "resolution", "k", "cap", "colour", "chans", "heatMode", "heatPal", "daRef"];
      const evBox = F.checkbox("Include the events (larger file)", true, () => {});
      evBox.querySelector("input").setAttribute("data-no-remember", "1");
      async function saveFlow() {
        errorEl.textContent = "";
        if (!state.tubes.length && !state.gates.length) { errorEl.textContent = "Open an FCS sample or draw a gate first."; return; }
        const total = state.tubes.reduce((a, q) => a + q.ds.count * q.ds.channels.length * 4, 0);
        let events = null, note = "";
        if (evBox.querySelector("input").checked) {
          if (total > 200e6) note = " Events left out: they would exceed 200 MB, so only settings, gates and results were saved.";
          else events = state.tubes.map((q) => ({ name: q.name, role: q.role, ds: q.ds }));
        }
        const cl = state.cl, res = cl.res ? Object.assign({}, cl.res) : null;
        if (res) { delete res.proj; delete res.mem; }
        const clusterOut = { settings: {}, res };
        CL_KEYS.forEach((k) => { if (cl[k] !== undefined) clusterOut.settings[k] = cl[k]; });
        statusEl.textContent = "Packing the session\u2026";
        try {
          const bytes = await G.flowPack({ meta: { software: "Xook " + (XK.version || ""), saved: new Date().toISOString(), note: events ? "Contains the events of each FCS sample." : "No events stored; load the same .fcs files, then this archive." }, session: JSON.parse(G.sessionToJSON(sessionSnapshot())), events, cluster: clusterOut });
          XK.data.download("fcs-analysis.xookflow", new Blob([bytes], { type: "application/gzip" }));
          statusEl.textContent = "Saved fcs-analysis.xookflow (" + (bytes.length / 1048576 < 0.1 ? Math.round(bytes.length / 1024) + " KB" : (bytes.length / 1048576).toFixed(1) + " MB") + (events ? ", with events" : ", without events") + ")." + note;
        } catch (e) { statusEl.textContent = ""; errorEl.textContent = "Could not save the session: " + e.message; }
      }
      function clusterOk(r) {
        if (!r || !r.mat || !(r.mat.m instanceof Float32Array) || !(r.cluster instanceof Int32Array) || !r.summary || !Array.isArray(r.summary.medians) || !r.info || !Array.isArray(r.info.names)) return false;
        return r.mat.m.length === r.mat.n * r.mat.d && r.cluster.length === r.mat.n && r.info.names.length === r.mat.d && r.summary.medians.length === r.kUsed && r.embedding instanceof Float32Array && r.embedding.length === 2 * r.mat.n && (!r.cnames || (Array.isArray(r.cnames) && r.cnames.length === r.kUsed));
      }
      async function loadFlowBytes(bytes) {
        errorEl.textContent = "";
        const u8 = new Uint8Array(bytes);
        let isFlow = u8.length > 2 && u8[0] === 0x1f && u8[1] === 0x8b;
        if (!isFlow) { try { const o = JSON.parse(new TextDecoder().decode(u8)); isFlow = !!(o && o.schema === G.FLOW_SCHEMA); if (!isFlow) { applySession(G.sessionParse(new TextDecoder().decode(u8))); return; } } catch (e) { errorEl.textContent = e.message; return; } }
        const fl = await G.flowUnpack(u8), notes = [];
        let added = 0;
        (fl.events || []).forEach((ev) => {
          if (!ev || !ev.ds || !Array.isArray(ev.ds.columns) || !Array.isArray(ev.ds.channels) || state.tubes.some((q) => q.name === ev.name)) return;
          if (!ev.ds.columns.every((c) => c instanceof Float32Array && c.length === ev.ds.count) || ev.ds.columns.length !== ev.ds.channels.length) return;
          addTube(ev.ds, String(ev.name), ev.role || "sample"); added++;
        });
        if (added) { cache.clear(); alignCache.clear(); invalidate(); afterTubes(!state.xName); notes.push(added + " sample" + (added === 1 ? "" : "s") + " restored from the archive"); }
        applySession(fl.session);
        const c = state.cl;
        if (fl.cluster && fl.cluster.settings) CL_KEYS.forEach((k) => { if (fl.cluster.settings[k] !== undefined) c[k] = fl.cluster.settings[k]; });
        clMethod.value = c.method; clRes.value = String(c.resolution); clK.value = String(c.k); clCap.value = String(c.cap); clScope.value = c.scope || "active"; clCap2.value = String(c.vcap || 5000); clSeed.value = String(c.seed == null ? 42 : c.seed); syncMethod(); fillCluster();
        if (fl.cluster && fl.cluster.res) {
          if (clusterOk(fl.cluster.res) && fl.cluster.res.info.tubes.every((nm) => state.tubes.some((q) => q.name === nm))) {
            c.res = fl.cluster.res; setColourOptions(); clColour.value = c.colour; fillHull(); fillTraj(); notes.push("clustering result restored");
          } else notes.push("the saved clustering result was damaged or needs samples that are not loaded, so it was left out");
        }
        refreshAll(); draw(); renderCluster();
        statusEl.textContent += (notes.length ? " " + notes.join("; ") + "." : "");
      }
      const flowExport = btn("Save Session (.xookflow)", saveFlow, "", "Save the whole analysis (samples with their events, compensation, axes, global and per-sample gates, clustering and Figure Studio) as one compressed file");
      const flowFile = h("input", { type: "file", accept: ".xookflow,.json,application/gzip,application/json", hidden: "hidden" });
      flowFile.setAttribute("data-no-remember", "1");
      flowFile.addEventListener("change", () => {
        const f = flowFile.files && flowFile.files[0]; if (!f) return;
        const r = new FileReader();
        r.onload = () => { loadFlowBytes(r.result).catch((e) => { errorEl.textContent = e.message; }); };
        r.readAsArrayBuffer(f); flowFile.value = "";
      });
      const flowImport = btn("Load Session (.xookflow)", () => flowFile.click(), "", "Resume a saved .xookflow analysis; samples inside the file are restored, samples already open are matched by name");
      const sesImport = btn("Load Session", () => sesFile.click(), "", "Resume a saved analysis on the FCS samples now loaded (matched by sample name)");
      const mergeMenu = popover("Templates & Merge", "fcs-mergemenu",
        h("h4", { class: "fcs-pop-h" }, "Workspace archive"), h("p", { class: "tally-actions" }, flowExport, flowImport, flowFile), evBox,
        h("h4", { class: "fcs-pop-h" }, "Settings only"), h("p", { class: "tally-actions" }, sesExport, sesImport, sesFile), concatHost);
      // Plot header: back-to-parent button, population breadcrumb, then the quick plot-style switch and the Marginals toggle.
      const parentBtn = btn("", () => stepGate(-1), "fcs-parentbtn", "Back to the parent population (Up arrow)");
      parentBtn.append(icon("back"), h("span", null, "Parent")); parentBtn.setAttribute("aria-label", "Back to the parent population");
      /** Parent button state; also keeps the Marginals toggle in step with state. */
      function updateNav() { parentBtn.disabled = !state.activeGate; }
      const resetMenu = popover("Reset", "fcs-resetmenu",
        h("button", { type: "button", class: "fcs-menuitem btn", title: "Back to FSC-A / SSC-A, default scales and the pseudocolor style; gates stay" }, "Reset View & Axes"),
        h("button", { type: "button", class: "fcs-menuitem btn", title: "Remove every gate; Undo brings them back" }, "Reset All Gates"));
      const resetBtns = resetMenu.querySelectorAll("button.fcs-menuitem");
      resetBtns[0].addEventListener("click", () => {
        resetMenu.open = false;
        const t = activeTube(); if (!t) return;
        state.kind = {}; state.cof = {}; state.globalCof = 150; gCof.value = "150"; state.mode = "pseudocolor"; modeSel.value = "pseudocolor"; state.overlay = ""; state.layout = "overlap"; layoutSel.value = "overlap";
        state.tool = "none"; state.draft = null; setTool("none");
        const names = t.ds.channels.map((c) => c.name);
        state.xName = names.find((n) => /^FSC[-_ ]?A$/i.test(n)) || names[0]; state.yName = names.find((n) => /^SSC[-_ ]?A$/i.test(n)) || names[1] || names[0];
        invalidate(); fillSelects(); refreshAll(); statusEl.textContent = "View and axes reset.";
      });
      resetBtns[1].addEventListener("click", () => {
        resetMenu.open = false;
        if (!state.gates.length) { statusEl.textContent = "There are no gates to reset."; return; }
        state.gates = []; state.activeGate = null; state.selGate = null; state.tool = "none"; state.draft = null;
        invalidate(); setTool("none"); refreshAll(); statusEl.textContent = "All gates removed. Ctrl+Z brings them back.";
      });
      timeBtn.classList.add("fcs-menuitem"); timeBtn.title = "Add a Time QC gate: keep the steady stretch of the acquisition";
      toolPanel.appendChild(timeBtn);
      toolPanel.appendChild(btn("Keyboard shortcuts  (?)", () => { toolRow.open = false; helpBox.hidden = !helpBox.hidden; }, "fcs-menuitem", "Show the list of keyboard shortcuts"));
      const quickBtn = (id, label, title, fn) => { const b = btn(label, fn || (() => setTool(state.tool === id ? "none" : id)), "fcs-quick", title); b.setAttribute("aria-pressed", "false"); quickTools[id] = b; return b; };
      // Gate-shape pills: a 14px stroked glyph plus a short label (the full name stays in the title and aria-label).
      const GATE_ICON = {
        auto: [["path", { d: "M8 1.5 9.4 6.6 14.5 8 9.4 9.4 8 14.5 6.6 9.4 1.5 8 6.6 6.6Z" }]],
        rect: [["rect", { x: 2.5, y: 3.5, width: 11, height: 9, rx: 1 }]],
        poly: [["path", { d: "M3 5 8.5 2.5 13.5 7 11 13 4.5 12Z" }]],
        quad: [["rect", { x: 2.5, y: 2.5, width: 11, height: 11, rx: 1 }], ["path", { d: "M8 2.5V13.5M2.5 8H13.5" }]],
        ellipse: [["ellipse", { cx: 8, cy: 8, rx: 6, ry: 4, transform: "rotate(-30 8 8)" }]],
        range: [["path", { d: "M3 3V13M13 3V13M3 8H13M5 6 3 8 5 10M11 6 13 8 11 10" }]],
        lasso: [["path", { d: "M8 3.5C4.5 3.5 2.5 5 2.5 7s2.5 3.5 5.5 3.5 5.5-1.5 5.5-3.5S11.5 3.5 8 3.5Z" }], ["path", { d: "M6 10.3C5.5 12 6 13 7.5 13.5" }]],
        fquad: [["rect", { x: 2.5, y: 2.5, width: 11, height: 11, rx: 1 }], ["path", { d: "M6 2.5 6.6 8.2 13.5 9.6M6.6 8.2 4.8 13.5" }]],
      };
      const gateIcon = (key) => { const ic = sv("svg", { viewBox: "0 0 16 16", width: 14, height: 14, class: "fcs-gicon", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" }); GATE_ICON[key].forEach(([tag, a]) => ic.appendChild(sv(tag, a))); return ic; };
      const iconPill = (b, key, label, aria) => { b.textContent = ""; b.appendChild(gateIcon(key)); b.setAttribute("aria-label", aria); b.dataset.tip = b.title || aria; b.removeAttribute("title"); b.classList.add("fcs-gpill"); return b; };
      const thrQuick = quickBtn("thr", "Threshold Cutoff", "Horizontal or vertical cutoff line (Threshold Line): click once for a horizontal (Y) line, again for a vertical (X) line, a third time to switch it off", () => setTool(state.tool === "none" ? "thrh" : state.tool === "thrh" ? "thrv" : "none"));
      thrQuick.classList.add("fcs-quick-accent");
      quickSeg.classList.add("fcs-seg-style");
      const styleGrp = h("div", { class: "fcs-tbgroup fcs-tbg-style", role: "group", "aria-label": "Plot style" }, quickSeg);
      hintTip.textContent = ""; hintTip.appendChild(icon("help", 14)); hintTip.classList.add("fcs-helpbtn");
      const vsep = () => h("span", { class: "fcs-vsep", "aria-hidden": "true" });
      // Row 1: gating breadcrumb (Parent / sample, then the population selector). Row 2: three tool groups divided by hairlines.
      const gateBar = h("div", { class: "fcs-gatebar" }, parentBtn, h("span", { class: "fcs-crumb-sep", "aria-hidden": "true" }, "/"), sampleTitle, vsep(), crumbs);
      const viewBar = h("div", { class: "fcs-viewbar", role: "toolbar", "aria-label": "Plot view tools" },
        h("div", { class: "fcs-vgroup", role: "group", "aria-label": "View type" }, styleGrp), vsep(),
        h("div", { class: "fcs-vgroup", role: "group", "aria-label": "View enhancements" }, marginBtn), vsep(),
        h("div", { class: "fcs-vgroup fcs-vgroup-r", role: "group", "aria-label": "View" }, resetMenu, axesMenu, btn("Plot Style", () => openModal("style"), "fcs-stylebtn", "Plot type, palette, annotations and axis scales"), hintTip));
      const plotHead = h("div", { class: "fcs-plotbar" }, gateBar, viewBar);
      // Pin Plot: off by default so the plot scrolls with the page; on keeps it docked while the tables below scroll.
      const plotStick = h("div", { class: "fcs-sticky" });
      const pinBtn = h("button", { type: "button", class: "btn fcs-pinplot", "aria-pressed": "false", title: "Pin Plot: keep the plot in view while scrolling (off by default)" });
      const pinIc = sv("svg", { viewBox: "0 0 16 16", width: 14, height: 14, fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" });
      pinIc.appendChild(sv("path", { d: "M6 2h4l-.5 4 2 2.5H4.5L6.5 6zM8 8.5V14" }));
      pinBtn.appendChild(pinIc); pinBtn.appendChild(document.createTextNode(" Pin Plot"));
      pinBtn.addEventListener("click", () => { const on = !plotStick.classList.contains("is-pinned"); plotStick.classList.toggle("is-pinned", on); pinBtn.classList.toggle("is-on", on); pinBtn.setAttribute("aria-pressed", String(on)); });
      viewBar.lastChild.appendChild(pinBtn);
      // ---------- unified axis pills: [ Y | channel | scale ] swap [ X | channel | scale ] ----------
      const axisField = (tag, chan, kind) => h("div", { class: "fcs-axis fcs-axis-" + tag.toLowerCase() }, h("span", { class: "fcs-axis-tag" }, tag), chan, kind);
      xSel.setAttribute("aria-label", "X channel"); ySel.setAttribute("aria-label", "Y channel"); xKind.setAttribute("aria-label", "X scale"); yKind.setAttribute("aria-label", "Y scale");
      const yAxisCtl = axisField("Y", ySel, yKind), xAxisCtl = axisField("X", xSel, xKind);
      // ---------- inline arcsinh cofactor control: arcsinh(x / cofactor), 50 to 5000, slider or mouse wheel ----------
      const COF_MIN = 50, COF_MAX = 5000, COF_RES = 1000;
      const cofToPos = (v) => Math.round((Math.log(v / COF_MIN) / Math.log(COF_MAX / COF_MIN)) * COF_RES);
      const posToCof = (p) => { const v = COF_MIN * Math.pow(COF_MAX / COF_MIN, Math.max(0, Math.min(COF_RES, p)) / COF_RES), m = Math.pow(10, Math.floor(Math.log10(v)) - 1); return Math.max(COF_MIN, Math.min(COF_MAX, Math.round(v / m) * m)); };
      let cofFrame = 0;
      function cofRow(tag, axis) {
        const range = h("input", { type: "range", min: "0", max: String(COF_RES), step: "1", class: "fcs-cof-range", "aria-label": tag + " arcsinh cofactor" });
        range.setAttribute("data-no-remember", "1");
        const out = h("output", { class: "fcs-cof-val" }, String(state.globalCof));
        const row = h("label", { class: "fcs-cof-row", title: "arcsinh(x / cofactor). A smaller cofactor opens up the dim and negative events; a larger one compresses them toward linear. Slider or mouse wheel, 50 to 5000. The mouse wheel also works over this axis on the plot." }, h("span", { class: "fcs-cof-tag" }, tag + " Cofactor"), range, out);
        const chan = () => chanOf(axis === "x" ? state.xName : state.yName);
        const apply = (v) => {
          const c = chan(); if (!c) return;
          v = Math.max(COF_MIN, Math.min(COF_MAX, v));
          state.cof[c.name] = v; range.value = String(cofToPos(v)); out.textContent = String(v); syncKinds();
          // Gate statistics use linear values, so only the plot is repainted while the slider moves.
          if (!cofFrame) cofFrame = requestAnimationFrame(() => { cofFrame = 0; draw(); });
        };
        range.addEventListener("input", () => apply(posToCof(Number(range.value))));
        range.addEventListener("change", () => redraw(true));
        range.addEventListener("wheel", (e) => { e.preventDefault(); apply(posToCof(Number(range.value) + (e.deltaY < 0 ? 30 : -30))); }, { passive: false });
        return { row, range, out, chan, apply };
      }
      const cofX = cofRow("X", "x"), cofY = cofRow("Y", "y");
      // Neg-Width slider for biexponential axes: W in decades, 0.05 to 2 (shown x100 on the slider).
      function negRow(tag, axis) {
        const range = h("input", { type: "range", min: "5", max: "200", step: "1", class: "fcs-cof-range", "aria-label": tag + " Neg-Width" });
        range.setAttribute("data-no-remember", "1");
        const out = h("output", { class: "fcs-cof-val" }, "0.50");
        const autoBtn = h("button", { type: "button", class: "btn fcs-negauto", title: "Re-estimate W from the 5th percentile of this channel\u2019s negative events" }, "Auto");
        const row = h("label", { class: "fcs-cof-row fcs-neg-row", title: "Neg-Width W (decades given to the negative range). Auto estimates W = (M \u2212 log10(T / |r|)) / 2 from r, the 5th percentile of the negative events (Parks et al. 2006). Too small crushes the negative population against zero; too large splits it into a false second peak. Display only." }, h("span", { class: "fcs-cof-tag" }, tag + " Neg-Width"), range, out, autoBtn);
        const chan = () => chanOf(axis === "x" ? state.xName : state.yName);
        let frame = 0;
        const apply = (v) => {
          const c = chan(); if (!c) return;
          v = Math.max(0.05, Math.min(2, v)); state.negW[c.name] = v; range.value = String(Math.round(v * 100)); out.textContent = v.toFixed(2); syncKinds();
          if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); });
        };
        range.addEventListener("input", () => apply(Number(range.value) / 100));
        range.addEventListener("change", () => redraw(true));
        autoBtn.addEventListener("click", () => { const c = chan(); if (!c) return; delete state.negW[c.name]; negAuto.clear(); syncCofBar(); redraw(true); });
        return { row, range, out, chan };
      }
      const negX = negRow("X", "x"), negY = negRow("Y", "y");
      const biexNote = h("p", { class: "fig-hint fcs-biexnote" }, "Biexponential scaling changes how the axis is drawn, nothing else. gMFI, median, CV and Stain Index are always computed on the underlying linear compensated (or unmixed) intensities, and gates are tested on those values too.");
      const cofBar = h("div", { class: "fcs-cofbar fcs-loaded-only" }, cofY.row, cofX.row, negY.row, negX.row, biexNote);
      function syncCofBar() {
        [[cofX, true], [cofY, !(is1D(state.mode) || state.mode === "kinetics")]].forEach(([r, wanted]) => {
          const c = r.chan(), on = !!c && wanted && !c.isTime && kindOf(c) === "asinh";
          r.row.hidden = !on;
          if (on) { const v = cofOf(c); if (document.activeElement !== r.range) r.range.value = String(cofToPos(v)); r.out.textContent = String(v); }
        });
        let anyBiex = false;
        [[negX, true], [negY, !(is1D(state.mode) || state.mode === "kinetics")]].forEach(([r, wanted]) => {
          const c = r.chan(), on = !!c && wanted && !c.isTime && kindOf(c) === "biex";
          r.row.hidden = !on;
          if (on) { anyBiex = true; const v = negWOf(c); if (document.activeElement !== r.range) r.range.value = String(Math.round(v * 100)); r.out.textContent = v.toFixed(2) + (state.negW[c.name] > 0 ? "" : " auto"); }
        });
        biexNote.hidden = !anyBiex;
        cofBar.hidden = cofX.row.hidden && cofY.row.hidden && !anyBiex;
      }
      // Wheel over the left margin (Y) or the bottom margin (X) of the plot changes that axis's cofactor too.
      stage.addEventListener("wheel", (e) => {
        if (!svgEl || !view || view.kinetics || cofBar.hidden) return;
        const r = svgEl.getBoundingClientRect(), sc = W / r.width, px = (e.clientX - r.left) * sc, py = (e.clientY - r.top) * sc;
        const row = px < M.l && py >= M.t && py <= M.t + PH ? cofY : py > M.t + PH && px >= M.l && px <= M.l + PW ? cofX : null;
        if (!row || row.row.hidden) return;
        e.preventDefault(); row.apply(posToCof(Number(row.range.value) + (e.deltaY < 0 ? 30 : -30)));
      }, { passive: false });
      const plotBox = h("div", { class: "fcs-plotbox" }, plotStage, cofBar);
      // Three edges around the plot: Y channel, scale and swap on the left, X channel and scale centred below, everything else stays on top.
      const edgeY = h("div", { class: "fcs-edge fcs-edge-y", role: "group", "aria-label": "Y axis" }, yAxisCtl, swapBtn);
      const edgeX = h("div", { class: "fcs-edge fcs-edge-x", role: "group", "aria-label": "X axis" }, xAxisCtl);
      const plotFrame = h("div", { class: "fcs-plotframe" }, edgeY, plotBox, edgeX);
      [[xSel, "X Channel"], [ySel, "Y Channel"]].forEach(([sel, txt]) => { if (!sel.options.length) { sel.disabled = true; sel.appendChild(h("option", { value: "" }, txt)); } });
      // Row 2: gating tools on the left, view options and the X / Y axis pills on the right. Delete lives in the More menu.
            deleteBtn.classList.remove("fcs-menuitem"); deleteBtn.classList.add("fcs-iconbtn", "fcs-delete-icon"); deleteBtn.dataset.tip = "Delete selected gate"; deleteBtn.title = ""; deleteBtn.removeAttribute("title"); deleteBtn.setAttribute("aria-label", "Delete selected gate");
      modeSel.setAttribute("aria-label", "Plot style"); modeSel.classList.add("fcs-stylesel");
      modeSel.hidden = true; // the plot style is chosen with the segmented pills; the select stays as the shared state holder
      starterBtn.classList.add("fcs-tool-primary"); thrQuick.classList.add("fcs-tool-primary");
      const toolbar = h("div", { class: "fcs-toolbar fcs-tbrow" },
        h("div", { class: "fcs-tbgroup fcs-tbg-gate", role: "group", "aria-label": "Gating tools" }, iconPill(starterBtn, "auto", "Auto", "Auto Gates").classList.add("fcs-gauto") || starterBtn, iconPill(quickBtn("rect", "Rectangle", "Rectangle (R)"), "rect", "Rect", "Rectangle gate"), iconPill(quickBtn("poly", "Polygon", "Polygon (P)"), "poly", "Polygon", "Polygon gate"), iconPill(quickBtn("quad", "Quadrant", "Quadrant (4-way cross)"), "quad", "Quad", "Quadrant gate"), iconPill(quickBtn("ellipse", "Ellipse", "Ellipse (E)"), "ellipse", "Ellipse", "Ellipse gate"), iconPill(quickBtn("interval", "Range", "Range / Interval on the X channel"), "range", "Range", "Range gate"), iconPill(quickBtn("lasso", "Lasso", "Freehand Lasso (L)"), "lasso", "Lasso", "Freehand lasso gate"), iconPill(quickBtn("fquad", "Hinged Quadrant", "Hinged Quadrant (adjustable arm angles)"), "fquad", "Hinged", "Hinged quadrant gate"), vsep(), undoBtn, redoBtn, deleteBtn, toolRow),
        h("div", { class: "fcs-tbgroup fcs-tbg-view", role: "group", "aria-label": "Cutoff" }, modeSel, thrQuick, anomalyEl));
      // ---------- samples header card: roles, counts, add / clear ----------
      let clearArmed = 0;
      /** Remove every sample and gate (shared by the Clear button after its confirmation and the sample bar). */
      function resetWorkspace() {
        state.fit.mode = "off"; fitModeSel.value = "off";
        state.tubes = []; state.active = -1; state.gates = []; state.activeGate = null; state.selGate = null; state.nextId = 1; state.gateSeq = 0; state.overlay = ""; state.tab = "plot";
        cache.clear(); invalidate(); histReset(); applyTab(); refreshAll();
      }
      const clearBtn = btn("Clear", () => {
        if (!state.tubes.length) return;
        if (!clearArmed) { clearArmed = setTimeout(() => { clearArmed = 0; clearBtn.textContent = "Clear"; }, 3500); clearBtn.textContent = "Sure?"; return; }
        clearTimeout(clearArmed); clearArmed = 0; clearBtn.textContent = "Clear";
        resetWorkspace();
      }, "fcs-clearbtn", "Remove every FCS sample and gate from this workspace");
      // ---------- inline compensation pill: "N-ch Spillover" label plus the Apply Compensation switch, inside the sample strip ----------
      const compInput = h("input", { type: "checkbox", role: "switch", class: "fcs-switch-in", "aria-label": "Apply compensation" });
      compInput.setAttribute("data-no-remember", "1");
      compInput.addEventListener("change", () => { const ci = compBox.querySelector("input"); ci.checked = compInput.checked; ci.dispatchEvent(new Event("change", { bubbles: true })); });
      const compBar = h("div", { class: "fcs-compbar" }, badgeEl, h("label", { class: "fcs-switch", title: "Apply the compensation matrix to every plot, gate and statistic" }, compInput, h("span", { class: "fcs-switch-track", "aria-hidden": "true" }), h("span", null, "Apply Compensation")));
      const stripTitle = h("span", { class: "fcs-strip-title" }, "FCS Samples (0)");
      // Add / Clear / Templates & Merge stay pinned at the end of the wrapping chip row.
      clearBtn.classList.add("fcs-danger");
      // Two layers: the sample row (title + chips) and, under a hairline, the tool bar (compensation left, actions right).
      // Compact controls of the top file bar: Add, Load Demo, Clear, Templates & Merge; the bar folds away to give the plot more height.
      const demoSel = sel("", [{ value: "", label: "Load Demo" }, { value: "quick", label: "Multicolor panel" }, { value: "pbmc", label: "PBMC + FMO" }, { value: "apoptosis", label: "Annexin V / PI" }, { value: "cycle", label: "Cell cycle" }, { value: "dye", label: "CFSE dilution" }], () => { const v = demoSel.value; demoSel.value = ""; if (v) loadDemo(v); });
      demoSel.classList.add("fcs-demosel"); demoSel.setAttribute("aria-label", "Load a demo dataset");
      const mergeBtn = btn("Templates & Merge", () => openModal("merge"), "fcs-mergebtn", "Workspace archives, settings files and sample merging"); mergeBtn.prepend(icon("layers"));
      const stripBar = h("div", { class: "fcs-stripbar" }, compBar, h("span", { class: "fcs-strip-acts", role: "group", "aria-label": "Sample actions" }, addBtn, addIn, demoSel, clearBtn, mergeBtn));
      const barToggle = h("button", { type: "button", class: "btn fcs-bartoggle", "aria-expanded": "true", title: "Fold or unfold the file bar" }, icon("chevD", 12));
      const stripWrap = h("div", { class: "fcs-stripwrap" }, h("div", { class: "fcs-striprow" }, stripTitle, strip, barToggle), stripBar);
      barToggle.addEventListener("click", () => { const f = stripWrap.classList.toggle("is-folded"); barToggle.setAttribute("aria-expanded", f ? "false" : "true"); });
      // ---------- Methodology, Caveats & References (also printed on the standalone page) ----------
      const REFERENCES = [
        ["Spidlen, J. et al. (2021). Data File Standard for Flow Cytometry, Version FCS 3.2. ", "Cytometry Part A", ", 99(1), 100\u2013102. ", "10.1002/cyto.a.24225"],
        ["Parks, D. R., Roederer, M., & Moore, W. A. (2006). A new \"Logicle\" display method avoids deceptive effects of logarithmic scaling for low signals and compensated data. ", "Cytometry Part A", ", 69A(6), 541\u2013551. ", "10.1002/cyto.a.20258"],
        ["Moore, W. A., & Parks, D. R. (2012). Update for the logicle data scale including operational code implementations. ", "Cytometry Part A", ", 81A(4), 273\u2013277. ", "10.1002/cyto.a.22030"],
        ["Nguyen, R. et al. (2013). Quantifying spillover spreading for comparing instrument performance and aiding in multicolor panel design. ", "Cytometry Part A", ", 83(3), 306\u2013315. ", "10.1002/cyto.a.22251"],
        ["Maecker, H. T., & Trotter, J. (2006). Flow cytometry controls, instrument setup, and the determination of positivity. ", "Cytometry Part A", ", 69A(9), 1037\u20131042. ", "10.1002/cyto.a.20333"],
      ];
      const refsBox = h("details", { class: "card fcs-refs" }, h("summary", null, h("b", null, "Methodology, Caveats & References"), " \u00b7 ", h("span", { class: "fcs-ruo" }, "For Research Use Only (RUO)")),
        h("p", { class: "fcs-ruo" }, "For Research Use Only (RUO). Not for use in diagnostic procedures."),
        h("ul", { class: "fig-hint" },
          h("li", null, "File reading: FCS 2.0, 3.0, 3.1 and 3.2 are read, including per-channel $PnDATATYPE (integer, float and double channels in one file). Anything the reader had to repair is listed in the Integrity Guard badge; check the compensation matrix whenever it appears."),
          h("li", null, "Display scaling: the biexponential axis estimates its Neg-Width W from the 5th percentile of the negative events of each channel, W = (M \u2212 log10(T / |r|)) / 2 with M = 4.5 decades and T = 262,144, and the slider overrides it. The scale changes how events are drawn only; gMFI, median, CV and Stain Index are computed on the linear compensated or unmixed intensities. It is a display convention, not a correction of the data."),
          h("li", null, "Percentages: % Parent divides by the parent gate, % Root by all acquired events of the sample, and the gating path names every ancestor so the denominator is never ambiguous. A parent with fewer than 100 events gives a % Parent with a large Poisson error (CV of about 100 / \u221an %)."),
          h("li", null, "Compensation and spreading: compensation removes the average spillover but not its spreading error, which widens negative populations in the detectors that receive the signal; the Spillover Spreading Matrix shows where that limits a panel (Nguyen et al. 2013). Compensate with single-stain controls acquired at the same settings as the sample."),
          h("li", null, "Concatenation and Boolean gates: pool only samples with the same detector gains and identical transformation parameters; a Boolean gate combines two gates event by event and its % Parent is of all events."),
          h("li", null, "Scope: Xook is a lightweight browser workbench, not a validated or clinical analysis system. Its estimates (gate suggestions, Neg-Width, spillover from single stains) are starting points to review by eye.")),
        XK.benchCards && XK.benchCards.DATA["fcs-viewer"].validation ? h("h4", { class: "fcs-pop-h" }, "Validation & Precision") : null,
        XK.benchCards && XK.benchCards.DATA["fcs-viewer"].validation ? h("ul", { class: "fig-hint bcard-validation" }, XK.benchCards.DATA["fcs-viewer"].validation.map((v) => h("li", { html: v }))) : null,
        h("h4", { class: "fcs-pop-h" }, "References"),
        h("ol", null, REFERENCES.map((r) => h("li", null, r[0], h("i", null, r[1]), r[2], h("a", { href: "https://doi.org/" + r[3], target: "_blank", rel: "noopener noreferrer" }, "https://doi.org/" + r[3])))));
      function syncCompBar() { compInput.checked = !!state.comp; compInput.disabled = !state.tubes.length; }
      function syncAxisCtl() { yAxisCtl.classList.toggle("is-off", is1D(state.mode) || state.mode === "kinetics"); syncCofBar(); }
      stepsEl.classList.add("fcs-loaded-only");
      // ---------- suite mode bar: Analyze FCS / Panel & Spillover / MFI & Stain Index (js/lib/fcs-suite.js) ----------
      // Switching only hides and shows; samples, gates, compensation and every other state live in this closure.
      state.suiteMode = "analyze";
      const modeBar = h("div", { class: "fcs-modebar", role: "tablist", "aria-label": "Workbench mode" });
      const modeBtns = {}, modeHosts = {}, modeViews = {};
      const suiteBox = h("div", { class: "fcs-suite" });
      let panelUndo = null;   // snapshot taken by the last "Apply Panel & Matrix to FCS"
      const copyMatrix = (m) => (m ? { names: m.names.slice(), matrix: m.matrix.map((r) => r.slice()) } : null);
      const suiteCtx = {
        tubes: () => state.tubes, activeTube,
        measuredSsm: () => state.ssm,
        gates: () => state.gates.map((g) => ({ id: g.id, name: g.name })),
        columns: (t) => columnsOf(t).columns,
        mask: (t, gateId) => popMask(t, gateId),
        fluor: (ds) => ds.channels.filter((c) => !c.isScatter && !c.isTime && !c.synthetic),
        activeMatrix: () => { const m = activeMatrix(); return m ? copyMatrix(m) : null; },
        sourceOfMatrix: () => (state.compSource === "custom" ? "the imported or single-stain matrix in use" : "$SPILLOVER stored in the file"),
        goAnalyze: () => setMode("analyze"),
        canUndo: () => !!panelUndo,
        /** Install a panel matrix and Fluorophore \u00b7 Antigen labels through the normal compensation path; undoable. */
        apply(sp) {
          const tubes = state.tubes.filter((t) => sp.names.every((nm) => t.ds.channels.some((c) => c.name === nm)));
          if (!tubes.length) return { ok: false, error: "no loaded sample has all the mapped detectors" };
          const probe = P.compensate(tubes[0].ds.columns.map((c) => c.subarray(0, 1)), tubes[0].ds.channels, { names: sp.names, matrix: sp.matrix });
          if (!probe.applied) return { ok: false, error: probe.reason };
          const snap = { custom: copyMatrix(state.custom), note: state.customNote, source: state.compSource, comp: state.comp, labels: [] };
          state.tubes.forEach((t) => t.ds.channels.forEach((c) => { const L = sp.labels[c.name]; if (L) { snap.labels.push([c, c.label, c.stain]); c.label = L.label; c.stain = L.stain; } }));
          state.custom = { names: sp.names.slice(), matrix: sp.matrix.map((r) => r.slice()) };
          state.customNote = "panel matrix " + (++state.mat.seq) + ": " + sp.note;
          state.compSource = "custom"; compSrc.value = "custom"; state.comp = true; compBox.querySelector("input").checked = true;
          panelUndo = snap;
          cache.clear(); invalidate(); fillSelects(); refreshAll();
          return { ok: true, tubes: tubes.length };
        },
        undo() {
          const snap = panelUndo; if (!snap) return;
          snap.labels.forEach(([c, label, stain]) => { c.label = label; c.stain = stain; });
          state.custom = snap.custom; state.customNote = snap.note; state.compSource = snap.source; compSrc.value = snap.source;
          state.comp = snap.comp; compBox.querySelector("input").checked = snap.comp;
          panelUndo = null;
          cache.clear(); invalidate(); fillSelects(); refreshAll();
        },
      };
      function setMode(m) {
        state.suiteMode = m;
        Object.keys(modeBtns).forEach((k) => { modeBtns[k].classList.toggle("is-on", k === m); modeBtns[k].setAttribute("aria-selected", k === m ? "true" : "false"); });
        analyzeBox.hidden = m !== "analyze"; suiteBox.hidden = m === "analyze";
        if (m === "analyze") { refreshAll(); return; }
        if (!modeViews[m]) modeViews[m] = m === "panel" ? XK.fcsSuite.mountPanel(modeHosts[m], suiteCtx) : XK.fcsSuite.mountMfi(modeHosts[m], suiteCtx);
        else modeViews[m].refresh();
        Object.keys(modeHosts).forEach((k) => { modeHosts[k].hidden = k !== m; });
      }
      [["analyze", "Analyze FCS"], ["panel", "Panel & Spillover"], ["mfi", "MFI & Stain Index"]].forEach(([k, label]) => {
        const b = h("button", { type: "button", class: "fcs-mode" + (k === "analyze" ? " is-on" : ""), role: "tab", "aria-selected": k === "analyze" ? "true" : "false" }, label);
        b.addEventListener("click", () => setMode(k));
        modeBtns[k] = b; modeBar.appendChild(b);
        if (k !== "analyze") { modeHosts[k] = h("div", { class: "fcs-suite-view", hidden: "" }); suiteBox.appendChild(modeHosts[k]); }
      });
      suiteBox.hidden = true;
      // Everything that belongs to Analyze FCS (workspace tabs, plot area, Batch statistics, export bar) lives in one box,
      // so the Panel and MFI views never show FCS batch tables.
      // ---------- Centered modals: every secondary panel opens in one dialog ----------
      const mobileBanner = h("p", { class: "fcs-mobile-banner", role: "note" }, "Open on desktop or tablet for interactive gating & full analysis");
      const bstHost = h("div", { class: "fcs-bst-host" });
      const bst = XK.fcsStatsTable.mount(bstHost, {
        h, state: state.bst = state.bst || {},
        rows: computeRows,
        samples: () => state.tubes.filter((q) => q.role === "sample").map((q) => ({ name: q.name, group: q.group || (q.tags && q.tags.Group) || "" })),
        gates: () => state.gates.filter((g) => g.type !== "bool" && !g.thr).map((g) => ({ id: g.id, name: g.name })),
        mfiLabel: () => { const c = chanOf(state.mfi); return c ? (c.label || c.name) : "the MFI channel"; },
        focus: (name, gateId) => {
          const i = state.tubes.findIndex((q) => q.name === name); if (i < 0) return;
          closeModal(); state.active = i; state.activeGate = gateId; state.selGate = null; refreshAll();
        },
      });
      bstSync = () => { if (MD.cur === "stats") bst.refresh(); };
      const moreStats = h("details", { class: "fcs-bst-more" }, h("summary", null, "Per-gate detail, group tests and derived columns"), statsHost);
      const modalStage = h("div", { class: "fig-stage fcs-stage fcs-modal-stage" });
      const stylePanel = styleMenu.querySelector(".fcs-pop-panel"), mergePanel = mergeMenu.querySelector(".fcs-pop-panel");
      const MD = { cur: null };
      const mClose = h("button", { type: "button", class: "btn fcs-modal-x", "aria-label": "Close", title: "Close (Esc)" }, XK.ui.glyph("close", 14));
      MD.title = h("b", { class: "fcs-modal-title" }); MD.side = h("div", { class: "fcs-modal-side" }); MD.main = h("div", { class: "fcs-modal-main" });
      MD.card = h("div", { class: "fcs-modal-card" }, h("div", { class: "fcs-modal-head" }, MD.title, mClose), h("div", { class: "fcs-modal-body" }, MD.side, MD.main));
      MD.el = h("div", { class: "fcs-modal", role: "dialog", "aria-modal": "true", hidden: "hidden" }, MD.card);
      composer.body = MD.main;
      const qcHome = h("div", { hidden: "hidden" });
      qcHome.appendChild(qcHost);
      const MODALS = {
        stats: { title: "Batch Stats Table", wide: true, mount() { MD.main.append(bstHost, moreStats); renderStats(); } },
        compose: { title: "Compose Figure", wide: true,
          mount() { MD.side.appendChild(panes.studio); composer.open = true; state.tab = "studio"; applyTab(); syncStudioControls(); draw(); },
          unmount() { composer.open = false; state.studio.full = false; state.tab = "plot"; applyTab(); draw(); } },
        export: { title: "Export & Figure", mount() { exportHolder.hidden = false; MD.main.append(exportBar, exportActions); },
          unmount() { exportHolder.hidden = true; exportHolder.appendChild(exportBar); } },
        qc: { title: "QC Diagnostics", wide: true, w: "880px",
          mount() { if (!["rate", "pair", "ssm"].includes(state.qcView)) state.qcView = "rate"; qcHost.hidden = false; MD.main.appendChild(qcHost); renderQC(); },
          unmount() { qcHost.hidden = true; qcHome.appendChild(qcHost); } },
        comp: { title: "Compensation Matrix", mount() { MD.main.appendChild(panes.comp); renderComp(); renderTubeCard(); } },
        style: { title: "Plot Style & Axis Settings", mount() { MD.main.appendChild(stylePanel); styleMenu.fill(); } },
        bool: { title: "Boolean gates & templates", mount() { MD.main.appendChild(boolBox); } },
        merge: { title: "Templates & Merge", mount() { MD.main.appendChild(mergePanel); } },
        models: { title: "Single-Cell Explorer & Models", wide: true,
          mount() { MD.side.append(panes.models, panes.fit, panes.cluster); MD.main.append(modalStage, fitHost, clHost); stage = modalStage; tabBtns.models.click(); },
          unmount() { if (state.fit.mode !== "off") setFitMode("off"); stage = plotStage; modalStage.textContent = ""; state.tab = "plot"; applyTab(); draw(); } },
      };
      function closeModal() {
        if (!MD.cur) return;
        const def = MODALS[MD.cur]; MD.cur = null;
        MD.el.hidden = true; document.body.classList.remove("fcs-modal-open");
        if (def.unmount) def.unmount();
        MD.side.textContent = ""; MD.main.textContent = "";
      }
      function openModal(id) {
        if (!MODALS[id] || (id !== "bool" && id !== "merge" && id !== "style" && !state.tubes.length && id !== "comp")) { if (MODALS[id] && !state.tubes.length) errorEl.textContent = "Open an FCS sample first."; return; }
        closeModal();
        const def = MODALS[id]; MD.cur = id; MD.title.textContent = def.title;
        MD.card.style.maxWidth = def.w || ""; MD.card.classList.toggle("is-wide", !!def.wide); MD.card.classList.toggle("is-compact", !def.wide);
        MD.el.hidden = false; document.body.classList.add("fcs-modal-open");
        def.mount(); MD.side.classList.toggle("is-empty", !MD.side.childNodes.length);
        mClose.focus();
      }
      mClose.addEventListener("click", closeModal);
      MD.el.addEventListener("click", (e) => { if (e.target === MD.el) closeModal(); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && MD.cur && !(state.studio.full && MD.cur === "compose") && !document.querySelector("details.fcs-pop[open]")) closeModal(); });
      document.body.appendChild(MD.el);
      const openComposer = () => openModal("compose");

      // Live cohort card: one cached offscreen mini-plot per sample, drawn for the population and axes of the active plot.
      const cohortGrid = h("div", { class: "fcs-cohort-grid", role: "list" });
      const cohortSub = h("span", { class: "fcs-cohort-sub" });
      const miniCache = new Map();
      function miniCanvas(t, W, H, sig) {
        const cx = chanOf(state.xName), cy = chanOf(state.yName);
        if (!cx || !cy) return null;
        const xi = chanIndex(t.ds, cx.name), yi = chanIndex(t.ds, cy.name);
        if (xi < 0 || yi < 0) return null;
        const cs = columnsOf(t), cols = cs.columns, ax = axisFor(t, cols[xi], cx), ay = axisFor(t, cols[yi], cy);
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const key = [t.id, cs.key, sig, ax.lo, ax.hi, ay.lo, ay.hi, ax.sp.kind, ax.sp.cof, ay.sp.kind, ay.sp.cof, W, H, dpr].join("|");
        const hit = miniCache.get(t.id);
        if (hit && hit.key === key) return hit.c;
        const c = document.createElement("canvas");
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
        const g = c.getContext("2d"); g.scale(dpr, dpr);
        g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
        const N = 44, bins = new Uint16Array(N * N), mask = popMask(t, state.activeGate);
        let top = 0;
        G.subsampleIndices(t.ds.count, 6000).forEach((e) => {
          if (mask && !mask[e]) return;
          const a = (ax.f(cols[xi][e]) - ax.lo) / (ax.hi - ax.lo), b = (ay.f(cols[yi][e]) - ay.lo) / (ay.hi - ay.lo);
          if (!(a >= 0 && a < 1 && b >= 0 && b < 1)) return;
          const k = Math.floor(b * N) * N + Math.floor(a * N); bins[k]++; if (bins[k] > top) top = bins[k];
        });
        const cw = W / N, ch = H / N;
        for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) {
          const v = bins[r * N + q]; if (!v) continue;
          g.fillStyle = XK.fcsStyle.colourAt(state.style.palette, Math.sqrt(v / top));
          g.fillRect(q * cw, H - (r + 1) * ch, cw + 0.5, ch + 0.5);
        }
        // Rectangle child gates on the same axes, outlined.
        g.strokeStyle = "#334155"; g.lineWidth = 1;
        state.gates.forEach((q) => {
          if ((q.parent || null) !== (state.activeGate || null) || q.type !== "rect" || q.x !== cx.name || q.y !== cy.name || !q.rect || q.thr) return;
          const X = (v) => ((v - ax.lo) / (ax.hi - ax.lo)) * W, Y = (v) => H - ((v - ay.lo) / (ay.hi - ay.lo)) * H;
          g.strokeRect(X(q.rect.x0), Y(q.rect.y1), X(q.rect.x1) - X(q.rect.x0), Y(q.rect.y0) - Y(q.rect.y1));
        });
        miniCache.set(t.id, { key, c });
        return c;
      }
      const samplesList = h("div", { class: "fcs-samples-list", role: "list" });
      function renderSamples() {
        samplesList.textContent = "";
        if (!state.tubes.length) { samplesList.appendChild(h("p", { class: "fig-hint" }, "Loaded samples are listed here.")); return; }
        state.tubes.forEach((t, i) => {
          const e = state.activeGate ? masksFor(t).get(state.activeGate) : null, pct = e ? (e.parentCount ? (e.count / e.parentCount) * 100 : NaN) : 100, cond = t.group || (t.tags && t.tags.Group) || "";
          const row = h("button", { type: "button", role: "listitem", class: "fcs-srow" + (i === state.active ? " is-active" : ""), title: t.name + (cond ? " (" + cond + ")" : "") },
            h("span", { class: "fcs-tube-dot", style: "background:" + (cond ? condColour(cond) : TUBE_COLOURS[i % TUBE_COLOURS.length]) }), h("span", { class: "fcs-srow-name" }, t.name), h("span", { class: "fcs-srow-pct" }, pctTxt(pct)));
          row.addEventListener("click", () => { if (i !== state.active) { state.active = i; afterTubes(false); } });
          samplesList.appendChild(row);
        });
      }
      let cohortRaf = 0;
      function renderCohort() {
        cohortRaf = 0;
        const on = state.tubes.length > 0 && !MD.cur;
        renderSamples();
        if (!on) { cohortGrid.textContent = ""; if (!state.tubes.length) cohortGrid.appendChild(h("p", { class: "fig-hint" }, "Live mini-plots of every loaded sample appear here.")); return; }
        const sig = JSON.stringify(state.style) + JSON.stringify(state.manual) + JSON.stringify(state.gates) + "|" + (state.activeGate || "") + "|" + state.xName + "|" + state.yName;
        const picked = state.tubes.filter((q) => q.sel), shown = state.selMode && picked.length ? picked : state.tubes;
        const par = state.activeGate ? (state.gates.find((g) => g.id === state.activeGate) || {}).name : "All events";
        cohortSub.textContent = shown.length + " sample" + (shown.length === 1 ? "" : "s") + " \u00b7 " + (par || "All events") + " on " + (state.xName || "") + " / " + (state.yName || "");
        cohortGrid.textContent = "";
        const W = 150, H = 110;
        shown.forEach((t) => {
          const i = state.tubes.indexOf(t), e = state.activeGate ? masksFor(t).get(state.activeGate) : null;
          const pct = e ? (e.parentCount ? (e.count / e.parentCount) * 100 : NaN) : 100;
          const cv = miniCanvas(t, W, H, sig);
          const view = h("canvas", { class: "fcs-tile-cv", width: cv ? cv.width : 1, height: cv ? cv.height : 1, "aria-hidden": "true" });
          if (cv) view.getContext("2d").drawImage(cv, 0, 0);
          const bar = h("span", { class: "fcs-tile-bar", "aria-hidden": "true" }, h("i", { style: "width:" + (isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0) + "%" }));
          const cond = t.group || (t.tags && t.tags.Group) || "";
          const tile = h("button", { type: "button", role: "listitem", class: "fcs-tile" + (i === state.active ? " is-active" : "") + (state.selMode && t.sel ? " is-sel" : ""), "data-tube": t.id, title: t.name + (cond ? " (" + cond + ")" : "") },
            h("span", { class: "fcs-tile-name" }, h("span", { class: "fcs-tube-dot", style: "background:" + TUBE_COLOURS[i % TUBE_COLOURS.length] }), h("span", { class: "fcs-tile-label" }, t.name), i === state.active ? h("span", { class: "fcs-tile-badge" }, "Active") : null),
            view, h("span", { class: "fcs-tile-stat" }, h("span", null, "% of Parent"), h("b", null, pctTxt(pct))), bar);
          tile.addEventListener("click", () => { if (state.selMode) { t.sel = !t.sel; renderStrip(); renderCohort(); } else if (i !== state.active) { state.active = i; afterTubes(false); } });
          cohortGrid.appendChild(tile);
        });
        for (const k of miniCache.keys()) if (!state.tubes.some((q) => q.id === k)) miniCache.delete(k);
      }
      cohortSync = () => { if (!cohortRaf) cohortRaf = requestAnimationFrame(renderCohort); };
      // Drag a marquee across the grid to select several samples (Select mode only; touch and mouse).
      {
        let m0 = null, box = null;
        cohortGrid.addEventListener("pointerdown", (e) => {
          if (!state.selMode) return;
          const r = cohortGrid.getBoundingClientRect(); m0 = { x: e.clientX, y: e.clientY, r, moved: false };
        });
        cohortGrid.addEventListener("pointermove", (e) => {
          if (!m0) return;
          if (!m0.moved && Math.hypot(e.clientX - m0.x, e.clientY - m0.y) < 6) return;
          m0.moved = true; e.preventDefault();
          if (!box) { box = h("div", { class: "fcs-marquee" }); cohortGrid.appendChild(box); }
          const x0 = Math.min(m0.x, e.clientX), y0 = Math.min(m0.y, e.clientY), x1 = Math.max(m0.x, e.clientX), y1 = Math.max(m0.y, e.clientY);
          box.style.cssText = "left:" + (x0 - m0.r.left) + "px;top:" + (y0 - m0.r.top) + "px;width:" + (x1 - x0) + "px;height:" + (y1 - y0) + "px";
          cohortGrid.querySelectorAll(".fcs-tile").forEach((el) => {
            const b = el.getBoundingClientRect(), hitIt = b.left < x1 && b.right > x0 && b.top < y1 && b.bottom > y0;
            const t = state.tubes.find((q) => q.id === el.getAttribute("data-tube")); if (t) { t.sel = hitIt; el.classList.toggle("is-sel", hitIt); }
          });
        });
        const end = (e) => { if (!m0) return; const moved = m0.moved; m0 = null; if (box) { box.remove(); box = null; } if (moved) { renderStrip(); cohortGrid.addEventListener("click", (ev) => ev.stopPropagation(), { capture: true, once: true }); } };
        cohortGrid.addEventListener("pointerup", end); cohortGrid.addEventListener("pointercancel", end);
      }
      shellSync = () => { cohortSync(); };

      const analyzeBox = h("div", { class: "fcs-analyze" });
      root.appendChild(modeBar);
      root.appendChild(analyzeBox);
      analyzeBox.appendChild(XK.tasks.pillEl());
      analyzeBox.appendChild(mobileBanner);
      analyzeBox.appendChild(tabBar);
      // Three columns: gates and samples on the left, file bar and plot in the centre, quick actions and the cohort feed on the right.
      const sideCard = (title, body, cls) => {
        const head = h("button", { type: "button", class: "fcs-side-head", "aria-expanded": "true" }, h("b", null, title), icon("chevD", 12));
        const card = h("section", { class: "card fcs-side " + cls }, head, h("div", { class: "fcs-side-body" }, body));
        head.addEventListener("click", () => { const c = card.classList.toggle("is-collapsed"); head.setAttribute("aria-expanded", c ? "false" : "true"); });
        if (window.matchMedia && window.matchMedia("(max-width: 1023px)").matches) { card.classList.add("is-collapsed"); head.setAttribute("aria-expanded", "false"); }
        return card;
      };
      plotStick.append(plotHead, toolbar, thrBar, ovrBar, statusEl, plotFrame, legendEl);
      const colL = h("aside", { class: "fcs-col fcs-col-l", "aria-label": "Gates and samples" }, sideCard("Gates", panes.gates, "fcs-side-gates"), sideCard("Samples", samplesList, "fcs-side-samples"));
      const colC = h("div", { class: "fcs-col fcs-col-c" }, integrityEl, stripWrap, errorEl, plotStick, sparkHost, qcHome, helpBox, previewCard,
        h("div", { class: "fcs-below" }, h("div", { class: "fcs-loaded-only" }, exportTrigger, exportHolder, supportStrip(false), h("div", { class: "card" }, methodsRow.el)), how, refsBox));
      const colR = h("aside", { class: "fcs-col fcs-col-r", "aria-label": "Actions and cohort comparison" }, sideCard("Quick Actions", quickActions, "fcs-side-qa"), sideCard("Live Cohort Comparison", h("div", null, cohortSub, cohortGrid), "fcs-side-cohort"));
      const wrap = h("div", { class: "fcs-wrap fcs-3col" }, colL, colC, colR);
      analyzeBox.appendChild(wrap);
      root.appendChild(suiteBox);
      // Hand-over from the stand-alone Panel or MFI page (the "Open in Full Workbench" buttons).
      const piped = XK.consumePipe && XK.consumePipe("fcs-viewer", root);
      if (piped && piped.payload && piped.payload.kind === "fcs-suite") {
        const pl = piped.payload;
        setTimeout(() => {
          if (pl.mode === "panel" && pl.panel) { setMode("panel"); modeViews.panel.accept(pl.panel); }
          else if (pl.mode === "mfi" && pl.mfi) { setMode("mfi"); modeViews.mfi.accept(pl.mfi); }
        }, 0);
      }
      // The tool page header shrinks (title only) so the whole workstation sits on one screen.
      setTimeout(() => { const pg = root.closest && root.closest(".page"); if (pg) pg.classList.add("fcs-page"); }, 0);
      applyTab();
      // Guided Tour and Quick Manual (js/lib/guided-tour.js); the hooks give the tour access to this closure.
      XK.guidedTour.register("fcs-viewer", XK.tourContent.fcs({
        ensure: () => { if (!state.tubes.length) loadDemo("pbmc"); },
        goTo: (ws) => { if (tabBtns[ws] && WS_OF[state.tab] !== ws) tabBtns[ws].click(); },
        samples: () => stripWrap, plotStyle: () => styleGrp, comp: () => compBar, tools: () => toolbar, workspaces: () => colR, exportBar: () => exportBar,
      }));
      function sourceData() {
        if (state.fit.mode !== "off") return fitSource();
        const f = (v) => (isFinite(v) ? +v.toFixed(4) : "");
        return { columns: ["Sample", "Gate", "Events", "% Parent", "% Root", "Mean MFI", "Median MFI", "Geometric mean MFI", "CV%", "Robust CV%", "rSD", "Stain Index"],
          rows: lastRows.map((r) => [r.sample, r.gate, r.events, f(r.pctParent), f(r.pctTotal), f(r.mean), f(r.median), f(r.gmean), f(r.cv), f(r.rcv), f(r.rsd), f(r.si)]),
          comments: ["MFI channel: " + state.mfi, "Compensation: " + (state.comp ? state.compSource : "none"), "Statistics use all events", "gMFI: geometric mean of events above zero", "Robust CV% = 1.4826 x MAD / median x 100", "Stain Index = (median in - median out) / (2 x 1.4826 x MAD out), 1D interval gates only"] };
      }

      // Hand-over round trip: the open samples and the analysis settings are kept in tab memory while another tool
      // is open, and put back when the person steps back here (XK.pipe.keep / takeHeld, js/lib/pipe.js).
      if (XK.pipe && XK.pipe.keep) {
        XK.pipe.keep("fcs-viewer", () => (state.tubes.length || state.gates.length
          ? { tubes: state.tubes.map((q) => ({ name: q.name, role: q.role, ds: q.ds })), session: JSON.parse(G.sessionToJSON(sessionSnapshot())) } : null));
        const back = XK.pipe.takeHeld("fcs-viewer");
        if (back) {
          try {
            back.tubes.forEach((q) => { if (!state.tubes.some((o) => o.name === q.name)) addTube(q.ds, q.name, q.role || "sample"); });
            cache.clear(); alignCache.clear(); invalidate(); afterTubes(!state.xName);
            applySession(back.session);
            statusEl.textContent = "Restored your FCS analysis as you left it.";
          } catch (e) { errorEl.textContent = "Could not restore the previous FCS analysis: " + e.message; }
        }
      }

      refreshAll();
    },
  });
})(window.XK);
