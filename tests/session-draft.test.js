const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
const SD = require("../js/lib/session-draft.js");

test("draft round trip and age limit", () => {
  const d = SD.snapshot({ "Volume": "5" }, ["a\tb\n1\t2"], 1000);
  assert.strictEqual(SD.save("dose", d), true);
  assert.deepStrictEqual(SD.load("dose", 2000).g, ["a\tb\n1\t2"]);
  assert.strictEqual(SD.load("dose", 1000 + SD.MAX_AGE + 1), null);
  assert.strictEqual(mem["xk.draft.dose"], undefined, "an expired draft is removed");
});

test("an oversized draft is refused so the guard can say it is unsaved", () => {
  const big = SD.snapshot({}, ["x".repeat(SD.MAX_CHARS + 1)]);
  assert.strictEqual(SD.save("big", big), false);
  assert.strictEqual(SD.load("big"), null);
});

test("differs: only a real difference offers the bar", () => {
  const cur = { f: { A: "1" }, g: ["t"] };
  assert.strictEqual(SD.differs(SD.snapshot({ A: "1" }, ["t"]), cur), false);
  assert.strictEqual(SD.differs(SD.snapshot({ A: "2" }, ["t"]), cur), true);
  assert.strictEqual(SD.differs(SD.snapshot({ A: "1" }, ["t\n1"]), cur), true);
  assert.strictEqual(SD.differs(SD.snapshot({ A: "" }, [""]), cur), false, "an empty draft is never offered");
  assert.strictEqual(SD.differs(SD.snapshot({ Gone: "9" }, []), cur), false, "a field the tool no longer has is ignored");
});

test("leave-page guard fires only for unrecoverable edits", () => {
  assert.strictEqual(SD.shouldWarn({ dirty: false, hasFile: true, saved: false }), false, "nothing edited");
  assert.strictEqual(SD.shouldWarn({ dirty: true, hasFile: false, saved: true }), false, "typed values are in the draft");
  assert.strictEqual(SD.shouldWarn({ dirty: true, hasFile: true, saved: true }), true, "a loaded file cannot be restored");
  assert.strictEqual(SD.shouldWarn({ dirty: true, hasFile: false, saved: false }), true, "draft could not be stored");
  assert.strictEqual(SD.shouldWarn(null), false);
});

test("export-like buttons clean the page", () => {
  for (const t of ["Download SVG", "Copy Methods", "+ Save Tube", "Export CSV", "Print Labels (PDF)", "+ Log"]) assert.ok(SD.isExportLabel(t), t);
  assert.ok(!SD.isExportLabel("Add row"));
});

test("shell wiring", () => {
  const app = fs.readFileSync(__dirname + "/../js/app.js", "utf8");
  for (const s of ["Restore Previous Session", "beforeunload", "shouldWarn", "wireDraft"]) assert.ok(app.includes(s), s);
});
