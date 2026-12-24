/* Plate reader analyzer: blank, fit a standard curve, read the samples off it, flag noisy replicates and cherry-pick wells. */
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
  const COL = { blank: "#9aa0a6", standard: "#2b6cb0", control: "#7c4dbd", sample: "#1a8a7a", flag: "#d64545", pick: "#14181f" };

  /** Round tick positions between lo and hi. */
  function niceTicks(lo, hi, n) {
    const span = hi - lo || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).filter((s) => s >= raw)[0] || mag * 10;
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toPrecision(10));
    return out;
  }

  XK.registerTool({
    id: "plate-reader-analyzer", title: "Plate reader analyzer", symbol: "Pa", category: "Proteins, Assays & Plots",
    needs: ["plot", "figui", "platereader"],
    summary: "Fit a linear or 4PL standard curve to a 96 or 384-well plate, read samples, flag noisy replicates and cherry-pick wells for the robot.",
    keywords: "plate reader analyzer 96 well 384 well absorbance fluorescence standard curve 4pl four parameter logistic linear regression r2 blank subtraction replicate cv bca protein assay elisa od600 "
      + "growth curve interpolation cherry pick worklist threshold hit picking opentrons robot closed loop",
    render(root) {
      const F = XK.figui, A = XK.plateAnalysis;
      const store = XK.store("plate-reader-analyzer", { example: "", readings: "", map: "", model: "auto", unit: "", cv: "15", logx: false,
        mode: "conc-gt", threshold: "", volume: "10", dest: "96", byColumn: true });
      const st = store.data;
      let result = null, matrix = null, cp = null, curveSvg = null;

      // ---- inputs ----
      const area = (id, rows, placeholder, value, onInput) => {
        const t = h("textarea", { rows: String(rows), spellcheck: "false", placeholder, class: "pa-area" });
        t.id = t.name = id; t.value = value || "";
        t.addEventListener("input", onInput);
        return t;
      };
      const readIn = area("pa-readings", 9, "8 rows of 12 values (96-well) or 16 rows of 24 (384-well), tab, comma or space separated", st.readings, () => { st.readings = readIn.value; st.example = ""; exSel.value = ""; store.touch(); run(); });
      const mapIn = area("pa-map", 9, "The same shape. B = blank, a number = standard concentration, Ctrl = control, any other text = a sample (equal text = replicates)", st.map, () => { st.map = mapIn.value; st.example = ""; exSel.value = ""; store.touch(); run(); });
      const exSel = F.select(st.example, [{ value: "", label: "Your own data" }, { value: "bca", label: "BCA protein assay (demo)" }, { value: "elisa", label: "ELISA standard curve (demo)" }, { value: "od600", label: "OD600 bacterial growth (demo)" }], () => loadDemo(exSel.value));
      exSel.id = exSel.name = "pa-example";
      const modelSel = F.select(st.model, [{ value: "auto", label: "Auto (4PL with 5+ points, else linear)" }, { value: "linear", label: "Linear regression" }, { value: "4pl", label: "4-parameter logistic (4PL)" }, { value: "none", label: "No curve (blanked signal only)" }], () => { st.model = modelSel.value; store.touch(); run(); });
      modelSel.id = modelSel.name = "pa-model";
      const unitIn = F.textInput(st.unit, "e.g. \u00b5g/mL", () => { st.unit = unitIn.value; store.touch(); run(); }); unitIn.id = unitIn.name = "pa-unit";
      const cvIn = F.textInput(st.cv, "15", () => { st.cv = cvIn.value; store.touch(); run(); }); cvIn.id = cvIn.name = "pa-cv"; cvIn.inputMode = "decimal";
      const logBox = F.checkbox("Log concentration axis", st.logx, () => { st.logx = logBox.querySelector("input").checked; store.touch(); drawCurve(); });
      logBox.querySelector("input").id = logBox.querySelector("input").name = "pa-logx";
      const modeSel = F.select(st.mode, Object.keys(A.MODES).map((k) => ({ value: k, label: A.MODES[k].label })), () => { st.mode = modeSel.value; store.touch(); run(); });
      modeSel.id = modeSel.name = "pa-filter";
      const thrIn = F.textInput(st.threshold, "e.g. 0.6", () => { st.threshold = thrIn.value; store.touch(); run(); }); thrIn.id = thrIn.name = "pa-threshold"; thrIn.inputMode = "decimal";
      const volIn = F.textInput(st.volume, "10", () => { st.volume = volIn.value; store.touch(); run(); }); volIn.id = volIn.name = "pa-volume"; volIn.inputMode = "decimal";
      const destSel = F.select(st.dest, [{ value: "96", label: "96-well plate" }, { value: "384", label: "384-well plate" }], () => { st.dest = destSel.value; store.touch(); run(); }); destSel.id = destSel.name = "pa-dest";
      const orderSel = F.select(st.byColumn ? "column" : "row", [{ value: "column", label: "Column by column" }, { value: "row", label: "Row by row" }], () => { st.byColumn = orderSel.value === "column"; store.touch(); run(); }); orderSel.id = orderSel.name = "pa-order";
      const fileIn = h("input", { type: "file", accept: ".csv,.tsv,.txt,text/plain,text/csv", hidden: "hidden" });
      fileIn.setAttribute("data-no-remember", "1");
      fileIn.addEventListener("change", () => {
        const f = fileIn.files && fileIn.files[0];
        if (!f) return;
        const rd = new FileReader();
        rd.onload = () => { readIn.value = String(rd.result || "").slice(0, 200000); st.readings = readIn.value; st.example = ""; exSel.value = ""; store.touch(); run(); };
        rd.readAsText(f); fileIn.value = "";
      });

      const btn = (label, fn, cls, title) => { const b = h("button", { type: "button", class: "btn" + (cls ? " " + cls : ""), title: title || null }, label); b.addEventListener("click", fn); return b; };
      const table2 = (head, rows) => h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, head.map((c) => h("th", null, c)))),
        h("tbody", null, rows.map((r) => h("tr", { class: r.cls || null }, (r.cells || r).map((c) => h("td", null, c)))))));

      function loadDemo(id) {
        if (!id) { st.example = ""; store.touch(); return; }
        const d = A.demo(id);
        st.example = id; readIn.value = st.readings = d.readings; mapIn.value = st.map = d.map; st.unit = unitIn.value = d.unit; st.model = modelSel.value = d.model;
        st.mode = modeSel.value = d.filter.mode; st.threshold = thrIn.value = d.filter.threshold; exNote.textContent = d.note;
        store.touch(); run();
      }
      const exNote = h("p", { class: "fig-hint" }, "");

      // ---- outputs ----
      const stage = h("div", { class: "fig-stage" });
      const plateHost = h("div", { class: "fig-stage" });
      const alertHost = h("div"), qcHost = h("div"), stdHost = h("div"), sampleHost = h("div"), pickHost = h("div"), formulaHost = h("div");
      const methodsRow = XK.methodsCite.row();
      const unit = () => (st.unit || "").trim();

      function run() {
        const reading = A.parseMatrix(readIn.value);
        matrix = reading;
        const mp = A.parseMap(mapIn.value, reading.format);
        result = null;
        if (reading.values.length && Object.keys(mp.wells).length) result = A.analyze(reading.values, mp.wells, { model: st.model, cvLimit: parseFloat(st.cv) || 15 });
        const items = [];
        if (!reading.values.length) items.push(reading.errors[0]); else reading.errors.forEach((t) => items.push(t));
        if (reading.values.length && !Object.keys(mp.wells).length) items.push("Fill in the well map: B for blanks, a number for each standard, and a name for each sample.");
        mp.errors.forEach((t) => items.push(t));
        if (result) result.notes.forEach((t) => items.push(t));
        alertHost.textContent = "";
        if (result && result.qc.flagged) items.push(result.qc.flagged + " sample group" + (result.qc.flagged === 1 ? " has" : "s have") + " replicates above " + result.qc.cvLimit + "% CV; look at the plate before using their mean.");
        if (result && result.qc.outOfRange) items.push(result.qc.outOfRange + " sample group" + (result.qc.outOfRange === 1 ? " has" : "s have") + " wells outside the range of the standards; dilute and re-read them rather than extrapolating.");
        if (result && result.qc.lowRecovery) items.push(result.qc.lowRecovery + " standard" + (result.qc.lowRecovery === 1 ? " is" : "s are") + " back-calculated outside 80\u2013120% of its nominal value.");
        const box = XK.benchAlerts(items.filter(Boolean)); if (box) alertHost.appendChild(box);
        drawCurve(); drawPlate(); renderTables(); renderPick();
      }

      // ---- the calibration curve ----
      function drawCurve() {
        stage.textContent = ""; curveSvg = null;
        if (!result) return;
        if (!result.fit) {
          stage.appendChild(h("p", { class: "fig-hint" }, result.standards.length ? "Not enough standards for the chosen fit; the table shows blanked signals." : "No standards are mapped, so the table shows blanked signals only. Put the concentration of each standard in the well map to fit a curve."));
          return;
        }
        const W = 620, H = 380, m = { l: 62, r: 16, t: 28, b: 52 }, pw = W - m.l - m.r, ph = H - m.t - m.b;
        const xsAll = result.standards.map((s) => s.conc).concat(result.samples.map((s) => s.conc).filter((v) => v !== null));
        const xmax = Math.max.apply(null, xsAll) * 1.05 || 1;
        const pos = result.standards.map((s) => s.conc).filter((c) => c > 0);
        const useLog = st.logx && pos.length >= 2;
        const xmin = useLog ? Math.min.apply(null, pos) / 1.5 : 0;
        const X = (v) => m.l + (useLog ? (Math.log10(Math.max(v, xmin)) - Math.log10(xmin)) / (Math.log10(xmax) - Math.log10(xmin)) : (v - xmin) / (xmax - xmin)) * pw;
        const sigs = result.standards.map((s) => s.signal).concat(result.samples.map((s) => s.signal));
        const ylo = Math.min(0, Math.min.apply(null, sigs)), yhi = Math.max.apply(null, sigs) * 1.08 || 1;
        const Y = (v) => m.t + (1 - (v - ylo) / (yhi - ylo)) * ph;
        const svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: "100%", role: "img", "aria-label": "Standard curve", class: "fig-svg", xmlns: NS, style: "max-width:" + W + "px" });
        svg.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: "#fff" }));
        niceTicks(ylo, yhi, 6).forEach((t) => {
          svg.appendChild(el("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), stroke: "#e3e6ea" }));
          svg.appendChild(el("text", { x: m.l - 8, y: Y(t) + 4, "text-anchor": "end", "font-size": 11, fill: "#444" }, A.fmt(t)));
        });
        (useLog ? [1, 10, 100, 1000, 10000, 100000].filter((t) => t >= xmin && t <= xmax) : niceTicks(xmin, xmax, 6)).forEach((t) => {
          svg.appendChild(el("line", { x1: X(t), x2: X(t), y1: m.t, y2: H - m.b, stroke: "#eef0f3" }));
          svg.appendChild(el("text", { x: X(t), y: H - m.b + 16, "text-anchor": "middle", "font-size": 11, fill: "#444" }, A.fmt(t)));
        });
        svg.appendChild(el("rect", { x: m.l, y: m.t, width: pw, height: ph, fill: "none", stroke: "#555" }));
        // fitted line
        const f = result.fit, pts = [], N = 140;
        for (let i = 0; i <= N; i++) {
          const x = useLog ? xmin * Math.pow(xmax / xmin, i / N) : xmin + (xmax - xmin) * i / N;
          const y = f.model === "linear" ? A.linearPredict(f, x) : A.fourPLPredict(f, x);
          if (y >= ylo - (yhi - ylo) && y <= yhi + (yhi - ylo)) pts.push(X(x).toFixed(1) + "," + Math.max(m.t, Math.min(H - m.b, Y(y))).toFixed(1));
        }
        svg.appendChild(el("polyline", { points: pts.join(" "), fill: "none", stroke: COL.standard, "stroke-width": 2 }));
        Object.keys(result.wells).map((n) => result.wells[n]).filter((w) => w.type === "sample" && w.conc !== null).forEach((w) => {
          const c = el("path", { d: "M" + X(w.conc) + " " + (Y(w.signal) - 4) + " l4 4 l-4 4 l-4 -4 z", fill: w.flags.length ? COL.flag : COL.sample, opacity: 0.8 });
          c.appendChild(el("title", null, w.well + " " + w.label + ": " + A.fmt(w.conc) + " " + unit() + (w.flags.length ? " (" + w.flags.join(", ") + ")" : "")));
          svg.appendChild(c);
        });
        result.standards.forEach((s) => s.wells.forEach((n) => {
          const w = result.wells[n], c = el("circle", { cx: X(s.conc), cy: Y(w.signal), r: 4.5, fill: COL.standard, stroke: "#fff", "stroke-width": 1 });
          c.appendChild(el("title", null, n + ": " + A.fmt(s.conc) + " " + unit() + ", signal " + A.fmt(w.signal)));
          svg.appendChild(c);
        }));
        const eq = f.model === "linear" ? "y = " + A.fmt(f.slope) + " x " + (f.intercept < 0 ? "\u2212 " : "+ ") + A.fmt(Math.abs(f.intercept)) : "4PL: a " + A.fmt(f.a) + ", b " + A.fmt(f.b) + ", c " + A.fmt(f.c) + ", d " + A.fmt(f.d);
        svg.appendChild(el("text", { x: m.l + 10, y: m.t + 18, "font-size": 13, "font-weight": 600, fill: "#222" }, (f.model === "linear" ? "Linear fit" : "4PL fit") + "   R\u00b2 = " + f.r2.toFixed(4)));
        svg.appendChild(el("text", { x: m.l + 10, y: m.t + 35, "font-size": 11, fill: "#555" }, eq));
        svg.appendChild(el("text", { x: m.l + pw / 2, y: H - 10, "text-anchor": "middle", "font-size": 12, fill: "#222" }, "Concentration" + (unit() ? " (" + unit() + ")" : "")));
        const yl = el("text", { x: 16, y: m.t + ph / 2, "text-anchor": "middle", "font-size": 12, fill: "#222", transform: "rotate(-90 16 " + (m.t + ph / 2) + ")" }, "Blanked signal");
        svg.appendChild(yl);
        curveSvg = svg;
        stage.appendChild(svg);
        const other = f.model === "linear" ? result.fits["4pl"] : result.fits.linear;
        stage.appendChild(h("p", { class: "fig-hint" }, "R\u00b2 of the other fit: " + (other ? (f.model === "linear" ? "4PL " : "linear ") + other.r2.toFixed(4) : "not available (needs " + (f.model === "linear" ? "5 standards over 4 concentrations" : "2 standards") + ")") + ". Blue circles are standards, diamonds are sample wells (red when flagged)."));
        stage.appendChild(F.exportBar(() => curveSvg, "plate-reader-standard-curve"));
      }

      // ---- the plate view ----
      function drawPlate() {
        plateHost.textContent = "";
        if (!matrix || !matrix.values.length) return;
        const fm = A.FORMATS[matrix.format], big = matrix.format === 384, cell = big ? 15 : 28, ox = 26, oy = 22;
        const W = ox + fm.cols * cell + 8, H = oy + fm.rows * cell + 8;
        const svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: "100%", role: "img", "aria-label": "Plate view", class: "fig-svg", xmlns: NS, style: "max-width:" + Math.min(W * 1.6, 760) + "px" });
        const maxSig = result ? Math.max.apply(null, Object.keys(result.wells).map((n) => result.wells[n].signal).concat([1e-9])) : 1;
        const picked = new Set(cp ? cp.picked.map((w) => w.well) : []);
        for (let c = 0; c < fm.cols; c++) if (!big || c % 2 === 0 || c === fm.cols - 1) svg.appendChild(el("text", { x: ox + c * cell + cell / 2, y: oy - 7, "text-anchor": "middle", "font-size": big ? 7 : 10, fill: "#555" }, c + 1));
        for (let r = 0; r < fm.rows; r++) svg.appendChild(el("text", { x: ox - 8, y: oy + r * cell + cell / 2 + 3, "text-anchor": "end", "font-size": big ? 7 : 10, fill: "#555" }, A.ROW_LETTERS[r]));
        for (let r = 0; r < fm.rows; r++) for (let c = 0; c < fm.cols; c++) {
          const n = A.wellName(r, c), w = result && result.wells[n];
          const cx = ox + c * cell + cell / 2, cy = oy + r * cell + cell / 2, rad = cell / 2 - 1.5;
          if (!w) { svg.appendChild(el("circle", { cx, cy, r: rad, fill: "none", stroke: "#cfd3d8" })); continue; }
          const flagged = w.flags.length > 0;
          const g = el("circle", { cx, cy, r: rad, fill: COL[w.type], "fill-opacity": w.type === "sample" ? 0.25 + 0.75 * Math.max(0, Math.min(1, w.signal / maxSig)) : 0.85,
            stroke: picked.has(n) ? COL.pick : (flagged ? COL.flag : "#fff"), "stroke-width": picked.has(n) ? 2.2 : (flagged ? 2 : 0.5) });
          g.appendChild(el("title", null, n + " " + w.label + ", signal " + A.fmt(w.signal) + (w.conc !== null && w.type === "sample" ? ", " + A.fmt(w.conc) + " " + unit() : "") + (flagged ? " (" + w.flags.join(", ") + ")" : "") + (picked.has(n) ? ", picked" : "")));
          svg.appendChild(g);
        }
        plateHost.appendChild(svg);
        plateHost.appendChild(h("p", { class: "fig-hint" }, "Plate view: grey blank, blue standard, purple control, green sample (darker is a stronger signal). A red ring marks a flagged well and a black ring a well picked for the robot."));
      }

      // ---- tables ----
      function renderTables() {
        qcHost.textContent = ""; stdHost.textContent = ""; sampleHost.textContent = ""; formulaHost.textContent = "";
        if (!result) { methodsRow.set(() => ""); return; }
        const u = unit(), fmtc = (v) => (v === null || v === undefined ? "\u2013" : A.fmt(v));
        const f = result.fit;
        qcHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Plate QC"),
          h("dl", { class: "rows" },
            h("dt", null, "Plate"), h("dd", null, matrix.format + "-well"),
            h("dt", null, "Blank"), h("dd", null, result.blankWells ? A.fmt(result.blank) + " (mean of " + result.blankWells + " well" + (result.blankWells === 1 ? "" : "s") + (result.qc.blankSd !== null ? ", SD " + A.fmt(result.qc.blankSd) : "") + ")" : "none mapped"),
            h("dt", null, "Standard curve"), h("dd", null, f ? (f.model === "linear" ? "Linear" : "4PL") + ", R\u00b2 " + f.r2.toFixed(4) + ", " + f.n + " wells" : "none"),
            h("dt", null, "Replicate CV limit"), h("dd", null, result.qc.cvLimit + "%: " + result.qc.flagged + " group" + (result.qc.flagged === 1 ? "" : "s") + " flagged"))));
        if (result.standards.length) {
          stdHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Standards"),
            table2(["Conc." + (u ? " (" + u + ")" : ""), "Wells", "Signal", "CV %", "Back-calc.", "Recovery"],
              result.standards.map((s) => ({ cls: s.recoveryFlag ? "pa-flag" : null, cells: [A.fmt(s.conc), String(s.wells.length), A.fmt(s.signal), fmtc(s.cv === null ? null : +s.cv.toFixed(1)), fmtc(s.back), s.recovery === null ? "\u2013" : s.recovery.toFixed(0) + "%"] })))));
        }
        const rows = result.samples.concat(result.controls);
        if (rows.length) {
          sampleHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Samples and controls"),
            table2(["Name", "n", "Signal", "SD", "CV %", f ? "Conc." + (u ? " (" + u + ")" : "") : "", "Flags"].filter((x, i) => f || i !== 5),
              rows.slice(0, 200).map((s) => ({ cls: s.highCV || s.outOfRange ? "pa-flag" : null,
                cells: [s.label, String(s.n), A.fmt(s.signal), A.fmt(s.sd), s.cv === null ? "\u2013" : s.cv.toFixed(1)].concat(f ? [s.type === "sample" ? (s.outOfRange && s.conc === null ? "out of range" : fmtc(s.conc)) : "\u2013"] : [])
                  .concat([[s.highCV ? "high CV" + (s.outlier ? " (" + s.outlier + ")" : "") : "", s.outOfRange ? "out of range" : ""].filter(Boolean).join("; ")]) }))),
            rows.length > 200 ? h("p", { class: "fig-hint" }, "The first 200 of " + rows.length + " groups are shown.") : null,
            h("div", { class: "result-actions" },
              f ? btn("Send to Protein assay & Western loading", sendToWestern, "btn-arrow",
                "Open the Western loading calculator with these sample concentrations (needs a mass concentration unit such as \u00b5g/mL)") : null,
              btn("Send to Stat Test", sendToStats, "btn-arrow", "Open the Stat Test analyzer with the replicate wells of each named group"),
              btn("Send to Barplot", sendToBar, "btn-arrow", "Open the bar plot with the replicate wells of each named group"),
                    btn("Send to ROC / AUC", sendToRoc, "btn-arrow", "Open the ROC analyzer with the replicate wells of each named group; choose the control and case groups there"))));
        }
        const text = "Plate reader (" + matrix.format + "-well): blank " + A.fmt(result.blank) + ", " + (f ? (f.model === "linear" ? "linear" : "4PL") + " curve R\u00b2 " + f.r2.toFixed(4) : "no curve") + ", "
          + result.samples.length + " sample group" + (result.samples.length === 1 ? "" : "s") + ", " + result.qc.flagged + " above " + result.qc.cvLimit + "% CV";
        const bar = XK.formulaBar(text); if (bar) formulaHost.appendChild(bar);
        methodsRow.set(() => XK.methodsCite.build(() => [
          "Plate reader values (" + matrix.format + "-well plate) were corrected by subtracting " + (result.blankWells ? "the mean of " + result.blankWells + " blank wells (" + A.fmt(result.blank) + ")" : "no blank (none was mapped)") + ". "
          + (f ? (f.model === "linear"
            ? "A standard curve was fitted to " + f.n + " standard wells by unweighted linear least squares (R\u00b2 = " + f.r2.toFixed(4) + "). "
            : "A standard curve was fitted to " + f.n + " standard wells with a four-parameter logistic model, y = d + (a \u2212 d) / (1 + (x/c)^b), by unweighted nonlinear least squares (Levenberg\u2013Marquardt, R\u00b2 = " + f.r2.toFixed(4) + "). ")
            + "Sample concentrations were read from the curve and wells outside the signal range of the standards were not extrapolated. " : "No standard curve was fitted. ")
          + "Replicates are the wells that share a name; their CV is SD / mean \u00d7 100%, flagged above " + result.qc.cvLimit + "%. The 4PL and linear fits are not weighted and no outlier was removed automatically.",
        ]));
      }

      // ---- replicate wells -> Stat Test ----
      function sendToStats() {
        if (!result) return;
        const wells = Object.keys(result.wells).map((k) => result.wells[k]).filter((w) => w.type === "sample" || w.type === "control");
        const payload = XK.pipeData.fromWellGroups(wells, unit());
        if (!payload) { XK.toast("A test needs at least two named groups with replicate wells (name the wells that are replicates the same)."); return; }
        XK.sendTo("stat-test", payload);
      }

      function sendToBar() {
        if (!result) return;
        const wells = Object.keys(result.wells).map((k) => result.wells[k]).filter((w) => w.type === "sample" || w.type === "control");
        const payload = XK.pipeData.fromWellGroups(wells, unit());
        if (!payload) { XK.toast("The bar plot needs at least two named groups with replicate wells (name the wells that are replicates the same)."); return; }
        XK.sendTo("barplot", payload);
      }

      // ---- replicate wells -> ROC / AUC ----
      function sendToRoc() {
        if (!result) return;
        const wells = Object.keys(result.wells).map((k) => result.wells[k]).filter((w) => w.type === "sample" || w.type === "control");
        const payload = XK.pipeData.fromWellGroups(wells, unit());
        if (!payload) { XK.toast("The ROC analyzer needs at least two named groups of wells (for example negative and positive controls); name the wells that are replicates the same."); return; }
        XK.sendTo("roc-auc", payload);
      }

      // ---- sample concentrations -> Protein assay & Western loading ----
      function sendToWestern() {
        if (!result) return;
        const payload = XK.pipeData.fromPlateSamples(result, unit());
        if (!payload) {
          XK.toast(unit() ? "Cannot send: \u201c" + unit() + "\u201d is not a mass concentration unit Xook can convert, or no sample has a concentration in range" : "Set the concentration unit (for example \u00b5g/mL) first, so the Western loading calculator gets \u00b5g/\u00b5L");
          return;
        }
        if (XK.pipeline) XK.pipeline.send("protein-wb", payload); else XK.sendTo("protein-wb", payload);
      }

      // ---- cherry-pick ----
      function renderPick() {
        pickHost.textContent = ""; cp = null;
        if (!result) return;
        const mode = A.MODES[st.mode], needThr = mode.basis !== "flags";
        if (mode.basis === "conc" && !result.fit) { pickHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Cherry-pick worklist"), h("p", { class: "fig-hint" }, "A concentration filter needs a standard curve. Map some standards, or filter on the blanked signal."))); drawPlate(); return; }
        cp = A.cherryPick(result, { mode: st.mode, threshold: st.threshold, byColumn: st.byColumn }, { volume: st.volume, destFormat: +st.dest, byColumn: st.byColumn, unit: unit() });
        const empty = needThr && !isFinite(parseFloat(st.threshold));
        const ok = !cp.errors.length && cp.transfers.length;
        pickHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Cherry-pick worklist"),
          empty ? h("p", { class: "fig-hint" }, "Enter a threshold to choose wells.") : h("p", null, cp.picked.length + " sample well" + (cp.picked.length === 1 ? "" : "s") + " pass: " + (cp.criterion || "") + "."),
          cp.errors.map((t) => h("p", { class: "fig-error" }, t)),
          cp.transfers.length ? table2(["#", "Name", "Source", "Dest.", "\u00b5L", "Note"], cp.transfers.slice(0, 40).map((t) => [String(t.step), t.reagent, t.source_well, t.dest_well, String(t.volume_uL), t.note])) : null,
          cp.transfers.length > 40 ? h("p", { class: "fig-hint" }, "The first 40 of " + cp.transfers.length + " transfers are shown; the downloads hold all of them.") : null,
          h("div", { class: "result-actions" },
            btn("Download CSV", () => XK.data.download("cherry-pick-worklist.csv", A.toCsv(cp), "text/csv;charset=utf-8")),
            btn("Download JSON", () => XK.data.download("cherry-pick-worklist.json", A.toJson(cp, { version: XK.version, format: matrix.format }), "application/json;charset=utf-8")),
            btn("Send Cherry-Pick to Robot Compiler", () => XK.sendTo("robot-protocol-compiler", A.toPipe(cp, { version: XK.version, format: matrix.format })), "btn-primary btn-arrow", "Open the robot protocol compiler with this worklist")),
          h("p", { class: "fig-hint" }, "Source labware is named Plate_1 and the destination Plate_2. Put the same names on the deck in the compiler (Auto-layout does).")));
        if (ok) {
          const bar = XK.formulaBar("Cherry-pick (" + cp.criterion + "): " + cp.transfers.length + " wells, " + st.volume + " \u00b5L each, plate " + matrix.format + "-well \u2192 " + st.dest + "-well");
          if (bar) pickHost.appendChild(bar);
        }
        drawPlate();
      }

      // ---- hand-over from the plate map designer ----
      const piped = XK.consumePipe("plate-reader-analyzer", root);
      if (piped && piped.payload && piped.payload.kind === "plate-map-layout" && piped.payload.plate) {
        const pl = piped.payload.plate;
        // The layout replaces the map; readings from a demo no longer fit it, so they are cleared.
        if (st.example) { readIn.value = st.readings = ""; }
        mapIn.value = st.map = A.mapFromPlate(pl); st.example = ""; exSel.value = "";
        store.touch();
      } else if (!st.readings && !st.map) {
        const d = A.demo("bca");
        st.example = "bca"; exSel.value = "bca"; readIn.value = st.readings = d.readings; mapIn.value = st.map = d.map; st.unit = unitIn.value = d.unit; st.model = modelSel.value = d.model;
        st.mode = modeSel.value = d.filter.mode; st.threshold = thrIn.value = d.filter.threshold; exNote.textContent = d.note; store.touch();
      }

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" }, h("h2", { class: "card-title" }, "Plate data"),
            h("div", { class: "fig-opts" }, F.field("Example", exSel)),
            exNote,
            h("div", { class: "field" }, h("label", { for: "pa-readings" }, "Plate readings"), readIn),
            h("p", { class: "tally-actions" }, btn("Open file\u2026", () => fileIn.click(), null, "A .csv, .tsv or .txt export from the plate reader"), fileIn),
            h("div", { class: "field" }, h("label", { for: "pa-map" }, "Well map"), mapIn),
            h("p", { class: "fig-hint" }, "In the map, write B for a blank, a number for a standard of that concentration, Ctrl for a control, and any other name for a sample. Wells with the same name are replicates. Leave unused wells empty. The plate map designer can send its layout here.")),
          h("section", { class: "card fig-data" }, h("h2", { class: "card-title" }, "Curve and QC"),
            h("div", { class: "fig-opts" }, F.field("Standard curve", modelSel), F.field("Concentration unit", unitIn)),
            h("div", { class: "fig-opts" }, F.field("Flag replicates above (% CV)", cvIn)), logBox),
          h("section", { class: "card fig-data" }, h("h2", { class: "card-title" }, "Cherry-pick filter"),
            h("div", { class: "fig-opts" }, F.field("Pick wells where", modeSel), F.field("Threshold", thrIn)),
            h("div", { class: "fig-opts" }, F.field("Volume per well (\u00b5L)", volIn), F.field("Destination plate", destSel)),
            h("div", { class: "fig-opts" }, F.field("Destination fill order", orderSel))),
        ],
        stage: [alertHost, qcHost, stage, plateHost, stdHost, sampleHost, pickHost, formulaHost, methodsRow.el],
      });
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"),
        h("div", { class: "method-body", html:
          "<p><b>Blank.</b> The mean of the wells mapped as B is subtracted from every well.</p>"
          + "<p><b>Standard curves.</b> The linear fit is ordinary least squares of blanked signal on concentration. The 4PL fit is y = d + (a &minus; d) / (1 + (x / c)<sup>b</sup>) with <i>a</i> the signal at zero concentration, <i>d</i> at infinite concentration, <i>c</i> the midpoint and <i>b</i> the slope, "
          + "found by Levenberg&ndash;Marquardt least squares from several starting points, without weighting. R&sup2; is 1 &minus; SS<sub>residual</sub> / SS<sub>total</sub> of the blanked signal. A 4PL fit needs 5 or more standard wells over at least 4 concentrations above zero.</p>"
          + "<p><b>Samples.</b> A sample&rsquo;s concentration comes from inverting the curve; a well whose signal lies outside the range of the standards is marked out of range and not extrapolated. Wells sharing a name are replicates: CV = SD / mean &times; 100%. "
          + "A group above the CV limit is flagged; with 3 or more replicates the well furthest from the median is named as the outlier, and only that well is picked by the <i>Flagged outliers</i> filter. With 2 replicates both are picked, since there is no telling which one is wrong.</p>"
          + "<p><b>Standards recovery.</b> Each standard is read back off the curve and compared with its nominal value; outside 80&ndash;120% is highlighted. A standard fitted with the 4PL is rarely far off, so a poor recovery points to a pipetting or curve-shape problem.</p>"
          + "<p><b>Cherry-pick.</b> Wells that pass the filter go, in plate order, into the next free well of the destination plate. The worklist (CSV or JSON, schema <code>xook.cherry-pick-worklist/1</code>) opens in the robot protocol compiler.</p>"
          + "<p>Scope: the demos are simulated plates. The curve fit describes your standards only: keep samples inside their range, use the model your assay kit specifies, and do not read a flagged well as a measurement without looking at the plate.</p>" })));
      exNote.textContent = st.example ? A.demo(st.example).note : "";
      run();
    },
  });
})(window.XK);
