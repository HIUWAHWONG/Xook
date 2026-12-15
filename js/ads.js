/* Xook - fixed advertising slots.
 *
 * Slots sit below the content, never inside a tool, so nothing moves under the pointer
 * while someone is working and no ad can be clicked by accident.
 * The slot IDs come from site.json (adSlots) and are written into each page as XK.adSlots.
 * With no ID configured nothing is rendered at all, so the layout is clean while you wait
 * for AdSense to approve the site. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const { h } = XK.ui;
  const CLIENT = XK.adClient || "";
  const SLOTS = XK.adSlots || {};

  /** name: "home" or "tool". Returns an element, or null when that slot has no ID yet. */
  function slot(name) {
    const id = SLOTS[name];
    if (!id || !CLIENT || typeof window === "undefined") return null;
    const ins = h("ins", { class: "adsbygoogle", style: "display:block",
      "data-ad-client": CLIENT, "data-ad-slot": id, "data-ad-format": "auto", "data-full-width-responsive": "true" });
    const box = h("aside", { class: "ad-slot", "aria-label": "Advertisement" },
      h("span", { class: "ad-label" }, "Advertisement"), ins);
    // Push after the element is on the page, so AdSense measures the real width.
    requestAnimationFrame(() => {
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) { /* blocked or offline */ }
    });
    return box;
  }

  XK.ads = { slot };
})(typeof globalThis !== "undefined" ? globalThis : this);
