/* Western blot / gel densitometry: loading-control normalisation, group means and a figure. */
(function (XK) {
  "use strict";
  const { h, selectField, layout, compute } = XK.ui;
  const U = XK.units;

  XK.registerTool({
    id: "gel-densitometry", title: "Gel densitometry", symbol: "De", category: "DNA, RNA & protein",
    summary: "Normalise band intensities to a loading control and to the control group, with SD and a figure.",
    keywords: "western blot densitometry imagej fiji image lab normalise normalize loading control gapdh actin fold change band intensity",
    needs: ["plot", "figui", "grid", "datatable"],
    render(root) {
      const F = XK.figui, P = XK.plot;
      const upd = () => run();

      const data = XK.dataTable.create({ name: "gel-densitometry", label: "Measurements", minRows: 8, ensureHeader: true, positional: true, onChange: upd,
        columns: [
          { key: "Group", label: "Group", type: "text", required: true, placeholder: "Control", aliases: ["sample", "name", "lane", "condition"], example: ["Control", "Treated"] },
          { key: "Target", label: "Target", type: "number", required: true, placeholder: "12500", aliases: ["targetintensity", "protein", "band", "intensity"], example: ["12500", "26400"] },
          { key: "Loading", label: "Loading", type: "number", required: true, placeholder: "41000", aliases: ["loadingcontrol", "control", "gapdh", "actin", "reference"], example: ["41000", "41800"] },
          { key: "Background", label: "Background", type: "number", placeholder: "optional", aliases: ["bg", "back"], example: ["", ""] }],
        text: ["Control\t12500\t41000", "Control\t13100\t42500", "Control\t11900\t40200",
          "Treated\t26400\t41800", "Treated\t24900\t40100", "Treated\t27800\t43000"].join("\n") });

      const bg = selectField({ label: "Fourth column", value: "none", onChange: upd, options: [
        { value: "none", label: "There isn't one" },
        { value: "bg", label: "Background, to subtract from both" }] });

      const refGroup = selectField({ label: "Control group", options: [{ value: "", label: "the first group" }], value: "", onChange: upd });

      const stage = h("div", { class: "fig-stage" });
      let svg = null;
      let lastGroups = [], lastRef = "";
      const sendBtn = h("button", { type: "button", class: "btn btn-arrow", title: "Open the Stat Test analyzer with the replicate ratios of each group" }, "Send to Stat Test");
      sendBtn.addEventListener("click", () => {
        const payload = XK.pipeData.fromGroupDatasets([{ label: "Target / loading ratio", yLabel: "Target / loading, relative to " + lastRef, unit: "ratio",
          groups: lastGroups.map((g) => ({ name: g.name, values: g.values })) }], { note: "Each row is one replicate; values are the target-to-loading ratio divided by the mean of " + lastRef + "." });
        if (!payload) { XK.toast("A test needs at least two groups and a group with two or more replicates."); return; }
        XK.sendTo("stat-test", payload);
      });
      const sendRow = h("div", { class: "result-actions" }, sendBtn);
      const result = layout(root, { inputs: [] });   // the written method goes below the figure

      F.frame(root, {
        controls: [h("div", { class: "field" }, h("label", null, "Measurements"), data.el), bg.el, refGroup.el],
        stage: [stage, F.exportBar(() => svg, "densitometry"), sendRow],
        below: result.closest(".card") || result,
      });

      /**
       * Paste straight from ImageJ, Fiji or Image Lab.
       *
       * Columns: group or sample name, target intensity, loading-control intensity, and optionally
       * a background. Tab, comma or runs of spaces all separate; a header line is dropped by
       * looking at whether the numeric columns are numbers, rather than by matching words, so it
       * works whatever the software called them.
       */
      function readRows(text) {
        const grid = F.parseGrid(text);
        const rows = [];
        for (const cells of grid) {
          if (cells.length < 3) continue;
          const target = Number(cells[1]), loading = Number(cells[2]);
          if (!isFinite(target) || !isFinite(loading)) continue;     // a header, or a stray line
          const back = bg.value() === "bg" ? Number(cells[3]) : 0;
          rows.push({ group: cells[0], target, loading, back: isFinite(back) ? back : 0 });
        }
        return rows;
      }

      /** Mean and sample SD; SD is null for a single replicate, where it does not exist. */
      function stats(xs) {
        const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
        if (xs.length < 2) return { mean, sd: null, n: 1 };
        const v = xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (xs.length - 1);
        return { mean, sd: Math.sqrt(v), n: xs.length };
      }

      function draw(groups, ref) {
        stage.textContent = "";
        const names = groups.map((g) => g.name);
        const fig = P.figure({ width: 620, height: 400, xLabel: "", yLabel: "Target / loading, relative to " + ref,
          title: "", palette: "bright" });
        const top = Math.max(...groups.map((g) => Math.max(g.stat.mean + (g.stat.sd || 0), ...g.values))) * 1.15;
        fig.xBand(names, 0.35).yAxis(0, top || 1);
        groups.forEach((g, i) => {
          // A band scale addresses its bands by index, not by name.
          fig.bar(i, g.stat.mean, { fill: fig.colors[i % fig.colors.length], opacity: 0.55 });
          if (g.stat.sd !== null) fig.errorBar(i, g.stat.mean - g.stat.sd, g.stat.mean + g.stat.sd, {});
          // Every replicate, spread across the band: three points behind a bar say more about the
          // blot than the bar does, and a reader can see when one outlier is doing the work.
          g.values.forEach((v, j) => {
            const spread = g.values.length === 1 ? 0 : (j / (g.values.length - 1) - 0.5);
            fig.point(i, v, { offset: spread * fig.bandWidth() * 0.45, size: 3.2, fill: "#1a1a1a", opacity: 0.8 });
          });
        });
        fig.axes({});
        // The control group is 1.00 by definition, so mark it across every band.
        groups.forEach((g, i) => fig.hline(i, 1, { color: "#1a1a1a", width: 1, frac: 1 }));
        svg = fig.svg;
        stage.appendChild(svg);
      }

      function run() {
        compute(result, () => {
          const rows = readRows(data.value);
          if (rows.length < 2) return { empty: "Paste at least two rows: group, target, loading control." };
          if (rows.some((r) => r.loading - r.back === 0)) return { error: "A loading control came to zero after background subtraction, so the ratio is undefined." };

          const ratios = rows.map((r) => ({ group: r.group, ratio: (r.target - r.back) / (r.loading - r.back) }));
          if (ratios.some((r) => !isFinite(r.ratio))) return { error: "One ratio is not a finite number; check the columns are target then loading control." };

          const order = [];
          for (const r of ratios) if (!order.includes(r.group)) order.push(r.group);

          // Keep the control-group menu in step with what has been pasted, without disturbing a
          // choice the user has already made.
          const want = ["", ...order];
          const have = [...refGroup.select.options].map((o) => o.value);
          if (String(want) !== String(have)) {
            const keep = refGroup.value();
            refGroup.select.textContent = "";
            refGroup.select.appendChild(h("option", { value: "" }, "the first group"));
            for (const g of order) refGroup.select.appendChild(h("option", { value: g }, g));
            refGroup.select.value = order.includes(keep) ? keep : "";
          }
          const ref = refGroup.value() || order[0];

          const refStat = stats(ratios.filter((r) => r.group === ref).map((r) => r.ratio));
          if (!(refStat.mean > 0)) return { error: "The control group's mean ratio is zero, so nothing can be expressed relative to it." };

          const groups = order.map((name) => {
            const values = ratios.filter((r) => r.group === name).map((r) => r.ratio / refStat.mean);
            return { name, values, stat: stats(values) };
          });
          lastGroups = groups; lastRef = ref;
          draw(groups, ref);

          const head = ["Group", "n", "Mean", "SD", "CV %"];
          const body = groups.map((g) => [g.name, String(g.stat.n), U.fmt(g.stat.mean, 3),
            g.stat.sd === null ? "—" : U.fmt(g.stat.sd, 3),
            g.stat.sd === null ? "—" : U.fmt((g.stat.sd / g.stat.mean) * 100, 3)]);
          const single = groups.filter((g) => g.stat.n < 2).length;

          // Saturation is the failure this tool cannot see: a band at the top of the detector's
          // range reads lower than it is, so the ratio moves the wrong way and nothing looks odd.
          const alerts = [];
          const EIGHT_BIT = 255, SIXTEEN_BIT = 65535;
          const peak = Math.max(...rows.map((r) => Math.max(r.target, r.loading)));
          const near = (limit) => rows.filter((r) => r.target >= limit * 0.98 || r.loading >= limit * 0.98);
          const sat = peak <= EIGHT_BIT ? near(EIGHT_BIT) : peak <= SIXTEEN_BIT ? near(SIXTEEN_BIT) : [];
          if (sat.length) alerts.push({ level: "err",
            text: sat.length + " of " + rows.length + " rows sit within 2% of the "
              + (peak <= EIGHT_BIT ? "8-bit (255)" : "16-bit (65535)") + " ceiling, so those bands are saturated. "
              + "A saturated band reads lower than it is, which moves the ratio the wrong way: re-image with a "
              + "shorter exposure rather than correcting these numbers." });
          if (rows.some((r) => r.target - r.back <= 0)) alerts.push({ level: "err",
            text: "A target band came to zero or less after background subtraction, so its ratio is not a measurement. "
              + "Check that the background column is a background and not another band." });
          const lowLoad = rows.filter((r) => (r.loading - r.back) < (r.target - r.back) * 0.05);
          if (lowLoad.length) alerts.push("A loading control under 5% of its target leaves the ratio dominated by "
            + "the control's own noise. Expose the control longer, or use one in a similar intensity range.");

          return {
            alerts,
            formula: "Ratio = (target - background) / (loading - background), normalised to "
              + ref + " mean " + U.fmt(refStat.mean, 6) + "; "
              + groups.map((g) => g.name + " " + U.fmt(g.stat.mean, 3)
                + (g.stat.sd === null ? "" : " +/- " + U.fmt(g.stat.sd, 3)) + " (n = " + g.stat.n + ")").join("; "),
            primary: { label: groups.length > 1 ? groups[1].name + " vs " + ref : ref,
              value: U.fmt(groups.length > 1 ? groups[1].stat.mean : 1, 3) + "×" },
            table: { head, rows: body },
            note: (single ? single + " group(s) have a single replicate, so no SD is shown for them. " : "")
              + "Normalised so " + ref + " = 1.00. These are ratios of band intensities, not amounts of protein: "
              + "they only mean anything if both signals were inside the linear range of the detection.",
          };
        });
      }

      run();
    },
  });
})(window.XK);
