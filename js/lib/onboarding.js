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
    { title: "CRISPR Design to Sanger KO", href: "#/crispr", text: "Send a guide to the Sanger analyzer with its cut site filled in." },
    { title: "CCK-8 Plate to IC50 Curve", href: "#/plate-reader-parser", text: "Parsed viability goes straight into the dose-response fit." },
    { title: "qPCR Plate to Bar & Dot Plot", href: "#/qpcr-plate", text: "Fold changes arrive in the bar plot as a ready table." },
  ];

  /**
   * Three guided lab walkthroughs for the home page. Each `href` opens its first tool; a link with
   * `?try=1` asks the page to press that tool's own "Load example/demo" button once it has rendered,
   * and a link with named values (`?label-slug=value`) pre-fills the fields exactly like a Share link.
   * `tools` lists every tool the story passes through so the card can name them.
   */
  const WALKTHROUGHS = [
    { id: "dosing", title: "From One Stock Tube to Safe 96-Well Dosing",
      text: "You have a single tube of drug stock and a plate of cells waiting. Work out a two-fold dose ladder in the serial dilution tool, then send it to the liquid handler simulator for a virtual run-through. The rehearsal catches pipetting from an empty tube and warns when the DMSO in a well climbs above the 0.1% most cell lines tolerate, before any reagent is spent.",
      tools: ["solution-dilution", "liquid-handler"],
      href: "#/solution-dilution?tab=serial-dilution&starting-concentration=10&dilution-factor-per-step=2&number-of-dilutions=8&volume-in-each-tube=0.2" },
    { id: "figures", title: "Turn Raw Plate & qPCR Readings into Publication Figures",
      text: "Paste the raw numbers that come off a plate reader or a qPCR cycler. The parser blanks and averages the wells and the qPCR sheet flags unreliable Ct values, so nothing dirty travels on. Then send the clean result to the bar plot or the IC50 fit and download a vector figure that is ready for a journal.",
      tools: ["plate-reader-parser", "qpcr-plate", "barplot", "doseresponse"],
      href: "#/qpcr-plate?try=1" },
    { id: "nocode", title: "Zero-Code Sanger CRISPR & Transcriptome Visualization",
      text: "No R, no Python. Drop in two Sanger .ab1 traces to estimate how much of your pool was edited and which indels it carries, or drop in a gene expression matrix to get a volcano plot and a list of changed genes. Each result comes with a one-click Methods paragraph for your manuscript.",
      tools: ["crispr-edit", "de-analysis"],
      href: "#/crispr-edit?try=1" },
  ];
  /** Text of the buttons a tool uses to fill itself with its own worked example. */
  const SAMPLE_BUTTON = /^load (worked example|example data|demo)/i;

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

  XK.onboarding = { HINT_KEY, HINT_TEXT, CHAINS, WALKTHROUGHS, SAMPLE_BUTTON, hintVisible, dismissHint, isFeatureControl, shortcutLabel, recentUpdates };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.onboarding;
})(typeof globalThis !== "undefined" ? globalThis : this);
