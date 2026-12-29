/*
 * Xook - cross-tool data pipe: hand a result from one tool to another.
 *
 * XK.sendTo(targetToolId, payload) parks one packet in sessionStorage and moves to #/<targetToolId>.
 * XK.consumePipe(targetToolId, container) is called by the receiving tool while it renders: it takes
 * the packet that is addressed to it, destroys it at once (single use), and shows a small closable
 * provenance pill "Imported from <source> \u00b7 <values>" at the top of the container when one is given.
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

  // ---- workflow chain: the tools a person came through, kept for the tab so a refresh keeps the breadcrumb ----
  const CHAIN_KEY = "xk.chain", MAX_CHAIN = 6, MAX_STATE = 20000, MAX_SUMMARY = 80;
  let chainMemory = null;
  function readChain() {
    const s = store();
    let raw = chainMemory;
    if (s) { try { raw = s.getItem(CHAIN_KEY); } catch (e) { raw = chainMemory; } }
    try {
      const c = raw ? JSON.parse(raw) : null;
      return c && Array.isArray(c.nodes) && typeof c.target === "string" ? c : { nodes: [], target: "" };
    } catch (e) { return { nodes: [], target: "" }; }
  }
  function writeChain(c) {
    if (!c.nodes.length) { clearChain(); return; }
    const raw = JSON.stringify(c);
    chainMemory = raw;
    const s = store();
    if (s) { try { s.setItem(CHAIN_KEY, raw); } catch (e) { /* the memory copy still works */ } }
  }
  function clearChain() {
    chainMemory = null;
    const s = store();
    if (s) { try { s.removeItem(CHAIN_KEY); } catch (e) { /* ignore */ } }
  }
  const squash = (v, n) => { const t = String(v == null ? "" : v).replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "\u2026" : t; };

  /** Add the sending tool as the newest upstream node; a chain that does not end at the sender starts over. */
  function pushChain(src, target) {
    let c = readChain();
    if (c.target !== src.id) c = { nodes: [], target: "" };
    const at = c.nodes.findIndex((n) => n.id === src.id);
    if (at >= 0) c.nodes = c.nodes.slice(0, at);   // going round again: the earlier visit is replaced
    const state = typeof src.state === "string" && src.state.length <= MAX_STATE ? src.state : "";
    c.nodes.push({ id: String(src.id || ""), title: String(src.title || src.id || ""), summary: squash(src.summary, MAX_SUMMARY), state });
    if (c.nodes.length > MAX_CHAIN) c.nodes = c.nodes.slice(-MAX_CHAIN);
    c.target = target;
    writeChain(c);
  }
  /** The upstream nodes for a tool: only when the chain ends at it. */
  function chainFor(toolId) {
    const c = readChain();
    return c.target === toolId ? c.nodes : [];
  }
  /** Leaving the tool a chain ends at (and not arriving through a new hand-over) ends the chain. */
  function settleChain(toolId) {
    const c = readChain();
    if (c.nodes.length && c.target !== toolId && !hasPipe(toolId)) clearChain();
  }
  /** "Upstream: A (summary) > B > Current: C", the plain text of the breadcrumb. */
  function chainText(nodes, currentTitle) {
    if (!nodes.length) return "";
    const named = nodes.map((n) => n.title + (n.summary ? " (" + n.summary + ")" : ""));
    return "Upstream: " + named.join(" > ") + " > Current: " + currentTitle;
  }
  // ---- tab-memory hold: a tool whose inputs cannot travel in a Share link (loaded files) registers a keeper ----
  // The keeper is called when the tool sends something on; what it returns lives only in this page's memory and is
  // handed back once, when the person steps back to that tool through the breadcrumb or the Back button.
  const keepers = {}, held = {};
  let returning = "";
  function keep(toolId, fn) { if (typeof fn === "function") keepers[toolId] = fn; else delete keepers[toolId]; }
  function takeHeld(toolId) {
    if (returning !== toolId) return null;
    returning = "";
    const v = held[toolId] || null;
    delete held[toolId];
    return v;
  }
  /** Step back to an upstream node: the chain is cut before it. Returns the hash that reopens it with its inputs. */
  function rewind(index) {
    const c = readChain();
    const node = c.nodes[index];
    if (!node) return null;
    returning = held[node.id] ? node.id : "";
    c.nodes = c.nodes.slice(0, index);
    c.target = node.id;
    writeChain(c);
    return "#/" + node.id + (node.state ? "?s=" + node.state : "");
  }
  /** The breadcrumb bar for a tool, or null when it was not reached through Send to. */
  function breadcrumb(toolId, currentTitle) {
    const nodes = chainFor(toolId);
    if (!nodes.length || !root.document || !XK.ui || !XK.ui.h) return null;
    const h = XK.ui.h;
    const bar = h("nav", { class: "crumb-bar", "aria-label": "Workflow" });
    nodes.forEach((n, i) => {
      if (i === 0) bar.appendChild(h("span", { class: "crumb-label" }, "Upstream:"));
      const btn = h("button", { type: "button", class: "crumb-node", title: "Back to " + n.title + (n.state ? " with its inputs" : "") },
        n.title + (n.summary ? " (" + n.summary + ")" : ""));
      btn.addEventListener("click", () => {
        const hash = rewind(i);
        if (hash && root.location) root.location.hash = hash;
      });
      bar.appendChild(btn);
      bar.appendChild(h("span", { class: "crumb-arrow", "aria-hidden": "true" }));
    });
    bar.appendChild(h("span", { class: "crumb-label" }, "Current:"));
    bar.appendChild(h("span", { class: "crumb-here" }, currentTitle));
    return bar;
  }

  /** The tool the user is on, so a packet can say where it came from. app.js sets XK.pipeSource. */
  function currentSource() {
    try { return (typeof XK.pipeSource === "function" && XK.pipeSource()) || {}; } catch (e) { return {}; }
  }

  /** Park a packet for targetToolId and navigate there. Returns the stored packet, or null if refused. */
  function sendTo(targetToolId, payload, source) {
    const target = String(targetToolId || "").trim();
    if (!/^[a-z0-9-]+$/.test(target)) return null;
    const src = source || currentSource();
    // Unit-safe: a payload that declares `units` is converted to the canonical units before it is parked.
    let body = payload === undefined ? null : payload;
    if (body && typeof body === "object" && body.units && XK.pipeUnits) body = XK.pipeUnits.normalizePayload(body).payload;
    let summary = "";
    try { summary = (XK.pipeData && XK.pipeData.summarize && XK.pipeData.summarize(body)) || ""; } catch (e) { summary = ""; }
    const packet = { target, sourceId: String(src.id || ""), sourceTitle: String(src.title || src.id || ""),
      payload: body, summary, ts: Date.now() };
    try { write(packet); } catch (e) { return null; }   // a payload that cannot be serialised
    // A suite page (js/lib/workflow-suite.js) can take the packet to one of its own steps without leaving the page.
    if (typeof XK.pipe.intercept === "function") { try { if (XK.pipe.intercept(target, packet)) return packet; } catch (e) { /* fall through to the route */ } }
    if (src.id && keepers[src.id]) { try { held[src.id] = keepers[src.id](); } catch (e) { delete held[src.id]; } }
    if (src.id) pushChain(src, target);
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
    if (XK.trackMetric) XK.trackMetric("tube_handoff", targetToolId);
    if (container && root.document && XK.ui && XK.ui.h) container.insertBefore(statusBar(p.sourceTitle || p.sourceId, p.summary, targetToolId), container.firstChild);
    return { sourceId: p.sourceId, sourceTitle: p.sourceTitle, payload: p.payload, summary: p.summary || "" };
  }

  /** True when a live packet for this tool is waiting (does not consume it). */
  function hasPipe(targetToolId) {
    const p = read();
    return !!p && p.target === targetToolId && alive(p);
  }

  /**
   * The provenance pill: where the fields came from, with the values that were imported, a button that
   * puts the tool back to its ready-made example (or its default inputs when it has no example), and Clear.
   */
  function statusBar(sourceTitle, summary, targetToolId) {
    const h = XK.ui.h;
    const bar = h("div", { class: "pipe-bar", role: "status" },
      h("span", { class: "pipe-text" }, "Loaded from " + sourceTitle + (summary ? " \u00b7 " + summary : "")));
    // One tap back to the tool the data came from (its inputs, and any files it holds, are put back).
    const nodes = chainFor(targetToolId);
    if (nodes.length) {
      const last = nodes.length - 1;
      const back = h("button", { type: "button", class: "pipe-x pipe-back", title: "Return to " + nodes[last].title + " exactly as you left it" }, "Back to " + nodes[last].title);
      back.addEventListener("click", () => { const hash = rewind(last); if (hash && root.location) root.location.hash = hash; });
      bar.appendChild(back);
    }
    if (typeof XK.restoreDefault === "function") {
      const hasExample = !!(XK.samples && XK.samples.has && XK.samples.has(targetToolId));
      const label = hasExample ? "Restore example" : "Reset";
      const reset = h("button", { type: "button", class: "pipe-x pipe-reset", title: hasExample ? "Replace the imported data with this tool's example" : "Discard the imported data and restore the default inputs" }, label);
      reset.addEventListener("click", () => XK.restoreDefault());
      bar.appendChild(reset);
    }
    const x = h("button", { type: "button", class: "pipe-x", "aria-label": "Clear this notice", title: "Clear this notice" }, "Clear");
    x.addEventListener("click", () => bar.remove());
    bar.appendChild(x);
    return bar;
  }

  XK.pipe = { KEY, TTL_MS, sendTo, consumePipe, hasPipe, clear, chainFor, chainText, settleChain, rewind, breadcrumb, clearChain, keep, takeHeld };
  XK.sendTo = sendTo;
  XK.consumePipe = consumePipe;
  if (typeof module !== "undefined" && module.exports) module.exports = XK.pipe;
})(typeof globalThis !== "undefined" ? globalThis : this);
