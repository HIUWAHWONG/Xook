/* The Venn tool must render without throwing. Its export bar asks for the figure while the
   page is being built, before the first draw(), so the figure getter has to cope with "none yet". */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
require("./helpers/fake-dom.js").install();

/** A permissive stand-in for a DOM node: it records children and ignores everything else. */
function stubNode() {
  const n = { children: [], classList: { toggle() {}, add() {}, remove() {} }, style: {}, value: "", textContent: "", innerHTML: "" };
  n.append = (...c) => { n.children.push(...c); };
  n.appendChild = (c) => { n.children.push(c); return c; };
  n.addEventListener = () => {};
  n.querySelector = () => stubNode();
  return n;
}

test("venn renders its first view when the export bar reads the figure at construction", () => {
  const calls = [];
  const XK = {
    ui: { h: () => stubNode(), segmented: () => ({ el: stubNode() }) },
    store: (id, d) => ({ data: d, touch() {} }),
    consumePipe: () => null,
    benchAlerts: () => null,
    formulaBar: () => null,
    sets: require("../js/lib/sets.js"),
    plot: { PALETTES: { muted: ["#4e79a7", "#f28e2b", "#59a14f"] } },
    figui: {
      field: () => stubNode(), select: () => stubNode(), checkbox: () => stubNode(),
      // Like the real bar, read the figure straight away to draw the preflight pill.
      exportBar: (getSVG) => { calls.push(getSVG()); return stubNode(); },
    },
    registerTool: (def) => { XK.tool = def; },
  };
  const ctx = { window: { XK }, document: globalThis.document, console };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "js/tools/venn.js"), "utf8"), ctx);
  assert.ok(XK.tool, "venn registers itself");
  assert.doesNotThrow(() => XK.tool.render(stubNode()));
  assert.strictEqual(calls[0], null, "no figure exists before the first draw");
});
