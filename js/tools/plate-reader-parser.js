/* An 8x12 plate reader export, blanked, grouped and averaged. */
(function (LK) {
  "use strict";
  const { h, numberField, textArea, layout, compute } = LK.ui;
  const U = LK.units;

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

  LK.registerTool({
    id: "plate-reader-parser", title: "Plate reader parser", symbol: "Pr", category: "Data & plots",
    summary: "Paste an 8×12 grid, mark blanks and groups, and get blanked means with replicate CVs.",
    keywords: "plate reader 96 well biotek tecan spectramax absorbance fluorescence blank subtract replicate cv matrix parse elisa",
    needs: ["figui"],
    render(root) {
      const upd = () => run();

      const raw = textArea({ label: "Readings — 8 rows of 12", rows: 9, value: RAW, onChange: upd });
      const map = textArea({ label: "Well map — the same shape", rows: 9, value: MAP, onChange: upd });
      const cvLimit = numberField({ label: "Flag replicates above", value: "10", units: { "% CV": 1 }, onChange: upd });

      const result = layout(root, {
        inputs: [raw.el,
          h("p", { class: "lead" }, "In the map, write B for a blank, a number for a standard of that concentration, " +
            "and any other label for a sample. Wells left empty are ignored, so a partly used plate needs no padding."),
          map.el, cvLimit.el],
        method: "<p>The mean of the blank wells is subtracted from every other well. Wells sharing a label are " +
          "replicates: their mean, SD and CV are reported together.</p>" +
          "<p><b>CV = SD ÷ mean × 100%</b>, on the blanked values. A high CV near the blank is usually the " +
          "blank's own noise rather than a pipetting error — a CV is a poor measure of scatter when the mean " +
          "is close to zero, which is why the absolute SD is shown next to it.</p>" +
          "<p>Nothing is discarded or corrected automatically. The flag marks a group to look at; which well to " +
          "drop is a judgement about that plate, not arithmetic.</p>",
      });

      /** The grid as a fixed 8x12 of numbers or nulls, however short the pasted lines are. */
      function readGrid(text, asNumber) {
        const g = LK.figui.parseGrid(text);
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

      function stats(xs) {
        const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
        if (xs.length < 2) return { mean, sd: null, n: 1 };
        const v = xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (xs.length - 1);
        return { mean, sd: Math.sqrt(v), n: xs.length };
      }

      function run() {
        compute(result, () => {
          const vals = readGrid(raw.value(), true), labels = readGrid(map.value(), false);
          const used = [];
          for (let r = 0; r < ROWS.length; r++) for (let c = 0; c < COLS; c++) {
            const label = labels[r][c];
            if (!label || vals[r][c] === null) continue;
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

          const limit = cvLimit.value();
          const head = ["Group", "Wells", "n", "Mean", "SD", "CV %"];
          const body = [], flagged = [];
          for (const g of groups) {
            const s = stats(g.values);
            const cv = s.sd === null ? null : (s.sd / Math.abs(s.mean)) * 100;
            if (cv !== null && isFinite(limit) && cv > limit) flagged.push(g.label);
            body.push([g.label, g.wells.join(" "), String(s.n), U.fmt(s.mean, 4),
              s.sd === null ? "—" : U.fmt(s.sd, 4),
              cv === null ? "—" : U.fmt(cv, 3) + (cv > limit ? " ⚠" : "")]);
            g.stat = s;
          }

          const standards = groups.filter((g) => isFinite(g.conc));
          const unknowns = groups.filter((g) => !isFinite(g.conc));
          return {
            primary: { label: "Blank", value: U.fmt(blank, 4) + (blanks.length ? " (mean of " + blanks.length + ")" : " — no blank wells marked") },
            table: { head, rows: body },
            note: chainNote(standards, unknowns, flagged, limit),
            formula: "Blank-subtracted: each well - blank " + U.fmt(blank, 4) + (blanks.length ? " (mean of " + blanks.length + " blank wells)" : " (no blank wells)")
              + "; CV% = SD / |mean| x 100; " + groups.length + " groups, " + used.length + " wells",
            alerts: [
              blanks.length ? null : "No wells are labelled 'blank', so nothing was subtracted. Label at least one blank well, or the readings include the background of the plate and medium.",
              blanks.length === 1 ? "Only one blank well: its noise goes straight into every other well. Use three or more." : null,
              flagged.length ? flagged.length + " group" + (flagged.length === 1 ? " has" : "s have") + " a CV above " + U.fmt(limit) + "%: " + flagged.join(", ") + ". Check those wells for a bubble, a pipetting slip or an edge effect." : null,
              groups.some((g) => g.values.some((v) => v < 0)) ? "Some blank-subtracted readings are negative: the blank is higher than those wells, so they are below the limit of detection." : null,
              groups.some((g) => g.stat.n < 2) ? "Some groups have a single well, so no SD or CV can be calculated." : null,
            ].filter(Boolean),
          };
        });
      }

      /** Blanked standards and unknowns are exactly what the standard curve wants next. */
      function chainNote(standards, unknowns, flagged, limit) {
        const bits = [];
        if (flagged.length) bits.push(h("span", null, "⚠ above " + U.fmt(limit) + "% CV: " + flagged.join(", ") + ". "));
        if (standards.length >= 2) {
          const link = h("a", { class: "chain-link", href: "#/stdcurve" }, "→ Use in Standard Curve");
          link.addEventListener("click", (e) => {
            e.preventDefault();
            // One row per standard, every replicate kept: the curve should see the scatter.
            const stdText = standards.map((g) => [g.conc, ...g.values.map((v) => U.fmt(v, 6))].join("\t")).join("\n");
            const unkText = unknowns.map((g) => [g.label, U.fmt(g.stat.mean, 6)].join("\t")).join("\n");
            LK.handoff.send("stdcurve", { standards: stdText, unknowns: unkText });
          });
          bits.push(link);
        } else bits.push(h("span", null, "Label two or more wells with a number to pass standards to the curve."));
        return h("span", null, bits);
      }

      run();
    },
  });
})(window.LK);
