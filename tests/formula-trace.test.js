// The white-box formula trace: every reference key a tool names must exist, carry a DOI that points at doi.org,
// and the trust strip must only make claims the repository backs.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const g = {};
new Function("globalThis", read("js/lib/methods-cite.js"))(g);
const REFS = g.XK.methodsCite.REFS;

const TOOLS = {
  "js/tools/oligo.js": ["santalucia"],
  "js/tools/qpcr.js": ["livak", "pfaffl", "bustin2009"],
};

test("every reference key used by a formula trace exists and has a DOI", () => {
  for (const [file, keys] of Object.entries(TOOLS)) {
    const src = read(file);
    for (const k of keys) {
      assert.ok(src.includes('"' + k + '"'), file + " should name " + k);
      assert.ok(REFS[k] && /^10\.\d{4,9}\/\S+$/.test(REFS[k].doi), k + " needs a DOI");
    }
  }
});

test("the six flagship calculators pass an equation and a reference or basis to the result card", () => {
  for (const f of ["js/lib/panel-dilution.js", "js/lib/panel-molarity.js", "js/lib/panel-serial-dilution.js", "js/tools/pcr-mix.js",
    "js/tools/buffer-ph.js", "js/tools/centrifuge.js", "js/tools/oligo.js"]) {
    const src = read(f);
    assert.match(src, /equation:/, f + " lacks an equation");
    assert.match(src, /basis:|refs:/, f + " lacks a basis or reference");
  }
  assert.match(read("js/tools/qpcr.js"), /equation:[\s\S]*refs:/);
});

test("the trace renders DOI links from XK.methodsCite.REFS and never cites a definition", () => {
  const ui = read("js/ui.js");
  assert.match(ui, /https:\/\/doi\.org\//);
  assert.match(ui, /formula-trace-head/);
  // A basis-only trace must not print a DOI.
  assert.doesNotMatch(read("js/lib/panel-dilution.js"), /refs:/);
});

test("the trust strip links the repository and states the licence that LICENSE carries", () => {
  assert.match(read("LICENSE"), /^MIT License/);
  const s = read("js/lib/trust-strip.js");
  assert.match(s, /github\.com\/HIUWAHWONG\/Xook/);
  assert.match(s, /MIT License/);
  assert.match(s, /scientific-benchmarks\.test\.mjs/);
  assert.ok(fs.existsSync(path.join(ROOT, "tests/scientific-benchmarks.test.mjs")));
  assert.match(read("index.html"), /js\/lib\/trust-strip\.js/);
});

test("the validation notes name the tests that back them", () => {
  const bc = {};
  new Function("globalThis", read("js/lib/bench-cards.js"))(bc);
  for (const id of ["qpcr", "oligo", "fcs-viewer"]) {
    const v = bc.XK.benchCards.DATA[id].validation;
    assert.ok(v && v.length >= 2, id + " needs a validation note");
    assert.match(v.join(" "), /tests\//);
    assert.match(v.join(" "), /Not claimed|No files from/);
  }
});
