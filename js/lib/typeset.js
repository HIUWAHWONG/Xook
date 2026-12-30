/*
 * Xook - typesetting helpers for the interface.
 *
 *   XK.typeset.html(text)   escaped HTML where exponents written with a caret (10^-5, 2^-ddCt) become <sup>
 *   XK.typeset.plain(text)  the same exponents as Unicode superscripts, for text that goes to the clipboard
 *   XK.typeset.watch(root)  keeps a DOM subtree typeset: caret exponents become <sup> and a leading or trailing
 *                           text arrow on a button or link becomes the line-icon arrow of .btn-arrow
 *
 * Only markup is added; the characters the user reads stay the same, with a real minus sign in exponents.
 * Sequences such as G^GATCC are untouched because an exponent has to be a number or a delta-delta-Ct symbol.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // base ^ exponent: the base is a number or a short symbol, the exponent a (signed) number or the delta-delta-Ct form.
  const EXP = /([0-9A-Za-z\u0394\u00b5)\]]+)\^([\-\u2212]?(?:\d+(?:\.\d+)?|[nmik]|\u0394\u0394Ct|ddCt|\u0394Ct|dCt))(?![A-Za-z0-9])/g;
  const SUP = { "0": "\u2070", "1": "\u00b9", "2": "\u00b2", "3": "\u00b3", "4": "\u2074", "5": "\u2075", "6": "\u2076", "7": "\u2077", "8": "\u2078", "9": "\u2079", "-": "\u207b", "\u2212": "\u207b", ".": "\u00b7" };

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const minus = (e) => e.replace(/^-/, "\u2212");

  // ---- line-art arrows (stroke icons, 1.5 px, currentColor) ----
  const ARROW_PATHS = {
    "right": "M5 12h14M13 6l6 6-6 6", "left": "M19 12H5M11 6l-6 6 6 6", "up": "M12 19V5M6 11l6-6 6 6", "down": "M12 5v14M6 13l6 6 6-6",
    "up-right": "M7 17 17 7M8 7h9v9", "down-right": "M7 7l10 10M17 8v9H8", "left-right": "M3 8h18M17 4l4 4-4 4M21 16H3M7 12l-4 4 4 4",
    "chevron-right": "M9 6l6 6-6 6", "chevron-left": "M15 6l-6 6 6 6", "chevron-down": "M6 9l6 6 6-6", "chevron-up": "M6 15l6-6 6 6",
  };
  const ARROW_CHARS = {
    "\u2192": "right", "\u2190": "left", "\u2191": "up", "\u2193": "down", "\u2197": "up-right", "\u2198": "down-right", "\u2194": "left-right",
    "\u25b8": "chevron-right", "\u25b6": "chevron-right", "\u25be": "chevron-down", "\u25bc": "chevron-down",
    "\u25c2": "chevron-left", "\u25c0": "chevron-left", "\u25c4": "chevron-left", "\u25b4": "chevron-up", "\u25b2": "chevron-up",
  };
  const ARROW_ENT = { "&rarr;": "right", "&larr;": "left", "&uarr;": "up", "&darr;": "down", "&nearr;": "up-right", "&searr;": "down-right", "&harr;": "left-right",
    "&#8594;": "right", "&#8592;": "left", "&#x2192;": "right", "&#x2190;": "left" };
  /** The arrow as an inline SVG string, for markup that is built as HTML. */
  function arrowHtml(type, cls) {
    const d = ARROW_PATHS[type] || ARROW_PATHS.right;
    return '<svg class="xk-arrow' + (cls ? " " + cls : "") + '" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="' + d + '"/></svg>';
  }
  /** The same arrow as a DOM element, for code that builds nodes with XK.ui.h. */
  function arrow(type, cls) {
    const t = document.createElement("template"); t.innerHTML = arrowHtml(type, cls); return t.content.firstChild;
  }

  // One scan finds every construct: base^(group), base^number, dCt/ddCt (with an optional _subscript) and arrows.
  const BASE = "[0-9A-Za-z\\u0394\\u00b5)\\]]+";
  const TOKEN = new RegExp([
    "(" + BASE + ")\\^\\(([^()]{1,40})\\)",
    "(" + BASE + ")\\^([\\-\\u2212]?(?:\\d+(?:\\.\\d+)?|[nmik]|\\u0394\\u0394Ct|ddCt|\\u0394Ct|dCt))(?![A-Za-z0-9])",
    "(?<![A-Za-z0-9_])(dd|d)Ct(?:_([A-Za-z]+))?(?![A-Za-z0-9_])",
    "([" + Object.keys(ARROW_CHARS).join("") + "])",
    "(?<=\\s)(<->|->|=>)(?=\\s)",
  ].join("|"), "g");
  const ASCII_ARROW = { "->": "right", "=>": "right", "<->": "left-right" };
  const dct = (dd) => (dd === "dd" ? "\u0394\u0394Ct" : "\u0394Ct");
  /** Text inside a parenthesised exponent: true minus signs, delta symbols, no stray spaces around a leading sign. */
  function supGroup(inner) {
    let t = inner.trim().replace(/ddCt/g, "\u0394\u0394Ct").replace(/dCt/g, "\u0394Ct");
    t = t.replace(/^[\-\u2212]\s*[\-\u2212]\s*(\d+(?:\.\d+)?)$/, "\u2212(\u2212$1)");
    t = t.replace(/^-\s*/, "\u2212").replace(/\s+-\s+/g, " \u2212 ");
    return esc(t).replace(/Ct_([A-Za-z]+)/g, "Ct<sub>$1</sub>");
  }

  function html(text) {
    const src = String(text);
    let out = "", last = 0, m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(src))) {
      out += esc(src.slice(last, m.index));
      if (m[1] !== undefined) out += esc(m[1]) + "<sup>" + supGroup(m[2]) + "</sup>";
      else if (m[3] !== undefined) out += esc(m[3]) + "<sup>" + esc(minus(m[4]).replace(/ddCt/, "\u0394\u0394Ct").replace(/dCt/, "\u0394Ct")) + "</sup>";
      else if (m[5] !== undefined) out += dct(m[5]) + (m[6] ? "<sub>" + esc(m[6]) + "</sub>" : "");
      else if (m[7] !== undefined) out += arrowHtml(ARROW_CHARS[m[7]]);
      else out += arrowHtml(ASCII_ARROW[m[8]]);
      last = m.index + m[0].length;
    }
    return out + esc(src.slice(last));
  }
  function plain(text) {
    return String(text).replace(EXP, (m, b, e) => (/^[\-\u2212]?[\d.]+$/.test(e) ? b + e.split("").map((c) => SUP[c] || c).join("") : b + "^" + e));
  }

  /** Static pages: swap typed arrows (characters or entities) in the text of an HTML string for the inline icons; tags, scripts, styles, svg, pre and code stay as they are. */
  function arrowsInHtml(htmlText) {
    const ENT = new RegExp(Object.keys(ARROW_ENT).join("|"), "g"), CH = new RegExp("[" + Object.keys(ARROW_CHARS).join("") + "]", "g");
    let skip = 0;
    return String(htmlText).split(/(<[^>]*>)/).map((part) => {
      if (part[0] === "<") {
        const m = /^<(\/?)(script|style|svg|pre|code|textarea|title|option)\b/i.exec(part);
        if (m) skip += m[1] ? -1 : (/\/>$/.test(part) ? 0 : 1);
        return part;
      }
      if (skip > 0 || !part) return part;
      return part.replace(ENT, (e) => arrowHtml(ARROW_ENT[e])).replace(CH, (c) => arrowHtml(ARROW_CHARS[c]));
    }).join("");
  }

  const SKIP = /^(SCRIPT|STYLE|TEXTAREA|INPUT|SELECT|OPTION|SVG|PRE|CODE)$/i;
  const SKIP_CLASS = /\b(pe-seq|ab1-seq|fcs-code|no-typeset)\b/;

  const TRIGGER = new RegExp("\\^|dCt|ddCt|[" + Object.keys(ARROW_CHARS).join("") + "]|\\s(?:<->|->|=>)\\s");
  function typesetText(node) {
    const v = node.nodeValue;
    if (!v || !TRIGGER.test(v)) return;
    const out = html(v);
    if (out === esc(v)) return;
    const tpl = document.createElement("template");
    tpl.innerHTML = out;
    node.parentNode.replaceChild(tpl.content, node);
  }

  const ARROW_HOST = "button, .btn, a.chain-link, a.wf-next, a.news-all, a.feature-go, a.walk-go, .launch-card-cta, .pipe-send-label";
  function arrowize(el) {
    if (!el || el.nodeType !== 1 || el.dataset.arrowed || el.querySelector("svg, img") || !el.matches(ARROW_HOST)) return;
    const first = el.firstChild, last = el.lastChild;
    if (last && last.nodeType === 3 && /\S\s*[\u2192]\s*$/.test(last.nodeValue)) {
      last.nodeValue = last.nodeValue.replace(/\s*[\u2192]\s*$/, ""); el.classList.add("btn-arrow"); el.dataset.arrowed = "1";
    } else if (first && first.nodeType === 3 && /^\s*[\u2192]\s*\S/.test(first.nodeValue)) {
      first.nodeValue = first.nodeValue.replace(/^\s*[\u2192]\s*/, ""); el.classList.add("btn-arrow"); el.dataset.arrowed = "1";
    } else if (first && first.nodeType === 3 && /^\s*[\u2190]\s*\S/.test(first.nodeValue)) {
      first.nodeValue = first.nodeValue.replace(/^\s*[\u2190]\s*/, ""); el.classList.add("btn-arrow-back"); el.dataset.arrowed = "1";
    }
  }

  function sweep(node) {
    if (node.nodeType === 3) { if (node.parentNode && !SKIP.test(node.parentNode.nodeName)) typesetText(node); return; }
    if (node.nodeType !== 1 || SKIP.test(node.nodeName) || SKIP_CLASS.test(typeof node.className === "string" ? node.className : "")) return;
    arrowize(node);
    const kids = Array.from(node.childNodes);
    for (const k of kids) sweep(k);
    if (node.matches && node.querySelectorAll) node.querySelectorAll(ARROW_HOST).forEach(arrowize);
  }

  function watch(rootEl) {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return null;
    const target = rootEl || document.body;
    let queued = new Set(), scheduled = false;
    const flush = () => {
      scheduled = false;
      const batch = queued; queued = new Set();
      obs.disconnect();
      try { batch.forEach((n) => { if (n.isConnected) sweep(n); }); } finally { obs.observe(target, OPTS); }
    };
    const OPTS = { childList: true, subtree: true, characterData: true };
    const obs = new MutationObserver((records) => {
      records.forEach((r) => {
        if (r.type === "characterData") queued.add(r.target);
        else r.addedNodes.forEach((n) => queued.add(n));
      });
      if (!scheduled && queued.size) { scheduled = true; (root.requestAnimationFrame || setTimeout)(flush); }
    });
    obs.observe(target, OPTS);
    sweep(target);
    return obs;
  }

  XK.typeset = { html, plain, watch, EXP, arrow, arrowHtml, arrowsInHtml, ARROW_CHARS };
  XK.arrow = arrow;
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => watch(document.body));
    else watch(document.body);
  }
  if (typeof module !== "undefined" && module.exports) module.exports = XK.typeset;
})(typeof globalThis !== "undefined" ? globalThis : this);
