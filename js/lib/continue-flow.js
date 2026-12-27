/*
 * Xook - "Continue Workflow" pill: one quiet line under a finished result that saves the number to Active Tubes
 * and opens the tool that usually comes next. Where the source tool can build a hand-over packet (XK.sendTo),
 * the next tool opens pre-filled; otherwise the saved tube is offered by that tool's own autofill bar.
 * Nothing is sent anywhere: both the tube rack and the packet live in this browser.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  /** Source tool id -> the next step. `workflow` names the guided workflow (js/lib/workflows.js) that contains the pair. */
  const CHAIN = {
    oligo: { target: "pcr-mix", label: "Run PCR Master Mix with this primer", workflow: "cloning" },
    "pcr-mix": { target: "ligation", label: "Calculate DNA Ligation / Cleanup", workflow: "cloning" },
    cells: { target: "plate-map-designer", label: "Seed 96-Well / 24-Well Plate", workflow: "cell-assay" },
    stdcurve: { target: "protein-wb", label: "Calculate Western Blot Loading", workflow: "protein-wb" },
  };
  const forTool = (id) => (Object.prototype.hasOwnProperty.call(CHAIN, id) ? CHAIN[id] : null);

  const ARROW = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5"/></svg>';

  /**
   * opts: {toolId, save: () => any (may be null), payload: () => packet|null (may be null)}.
   * Returns the row element, or null when the tool has no next step.
   */
  function node(opts) {
    const step = forTool(opts && opts.toolId);
    const h = XK.ui && XK.ui.h;
    if (!step || !h) return null;
    const tip = "Saves this result to Active Tubes and opens the next tool. Fields are filled only where a matching value exists.";
    const b = h("button", { type: "button", class: "cf-pill", title: tip },
      h("span", { class: "cf-text" }, "Next: " + step.label), h("span", { class: "cf-arrow", "aria-hidden": "true", html: ARROW }));
    b.addEventListener("click", () => {
      try { if (opts.save) opts.save(); } catch (e) { /* a tube that cannot be saved never blocks the hand-over */ }
      try { if (XK.workflows && root.sessionStorage) XK.workflows.start(root.sessionStorage, step.workflow); } catch (e) { /* the step bar is optional */ }
      let packet = null;
      try { packet = opts.payload ? opts.payload() : null; } catch (e) { packet = null; }
      if (packet && XK.sendTo) XK.sendTo(step.target, packet);
      else if (root.location) root.location.hash = "#/" + step.target;
    });
    return h("div", { class: "cf-row" }, h("span", { class: "cf-label" }, "Continue Workflow"), b);
  }

  XK.continueFlow = { CHAIN, forTool, node };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.continueFlow;
})(typeof globalThis !== "undefined" ? globalThis : this);
