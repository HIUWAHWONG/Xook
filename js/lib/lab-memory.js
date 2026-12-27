/*
 * Xook - Lab Memory: a small, account-free profile that follows the person between sessions and devices.
 *
 * Everything lives in one localStorage record ("xook_memory_v1") and is never sent anywhere:
 *   stickyPrefs   lab defaults (rotor radius, plate format, PCR volume, units, theme, backup e-mail)
 *   recentTools   the last 4 tools visited, with timestamps
 *   calcHistory   the last 20 settled calculations, each with the inputs needed to restore it
 *   savedPresets  named parameter sets per tool
 * Favorites keep living in the "xk.favorites" preference the sidebar already uses; they are only read
 * and merged here so a Sync Key can carry them.
 *
 * A Sync Key is "XOOK-" + a flag + Base64url of the profile JSON (without calcHistory, to stay short).
 * Flag "z." means raw-deflate compressed (CompressionStream), "p." means plain UTF-8. A Magic Link is the
 * page address plus "#key=<key>"; opening it merges the profile into this browser.
 *
 * Safeguards: every storage call is wrapped (private mode, quota), a record over 64 KB is refused, and
 * raw instrument files or large blobs are dropped from inputs before they could reach storage.
 * No DOM access, so the page builder and the unit tests can load it in a bare sandbox.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const KEY = "xook_memory_v1";
  const FAV_KEY = "xk.favorites";
  const MAX_BYTES = 65536;          // the whole stored record
  const MAX_HISTORY = 20;
  const MAX_RECENT = 4;
  const MAX_PRESETS_PER_TOOL = 12;
  const MAX_VALUE_CHARS = 2000;     // one stored input; pasted matrices and file contents stay out
  const MAX_IMPORT_BYTES = 262144;  // a .json backup larger than this is refused unread
  const PREFIX = "XOOK-";
  const PLATES = ["6-well", "12-well", "24-well", "48-well", "96-well", "384-well"];

  // ---------- storage (falls back to memory when localStorage is blocked) ----------
  let memory = null;
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  const byteLength = (s) => { try { return new TextEncoder().encode(s).length; } catch (e) { return String(s).length; } };

  const blank = () => ({ app: "xook", v: 1, stickyPrefs: {}, recentTools: [], calcHistory: [], savedPresets: {} });

  /** Coerce anything into a valid record: wrong types vanish, lists are capped, unknown keys are dropped. */
  function normalise(raw) {
    const out = blank();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    out.stickyPrefs = cleanPrefs(raw.stickyPrefs);
    out.recentTools = (Array.isArray(raw.recentTools) ? raw.recentTools : [])
      .filter((r) => r && typeof r.slug === "string" && r.slug.length < 80)
      .map((r) => ({ slug: r.slug, at: Number(r.at) || 0 })).slice(0, MAX_RECENT);
    out.calcHistory = (Array.isArray(raw.calcHistory) ? raw.calcHistory : []).map(cleanEntry).filter(Boolean).slice(0, MAX_HISTORY);
    out.savedPresets = cleanPresets(raw.savedPresets);
    return out;
  }
  const str = (v, n) => String(v == null ? "" : v).slice(0, n);

  /** Only known preference keys with sensible types survive. */
  function cleanPrefs(p) {
    const out = {};
    if (!p || typeof p !== "object") return out;
    const num = (v, lo, hi) => { const n = Number(v); return isFinite(n) && n >= lo && n <= hi ? n : null; };
    let n;
    if ((n = num(p.rotorRadiusMm, 1, 1000)) !== null) out.rotorRadiusMm = n;
    if (PLATES.includes(p.plateFormat)) out.plateFormat = p.plateFormat;
    if ((n = num(p.pcrVolumeUl, 1, 1000)) !== null) out.pcrVolumeUl = n;
    if (typeof p.concUnit === "string" && p.concUnit.length <= 12) out.concUnit = p.concUnit;
    if (typeof p.volUnit === "string" && p.volUnit.length <= 12) out.volUnit = p.volUnit;
    if (p.theme === "light" || p.theme === "dark" || p.theme === "auto") out.theme = p.theme;
    if (typeof p.backupEmail === "string" && isEmail(p.backupEmail)) out.backupEmail = p.backupEmail.trim();
    return out;
  }
  const isEmail = (s) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(String(s).trim()) && String(s).length <= 254;

  /**
   * Inputs are flat {label: string}. A value that is long, or that looks like a raw instrument file
   * (an FCS header), is dropped, so a dataset can never be pushed into localStorage by accident.
   */
  function cleanInputs(inputs) {
    const out = {};
    if (!inputs || typeof inputs !== "object" || Array.isArray(inputs)) return out;
    Object.keys(inputs).slice(0, 60).forEach((k) => {
      const v = inputs[k];
      if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") return;
      const s = String(v);
      if (s.length > MAX_VALUE_CHARS || /^FCS\d\.\d/.test(s) || k.length > 80) return;
      out[k] = s;
    });
    return out;
  }
  function cleanEntry(e) {
    if (!e || typeof e !== "object" || typeof e.slug !== "string" || !e.slug) return null;
    return { slug: str(e.slug, 80), title: str(e.title, 120), timestamp: Number(e.timestamp) || 0,
      inputs: cleanInputs(e.inputs), summary: str(e.summary, 240) };
  }
  function cleanPresets(p) {
    const out = {};
    if (!p || typeof p !== "object" || Array.isArray(p)) return out;
    Object.keys(p).slice(0, 120).forEach((slug) => {
      if (!Array.isArray(p[slug])) return;
      const list = p[slug].filter((x) => x && typeof x.name === "string" && x.name.trim())
        .map((x) => ({ name: str(x.name.trim(), 60), inputs: cleanInputs(x.inputs), at: Number(x.at) || 0 })).slice(0, MAX_PRESETS_PER_TOOL);
      if (list.length) out[str(slug, 80)] = list;
    });
    return out;
  }

  function read() {
    if (memory) return memory;
    const ls = store();
    if (ls) {
      try { const raw = ls.getItem(KEY); return normalise(raw ? JSON.parse(raw) : null); } catch (e) { /* corrupt or blocked */ }
    }
    memory = blank();
    return memory;
  }
  /** Persist a record. Returns {ok, error?}; a record over 64 KB is refused and nothing is written. */
  function write(rec) {
    // History is the expendable part: drop its oldest entries before refusing the whole record.
    let text = JSON.stringify(rec);
    while (byteLength(text) > MAX_BYTES && rec.calcHistory.length) { rec.calcHistory.pop(); text = JSON.stringify(rec); }
    if (byteLength(text) > MAX_BYTES) return { ok: false, error: "Profile is larger than 64 KB and was not saved." };
    const ls = store();
    if (ls) {
      try { ls.setItem(KEY, text); memory = null; notify(); return { ok: true }; }
      catch (e) { memory = rec; notify(); return { ok: false, error: "Browser storage is full or blocked; the profile is kept for this tab only." }; }
    }
    memory = rec; notify();
    return { ok: true };
  }
  const listeners = [];
  function notify() { listeners.slice().forEach((f) => { try { f(); } catch (e) { /* a bad listener never breaks storage */ } }); }
  const onChange = (f) => { if (typeof f === "function") listeners.push(f); };

  // ---------- favorites (owned by the sidebar; read and merged here) ----------
  function getFavorites() {
    const ls = store();
    try { const v = JSON.parse((ls && ls.getItem(FAV_KEY)) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 200) : []; } catch (e) { return []; }
  }
  /** Take the given tool ids out of the favorites (used to undo the demo profile). */
  function removeFavorites(ids) { const drop = new Set(ids); return setFavorites(getFavorites().filter((f) => !drop.has(f))); }
  function setFavorites(list) {
    const ls = store();
    try { if (ls) ls.setItem(FAV_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
  }

  // ---------- the four stores ----------
  function getPrefs() { return Object.assign({}, read().stickyPrefs); }
  function setPref(key, value) {
    const rec = read();
    const next = cleanPrefs(Object.assign({}, rec.stickyPrefs, { [key]: value }));
    if (value === "" || value == null) delete next[key];
    else if (next[key] === undefined) return { ok: false, error: "Value not accepted for " + key + "." };
    rec.stickyPrefs = next;
    return write(rec);
  }

  function recordVisit(slug, now) {
    if (!slug || typeof slug !== "string") return;
    const rec = read();
    rec.recentTools = [{ slug, at: now || Date.now() }].concat(rec.recentTools.filter((r) => r.slug !== slug)).slice(0, MAX_RECENT);
    write(rec);
  }
  const getRecent = () => read().recentTools.slice();

  const sameCalc = (a, b) => a.slug === b.slug && a.summary === b.summary && JSON.stringify(a.inputs) === JSON.stringify(b.inputs);
  /** Newest first. A calculation identical to the latest entry only refreshes its time; the oldest beyond 20 is evicted. */
  function recordCalc(entry, now) {
    const e = cleanEntry(Object.assign({}, entry, { timestamp: now || Date.now() }));
    if (!e || !Object.keys(e.inputs).length) return false;
    const rec = read();
    if (rec.calcHistory[0] && sameCalc(rec.calcHistory[0], e)) { rec.calcHistory[0].timestamp = e.timestamp; return write(rec).ok; }
    rec.calcHistory = [e].concat(rec.calcHistory).slice(0, MAX_HISTORY);
    return write(rec).ok;
  }
  const getHistory = () => read().calcHistory.slice();
  function clearHistory() { const rec = read(); rec.calcHistory = []; return write(rec); }

  function savePreset(slug, name, inputs, now) {
    name = str(name, 60).trim();
    if (!slug || !name) return { ok: false, error: "Give the preset a name." };
    const clean = cleanInputs(inputs);
    if (!Object.keys(clean).length) return { ok: false, error: "There are no inputs to save." };
    const rec = read();
    const list = (rec.savedPresets[slug] || []).filter((p) => p.name !== name);
    if (list.length >= MAX_PRESETS_PER_TOOL) return { ok: false, error: "At most " + MAX_PRESETS_PER_TOOL + " presets per tool." };
    rec.savedPresets[slug] = [{ name, inputs: clean, at: now || Date.now() }].concat(list);
    return write(rec);
  }
  function deletePreset(slug, name) {
    const rec = read();
    rec.savedPresets[slug] = (rec.savedPresets[slug] || []).filter((p) => p.name !== name);
    if (!rec.savedPresets[slug].length) delete rec.savedPresets[slug];
    return write(rec);
  }
  const getPresets = (slug) => (read().savedPresets[slug] || []).slice();
  const presetCount = () => Object.keys(read().savedPresets).reduce((n, k) => n + read().savedPresets[k].length, 0);

  // ---------- profile (what a key or a .json file carries) ----------
  /** keyOnly leaves calcHistory out so the Sync Key stays compact. */
  function profile(opts) {
    const rec = read();
    const p = { app: "xook", v: 1, stickyPrefs: rec.stickyPrefs, favorites: getFavorites(), savedPresets: rec.savedPresets };
    if (!(opts && opts.keyOnly)) { p.calcHistory = rec.calcHistory; p.recentTools = rec.recentTools; p.exportedAt = new Date().toISOString(); }
    return p;
  }
  /** Merge an incoming profile into this browser. Returns {ok, error?, counts}. Existing values lose to nothing: presets merge by name. */
  function merge(incoming) {
    if (!incoming || typeof incoming !== "object" || incoming.app !== "xook" || incoming.v !== 1) {
      return { ok: false, error: "Not a Xook profile (expected app \"xook\", version 1)." };
    }
    const rec = read();
    rec.stickyPrefs = Object.assign({}, rec.stickyPrefs, cleanPrefs(incoming.stickyPrefs));
    const inc = cleanPresets(incoming.savedPresets);
    Object.keys(inc).forEach((slug) => {
      const names = new Set(inc[slug].map((p) => p.name));
      rec.savedPresets[slug] = inc[slug].concat((rec.savedPresets[slug] || []).filter((p) => !names.has(p.name))).slice(0, MAX_PRESETS_PER_TOOL);
    });
    if (Array.isArray(incoming.calcHistory)) {
      const seen = new Set(rec.calcHistory.map((e) => e.slug + "|" + e.timestamp));
      const extra = incoming.calcHistory.map(cleanEntry).filter((e) => e && !seen.has(e.slug + "|" + e.timestamp));
      rec.calcHistory = rec.calcHistory.concat(extra).sort((a, b) => b.timestamp - a.timestamp).slice(0, MAX_HISTORY);
    }
    const res = write(rec);
    if (!res.ok) return res;
    let favAdded = 0;
    if (Array.isArray(incoming.favorites)) {
      const have = getFavorites();
      const add = incoming.favorites.filter((f) => typeof f === "string" && f.length < 80 && !have.includes(f));
      favAdded = add.length;
      if (add.length) setFavorites(have.concat(add).slice(0, 200));
    }
    return { ok: true, favoritesAdded: favAdded, presets: presetCount() };
  }

  // ---------- Sync Key codec ----------
  function b64uEncode(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64uDecode(s) {
    const b64 = String(s).replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function pipeThrough(bytes, stream) {
    const buf = await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();
    return new Uint8Array(buf);
  }
  /** "XOOK-z.<deflate-raw>" when compression is available, else "XOOK-p.<plain>". */
  async function encodeLabKey(prof) {
    const p = prof || profile({ keyOnly: true });
    const bytes = new TextEncoder().encode(JSON.stringify({ app: "xook", v: 1, stickyPrefs: p.stickyPrefs || {}, favorites: p.favorites || [], savedPresets: p.savedPresets || {} }));
    if (typeof root.CompressionStream === "function") {
      try { return PREFIX + "z." + b64uEncode(await pipeThrough(bytes, new root.CompressionStream("deflate-raw"))); } catch (e) { /* use plain */ }
    }
    return PREFIX + "p." + b64uEncode(bytes);
  }
  /** Accepts a bare key, a Magic Link, or text around either. Rejects with an Error whose message is shown to the person. */
  async function decodeLabKey(text) {
    const m = String(text || "").match(/XOOK-[zp]\.[A-Za-z0-9_-]+/);
    if (!m) throw new Error("This does not look like a Xook Sync Key (it should start with XOOK-).");
    const flag = m[0].charAt(5), body = m[0].slice(7);
    let json;
    try {
      let bytes = b64uDecode(body);
      if (flag === "z") {
        if (typeof root.DecompressionStream !== "function") throw new Error("nodecomp");
        bytes = await pipeThrough(bytes, new root.DecompressionStream("deflate-raw"));
      }
      if (bytes.length > MAX_BYTES * 8) throw new Error("big");
      json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch (e) {
      throw new Error(e && e.message === "nodecomp" ? "This browser cannot open a compressed key. Use the .json backup instead." : "The Sync Key is damaged or incomplete. Copy it again in full.");
    }
    if (!json || json.app !== "xook" || json.v !== 1) throw new Error("The key is not a Xook profile (version 1).");
    return json;
  }
  /** Decode a key and merge it. Resolves {ok, error?}. */
  async function applyKey(text) {
    try { return merge(await decodeLabKey(text)); } catch (e) { return { ok: false, error: e.message }; }
  }

  /** Import the text of a .json backup (size and shape checked before anything is stored). */
  function importJsonText(text) {
    if (byteLength(text) > MAX_IMPORT_BYTES) return { ok: false, error: "That file is too large to be a Xook profile." };
    let o;
    try { o = JSON.parse(text); } catch (e) { return { ok: false, error: "That file is not valid JSON." }; }
    return merge(o);
  }
  const backupName = (d) => { d = d || new Date(); const p = (n) => (n < 10 ? "0" : "") + n; return "xook-lab-profile-" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + ".json"; };
  const backupText = () => JSON.stringify(profile(), null, 2);

  /** Magic Link for a key at the given page address (query and hash removed). */
  function magicLink(key, href) {
    const base = String(href || (root.location && root.location.href) || "https://xook.uk/").split("#")[0].split("?")[0];
    return base + "#key=" + key;
  }
  /** The key in a "#key=XOOK-..." hash, or "". */
  function keyFromHash(hash) {
    const m = /^#key=(XOOK-[zp]\.[A-Za-z0-9_-]+)$/.exec(String(hash || ""));
    return m ? m[1] : "";
  }
  /** A URL-encoded mailto: draft carrying the time, counts, the Magic Link and the raw key. */
  function mailtoDraft(email, key, link, now) {
    const rec = read();
    const stamp = (now ? new Date(now) : new Date()).toISOString().replace("T", " ").slice(0, 16) + " UTC";
    const body = ["Xook lab profile backup", "Created: " + stamp,
      "Saved presets: " + presetCount() + " | Favorites: " + getFavorites().length, "",
      "Restore with one click (opens Xook and merges the profile):", link, "",
      "Or paste this Sync Key into Lab Key > Restore & Import:", key, "",
      "The key is a plain encoding of your settings, not encrypted. Keep this message private."].join("\r\n");
    return "mailto:" + encodeURIComponent(String(email || "").trim()).replace(/%40/g, "@") + "?subject=" + encodeURIComponent("Xook lab profile backup") + "&body=" + encodeURIComponent(body);
  }

  XK.labMemory = { KEY, MAX_BYTES, MAX_HISTORY, MAX_RECENT, PREFIX, isEmail, getPrefs, setPref, recordVisit, getRecent,
    recordCalc, getHistory, clearHistory, savePreset, deletePreset, getPresets, presetCount, getFavorites, removeFavorites, profile, merge,
    encodeLabKey, decodeLabKey, applyKey, importJsonText, backupName, backupText, magicLink, keyFromHash, mailtoDraft,
    onChange, cleanInputs, normalise };
})(typeof globalThis !== "undefined" ? globalThis : this);
