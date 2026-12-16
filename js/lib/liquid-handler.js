/*
 * Xook - automated liquid handler dry run: the pure logic behind the virtual deck.
 *
 * A protocol is a list of source tubes (reagent, fill volume, concentration, DMSO %) and a list of
 * transfers (source, destination wells, volume). simulate() replays the transfers one at a time on a
 * virtual deck and enforces three physical rules before anything is exported:
 *
 *   1. Dead volume and overflow: a tube is never drawn below its dead volume (the cone that a pipette
 *      cannot reach without taking air) and a well never holds more than its safe maximum. A step that
 *      would break either is blocked, and the fill volume that would have made it pass is reported.
 *   2. Tip state: a tip is reused only while the liquid it picks up next carries at least as much of
 *      every reagent and of DMSO as the tip has already touched (low to high concentration, same
 *      reagent). A different reagent or a high-to-low step drops the tip and picks up a new one.
 *   3. Solvent limit: the DMSO fraction of every well after all transfers is checked against a limit.
 *
 * A tip that has aspirated from a plate well (or been dipped into one to mix) holds well liquid, so it
 * is never put into a source tube again: the next tube step forces a new tip ("well-carryover").
 *
 * Optional behaviours: a Liquid_Class per source tube (Aqueous, Viscous, Volatile) that changes the
 * compiled flow rates, post-aspiration dwell and blow-out; auto-mix of wells that receive several
 * liquids or that are later used as a source; and a multi-dispense (distribute) transfer mode.
 *
 * Model limits: volumes are additive, dispensing is assumed to be above the liquid (no tip contact
 * in the destination) except when a mix is added, and evaporation and carry-over inside the tip are not
 * modelled. Flow-rate factors, dwell and the runtime estimate are generic values, not calibrations.
 * A reagent without a concentration is treated as a neutral diluent and never forces a tip change.
 * The output is a rehearsal of protocol logic, not a calibration of a robot.
 *
 * No DOM and no dependencies, so the whole module is tested in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const PLATE_MAX_UL = 200;        // safe working volume of one well of a 96-well plate
  const DMSO_LIMIT_PCT = 0.1;      // % v/v above which most cell lines show solvent toxicity
  const PLATE_ROWS = "ABCDEFGH";
  const PLATE_COLS = 12;
  const TIPS_PER_RACK = 96;
  // Liquid classes: how the compiled script treats a source. Factors scale the pipette's default flow rate.
  const LIQUID_CLASSES = ["Aqueous", "Viscous", "Volatile"];
  const VISCOUS_FLOW_FACTOR = 0.3;   // aspirate and dispense at 30% of the default flow rate
  const VISCOUS_DWELL_S = 1.5;       // seconds to wait after aspirating, so the liquid can follow the plunger
  const MIX_REPS = 3;
  // Rough time per action (seconds) for the runtime estimate; deck travel is folded into these.
  const TIME_S = { pick_up_tip: 6, drop_tip: 4, move: 3, blow_out: 2, mix_rep_overhead: 1 };

  const TUBES = {
    "1.5 mL": { label: "1.5 mL tube", deadUl: 15, maxUl: 1500, rows: 4, cols: 6, labware: "opentrons_24_tuberack_eppendorf_1.5ml_safelock_snapcap" },
    "15 mL": { label: "15 mL tube", deadUl: 100, maxUl: 15000, rows: 3, cols: 5, labware: "opentrons_15_tuberack_falcon_15ml_conical" },
  };
  const TUBE_ORDER = ["1.5 mL", "15 mL"];

  const PIPETTES = {
    "ot2-p20": { robot: "ot2", flowUlS: 7.56, label: "OT-2 P20 single-channel (1-20 uL)", minUl: 1, maxUl: 20, instrument: "p20_single_gen2", mount: "left", tiprack: "opentrons_96_tiprack_20ul" },
    "ot2-p300": { robot: "ot2", flowUlS: 92.86, label: "OT-2 P300 single-channel (20-300 uL)", minUl: 20, maxUl: 300, instrument: "p300_single_gen2", mount: "right", tiprack: "opentrons_96_tiprack_300ul" },
    "ot2-p1000": { robot: "ot2", flowUlS: 137.35, label: "OT-2 P1000 single-channel (100-1000 uL)", minUl: 100, maxUl: 1000, instrument: "p1000_single_gen2", mount: "right", tiprack: "opentrons_96_tiprack_1000ul" },
    "flex-50": { robot: "flex", flowUlS: 35, label: "Flex 1-channel 50 uL (1-50 uL)", minUl: 1, maxUl: 50, instrument: "flex_1channel_50", mount: "left", tiprack: "opentrons_flex_96_tiprack_50ul" },
    "flex-1000": { robot: "flex", flowUlS: 160, label: "Flex 1-channel 1000 uL (5-1000 uL)", minUl: 5, maxUl: 1000, instrument: "flex_1channel_1000", mount: "left", tiprack: "opentrons_flex_96_tiprack_1000ul" },
  };
  const DEFAULT_PIPETTE = "ot2-p300";

  const DECKS = {
    ot2: { plate: "2", tubes: { "1.5 mL": "1", "15 mL": "4" }, tipSlots: ["3", "5", "6", "7", "8", "9", "10", "11"], apiLevel: "2.15" },
    flex: { plate: "B1", tubes: { "1.5 mL": "C1", "15 mL": "C2" }, tipSlots: ["A1", "A2", "B2", "B3", "C3", "D1", "D2", "D3"], trash: "A3", apiLevel: "2.19" },
  };
  const PLATE_LABWARE = "nest_96_wellplate_200ul_flat";

  const SOURCE_HEADER = ["ID", "Reagent", "Tube", "Position", "Volume_uL", "Conc", "DMSO_pct", "Liquid_Class"];
  const TRANSFER_HEADER = ["Source", "Dest", "Volume_uL"];
  const CSV_HEADER = ["Step", "Action", "Source_Slot", "Source_Well", "Dest_Well", "Volume_uL", "Tip_Change", "DMSO_Pct"];

  const fmt = (v, dp) => {
    if (typeof v !== "number" || !isFinite(v)) return "";
    return String(+v.toFixed(dp === undefined ? 3 : dp));
  };
  const sig = (v) => (typeof v === "number" && isFinite(v) ? String(+v.toPrecision(4)) : "");

  // ---------------------------------------------------------------- wells

  const wellName = (r, c) => PLATE_ROWS[r] + (c + 1);
  function parseWell(name) {
    const m = /^([A-H])(\d{1,2})$/i.exec(String(name == null ? "" : name).trim());
    if (!m) return null;
    const c = parseInt(m[2], 10) - 1;
    if (c < 0 || c >= PLATE_COLS) return null;
    return { r: PLATE_ROWS.indexOf(m[1].toUpperCase()), c };
  }
  const normWell = (name) => { const w = parseWell(name); return w ? wellName(w.r, w.c) : null; };

  /**
   * "A1", "A1:A3" or "A1-B2" (a rectangle, row by row) and any list of them separated by commas,
   * semicolons or spaces. Returns {wells, bad}: the wells in order, and the tokens that were not wells.
   */
  function expandWells(text) {
    const wells = [], bad = [];
    const tokens = String(text == null ? "" : text).split(/[\s,;]+/).filter(Boolean);
    for (const tok of tokens) {
      const m = /^([A-Ha-h]\d{1,2})\s*[:\-]\s*([A-Ha-h]\d{1,2})$/.exec(tok);
      if (m) {
        const a = parseWell(m[1]), b = parseWell(m[2]);
        if (!a || !b) { bad.push(tok); continue; }
        for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) {
          for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) wells.push(wellName(r, c));
        }
      } else {
        const w = normWell(tok);
        if (w) wells.push(w); else bad.push(tok);
      }
    }
    return { wells, bad };
  }

  /** The first n wells of a plate, row by row, written as the shortest list of row ranges. */
  function wellRanges(n) {
    const out = [];
    let left = Math.max(0, Math.min(PLATE_ROWS.length * PLATE_COLS, Math.floor(n)));
    for (let r = 0; left > 0 && r < PLATE_ROWS.length; r++) {
      const k = Math.min(PLATE_COLS, left);
      out.push(k === 1 ? wellName(r, 0) : wellName(r, 0) + ":" + wellName(r, k - 1));
      left -= k;
    }
    return out.join(", ");
  }

  // ---------------------------------------------------------------- tables

  const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]/g, "");

  function splitLine(line, delim) {
    if (delim === "\t") return line.split("\t").map((s) => s.trim());
    const out = [];
    let cur = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { out.push(cur.trim()); cur = ""; } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  /** Text to {rows: [{cells, line}]}; blank lines and lines that start with # are dropped. */
  function readRows(text) {
    const lines = String(text == null ? "" : text).split(/\r?\n/);
    const keep = [];
    lines.forEach((l, i) => { if (l.trim() !== "" && !/^\s*#/.test(l)) keep.push({ text: l, line: i + 1 }); });
    const delim = keep.some((l) => l.text.includes("\t")) ? "\t" : ",";
    return keep.map((l) => ({ cells: splitLine(l.text, delim), line: l.line }));
  }

  const SOURCE_COLS = {
    id: (n) => n === "id" || n === "tubeid" || n === "key" || n === "label",
    reagent: (n) => n.indexOf("reagent") === 0 || n === "name" || n === "content" || n === "contents" || n === "liquid",
    tube: (n) => n === "tube" || n === "tubetype" || n === "container",
    position: (n) => n === "position" || n === "pos" || n === "rackwell" || n === "well",
    volume: (n) => n.indexOf("vol") === 0 || n === "fill",
    conc: (n) => n.indexOf("conc") === 0,
    dmso: (n) => n.indexOf("dmso") === 0,
    liquidClass: (n) => n === "liquidclass" || n === "class" || n === "lc",
  };
  const SOURCE_ORDER = ["id", "reagent", "tube", "position", "volume", "conc", "dmso", "liquidClass"];
  const TRANSFER_COLS = {
    source: (n) => n === "source" || n === "from" || n === "src" || n === "sourceid",
    dest: (n) => n === "dest" || n === "destination" || n === "to" || n === "well" || n === "wells" || n === "target" || n === "destwells",
    volume: (n) => n.indexOf("vol") === 0 || n === "ul" || n === "amount",
  };
  const TRANSFER_ORDER = ["source", "dest", "volume"];

  /** Which column index holds each field; header is true when the first row names the columns. */
  function mapColumns(first, tests, order) {
    const index = {};
    first.forEach((cell, i) => {
      const n = norm(cell);
      for (const key of Object.keys(tests)) if (index[key] === undefined && tests[key](n)) { index[key] = i; break; }
    });
    if (Object.keys(index).length >= 2) return { index, header: true };
    const positional = {};
    order.forEach((key, i) => { positional[key] = i; });
    return { index: positional, header: false };
  }

  const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;
  /** "" -> null, a number -> the number, anything else -> NaN. A trailing % is allowed. */
  function numOrNull(s) {
    const t = String(s == null ? "" : s).trim().replace(/%$/, "").trim();
    if (t === "") return null;
    return NUMBER.test(t) ? parseFloat(t) : NaN;
  }

  /** "1.5", "1.5 mL", "eppendorf" -> "1.5 mL"; "15", "15ml", "falcon" -> "15 mL"; blank -> ""; anything else -> null. */
  const normTube = (s) => {
    const raw = String(s == null ? "" : s).trim().toLowerCase().replace(/\s+/g, "").replace(/tube$/, "");
    if (raw === "") return "";
    if (raw === "1.5" || raw === "1.5ml" || raw === "eppendorf" || raw === "microcentrifuge" || raw === "2ml") return "1.5 mL";
    if (raw === "15" || raw === "15ml" || raw === "falcon" || raw === "conical") return "15 mL";
    return null;
  };

  /** "", "water" -> "Aqueous"; "viscous", "glycerol" -> "Viscous"; "volatile" -> "Volatile"; anything else -> null. */
  function normLiquidClass(s) {
    const raw = String(s == null ? "" : s).trim().toLowerCase();
    if (raw === "" || raw === "aqueous" || raw === "aq" || raw === "water") return "Aqueous";
    if (raw === "viscous" || raw === "glycerol") return "Viscous";
    if (raw === "volatile" || raw === "organic") return "Volatile";
    return null;
  }
  const CLASS_RANK = { Aqueous: 0, Volatile: 1, Viscous: 2 };

  function tubePositions(type) {
    const t = TUBES[type], out = [];
    for (let c = 0; c < t.cols; c++) for (let r = 0; r < t.rows; r++) out.push("ABCDEFGH"[r] + (c + 1));
    return out;
  }
  function parseTubePosition(type, s) {
    const m = /^([A-H])(\d{1,2})$/i.exec(String(s || "").trim());
    if (!m) return null;
    const pos = m[1].toUpperCase() + parseInt(m[2], 10);
    return tubePositions(type).includes(pos) ? pos : null;
  }

  /**
   * The source tube table. Returns {sources, errors}. A blank Tube is picked from the fill volume
   * (15 mL above 1.5 mL), and a blank Position takes the next free place in that rack, column by column.
   */
  function parseSources(text) {
    const errors = [], sources = [];
    const rows = readRows(text);
    if (!rows.length) return { sources, errors };
    const map = mapColumns(rows[0].cells, SOURCE_COLS, SOURCE_ORDER);
    const body = map.header ? rows.slice(1) : rows;
    const cell = (r, key) => (map.index[key] === undefined ? "" : (r.cells[map.index[key]] || ""));
    const seen = new Set();
    for (const r of body) {
      const id = cell(r, "id").trim();
      const where = "Source table line " + r.line;
      if (!id) { errors.push({ code: "parse", line: r.line, message: where + ": every tube needs an ID." }); continue; }
      if (seen.has(id.toUpperCase())) { errors.push({ code: "parse", line: r.line, message: where + ": the ID " + id + " is used twice." }); continue; }
      seen.add(id.toUpperCase());
      const volume = numOrNull(cell(r, "volume")), conc = numOrNull(cell(r, "conc")), dmso = numOrNull(cell(r, "dmso"));
      if (volume === null || isNaN(volume) || !(volume > 0)) { errors.push({ code: "parse", line: r.line, message: where + ": " + id + " needs a fill volume above zero (uL)." }); continue; }
      if (conc !== null && (isNaN(conc) || conc < 0)) { errors.push({ code: "parse", line: r.line, message: where + ": the concentration of " + id + " is not a number." }); continue; }
      if (dmso !== null && (isNaN(dmso) || dmso < 0 || dmso > 100)) { errors.push({ code: "parse", line: r.line, message: where + ": the DMSO % of " + id + " has to be between 0 and 100." }); continue; }
      let tube = normTube(cell(r, "tube"));
      if (tube === null) { errors.push({ code: "parse", line: r.line, message: where + ": the tube type of " + id + " has to be 1.5 mL or 15 mL." }); continue; }
      if (tube === "") tube = volume > TUBES["1.5 mL"].maxUl ? "15 mL" : "1.5 mL";
      const liquidClass = normLiquidClass(cell(r, "liquidClass"));
      if (liquidClass === null) { errors.push({ code: "parse", line: r.line, message: where + ": the Liquid_Class of " + id + " has to be Aqueous, Viscous or Volatile." }); continue; }
      sources.push({ liquidClass, id, reagent: cell(r, "reagent").trim() || id, tube, position: cell(r, "position").trim(), volumeUl: volume,
        conc: conc !== null && conc > 0 ? conc : null, dmsoPct: dmso || 0, line: r.line });
    }
    // Racks: explicit positions first, so that a blank one never takes a place somebody asked for.
    const taken = { "1.5 mL": new Set(), "15 mL": new Set() };
    for (const s of sources) {
      if (!s.position) continue;
      const pos = parseTubePosition(s.tube, s.position);
      if (!pos) { errors.push({ code: "position", sourceId: s.id, message: "Tube " + s.id + ": position " + s.position + " does not exist in the " + TUBES[s.tube].label + " rack (" + TUBES[s.tube].rows + " x " + TUBES[s.tube].cols + ")." }); s.position = ""; s.badPosition = true; continue; }
      if (taken[s.tube].has(pos)) { errors.push({ code: "position", sourceId: s.id, message: "Tube " + s.id + ": position " + pos + " in the " + TUBES[s.tube].label + " rack is already taken." }); s.position = ""; s.badPosition = true; continue; }
      s.position = pos; taken[s.tube].add(pos);
    }
    for (const s of sources) {
      if (s.position || s.badPosition) continue;
      const free = tubePositions(s.tube).find((p) => !taken[s.tube].has(p));
      if (!free) { errors.push({ code: "position", sourceId: s.id, message: "Tube " + s.id + ": the " + TUBES[s.tube].label + " rack is full (" + TUBES[s.tube].rows * TUBES[s.tube].cols + " places)." }); s.badPosition = true; continue; }
      s.position = free; taken[s.tube].add(free);
    }
    return { sources, errors };
  }

  /**
   * The transfer table. Source is a tube ID or plate:A1 (a well of the destination plate). Dest may be
   * several wells; each gets its own aspirate and dispense of Volume. Returns {steps, errors}.
   */
  function parseTransfers(text) {
    const errors = [], steps = [];
    const rows = readRows(text);
    if (!rows.length) return { steps, errors };
    const map = mapColumns(rows[0].cells, TRANSFER_COLS, TRANSFER_ORDER);
    const body = map.header ? rows.slice(1) : rows;
    const cell = (r, key) => (map.index[key] === undefined ? "" : (r.cells[map.index[key]] || ""));
    for (const r of body) {
      const where = "Transfer table line " + r.line;
      const src = cell(r, "source").trim();
      const volume = numOrNull(cell(r, "volume"));
      if (!src) { errors.push({ code: "parse", line: r.line, message: where + ": no source." }); continue; }
      if (volume === null || isNaN(volume) || !(volume > 0)) { errors.push({ code: "parse", line: r.line, message: where + ": the volume has to be a number above zero (uL)." }); continue; }
      const w = /^(?:plate\s*[:\s]\s*|@)\s*([A-Ha-h]\d{1,2})$/i.exec(src);
      let source;
      if (w) {
        const well = normWell(w[1]);
        if (!well) { errors.push({ code: "parse", line: r.line, message: where + ": " + src + " is not a well of a 96-well plate." }); continue; }
        source = { kind: "well", well };
      } else source = { kind: "tube", id: src };
      const dests = expandWells(cell(r, "dest"));
      if (dests.bad.length) { errors.push({ code: "parse", line: r.line, message: where + ": " + dests.bad.join(", ") + " is not a well of a 96-well plate (A1 to H12)." }); continue; }
      if (!dests.wells.length) { errors.push({ code: "parse", line: r.line, message: where + ": no destination well." }); continue; }
      for (const well of dests.wells) steps.push({ line: r.line, source, dest: well, volumeUl: volume });
    }
    return { steps, errors };
  }

  // ---------------------------------------------------------------- the dry run

  const sameOrMore = (now, before) => now >= before * (1 - 1e-9) - 1e-12;
  /** Why a tip that has touched `tip` cannot go into `liquid`, or null when it can. */
  function tipConflict(tip, liquid) {
    // A tip that has been in a plate well holds well liquid: it must not go back into a stock tube.
    if (tip.touchedWell && liquid.kind === "tube") return { kind: "well-carryover", text: "well-carryover (the tip touched plate liquid, so it cannot enter a source tube)" };
    for (const name of Object.keys(tip.analytes)) {
      const have = liquid.analytes[name];
      if (have === undefined) return { kind: "reagent", text: "different reagent (" + name + ")" };
      if (!sameOrMore(have, tip.analytes[name])) return { kind: "concentration", text: "high-to-low concentration (" + name + ": " + sig(tip.analytes[name]) + " to " + sig(have) + ")" };
    }
    if (!sameOrMore(liquid.dmso, tip.dmso)) return { kind: "dmso", text: "DMSO carry-over (" + sig(tip.dmso) + "% to " + sig(liquid.dmso) + "%)" };
    return null;
  }

  /** What to change so that a well stays under the DMSO limit. */
  function dmsoAdvice(well, limit, wellMax) {
    const fold = well.dmsoPct / limit;
    const topUp = Math.ceil(well.volUl * fold);
    const allowedUl = +(limit / 100 * well.volUl).toFixed(3);
    let text = "DMSO is " + sig(well.dmsoPct) + "%, " + sig(fold) + " times the " + sig(limit) + "% limit. Cut the DMSO this well receives from "
      + sig(well.dmsoUl) + " uL to " + sig(allowedUl) + " uL or less: pre-dilute the DMSO-containing source at least " + sig(fold) + "-fold in medium";
    if (topUp <= wellMax) text += ", or top the well up to " + topUp + " uL with DMSO-free medium.";
    else text += ". Topping up would need " + topUp + " uL, more than the " + wellMax + " uL a well holds.";
    return { foldNeeded: fold, topUpToUl: topUp <= wellMax ? topUp : null, maxDmsoUl: allowedUl, text };
  }

  const defaults = (o) => Object.assign({ pipette: DEFAULT_PIPETTE, dmsoLimitPct: DMSO_LIMIT_PCT, wellMaxUl: PLATE_MAX_UL, autoMix: false, transferMode: "single" }, o || {});

  /** Rough run time in seconds for a list of events: fixed time per action plus volume over the (class-scaled) flow rate. */
  function estimateRuntimeS(events, pip) {
    const flow = pip.flowUlS || 50;
    const rate = (cls) => flow * (cls === "Viscous" ? VISCOUS_FLOW_FACTOR : 1);
    let t = 0;
    for (const e of events) {
      if (e.type === "pick_up_tip") t += TIME_S.pick_up_tip;
      else if (e.type === "drop_tip") t += TIME_S.drop_tip;
      else if (e.type === "aspirate") t += TIME_S.move + e.volumeUl / rate(e.liquidClass) + (e.liquidClass === "Viscous" ? VISCOUS_DWELL_S : 0);
      else if (e.type === "dispense") t += TIME_S.move + e.volumeUl / rate(e.liquidClass) + (e.liquidClass === "Volatile" ? TIME_S.blow_out : 0);
      else if (e.type === "mix") t += TIME_S.move + e.reps * (2 * e.volumeUl / rate(e.liquidClass) + TIME_S.mix_rep_overhead);
    }
    return t;
  }

  /**
   * Replay the transfers. sources and steps come from parseSources and parseTransfers; parseErrors are
   * carried into the report. Returns the full dry-run record (see the end of this function).
   */
  function simulate(sources, steps, opts, parseErrors) {
    const o = defaults(opts);
    const pip = PIPETTES[o.pipette] || PIPETTES[DEFAULT_PIPETTE];
    const deck = DECKS[pip.robot];
    const errors = (parseErrors || []).slice(), warnings = [];

    const tubes = {};
    const byId = {};
    for (const s of sources) {
      byId[s.id.toUpperCase()] = s;
      const t = TUBES[s.tube];
      tubes[s.id.toUpperCase()] = { src: s, remaining: s.volumeUl, demand: 0, blocked: [], firstBlocked: 0, lowest: s.volumeUl, slot: deck.tubes[s.tube], deadUl: t.deadUl };
      if (s.volumeUl > t.maxUl) errors.push({ code: "capacity", sourceId: s.id, message: "Tube " + s.id + ": " + fmt(s.volumeUl) + " uL does not fit a " + t.label + " (" + t.maxUl + " uL at most)." });
    }

    const wells = {};
    const wellOf = (name) => (wells[name] = wells[name] || { name, volUl: 0, amounts: {}, dmsoUl: 0 });
    const blockedWells = {};   // well -> {steps, overBy, kind}
    const unknown = {};        // source id -> first step
    const events = [], transfers = [];
    const tips = { used: 0, forced: 0, reasons: [] };
    let tip = null, lowVolume = [], grp = null;
    const transferKey = (src) => (src.kind === "tube" ? "t:" + src.id.toUpperCase() : "w:" + src.well);

    // Which wells need mixing: they receive more than one liquid (with DMSO among them), or a later step takes liquid from them.
    const lastIdx = {}, srcKeys = {}, firstSrc = {}, dmsoIn = {};
    steps.forEach((st, i) => {
      lastIdx[st.dest] = i;
      (srcKeys[st.dest] = srcKeys[st.dest] || new Set()).add(transferKey(st.source));
      if (st.source.kind === "tube") { const t0 = tubes[st.source.id.toUpperCase()]; if (t0 && t0.src.dmsoPct > 0) dmsoIn[st.dest] = true; }
      else if (firstSrc[st.source.well] === undefined) firstSrc[st.source.well] = i;
    });
    const mixStep = new Set(), mixWells = [];
    for (const d of Object.keys(lastIdx)) {
      let why = null;
      if (srcKeys[d].size > 1 && dmsoIn[d]) { mixStep.add(lastIdx[d]); why = "several liquids with DMSO"; }
      if (firstSrc[d] !== undefined) {
        let j = -1;
        steps.forEach((st, i) => { if (i < firstSrc[d] && st.dest === d) j = i; });
        if (j >= 0) { mixStep.add(j); why = "used as a source"; }
      }
      if (why) mixWells.push({ well: d, why });
    }

    const liquidOf = (src) => {
      if (src.kind === "tube") {
        const s = tubes[src.id.toUpperCase()].src;
        return { kind: "tube", cls: s.liquidClass || "Aqueous", analytes: s.conc ? { [s.reagent]: s.conc } : {}, dmso: s.dmsoPct };
      }
      const w = wells[src.well];
      const analytes = {};
      for (const k of Object.keys(w.amounts)) if (w.amounts[k] > 0) analytes[k] = w.amounts[k] / w.volUl;
      return { kind: "well", cls: w.cls || "Aqueous", analytes, dmso: w.volUl > 0 ? w.dmsoUl / w.volUl * 100 : 0 };
    };

    const srcInfo = (src) => (src.kind === "tube"
      ? { kind: "tube", id: byId[src.id.toUpperCase()].id, reagent: byId[src.id.toUpperCase()].reagent, rack: byId[src.id.toUpperCase()].tube, slot: deck.tubes[byId[src.id.toUpperCase()].tube], well: byId[src.id.toUpperCase()].position }
      : { kind: "well", id: "plate:" + src.well, reagent: "plate well " + src.well, rack: "plate", slot: deck.plate, well: src.well });

    // Demand first: the fill a tube needs is the sum over every step that asks for it, blocked or not.
    for (const st of steps) {
      if (st.source.kind !== "tube") continue;
      const t = tubes[st.source.id.toUpperCase()];
      if (t) t.demand += st.volumeUl;
    }

    steps.forEach((st, i) => {
      const n = i + 1;
      const rec = { n, line: st.line, source: st.source.kind === "tube" ? st.source.id : "plate:" + st.source.well, dest: st.dest, volumeUl: st.volumeUl, blocked: null, tipChange: null };
      transfers.push(rec);

      // Whether the step can happen at all.
      let t = null, srcWell = null;
      if (st.source.kind === "tube") {
        t = tubes[st.source.id.toUpperCase()];
        if (!t) { unknown[st.source.id] = unknown[st.source.id] || n; rec.blocked = "unknown-source"; return; }
      } else {
        srcWell = wells[st.source.well];
      }
      const dest = wellOf(st.dest);
      let reason = null;
      if (t) {
        if (t.remaining - st.volumeUl < t.deadUl - 1e-9) {
          reason = "dead-volume";
          t.blocked.push(n); if (!t.firstBlocked) t.firstBlocked = n;
          t.lowest = Math.min(t.lowest, t.remaining - st.volumeUl);
        }
      } else if (!srcWell || srcWell.volUl < st.volumeUl - 1e-9) {
        reason = "empty-well";
        const b = (blockedWells["src:" + st.source.well] = blockedWells["src:" + st.source.well] || { well: st.source.well, kind: "empty-well", steps: [], have: srcWell ? srcWell.volUl : 0, need: 0 });
        b.steps.push(n); b.need = Math.max(b.need, st.volumeUl);
      }
      if (!reason && dest.volUl + st.volumeUl > o.wellMaxUl + 1e-9) {
        reason = "overflow";
        const b = (blockedWells["dst:" + st.dest] = blockedWells["dst:" + st.dest] || { well: st.dest, kind: "overflow", steps: [], overBy: 0 });
        b.steps.push(n); b.overBy = Math.max(b.overBy, dest.volUl + st.volumeUl - o.wellMaxUl);
      }
      if (reason) { rec.blocked = reason; return; }

      // The tip: reuse it only if the liquid about to be taken up cannot be contaminated by what it holds.
      const liquid = liquidOf(st.source);
      const conflict = tip ? tipConflict(tip, liquid) : null;
      if (!tip || conflict) {
        if (tip) { events.push({ type: "drop_tip", transfer: n }); tips.forced++; tips.reasons.push({ step: n, kind: conflict.kind, text: conflict.text }); }
        events.push({ type: "pick_up_tip", transfer: n, kind: conflict ? conflict.kind : "first", reason: conflict ? conflict.text : "first tip" });
        tips.used++;
        tip = { analytes: {}, dmso: 0, touchedWell: false };
        grp = null;
        rec.tipChange = conflict ? conflict.text : "first tip";
      }
      if (st.source.kind === "well") tip.touchedWell = true;
      for (const k of Object.keys(liquid.analytes)) tip.analytes[k] = Math.max(tip.analytes[k] || 0, liquid.analytes[k]);
      tip.dmso = Math.max(tip.dmso, liquid.dmso);

      if (st.volumeUl < pip.minUl - 1e-9) lowVolume.push(n);
      const parts = Math.max(1, Math.ceil(st.volumeUl / pip.maxUl - 1e-9));
      const part = st.volumeUl / parts;
      const info = srcInfo(st.source);
      // Multi-dispense: one aspirate feeds consecutive equal transfers from the same plain aqueous tube.
      const key = transferKey(st.source);
      const extend = o.transferMode === "distribute" && grp && grp.key === key && grp.part === part && parts === 1 && grp.total + part <= pip.maxUl + 1e-9;
      const groupable = o.transferMode === "distribute" && st.source.kind === "tube" && parts === 1 && liquid.cls === "Aqueous";
      if (!extend) grp = null;
      for (let p = 0; p < parts; p++) {
        if (extend) { grp.ev.volumeUl += part; grp.ev.dispenses++; grp.total += part; }
        else {
          const ev = { type: "aspirate", transfer: n, source: info, dest: st.dest, volumeUl: part, dmsoPct: liquid.dmso, liquidClass: liquid.cls, dispenses: 1 };
          events.push(ev);
          if (groupable) grp = { ev, key, part, total: part };
        }
        // The state changes between the two events so that a later step sees this one.
        if (t) { t.remaining -= part; t.lowest = Math.min(t.lowest, t.remaining); }
        else {
          const keep = (srcWell.volUl - part) / srcWell.volUl;
          for (const k of Object.keys(srcWell.amounts)) srcWell.amounts[k] *= keep;
          srcWell.dmsoUl *= keep; srcWell.volUl -= part;
        }
        for (const k of Object.keys(liquid.analytes)) dest.amounts[k] = (dest.amounts[k] || 0) + part * liquid.analytes[k];
        dest.dmsoUl += part * liquid.dmso / 100;
        dest.volUl += part;
        if ((CLASS_RANK[liquid.cls] || 0) > (CLASS_RANK[dest.cls] || 0)) dest.cls = liquid.cls;
        events.push({ type: "dispense", transfer: n, source: info, dest: st.dest, volumeUl: part, dmsoPct: dest.volUl > 0 ? dest.dmsoUl / dest.volUl * 100 : 0, liquidClass: liquid.cls });
      }
      // Auto-mix with the same tip: it is now dipped in the well, so it takes on the well's contents.
      if (o.autoMix && mixStep.has(i)) {
        const mixVol = Math.min(dest.volUl, pip.maxUl, Math.max(pip.minUl, dest.volUl * 0.5));
        events.push({ type: "mix", transfer: n, dest: st.dest, reps: MIX_REPS, volumeUl: mixVol, liquidClass: dest.cls || "Aqueous" });
        const mixed = liquidOf({ kind: "well", well: st.dest });
        for (const k of Object.keys(mixed.analytes)) tip.analytes[k] = Math.max(tip.analytes[k] || 0, mixed.analytes[k]);
        tip.dmso = Math.max(tip.dmso, mixed.dmso);
        tip.touchedWell = true;
        grp = null;
      }
    });
    if (tip) events.push({ type: "drop_tip", transfer: steps.length });
    events.forEach((e, i) => { e.n = i + 1; });

    // ---- problems that stop an export
    for (const id of Object.keys(unknown)) {
      errors.push({ code: "unknown-source", sourceId: id, step: unknown[id], message: "Step " + unknown[id] + ": the source " + id + " is not in the source tube table." });
    }
    const sourceReport = sources.map((s) => {
      const t = tubes[s.id.toUpperCase()];
      const recommended = Math.ceil(t.demand + t.deadUl - 1e-9);
      const short = Math.max(0, recommended - s.volumeUl);
      if (t.blocked.length) {
        errors.push({ code: "dead-volume", sourceId: s.id, step: t.firstBlocked, steps: t.blocked.slice(), shortfallUl: short, recommendedFillUl: recommended,
          message: "Tube " + s.id + " (" + s.reagent + "): step " + t.firstBlocked + " would draw it down to " + fmt(Math.max(0, t.lowest)) + " uL, below its " + t.deadUl + " uL dead volume, so the pipette would aspirate air. "
            + "The protocol takes " + fmt(t.demand) + " uL, so load at least " + recommended + " uL (" + fmt(t.demand) + " + " + t.deadUl + " uL dead volume); " + (short > 0 ? "add " + fmt(short) + " uL." : "the volume is enough but an earlier step used it.")
            + " " + t.blocked.length + " step" + (t.blocked.length === 1 ? " is" : "s are") + " blocked." });
      }
      return { id: s.id, reagent: s.reagent, tube: s.tube, position: s.position, slot: t.slot, conc: s.conc, dmsoPct: s.dmsoPct, startUl: s.volumeUl, endUl: t.remaining, deadUl: t.deadUl,
        demandUl: t.demand, usableUl: Math.max(0, s.volumeUl - t.deadUl), recommendedFillUl: recommended, shortfallUl: short, overageUl: t.deadUl, maxUl: TUBES[s.tube].maxUl,
        status: t.blocked.length ? "short" : "ok", liquidClass: s.liquidClass || "Aqueous" };
    });
    for (const b of Object.values(blockedWells)) {
      if (b.kind === "overflow") {
        errors.push({ code: "overflow", well: b.well, steps: b.steps.slice(), overByUl: b.overBy,
          message: "Well " + b.well + ": step " + b.steps[0] + " would overfill it by " + fmt(b.overBy) + " uL (safe maximum " + o.wellMaxUl + " uL). Reduce the volumes going into " + b.well + " by " + fmt(b.overBy) + " uL or more." });
      } else {
        errors.push({ code: "empty-well", well: b.well, steps: b.steps.slice(),
          message: "Step " + b.steps[0] + ": plate well " + b.well + " holds " + fmt(b.have) + " uL but " + fmt(b.need) + " uL are taken out of it. Fill it in an earlier step." });
      }
    }
    if (!o.autoMix && mixWells.length) {
      const names = mixWells.slice(0, 6).map((m) => m.well).join(", ") + (mixWells.length > 6 ? ", ..." : "");
      warnings.push({ code: "mix-missing", wells: mixWells.map((m) => m.well), message: mixWells.length + " well" + (mixWells.length === 1 ? " is" : "s are") + " not mixed although they receive several liquids with DMSO or are used as a source later (" + names
        + "). DMSO can settle and skew the gradient: turn on auto-mix or add a mix step." });
    }
    if (lowVolume.length) {
      warnings.push({ code: "low-volume", steps: lowVolume.slice(), message: lowVolume.length + " transfer" + (lowVolume.length === 1 ? " is" : "s are") + " below the " + pip.minUl + " uL minimum of the selected pipette (first: step " + lowVolume[0] + "). Choose a smaller pipette or raise the volume." });
    }

    // ---- the plate after the last transfer
    const wellReport = {};
    const risks = [];
    for (const name of Object.keys(wells)) {
      const w = wells[name];
      if (w.volUl <= 0) continue;
      const analytes = {};
      for (const k of Object.keys(w.amounts)) if (w.amounts[k] > 0) analytes[k] = w.amounts[k] / w.volUl;
      const pct = w.dmsoUl / w.volUl * 100;
      const rec = { name, volUl: w.volUl, analytes, dmsoUl: w.dmsoUl, dmsoPct: pct, risk: null, advice: null,
        blocked: !!(blockedWells["dst:" + name] && blockedWells["dst:" + name].kind === "overflow") };
      if (pct > o.dmsoLimitPct * (1 + 1e-9) + 1e-12) {
        rec.risk = "dmso";
        rec.advice = dmsoAdvice(rec, o.dmsoLimitPct, o.wellMaxUl);
        risks.push({ code: "dmso", well: name, dmsoPct: pct, message: "Well " + name + ": " + rec.advice.text });
      }
      wellReport[name] = rec;
    }
    for (const b of Object.values(blockedWells)) {
      if (b.kind === "overflow" && !wellReport[b.well]) wellReport[b.well] = { name: b.well, volUl: 0, analytes: {}, dmsoUl: 0, dmsoPct: 0, risk: null, advice: null, blocked: true };
    }

    const executed = transfers.filter((t) => !t.blocked).length;
    const runtimeS = estimateRuntimeS(events, pip);
    return {
      ok: errors.length === 0, errors, warnings, risks,
      events, transfers, sources: sourceReport, wells: wellReport,
      tips: { used: tips.used, forced: tips.forced, reasons: tips.reasons, saved: Math.max(0, executed - tips.used), racks: Math.ceil(tips.used / TIPS_PER_RACK) },
      summary: { transfers: steps.length, executed, blocked: steps.length - executed, wellsUsed: Object.keys(wellReport).filter((k) => wellReport[k].volUl > 0).length, risks: risks.length,
        tipRacks: Math.ceil(tips.used / TIPS_PER_RACK), runtimeS: runtimeS, runtimeMin: +(runtimeS / 60).toFixed(1),
        mixes: events.filter((e) => e.type === "mix").length, aspirates: events.filter((e) => e.type === "aspirate").length },
      mixWells,
      options: o, pipette: Object.assign({ key: PIPETTES[o.pipette] ? o.pipette : DEFAULT_PIPETTE }, pip), deck,
    };
  }

  /** Parse both tables and run them. */
  function analyze(sourcesText, transfersText, opts) {
    const s = parseSources(sourcesText), t = parseTransfers(transfersText);
    const sim = simulate(s.sources, t.steps, opts, s.errors.concat(t.errors));
    sim.parsed = { sources: s.sources, steps: t.steps };
    return sim;
  }

  /**
   * The source table with every short tube topped up to the fill that makes the run pass. This is the
   * confirmation of the dead-volume overage: the person agrees to load that much. Returns the new
   * table text, or null when nothing is short.
   */
  function applyOverage(sourcesText, sim) {
    const short = (sim.sources || []).filter((s) => s.shortfallUl > 0);
    if (!short.length) return null;
    const rows = readRows(sourcesText);
    const map = mapColumns(rows[0].cells, SOURCE_COLS, SOURCE_ORDER);
    const col = map.index.volume;
    if (col === undefined || col === null) return null;
    const need = {};
    short.forEach((s) => { need[s.id.toUpperCase()] = s.recommendedFillUl; });
    const idCol = map.index.id === undefined ? 0 : map.index.id;
    const delim = /\t/.test(sourcesText) ? "\t" : ",";
    const out = [];
    const bodyStart = map.header ? 1 : 0;
    rows.forEach((r, i) => {
      const cells = r.cells.slice();
      if (i >= bodyStart && need[String(cells[idCol] || "").trim().toUpperCase()] !== undefined) cells[col] = String(need[String(cells[idCol]).trim().toUpperCase()]);
      out.push(cells.map((c) => (delim === "," && /[",]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join(delim));
    });
    return out.join("\n");
  }

  // ---------------------------------------------------------------- compilers

  /**
   * Tiered safety gate. Fatal hardware errors (dry tube, dead volume, overflow, unknown references) always
   * block an export. Solvent risks (DMSO above the limit) block it until they are acknowledged.
   * Returns the reasons that still block; an empty list means the export may go ahead.
   */
  function exportBlockers(sim, opts) {
    if (!sim) return ["Nothing has been simulated yet."];
    const why = sim.errors.map((e) => e.message);
    // A run whose every transfer was blocked would compile to nothing but tip pick-ups and drops.
    if (sim.summary.executed === 0 && sim.summary.transfers > 0) why.push("No transfer can run: every step is blocked, so the script would only pick up and drop tips.");
    if (!why.length && !sim.events.length) return ["There are no transfers to export."];
    if (!why.length && sim.risks.length && !(opts && opts.acknowledgeRisks)) {
      why.push(sim.risks.length + " well" + (sim.risks.length === 1 ? " is" : "s are") + " above the " + sim.options.dmsoLimitPct + "% DMSO limit: acknowledge the solvent warning to export.");
    }
    return why;
  }
  function requireClean(sim, opts) {
    const why = exportBlockers(sim, opts);
    if (why.length) { const err = new Error("Export blocked: " + why[0] + (why.length > 1 ? " (+" + (why.length - 1) + " more)" : "")); err.blockers = why; throw err; }
  }

  const comment = (s) => String(s == null ? "" : s).replace(/[\r\n]+/g, " ");
  const pyStr = (s) => '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  const pyNum = (v) => fmt(v, 3);

  /** An Opentrons Python API protocol (OT-2 or Flex, by the selected pipette). Throws when the dry run has fatal errors. */
  function compilePython(sim, meta) {
    meta = meta || {};
    requireClean(sim, meta);
    const pip = sim.pipette, deck = sim.deck, flex = pip.robot === "flex";
    const usedRacks = TUBE_ORDER.filter((t) => sim.sources.some((s) => s.tube === t && s.demandUl > 0));
    const rackVar = { "1.5 mL": "rack_1_5ml", "15 mL": "rack_15ml" };
    const tipRacks = Math.max(1, sim.tips.racks);
    if (tipRacks > deck.tipSlots.length) throw new Error("Export blocked: " + sim.tips.used + " tips need " + tipRacks + " tip racks, more than the deck has room for.");
    const L = [];
    L.push("# Generated by Xook (xook.uk), Automated liquid handler simulator" + (meta.version ? " " + comment(meta.version) : "") + ".");
    L.push("# Dry run: " + sim.summary.transfers + " transfers, " + sim.tips.used + " tips, no fatal error. " + (sim.risks.length ? "Solvent warning acknowledged: " + sim.risks.length + " well(s) above the " + sim.options.dmsoLimitPct + "% DMSO limit (" + sim.risks.map((r) => r.well).slice(0, 12).join(", ") + (sim.risks.length > 12 ? ", ..." : "") + ")." : "No DMSO limit exceeded."));
    L.push("# Review it in the Opentrons app simulator and run a water test before using reagents.");
    L.push("from opentrons import protocol_api");
    L.push("");
    if (flex) {
      L.push('requirements = {"robotType": "Flex", "apiLevel": "' + deck.apiLevel + '"}');
      L.push('metadata = {"protocolName": "Xook liquid handler protocol", "author": "Xook (xook.uk)"}');
    } else {
      L.push('metadata = {"protocolName": "Xook liquid handler protocol", "author": "Xook (xook.uk)", "apiLevel": "' + deck.apiLevel + '"}');
    }
    L.push("");
    L.push("");
    L.push("def run(protocol: protocol_api.ProtocolContext):");
    L.push("    # ---- labware");
    L.push("    plate = protocol.load_labware(" + pyStr(PLATE_LABWARE) + ", " + pyStr(deck.plate) + ", \"Destination plate\")");
    for (const t of usedRacks) L.push("    " + rackVar[t] + " = protocol.load_labware(" + pyStr(TUBES[t].labware) + ", " + pyStr(deck.tubes[t]) + ", " + pyStr("Source rack " + TUBES[t].label) + ")");
    const tipVars = [];
    for (let i = 0; i < tipRacks; i++) { tipVars.push("tips_" + (i + 1)); L.push("    tips_" + (i + 1) + " = protocol.load_labware(" + pyStr(pip.tiprack) + ", " + pyStr(deck.tipSlots[i]) + ")"); }
    if (flex) L.push("    trash = protocol.load_trash_bin(" + pyStr(deck.trash) + ")");
    L.push("    pipette = protocol.load_instrument(" + pyStr(pip.instrument) + ", " + pyStr(pip.mount) + ", tip_racks=[" + tipVars.join(", ") + "])");
    const hasViscous = sim.events.some((e) => e.liquidClass === "Viscous");
    if (hasViscous) {
      L.push("    # Viscous liquids run at " + Math.round(VISCOUS_FLOW_FACTOR * 100) + "% of the default flow rate with a " + VISCOUS_DWELL_S + " s pause after aspiration.");
      L.push("    default_aspirate = pipette.flow_rate.aspirate");
      L.push("    default_dispense = pipette.flow_rate.dispense");
    }
    L.push("");
    L.push("    # ---- reagents");
    for (const s of sim.sources.filter((x) => x.demandUl > 0)) {
      L.push("    # " + comment(s.id) + ": " + comment(s.reagent) + ", " + s.tube + " tube " + s.position + " in slot " + s.slot + ", load " + s.startUl + " uL"
        + (s.conc ? ", conc " + sig(s.conc) : "") + (s.dmsoPct ? ", " + sig(s.dmsoPct) + "% DMSO" : "") + (s.liquidClass && s.liquidClass !== "Aqueous" ? ", " + s.liquidClass : ""));
    }
    L.push("");
    L.push("    # ---- steps");
    const loc = (src) => (src.kind === "well" ? 'plate["' + src.well + '"]' : rackVar[src.rack] + '["' + src.well + '"]');
    let lastTransfer = 0, slow = false;
    // Only emit a flow-rate line when the liquid class changes the speed.
    const setFlow = (cls) => {
      const wantSlow = cls === "Viscous";
      if (wantSlow === slow || !hasViscous) return;
      slow = wantSlow;
      L.push("    pipette.flow_rate.aspirate = default_aspirate" + (slow ? " * " + VISCOUS_FLOW_FACTOR : ""));
      L.push("    pipette.flow_rate.dispense = default_dispense" + (slow ? " * " + VISCOUS_FLOW_FACTOR : ""));
    };
    for (const e of sim.events) {
      if (e.transfer !== lastTransfer && e.type !== "drop_tip") {
        const t = sim.transfers[e.transfer - 1];
        L.push("    # step " + e.transfer + ": " + comment(t.source) + " -> " + t.dest + ", " + fmt(t.volumeUl) + " uL");
        lastTransfer = e.transfer;
      }
      if (e.type === "pick_up_tip") L.push("    pipette.pick_up_tip()" + (e.reason !== "first tip" ? "  # new tip: " + comment(e.reason) : ""));
      else if (e.type === "aspirate") {
        setFlow(e.liquidClass);
        L.push("    pipette.aspirate(" + pyNum(e.volumeUl) + ", " + loc(e.source) + ")" + (e.dispenses > 1 ? "  # multi-dispense: feeds " + e.dispenses + " wells" : ""));
        if (e.liquidClass === "Viscous") L.push("    protocol.delay(seconds=" + VISCOUS_DWELL_S + ")");
      } else if (e.type === "dispense") {
        setFlow(e.liquidClass);
        L.push('    pipette.dispense(' + pyNum(e.volumeUl) + ', plate["' + e.dest + '"])');
        if (e.liquidClass === "Volatile") L.push('    pipette.blow_out(plate["' + e.dest + '"])');
      } else if (e.type === "mix") {
        setFlow(e.liquidClass);
        L.push("    pipette.mix(" + e.reps + ", " + pyNum(e.volumeUl) + ', plate["' + e.dest + '"])');
      }
      else if (e.type === "drop_tip") L.push("    pipette.drop_tip()");
    }
    L.push("");
    return L.join("\n");
  }

  const csvCell = (v) => { const s = v == null ? "" : String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

  /** The machine worklist: one row per instruction. Throws when the dry run has fatal errors. */
  function compileCsv(sim, opts) {
    requireClean(sim, opts);
    const rows = [CSV_HEADER];
    for (const e of sim.events) {
      if (e.type === "mix") { rows.push([e.n, "Mix", "", "", e.dest, fmt(e.volumeUl), "No", ""]); continue; }
      const move = e.type === "aspirate" || e.type === "dispense";
      rows.push([
        e.n,
        { pick_up_tip: "Pick Up Tip", aspirate: "Aspirate", dispense: "Dispense", drop_tip: "Drop Tip" }[e.type],
        move ? e.source.slot : "", move ? e.source.well : "", move ? e.dest : "",
        move ? fmt(e.volumeUl) : "",
        move ? "No" : "Yes",
        move ? fmt(e.dmsoPct, 4) : "",
      ]);
    }
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  /** One line of plain English for an event, for the on-screen log. */
  function describe(e) {
    if (e.type === "pick_up_tip") return "Pick up a new tip (" + e.reason + ")";
    if (e.type === "drop_tip") return "Drop the tip";
    if (e.type === "mix") return "Mix " + e.reps + " times with " + fmt(e.volumeUl) + " uL in " + e.dest;
    const from = e.source.kind === "well" ? "plate well " + e.source.well : e.source.id + " (" + e.source.reagent + ", " + e.source.rack + " " + e.source.well + ")";
    if (e.type === "aspirate") return "Aspirate " + fmt(e.volumeUl) + " uL from " + from + (e.dispenses > 1 ? " for " + e.dispenses + " dispenses" : "") + (e.liquidClass && e.liquidClass !== "Aqueous" ? " (" + e.liquidClass.toLowerCase() + ", slow)" : "");
    return "Dispense " + fmt(e.volumeUl) + " uL into " + e.dest;
  }

  // ---------------------------------------------------------------- worked example

  function exampleTables() {
    const conc = [300, 100, 33.333, 11.111, 3.7037, 1.2346, 0.41152, 0.13717];
    const src = [SOURCE_HEADER,
      ["MED", "Medium", "15 mL", "", "8000", "", "0"],
      ["VEH", "Vehicle (medium, 1% DMSO)", "1.5 mL", "", "100", "", "1"]];
    conc.forEach((c, i) => src.push(["D" + (i + 1), "Drug X", "1.5 mL", "", "100", String(c), i === 0 ? "3" : "1"]));
    src.push(["POS", "Staurosporine", "1.5 mL", "", "100", "10", "1"]);
    const tr = [TRANSFER_HEADER, ["MED", "A1:H3, A4:C4, A5:C5", "180"], ["VEH", "A4:C4", "20"]];
    for (let i = 7; i >= 0; i--) tr.push(["D" + (i + 1), PLATE_ROWS[i] + "1:" + PLATE_ROWS[i] + "3", "20"]);
    tr.push(["POS", "A5:C5", "20"]);
    const tsv = (rows) => rows.map((r) => r.join("\t")).join("\n");
    return { sources: tsv(src), transfers: tsv(tr), concUnit: "uM" };
  }

  XK.liquidHandler = {
    LIQUID_CLASSES, VISCOUS_FLOW_FACTOR, VISCOUS_DWELL_S, MIX_REPS, normLiquidClass, estimateRuntimeS,
    PLATE_MAX_UL, DMSO_LIMIT_PCT, PLATE_ROWS, PLATE_COLS, TIPS_PER_RACK, TUBES, PIPETTES, DEFAULT_PIPETTE, DECKS, PLATE_LABWARE,
    SOURCE_HEADER, TRANSFER_HEADER, CSV_HEADER,
    wellName, parseWell, expandWells, wellRanges, tubePositions, parseTubePosition, normTube,
    parseSources, parseTransfers, simulate, analyze, tipConflict, dmsoAdvice, applyOverage,
    exportBlockers, compilePython, compileCsv, describe, exampleTables,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.liquidHandler;
})(typeof globalThis !== "undefined" ? globalThis : this);
