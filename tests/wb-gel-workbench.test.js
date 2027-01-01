"use strict";
// Western Blot & Gel Suite: the shell, its three steps and the hand-over that stays on the page.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
function manifest() {
  const sandbox = {}; sandbox.globalThis = sandbox; sandbox.window = sandbox;
  new Function("globalThis", "window", read("js/tools-manifest.js"))(sandbox, sandbox);
  return sandbox.XK;
}

test("the suite is a tool whose steps are existing tools, with every needed lib registered", () => {
  const X = manifest(), ids = X.toolManifest.map((t) => t.id);
  const suite = X.toolManifest.find((t) => t.id === "wb-gel-workbench");
  assert.ok(suite, "wb-gel-workbench is in the manifest");
  const src = read("js/tools/wb-gel-workbench.js");
  for (const step of ["protein-wb", "gel-densitometry", "barplot"]) {
    assert.ok(ids.includes(step), step);
    assert.ok(src.includes('tool: "' + step + '"'), step + " is a step");
  }
  for (const n of suite.needs) { assert.ok(X.libs[n], n + " is not a registered lib"); assert.ok(fs.existsSync(path.join(root, X.libs[n])), X.libs[n]); }
  assert.ok(fs.existsSync(path.join(root, "wb-gel-workbench-calculator.html")));
  assert.match(read("sitemap.xml"), /wb-gel-workbench-calculator/);
  assert.match(read("llms.txt"), /Western Blot & Gel Suite/);
});

test("the suite is listed as ready and its members point back to it", () => {
  const sandbox = {}; sandbox.globalThis = sandbox;
  new Function("globalThis", read("js/lib/workbenches.js"))(sandbox);
  const W = sandbox.XK.workbenches;
  const s = W.list.find((x) => x.id === "wb-gel-workbench");
  assert.strictEqual(s.ready, true);
  assert.deepStrictEqual(s.members, ["protein-wb", "gel-densitometry", "barplot"]);
  assert.strictEqual(W.suiteOf("barplot").id, "wb-gel-workbench");
  const seo = JSON.parse(read("seo/tools.json"));
  for (const m of ["barplot"]) assert.ok(seo[m].related.includes("wb-gel-workbench"), m + " relates back");
  for (const r of seo["wb-gel-workbench"].related) assert.ok(seo[r], r + " has an entry");
});

test("a hand-over to a tool of another step stays on the page; any other target is left to the route", () => {
  const store = {};
  const g = { XK: {}, document: undefined, sessionStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } }, location: { hash: "" } };
  g.globalThis = g;
  new Function("globalThis", read("js/lib/pipe.js"))(g);
  const pipe = g.XK.pipe;
  let asked = null;
  pipe.intercept = (target) => { asked = target; return target === "barplot"; };
  const kept = pipe.sendTo("barplot", { kind: "x" }, { id: "wb-gel-workbench", title: "Suite" });
  assert.ok(kept);
  assert.strictEqual(asked, "barplot");
  assert.strictEqual(g.location.hash, "", "the route did not change");
  assert.ok(pipe.hasPipe("barplot"), "the packet waits for the step's tool");
  assert.strictEqual(pipe.chainFor("barplot").length, 0, "no breadcrumb for a step on the same page");
  pipe.clear();
  pipe.sendTo("stat-test", { kind: "x" }, { id: "wb-gel-workbench", title: "Suite" });
  assert.strictEqual(g.location.hash, "#/stat-test");
});

test("the shell and suite contain no emoji", () => {
  for (const f of ["js/lib/workflow-suite.js", "js/tools/wb-gel-workbench.js"]) {
    const t = read(f);
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(t), f + " has an emoji");
  }
});
