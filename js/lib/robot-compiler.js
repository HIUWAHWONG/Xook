/*
 * Xook - robot protocol compiler: the pure logic behind the deck designer, the dry run and the script export.
 *
 * A worklist (one row per action) plus a deck layout (one line per slot) plus the mounted pipettes is
 * compiled once into a flat list of robot commands (pick up a tip, aspirate, dispense, mix, drop a tip,
 * wait, magnet, pause). The same command list drives the dry-run animation, the tip and reagent summary
 * and both script generators, so what is animated is exactly what is exported.
 *
 * Worklist rows follow the plate map designer's CSV (Step, Reagent, Source_Labware, Source_Well,
 * Dest_Plate, Dest_Well, Volume_uL, Mix_Cycles) and add Action, Liquid_Class, Seconds and Note. Labware is
 * named by the role written on the deck line, for example "tuberack_1" or "Plate_1".
 *
 * Storage keys (a liquid class profile and a cherry-pick worklist can be consumed later without a schema change):
 *   xk.robot.settings        the last deck, pipettes and options (JSON)
 *   xk.robot.liquidClasses   {name: {aspirate_ul_s, dispense_ul_s, aspirate_delay_s, dispense_delay_s, air_gap_ul, blow_out, touch_tip}}
 *   xk.robot.liquidDefault   the profile name the Liquid class tuner applied; rows with an empty Liquid_Class use it
 *
 * No DOM here: everything is plain data in, plain data out, and tested in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const API_LEVEL = "2.16";
  const WORKLIST_SCHEMA = "xook.robot-worklist/1";
  const SETTINGS_KEY = "xk.robot.settings";
  const LIQUID_KEY = "xk.robot.liquidClasses";
  const LIQUID_DEFAULT_KEY = "xk.robot.liquidDefault";
  const CHERRY_SCHEMA = "xook.cherry-pick-worklist/1";
  const ROW_LETTERS = "ABCDEFGHIJKLMNOP";
  const MAX_ROWS = 2000;

  // ---------------------------------------------------------------- decks and labware
  const DECKS = {
    ot2: { id: "ot2", label: "Opentrons OT-2 (slots 1\u201311 + trash)", robotType: "OT-2", trash: "12",
      grid: [["10", "11", "12"], ["7", "8", "9"], ["4", "5", "6"], ["1", "2", "3"]], order: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"] },
    flex: { id: "flex", label: "Opentrons Flex (A1\u2013D3)", robotType: "Flex", trash: "A3",
      grid: [["A1", "A2", "A3"], ["B1", "B2", "B3"], ["C1", "C2", "C3"], ["D1", "D2", "D3"]], order: ["D1", "D2", "D3", "C1", "C2", "C3", "B1", "B2", "B3", "A1", "A2"] },
  };

  // plr: where the PyLabRobot resource comes from (module) and its factory function (fn); null = not available there.
  const LABWARE = {
    tips20: { id: "tips20", kind: "tips", label: "Tip rack 20 \u00b5L", short: "Tips 20", decks: ["ot2"], lw: { ot2: "opentrons_96_tiprack_20ul" }, rows: 8, cols: 12, tipUl: 20,
      plr: { mod: "pylabrobot.resources.opentrons", fn: "opentrons_96_tiprack_20ul" } },
    tips300: { id: "tips300", kind: "tips", label: "Tip rack 300 \u00b5L", short: "Tips 300", decks: ["ot2"], lw: { ot2: "opentrons_96_tiprack_300ul" }, rows: 8, cols: 12, tipUl: 300,
      plr: { mod: "pylabrobot.resources.opentrons", fn: "opentrons_96_tiprack_300ul" } },
    tips50: { id: "tips50", kind: "tips", label: "Tip rack 50 \u00b5L (Flex)", short: "Tips 50", decks: ["flex"], lw: { flex: "opentrons_flex_96_tiprack_50ul" }, rows: 8, cols: 12, tipUl: 50, plr: null },
    tips1000: { id: "tips1000", kind: "tips", label: "Tip rack 1000 \u00b5L", short: "Tips 1000", decks: ["ot2", "flex"], lw: { ot2: "opentrons_96_tiprack_1000ul", flex: "opentrons_flex_96_tiprack_1000ul" }, rows: 8, cols: 12, tipUl: 1000,
      plr: { mod: "pylabrobot.resources.opentrons", fn: "opentrons_96_tiprack_1000ul" } },
    tubes15: { id: "tubes15", kind: "tubes", label: "1.5 mL tube rack (24)", short: "1.5 mL rack", decks: ["ot2", "flex"], lw: { ot2: "opentrons_24_tuberack_nest_1.5ml_snapcap", flex: "opentrons_24_tuberack_nest_1.5ml_snapcap" },
      rows: 4, cols: 6, capUl: 1500, role: "tuberack", plr: { mod: "pylabrobot.resources.opentrons.tube_racks", fn: "opentrons_24_tuberack_nest_1_5ml_snapcap" } },
    tubes20: { id: "tubes20", kind: "tubes", label: "2.0 mL tube rack (24)", short: "2.0 mL rack", decks: ["ot2", "flex"], lw: { ot2: "opentrons_24_tuberack_nest_2ml_snapcap", flex: "opentrons_24_tuberack_nest_2ml_snapcap" },
      rows: 4, cols: 6, capUl: 2000, role: "tuberack", plr: { mod: "pylabrobot.resources.opentrons.tube_racks", fn: "opentrons_24_tuberack_nest_2ml_snapcap" } },
    plate96: { id: "plate96", kind: "plate", label: "96-well PCR plate", short: "96 PCR", decks: ["ot2", "flex"], lw: { ot2: "nest_96_wellplate_100ul_pcr_full_skirt", flex: "nest_96_wellplate_100ul_pcr_full_skirt" },
      rows: 8, cols: 12, capUl: 100, role: "Plate", plr: { mod: "pylabrobot.resources", fn: "Eppendorf_96_wellplate_250ul_Vb" } },
    plate96f: { id: "plate96f", kind: "plate", label: "96-well flat plate (360 \u00b5L)", short: "96 flat", decks: ["ot2", "flex"], lw: { ot2: "corning_96_wellplate_360ul_flat", flex: "corning_96_wellplate_360ul_flat" },
      rows: 8, cols: 12, capUl: 360, role: "Plate", plr: { mod: "pylabrobot.resources", fn: "cor_96_wellplate_360uL_Fb" } },
    deep96: { id: "deep96", kind: "plate", label: "96 deep-well plate (2 mL)", short: "96 deep", decks: ["ot2", "flex"], lw: { ot2: "nest_96_wellplate_2ml_deep", flex: "nest_96_wellplate_2ml_deep" },
      rows: 8, cols: 12, capUl: 2000, role: "Plate", plr: { mod: "pylabrobot.resources", fn: "eppendorf_96_wellplate_2000ul_vb" } },
    plate384: { id: "plate384", kind: "plate", label: "384-well plate (112 \u00b5L)", short: "384", decks: ["ot2", "flex"], lw: { ot2: "corning_384_wellplate_112ul_flat", flex: "corning_384_wellplate_112ul_flat" },
      rows: 16, cols: 24, capUl: 112, role: "Plate", plr: null },
    res12: { id: "res12", kind: "reservoir", label: "12-channel reservoir (15 mL)", short: "12-res", decks: ["ot2", "flex"], lw: { ot2: "nest_12_reservoir_15ml", flex: "nest_12_reservoir_15ml" },
      rows: 1, cols: 12, capUl: 15000, role: "reservoir", plr: { mod: "pylabrobot.resources", fn: "nest_12_troughplate_15000uL_Vb" } },
    res1: { id: "res1", kind: "reservoir", label: "Single trough (195 mL)", short: "Trough", decks: ["ot2", "flex"], lw: { ot2: "nest_1_reservoir_195ml", flex: "nest_1_reservoir_195ml" },
      rows: 1, cols: 1, capUl: 195000, role: "reservoir", plr: { mod: "pylabrobot.resources", fn: "nest_1_troughplate_195000uL_Vb" } },
    magmod: { id: "magmod", kind: "module", module: "magnet", label: "Magnetic Module GEN2 + deep-well plate", short: "Magnet", decks: ["ot2"], moduleName: "magnetic module gen2",
      lw: { ot2: "nest_96_wellplate_2ml_deep" }, rows: 8, cols: 12, capUl: 2000, role: "Plate", plr: { mod: "pylabrobot.resources", fn: "eppendorf_96_wellplate_2000ul_vb" } },
    hshaker: { id: "hshaker", kind: "module", module: "shaker", label: "Heater-Shaker + 96 plate", short: "Heater-Shaker", decks: ["ot2", "flex"], moduleName: "heaterShakerModuleV1", adapter: "opentrons_96_pcr_adapter",
      lw: { ot2: "nest_96_wellplate_100ul_pcr_full_skirt", flex: "nest_96_wellplate_100ul_pcr_full_skirt" }, rows: 8, cols: 12, capUl: 100, role: "Plate", plr: { mod: "pylabrobot.resources", fn: "Eppendorf_96_wellplate_250ul_Vb" } },
  };

  // The pipettes each deck can mount. min / max are the manufacturer's working range for the mounted tip.
  const PIPETTES = {
    p20: { id: "p20", deck: "ot2", label: "P20 single (1\u201320 \u00b5L)", load: "p20_single_gen2", min: 1, max: 20, tips: "tips20", v: "p20" },
    p300: { id: "p300", deck: "ot2", label: "P300 single (20\u2013300 \u00b5L)", load: "p300_single_gen2", min: 20, max: 300, tips: "tips300", v: "p300" },
    p1000: { id: "p1000", deck: "ot2", label: "P1000 single (100\u20131000 \u00b5L)", load: "p1000_single_gen2", min: 100, max: 1000, tips: "tips1000", v: "p1000" },
    f50: { id: "f50", deck: "flex", label: "Flex 1-channel 50 (1\u201350 \u00b5L)", load: "flex_1channel_50", min: 1, max: 50, tips: "tips50", v: "p50" },
    f1000: { id: "f1000", deck: "flex", label: "Flex 1-channel 1000 (5\u20131000 \u00b5L)", load: "flex_1channel_1000", min: 5, max: 1000, tips: "tips1000", v: "p1000" },
  };
  const DEFAULT_PIPETTES = { ot2: { left: "p300", right: "p20" }, flex: { left: "f1000", right: "f50" } };
  const TIP_MODES = { source: "New tip when the source changes", always: "New tip for every transfer", once: "One tip per pipette" };
  const ACTIONS = ["transfer", "delay", "magnet_on", "magnet_off", "pause", "comment"];

  const num = (v) => { const n = parseFloat(String(v == null ? "" : v).replace(/,/g, "")); return isFinite(n) ? n : NaN; };
  const fmt = (n) => { if (!isFinite(n)) return ""; const r = Math.round(n * 1000) / 1000; return String(r); };
  const slugId = (s) => { const t = String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); return /^[a-z]/.test(t) ? t : "lw_" + t; };
  const py = (s) => '"' + String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ") + '"';
  const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]/g, "");

  // ---------------------------------------------------------------- wells
  const WELL_RE = /^([A-Pa-p])(\d{1,2})$/;
  /** Well names of a labware definition, in the order a person reads them (row by row). */
  function wellNames(def) {
    const out = [];
    for (let r = 0; r < def.rows; r++) for (let c = 1; c <= def.cols; c++) out.push(ROW_LETTERS[r] + c);
    return out;
  }
  /** Column-wise order, the order an Opentrons tip rack is consumed in (A1, B1, ... H1, A2 ...). */
  function wellsColumnWise(def) {
    const out = [];
    for (let c = 1; c <= def.cols; c++) for (let r = 0; r < def.rows; r++) out.push(ROW_LETTERS[r] + c);
    return out;
  }
  const normWell = (w) => { const m = WELL_RE.exec(String(w || "").trim()); return m ? m[1].toUpperCase() + parseInt(m[2], 10) : ""; };
  function wellExists(def, well) {
    const m = WELL_RE.exec(well);
    if (!m) return false;
    return ROW_LETTERS.indexOf(m[1].toUpperCase()) < def.rows && +m[2] >= 1 && +m[2] <= def.cols;
  }
  /** "A1:A3" or "A1:B2" as a list of wells (row by row); a single well comes back as itself. Null when not a well or range. */
  function expandWells(tok) {
    const t = String(tok || "").trim();
    const m = /^([A-Pa-p])(\d{1,2})(?::([A-Pa-p])(\d{1,2}))?$/.exec(t);
    if (!m) return null;
    if (!m[3]) return [m[1].toUpperCase() + parseInt(m[2], 10)];
    const r1 = ROW_LETTERS.indexOf(m[1].toUpperCase()), r2 = ROW_LETTERS.indexOf(m[3].toUpperCase());
    const c1 = +m[2], c2 = +m[4], out = [];
    for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) out.push(ROW_LETTERS[r] + c);
    return out;
  }

  const labwareFor = (deck) => Object.keys(LABWARE).map((k) => LABWARE[k]).filter((d) => d.decks.indexOf(deck) >= 0);
  const pipettesFor = (deck) => Object.keys(PIPETTES).map((k) => PIPETTES[k]).filter((p) => p.deck === deck);
  const wellsOfLabware = (def) => (def.kind === "tips" ? def.rows * def.cols : def.rows * def.cols);

  // ---------------------------------------------------------------- deck text
  /**
   * The deck as plain text, one line per slot:  slot: labware [role] [Well=Label[:uL] ...]
   * for example  "4: tubes15 tuberack_1 A1=Master_mix:900 B1=Water:1000". Underscores in a label show as spaces.
   * Returns {slots: {slot: {slot, lw, role, contents}}, errors: []}. A plate, rack, reservoir or module with no role gets
   * Plate_1, tuberack_1, reservoir_1 ... in slot order.
   */
  function parseDeck(text, deckId) {
    const deck = DECKS[deckId] || DECKS.ot2, errors = [], slots = {};
    const lines = String(text == null ? "" : text).split(/\r?\n/);
    lines.forEach((raw, i) => {
      const line = raw.replace(/#.*$/, "").trim();
      if (!line) return;
      const m = /^([A-Za-z0-9]+)\s*[:=]\s*(.*)$/.exec(line);
      if (!m) { errors.push("Deck line " + (i + 1) + " is not \"slot: labware\": " + line); return; }
      const slot = m[1].toUpperCase();
      if (slot === deck.trash) { errors.push("Slot " + slot + " is the trash on this deck."); return; }
      if (deck.order.indexOf(slot) < 0) { errors.push("Slot " + m[1] + " does not exist on the " + deck.robotType + " deck."); return; }
      const toks = m[2].split(/\s+/).filter(Boolean);
      if (!toks.length || /^(empty|none|-)$/i.test(toks[0])) return;
      const def = LABWARE[toks[0]] || LABWARE[Object.keys(LABWARE).filter((k) => k.toLowerCase() === toks[0].toLowerCase())[0]];
      if (!def) { errors.push("Slot " + slot + ": unknown labware \"" + toks[0] + "\" (known: " + Object.keys(LABWARE).join(", ") + ")."); return; }
      if (def.decks.indexOf(deck.id) < 0) { errors.push("Slot " + slot + ": " + def.label + " is not available on the " + deck.robotType + "."); return; }
      let role = "";
      const contents = {};
      toks.slice(1).forEach((t) => {
        const c = /^([A-Pa-p]\d{1,2})=(.+)$/.exec(t);
        if (c) {
          const parts = c[2].split(":");
          const vol = parts.length > 1 ? num(parts[parts.length - 1]) : NaN;
          const label = (isFinite(vol) ? parts.slice(0, -1).join(":") : c[2]).replace(/_/g, " ");
          contents[normWell(c[1])] = { label, volUl: isFinite(vol) ? vol : null };
        } else if (!role) role = t;
      });
      if (slots[slot]) errors.push("Slot " + slot + " appears twice; the last line is used.");
      slots[slot] = { slot, lw: def.id, role, contents };
    });
    const counters = {};
    deck.order.forEach((s) => {
      const e = slots[s];
      if (!e) return;
      const def = LABWARE[e.lw];
      if (def.kind === "tips") { e.role = ""; return; }
      if (!e.role) { const base = def.role || "labware"; counters[base] = (counters[base] || 0) + 1; e.role = base + "_" + counters[base]; }
    });
    const seen = {};
    deck.order.forEach((s) => {
      const e = slots[s];
      if (!e || !e.role) return;
      const k = e.role.toLowerCase();
      if (seen[k]) errors.push("The name \"" + e.role + "\" is used in slots " + seen[k] + " and " + s + "; each labware needs its own name.");
      else seen[k] = s;
    });
    return { deck: deck.id, slots, errors };
  }

  /** Deck text back from the parsed form, in slot order. */
  function serializeDeck(parsed) {
    const deck = DECKS[parsed.deck] || DECKS.ot2, out = [];
    deck.order.forEach((s) => {
      const e = parsed.slots[s];
      if (!e) return;
      const def = LABWARE[e.lw];
      const parts = [s + ": " + e.lw];
      if (def.kind !== "tips" && e.role) parts.push(e.role);
      Object.keys(e.contents || {}).forEach((w) => {
        const c = e.contents[w];
        parts.push(w + "=" + String(c.label || "tube").replace(/[\s:=]+/g, "_") + (c.volUl != null && isFinite(c.volUl) ? ":" + fmt(c.volUl) : ""));
      });
      out.push(parts.join(" "));
    });
    return out.join("\n");
  }

  // ---------------------------------------------------------------- worklist rows
  const COLUMNS = ["Action", "Reagent", "Source_Labware", "Source_Well", "Dest_Labware", "Dest_Well", "Volume_uL", "Mix_Cycles", "Liquid_Class", "Seconds", "Note"];
  const ALIASES = { step: "Step", n: "Step", action: "Action", op: "Action", reagent: "Reagent", solution: "Reagent", name: "Reagent",
    sourcelabware: "Source_Labware", sourceplate: "Source_Labware", source: "Source_Labware", from: "Source_Labware", srclabware: "Source_Labware", srcplate: "Source_Labware", sourcerack: "Source_Labware",
    sourcewell: "Source_Well", srcwell: "Source_Well", fromwell: "Source_Well",
    destlabware: "Dest_Labware", destplate: "Dest_Labware", destination: "Dest_Labware", dest: "Dest_Labware", to: "Dest_Labware", destinationplate: "Dest_Labware", destinationlabware: "Dest_Labware",
    destwell: "Dest_Well", dstwell: "Dest_Well", towell: "Dest_Well", destinationwell: "Dest_Well",
    volumeul: "Volume_uL", volume: "Volume_uL", vol: "Volume_uL", ul: "Volume_uL",
    mixcycles: "Mix_Cycles", mix: "Mix_Cycles", liquidclass: "Liquid_Class", class: "Liquid_Class", seconds: "Seconds", duration: "Seconds", durations: "Seconds",
    note: "Note", notes: "Note", comment: "Note", text: "Note" };

  /** Split text into rows of cells: tab, comma or semicolon separated, with "quoted" cells. */
  function splitTable(text) {
    const src = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim());
    if (!src.length) return [];
    const first = src[0];
    const delim = first.indexOf("\t") >= 0 ? "\t" : (first.split(",").length >= first.split(";").length ? "," : ";");
    return src.map((line) => {
      const cells = []; let cur = "", q = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
        else if (ch === '"' && !cur) q = true;
        else if (ch === delim) { cells.push(cur); cur = ""; }
        else cur += ch;
      }
      cells.push(cur);
      return cells.map((c) => c.trim());
    });
  }
  const csvCell = (v) => { const s = v == null ? "" : String(v); return /[",\r\n\t]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

  const ACTION_WORDS = { transfer: "transfer", move: "transfer", t: "transfer", delay: "delay", wait: "delay", incubate: "delay", magneton: "magnet_on", engage: "magnet_on", magnetengage: "magnet_on",
    magnetoff: "magnet_off", disengage: "magnet_off", release: "magnet_off", magnetrelease: "magnet_off", pause: "pause", comment: "comment", note: "comment" };
  const actionOf = (v) => { const k = norm(v); return k ? (ACTION_WORDS[k] || null) : "transfer"; };

  /**
   * Parse worklist text (CSV / TSV with a header row) into raw row objects keyed by COLUMNS.
   * A header row is required: every column is found by name, ignoring case and punctuation.
   */
  function parseWorklistText(text) {
    const t = splitTable(text);
    if (!t.length) return { rows: [], errors: [] };
    const head = t[0].map((c) => ALIASES[norm(c)] || (COLUMNS.filter((k) => norm(k) === norm(c))[0]) || "");
    const errors = [];
    if (head.indexOf("Volume_uL") < 0 && head.indexOf("Action") < 0) errors.push("The first row must be a header with column names such as Source_Labware, Source_Well, Dest_Labware, Dest_Well and Volume_uL.");
    const rows = [];
    t.slice(1).forEach((cells, i) => {
      const o = { _line: i + 2 };
      head.forEach((k, j) => { if (k && k !== "Step") o[k] = cells[j] == null ? "" : cells[j]; });
      if (Object.keys(o).length > 1 && cells.some((c) => c !== "")) rows.push(o);
    });
    if (rows.length > MAX_ROWS) errors.push("The worklist has " + rows.length + " rows; the compiler reads the first " + MAX_ROWS + ".");
    return { rows: rows.slice(0, MAX_ROWS), errors };
  }

  /** Raw rows as TSV text with the standard header (what the worklist table holds). */
  function rowsToText(rows) {
    const lines = [COLUMNS.join("\t")];
    rows.forEach((r) => lines.push(COLUMNS.map((k) => (r[k] == null ? "" : String(r[k]).replace(/[\t\r\n]+/g, " "))).join("\t")));
    return lines.join("\n");
  }
  function rowsToCsv(rows) {
    return [COLUMNS].concat(rows.map((r) => COLUMNS.map((k) => (r[k] == null ? "" : r[k])))).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }
  function worklistJson(rows, deckText, meta) {
    return JSON.stringify({ schema: WORKLIST_SCHEMA, generator: "Xook robot protocol compiler" + (meta && meta.version ? " " + meta.version : ""),
      deck: meta && meta.deck || "ot2", deck_layout: deckText || "", rows: rows.map((r) => { const o = {}; COLUMNS.forEach((k) => { if (r[k] !== undefined && r[k] !== "") o[k] = r[k]; }); return o; }) }, null, 2) + "\n";
  }

  // ---------------------------------------------------------------- importing other tools' worklists
  /** Rows from a plate map designer worklist (schema xook.plate-map-worklist/1). */
  function fromPlateMap(j) {
    const rows = [];
    const srcInfo = {};
    (j.sources || []).forEach((s) => { srcInfo[s.labware + "|" + s.well] = s; });
    (j.transfers || []).forEach((t) => {
      rows.push({ Action: "transfer", Reagent: t.reagent || "", Source_Labware: t.source_labware, Source_Well: t.source_well, Dest_Labware: t.dest_plate || (j.plate && j.plate.name) || "Plate_1",
        Dest_Well: t.dest_well, Volume_uL: t.volume_uL, Mix_Cycles: t.mix_cycles != null ? t.mix_cycles : (j.mix_cycles || 0) });
    });
    const meta = { plate: j.plate || null, sources: (j.sources || []).map((s) => ({ labware: s.labware, well: s.well, reagent: s.reagent, loadUl: s.volume_to_load_uL })) };
    void srcInfo;
    return { rows, meta, title: "Plate map worklist" };
  }

  /** Rows from a bead cleanup step list (schema xook.bead-cleanup-steps/1): one sample plate on the magnet, a 12-well reagent reservoir, a second plate for kept fractions. */
  function fromBeadCleanup(j, opts) {
    opts = opts || {};
    const n = Math.max(1, Math.min(96, Math.round(+j.samples) || 1));
    const wells = []; for (let c = 1; wells.length < n; c++) for (let r = 0; r < 8 && wells.length < n; r++) wells.push(ROW_LETTERS[r] + c);
    const P = opts.plate || "Plate_1", K = opts.keep || "Plate_2", R = opts.reservoir || "reservoir_1";
    const REAG = { beads: "A1", ethanol: "A2", elution: "A3", waste: "A4" };
    const rows = [];
    const steps = j.steps || [];
    let lastReagent = "";
    const note = (text) => rows.push({ Action: "comment", Note: text });
    const each = (reagent, src, dstFn, vol, mix, noteText, extra) => wells.forEach((w) => {
      const s = src(w), d = dstFn(w);
      rows.push(Object.assign({ Action: "transfer", Reagent: reagent, Source_Labware: s[0], Source_Well: s[1], Dest_Labware: d[0], Dest_Well: d[1], Volume_uL: vol, Mix_Cycles: mix || 0, Note: noteText || "" }, extra || {}));
    });
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i], v = s.volume_uL;
      switch (s.action) {
        case "prepare": note("Beads at room temperature and fully resuspended; load them in " + R + " " + REAG.beads); break;
        case "add_beads": {
          const nxt = steps[i + 1];
          const mix = nxt && nxt.action === "mix" ? nxt.cycles || 0 : 0;
          lastReagent = "SPRI beads";
          each(lastReagent, () => [R, REAG.beads], (w) => [P, w], v, mix, s.ratio ? fmtRatio(s.ratio) + " beads" : "");
          if (mix) i++;
          break;
        }
        case "mix": break;
        case "incubate": rows.push({ Action: "delay", Seconds: s.duration_s, Note: s.text }); break;
        case "magnet_engage": rows.push({ Action: "magnet_on", Source_Labware: P, Note: s.text }); rows.push({ Action: "delay", Seconds: s.duration_s, Note: "Wait for the beads to pellet" }); break;
        case "magnet_release": rows.push({ Action: "magnet_off", Source_Labware: P, Note: s.text }); break;
        case "remove_supernatant": each("Supernatant (discard)", (w) => [P, w], () => [R, REAG.waste], v, 0, "Discard"); break;
        case "transfer_supernatant":
          each("Supernatant (keep)", (w) => [P, w], (w) => [K, w], v, 0, "Keep this fraction");
          rows.push({ Action: "pause", Note: "Move the plate that now holds the kept supernatant onto the magnet as " + P + " and discard the beads plate; put a clean plate in the " + K + " position." });
          break;
        case "add_ethanol": each("80% ethanol", () => [R, REAG.ethanol], (w) => [P, w], v, 0, "Do not disturb the beads"); break;
        case "remove_ethanol": each("Ethanol (discard)", (w) => [P, w], () => [R, REAG.waste], v, 0, "Discard"); break;
        case "remove_residual": each("Residual ethanol (discard)", (w) => [P, w], () => [R, REAG.waste], 10, 0, "Small-volume tip"); break;
        case "air_dry": rows.push({ Action: "delay", Seconds: s.duration_s, Note: s.text }); break;
        case "add_elution": each("Elution buffer", () => [R, REAG.elution], (w) => [P, w], v, 5, "Resuspend the beads"); break;
        case "transfer_eluate": each("Eluate (keep)", (w) => [P, w], (w) => [K, w], v, 0, "Keep this eluate"); break;
        default: if (s.text) note(s.text);
      }
    }
    const sum = j.master_batch_uL || {};
    const loads = wells.map((w) => ({ labware: P, well: w, label: "Sample", volUl: +j.sample_volume_uL || 0 })).concat([
      { labware: R, well: REAG.beads, label: "SPRI beads", volUl: Math.ceil((sum.beads || 0) * 1.0) },
      { labware: R, well: REAG.ethanol, label: "80% ethanol", volUl: Math.ceil(sum.ethanol_80pct || 0) },
      { labware: R, well: REAG.elution, label: "Elution buffer", volUl: Math.ceil(sum.elution_buffer || 0) },
      { labware: R, well: REAG.waste, label: "Waste", volUl: 0 }]);
    return { rows, meta: { samples: n, reservoir: R, loads, magnetRole: P, keepRole: K }, title: "SPRI bead cleanup" };
  }
  const fmtRatio = (r) => fmt(r) + "X";

  /**
   * Whatever a hand-over, a dropped file or pasted JSON holds: returns {rows, meta, title, error}.
   * Accepts the plate map and bead cleanup schemas, this tool's own JSON, and a bare list of transfers.
   */
  function importWorklist(input) {
    let j = input;
    if (typeof input === "string") {
      const s = input.trim();
      if (s[0] !== "{" && s[0] !== "[") {
        const p = parseWorklistText(s);
        return p.errors.length && !p.rows.length ? { rows: [], error: p.errors[0] } : { rows: p.rows, title: "Worklist", meta: {} };
      }
      try { j = JSON.parse(s); } catch (e) { return { rows: [], error: "That is not valid JSON: " + e.message }; }
    }
    if (j && j.json && typeof j.json === "object" && !j.schema) j = j.json;       // a pipe packet {kind, json}
    if (Array.isArray(j)) j = { transfers: j };
    if (!j || typeof j !== "object") return { rows: [], error: "Nothing to read." };
    if (j.schema === "xook.plate-map-worklist/1") return fromPlateMap(j);
    if (j.schema === "xook.bead-cleanup-steps/1") return fromBeadCleanup(j);
    if (j.schema === CHERRY_SCHEMA) return fromCherryPick(j);
    if (j.schema === WORKLIST_SCHEMA) return { rows: (j.rows || []).slice(0, MAX_ROWS), meta: { deckText: j.deck_layout || "", deck: j.deck }, title: "Worklist" };
    if (Array.isArray(j.transfers)) return fromPlateMap({ transfers: j.transfers.map((t) => ({ reagent: t.reagent, source_labware: t.source_labware || t.source || t.src, source_well: t.source_well || t.src_well,
      dest_plate: t.dest_plate || t.dest_labware || t.dest, dest_well: t.dest_well || t.dst_well, volume_uL: t.volume_uL != null ? t.volume_uL : t.volume, mix_cycles: t.mix_cycles })) });
    return { rows: [], error: "Unrecognised JSON: expected an xook.plate-map-worklist/1, xook.cherry-pick-worklist/1, xook.bead-cleanup-steps/1 or xook.robot-worklist/1 file." };
  }

  // ---------------------------------------------------------------- liquid classes (optional profile read from localStorage)
  function readLiquidClasses() {
    try {
      const raw = typeof localStorage !== "undefined" && localStorage.getItem(LIQUID_KEY);
      const o = raw ? JSON.parse(raw) : null;
      return o && typeof o === "object" && !Array.isArray(o) ? o : {};
    } catch (e) { return {}; }
  }
  function readLiquidDefault() {
    try { return String((typeof localStorage !== "undefined" && localStorage.getItem(LIQUID_DEFAULT_KEY)) || ""); } catch (e) { return ""; }
  }
  const liquidKey = (name) => String(name || "").trim().toLowerCase();
  function pickLiquid(map, name) {
    if (!name || !map) return null;
    const k = liquidKey(name);
    const hit = Object.keys(map).filter((x) => liquidKey(x) === k)[0];
    if (!hit) return null;
    const c = map[hit], out = {};
    ["aspirate_ul_s", "dispense_ul_s", "aspirate_delay_s", "dispense_delay_s", "air_gap_ul"].forEach((f) => { const v = num(c[f]); if (v > 0 || (v === 0 && /delay/.test(f))) out[f] = v; });
    out.blow_out = !!c.blow_out; out.touch_tip = !!c.touch_tip; out.name = hit;
    return out;
  }

  // ---------------------------------------------------------------- compile
  const tipWellOf = (def, k) => wellsColumnWise(def)[k];
  const perSlotName = (slot) => (/^\d+$/.test(slot) ? "slot " + slot : "slot " + slot);

  /**
   * Compile a worklist into robot commands.
   * rows: raw worklist rows. cfg: {deck, deckText, left, right, tipMode, liquid}.
   * Returns {commands, summary, errors, warnings, deck, pipettes}. An error means a script must not be exported.
   */
  function compile(rows, cfg) {
    cfg = cfg || {};
    const deckId = DECKS[cfg.deck] ? cfg.deck : "ot2", deckDef = DECKS[deckId];
    const parsed = parseDeck(cfg.deckText, deckId);
    const errors = parsed.errors.map((t) => ({ row: 0, text: t })), warnings = [];
    const addErr = (row, text) => errors.push({ row, text });
    const addWarn = (row, text) => warnings.push({ row, text });
    const tipMode = TIP_MODES[cfg.tipMode] ? cfg.tipMode : "source";
    const liquid = cfg.liquid || {};

    // pipettes
    const mounts = [];
    [["left", cfg.left], ["right", cfg.right]].forEach(([mount, id]) => {
      if (!id || id === "none") return;
      const p = PIPETTES[id];
      if (!p || p.deck !== deckId) { addErr(0, "The " + mount + " pipette \"" + id + "\" does not belong on the " + deckDef.robotType + "."); return; }
      mounts.push(Object.assign({ mount }, p));
    });
    if (mounts.length === 2 && mounts[0].id === mounts[1].id) { mounts.pop(); addWarn(0, "The same pipette was chosen for both mounts; only the left one is used."); }
    if (!mounts.length) addErr(0, "Mount at least one pipette.");
    const byRange = mounts.slice().sort((a, b) => a.max - b.max);

    // deck: labware per role, tip racks per size
    const roles = {}, bySlot = parsed.slots, tipRacks = {};
    deckDef.order.forEach((s) => {
      const e = bySlot[s];
      if (!e) return;
      const def = LABWARE[e.lw];
      if (def.kind === "tips") { (tipRacks[def.id] = tipRacks[def.id] || []).push({ slot: s, name: def.id + "_" + ((tipRacks[def.id] || []).length + 1) }); }
      else roles[e.role.toLowerCase()] = e;
    });
    mounts.forEach((p) => { if (!(tipRacks[p.tips] || []).length) addErr(0, "The " + p.label + " needs a " + LABWARE[p.tips].label + " on the deck."); });
    const ref = (name) => {
      const k = String(name || "").trim().toLowerCase();
      if (!k) return null;
      if (roles[k]) return roles[k];
      const bySl = bySlot[String(name).trim().toUpperCase()];
      return bySl && LABWARE[bySl.lw].kind !== "tips" ? bySl : null;
    };

    // running state
    const commands = [];
    const tipUsed = {}, tipSeq = {};                              // tips picked per rack type
    const tipState = {};                                          // per pipette: {key} while a tip is held
    const volTrack = {};                                           // "slot|well" -> current volume, only for wells known to hold liquid
    const overWarned = {};
    let plateTrack = true;                                         // false after a pause: a person may have swapped plates, so plate volumes are no longer known
    const reagentUse = {};
    let transferCount = 0, totalUl = 0, delaySec = 0;
    const push = (c) => { c.i = commands.length; commands.push(c); return c; };
    const dropIfHeld = (p, rowN) => {
      if (tipState[p.id]) { push({ type: "drop", pipette: p.id, row: tipState[p.id].row || rowN, text: "Drop the tip of the " + p.id.toUpperCase() + " in the trash" }); tipState[p.id] = null; }
    };
    const dropAll = (rowN) => mounts.forEach((p) => dropIfHeld(p, rowN));

    // declared contents seed the volume tracker
    deckDef.order.forEach((s) => {
      const e = bySlot[s];
      if (!e) return;
      Object.keys(e.contents || {}).forEach((w) => { const c = e.contents[w]; if (c.volUl != null) volTrack[s + "|" + w] = c.volUl; });
      const def = LABWARE[e.lw];
      Object.keys(e.contents || {}).forEach((w) => { if (def.kind !== "tips" && !wellExists(def, w)) addErr(0, "Slot " + s + ": " + w + " is not a well of the " + def.label + "."); });
      Object.keys(e.contents || {}).forEach((w) => { const c = e.contents[w]; if (c.volUl != null && def.capUl && c.volUl > def.capUl) addWarn(0, "Slot " + s + " " + w + " is loaded with " + fmt(c.volUl) + " \u00b5L, more than the " + def.label + " holds (" + fmt(def.capUl) + " \u00b5L)."); });
    });
    const labelOf = (e, w) => (e.contents && e.contents[w] && e.contents[w].label) || "";

    const items = [];
    (rows || []).forEach((r, idx) => {
      const n = idx + 1;
      const act = actionOf(r.Action);
      if (!act) { addErr(n, "Row " + n + ": unknown Action \"" + r.Action + "\" (use " + ACTIONS.join(", ") + ")."); return; }
      if (act === "transfer") {
        const dsts = expandWells(r.Dest_Well), srcs = expandWells(r.Source_Well);
        const vol = num(r.Volume_uL);
        if (!srcs) { addErr(n, "Row " + n + ": Source_Well \"" + (r.Source_Well || "") + "\" is not a well like A1."); return; }
        if (!dsts) { addErr(n, "Row " + n + ": Dest_Well \"" + (r.Dest_Well || "") + "\" is not a well like A1."); return; }
        if (!(vol > 0)) { addErr(n, "Row " + n + ": Volume_uL must be greater than 0."); return; }
        if (srcs.length !== 1 && srcs.length !== dsts.length) { addErr(n, "Row " + n + ": a source range must be one well or as long as the destination range."); return; }
        const se = ref(r.Source_Labware), de = ref(r.Dest_Labware);
        if (!se) { addErr(n, "Row " + n + ": no labware named \"" + (r.Source_Labware || "") + "\" on the deck."); return; }
        if (!de) { addErr(n, "Row " + n + ": no labware named \"" + (r.Dest_Labware || "") + "\" on the deck."); return; }
        const sd = LABWARE[se.lw], dd = LABWARE[de.lw];
        const bad = srcs.filter((w) => !wellExists(sd, w))[0];
        if (bad) { addErr(n, "Row " + n + ": " + bad + " is not a well of " + se.role + " (" + sd.label + ")."); return; }
        const bad2 = dsts.filter((w) => !wellExists(dd, w))[0];
        if (bad2) { addErr(n, "Row " + n + ": " + bad2 + " is not a well of " + de.role + " (" + dd.label + ")."); return; }
        const mix = Math.max(0, Math.min(50, Math.round(num(r.Mix_Cycles) || 0)));
        dsts.forEach((dw, k) => items.push({ kind: "transfer", n, reagent: r.Reagent || "", se, de, sw: srcs.length === 1 ? srcs[0] : srcs[k], dw, vol, mix, lc: r.Liquid_Class || "", note: r.Note || "" }));
      } else if (act === "delay") {
        const s = num(r.Seconds);
        if (!(s >= 0)) { addErr(n, "Row " + n + ": a delay needs Seconds."); return; }
        items.push({ kind: "delay", n, seconds: s, note: r.Note || "" });
      } else if (act === "magnet_on" || act === "magnet_off") {
        const e = ref(r.Source_Labware) || ref(r.Dest_Labware);
        items.push({ kind: "magnet", n, state: act === "magnet_on" ? "engage" : "disengage", e, note: r.Note || "" });
      } else items.push({ kind: act, n, note: r.Note || "" });
    });

    // The worklist order is kept; tips are managed per pipette.
    const poolFor = (vol) => {
      const fit = byRange.filter((p) => vol >= p.min && vol <= p.max)[0];
      if (fit) return { p: fit, why: "" };
      if (!byRange.length) return { p: null, why: "" };
      const lo = byRange[0], hi = byRange[byRange.length - 1];
      if (vol < lo.min) return { p: lo, why: "below" };
      return { p: hi, why: "above" };
    };
    const rangeWarn = {};
    items.forEach((it) => {
      if (it.kind === "delay") { dropAll(it.n); push({ type: "delay", seconds: it.seconds, row: it.n, text: (it.note ? it.note + ": " : "Wait ") + fmt(it.seconds) + " s" }); delaySec += it.seconds; return; }
      if (it.kind === "pause") { plateTrack = false; dropAll(it.n); push({ type: "pause", row: it.n, text: it.note || "Pause" }); return; }
      if (it.kind === "comment") { push({ type: "comment", row: it.n, text: it.note || "" }); return; }
      if (it.kind === "magnet") {
        dropAll(it.n);
        let e = it.e;
        const def = e && LABWARE[e.lw];
        let module = !!(def && def.module === "magnet");
        if (!module && !e) { const mm = deckDef.order.map((s) => bySlot[s]).filter((x) => x && LABWARE[x.lw].module === "magnet"); if (mm.length === 1) { e = mm[0]; module = true; } }
        push({ type: "magnet", state: it.state, role: e ? e.role : "", slot: e ? e.slot : "", module, row: it.n,
          text: (it.state === "engage" ? "Engage the magnet" : "Disengage the magnet") + (module ? " (" + e.role + ", " + perSlotName(e.slot) + ")" : " (manual: no Magnetic Module in that position)") });
        return;
      }
      // a transfer
      if (!mounts.length) return;
      const pick = poolFor(it.vol);
      const p = pick.p;
      const sd = LABWARE[it.se.lw], dd = LABWARE[it.de.lw];
      const lcName = it.lc || cfg.liquidDefault || "";
      const cls = pickLiquid(liquid, lcName);
      if (it.lc && !cls && cfg.liquidWarn !== false) addWarn(it.n, "Row " + it.n + ": liquid class \"" + it.lc + "\" is not in your saved profile, so default settings are used.");
      const parts = Math.max(1, Math.ceil(it.vol / p.max - 1e-9));
      const chunk = it.vol / parts;
      if (pick.why === "below") { const key = "b" + p.id; (rangeWarn[key] = rangeWarn[key] || { p, why: "below", rows: [], vols: [] }).rows.push(it.n); rangeWarn[key].vols.push(it.vol); }
      else if (pick.why === "above") { const key = "a" + p.id; (rangeWarn[key] = rangeWarn[key] || { p, why: "above", rows: [], vols: [] }).rows.push(it.n); rangeWarn[key].vols.push(it.vol); }
      if (chunk < p.min - 1e-9 && pick.why !== "below") { const key = "s" + p.id; (rangeWarn[key] = rangeWarn[key] || { p, why: "split", rows: [], vols: [] }).rows.push(it.n); rangeWarn[key].vols.push(chunk); }
      const srcKey = it.se.slot + "|" + it.sw, dstKey = it.de.slot + "|" + it.dw;
      // tip logic
      const held = tipState[p.id];
      const change = !held || tipMode === "always" || (tipMode === "source" && (held.key !== srcKey || it.mix > 0));
      if (change) {
        dropIfHeld(p, it.n);
        const racks = tipRacks[p.tips] || [], k = tipSeq[p.tips] || 0;
        const rackDef = LABWARE[p.tips], per = rackDef.rows * rackDef.cols;
        tipSeq[p.tips] = k + 1;
        tipUsed[p.tips] = (tipUsed[p.tips] || 0) + 1;
        const rack = racks[Math.floor(k / per)];
        if (!rack) { if (k % per === 0) addErr(it.n, "Row " + it.n + ": out of " + rackDef.label + "s. This worklist needs more than " + racks.length + " rack" + (racks.length === 1 ? "" : "s") + "; add a rack or reduce tip changes."); }
        const well = tipWellOf(rackDef, k % per);
        push({ type: "pickup", pipette: p.id, slot: rack ? rack.slot : "", rack: rack ? rack.name : "", well, tipLw: p.tips, row: it.n,
          text: "Pick up a " + rackDef.tipUl + " \u00b5L tip with the " + p.id.toUpperCase() + " from " + (rack ? perSlotName(rack.slot) : "(no rack)") + " " + well });
        tipState[p.id] = { key: srcKey, row: it.n };
      }
      tipState[p.id].row = it.n;
      const label = it.reagent || labelOf(it.se, it.sw) || it.se.role + " " + it.sw;
      const desc = "Row " + it.n + ": " + fmt(+it.vol.toFixed(3)) + " \u00b5L " + label + ", " + it.se.role + " " + it.sw + " \u2192 " + it.de.role + " " + it.dw + (it.mix ? ", mix " + it.mix + "\u00d7" : "");
      // An air gap rides in the tip after the liquid, so it must fit under the pipette maximum together with the pass volume.
      let gap = cls && cls.air_gap_ul ? cls.air_gap_ul : 0;
      if (gap && chunk + gap > p.max + 1e-9) {
        const fit = Math.max(0, +(p.max - chunk).toFixed(2));
        addWarn(it.n, "Row " + it.n + ": the " + fmt(gap) + " \u00b5L air gap of \"" + cls.name + "\" does not fit with " + fmt(+chunk.toFixed(3)) + " \u00b5L in the " + p.id.toUpperCase() + "; " + (fit ? "it is cut to " + fmt(fit) + " \u00b5L." : "it is left out."));
        gap = fit;
      }
      const lcFields = cls ? { rateA: cls.aspirate_ul_s, rateD: cls.dispense_ul_s, delayA: cls.aspirate_delay_s, delayD: cls.dispense_delay_s, airGap: gap || undefined, blow: cls.blow_out, touch: cls.touch_tip, cls: cls.name } : {};
      for (let q = 0; q < parts; q++) {
        push(Object.assign({ type: "aspirate", pipette: p.id, vol: chunk, role: it.se.role, slot: it.se.slot, well: it.sw, row: it.n, desc,
          text: "Aspirate " + fmt(+chunk.toFixed(3)) + " \u00b5L of " + label + " from " + it.se.role + " " + it.sw + " (" + perSlotName(it.se.slot) + ")" }, lcFields));
        push(Object.assign({ type: "dispense", pipette: p.id, vol: chunk, role: it.de.role, slot: it.de.slot, well: it.dw, row: it.n,
          text: "Dispense " + fmt(+chunk.toFixed(3)) + " \u00b5L into " + it.de.role + " " + it.dw + " (" + perSlotName(it.de.slot) + ")" }, lcFields));
      }
      if (it.mix > 0) {
        // Mix with about half of what the well should now hold (at least the volume just added), kept inside the pipette's range.
        const held = (volTrack[dstKey] || 0) + it.vol;
        const mv = Math.max(p.min, Math.min(p.max, Math.max(it.vol, 0.5 * held)));
        push({ type: "mix", pipette: p.id, cycles: it.mix, vol: mv, role: it.de.role, slot: it.de.slot, well: it.dw, row: it.n,
          text: "Mix " + it.mix + " \u00d7 " + fmt(+mv.toFixed(3)) + " \u00b5L in " + it.de.role + " " + it.dw });
      }
      // volume bookkeeping
      transferCount++; totalUl += it.vol;
      const ru = reagentUse[srcKey] = reagentUse[srcKey] || { slot: it.se.slot, role: it.se.role, well: it.sw, label: "", totalUl: 0, loadUl: null };
      ru.totalUl += it.vol; ru.label = ru.label || it.reagent || labelOf(it.se, it.sw);
      if (it.se.contents && it.se.contents[it.sw] && it.se.contents[it.sw].volUl != null) ru.loadUl = it.se.contents[it.sw].volUl;
      if (srcKey in volTrack) {
        volTrack[srcKey] -= it.vol;
        // A draw of 10 uL or less from a nearly empty well is treated as clearing the last residue, not as running dry.
        if (volTrack[srcKey] < 0 && it.vol <= 10 && volTrack[srcKey] >= -it.vol) volTrack[srcKey] = 0;
        const plateLike = sd.kind === "plate" || sd.kind === "module";
        if (volTrack[srcKey] < -1e-6 && !(ru.warned) && !(plateLike && !plateTrack)) { ru.warned = true; addWarn(it.n, "Row " + it.n + ": " + it.se.role + " " + it.sw + (ru.label ? " (" + ru.label + ")" : "") + " runs out of liquid: it is asked for more than the " + fmt(ru.loadUl != null ? ru.loadUl : 0) + " \u00b5L loaded."); }
      }
      volTrack[dstKey] = (volTrack[dstKey] || 0) + it.vol;
      const cap = dd.capUl;
      if (cap && volTrack[dstKey] > cap + 1e-6 && !overWarned[dstKey]) {
        overWarned[dstKey] = true;
        addWarn(it.n, "Row " + it.n + ": " + it.de.role + " " + it.dw + " would hold " + fmt(+volTrack[dstKey].toFixed(2)) + " \u00b5L, more than the " + dd.label + " holds (" + fmt(cap) + " \u00b5L).");
      }
    });
    dropAll(items.length ? items[items.length - 1].n : 0);

    Object.keys(rangeWarn).forEach((k) => {
      const w = rangeWarn[k], rowsList = w.rows.filter((x, i, a) => a.indexOf(x) === i);
      const vs = w.vols.slice().sort((a, b) => a - b), shown = (w.why === "above" ? vs[vs.length - 1] : vs[0]);
      const rr = rowsList.length > 6 ? rowsList.slice(0, 6).join(", ") + " and " + (rowsList.length - 6) + " more" : rowsList.join(", ");
      let t;
      if (w.why === "below") t = "Row" + (rowsList.length > 1 ? "s " : " ") + rr + ": " + fmt(+shown.toFixed(3)) + " \u00b5L is below the " + w.p.min + " \u00b5L minimum of the " + w.p.id.toUpperCase() + ", the smallest pipette mounted; expect poor accuracy. Mount a smaller pipette or raise the volume.";
      else if (w.why === "above") t = "Row" + (rowsList.length > 1 ? "s " : " ") + rr + ": " + fmt(+shown.toFixed(3)) + " \u00b5L is above the " + w.p.max + " \u00b5L maximum of the " + w.p.id.toUpperCase() + ", the largest pipette mounted; each transfer is split into several passes. Mount a larger pipette to do it in one.";
      else t = "Row" + (rowsList.length > 1 ? "s " : " ") + rr + ": after splitting, a pass of " + fmt(+shown.toFixed(3)) + " \u00b5L is below the " + w.p.min + " \u00b5L minimum of the " + w.p.id.toUpperCase() + ".";
      warnings.push({ row: rowsList[0], text: t, rows: rowsList });
    });

    // summary
    const tips = Object.keys(tipUsed).map((k) => {
      const d = LABWARE[k], per = d.rows * d.cols, racks = (tipRacks[k] || []).length;
      return { lw: k, label: d.label, used: tipUsed[k], racksNeeded: Math.ceil(tipUsed[k] / per), racksOnDeck: racks, left: Math.max(0, racks * per - tipUsed[k]) };
    });
    const reagents = Object.keys(reagentUse).map((k) => reagentUse[k]).filter((r) => { const e = bySlot[r.slot]; const kd = e && LABWARE[e.lw].kind; return kd === "tubes" || kd === "reservoir"; }).sort((a, b) => b.totalUl - a.totalUl);
    reagents.forEach((r) => {
      if (r.loadUl != null && r.totalUl > r.loadUl + 1e-6) { /* already warned in the loop */ }
      else if (r.loadUl == null) r.hint = "Load at least " + fmt(Math.ceil(r.totalUl * 1.1 + 20)) + " \u00b5L (10% + 20 \u00b5L dead volume).";
    });
    const nCmd = commands.length;
    const moves = commands.filter((c) => c.type === "aspirate" || c.type === "dispense").length;
    const summary = { transfers: transferCount, totalUl, tipsTotal: tips.reduce((a, t) => a + t.used, 0), tips, reagents, commands: nCmd, moves, delaySec,
      estSeconds: Math.round(delaySec + commands.filter((c) => c.type === "pickup").length * 8 + moves * 6 + commands.filter((c) => c.type === "mix").reduce((a, c) => a + c.cycles * 4, 0)) };
    return { commands, summary, errors, warnings, deck: parsed, deckId, pipettes: mounts, tipRacks, tipMode, roles };
  }

  // ---------------------------------------------------------------- auto layout
  const guessLabware = (role, wells, deckId) => {
    const r = String(role || "");
    const maxRow = wells.reduce((a, w) => Math.max(a, ROW_LETTERS.indexOf(w[0])), 0);
    const maxCol = wells.reduce((a, w) => Math.max(a, parseInt(w.slice(1), 10) || 1), 1);
    if (/^(tube|rack|tuberack)/i.test(r)) return "tubes15";
    if (/^(res|trough|reservoir)/i.test(r)) return maxCol > 1 ? "res12" : "res12";
    if (maxRow >= 8 || maxCol > 12) return "plate384";
    void deckId;
    return "plate96";
  };

  /**
   * A first deck for a worklist: one labware per role it names, plus the tip racks its volumes need.
   * hints: {deck, magnetRole, loads: [{labware, well, label, volUl}], tubes}. Returns {deckText, left, right, notes}.
   */
  function autoDeck(rows, hints) {
    hints = hints || {};
    const deckId = DECKS[hints.deck] ? hints.deck : "ot2", deckDef = DECKS[deckId];
    const used = {}, order = [], vols = [];
    (rows || []).forEach((r) => {
      if (actionOf(r.Action) === "transfer") {
        const v = num(r.Volume_uL); if (v > 0) vols.push(v);
        [[r.Source_Labware, r.Source_Well], [r.Dest_Labware, r.Dest_Well]].forEach(([lw, w]) => {
          const name = String(lw || "").trim(); if (!name) return;
          const k = name.toLowerCase();
          if (!used[k]) { used[k] = { name, wells: [] }; order.push(k); }
          (expandWells(w) || []).forEach((x) => used[k].wells.push(x));
        });
      } else if (actionOf(r.Action) === "magnet_on" || actionOf(r.Action) === "magnet_off") {
        const name = String(r.Source_Labware || r.Dest_Labware || "").trim();
        if (name && !used[name.toLowerCase()]) { used[name.toLowerCase()] = { name, wells: [] }; order.push(name.toLowerCase()); }
      }
    });
    // pipettes: the smallest set of mounted pipettes that covers the volumes
    const def = DEFAULT_PIPETTES[deckId];
    const pair = [def.left, def.right].map((id) => PIPETTES[id]).sort((a, b) => a.max - b.max);
    const need = {};
    vols.forEach((v) => { const fit = pair.filter((p) => v >= p.min && v <= p.max)[0] || (v < pair[0].min ? pair[0] : pair[pair.length - 1]); need[fit.id] = 1; });
    const mount = Object.keys(need).map((id) => PIPETTES[id]).sort((a, b) => b.max - a.max);
    if (!mount.length) mount.push(PIPETTES[def.left]);
    const left = mount[0].id, right = mount[1] ? mount[1].id : "none";
    const cnt = {};
    vols.forEach((v) => { const p = pair.filter((x) => v >= x.min && v <= x.max)[0] || (v < pair[0].min ? pair[0] : pair[pair.length - 1]); cnt[p.id] = (cnt[p.id] || 0) + 1; });
    const slots = deckDef.order.filter((x) => (hints.reserve || []).indexOf(x) < 0), lines = [], notes = [];
    const take = (fromEnd) => (fromEnd ? slots.pop() : slots.shift());
    const place = (slot, lw, role, contents) => lines.push(slot + ": " + lw + (role ? " " + role : "") + (contents || ""));
    const loadsByRole = {};
    (hints.loads || []).forEach((l) => { (loadsByRole[String(l.labware).toLowerCase()] = loadsByRole[String(l.labware).toLowerCase()] || []).push(l); });
    const wantMagnet = hints.magnetRole && deckId === "ot2" ? String(hints.magnetRole).toLowerCase() : "";
    if (hints.magnetRole && !wantMagnet) notes.push("This deck has no Magnetic Module: magnet steps become pauses for a manual move.");
    order.forEach((k) => {
      const u = used[k];
      let lw = k === wantMagnet ? "magmod" : (hints.magnetRole && k === String(hints.magnetRole).toLowerCase() ? "deep96" : guessLabware(u.name, u.wells, deckId));
      if (hints.tubes && /^(tube|rack|tuberack)/i.test(u.name)) lw = "tubes15";
      let contents = "";
      (loadsByRole[k] || []).forEach((l) => { contents += " " + normWell(l.well) + "=" + String(l.label || "reagent").replace(/[\s:=]+/g, "_") + (l.volUl != null ? ":" + fmt(l.volUl) : ""); });
      const slot = take(false);
      if (!slot) { notes.push("No free slot for " + u.name + "."); return; }
      place(slot, lw, u.name, contents);
    });
    Object.keys(need).forEach((id) => {
      const p = PIPETTES[id];
      const perRack = LABWARE[p.tips].rows * LABWARE[p.tips].cols;
      const racks = Math.max(1, Math.min(3, Math.ceil(((cnt[id] || 1) * 1.1) / perRack)));
      for (let i = 0; i < racks; i++) { const slot = take(true); if (!slot) { notes.push("The deck is full: no room for another " + LABWARE[p.tips].label + "."); break; } place(slot, p.tips, "", ""); }
    });
    return { deckText: lines.join("\n"), left, right, notes };
  }

  // ---------------------------------------------------------------- templates
  function colWells(c, rows) { const out = []; for (let r = 0; r < (rows || 8); r++) out.push(ROW_LETTERS[r] + c); return out; }
  const tr = (reagent, sl, sw, dl, dw, vol, mix, note) => ({ Action: "transfer", Reagent: reagent, Source_Labware: sl, Source_Well: sw, Dest_Labware: dl, Dest_Well: dw, Volume_uL: vol, Mix_Cycles: mix || 0, Note: note || "" });

  /** The built-in one-click templates. Each returns {title, rows, deckText, left, right, notes} for a deck. */
  const TEMPLATES = {
    "serial-dilution": { label: "96-well serial dilution",
      build(deckId, o) {
        o = o || {}; const step = o.stepUl > 0 ? o.stepUl : 50;
        const rows = [];
        for (let c = 2; c <= 12; c++) colWells(c).forEach((w) => rows.push(tr("Diluent", "reservoir_1", "A1", "Plate_1", w, step, 0)));
        colWells(1).forEach((w) => rows.push(tr("Stock", "tuberack_1", "A1", "Plate_1", w, 2 * step, 0)));
        for (let c = 1; c <= 10; c++) colWells(c).forEach((w) => rows.push(tr("Dilution", "Plate_1", w, "Plate_1", w.replace(/\d+$/, "") + (c + 1), step, 3, "2-fold step " + c)));
        const deck = DECKS[deckId].order;
        const lines = [deck[0] + ": plate96f Plate_1", deck[1] + ": res1 reservoir_1 A1=Diluent:" + Math.ceil(step * 88 * 1.1 + 500), deck[2] + ": tubes15 tuberack_1 A1=Stock:" + Math.ceil(2 * step * 8 * 1.1 + 100)];
        return { title: "96-well serial dilution", rows, deckText: lines.join("\n") + "\n" + tipLines(deckId, [(step <= (deckId === "ot2" ? 300 : 1000) ? (deckId === "ot2" ? "tips300" : "tips1000") : "tips1000"), (deckId === "ot2" ? "tips300" : "tips1000")]),
          left: deckId === "ot2" ? "p300" : "f1000", right: "none", notes: ["Column 12 is a diluent-only blank. Put at least " + (2 * step * 8) + " \u00b5L of stock in tube A1 and the diluent in the trough."] };
      } },
    "pcr-mastermix": { label: "PCR master mix distribution",
      build(deckId) {
        const rows = [];
        const tpl = ["B1", "B2", "B3", "B4", "B5", "B6", "C1", "C2"];
        for (let r = 0; r < 8; r++) for (let c = 1; c <= 3; c++) rows.push(tr("PCR master mix", "tuberack_1", "A1", "Plate_1", ROW_LETTERS[r] + c, 20, 0));
        for (let r = 0; r < 8; r++) for (let c = 1; c <= 3; c++) rows.push(tr("Template " + (r + 1), "tuberack_1", tpl[r], "Plate_1", ROW_LETTERS[r] + c, 5, 0));
        const o = DECKS[deckId].order;
        const tips = deckId === "ot2" ? "tips20" : "tips50";
        const contents = " A1=Master_mix:600" + tpl.map((w, i) => " " + w + "=Template_" + (i + 1) + ":30").join("");
        return { title: "PCR master mix distribution", rows, deckText: o[0] + ": plate96 Plate_1\n" + o[1] + ": tubes15 tuberack_1" + contents + "\n" + o[o.length - 1] + ": " + tips,
          left: deckId === "ot2" ? "p20" : "f50", right: "none", notes: ["24 reactions of 25 \u00b5L: 20 \u00b5L master mix plus 5 \u00b5L of each of 8 templates in triplicate."] };
      } },
    "spri-cleanup": { label: "SPRI bead cleanup",
      build(deckId, o, deps) {
        const B = deps && deps.beadCleanup;
        if (!B) return { title: "SPRI bead cleanup", rows: [], deckText: "", left: "none", right: "none", notes: [], error: "The bead cleanup library is not loaded." };
        const p = B.plan({ mode: "single", sampleUl: 50, samples: 8, overagePct: 10, ratio: 0.8, rightRatio: 0.6, leftRatio: 0.8, washUl: 200, washes: 2, elutionUl: 20 });
        const j = JSON.parse(B.toJson(p, B.steps(p, {}), {}, {}));
        return fromBeadCleanupDeck(j, deckId);
      } },
  };
  function tipLines(deckId, ids) {
    const order = DECKS[deckId].order, out = [], seen = {};
    ids.forEach((id) => { if (seen[id]) return; seen[id] = 1; out.push(order[order.length - 1 - out.length] + ": " + id); });
    return out.join("\n");
  }
  /** A bead cleanup step list on a deck: rows plus the deck that suits them (magnet on the OT-2). */
  function fromBeadCleanupDeck(j, deckId) {
    const f = fromBeadCleanup(j);
    const a = autoDeck(f.rows, { deck: deckId, magnetRole: f.meta.magnetRole, loads: f.meta.loads });
    return { title: "SPRI bead cleanup", rows: f.rows, deckText: a.deckText, left: a.left, right: a.right, notes: a.notes.concat(["Load the beads, 80% ethanol and elution buffer in the trough wells named on the deck, with waste in A4."]) };
  }

  // ---------------------------------------------------------------- script generators
  const pyId = (s) => slugId(s);
  const secs = (n) => fmt(+n.toFixed(3));

  function usedLabware(res) {
    const deck = DECKS[res.deckId], list = [];
    deck.order.forEach((s) => { const e = res.deck.slots[s]; if (e) list.push(e); });
    return list;
  }

  /** One comment per worklist row: the text of the row's first aspirate, wait, pause, comment or magnet command. */
  function rowDescriptions(commands) {
    const out = {};
    commands.forEach((x) => { if (x.row && !out[x.row] && (x.type === "aspirate" || x.type === "delay" || x.type === "pause" || x.type === "comment" || x.type === "magnet")) out[x.row] = x.desc || x.text; });
    return out;
  }

  /** The Opentrons Python Protocol API v2 script (apiLevel 2.16). o: {comments, title}. */
  function opentronsScript(res, o) {
    o = o || {};
    const deckId = res.deckId, flex = deckId === "flex", cm = o.comments !== false, title = o.title || "Xook robot protocol";
    const L = [];
    const c = (t) => { if (cm) L.push(t); };
    L.push("from opentrons import protocol_api", "");
    if (flex) {
      L.push("metadata = {", "    \"protocolName\": " + py(title) + ",", "    \"author\": \"Generated by Xook (xook.uk)\",", "}", "", "requirements = {\"robotType\": \"Flex\", \"apiLevel\": \"" + API_LEVEL + "\"}");
    } else {
      L.push("metadata = {", "    \"protocolName\": " + py(title) + ",", "    \"author\": \"Generated by Xook (xook.uk)\",", "    \"apiLevel\": \"" + API_LEVEL + "\",", "}");
    }
    L.push("", "", "def run(protocol: protocol_api.ProtocolContext):");
    const names = {}, mods = {};
    c("    # Labware and modules");
    if (flex) L.push("    protocol.load_trash_bin(" + py(DECKS.flex.trash) + ")");
    usedLabware(res).forEach((e) => {
      const def = LABWARE[e.lw], lw = def.lw[deckId];
      if (def.kind === "tips") {
        const rack = (res.tipRacks[def.id] || []).filter((r) => r.slot === e.slot)[0];
        const v = pyId(rack ? rack.name : def.id + "_" + e.slot);
        L.push("    " + v + " = protocol.load_labware(" + py(lw) + ", " + py(e.slot) + ")");
      } else if (def.kind === "module") {
        const mv = (def.module === "magnet" ? "mag_" : "shaker_") + pyId(e.role), v = pyId(e.role);
        mods[e.slot] = mv; names[e.role.toLowerCase()] = v; names["slot" + e.slot] = v;
        L.push("    " + mv + " = protocol.load_module(" + py(def.moduleName) + ", " + py(e.slot) + ")");
        if (def.adapter) L.push("    " + v + " = " + mv + ".load_adapter(" + py(def.adapter) + ").load_labware(" + py(lw) + ", label=" + py(e.role) + ")");
        else L.push("    " + v + " = " + mv + ".load_labware(" + py(lw) + ", label=" + py(e.role) + ")");
      } else {
        const v = pyId(e.role); names[e.role.toLowerCase()] = v;
        L.push("    " + v + " = protocol.load_labware(" + py(lw) + ", " + py(e.slot) + ", label=" + py(e.role) + ")");
      }
    });
    const varOf = (role, slot) => names[String(role || "").toLowerCase()] || pyId(role || "slot" + slot);
    c("");
    c("    # Pipettes");
    const racksFor = (p) => (res.tipRacks[p.tips] || []).map((r) => pyId(r.name));
    const usesRate = res.commands.some((x) => x.rateA || x.rateD);
    res.pipettes.forEach((p) => {
      L.push("    " + p.v + " = protocol.load_instrument(" + py(p.load) + ", " + py(p.mount) + ", tip_racks=[" + racksFor(p).join(", ") + "])");
      if (usesRate) L.push("    " + p.v + "_default_flow = (" + p.v + ".flow_rate.aspirate, " + p.v + ".flow_rate.dispense)");
    });
    c("");
    c("    # Steps");
    const pv = (id) => PIPETTES[id].v;
    const flow = {};
    let lastRow = -1;
    const rowDesc = rowDescriptions(res.commands);
    const setFlow = (p, a, d) => {
      const v = pv(p), cur = flow[p] || "default";
      const want = a || d ? a + "/" + d : "default";
      if (cur === want) return;
      if (a || d) { if (a) L.push("    " + v + ".flow_rate.aspirate = " + secs(a)); else L.push("    " + v + ".flow_rate.aspirate = " + v + "_default_flow[0]"); if (d) L.push("    " + v + ".flow_rate.dispense = " + secs(d)); else L.push("    " + v + ".flow_rate.dispense = " + v + "_default_flow[1]"); }
      else { L.push("    " + v + ".flow_rate.aspirate, " + v + ".flow_rate.dispense = " + v + "_default_flow"); }
      flow[p] = want;
    };
    res.commands.forEach((x) => {
      if (cm && x.row && x.row !== lastRow) { lastRow = x.row; L.push("    # " + (rowDesc[x.row] || x.text).replace(/[\r\n]+/g, " ").slice(0, 110)); }
      const p = x.pipette ? pv(x.pipette) : "";
      switch (x.type) {
        case "pickup": L.push("    " + p + ".pick_up_tip()"); break;
        case "drop": L.push("    " + p + ".drop_tip()"); break;
        case "aspirate":
          if (usesRate) setFlow(x.pipette, x.rateA, x.rateD);
          L.push("    " + p + ".aspirate(" + secs(x.vol) + ", " + varOf(x.role, x.slot) + "[" + py(x.well) + "])");
          if (x.delayA) L.push("    protocol.delay(seconds=" + secs(x.delayA) + ")");
          if (x.airGap) L.push("    " + p + ".air_gap(" + secs(x.airGap) + ")");
          break;
        case "dispense":
          // The air gap sits under the liquid in the tip, so it is pushed out with the dose.
          L.push("    " + p + ".dispense(" + secs(x.vol + (x.airGap || 0)) + ", " + varOf(x.role, x.slot) + "[" + py(x.well) + "])");
          if (x.delayD) L.push("    protocol.delay(seconds=" + secs(x.delayD) + ")");
          if (x.blow) L.push("    " + p + ".blow_out(" + varOf(x.role, x.slot) + "[" + py(x.well) + "].top())");
          if (x.touch) L.push("    " + p + ".touch_tip()");
          break;
        case "mix": L.push("    " + p + ".mix(" + x.cycles + ", " + secs(x.vol) + ", " + varOf(x.role, x.slot) + "[" + py(x.well) + "])"); break;
        case "delay": L.push("    protocol.delay(seconds=" + secs(x.seconds) + ", msg=" + py(x.text) + ")"); break;
        case "pause": L.push("    protocol.pause(" + py(x.text) + ")"); break;
        case "comment": L.push("    protocol.comment(" + py(x.text) + ")"); break;
        case "magnet":
          if (x.module && mods[x.slot]) L.push("    " + mods[x.slot] + "." + (x.state === "engage" ? "engage()" : "disengage()"));
          else L.push("    protocol.pause(" + py((x.state === "engage" ? "Engage the magnet: " : "Disengage the magnet: ") + "move the plate by hand, then resume.") + ")");
          break;
        default:
      }
    });
    if (!res.commands.length) L.push("    protocol.comment(\"The worklist has no steps.\")");
    if (o.thermo && XK.thermo) {
      // Thermal profile handed over by the thermocycler builder: load the module and run it once the liquid handling is done.
      const tcv = tcVar(res);
      c("");
      c("    # Thermocycler Module Gen2 (thermal profile from the Xook thermocycler builder; it takes " + (flex ? "Flex slots B1 and A1" : "OT-2 slots 7, 8, 10 and 11") + ")");
      L.push("    " + tcv + " = protocol.load_module(\"thermocyclerModuleV2\")", "    " + tcv + ".load_labware(\"nest_96_wellplate_100ul_pcr_full_skirt\")", "    " + tcv + ".open_lid()",
        "    protocol.pause(\"Move the plate into the thermocycler, then press Resume.\")", "    " + tcv + ".close_lid()", "    " + tcv + ".set_lid_temperature(" + fmt(o.thermo.lid) + ")", "");
      L.push(...XK.thermo.otRunLines(o.thermo, { comments: cm, tcVar: tcv }));
    }
    return L.join("\n") + "\n";
  }

  /** The PyLabRobot script (an async LiquidHandler program for the OT-2 deck). o: {comments, title, host}. */
  function pylabrobotScript(res, o) {
    o = o || {};
    const cm = o.comments !== false, L = [];
    const c = (t) => { if (cm) L.push(t); };
    const used = usedLabware(res);
    const imports = {};
    used.forEach((e) => { const d = LABWARE[e.lw]; if (d.plr) { (imports[d.plr.mod] = imports[d.plr.mod] || {})[d.plr.fn] = 1; } });
    const hasTubes = used.some((e) => LABWARE[e.lw].kind === "tubes");
    L.push("import asyncio", "", "from pylabrobot.liquid_handling import LiquidHandler", "from pylabrobot.liquid_handling.backends import OpentronsOT2Backend",
      "from pylabrobot.resources.opentrons import OTDeck");
    if (hasTubes) imports["pylabrobot.resources"] = Object.assign(imports["pylabrobot.resources"] || {}, { Tube: 1 });
    Object.keys(imports).sort().forEach((m) => { L.push("from " + m + " import " + Object.keys(imports[m]).sort().join(", ")); });
    if (o.thermo && XK.thermo) L.push("from pylabrobot.thermocycling import OpentronsThermocyclerBackend, OpentronsThermocyclerModuleV2", "from pylabrobot.thermocycling.standard import Protocol, Stage, Step");
    L.push("", "", "async def main():");
    c("    # Replace the address with your robot's IP address (OT-2 HTTP API, port 31950).");
    L.push("    backend = OpentronsOT2Backend(host=" + py(o.host || "OT_ROBOT_IP") + ", port=31950)", "    lh = LiquidHandler(backend=backend, deck=OTDeck())", "    await lh.setup()", "");
    c("    # Labware");
    const names = {}, kinds = {};
    const tubeWells = {};
    res.commands.forEach((x) => { if (x.role && (x.type === "aspirate" || x.type === "dispense" || x.type === "mix")) (tubeWells[x.role.toLowerCase()] = tubeWells[x.role.toLowerCase()] || {})[x.well] = 1; });
    used.forEach((e) => {
      const d = LABWARE[e.lw];
      let v;
      if (d.kind === "tips") { const rack = (res.tipRacks[d.id] || []).filter((r) => r.slot === e.slot)[0]; v = pyId(rack ? rack.name : d.id + "_" + e.slot); }
      else { v = pyId(e.role); names[e.role.toLowerCase()] = v; kinds[e.role.toLowerCase()] = d.kind; }
      L.push("    " + v + " = " + d.plr.fn + "(name=" + py(v) + ")", "    lh.deck.assign_child_at_slot(" + v + ", slot=" + parseInt(e.slot, 10) + ")");
      if (d.kind === "tubes") {
        const ws = Object.keys(tubeWells[e.role.toLowerCase()] || {}).sort((a, b) => ROW_LETTERS.indexOf(a[0]) - ROW_LETTERS.indexOf(b[0]) || parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10));
        if (ws.length) {
          c("    # Put a tube in each rack position the worklist uses.");
          L.push("    for well in [" + ws.map(py).join(", ") + "]:", "        holder = " + v + ".get_item(well)",
            "        " + v + "[well] = Tube(name=f\"" + v + "_tube_{well}\", size_x=holder.get_size_x(), size_y=holder.get_size_y(), size_z=holder.get_size_z(), max_volume=" + d.capUl + ", material_z_thickness=1.0)");
        }
      }
    });
    const varOf = (role, slot) => names[String(role || "").toLowerCase()] || pyId(role || "slot" + slot);
    const wellRef = (role, slot, well) => (kinds[String(role || "").toLowerCase()] === "tubes" ? "[" + varOf(role, slot) + ".get_tube(" + py(well) + ")]" : varOf(role, slot) + "[" + py(well) + "]");
    const chan = {}; res.pipettes.forEach((p, i) => { chan[p.id] = i; });
    const two = res.pipettes.length > 1;
    const uc = (id) => (two ? ", use_channels=[" + chan[id] + "]" : "");
    L.push("");
    c("    # Steps");
    const rackVarFor = {};
    res.tipRacks && Object.keys(res.tipRacks).forEach((k) => res.tipRacks[k].forEach((r) => { rackVarFor[r.slot] = pyId(r.name); }));
    let lastRow = -1;
    const rowDesc = rowDescriptions(res.commands);
    // Liquid class: PyLabRobot takes a flow rate per call and an air volume as blow_out_air_volume.
    const plrRates = (rate, gap) => (rate ? ", flow_rates=[" + secs(rate) + "]" : "") + (gap ? ", blow_out_air_volume=[" + secs(gap) + "]" : "");
    res.commands.forEach((x) => {
      if (cm && x.row && x.row !== lastRow) { lastRow = x.row; L.push("    # " + (rowDesc[x.row] || x.text).replace(/[\r\n]+/g, " ").slice(0, 110)); }
      switch (x.type) {
        case "pickup": L.push("    await lh.pick_up_tips(" + rackVarFor[x.slot] + "[" + py(x.well) + "]" + uc(x.pipette) + ")"); break;
        case "drop": L.push("    await lh.discard_tips(" + (two ? "use_channels=[" + chan[x.pipette] + "]" : "") + ")"); break;
        case "aspirate":
          L.push("    await lh.aspirate(" + wellRef(x.role, x.slot, x.well) + ", vols=[" + secs(x.vol) + "]" + uc(x.pipette) + plrRates(x.rateA, x.airGap) + ")");
          if (x.delayA) L.push("    await asyncio.sleep(" + secs(x.delayA) + ")");
          break;
        case "dispense":
          L.push("    await lh.dispense(" + wellRef(x.role, x.slot, x.well) + ", vols=[" + secs(x.vol) + "]" + uc(x.pipette) + plrRates(x.rateD, x.airGap) + ")");
          if (x.delayD) L.push("    await asyncio.sleep(" + secs(x.delayD) + ")");
          if (x.touch) c("    # Touch tip is not available in PyLabRobot: touch the tip by hand or leave it out.");
          break;
        case "mix":
          L.push("    for _ in range(" + x.cycles + "):", "        await lh.aspirate(" + wellRef(x.role, x.slot, x.well) + ", vols=[" + secs(x.vol) + "]" + uc(x.pipette) + ")",
            "        await lh.dispense(" + wellRef(x.role, x.slot, x.well) + ", vols=[" + secs(x.vol) + "]" + uc(x.pipette) + ")");
          break;
        case "delay": L.push("    await asyncio.sleep(" + secs(x.seconds) + ")"); break;
        case "pause": L.push("    input(" + py(x.text + " Press Enter to continue.") + ")"); break;
        case "comment": L.push("    print(" + py(x.text) + ")"); break;
        case "magnet": L.push("    input(" + py((x.state === "engage" ? "Engage the magnet by hand." : "Disengage the magnet by hand.") + " Press Enter to continue.") + ")"); break;
        default:
      }
    });
    if (o.thermo && XK.thermo) {
      const tcv = tcVar(res);
      L.push("");
      c("    # Thermocycler Module (thermal profile from the Xook thermocycler builder). Fill in the module id from GET http://<robot>:31950/modules.");
      L.push("    " + tcv + " = OpentronsThermocyclerModuleV2(name=\"" + tcv + "\", opentrons_id=\"THERMOCYCLER_MODULE_ID\", backend=OpentronsThermocyclerBackend(opentrons_id=\"THERMOCYCLER_MODULE_ID\"))",
        "    await " + tcv + ".setup()", "    await " + tcv + ".open_lid()", "    input(\"Move the plate into the thermocycler. Press Enter to continue.\")");
      L.push(...XK.thermo.plrRunLines(o.thermo, { comments: cm, tcVar: tcv, profileVar: tcv + "_profile" }));
    }
    L.push("", "    await lh.stop()", "", "", "asyncio.run(main())");
    return L.join("\n") + "\n";
  }

  /** Why a script cannot be generated for a format (or "" when it can). */
  /** Variable name for the thermocycler module: "tc" unless a labware already took it. */
  function tcVar(res) {
    const taken = new Set(usedLabware(res).map((e) => pyId(e.role).toLowerCase()).concat((res.pipettes || []).map((p) => String(p.v).toLowerCase())));
    let v = "tc";
    while (taken.has(v)) v += "_";
    return v;
  }
  /** The deck slots a Thermocycler Module Gen2 takes, per robot. */
  const THERMO_SLOTS = { ot2: ["7", "8", "10", "11"], flex: ["A1", "B1"] };

  function scriptBlockers(res, format, o) {
    if (res.errors.length) return "Fix the errors above before exporting.";
    if (o && o.thermo) {
      if (!XK.thermo) return "The thermocycler library is not loaded.";
      const clash = usedLabware(res).filter((e) => (THERMO_SLOTS[res.deckId] || []).includes(String(e.slot)));
      if (clash.length) return "The Thermocycler Module takes " + (res.deckId === "flex" ? "slots A1 and B1" : "slots 7, 8, 10 and 11") + ", but " + (clash[0].role || LABWARE[clash[0].lw].label) + " sits in slot " + clash[0].slot + ". Press Auto-layout from worklist (it keeps them free), move the labware, or remove the thermocycler step.";
    }
    if (!res.commands.length) return "The worklist has no steps.";
    if (format === "pylabrobot") {
      if (res.deckId !== "ot2") return "PyLabRobot export in Xook targets the OT-2 deck; switch the deck or export for Opentrons.";
      const bad = usedLabware(res).filter((e) => !LABWARE[e.lw].plr && LABWARE[e.lw].kind !== "tips" ? true : (!LABWARE[e.lw].plr));
      if (bad.length) return "No PyLabRobot resource is mapped for " + LABWARE[bad[0].lw].label + " (slot " + bad[0].slot + ").";
    }
    return "";
  }
  function generate(res, format, o) {
    const b = scriptBlockers(res, format, o);
    if (b) return { error: b, text: "" };
    return { error: "", text: format === "pylabrobot" ? pylabrobotScript(res, o) : opentronsScript(res, o) };
  }

  // ---------------------------------------------------------------- hand-over payloads and settings
  /** Rows from a cherry-pick worklist (schema xook.cherry-pick-worklist/1) written by the plate reader analyzer. */
  function fromCherryPick(j) {
    const rows = [];
    (j.transfers || []).forEach((t) => {
      rows.push({ Action: "transfer", Reagent: t.reagent || t.sample || "", Source_Labware: t.source_labware || "Plate_1", Source_Well: t.source_well,
        Dest_Labware: t.dest_labware || "Plate_2", Dest_Well: t.dest_well, Volume_uL: t.volume_uL, Mix_Cycles: t.mix_cycles || 0, Liquid_Class: t.liquid_class || "", Note: t.note || "" });
    });
    return { rows, meta: { sources: [], cherry: j.criterion || "" }, title: "Cherry-pick worklist" };
  }

  /** A pipe packet from another tool: {kind: "robot-worklist", json}. Returns what importWorklist returns. */
  function fromPipe(payload) {
    if (!payload) return { rows: [], error: "Empty hand-over." };
    if (payload.kind === "robot-worklist" || payload.kind === "plate-map-worklist" || payload.kind === "bead-cleanup-steps" || payload.kind === "cherry-pick-worklist") return importWorklist(payload.json);
    return { rows: [], error: "That hand-over is not a worklist." };
  }
  function readSettings() {
    try { const raw = typeof localStorage !== "undefined" && localStorage.getItem(SETTINGS_KEY); const o = raw ? JSON.parse(raw) : null; return o && typeof o === "object" ? o : {}; } catch (e) { return {}; }
  }
  function writeSettings(o) { try { if (typeof localStorage !== "undefined") localStorage.setItem(SETTINGS_KEY, JSON.stringify(o)); } catch (e) { /* storage blocked: settings stay in the form */ } }

  /** The one-line Bench Log entry for a compiled protocol. */
  function logLine(res, o) {
    const s = res.summary, t = s.tips.map((x) => x.used + " \u00d7 " + x.label.replace(/^Tip rack /, "") + " tips").join(", ");
    const deck = DECKS[res.deckId].robotType;
    const reag = s.reagents.slice(0, 4).map((r) => (r.label || r.role + " " + r.well) + " " + fmt(+r.totalUl.toFixed(1)) + " \u00b5L").join(", ");
    return "Robot protocol (" + deck + ", " + (o && o.format === "pylabrobot" ? "PyLabRobot" : "Opentrons API " + API_LEVEL) + "): " + s.transfers + " transfers, " + fmt(+s.totalUl.toFixed(1)) + " \u00b5L moved, "
      + (t || "no tips") + (reag ? "; reagents: " + reag : "") + (o && o.title ? " [" + o.title + "]" : "");
  }

  XK.robot = { THERMO_SLOTS, API_LEVEL, WORKLIST_SCHEMA, CHERRY_SCHEMA, SETTINGS_KEY, LIQUID_KEY, LIQUID_DEFAULT_KEY, COLUMNS, DECKS, LABWARE, PIPETTES, DEFAULT_PIPETTES, TIP_MODES, TEMPLATES, ROW_LETTERS,
    labwareFor, pipettesFor, wellNames, wellsColumnWise, wellExists, expandWells, normWell, wellsOfLabware, parseDeck, serializeDeck, parseWorklistText, rowsToText, rowsToCsv, worklistJson,
    importWorklist, fromPlateMap, fromBeadCleanup, fromBeadCleanupDeck, fromCherryPick, fromPipe, compile, autoDeck, opentronsScript, pylabrobotScript, generate, scriptBlockers, readLiquidClasses, readLiquidDefault, pickLiquid,
    readSettings, writeSettings, logLine, fmt };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.robot;
})(typeof globalThis !== "undefined" ? globalThis : this);
