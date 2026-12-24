"use strict";
// Phase 1 navigation: four disciplines, the workbenches section, the Solution & Dilution Suite and its aliases.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

function loadManifest() {
  const sandbox = {}; sandbox.globalThis = sandbox; sandbox.window = sandbox;
  new Function("globalThis", "window", read("js/tools-manifest.js"))(sandbox, sandbox);
  return sandbox.XK;
}
const GROUPS = ["Flow & Single-Cell", "Cloning & Sequences", "Solutions & Cell Culture", "Proteins, Assays & Plots"];

test("every tool lands in exactly one of the four discipline groups", () => {
  const X = loadManifest();
  for (const t of X.toolManifest) assert.ok(GROUPS.includes(t.category), t.id + " is in " + t.category);
  for (const g of GROUPS) assert.ok(X.toolManifest.some((t) => t.category === g), g + " is empty");
  const app = read("js/app.js");
  for (const g of GROUPS) assert.ok(app.includes('"' + g + '"'), g + " is not a category in the shell");
  assert.ok(!/name: "(Solutions & buffers|Cloning & PCR|Sequences|DNA, RNA & protein|Cell culture & bench|Data & plots|Lab management|Simulations & workflows)"/.test(app));
});

test("the retired mini-tools are tabs of the Solution & Dilution Suite, not tools", () => {
  const X = loadManifest();
  const ids = X.toolManifest.map((t) => t.id);
  assert.ok(ids.includes("solution-dilution"));
  for (const old of ["molarity", "dilution", "serial-dilution"]) {
    assert.ok(!ids.includes(old), old + " must not be a tool");
    assert.ok(String(X.toolAliases[old]).startsWith("solution-dilution"), old + " has no alias");
    const stub = read(old + "-calculator.html");
    assert.match(stub, /http-equiv="refresh"/);
    assert.match(stub, /rel="canonical" href="https:\/\/xook\.uk\/solution-dilution-calculator"/);
    assert.ok(stub.includes("tab=" + (old === "molarity" ? "molarity" : old)), old + " stub keeps the tab");
    assert.ok(!read("sitemap.xml").includes("/" + old + "-calculator<"), old + " is in the sitemap");
  }
  const aliases = JSON.parse(read("seo/aliases.json"));
  assert.strictEqual(aliases["seq-tools"], "sequence-converter");
  const panels = ["js/lib/panel-molarity.js", "js/lib/panel-dilution.js", "js/lib/panel-serial-dilution.js"];
  for (const p of panels) assert.match(read(p), /XK\.registerPanel\(/);
  const suite = read("js/tools/solution-dilution.js");
  for (const tab of ["molarity", "dilution", "serial-dilution"]) assert.ok(suite.includes('id: "' + tab + '"'), tab);
  const page = read("solution-dilution-calculator.html");
  assert.match(page, /Molarity/); assert.match(page, /C1V1|C<sub>1<\/sub>V<sub>1<\/sub>/); assert.match(page, /[Ss]erial dilution/);
});

test("the suite page keeps the molarity, percent and recipe search terms of the three old pages", () => {
  const page = read("solution-dilution-calculator.html");
  for (const term of ["37% w/w HCl", "percentage solution", "serial dilution"]) assert.ok(page.toLowerCase().includes(term.toLowerCase()), term);
  const title = (page.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
  assert.ok(title.length >= 30 && title.length <= 65, title);
});

test("workbenches: four suites, all built; a suite marked not ready would have no page, no route and no sitemap entry", () => {
  global.globalThis.XK = global.globalThis.XK || {};
  delete require.cache[require.resolve("../js/lib/workbenches.js")];
  require("../js/lib/workbenches.js");
  const W = globalThis.XK.workbenches;
  assert.deepStrictEqual(W.list.map((w) => w.title), ["Flow Cytometry Suite", "Plasmid & Cloning Suite", "Western Blot & Gel Suite", "96-Well Assay & IC50 Suite"]);
  assert.deepStrictEqual(W.list.map((w) => w.ready), [true, true, true, true]);
  const X = loadManifest(), ids = X.toolManifest.map((t) => t.id);
  for (const w of W.list.filter((x) => x.ready)) {
    assert.ok(ids.includes(w.id), w.id);
    for (const m of w.members) assert.ok(ids.includes(m), m + " is not a tool");
  }
  const seen = new Set();
  for (const w of W.list) for (const m of w.members) { assert.ok(!seen.has(m), m + " is in two suites"); seen.add(m); }
  for (const w of W.list.filter((x) => !x.ready)) {
    assert.ok(!fs.existsSync(path.join(root, w.id + "-calculator.html")), w.id + " must not have a page yet");
    assert.ok(!read("sitemap.xml").includes(w.id), w.id + " must not be in the sitemap");
    assert.ok(!ids.includes(w.id));
  }
  assert.strictEqual(W.suiteOf("flow-panel").id, "fcs-viewer");
  assert.strictEqual(W.suiteOf("gibson").id, "plasmid-editor");
  assert.strictEqual(W.suiteOf("molarity"), null);
  assert.strictEqual(W.hasOwnHandoff("gibson"), true);
  assert.strictEqual(W.hasOwnHandoff("ligation"), false);
});

test("the sidebar lists Workbenches below Favorites, with In Suite badges and the full-workbench banner", () => {
  const app = read("js/app.js");
  assert.ok(app.indexOf('"Favorites"') < app.indexOf('"Workbenches"'));
  assert.ok(!app.includes('"Raw Instrument Data Parsers"'), "a tool must not appear in two sidebar groups");
  assert.match(app, /"In Suite"/);
  assert.match(app, /Coming soon/);
  assert.match(read("js/lib/workbenches.js"), /Open in Full Workbench/);
  for (const f of ["js/lib/plasmid-edit.js", "js/tools/flow-panel.js", "js/tools/flow-cytometry-mfi.js"]) assert.match(read(f), /Open in Full Workbench/);
  const css = read("css/app.css");
  for (const c of [".suite-badge", ".soon-pill", ".suite-banner", ".sd-tabs"]) assert.ok(css.includes(c), c);
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(read("js/lib/workbenches.js")), "no emoji");
});

test("every manifest tool is in the command palette index and every library the suite needs resolves", () => {
  const X = loadManifest();
  const suite = X.toolManifest.find((t) => t.id === "solution-dilution");
  for (const n of suite.needs) assert.ok(X.libs[n], n + " is not a registered lib");
  for (const n of suite.needs) assert.ok(fs.existsSync(path.join(root, X.libs[n])), X.libs[n]);
  assert.match(read("llms.txt"), /Solution & Dilution Suite/);
  assert.match(read("llms.txt"), /## Flow & Single-Cell/);
});

test("suite roots appear once, in Workbenches only, and no sidebar category repeats a tool URL", () => {
  const X = loadManifest();
  const wb = {}; wb.globalThis = wb;
  new Function("globalThis", read("js/lib/workbenches.js"))(wb);
  const suites = wb.XK.workbenches.list.filter((w) => w.ready).map((w) => w.id);
  assert.deepStrictEqual(suites.slice().sort(), ["assay-plate-workbench", "fcs-viewer", "plasmid-editor", "wb-gel-workbench"]);
  const ids = X.toolManifest.map((t) => t.id);
  for (const s of suites) assert.ok(ids.includes(s), s + " is not a tool");
  // Mirror the shell: Workbenches first, then each discipline group without the suite roots.
  const links = suites.slice();
  for (const g of GROUPS) for (const t of X.toolManifest) if (t.category === g && !suites.includes(t.id)) links.push(t.id);
  assert.strictEqual(new Set(links).size, links.length, "duplicate sidebar link");
  // Members stay in their discipline groups as lightweight tools.
  for (const m of ["flow-panel", "flow-cytometry-mfi", "plasmid-map", "restriction"]) assert.ok(links.includes(m), m + " missing");
  const app = read("js/app.js");
  assert.strictEqual((app.match(/!isSuiteRoot\(t\.id\)/g) || []).length, 3, "all three category lists must skip suite roots");
});
