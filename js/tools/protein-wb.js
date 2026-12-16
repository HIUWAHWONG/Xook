/* BCA / Bradford standard curve, and the loading volumes that follow from it.

   The curve is fitted by js/lib/stats.js, which is checked against SciPy, rather than by a second
   copy of least squares living in this file. That library also gives the confidence interval on a
   back-calculated concentration, which is the number that decides whether two lanes really differ.

   A reading outside the standards is extrapolated, not measured, and a reading below the blank is
   a problem with the plate rather than a very dilute sample. Both used to come back as a confident
   number — the second as a clean 0.00 — so both are now said out loud. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, layout, compute } = XK.ui;

  const DEFAULT_STANDARDS = "Conc (µg/µL)\tOD\n0\t0.082\n0.125\t0.195\n0.25\t0.312\n0.5\t0.548\n1.0\t1.015\n2.0\t1.940";
  const DEFAULT_SAMPLES = "Ctrl_1\t0.620\t5\nCtrl_2\t0.585\t5\nTreat_1\t0.710\t5\nTreat_2\t0.490\t5";
  // Below this a straight line is not describing the standards, whatever the numbers underneath say.
  const R2_FLOOR = 0.98;

  const unit = (text, u) => XK.ui.h("span", null, text + " ", XK.ui.h("span", { class: "u" }, u));
  const num = (s) => { const v = parseFloat(String(s).replace(/,/g, "")); return isFinite(v) ? v : NaN; };

  /** Rows of "concentration, reading, reading…": every number after the first is a replicate. */
  function parseStandards(text) {
    const out = [];
    for (const cells of XK.grid.parse(text)) {
      const nums = cells.map(num).filter((v) => !isNaN(v));
      if (nums.length < 2) continue;
      const [x, ...ys] = nums;
      for (const y of ys) out.push({ x, y });
    }
    return out;
  }

  /** Rows of "name, reading, dilution": the name is whatever is not a number. */
  function parseSamples(text) {
    return XK.grid.parse(text).map((cells, i) => {
      const nums = [], words = [];
      for (const c of cells) (isNaN(num(c)) ? words : nums).push(c);
      if (!nums.length) return null;
      return { name: words.join(" ").trim() || "Sample " + (i + 1), od: num(nums[0]), dilution: num(nums[1]) || 1 };
    }).filter(Boolean);
  }

  XK.registerTool({
    id: "protein-wb",
    title: "Protein assay & Western loading",
    symbol: "Wb",
    category: "DNA, RNA & protein",
    needs: ["stats", "grid", "datatable"],
    // It keeps its own store, so the shell does not need to remember the fields as well.
    remember: false,
    summary: "Fit a BSA standard curve, then work out sample, lysis buffer and loading dye volumes for a Western blot.",
    keywords: "bca bradford bsa protein assay standard curve western blot loading volume ug ul lysate quantification",
    render(root) {
      const S = XK.stats, D = XK.data;
      const store = XK.store("protein-wb", {
        standards: DEFAULT_STANDARDS, samples: DEFAULT_SAMPLES, ug: "30", vol: "20", buffer: "5",
      });
      const st = store.data;
      let rows = [];

      const upd = () => { store.touch(); run(); };
      const stdField = XK.dataTable.create({ name: "protein-wb-standards", label: "BSA standards", text: st.standards, minRows: 6, ensureHeader: true,
        columns: [{ key: "Conc", label: "Conc (µg/µL)", type: "number", required: true, placeholder: "0.5", aliases: ["concentration", "conc", "standard", "bsa", "x"], example: ["0.5", "1.0"] }],
        allowDynamicColumns: true, dynamicLabel: "Reading", dynamicName: () => "OD", minDynamic: 1, addLabel: "Add replicate", dynamicExample: [[0.548], [1.015]],
        onChange: () => { st.standards = stdField.value; upd(); } });
      const smpField = XK.dataTable.create({ name: "protein-wb-samples", label: "Samples", text: st.samples, minRows: 4, ensureHeader: true, positional: true,
        columns: [
          { key: "Sample", label: "Sample", type: "text", placeholder: "Ctrl_1", aliases: ["name", "id"], example: ["Ctrl_1", "Treat_1"] },
          { key: "OD", label: "OD", type: "number", required: true, placeholder: "0.62", aliases: ["reading", "absorbance", "a562", "a595"], example: ["0.620", "0.710"] },
          { key: "Dilution", label: "Dilution", type: "number", placeholder: "5", aliases: ["dilutionfactor", "df"], example: ["5", "5"] }],
        onChange: () => { st.samples = smpField.value; upd(); } });

      // numberField calls back with nothing and selectField with the event, so both read their own value.
      const ugIn = numberField({ label: "Protein per lane", value: st.ug, units: { "µg": 1 },
        onChange: () => { st.ug = ugIn.raw(); upd(); } });
      const volIn = numberField({ label: "Well volume", value: st.vol, units: { "µL": 1 },
        onChange: () => { st.vol = volIn.raw(); upd(); } });
      const bufIn = selectField({ label: "Loading buffer", value: st.buffer,
        options: [{ value: "5", label: "5× loading buffer" }, { value: "4", label: "4× loading buffer" },
          { value: "6", label: "6× loading buffer" }, { value: "2", label: "2× Laemmli" }],
        onChange: () => { st.buffer = bufIn.value(); upd(); } });

      const csvBtn = h("button", { type: "button", class: "btn" }, "Download CSV");
      csvBtn.addEventListener("click", () => {
        if (!rows.length) return;
        D.download("wb_loading.csv", D.toCSV(
          ["Sample", "OD", "Dilution", "Conc (µg/µL)", "± 95% CI", "Sample (µL)", "Lysis buffer (µL)", "Dye (µL)", "Note"],
          rows.map((r) => [r.name, r.od, r.dilution, r.conc.toFixed(3), isFinite(r.ci) ? r.ci.toFixed(3) : "",
            isFinite(r.vSample) ? r.vSample.toFixed(2) : "", isFinite(r.vLysis) ? r.vLysis.toFixed(2) : "",
            r.vDye.toFixed(2), r.note])), "text/csv;charset=utf-8");
      });

      const result = layout(root, {
        inputs: [
          h("div", { class: "field" }, h("label", null, "BSA standards — concentration, then one column per reading"), stdField.el),
          h("div", { class: "field" }, h("label", null, "Samples — name, OD, dilution factor"), smpField.el),
          h("div", { class: "row-2" }, ugIn.el, volIn.el),
          bufIn.el,
        ],
        method:
          "<p><b>Standard curve</b>: least-squares straight line of absorbance against the BSA standards, giving slope, " +
          "intercept and R². A sample's concentration is (OD − intercept) / slope, times its dilution factor. The ± figure " +
          "is the 95% confidence interval on that back-calculation, which widens at the ends of the curve and with a poor fit.</p>" +
          "<p><b>Loading</b>: dye = well volume ÷ the buffer's strength; sample = protein per lane ÷ concentration; " +
          "lysis buffer makes up the rest of the well.</p>" +
          "<p><b>What is flagged</b>: a reading above the top standard or below the bottom one is extrapolated rather than " +
          "measured — dilute or concentrate the sample and read it again. A reading below the blank gives a negative " +
          "concentration, which means the plate rather than the sample. An R² under " + R2_FLOOR + " means the line is not " +
          "describing the standards, so nothing read off it is trustworthy.</p>",
      });

      function run() {
        compute(result, () => {
          rows = [];
          const pts = parseStandards(st.standards);
          if (pts.length < 3) return { empty: "Enter at least three standards: a concentration and its reading." };
          const fit = S.linfit(pts.map((p) => p.x), pts.map((p) => p.y));
          if (!(fit.slope > 0)) {
            return { error: "The standards do not rise with concentration, so nothing can be read off them. Check that the first column is the concentration." };
          }

          const ods = pts.map((p) => p.y);
          const odLow = Math.min(...ods), odHigh = Math.max(...ods);
          const ug = Math.max(0.1, num(st.ug) || 30);
          const well = Math.max(1, num(st.vol) || 20);
          const strength = num(st.buffer) || 5;
          const vDye = well / strength;
          const room = well - vDye;

          const samples = parseSamples(st.samples);
          if (!samples.length) return { empty: "Enter at least one sample: a name and its reading." };

          rows = samples.map((s) => {
            const conc = fit.inverse(s.od) * s.dilution;
            const ci = fit.inverseCI(s.od) * s.dilution;
            const vSample = conc > 0 ? ug / conc : Infinity;
            const vLysis = vSample <= room ? room - vSample : NaN;
            let note = "";
            if (conc <= 0) note = "below the blank";
            else if (s.od > odHigh) note = "above the top standard";
            else if (s.od < odLow) note = "below the bottom standard";
            else if (!(vSample <= room)) note = "too dilute for this lane";
            return { ...s, conc, ci, vSample, vLysis, vDye, note: note || "ok" };
          });

          const fmt = (v, d) => (isFinite(v) ? v.toFixed(d) : "—");
          const table = {
            // Units go in a span of their own: uppercasing µ turns it into Greek capital Mu, so a
            // plain "Sample µL" heading comes out reading "SAMPLE ML".
            head: ["Sample", unit("Conc", "µg/µL"), unit("Sample", "µL"), unit("Lysis", "µL"),
              unit(strength + "× dye", "µL"), ""],
            rows: rows.map((r) => [r.name,
              r.conc > 0 ? fmt(r.conc, 3) + (isFinite(r.ci) ? " ± " + fmt(r.ci, 3) : "") : "—",
              fmt(r.vSample, 2), fmt(r.vLysis, 2), fmt(r.vDye, 2),
              r.note === "ok" ? "" : r.note]),
          };

          // What is wrong with this plate, said once each rather than once per row.
          const warn = [];
          if (fit.r2 < R2_FLOOR) {
            warn.push(`R² is ${fit.r2.toFixed(4)}. Below ${R2_FLOOR} the line is not describing the standards, so every concentration here is unreliable — check for a pipetting slip or a saturated top standard before using these volumes.`);
          }
          const blank = rows.filter((r) => r.conc <= 0);
          if (blank.length) warn.push(`${blank.map((r) => r.name).join(", ")} read below the blank. That is a problem with the plate — a bubble, the wrong blank well, or a reading taken too early — not a very dilute sample.`);
          const outside = rows.filter((r) => r.conc > 0 && (r.od > odHigh || r.od < odLow));
          if (outside.length) warn.push(`${outside.map((r) => r.name).join(", ")} read outside the standards. Those concentrations are extrapolated, not measured: dilute or concentrate and read again.`);
          const tight = rows.filter((r) => r.note === "too dilute for this lane");
          if (tight.length) {
            const best = Math.min(...tight.map((r) => r.conc * room));
            warn.push(`${tight.map((r) => r.name).join(", ")} cannot reach ${ug} µg in ${well} µL. The most that fits is about ${best.toFixed(1)} µg — load that across every lane, or concentrate the sample.`);
          }

          // The same findings, as structured alerts: the serious ones mark the whole plate as not
          // trustworthy, rather than being one sentence among several in a note.
          const alerts = warn.map((text, i) => (i === 0 && fit.r2 < R2_FLOOR ? { level: "err", text } : text));
          for (const r of rows) {
            if (r.conc > 0 && isFinite(r.vSample)) {
              const a = XK.benchAlerts.pipette(r.vSample, r.name + "'s sample volume");
              if (a) alerts.push(a);
            }
          }
          const over = rows.filter((r) => isFinite(r.vSample) && r.vSample + vDye > well + 1e-9);
          if (over.length) alerts.push({ level: "err",
            text: over.map((r) => r.name).join(", ") + " would need more than the " + well
              + " µL the well holds once the dye is in. Load less protein per lane, or use a larger well." });

          return {
            primary: { label: "Standard curve", value: `OD = ${fit.slope.toFixed(4)} × conc + ${fit.intercept.toFixed(4)}` },
            formula: "Standard curve: OD = " + fit.slope.toFixed(6) + " x conc + " + fit.intercept.toFixed(6)
              + " (R2 = " + fit.r2.toFixed(4) + ", n = " + fit.n + "); conc = (OD - "
              + fit.intercept.toFixed(6) + ") / " + fit.slope.toFixed(6) + " x dilution; "
              + "sample uL = " + ug + " ug / conc, made up to " + fmt(room, 2) + " uL with lysis buffer plus "
              + fmt(vDye, 2) + " uL of " + strength + "x dye",
            alerts,
            rows: [["R²", fit.r2.toFixed(4)], ["Standards", `${fit.n} readings, ${fmt(Math.min(...pts.map((p) => p.x)), 3)}–${fmt(Math.max(...pts.map((p) => p.x)), 3)} µg/µL`],
              ["Dye per lane", fmt(vDye, 2) + " µL"], ["Room for sample + lysis buffer", fmt(room, 2) + " µL"]],
            table,
            note: warn.length ? warn.join(" ") : null,
          };
        });
        if (rows.length && result.querySelector("table")) {
          result.appendChild(csvBtn);
          result.appendChild(XK.pipeSendRow([{ target: "blot-composer", label: "Blot composer",
            build: () => XK.pipeData.fromWestern(rows, num(st.ug)) }]));
        }
      }

      run();
    },
  });
})(window.XK);
