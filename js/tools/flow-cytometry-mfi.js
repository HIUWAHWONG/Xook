/* Flow cytometry: staining index, fold change, and absolute counts from counting beads. */
(function (XK) {
  "use strict";
  const { h, numberField, layout, compute } = XK.ui;
  const U = XK.units;

  const def = {
    id: "flow-cytometry-mfi",
    host: "fcs-viewer|stain", title: "MFI & Stain Index", symbol: "Fl", category: "Flow & Single-Cell",
    summary: "Staining index, MFI fold change, and cells/µL from counting beads.",
    keywords: "flow cytometry mfi staining index stain index facs counting beads absolute count cells per microlitre fold change unstained fmo",
    render(root) {
      const upd = () => run();

      const mfiPos = numberField({ label: "MFI, stained", value: "4200", onChange: upd });
      const mfiNeg = numberField({ label: "MFI, negative control", value: "310", hint: "Unstained, isotype or FMO — whichever you are comparing against", onChange: upd });
      const sdNeg = numberField({ label: "SD of the negative control", value: "95", hint: "Robust SD if your software reports one", onChange: upd });

      const cells = numberField({ label: "Cell events", value: "48000", onChange: upd });
      const beads = numberField({ label: "Bead events", value: "3100", placeholder: "leave empty to skip the count", onChange: upd });
      const beadConc = numberField({ label: "Bead stock", value: "1050", units: { "beads/µL": 1 }, hint: "From the lot sheet — it changes between lots", onChange: upd });

      const openInSuite = { el: null };
      if (!root.closest || !root.closest(".fcs-suite-tool")) {
        const b = h("button", { type: "button", class: "btn btn-arrow" }, "Open in Full Workbench");
        b.addEventListener("click", () => XK.sendTo("fcs-viewer", { kind: "fcs-suite", mode: "mfi",
          mfi: { pos: mfiPos.value(), neg: mfiNeg.value(), sd: sdNeg.value() } }));
        openInSuite.el = h("p", { class: "result-actions" }, b);
      }
      const result = layout(root, {
        inputs: [mfiPos.el, mfiNeg.el, sdNeg.el,
          h("p", { class: "lead" }, "Counting beads are optional: fill in the events to get an absolute concentration."),
          cells.el, beads.el, beadConc.el, openInSuite.el],
        method: "<p><b>Staining index = (MFI<sub>pos</sub> − MFI<sub>neg</sub>) ÷ (2 × SD<sub>neg</sub>)</b></p>" +
          "<p>The index asks how far the positive population sits from the negative one in units of the " +
          "negative population's own spread, which is why it compares across instruments and settings in a way " +
          "a bare fold change does not. Use the same negative control throughout: unstained, isotype and FMO " +
          "give different numbers, and only the last accounts for spillover.</p>" +
          "<p><b>Cells/µL = (cell events ÷ bead events) × bead stock concentration.</b> This assumes the beads " +
          "went in by volume and nothing was lost, so it counts what was in the tube, not what was in the well.</p>",
      });

      function run() {
        compute(result, () => {
          const pos = mfiPos.value(), neg = mfiNeg.value(), sd = sdNeg.value();
          if ([pos, neg].some((x) => !isFinite(x))) return { empty: "Fill in the two MFI values." };
          if (!isFinite(sd) || sd <= 0) return { error: "The SD of the negative control has to be greater than zero." };

          const si = (pos - neg) / (2 * sd);
          const rows = [["MFI difference", U.fmt(pos - neg, 4)]];
          if (neg > 0) rows.push(["Fold change", U.fmt(pos / neg, 3) + "×"]);
          else rows.push(["Fold change", "— (the control MFI is zero)"]);
          rows.push(["SD of control", U.fmt(sd, 4)]);

          const c = cells.value(), b = beads.value(), bc = beadConc.value();
          if (isFinite(c) && isFinite(b) && isFinite(bc) && b > 0 && bc > 0) {
            const perUL = (c / b) * bc;
            rows.push(["Cell : bead ratio", U.fmt(c / b, 4)],
              ["Concentration", U.fmt(perUL, 4) + " cells/µL"],
              ["", U.fmt(perUL * 1000, 4) + " cells/mL"]);
          }

          // The thresholds people actually use when deciding whether a marker is worth reporting.
          const note = pos < neg
            ? "The stained MFI is below the control, so the index is negative: check the two are the right way round."
            : si < 1 ? "A staining index below 1 means the two populations overlap: this is not a resolvable marker as set up."
              : si < 3 ? "An index between 1 and 3 is a weak but real separation — usable for a bright population, marginal for a rare one."
                : "An index above 3 separates cleanly.";
          const alerts = [];
          if (isFinite(b) && b > 0 && b < 1000) alerts.push("Only " + U.fmt(b, 4) + " bead events. The count's own "
            + "Poisson error is 1/sqrt(n) = " + U.fmt(100 / Math.sqrt(b), 3) + "%, which goes straight into the "
            + "concentration: collect at least 1,000 beads for a figure worth quoting.");
          if (isFinite(c) && isFinite(b) && b > 0 && c / b > 1000) alerts.push({ level: "warn",
            text: "A cell-to-bead ratio of " + U.fmt(c / b, 4) + " means almost no beads were collected, so the "
              + "concentration rests on a handful of events. Add beads, or collect longer." });
          return { primary: { label: "Staining index", value: U.fmt(si, 3) }, rows,
            methods: () => XK.methodsCite.build(() => [
              "Marker separation was expressed as a staining index, SI = (MFI positive \u2212 MFI negative) / (2 \u00d7 SD of the negative population) = (" + U.fmt(pos, 4) + " \u2212 " + U.fmt(neg, 4) + ") / (2 \u00d7 " + U.fmt(sd, 4) + ") = " + U.fmt(si, 3)
                + (neg > 0 ? ", with a fold change in median fluorescence intensity of " + U.fmt(pos / neg, 3) + ". " : ". ")
                + "Values were taken from [instrument, gating strategy and statistic (median or geometric mean)] and were entered by hand; this tool did not read the acquisition files.",
            ]),
            formula: "SI = (" + U.fmt(pos, 4) + " - " + U.fmt(neg, 4) + ") / (2 x " + U.fmt(sd, 4) + ") = "
              + U.fmt(si, 3)
              + (isFinite(c) && isFinite(b) && isFinite(bc) && b > 0 && bc > 0
                ? "; cells/uL = (" + U.fmt(c, 4) + " / " + U.fmt(b, 4) + ") x " + U.fmt(bc, 4) + " = "
                  + U.fmt((c / b) * bc, 4) : ""),
            alerts, note };
        });
      }
      run();
      // Hand-over points: the FCS workbench fills the three MFI fields, and the stand-alone page can open the workbench.
      (XK.toolApi = XK.toolApi || {})[def.id] = { set(v) {
        const r = (x) => (isFinite(x) ? String(+x.toPrecision(6)) : "");
        if (v.pos != null) mfiPos.set(r(v.pos));
        if (v.neg != null) mfiNeg.set(r(v.neg));
        if (v.sd != null) sdNeg.set(r(v.sd));
        run();
      } };
    },
  };
  XK.registerTool(def);
  (XK.toolDefs = XK.toolDefs || {})[def.id] = def;
})(window.XK);
