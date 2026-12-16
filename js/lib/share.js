/*
 * Xook - serverless share links: the inputs of a tool packed into the address.
 *
 * A link looks like  #/<tool-id>?s=<base64url of UTF-8 JSON>  and carries no server state at all.
 * The packed object is {v: 1, f: {key: value}, g: [csv, ...]}:
 *   f  one entry per form field, keyed by the field's own label (app.js builds the keys), so a link
 *      survives a tool gaining or losing a field;
 *   g  the text of each spreadsheet-style grid on the page, in the order they were created.
 * Older links carry {s, v} (a positional list) and are still decoded; app.js applies those itself.
 *
 * File inputs never get here, and a value longer than MAX_VALUE is left out so that a pasted
 * matrix cannot push the link past what browsers, chat apps and mail clients will carry. When the
 * whole link would still be too long, the largest values go first. pack() reports what it left out
 * so the caller can say so instead of handing over a link that quietly opens a different tool state.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const VERSION = 1;
  const MAX_VALUE = 3000;      // characters of one field or one grid
  const MAX_ENCODED = 7000;    // characters of the ?s= payload

  function toBase64Url(str) {
    // UTF-8 first, so a micro sign, a Greek letter or a newline survives btoa, which only takes Latin-1.
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function fromBase64Url(s) {
    const b64 = String(s).replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }

  const encode = (obj) => toBase64Url(JSON.stringify(obj));
  /** The packed object, or null when the text is not something encode() could have made. */
  function decode(s) {
    try {
      const o = JSON.parse(fromBase64Url(s));
      return o && typeof o === "object" && !Array.isArray(o) ? o : null;
    } catch (e) { return null; }
  }

  /**
   * Pack fields ({key: string}) and grids ([csv]) into a link payload.
   * Returns {s, skipped}: s is the encoded string, skipped lists the keys (or "grid 1") left out.
   */
  function pack(fields, grids) {
    const skipped = [];
    const f = {};
    Object.keys(fields || {}).forEach((k) => {
      const v = fields[k];
      if (typeof v !== "string" || v.length > MAX_VALUE) { skipped.push(k); return; }
      f[k] = v;
    });
    const g = (grids || []).map((text, i) => {
      if (typeof text !== "string" || text.length > MAX_VALUE) { skipped.push("grid " + (i + 1)); return ""; }
      return text;
    });
    const state = () => ({ v: VERSION, f, g: g.some(Boolean) ? g : undefined });
    let s = encode(state());
    // Still too long: drop the largest remaining value until it fits.
    while (s.length > MAX_ENCODED) {
      let worst = null, size = 0;
      Object.keys(f).forEach((k) => { if (f[k].length > size) { worst = { field: k }; size = f[k].length; } });
      g.forEach((t, i) => { if (t.length > size) { worst = { grid: i }; size = t.length; } });
      if (!worst || size === 0) break;
      if (worst.field !== undefined) { delete f[worst.field]; skipped.push(worst.field); }
      else { g[worst.grid] = ""; skipped.push("grid " + (worst.grid + 1)); }
      s = encode(state());
    }
    return { s, skipped };
  }

  /** The small closable "Loaded ..." bar the pipe uses, so both arrivals look the same. */
  function notice(text) {
    if (!XK.ui || !XK.ui.h) return null;
    const h = XK.ui.h;
    const bar = h("div", { class: "pipe-bar", role: "status" }, h("span", { class: "pipe-text" }, text));
    const x = h("button", { type: "button", class: "pipe-x", "aria-label": "Dismiss", title: "Dismiss" }, "×");
    x.addEventListener("click", () => bar.remove());
    bar.appendChild(x);
    return bar;
  }

  const ORIGIN = "https://xook.uk/";   // the canonical site; links pasted into a notebook must not point at localhost

  const squash = (v) => String(v == null ? "" : v instanceof Object && "textContent" in v ? v.textContent : v).replace(/\s+/g, " ").trim();

  /**
   * One line that states what a tool concluded, from a showResult() object: the headline value, else
   * the first row, followed by the formula when the tool gave one. "" when there is nothing to say.
   */
  function summarize(r) {
    if (!r || r.error || r.empty) return "";
    let head = "";
    if (r.primary) head = squash(r.primary.label) + ": " + squash(r.primary.value);
    else if (r.rows && r.rows.length) head = r.rows.slice(0, 3).map(([k, v]) => squash(k) + ": " + squash(v)).join("; ");
    const f = squash(r.formula);
    return head && f ? head + " (" + f + ")" : head || f;
  }

  /**
   * The text for an electronic lab notebook or a message: two lines, Result and Reproduce.
   * With no summary only the link is returned, and `linkOnly` says so.
   */
  function formatCopy(summary, toolId, packedS) {
    const url = ORIGIN + "#/" + toolId + (packedS ? "?s=" + packedS : "");
    const line = squash(summary);
    return line ? { text: "Result: " + line + "\nReproduce: " + url, linkOnly: false, url }
                : { text: url, linkOnly: true, url };
  }

  XK.share = { VERSION, MAX_VALUE, MAX_ENCODED, ORIGIN, encode, decode, pack, notice, summarize, formatCopy };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.share;
})(typeof globalThis !== "undefined" ? globalThis : this);
