/* One-time copy of the browser storage keys written under the old LabKeeper prefix ("lk." and "lk-")
 * to the Xook prefix ("xk." and "xk-"), so that a returning visitor keeps favourites, the bench log,
 * tubes, badges and the visit count after the namespace rename. The old keys are left in place and
 * an existing new key always wins, so running this on every page load is harmless.
 * It has to load before any library that reads its key when it loads, which is why the build lists
 * it right after units.js. */
(function (root) {
  "use strict";
  function migrate(storage) {
    let moved = 0;
    if (!storage) return moved;
    try {
      const old = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && /^lk[.-]/.test(k)) old.push(k);
      }
      for (const k of old) {
        const next = "xk" + k.slice(2);
        if (storage.getItem(next) === null) { storage.setItem(next, storage.getItem(k)); moved++; }
      }
    } catch (e) { /* storage is blocked or full: the app starts with empty preferences */ }
    return moved;
  }
  let store = null;
  try { store = typeof localStorage !== "undefined" ? localStorage : null; } catch (e) { /* blocked */ }
  migrate(store);
  root.XK = root.XK || {};
  root.XK.legacyKeys = { migrate };
})(typeof globalThis !== "undefined" ? globalThis : this);
