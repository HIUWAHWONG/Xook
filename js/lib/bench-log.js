/*
 * Xook - Today's Bench Log: a local, dated list of the calculations you actually used.
 *
 * At the end of the day the question is "what did I make up, and how?" - the dilution, the master
 * mix, the spin. A log entry keeps the tool, the inputs with their units, the formula and result,
 * and any bench warning that was showing, so the whole day can be pasted into an electronic
 * lab notebook (Benchling, Notion, a paper-style ELN) as one block of Markdown.
 *
 * Everything stays in this browser: entries are grouped by local calendar date, the last seven
 * days are kept and a day holds at most fifty entries. A day that is full refuses the next entry
 * instead of silently dropping an older one, the same rule the tube rack follows.
 *
 * No load-time dependencies and no DOM access, so the page builder can load it in a bare sandbox.
 * Storage falls back to memory when localStorage is unavailable (private mode, a test harness).
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const KEY = "xk.benchlog";
  const MAX_DAYS = 7;
  const MAX_PER_DAY = 50;

  // ---------- dates ----------
  const pad = (n) => (n < 10 ? "0" : "") + n;
  /** Local calendar date as YYYY-MM-DD (not UTC: a late-evening entry belongs to the lab day it was made on). */
  function dateKey(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function timeKey(d) {
    d = d || new Date();
    return pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  // ---------- storage ----------
  let memory = null;
  function hasLocal() {
    try { return typeof localStorage !== "undefined" && localStorage !== null; } catch (e) { return false; }
  }
  /** Keep only the newest MAX_DAYS dates, each capped at MAX_PER_DAY entries. Drops malformed days. */
  function normalise(data) {
    const out = {};
    if (!data || typeof data !== "object" || Array.isArray(data)) return out;
    Object.keys(data).filter((k) => DATE_RE.test(k) && Array.isArray(data[k]) && data[k].length)
      .sort().slice(-MAX_DAYS)
      .forEach((k) => { out[k] = data[k].filter((e) => e && typeof e === "object").slice(0, MAX_PER_DAY); });
    return out;
  }
  function readAll() {
    if (memory) return memory;
    if (hasLocal()) {
      try {
        const raw = localStorage.getItem(KEY);
        return normalise(raw ? JSON.parse(raw) : {});
      } catch (e) { /* corrupt or blocked: fall through to memory */ }
    }
    memory = {};
    return memory;
  }
  const listeners = [];
  function onChange(fn) { listeners.push(fn); return () => listeners.splice(listeners.indexOf(fn), 1); }
  function writeAll(data) {
    const kept = normalise(data);
    if (memory) memory = kept;
    if (hasLocal()) {
      try { localStorage.setItem(KEY, JSON.stringify(kept)); }
      catch (e) { memory = kept; }
    } else {
      memory = kept;
    }
    listeners.forEach((fn) => { try { fn(kept); } catch (e) { /* a listener must not break a save */ } });
    return kept;
  }

  // ---------- entries ----------
  let seq = 0;
  const str = (v) => (v === undefined || v === null ? "" : String(v).replace(/\s+/g, " ").trim());

  /**
   * Shape a captured calculation into a stored entry. Anything missing is left empty; an entry with
   * no tool name and nothing else is not an entry.
   * input: {tool, toolId, inputs:[{label, value, unit}], result:{label, value}, rows:[[k, v]], formula, warnings:[]}
   */
  function makeEntry(input, now) {
    input = input || {};
    now = now || new Date();
    const inputs = (input.inputs || []).map((i) => ({ label: str(i.label), value: str(i.value), unit: str(i.unit) }))
      .filter((i) => i.label && i.value);
    const rows = (input.rows || []).map((r) => [str(r[0]), str(r[1])]).filter((r) => r[0] || r[1]);
    const primary = input.result && (str(input.result.label) || str(input.result.value))
      ? { label: str(input.result.label), value: str(input.result.value) } : null;
    return {
      id: now.getTime().toString(36) + "-" + (++seq).toString(36),
      time: timeKey(now),
      tool: str(input.tool) || "Calculation",
      toolId: str(input.toolId),
      inputs, result: primary, rows,
      formula: str(input.formula),
      warnings: (input.warnings || []).map(str).filter(Boolean),
    };
  }

  /** Add an entry to the day of `now`. Returns {ok, entry, date} or {ok:false, error}. */
  function add(input, now) {
    now = now || new Date();
    const entry = makeEntry(input, now);
    if (!entry.inputs.length && !entry.result && !entry.formula && !entry.rows.length) {
      return { ok: false, error: "Nothing to log yet - fill in the inputs first." };
    }
    const date = dateKey(now);
    const data = Object.assign({}, readAll());
    const day = (data[date] || []).slice();
    if (day.length >= MAX_PER_DAY) {
      return { ok: false, error: "Today's log is full (" + MAX_PER_DAY + " entries). Copy it for your notebook, then clear it." };
    }
    day.push(entry);
    data[date] = day;
    writeAll(data);
    return { ok: true, entry, date };
  }

  /** Dates that have entries, newest first (at most seven). */
  function dates() { return Object.keys(readAll()).sort().reverse(); }
  /** Entries of one day, oldest first. */
  function get(date) { return (readAll()[date || dateKey()] || []).slice(); }
  function count(date) { return get(date).length; }

  function remove(date, id) {
    const data = Object.assign({}, readAll());
    const day = (data[date] || []).filter((e) => e.id !== id);
    if (day.length === (data[date] || []).length) return false;
    if (day.length) data[date] = day; else delete data[date];
    writeAll(data);
    return true;
  }
  function clearDay(date) {
    const data = Object.assign({}, readAll());
    if (!data[date]) return false;
    delete data[date];
    writeAll(data);
    return true;
  }
  function clearAll() { writeAll({}); }

  // ---------- Markdown for an electronic lab notebook ----------
  const esc = (s) => String(s).replace(/([\\`*_{}\[\]<>|])/g, "\\$1");
  const withUnit = (i) => i.value + (i.unit ? " " + i.unit : "");

  /** One entry as a Markdown block: time and tool as a heading, then inputs, result, formula, warnings. */
  function entryMarkdown(e) {
    const out = ["### " + e.time + " - " + esc(e.tool), ""];
    if (e.inputs && e.inputs.length) {
      out.push("**Inputs**", "");
      e.inputs.forEach((i) => out.push("- " + esc(i.label) + ": " + esc(withUnit(i))));
      out.push("");
    }
    if (e.result || (e.rows && e.rows.length)) {
      out.push("**Result**", "");
      if (e.result) out.push("- " + (e.result.label ? esc(e.result.label) + ": " : "") + "**" + esc(e.result.value) + "**");
      (e.rows || []).forEach((r) => out.push("- " + esc(r[0]) + (r[0] && r[1] ? ": " : "") + esc(r[1])));
      out.push("");
    }
    if (e.formula) out.push("**Formula**", "", "`" + e.formula.replace(/`/g, "'") + "`", "");
    if (e.warnings && e.warnings.length) {
      out.push("**Bench warnings**", "");
      e.warnings.forEach((w) => out.push("> " + esc(w)));
      out.push("");
    }
    return out.join("\n");
  }

  /** A whole day (or the given entries) as one Markdown document, ready to paste into an ELN. */
  function toMarkdown(date, entries) {
    date = date || dateKey();
    const list = entries || get(date);
    const head = ["# Bench log - " + date, "", list.length + (list.length === 1 ? " entry" : " entries")
      + ", exported from Xook (calculated locally in the browser).", ""];
    if (!list.length) return head.concat(["_No entries._", ""]).join("\n");
    return head.concat(list.map(entryMarkdown)).join("\n").replace(/\n{3,}/g, "\n\n").replace(/\n*$/, "\n");
  }

  XK.benchLog = {
    KEY, MAX_DAYS, MAX_PER_DAY,
    dateKey, makeEntry, add, dates, get, count, remove, clearDay, clearAll, onChange,
    entryMarkdown, toMarkdown,
    /** For tests: forget the in-memory fallback. */
    _reset() { memory = null; },
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
