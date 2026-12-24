/*
 * Xook - XK.pipeline: the one place that says what travels between tools and how it gets there.
 *
 * This is a thin layer over the existing bus, not a second one. A hand-over is still
 *   1. a sessionStorage packet (XK.sendTo / XK.consumePipe, js/lib/pipe.js),
 *   2. a "?s=" URL state that reopens a tool with its inputs (js/lib/share.js), and
 *   3. an Active Tubes entry for a single number worth keeping (js/lib/tubes.js).
 * XK.pipeline names the kinds of packet, resolves a retired tool id to the tab that replaced it, saves
 * the numbers of a packet as tubes, and gives the "Continue in Workbench" button of a standalone tool a
 * single entry point. Pure data plus small helpers: it never touches the DOM and loads after pipe.js.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  /** What a packet kind carries, in the words a person uses. Every kind in js/lib/pipe-payloads.js and the tool libs is listed. */
  const KINDS = {
    "plasmid-construct": { carries: "sequence", label: "Sequence and features" },
    "primer-pair": { carries: "sequence", label: "Primer pair and amplicon" },
    "seamless": { carries: "sequence", label: "Seamless assembly parts" },
    "restriction": { carries: "sequence", label: "Vector and enzymes" },
    "protein-samples": { carries: "concentration", label: "Protein concentrations" },
    "serial-dilution": { carries: "concentration", label: "Dilution series" },
    "dose-series": { carries: "concentration", label: "Dose series" },
    "assay-grid": { carries: "table", label: "Normalised responses by dose" },
    "pcr-conditions": { carries: "protocol", label: "PCR conditions" },
    "pcr-mix": { carries: "protocol", label: "PCR master mix" },
    "thermal-profile": { carries: "protocol", label: "Thermal cycling profile" },
    "fcs-suite": { carries: "spillover", label: "Flow panel and spillover values" },
    "plate": { carries: "plate-map", label: "Plate groups" },
    "plate-map": { carries: "plate-map", label: "Plate map" },
    "plate-map-layout": { carries: "plate-map", label: "Plate layout" },
    "plate-map-worklist": { carries: "plate-map", label: "Plate map worklist" },
    "cell-seeding": { carries: "plate-map", label: "Cell seeding plan" },
    "cherry-pick-worklist": { carries: "worklist", label: "Cherry-pick worklist" },
    "robot-worklist": { carries: "worklist", label: "Robot worklist" },
    "robot-script": { carries: "worklist", label: "Robot script" },
    "liquid-class": { carries: "protocol", label: "Liquid class" },
    "bead-cleanup-steps": { carries: "protocol", label: "Bead clean-up steps" },
    "group-values": { carries: "table", label: "Replicate values by group" },
    "gate-stats": { carries: "table", label: "Gate statistics" },
    "fit-stats": { carries: "table", label: "Fit statistics" },
  };
  /** The kinds of data that can move, for the documentation and the navigation test. */
  const CARRIES = ["sequence", "concentration", "spillover", "plate-map", "protocol", "worklist", "table"];

  const kindOf = (payload) => (payload && typeof payload === "object" && typeof payload.kind === "string" ? payload.kind : "");
  /** {kind, carries, label} for a payload; `carries` is "" for a kind this layer does not know (it still travels). */
  function describe(payload) {
    const kind = kindOf(payload), k = KINDS[kind];
    return { kind, carries: k ? k.carries : "", label: k ? k.label : kind };
  }

  /**
   * A retired tool id resolved to the page that replaced it: {id, tab}. A live tool id (or an unknown one)
   * comes back unchanged with an empty tab. The map is XK.toolAliases, written by the build from seo/aliases.json.
   */
  function resolve(toolId) {
    const spec = String((XK.toolAliases || {})[toolId] || "").split("|");
    return spec[0] ? { id: spec[0], tab: spec[1] || "" } : { id: String(toolId || ""), tab: "" };
  }
  /** The hash that opens a tool, with the tab of a suite when the id was folded into one. */
  function hashFor(toolId, state) {
    const r = resolve(toolId);
    let hash = "#/" + r.id;
    const q = [];
    if (r.tab) q.push("tab=" + encodeURIComponent(r.tab));
    if (state) q.push("s=" + state);
    return hash + (q.length ? "?" + q.join("&") : "");
  }

  /** The numbers of a packet that are worth a tube of their own: [{name, value, unit}]. Pure. */
  function tubeValues(payload) {
    const p = payload, out = [];
    if (!p || typeof p !== "object") return out;
    if (p.kind === "protein-samples" && Array.isArray(p.samples)) {
      for (const s of p.samples) if (s && Number.isFinite(+s.conc_ug_ul) && +s.conc_ug_ul > 0) out.push({ name: String(s.sample_name || "Sample"), value: +s.conc_ug_ul, unit: "\u00b5g/\u00b5L" });
    } else if (p.kind === "dose-series" && Array.isArray(p.doses)) {
      p.doses.forEach((d, i) => { if (Number.isFinite(+d) && +d > 0) out.push({ name: "Dose " + (i + 1), value: +d, unit: "\u00b5M" }); });
    }
    return out;
  }
  /** Save those numbers to the rack (Active Tubes). Returns how many were saved. */
  function saveTubes(payload, toolId) {
    if (!XK.tubes || typeof XK.tubes.add !== "function") return 0;
    let n = 0;
    for (const v of tubeValues(payload)) { const res = XK.tubes.add({ name: v.name, value: String(v.value), unit: v.unit, toolId: toolId || "" }); if (res && res.ok !== false) n++; }
    return n;
  }

  /** Hand a payload to a tool: the retired id is resolved, the packet is parked, and the tab (if any) is added to the address. */
  function send(targetToolId, payload, opts) {
    const o = opts || {};
    const r = resolve(targetToolId);
    if (typeof XK.sendTo !== "function") return null;
    // A panel keeps receiving under its own id (it consumes the packet by that name); the suite page opens on its tab.
    const packet = XK.sendTo(targetToolId, payload, o.source);
    if (packet && o.tubes) saveTubes(payload, o.source && o.source.id);
    if (packet && r.tab && root.location) root.location.hash = hashFor(targetToolId);
    return packet;
  }

  // A standalone tool that also lives in a suite may register what it would hand over; the shell's
  // "Open in Full Workbench" button asks for it. A tool without an exporter opens the workbench empty.
  const exporters = Object.create(null);
  function registerExporter(toolId, fn) { if (typeof fn === "function") exporters[toolId] = fn; }
  /** Open the suite that contains a tool, carrying the tool's exported payload when it has one. Returns the suite id or "". */
  function continueInWorkbench(toolId) {
    const W = XK.workbenches, suite = W && W.suiteOf(toolId);
    if (!suite) return "";
    let payload = null;
    try { payload = exporters[toolId] ? exporters[toolId]() : null; } catch (e) { payload = null; }
    if (payload && typeof XK.sendTo === "function") XK.sendTo(suite.id, payload);
    else if (root.location) root.location.hash = "#/" + suite.id;
    return suite.id;
  }

  XK.pipeline = { KINDS, CARRIES, describe, resolve, hashFor, tubeValues, saveTubes, send, registerExporter, continueInWorkbench };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.pipeline;
})(typeof globalThis !== "undefined" ? globalThis : this);
