/* Xook - logic behind the lab management tools: storage boxes, inventory status, label sheets,
 * maintenance schedules. Kept apart from the pages so it can be tested. */
(function (root) {
  "use strict";
  const ROWS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

  // ---------------- storage boxes (freezer / liquid nitrogen) ----------------
  const BOX_FORMATS = { "9x9": [9, 9], "10x10": [10, 10], "8x8": [8, 8], "7x7": [7, 7], "5x5": [5, 5], "6x6": [6, 6], "12x8": [8, 12] };

  /** Position name: numbered across rows ("A1") or straight through ("1"-"81"). */
  function posName(r, c, cols, style) {
    return style === "number" ? String(r * cols + c + 1) : ROWS[r] + (c + 1);
  }
  function parsePos(name, rows, cols, style) {
    const s = String(name).trim().toUpperCase();
    if (style === "number") {
      const n = parseInt(s, 10);
      if (!(n >= 1 && n <= rows * cols)) return null;
      return { r: Math.floor((n - 1) / cols), c: (n - 1) % cols };
    }
    const m = /^([A-Z])(\d{1,2})$/.exec(s);
    if (!m) return null;
    const r = ROWS.indexOf(m[1]), c = parseInt(m[2], 10) - 1;
    return r >= 0 && r < rows && c >= 0 && c < cols ? { r, c } : null;
  }

  /** Vials of one box as a grid; vials is {pos: {...}}. */
  function boxGrid(box) {
    const [rows, cols] = BOX_FORMATS[box.format] || BOX_FORMATS["9x9"];
    const grid = [];
    for (let r = 0; r < rows; r++) {
      const line = [];
      for (let c = 0; c < cols; c++) {
        const name = posName(r, c, cols, box.numbering);
        line.push({ r, c, name, vial: box.vials[name] || null });
      }
      grid.push(line);
    }
    return { rows, cols, grid, used: Object.keys(box.vials).length, total: rows * cols };
  }

  /** Next free position, filling across rows. */
  function nextFree(box) {
    const { rows, cols } = boxGrid(box);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const n = posName(r, c, cols, box.numbering);
      if (!box.vials[n]) return n;
    }
    return null;
  }

  /** Search every box for vials matching the query (name, owner, notes or position). */
  function findVials(boxes, query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return [];
    const words = q.split(/\s+/);
    const out = [];
    for (const box of boxes) {
      for (const [pos, v] of Object.entries(box.vials)) {
        const hay = [v.name, v.detail, v.owner, v.date, pos, box.name, box.location].filter(Boolean).join(" ").toLowerCase();
        if (words.every((w) => hay.indexOf(w) >= 0)) out.push({ box, pos, vial: v });
      }
    }
    return out;
  }

  // ---------------- reagent inventory ----------------
  const DAY = 86400000;
  function daysUntil(dateStr, today) {
    if (!dateStr) return null;
    const d = Date.parse(dateStr + (dateStr.length === 10 ? "T00:00:00" : ""));
    if (isNaN(d)) return null;
    const t = today ? Date.parse(today + "T00:00:00") : new Date().setHours(0, 0, 0, 0);
    return Math.round((d - t) / DAY);
  }
  /** Status of one item: expired / expiring / low / ok, with a sort weight. */
  function itemStatus(item, opts) {
    const o = Object.assign({ expiringDays: 30, today: null }, opts || {});
    const days = daysUntil(item.expiry, o.today);
    const qty = parseFloat(item.qty);
    const min = parseFloat(item.min);
    if (days !== null && days < 0) return { key: "expired", label: "Expired", tone: "err", weight: 0, days };
    if (isFinite(qty) && qty <= 0) return { key: "out", label: "Out of stock", tone: "err", weight: 1, days };
    if (days !== null && days <= o.expiringDays) return { key: "expiring", label: `Expires in ${days} d`, tone: "warn", weight: 2, days };
    if (isFinite(qty) && isFinite(min) && qty <= min) return { key: "low", label: "Low stock", tone: "warn", weight: 3, days };
    return { key: "ok", label: "OK", tone: "ok", weight: 4, days };
  }
  function inventorySummary(items, opts) {
    const counts = { expired: 0, out: 0, expiring: 0, low: 0, ok: 0 };
    for (const it of items) counts[itemStatus(it, opts).key]++;
    return counts;
  }

  // ---------------- label sheets ----------------
  // Width/height in mm; a page is A4 (210 x 297) or US Letter (215.9 x 279.4).
  const LABEL_SHEETS = {
    "cryo-33x13": { name: "Cryovial 33 × 13 mm", w: 33, h: 13, cols: 5, rows: 20, page: "A4", gapX: 2.5, gapY: 0 },
    "cryo-25x13": { name: "Cryovial 25 × 13 mm", w: 25, h: 13, cols: 7, rows: 20, page: "A4", gapX: 2, gapY: 0 },
    "tube-38x21": { name: "Tube 38 × 21 mm", w: 38, h: 21, cols: 5, rows: 13, page: "A4", gapX: 2.5, gapY: 0 },
    "address-63x38": { name: "Address 63.5 × 38.1 mm (Avery 5160-style)", w: 63.5, h: 38.1, cols: 3, rows: 7, page: "Letter", gapX: 2.5, gapY: 0 },
    "rack-70x25": { name: "Rack / box lid 70 × 25 mm", w: 70, h: 25, cols: 2, rows: 10, page: "A4", gapX: 4, gapY: 2 },
  };

  /** Expand a label series: base + numbers, or one label per line of text. */
  function expandLabels({ mode, text, base, start, count, replicates }) {
    const reps = Math.max(1, Math.floor(replicates || 1));
    const out = [];
    if (mode === "list") {
      for (const line of String(text || "").split(/\r?\n/)) {
        const t = line.trim();
        if (t) for (let i = 0; i < reps; i++) out.push(t);
      }
    } else {
      const n = Math.max(0, Math.floor(count || 0));
      const s = Number.isFinite(start) ? Math.floor(start) : 1;
      const pad = String(s + n - 1).length;
      for (let i = 0; i < n; i++) {
        const num = String(s + i);
        const label = (base || "") + (mode === "padded" ? num.padStart(pad, "0") : num);
        for (let k = 0; k < reps; k++) out.push(label);
      }
    }
    return out;
  }

  // ---------------- equipment maintenance ----------------
  const INTERVALS = { 30: "Monthly", 91: "Quarterly", 182: "Every 6 months", 365: "Yearly", 730: "Every 2 years" };
  /** Next due date and status from the last service date and the interval in days. */
  function dueStatus(item, today) {
    const every = parseInt(item.everyDays, 10);
    if (!item.last || !(every > 0)) return { key: "unknown", label: "No schedule", tone: "", weight: 5, next: null, days: null };
    const last = Date.parse(item.last + "T00:00:00");
    if (isNaN(last)) return { key: "unknown", label: "Check the date", tone: "err", weight: 5, next: null, days: null };
    const next = new Date(last + every * DAY);
    const iso = next.toISOString().slice(0, 10);
    const days = daysUntil(iso, today);
    if (days < 0) return { key: "overdue", label: `Overdue by ${-days} d`, tone: "err", weight: 0, next: iso, days };
    if (days <= 14) return { key: "soon", label: `Due in ${days} d`, tone: "warn", weight: 1, next: iso, days };
    return { key: "ok", label: `Due ${iso}`, tone: "ok", weight: 2, next: iso, days };
  }

  /** Calendar file (.ics) with one all-day event per scheduled item. */
  function toICS(items, today) {
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Xook//Equipment//EN", "CALSCALE:GREGORIAN"];
    let n = 0;
    for (const it of items) {
      const st = dueStatus(it, today);
      if (!st.next) continue;
      const d = st.next.replace(/-/g, "");
      const end = new Date(Date.parse(st.next + "T00:00:00") + DAY);
      const dEnd = `${end.getUTCFullYear()}${pad(end.getUTCMonth() + 1)}${pad(end.getUTCDate())}`;
      lines.push("BEGIN:VEVENT",
        `UID:labkeeper-${encodeURIComponent(it.name || "item")}-${d}@labkeeper`,
        `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${dEnd}`,
        `SUMMARY:${ics(it.task ? it.task + " – " + (it.name || "") : it.name || "Lab equipment")}`,
        `DESCRIPTION:${ics([it.name, it.task, it.owner ? "Responsible: " + it.owner : "", it.notes].filter(Boolean).join("\\n"))}`,
        it.location ? `LOCATION:${ics(it.location)}` : "",
        "BEGIN:VALARM", "TRIGGER:-P7D", "ACTION:DISPLAY", `DESCRIPTION:${ics((it.name || "Lab equipment") + " is due next week")}`, "END:VALARM",
        "END:VEVENT");
      n++;
    }
    lines.push("END:VCALENDAR");
    return { text: lines.filter(Boolean).join("\r\n") + "\r\n", count: n };
  }
  function ics(s) { return String(s || "").replace(/[\\;,]/g, (m) => "\\" + m).replace(/\r?\n/g, "\\n"); }

  /* ---------------- antibiotics ----------------
     Stock concentrations, what dissolves them, and the working concentrations in use. Figures are
     the common ones; a resistance marker on a high-copy plasmid tolerates less than a genomic one,
     and a cell line's kill curve beats any table here. `note` carries the thing that goes wrong. */
  const ANTIBIOTICS = [
    { id: "amp", name: "Ampicillin", stockMgML: 100, solvent: "water", working: { ecoli: 100 }, storage: "-20 °C",
      note: "Beta-lactamase secreted by resistant cells destroys ampicillin in the plate around them, so satellite colonies appear after about 16 hours. Pick early, or use carbenicillin." },
    { id: "carb", name: "Carbenicillin", stockMgML: 50, solvent: "water", working: { ecoli: 50 }, storage: "-20 °C",
      note: "The same resistance marker as ampicillin but far more stable in the plate: no satellites, and plates keep for weeks." },
    { id: "kan", name: "Kanamycin", stockMgML: 50, solvent: "water", working: { ecoli: 50 }, storage: "-20 °C", note: null },
    { id: "cam", name: "Chloramphenicol", stockMgML: 34, solvent: "ethanol", working: { ecoli: 34 }, storage: "-20 °C",
      note: "Dissolved in ethanol. Added to agar hotter than about 55 °C it can come out of solution as the ethanol flashes off, leaving a plate with no antibiotic in it." },
    { id: "tet", name: "Tetracycline", stockMgML: 12.5, solvent: "70% ethanol", working: { ecoli: 12.5 }, storage: "-20 °C, dark",
      note: "Light-sensitive, in the bottle and in the plate. Wrap the stock in foil and keep the plates in the dark; a plate left on the bench loses its selection in days." },
    { id: "strep", name: "Streptomycin", stockMgML: 50, solvent: "water", working: { ecoli: 50 }, storage: "-20 °C", note: null },
    { id: "spec", name: "Spectinomycin", stockMgML: 50, solvent: "water", working: { ecoli: 50 }, storage: "-20 °C", note: null },
    { id: "gent", name: "Gentamicin", stockMgML: 10, solvent: "water", working: { ecoli: 10, mammalian: 50 }, storage: "4 °C", note: null },
    { id: "rif", name: "Rifampicin", stockMgML: 50, solvent: "methanol or DMSO", working: { ecoli: 100 }, storage: "-20 °C, dark",
      note: "Light-sensitive and poorly soluble in water. Resistance arises by point mutation in rpoB at a high enough rate to appear on an ordinary plate, so a rifampicin plate is not a clean selection." },
    { id: "ery", name: "Erythromycin", stockMgML: 100, solvent: "ethanol", working: { ecoli: 100 }, storage: "-20 °C",
      note: "For Gram-positive work; Gram-negative cells are intrinsically resistant at these concentrations." },
    { id: "g418", name: "G418 / Geneticin", stockMgML: 50, solvent: "water", working: { mammalian: 400 }, storage: "-20 °C",
      note: "Sold by weight of powder, but only part of that is active: the potency printed on the lot (around 700-800 ug of base per mg) is what the working concentration refers to. Weighing by powder instead of by base is the usual reason a selection does not kill, and it differs by lot." },
    { id: "puro", name: "Puromycin", stockMgML: 10, solvent: "water", working: { mammalian: 2 }, storage: "-20 °C",
      note: "Fast: untransduced cells are gone in 2-3 days. Run a kill curve on the parental line first; the right concentration ranges from under 1 to over 10 ug/mL between cell lines." },
    { id: "hygro", name: "Hygromycin B", stockMgML: 50, solvent: "supplied in PBS", working: { mammalian: 200 }, storage: "4 °C",
      note: "Slow: allow 7-10 days for selection to finish, and keep feeding the plate." },
    { id: "blast", name: "Blasticidin", stockMgML: 10, solvent: "water", working: { mammalian: 10 }, storage: "-20 °C, few freeze-thaws",
      note: "Loses activity over freeze-thaw cycles more than most. Aliquot it once, and expect a dead selection from a tube that has been opened a dozen times." },
    { id: "zeo", name: "Zeocin", stockMgML: 100, solvent: "supplied in water", working: { ecoli: 25, mammalian: 200 }, storage: "-20 °C, dark",
      note: "Needs low-salt medium to work in bacteria, and is light-sensitive everywhere." },
  ];

  const api = { ANTIBIOTICS, ROWS, BOX_FORMATS, posName, parsePos, boxGrid, nextFree, findVials,
    daysUntil, itemStatus, inventorySummary, LABEL_SHEETS, expandLabels, INTERVALS, dueStatus, toICS };
  root.XK = root.XK || {};
  root.XK.labdata = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
