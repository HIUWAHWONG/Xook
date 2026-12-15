/* Sanger CRISPR editing analyzer: two .ab1 reads plus a guide in, indel spectrum out. A simplified
   TIDE / ICE-style decomposition; all maths lives in js/lib/crispr-edit.js, this file is the screen. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const F = XK.figui, P = XK.plot, A = XK.abif, E = XK.crisprEdit;

  const COLOUR = { wt: "#8a8f98", frameshift: "#d9531e", inframe: "#2563d9" };
  const CLASS_LABEL = { wt: "unedited", frameshift: "frameshift", inframe: "in frame" };
  const hx = (tag, html, attrs) => h(tag, Object.assign({ html }, attrs || {}));
  const pct = (v, d) => (isFinite(v) ? (v * 100).toFixed(d === undefined ? 1 : d) + "%" : "n/a");

  XK.registerTool({
    id: "crispr-edit",
    title: "Sanger CRISPR editing analyzer",
    symbol: "Ce",
    category: "Simulations & workflows",
    needs: ["abif", "plot", "figui", "crisprcalc"],
    remember: false,
    summary: "Estimate CRISPR editing efficiency and frameshift rate from a control and an edited Sanger .ab1 read, locally in your browser.",
    keywords: "crispr sanger editing efficiency indel tide ice synthego knockout frameshift ab1 chromatogram decomposition nnls cas9 sgrna deconvolution",
    render(root) {
      let wt = null, sample = null, demoSet = null, svgA = null, svgB = null;

      // A guide handed over from the sgRNA finder (XK.sendTo), consumed once.
      const piped = XK.consumePipe("crispr-edit", root);
      const fill = piped && XK.pipeData.crisprEditFill(piped.payload);

      const guideIn = F.textInput(fill ? fill.guide : "", "20 nt spacer, e.g. CCGGCAAGCTGCCCGTGCCC", () => run());
      const errorEl = h("p", { class: "fig-error" });
      const names = { wt: h("span", { class: "hint" }, "No file loaded"), sample: h("span", { class: "hint" }, "No file loaded") };

      const stageA = h("div", { class: "fig-stage" }), stageB = h("div", { class: "fig-stage" });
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
          slot("wt", "WT control (.ab1)"), slot("sample", "Edited sample (.ab1)"),
          F.field("sgRNA target (20 nt, no PAM)", guideIn),
          h("p", { class: "tally-actions" }, demoBtn), errorEl,
        ],
        stage: [stageA, F.exportBar(() => svgA, "indel-spectrum"), stageB, F.exportBar(() => svgB, "discordance-trace")],
        below: results,
      });

      function indelChart(res) {
        const fig = P.figure({ width: 860, height: 330, xLabel: "Indel size (bp)", yLabel: "Share of sequences (%)",
          pad: { top: 34, right: 14, bottom: 56, left: 56 } });
        const top = Math.max(10, Math.ceil(Math.max.apply(null, res.rows.map((r) => r.fraction * 100)) * 1.15 / 10) * 10);
        fig.xBand(res.rows.map((r) => (r.indel === 0 ? "WT" : (r.indel > 0 ? "+" : "−") + Math.abs(r.indel)))).yAxis(0, top);
        res.rows.forEach((r, i) => fig.bar(i, r.fraction * 100, { fill: COLOUR[r.cls] }));
        fig.axes({});
        fig.legend([{ label: "Unedited", color: COLOUR.wt }, { label: "Frameshift (not a multiple of 3)", color: COLOUR.frameshift },
          { label: "In frame (multiple of 3)", color: COLOUR.inframe }], { align: "left", x: 80, y: 44 });
        fig.text("Indel spectrum, " + (res.sampleName || "edited sample"), { x: 56, y: 18, "font-size": 12, "font-weight": 600 });
        return fig.svg;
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
        stageA.textContent = ""; stageB.textContent = "";
        svgA = svgB = null;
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

        const f = XK.formulaBar("Sanger CRISPR editing (simplified TIDE/ICE-style NNLS, -10..+10 bp): guide " + E.cleanGuide(guideIn.value).slice(0, 20)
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
          + "This is a simplified decomposition in the style of TIDE " + cite("tide") + " and ICE " + cite("ice") + ", not those programs, and its values are not interchangeable with theirs. "
          + "Inserted sequence is not modelled, no significance test is applied, and estimates below about 5% cannot be distinguished from noise; key results should be confirmed by amplicon sequencing."]));
        results.appendChild(mRow.el);

        results.appendChild(hx("p", "<b>An estimate, not TIDE or ICE.</b> This is a simplified decomposition in the style of "
          + "TIDE (Brinkman et al. 2014) and ICE (Conant et al. 2022): it fits shifted copies of the control trace to the edited trace "
          + "downstream of the cut by non-negative least squares. It reads peak heights at the base-call positions only, fits indels from "
          + "&minus;10 to +10 bp, ignores inserted sequence and has no significance test, so its numbers are not interchangeable with those tools'. "
          + "Below about 5% it cannot tell editing from noise; confirm anything that matters by amplicon sequencing.", { class: "note" }));
      }

      if (fill) run(); else loadDemo();
    },
  });
})(window.XK);
