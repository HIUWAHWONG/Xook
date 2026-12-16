/*
 * Xook - onboarding hints: the one-time in-situ tip, the workflow chain cards and the What's New summary.
 *
 * Nothing here talks to a server. The only thing remembered is one boolean in localStorage
 * ("xk.hint.result"): once the tip has been closed, or any of the features it names has been used,
 * it never shows again on this device. Every function takes the storage as an argument so the
 * logic can be tested without a browser.
 */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  const HINT_KEY = "xk.hint.result";
  const HINT_TEXT = "Tip: Use Copy Result & Link to share this exact state, or pipe results directly to downstream tools.";

  /** Three cross-tool hand-offs the home page advertises. `href` is the tool the chain starts in. */
  const CHAINS = [
    { title: "CRISPR Design → Sanger KO", href: "#/crispr", text: "Send a guide to the Sanger analyzer with its cut site filled in." },
    { title: "CCK-8 Plate → IC50 Curve", href: "#/plate-reader-parser", text: "Parsed viability goes straight into the dose-response fit." },
    { title: "qPCR Plate → Bar & Dot Plot", href: "#/qpcr-plate", text: "Fold changes arrive in the bar plot as a ready table." },
  ];

  const isDone = (store) => { try { return store.getItem(HINT_KEY) === "1"; } catch (e) { return false; } };
  /** True while the tip should still be offered. */
  const hintVisible = (store) => !isDone(store);
  /** Close the tip for good (the x button, or after any of the features was used). */
  function dismissHint(store) { try { store.setItem(HINT_KEY, "1"); } catch (e) { /* private mode or full: the tip may return */ } }

  /** True for the controls whose use means the person already found the feature. */
  function isFeatureControl(el) {
    return !!(el && el.closest && el.closest("[data-hint-feature], .methods-btn, .pipe-send button"));
  }

  /** "⌘K" on Apple platforms, "Ctrl+K" elsewhere. */
  function shortcutLabel(nav) {
    const s = nav ? String(nav.platform || nav.userAgent || "") : "";
    return /mac|iphone|ipad|ipod/i.test(s) ? "⌘K" : "Ctrl+K";
  }

  /** The newest `n` updates that carry a title and a link. */
  function recentUpdates(list, n) {
    return (Array.isArray(list) ? list : []).filter((u) => u && u.title && u.href).slice(0, n == null ? 3 : n);
  }

  XK.onboarding = { HINT_KEY, HINT_TEXT, CHAINS, hintVisible, dismissHint, isFeatureControl, shortcutLabel, recentUpdates };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.onboarding;
})(typeof globalThis !== "undefined" ? globalThis : this);
