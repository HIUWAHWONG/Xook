/*
 * Xook - Guided Bench Workflows: three short routes through several tools, with a slim step bar on each tool.
 *
 * A workflow is only a reminder of the order in which tools usually follow each other. It moves no data by
 * itself: values still travel through the Send to buttons and Active Tubes already on each tool. The one thing
 * remembered is which workflow is open, in sessionStorage, so a refresh keeps the bar and closing the tab drops it.
 * Every function takes the storage as an argument so the logic is testable without a browser.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const KEY = "xk.workflow";
  const WORKFLOWS = [
    { id: "cloning", title: "Cloning Pipeline", steps: [
      { tool: "oligo", label: "Oligo Tm", href: "#/oligo" },
      { tool: "pcr-mix", label: "PCR Master Mix", href: "#/pcr-mix" },
      { tool: "ligation", label: "DNA Ligation", href: "#/ligation" } ] },
    { id: "cell-assay", title: "Cell Assay Pipeline", steps: [
      { tool: "cells", label: "Cell Count & Viability", href: "#/cells" },
      { tool: "plate-map-designer", label: "Plate Seeding", href: "#/plate-map-designer" },
      { tool: "solution-dilution", label: "Serial Dilution", href: "#/solution-dilution?tab=serial-dilution" } ] },
    { id: "protein-wb", title: "Protein & WB Pipeline", steps: [
      { tool: "stdcurve", label: "Protein Std Curve", href: "#/stdcurve" },
      { tool: "protein-wb", label: "Western Blot Loading", href: "#/protein-wb" } ] },
  ];

  const byId = (id) => WORKFLOWS.find((w) => w.id === id) || null;
  /** Panels live inside a suite; a panel id counts as the tool that hosts it. */
  const HOST = { dilution: "solution-dilution", "serial-dilution": "solution-dilution", molarity: "solution-dilution" };
  const hostOf = (id) => HOST[id] || id;

  function active(store) {
    try { const v = JSON.parse(store.getItem(KEY) || "null"); return v && byId(v.id) ? byId(v.id) : null; } catch (e) { return null; }
  }
  function start(store, id) {
    if (!byId(id)) return null;
    try { store.setItem(KEY, JSON.stringify({ id })); } catch (e) { /* storage blocked: the bar then shows only on the first page */ }
    return byId(id);
  }
  function dismiss(store) { try { store.removeItem(KEY); } catch (e) { /* nothing stored */ } }

  /**
   * What the step bar says on the page of `toolId`, or null when no workflow is open or the tool is not one of its steps.
   * {workflow, index (1-based), total, current, next (step or null), last}
   */
  function barModel(store, toolId) {
    const w = active(store);
    if (!w) return null;
    const i = w.steps.findIndex((s) => s.tool === hostOf(toolId));
    if (i < 0) return null;
    return { workflow: w, index: i + 1, total: w.steps.length, current: w.steps[i], next: w.steps[i + 1] || null, last: i === w.steps.length - 1 };
  }

  XK.workflows = { KEY, WORKFLOWS, byId, active, start, dismiss, barModel };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.workflows;
})(typeof globalThis !== "undefined" ? globalThis : this);
