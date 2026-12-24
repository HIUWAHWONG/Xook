/* A plate of NanoDrop or Qubit readings, turned into a purity check and a pipetting worksheet. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, layout, compute } = XK.ui;
  const U = XK.units;

  // The ranges printed in every nucleic-acid protocol. 1.8 is clean DNA, 2.0 clean RNA, so the band
  // is wide enough to cover both; below 1.8 on 260/230 means guanidine, phenol or carbohydrate.
  const BANDS = { dna: { lo: 1.7, hi: 1.9 }, rna: { lo: 1.9, hi: 2.1 } };
  const R230_LO = 1.8;

  XK.registerTool({
    id: "batch-nucleic-acid-qc", title: "Batch DNA/RNA QC", symbol: "QC", category: "Cloning & Sequences",
    summary: "Paste a run of readings: purity flags and the µL to pipette to bring every sample to one concentration.",
    keywords: "nanodrop qubit batch purity 260/280 260/230 normalise normalize dilution worksheet plate ng/ul quality control",
    needs: ["figui", "grid", "datatable"],
    render(root) {
      const upd = () => run();

      const data = XK.dataTable.create({ name: "batch-nucleic-acid-qc", label: "Readings", minRows: 8, ensureHeader: true, positional: true, onChange: upd,
        columns: [
          { key: "Sample", label: "Sample", type: "text", placeholder: "RNA-01", aliases: ["name", "id", "sampleid"], example: ["RNA-01", "RNA-02"] },
          { key: "ng/uL", label: "ng/uL", type: "number", required: true, placeholder: "482.1", aliases: ["conc", "concentration", "ngul", "ngµl", "nucleicacid", "ngml"], example: ["482.1", "51.3"] },
          { key: "260/280", label: "260/280", type: "number", placeholder: "2.05", aliases: ["a260a280", "r280"], example: ["2.05", "1.98"] },
          { key: "260/230", label: "260/230", type: "number", placeholder: "2.11", aliases: ["a260a230", "r230"], example: ["2.11", "1.52"] }],
        text: ["Sample\tng/uL\t260/280\t260/230",
          "RNA-01\t482.1\t2.05\t2.11", "RNA-02\t51.3\t1.98\t1.52",
          "RNA-03\t1240.0\t2.08\t2.20", "RNA-04\t96.7\t1.54\t1.88",
          "RNA-05\t212.4\t2.01\t2.05"].join("\n") });

      const target = numberField({ label: "Target concentration", value: "50", units: { "ng/µL": 1 }, onChange: upd });
      const volume = numberField({ label: "Final volume", value: "50", units: { "µL": 1 }, onChange: upd });
      const minVol = numberField({ label: "Smallest volume you will pipette", value: "1", units: { "µL": 1 },
        hint: "Anything below this is flagged rather than rounded", onChange: upd });
      const kind = selectField({ label: "Sample", value: "rna", onChange: upd, options: [
        { value: "rna", label: "RNA — expect 260/280 near 2.0" },
        { value: "dna", label: "DNA — expect 260/280 near 1.8" }] });

      const csvBtn = h("button", { type: "button", class: "btn" }, "Download worksheet (CSV)");
      let csv = "";
      csvBtn.addEventListener("click", () => XK.data.download("normalisation-worksheet.csv", csv, "text/csv"));

      const result = layout(root, {
        inputs: [h("div", { class: "field" }, h("label", null, "Readings"), data.el), kind.el, target.el, volume.el, minVol.el, h("p", { class: "tally-actions" }, csvBtn)],
        method: "<p><b>µL of sample = (target × final volume) ÷ measured concentration</b>, and the rest is diluent.</p>" +
          "<p>A sample already at or below the target cannot be brought up to it by dilution; those are listed as " +
          "“too dilute” with the volume that would be needed undiluted.</p>" +
        "<p>Purity flags: 260/280 outside the band for the sample type above (DNA 1.7\u20131.9, RNA 1.9\u20132.1), or 260/230 below " + R230_LO + ". " +
          "A low 260/280 points at protein or phenol; a low 260/230 at guanidine salts, phenol or carbohydrate. " +
          "Both are ratios of absorbances — they say nothing about whether the nucleic acid is intact.</p>",
      });

      /** Columns: name, concentration, then optionally 260/280 and 260/230. */
      function readRows(text) {
        const F = XK.figui;
        const out = [];
        for (const cells of F.parseGrid(text)) {
          if (cells.length < 2) continue;
          const conc = Number(cells[1]);
          if (!isFinite(conc)) continue;                       // the header line, or a stray row
          const r280 = cells.length > 2 ? Number(cells[2]) : NaN;
          const r230 = cells.length > 3 ? Number(cells[3]) : NaN;
          out.push({ name: cells[0] || "Sample " + (out.length + 1), conc,
            r280: isFinite(r280) ? r280 : null, r230: isFinite(r230) ? r230 : null });
        }
        return out;
      }

      function run() {
        compute(result, () => {
          const band = BANDS[kind.value()] || BANDS.rna;
          const rows = readRows(data.value);
          if (!rows.length) return { empty: "Paste at least one row: name, concentration, and the ratios if you have them." };
          const tgt = target.value(), vol = volume.value(), floor = minVol.value();
          if (!(tgt > 0) || !(vol > 0)) return { error: "The target concentration and the final volume both have to be greater than zero." };

          const head = ["Sample", "ng/µL", "260/280", "260/230", "µL sample", "µL diluent", "Note"];
          const body = [], flags = [];
          let tooDilute = 0, tooSmall = 0, impure = 0;

          for (const r of rows) {
            const notes = [];
            if (r.r280 !== null && (r.r280 < band.lo || r.r280 > band.hi)) notes.push("260/280 " + U.fmt(r.r280, 3));
            if (r.r230 !== null && r.r230 < R230_LO) notes.push("260/230 " + U.fmt(r.r230, 3));
            if (notes.length) impure++;

            let vs = NaN, vd = NaN, verdict = notes.join(", ");
            if (!(r.conc > 0)) verdict = ["no usable concentration", verdict].filter(Boolean).join("; ");
            else {
              vs = (tgt * vol) / r.conc;
              if (vs > vol) { tooDilute++; verdict = ["too dilute — " + U.fmt(vs, 3) + " µL needed", verdict].filter(Boolean).join("; "); vd = NaN; }
              else { vd = vol - vs; if (isFinite(floor) && floor > 0 && vs < floor) { tooSmall++; verdict = ["under " + U.fmt(floor) + " µL — dilute the stock first", verdict].filter(Boolean).join("; "); } }
            }
            body.push([r.name, U.fmt(r.conc, 4), r.r280 === null ? "—" : U.fmt(r.r280, 3),
              r.r230 === null ? "—" : U.fmt(r.r230, 3),
              isFinite(vs) ? U.fmt(vs, 3) : "—", isFinite(vd) ? U.fmt(vd, 3) : "—", verdict || "ok"]);
            if (verdict) flags.push(r.name);
          }

          csv = XK.data.toCSV(head, body);

          const summary = [rows.length + " samples"];
          if (impure) summary.push(impure + " outside the purity ranges");
          if (tooDilute) summary.push(tooDilute + " too dilute for the target");
          if (tooSmall) summary.push(tooSmall + " needing less than the smallest volume you will pipette");
          return {
            primary: { label: "Normalised to", value: U.fmt(tgt, 4) + " ng/µL in " + U.fmt(vol, 4) + " µL" },
            table: { head, rows: body },
            // The per-sample detail stays in the table; these are the things that make the run as a
            // whole untrustworthy.
            alerts: [
              impure ? impure + " of " + rows.length + " samples fall outside the purity band for "
                + (band === BANDS.dna ? "DNA" : "RNA") + ". A low 260/280 is protein or phenol, a low 260/230 is "
                + "guanidine, phenol or carbohydrate; either will inhibit whatever comes next." : null,
              tooDilute ? { level: "err", text: tooDilute + " sample(s) cannot reach " + U.fmt(tgt)
                + " ng/uL in " + U.fmt(vol) + " uL at all. Those rows give the volume that would be needed "
                + "undiluted: concentrate them, or lower the target." } : null,
              tooSmall ? tooSmall + " sample(s) need less than " + U.fmt(floor) + " uL, where most of the error is "
                + "what stays on the tip. Dilute those stocks first and take a larger volume of the dilution." : null,
            ].filter(Boolean),
            formula: "uL of sample = (target " + U.fmt(tgt) + " ng/uL x final " + U.fmt(vol)
              + " uL) / measured ng/uL; diluent = " + U.fmt(vol) + " uL - sample uL. "
              + rows.length + " samples, " + (band === BANDS.dna ? "DNA" : "RNA") + " purity bands.",
            note: summary.join(" · ") + (flags.length ? "" : " · nothing flagged"),
          };
        });
      }
      run();
    },
  });
})(window.XK);
