/* Guided Tour and Quick Manual: step navigation, manual search, registered tools and wording scan. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

globalThis.XK = globalThis.XK || {};
require("../js/lib/guided-tour.js");
require("../js/lib/tour-content.js");
const GT = globalThis.XK.guidedTour, TC = globalThis.XK.tourContent;
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("createTour walks forward and back and stops at the ends", () => {
  const t = GT.createTour([{ title: "a" }, { title: "b" }, { title: "c" }]);
  assert.strictEqual(t.label(), "Step 1/3");
  assert.ok(t.isFirst() && !t.isLast());
  t.back(); assert.strictEqual(t.index, 0);
  t.next(); t.next();
  assert.strictEqual(t.label(), "Step 3/3"); assert.ok(t.isLast());
  t.back(); assert.strictEqual(t.index, 1);
  t.next(); t.next();
  assert.ok(!t.open && t.finished);
});

test("Skip and Esc close without finishing; arrow keys navigate", () => {
  const t = GT.createTour([{}, {}, {}]);
  assert.ok(t.key("ArrowRight")); assert.strictEqual(t.index, 1);
  assert.ok(t.key("ArrowLeft")); assert.strictEqual(t.index, 0);
  assert.ok(!t.key("x"));
  assert.ok(t.key("Escape"));
  assert.ok(!t.open && !t.finished);
  const u = GT.createTour([{}]); u.skip(); assert.ok(!u.open);
  assert.strictEqual(GT.createTour([]).open, false);
});

test("filterManual searches titles, text and shortcut keys", () => {
  const cards = TC.FCS_MANUAL;
  assert.strictEqual(GT.filterManual(cards, "").length, cards.length);
  assert.deepStrictEqual(GT.filterManual(cards, "singlet").map((c) => c.id), ["workflow", "gating"]);
  assert.ok(GT.filterManual(cards, "ctrl+z").some((c) => c.id === "keys"));
  assert.strictEqual(GT.filterManual(cards, "zzzz-none").length, 0);
});

test("the FCS tour has the six requested steps and the manual cards (including the 6.0 modules)", () => {
  const cfg = TC.fcs({});
  assert.deepStrictEqual(cfg.steps.map((s) => s.title), [
    "Load or switch FCS samples", "Switch plot styles and projections", "Apply compensation and asinh scaling",
    "Draw gates with live preview", "Run Cell Cycle, Proliferation and Leiden clustering", "Export figures or send to Stat Test"]);
  assert.deepStrictEqual(cfg.manual.map((c) => c.id), ["workflow", "gating", "styles", "comp", "heatmap", "override", "xookflow", "align", "keys"]);
  assert.ok(cfg.manual.every((c) => /<svg/.test(c.svg)));
});

test("the five other workbenches are registered with steps and manual cards", () => {
  ["stat-test", "survival-analysis", "roc-auc", "gel-densitometry", "qpcr-plate"].forEach((id) => {
    const c = GT.get(id);
    assert.ok(c && c.steps.length >= 4 && c.manual.length >= 3, id);
    c.steps.forEach((s) => assert.ok(s.title && s.text && s.target, id + " step"));
  });
});

test("FCS methods cards carry the requested citations", () => {
  const all = TC.FCS_METHODS.map((c) => c.html).join("\n");
  ["10.1002/cyto.a.20825", "10.1002/0471142956.cy0114s22", "10.1002/cyto.a.22272", "10.1002/cyto.a.20258", "10.1016/j.jim.2004.02.003",
    "10.1002/cyto.a.20333", "10.1083/jcb.60.2.523", "10.1002/cyto.990080101", "10.1002/cyto.a.21010"].forEach((d) => assert.ok(all.includes(d), d));
  assert.ok((all.match(/<svg/g) || []).length >= 3);
});

test("app.js mounts the tour and the viewer registers it", () => {
  assert.match(read("js/app.js"), /XK\.guidedTour\.mount\(t\.id, body\)/);
  assert.match(read("js/tools/fcs-viewer.js"), /guidedTour\.register\("fcs-viewer"/);
});

test("no third-party commercial software names or protected transform names in the new files (biexponential is the neutral term and is allowed)", () => {
  const j = (...p) => p.join("");
  const bad = [j("flow", "jo"), j("fcs ", "express"), j("cyto", "bank"), j("graph", "pad"), j("pri", "sm"), j("sp", "ss"), j("logi", "cle")];
  const re = new RegExp(bad.join("|"), "i");
  ["js/lib/guided-tour.js", "js/lib/tour-content.js", "tests/guided-tour.test.js", "CHANGELOG.md"].forEach((f) => {
    const hit = read(f).match(re);
    assert.ok(!hit, f + " mentions " + (hit && hit[0]));
  });
});
