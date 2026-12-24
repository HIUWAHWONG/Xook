/*
 * Xook - session drafts: what a refresh or an accidental close must not lose.
 *
 * Remembered inputs (app.js) already bring back the plain form fields when a tool is opened again.
 * What they miss is the data tables (XK.grid / XK.dataTable text) and anything pasted into a field the
 * share link leaves out for size. A draft keeps the same packed state a Share link uses, per tool, in
 * localStorage, and the shell offers it back through a "Restore Previous Session" bar when it differs
 * from what the page opened with.
 *
 * The leave-page warning is deliberately narrow so it never cries wolf: it fires only when something
 * was edited since the last export and could not be recovered, that is when a data file was loaded
 * (a file cannot be written back into a page) or when the draft could not be stored (too large, or
 * storage blocked). Typed values that are in the draft are not a reason to stop a person leaving.
 *
 * The pure functions here have no DOM; app.js does the wiring.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const PREFIX = "xk.draft.";
  const MAX_CHARS = 400000;                 // one draft; a larger one is not stored and the guard says so
  const MAX_AGE = 14 * 24 * 3600 * 1000;    // an older draft is dropped rather than offered

  const store = () => { try { return root.localStorage || null; } catch (e) { return null; } };

  /** The draft of a state: field values by label, grid texts, and when it was taken. */
  function snapshot(fields, grids, now) {
    return { v: 1, t: now == null ? Date.now() : now, f: Object.assign({}, fields), g: (grids || []).map((x) => String(x == null ? "" : x)) };
  }

  /** True when the draft holds something worth offering back (any table text or any non-empty field). */
  function meaningful(d) {
    if (!d || typeof d !== "object") return false;
    if (Array.isArray(d.g) && d.g.some((x) => String(x).trim())) return true;
    return !!d.f && Object.keys(d.f).some((k) => String(d.f[k]).trim() !== "" && d.f[k] !== "0");
  }

  /** True when applying the draft would change the page: a table or a field differs from what is on screen. */
  function differs(d, cur) {
    if (!meaningful(d)) return false;
    const dg = d.g || [], cg = (cur && cur.g) || [];
    if (dg.some((x, i) => String(x) !== String(cg[i] == null ? "" : cg[i]))) return true;
    const cf = (cur && cur.f) || {};
    return Object.keys(d.f || {}).some((k) => k in cf && String(d.f[k]) !== String(cf[k]));
  }

  /** Store a draft. Returns true when it is safely on disk; false when too large or storage refuses. */
  function save(id, d) {
    const st = store();
    if (!st) return false;
    let json;
    try { json = JSON.stringify(d); } catch (e) { return false; }
    if (json.length > MAX_CHARS) { try { st.removeItem(PREFIX + id); } catch (e) { /* ignore */ } return false; }
    try { st.setItem(PREFIX + id, json); return true; } catch (e) { return false; }
  }
  function load(id, now) {
    const st = store();
    if (!st) return null;
    try {
      const d = JSON.parse(st.getItem(PREFIX + id));
      if (!d || d.v !== 1 || typeof d.f !== "object") return null;
      if ((now == null ? Date.now() : now) - (+d.t || 0) > MAX_AGE) { st.removeItem(PREFIX + id); return null; }
      return d;
    } catch (e) { return null; }
  }
  function clear(id) { const st = store(); if (st) { try { st.removeItem(PREFIX + id); } catch (e) { /* ignore */ } } }

  /**
   * The leave-page decision. state: {dirty, hasFile, saved}. dirty is "edited by the person since the last
   * export"; saved is false when the last draft write failed. See the file header for the reasoning.
   */
  function shouldWarn(state) {
    if (!state || !state.dirty) return false;
    return !!state.hasFile || state.saved === false;
  }

  /** A button whose text says the work just left the page (download, copy, log...): the page is clean again. */
  const EXPORT_WORDS = /\b(download|export|svg|png|pdf|csv|copy|save|share|log|send|print)\b/i;
  const isExportLabel = (text) => EXPORT_WORDS.test(String(text || ""));

  XK.sessionDraft = { PREFIX, MAX_CHARS, MAX_AGE, snapshot, meaningful, differs, save, load, clear, shouldWarn, isExportLabel };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.sessionDraft;
})(typeof globalThis !== "undefined" ? globalThis : this);
