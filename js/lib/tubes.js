/*
 * Xook - Active Tubes: a small rack of values carried between tools.
 *
 * A multi-step protocol is a chain of calculators: quantify, dilute, set up the reaction. The number
 * that comes out of one is the number that goes into the next, and copying it across by hand is where
 * the mistakes happen. A tube holds one measured value with its unit and where it came from, so the
 * next tool can take it as it is.
 *
 * It deliberately stores a value and a unit, never a converted one. Filling a field sets that field's
 * unit menu to the tube's own unit, so nothing is ever silently rescaled. A tube whose unit a tool
 * does not offer is simply not offered for filling.
 *
 * No load-time dependencies: this file is loaded before js/ui.js, so XK.ui is reached only when a
 * button is actually built, and storage falls back to memory when localStorage is unavailable
 * (private mode, or a test harness with no DOM).
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const MAX = 12;
  const KEY = "xk.tubes";

  // ---------- storage ----------
  let memory = null; // used when localStorage throws or is absent
  function hasLocal() {
    try { return typeof localStorage !== "undefined" && localStorage !== null; } catch (e) { return false; }
  }
  function readAll() {
    if (memory) return memory;
    if (hasLocal()) {
      try {
        const raw = localStorage.getItem(KEY);
        const list = raw ? JSON.parse(raw) : [];
        if (Array.isArray(list)) return list;
      } catch (e) { /* corrupt or blocked: fall through to memory */ }
    }
    memory = [];
    return memory;
  }
  function writeAll(list) {
    const capped = list.slice(0, MAX);
    if (memory) memory = capped;
    if (hasLocal()) {
      try { localStorage.setItem(KEY, JSON.stringify(capped)); }
      catch (e) { memory = capped; }
    } else {
      memory = capped;
    }
    listeners.forEach((fn) => { try { fn(capped); } catch (e) { /* a listener must not break a save */ } });
    return capped;
  }

  const listeners = [];
  function onChange(fn) { listeners.push(fn); return () => listeners.splice(listeners.indexOf(fn), 1); }

  // ---------- units ----------
  /**
   * One spelling for one unit. Micro is written four ways in the wild (µ U+00B5, μ U+03BC, "u", "mc")
   * and a tube saved from one tool has to match a menu written by another.
   */
  function normUnit(u) {
    return String(u == null ? "" : u)
      .replace(/[µμ]/g, "u")
      .replace(/\s+/g, "")
      .replace(/^mc/, "u")
      .toLowerCase();
  }

  const VOLUME = ["nl", "ul", "ml", "l"];
  const MASS = ["pg", "ng", "ug", "mg", "g", "kg"];
  const AMOUNT = ["pmol", "nmol", "umol", "mmol", "mol"];
  /** Rough family of a unit, for naming and for the lab-flow import. */
  function unitKind(u) {
    const n = normUnit(u);
    if (!n) return "other";
    if (VOLUME.includes(n)) return "volume";
    if (MASS.includes(n)) return "mass";
    if (AMOUNT.includes(n)) return "amount";
    if (/\//.test(n) || /^[pnum]?m$/.test(n) || /^x$/.test(n)) return "conc";
    return "other";
  }

  const KIND_NAME = { volume: "Volume", mass: "Mass", amount: "Amount", conc: "Sample", other: "Tube" };

  /**
   * Pull a number and its unit out of a rendered result.
   *
   * Results are written for a person to read, so the number arrives as "12.5 µL", "1.48 × 10⁸ CFU/mL"
   * or "1,200 ng". The exponent comes back as a plain "e8" so the value can be typed straight into a
   * field: js/lib/units.js num() accepts that form.
   */
  const SUP = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5",
    "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", "⁺": "+" };
  function parseValue(text) {
    if (text == null) return null;
    const s = String(text).replace(/[   ]/g, " ").replace(/−/g, "-").trim();
    const m = s.match(/^([-+]?\d[\d,]*(?:\.\d+)?)\s*(?:(?:[eE]|[×x*]\s*10)\s*\^?\s*([-+⁺⁻¹²³⁰-⁹\d]+))?\s*(.*)$/);
    if (!m) return null;
    let value = m[1].replace(/,/g, "");
    if (m[2]) {
      const exp = m[2].replace(/[¹²³⁰-⁹⁺⁻]/g, (c) => SUP[c] || "");
      if (!/^[-+]?\d+$/.test(exp)) return null;
      value += "e" + exp;
    }
    if (!isFinite(parseFloat(value))) return null;
    // Anything after the number is the unit, up to the first separator a result line may carry.
    const unit = m[3].split(/[(,;]/)[0].trim();
    return { value, unit };
  }

  // ---------- the rack ----------
  const all = () => readAll().slice();
  const count = () => readAll().length;

  /** "Sample #1", "Sample #2" - the first number not already on the rack. */
  function autoName(hint, list) {
    const taken = (list || readAll()).map((t) => t.name);
    const base = String(hint || "Tube").trim() || "Tube";
    for (let i = 1; i <= MAX + 1; i++) {
      const name = base + " #" + i;
      if (!taken.includes(name)) return name;
    }
    return base;
  }

  /**
   * Put a value on the rack. A full rack is not quietly rotated: dropping the oldest tube would
   * throw away a measurement the person still needs, so the save is refused and says so.
   */
  function add(tube) {
    const list = readAll();
    if (list.length >= MAX) return { ok: false, error: "The rack is full (" + MAX + " tubes). Delete one first." };
    const unit = tube.unit == null ? "" : String(tube.unit);
    const t = {
      id: "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: tube.name || autoName(KIND_NAME[unitKind(unit)], list),
      value: String(tube.value == null ? "" : tube.value),
      unit,
      toolId: tube.toolId || "",
      updatedAt: Date.now(),
    };
    writeAll(list.concat([t]));
    if (root.XK && root.XK.trackMetric) root.XK.trackMetric("tube_handoff", /^[a-z0-9-]+$/.test(t.toolId) ? t.toolId : "");
    return { ok: true, tube: t };
  }

  /** Replace the value of one tube (a fresh measurement). The unit and name stay as they were. */
  function setValue(id, value) {
    const list = readAll();
    const t = list.find((x) => x.id === id);
    if (!t) return false;
    t.value = String(value == null ? "" : value);
    t.updatedAt = Date.now();
    writeAll(list);
    return true;
  }

  function rename(id, name) {
    const list = readAll();
    const t = list.find((x) => x.id === id);
    if (!t) return false;
    t.name = String(name || "").trim() || t.name;
    t.updatedAt = Date.now();
    writeAll(list);
    return true;
  }

  function remove(id) {
    const list = readAll();
    const next = list.filter((x) => x.id !== id);
    if (next.length === list.length) return false;
    writeAll(next);
    return true;
  }

  function clear() { writeAll([]); }

  /**
   * The tubes a tool can actually take: its unit menus are read off the page, so a tube matches when
   * some field offers that very unit. No conversion is attempted and none is needed.
   */
  function fillable(units) {
    const offered = new Set((units || []).map(normUnit).filter(Boolean));
    return readAll().filter((t) => offered.has(normUnit(t.unit)));
  }
  const matches = (tube, units) => (units || []).some((u) => normUnit(u) === normUnit(tube.unit));

  /**
   * A compact "+ Save Tube" button for one number on a tool's own result (a gate statistic, a fold
   * change, a median survival...). o: {value, unit, name, toolId}. The value is read when the button is
   * pressed, so a function is accepted for o.value. Reached only on a page: it needs XK.ui.
   */
  const fmtNum = (v) => String(+Number(v).toPrecision(6));
  function saveButton(o) {
    const h = XK.ui.h;
    const b = h("button", { type: "button", class: "tube-mini", title: SAVE_TIP }, "+ Save Tube");
    b.addEventListener("click", () => {
      const raw = typeof o.value === "function" ? o.value() : o.value;
      const v = typeof raw === "number" ? raw : parseFloat(raw);
      if (!isFinite(v)) { if (XK.toast) XK.toast("There is no number to save yet"); return; }
      const res = add({ name: typeof o.name === "function" ? o.name() : o.name, value: fmtNum(v), unit: o.unit || "", toolId: o.toolId || "" });
      if (!res.ok) { if (XK.toast) XK.toast(res.error); return; }
      b.textContent = "Saved"; b.classList.add("ok");
      setTimeout(() => { b.textContent = "+ Save Tube"; b.classList.remove("ok"); }, 1600);
      if (root.document && typeof root.CustomEvent === "function") root.document.dispatchEvent(new root.CustomEvent("xk:tube-saved", { detail: res.tube }));
      // The shell listens for this event: it updates the dock badge, pulses the button and shows the toast.
    });
    return b;
  }

  // ---------- feedback cues shared by "+ Save Tube" and "+ Log" ----------
  const SAVE_TIP = "Save this recipe/solution to your top-right Tubes tray for downstream tools";
  const LOG_TIP = "Record this calculation in your top-right Bench Log";
  /** The toast line that says where the item went. kind: "tube" | "log"; n: the new count. */
  function cueText(kind, n) {
    return kind === "log" ? "Added to Bench Log (" + n + ") \u2014 Open Log \u2197" : "Saved to Tubes (" + n + ") \u2014 View \u2197";
  }
  const cueMemory = {};
  /** True exactly once per device and kind: the first save auto-opens its drawer, later saves stay quiet. */
  function firstCue(kind, store) {
    const key = "xk.cue.first." + kind;
    let st = store;
    if (!st) { try { st = root.localStorage; } catch (e) { st = null; } }
    try {
      if (st) { if (st.getItem(key)) return false; st.setItem(key, "1"); return true; }
    } catch (e) { /* storage blocked: fall back to this page load only */ }
    if (cueMemory[key]) return false;
    cueMemory[key] = true; return true;
  }

  XK.tubes = { MAX, all, count, add, setValue, rename, remove, clear, onChange,
    normUnit, unitKind, parseValue, autoName, fillable, matches, KIND_NAME, saveButton,
    SAVE_TIP, LOG_TIP, cueText, firstCue };
})(typeof globalThis !== "undefined" ? globalThis : this);
