/*
 * Xook - 96-well assay suite: the pure logic between the plate map and the dose-response fit.
 *
 * It does three things and nothing else: it reads the dilution series a plate map describes and works out how
 * to prepare them (serial transfer volumes), it applies a plate layout to a pasted reader matrix and expresses
 * every sample well as a percentage of the vehicle control, and it writes those percentages as the table the
 * dose-response tool fits. The curve itself is fitted by the dose-response tool (XK.stats.fit4PL), not here.
 *
 * Definitions (also shown on the page):
 *   blank      mean of the wells marked Blank, subtracted from every other well;
 *   vehicle    mean blanked signal of the wells marked Negative (vehicle or untreated), the 100% level;
 *   % of vehicle = (well - blank) / (vehicle - blank) x 100;
 *   with a kill control (wells marked Positive) as the 0% level and "use as 0%" ticked:
 *   % = (well - kill) / (vehicle - kill) x 100, both levels blanked.
 * Z' = 1 - 3 (SD_vehicle + SD_kill) / |mean_vehicle - mean_kill| (Zhang, Chung and Oldenburg, J Biomol Screen 1999,
 * 4:67-73), reported only when both control types are present. It describes the assay window, not the compounds.
 * No DOM and no dependencies beyond XK.plateMap and XK.plateAnalysis, so the module is tested in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const MOLAR_TO_UM = { "pM": 1e-6, "nM": 1e-3, "\u00b5M": 1, "uM": 1, "\u03bcM": 1, "mM": 1e3, "M": 1e6 };
  const molar = (u) => Object.prototype.hasOwnProperty.call(MOLAR_TO_UM, String(u || "").trim());
  const toUM = (c, u) => c * MOLAR_TO_UM[String(u).trim()];
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const sd = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1)); };
  const median = (a) => { const s = a.slice().sort((x, y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
  const sig = (v, n) => (typeof v === "number" && isFinite(v) ? +v.toPrecision(n || 6) : null);

  /**
   * The dilution series of a plate: one entry per sample label with a concentration, points from the highest
   * concentration down. {label, unit, mixedUnits, points: [{conc, wells, volUl}], fold, constant}.
   * `fold` is the median ratio of neighbouring points; `constant` is true when every ratio is within 2% of it.
   */
  function series(plate) {
    const by = {}, order = [];
    const wells = (plate && plate.wells) || {};
    const names = XK.plateMap ? XK.plateMap.sortWells(Object.keys(wells), plate.format) : Object.keys(wells);
    for (const n of names) {
      const w = wells[n];
      if (!w || w.kind !== "sample" || !(w.conc > 0) || !(w.volUl > 0)) continue;
      if (!by[w.label]) { by[w.label] = { label: w.label, unit: w.unit || "", mixedUnits: false, pts: {} }; order.push(w.label); }
      const s = by[w.label];
      if ((w.unit || "") !== s.unit) s.mixedUnits = true;
      const key = String(sig(w.conc, 9));
      if (!s.pts[key]) s.pts[key] = { conc: w.conc, wells: [], volUl: 0 };
      s.pts[key].wells.push(n); s.pts[key].volUl += w.volUl;
    }
    return order.map((l) => {
      const s = by[l], points = Object.keys(s.pts).map((k) => s.pts[k]).sort((a, b) => b.conc - a.conc);
      const ratios = [];
      for (let i = 0; i + 1 < points.length; i++) ratios.push(points[i].conc / points[i + 1].conc);
      const fold = ratios.length ? median(ratios) : null;
      const constant = ratios.length > 0 && ratios.every((r) => Math.abs(r / fold - 1) <= 0.02);
      return { label: l, unit: s.unit, mixedUnits: s.mixedUnits, points, fold, constant };
    });
  }

  /**
   * Preparation volumes for one series. Tube i holds the working solution at points[i].conc; the wells at that point
   * draw `volUl x (1 + buffer)` from it, and every tube except the last also gives the transfer to the next tube.
   * A constant-fold series is made by serial transfer (tube 0 from the stock); any other series is made tube by
   * tube from the stock. All volumes are in uL. opts: {stock, buffer}; stock is in the unit of the series.
   * Returns {mode, tubes: [{conc, needUl, stockUl, transferUl, diluentUl, from}], warnings}.
   */
  function prepPlan(s, opts) {
    const o = opts || {}, buf = o.buffer === undefined ? 0.1 : o.buffer, stock = o.stock;
    const warnings = [], tubes = [];
    if (!s || !s.points.length) return { mode: "none", tubes, warnings: ["No dilution series on the plate."] };
    if (!(stock > 0)) return { mode: "none", tubes, warnings: ["Enter the stock concentration."] };
    if (s.mixedUnits) warnings.push(s.label + ": the wells use more than one concentration unit; the volumes assume " + (s.unit || "the first unit") + " throughout.");
    const n = s.points.length, load = s.points.map((p) => p.volUl * (1 + buf));
    if (s.points[0].conc > stock) warnings.push(s.label + ": the top concentration (" + sig(s.points[0].conc, 4) + " " + s.unit + ") is above the stock (" + sig(stock, 4) + " " + s.unit + "), so it cannot be made.");
    const serial = s.constant && n > 1;
    if (serial) {
      const need = new Array(n), transfer = new Array(n).fill(0);
      need[n - 1] = load[n - 1];
      for (let i = n - 2; i >= 0; i--) {
        const t = need[i + 1] * s.points[i + 1].conc / s.points[i].conc;   // volume of tube i that makes tube i+1 at its concentration
        transfer[i] = t; need[i] = load[i] + t;
      }
      for (let i = 0; i < n; i++) {
        if (i === 0) {
          const stockUl = need[0] * s.points[0].conc / stock;
          tubes.push({ conc: s.points[0].conc, needUl: need[0], stockUl, transferUl: 0, diluentUl: need[0] - stockUl, from: "stock" });
        } else {
          const received = transfer[i - 1];   // what tube i-1 gives: need[i] / fold
          tubes.push({ conc: s.points[i].conc, needUl: need[i], stockUl: 0, transferUl: received, diluentUl: need[i] - received, from: "tube " + i });
        }
      }
      const smallest = Math.min.apply(null, tubes.map((t) => (t.stockUl || t.transferUl)).filter((v) => v > 0));
      if (smallest < 2) warnings.push(s.label + ": a transfer of " + sig(smallest, 3) + " \u00b5L is below the range of most pipettes; make the tubes larger or use a more concentrated top tube.");
      return { mode: "serial", tubes, warnings };
    }
    if (n > 1) warnings.push(s.label + ": the steps are not a constant fold, so each concentration is made directly from the stock.");
    s.points.forEach((p, i) => {
      const need = load[i], stockUl = need * p.conc / stock;
      tubes.push({ conc: p.conc, needUl: need, stockUl, transferUl: 0, diluentUl: need - stockUl, from: "stock" });
    });
    const smallest = Math.min.apply(null, tubes.map((t) => t.stockUl).filter((v) => v > 0));
    if (smallest < 2) warnings.push(s.label + ": a stock volume of " + sig(smallest, 3) + " \u00b5L is below the range of most pipettes.");
    return { mode: "direct", tubes, warnings };
  }

  /**
   * Apply a plate layout to a parsed matrix ({format, values[r][c]}) and express every sample well as a percentage.
   * opts: {useKill}. Returns {error} or {blank, vehicle, kill, z, levels, curves, warnings, wellsUsed, wellsMissing}.
   * curves: [{label, unit, points: [{conc, values: [pct...], mean, sd, n}]}] with the highest concentration first.
   */
  function normalize(matrix, plate, opts) {
    const o = opts || {}, warnings = [];
    if (!matrix || !matrix.values || !matrix.values.length) return { error: "Paste the plate readings first." };
    if (!plate || !plate.wells || !Object.keys(plate.wells).length) return { error: "Design the plate layout in Step 1 first." };
    if (+plate.format !== +matrix.format) return { error: "The layout is a " + plate.format + "-well plate but the readings are a " + matrix.format + "-well grid." };
    const P = XK.plateMap, at = (name) => { const p = P.parseWell(name, plate.format); return p ? matrix.values[p.r][p.c] : null; };
    const pick = (kind) => {
      const v = [];
      for (const n of Object.keys(plate.wells)) { const w = plate.wells[n]; if (w.kind === kind && w.volUl > 0) { const x = at(n); if (x !== null && isFinite(x)) v.push(x); } }
      return v;
    };
    const blankV = pick("blank"), vehV = pick("negative"), killV = pick("positive");
    const blank = blankV.length ? mean(blankV) : 0;
    if (!blankV.length) warnings.push("No blank wells are marked, so nothing was subtracted as background.");
    if (!vehV.length) return { error: "Mark the vehicle or untreated wells as Negative control in the layout: they are the 100% level." };
    const veh = vehV.map((x) => x - blank), vehMean = mean(veh);
    if (!(vehMean > 0)) return { error: "The vehicle wells are not above the blank, so there is no signal to normalise to." };
    const vehCv = vehV.length > 1 ? sd(veh) / vehMean * 100 : null;
    if (vehV.length < 3) warnings.push("The vehicle level rests on " + vehV.length + " well" + (vehV.length === 1 ? "" : "s") + "; three or more are better.");
    if (vehCv !== null && vehCv > 15) warnings.push("The vehicle wells vary by " + sig(vehCv, 3) + "% (CV), which limits the precision of every percentage.");
    let kill = null, z = null;
    if (killV.length) {
      const k = killV.map((x) => x - blank);
      kill = { mean: mean(k), sd: sd(k), n: k.length };
      if (killV.length > 1 && Math.abs(vehMean - kill.mean) > 0) z = 1 - 3 * (sd(veh) + kill.sd) / Math.abs(vehMean - kill.mean);
    }
    const useKill = !!(o.useKill && kill);
    if (o.useKill && !kill) warnings.push("No positive-control wells are marked, so the 0% level was not used.");
    if (useKill && Math.abs(vehMean - kill.mean) < 1e-12) return { error: "The kill control equals the vehicle, so the 0\u2013100% range is empty." };
    const pct = (x) => (useKill ? (x - blank - kill.mean) / (vehMean - kill.mean) : (x - blank) / vehMean) * 100;

    const curves = [];
    let used = 0, missing = 0, belowBlank = 0;
    for (const s of series(plate)) {
      const points = s.points.map((p) => {
        const values = [];
        for (const n of p.wells) { const x = at(n); if (x === null || !isFinite(x)) { missing++; continue; } if (x < blank) belowBlank++; values.push(pct(x)); used++; }
        return { conc: p.conc, values, mean: values.length ? mean(values) : NaN, sd: values.length > 1 ? sd(values) : null, n: values.length };
      }).filter((p) => p.n > 0);
      if (points.length) curves.push({ label: s.label, unit: s.unit, mixedUnits: s.mixedUnits, points });
    }
    if (!curves.length) return { error: "No sample wells with a concentration were found in the layout. Fill a dilution series in Step 1." };
    if (missing) warnings.push(missing + " sample well" + (missing === 1 ? " has" : "s have") + " no reading and " + (missing === 1 ? "was" : "were") + " left out.");
    if (belowBlank) warnings.push(belowBlank + " reading" + (belowBlank === 1 ? " is" : "s are") + " below the blank, which gives a negative percentage; check the plate before trusting those wells.");
    if (curves.some((c) => c.mixedUnits)) warnings.push("A compound uses more than one concentration unit; only molar units are converted.");
    return { blank, vehicle: { mean: vehMean, sd: sd(veh), cv: vehCv, n: veh.length }, kill, z, useKill, curves, warnings, wellsUsed: used, wellsMissing: missing };
  }

  /**
   * The table the dose-response tool fits: a Dose column and one column per compound, a repeated dose on its own row
   * for each replicate. Molar doses are converted to uM; any other unit is kept as written and named in `unit`.
   * Returns {text, unit, doses, compounds} or null.
   */
  function doseGrid(norm) {
    if (!norm || !norm.curves || !norm.curves.length) return null;
    const allMolar = norm.curves.every((c) => molar(c.unit) && !c.mixedUnits);
    const units = Array.from(new Set(norm.curves.map((c) => c.unit)));
    const unit = allMolar ? "\u00b5M" : (units.length === 1 ? units[0] : "");
    const dose = (c, p) => (allMolar ? sig(toUM(p.conc, c.unit), 6) : sig(p.conc, 6));
    const keys = Array.from(new Set([].concat(...norm.curves.map((c) => c.points.map((p) => dose(c, p)))))).sort((a, b) => a - b);
    const lines = ["Dose\t" + norm.curves.map((c) => c.label.replace(/[\t\n]/g, " ")).join("\t")];
    for (const d of keys) {
      const cols = norm.curves.map((c) => { const p = c.points.find((q) => dose(c, q) === d); return p ? p.values : []; });
      const reps = Math.max.apply(null, cols.map((v) => v.length));
      for (let k = 0; k < reps; k++) lines.push(d + "\t" + cols.map((v) => (v[k] === undefined ? "" : String(sig(v[k], 6)))).join("\t"));
    }
    return { text: lines.join("\n"), unit, doses: keys.length, compounds: norm.curves.map((c) => c.label) };
  }

  /** Dose-response payload (pipe kind "assay-grid") for XK.sendTo("doseresponse", ...). */
  function toPipe(norm, grid, opts) {
    const g = grid || doseGrid(norm);
    if (!g) return null;
    const useKill = !!(opts && opts.useKill && norm.useKill);
    return { kind: "assay-grid", text: g.text, unit: g.unit, doses: g.doses, compounds: g.compounds,
      yLabel: "Response (% of vehicle" + (useKill ? ", kill control = 0%" : "") + ")" };
  }

  // ---- the simulated example (labelled as such wherever it is offered) ----
  function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
  const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());

  /** A 96-well plate with two eight-point 3-fold series (30 uM top), a vehicle column, a kill column and a blank column. */
  function examplePlate() {
    const P = XK.plateMap;
    let plate = P.emptyPlate(96);
    const list = [];
    const rowsA = ["B", "C", "D"], rowsB = ["E", "F", "G"];
    for (let i = 0; i < 8; i++) {
      const conc = 30 / Math.pow(3, i);
      for (const r of rowsA) list.push({ well: r + (i + 3), label: "Compound A", kind: "sample", conc, unit: "\u00b5M", volUl: 100 });
      for (const r of rowsB) list.push({ well: r + (i + 3), label: "Compound B", kind: "sample", conc, unit: "\u00b5M", volUl: 100 });
    }
    for (const r of ["B", "C", "D", "E", "F", "G"]) {
      list.push({ well: r + "2", label: "Vehicle", kind: "negative", conc: null, unit: "", volUl: 100 });
      list.push({ well: r + "11", label: "Kill control", kind: "positive", conc: null, unit: "", volUl: 100 });
      list.push({ well: r + "12", label: "Blank", kind: "blank", conc: null, unit: "", volUl: 100 });
    }
    plate = P.assign(plate, list);
    return plate;
  }
  /** Simulated readings for examplePlate(): blank 0.08, vehicle 1.25, kill 0.12; A has IC50 1.5 uM (Hill 1.1), B 8 uM (Hill 1.4); 4% noise. */
  function exampleMatrixText(plate) {
    const P = XK.plateMap, r = rng(20261224);
    const truth = { "Compound A": { ic50: 1.5, hill: 1.1, bottom: 0.05 }, "Compound B": { ic50: 8, hill: 1.4, bottom: 0.1 } };
    const blank = 0.08, veh = 1.25, kill = 0.12;
    const rows = [];
    for (let i = 0; i < 8; i++) {
      const row = [];
      for (let c = 0; c < 12; c++) {
        const w = plate.wells[P.wellName(i, c)];
        let x;
        {
          // A well outside the layout still gets a reading (medium only), as a real plate reader reports every well.
          if (!w || w.kind === "blank") x = blank;
          else if (w.kind === "negative") x = veh;
          else if (w.kind === "positive") x = kill;
          else { const t = truth[w.label]; x = blank + (veh - blank) * (t.bottom + (1 - t.bottom) / (1 + Math.pow(w.conc / t.ic50, t.hill))); }
          x = x * (1 + 0.04 * gauss(r));
        }
        row.push(x.toFixed(3));
      }
      rows.push(row.join("\t"));
    }
    return rows.join("\n");
  }

  const API = { series, prepPlan, normalize, doseGrid, toPipe, examplePlate, exampleMatrixText, MOLAR_TO_UM, molar, toUM };
  XK.assay = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof globalThis !== "undefined" ? globalThis : this);
