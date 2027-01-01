/* Figure Studio geometry for the FCS analyzer: pure helpers, no DOM.
 *
 * Three publication layouts (all sizes in CSS pixels at 96 dpi, so an SVG whose width attribute is
 * widthMm and whose viewBox is this width keeps 1 px = 1/96 in):
 *   strip  : the gating path as a wrapped row, All events -> parent -> ... -> target
 *   tree   : the gate hierarchy left to right, with elbow connectors from a parent to each child panel
 *   matrix : one panel per sample on a 1 x N or 2 x N grid (axes are locked by the caller)
 * plus the Marker (Fluorochrome) axis-label rule, panel letters, modal (peak = 100%) scaling and an
 * auto-generated figure legend that states only what the file and the settings on screen contain,
 * leaving [brackets] for what Xook cannot know (instrument, antibody clones, sample preparation).
 */
(function (root) {
  "use strict";
  const MM = 96 / 25.4;
  /** Print-width presets: millimetres of the final figure. */
  const WIDTHS = [
    { mm: 85, label: "85 mm single column", perRow: 2 },
    { mm: 115, label: "115 mm 1.5 column", perRow: 3 },
    { mm: 175, label: "175 mm full width", perRow: 4 },
  ];
  const widthPx = (mm) => Math.round(mm * MM * 100) / 100;
  const presetOf = (mm) => WIDTHS.find((w) => w.mm === mm) || WIDTHS[2];

  /** A, B, C ... Z, AA, AB ... */
  function panelLetter(i) {
    let n = Math.max(0, Math.floor(i)), s = "";
    do { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } while (n >= 0);
    return s;
  }

  /**
   * Axis label as "Marker (Fluorochrome)": the $PnS stain name is the marker and the detector name, with
   * its measurement suffix (-A, -H, -W) removed, the fluorochrome. Scatter and Time channels, and channels
   * without a distinct stain name, keep their detector name.
   */
  function axisLabel(ch) {
    if (!ch) return "";
    const name = String(ch.name || ""), stain = String(ch.stain || "").trim();
    const bare = name.replace(/[-_ ](A|H|W)$/i, "");
    if (!stain || stain === name || stain === bare) return name;
    return stain + " (" + bare + ")";
  }

  /** Peak-normalised (modal) histogram in percent: the tallest bin is 100. */
  function modal(hist) {
    const out = new Float64Array(hist.length);
    let max = 0;
    for (let i = 0; i < hist.length; i++) if (hist[i] > max) max = hist[i];
    if (max > 0) for (let i = 0; i < hist.length; i++) out[i] = (hist[i] / max) * 100;
    return out;
  }

  // ---------- grid layout ----------
  function gridLayout(n, cols, W, gap, aspect, extraTop, slots) {
    cols = Math.max(1, Math.min(cols, Math.max(1, n)));
    const rows = Math.max(1, Math.ceil(n / cols));
    // slots: how many columns the width is divided into (a strip of 2 panels at 175 mm still gets 4-column panels)
    const sl = Math.max(cols, slots || cols);
    const cellW = (W - gap * (sl - 1)) / sl, cellH = cellW * aspect + (extraTop || 0);
    const panels = [];
    for (let i = 0; i < n; i++) {
      const c = i % cols, r = Math.floor(i / cols);
      panels.push({ i, col: c, row: r, x: c * (cellW + gap), y: r * (cellH + gap), w: cellW, h: cellH });
    }
    return { width: W, height: rows * cellH + (rows - 1) * gap, cols, rows, cellW, cellH, gap, panels, connectors: [] };
  }

  /** Sequential strip: panels wrap by print width; arrows join consecutive panels on the same row. */
  function stripLayout(n, mm) {
    const L = gridLayout(n, presetOf(mm).perRow, widthPx(mm), 22, 1.04, 0, presetOf(mm).perRow);
    L.kind = "strip";
    for (let i = 0; i + 1 < n; i++) {
      const a = L.panels[i], b = L.panels[i + 1];
      if (a.row === b.row) L.connectors.push({ type: "arrow", x1: a.x + a.w + 1, x2: b.x - 1, y: a.y + a.h * 0.48 });
    }
    return L;
  }

  /** Synchronised matrix of samples: 1 x N or 2 x N. */
  /** opts.cols (1-6) fixes the column count, otherwise it follows from rows; opts.gap is the spacing in px (4-24). */
  function matrixLayout(n, rows, mm, opts) {
    opts = opts || {};
    rows = rows === 2 ? 2 : 1;
    const fixed = Math.round(Number(opts.cols)), cols = fixed >= 1 && fixed <= 6 ? fixed : Math.max(1, Math.ceil(n / rows));
    const gap = isFinite(Number(opts.gap)) && opts.gap !== "" ? Math.max(4, Math.min(24, Number(opts.gap))) : 8;
    const L = gridLayout(n, cols, widthPx(mm), gap, 1.1, 0);
    L.kind = "matrix";
    return L;
  }

  /**
   * Hierarchical tree. nodes: [{id, parent}] where parent is another node id or null. Depth is the column;
   * every leaf takes the next row and a parent sits level with its first child. Connectors are elbow paths
   * from the right edge of a parent to the left edge of each child.
   */
  function treeLayout(nodes, mm) {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const kids = new Map(nodes.map((n) => [n.id, []]));
    const roots = [];
    for (const n of nodes) { const p = n.parent && byId.has(n.parent) ? n.parent : null; if (p) kids.get(p).push(n.id); else roots.push(n.id); }
    const depth = new Map(), row = new Map();
    let next = 0, maxDepth = 0;
    const walk = (id, d) => {
      depth.set(id, d); if (d > maxDepth) maxDepth = d;
      const ks = kids.get(id);
      if (!ks.length) { row.set(id, next++); return; }
      ks.forEach((k) => walk(k, d + 1));
      row.set(id, row.get(ks[0]));
    };
    roots.forEach((r) => walk(r, 0));
    const cols = maxDepth + 1, rowsN = Math.max(1, next), W = widthPx(mm), gap = 16;
    const cellW = (W - gap * (cols - 1)) / cols, cellH = cellW * 1.04;
    const panels = nodes.map((n, i) => ({ i, id: n.id, col: depth.get(n.id), row: row.get(n.id), x: depth.get(n.id) * (cellW + gap), y: row.get(n.id) * (cellH + gap), w: cellW, h: cellH }));
    const at = new Map(panels.map((p) => [p.id, p]));
    const connectors = [];
    for (const n of nodes) {
      if (!n.parent || !at.has(n.parent)) continue;
      const a = at.get(n.parent), b = at.get(n.id);
      const x1 = a.x + a.w, y1 = a.y + a.h * 0.48, x2 = b.x, y2 = b.y + b.h * 0.48, xm = x1 + gap / 2;
      connectors.push({ type: "elbow", from: n.parent, to: n.id, d: "M" + x1.toFixed(1) + "," + y1.toFixed(1) + "H" + xm.toFixed(1) + "V" + y2.toFixed(1) + "H" + (x2 - 1).toFixed(1), arrow: { x: x2 - 1, y: y2 } });
    }
    return { kind: "tree", width: W, height: rowsN * cellH + (rowsN - 1) * gap, cols, rows: rowsN, cellW, cellH, gap, panels, connectors };
  }

  // ---------- gate hierarchy -> panels ----------
  const sameSpec = (a, b) => (!a && !b) || (a && b && a.kind === b.kind && ((a.kind !== "asinh" && a.kind !== "biex") || Math.abs(a.cof - b.cof) < 1e-9));
  const specKey = (s) => (s ? s.kind + (s.kind === "asinh" || s.kind === "biex" ? ":" + s.cof : "") : "-");

  /**
   * One panel shows one parent population with every gate drawn on it that shares its X, Y and axis scales
   * (the four gates of one quadrant cross are one panel). Boolean gates have no geometry and get no panel.
   * Returns [{id, parent (node id or null), parentGate (gate id or null), x, y, tx, ty, gateIds}].
   */
  function panelNodes(gates) {
    const nodes = [], key = new Map(), nodeOfGate = new Map();
    for (const g of gates) {
      if (!g || g.type === "bool") continue;
      const hist = g.type === "interval" || g.type === "time";
      const k = [g.parent || "", g.x, hist ? "" : g.y, specKey(g.tx), hist ? "" : specKey(g.ty)].join("|");
      let n = key.get(k);
      if (!n) { n = { id: "n" + (nodes.length + 1), parent: null, parentGate: g.parent || null, x: g.x, y: hist ? null : g.y, tx: g.tx || null, ty: hist ? null : g.ty || null, gateIds: [] }; key.set(k, n); nodes.push(n); }
      n.gateIds.push(g.id); nodeOfGate.set(g.id, n);
    }
    for (const n of nodes) { const pn = n.parentGate ? nodeOfGate.get(n.parentGate) : null; n.parent = pn ? pn.id : null; }
    return nodes;
  }

  /**
   * The gating path to show as a strip: the nodes from the root down to the one that holds the active gate,
   * then the first child node below it (the "target" analysis). With no active gate, the first root and its
   * first children are followed.
   */
  function stripNodes(gates, activeId) {
    const nodes = panelNodes(gates);
    if (!nodes.length) return [];
    const byGate = new Map();
    nodes.forEach((n) => n.gateIds.forEach((id) => byGate.set(id, n)));
    const byId = new Map(gates.map((g) => [g.id, g]));
    const path = [];
    const add = (n) => { if (n && !path.includes(n)) path.push(n); };
    if (activeId && byId.has(activeId)) {
      const chain = [];
      for (let g = byId.get(activeId), d = 0; g && d < 64; g = byId.get(g.parent), d++) chain.unshift(g);
      chain.forEach((g) => add(byGate.get(g.id)));
    } else add(nodes.find((n) => !n.parentGate) || nodes[0]);
    for (let d = 0; d < 32; d++) {
      const last = path[path.length - 1];
      const child = nodes.find((n) => n.parent === last.id && !path.includes(n));
      if (!child) break;
      path.push(child);
    }
    return path;
  }

  // ---------- legend ----------
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const nf = (n) => Number(n).toLocaleString("en-US");
  const pct = (v) => (isFinite(v) ? (v >= 99.995 ? "100" : v.toFixed(1)) + "%" : "n/a");
  const LAYOUT_TEXT = {
    strip: "Sequential gating strategy, from all events to the target population",
    tree: "Hierarchical gating tree; sibling gates branch from their parent population",
    matrix: "Synchronised sample matrix with identical axes, transforms and gates in every panel",
  };

  /**
   * MIFlowCyt-style figure legend and methods text from the facts on screen.
   * info: {layout, widthMm, samples:[{name, events, version}], transforms:[string], compensation:string,
   *        gates:[{name, parent, pctParent, events}], channels:[string], modal:bool, panels:int,
   *        stats:{pct:bool, median:bool}, software, url, mfiChannel}
   */
  function legend(info) {
    const samples = info.samples || [];
    const names = samples.map((s) => s.name).join(", ");
    const total = samples.reduce((a, s) => a + (s.events || 0), 0);
    const lines = [];
    lines.push("Figure legend. " + cap(LAYOUT_TEXT[info.layout] || "Flow cytometry figure") + " (" + info.panels + " panel" + (info.panels === 1 ? "" : "s") + ", " + info.widthMm + " mm wide). " +
      (samples.length ? "Sample" + (samples.length === 1 ? "" : "s") + ": " + names + " (" + nf(total) + " events in total). " : "") +
      (info.gates && info.gates.length ? "Gates: " + info.gates.map((g) => g.name + (g.parent ? " (of " + g.parent + ")" : "") + (isFinite(g.pctParent) ? ", " + pct(g.pctParent) + " of parent" : "")).join("; ") + ". " : "") +
      (info.modal ? "Histograms are normalised to their peak (modal, 100%). " : "") +
      "Axes: " + (info.channels && info.channels.length ? info.channels.join("; ") : "[channels]") + "; scales: " + ((info.transforms || []).join("; ") || "[scales]") + ".");
    const meth = [];
    meth.push("Methods. FCS files (ISAC FCS 2.0/3.0/3.1) were read and analysed in the browser with " + (info.software || "Xook (xook.uk)") + ". " +
      "Compensation: " + (info.compensation || "none applied") + ". " +
      "Gates were drawn by the operator on the events shown and are applied identically to every sample in the figure; percentages are of the parent population" + (info.stats && info.stats.median ? ", and Median is the median fluorescence intensity of the gated events on " + (info.mfiChannel || "[channel]") + " in linear units" : "") + ". " +
      "Axis scales change only how events are displayed; statistics use linear values. Plots show an even subsample of events for drawing, while counts and percentages use every event.");
    meth.push("Not recorded in the files and to be completed by the authors: [instrument and configuration], [fluorochrome-antibody conjugates and clones], [sample preparation and staining], [viability and controls], [acquisition date and operator]. This legend follows the information items of the MIFlowCyt standard where the files carry them; it does not by itself make a figure compliant.");
    return lines.concat(meth).join("\n\n");
  }

  /**
   * MIFlowCyt-style checklist and methods snippet (Lee et al. 2008) from the facts on screen. Every item carries its origin:
   * "file" (read from the FCS header), "xook" (a setting of this analysis) or "author" (the file cannot know it: bracketed).
   * info: {software, samples:[{name, events, version, cytometer, date}], channels:[{label, stain, kind, cof}],
   *        comp:{applied, source, size, note}, unmix:string|null, gates:[{name, kind, depth, pctParent}], cluster:null|{lines:[string]}}
   * Returns {items:[{section, item, value, origin}], text}. It lists what the analysis records; it does not make a study compliant.
   */
  function miflowcyt(info) {
    const items = [], add = (section, item, value, origin) => items.push({ section, item, value: String(value), origin });
    const samples = info.samples || [], chans = info.channels || [];
    const total = samples.reduce((a, s) => a + (s.events || 0), 0);
    const uniq = (arr) => arr.filter((v, i) => v && arr.indexOf(v) === i);
    const SA = "Sample and specimen", IN = "Instrument", AN = "Data analysis";
    add(SA, "Number of FCS files", samples.length + " (" + nf(total) + " events in total)", "file");
    add(SA, "File names", samples.map((s) => s.name).join(", ") || "none", "file");
    add(SA, "Specimen, treatment, staining protocol, viability dye", "[to be completed by the authors]", "author");
    add(SA, "Fluorochrome-antibody conjugates and clones", "[to be completed by the authors]", "author");
    const cyts = uniq(samples.map((s) => s.cytometer)), dates = uniq(samples.map((s) => s.date));
    add(IN, "Cytometer recorded in the file", cyts.join(", ") || "[not recorded in the file]", cyts.length ? "file" : "author");
    add(IN, "FCS version", uniq(samples.map((s) => s.version)).join(", ") || "[unknown]", "file");
    add(IN, "Acquisition date", dates.join(", ") || "[not recorded in the file]", dates.length ? "file" : "author");
    add(IN, "Detector channels", chans.length ? chans.map((c) => c.label + (c.stain && c.stain !== c.label ? " [" + c.stain + "]" : "")).join("; ") : "[none]", "file");
    add(IN, "Instrument configuration (lasers, filters, voltages, quality control)", "[to be completed by the authors]", "author");
    const cmp = info.comp || {};
    const compTxt = info.unmix ? info.unmix : cmp.applied ? (cmp.source || "matrix applied") + (cmp.size ? " (" + cmp.size + " channels)" : "") + (cmp.note ? "; " + cmp.note : "") : "none applied (raw detector values)";
    add(AN, "Compensation", compTxt, "xook");
    const asin = chans.filter((c) => c.kind === "asinh"), other = chans.filter((c) => c.kind !== "asinh");
    add(AN, "Transformation (display and gating)", chans.length ? (asin.length ? "asinh(x / cofactor): " + asin.map((c) => c.label + " " + c.cof).join(", ") : "no listed channel uses asinh") + (other.length ? "; other channels: " + other.map((c) => c.label + " " + c.kind).join(", ") : "") : "[no channels]", "xook");
    const gates = info.gates || [];
    add(AN, "Gating hierarchy", gates.length ? gates.map((g) => "  ".repeat(g.depth || 0) + "- " + g.name + " (" + g.kind + (isFinite(g.pctParent) ? ", " + pct(g.pctParent) + " of parent" : "") + ")").join("\n") : "none defined", "xook");
    add(AN, "Clustering and dimension reduction", info.cluster ? info.cluster.lines.join(" ") : "not used", "xook");
    add(AN, "Software", (info.software || "Xook (xook.uk)") + "; the analysis ran in the browser and no data left the device", "xook");
    const sec = (name) => name + "\n" + items.filter((i) => i.section === name).map((i) => "  " + i.item + ": " + i.value.replace(/\n/g, "\n    ") + (i.origin === "file" ? "  [from file]" : "")).join("\n");
    const methods = "Methods snippet. " + samples.length + " FCS file" + (samples.length === 1 ? "" : "s") + " (" + nf(total) + " events) were analysed with " + (info.software || "Xook (xook.uk)") + ". "
      + (info.unmix || cmp.applied ? "Compensation: " + compTxt + ". " : "No compensation was applied. ")
      + (asin.length ? "Fluorescence channels were displayed on an asinh scale (cofactors above); statistics use linear values. " : "")
      + (gates.length ? "Populations were defined by a hierarchy of " + gates.length + " gate" + (gates.length === 1 ? "" : "s") + " drawn by the operator (above). " : "")
      + (info.cluster ? info.cluster.lines.join(" ") + " " : "")
      + "Items in square brackets are not recorded in the files and must be completed by the authors. This summary lists the MIFlowCyt items the analysis can report; it does not by itself make a study compliant.";
    const text = ["MIFlowCyt-style summary (items follow Lee et al. 2008, Cytometry A 73:926-930)", "", sec(SA), sec(IN), sec(AN), "", methods, "",
      "Reference: Lee, J. A. et al. MIFlowCyt: the minimum information about a flow cytometry experiment. Cytometry A 73, 926-930 (2008). doi:10.1002/cyto.a.20623"].join("\n");
    return { items, text };
  }

  const api = { MM, WIDTHS, widthPx, presetOf, panelLetter, axisLabel, modal, gridLayout, stripLayout, matrixLayout, treeLayout, panelNodes, stripNodes, sameSpec, specKey, legend, miflowcyt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  const XK = (root && root.XK) || (root.XK = {});
  XK.fcsFigure = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
