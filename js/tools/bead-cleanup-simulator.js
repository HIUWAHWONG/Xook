/* SPRI magnetic bead cleanup and size-selection simulator: bead volumes, a modelled size profile, automation steps. */
(function (XK) {
  "use strict";
  const { h, numberField } = XK.ui;
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) n.setAttribute(k, String(v));
    if (text !== undefined) n.textContent = String(text);
    return n;
  };
  const pct = (v) => (v * 100 >= 10 ? (v * 100).toFixed(0) : (v * 100).toFixed(1)) + "%";

  XK.registerTool({
    id: "bead-cleanup-simulator", title: "Bead cleanup simulator", symbol: "Bc", category: "Cloning & Sequences",
    needs: ["plot", "figui", "beadcleanup"],
    summary: "Bead volumes for SPRI cleanup and double-sided size selection, a modelled size profile and automation steps.",
    keywords: "spri bead cleanup ampure xp spriselect size selection double sided left right ratio 0.8x 1.8x ngs library pcr cleanup "
      + "primer dimer removal magnetic beads ethanol wash elution bioanalyzer tapestation electropherogram",
    render(root) {
      const F = XK.figui, B = XK.beadCleanup;
      let svg = null, timerId = null;

      // ---- inputs ----
      const modeSel = F.select("single", [{ value: "single", label: "Single-sided cleanup" }, { value: "double", label: "Double-sided size selection" }], () => { syncMode(); run(); });
      modeSel.id = modeSel.name = "bc-mode";
      const sampleV = numberField({ label: "Sample volume", value: "50", units: { "\u00b5L": 1 }, onChange: () => run() });
      const samples = numberField({ label: "Number of samples", value: "8", onChange: () => run() });
      const overage = numberField({ label: "Overage (%)", value: "10", hint: "Extra for the master batch only", onChange: () => run() });

      // A ratio is a number field and a slider that move together.
      function ratioField(label, value) {
        const nf = numberField({ label, value: String(value), onChange: () => { sl.value = nf.input.value; run(); } });
        const sl = h("input", { type: "range", min: "0.3", max: "2.2", step: "0.05", value: String(value), "aria-label": label + " slider" });
        sl.addEventListener("input", () => { nf.input.value = sl.value; run(); });
        nf.el.appendChild(sl);
        return nf;
      }
      const ratio = ratioField("Bead ratio (X)", 0.8);
      const rightRatio = ratioField("Right-side ratio, first (X)", 0.6);
      const leftRatio = ratioField("Left-side ratio, cumulative (X)", 0.8);
      const washV = numberField({ label: "80% ethanol wash volume", value: "200", units: { "\u00b5L": 1 }, onChange: () => run() });
      const washes = numberField({ label: "Ethanol washes", value: "2", onChange: () => run() });
      const elutionV = numberField({ label: "Elution volume", value: "20", units: { "\u00b5L": 1 }, onChange: () => run() });
      const peak = numberField({ label: "Library peak size (bp)", value: "400", onChange: () => run() });
      const spread = numberField({ label: "Library spread (fold)", value: "1.5", hint: "1.3 = tight, 2 = broad smear", onChange: () => run() });
      const dimer = numberField({ label: "Primer-dimer share (%)", value: "15", hint: "Shown as a peak near 80 bp", onChange: () => run() });
      const mixCycles = numberField({ label: "Mix cycles", value: "10", onChange: () => run() });
      const bindMin = numberField({ label: "Binding incubation (min)", value: "5", onChange: () => run() });
      const magnetMin = numberField({ label: "Magnet engagement (min)", value: "5", onChange: () => run() });
      const washS = numberField({ label: "Ethanol dwell (s)", value: "30", onChange: () => run() });
      const dryMin = numberField({ label: "Air-dry (min)", value: "5", onChange: () => run() });
      const eluteMin = numberField({ label: "Elution incubation (min)", value: "2", onChange: () => run() });
      const eluteMagnetMin = numberField({ label: "Elution magnet time (min)", value: "2", onChange: () => run() });
      const grid = (...c) => h("div", { class: "fig-opts" }, c.map((x) => x.el || x));
      const singleBox = grid(ratio), doubleBox = grid(rightRatio, leftRatio);
      function syncMode() { const d = modeSel.value === "double"; singleBox.style.display = d ? "none" : ""; doubleBox.style.display = d ? "" : "none"; }

      // ---- outputs ----
      const stage = h("div", { class: "fig-stage" });
      const figNote = h("p", { class: "hint" });
      const alertHost = h("div"), summaryHost = h("div"), formulaHost = h("div"), timerHost = h("div"), sendHost = h("div");
      const jsonBtn = h("button", { type: "button", class: "btn" }, "Export Automation Steps (JSON)");
      const stepsHost = h("div");
      let cur = null;
      jsonBtn.addEventListener("click", () => {
        if (!cur) { XK.toast("Fix the inputs first"); return; }
        XK.data.download("bead-cleanup-steps.json", B.toJson(cur.plan, cur.steps, cur.timing, { version: XK.version }), "application/json;charset=utf-8");
      });

      const val = (f) => f.value();
      function timing() {
        const n = (f, d) => { const v = val(f); return isFinite(v) && v >= 0 ? v : d; };
        return { mixCycles: Math.round(n(mixCycles, 10)), bindMin: n(bindMin, 5), magnetMin: n(magnetMin, 5), washDwellS: n(washS, 30),
          dryMin: n(dryMin, 5), elutionMin: n(eluteMin, 2), elutionMagnetMin: n(eluteMagnetMin, 2) };
      }

      // ---- the simulated electropherogram ----
      function draw(sim, p) {
        const t = XK.ui.theme();
        const W = 760, H = 320, L = 56, Rm = 16, Tm = 28, Bm = 52, pw = W - L - Rm, ph = H - Tm - Bm;
        const lo = Math.log10(B.MIN_BP), hi = Math.log10(B.MAX_BP);
        const X = (bp) => L + (Math.log10(bp) - lo) / (hi - lo) * pw;
        const ymax = Math.max.apply(null, sim.grid.map((g) => g.input)) || 1;
        const Y = (v) => Tm + ph - v / ymax * ph * 0.95;
        const g = el("svg", { xmlns: NS, viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img",
          "aria-label": "Modelled fragment size distribution before and after bead cleanup",
          "font-family": "system-ui, -apple-system, Segoe UI, sans-serif" });
        g.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: t.page, "data-role": "bg" }));
        g.appendChild(el("text", { x: L, y: 17, "font-size": 12, "font-weight": 600, fill: t.ink, "data-role": "title" },
          "Modelled size profile (" + (sim.mode === "double" ? "double-sided " + B.fmt(p.ratios[0]) + "X / " + B.fmt(p.ratios[1]) + "X" : "single-sided " + B.fmt(p.ratios[0]) + "X") + ")"));
        for (const bp of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
          g.appendChild(el("line", { x1: X(bp), x2: X(bp), y1: Tm, y2: Tm + ph, stroke: t.faint, "stroke-width": 1 }));
          g.appendChild(el("text", { x: X(bp), y: Tm + ph + 15, "font-size": 10, fill: t.muted, "text-anchor": "middle" }, bp >= 1000 ? (bp / 1000) + " kb" : bp));
        }
        g.appendChild(el("line", { x1: L, x2: L + pw, y1: Tm + ph, y2: Tm + ph, stroke: t.muted, "stroke-width": 1 }));
        g.appendChild(el("text", { x: L + pw / 2, y: H - 20, "font-size": 11, fill: t.muted, "text-anchor": "middle" }, "Fragment size (bp, log scale)"));
        const yl = el("text", { x: 14, y: Tm + ph / 2, "font-size": 11, fill: t.muted, "text-anchor": "middle", transform: "rotate(-90 14 " + (Tm + ph / 2) + ")" }, "Relative signal");
        g.appendChild(yl);
        const area = (key) => "M" + X(sim.grid[0].bp) + " " + (Tm + ph) + sim.grid.map((q) => "L" + X(q.bp).toFixed(1) + " " + Y(q[key]).toFixed(1)).join("") + "L" + X(sim.grid[sim.grid.length - 1].bp) + " " + (Tm + ph) + "Z";
        g.appendChild(el("path", { d: area("input"), fill: "#8e8e93", "fill-opacity": 0.28, stroke: "#8e8e93", "stroke-width": 1.2, "stroke-dasharray": "4 3", "data-role": "input" }));
        g.appendChild(el("path", { d: area("retained"), fill: t.accent, "fill-opacity": 0.5, stroke: t.accent, "stroke-width": 1.6, "data-role": "retained" }));
        const mark = (bp, label, dy) => {
          if (!(bp >= B.MIN_BP && bp <= B.MAX_BP)) return;
          g.appendChild(el("line", { x1: X(bp), x2: X(bp), y1: Tm, y2: Tm + ph, stroke: t.warn, "stroke-width": 1.2, "stroke-dasharray": "3 3" }));
          g.appendChild(el("text", { x: X(bp) + 4, y: Tm + 11 + dy, "font-size": 9.5, fill: t.warn }, label));
        };
        if (sim.mode === "single") mark(sim.cutoffs.lower, "50% cut-off \u2248 " + Math.round(sim.cutoffs.lower) + " bp", 0);
        else { mark(sim.cutoffs.upper, "right-side \u2248 " + Math.round(sim.cutoffs.upper) + " bp", 0); mark(sim.cutoffs.lower, "left-side \u2248 " + Math.round(sim.cutoffs.lower) + " bp", 12); }
        // Legend.
        const lx = L + pw - 190, ly = Tm + 8;
        g.appendChild(el("rect", { x: lx, y: ly, width: 12, height: 8, fill: "#8e8e93", "fill-opacity": 0.35 }));
        g.appendChild(el("text", { x: lx + 17, y: ly + 8, "font-size": 10, fill: t.ink }, "Input DNA"));
        g.appendChild(el("rect", { x: lx + 88, y: ly, width: 12, height: 8, fill: t.accent, "fill-opacity": 0.6 }));
        g.appendChild(el("text", { x: lx + 105, y: ly + 8, "font-size": 10, fill: t.ink }, "After cleanup"));
        return g;
      }

      function table(head, rows) {
        return h("div", { class: "table-wrap" }, h("table", null,
          h("thead", null, h("tr", null, head.map((c) => h("th", null, c)))),
          h("tbody", null, rows.map((r) => h("tr", null, r.map((c) => h("td", null, c)))))));
      }
      const ul = (v) => B.fmt(+v.toPrecision(4)) + " \u00b5L";
      const mlOrUl = (v) => (v >= 1000 ? B.fmt(+(v / 1000).toPrecision(4)) + " mL" : ul(v));

      function startTimer(minutes) {
        clearInterval(timerId);
        let left = Math.round(minutes * 60);
        const out = h("span", { class: "pm-count", style: "font-variant-numeric:tabular-nums;font-size:20px;font-weight:600" });
        const stop = h("button", { type: "button", class: "btn" }, "Stop");
        const show = () => { out.textContent = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0"); };
        show();
        timerHost.textContent = "";
        timerHost.appendChild(h("p", { class: "result-actions" }, h("span", null, "Air-dry: "), out, stop));
        stop.addEventListener("click", () => { clearInterval(timerId); timerHost.textContent = ""; });
        timerId = setInterval(() => {
          left--; show();
          if (left <= 0) { clearInterval(timerId); XK.toast("Air-dry time is up: check that the pellet is matte, not cracked"); out.textContent = "0:00 \u2014 done"; }
        }, 1000);
      }

      function run() {
        alertHost.textContent = ""; summaryHost.textContent = ""; formulaHost.textContent = ""; stepsHost.textContent = ""; sendHost.textContent = "";
        const single = modeSel.value !== "double";
        const p = B.plan({ mode: modeSel.value, sampleUl: val(sampleV), samples: val(samples), overagePct: isFinite(val(overage)) ? val(overage) : 0,
          ratio: val(ratio), rightRatio: val(rightRatio), leftRatio: val(leftRatio),
          washUl: val(washV), washes: val(washes), elutionUl: val(elutionV) });
        if (p.errors.length) {
          cur = null; stage.textContent = ""; svg = null; figNote.textContent = "";
          const box = XK.benchAlerts(p.errors.map((e) => ({ level: "err", text: e })));
          if (box) alertHost.appendChild(box);
          return;
        }
        const t = timing();
        const sim = B.simulate({ mode: p.mode, ratio: val(ratio), rightRatio: val(rightRatio), leftRatio: val(leftRatio),
          peakBp: val(peak), spread: val(spread), dimerPct: isFinite(val(dimer)) ? val(dimer) : 0 });
        svg = draw(sim, p);
        stage.textContent = ""; stage.appendChild(svg);
        figNote.textContent = "Model estimate, not a measurement: the cut-off follows a generic SPRI curve, so confirm the real profile on a Bioanalyzer, TapeStation or gel with your own library.";
        const stepList = B.steps(p, t);
        cur = { plan: p, steps: stepList, timing: t };

        const spriNotes = XK.guard ? (single ? [val(ratio)] : [val(rightRatio), val(leftRatio)]).map((x) => XK.guard.spriRatio(x)).filter(Boolean).map((g) => g.text) : [];
        const box = XK.benchAlerts(p.warnings.concat(spriNotes));
        if (box) alertHost.appendChild(box);
        if (!(val(peak) >= 50 && val(peak) <= 10000)) { const b2 = XK.benchAlerts(["The library peak size is outside 50\u201310,000 bp and was clamped for the preview."]); if (b2) alertHost.appendChild(b2); }

        const perSample = single
          ? [["Beads (" + B.fmt(p.ratios[0]) + "X)", ul(p.bead1Ul)], ["Bead and sample mix", ul(p.mixUl)]]
          : [["First beads, right-side (" + B.fmt(p.ratios[0]) + "X)", ul(p.bead1Ul)], ["Supernatant to transfer and keep", ul(p.supernatantUl)],
            ["Second beads, left-side (to " + B.fmt(p.ratios[1]) + "X)", ul(p.bead2Ul)], ["Total beads per sample", ul(p.totalBeadUl)], ["Final bead and sample mix", ul(p.mixUl)]];
        perSample.push(["80% ethanol", ul(p.ethanolPerSampleUl) + " (" + p.washes + " \u00d7 " + ul(p.washUl) + ")"], ["Elution buffer", ul(p.elutionUl)]);
        const master = [["Beads", mlOrUl(p.master.beadUl)]];
        if (!single) master.push(["  first addition", mlOrUl(p.master.bead1Ul)], ["  second addition", mlOrUl(p.master.bead2Ul)]);
        master.push(["80% ethanol", mlOrUl(p.master.ethanolUl)], ["Elution buffer", mlOrUl(p.master.elutionUl)]);
        const r = sim.recovery;
        const readout = [["Estimated library recovery", pct(r.main) + " of the main peak"], ["Estimated primer-dimer left", pct(r.dimer) + " of the small peak"],
          ["Estimated overall recovery", pct(r.overall) + " of the input mass"]];
        summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Per sample"),
          h("dl", { class: "rows" }, perSample.map(([a, b]) => [h("dt", null, a), h("dd", null, b)]))));
        summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Master batch (" + p.samples + " samples + " + B.fmt(p.overagePct) + "% overage)"),
          h("dl", { class: "rows" }, master.map(([a, b]) => [h("dt", null, a), h("dd", null, b)]))));
        summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Predicted result"),
          h("dl", { class: "rows" }, readout.map(([a, b]) => [h("dt", null, a), h("dd", null, b)])),
          h("p", { class: "fig-hint" }, "Recovery is a model estimate: about " + pct(B.MAX_RECOVERY) + " for fragments well above the cut-off, falling across the cut-off.")));

        const text = (single ? "SPRI cleanup " + B.fmt(p.ratios[0]) + "X" : "SPRI double-sided " + B.fmt(p.ratios[0]) + "X/" + B.fmt(p.ratios[1]) + "X") + " of " + B.fmt(p.sampleUl) + " \u00b5L \u00d7 " + p.samples
          + ": beads " + ul(p.totalBeadUl) + " per sample (" + mlOrUl(p.master.beadUl) + " master batch incl. " + B.fmt(p.overagePct) + "% overage), ethanol " + mlOrUl(p.master.ethanolUl) + ", elution " + ul(p.elutionUl)
          + "; modelled library recovery " + pct(r.main);
        const bar = XK.formulaBar(text);
        if (bar) formulaHost.appendChild(bar);
        // Hand the step list to the robot compiler as the same JSON the export button writes.
        sendHost.textContent = "";
        if (XK.pipeSendRow) sendHost.appendChild(XK.pipeSendRow([{ target: "robot-protocol-compiler", label: "Robot Compiler",
          build: () => ({ kind: "bead-cleanup-steps", json: JSON.parse(B.toJson(p, stepList, t, { version: XK.version })), sampleUl: p.sampleUl, ratioX: p.ratios[0],
          units: { sampleUl: { dim: "volume", unit: "\u00b5L" } } }) }]));

        stepsHost.appendChild(h("details", { class: "card method" }, h("summary", null, "Step-by-step protocol (" + stepList.length + " steps)"),
          h("div", { class: "method-body" }, h("ol", { class: "steps" }, stepList.map((s) => h("li", null, s.text))))));
      }

      const dryBtn = h("button", { type: "button", class: "btn" }, "Start air-dry timer");
      dryBtn.addEventListener("click", () => { const m = timing().dryMin; if (m > 0) startTimer(m); else XK.toast("Set the air-dry time first"); });

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            h("h2", { class: "card-title" }, "Cleanup"),
            h("div", { class: "fig-opts" }, F.field("Cleanup mode", modeSel)),
            grid(sampleV, samples, overage),
            singleBox, doubleBox,
            h("p", { class: "fig-hint" }, "Ratios are bead volume divided by the original sample volume. In a double-sided selection the second ratio is cumulative: the extra beads are (left \u2212 right) \u00d7 sample volume."),
            grid(washV, washes, elutionV)),
          h("section", { class: "card fig-data" },
            h("h2", { class: "card-title" }, "Library for the preview"),
            grid(peak, spread, dimer)),
          h("section", { class: "card fig-data" },
            h("h2", { class: "card-title" }, "Automation parameters"),
            grid(mixCycles, bindMin, magnetMin, washS, dryMin, eluteMin, eluteMagnetMin),
            h("p", { class: "tally-actions" }, dryBtn)),
        ],
        stage: [stage, F.exportBar(() => svg, "bead-cleanup-profile"), figNote, alertHost, h("div", { class: "result-actions" }, jsonBtn), sendHost, timerHost, formulaHost, summaryHost, stepsHost],
      });

      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"),
        h("div", { class: "method-body", html:
          "<p><b>Volumes.</b> Bead volume = ratio &times; sample volume. A master batch is per-sample volume &times; samples &times; (1 + overage). "
          + "In a double-sided selection both ratios count against the <i>original</i> sample volume: the right-side (lower) ratio binds the large fragments, which are discarded with the beads, and the supernatant, "
          + "V &times; (1 + right ratio), is kept. The second addition is V &times; (left &minus; right), which brings the total to the left-side ratio; the fragments that bind now are kept and the small ones stay in the discarded supernatant.</p>"
          + "<p><b>Size profile.</b> The input is a log-normal smear around the peak size you give, plus an optional primer-dimer peak at about 80 bp. The size at which half the fragments bind is modelled as "
          + "190 bp &times; ratio<sup>&minus;2.2</sup> (about 310 bp at 0.8X, 585 bp at 0.6X, 190 bp at 1.0X, 50 bp at 1.8X), with a logistic transition and a 90% maximum recovery. "
          + "Double-sided: retained = (1 &minus; bound at the right-side ratio) &times; bound at the left-side ratio.</p>"
          + "<p>Scope: this is a generic model. Real cut-offs shift with the bead lot, the PEG and salt in the buffer, the DNA concentration, the temperature and the pipetting, and recovery is lower for small elution volumes and for dilute samples. "
          + "Use the preview to choose a starting ratio, then confirm on a Bioanalyzer, TapeStation or gel. Ratios below 0.4X or above 2.0X are outside what the model was drawn for.</p>" })));

      syncMode();
      run();
    },
  });
})(window.XK);
