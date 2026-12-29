/**
 * Xook - Bench Sheet: the plan-and-scale stage of a wet-lab run (Bench Sheet -> Bench Mode -> Bench Log).
 *
 * A sheet is plain structured data, so a human checklist stays compatible with downstream tooling:
 *   { schema: "xook.bench-sheet/1", title, n, overage_pct, steps: [
 *       { id, action, reagent, volume_uL, liquid_class, overage_pct, duration_s, notes, scale, done } ] }
 * volume_uL is per reaction (or the fixed amount when scale is false). Everything is stored in this browser
 * (localStorage "xk.benchsheet"); nothing is sent anywhere. No DOM access, so tests run in a bare sandbox.
 *
 * Scaling: total = volume_uL x N x (1 + overage/100) + dead volume of the liquid class. The dead volumes are
 * rule-of-thumb allowances for viscous and volatile stocks, not measured values: calibrate against your own pipettes.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const KEY = "xk.benchsheet";
  const MAX_STEPS = 80;
  const SUB_UL = 1.0;          // dispenses below this are flagged
  const WORKING_MIN_UL = 2.0;  // an intermediate stock should bring the dispense to at least this
  const LIQUID = {
    aqueous: { label: "Aqueous", dead_uL: 0 },
    viscous: { label: "Viscous (glycerol, enzyme stock)", dead_uL: 3 },
    volatile: { label: "Volatile (ethanol, organic)", dead_uL: 2 },
  };
  const ACTIONS = ["add", "sample", "mix", "incubate", "spin", "weigh", "transfer", "note"];

  let uid = 0;
  const newId = () => "s" + Date.now().toString(36) + (uid++).toString(36);
  const num = (v) => { const x = parseFloat(v); return isFinite(x) ? x : 0; };
  const round = (x, d) => { const p = Math.pow(10, d == null ? 2 : d); return Math.round(x * p) / p; };

  function makeStep(p) {
    p = p || {};
    const action = ACTIONS.includes(p.action) ? p.action : (num(p.volume_uL) > 0 ? "add" : "note");
    // A sample step takes its volume from a mass and a measured concentration (ng/uL), so a new reading changes the volume.
    const mass = num(p.mass_ng) > 0 ? num(p.mass_ng) : 0, conc = num(p.conc) > 0 ? num(p.conc) : 0;
    const derived = action === "sample" && mass > 0 && conc > 0 ? round(mass / conc, 3) : 0;
    return {
      id: p.id || newId(),
      action,
      mass_ng: action === "sample" ? mass : 0,
      conc: action === "sample" ? conc : 0,
      final_uL: action === "sample" && num(p.final_uL) > 0 ? num(p.final_uL) : 0,
      tube: action === "sample" ? String(p.tube || "").slice(0, 60) : "",
      reagent: String(p.reagent || "").slice(0, 80),
      volume_uL: derived || (num(p.volume_uL) > 0 ? round(num(p.volume_uL), 3) : 0),
      liquid_class: LIQUID[p.liquid_class] ? p.liquid_class : "aqueous",
      overage_pct: p.overage_pct == null || p.overage_pct === "" ? null : Math.max(0, num(p.overage_pct)),
      duration_s: num(p.duration_s) > 0 ? Math.round(num(p.duration_s)) : 0,
      notes: String(p.notes || "").slice(0, 240),
      scale: p.scale !== false,
      done: !!p.done,
    };
  }
  function emptySheet() { return { schema: "xook.bench-sheet/1", title: "Bench sheet", n: 1, overage_pct: 10, steps: [] }; }
  function normalise(s) {
    const out = emptySheet();
    if (!s || typeof s !== "object") return out;
    out.title = String(s.title || out.title).slice(0, 80);
    out.n = Math.min(1000, Math.max(1, Math.round(num(s.n) || 1)));
    out.overage_pct = s.overage_pct == null ? 10 : Math.min(100, Math.max(0, num(s.overage_pct)));
    out.steps = (Array.isArray(s.steps) ? s.steps : []).slice(0, MAX_STEPS).map(makeStep);
    return out;
  }

  // ---------- scaling and guardrails ----------
  /** {per, total}: per-reaction volume and the volume to prepare, both in microlitres. */
  function scaled(step, sheet) {
    const v = step.volume_uL;
    if (!(v > 0)) return { per: 0, total: 0, dead: 0 };
    if (step.scale === false || step.action === "sample") return { per: v, total: v, dead: 0 };
    const ov = step.overage_pct == null ? sheet.overage_pct : step.overage_pct;
    const dead = (LIQUID[step.liquid_class] || LIQUID.aqueous).dead_uL;
    return { per: v, total: round(v * sheet.n * (1 + ov / 100) + dead, 3), dead };
  }
  /** A sub-microlitre dispense with a suggested intermediate working stock, or null. */
  function guard(step) {
    const v = step.volume_uL;
    if (!(v > 0) || v >= SUB_UL || step.action === "note") return null;
    const factor = Math.max(2, Math.ceil(WORKING_MIN_UL / v));
    const take = 1;
    return { level: "warn", volume_uL: v, factor, intermediate: { take_uL: take, diluent_uL: take * (factor - 1) }, dispense_uL: round(v * factor, 2),
      text: "Dispensing " + round(v, 3) + " \u00b5L is below the range where air-displacement pipettes stay accurate (CV rises steeply under about 1 \u00b5L). Make a 1:" + factor + " working stock (" + take + " \u00b5L stock + " + take * (factor - 1) + " \u00b5L diluent) and add " + round(v * factor, 2) + " \u00b5L instead." };
  }
  const guards = (sheet) => sheet.steps.map((s) => ({ id: s.id, step: s, g: guard(s) })).filter((x) => x.g);

  /** A tube value with its unit as ng per uL, or null when the unit is not a mass concentration. */
  function concToNgUl(value, unit) {
    const v = num(value);
    const u = String(unit || "").toLowerCase().replace(/\u03bc/g, "\u00b5").replace(/\s+/g, "");
    const F = { "ng/\u00b5l": 1, "ng/ul": 1, "\u00b5g/\u00b5l": 1000, "ug/ul": 1000, "mg/ml": 1000, "ng/ml": 0.001, "\u00b5g/ml": 1, "ug/ml": 1 };
    return v > 0 && F[u] ? v * F[u] : null;
  }

  // ---------- parsing a calculator result ----------
  const VOL_UNITS = { nl: 0.001, "\u00b5l": 1, ul: 1, "\u03bcl": 1, ml: 1000, l: 1e6 };
  /** "12.5 \u00b5L", "1.2 mL" -> microlitres, or null for anything that is not a volume. */
  function parseVolume(text) {
    const m = String(text == null ? "" : text).replace(/\u00a0/g, " ").match(/(\d+(?:[.,]\d+)?)\s*(nL|\u00b5L|\u03bcL|uL|mL|L)\b/i);
    if (!m) return null;
    const f = VOL_UNITS[m[2].toLowerCase()];
    return f ? round(parseFloat(m[1].replace(",", ".")) * f, 4) : null;
  }
  const cellText = (v) => String(v instanceof Object && "textContent" in v ? v.textContent : v == null ? "" : v).replace(/\s+/g, " ").trim();
  function durationOf(text) {
    const b = XK.benchMode;
    const s = b && b.parseTimer ? b.parseTimer(text) : null;
    return s || 0;
  }
  /** Steps for a tool result: a table's rows (name first, amount last), else its label/value rows, then its numbered steps. */
  function fromResult(result, title) {
    const out = [];
    const r = result || {};
    const add = (name, amount) => {
      const vol = parseVolume(amount);
      out.push(makeStep({ action: vol ? "add" : "weigh", reagent: name, volume_uL: vol || 0, scale: false, notes: vol ? "From " + (title || "a calculator") : cellText(amount) }));
    };
    if (r.table && r.table.rows && r.table.rows.length) {
      r.table.rows.forEach((row) => { if (row.length >= 2 && cellText(row[0])) add(cellText(row[0]), cellText(row[row.length - 1])); });
    } else {
      (r.rows || []).forEach((row) => { if (row && row.length >= 2) add(cellText(row[0]), cellText(row[1])); });
      if (!(r.rows || []).length && r.primary) add(cellText(r.primary.label), cellText(r.primary.value));
    }
    (r.steps || r.bench || []).forEach((t) => {
      const text = cellText(t);
      if (text) out.push(makeStep({ action: "note", reagent: "", notes: text, duration_s: durationOf(text) }));
    });
    return out;
  }

  // ---------- starter templates ----------
  const T = (reagent, vol, liquid, notes) => ({ action: "add", reagent, volume_uL: vol, liquid_class: liquid || "aqueous", notes: notes || "" });
  const N = (notes, dur, action) => ({ action: action || "note", notes, duration_s: dur || 0 });
  const TEMPLATES = [
    { id: "pcr-gel", title: "PCR setup and agarose gel check", n: 8, overage_pct: 10, steps: [
      N("Thaw reagents and keep everything on ice."),
      T("2\u00d7 PCR master mix", 12.5, "viscous"), T("Forward primer (10 \u00b5M)", 1.25), T("Reverse primer (10 \u00b5M)", 1.25), T("Template DNA", 1), T("Nuclease-free water", 9),
      N("Mix gently and spin down; place in the thermocycler.", 0, "mix"),
      N("Run the cycling programme for your polymerase (see its datasheet).", 5400, "incubate"),
      N("Cast or load a 1% agarose gel with a DNA stain; load 5 \u00b5L per lane with a ladder.", 0),
      N("Run at about 100 V until the dye front is two thirds down, then image.", 1800, "incubate") ] },
    { id: "digest-ligation", title: "Restriction digest and T4 ligation", n: 4, overage_pct: 10, steps: [
      N("Keep enzymes and ligase on ice; take them out last."),
      T("Plasmid or PCR DNA (about 1 \u00b5g)", 2), T("10\u00d7 restriction buffer", 2), T("Restriction enzyme", 1, "viscous", "Keep enzyme below 10% of the reaction volume (glycerol)."), T("Nuclease-free water", 15),
      N("Digest at the enzyme's temperature (usually 37 \u00b0C), 60 min.", 3600, "incubate"),
      N("Heat-inactivate if the enzyme allows it (often 65 \u00b0C, 20 min) or clean up the DNA.", 1200, "incubate"),
      T("Digested vector", 1), T("Digested insert (about 3:1 molar excess)", 3), T("10\u00d7 T4 ligase buffer", 1, "viscous", "Thaw buffer on ice; ATP degrades with repeated freeze-thaw."), T("T4 DNA ligase", 1, "viscous"), T("Nuclease-free water", 4),
      N("Ligate for 10 min at room temperature (cohesive ends) or 16 \u00b0C overnight.", 600, "incubate") ] },
    { id: "ripa-wb", title: "Cell lysis (RIPA) and Western blot prep", n: 6, overage_pct: 10, steps: [
      N("Chill PBS and RIPA on ice; keep plates on ice."),
      N("Wash cells twice with ice-cold PBS and aspirate fully."),
      T("RIPA buffer", 150, "viscous", "Per well of a 6-well plate."), T("Protease inhibitor cocktail (100\u00d7)", 1.5),
      N("Scrape, collect, and lyse on ice for 30 min.", 1800, "incubate"),
      N("Spin at 14,000 \u00d7 g for 15 min at 4 \u00b0C; keep the supernatant.", 900, "spin"),
      N("Measure protein (for example by BCA) and normalise the samples."),
      T("Lysate (normalised)", 22.5), T("4\u00d7 Laemmli sample buffer", 7.5, "viscous"),
      N("Heat at 95 \u00b0C for 5 min, then load the gel.", 300, "incubate") ] },
    { id: "thaw-seed", title: "Cell thawing, counting and plate seeding", n: 24, overage_pct: 10, steps: [
      N("Warm complete medium to 37 \u00b0C.", 900, "incubate"),
      N("Thaw the cryovial in a 37 \u00b0C water bath until a small ice crystal remains (about 2 min).", 120, "incubate"),
      T("Pre-warmed medium (dilute the cells dropwise into 9 mL first)", 9000),
      N("Spin at 300 \u00d7 g for 5 min, aspirate, resuspend in 1 mL medium.", 300, "spin"),
      T("Cell suspension for counting", 10), T("Trypan blue (0.4%)", 10),
      N("Count viable cells and calculate the density needed for seeding."),
      T("Cell suspension per well (about 5,000 cells in a 96-well plate)", 100),
      N("Rock the plate gently, then incubate at 37 \u00b0C, 5% CO2.") ] },
  ];
  const templateById = (id) => TEMPLATES.find((t) => t.id === id) || null;
  function fromTemplate(id) {
    const t = templateById(id);
    if (!t) return emptySheet();
    return normalise({ title: t.title, n: t.n, overage_pct: t.overage_pct, steps: t.steps });
  }

  // ---------- storage ----------
  let memory = null;
  const listeners = [];
  const hasLocal = () => { try { return typeof localStorage !== "undefined" && localStorage !== null; } catch (e) { return false; } };
  function read() {
    if (memory) return normalise(memory);
    if (hasLocal()) { try { const raw = localStorage.getItem(KEY); if (raw) return normalise(JSON.parse(raw)); } catch (e) { /* corrupt: start clean */ } }
    return emptySheet();
  }
  function write(sheet) {
    const s = normalise(sheet);
    if (hasLocal()) { try { localStorage.setItem(KEY, JSON.stringify(s)); memory = null; } catch (e) { memory = s; } } else memory = s;
    listeners.forEach((f) => { try { f(s); } catch (e) { /* a listener must not break saving */ } });
    return s;
  }
  function onChange(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; }
  /** Appends steps and returns the new count, or -1 when the sheet is full. */
  function append(steps, title) {
    const s = read();
    if (s.steps.length + steps.length > MAX_STEPS) return -1;
    if (!s.steps.length && title && s.title === "Bench sheet") s.title = String(title).slice(0, 80);
    s.steps = s.steps.concat(steps.map(makeStep));
    write(s);
    return s.steps.length;
  }
  const count = () => read().steps.length;

  /** A concentration measured at the bench goes back onto the Active Tube it came from, when that tube holds a mass concentration. */
  function writeBack(tubeName, conc) {
    const T = XK.tubes;
    if (!T || !T.setValue || !tubeName) return false;
    const t = T.all().find((x) => x.name === tubeName);
    if (!t) return false;
    const f = concToNgUl(1, t.unit);
    return f ? T.setValue(t.id, Math.round((conc / f) * 1000) / 1000) : false;
  }

  // ---------- outputs ----------
  const fmt = (x) => (Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : String(round(x, 2)));
  const clock = (sec) => { const m = Math.round(sec / 60); return m >= 1 ? m + " min" : sec + " s"; };
  /** The line a person reads for one step: "Add 12.5 \u00b5L x 8 = 110 \u00b5L  2x master mix" and so on. */
  function stepText(step, sheet) {
    const sc = scaled(step, sheet);
    const parts = [];
    if (sc.total > 0) parts.push((step.action === "add" || step.action === "transfer" ? "Add " : "") + fmt(sc.total) + " \u00b5L " + (step.reagent || ""));
    else parts.push(step.reagent || "");
    if (step.notes) parts.push(step.notes);
    if (step.duration_s) parts.push("(" + clock(step.duration_s) + ")");
    return parts.map((p) => p.trim()).filter(Boolean).join(" \u2013 ");
  }
  /** Steps shaped for the Bench Mode overlay: {text, seconds, volume}. */
  function toBenchSteps(sheet) {
    return sheet.steps.map((s) => {
      const out = { text: stepText(s, sheet), seconds: s.duration_s || null, id: s.id, reagent: s.reagent, volume: scaled(s, sheet).total || 0 };
      if (s.action === "sample") { out.bind = { tube: s.tube, mass_ng: s.mass_ng, conc: s.conc, final_uL: s.final_uL, onConc: (c) => writeBack(s.tube, c) }; out.tubes = sheet.n; }
      else if (s.action === "transfer" && sheet.n > 1) out.tubes = sheet.n;
      return out;
    });
  }
  function toRunJson(sheet) {
    return { schema: "xook.bench-sheet/1", title: sheet.title, n: sheet.n, overage_pct: sheet.overage_pct,
      steps: sheet.steps.map((s) => Object.assign({ action: s.action, reagent: s.reagent, volume_uL: s.volume_uL, liquid_class: s.liquid_class, overage_pct: s.overage_pct == null ? sheet.overage_pct : s.overage_pct, duration_s: s.duration_s, notes: s.notes }, s.action === "sample" ? { tube: s.tube, mass_ng: s.mass_ng, conc_ng_per_uL: s.conc, final_uL: s.final_uL } : {})) };
  }
  const tsv = (v) => String(v == null ? "" : v).replace(/[\t\r\n]+/g, " ");
  /** A worklist the Robot Protocol Compiler reads. Source and destination wells are left for the compiler's deck. */
  function toWorklist(sheet) {
    const cols = ["Action", "Reagent", "Source_Labware", "Source_Well", "Dest_Labware", "Dest_Well", "Volume_uL", "Mix_Cycles", "Liquid_Class", "Seconds", "Note"];
    const rows = [cols.join("\t")];
    sheet.steps.forEach((s) => {
      const sc = scaled(s, sheet);
      const note = [s.notes, s.liquid_class !== "aqueous" ? "liquid class: " + s.liquid_class : ""].filter(Boolean).join("; ");
      let r;
      if ((s.action === "add" || s.action === "transfer") && sc.total > 0) r = { Action: "transfer", Reagent: s.reagent, Volume_uL: sc.total, Note: note };
      else if (s.duration_s > 0 && (s.action === "incubate" || s.action === "spin")) r = { Action: "delay", Seconds: s.duration_s, Note: s.notes };
      else r = { Action: "comment", Note: [s.reagent, s.notes].filter(Boolean).join(": ") };
      rows.push(cols.map((c) => tsv(r[c])).join("\t"));
    });
    return rows.join("\n");
  }
  const toRobotPayload = (sheet) => ({ kind: "robot-worklist", json: toWorklist(sheet), title: sheet.title });

  // ---------- sharing ----------
  const b64 = (s) => (typeof btoa === "function" ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, "utf8").toString("base64")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64 = (s) => { const t = s.replace(/-/g, "+").replace(/_/g, "/"); const p = t + "===".slice((t.length + 3) % 4); return typeof atob === "function" ? decodeURIComponent(escape(atob(p))) : Buffer.from(p, "base64").toString("utf8"); };
  /** The sheet as a URL-safe string (checkmarks are not shared: a handoff starts unchecked). */
  function encode(sheet) {
    const j = toRunJson(sheet);
    return b64(JSON.stringify({ t: j.title, n: j.n, o: j.overage_pct, s: sheet.steps.map((s) => [s.action, s.reagent, s.volume_uL, s.liquid_class, s.overage_pct, s.duration_s, s.notes, s.scale ? 1 : 0]) }));
  }
  function decode(text) {
    try {
      const j = JSON.parse(unb64(String(text)));
      return normalise({ title: j.t, n: j.n, overage_pct: j.o, steps: (j.s || []).map((a) => ({ action: a[0], reagent: a[1], volume_uL: a[2], liquid_class: a[3], overage_pct: a[4], duration_s: a[5], notes: a[6], scale: a[7] !== 0 })) });
    } catch (e) { return null; }
  }
  /** Plain text for a notebook or chat, with every total worked out. */
  function toText(sheet) {
    const lines = [sheet.title + " (N = " + sheet.n + ", +" + fmt(sheet.overage_pct) + "% overage)"];
    sheet.steps.forEach((s, i) => lines.push((i + 1) + ". " + stepText(s, sheet) + (s.done ? " [done]" : "")));
    return lines.join("\n");
  }

  XK.benchSheet = { KEY, MAX_STEPS, SUB_UL, LIQUID, ACTIONS, TEMPLATES, makeStep, emptySheet, normalise, scaled, guard, guards, parseVolume, concToNgUl, fromResult,
    templateById, fromTemplate, read, write, onChange, append, count, stepText, toBenchSteps, toRunJson, toWorklist, toRobotPayload, encode, decode, toText, fmt };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.benchSheet;
})(typeof globalThis !== "undefined" ? globalThis : this);
