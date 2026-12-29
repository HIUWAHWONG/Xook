/*
 * Xook - workbench registry: the integrated end-to-end suites and the standalone tools that live inside them.
 *
 * A suite is a tool of its own (fcs-viewer, plasmid-editor); a "coming soon" suite has no page and no
 * route, so it is listed in the sidebar as a muted, unlinked entry and never reaches a sitemap or search.
 * `own` names the standalone tools that already carry their own hand-over button (it sends the live
 * values with it), so the shell adds its plain banner only to the others.
 * Pure data and two lookups: no DOM, safe to load in tests.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const LIST = [
    { id: "fcs-viewer", title: "Flow Cytometry Suite", ready: true,
      members: ["flow-panel", "flow-cytometry-mfi"], own: ["flow-panel", "flow-cytometry-mfi"] },
    { id: "plasmid-editor", title: "Plasmid & Cloning Suite", ready: true,
      members: ["plasmid-map", "restriction", "cloning-sim", "primer-designer", "gibson", "ab1-viewer", "ligation"],
      own: ["plasmid-map", "restriction", "cloning-sim", "primer-designer", "gibson", "ab1-viewer"] },
    { id: "wb-gel-workbench", title: "Western Blot & Gel Suite", ready: true,
      members: ["protein-wb", "gel-densitometry", "barplot"], own: [] },
    { id: "assay-plate-workbench", title: "96-Well Assay & IC50 Suite", ready: true,
      members: ["plate-map-designer", "doseresponse"], own: [] },
  ];

  /** The suite a standalone tool belongs to ({id, title, ready, own}), or null. */
  function suiteOf(toolId) {
    return LIST.find((s) => s.ready && s.members.indexOf(toolId) >= 0) || null;
  }
  /** True when the tool shows its own hand-over button, so the shell banner would only repeat it. */
  function hasOwnHandoff(toolId) {
    const s = suiteOf(toolId);
    return !!(s && s.own.indexOf(toolId) >= 0);
  }

  /** Entry calculator -> the deeper workbench it naturally leads into (inline "Next step" link). */
  const NEXT = {
    "nucleic-acid": [["pcr-mix", "PCR master mix"], ["protocol-builder", "Bench Sheet"]],
    "primer-resuspension": [["oligo", "Primer & oligo"]],
    "buffers": [["protocol-builder", "Bench Sheet"]],
  };

  XK.workbenches = { list: LIST, NEXT, suiteOf, hasOwnHandoff, LABEL: "Open in Full Workbench \u2192" };
})(typeof globalThis !== "undefined" ? globalThis : this);
