/* Onboarding data: workflow chains, shortcut badge and the What's New list. */
const test = require("node:test");
const assert = require("node:assert");
require("../js/lib/onboarding.js");
const O = globalThis.XK.onboarding;

test("the workflow chains link to the three starting tools", () => {
  assert.deepStrictEqual(O.CHAINS.map((c) => c.href), ["#/crispr", "#/plate-reader-analyzer", "#/qpcr-plate"]);
});

test("the shortcut badge follows the platform, and What's New keeps the newest three", () => {
  assert.strictEqual(O.shortcutLabel({ platform: "MacIntel" }), "⌘K");
  assert.strictEqual(O.shortcutLabel({ platform: "Win32" }), "Ctrl+K");
  const list = [1, 2, 3, 4].map((n) => ({ title: "t" + n, href: "#/x" + n }));
  assert.deepStrictEqual(O.recentUpdates(list, 3).map((u) => u.title), ["t1", "t2", "t3"]);
});
