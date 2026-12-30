/* qPCR fold change for one comparison: 1-3 reference genes (geometric mean, stability M), optional
   efficiency correction, replicate QC, Welch's t test on dCt and a bar + replicate dots figure.
   The maths lives in js/lib/qpcr-fold.js; this file is the screen. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const F = XK.figui, P = XK.plot, Q = XK.qpcrFold, S = XK.stats;
  const fmt = (v, d) => (isFinite(v) ? v.toFixed(d === undefined ? 2 : d) : "n/a");
  const fmtP = (p) => (!isFinite(p) ? "n/a" : p < 0.0001 ? "< 0.0001" : p.toPrecision(2));
  const REF_KEYS = [["cr1", "tr1"], ["cr2", "tr2"], ["cr3", "tr3"]];
  const REF_LABEL = ["Reference Gene Ct", "Reference 2 Gene Ct", "Reference 3 Gene Ct"];

  XK.registerTool({
    id: "qpcr",
    method: "<p>Each replicate's &Delta;Ct = Ct<sub>target</sub> &minus; Ct<sub>reference</sub>, with several reference genes combined by the geometric mean of their relative quantities (the arithmetic mean of their Ct; Vandesompele et al., <em>Genome Biol</em> 3, research0034, 2002). Fold change = 2<sup>&minus;&Delta;&Delta;Ct</sup> against the control mean (Livak &amp; Schmittgen, <em>Methods</em> 25, 402&ndash;408, 2001; doi:10.1006/meth.2001.1262). With efficiency correction on, each Ct is weighted by log<sub>2</sub>E before subtracting, which gives the Pfaffl ratio E<sub>target</sub><sup>&Delta;Ct</sup> / geomean(E<sub>ref</sub><sup>&Delta;Ct</sup>) (Pfaffl, <em>Nucleic Acids Res</em> 29, e45, 2001). The p value is a two-sided Welch's t test on the per-replicate &Delta;Ct values, in log space (Rieu &amp; Powers, <em>Plant Cell</em> 21, 1031&ndash;1033, 2009); error bars are SD, SEM or the 95% CI of &Delta;Ct transformed back, so they are asymmetric.</p><p class=\"note\">Scope: replicate i of the target is assumed to be paired with replicate i of each reference. The M value needs two or more references and at least three samples, and describes stability in this experiment only, not a validated reference panel. Replicate flags (SD &gt; 0.30 Ct, or a replicate more than 0.50 Ct from its group median) are screening limits of this tool, not rules from a guideline. A test on 2&ndash;3 replicates has very little power.</p>",
    title: "qPCR fold change & efficiency",
    symbol: "qP",
    category: "Proteins, Assays & Plots",
    needs: ["plot", "stats", "biostats", "figui", "qpcrfold"],
    summary: "Calculate relative gene expression fold change (2^-ΔΔCt or Pfaffl) with several reference genes, replicate QC, Welch's t test and a bar plot.",
    keywords: "qpcr rt-pcr ddct fold change ct threshold cycle primer efficiency slope pfaffl reference genes genorm geometric mean miqe welch",
    render(root) {
      const T = XK.ui.theme();
      const store = XK.store("qpcr", { look: { yLabel: "Relative expression (fold change)", palette: "bright", legend: false }, error: "sd" });
      const st = store.data;
      const methodsRow = XK.methodsCite.row("qpcr");
      const stage = h("div", { class: "fig-stage qpcr-stage" });
      const readout = h("div", { class: "card qpcr-readout-compact" });
      const errorEl = h("p", { class: "fig-error" });
      let source = null, last = null;
      const excluded = new Set();
      const rawSeen = {};

      // ---- Ct grid (one spreadsheet table; the hidden text inputs stay the share-link keys) ----
      const MIN_REPS = 3, MAX_REPS = 12;
      let nCols = MIN_REPS;
      const gridWrap = h("div", { class: "qpcr-grid-wrap" });
      const rowsAll = [];
      // The hidden text input is the single source of truth (share link, restore, QC); the cells only edit it.
      const mk = (name, label, value, group, gene) => {
        const input = h("input", { name, value: value || "", autocomplete: "off", hidden: "", "aria-label": label });
        const r = { input, label, group, gene, vals: [], cells: [], ref: gene !== "Target" };
        const commit = () => { input.value = r.vals.filter((v) => v !== "").join(", "); schedule(); };
        const fromText = () => { r.vals = Q.splitValues(input.value); nCols = Math.max(nCols, Math.min(MAX_REPS, r.vals.length)); render(); };
        r.commit = commit;
        input.addEventListener("input", fromText);
        input.addEventListener("change", () => { fromText(); revealRefs(); run(true); });
        r.vals = Q.splitValues(input.value);
        nCols = Math.max(nCols, Math.min(MAX_REPS, r.vals.length));
        rowsAll.push(r);
        return r;
      };
      const cTarg = mk("ct-control-target", "Control \u2014 Target Gene Ct (replicates)", "24.12, 24.25, 24.08", "Control", "Target");
      const tTarg = mk("ct-treated-target", "Treatment \u2014 Target Gene Ct (replicates)", "21.30, 21.42, 21.25", "Treatment", "Target");
      const cRef = [mk("ct-control-reference", "Control \u2014 Reference Gene Ct", "18.05, 18.12, 18.01", "Control", "Ref 1"),
        mk("ct-control-reference-2", "Control \u2014 Reference 2 Gene Ct", "", "Control", "Ref 2"),
        mk("ct-control-reference-3", "Control \u2014 Reference 3 Gene Ct", "", "Control", "Ref 3")];
      const tRef = [mk("ct-treated-reference", "Treatment \u2014 Reference Gene Ct", "18.10, 18.08, 18.15", "Treatment", "Ref 1"),
        mk("ct-treated-reference-2", "Treatment \u2014 Reference 2 Gene Ct", "", "Treatment", "Ref 2"),
        mk("ct-treated-reference-3", "Treatment \u2014 Reference 3 Gene Ct", "", "Treatment", "Ref 3")];
      let nRefs = 1;
      // Visible rows in sheet order: Control/Treatment target, reference 1, then each extra reference pair.
      const visibleRows = () => {
        const out = [cTarg, cRef[0], tTarg, tRef[0]];
        for (let j = 1; j < nRefs; j++) out.push(cRef[j], tRef[j]);
        return out;
      };
      function focusCell(ri, ci) {
        const r = visibleRows()[ri];
        if (r && r.cells[ci]) { r.cells[ci].focus(); r.cells[ci].select(); }
      }
      function render() {
        const rows = visibleRows();
        while (gridWrap.firstChild) gridWrap.removeChild(gridWrap.firstChild);
        const head = h("tr", {}, [h("th", { class: "qpcr-g-name", scope: "col" }, "Group / Gene")]);
        for (let c = 0; c < nCols; c++) {
          const th = h("th", { scope: "col", class: "qpcr-g-col" }, [h("span", {}, "Rep " + (c + 1))]);
          if (c >= MIN_REPS) {
            const del = h("button", { type: "button", class: "qpcr-col-del", "data-no-remember": "", title: "Remove Rep " + (c + 1), "aria-label": "Remove Rep " + (c + 1), html: "&times;" });
            del.addEventListener("click", () => { rowsAll.forEach((r) => { r.vals.splice(c, 1); r.commit(); }); nCols = Math.max(MIN_REPS, nCols - 1); render(); run(true); });
            th.appendChild(del);
          }
          head.appendChild(th);
        }
        const add = h("button", { type: "button", class: "qpcr-col-add", "data-no-remember": "", title: "Add a replicate column", "aria-label": "Add a replicate column" }, "+");
        add.disabled = nCols >= MAX_REPS;
        add.addEventListener("click", () => { nCols = Math.min(MAX_REPS, nCols + 1); render(); focusCell(0, nCols - 1); });
        head.appendChild(h("th", { class: "qpcr-g-add" }, [add]));
        const body = h("tbody");
        rows.forEach((r, ri) => {
          r.cells = [];
          const tr = h("tr", {}, [h("th", { scope: "row", class: "qpcr-g-name", title: r.group + " \u00b7 " + r.gene }, r.group + " \u00b7 " + r.gene)]);
          for (let c = 0; c < nCols; c++) {
            const cell = h("input", { class: "qpcr-cell", type: "text", inputmode: "decimal", autocomplete: "off", "aria-label": r.label + " Rep " + (c + 1), "data-no-remember": "" });
            cell.value = r.vals[c] || "";
            cell.addEventListener("input", () => { r.vals[c] = cell.value.trim(); r.commit(); });
            cell.addEventListener("change", () => { revealRefs(); run(true); });
            cell.addEventListener("focus", () => cell.select());
            cell.addEventListener("keydown", (e) => {
              if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); focusCell(Math.min(rows.length - 1, ri + 1), c); }
              else if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); focusCell(Math.max(0, ri - 1), c); }
            });
            // A block copied from a spreadsheet or cycler export fills the grid from this cell.
            cell.addEventListener("paste", (e) => {
              const text = (e.clipboardData || window.clipboardData).getData("text");
              const m = Q.parseMatrix(text);
              if (!m.length || (m.length === 1 && m[0].length < 2)) return;
              e.preventDefault();
              const cur = rows.map((x) => { const a = x.vals.slice(0, MAX_REPS); while (a.length < nCols) a.push(""); return a; });
              const out = Q.applyMatrix(cur, ri, c, m, MAX_REPS);
              rows.forEach((x, k) => { x.vals = out[k]; x.commit(); });
              nCols = Math.max(nCols, Math.min(MAX_REPS, Math.max.apply(null, out.map((a) => a.length))));
              revealRefs(); render(); run(true);
            });
            r.cells.push(cell);
            tr.appendChild(h("td", {}, [cell]));
          }
          tr.appendChild(h("td", { class: "qpcr-g-add" }));
          body.appendChild(tr);
        });
        gridWrap.appendChild(h("table", { class: "qpcr-grid", style: "--n:" + nCols }, [h("thead", {}, [head]), body]));
        rowsAll.forEach((r) => gridWrap.appendChild(r.input));
      }
      const addRef = h("button", { type: "button", class: "btn", "data-no-remember": "" }, "+ Add Reference Gene");
      const dropRef = h("button", { type: "button", class: "btn", "data-no-remember": "", hidden: "" }, "Remove last reference");

      function setRefs(n) {
        nRefs = Math.max(1, Math.min(3, n));
        addRef.hidden = nRefs >= 3; dropRef.hidden = nRefs <= 1;
        render(); syncEffRows();
      }
      // A shared link fills the hidden reference fields, which then have to be shown.
      function revealRefs() {
        let n = nRefs;
        for (let j = 2; j >= 1; j--) if ((cRef[j].input.value || tRef[j].input.value).trim() && j + 1 > n) n = j + 1;
        if (n !== nRefs) setRefs(n);
      }
      addRef.addEventListener("click", () => { setRefs(nRefs + 1); run(true); });
      dropRef.addEventListener("click", () => {
        const j = nRefs - 1; cRef[j].input.value = ""; tRef[j].input.value = ""; cRef[j].vals = []; tRef[j].vals = [];
        ["c", "t"].forEach((g) => REF_KEYS[j].forEach((k) => { for (const x of [...excluded]) if (x.indexOf(k + ":") === 0) excluded.delete(x); }));
        setRefs(nRefs - 1); run(true);
      });

      // ---- efficiency (Pfaffl) ----
      let effOn = false, effUnit = "pct";
      const effCheck = F.checkbox("Efficiency Correction (Pfaffl, E^-\u0394\u0394Ct)", false, (e) => { effOn = e.target.checked; effBox.hidden = !effOn; run(true); });
      const effUnitSel = F.select("pct", [{ value: "pct", label: "Percent (100 = perfect)" }, { value: "E", label: "E (2.0 = perfect)" }], (e) => {
        const to = e.target.value;
        effInputs.forEach((i) => {
          const v = parseFloat(i.input.value);
          if (!isFinite(v)) return;
          i.input.value = to === "E" ? Q.pctToE(effUnit === "pct" ? v : Q.eToPct(v)).toFixed(3).replace(/0+$/, "").replace(/\.$/, "") : (effUnit === "E" ? Q.eToPct(v) : v).toFixed(1).replace(/\.0$/, "");
        });
        effUnit = to; run(true);
      });
      const effNames = ["Target primer efficiency", "Reference 1 primer efficiency", "Reference 2 primer efficiency", "Reference 3 primer efficiency"];
      const effInputs = effNames.map((n, k) => {
        const input = h("input", { name: "eff-" + k, value: "100", inputmode: "decimal" });
        input.addEventListener("input", () => schedule());
        input.addEventListener("change", () => run(true));
        return { input, field: h("div", { class: "field", hidden: k > 1 ? "" : null }, [h("label", {}, n), input]) };
      });
      function syncEffRows() { effInputs.forEach((e, k) => { e.field.hidden = k > nRefs; }); }
      const assignSel = F.select("0", effNames.map((n, k) => ({ value: String(k), label: n.replace(" primer efficiency", "") })), () => {});
      const useCurve = h("button", { type: "button", class: "btn", "data-no-remember": "" }, "Use Efficiency from Standard Curve Below");
      useCurve.addEventListener("click", () => {
        const eff = Q.effFromSlope(parseFloat(slopeIn.value));
        if (!isFinite(eff)) { curveOut.textContent = "Enter a negative standard curve slope first."; return; }
        const k = Math.min(parseInt(assignSel.value, 10), nRefs);
        effInputs[k].input.value = effUnit === "pct" ? eff.toFixed(1) : Q.pctToE(eff).toFixed(3);
        if (!effOn) { effCheck.querySelector("input").checked = true; effOn = true; effBox.hidden = false; }
        run(true);
      });
      const effBox = h("div", { hidden: "", class: "qpcr-eff" }, [
        h("div", { class: "field" }, [h("label", {}, "Efficiency unit"), effUnitSel]),
        ...effInputs.map((e) => e.field),
        h("div", { class: "field" }, [h("label", {}, "Assign standard curve to"), assignSel]),
        useCurve,
      ]);
      // The unit change reads the old unit first, so the E <-> % conversion above stays reversible.
      const effE = () => {
        const v = effInputs.map((e) => parseFloat(e.input.value));
        return v.map((x) => (effUnit === "pct" ? Q.pctToE(x) : x));
      };

      // ---- standard curve (section 2) ----
      const slopeIn = h("input", { type: "number", step: "0.01", value: "-3.32", name: "curve-slope" });
      const r2In = h("input", { type: "number", step: "0.001", min: "0", max: "1", value: "0.995", name: "curve-r2" });
      const curveOut = h("div", { class: "qpcr-curve-out" });
      [slopeIn, r2In].forEach((i) => i.addEventListener("input", () => { runCurve(); schedule(); }));
      function runCurve() {
        curveOut.textContent = "";
        const sl = parseFloat(slopeIn.value);
        if (isNaN(sl) || sl >= 0) { curveOut.textContent = "Enter a negative standard curve slope (ideal value is -3.32)."; return null; }
        const r2 = r2In.value === "" ? null : parseFloat(r2In.value);
        const qc = Q.curveQC(sl, r2);
        const ok = qc.effOk;
        curveOut.appendChild(h("div", { style: "font-size:.92rem;font-weight:600" }, [
          "Amplification Efficiency: ", h("span", { style: "color:" + (ok ? T.good : T.bad) }, qc.eff.toFixed(1) + "%"),
          ok ? " (optimal, 90%\u2013110%)" : " (outside the 90%\u2013110% window)"]));
        const badge = qc.pass ? "MIQE range met" : qc.r2 === null ? "R\u00b2 not entered" : "Outside MIQE range";
        curveOut.appendChild(h("div", { class: "qpcr-badge " + (qc.pass ? "ok" : "warn"), title: "Efficiency 90% to 110% and R\u00b2 of at least 0.980" },
          badge + (qc.r2 !== null ? " \u00b7 R\u00b2 " + qc.r2.toFixed(3) : "")));
        return qc;
      }

      const errSel = F.select(st.error, [{ value: "sd", label: "SD of \u0394Ct" }, { value: "sem", label: "SEM of \u0394Ct" }, { value: "ci", label: "95% CI of \u0394Ct" }],
        (e) => { st.error = e.target.value; store.touch(); run(true); });
      const look = F.appearance(st.look, (v) => { st.look = v; store.touch(); run(true); }, { yLabel: "Relative expression (fold change)", noLegend: true });

      let timer = null;
      function schedule() { clearTimeout(timer); timer = setTimeout(() => run(false), 250); }

      // ---- QC panel ----
      const qcBox = h("div", { class: "qpcr-qc" });
      function groupsFor(side) {
        const out = [{ key: side === "c" ? "ct" : "tt", label: (side === "c" ? "Control" : "Treatment") + " target", values: Q.parseList((side === "c" ? cTarg : tTarg).input.value) }];
        for (let j = 0; j < nRefs; j++) out.push({ key: REF_KEYS[j][side === "c" ? 0 : 1], label: (side === "c" ? "Control" : "Treatment") + " reference " + (j + 1), values: Q.parseList((side === "c" ? cRef : tRef)[j].input.value) });
        return out;
      }
      function drawQC(groups) {
        qcBox.textContent = "";
        const res = Q.qcGroups(groups, excluded);
        const flagged = res.filter((g) => g.flagged);
        if (!flagged.length) {
          qcBox.appendChild(h("p", { class: "fig-hint" }, "Replicate QC: every group has SD \u2264 " + Q.SD_MAX.toFixed(2) + " Ct and no replicate more than " + Q.DEV_MAX.toFixed(2) + " Ct from its median."));
          return;
        }
        qcBox.appendChild(h("strong", { style: "display:block;font-size:.86rem;margin-bottom:4px" }, "Replicate QC"));
        flagged.forEach((g) => {
          const row = h("div", { class: "qpcr-qc-row" });
          row.appendChild(h("span", { class: "qpcr-qc-name", title: g.label }, g.label));
          row.appendChild(h("span", { class: "qpcr-qc-note" }, g.sdFlag ? "SD " + g.sd.toFixed(2) + " Ct (above " + Q.SD_MAX.toFixed(2) + ")" : "SD " + g.sd.toFixed(2) + " Ct"));
          g.outliers.forEach((o) => {
            const b = h("button", { type: "button", class: "btn qpcr-chip" + (o.excluded ? " on" : ""), "data-no-remember": "", title: o.excluded ? "Include this replicate again" : "Exclude this replicate from the calculation" },
              (o.excluded ? "Excluded " : "Exclude ") + o.value + " (" + (o.dev >= 0 ? "+" : "\u2212") + Math.abs(o.dev).toFixed(2) + ")");
            b.addEventListener("click", () => {
              const k = g.key + ":" + o.index;
              if (excluded.has(k)) excluded.delete(k); else excluded.add(k);
              run(true);
            });
            row.appendChild(b);
          });
          qcBox.appendChild(row);
        });
      }

      // ---- the calculation ----
      function inputs() {
        const g = (side) => ({ target: Q.parseList((side === "c" ? cTarg : tTarg).input.value),
          refs: Array.from({ length: nRefs }, (_, j) => Q.parseList((side === "c" ? cRef : tRef)[j].input.value)) });
        return { control: g("c"), treated: g("t") };
      }
      function run(show) {
        revealRefs();
        const inp = inputs();
        const all = [inp.control.target, inp.treated.target, ...inp.control.refs, ...inp.treated.refs];
        if (all.some((x) => x.length === 0)) {
          if (show) errorEl.textContent = "Enter at least one valid Ct number in every visible field.";
          return;
        }
        errorEl.textContent = "";
        // Exclusions belong to the exact text they were made on; editing a field clears its flags.
        [["ct", cTarg], ["tt", tTarg], ...REF_KEYS.flatMap((k, j) => [[k[0], cRef[j]], [k[1], tRef[j]]])].forEach(([key, f]) => {
          const v = f.input.value;
          if (rawSeen[key] !== undefined && rawSeen[key] !== v) for (const x of [...excluded]) if (x.indexOf(key + ":") === 0) excluded.delete(x);
          rawSeen[key] = v;
        });
        let eff = null;
        if (effOn) {
          const e = effE().slice(0, nRefs + 1);
          if (e.some((x) => !(x > 1 && x <= 2.5))) { errorEl.textContent = "Efficiencies must correspond to an E between 1 and 2.5 (0% to 150%)."; return; }
          eff = { target: e[0], refs: e.slice(1) };
        }
        const res = Q.analyze({ control: inp.control, treated: inp.treated, eff, excluded, error: st.error });
        if (res.fail) { errorEl.textContent = res.fail; return; }
        last = { res, inp, eff };
        drawQC(groupsFor("c").concat(groupsFor("t")));
        draw(res, inp, eff);
      }

      const errWord = () => ({ sd: "SD", sem: "SEM", ci: "95% CI" })[st.error];
      function draw(res, inp, eff) {
        stage.textContent = ""; readout.textContent = ""; source = null;
        const v = look.v;
        const names = ["Control", "Treatment"];
        const folds = [res.foldsControl, res.foldsTreated];
        const bars = [1, res.fold];
        const bnd = [res.boundsControl, res.boundsTreated];
        const top = Math.max(...folds.flat(), bnd[0].high, bnd[1].high, 1);
        const yMax = top * 1.22;
        const fig = P.figure(F.figureOpts(v, { xLabel: v.xLabel }));
        fig.xBand(names, 0.45);
        fig.yAxis(0, yMax);
        fig.axes({});
        names.forEach((n, i) => {
          const c = fig.colors[i % fig.colors.length];
          fig.bar(i, bars[i], { fill: c, opacity: 0.85, radius: 2 });
          if (folds[i].length > 1) fig.errorBar(i, bnd[i].low, bnd[i].high, { color: "#1a1a1a", cap: fig.bandWidth() * 0.18 });
          const offs = fig.swarm(folds[i], { size: 3.6, frac: 0.5 });
          folds[i].forEach((y, k) => fig.point(i, y, { offset: offs[k], size: 3.6, fill: "#1a1a1a", opacity: 0.6 }));
        });
        if (res.test) fig.bracket(0, 1, Math.min(top * 1.08, fig.yRange()[1]), res.test.stars);
        stage.appendChild(fig.svg);

        // ---- numbers ----
        const boxes = [["Control \u0394Ct", fmt(res.meanControl)], ["Treatment \u0394Ct", fmt(res.meanTreated)], ["\u0394\u0394Ct", fmt(res.ddCt)],
          ["Relative Fold Change", fmt(res.fold) + "\u00d7 (" + fmt(res.boundsTreated.low) + "\u2013" + fmt(res.boundsTreated.high) + ")"],
          ["Welch's t test, p", res.test ? fmtP(res.test.p) + " " + res.test.stars : "n/a"]];
        const grid = h("div", { class: "tk-grid qpcr-tiles" });
        boxes.forEach(([k, val]) => grid.appendChild(h("div", { class: "tk-box" }, [h("div", { class: "qpcr-tile-v" }, val), h("div", { class: "qpcr-tile-k" }, k)])));
        readout.appendChild(grid);
        readout.appendChild(h("p", { class: "fig-hint" }, "Range: " + errWord() + " of the treated \u0394Ct, transformed back (asymmetric). Control is the calibrator (1.0); its bar shows its own spread."
          + (res.test ? " Welch's t test on \u0394Ct: t(" + res.test.df.toFixed(1) + ") = " + res.test.t.toFixed(2) + ", n = " + res.nControl + " vs " + res.nTreated + "." : "")));

        // reference stability
        if (res.stability) {
          const m = res.stability.M;
          const names2 = m.map((x, j) => "Ref " + (j + 1) + " M = " + x.toFixed(2));
          const allStable = res.stability.stable.every(Boolean);
          readout.appendChild(h("div", { class: "qpcr-badge " + (allStable ? "ok" : "warn"), title: "Mean pairwise variation of each reference gene over " + res.stability.samples + " samples; a value below 0.5 is read as stable in homogeneous samples" },
            "Reference stability (M): " + names2.join(", ") + (allStable ? " \u00b7 stable" : " \u00b7 above 0.5")));
        } else if (nRefs === 1) {
          readout.appendChild(h("p", { class: "fig-hint" }, "One reference gene: its stability cannot be checked. Add a second to get an M value."));
        }

        const alerts = (res.warnings || []).slice();
        const anyHigh = [...inp.control.target, ...inp.treated.target, ...inp.control.refs.flat(), ...inp.treated.refs.flat()].filter((x) => x > 35);
        if (anyHigh.length) alerts.push({ level: "err", text: anyHigh.length + " Ct value(s) above 35. That is at or past the limit of detection for most assays, where a single template molecule decides the well, so a fold change computed from it is not a measurement. Re-run with more template." });
        if (res.stability && !res.stability.stable.every(Boolean)) alerts.push("A reference gene has M above 0.5: it varies between samples more than expected for a stable control. Check it against another reference before trusting the normalisation.");
        if (!effOn) {
          const qc = runCurve();
          if (qc && !qc.effOk) alerts.push("The standard curve efficiency (" + qc.eff.toFixed(1) + "%) is outside 90%\u2013110%, so 2^-\u0394\u0394Ct, which assumes 100%, will be off. Switch on Efficiency Correction.");
        } else if (eff) {
          const bad = [eff.target].concat(eff.refs).filter((x) => x < 1.8 || x > 2.2);
          if (bad.length) alerts.push("An efficiency outside 80%\u2013120% was entered. Check the standard curve before using it.");
        }
        if (res.nControl < 3 || res.nTreated < 3) alerts.push("Fewer than three replicates in a group: the p value and error bars say very little. Show the points and treat them as a guide.");
        const aEl = XK.benchAlerts(alerts);
        if (aEl) readout.appendChild(aEl);

        // formula bar (kept in the plain 2^(-ddCt) shape the log and share link rely on)
        const fEl = XK.formulaBar(
          "dCt control = " + fmt(res.meanControl) + "; dCt treated = " + fmt(res.meanTreated)
          + "; ddCt = " + fmt(res.meanTreated) + " - " + fmt(res.meanControl) + " = " + fmt(res.ddCt)
          + "; fold = 2^(-" + fmt(res.ddCt) + ") = " + fmt(res.fold) + "x (range " + fmt(res.boundsTreated.low) + "-" + fmt(res.boundsTreated.high) + " from the " + errWord() + " of treated dCt)"
          + (res.test ? "; Welch p = " + fmtP(res.test.p) : "")
          + (eff ? "; Pfaffl efficiencies E target " + fmt(eff.target, 3) + ", E reference " + eff.refs.map((x) => fmt(x, 3)).join("/") : ""),
          undefined,
          { equation: eff ? "dCt = Ct(target) x log2 E(target) - Ct(ref) x log2 E(ref); ddCt = mean dCt(treated) - mean dCt(control); fold = 2^(-ddCt), the Pfaffl ratio written in effective cycles" : "ddCt = mean dCt(treated) - mean dCt(control); fold = 2^(-ddCt)",
            refs: eff ? ["pfaffl", "bustin2009"] : ["livak", "bustin2009"],
            basis: "Welch\u2019s t test on dCt; the error bars come from the spread of dCt." });
        const trace = h("details", { class: "qpcr-trace" }, [h("summary", {}, "Equation, reference & methods")]);
        if (fEl) trace.appendChild(fEl);
        trace.appendChild(methodsRow.el);
        readout.appendChild(trace);

        // ---- exports: only what was computed above ----
        const rows = [];
        res.dctControl.forEach((d, i) => rows.push(["Control", i + 1, d, res.foldsControl[i]]));
        res.dctTreated.forEach((d, i) => rows.push(["Treatment", i + 1, d, res.foldsTreated[i]]));
        source = {
          what: "Bars show the fold change 2^(-ddCt) of the group's mean \u0394Ct against the control mean" + (eff ? " (efficiency-corrected, Pfaffl)" : "") + "; dots are the individual replicates.",
          errorBar: errWord() + " of \u0394Ct, transformed back",
          groups: names.map((n, i) => ({ name: n, values: folds[i], mean: bars[i], sd: NaN, sem: NaN, n: folds[i].length })),
          columns: ["Group", "Replicate", "dCt", "Fold_vs_control", "Group_fold", "Error_low", "Error_high", "Welch_p"],
          rows: rows.map((r) => { const gi = r[0] === "Control" ? 0 : 1; return [r[0], r[1], r[2], r[3], bars[gi], bnd[gi].low, bnd[gi].high, res.test ? res.test.p : ""]; }),
          tests: [], testText: res.test ? "Control and treatment \u0394Ct were compared with a two-sided Welch's t test (p = " + fmtP(res.test.p) + ")." : "",
          starKey: res.test ? "*P < 0.05, **P < 0.01, ***P < 0.001, ****P < 0.0001; ns, not significant." : "",
        };
        methodsRow.set(() => XK.methodsCite.build((cite) => {
          const n = res.stability ? nRefs + " reference genes" : "one reference gene";
          const refCite = nRefs > 1 ? " " + cite("vandesompele") : "";
          const qcCount = excluded.size;
          const out = [];
          out.push("Relative expression of the target gene was calculated from raw Ct values for each biological replicate as \u0394Ct = Ct(target) \u2212 Ct(normaliser), where the normaliser was " + n
            + (nRefs > 1 ? ", combined as the geometric mean of the reference genes\u2019 relative quantities" + refCite : "")
            + ". The fold change is 2^\u2212\u0394\u0394Ct relative to the mean \u0394Ct of the control group " + cite("livak")
            + (eff ? ", with each Ct weighted by the amplification efficiency of its primer pair (Pfaffl ratio; E target = " + fmt(eff.target, 3) + ", E reference = " + eff.refs.map((x) => fmt(x, 3)).join(", ") + ") " + cite("pfaffl")
              : ", assuming equal (100%) amplification efficiency for all primer pairs") + ".");
          out.push("Group sizes were n = " + res.nControl + " (control) and n = " + res.nTreated + " (treatment). "
            + (res.test ? "Groups were compared with a two-sided Welch\u2019s t test " + cite("welch") + " on the \u0394Ct values (log space; " + cite("rieu2009") + "), t(" + res.test.df.toFixed(1) + ") = " + res.test.t.toFixed(2) + ", p " + (res.test.p < 0.0001 ? "< 0.0001" : "= " + res.test.p.toPrecision(2)) + ". " : "No statistical test was applied. ")
            + "Error bars show the " + (st.error === "sd" ? "standard deviation" : st.error === "sem" ? "standard error of the mean" : "95% confidence interval (t distribution)") + " of \u0394Ct transformed back to fold-change space, so they are asymmetric.");
          out.push("Technical replicate groups were screened for a standard deviation above " + Q.SD_MAX.toFixed(2) + " Ct and for replicates more than " + Q.DEV_MAX.toFixed(2) + " Ct from the group median (screening limits chosen by the analyst, not values prescribed by the MIQE guidelines " + cite("bustin2009") + "); "
            + (qcCount ? qcCount + " replicate(s) were excluded after inspection. " : "no replicates were excluded. ")
            + (res.stability ? "Reference gene stability was assessed as M = " + res.stability.M.map((x) => x.toFixed(2)).join(", ") + " " + cite("vandesompele", "hellemans2007") + ". " : ""));
          return out;
        }));
      }

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" }, [
            h("strong", { style: "display:block;margin-bottom:.6rem", html: "1. Relative Gene Expression (2<sup>&minus;&Delta;&Delta;Ct</sup> / Pfaffl)" }),
            gridWrap,
            h("div", { class: "fig-opts list-actions" }, [addRef, dropRef]),
            h("div", { class: "field" }, [h("label", {}, "Error bars"), errSel]),
            h("div", { class: "fig-opts" }, [effCheck]),
            effBox,
          ]),
          h("section", { class: "card" }, [
            h("strong", { style: "display:block;margin-bottom:.6rem" }, "2. Primer Amplification Efficiency (from Standard Curve Slope)"),
            h("div", { class: "qpcr-fields" }, [
              h("div", { class: "field" }, [h("label", {}, "Standard Curve Slope (Ct vs Log10 Copy/Dilution)"), slopeIn]),
              h("div", { class: "field" }, [h("label", {}, "Standard Curve R\u00b2 (optional)"), r2In])]),
            curveOut,
          ]),
          look.el,
        ],
        stage: [stage, F.exportBar(() => stage.firstChild, "qpcr-fold-change", [], { source: () => source }), errorEl, qcBox, readout],
      });
      setRefs(1);
      revealRefs();
      runCurve();
      run(true);
    }
  });
})(window.XK);
