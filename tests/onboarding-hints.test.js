/* The one-time result tip: it shows until it is closed or a named feature is used, then never again. */
const test = require("node:test");
const assert = require("node:assert");
require("../js/lib/onboarding.js");
const O = globalThis.XK.onboarding;

const memoryStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test("the tip shows on a fresh device", () => {
  assert.strictEqual(O.hintVisible(memoryStore()), true);
});

test("closing the tip hides it for good, across page loads", () => {
  const store = memoryStore();
  O.dismissHint(store);
  assert.strictEqual(O.hintVisible(store), false);
  assert.strictEqual(O.hintVisible(store), false);
});

test("a broken storage never throws and never blocks the tip logic", () => {
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("full"); } };
  assert.doesNotThrow(() => O.dismissHint(broken));
  assert.strictEqual(O.hintVisible(broken), true);
});

test("only the named features count as use", () => {
  const hit = (sel) => ({ closest: (s) => (s.split(",").map((x) => x.trim()).includes(sel) ? {} : null) });
  assert.ok(O.isFeatureControl(hit(".methods-btn")));
  assert.ok(O.isFeatureControl(hit("[data-hint-feature]")));
  assert.ok(O.isFeatureControl(hit(".pipe-send button")));
  assert.ok(!O.isFeatureControl(hit(".other")));
  assert.ok(!O.isFeatureControl(null));
});

test("the workflow chains link to the three starting tools", () => {
  assert.deepStrictEqual(O.CHAINS.map((c) => c.href), ["#/crispr", "#/plate-reader-parser", "#/qpcr-plate"]);
});

test("the shortcut badge follows the platform, and What's New keeps the newest three", () => {
  assert.strictEqual(O.shortcutLabel({ platform: "MacIntel" }), "⌘K");
  assert.strictEqual(O.shortcutLabel({ platform: "Win32" }), "Ctrl+K");
  const list = [1, 2, 3, 4].map((n) => ({ title: "t" + n, href: "#/x" + n }));
  assert.deepStrictEqual(O.recentUpdates(list, 3).map((u) => u.title), ["t1", "t2", "t3"]);
});
