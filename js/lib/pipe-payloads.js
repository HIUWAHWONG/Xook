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
    let conc = num(o && o.conc);
    // A concentration given in another unit (\u00b5g/\u00b5L, ng/mL...) is converted to ng/\u00b5L here, never passed on as is.
    if (conc !== null && o.concUnit && XK.pipeUnits) conc = XK.pipeUnits.toCanonical("massconc", conc, o.concUnit);
    if (!(conc > 0)) return null;
    const length = num(o.length);
    return { conc, length: length > 0 ? length : null, kind: ["dsDNA", "ssDNA", "RNA"].includes(o.kind) ? o.kind : "dsDNA",
      units: { conc: "ng/\u00b5L", length: "bp" } };
  }
  /** Ligation takes the concentration as the insert stock and the length as the insert length. */
  function ligationFill(p) {
    // A primer pair from the primer designer carries the amplicon length only: that is the insert length.
    if (p && p.kind === "primer-pair" && p.bp > 0) return { insConc: "", insLen: fmt(p.bp) };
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

  // ---- fcs-viewer -> barplot ----
  /**
   * Gate statistics for the bar plot. rows: [{sample, gate, pctParent, pctTotal}] as the FCS workbench reports them;
   * metric "pctParent" | "pctTotal"; gates: the gate names to send. The unit (%) is declared, never implied.
   */
  function fromGateStats(rows, metric, gates) {
    const key = metric === "pctTotal" ? "pctTotal" : "pctParent";
    const samples = [], genes = [], fold = {};
    for (const r of rows || []) {
      if (!r || r.gate === "All events" || !isFinite(r[key])) continue;
      if (gates && gates.length && !gates.includes(r.gate)) continue;
      if (!samples.includes(r.sample)) samples.push(r.sample);
      if (!genes.includes(r.gate)) genes.push(r.gate);
      (fold[r.gate] = fold[r.gate] || {})[r.sample] = r[key];
    }
    if (!samples.length || !genes.length) return null;
    return { kind: "gate-stats", samples, genes, fold, metric: key, calibrator: "",
      yLabel: key === "pctTotal" ? "% of total events" : "% of parent gate", units: { fold: "%" } };
  }


  // ---- fcs-viewer model fits -> barplot / stat-test ----
  /**
   * Values of a cell cycle or proliferation fit for the bar plot. rows: [{sample, values:{label: number}}];
   * spec: {labels, yLabel, unit, metric}. One bar group per sample and series per label; the unit is declared.
   */
  function fromFitStats(rows, spec) {
    spec = spec || {};
    const samples = [], genes = [], fold = {};
    for (const r of rows || []) for (const l of spec.labels || []) {
      const v = r && r.values ? r.values[l] : NaN;
      if (!isFinite(v)) continue;
      if (!samples.includes(r.sample)) samples.push(r.sample);
      if (!genes.includes(l)) genes.push(l);
      (fold[l] = fold[l] || {})[r.sample] = v;
    }
    if (!samples.length || !genes.length) return null;
    return { kind: "fit-stats", samples, genes, fold, metric: spec.metric || "fit", calibrator: "", yLabel: spec.yLabel || "Value", units: { fold: spec.unit || "none" } };
  }
  /**
   * Fitted values as test datasets, one per label; tubes whose names end in a number are pooled into groups.
   * defs: [{label, yLabel, unit}].
   */
  function fromFitGroups(rows, defs) {
    const datasets = [];
    let pooled = false;
    for (const d of defs || []) {
      const g = groupReplicates((rows || []).map((r) => ({ name: r.sample, value: r.values ? r.values[d.label] : NaN })));
      if (!g) continue;
      pooled = pooled || g.pooled;
      datasets.push({ label: d.label, yLabel: d.yLabel, unit: d.unit, groups: g.groups });
    }
    return fromGroupDatasets(datasets, { pooled, note: "Each tube is one replicate of a model fit; tubes whose names end in a number are pooled into one group. The values are model estimates, not direct counts." });
  }

  // ---- replicate values -> stat-test ----
  // A trailing number marks a replicate: "Ctrl_1", "Ctrl 2", "Ctrl-3", "Ctrl4" and "Ctrl rep 5" all belong to group "Ctrl".
  const REP_SUFFIX = /^(.*?[^\s_\-.\d])[\s_\-.]*(?:rep(?:licate)?[\s_\-.]*)?\d+$/i;
  /** The group name of a sample name: its trailing replicate number removed. A name without one is its own group. */
  function groupNameOf(name) {
    const n = clean(name), m = REP_SUFFIX.exec(n);
    return m ? m[1].trim() : n;
  }
  /**
   * items: [{name, value}] with one value per sample. Samples whose names differ only by a trailing number are
   * pooled into one group. Returns {groups:[{name, values, samples}], pooled} or null when fewer than two groups
   * result or no group has two values (a test needs replicates).
   */
  function groupReplicates(items) {
    const groups = [], at = {};
    for (const it of items || []) {
      if (!it || !isFinite(it.value)) continue;
      const g = groupNameOf(it.name);
      if (at[g] === undefined) { at[g] = groups.length; groups.push({ name: g, values: [], samples: [] }); }
      groups[at[g]].values.push(it.value);
      groups[at[g]].samples.push(clean(it.name));
    }
    if (groups.length < 2 || !groups.some((g) => g.values.length >= 2)) return null;
    return { groups, pooled: groups.some((g) => g.samples.some((x) => x !== g.name)) };
  }
  /** Wrap datasets [{label, yLabel, unit, groups:[{name, values}], note}] as one group-values payload; datasets that cannot be tested are dropped. */
  function fromGroupDatasets(datasets, meta) {
    const ds = (datasets || []).map((d) => ({ label: clean(d.label), yLabel: clean(d.yLabel), unit: clean(d.unit), note: clean(d.note),
      groups: (d.groups || []).map((g) => ({ name: clean(g.name), values: (g.values || []).filter((v) => isFinite(v)) })).filter((g) => g.values.length) }))
      .filter((d) => d.groups.length >= 2 && d.groups.some((g) => g.values.length >= 2));
    return ds.length ? { kind: "group-values", datasets: ds, pooled: !!(meta && meta.pooled), note: clean(meta && meta.note) } : null;
  }
  /** Evenly thin a list of numbers to at most `max` values (keeps order, drops non-finite values). */
  function thin(values, max) {
    const v = (values || []).filter((x) => isFinite(x));
    if (v.length <= max) return v;
    const out = [], step = v.length / max;
    for (let i = 0; i < max; i++) out.push(v[Math.floor(i * step)]);
    return out;
  }
  /**
   * Event-level or well-level values of one channel, one group per tube or well name, for the ROC analyzer (and the
   * Stat Test). items: [{name, values}]. Each group is thinned to `max` values (default 2000) so the packet stays small;
   * the note says so. meta: {label, yLabel, unit, note}.
   */
  function fromValueGroups(items, meta) {
    meta = meta || {};
    const max = meta.max || 2000;
    let thinned = false;
    const groups = (items || []).map((it) => {
      const all = (it.values || []).filter((x) => isFinite(x)), vals = thin(all, max);
      if (vals.length < all.length) thinned = true;
      return { name: it.name, values: vals };
    }).filter((g) => g.values.length);
    const note = [clean(meta.note), thinned ? "Each group was thinned evenly to at most " + max + " values." : ""].filter(Boolean).join(" ");
    return fromGroupDatasets([{ label: meta.label || "Values", yLabel: meta.yLabel || "", unit: meta.unit || "", groups }], { pooled: false, note });
  }
  /**
   * The Active Tubes selected in the drawer as one test dataset. Each tube is one replicate; names that end in a
   * number (Ctrl_1, Ctrl_2, Treated_1) are pooled into one group. Returns {payload} or {error} (a sentence for the toast).
   */
  function fromTubes(tubes) {
    const items = [], units = [];
    let skipped = 0;
    for (const t of tubes || []) {
      const v = parseFloat(t && t.value);
      if (!isFinite(v)) { skipped++; continue; }
      items.push({ name: t.name, value: v });
      const u = String(t.unit || "").trim(), k = XK.tubes ? XK.tubes.normUnit(u) : u.toLowerCase();
      if (!units.some((x) => x.k === k)) units.push({ k, u });
    }
    if (items.length < 2) return { error: "Select at least two tubes that hold a number." };
    if (units.length > 1) return { error: "The selected tubes use different units (" + units.map((x) => x.u || "no unit").join(", ") + "). Select tubes that share one unit." };
    const g = groupReplicates(items);
    if (!g) return { error: "Name the tubes with replicate numbers (Ctrl_1, Ctrl_2, Treated_1, Treated_2) so they fall into at least two groups, one with two or more values. Click a tube name to rename it." };
    const unit = units[0].u;
    const payload = fromGroupDatasets([{ label: "Active Tubes", yLabel: unit ? "Value (" + unit + ")" : "Value", unit, groups: g.groups }],
      { pooled: g.pooled, note: "Each selected tube is one replicate; tubes whose names end in a number are pooled into one group." + (skipped ? " " + skipped + " tube" + (skipped === 1 ? "" : "s") + " without a number " + (skipped === 1 ? "was" : "were") + " left out." : "") });
    return payload ? { payload } : { error: "These tubes cannot form groups with replicates." };
  }
  /** Matrix for a data table: a header row of group names, then one row per replicate position. */
  function groupsMatrix(dataset) {
    if (!dataset || !dataset.groups || !dataset.groups.length) return null;
    const rows = Math.max.apply(null, dataset.groups.map((g) => g.values.length));
    const out = [dataset.groups.map((g) => clean(g.name))];
    for (let i = 0; i < rows; i++) out.push(dataset.groups.map((g) => (i < g.values.length ? fmt(g.values[i]) : "")));
    return out;
  }
  /** Gate statistics as test datasets: one per gate and value. rows: FCS batch rows; metric choices: pctParent, median, mean. */
  function fromGateGroups(rows, opts) {
    opts = opts || {};
    const gates = [];
    for (const r of rows || []) if (r && r.gate !== "All events" && r.ok !== false && !gates.includes(r.gate)) gates.push(r.gate);
    const defs = [["pctParent", "% of parent", "%"], ["median", "Median " + (opts.channel || "MFI"), "a.u."], ["mean", "Mean " + (opts.channel || "MFI"), "a.u."]];
    const datasets = [], pooledAny = [];
    for (const gate of gates) for (const [key, label, unit] of defs) {
      if (key !== "pctParent" && !opts.channel) continue;
      const g = groupReplicates(rows.filter((r) => r.gate === gate && r.ok !== false).map((r) => ({ name: r.sample, value: r[key] })));
      if (!g) continue;
      if (g.pooled) pooledAny.push(1);
      datasets.push({ label: gate + " \u2013 " + label, yLabel: gate + ", " + label.toLowerCase().replace(/^median /, "median ") + (unit === "%" ? "" : " (a.u.)"), unit, groups: g.groups });
    }
    return fromGroupDatasets(datasets, { pooled: pooledAny.length > 0, note: "Each tube is one replicate; tubes whose names end in a number are pooled into one group." });
  }
  /** Per-sample dCt of each target gene as test datasets (not the fold change, which depends on the calibrator sample). */
  function fromQpcrGroups(rows) {
    const genes = [];
    for (const r of rows || []) if (r && isFinite(r.dCt) && !genes.includes(r.gene)) genes.push(r.gene);
    const datasets = [];
    let pooled = false;
    for (const gene of genes) {
      const g = groupReplicates(rows.filter((r) => r.gene === gene && isFinite(r.dCt)).map((r) => ({ name: r.sample, value: r.dCt })));
      if (!g) continue;
      pooled = pooled || g.pooled;
      datasets.push({ label: gene + " \u2013 \u0394Ct", yLabel: "\u0394Ct (" + gene + ", lower = higher expression)", unit: "cycles", groups: g.groups });
    }
    return fromGroupDatasets(datasets, { pooled, note: "Tested on \u0394Ct, which does not depend on the calibrator sample. Each sample name is one biological replicate; names ending in a number are pooled into one group. Technical replicate wells were already averaged." });
  }
  /** Replicate wells that share a name on a plate: one group per name. wells: [{label, signal, conc}]. */
  function fromWellGroups(wells, unit) {
    const order = [], by = {};
    for (const w of wells || []) { if (!w || !w.label) continue; if (!by[w.label]) { by[w.label] = { name: w.label, signal: [], conc: [] }; order.push(w.label); }
      if (isFinite(w.signal)) by[w.label].signal.push(w.signal); if (isFinite(w.conc)) by[w.label].conc.push(w.conc); }
    const datasets = [{ label: "Blank-subtracted signal", yLabel: "Signal (blank-subtracted)", unit: "a.u.", groups: order.map((k) => ({ name: k, values: by[k].signal })) }];
    if (order.some((k) => by[k].conc.length)) datasets.push({ label: "Concentration" + (unit ? " (" + unit + ")" : ""), yLabel: "Concentration" + (unit ? " (" + unit + ")" : ""),
      unit: clean(unit), groups: order.map((k) => ({ name: k, values: by[k].conc })) });
    return fromGroupDatasets(datasets, { pooled: false, note: "Replicate wells that share a name are one group." });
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

  // ---- plate-reader-parser -> doseresponse ----
  const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const sdOf = (xs) => {
    if (xs.length < 2) return null;
    const m = meanOf(xs);
    return Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / (xs.length - 1));
  };
  /**
   * Express blanked readings as % of a control group: value / mean(control) x 100 for every replicate.
   * groups: [{label, values}] of blanked readings. Returns {control, controlMean, groups:[{label, values, mean, sd, n}]},
   * or null when the control is missing or its mean is not above zero (no meaningful baseline).
   */
  function normalizeToControl(groups, controlLabel) {
    const ctrl = (groups || []).find((g) => g.label === controlLabel);
    if (!ctrl || !ctrl.values.length) return null;
    const controlMean = meanOf(ctrl.values);
    if (!(controlMean > 0)) return null;
    return { control: controlLabel, controlMean, groups: groups.map((g) => {
      const values = g.values.map((v) => (v / controlMean) * 100);
      return { label: g.label, values, mean: meanOf(values), sd: sdOf(values), n: values.length };
    }) };
  }
  /** Normalized groups whose label is a dose (a number, control excluded) become one dose-response payload. */
  function fromViability(norm) {
    if (!norm) return null;
    const rows = norm.groups.filter((g) => g.label !== norm.control && g.label.trim() !== "" && isFinite(Number(g.label)))
      .map((g) => ({ dose: Number(g.label), ys: g.values.filter((v) => isFinite(v)) })).filter((r) => r.ys.length);
    return rows.length >= 3 ? { control: norm.control, rows } : null;
  }
  /** Dose-response grid text: a dose column and one response column; a replicate sits on its own row. */
  function doseresponseFill(p) {
    // The 96-Well Assay Suite sends the whole table: a dose column and one column of percentages per compound.
    if (p && p.kind === "assay-grid" && typeof p.text === "string" && p.text.indexOf("\n") > 0) {
      return { data: p.text, yLabel: p.yLabel, xLabel: "Dose" + (p.unit ? " (" + p.unit + ")" : ""),
        note: (p.compounds || []).length + " compound" + ((p.compounds || []).length === 1 ? "" : "s") + ", " + p.doses + " doses, as percent of the vehicle control." };
    }
    if (!p || !p.rows || !p.rows.length) return null;
    const lines = ["Dose\tViability (% of control)"];
    for (const r of p.rows.slice().sort((a, b) => a.dose - b.dose)) for (const y of r.ys) lines.push(fmt(r.dose) + "\t" + fmt(y));
    return { data: lines.join("\n"), yLabel: "Viability (% of " + clean(p.control) + ")", note: p.rows.length + " doses, normalized to " + clean(p.control) + "." };
  }


  // ---- gibson / restriction -> cloning-sim ----
  const dna = (v) => String(v == null ? "" : v).toUpperCase().replace(/[^ACGT]/g, "");
  /** Gibson primer inputs: the opened vector (downstream flank first, upstream flank last) and the arm-flanked insert. */
  function fromGibson(up, ins, dn, ol) {
    up = dna(up); ins = dna(ins); dn = dna(dn);
    const k = Math.max(0, Math.min(ol | 0, up.length, dn.length));
    if (!ins || k < 12) return null;
    return { kind: "seamless", vector: dn + up, fragments: [{ name: "Insert (Gibson primers)", seq: up.slice(-k) + ins + dn.slice(0, k) }],
      note: "Only the flanks of the vector were known, so paste your full linearised backbone to replace them." };
  }
  /** A plasmid sequence and the first two enzymes that cut it once, to use as the vector. */
  function fromRestriction(seq, enzymes) {
    seq = dna(seq);
    if (seq.length < 20) return null;
    return { kind: "restriction", vector: seq, enzymes: (enzymes || []).slice(0, 2).map(String), note: "Add the insert carrying the same two sites." };
  }
  /** What cloning-sim needs, or null: {kind, vector, fragments[], enzymes[], note}. */
  function cloningFill(p) {
    if (!p || typeof p !== "object") return null;
    const vector = dna(p.vector);
    if (!vector || (p.kind !== "seamless" && p.kind !== "restriction")) return null;
    const fragments = (Array.isArray(p.fragments) ? p.fragments : []).slice(0, 3)
      .map((f, i) => ({ name: clean(f && f.name) || "Insert " + (i + 1), seq: dna(f && f.seq) })).filter((f) => f.seq);
    return { kind: p.kind, vector, fragments, enzymes: Array.isArray(p.enzymes) ? p.enzymes.slice(0, 2).map(String) : [], note: clean(p.note) };
  }

  // ---- primer-designer -> gel simulator: the expected amplicon as one band ----
  /** The amplicon length (bp) of a primer-pair payload, or null. */
  function ampliconFill(p) {
    return p && p.kind === "primer-pair" && p.bp > 0 ? { bp: Math.round(p.bp), note: "expected amplicon " + fmt(p.bp) + " bp" } : null;
  }

  // ---- cell count & seeding -> plate map designer ----
  /** A seeding plan: cells per well, number of wells, volume per well (uL) and the suspension density (cells/mL). */
  function fromSeeding(o) {
    if (!o || !(o.cellsPerWell > 0) || !(o.wells >= 1)) return null;
    const out = { kind: "cell-seeding", cellsPerWell: o.cellsPerWell, wells: Math.floor(o.wells),
      volumeUl: num(o.volumeUl) > 0 ? o.volumeUl : null, cellsPerMl: num(o.cellsPerMl) > 0 ? o.cellsPerMl : null,
      units: { volumeUl: { dim: "volume", unit: "\u00b5L" } } };
    return out;
  }
  /** What the plate map shows for a seeding plan: wells to fill and a one-line description. */
  function seedingFill(p) {
    if (!p || p.kind !== "cell-seeding" || !(p.wells >= 1)) return null;
    return { wells: p.wells, note: fmt(p.cellsPerWell) + " cells per well in " + p.wells + " well" + (p.wells === 1 ? "" : "s")
      + (p.volumeUl > 0 ? ", " + fmt(p.volumeUl) + " \u00b5L each" : "") };
  }

  // ---- plate map designer -> dose-response ----
  /** The distinct doses of the sample and positive-control wells, in uM, ascending. Wells with no or an unknown unit are skipped. */
  function fromPlateDoses(plate, fallbackUnit) {
    const seen = {}, doses = [];
    const wells = plate && plate.wells ? plate.wells : {};
    for (const k of Object.keys(wells)) {
      const w = wells[k];
      if (!w || !(w.conc > 0) || w.kind === "blank" || w.kind === "negative") continue;
      const uM = XK.pipeUnits ? XK.pipeUnits.toCanonical("molar", w.conc, w.unit || fallbackUnit || "\u00b5M") : null;
      if (uM === null || !(uM > 0)) continue;
      const key = String(+uM.toPrecision(6));
      if (!seen[key]) { seen[key] = true; doses.push(+key); }
    }
    doses.sort((a, b) => a - b);
    return doses.length >= 3 ? { kind: "dose-series", doses, units: { doses: "\u00b5M" } } : null;
  }
  /** Dose-response grid text with the doses filled in and the response column left for the plate reader numbers. */
  function doseSeriesFill(p) {
    if (!p || p.kind !== "dose-series" || !Array.isArray(p.doses) || p.doses.length < 3) return null;
    const lines = ["Dose\tResponse (% of control)"].concat(p.doses.map((d) => fmt(d) + "\t"));
    return { data: lines.join("\n"), note: p.doses.length + " doses from the plate map. Enter the responses." };
  }

  // ---- primer designer -> PCR mix -> thermocycler builder: annealing temperature and amplicon size ----
  /** Suggested annealing temperature of a primer pair (lower Tm minus 5 \u00b0C, kept between 40 and 72, the rule the thermocycler builder uses), or null. */
  function pairTa(p) {
    const tms = p ? [num(p.tmF), num(p.tmR)].filter((x) => x !== null) : [];
    return tms.length ? Math.min(Math.max(Math.round((Math.min.apply(null, tms) - 5) * 10) / 10, 40), 72) : null;
  }
  /** The PCR conditions of a PCR mix: Ta (\u00b0C), amplicon size (bp) and the reaction volume (\u00b5L). Null when neither Ta nor the size is a positive number. */
  function fromPcrConditions(o) {
    const ta = num(o && o.ta), bp = num(o && o.bp), vol = num(o && o.rxnVolume);
    if (!(ta > 0) && !(bp > 0)) return null;
    const out = { kind: "pcr-conditions", ta_c: ta > 0 ? ta : null, bp: bp > 0 ? Math.round(bp) : null, rxn_volume_ul: vol > 0 ? vol : null, units: {} };
    if (out.ta_c !== null) out.units.ta_c = { dim: "temp", unit: "\u00b0C" };
    if (out.bp !== null) out.units.bp = { dim: "length", unit: "bp" };
    if (out.rxn_volume_ul !== null) out.units.rxn_volume_ul = { dim: "volume", unit: "\u00b5L" };
    return out;
  }
  /** What a receiving tool takes from a primer-pair or pcr-conditions packet: {ta, bp, rxnVolume} (each null when absent), or null for any other packet. */
  function pcrFill(p) {
    if (!p || typeof p !== "object") return null;
    if (p.kind === "primer-pair") { const ta = pairTa(p); return ta === null && !(num(p.bp) > 0) ? null : { ta, bp: num(p.bp) > 0 ? Math.round(p.bp) : null, rxnVolume: null }; }
    if (p.kind === "pcr-conditions") return { ta: num(p.ta_c) > 0 ? num(p.ta_c) : null, bp: num(p.bp) > 0 ? Math.round(p.bp) : null, rxnVolume: num(p.rxn_volume_ul) > 0 ? num(p.rxn_volume_ul) : null };
    return null;
  }

  // ---- plate reader analyzer -> protein assay & Western loading ----
  /**
   * The interpolated sample concentrations of a plate reader result as {sample_name, conc_ug_ul}. `unit` is the analyzer's concentration
   * unit; it must be a mass concentration Xook can convert (ug/mL, mg/mL, ng/uL ...), or nothing is sent. Wells outside the standard
   * curve (no concentration) are left out and counted in `skipped`. Returns null when no sample has a concentration or the unit is unknown.
   */
  function fromPlateSamples(result, unit) {
    const U = XK.pipeUnits;
    if (!result || !Array.isArray(result.samples) || !U) return null;
    const conv = (c) => { const ng = U.toCanonical("massconc", c, unit); return ng === null ? null : ng / 1000; };   // ng/uL -> ug/uL
    const samples = [];
    let skipped = 0;
    for (const s of result.samples) {
      const c = s && num(s.conc);
      if (c === null || c === undefined) { skipped++; continue; }
      const v = conv(c);
      if (v === null) return null;
      samples.push({ sample_name: clean(s.label) || "Sample " + (samples.length + 1), conc_ug_ul: Math.round(v * 1e9) / 1e9, n: s.n || 1 });
    }
    return samples.length ? { kind: "protein-samples", samples, skipped, source_unit: String(unit || ""), units: { conc_ug_ul: "\u00b5g/\u00b5L" } } : null;
  }

  /** Attach unit declarations to a payload so XK.sendTo can normalise it: specs maps a field to {dim, unit}. Fields that are absent are dropped. */
  function withUnits(payload, specs) {
    if (!payload || typeof payload !== "object") return payload;
    const units = Object.assign({}, payload.units);
    for (const k of Object.keys(specs || {})) if (payload[k] !== undefined && payload[k] !== null) units[k] = specs[k];
    return Object.assign({}, payload, { units });
  }

  // ---- serial-dilution / plate / pcr-mix -> liquid-handler ----
  // The liquid handler reads two tables; these are their headers (the lib keeps the same two lists).
  const LH_SOURCES = ["ID", "Reagent", "Tube", "Position", "Volume_uL", "Conc", "DMSO_pct", "Liquid_Class"];
  const LH_TRANSFERS = ["Source", "Dest", "Volume_uL"];
  const LH_DEAD = { "1.5 mL": 15, "15 mL": 100 };
  const lhTable = (head, rows) => [head].concat(rows).map((r) => r.join("\t")).join("\n");
  const lhTube = (fill) => (fill > 1500 ? "15 mL" : "1.5 mL");
  const lhFill = (taken) => Math.ceil(taken * 1.1 + LH_DEAD["1.5 mL"]);
  /** The first n wells of a 96-well plate, row by row, as the shortest list of row ranges ("A1:A12, B1:B5"). */
  function lhRanges(n) {
    const rows = "ABCDEFGH", out = [];
    let left = Math.max(0, Math.min(96, Math.floor(n)));
    for (let r = 0; left > 0 && r < 8; r++) {
      const k = Math.min(12, left);
      out.push(k === 1 ? rows[r] + "1" : rows[r] + "1:" + rows[r] + k);
      left -= k;
    }
    return out.join(", ");
  }

  /** How many wells a token such as "A1" or "A1:A6" or "A1:C6" names. */
  function lhWellCount(tok) {
    const m = /^([A-P])(\d+)(?::([A-P])(\d+))?$/i.exec(tok);
    if (!m) return 0;
    if (!m[3]) return 1;
    return (Math.abs(m[3].toUpperCase().charCodeAt(0) - m[1].toUpperCase().charCodeAt(0)) + 1) * (Math.abs(+m[4] - +m[2]) + 1);
  }
  /** A series made in the first row of a plate: stock concentration, unit label, fold per step, steps, well volume in uL. */
  function fromSerialDilution(o) {
    if (!o || !(o.stock > 0) || !(o.factor > 1) || !(o.steps >= 1 && o.steps <= 12) || !(o.volumeUl > 0)) return null;
    return { kind: "serial-dilution", stock: o.stock, unit: clean(o.unit) || "", factor: o.factor, steps: Math.floor(o.steps), volumeUl: o.volumeUl,
      units: { volumeUl: { dim: "volume", unit: "\u00b5L" } } };
  }
  /** A layout of a 96-well plate: every named group becomes one source tube. Other formats are not carried across. */
  function fromPlateLayout(layout, format) {
    if (+format !== 96 || !layout) return null;
    const groups = [], idx = {};
    const rows = "ABCDEFGH";
    for (const r of rows) for (let c = 1; c <= 12; c++) {
      const w = layout[r + c];
      if (!w) continue;
      const name = clean(w.name) || clean(w.type);
      const key = (w.type || "") + "|" + name;
      if (idx[key] === undefined) { idx[key] = groups.length; groups.push({ name, type: w.type || "sample", wells: [] }); }
      groups[idx[key]].wells.push(r + c);
    }
    return groups.length ? { kind: "plate", groups } : null;
  }
  /** A master mix: reactions, extra %, and the volume of each component per reaction in uL. */
  function fromMasterMix(o) {
    const comps = ((o && o.components) || []).filter((c) => c && num(c.perRxn) > 0).map((c) => ({ name: clean(c.name) || "Component", perRxn: c.perRxn }));
    if (!comps.length || !(o.reactions >= 1 && o.reactions <= 96)) return null;
    return { kind: "pcr-mix", reactions: Math.floor(o.reactions), extraPct: num(o.extraPct) > 0 ? o.extraPct : 0, components: comps,
      rxnVolumeUl: num(o.rxnVolume) > 0 ? o.rxnVolume : null, units: { rxnVolumeUl: { dim: "volume", unit: "\u00b5L" } } };
  }

  /** Turn any of the three payloads into the two tables of the liquid handler, or null. */
  function liquidHandlerFill(p) {
    if (!p || typeof p !== "object") return null;
    if (p.kind === "serial-dilution") {
      const n = p.steps, vol = p.volumeUl > 200 ? 100 : p.volumeUl, take = vol / p.factor;
      const diluent = vol - take;
      const src = [["STOCK", "Stock", "1.5 mL", "", String(lhFill(take)), fmt(p.stock), "0"],
        ["DIL", "Diluent", lhTube(diluent * n + 100), "", String(Math.ceil(diluent * n * 1.1 + 100)), "", "0"]];
      const tr = [["DIL", "A1:A" + n, fmt(diluent)], ["STOCK", "A1", fmt(take)]];
      for (let i = 1; i < n; i++) tr.push(["plate:A" + i, "A" + (i + 1), fmt(take)]);
      return { sources: lhTable(LH_SOURCES, src), transfers: lhTable(LH_TRANSFERS, tr), concUnit: clean(p.unit) || "units",
        note: "A " + fmt(p.factor) + "-fold series in row A of the plate, " + fmt(vol) + " uL per well." };
    }
    if (p.kind === "plate") {
      if (!p.groups || !p.groups.length || p.groups.length > 24) return null;
      const per = 100;
      const src = [], tr = [];
      p.groups.forEach((g, i) => {
        const id = "S" + (i + 1), taken = g.wells.length * per;
        // A blank, negative or no-template well is a diluent; anything else is tracked as its own reagent.
        const neutral = ["blank", "negative", "ntc"].includes(g.type);
        src.push([id, g.name, lhTube(taken + 100), "", String(Math.ceil(taken * 1.1 + 15)), neutral ? "" : "1", "0"]);
        tr.push([id, g.wells.join(", "), String(per)]);
      });
      return { sources: lhTable(LH_SOURCES, src), transfers: lhTable(LH_TRANSFERS, tr), concUnit: "x", note: "One source tube per labelled group, " + per + " uL per well." };
    }
    if (p.kind === "plate-map") {
      if (!Array.isArray(p.sources) || !p.sources.length || p.sources.length > 24) return null;
      const src = [], tr = [];
      p.sources.forEach((s, i) => {
        const id = "S" + (i + 1), taken = (s.transfers || []).reduce((a, t) => a + t.volUl * String(t.wells).split(/[,\s]+/).filter(Boolean).reduce((n, tok) => n + lhWellCount(tok), 0), 0);
        if (!(taken > 0)) return;
        // A blank or a negative control is a diluent; anything else is tracked as its own reagent, so the tip changes between them.
        const neutral = s.kind === "blank" || s.kind === "negative";
        src.push([id, clean(s.reagent) || id, lhTube(taken + 100), "", String(Math.ceil(taken * 1.1 + LH_DEAD["1.5 mL"])), neutral ? "" : fmt(num(s.conc) > 0 ? s.conc : 1), "0"]);
        (s.transfers || []).forEach((t) => tr.push([id, t.wells, fmt(t.volUl)]));
      });
      return src.length ? { sources: lhTable(LH_SOURCES, src), transfers: lhTable(LH_TRANSFERS, tr), concUnit: clean(p.unit) || "x",
        note: "One source tube per solution on the plate map, with the dead-volume overage added." } : null;
    }
    if (p.kind === "pcr-mix") {
      const wells = lhRanges(p.reactions), mult = 1 + (p.extraPct || 0) / 100;
      const src = [], tr = [];
      p.components.forEach((c, i) => {
        const id = "C" + (i + 1), taken = c.perRxn * p.reactions * mult;
        // Water is a diluent; every other component is its own reagent, so the tip changes between them.
        const water = /^(nuclease[- ]free )?(water|h2o|ddh2o)\b/i.test(c.name);
        src.push([id, c.name, lhTube(taken + 100), "", String(Math.ceil(taken + 15)), water ? "" : "1", "0"]);
        tr.push([id, wells, fmt(c.perRxn)]);
      });
      return { sources: lhTable(LH_SOURCES, src), transfers: lhTable(LH_TRANSFERS, tr), concUnit: "x", note: p.reactions + " reactions, one component after another." };
    }
    return null;
  }

  /** A restrained "Send to" row. items: [{target, label, build}]; build() returns a payload or null. */
  function sendRow(items) {
    const h = XK.ui.h;
    const row = h("div", { class: "pipe-send" });
    for (const it of items) {
      // One complete button per destination ("Send to Robot Compiler"), with the line-icon arrow after the label.
      const b = h("button", { type: "button", class: "btn btn-arrow", title: "Open " + it.label + " with this result" }, "Send to " + it.label);
      b.addEventListener("click", () => { const p = it.build(); if (p) XK.sendTo(it.target, p); else if (it.hint && XK.toast) XK.toast(it.hint); });
      row.appendChild(b);
    }
    return row;
  }

  // ---- provenance: a short, unit-explicit line for the "Imported from" pill ----
  const sp = (v, u) => fmt(v) + (/^[\u00b0%]/.test(u) ? "\u202f" : " ") + u;
  /** What a payload carries, in words with units: "Ta 61.5 \u00b0C, 840 bp". Empty when nothing is worth saying. */
  function summarize(p) {
    if (!p || typeof p !== "object") return "";
    const out = [];
    if (p.kind === "primer-pair") {
      if (num(p.tmF) !== null && num(p.tmR) !== null) out.push("Ta " + sp(pairTa(p), "\u00b0C"));
      if (num(p.bp) !== null) out.push(sp(p.bp, "bp"));
      return out.join(", ");
    }
    if (num(p.conc) !== null) out.push(sp(p.conc, "ng/\u00b5L"));
    if (num(p.length) !== null) out.push(sp(p.length, "bp"));
    if (p.kind === "pcr-conditions") {
      if (num(p.ta_c) !== null) out.push("Ta " + sp(p.ta_c, "\u00b0C"));
      if (num(p.bp) !== null) out.push(sp(p.bp, "bp"));
      if (num(p.rxn_volume_ul) !== null) out.push(sp(p.rxn_volume_ul, "\u00b5L") + " reactions");
      return out.join(", ");
    }
    if (p.kind === "thermal-profile") {
      out.push("lid " + sp(p.lid_temp_c, "\u00b0C"));
      const stages = new Set((p.steps || []).map((x) => x.stage));
      out.push(stages.size + " stage" + (stages.size === 1 ? "" : "s") + ", " + (p.steps || []).length + " steps");
      if (num(p.total_s) !== null) out.push(sp(Math.round(p.total_s / 60 * 10) / 10, "min") + " run");
      return out.join(", ");
    }
    if (p.kind === "protein-samples" && Array.isArray(p.samples)) {
      const names = p.samples.slice(0, 3).map((x) => x.sample_name).join(", ") + (p.samples.length > 3 ? ", \u2026" : "");
      const cs = p.samples.map((x) => x.conc_ug_ul).filter((x) => num(x) !== null);
      out.push(p.samples.length + " sample" + (p.samples.length === 1 ? "" : "s") + " (" + names + ")");
      if (cs.length) out.push("conc. " + fmt(Math.min.apply(null, cs)) + (cs.length > 1 ? "\u2013" + fmt(Math.max.apply(null, cs)) : "") + " \u00b5g/\u00b5L");
      out.push("read from the plate reader curve, not from OD");
      return out.join(", ");
    }
    if (p.kind === "robot-script" && p.language) out.push(String(p.language) + " script");
    if ((p.kind === "robot-script" || p.kind === "cherry-pick-worklist") && num(p.totalUl) !== null) out.push(sp(Math.round(p.totalUl * 10) / 10, "\u00b5L") + " moved");
    if (p.kind === "robot-script" && num(p.durationS) !== null) out.push(sp(Math.round(p.durationS), "s") + " run");
    if (p.kind === "plate-map-worklist" || p.kind === "plate-map") {
      if (num(p.wells) !== null) out.push(p.wells + " wells");
      if (num(p.totalUl) !== null) out.push(sp(Math.round(p.totalUl * 10) / 10, "\u00b5L") + " dispensed");
    }
    if (p.kind === "bead-cleanup-steps" && num(p.sampleUl) !== null) out.push(sp(p.sampleUl, "\u00b5L") + " sample" + (num(p.ratioX) !== null ? " at " + fmt(p.ratioX) + "X" : ""));
    if (p.kind === "cherry-pick-worklist" && num(p.transfers) !== null) out.push(p.transfers + " transfers");
    if (p.kind === "liquid-class") {
      out.push(String(p.name || "profile"));
      if (num(p.airGapUl) !== null) out.push("air gap " + sp(p.airGapUl, "\u00b5L"));
      if (num(p.aspirateUlS) !== null) out.push("aspirate " + sp(p.aspirateUlS, "\u00b5L/s"));
    }
    if (p.kind === "cell-seeding") {
      out.push(fmt(p.cellsPerWell) + " cells per well", p.wells + " wells");
      if (num(p.volumeUl) !== null) out.push(sp(p.volumeUl, "\u00b5L") + " per well");
    }
    if (p.kind === "assay-grid") out.push((p.compounds || []).length + " compound" + ((p.compounds || []).length === 1 ? "" : "s") + ", " + p.doses + " doses, % of vehicle");
    if (p.kind === "dose-series" && p.doses) out.push(p.doses.length + " doses, " + sp(p.doses[0], "\u00b5M") + " to " + sp(p.doses[p.doses.length - 1], "\u00b5M"));
    if (p.kind === "pcr-mix") out.push(p.reactions + " reactions" + (num(p.rxnVolumeUl) !== null ? " of " + sp(p.rxnVolumeUl, "\u00b5L") : ""));
    if (p.kind === "serial-dilution") out.push(sp(p.stock, p.unit || "") + " stock, " + fmt(p.factor) + "-fold \u00d7 " + p.steps);
    if (p.lanes && p.lanes.length) out.push(p.lanes.length + " lanes" + (num(p.ug) !== null ? ", " + sp(p.ug, "\u00b5g") + " per lane" : ""));
    if (p.kind === "group-values" && Array.isArray(p.datasets)) {
      const d = p.datasets[0], n = d.groups.reduce((a, g) => a + g.values.length, 0);
      out.push(p.datasets.length + " dataset" + (p.datasets.length === 1 ? "" : "s"), d.groups.length + " groups, n = " + n + (d.unit ? " (" + d.unit + ")" : ""));
      return out.join(", ");
    }
    if (p.kind === "fit-stats") { out.push(p.samples.length + " samples \u00d7 " + p.genes.length + " fitted values", p.yLabel || "model fit"); return out.join(", "); }
    if (p.kind === "gate-stats") { out.push(p.samples.length + " samples \u00d7 " + p.genes.length + " gates", p.metric === "pctTotal" ? "% of total events" : "% of parent"); return out.join(", "); }
    if (p.samples && p.genes) out.push(p.samples.length + " samples \u00d7 " + p.genes.length + " genes");
    if (p.rows && p.control) out.push(p.rows.length + " doses");
    return out.join(", ");
  }

  XK.pipeData = { summarize, thin, fromValueGroups, fromTubes, groupNameOf, groupReplicates, fromGroupDatasets, groupsMatrix, fromGateGroups, fromFitStats, fromFitGroups, fromQpcrGroups, fromWellGroups, withUnits, pairTa, fromPcrConditions, pcrFill, fromPlateSamples, ampliconFill, fromSeeding, seedingFill, fromPlateDoses, doseSeriesFill,  fromNucleicAcid, ligationFill, copyNumberFill, fromQpcr, fromGateStats, heatmapMatrix, barplotMatrix, fromDE, fromWestern, laneLabels, laneNote, fromGuide, crisprEditFill, normalizeToControl, fromViability, doseresponseFill, fromGibson, fromRestriction, cloningFill, fromSerialDilution, fromPlateLayout, fromMasterMix, liquidHandlerFill, LH_SOURCES, LH_TRANSFERS };
  XK.pipeSendRow = sendRow;
  if (typeof module !== "undefined" && module.exports) module.exports = XK.pipeData;
})(typeof globalThis !== "undefined" ? globalThis : this);
