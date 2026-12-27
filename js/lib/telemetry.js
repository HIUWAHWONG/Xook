/*
 * Xook - anonymous workflow counter (zero-PII).
 *
 * XK.trackMetric(eventName, toolSlug) adds one to an aggregate counter. The only things ever sent are
 * an allowlisted event name and an optional tool slug, as {"e": "...", "t": "..."}. There are no cookies,
 * no identifiers in storage, no input values, no sequences and no file contents. It is fire-and-forget:
 * if the endpoint is unset, offline or blocked, nothing happens and nothing is logged.
 *
 * The endpoint comes from XK.site.metricsEndpoint (js/lib/site-config.js). An empty value disables it.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const EVENTS = Object.freeze([
    "bom_exported", "fcs_parsed_local", "bench_card_printed", "eln_copied",
    "tube_handoff", "sync_key_created", "team_preset_shared", "embed_loaded",
  ]);
  const THROTTLE_MS = 5000;
  const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
  const recent = new Map();

  /** Build the payload, or null when the event is not allowlisted. A malformed slug is dropped, not sent. */
  function payload(eventName, toolSlug) {
    if (typeof eventName !== "string" || EVENTS.indexOf(eventName) < 0) return null;
    const out = { e: eventName };
    if (typeof toolSlug === "string" && SLUG.test(toolSlug)) out.t = toolSlug;
    return out;
  }

  function endpoint() {
    const s = XK.site && XK.site.metricsEndpoint;
    return typeof s === "string" ? s : "";
  }

  /** Count one workflow event. Returns true when a request was handed to the browser. Never throws. */
  function trackMetric(eventName, toolSlug, now) {
    try {
      const body = payload(eventName, toolSlug);
      if (!body) return false;
      const url = endpoint();
      if (!url) return false;
      const key = body.e + "|" + (body.t || "");
      const t = typeof now === "number" ? now : Date.now();
      const last = recent.get(key);
      if (last !== undefined && t - last < THROTTLE_MS) return false;
      recent.set(key, t);
      const json = JSON.stringify(body);
      const nav = root.navigator;
      if (nav && typeof nav.sendBeacon === "function") {
        const blob = typeof Blob === "function" ? new Blob([json], { type: "text/plain" }) : json;
        if (nav.sendBeacon(url, blob)) return true;
      }
      if (typeof root.fetch === "function") {
        root.fetch(url, { method: "POST", body: json, keepalive: true, credentials: "omit", headers: { "content-type": "text/plain" } })
          .catch(function () { /* offline or blocked: stay silent */ });
        return true;
      }
    } catch (e) { /* never affect the tool */ }
    return false;
  }

  XK.trackMetric = trackMetric;
  XK.telemetry = { EVENTS, payload, trackMetric, THROTTLE_MS, _reset: function () { recent.clear(); } };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.telemetry;
})(typeof window !== "undefined" ? window : globalThis);
