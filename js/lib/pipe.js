/*
 * Xook - cross-tool data pipe: hand a result from one tool to another.
 *
 * XK.sendTo(targetToolId, payload) parks one packet in sessionStorage and moves to #/<targetToolId>.
 * XK.consumePipe(targetToolId, container) is called by the receiving tool while it renders: it takes
 * the packet that is addressed to it, destroys it at once (single use), and shows a small closable
 * status bar "Loaded data from <source>" at the top of the container when one is given.
 *
 * A packet carries {target, sourceId, sourceTitle, payload, ts}. It expires after ten minutes, a tool
 * never sees a packet addressed to another tool (that packet stays put), and a new send replaces the
 * old one. Nothing is kept beyond the browser tab. No load-time dependencies: XK.ui is only reached
 * when the status bar is built, and storage falls back to memory when sessionStorage is unavailable.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const KEY = "xk.pipe";
  const TTL_MS = 10 * 60 * 1000;
  let memory = null;   // used when sessionStorage throws or is absent

  function store() {
    try { return root.sessionStorage || null; } catch (e) { return null; }
  }
  function read() {
    const s = store();
    let raw = memory;
    if (s) { try { raw = s.getItem(KEY); } catch (e) { raw = memory; } }
    if (!raw) return null;
    try { const p = JSON.parse(raw); return p && typeof p === "object" ? p : null; } catch (e) { return null; }
  }
  function write(packet) {
    const raw = JSON.stringify(packet);
    memory = raw;
    const s = store();
    if (s) { try { s.setItem(KEY, raw); } catch (e) { /* full or blocked: the memory copy still works */ } }
  }
  function clear() {
    memory = null;
    const s = store();
    if (s) { try { s.removeItem(KEY); } catch (e) { /* ignore */ } }
  }
  const alive = (p) => Date.now() >= p.ts && Date.now() - p.ts < TTL_MS;

  /** The tool the user is on, so a packet can say where it came from. app.js sets XK.pipeSource. */
  function currentSource() {
    try { return (typeof XK.pipeSource === "function" && XK.pipeSource()) || {}; } catch (e) { return {}; }
  }

  /** Park a packet for targetToolId and navigate there. Returns the stored packet, or null if refused. */
  function sendTo(targetToolId, payload, source) {
    const target = String(targetToolId || "").trim();
    if (!/^[a-z0-9-]+$/.test(target)) return null;
    const src = source || currentSource();
    const packet = { target, sourceId: String(src.id || ""), sourceTitle: String(src.title || src.id || ""),
      payload: payload === undefined ? null : payload, ts: Date.now() };
    try { write(packet); } catch (e) { return null; }   // a payload that cannot be serialised
    if (root.location) root.location.hash = "#/" + target;
    return packet;
  }

  /**
   * Take the packet addressed to targetToolId, if any, and destroy it. Returns
   * {sourceId, sourceTitle, payload} or null. An expired packet is removed whoever it was for; a
   * packet for another tool is left alone.
   */
  function consumePipe(targetToolId, container) {
    const p = read();
    if (!p) return null;
    if (!alive(p)) { clear(); return null; }
    if (p.target !== targetToolId) return null;
    clear();
    if (container && root.document && XK.ui && XK.ui.h) container.insertBefore(statusBar(p.sourceTitle || p.sourceId), container.firstChild);
    return { sourceId: p.sourceId, sourceTitle: p.sourceTitle, payload: p.payload };
  }

  /** True when a live packet for this tool is waiting (does not consume it). */
  function hasPipe(targetToolId) {
    const p = read();
    return !!p && p.target === targetToolId && alive(p);
  }

  function statusBar(sourceTitle) {
    const h = XK.ui.h;
    const bar = h("div", { class: "pipe-bar", role: "status" },
      h("span", { class: "pipe-text" }, "Loaded data from " + sourceTitle));
    const x = h("button", { type: "button", class: "pipe-x", "aria-label": "Dismiss", title: "Dismiss" }, "×");
    x.addEventListener("click", () => bar.remove());
    bar.appendChild(x);
    return bar;
  }

  XK.pipe = { KEY, TTL_MS, sendTo, consumePipe, hasPipe, clear };
  XK.sendTo = sendTo;
  XK.consumePipe = consumePipe;
  if (typeof module !== "undefined" && module.exports) module.exports = XK.pipe;
})(typeof globalThis !== "undefined" ? globalThis : this);
