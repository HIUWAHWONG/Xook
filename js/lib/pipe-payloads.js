/*
 * Xook - pipe payloads: the pure data shapes behind the "Send to" buttons, plus the small button row
 * itself. Each from* function turns a source tool's result into a plain, JSON-safe payload; each *Fill
 * function turns a payload into what the target tool needs to prefill. Keeping them here means the
 * hand-over can be tested without a browser. Only sendRow touches the DOM, and only when it is called.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);
  const clean = (s) => String(s == null ? "" : s).replace(/[\t\r\n,]+/g, " ").trim();
  const fmt = (v) => String(+Number(v).toPrecision(6));

  // ---- nucleic-acid -> ligation / copy-number ----
  /** A measured concentration (ng/uL) and, when known, the fragment length (bp). */
  function fromNucleicAcid(o) {
    const conc = num(o && o.conc);
    if (!(conc > 0)) return null;
    const length = num(o.length);
    return { conc, length: length > 0 ? length : null, kind: ["dsDNA", "ssDNA", "RNA"].includes(o.kind) ? o.kind : "dsDNA" };
  }
  /** Ligation takes the concentration as the insert stock and the length as the insert length. */
  function ligationFill(p) {
    if (!p || !(p.conc > 0)) return null;
    return { insConc: fmt(p.conc), insLen: p.length > 0 ? fmt(p.length) : "" };
  }
  /** Copy number takes a mass: the amount in 1 uL of the measured stock, in ng. */
  function copyNumberFill(p) {
    if (!p || !(p.conc > 0)) return null;
    const type = p.kind === "RNA" ? "ssrna" : p.kind === "ssDNA" ? "ssdna" : "dsdna";
    return { massNg: fmt(p.conc), length: p.length > 0 ? fmt(p.length) : "", type };
  }

  // ---- qpcr-plate -> barplot / heatmap ----
  /** rows: [{sample, gene, fold}] with finite folds. Order of first appearance is kept. */
  function fromQpcr(rows, calibrator) {
    const samples = [], genes = [], fold = {};
    for (const r of rows || []) {
      if (!r || !isFinite(r.fold)) continue;
      if (!samples.includes(r.sample)) samples.push(r.sample);
      if (!genes.includes(r.gene)) genes.push(r.gene);
      (fold[r.gene] = fold[r.gene] || {})[r.sample] = r.fold;
    }
    return samples.length && genes.length ? { samples, genes, calibrator: calibrator || "", fold } : null;
  }
  /** Heatmap matrix: a header row, then one row per gene with one fold change per sample. */
  function heatmapMatrix(p) {
    if (!p || !p.genes || !p.samples || p.samples.length < 2) return null;
    return [["Gene"].concat(p.samples.map(clean))].concat(p.genes.map((g) =>
      [clean(g)].concat(p.samples.map((s) => (p.fold[g] && isFinite(p.fold[g][s]) ? fmt(p.fold[g][s]) : "")))));
  }
  /** Bar plot matrix: one column per sample/gene bar, a single row of fold changes. */
  function barplotMatrix(p) {
    if (!p || !p.genes || !p.samples) return null;
    const head = [], row = [];
    for (const g of p.genes) for (const s of p.samples) {
      if (!p.fold[g] || !isFinite(p.fold[g][s])) continue;
      head.push(p.genes.length > 1 ? clean(s) + " / " + clean(g) : clean(s));
      row.push(fmt(p.fold[g][s]));
    }
    return head.length ? [head, row] : null;
  }

  // ---- de-analysis -> venn / upset-plot ----
  /** results: [{gene, st}] with st "Up" | "Down" | "NS"; which: "up" | "down" | "both". */
  function fromDE(results, which, cutoffs) {
    const pick = (st) => (results || []).filter((r) => r.st === st).map((r) => String(r.gene));
    const up = pick("Up"), down = pick("Down");
    const lists = [];
    if (which !== "down" && up.length) lists.push({ name: "DE up", genes: up });
    if (which !== "up" && down.length) lists.push({ name: "DE down", genes: down });
    return lists.length ? { lists, cutoffs: cutoffs || null } : null;
  }

  // ---- protein-wb -> blot-composer ----
  /** rows: [{name, conc, vSample}] plus the target loading per lane in ug. */
  function fromWestern(rows, ugPerLane) {
    const lanes = (rows || []).filter((r) => r && r.conc > 0).map((r) => ({ name: clean(r.name), conc: num(r.conc), vSample: num(r.vSample) }));
    return lanes.length ? { lanes, ug: num(ugPerLane) } : null;
  }
  const laneLabels = (p) => (p && p.lanes ? p.lanes.map((l) => l.name).join(", ") : "");
  const laneNote = (p) => (p && p.lanes && p.ug > 0 ? p.lanes.length + " lane" + (p.lanes.length === 1 ? "" : "s") + ", " + fmt(p.ug) + " µg protein per lane." : "");

  // ---- crispr -> crispr-edit ----
  /** One candidate guide: 20 nt spacer, plus its PAM, strand and position when known. */
  function fromGuide(o) {
    const guide = String((o && o.guide) || "").toUpperCase().replace(/U/g, "T");
    if (!/^[ACGT]{20}$/.test(guide)) return null;
    const pam = /^[ACGT]{3}$/i.test((o && o.pam) || "") ? String(o.pam).toUpperCase() : "";
    return { guide, pam, strand: o.strand === "-" ? "-" : "+", pos: num(o.pos) };
  }
  /** The Sanger CRISPR editing analyzer takes the spacer sequence. */
  function crisprEditFill(p) {
    return p && /^[ACGT]{20}$/.test(p.guide || "") ? { guide: p.guide, note: "guide " + p.guide + (p.pam ? " + " + p.pam : "") } : null;
  }

  /** A restrained "Send to" row. items: [{target, label, build}]; build() returns a payload or null. */
  function sendRow(items) {
    const h = XK.ui.h;
    const row = h("div", { class: "pipe-send" }, h("span", { class: "pipe-send-label" }, "Send to →"));
    for (const it of items) {
      const b = h("button", { type: "button", class: "btn", title: "Open " + it.label + " with this result" }, it.label);
      b.addEventListener("click", () => { const p = it.build(); if (p) XK.sendTo(it.target, p); });
      row.appendChild(b);
    }
    return row;
  }

  XK.pipeData = { fromNucleicAcid, ligationFill, copyNumberFill, fromQpcr, heatmapMatrix, barplotMatrix, fromDE, fromWestern, laneLabels, laneNote, fromGuide, crisprEditFill };
  XK.pipeSendRow = sendRow;
  if (typeof module !== "undefined" && module.exports) module.exports = XK.pipeData;
})(typeof globalThis !== "undefined" ? globalThis : this);
