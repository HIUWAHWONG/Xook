/* Interactive tour engine: state persistence, progress labels, track shape, wiring and wording. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

globalThis.XK = globalThis.XK || {};
const T = require("../js/components/xook-tour.js");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("two tracks with 6 and 4 steps", () => {
  assert.strictEqual(T.trackById("quick").steps.length, 6);
  assert.strictEqual(T.trackById("advanced").steps.length, 4);
  for (const tr of T.TRACKS) for (const s of tr.steps) assert.ok(s.id && s.title && s.text && s.targets.length, tr.id + "/" + s.id);
});

test("state round-trips through storage under xook_tour_state", () => {
  const mem = {}; const storage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
  const st = T.loadState(storage);
  T.setStep(st, "quick", 3); assert.ok(T.saveState(st, storage));
  assert.ok("xook_tour_state" in mem);
  const back = T.loadState(storage);
  assert.strictEqual(back.tracks.quick.step, 3);
  assert.strictEqual(T.progressLabel(back, "quick"), "Step 4 of 6");
  T.finish(back, "advanced");
  assert.strictEqual(T.progressLabel(back, "advanced"), "Completed");
  assert.strictEqual(T.progressLabel(T.blank(), "quick"), "Not started");
});

test("corrupt or out-of-range stored state falls back to defaults", () => {
  for (const raw of ["not json", "null", '{"tracks":5}', '{"tracks":{"quick":{"step":99,"done":"yes"}}}']) {
    const s = T.parseState(raw);
    assert.strictEqual(s.tracks.quick.step, 0); assert.strictEqual(s.tracks.quick.done, false);
  }
  const throwing = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.strictEqual(T.loadState(throwing).tracks.advanced.step, 0);
  assert.strictEqual(T.saveState(T.blank(), throwing), false);
});

test("tour is wired into the build, the top bar and the changelog", () => {
  assert.match(read("scripts/page-template.html"), /css\/xook-tour\.css/);
  assert.match(read("scripts/build-pages.mjs"), /css\/xook-tour\.css/);
  assert.match(read("js/app.js"), /XK\.tour\.mount\(\)/);
  assert.match(read("CHANGELOG.md"), /^- \[Guides &amp; Tours\]/m);
});

test("tour files use English text, no emoji and no innerHTML +=", () => {
  for (const f of ["js/components/xook-tour.js", "css/xook-tour.css"]) {
    const src = read(f);
    assert.ok(!/[^\x00-\x7F]/.test(src.replace(/\\u[0-9a-f]{4}/gi, "")), f + " has non-ASCII text");
    assert.ok(!/innerHTML\s*\+=/.test(src));
  }
});

test("label footer carries storage and initials", () => {
  require("../js/components/label-print.js");
  const LP = globalThis.XK.labelPrint;
  assert.strictEqual(LP.footText({ storage: "4 C", initials: "ab" }), "Store 4 C | AB");
  assert.strictEqual(LP.footText({}), "");
  assert.strictEqual(LP.model("Tris", [], "2.25x1.25", "2026-12-31", { storage: "-20 C" }).foot, "Store -20 C");
});
