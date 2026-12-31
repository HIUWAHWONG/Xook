/* An 8x12 plate reader export, blanked, grouped and averaged. */
(function (XK) {
  "use strict";
  const { h, numberField, textArea, selectField, layout, compute } = XK.ui;
  const U = XK.units;

  const ROWS = "ABCDEFGH".split(""), COLS = 12;
  const RAW = [
    "0.041\t0.043\t0.158\t0.161\t0.470\t0.455\t0.812\t0.835\t1.390\t1.410\t0.642\t0.651",
    "0.040\t0.042\t0.155\t0.160\t0.466\t0.461\t0.820\t0.828\t1.402\t1.398\t1.104\t1.097",
    "0.042\t0.041\t0.162\t0.157\t0.472\t0.468\t0.808\t0.841\t1.388\t1.415\t0.388\t0.502",
    "0.041\t0.040\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000",
    "0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000",
    "0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000",
    "0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000",
    "0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000\t0.000",
  ].join("\n");
  const MAP = [
    "B\tB\t25\t25\t125\t125\t250\t250\t500\t500\tLysate A\tLysate A",
    "B\tB\t25\t25\t125\t125\t250\t250\t500\t500\tLysate B\tLysate B",
    "B\tB\t25\t25\t125\t125\t250\t250\t500\t500\tLysate C\tLysate C",
    "B\tB", "", "", "", "",
  ].join("\n");


  // CCK-8 viability demo: rows A-C are replicates; columns are blank, vehicle control, then seven doses (µM).
  const DEMO_RAW = [
    "0.082\t1.271\t1.268\t1.241\t1.145\t0.911\t0.521\t0.254\t0.158\t0\t0\t0",
    "0.079\t1.298\t1.281\t1.226\t1.129\t0.893\t0.508\t0.247\t0.151\t0\t0\t0",
    "0.085\t1.285\t1.259\t1.239\t1.141\t0.897\t0.512\t0.249\t0.153\t0\t0\t0",
    "", "", "", "", "",
  ].join("\n");
  const DEMO_MAP = [1, 2, 3].map(() => "B\tControl\t0.01\t0.03\t0.1\t0.3\t1\t3\t10").concat(["", "", "", "", ""]).join("\n");
  const NONE = "";

  XK.registerTool({
    id: "plate-reader-parser", title: "Plate reader parser", symbol: "Pr", category: "Proteins, Assays & Plots",
    summary: "Paste an 8×12 grid, mark blanks and groups, and get blanked means with replicate CVs.",
    keywords: "plate reader 96 well biotek tecan spectramax absorbance fluorescence blank subtract replicate cv matrix parse elisa cck-8 cck8 mtt celltiter-glo cell viability elisa od450 normalize control ic50",
    needs: ["figui", "plateheatmap"],
    render(root) {
      const upd = () => run();
      // Wells clicked out in the plate view: kept in memory only and cleared when an example is loaded.
      const excluded = new Set();
      const heat = XK.plateHeatmap.create({ onToggle(well, on) { if (on) excluded.add(well); else excluded.delete(well); run(); } });

      const raw = textArea({ label: "Readings — 8 rows of 12", rows: 9, value: RAW, onChange: upd });
      const map = textArea({ label: "Well map — the same shape", rows: 9, value: MAP, onChange: upd });
      const cvLimit = numberField({ label: "Flag replicates above", value: "10", units: { "% CV": 1 }, onChange: upd });

      const example = selectField({ label: "Example", value: "std", onChange: () => loadExample(example.value()),
        options: [{ value: "std", label: "Standards and lysates" }, { value: "cck8", label: "CCK-8 viability demo" }] });
      const control = selectField({ label: "Control group (100% baseline)", value: NONE, onChange: upd,
        options: [{ value: NONE, label: "None (raw blanked)" }] });

      const result = layout(root, {
        inputs: [example.el, raw.el,
          h("p", { class: "lead" }, "In the map, write B for a blank, a number for a standard of that concentration, " +
            "and any other label for a sample. Wells left empty are ignored, so a partly used plate needs no padding."),
          map.el, heat.el, cvLimit.el, control.el],
        method: "<p>The mean of the blank wells is subtracted from every other well. Wells sharing a label are " +
          "replicates: their mean, SD and CV are reported together.</p>" +
          "<p><b>CV = SD ÷ mean × 100%</b>, on the blanked values. A high CV near the blank is usually the " +
          "blank's own noise rather than a pipetting error — a CV is a poor measure of scatter when the mean " +
          "is close to zero, which is why the absolute SD is shown next to it.</p>" +
          "<p>Nothing is discarded or corrected automatically. The flag marks a group to look at; which well to " +
          "drop is a judgement about that plate, not arithmetic.</p>" +
          "<p><b>Control group.</b> Choosing one makes every blanked well a percentage of the control mean " +
          "(normalized % = blanked well &divide; mean blanked control &times; 100); the SD is of those percentages. " +
          "This is only valid while the signal is proportional to cell number: keep the absorbance inside the " +
          "linear range of the assay (CCK-8 and MTT saturate at high OD) and use the same incubation time on every well.</p>",
      });

      /** The grid as a fixed 8x12 of numbers or nulls, however short the pasted lines are. */
      function readGrid(text, asNumber) {
        const g = XK.figui.parseGrid(text);
        // A reader that labels its rows gives "A 0.041 0.043 ..."; drop a leading row letter.
        const trimmed = g.map((cells) => (cells.length === COLS + 1 && /^[A-H]$/i.test(cells[0]) ? cells.slice(1) : cells));
        const out = [];
        for (let r = 0; r < ROWS.length; r++) {
          const line = trimmed[r] || [];
          const row = [];
          for (let c = 0; c < COLS; c++) {
            const cell = line[c] === undefined ? "" : String(line[c]).trim();
            if (!asNumber) { row.push(cell); continue; }
            const n = Number(cell);
            row.push(cell === "" || !isFinite(n) ? null : n);
          }
          out.push(row);
        }
        return out;
      }

      // Shared "Try Sample Data" bar at the top of the result card.
      const sampleBar = XK.sampleLoader.bar({ id: "plate-reader-parser",
        load: () => { example.select.value = "std"; loadExample("std"); },
        clear: () => { excluded.clear(); raw.input.value = ""; map.input.value = ""; pendingControl = NONE; run(); },
        tip: "Blanks are subtracted first; replicates above the CV limit are flagged. Send the values onward or copy the table." });
      if (sampleBar && result.parentNode) result.parentNode.insertBefore(sampleBar, result);

      /** Replace both grids with a preset; the demo also picks its control group. */
      function loadExample(key) {
        excluded.clear();
        raw.input.value = key === "cck8" ? DEMO_RAW : RAW;
        map.input.value = key === "cck8" ? DEMO_MAP : MAP;
        pendingControl = key === "cck8" ? "Control" : NONE;
        run();
      }
      let pendingControl = null;

      /** Keep the dropdown in step with the groups on the plate, and keep the user's choice when it still exists. */
      function syncControl(labels) {
        const want = pendingControl !== null ? pendingControl : control.value();
        pendingControl = null;
        const sel = control.select;
        sel.textContent = "";
        sel.appendChild(h("option", { value: NONE }, "None (raw blanked)"));
        for (const l of labels) sel.appendChild(h("option", { value: l }, l));
        sel.value = labels.includes(want) ? want : NONE;
      }

      function stats(xs) {
        const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
        if (xs.length < 2) return { mean, sd: null, n: 1 };
        const v = xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (xs.length - 1);
        return { mean, sd: Math.sqrt(v), n: xs.length };
      }

      function run() {
        const pv = readGrid(raw.value(), true), pl = readGrid(map.value(), false), roles = {};
        for (let r = 0; r < ROWS.length; r++) for (let c = 0; c < COLS; c++) {
          const t = pl[r][c];
          if (t && !/^b(lank)?$/i.test(t)) roles[ROWS[r] + (c + 1)] = isFinite(Number(t)) ? "S" : (/^(ctrl|control)/i.test(t) ? "C" : "U");
        }
        heat.set({ format: 96, values: pv, roles, excluded,
          info(n) { const m = /^([A-H])(\d+)$/.exec(n); const t = m && pl[ROWS.indexOf(m[1])][+m[2] - 1]; return t ? { label: t } : null; } });
        compute(result, () => {
          const vals = pv, labels = pl;
          const used = [];
          for (let r = 0; r < ROWS.length; r++) for (let c = 0; c < COLS; c++) {
            const label = labels[r][c];
            if (!label || vals[r][c] === null || excluded.has(ROWS[r] + (c + 1))) continue;
            used.push({ well: ROWS[r] + (c + 1), label, value: vals[r][c] });
          }
          if (!used.length) return { empty: "Paste the readings and a map with at least one labelled well." };

          const blanks = used.filter((w) => /^b(lank)?$/i.test(w.label));
          const blank = blanks.length ? stats(blanks.map((w) => w.value)).mean : 0;

          const groups = [];
          for (const w of used) {
            if (/^b(lank)?$/i.test(w.label)) continue;
            let g = groups.find((x) => x.label === w.label);
            if (!g) groups.push(g = { label: w.label, wells: [], values: [], conc: Number(w.label) });
            g.wells.push(w.well);
            g.values.push(w.value - blank);
          }
          if (!groups.length) return { error: "Every labelled well is a blank, so there is nothing to report." };

          syncControl(groups.map((g) => g.label));
          const norm = control.value() === NONE ? null : XK.pipeData.normalizeToControl(groups, control.value());
          const normOf = norm ? new Map(norm.groups.map((g) => [g.label, g])) : null;

          const limit = cvLimit.value();
          const head = ["Group", "Wells", "n", "Mean", "SD", "CV %"].concat(norm ? ["Normalized %", "SD %"] : []);
          const body = [], flagged = [];
          for (const g of groups) {
            const s = stats(g.values);
            const cv = s.sd === null ? null : (s.sd / Math.abs(s.mean)) * 100;
            if (cv !== null && isFinite(limit) && cv > limit) flagged.push(g.label);
            body.push([g.label, g.wells.join(" "), String(s.n), U.fmt(s.mean, 4),
              s.sd === null ? "—" : U.fmt(s.sd, 4),
              cv === null ? "—" : U.fmt(cv, 3) + (cv > limit ? "" : "")]
              .concat(norm ? [U.fmt(normOf.get(g.label).mean, 4), normOf.get(g.label).sd === null ? "—" : U.fmt(normOf.get(g.label).sd, 3)] : []));
            g.stat = s;
          }

          const standards = groups.filter((g) => isFinite(g.conc));
          const unknowns = groups.filter((g) => !isFinite(g.conc));
          return {
            primary: { label: "Blank", value: U.fmt(blank, 4) + (blanks.length ? " (mean of " + blanks.length + ")" : " — no blank wells marked") },
            table: { head, rows: body },
            note: chainNote(standards, unknowns, flagged, limit, norm),
            formula: "Blank-subtracted: each well - blank " + U.fmt(blank, 4) + (blanks.length ? " (mean of " + blanks.length + " blank wells)" : " (no blank wells)")
              + "; CV% = SD / |mean| x 100; " + groups.length + " groups, " + used.length + " wells",
            alerts: [
              blanks.length ? null : "No wells are labelled 'blank', so nothing was subtracted. Label at least one blank well, or the readings include the background of the plate and medium.",
              blanks.length === 1 ? "Only one blank well: its noise goes straight into every other well. Use three or more." : null,
              flagged.length ? flagged.length + " group" + (flagged.length === 1 ? " has" : "s have") + " a CV above " + U.fmt(limit) + "%: " + flagged.join(", ") + ". Check those wells for a bubble, a pipetting slip or an edge effect." : null,
              groups.some((g) => g.values.some((v) => v < 0)) ? "Some blank-subtracted readings are negative: the blank is higher than those wells, so they are below the limit of detection." : null,
              control.value() !== NONE && !norm ? "The control group's blanked mean is not above zero, so it cannot serve as a 100% baseline." : null,
              groups.some((g) => g.stat.n < 2) ? "Some groups have a single well, so no SD or CV can be calculated." : null,
            ].filter(Boolean),
          };
        });
      }

      /** Blanked standards and unknowns are exactly what the standard curve wants next. */
      function chainNote(standards, unknowns, flagged, limit, norm) {
        const bits = [];
        if (norm) {
          bits.push(h("span", { class: "hint" }, "Normalized % = blanked well ÷ mean blanked " + norm.control +
            " × 100; valid only while the absorbance stays within the assay's linear range. "));
          const payload = XK.pipeData.fromViability(norm);
          if (payload) bits.push(XK.pipeSendRow([{ target: "doseresponse", label: "Dose-response & IC50", build: () => payload }]));
          else bits.push(h("span", null, "Label three or more wells with a dose to send viability to Dose-response. "));
        }
        if (flagged.length) bits.push(h("span", null, "above " + U.fmt(limit) + "% CV: " + flagged.join(", ") + ". "));
        if (standards.length >= 2) {
          const link = h("a", { class: "chain-link", href: "#/stdcurve" }, "→ Use in Standard Curve");
          link.addEventListener("click", (e) => {
            e.preventDefault();
            // One row per standard, every replicate kept: the curve should see the scatter.
            const stdText = standards.map((g) => [g.conc, ...g.values.map((v) => U.fmt(v, 6))].join("\t")).join("\n");
            const unkText = unknowns.map((g) => [g.label, U.fmt(g.stat.mean, 6)].join("\t")).join("\n");
            XK.handoff.send("stdcurve", { standards: stdText, unknowns: unkText });
          });
          bits.push(link);
        } else bits.push(h("span", null, "Label two or more wells with a number to pass standards to the curve."));
        return h("span", null, bits);
      }

      run();
    },
  });
})(window.XK);
