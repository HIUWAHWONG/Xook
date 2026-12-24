/* Step 4 of the 96-Well Assay & IC50 Suite: drug combination synergy on a dose checkerboard.
 * The maths is in js/lib/synergy.js (XK.synergy); the single-agent curves are XK.stats.fit4PL, as in the dose-response tool. */
(function (XK) {
  "use strict";
  const { h, layout, showResult } = XK.ui;
  const fmt = (v, n) => (typeof v === "number" && isFinite(v) ? String(+v.toPrecision(n || 4)) : "\u2014");
  const signed = (v) => (v === null || !isFinite(v) ? "" : (v > 0 ? "+" : v < 0 ? "\u2212" : "") + Math.abs(v).toFixed(1));
  const NS = "http://www.w3.org/2000/svg";

  const METHOD = "<p><b>Input.</b> Response in percent of vehicle (100 = no effect). The first column is the dose of drug A, the header row the dose of drug B, and the zero-dose row and column are the single-agent wells. The effect is E = 1 &minus; response/100.</p>" +
    "<p><b>Bliss independence.</b> Expected E = E<sub>A</sub> + E<sub>B</sub> &minus; E<sub>A</sub>E<sub>B</sub>, using the measured single-agent effects at the same doses (Bliss, 1939).</p>" +
    "<p><b>Loewe additivity.</b> The expected response y solves a/D<sub>A</sub>(y) + b/D<sub>B</sub>(y) = 1, where D<sub>x</sub>(y) is the dose of drug x alone that gives y on its own four-parameter fit (Loewe &amp; Muischnek, 1926), found by bisection.</p>" +
    "<p><b>Score.</b> Observed minus expected effect, in percentage points of inhibition: positive is synergy, negative antagonism, within &plusmn;the threshold (10 by default, an arbitrary working cut-off you can change) additive. The two models can disagree on the same data, so both are shown (Meyer et al., 2019).</p>" +
    "<p><b>IC<sub>50</sub>.</b> Relative IC<sub>50</sub> is the fitted mid-point between the two plateaus. Absolute IC<sub>50</sub> is the dose at which the fitted curve crosses 50% of the control window, response 50 on this scale (Sebaugh, 2011). They coincide only when the plateaus are 0 and 100.</p>" +
    "<p class=\"note\">Scope: a screening-grade summary of one checkerboard, not a fitted interaction model; scores rest on single wells or means of a few wells and carry no confidence interval or significance test. Loewe needs four or more non-zero single-agent doses per drug and falling curves; the 4PL is unweighted.</p>";

  const node = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; return e; };

  /** Heatmap of one excess matrix (cells coloured, signed value printed). */
  function heatmap(res, M, title, names, look) {
    const P = XK.plot, na = res.a.length, nb = res.b.length;
    const W = 440, cell = Math.min(52, 340 / Math.max(na, nb));
    const left = 62, top = 46, Hh = top + na * cell + 68;
    const fig = P.figure({ width: W, height: Hh, grid: false, pad: { left, top, right: 12, bottom: 52 }, palette: look.palette, fontSize: 11 });
    const lim = Math.max(30, ...M.map((r) => Math.max(...r.map((v) => (v === null ? 0 : Math.abs(v))))));
    const fs = Math.min(10, cell / 3.2 + 2);
    fig.text(title, { x: left, y: 16, "font-size": 13, "font-weight": "600" });
    fig.text(names.A + " dose (rows) by " + names.B + " dose (columns)", { x: left, y: 32, "font-size": 10.5, fill: "#404040" });
    res.a.forEach((d, i) => {
      const y = top + (na - 1 - i) * cell;
      fig.text(fmt(d, 3), { x: left - 6, y: y + cell / 2 + 3.5, "text-anchor": "end", "font-size": fs });
      res.b.forEach((z, j) => {
        const x = left + j * cell, v = M[i][j];
        fig.add("rect", { x, y, width: cell, height: cell, fill: XK.synergy.scoreColor(v, lim), stroke: "#fff", "stroke-width": 1 }, "data");
        if (v !== null) fig.text(signed(v), { x: x + cell / 2, y: y + cell / 2 + 3.5, "text-anchor": "middle", "font-size": fs, fill: v < 0 && Math.abs(v) > lim * 0.55 ? "#fff" : "#1a1a1a" });
        else fig.text("\u00b7", { x: x + cell / 2, y: y + cell / 2 + 3.5, "text-anchor": "middle", "font-size": fs, fill: "#404040" });
      });
    });
    res.b.forEach((z, j) => fig.text(fmt(z, 3), { x: left + j * cell + cell / 2, y: top + na * cell + 14, "text-anchor": "middle", "font-size": fs }));
    fig.text(names.B + " dose", { x: left + nb * cell / 2, y: top + na * cell + 32, "text-anchor": "middle", "font-size": 11 });
    fig.text(names.A + " dose", { x: 10, y: top + na * cell / 2, "text-anchor": "middle", "font-size": 11, transform: "rotate(-90 10 " + (top + na * cell / 2) + ")" });
    // colour key
    const ky = top + na * cell + 40;
    for (let k = 0; k < 21; k++) fig.add("rect", { x: left + k * 8, y: ky, width: 8, height: 6, fill: XK.synergy.scoreColor((k - 10) / 10 * lim, lim) }, "data");
    fig.text("\u2212" + Math.round(lim), { x: left, y: ky + 16, "font-size": 9, "text-anchor": "start" });
    fig.text("0", { x: left + 84, y: ky + 16, "font-size": 9, "text-anchor": "middle" });
    fig.text("+" + Math.round(lim) + " points", { x: left + 168, y: ky + 16, "font-size": 9, "text-anchor": "end" });
    return fig.svg;
  }

  /** Both single-agent curves with their points and 4PL lines, on one log-dose axis. */
  function curves(res, names, look) {
    const P = XK.plot, ia = res.a.indexOf(0), ib = res.b.indexOf(0);
    const fig = P.figure({ width: 360, height: 340, palette: look.palette, fontSize: 11, title: "Single-agent 4PL fits", xLabel: "Dose", yLabel: "Response (% of vehicle)" });
    const all = res.a.concat(res.b).filter((x) => x > 0);
    fig.xAxis(Math.min(...all), Math.max(...all), "log");
    const ys = [].concat(res.response.map((r) => r[ib]), res.response[ia]);
    fig.yAxis(Math.min(0, ...ys), Math.max(100, ...ys));
    fig.axes();
    const [lo, hi] = fig.xRange();
    [["A", res.a, res.response.map((r) => r[ib])], ["B", res.b, res.response[ia]]].forEach(([k, x, y], i) => {
      const col = fig.colors[i];
      const f = res.singles[k] && res.singles[k].fit;
      if (f) {
        const line = [];
        for (let n = 0; n <= 120; n++) { const xv = Math.pow(10, Math.log10(lo) + (Math.log10(hi) - Math.log10(lo)) * n / 120); line.push([xv, f.predict(xv)]); }
        fig.line(line, { color: col, width: 2 });
      }
      x.forEach((xv, n) => { if (xv > 0) fig.point(xv, y[n], { size: 4, fill: col, stroke: "#fff", strokeWidth: 1, shape: fig.shapes[i] }); });
    });
    fig.legend([{ label: names.A, color: fig.colors[0], line: true }, { label: names.B, color: fig.colors[1], line: true }], { align: "right" });
    return fig.svg;
  }

  function compose(parts) {
    const w = parts.reduce((s, p) => s + +p.getAttribute("width"), 0), hgt = Math.max(...parts.map((p) => +p.getAttribute("height")));
    const svg = node("svg", { xmlns: NS, width: w, height: hgt, viewBox: "0 0 " + w + " " + hgt, role: "img",
      "font-family": parts[0].getAttribute("font-family") || "sans-serif", style: "max-width:100%;height:auto" });
    svg.appendChild(node("rect", { x: 0, y: 0, width: w, height: hgt, fill: "#ffffff", "data-role": "bg" }));
    let x = 0;
    for (const p of parts) { p.setAttribute("x", x); p.setAttribute("y", 0); svg.appendChild(p); x += +p.getAttribute("width"); }
    return svg;
  }

  XK.registerPanel({
    id: "assay-synergy", title: "Combination synergy", symbol: "Sy", category: "Proteins, Assays & Plots",
    summary: "Score a drug combination checkerboard against Bliss independence and Loewe additivity.",
    keywords: "drug combination synergy bliss loewe checkerboard matrix antagonism additive heatmap absolute relative ic50",
    remember: true,
    render(root) {
      const Y = XK.synergy, F = XK.figui;
      const nameA = h("input", { type: "text", value: "Drug A", id: "syn-a", autocomplete: "off", spellcheck: "false" });
      const nameB = h("input", { type: "text", value: "Drug B", id: "syn-b", autocomplete: "off", spellcheck: "false" });
      const data = XK.dataTable.create({ name: "synergy", label: "Checkerboard", text: "", minRows: 8,
        columns: [{ key: "Drug A dose", label: "Drug A dose", type: "number", required: true, placeholder: "0", aliases: ["dose a", "a"], example: ["0", "1"] }],
        allowDynamicColumns: true, dynamicLabel: "Drug B dose", dynamicName: (i) => String([0, 1, 2.5, 5, 10, 20, 40][i - 1] === undefined ? i : [0, 1, 2.5, 5, 10, 20, 40][i - 1]),
        minDynamic: 3, addLabel: "Add drug B dose", dynamicExample: [[100, 90], [80, 60]],
        onChange: () => run() });
      const thr = XK.ui.numberField({ label: "Additive band (\u00b1 percentage points)", value: "10", onChange: () => run() });
      const example = h("button", { type: "button", class: "btn" }, "Load example checkerboard (simulated)");
      example.addEventListener("click", () => { data.value = Y.exampleText(); run(); });
      for (const el of [nameA, nameB]) el.addEventListener("input", () => run());
      const result = layout(root, {
        inputs: [h("p", { class: "ws-toolbar" }, example),
          h("div", { class: "field" }, h("label", { for: "syn-a" }, "Drug A name"), nameA),
          h("div", { class: "field" }, h("label", { for: "syn-b" }, "Drug B name"), nameB),
          h("div", { class: "field" }, h("label", null, "Checkerboard (response, % of vehicle)"), data.el),
          h("p", { class: "fig-hint" }, "Header row: drug B doses. First column: drug A doses. Include a zero dose of each; those row and column are the single-agent wells. The Step 2 percentages can be pasted here."),
          thr.el],
        method: METHOD });

      function run() {
        const names = { A: nameA.value.trim() || "Drug A", B: nameB.value.trim() || "Drug B" };
        if (!data.value.trim()) { showResult(result, { empty: "Paste a dose checkerboard, or load the simulated example, to score the combination." }); return; }
        const m = Y.parseMatrix(data.value);
        if (m.error) { showResult(result, { error: m.error }); return; }
        const th = Math.abs(thr.value()) || 10;
        const res = Y.analyze(m, { S: XK.stats, threshold: th });
        if (res.error) { showResult(result, { error: res.error }); return; }
        const sb = res.summary.bliss, sl = res.summary.loewe;
        const line = (s) => (s ? s.call + " (mean " + signed(s.mean) + ", max " + signed(s.max) + " at " + fmt(s.maxAt[0], 3) + " / " + fmt(s.maxAt[1], 3) + ")" : "not scored");
        const rows = [];
        for (const k of ["A", "B"]) {
          const s = res.singles[k];
          rows.push(s ? [names[k], fmt(s.relative), s.relativeCI ? fmt(s.relativeCI[0]) + " \u2013 " + fmt(s.relativeCI[1]) : "\u2014",
            s.absoluteReached ? fmt(s.absolute) : "not reached", fmt(s.plateaus[0], 3) + " / " + fmt(s.plateaus[1], 3)] : [names[k], "\u2014", "\u2014", "\u2014", "\u2014"]);
        }
        const alerts = res.warnings.slice();
        for (const k of ["A", "B"]) {
          const s = res.singles[k];
          if (s && s.fit && (s.relative < Math.min(...(k === "A" ? res.a : res.b).filter((x) => x > 0)) || s.relative > Math.max(...(k === "A" ? res.a : res.b)))) alerts.push(names[k] + ": the relative IC50 lies outside the tested doses, so it is an extrapolation.");
          if (s && s.fit && !s.absoluteReached) alerts.push(names[k] + ": the fitted curve never crosses 50% of the control window, so no absolute IC50 exists for it.");
        }
        showResult(result, {
          primary: { label: "Loewe additivity", value: line(sl) },
          rows: [["Bliss independence", line(sb)], ["Cells scored", String(sb ? sb.n : 0)], ["Lowest Loewe score", sl ? signed(sl.min) + " at " + fmt(sl.minAt[0], 3) + " / " + fmt(sl.minAt[1], 3) : "\u2014"]],
          table: { head: ["Single agent", "Relative IC50", "95% CI", "Absolute IC50 (50% of window)", "Plateaus (low / high dose)"], rows },
          alerts,
          note: "Scores are observed minus expected inhibition in percentage points; the models disagree by design, so read both. Relative IC50 is the mid-point between the fitted plateaus; absolute IC50 is where the curve crosses 50% of the control window.",
          methods: () => XK.methodsCite.build((cite) => {
            const have = !!(res.singles.A && res.singles.B);
            return ["Drug combination responses (" + res.a.length + " \u00d7 " + res.b.length + " dose checkerboard, response expressed as percent of vehicle) were scored for excess over expected inhibition, in percentage points. "
              + "Bliss independence used the measured single-agent effects, E = E_A + E_B \u2212 E_A E_B " + cite("bliss1939") + ". "
              + (have ? "Loewe additivity used four-parameter logistic fits of each single-agent series (unweighted nonlinear least squares, Nelder\u2013Mead simplex " + cite("nelder")
                + ") and solved a/D_A(y) + b/D_B(y) = 1 for the expected response " + cite("loewe1926") + ". " : "Loewe additivity could not be scored because a single-agent curve could not be fitted. ")
              + "Scores above +" + th + " points were called synergistic, below \u2212" + th + " antagonistic and otherwise additive (a working threshold chosen by the user; the two models can disagree " + cite("meyer2019") + "); no confidence interval or significance test was applied. "
              + (have ? "Relative IC50 is the fitted mid-point between the two plateaus and absolute IC50 the dose at which the fitted curve crosses 50% of the control window " + cite("sebaugh2011") + ": "
                + ["A", "B"].map((k) => names[k] + " relative " + fmt(res.singles[k].relative) + ", absolute " + (res.singles[k].absoluteReached ? fmt(res.singles[k].absolute) : "not reached")).join("; ") + "." : "")];
          }),
        });
        // Figure: heatmap beside the single-agent curves, one SVG so the exports carry both.
        const look = { palette: "bright" };
        const which = sl ? [["Loewe additivity score", res.loewe], ["Bliss independence score", res.bliss]] : [["Bliss independence score", res.bliss]];
        const stage = h("div", { class: "fig-stage" });
        const drawStage = (idx) => {
          stage.textContent = "";
          stage.appendChild(compose([heatmap(res, which[idx][1], which[idx][0], names, look), curves(res, names, look)]));
        };
        let current = 0;
        drawStage(0);
        const pick = XK.ui.selectField({ label: "Heatmap model", options: which.map((w, i) => ({ value: String(i), label: w[0] })), value: "0",
          onChange: () => { current = +pick.value(); drawStage(current); } });
        const csvBtn = h("button", { type: "button", class: "btn" }, "CSV");
        csvBtn.addEventListener("click", () => XK.data.download("synergy-scores.csv", Y.toCSV(res, names), "text/csv;charset=utf-8"));
        const bar = F.exportBar(() => stage.firstChild, "drug-synergy", [csvBtn]);
        const block = h("div", { class: "ws-fig" }, which.length > 1 ? pick.el : null, stage, bar);
        result.insertBefore(block, result.firstChild);
      }
      run();
    },
  });
})(window.XK);
