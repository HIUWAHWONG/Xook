/*
 * Xook - Bench Card and Consumables List (Bill of Materials).
 *
 * Two quiet actions for the wet-lab recipe tools, both built from the result that is on screen:
 *   - Print Bench Card: a one-sheet, high-contrast recipe card with check boxes, a Date / Operator line
 *     and the guardrail notes, printed through a hidden .bench-print-card node and the @media print rules.
 *   - Consumables List: a Reagent & Consumable BOM inferred from the same numbers. Reagent quantities are
 *     read from the result tables (so any N + 1 or % overage the tool applied is already in them);
 *     consumables are inferred by simple, stated rules (8-tube strips = ceil(N / 8), one plate format
 *     per volume per well, one tip per transfer). They are estimates for ordering, not a protocol.
 *
 * The inference functions are pure (no DOM) so they can be tested; the DOM is only read in collect().
 * Catalog numbers and notes are typed by the person and kept in this browser only.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const SITE = "https://xook.uk";
  const SKU_KEY = "xk.bom.sku";

  // ---------- quantities ----------
  const MU = "\u00b5";
  const UNITS = {
    "\u00b5l": ["vol", 1, MU + "L"], "\u03bcl": ["vol", 1, MU + "L"], "ul": ["vol", 1, MU + "L"], "ml": ["vol", 1000, "mL"], "l": ["vol", 1e6, "L"],
    "\u00b5g": ["mass", 0.001, MU + "g"], "\u03bcg": ["mass", 0.001, MU + "g"], "ug": ["mass", 0.001, MU + "g"], "ng": ["mass", 1e-6, "ng"],
    "mg": ["mass", 1, "mg"], "g": ["mass", 1000, "g"], "kg": ["mass", 1e6, "kg"],
  };
  const QTY_RE = /^\s*([-+]?(?:\d[\d,]*\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(\u00b5l|\u03bcl|ul|ml|l|\u00b5g|\u03bcg|ug|ng|mg|kg|g)(?![a-z\u00b5\u03bc])/i;

  /** "93.5 µL" -> {value, unit, kind: "vol"|"mass", base} with base in µL or mg; null when the text holds no such quantity. */
  function parseQty(text) {
    const m = QTY_RE.exec(String(text == null ? "" : text).replace(/\u2212/g, "-"));
    if (!m) return null;
    const value = Number(m[1].replace(/,/g, ""));
    const u = UNITS[m[2].toLowerCase()];
    if (!isFinite(value) || !u) return null;
    return { value, unit: u[2], kind: u[0], base: value * u[1] };
  }
  const sig = (v) => String(+Number(v).toPrecision(4));
  /** A volume in µL as a readable pair. */
  function fmtVol(ul) {
    if (ul >= 1e6) return { qty: +(ul / 1e6).toPrecision(4), unit: "L" };
    if (ul >= 1000) return { qty: +(ul / 1000).toPrecision(4), unit: "mL" };
    return { qty: +ul.toPrecision(4), unit: MU + "L" };
  }
  /** A mass in mg as a readable pair. */
  function fmtMass(mg) {
    if (mg >= 1e6) return { qty: +(mg / 1e6).toPrecision(4), unit: "kg" };
    if (mg >= 1000) return { qty: +(mg / 1000).toPrecision(4), unit: "g" };
    if (mg >= 1) return { qty: +mg.toPrecision(4), unit: "mg" };
    if (mg >= 0.001) return { qty: +(mg * 1000).toPrecision(4), unit: MU + "g" };
    return { qty: +(mg * 1e6).toPrecision(4), unit: "ng" };
  }
  const fmtBase = (q) => (q.kind === "vol" ? fmtVol(q.base) : fmtMass(q.base));

  // ---------- stock aliquot and pack suggestions ----------
  const ALIQUOT_UL = [10, 25, 50, 100, 250, 500, 1000];
  const BOTTLE_ML = [5, 10, 15, 50, 100, 250, 500, 1000, 2000];
  const PACK_G = [1, 5, 10, 25, 100, 500, 1000];
  /** A stock size to order or portion out: the smallest standard size that covers the amount with 20% headroom. */
  function suggestAliquot(q) {
    if (!q) return "";
    if (q.kind === "vol") {
      const need = q.base * 1.2;
      const ul = ALIQUOT_UL.find((s) => s >= need);
      if (ul) return ul + " " + MU + "L aliquot";
      const ml = BOTTLE_ML.find((s) => s * 1000 >= need);
      return ml ? ml + " mL bottle or tube" : "Bulk bottle";
    }
    const g = PACK_G.find((s) => s * 1000 >= q.base * 10);
    return g ? g + " g pack (about 10 uses)" : "Bulk pack";
  }

  // ---------- consumable rules ----------
  /** Tip class for one transfer, in µL. */
  function tipClass(ul) { return ul <= 20 ? "10/20 " + MU + "L" : ul <= 200 ? "200 " + MU + "L" : "1000 " + MU + "L"; }
  /** Filtered tips, one per transfer, grouped by class. `transfers` is a list of volumes in µL (a number repeats with `count`). */
  function tipItems(transfers) {
    const by = {};
    for (const t of transfers) { const c = tipClass(t.ul); by[c] = (by[c] || 0) + (t.count || 1); }
    return Object.keys(by).sort().map((c) => ({ category: "Consumable", item: "Filtered pipette tips, " + c, qty: by[c], unit: "tips", note: "One fresh tip per transfer; buy full racks" }));
  }
  /** The tube that holds a volume (µL). */
  function tubeFor(ul) {
    if (ul <= 1500) return "1.5 mL microcentrifuge tubes";
    if (ul <= 2000) return "2.0 mL microcentrifuge tubes";
    if (ul <= 15000) return "15 mL conical tubes";
    return "50 mL conical tubes";
  }
  /** Culture plate format for a working volume per well (mL). */
  function plateFor(mlPerWell) {
    if (!(mlPerWell > 0)) return { wells: 96, label: "96-well" };
    if (mlPerWell <= 0.2) return { wells: 96, label: "96-well" };
    if (mlPerWell <= 0.6) return { wells: 24, label: "24-well" };
    if (mlPerWell <= 1.2) return { wells: 12, label: "12-well" };
    return { wells: 6, label: "6-well" };
  }
  /** Serological pipette size for a volume (mL), and how many are needed for it. */
  function pipetteFor(ml) {
    if (ml <= 5) return { size: 5, n: 1 };
    if (ml <= 10) return { size: 10, n: 1 };
    if (ml <= 25) return { size: 25, n: 1 };
    return { size: 25, n: Math.ceil(ml / 25) };
  }
  const NEXT_BOTTLE_ML = [100, 250, 500, 1000, 2000];

  // ---------- normalising a result ----------
  /**
   * A result as plain text: {primary, rows, tables, steps, note, formula, alerts}. Every value is a string, so the
   * rules below never meet a DOM node. `parts` is the list of normalised results on the page (a tool may have two).
   */
  function normalise(r) {
    const txt = (v) => String(v instanceof Object && "textContent" in v ? v.textContent : v == null ? "" : v).replace(/\s+/g, " ").trim();
    return {
      primary: r.primary ? { label: txt(r.primary.label), value: txt(r.primary.value) } : null,
      rows: (r.rows || []).map(([k, v]) => [txt(k), txt(v)]),
      tables: r.table ? [{ head: r.table.head.map(txt), rows: r.table.rows.map((row) => row.map(txt)) }] : (r.tables || []),
      steps: (r.steps || []).map(txt),
      note: txt(r.note || ""),
      formula: txt(r.formula || ""),
      alerts: (r.alerts || []).map((a) => (a && typeof a === "object" ? { level: a.level || "warn", text: txt((a.title ? a.title + " " : "") + (a.text || "")) } : { level: "warn", text: txt(a) })),
    };
  }
  // A tool that draws its own markup (no .result block) registers a plain result for an element.
  const registered = new Map();
  function setCard(el, result) { registered.set(el, result); }
  /** Read every visible result block of a rendered tool. */
  function collect(body) {
    const out = [];
    for (const [el, r] of Array.from(registered)) {
      if (!el.isConnected) { registered.delete(el); continue; }
      if (body.contains(el)) out.push(normalise(r));
    }
    const seen = new Set();
    for (const el of Array.from(body.querySelectorAll(".result"))) {
      if (el.closest("[hidden]") || el.closest(".page-info") || seen.has(el)) continue;
      seen.add(el);
      const t = (n) => (n ? n.textContent.replace(/\s+/g, " ").trim() : "");
      const part = {
        primary: el.querySelector(".primary") ? { label: t(el.querySelector(".primary-label")), value: t(el.querySelector(".primary-value")) } : null,
        rows: Array.from(el.querySelectorAll("dl.rows > dt")).map((dt) => [t(dt), t(dt.nextElementSibling)]),
        tables: Array.from(el.querySelectorAll("table")).filter((tb) => !tb.closest(".bench-alerts")).map((tb) => ({
          head: Array.from(tb.querySelectorAll("thead th")).map(t),
          rows: Array.from(tb.querySelectorAll("tbody tr")).map((tr) => Array.from(tr.children).map(t)) })),
        steps: Array.from(el.querySelectorAll("ol.steps > li")).map(t),
        note: Array.from(el.querySelectorAll(":scope > p.note")).map(t).join(" "),
        formula: t(el.querySelector(".formula-text")),
        alerts: Array.from(el.querySelectorAll(".bench-alerts .bench-alert")).map((a) => ({ level: a.getAttribute("data-level") || "warn", text: t(a.querySelector(".gr-body") || a) })),
      };
      if (part.primary || part.rows.length || part.tables.length || part.steps.length) out.push(part);
    }
    return out;
  }
  /** Form fields of the tool by visible label text: {label -> value string}. */
  function fieldsOf(body) {
    const map = {};
    for (const inp of Array.from(body.querySelectorAll(".inputs input, .inputs select, .inputs textarea"))) {
      if (inp.type === "file" || inp.type === "button") continue;
      const lab = inp.id && body.querySelector('label[for="' + inp.id + '"]');
      const wrap = inp.closest(".field");
      const name = (lab && lab.textContent) || (wrap && wrap.querySelector(".field-label, label") && wrap.querySelector(".field-label, label").textContent) || inp.getAttribute("aria-label") || "";
      const key = name.replace(/\s+/g, " ").trim();
      if (key && !(key in map)) map[key] = inp.type === "checkbox" ? (inp.checked ? "1" : "0") : inp.value;
    }
    return map;
  }
  const fieldNum = (fields, re) => {
    const k = Object.keys(fields).find((x) => re.test(x));
    const v = k ? parseFloat(String(fields[k]).replace(/,/g, "")) : NaN;
    return isFinite(v) ? v : NaN;
  };

  // ---------- reagents from result tables ----------
  const EXCLUDE = /^(total|sum|mix per tube|per reaction)\b/i;
  /**
   * Reagent rows from a component table. The quantity is taken from the "master mix" / "total" column when the
   * table has one, otherwise from the last column that holds a quantity, so the overage the tool already applied
   * is what gets listed.
   */
  function reagentsFromTable(tb) {
    const head = tb.head.map((x) => x.toLowerCase());
    let col = head.findIndex((x) => /master|batch|total volume|for \d/.test(x));
    const out = [];
    for (const row of tb.rows) {
      const name = (row[0] || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
      if (!name || EXCLUDE.test(name)) continue;
      let q = null, c = col;
      if (c < 0) { for (let i = row.length - 1; i >= 1 && !q; i--) { q = parseQty(row[i]); c = i; } }
      else q = parseQty(row[c]);
      if (q) out.push({ category: "Reagent", ...fmtBase(q), item: name, aliquot: suggestAliquot(q), _q: q, note: "" });
      else if (/^to\s+\d/i.test((row[row.length - 1] || "").trim())) out.push({ category: "Reagent", item: name, qty: null, unit: "", aliquot: "", note: "Bring to volume (" + row[row.length - 1].trim() + ")" });
    }
    return out;
  }

  // ---------- one BOM per kind of tool ----------
  /** Which rule set a tool uses. solution-dilution holds three calculators; the result decides which. */
  const KINDS = {
    "solution-dilution": "solution", "dilution": "solution", "serial-dilution": "solution", "molarity": "solution", "pcr-mix": "pcr", "ligation": "ligation", "gibson": "gibson", "buffers": "buffer", "buffer-ph": "buffer",
    "cells": "cells", "protein-wb": "lanes", "transfection-mix": "ligation",
  };
  const PRINTABLE = Object.keys(KINDS);
  const supports = (id) => Object.prototype.hasOwnProperty.call(KINDS, id);

  function item(category, name, qty, unit, note) { return { category, item: name, qty, unit, note: note || "" }; }

  function bomPcr(ctx) {
    const parts = ctx.parts, tb = parts.map((p) => p.tables[0]).find(Boolean);
    const reagents = tb ? reagentsFromTable(tb) : [];
    const note = parts.map((p) => p.note).join(" ");
    const m = /for ([\d.]+) reactions(?:\s*\(([\d.]+)\s*\+\s*([^)]*)\))?/i.exec(note);
    const total = m ? +m[1] : NaN;
    const phys = m && m[2] ? +m[2] : isFinite(total) ? total : (fieldNum(ctx.fields, /^reactions/i) || 1);
    const tpl = fieldNum(ctx.fields, /^template per reaction/i);
    const out = reagents.slice();
    if (tpl > 0) { const q = { kind: "vol", base: tpl * phys }; out.push({ category: "Reagent", ...fmtBase(q), item: "Template DNA", aliquot: suggestAliquot(q), note: "Added to each tube separately (" + sig(tpl) + " " + MU + "L x " + phys + ")" }); }
    const masterUl = reagents.reduce((s, r) => s + (r._q ? r._q.base : 0), 0);
    const perRx = reagents.length ? masterUl / (isFinite(total) ? total : phys) : 0;
    const transfers = reagents.map((r) => ({ ul: r._q ? r._q.base : 0 })).filter((t) => t.ul > 0);
    transfers.push({ ul: Math.max(perRx, 1), count: phys });
    if (tpl > 0) transfers.push({ ul: tpl, count: phys });
    const cons = [
      item("Consumable", "0.2 mL PCR 8-tube strips with caps", Math.ceil(phys / 8), "strips", ceilNote(phys, 8)),
      item("Consumable", tubeFor(masterUl), 1, "tube", "For the master mix"),
      ...tipItems(transfers),
    ];
    return { reagents: out, consumables: cons, basis: m ? m[1] + " reactions" + (m[2] ? " (" + m[2] + " + " + m[3].trim() + ")" : "") : phys + " reaction" + (phys === 1 ? "" : "s") };
  }
  const ceilNote = (n, per) => "ceil(" + n + " / " + per + ") = " + Math.ceil(n / per);

  function bomLigation(ctx) {
    const tb = ctx.parts.map((p) => p.tables[0]).find(Boolean);
    const reagents = tb ? reagentsFromTable(tb) : [];
    const transfers = reagents.filter((r) => r._q).map((r) => ({ ul: r._q.base }));
    const total = tb ? parseQty((tb.rows.find((r) => /^total/i.test(r[0])) || [])[1]) : null;
    return { reagents, basis: total ? "one " + fmtVol(total.base).qty + " " + fmtVol(total.base).unit + " reaction" : "one reaction",
      consumables: [item("Consumable", "0.2 mL PCR tubes", 1, "tube", "One tube per reaction; add a no-ligase control if wanted"), ...tipItems(transfers.length ? transfers : [{ ul: 10 }])] };
  }

  function bomGibson(ctx) {
    const primers = [];
    for (const p of ctx.parts) for (const [k] of p.rows) {
      const m = /^(Forward|Reverse) primer \((\d+) nt\)/i.exec(k);
      if (m) primers.push({ dir: m[1], nt: +m[2] });
    }
    const reagents = primers.map((p) => ({ category: "Reagent", item: p.dir + " primer oligo (" + p.nt + " nt)", qty: 1, unit: "oligo", aliquot: "10 " + MU + "M working stock", note: "Standard desalted scale is usually enough for assembly primers" }));
    reagents.push({ category: "Reagent", item: "Gibson assembly master mix (2X)", qty: 10, unit: MU + "L", aliquot: "Single-use aliquot", note: "Assumes a 20 " + MU + "L reaction (10 " + MU + "L of 2X mix); follow your kit's amounts" });
    reagents.push({ category: "Reagent", item: "Nuclease-free water", qty: null, unit: "", aliquot: "", note: "Bring the reaction to volume" });
    return { reagents, basis: "one assembly reaction",
      consumables: [item("Consumable", "0.2 mL PCR tubes", 1, "tube", "Assembly reaction"), item("Consumable", "1.5 mL microcentrifuge tubes", primers.length || 2, "tubes", "One per primer working stock"),
        ...tipItems([{ ul: 10, count: 6 }])] };
  }

  const BUFFER_SKIP = /^(volume|total|final|base : acid|pka|ph\b|buffer capacity|ionic|temperature)/i;
  function bomBuffer(ctx) {
    const parts = ctx.parts;
    let reagents = [], volUl = NaN;
    for (const p of parts) {
      if (p.primary) { const q = parseQty(p.primary.value); if (q && q.kind === "vol" && !/\+/.test(p.primary.value)) volUl = q.base; }
      for (const tb of p.tables) reagents = reagents.concat(reagentsFromTable(tb));
      for (const [k, v] of p.rows) {
        if (BUFFER_SKIP.test(k)) { if (/^volume|final volume/i.test(k) && parseQty(v)) volUl = parseQty(v).base; continue; }
        const q = parseQty(v);
        if (q) reagents.push({ category: "Reagent", ...fmtBase(q), item: k.replace(/\s*\(MW[^)]*\)/i, ""), aliquot: suggestAliquot(q), _q: q, note: "" });
      }
      if (!isFinite(volUl)) { const m = /\bin ([\d.,]+\s*(?:mL|L))\b/.exec(p.formula); if (m && parseQty(m[1])) volUl = parseQty(m[1]).base; }
    }
    const volMl = volUl / 1000;
    const cons = [];
    const solids = reagents.filter((r) => r._q && r._q.kind === "mass").length;
    if (solids) cons.push(item("Consumable", "Weigh boats or weighing paper", solids, "pieces", "One per solid reagent"));
    if (volMl > 0) {
      const bottle = NEXT_BOTTLE_ML.find((s) => s >= volMl * 1.25);
      cons.push(item("Consumable", bottle ? bottle + " mL storage bottle" : "Storage container", 1, "bottle", "Leaves headroom above " + sig(volMl) + " mL"));
      if (volMl >= 50) cons.push(item("Consumable", "Magnetic stir bar", 1, "bar", "For dissolving the solids"));
      cons.push(item("Consumable", "Sterile filter unit (0.22 " + MU + "m) or syringe filter", 1, "unit", "Only if the buffer is stored sterile"));
    }
    return { reagents, consumables: cons, basis: volMl > 0 ? sig(volMl) + " mL final volume" : "one batch" };
  }

  function bomCells(ctx) {
    const parts = ctx.parts;
    const flat = [];
    for (const p of parts) { if (p.primary) flat.push([p.primary.label, p.primary.value]); for (const r of p.rows) flat.push(r); }
    const find = (re) => (flat.find(([k]) => re.test(k)) || [])[1];
    const mix = find(/^mix$/i) || "";
    const mm = /([\d.,]+)\s*(mL|\u00b5L|uL)\s*cells?\s*\+\s*([\d.,]+)\s*(mL|\u00b5L|uL)\s*medium/i.exec(mix);
    const toUl = (v, u) => parseFloat(v.replace(/,/g, "")) * (/^m/i.test(u) ? 1000 : 1);
    const reagents = [];
    const wells = fieldNum(ctx.fields, /^wells/i);
    // "add 500 \u00b5L to each well" carries its own unit; the form field is the fallback (its unit select is read as mL).
    const thenM = /([\d.,]+)\s*(mL|\u00b5L|uL)/i.exec(find(/^then$/i) || "");
    const perWell = thenM ? parseQty(thenM[1] + " " + thenM[2]) : (fieldNum(ctx.fields, /^volume per well/i) > 0 ? parseQty(fieldNum(ctx.fields, /^volume per well/i) + " mL") : null);
    const mlPerWell = perWell ? perWell.base / 1000 : NaN;
    let totalUl = NaN;
    if (mm) {
      const cellsUl = toUl(mm[1], mm[2]), medUl = toUl(mm[3], mm[4]);
      totalUl = cellsUl + medUl;
      const c = { kind: "vol", base: cellsUl }, m2 = { kind: "vol", base: medUl };
      reagents.push({ category: "Reagent", ...fmtBase(c), item: "Cell suspension", aliquot: "", note: "From the counted stock" });
      reagents.push({ category: "Reagent", ...fmtBase(m2), item: "Complete culture medium", aliquot: suggestAliquot(m2), note: "Pre-warm to 37 \u00b0C" });
    } else {
      const live = find(/^live cells$/i);
      reagents.push({ category: "Reagent", item: "Trypan blue, 0.4%", qty: null, unit: "", aliquot: "1 mL aliquot", note: "Equal volume to the cell sample for a 1:1 count" });
      if (live) reagents.push({ category: "Reagent", item: "Cell sample for counting", qty: null, unit: "", aliquot: "", note: "Counted live cells: " + live });
    }
    const cons = [];
    if (wells > 0) {
      const pf = plateFor(mlPerWell);
      cons.push(item("Consumable", pf.label + " tissue-culture plates", Math.ceil(wells / pf.wells), "plates", ceilNote(wells, pf.wells) + " (" + (isFinite(mlPerWell) ? sig(mlPerWell) + " mL per well" : "default format") + ")"));
    }
    if (isFinite(totalUl)) {
      cons.push(item("Consumable", totalUl <= 10000 ? "15 mL conical tubes" : "50 mL conical tubes", 1, "tube", "For the seeding mix"));
      const pip = pipetteFor(totalUl / 1000);
      cons.push(item("Consumable", pip.size + " mL serological pipettes, sterile", pip.n * 2, "pipettes", "One set for the medium and one for the suspension"));
      cons.push(...tipItems([{ ul: isFinite(mlPerWell) ? mlPerWell * 1000 : 1000, count: wells > 0 ? wells : 1 }]));
    } else {
      cons.push(item("Consumable", "Hemocytometer or counting slide", 1, "slide", "Clean and dry; coverslip included"));
      cons.push(item("Consumable", "1.5 mL microcentrifuge tubes", 1, "tube", "For the trypan blue mix"));
      cons.push(...tipItems([{ ul: 20, count: 2 }]));
    }
    return { reagents, consumables: cons, basis: wells > 0 ? wells + " well" + (wells === 1 ? "" : "s") : "one count" };
  }

  function bomLanes(ctx) {
    const tb = ctx.parts.map((p) => p.tables.find((t) => t.head.length > 2)).find(Boolean);
    const reagents = [], transfers = [];
    let n = 0;
    if (tb) {
      n = tb.rows.length;
      tb.head.forEach((hd, c) => {
        const m = /^(.*?)\s*(\u00b5l|ul)\s*$/i.exec(hd);
        if (!m || /conc/i.test(hd)) return;
        const label = m[1].trim();
        const name = /sample/i.test(label) ? "Sample lysate" : /lysis/i.test(label) ? "Lysis buffer (to equalise lanes)" : label + " loading buffer";
        const sum = tb.rows.reduce((s, row) => s + (parseFloat(row[c]) || 0), 0);
        if (sum > 0) { const q = { kind: "vol", base: sum }; reagents.push({ category: "Reagent", ...fmtBase(q), item: name, aliquot: suggestAliquot(q), _q: q, note: "Sum over " + n + " lanes" }); }
        tb.rows.forEach((row) => { const v = parseFloat(row[c]); if (v > 0) transfers.push({ ul: v }); });
      });
    }
    const gels = Math.max(1, Math.ceil(n / 9));
    const cons = [];
    if (n) {
      cons.push(item("Consumable", "1.5 mL microcentrifuge tubes", n, "tubes", "One per sample"));
      cons.push(item("Consumable", "Precast polyacrylamide gels, 10-well", gels, "gels", "ceil(" + n + " / 9) with one ladder lane per gel"));
      cons.push(item("Consumable", "PVDF or nitrocellulose membrane, gel-sized", gels, "sheets", "One per gel"));
      cons.push(...tipItems(transfers.concat([{ ul: 10, count: gels * 2 }])));
    }
    return { reagents, consumables: cons, basis: n + " sample" + (n === 1 ? "" : "s") };
  }

  function bomSolution(ctx) {
    const parts = ctx.parts;
    const allRows = [];
    for (const p of parts) { if (p.primary) allRows.push([p.primary.label, p.primary.value]); for (const r of p.rows) allRows.push(r); }
    const rowVal = (re) => (allRows.find(([k]) => re.test(k)) || [])[1];
    const serial = parts.map((p) => p.tables.find((t) => /tube/i.test(t.head[0] || ""))).find(Boolean);
    if (serial) {
      const col = (re) => serial.head.findIndex((x) => re.test(x));
      const cT = col(/transfer/i), cD = col(/diluent/i);
      let dil = 0, perTube = 0;
      serial.rows.forEach((r) => { const d = parseQty(r[cD]), t = parseQty(r[cT]); if (d) dil += d.base; if (d && t) perTube = Math.max(perTube, d.base + t.base); });
      const n = serial.rows.length;
      const first = parseQty(serial.rows[0] && serial.rows[0][cT]);
      const reagents = [];
      if (dil > 0) { const q = { kind: "vol", base: dil }; reagents.push({ category: "Reagent", ...fmtBase(q), item: "Diluent", aliquot: suggestAliquot(q), note: "Sum over " + n + " tubes" }); }
      if (first) { const q = { kind: "vol", base: first.base }; reagents.push({ category: "Reagent", ...fmtBase(q), item: "Starting stock", aliquot: suggestAliquot(q), note: "Transfer into the first tube" }); }
      return { reagents, basis: n + "-tube series", consumables: [item("Consumable", tubeFor(perTube || 1000), n, "tubes", "One per dilution step"), ...tipItems([{ ul: first ? first.base : 100, count: n }, { ul: dil / Math.max(n, 1), count: n }])] };
    }
    const weigh = rowVal(/^weigh out$/i) || rowVal(/^mass$/i);
    if (weigh && parseQty(weigh)) {
      const q = parseQty(weigh), vol = parseQty(rowVal(/^volume$/i) || "");
      const reagents = [{ category: "Reagent", ...fmtBase(q), item: "Solute (weigh out)", aliquot: suggestAliquot(q), _q: q, note: "Use the formula weight on the bottle, including any hydrate water" }];
      const cons = [item("Consumable", "Weigh boats or weighing paper", 1, "piece", "")];
      if (vol && vol.kind === "vol") {
        const ml = vol.base / 1000;
        const sv = { kind: "vol", base: vol.base };
        reagents.push({ category: "Reagent", ...fmtBase(sv), item: "Solvent (water), to final volume", aliquot: "", note: "Dissolve in less, then bring to volume" });
        cons.push(item("Consumable", ml <= 50 ? tubeFor(vol.base) : (NEXT_BOTTLE_ML.find((s) => s >= ml * 1.25) || 2000) + " mL storage bottle", 1, ml <= 50 ? "tube" : "bottle", "Holds " + sig(ml) + " mL with headroom"));
        if (ml >= 50) cons.push(item("Consumable", "Magnetic stir bar", 1, "bar", ""));
      }
      return { reagents, consumables: cons, basis: "one batch" };
    }
    // C1 V1 = C2 V2: stock and diluent volumes.
    const stock = parseQty(rowVal(/^(add stock|stock volume|v1)/i) || ""), dil2 = parseQty(rowVal(/^(add diluent|diluent)/i) || ""), fin = parseQty(rowVal(/^(final volume|v2)/i) || "");
    const reagents = [];
    if (stock) reagents.push({ category: "Reagent", ...fmtBase(stock), item: "Stock solution", aliquot: suggestAliquot(stock), _q: stock, note: "" });
    if (dil2) reagents.push({ category: "Reagent", ...fmtBase(dil2), item: "Diluent", aliquot: suggestAliquot(dil2), _q: dil2, note: "" });
    const total = fin ? fin.base : (stock ? stock.base : 0) + (dil2 ? dil2.base : 0);
    return { reagents, basis: "one dilution",
      consumables: total > 0 ? [item("Consumable", tubeFor(total), 1, "tube", ""), ...tipItems([...(stock ? [{ ul: stock.base }] : []), ...(dil2 ? [{ ul: dil2.base }] : [])])] : [] };
  }

  const RULES = { pcr: bomPcr, ligation: bomLigation, gibson: bomGibson, buffer: bomBuffer, cells: bomCells, lanes: bomLanes, solution: bomSolution };

  /** The BOM for a tool: {title, basis, reagents, consumables}. ctx = {toolId, title, parts, fields, text}. */
  function buildBom(ctx) {
    const kind = KINDS[ctx.toolId];
    if (!kind) return null;
    const parts = (ctx.parts || []).map((p) => (p.tables && p.rows ? p : normalise(p)));
    const out = RULES[kind](Object.assign({ fields: {}, text: "" }, ctx, { parts }));
    const clean = (it) => { const o = Object.assign({}, it); delete o._q; if (o.category === "Consumable") o.aliquot = ""; return o; };
    return { toolId: ctx.toolId, title: ctx.title, basis: out.basis || "", reagents: out.reagents.map(clean), consumables: out.consumables.map(clean) };
  }

  // ---------- exports ----------
  const qtyText = (it) => (it.qty == null ? "" : String(it.qty));
  function csvCell(v) { const s = String(v == null ? "" : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  /** Procurement CSV: Category,Item,Required_Qty,Unit,Catalog_SKU,Notes (one header row, LF line ends). */
  function toCsv(bom) {
    const lines = [["Category", "Item", "Required_Qty", "Unit", "Catalog_SKU", "Notes"].join(",")];
    for (const it of bom.reagents.concat(bom.consumables)) lines.push([it.category, it.item, qtyText(it), it.unit, it.sku || "", it.note || ""].map(csvCell).join(","));
    return lines.join("\n") + "\n";
  }
  /** A paste-ready checklist for an ELN or a procurement channel. */
  function toMarkdown(bom, url) {
    const line = (it) => "- [ ] " + it.item + (it.qty != null ? ": " + it.qty + (it.unit ? " " + it.unit : "") : "") + (it.sku ? " (Cat# " + it.sku + ")" : "") + (it.aliquot ? " \u2014 stock: " + it.aliquot : "") + (it.note ? " \u2014 " + it.note : "");
    const out = ["**Reagent & Consumable BOM: " + bom.title + "**" + (bom.basis ? " (" + bom.basis + ")" : ""), "", "**Reagents**"];
    out.push(...(bom.reagents.length ? bom.reagents.map(line) : ["- (none inferred)"]), "", "**Lab consumables**");
    out.push(...(bom.consumables.length ? bom.consumables.map(line) : ["- (none inferred)"]), "", "_Estimates for ordering, not a protocol. Calculated locally via " + (url || SITE) + "_");
    return out.join("\n");
  }
  // The three solution calculators are panels of one page.
  const PAGE = { "dilution": "solution-dilution", "serial-dilution": "solution-dilution", "molarity": "solution-dilution" };
  const pageUrl = (toolId) => SITE + "/" + (PAGE[toolId] || toolId) + "-calculator";

  // ---------- DOM ----------
  const h = (...a) => XK.ui.h(...a);
  const svg = (d) => '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + "</svg>";
  const ICON = {
    printer: svg('<path d="M4.5 6V2.5h7V6"/><rect x="2" y="6" width="12" height="5.5" rx="1"/><path d="M4.5 9.5h7v4h-7z"/>'),
    box: svg('<path d="M2 4.5 8 2l6 2.5v7L8 14l-6-2.5z"/><path d="M2 4.5 8 7l6-2.5M8 7v7"/>'),
    close: svg('<path d="m4 4 8 8M12 4l-8 8"/>'),
  };
  const ico = (n) => h("span", { class: "bb-ico", "aria-hidden": "true", html: ICON[n] });
  const activeBody = () => root.document.querySelector(".tool-body");
  function skuMemory() { try { return JSON.parse(root.localStorage.getItem(SKU_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function skuSave(map) { try { root.localStorage.setItem(SKU_KEY, JSON.stringify(map)); } catch (e) { /* private mode */ } }

  function context(toolId, title) {
    const body = activeBody();
    if (!body) return null;
    return { toolId, title, parts: collect(body), fields: fieldsOf(body), text: body.querySelector(".result-card") ? body.querySelector(".result-card").textContent : "" };
  }

  // ---------- print ----------
  /** The bench card node for the current result. Pure of side effects; printCard() attaches and prints it. */
  function benchCardNode(toolId, title, parts) {
    const card = h("div", { class: "bench-print-card", "aria-hidden": "true" });
    card.appendChild(h("h1", { class: "bc-title" }, title));
    card.appendChild(h("p", { class: "bc-meta" }, h("span", null, "Date: ___________"), h("span", null, "Operator: ___________")));
    const box = () => h("span", { class: "bc-box" });
    for (const p of parts) {
      if (p.primary) card.appendChild(h("p", { class: "bc-primary" }, h("strong", null, p.primary.label + ": "), p.primary.value));
      if (p.rows.length) card.appendChild(h("table", { class: "bc-table" }, h("tbody", null, p.rows.map(([k, v]) => h("tr", null, h("td", { class: "bc-chk" }, box()), h("td", null, k), h("td", { class: "bc-num" }, v))))));
      for (const tb of p.tables) {
        card.appendChild(h("table", { class: "bc-table" },
          h("thead", null, h("tr", null, h("th", { class: "bc-chk" }, ""), tb.head.map((c) => h("th", null, c)))),
          h("tbody", null, tb.rows.map((row) => h("tr", null, h("td", { class: "bc-chk" }, /^total/i.test(row[0]) ? null : box()), row.map((c, i) => h("td", { class: i ? "bc-num" : null }, c)))))));
      }
      if (p.steps.length) card.appendChild(h("ol", { class: "bc-steps" }, p.steps.map((s) => h("li", null, box(), s))));
      if (p.note) card.appendChild(h("p", { class: "bc-note" }, p.note));
      if (p.formula) card.appendChild(h("p", { class: "bc-formula" }, p.formula));
      if (p.alerts.length) card.appendChild(h("ul", { class: "bc-alerts" }, p.alerts.map((a) => h("li", null, h("strong", null, a.level === "error" ? "Blocker: " : a.level === "info" ? "Note: " : "Check: "), a.text))));
    }
    card.appendChild(h("p", { class: "bc-foot" }, "Calculated locally via " + pageUrl(toolId)));
    return card;
  }
  function printCard(toolId, title) {
    const body = activeBody();
    if (!body) return false;
    const parts = collect(body);
    if (!parts.length) { if (XK.toast) XK.toast("Nothing to print yet"); return false; }
    const doc = root.document;
    const card = benchCardNode(toolId, title, parts);
    doc.body.appendChild(card);
    doc.body.classList.add("bench-printing");
    let done = false;
    const clean = () => { if (done) return; done = true; doc.body.classList.remove("bench-printing"); card.remove(); root.removeEventListener("afterprint", clean); };
    root.addEventListener("afterprint", clean);
    try { root.print(); } catch (e) { clean(); return false; }
    // Desktop browsers block inside print(); on phones the dialog stays open, so afterprint (or the next tap) clears the card.
    setTimeout(() => { if (!doc.body.classList.contains("bench-printing")) return; doc.addEventListener("pointerdown", clean, { once: true }); }, 1500);
    return true;
  }

  // ---------- modal ----------
  let openEl = null;
  function closeModal() { if (openEl) { openEl.remove(); openEl = null; root.document.removeEventListener("keydown", onKey, true); } }
  function onKey(e) { if (e.key === "Escape") { e.stopPropagation(); closeModal(); } }
  async function copyText(text) {
    try { await root.navigator.clipboard.writeText(text); }
    catch (e) { const t = h("textarea", null); t.value = text; root.document.body.appendChild(t); t.select(); try { root.document.execCommand("copy"); } catch (_) { /* nothing to do */ } t.remove(); }
  }
  function download(name, text, type) {
    const blob = new root.Blob([text], { type });
    const a = h("a", { href: root.URL.createObjectURL(blob), download: name });
    root.document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => root.URL.revokeObjectURL(a.href), 1000);
  }

  function openBom(toolId, title) {
    const ctx = context(toolId, title);
    const bom = ctx && buildBom(ctx);
    if (!bom || (!bom.reagents.length && !bom.consumables.length)) { if (XK.toast) XK.toast("Run a calculation first"); return; }
    closeModal();
    const mem = skuMemory();
    const all = bom.reagents.concat(bom.consumables);
    all.forEach((it) => { const m = mem[it.item]; if (m) { it.sku = m.sku || ""; if (m.notes != null) it.note = m.notes; } });
    const section = (label, items) => h("section", { class: "bb-sec" },
      h("h3", null, label),
      items.length ? h("div", { class: "bb-wrap" }, h("table", { class: "bb-table" },
        h("thead", null, h("tr", null, ["Item", "Qty", "Unit", label === "Reagents" ? "Suggested stock" : "", "Catalog / SKU #", "Notes"].map((c) => h("th", null, c)))),
        h("tbody", null, items.map((it) => {
          const sku = h("input", { type: "text", class: "bb-in", "aria-label": "Catalog number for " + it.item, placeholder: "Catalog #", value: it.sku || "", maxlength: "60" });
          const note = h("input", { type: "text", class: "bb-in", "aria-label": "Notes for " + it.item, value: it.note || "", maxlength: "200" });
          const save = () => { it.sku = sku.value.trim(); it.note = note.value; mem[it.item] = { sku: it.sku, notes: it.note }; skuSave(mem); };
          sku.addEventListener("input", save); note.addEventListener("input", save);
          return h("tr", null, h("td", { class: "bb-item", title: it.item }, it.item), h("td", { class: "bb-num" }, qtyText(it) || "\u2014"), h("td", { class: "bb-unit" }, it.unit || ""),
            h("td", { class: "bb-stock" }, it.aliquot || ""), h("td", null, sku), h("td", null, note));
        })))) : h("p", { class: "bb-empty" }, "Nothing inferred for this section."));
    const mk = h("button", { type: "button", class: "btn bb-btn" }, "Copy Markdown (ELN / Slack)");
    mk.addEventListener("click", async () => { if (XK.trackMetric) XK.trackMetric("bom_exported", toolId); await copyText(toMarkdown(bom, pageUrl(toolId))); mk.textContent = "Copied"; setTimeout(() => { mk.textContent = "Copy Markdown (ELN / Slack)"; }, 1400); });
    const dl = h("button", { type: "button", class: "btn bb-btn" }, "Download Procurement CSV");
    dl.addEventListener("click", () => { if (XK.trackMetric) XK.trackMetric("bom_exported", toolId); download("xook-bom-" + toolId + ".csv", toCsv(bom), "text/csv"); });
    const closeBtn = h("button", { type: "button", class: "bb-x", "aria-label": "Close", title: "Close" }, ico("close"));
    closeBtn.addEventListener("click", closeModal);
    const card = h("div", { class: "bb-card", role: "dialog", "aria-modal": "true", "aria-labelledby": "bb-title" },
      h("header", { class: "bb-head" }, h("div", null, h("h2", { id: "bb-title" }, "Reagent & Consumable BOM"),
        h("p", { class: "bb-sub" }, title + (bom.basis ? " \u00b7 " + bom.basis : ""))), closeBtn),
      section("Reagents", bom.reagents), section("Lab consumables", bom.consumables),
      h("p", { class: "bb-fine" }, "Quantities come from the result on screen, overage included. Consumables are estimates for ordering; catalog numbers stay in this browser."),
      h("footer", { class: "bb-foot" }, mk, dl));
    openEl = h("div", { class: "bb-overlay" }, card);
    openEl.addEventListener("mousedown", (e) => { if (e.target === openEl) closeModal(); });
    root.document.body.appendChild(openEl);
    root.document.addEventListener("keydown", onKey, true);
    const first = card.querySelector("input"); if (first) first.focus({ preventScroll: true }); else closeBtn.focus();
  }

  /** One of the two ghost buttons ("print" or "bom") for a result's action row; null for a tool with no recipe to print. */
  function button(which, toolId, title, r) {
    if (!supports(toolId)) return null;
    // The cell tool shows a counting result and a seeding result; only the seeding one has a recipe.
    if (toolId === "cells" && r) { const n = normalise(r); if (!/^mix$/i.test((n.primary && n.primary.label) || "") && !n.rows.some(([k]) => /^mix$/i.test(k))) return null; }
    if (which === "print") {
      const pr = h("button", { type: "button", class: "btn-copy bb-ghost", title: "Print a one-sheet bench card with check boxes" }, ico("printer"), "Print Bench Card");
      pr.addEventListener("click", () => { if (XK.trackMetric) XK.trackMetric("bench_card_printed", toolId); printCard(toolId, title); });
      return pr;
    }
    const bo = h("button", { type: "button", class: "btn-copy bb-ghost", title: "List the reagents and consumables this run needs" }, ico("box"), "Consumables List");
    bo.addEventListener("click", () => openBom(toolId, title));
    return bo;
  }

  /** Loads the thermal label component on first use (it is a lazy lib), then runs cb. */
  function withLabelLib(cb) {
    if (XK.labelPrint) return cb();
    const src = XK.libs && XK.libs.labelprint;
    if (!src) return;
    const el = root.document.createElement("script");
    el.src = src + (XK.buildId ? "?v=" + XK.buildId : "");
    el.onload = cb;
    root.document.head.appendChild(el);
  }
  /** "Print Thermal Label" with a size picker: key numbers of the result on a compact black-and-white label. */
  function labelControl(toolId, title) {
    const sel = h("select", { class: "bb-label-size", "aria-label": "Label size" },
      [["2.25x1.25", "2.25 \u00d7 1.25 in"], ["2.625x1", "2.625 \u00d7 1 in"]].map(([v, t]) => h("option", { value: v }, t)));
    const saved = (() => { try { return root.localStorage.getItem("xk.thermalLabelSize"); } catch (e) { return null; } })();
    if (saved === "2.25x1.25" || saved === "2.625x1") sel.value = saved;
    const pr = h("button", { type: "button", class: "btn-copy bb-ghost", title: "Print the key numbers on a compact black-and-white label for a thermal lab label printer" }, ico("printer"), "Print Thermal Label");
    sel.addEventListener("change", () => withLabelLib(() => XK.labelPrint.setSizeKey(sel.value)));
    pr.addEventListener("click", () => {
      const body = activeBody(); const parts = body ? collect(body) : [];
      if (!parts.length) { if (XK.toast) XK.toast("Nothing to print yet"); return; }
      if (XK.trackMetric) XK.trackMetric("thermal_label_printed", toolId);
      withLabelLib(() => XK.labelPrint.print(title, parts, sel.value));
    });
    return h("span", { class: "bb-label" }, pr, sel);
  }

  /** Both buttons in one quiet row under the result's own actions; null for a tool with no recipe to print. */
  function row(toolId, title, r) {
    const a = button("print", toolId, title, r), b = button("bom", toolId, title, r);
    return a && b ? h("div", { class: "bb-actions" }, a, labelControl(toolId, title), b) : null;
  }

  XK.benchBom = { setCard, supports, PRINTABLE, KINDS, parseQty, suggestAliquot, tipItems, tubeFor, plateFor, pipetteFor, reagentsFromTable, normalise, collect, buildBom, toCsv, toMarkdown, benchCardNode, printCard, openBom, button, row, closeModal };
  if (typeof module === "object" && module.exports) module.exports = XK.benchBom;
})(typeof globalThis !== "undefined" ? globalThis : this);
