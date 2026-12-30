/* Sanger CRISPR editing analyzer: two .ab1 reads plus a guide in, indel spectrum out. A simplified
   trace decomposition; all maths lives in js/lib/crispr-edit.js, this file is the screen. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const F = XK.figui, P = XK.plot, A = XK.abif, E = XK.crisprEdit;

  const COLOUR = { wt: "#8a8f98", frameshift: "#d9531e", inframe: "#2563d9" };
  const CLASS_LABEL = { wt: "unedited", frameshift: "frameshift", inframe: "in frame" };
  const CH_COLOUR = { A: "#2e9e6b", C: "#2563d9", G: "#1a1a1a", T: "#d9534f" };
  const hx = (tag, html, attrs) => h(tag, Object.assign({ html }, attrs || {}));
  const pct = (v, d) => (isFinite(v) ? (v * 100).toFixed(d === undefined ? 1 : d) + "%" : "n/a");

  XK.registerTool({
    id: "crispr-edit",
    title: "Sanger CRISPR editing analyzer",
    symbol: "Ce",
    category: "Cloning & Sequences",
    needs: ["abif", "plot", "figui", "crisprcalc"],
    remember: false,
    summary: "Estimate CRISPR editing efficiency and frameshift rate from a control and an edited Sanger .ab1 read, locally in your browser.",
    keywords: "crispr sanger editing efficiency indel trace decomposition knockout frameshift ab1 chromatogram decomposition nnls cas9 sgrna deconvolution",
    render(root) {
      let wt = null, sample = null, demoSet = null, svgA = null, svgB = null, svgV = null;

      // A guide handed over from the sgRNA finder (XK.sendTo), consumed once.
      const piped = XK.consumePipe("crispr-edit", root);
      const fill = piped && XK.pipeData.crisprEditFill(piped.payload);

      // A one-line textarea (not an input) so the shared sequence track can mount under it.
      const guideIn = h("textarea", { rows: "1", spellcheck: "false", autocomplete: "off", placeholder: "20 nt spacer, e.g. CCGGCAAGCTGCCCGTGCCC", class: "ce-guide-in" });
      guideIn.value = fill ? fill.guide : "";
      guideIn.addEventListener("input", () => run());
      if (XK.seqTrack) XK.seqTrack.mountWhenReady(guideIn, {});
      const errorEl = h("p", { class: "fig-error" });
      const names = { wt: h("span", { class: "hint" }, "No file loaded"), sample: h("span", { class: "hint" }, "No file loaded") };

      const stageV = h("div", { class: "fig-stage ce-viewer" }), stageA = h("div", { class: "fig-stage ce-indel" }), stageB = h("div", { class: "fig-stage" });
      const metricsEl = h("div", { class: "ce-metrics" });
      const results = h("div", { class: "card" });

      /** One drop zone for an .ab1 file; onTrace gets the parsed trace. */
      function slot(key, label) {
        const file = h("input", { type: "file", accept: ".ab1,.abi,.fsa", class: "ab1-file" });
        const drop = h("div", { class: "ab1-drop" }, h("b", null, "Drop an .ab1 file here"),
          h("span", null, "or choose one: it is read in this browser and never sent anywhere"), file, names[key]);
        const open = (f) => {
          const r = new FileReader();
          r.onload = () => {
            errorEl.textContent = "";
            try {
              const t = A.parse(r.result);
              t.sample = t.sample || f.name;
              if (key === "wt") wt = t; else sample = t;
              names[key].textContent = f.name + " (" + t.locs.length + " base calls)";
              run();
            } catch (e) { errorEl.textContent = "Could not read " + f.name + ": " + e.message; }
          };
          r.onerror = () => { errorEl.textContent = "The browser could not read " + f.name + "."; };
          r.readAsArrayBuffer(f);
        };
        file.addEventListener("change", () => { if (file.files && file.files[0]) open(file.files[0]); });
        ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("is-over"); }));
        ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("is-over"); }));
        drop.addEventListener("drop", (e) => {
          const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (f) open(f);
        });
        return F.field(label, drop);
      }
      const drops = h("div", { class: "ce-drops" });

      const demoBtn = h("button", { type: "button", class: "btn btn-primary" }, "Load demo traces");
      demoBtn.addEventListener("click", loadDemo);
      function loadDemo() {
        demoSet = E.demo();
        wt = demoSet.wt; sample = demoSet.sample;
        guideIn.value = demoSet.guide;
        names.wt.textContent = "Worked example: synthetic wild-type read";
        names.sample.textContent = "Worked example: synthetic 40% WT / 35% −1 bp / 25% +1 bp";
        errorEl.textContent = "";
        run();
      }

      F.frame(root, {
        controls: [
          hx("p", "Upload the <b>wild-type control</b> and the <b>edited sample</b> Sanger reads of the same amplicon, "
            + "then enter the 20 nt guide. The guide is located on either strand and the cut is placed 3 bp from the PAM.",
          { class: "lead" }),
          (() => { drops.append(slot("wt", "WT control (.ab1)"), slot("sample", "Edited sample (.ab1)")); return drops; })(),
          (() => { const f = F.field("sgRNA target (20 nt, no PAM)", guideIn); f.classList.add("ce-guide-field"); return f; })(),
          h("p", { class: "tally-actions" }, demoBtn), errorEl,
        ],
        stage: [stageV, F.exportBar(() => svgV, "chromatogram-wt-vs-edited"), metricsEl, stageA, F.exportBar(() => svgA, "indel-spectrum"), stageB, F.exportBar(() => svgB, "discordance-trace")],
        below: results,
      });

      /** Indel sizes from -20 to +20 bp; only -10 to +10 are fitted, the rest are drawn empty and labelled. */
      function indelChart(res) {
        const rows = E.spectrum(res.rows, 20);
        const fig = P.figure({ width: 860, height: 340, xLabel: "Indel size (bp)", yLabel: "Share of sequences (%)",
          pad: { top: 34, right: 14, bottom: 56, left: 56 } });
        const top = Math.max(10, Math.ceil(Math.max.apply(null, rows.map((r) => r.fraction * 100)) * 1.15 / 10) * 10);
        fig.xBand(rows.map((r) => (r.indel === 0 ? "WT" : (r.indel > 0 ? "+" : "\u2212") + Math.abs(r.indel)))).yAxis(0, top);
        rows.forEach((r, i) => { if (r.fitted) fig.bar(i, r.fraction * 100, { fill: COLOUR[r.cls] }); });
        fig.axes({});
        fig.text("not fitted", { x: fig.X(4.5), y: fig.Y(0) - 8, "font-size": 10, "text-anchor": "middle", fill: "#666666" });
        fig.text("not fitted", { x: fig.X(35.5), y: fig.Y(0) - 8, "font-size": 10, "text-anchor": "middle", fill: "#666666" });
        fig.legend([{ label: "Unedited", color: COLOUR.wt }, { label: "Frameshift (3n+1 or 3n+2)", color: COLOUR.frameshift },
          { label: "In frame (3n)", color: COLOUR.inframe }], { align: "left", x: 80, y: 44 });
        fig.text("Indel size distribution, " + (res.sampleName || "edited sample"), { x: 56, y: 18, "font-size": 12, "font-weight": 600 });
        return fig.svg;
      }

      /** One chromatogram panel: four channels around the cut with the guide, PAM and cut marked. */
      function tracePanel(trace, cutIdx, lay, label, max) {
        const win = E.viewWindow(trace, cutIdx, 22);
        const fig = P.figure({ width: 860, height: 230, xLabel: "Position relative to the cut (bases)", yLabel: label + " (signal)",
          pad: { top: 28, right: 14, bottom: 52, left: 56 } });
        const rel = (i) => i - cutIdx;
        fig.xAxis(win.from, win.to).yAxis(0, max * 1.12);
        if (lay) {
          fig.band([[rel(lay.guide[0]), 0, max * 1.12], [rel(lay.guide[1]), 0, max * 1.12]], { fill: "#2563d9", opacity: 0.12 });
          fig.band([[rel(lay.pam[0]), 0, max * 1.12], [rel(lay.pam[1]), 0, max * 1.12]], { fill: "#d9531e", opacity: 0.22 });
        }
        fig.axes({});
        Object.keys(win.channels).forEach((k) => fig.line(win.channels[k], { color: CH_COLOUR[k] || "#888888", width: 1.3 }));
        fig.line([[0, 0], [0, max * 1.12]], { color: "#555555", width: 1, dash: "3 3" });
        win.calls.forEach((c) => fig.text(c.base, { x: fig.X(c.rel), y: fig.Y(max * 1.12) + 10, "font-size": 8, "text-anchor": "middle", fill: CH_COLOUR[c.base] || "#666666" }));
        fig.text(label, { x: 56, y: 14, "font-size": 12, "font-weight": 600 });
        return fig.svg;
      }

      /** Control above, edited below, both on the cut, in one SVG so a single export carries both. */
      function chromatogram(res) {
        const wl = E.siteLayout(res.site);
        // The guide and PAM spans are read positions of the control; the edited read matches them before the cut by construction.
        const shiftS = res.cutSample - res.cutWt;
        const lS = wl && { guide: wl.guide.map((v) => v + shiftS), pam: wl.pam.map((v) => v + shiftS) };
        const maxOf = (t, c) => E.viewWindow(t, c, 22).max || 1;
        const max = Math.max(maxOf(wt, res.cutWt), maxOf(sample, res.cutSample));
        const a = tracePanel(wt, res.cutWt, wl, "WT control", max), b = tracePanel(sample, res.cutSample, lS, "Edited sample", max);
        const NS = "http://www.w3.org/2000/svg";
        const outer = document.createElementNS(NS, "svg");
        outer.setAttribute("xmlns", NS); outer.setAttribute("viewBox", "0 0 860 460"); outer.setAttribute("width", "860"); outer.setAttribute("height", "460");
        b.setAttribute("y", "230");
        outer.appendChild(a); outer.appendChild(b);
        const lg = document.createElementNS(NS, "text");
        lg.setAttribute("x", "700"); lg.setAttribute("y", "14"); lg.setAttribute("font-size", "11"); lg.setAttribute("fill", "#444444");
        lg.textContent = "A  C  G  T  (green, blue, black, red)";
        outer.appendChild(lg);
        return outer;
      }

      function discordChart(res) {
        const last = res.discord[res.discord.length - 1].rel;
        const fig = P.figure({ width: 860, height: 300, xLabel: "Position relative to the cut (bases)",
          yLabel: "Discordance (0 to 1)", pad: { top: 34, right: 14, bottom: 56, left: 56 } });
        const top = Math.max(0.2, Math.min(1, Math.ceil(Math.max.apply(null, res.discord.map((d) => d.observed)) * 12) / 10));
        fig.xAxis(-30, last).yAxis(0, top);
        // The first bases after the cut are not fitted: an inserted base has no counterpart in the control.
        fig.band([[0, 0, top], [res.windowStart, 0, top]], { fill: "#bbbbbb", opacity: 0.3 });
        fig.axes({});
        fig.line(res.discord.map((d) => [d.rel, d.observed]), { color: "#1a1a1a", width: 1.8 });
        fig.line(res.discord.filter((d) => d.model !== null).map((d) => [d.rel, d.model]), { color: COLOUR.frameshift, width: 1.8, dash: "5 3" });
        fig.line([[0, 0], [0, top]], { color: "#555555", width: 1, dash: "2 3" });
        fig.text("cut", { x: fig.X(0) + 4, y: fig.Y(top) + 12, "font-size": 11 });
        fig.text("not fitted", { x: fig.X(res.windowStart / 2), y: fig.Y(0) - 6, "font-size": 10, "text-anchor": "middle", fill: "#666666" });
        fig.legend([{ label: "Observed (edited vs control)", color: "#1a1a1a", line: true },
          { label: "Modelled from the fit", color: COLOUR.frameshift, dash: "5 3" }], { align: "left", x: 80, y: 44 });
        fig.text("Discordance trace: the edited read departs from the control at the cut", { x: 56, y: 18, "font-size": 12, "font-weight": 600 });
        return fig.svg;
      }

      function row(k, val) { return h("tr", null, h("th", null, k), h("td", null, val)); }

      function run() {
        results.textContent = "";
        stageV.textContent = ""; stageA.textContent = ""; stageB.textContent = ""; metricsEl.textContent = "";
        svgA = svgB = svgV = null;
        if (!wt || !sample) {
          results.appendChild(h("p", { class: "note" }, "Load both reads and a guide, or press “Load demo traces” for a worked example."
            + (fill ? " The guide from the sgRNA finder is already filled in." : "")));
          return;
        }
        const res = E.analyze(wt, sample, guideIn.value);
        const aEl = XK.benchAlerts(res.alerts);
        if (aEl) results.appendChild(aEl);
        if (!res.ok) return;
        res.sampleName = sample.sample;

        svgV = chromatogram(res); stageV.appendChild(svgV);
        metricsEl.append(h("p", { class: "note" }, "Trace alignment fit R\u00b2 = " + res.r2.toFixed(3) + "; pre-cut baseline agreement " + pct(res.baselineMatch, 0)
          + "; pre-cut background " + pct(res.baselineNoise, 1) + " of peak height. Blue band: 20-nt guide; red band: PAM; dashed line: Cas9 cut, 3 bp from the PAM."));
        svgA = indelChart(res); stageA.appendChild(svgA);
        svgB = discordChart(res); stageB.appendChild(svgB);

        const nOf = (cls) => res.rows.filter((r) => r.cls === cls);
        results.appendChild(h("h3", null, "Estimated editing"));
        results.appendChild(h("table", { class: "tk-table" }, h("tbody", null,
          row("Total editing efficiency", pct(res.totalEditing)),
          row("Knockout / frameshift score", pct(res.frameshift) + " of all sequences (" + pct(res.frameshiftOfEdited, 0) + " of the edited ones)"),
          row("In-frame indels", pct(res.inframe)),
          row("Unedited (WT) residual", pct(res.wtFraction)),
          row("Fit quality (R²)", res.r2.toFixed(3)),
          row("Pre-cut background / peak height", pct(res.baselineNoise, 1)),
          row("Upstream baseline agreement", pct(res.baselineMatch, 0)),
          row("Downstream / upstream signal", pct(res.signalRatio, 0)),
          row("Guide", E.cleanGuide(guideIn.value).slice(0, 20) + " (" + res.site.strand + " strand, cut after base " + res.cutWt + " of the control)"))));

        const top = res.rows.filter((r) => r.fraction >= 0.005).sort((a, b) => b.fraction - a.fraction);
        results.appendChild(h("h3", null, "Main indel types"));
        results.appendChild(h("table", { class: "tk-table" },
          h("thead", null, h("tr", null, h("th", null, "Indel"), h("th", null, "Type"), h("th", null, "Share"))),
          h("tbody", null, top.length ? top.map((r) => h("tr", null,
            h("td", null, r.label), h("td", { style: "color:" + COLOUR[r.cls] }, CLASS_LABEL[r.cls]), h("td", null, pct(r.fraction))))
            : h("tr", null, h("td", { colspan: 3 }, "Nothing above 0.5%.")))));

        // A demo has a known answer, so say how well it was recovered rather than just claiming it.
        if (demoSet && wt === demoSet.wt && sample === demoSet.sample) {
          const keys = Object.keys(demoSet.truth).map(Number).sort((a, b) => a - b);
          const cmp = keys.map((d) => E.indelLabel(d) + ": true " + pct(demoSet.truth[d], 0) + ", recovered "
            + pct(res.rows[d + E.MAX_INDEL].fraction)).join("; ");
          const worst = Math.max.apply(null, keys.map((d) => Math.abs(demoSet.truth[d] - res.rows[d + E.MAX_INDEL].fraction)));
          results.appendChild(h("p", { class: "note" }, "Worked example: " + cmp + " (largest error " + (worst * 100).toFixed(1)
            + " percentage points). The synthetic reads are far cleaner than a real trace, so real data will recover less well."));
        }

        const f = XK.formulaBar("Sanger CRISPR editing (simplified NNLS trace decomposition, -10..+10 bp): guide " + E.cleanGuide(guideIn.value).slice(0, 20)
          + " (" + res.site.strand + "), " + (sample.sample || "sample") + " vs " + (wt.sample || "control") + ": total editing " + pct(res.totalEditing)
          + ", frameshift " + pct(res.frameshift) + ", in-frame " + pct(res.inframe) + ", WT " + pct(res.wtFraction)
          + ", R2 " + res.r2.toFixed(2) + "; main indels " + top.slice(0, 4).map((r) => r.label + " " + pct(r.fraction)).join(", "));
        if (f) results.appendChild(f);
        // Copy Methods: states that this is a simplified estimate, as the page itself does.
        const mRow = XK.methodsCite.row();
        mRow.set(() => XK.methodsCite.build((cite) => ["Genome editing at the target site was estimated from Sanger reads of a wild-type control and the edited sample (" + (sample.sample || "sample") + " versus " + (wt.sample || "control")
          + ") for the guide " + E.cleanGuide(guideIn.value).slice(0, 20) + " (" + res.site.strand + " strand; cut placed 3 bp from the PAM). "
          + "Downstream of the cut, the edited trace was modelled as a non-negative least-squares mixture of the control trace shifted by \u221210 to +10 bases, using peak heights at the base-call positions "
          + "(fit window of " + res.windowLength + " bases starting " + res.windowStart + " bases after the cut; fit R2 = " + res.r2.toFixed(2) + "). "
          + "This is a simplified decomposition after the approach of " + cite("brinkman2014", "conant2022") + ", not a reimplementation of either method, and its values are not interchangeable with theirs. "
          + "Inserted sequence is not modelled, no significance test is applied, and estimates below about 5% cannot be distinguished from noise; key results should be confirmed by amplicon sequencing."]));
        results.appendChild(mRow.el);

        results.appendChild(hx("p", "<b>An estimate, not a validated pipeline.</b> This is a simplified decomposition after the approach of "
          + "Brinkman et al. 2014 and Conant et al. 2022: it fits shifted copies of the control trace to the edited trace "
          + "downstream of the cut by non-negative least squares. It reads peak heights at the base-call positions only, fits indels from "
          + "&minus;10 to +10 bp (the plot axis is wider, and sizes outside the fit are marked not fitted), ignores inserted sequence and has no significance test. "
          + "Below about 5% it cannot tell editing from noise; confirm anything that matters by amplicon sequencing.", { class: "note" }));
      }

      const how = h("details", { class: "card ce-how" }, h("summary", null, "How it\u2019s calculated"), XK.tourContent.methodsEl(XK.tourContent.CRISPR_EDIT_METHODS));
      root.appendChild(how);

      if (fill) run(); else loadDemo();
    },
  });
})(window.XK);
