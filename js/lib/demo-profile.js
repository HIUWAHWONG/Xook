/*
 * Xook - Demo Lab Profile: a throwaway profile a first-time visitor can load to see the product the way a
 * configured lab sees it, and remove again in one click.
 *
 * What it adds (all of it local to this browser, nothing is sent anywhere):
 *   - two lab defaults (plate format, PCR volume),
 *   - three favorites,
 *   - two saved presets,
 *   - a local demo figure standard (Arial, Okabe-Ito palette, 300 dpi). It is NOT a Lab Pass: nothing is signed,
 *     no key of any kind is involved, and it exists only as a flag in this browser's storage.
 * reset() takes away exactly what load() added and puts back the previous lab defaults; anything the person
 * saved before or after is left alone.
 *
 * Dependencies are passed in so the logic is testable without a browser: create(labMemory, storage).
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const KEY = "xk.demoProfile";
  const DEMO = {
    prefs: { plateFormat: "96-well", pcrVolumeUl: 25 },
    favorites: ["pcr-mix", "qpcr", "fcs-viewer"],
    presets: [
      { slug: "pcr-mix", name: "Demo: 8 reactions, N + 1", inputs: { reactions: "8", extra: "12.5", "reaction-volume": "25", "template-per-reaction": "2" } },
      { slug: "dilution", name: "Demo: 10 mg/mL to 5 ug/mL", inputs: { c1: "10", "c1-u": "mg/mL", c2: "5", "c2-u": "\u00b5g/mL", v2: "50", "v2-u": "\u00b5L" } },
    ],
  };

  function create(LM, storage) {
    const read = () => { try { const v = JSON.parse(storage.getItem(KEY) || "null"); return v && v.on ? v : null; } catch (e) { return null; } };
    const write = (v) => { try { if (v) storage.setItem(KEY, JSON.stringify(v)); else storage.removeItem(KEY); return true; } catch (e) { return false; } };
    const isOn = () => !!read();

    /** Add the demo profile. Returns {ok, error?}. Loading twice is harmless. */
    function load() {
      if (isOn()) return { ok: true, already: true };
      const prevPrefs = LM.getPrefs(), undo = { on: true, prefs: {}, favorites: [], presets: [] };
      for (const k of Object.keys(DEMO.prefs)) {
        undo.prefs[k] = prevPrefs[k] === undefined ? null : prevPrefs[k];
        const r = LM.setPref(k, DEMO.prefs[k]);
        if (!r.ok) return r;
      }
      const have = LM.getFavorites();
      undo.favorites = DEMO.favorites.filter((f) => !have.includes(f));
      const m = LM.merge({ app: "xook", v: 1, favorites: DEMO.favorites });
      if (!m.ok) return m;
      for (const p of DEMO.presets) {
        const existed = LM.getPresets(p.slug).some((x) => x.name === p.name);
        const r = LM.savePreset(p.slug, p.name, p.inputs);
        if (!r.ok) return r;
        if (!existed) undo.presets.push([p.slug, p.name]);
      }
      return write(undo) ? { ok: true } : { ok: false, error: "Browser storage is blocked, so the demo could not be remembered." };
    }

    /** Remove what load() added. */
    function reset() {
      const u = read();
      if (!u) return { ok: true, already: true };
      for (const k of Object.keys(u.prefs || {})) LM.setPref(k, u.prefs[k] === null ? "" : u.prefs[k]);
      if (u.favorites && u.favorites.length) LM.removeFavorites(u.favorites);
      for (const [slug, name] of u.presets || []) LM.deletePreset(slug, name);
      write(null);
      return { ok: true };
    }
    return { load, reset, isOn };
  }

  /** Whether the demo figure standard is on (read directly so the figure code needs no instance). */
  function standardOn(storage) {
    try { const v = JSON.parse((storage || root.localStorage).getItem(KEY) || "null"); return !!(v && v.on); } catch (e) { return false; }
  }

  XK.demoProfile = { KEY, DEMO, create, standardOn };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.demoProfile;
})(typeof globalThis !== "undefined" ? globalThis : this);
