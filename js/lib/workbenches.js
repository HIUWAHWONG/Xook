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

  /** Two-line workflow preview and the suite tab to open, per standalone tool (a missing entry falls back to a generic preview). */
  const LAUNCH = {
    "cloning-sim": { lines: ["Rehearse the assembly here, then edit, annotate and verify junctions on one map.", "Simulator \u2192 Clone wizard \u2192 virtual digest and gel."], focus: { side: "clone", wizard: "ligation" } },
    gibson: { lines: ["Design the overlapping primers here, then assemble and annotate the construct.", "Primers \u2192 Gibson wizard \u2192 junction check."], focus: { side: "clone", wizard: "gibson" } },
    ligation: { lines: ["Plan the vector : insert ratio here, then ligate the real fragments.", "Digest \u2192 pick fragments \u2192 sticky-end ligation."], focus: { side: "clone", wizard: "ligation" } },
    restriction: { lines: ["Map the cut sites here, then keep editing the same sequence.", "Digest \u2192 virtual gel \u2192 clone."], focus: { side: "digest" } },
    "plasmid-map": { lines: ["Annotate the map here, then edit bases and features in place.", "Map \u2192 features \u2192 digest and clone."], focus: { side: "features" } },
    "primer-designer": { lines: ["Pick primer pairs here, then check them against the whole construct.", "Primers \u2192 amplicon \u2192 clone."], focus: { side: "primers" } },
    "ab1-viewer": { lines: ["Read the trace here, then align it against your reference.", "Trace \u2192 consensus \u2192 Sanger check."], focus: { side: "sanger" } },
  };
  /** The launch card for a standalone tool that also lives in a suite: eyebrow, two preview lines, one primary button. `open` runs on click. */
  function launchCard(h, toolId, open, note) {
    const suite = suiteOf(toolId);
    if (!h || !suite) return null;
    const L = LAUNCH[toolId] || { lines: ["Carry these inputs into the full " + suite.title + ".", "Chain the next steps without re-entering data."] };
    const btn = h("a", { class: "btn btn-primary launch-card-cta", href: "#/" + suite.id }, "Open in Full Workbench \u2192");
    btn.addEventListener("click", (e) => { e.preventDefault(); open(suite); });
    return h("section", { class: "launch-card", "aria-label": "Open in the " + suite.title },
      h("div", { class: "launch-card-text" },
        h("div", { class: "launch-card-eyebrow" }, "Part of the " + suite.title),
        h("p", { class: "launch-card-line" }, note || L.lines[0]),
        h("p", { class: "launch-card-line launch-card-flow" }, L.lines[1])),
      btn);
  }
  /** The suite tab a tool maps to (payload `focus`), or null. */
  const focusOf = (toolId) => (LAUNCH[toolId] && LAUNCH[toolId].focus) || null;

  XK.workbenches = { list: LIST, NEXT, suiteOf, hasOwnHandoff, launchCard, focusOf, LABEL: "Open in Full Workbench \u2192" };
})(typeof globalThis !== "undefined" ? globalThis : this);
