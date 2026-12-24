const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
globalThis.XK = globalThis.XK || {};
const M = require("../js/lib/methods-cite.js");

// Tools that carry a Copy Methods button, with the one that was added in each release kept in the list.
const TOOLS = ["qpcr", "qpcr-plate", "doseresponse", "fcs-viewer", "protein-wb", "gel-densitometry", "blot-composer", "cloning-sim", "gibson", "ligation",
  "pcr-mix", "restriction", "flow-cytometry-mfi", "flow-panel", "stdcurve", "enzyme-kinetics", "plate-reader-analyzer"];

test("every listed tool offers Copy Methods and cites only known references", () => {
  for (const id of TOOLS) {
    const src = fs.readFileSync(__dirname + "/../js/tools/" + id + ".js", "utf8");
    assert.ok(/methodsCite\.(row|build|button)|methods:/.test(src), id + " has no Copy Methods");
    for (const m of src.matchAll(/cite\(([^)]*)\)/g)) {
      for (const k of m[1].match(/"([a-z0-9]+)"/g) || []) assert.ok(M.REFS[k.slice(1, -1)], id + " cites unknown " + k);
    }
  }
});

test("a built paragraph numbers its references and ends with the software line", () => {
  const t = M.build((cite) => ["Primers were designed " + cite("gibson", "santalucia") + "."], { version: "9.9.9" });
  assert.match(t, /\(Gibson et al\., 2009; SantaLucia, 1998\)/);
  assert.match(t, /References\n1\. Gibson[\s\S]*\n2\. SantaLucia[\s\S]*\n3\. Huang, X\. Xook/);
  assert.match(t, /xook\.uk/);
});

test("Methods text names facts Xook cannot know in square brackets", () => {
  for (const id of ["protein-wb", "ligation", "pcr-mix", "restriction", "gibson", "stdcurve", "flow-panel"]) {
    const src = fs.readFileSync(__dirname + "/../js/tools/" + id + ".js", "utf8");
    assert.ok(/\[[a-z][^\]]{4,}\]/.test(src.slice(src.indexOf("methodsCite.build"))), id);
  }
});
