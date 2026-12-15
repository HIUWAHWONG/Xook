/* Storage keys written under the old LabKeeper prefix are copied to the Xook prefix once. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "js", "lib", "legacy-keys.js"), "utf8");
function load() { const sb = {}; sb.globalThis = sb; vm.createContext(sb); vm.runInContext(src, sb); return sb.XK.legacyKeys; }
function fakeStorage(obj) {
  const m = new Map(Object.entries(obj));
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), dump: () => Object.fromEntries(m) };
}

test("lk. and lk- keys are copied to xk. and xk-, and the old ones stay", () => {
  const s = fakeStorage({ "lk.favorites": "[\"dilution\"]", "lk-visits": "{\"n\":3}", "other": "x" });
  assert.strictEqual(load().migrate(s), 2);
  assert.deepStrictEqual(s.dump(), { "lk.favorites": "[\"dilution\"]", "lk-visits": "{\"n\":3}", other: "x",
    "xk.favorites": "[\"dilution\"]", "xk-visits": "{\"n\":3}" });
});

test("a key that already exists under the new prefix is never overwritten", () => {
  const s = fakeStorage({ "lk.recent": "old", "xk.recent": "new" });
  assert.strictEqual(load().migrate(s), 0);
  assert.strictEqual(s.getItem("xk.recent"), "new");
});

test("a missing or throwing storage is tolerated", () => {
  assert.strictEqual(load().migrate(null), 0);
  const bad = { get length() { throw new Error("blocked"); } };
  assert.strictEqual(load().migrate(bad), 0);
});
