/*
 * Xook - plate map designer: the pure logic behind the 96 / 384-well layout and its pipetting worklist.
 *
 * A plate is { format: 96 | 384, wells: { A1: { label, kind, conc, unit, volUl } } }. Kinds are
 * "sample", "positive", "negative" and "blank". The layout helpers (serialLayout, replicateLayout)
 * return a list of well assignments and never touch the plate; assign() applies them.
 *
 * A "source" is one distinct working solution: the same label at the same concentration. Every
 * source gets one tube position, and the worklist is one transfer row per destination well. This
 * models a layout of ready-made working solutions, so a dilution series is prepared first (see the
 * serial dilution tool) and then pipetted as it appears on the plate. Liquid class, tip changes and
 * dead volume of a particular robot are not modelled here; the liquid handler simulator does that.
 *
 * The 10% buffer on every source is a planning allowance for dead volume and pipetting loss, not a
 * measured dead volume of any tube or reservoir.
 *
 * No DOM and no dependencies, so the whole module is tested in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const FORMATS = {
    96: { rows: 8, cols: 12, maxUl: 200, label: "96-well (8 \u00d7 12)" },
    384: { rows: 16, cols: 24, maxUl: 100, label: "384-well (16 \u00d7 24)" },
  };
  const ROW_LETTERS = "ABCDEFGHIJKLMNOP";
  const DEAD_BUFFER = 0.10;
  const KINDS = ["sample", "positive", "negative", "blank"];
  const CONTROL_LABELS = { positive: "Positive control", negative: "Negative control", blank: "Blank" };
  const CSV_HEADER = ["Step", "Reagent", "Source_Labware", "Source_Well", "Dest_Plate", "Dest_Well", "Volume_uL", "Mix_Cycles"];
  const RACK_ROWS = 4, RACK_COLS = 6;   // a 24-position 1.5 mL tube rack, the liquid handler's own default
  const SCHEMA = "xook.plate-map-worklist/1";

  const fmt = (v) => (typeof v === "number" && isFinite(v) ? String(+v.toPrecision(6)) : "");
  const fmtUl = (v) => String(+v.toFixed(3));
  const fmt4 = (v) => String(+v.toPrecision(4));   // for display; the exact value is kept in the layout text
  const spec = (format) => FORMATS[+format] || null;
  const wellName = (r, c) => ROW_LETTERS[r] + (c + 1);

  /** "B7" -> {r: 1, c: 6}, or null when the name is not a well of this format. */
  function parseWell(name, format) {
    const f = spec(format);
    const m = /^([A-Pa-p])\s*0*(\d{1,2})$/.exec(String(name || "").trim());
    if (!f || !m) return null;
    const r = ROW_LETTERS.indexOf(m[1].toUpperCase()), c = +m[2] - 1;
    return r < f.rows && c >= 0 && c < f.cols ? { r, c } : null;
  }

  /** All wells of a rectangle between two corners, row by row. */
  function rectWells(format, r1, c1, r2, c2) {
    const out = [];
    for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++)
      for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) out.push(wellName(r, c));
    return out;
  }

  /**
   * "A1, B2:C4, D" -> {wells, errors}. A token is a well, a rectangle between two wells, or a bare
   * row letter (a whole row). Wells come back unique and in plate order (row by row).
   */
  function parseWells(text, format) {
    const f = spec(format), errors = [], seen = new Set();
    if (!f) return { wells: [], errors: ["Unknown plate format."] };
    for (const raw of String(text || "").split(/[,;\s]+/)) {
      const tok = raw.trim();
      if (!tok) continue;
      let list = null;
      const row = /^([A-Pa-p])$/.exec(tok);
      if (row) {
        const r = ROW_LETTERS.indexOf(row[1].toUpperCase());
        if (r < f.rows) list = rectWells(format, r, 0, r, f.cols - 1);
      } else {
        const parts = tok.split(":");
        if (parts.length === 1) { const w = parseWell(parts[0], format); if (w) list = [wellName(w.r, w.c)]; }
        else if (parts.length === 2) {
          const a = parseWell(parts[0], format), b = parseWell(parts[1], format);
          if (a && b) list = rectWells(format, a.r, a.c, b.r, b.c);
        }
      }
      if (!list) { errors.push("\u201c" + tok + "\u201d is not a well or range on a " + format + "-well plate."); continue; }
      list.forEach((w) => seen.add(w));
    }
    return { wells: sortWells([...seen], format), errors };
  }

  const coords = (names, format) => names.map((n) => ({ n, w: parseWell(n, format) })).filter((x) => x.w);
  /** Plate order: row by row, or column by column. */
  function sortWells(names, format, byColumn) {
    return coords(names, format).sort((a, b) => (byColumn ? a.w.c - b.w.c || a.w.r - b.w.r : a.w.r - b.w.r || a.w.c - b.w.c)).map((x) => x.n);
  }

  /** The shortest text for a set of wells: runs along a row, e.g. "A1:A6, B1:B6, C3". */
  function compressWells(names, format) {
    const sorted = coords(sortWells(names, format), format);
    const out = [];
    for (let i = 0; i < sorted.length;) {
      let j = i;
      while (j + 1 < sorted.length && sorted[j + 1].w.r === sorted[i].w.r && sorted[j + 1].w.c === sorted[j].w.c + 1) j++;
      out.push(j === i ? sorted[i].n : sorted[i].n + ":" + sorted[j].n);
      i = j + 1;
    }
    return out.join(", ");
  }

  const emptyPlate = (format) => ({ format: spec(format) ? +format : 96, wells: {} });

  /** Applies [{well, label, kind, conc, unit, volUl}] and returns a new plate. */
  function assign(plate, list) {
    const wells = Object.assign({}, plate.wells);
    for (const a of list) {
      if (!parseWell(a.well, plate.format)) continue;
      wells[a.well] = { label: String(a.label || "").trim(), kind: KINDS.includes(a.kind) ? a.kind : "sample",
        conc: typeof a.conc === "number" && isFinite(a.conc) ? a.conc : null, unit: String(a.unit || "").trim(), volUl: a.volUl > 0 ? a.volUl : 0 };
    }
    return { format: plate.format, wells };
  }

  /** Removes the given wells and returns a new plate. */
  function clearWells(plate, names) {
    const wells = Object.assign({}, plate.wells);
    for (const n of names) delete wells[n];
    return { format: plate.format, wells };
  }

  /**
   * A serial dilution laid over a selection.
   * "across": every column of the selection is one dilution step (left to right) and every block of
   * `replicates` consecutive rows is one series. "down" swaps the roles of rows and columns.
   * Only the wells that are in the selection are assigned. Returns {assign, errors, series, steps, last}.
   */
  function serialLayout(selection, o) {
    const errors = [], format = o.format;
    const sel = coords(selection, format);
    const across = o.direction !== "down";
    const start = +o.start, fold = +o.fold, reps = Math.floor(+o.replicates || 1), vol = +o.volUl;
    if (!sel.length) errors.push("Select the wells for the series first.");
    if (!(start > 0)) errors.push("The top concentration has to be greater than zero.");
    if (!(fold > 1)) errors.push("The fold factor has to be greater than 1.");
    if (!(reps >= 1 && reps <= 8)) errors.push("Replicates must be a whole number from 1 to 8.");
    if (!(vol > 0)) errors.push("The volume per well has to be greater than zero.");
    if (errors.length) return { assign: [], errors, series: 0, steps: 0, last: NaN };
    const stepKey = (x) => (across ? x.w.c : x.w.r), blockKey = (x) => (across ? x.w.r : x.w.c);
    const steps = [...new Set(sel.map(stepKey))].sort((a, b) => a - b);
    const blocks = [...new Set(sel.map(blockKey))].sort((a, b) => a - b);
    const series = Math.floor(blocks.length / reps);
    if (series < 1) return { assign: [], errors: ["The selection has " + blocks.length + " " + (across ? "row" : "column") + (blocks.length === 1 ? "" : "s")
      + " but " + reps + " replicates were asked for: select at least " + reps + "."], series: 0, steps: steps.length, last: NaN };
    const name = String(o.name || "Sample").trim() || "Sample";
    const assignList = [];
    for (const x of sel) {
      const s = Math.floor(blocks.indexOf(blockKey(x)) / reps);
      if (s >= series) continue;
      const i = steps.indexOf(stepKey(x));
      assignList.push({ well: x.n, label: series > 1 ? name + " " + (s + 1) : name, kind: "sample", conc: start / Math.pow(fold, i), unit: o.unit || "", volUl: vol });
    }
    const out = { assign: assignList, errors: [], series, steps: steps.length, last: start / Math.pow(fold, steps.length - 1) };
    const leftover = blocks.length - series * reps;
    if (leftover) out.note = leftover + " " + (across ? "row" : "column") + (leftover === 1 ? "" : "s") + " at the end did not fill a replicate block and were left empty.";
    return out;
  }

  /**
   * Replicate groups over a selection: consecutive wells (row by row, or column by column) are
   * grouped n at a time, and each group is one sample ("Sample 1", "Sample 2", ...).
   */
  function replicateLayout(selection, o) {
    const n = Math.floor(+o.n), vol = +o.volUl, errors = [];
    if (!(n >= 1 && n <= 8)) errors.push("Replicates per sample must be a whole number from 1 to 8.");
    if (!(vol > 0)) errors.push("The volume per well has to be greater than zero.");
    const wells = sortWells(selection, o.format, o.order === "column");
    if (!wells.length) errors.push("Select the wells first.");
    if (errors.length) return { assign: [], errors, samples: 0 };
    const prefix = String(o.prefix || "Sample").trim() || "Sample";
    const first = Math.max(1, Math.floor(+o.first) || 1);
    const samples = Math.floor(wells.length / n);
    const list = [];
    for (let k = 0; k < samples * n; k++) {
      const conc = +o.conc > 0 ? +o.conc : null;
      list.push({ well: wells[k], label: prefix + " " + (first + Math.floor(k / n)), kind: "sample", conc, unit: o.unit || "", volUl: vol });
    }
    const out = { assign: list, errors: [], samples };
    if (wells.length % n) out.note = (wells.length % n) + " well" + (wells.length % n === 1 ? "" : "s") + " at the end did not fill a group of " + n + " and were left empty.";
    return out;
  }

  /** Controls: every selected well gets the same control label. */
  function controlLayout(selection, o) {
    const kind = o.kind, vol = +o.volUl;
    if (!CONTROL_LABELS[kind]) return { assign: [], errors: ["Unknown control type."] };
    if (!(vol > 0)) return { assign: [], errors: ["The volume per well has to be greater than zero."] };
    const wells = sortWells(selection, o.format);
    if (!wells.length) return { assign: [], errors: ["Select the wells first."] };
    return { assign: wells.map((w) => ({ well: w, label: o.label || CONTROL_LABELS[kind], kind, conc: null, unit: "", volUl: vol })), errors: [] };
  }

  const concText = (w) => (w.conc !== null && w.conc !== undefined ? fmt4(w.conc) + (w.unit ? " " + w.unit : "") : "");
  /** The name of a working solution: its label and, for a dilution, its concentration. */
  function reagentName(w) { const c = concText(w); return w.label + (c ? " " + c : ""); }
  const sourceKey = (w) => w.kind + "|" + w.label + "|" + (w.conc === null ? "" : fmt(w.conc)) + "|" + (w.unit || "");

  /** Tube rack position of the k-th source, filled column by column: A1, B1, C1, D1, A2 ... */
  function rackSlot(k) {
    const per = RACK_ROWS * RACK_COLS, rack = Math.floor(k / per), i = k % per;
    return { labware: "tuberack_" + (rack + 1), well: "ABCD"[i % RACK_ROWS] + (Math.floor(i / RACK_ROWS) + 1) };
  }

  /**
   * The wells in the order they are filled: source by source, in the order the sources first appear
   * on the plate (row by row), and each source's wells row by row (or column by column).
   */
  function fillOrder(plate, byColumn) {
    const names = sortWells(Object.keys(plate.wells), plate.format, byColumn).filter((n) => plate.wells[n].volUl > 0);
    const order = [], groups = {};
    for (const n of names) {
      const k = sourceKey(plate.wells[n]);
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(n);
    }
    return { order, groups };
  }

  /** The distinct working solutions with their wells, per-well volume, and the volume to load. */
  function sources(plate, opts) {
    const buffer = opts && opts.buffer !== undefined ? opts.buffer : DEAD_BUFFER;
    const { order, groups } = fillOrder(plate, opts && opts.order === "column");
    return order.map((k, i) => {
      const wells = groups[k], w0 = plate.wells[wells[0]];
      const total = wells.reduce((a, n) => a + plate.wells[n].volUl, 0);
      const slot = rackSlot(i);
      return { id: "S" + (i + 1), key: k, reagent: reagentName(w0), label: w0.label, kind: w0.kind, conc: w0.conc, unit: w0.unit,
        wells, n: wells.length, totalUl: total, loadUl: total * (1 + buffer), labware: slot.labware, well: slot.well };
    });
  }

  /** Counts and volumes for the whole plate. */
  function summary(plate, opts) {
    const buffer = opts && opts.buffer !== undefined ? opts.buffer : DEAD_BUFFER;
    const used = Object.keys(plate.wells).filter((n) => plate.wells[n].volUl > 0);
    const src = sources(plate, opts);
    const total = used.reduce((a, n) => a + plate.wells[n].volUl, 0);
    const kinds = { sample: 0, positive: 0, negative: 0, blank: 0 };
    used.forEach((n) => { kinds[plate.wells[n].kind]++; });
    const cap = spec(plate.format).maxUl;
    return { wellsUsed: used.length, wellsTotal: spec(plate.format).rows * spec(plate.format).cols, kinds, sources: src, totalUl: total,
      loadUl: total * (1 + buffer), buffer, overfull: used.filter((n) => plate.wells[n].volUl > cap), maxUl: cap };
  }

  /**
   * The transfer worklist: one row per destination well. Source_Labware / Source_Well place each
   * working solution in a 24-tube rack; Dest_Plate is the plate. Mix_Cycles is how many up-and-down
   * mixes follow each dispense (0 for none). The row order follows the filling order.
   */
  function worklist(plate, o) {
    o = o || {};
    const mix = Math.max(0, Math.min(20, Math.floor(+o.mixCycles) || 0));
    const src = sources(plate, { order: o.order, buffer: o.buffer });
    const plateName = o.plateName || "Plate_1";
    const rows = [];
    for (const s of src) for (const n of s.wells) {
      rows.push({ Step: rows.length + 1, Reagent: s.reagent, Source_Labware: s.labware, Source_Well: s.well, Dest_Plate: plateName,
        Dest_Well: n, Volume_uL: plate.wells[n].volUl, Mix_Cycles: mix });
    }
    return { rows, sources: src, plateName, mixCycles: mix };
  }

  const csvCell = (v) => { const s = v == null ? "" : String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  /** The worklist as CSV, with the header row first and CRLF line ends like the liquid handler's own CSV. */
  function toCsv(wl) {
    const lines = [CSV_HEADER].concat(wl.rows.map((r) => CSV_HEADER.map((k) => (k === "Volume_uL" ? fmtUl(r[k]) : r[k]))));
    return lines.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  /** The worklist as JSON text: the plate, the sources with their load volumes, and the transfers. */
  function toJson(plate, wl, meta) {
    const s = spec(plate.format);
    return JSON.stringify({
      schema: SCHEMA,
      generator: "Xook plate map designer" + (meta && meta.version ? " " + meta.version : ""),
      plate: { name: wl.plateName, format: plate.format, rows: s.rows, columns: s.cols, max_well_volume_uL: s.maxUl },
      mix_cycles: wl.mixCycles,
      sources: wl.sources.map((x) => ({ id: x.id, reagent: x.reagent, kind: x.kind, concentration: x.conc, unit: x.unit || null,
        labware: x.labware, well: x.well, wells: x.n, volume_needed_uL: +x.totalUl.toFixed(3), volume_to_load_uL: +x.loadUl.toFixed(3) })),
      transfers: wl.rows.map((r) => ({ step: r.Step, reagent: r.Reagent, source_labware: r.Source_Labware, source_well: r.Source_Well,
        dest_plate: r.Dest_Plate, dest_well: r.Dest_Well, volume_uL: r.Volume_uL, mix_cycles: r.Mix_Cycles })),
    }, null, 2) + "\n";
  }

  /**
   * Bench-side steps. by = "reagent" (default): one step per working solution, with all its wells;
   * "row" or "column": one step per line of the plate, listing what goes into each stretch of wells,
   * which suits a multichannel pipette working a column at a time.
   */
  function stepperSteps(plate, o) {
    const by = o && (o.by === "row" || o.by === "column") ? o.by : "reagent";
    const src = sources(plate, { order: by === "column" ? "column" : "row" });
    const steps = [];
    if (by === "reagent") {
      for (const s of src) {
        const vols = [...new Set(s.wells.map((n) => plate.wells[n].volUl))];
        const vol = vols.length === 1 ? fmtUl(vols[0]) + " \u00b5L" : "the stated volume";
        steps.push({ n: steps.length + 1, source: s.id, reagent: s.reagent, wells: s.wells, volUl: vols.length === 1 ? vols[0] : null,
          text: "Add " + vol + " of " + s.reagent + " to " + compressWells(s.wells, plate.format)
            + " (" + s.n + " well" + (s.n === 1 ? "" : "s") + "), from " + s.labware.replace("_", " ") + " " + s.well });
      }
      return steps;
    }
    const byKey = {};
    src.forEach((s) => s.wells.forEach((n) => { byKey[n] = s; }));
    const lines = {};
    for (const n of Object.keys(byKey)) { const p = parseWell(n, plate.format); const k = by === "column" ? p.c : p.r; (lines[k] = lines[k] || []).push(n); }
    for (const k of Object.keys(lines).map(Number).sort((a, b) => a - b)) {
      const wells = sortWells(lines[k], plate.format, by === "column"), parts = [];
      for (let i = 0; i < wells.length;) {
        let j = i;
        while (j + 1 < wells.length && byKey[wells[j + 1]] === byKey[wells[i]] && plate.wells[wells[j + 1]].volUl === plate.wells[wells[i]].volUl) j++;
        const run = wells.slice(i, j + 1), s = byKey[wells[i]];
        parts.push(compressWells(run, plate.format) + ": " + fmtUl(plate.wells[wells[i]].volUl) + " \u00b5L " + s.reagent + " (" + s.labware.replace("_", " ") + " " + s.well + ")");
        i = j + 1;
      }
      steps.push({ n: steps.length + 1, source: null, reagent: null, wells, volUl: null,
        text: (by === "column" ? "Column " + (k + 1) : "Row " + ROW_LETTERS[k]) + " \u2014 " + parts.join("; ") });
    }
    return steps;
  }

  /** The plate as a tab-separated grid of labels (with a header row and column), for pasting into a notebook. */
  function plateText(plate) {
    const f = spec(plate.format), lines = [];
    lines.push([""].concat(Array.from({ length: f.cols }, (_, c) => c + 1)).join("\t"));
    for (let r = 0; r < f.rows; r++) {
      const cells = [ROW_LETTERS[r]];
      for (let c = 0; c < f.cols; c++) { const w = plate.wells[wellName(r, c)]; cells.push(w && w.volUl > 0 ? reagentName(w) : ""); }
      lines.push(cells.join("\t"));
    }
    return lines.join("\n") + "\n";
  }

  /** Legend entries: one per label (a dilution series is one entry with its concentration range). */
  function legend(plate) {
    const out = [], idx = {};
    for (const n of sortWells(Object.keys(plate.wells), plate.format)) {
      const w = plate.wells[n];
      if (!(w.volUl > 0)) continue;
      const k = w.kind + "|" + w.label;
      if (idx[k] === undefined) { idx[k] = out.length; out.push({ key: k, label: w.label, kind: w.kind, wells: 0, min: Infinity, max: -Infinity, unit: w.unit, vols: new Set() }); }
      const e = out[idx[k]];
      e.wells++; e.vols.add(w.volUl);
      if (w.conc !== null) { e.min = Math.min(e.min, w.conc); e.max = Math.max(e.max, w.conc); }
    }
    return out.map((e) => ({ key: e.key, label: e.label, kind: e.kind, wells: e.wells, unit: e.unit,
      conc: isFinite(e.min) ? (e.min === e.max ? fmt4(e.min) : fmt4(e.min) + " \u2013 " + fmt4(e.max)) : "",
      minConc: isFinite(e.min) ? e.min : null, maxConc: isFinite(e.max) ? e.max : null,
      volume: e.vols.size === 1 ? fmtUl([...e.vols][0]) + " \u00b5L" : "mixed" }));
  }

  const LAYOUT_HEAD = ["Label", "Type", "Conc", "Unit", "Volume_uL", "Wells"];
  /** The layout as text, one line per label, type, concentration and volume, with its wells as ranges. */
  function layoutText(plate) {
    const groups = {}, order = [];
    for (const n of sortWells(Object.keys(plate.wells), plate.format)) {
      const w = plate.wells[n];
      if (!(w.volUl > 0)) continue;
      const k = [w.label, w.kind, w.conc === null ? "" : String(+w.conc.toPrecision(12)), w.unit, String(+w.volUl.toPrecision(12))].join("\t");
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(n);
    }
    if (!order.length) return "";
    return [LAYOUT_HEAD.join("\t")].concat(order.map((k) => k + "\t" + compressWells(groups[k], plate.format))).join("\n");
  }

  /** Reads layoutText() back: {plate, errors}. Lines it cannot read are reported and skipped. */
  function parseLayout(text, format) {
    let plate = emptyPlate(format);
    const errors = [];
    String(text || "").split(/\r?\n/).forEach((line, i) => {
      if (!line.trim() || (i === 0 && /^label\t/i.test(line))) return;
      const c = line.split("\t");
      const kind = (c[1] || "sample").trim().toLowerCase(), vol = parseFloat(c[4]);
      const parsed = parseWells(c[5], plate.format);
      if (c.length < 6 || !KINDS.includes(kind) || !(vol > 0) || !parsed.wells.length) { errors.push("Line " + (i + 1) + " was skipped: expected Label, Type, Conc, Unit, Volume_uL and Wells."); return; }
      const conc = c[2] !== "" && isFinite(parseFloat(c[2])) ? parseFloat(c[2]) : null;
      plate = assign(plate, parsed.wells.map((w) => ({ well: w, label: c[0], kind, conc, unit: c[3], volUl: vol })));
      parsed.errors.forEach((e) => errors.push("Line " + (i + 1) + ": " + e));
    });
    return { plate, errors };
  }

  // The plate the designer last showed, kept so a later step (the 96-Well Assay & IC50 Suite) can apply it to a reader matrix.
  const REMEMBER_KEY = "xk.assay.plate";
  /** Keep the plate in this browser (never uploaded) and tell a listening page that the layout changed. */
  function rememberPlate(plate) {
    try {
      const text = layoutText(plate);
      root.localStorage.setItem(REMEMBER_KEY, JSON.stringify({ format: plate.format, text, ts: Date.now() }));
      if (root.document && typeof root.CustomEvent === "function") root.document.dispatchEvent(new root.CustomEvent("xk:plate-layout"));
    } catch (e) { /* private mode or storage full: the plate simply is not remembered */ }
  }
  /** The remembered plate, or null when none was kept or it does not read back. */
  function recalledPlate() {
    try {
      const raw = JSON.parse(root.localStorage.getItem(REMEMBER_KEY) || "null");
      if (!raw || !FORMATS[raw.format] || typeof raw.text !== "string" || !raw.text.trim()) return null;
      const r = parseLayout(raw.text, raw.format);
      return Object.keys(r.plate.wells).length ? r.plate : null;
    } catch (e) { return null; }
  }

  XK.plateMap = { rememberPlate, recalledPlate, FORMATS, ROW_LETTERS, DEAD_BUFFER, KINDS, CONTROL_LABELS, CSV_HEADER, SCHEMA, wellName, parseWell, parseWells, rectWells,
    sortWells, compressWells, emptyPlate, assign, clearWells, serialLayout, replicateLayout, controlLayout, reagentName, sources, summary,
    worklist, toCsv, toJson, stepperSteps, plateText, legend, layoutText, parseLayout, fmt, fmtUl };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.plateMap;
})(typeof globalThis !== "undefined" ? globalThis : this);
