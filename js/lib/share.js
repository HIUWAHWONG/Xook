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
  const MAX_ENCODED = 4096;    // characters of the ?s= payload a link may carry (about 4 KB)
  const MAX_DECODE = 16384;    // a longer ?s= is refused on load rather than parsed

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
    // Nothing left to carry: the caller then falls back to the plain tool URL.
    if (!Object.keys(f).length && !g.some(Boolean)) s = "";
    return { s, skipped };
  }

  const BAD_KEY = /^(__proto__|constructor|prototype)$/;
  /**
   * A packed state made safe to apply: only string fields and grids of bounded size, no inherited or
   * prototype keys, no nested objects. Returns null when nothing usable is left. A positional state
   * from an older link ({v: [...]}) is kept as a short list of plain values.
   */
  function sanitize(o) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    if (Array.isArray(o.v)) {
      const v = o.v.slice(0, 500).map((x) => (typeof x === "string" ? x.slice(0, MAX_VALUE) : typeof x === "boolean" ? x : x == null ? "" : String(x).slice(0, 40)));
      return { v, s: Array.isArray(o.s) ? o.s.slice(0, 500).map((x) => String(x).slice(0, 200)) : undefined };
    }
    const f = Object.create(null);
    let n = 0;
    if (o.f && typeof o.f === "object" && !Array.isArray(o.f)) {
      Object.keys(o.f).forEach((k) => {
        const val = o.f[k];
        if (n >= 300 || BAD_KEY.test(k) || k.length > 200) return;
        if (typeof val === "string") { f[k] = val.slice(0, MAX_VALUE * 2); n++; }
        else if (typeof val === "number" && isFinite(val)) { f[k] = String(val); n++; }
      });
    }
    const g = Array.isArray(o.g) ? o.g.slice(0, 20).map((t) => (typeof t === "string" ? t.slice(0, MAX_VALUE * 2) : "")) : [];
    if (!n && !g.some(Boolean)) return null;
    return { v: VERSION, f: Object.assign({}, f), g: g.some(Boolean) ? g : undefined };
  }
  /** decode() with a length cap and sanitize(): null for anything oversized, malformed or empty. */
  function parse(s) {
    if (typeof s !== "string" || !s || s.length > MAX_DECODE) return null;
    return sanitize(decode(s));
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
  function formatCopy(summary, toolId, packedS, namedUrl) {
    // namedUrl: the readable #/tool?key=value form, preferred by the shell whenever it is short enough to carry.
    const url = namedUrl || (ORIGIN + "#/" + toolId + (packedS ? "?s=" + packedS : ""));
    const line = squash(summary);
    return line ? { text: "Result: " + line + "\nReproduce: " + url, linkOnly: false, url }
                : { text: url, linkOnly: true, url };
  }

  // ---------- figure credit: one understated line on exported figures, switched off once and remembered ----------
  const CREDIT_KEY = "xk.figCredit";
  const CREDIT_TEXT = "Generated with xook.uk";
  const credit = {
    KEY: CREDIT_KEY, TEXT: CREDIT_TEXT,
    /** On unless the person turned it off (stored as "0"). */
    enabled() { try { return root.localStorage.getItem(CREDIT_KEY) !== "0"; } catch (e) { return true; } },
    set(on) { try { root.localStorage.setItem(CREDIT_KEY, on ? "1" : "0"); } catch (e) { /* private mode: the choice lasts for the page only */ } },
    /**
     * Append the credit to an SVG element (a copy, never the one on screen): the canvas grows by a
     * strip below the figure, so the line cannot touch an axis, a legend or a mark. Right-aligned,
     * 8 px sans-serif, #64748B at 65% opacity. Returns true when the line was added.
     */
    addToSVG(svg, opts) {
      if (!svg || !svg.getAttribute || svg.querySelectorAll("g[data-xk-credit]").length) return false;
      const wPx = parseFloat(svg.getAttribute("width")), hPx = parseFloat(svg.getAttribute("height"));
      if (!(wPx > 0) || !(hPx > 0)) return false;
      const vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(parseFloat);
      const hasVb = vb.length === 4 && vb[2] > 0 && vb[3] > 0;
      const vbX = hasVb ? vb[0] : 0, vbY = hasVb ? vb[1] : 0, vbW = hasVb ? vb[2] : wPx, vbH = hasVb ? vb[3] : hPx;
      const k = vbW / wPx, strip = 14 * k, NS = "http://www.w3.org/2000/svg";
      const mk = (tag, attrs) => { const e = (svg.ownerDocument || root.document).createElementNS(NS, tag); Object.keys(attrs).forEach((a) => e.setAttribute(a, attrs[a])); return e; };
      const g = mk("g", { "data-xk-credit": "1" });
      if (!opts || opts.background !== false) g.appendChild(mk("rect", { x: vbX, y: vbY + vbH, width: vbW, height: strip, fill: "#ffffff" }));
      const t = mk("text", { x: vbX + vbW - 6 * k, y: vbY + vbH + strip * 0.72, "text-anchor": "end", "font-size": 8 * k,
        "font-family": "Helvetica, Arial, sans-serif", fill: "#64748B", "fill-opacity": "0.65" });
      t.textContent = CREDIT_TEXT;
      g.appendChild(t);
      svg.appendChild(g);
      svg.setAttribute("height", String(+(hPx + 14).toFixed(3)));
      svg.setAttribute("viewBox", [vbX, vbY, vbW, +(vbH + strip).toFixed(3)].join(" "));
      return true;
    },
    /** A canvas with the credit strip added below it, or the same canvas when it cannot be done. */
    onCanvas(cv, doc) {
      try {
        const d = doc || root.document, out = d.createElement("canvas");
        const strip = Math.max(14, Math.round(cv.height * 0.03));
        out.width = cv.width; out.height = cv.height + strip;
        const ctx = out.getContext("2d");
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, out.width, out.height);
        ctx.drawImage(cv, 0, 0);
        ctx.globalAlpha = 0.65; ctx.fillStyle = "#64748B"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
        ctx.font = Math.round(strip * 0.58) + "px Helvetica, Arial, sans-serif";
        ctx.fillText(CREDIT_TEXT, out.width - Math.round(strip * 0.4), cv.height + strip / 2);
        return out;
      } catch (e) { return cv; }
    },
    /** The checkbox row shared by every export area. */
    toggle(h) {
      const c = h("input", { type: "checkbox", "data-no-remember": "" });
      c.checked = credit.enabled();
      c.addEventListener("change", () => credit.set(c.checked));
      return h("label", { class: "fig-check fig-credit" }, c, h("span", null, "Include subtle xook.uk credit"));
    },
  };

  XK.credit = credit;
  XK.share = { VERSION, MAX_VALUE, MAX_ENCODED, MAX_DECODE, ORIGIN, encode, decode, sanitize, parse, pack, notice, summarize, formatCopy };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.share;
})(typeof globalThis !== "undefined" ? globalThis : this);
