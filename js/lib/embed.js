/*
 * Xook - embed mode and team preset links.
 *
 * ?embed=1 on any tool page renders the calculator card alone (css/app.css hides the navigation, header,
 * background text and footer), adds a small "Powered by Xook" corner link, and lets a host page that
 * frames the tool read every settled result through window.parent.postMessage:
 *   { source: "xook", tool: <tool id>, inputs: {label: value}, results: {...} }
 *
 * ?preset=<payload> opens a tool with a lab's standard inputs. The payload is the base64url JSON of
 * { v: 1, t: <tool id>, n: <preset name>, f: {label: value} } and carries one tool's preset only, so a
 * recipient's own defaults and favorites are never touched.
 *
 * Everything here is serverless and works from the page address alone.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const PUBLIC_SITE = "https://xook.uk/";
  const isNode = (v) => v !== null && typeof v === "object" && typeof v.nodeType === "number";
  const text = (v) => (isNode(v) ? String(v.textContent || "") : v == null ? "" : String(v)).replace(/\s+/g, " ").trim();

  /** Query parameters of the real query string and of the hash route (#/tool?x=1), the hash winning. */
  function params(loc) {
    const out = {};
    const take = (qs) => { try { new URLSearchParams(qs).forEach((v, k) => { out[k] = v; }); } catch (e) { /* ignore a malformed query */ } };
    take(String((loc && loc.search) || "").replace(/^\?/, ""));
    const hash = String((loc && loc.hash) || "");
    const q = hash.indexOf("?");
    if (q >= 0) take(hash.slice(q + 1));
    return out;
  }
  const isEmbed = (loc) => /^(1|true|yes)$/i.test(params(loc).embed || "");

  /** A tool result reduced to plain data: no DOM nodes, only text. */
  function resultData(r) {
    if (!r || typeof r !== "object") return {};
    const out = {};
    if (r.primary) out.primary = { label: text(r.primary.label), value: text(r.primary.value) };
    if (Array.isArray(r.rows) && r.rows.length) out.rows = r.rows.map((p) => ({ label: text(p[0]), value: text(p[1]) }));
    if (r.table && Array.isArray(r.table.head) && Array.isArray(r.table.rows)) {
      out.table = { head: r.table.head.map(text), rows: r.table.rows.map((row) => row.map(text)) };
    }
    if (Array.isArray(r.alerts) && r.alerts.length) out.alerts = r.alerts.map((a) => text(typeof a === "string" ? a : a && a.text)).filter(Boolean);
    return out;
  }
  /** The postMessage envelope host pages receive. */
  const message = (tool, inputs, results) => ({ source: "xook", tool: String(tool || ""), inputs: inputs || {}, results: results || {} });

  /** The site address the links point to: this origin and folder, or the public site for a local copy. */
  function baseUrl(loc) {
    const l = loc || {};
    if (!l.origin || l.origin === "null" || !/^https?:$/.test(l.protocol || "")) return PUBLIC_SITE;
    return l.origin + String(l.pathname || "/").replace(/[^/]*$/, "");
  }
  const toolUrl = (slug, loc) => baseUrl(loc) + slug + "-calculator";
  const escAttr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

  /** The <iframe> a lab wiki or notebook page pastes in. */
  function iframeSnippet(slug, title, loc) {
    return '<iframe src="' + escAttr(toolUrl(slug, loc) + "?embed=1") + '" title="' + escAttr("Xook: " + (title || slug)) +
      '" width="100%" height="680" style="border:1px solid #e2e8f0;border-radius:8px;max-width:100%" loading="lazy"></iframe>';
  }

  // ---------- team preset links ----------
  const BAD = /^(__proto__|constructor|prototype)$/;
  /** The ?preset= value for one tool's inputs, or "" when there is nothing to carry or it would be too long. */
  function presetEncode(slug, name, inputs) {
    const f = {};
    Object.keys(inputs || {}).forEach((k) => { if (!BAD.test(k) && typeof inputs[k] === "string") f[k] = inputs[k]; });
    if (!slug || !Object.keys(f).length) return "";
    const s = XK.share.encode({ v: 1, t: String(slug), n: String(name || "").slice(0, 60), f });
    return s.length > XK.share.MAX_ENCODED ? "" : s;
  }
  /** {tool, name, state} for a payload, or null when it is malformed, oversized or empty. */
  function presetDecode(s) {
    if (typeof s !== "string" || !s || s.length > XK.share.MAX_DECODE) return null;
    const raw = XK.share.decode(s);
    if (!raw || typeof raw.t !== "string" || !raw.t) return null;
    const state = XK.share.sanitize({ v: 1, f: raw.f });
    return state ? { tool: raw.t, name: typeof raw.n === "string" ? raw.n.slice(0, 60) : "", state } : null;
  }
  const presetLink = (slug, name, inputs, loc) => {
    const p = presetEncode(slug, name, inputs);
    return p ? toolUrl(slug, loc) + "?preset=" + p : "";
  };
  /** The current address without ?preset= (and without a trailing "?"), for tidying the bar after a load. */
  function withoutParam(search, key) {
    const q = new URLSearchParams(String(search || "").replace(/^\?/, ""));
    q.delete(key);
    const s = q.toString();
    return s ? "?" + s : "";
  }

  // ---------- page side ----------
  const active = !!(root.location && isEmbed(root.location));
  let credit = null, lastJson = "", lastAt = 0;
  if (active && root.document && root.document.documentElement) root.document.documentElement.classList.add("xk-embed");

  /** The corner link, pointing at the open tool on the full site (without embed). */
  function setCredit(slug) {
    if (!active || !root.document || !root.document.body) return;
    if (!credit) {
      credit = root.document.createElement("a");
      credit.className = "embed-credit";
      credit.target = "_blank"; credit.rel = "noopener";
      credit.textContent = "Powered by Xook";
      root.document.body.appendChild(credit);
    }
    credit.href = slug ? toolUrl(slug, root.location) : PUBLIC_SITE;
    credit.title = "Open this calculator on xook.uk";
  }
  /** Post one result to the host page; an identical consecutive message is not repeated. */
  function emit(tool, inputs, results) {
    if (!active || !root.parent || root.parent === root) return false;
    const msg = message(tool, inputs, results);
    const json = JSON.stringify(msg);
    if (json === lastJson) return false;
    lastJson = json; lastAt = Date.now();
    try { root.parent.postMessage(msg, "*"); return true; } catch (e) { return false; }
  }

  XK.embed = {
    active, params, isEmbed, resultData, message, baseUrl, toolUrl, iframeSnippet,
    presetEncode, presetDecode, presetLink, withoutParam, setCredit, emit,
    lastAt: () => lastAt,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.embed;
})(typeof globalThis !== "undefined" ? globalThis : this);
