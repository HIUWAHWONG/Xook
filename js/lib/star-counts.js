/*
 * Xook - global star counts.
 *
 * A tiny Cloudflare Worker keeps one number per tool: how many visitors starred it.
 *   GET  <base>/counts                    -> { "<toolId>": <count>, ... }
 *   POST <base>/star?id=<toolId>&delta=1  -> { id, count }   (delta=-1 to unstar)
 *
 * Starring itself is always local (localStorage favourites). This module only shows the shared
 * number and reports changes; every network failure is swallowed so an offline visitor, a blocked
 * host or a Worker outage never changes what the page does. A report is sent only when the starred
 * state differs from the one this browser last reported, so a rapid on/off/on is not counted twice
 * and the existing favourites of a returning visitor are never back-filled.
 */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  const STAR_API_BASE = "https://" + "xook-stars." + "xhuang1207.workers.dev";
  const REPORTED_KEY = "xk.starReported";
  const TIMEOUT_MS = 6000;

  /** Keep only finite non-negative integer counts keyed by a string id. */
  function cleanCounts(raw) {
    const out = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    for (const k of Object.keys(raw)) {
      const n = Number(raw[k]);
      if (Number.isFinite(n) && n >= 0) out[k] = Math.floor(n);
    }
    return out;
  }

  /** Text for the small grey badge: empty while the count is zero or unknown. */
  const label = (n) => (n > 0 ? String(n) : "");

  /**
   * Build a client. `fetchFn` and `storage` are injected so the logic runs without a browser.
   * `onChange(id)` fires after a count changes (id is null when the whole table was replaced).
   */
  function create({ fetchFn, storage, base, onChange } = {}) {
    const api = (base || STAR_API_BASE).replace(/\/+$/, "");
    const doFetch = fetchFn || (typeof root.fetch === "function" ? root.fetch.bind(root) : null);
    const counts = {};
    let reported = {};
    try { reported = JSON.parse((storage && storage.getItem(REPORTED_KEY)) || "{}") || {}; } catch (e) { reported = {}; }
    const queues = {};   // per-tool promise chain, so reports for one tool go out in order
    const notify = (id) => { try { if (onChange) onChange(id); } catch (e) { /* a display hook must not break counting */ } };
    const persist = () => { try { storage.setItem(REPORTED_KEY, JSON.stringify(reported)); } catch (e) { /* private mode or full */ } };

    function request(url, method) {
      if (!doFetch) return Promise.reject(new Error("no fetch"));
      const ctl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
      return doFetch(url, { method, mode: "cors", credentials: "omit", cache: "no-store", signal: ctl ? ctl.signal : undefined })
        .then((r) => { if (!r || !r.ok) throw new Error("bad status"); return r.json(); })
        .finally(() => { if (timer) clearTimeout(timer); });
    }

    /** Fetch the whole table once. Resolves (never rejects) with the cached counts. */
    function load() {
      let p;
      try { p = request(api + "/counts", "GET"); } catch (e) { return Promise.resolve(counts); }
      return p.then((raw) => {
        const clean = cleanCounts(raw);
        for (const k of Object.keys(counts)) delete counts[k];
        Object.assign(counts, clean);
        notify(null);
        return counts;
      }).catch(() => counts);
    }

    /**
     * Tell the Worker that this browser now has `id` starred (on) or not (off).
     * Resolves with true when a request went out and was accepted, false otherwise.
     */
    function report(id, on) {
      const want = !!on;
      const run = () => {
        if (!!reported[id] === want) return Promise.resolve(false);   // the Worker already knows
        const delta = want ? 1 : -1;
        let p;
        try { p = request(api + "/star?id=" + encodeURIComponent(id) + "&delta=" + delta, "POST"); } catch (e) { return Promise.resolve(false); }
        return p.then((res) => {
          if (want) reported[id] = 1; else delete reported[id];
          persist();
          const n = res && Number(res.count);
          if (Number.isFinite(n) && n >= 0) counts[id] = Math.floor(n);
          else counts[id] = Math.max(0, (counts[id] || 0) + delta);
          notify(id);
          return true;
        }).catch(() => false);
      };
      queues[id] = (queues[id] || Promise.resolve()).then(run, run);
      return queues[id];
    }

    return { load, report, count: (id) => counts[id] || 0, counts, reported: () => Object.assign({}, reported) };
  }

  XK.starCounts = { STAR_API_BASE, REPORTED_KEY, cleanCounts, label, create };
})(typeof globalThis !== "undefined" ? globalThis : this);
