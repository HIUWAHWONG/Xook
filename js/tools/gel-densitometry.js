/* Western blot / gel densitometry: background-subtracted band intensities, loading-control normalisation,
   fold change against the control group, Source Data and hand-overs to the Stat Test and the bar plot.
   The arithmetic lives in js/lib/gel-norm.js (XK.gelNorm). */
(function (XK) {
  "use strict";
  const { h, selectField, layout, compute } = XK.ui;
  const U = XK.units;

  XK.registerTool({
    id: "gel-densitometry", title: "Gel densitometry", symbol: "De", category: "DNA, RNA & protein",
    summary: "Normalise band intensities to a loading control and to the control group, with SD, SEM and a figure.",
    keywords: "western blot densitometry band quantification normalise normalize loading control gapdh actin tubulin fold change integrated density phospho total ratio",
    needs: ["plot", "figui", "grid", "datatable", "gelnorm"],
    render(root) {
      const F = XK.figui, P = XK.plot, G = XK.gelNorm;
      const upd = () => run();

      const data = XK.dataTable.create({ name: "gel-densitometry", label: "Bands (one row per band)", minRows: 12, ensureHeader: true, positional: true, onChange: upd,
        columns: [
          { key: "Sample", label: "Sample", type: "text", required: true, placeholder: "Lane 1", aliases: ["lane", "name", "replicate"], example: ["Lane 1", "Lane 1"] },
          { key: "Group", label: "Group", type: "text", required: true, placeholder: "Control", aliases: ["condition", "treatment"], example: ["Control", "Control"] },
          { key: "Protein", label: "Protein", type: "text", required: true, placeholder: "p-AKT", aliases: ["target", "band", "antibody"], example: ["p-AKT", "GAPDH"] },
          { key: "Intensity", label: "Intensity", type: "number", required: true, placeholder: "12500", aliases: ["integrateddensity", "intden", "volume", "signal", "rawintensity"], example: ["9400", "41200"] },
          { key: "Background", label: "Background", type: "number", placeholder: "blank = 0", aliases: ["bg", "back"], example: ["620", "850"] }],
        text: G.SAMPLE_TEXT });

      const loadSel = selectField({ label: "Loading control", options: [{ value: "", label: "(paste data first)" }], value: "", onChange: upd });
      const ctrlSel = selectField({ label: "Control group", options: [{ value: "", label: "the first group" }], value: "", onChange: upd });
      const figSel = selectField({ label: "Figure shows", options: [{ value: "", label: "" }], value: "", onChange: () => run() });
      const targetBox = h("div", { class: "field" });
      const excluded = new Set();
      let proteinKey = "";

      const sampleBtn = h("button", { type: "button", class: "btn" }, "Load sample blot (simulated)");
      sampleBtn.addEventListener("click", () => { data.value = G.SAMPLE_TEXT; excluded.clear(); loadSel.select.value = ""; ctrlSel.select.value = ""; run(); });
      const sampleNote = h("p", { class: "fig-hint" }, "The sample is simulated: three lanes each of Control, Drug A and Drug B, with p-AKT, Total AKT and GAPDH bands. It is for trying the workflow, not a measurement.");

      const stage = h("div", { class: "fig-stage" });
      let svg = null, last = null;
      const statBtn = h("button", { type: "button", class: "btn btn-arrow", title: "Open the Stat Test analyzer with the replicate fold changes of every target" }, "Send Normalized Fold Changes to Stat Test");
      const barBtn = h("button", { type: "button", class: "btn btn-arrow", title: "Open the bar plot with the fold changes of the target in the figure" }, "Send to Barplot");
      const src = { id: "gel-densitometry", title: "Gel densitometry" };
      statBtn.addEventListener("click", () => {
        const payload = last && G.toPayload(last);
        if (!payload) { XK.toast("A test needs at least two groups and a group with two or more replicates."); return; }
        XK.sendTo("stat-test", payload, src);
      });
      barBtn.addEventListener("click", () => {
        const payload = last && G.toPayload(last, figSel.value() || (last.targets[0] && last.targets[0].protein));
        if (!payload) { XK.toast("The bar plot needs at least two groups and a group with two or more replicates."); return; }
        XK.sendTo("barplot", payload, src);
      });
      const sendRow = h("div", { class: "result-actions" }, statBtn, barBtn);
      const saveRow = h("div", { class: "tube-save-row" });
      const result = layout(root, { inputs: [] });   // the written method goes below the figure

      F.frame(root, {
        controls: [h("div", { class: "field" }, h("label", null, "Bands"), data.el), sampleBtn, sampleNote, loadSel.el, targetBox, ctrlSel.el, figSel.el],
        stage: [stage, F.exportBar(() => svg, "densitometry", [], { source: () => sourceData() }), sendRow, saveRow],
        below: result.closest(".card") || result,
      });

      /** Keep a select's options in step with a list without disturbing the choice already made. */
      function syncSelect(sel, values, firstLabel) {
        const have = [...sel.select.options].map((o) => o.value);
        const want = (firstLabel ? [""] : []).concat(values);
        if (String(want) === String(have)) return;
        const keep = sel.select.value;
        sel.select.textContent = "";
        if (firstLabel) sel.select.appendChild(h("option", { value: "" }, firstLabel));
        for (const v of values) sel.select.appendChild(h("option", { value: v }, v));
        sel.select.value = values.includes(keep) ? keep : "";
      }

      function syncTargets(proteins, loading) {
        const key = proteins.join("\u0001") + "\u0002" + loading;
        if (key === proteinKey) return;
        proteinKey = key;
        targetBox.textContent = "";
        targetBox.appendChild(h("label", null, "Target proteins"));
        for (const p of proteins) {
          if (p === loading) continue;
          const box = h("input", { type: "checkbox", checked: !excluded.has(p) });
          box.addEventListener("change", () => { if (box.checked) excluded.delete(p); else excluded.add(p); run(); });
          targetBox.appendChild(h("label", { class: "fig-check" }, box, " " + p));
        }
      }

      function sourceData() {
        if (!last) return null;
        const f = (v) => U.fmt(v, 3);
        return { columns: G.SOURCE_COLUMNS, rows: G.sourceRows(last),
          what: "Bars show the mean fold change of " + figTarget(last).protein + " / " + last.loading + " relative to " + last.control + ", with each lane as a point.",
          groups: figTarget(last).groups.map((g) => ({ name: g.name, values: g.values, mean: g.mean, sd: g.sd, sem: g.sem, n: g.n })), errorBar: "SD",
          comments: ["Loading control: " + last.loading, "Control group: " + last.control + " (mean ratio " + f(figTarget(last).controlMean) + " = 1.00)",
            "Net intensity = intensity - background; ratio = target net / loading control net in the same lane; fold change = ratio / control-group mean ratio"] };
      }
      function figTarget(res) { return res.targets.find((t) => t.protein === figSel.value()) || res.targets[0]; }

      function draw(res) {
        stage.textContent = "";
        const t = figTarget(res), groups = t.groups;
        const fig = P.figure({ width: 620, height: 400, xLabel: "", yLabel: t.protein + " / " + res.loading + " (fold vs " + res.control + ")", title: "", palette: "bright" });
        const top = Math.max(...groups.map((g) => Math.max(g.mean + (g.sd || 0), ...g.values))) * 1.15;
        fig.xBand(groups.map((g) => g.name), 0.35).yAxis(0, top || 1);
        groups.forEach((g, i) => {
          // A band scale addresses its bands by index, not by name.
          fig.bar(i, g.mean, { fill: fig.colors[i % fig.colors.length], opacity: 0.55 });
          if (g.sd !== null) fig.errorBar(i, g.mean - g.sd, g.mean + g.sd, {});
          g.values.forEach((v, j) => {
            const spread = g.values.length === 1 ? 0 : (j / (g.values.length - 1) - 0.5);
            fig.point(i, v, { offset: spread * fig.bandWidth() * 0.45, size: 3.2, fill: "#1a1a1a", opacity: 0.8 });
          });
        });
        fig.axes({});
        groups.forEach((g, i) => fig.hline(i, 1, { color: "#1a1a1a", width: 1, frac: 1 }));
        svg = fig.svg;
        stage.appendChild(svg);
      }

      function run() {
        saveRow.textContent = "";
        compute(result, () => {
          const parsed = G.parse(data.value);
          const rows = parsed.rows;
          if (rows.length < 2) { last = null; return { empty: "Paste at least two bands: sample, group, protein, intensity, background." }; }
          // Option lists come from what has been pasted; a first pass finds the names.
          const names = [], groupNames = [];
          for (const r of rows) { if (!names.includes(r.protein)) names.push(r.protein); if (!groupNames.includes(r.group)) groupNames.push(r.group); }
          syncSelect(loadSel, names, "the one that looks like a loading control");
          syncSelect(ctrlSel, groupNames, "the first group");
          const loading = loadSel.value() || G.guessLoading(names);
          syncTargets(names, loading);
          const res = G.normalize(rows, { loading, control: ctrlSel.value() || groupNames[0], targets: names.filter((p) => p !== loading && !excluded.has(p)) });
          if (res.error) { last = null; return { error: res.error }; }
          last = res;
          syncSelect(figSel, res.targets.map((t) => t.protein));
          if (!figSel.value()) figSel.select.value = res.targets[0].protein;
          draw(res);
          // Compact "+ Save Tube" buttons: the mean normalized fold change of every group for the target on the figure.
          const ft = figTarget(res);
          saveRow.textContent = "";
          saveRow.appendChild(h("span", null, ft.protein + " fold change vs " + res.control + ":"));
          ft.groups.forEach((g) => { if (g.mean === null || !isFinite(g.mean)) return;
            saveRow.appendChild(h("span", null, g.name + " ", h("b", null, U.fmt(g.mean, 3) + "\u00d7"),
              XK.tubes.saveButton({ name: ft.protein + " fold " + g.name, value: g.mean, unit: "fold", toolId: "gel-densitometry" }))); });

          const f = (v, d) => (v === null || !isFinite(v) ? "\u2014" : U.fmt(v, d || 3));
          const body = [];
          for (const t of res.targets) for (const g of t.groups) {
            body.push([t.protein, g.name, String(g.n), f(g.ratios.reduce((a, b) => a + b, 0) / g.n, 4), f(g.mean), f(g.sd), f(g.sem)]);
          }
          const alerts = [].concat(res.warnings.map((w) => w));
          const EIGHT_BIT = 255, SIXTEEN_BIT = 65535;
          const peak = Math.max(...rows.map((r) => r.intensity));
          const near = (limit) => rows.filter((r) => r.intensity >= limit * 0.98);
          const sat = peak <= EIGHT_BIT ? near(EIGHT_BIT) : peak <= SIXTEEN_BIT ? near(SIXTEEN_BIT) : [];
          if (sat.length) alerts.push({ level: "err", text: sat.length + " of " + rows.length + " bands sit within 2% of the "
            + (peak <= EIGHT_BIT ? "8-bit (255)" : "16-bit (65535)") + " ceiling, so those bands are saturated. A saturated band reads lower than it is, "
            + "which moves the ratio the wrong way: re-image with a shorter exposure rather than correcting these numbers." });
          const loads = res.lanes.map((L) => L.loading).filter((v) => v !== null && v > 0);
          if (loads.length > 2) {
            const s = G.stats(loads);
            if (s.sd / s.mean > 0.25) alerts.push("The loading control varies by " + U.fmt((s.sd / s.mean) * 100, 2) + "% (CV) across lanes. Normalisation corrects "
              + "modest differences, but a spread this wide often means the control is outside its linear range or the lanes were loaded very unevenly.");
          }
          const single = res.targets.some((t) => t.groups.some((g) => g.n < 2));
          const t0 = res.targets[0], g1 = t0.groups.find((g) => g.name !== res.control) || t0.groups[0];
          return {
            alerts,
            formula: "Net = intensity - background; ratio = target net / " + res.loading + " net (same lane); fold change = ratio / mean ratio of " + res.control + ". "
              + res.targets.map((t) => t.protein + ": " + t.groups.map((g) => g.name + " " + U.fmt(g.mean, 3) + (g.sd === null ? "" : " +/- " + U.fmt(g.sd, 3) + " SD") + " (n = " + g.n + ")").join("; ")).join(" | "),
            primary: { label: t0.protein + ": " + g1.name + " vs " + res.control, value: U.fmt(g1.mean, 3) + "\u00d7" },
            table: { head: ["Target", "Group", "n", "Ratio (mean)", "Fold change (mean)", "SD", "SEM"], rows: body },
            note: (single ? "A group with one lane has no SD or SEM. " : "")
              + "Normalised so the " + res.control + " mean = 1.00. These are ratios of band intensities, not amounts of protein, and they only mean anything if both signals were inside the "
              + "linear range of the detection. Different blots should be normalised separately. Choose a total-protein stain or a total-protein band such as Total AKT as the loading control "
              + "to get a phospho-to-total ratio.",
            methods: () => XK.methodsCite.build(() => [
              "Band intensities were background-subtracted (integrated density minus background). For each lane, the net intensity of each target (" + res.targets.map((t) => t.protein).join(", ")
              + ") was divided by the net intensity of the loading control (" + res.loading + ") in the same lane, and each ratio was divided by the mean ratio of the " + res.control
              + " group, which is therefore 1.00. Groups are summarised as mean and SD of the per-lane fold changes (n = " + res.targets[0].groups.map((g) => g.name + " " + g.n).join(", ")
              + " lanes). The intensities were measured outside Xook; the values are relative band intensities, not absolute protein amounts."]),
          };
        });
      }

      run();
    },
  });
})(window.XK);
