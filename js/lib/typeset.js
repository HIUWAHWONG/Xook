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

  function html(text) {
    return esc(text).replace(EXP, (m, b, e) => b + "<sup>" + minus(e) + "</sup>");
  }
  function plain(text) {
    return String(text).replace(EXP, (m, b, e) => (/^[\-\u2212]?[\d.]+$/.test(e) ? b + e.split("").map((c) => SUP[c] || c).join("") : b + "^" + e));
  }

  const SKIP = /^(SCRIPT|STYLE|TEXTAREA|INPUT|SELECT|OPTION|SVG|PRE)$/i;
  const SKIP_CLASS = /\b(pe-seq|ab1-seq|fcs-code|no-typeset)\b/;

  function typesetText(node) {
    const v = node.nodeValue;
    if (!v || v.indexOf("^") < 0) return;
    EXP.lastIndex = 0;
    if (!EXP.test(v)) return;
    EXP.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0, m;
    while ((m = EXP.exec(v))) {
      frag.appendChild(document.createTextNode(v.slice(last, m.index) + m[1]));
      const sup = document.createElement("sup"); sup.textContent = minus(m[2]); frag.appendChild(sup);
      last = m.index + m[0].length;
    }
    frag.appendChild(document.createTextNode(v.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }

  const ARROW_HOST = "button, .btn, a.chain-link, a.wf-next, a.news-all, a.feature-go, a.walk-go, .pe-open-btn, .pipe-send-label";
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

  XK.typeset = { html, plain, watch, EXP };
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => watch(document.body));
    else watch(document.body);
  }
  if (typeof module !== "undefined" && module.exports) module.exports = XK.typeset;
})(typeof globalThis !== "undefined" ? globalThis : this);
