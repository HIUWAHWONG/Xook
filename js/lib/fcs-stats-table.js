/* Xook FCS Batch Stats Table: one row per sample (grouped by condition tag), one column per gate and metric, optional
 * group summary rows (mean and SD, median and IQR), and TSV / CSV exports. Pure functions first, DOM mount last.
 * Percentages come from the gate masks of each sample; MFI is the median of the selected MFI channel. Research Use Only. */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  const METRICS = [
    { key: "events", label: "Event Count", dp: 0 },
    { key: "pctParent", label: "% of Parent", dp: 2 },
    { key: "pctTotal", label: "% of Total", dp: 2 },
    { key: "median", label: "MFI", dp: 1 },
    { key: "gmean", label: "Geometric Mean", dp: 1 },
    { key: "rcv", label: "Robust CV %", dp: 1 },
  ];
  const metricOf = (k) => METRICS.find((m) => m.key === k);

  const finite = (v) => v.filter((x) => typeof x === "number" && isFinite(x));
  const mean = (v) => { const a = finite(v); return a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN; };
  /** Sample standard deviation (n - 1); NaN for fewer than two values. */
  function sd(v) { const a = finite(v); if (a.length < 2) return NaN; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1)); }
  function quantile(sorted, q) { const n = sorted.length; if (!n) return NaN; const x = (n - 1) * q, lo = Math.floor(x), hi = Math.ceil(x); return sorted[lo] + (sorted[hi] - sorted[lo]) * (x - lo); }
  /** Median and interquartile range (linear-interpolated quartiles). */
  function medianIQR(v) { const s = finite(v).sort((a, b) => a - b); return { med: quantile(s, 0.5), iqr: s.length ? quantile(s, 0.75) - quantile(s, 0.25) : NaN, n: s.length }; }

  /**
   * Build the table model. rows: G.tubeRows output for every sample (sample, gate, id, ...metrics);
   * samples: [{name, group}] in display order; gates: [{id, name}] (All events is added first); metricKeys: METRICS keys.
   * Returns {columns:[{gateId, gate, key, label}], groups:[{name, samples:[{name, values:[]}]}]} with samples ordered by condition.
   */
  function build(rows, samples, gates, metricKeys) {
    const keys = metricKeys.filter((k) => metricOf(k));
    const gl = [{ id: null, name: "All events" }].concat(gates.map((g) => ({ id: g.id, name: g.name })));
    const columns = [];
    gl.forEach((g) => keys.forEach((k) => columns.push({ gateId: g.id, gate: g.name, key: k, label: metricOf(k).label })));
    const at = new Map();
    rows.forEach((r) => at.set(r.sample + "\u0001" + (r.id || ""), r));
    const order = [], byGroup = new Map();
    samples.forEach((s) => {
      const g = s.group || "(no condition)";
      if (!byGroup.has(g)) { byGroup.set(g, []); order.push(g); }
      byGroup.get(g).push({ name: s.name, values: columns.map((c) => { const r = at.get(s.name + "\u0001" + (c.gateId || "")); return r ? r[c.key] : NaN; }) });
    });
    return { columns, groups: order.map((g) => ({ name: g, samples: byGroup.get(g) })) };
  }

  /** Per-condition summaries for every column: {mean, sd, med, iqr, n}. */
  function summarize(model) {
    return model.groups.map((g) => ({
      name: g.name, n: g.samples.length,
      cells: model.columns.map((c, j) => { const v = g.samples.map((s) => s.values[j]), q = medianIQR(v); return { mean: mean(v), sd: sd(v), med: q.med, iqr: q.iqr, n: q.n }; }),
    }));
  }

  const fmt = (v, dp) => (typeof v === "number" && isFinite(v) ? v.toFixed(dp) : "");
  const dpOf = (c) => metricOf(c.key).dp;
  const cell = (s) => { s = String(s); return /[",\n\t]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const head = (model) => ["Condition", "Sample"].concat(model.columns.map((c) => c.gate + " | " + c.label));

  /** Sample rows only, one line per sample. sep is "\t" (clipboard) or "," (CSV). */
  function table(model, sep) {
    const lines = [head(model).map(cell).join(sep)];
    model.groups.forEach((g) => g.samples.forEach((s) => lines.push([g.name, s.name].concat(s.values.map((v, j) => fmt(v, dpOf(model.columns[j])))).map(cell).join(sep))));
    return lines.join("\n") + "\n";
  }
  /** Grouped summary: Mean, SD, Median and IQR per condition and column. */
  function groupedCSV(model) {
    const out = [["Condition", "Statistic", "n"].concat(model.columns.map((c) => c.gate + " | " + c.label)).map(cell).join(",")];
    summarize(model).forEach((g) => [["Mean", "mean"], ["SD", "sd"], ["Median", "med"], ["IQR", "iqr"]].forEach(([label, k]) => {
      out.push([g.name, label, g.n].concat(g.cells.map((c, j) => fmt(c[k], dpOf(model.columns[j] || {}) ))).map(cell).join(","));
    }));
    return out.join("\n") + "\n";
  }
  const toTSV = (model) => table(model, "\t");
  const toCSV = (model) => table(model, ",");

  // ---------------------------------------------------------------- DOM
  /**
   * Mount into host. ctx: { h, rows() -> tubeRows for every sample, samples() -> [{name, group}], gates() -> [{id, name}],
   * mfiLabel() -> string, focus(sampleName, gateId), state (persisted object) }.
   * Returns { refresh }.
   */
  function mount(host, ctx) {
    const h = ctx.h, st = ctx.state;
    if (!st.metrics) st.metrics = ["pctParent", "events"];
    if (st.summary === undefined) st.summary = true;
    function refresh() {
      host.textContent = "";
      const samples = ctx.samples();
      if (!samples.length) { host.appendChild(h("p", { class: "fig-hint" }, "Open an FCS sample to fill this table.")); return; }
      const model = build(ctx.rows(), samples, ctx.gates(), st.metrics);
      const chips = h("div", { class: "fcs-bst-metrics", role: "group", "aria-label": "Metrics" }, METRICS.map((m) => {
        const on = st.metrics.indexOf(m.key) >= 0;
        const b = h("button", { type: "button", class: "fcs-bst-chip" + (on ? " is-on" : ""), "aria-pressed": on ? "true" : "false", title: m.key === "median" ? "Median of " + ctx.mfiLabel() : "" }, m.label);
        b.addEventListener("click", () => { const i = st.metrics.indexOf(m.key); if (i >= 0) { if (st.metrics.length > 1) st.metrics.splice(i, 1); } else st.metrics.push(m.key); refresh(); });
        return b;
      }));
      const sumBox = h("input", { type: "checkbox" }); sumBox.checked = !!st.summary; sumBox.setAttribute("data-no-remember", "1");
      sumBox.addEventListener("change", () => { st.summary = sumBox.checked; refresh(); });
      const dl = (name, text) => XK.data.download(name, text, "text/csv;charset=utf-8");
      const copy = h("button", { type: "button", class: "btn" }, "Copy Table (TSV)");
      copy.addEventListener("click", () => { const t = toTSV(model); (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => XK.toast && XK.toast("Table copied")).catch(() => XK.toast && XK.toast("Copy was blocked by the browser")); });
      const full = h("button", { type: "button", class: "btn" }, "Download Full CSV"); full.addEventListener("click", () => dl("fcs-batch-stats.csv", toCSV(model)));
      const grp = h("button", { type: "button", class: "btn" }, "Download Grouped Summary CSV"); grp.addEventListener("click", () => dl("fcs-batch-stats-grouped.csv", groupedCSV(model)));
      host.appendChild(h("div", { class: "fcs-bst-bar" }, chips, h("label", { class: "fcs-bst-sum" }, sumBox, h("span", null, "Group summary rows")), h("span", { class: "fcs-bst-acts" }, copy, full, grp)));
      // table: gate header band over metric header
      const gateSpans = []; model.columns.forEach((c) => { const last = gateSpans[gateSpans.length - 1]; if (last && last.name === c.gate) last.n++; else gateSpans.push({ name: c.gate, n: 1 }); });
      const thead = h("thead", null, h("tr", null, h("th", { rowspan: "2", class: "fcs-bst-sticky" }, "Sample"), gateSpans.map((g) => h("th", { colspan: String(g.n), class: "fcs-bst-gate", title: g.name }, g.name))),
        h("tr", null, model.columns.map((c) => h("th", { class: "fcs-bst-metric" }, c.label))));
      const body = h("tbody", null);
      const sums = summarize(model);
      model.groups.forEach((g, gi) => {
        body.appendChild(h("tr", { class: "fcs-bst-grouprow" }, h("th", { colspan: String(model.columns.length + 1), class: "fcs-bst-sticky" }, g.name + " (n = " + g.samples.length + ")")));
        g.samples.forEach((s) => body.appendChild(h("tr", null, h("th", { class: "fcs-bst-sticky", scope: "row", title: s.name }, s.name), s.values.map((v, j) => {
          const c = model.columns[j], td = h("td", { class: "fcs-bst-cell", tabindex: "0", title: "Show " + s.name + " in " + c.gate }, fmt(v, dpOf(c)) || "\u2013");
          const go = () => ctx.focus(s.name, c.gateId);
          td.addEventListener("click", go); td.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
          return td;
        }))));
        if (st.summary) {
          const sm = sums[gi];
          [["Mean \u00b1 SD", (c) => (isFinite(c.mean) ? fmt(c.mean, 2) + (isFinite(c.sd) ? " \u00b1 " + fmt(c.sd, 2) : "") : "")], ["Median (IQR)", (c) => (isFinite(c.med) ? fmt(c.med, 2) + " (" + fmt(c.iqr, 2) + ")" : "")]].forEach(([label, f]) =>
            body.appendChild(h("tr", { class: "fcs-bst-summaryrow" }, h("th", { class: "fcs-bst-sticky", scope: "row" }, g.name + ": " + label), sm.cells.map((c) => h("td", null, f(c) || "\u2013")))));
        }
      });
      host.appendChild(h("div", { class: "table-wrap fcs-bst-wrap" }, h("table", { class: "fcs-table fcs-bst" }, thead, body)));
      host.appendChild(h("p", { class: "fig-hint" }, "Click a value to open that sample and gate in the plot. MFI is the median of " + ctx.mfiLabel() + "; SD uses n \u2212 1 and needs two or more samples per condition. Percentages are per sample, so conditions are compared on replicates, not events."));
    }
    return { refresh };
  }

  XK.fcsStatsTable = { METRICS, build, summarize, mean, sd, medianIQR, toTSV, toCSV, groupedCSV, mount };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.fcsStatsTable;
})(typeof globalThis !== "undefined" ? globalThis : this);
