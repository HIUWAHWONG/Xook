/* Bench Mode: how a result becomes a list of actions, and what counts as a waiting step.
 *
 * The overlay itself is driven in the browser by tests/edges.mjs. What is pinned here is the part
 * that decides what the person will be shown: a tool whose result changes shape must not silently
 * produce an empty or nonsensical protocol.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const root = {};
new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/bench-mode.js"), "utf8"))(root);
assert.ok(root.XK && root.XK.benchMode, "the module must attach itself to root.XK");
const B = root.XK.benchMode;

test("a master mix table becomes one card per component, at master-mix volume", () => {
  // The shape js/tools/pcr-mix.js produces: the last column is what is actually pipetted.
  const steps = B.steps({
    primary: { label: "Mix per tube", value: "23 µL" },
    table: { head: ["Component", "Per reaction", "Master mix"], rows: [
      ["2x master mix", "12.5 µL", "137.5 µL"],
      ["Forward primer", "1 µL", "11 µL"],
      ["Water", "9.5 µL", "104.5 µL"],
      ["Total", "23 µL", "253 µL"],
    ] },
  });
  // The total is the sum of the three above it, not a fourth thing to pipette into the tube.
  assert.strictEqual(steps.length, 3);
  assert.strictEqual(steps[0].text, "137.5 µL — 2x master mix", "the amount leads, because that is what is read first");
  assert.strictEqual(steps[2].text, "104.5 µL — Water");
  assert.ok(steps.every((s) => s.seconds === null), "nothing here is a wait");
});

test("a recipe's rows become weighing steps", () => {
  // js/tools/buffers.js returns rows, not a table.
  const steps = B.steps({ primary: { label: "10X TBE", value: "1 L" },
    rows: [["Tris base", "108 g"], ["Boric acid", "55 g"], ["0.5M EDTA pH 8.0", "40 mL"]] });
  assert.deepStrictEqual(steps.map((s) => s.text),
    ["108 g — Tris base", "55 g — Boric acid", "40 mL — 0.5M EDTA pH 8.0"]);
});

test("a tool that writes its own protocol wins over anything derived", () => {
  const steps = B.steps({
    bench: ["Thaw the enzyme on ice", "Incubate at 37 °C for 60 min"],
    rows: [["ignored", "1 µL"]],
    table: { head: ["a", "b"], rows: [["also", "ignored"]] },
  });
  assert.deepStrictEqual(steps.map((s) => s.text), ["Thaw the enzyme on ice", "Incubate at 37 °C for 60 min"]);
  assert.strictEqual(steps[1].seconds, 3600);
});

test("numbered steps are used before a table", () => {
  const steps = B.steps({ steps: ["Dissolve in 80% of the volume", "Adjust to pH 8.0"],
    table: { head: ["x"], rows: [["unused"]] } });
  assert.deepStrictEqual(steps.map((s) => s.text), ["Dissolve in 80% of the volume", "Adjust to pH 8.0"]);
});

test("empty and malformed results produce no protocol rather than empty cards", () => {
  for (const r of [null, undefined, {}, { primary: { label: "x", value: "1 µL" } }, { rows: [] }, { table: { head: [], rows: [] } }]) {
    assert.deepStrictEqual(B.steps(r), [], JSON.stringify(r) + " is not a protocol");
  }
  // A row with nothing in it is dropped, not turned into a blank card.
  assert.deepStrictEqual(B.steps({ rows: [["", ""], ["Tris", "10 g"]] }).map((s) => s.text), ["10 g — Tris"]);
});

test("a waiting step offers a timer and a pipetting step does not", () => {
  assert.strictEqual(B.parseTimer("Incubate at 37 °C for 30 min"), 1800);
  assert.strictEqual(B.parseTimer("Spin 10000 × g for 5 min"), 300);
  assert.strictEqual(B.parseTimer("Denature 30 s"), 30);
  assert.strictEqual(B.parseTimer("Transfer for 1 h"), 3600);
  assert.strictEqual(B.parseTimer("Stand 15-20 min"), 900, "a range starts the shorter clock");
  assert.strictEqual(B.parseTimer("Stand 15–20 minutes"), 900, "including an en dash");
  // Quantities are not times, however they are written.
  assert.strictEqual(B.parseTimer("137.5 µL — 2x master mix"), null);
  assert.strictEqual(B.parseTimer("Add 5 µL of 1 M Tris"), null);
  assert.strictEqual(B.parseTimer("108 g — Tris base"), null);
  // Nobody stands at the bench watching an overnight countdown.
  assert.strictEqual(B.parseTimer("Incubate overnight"), null);
  assert.strictEqual(B.parseTimer("Leave for 16 h"), null, "past six hours there is no point");
  assert.strictEqual(B.parseTimer("Block for 1 hour at room temperature"), 3600);
});

test("the clock reads the way it is read at arm's length", () => {
  assert.strictEqual(B.clock(900), "15:00");
  assert.strictEqual(B.clock(65), "1:05");
  assert.strictEqual(B.clock(0), "0:00");
  assert.strictEqual(B.clock(-3), "0:00", "a finished timer never shows a negative");
  assert.strictEqual(B.clock(3600), "1:00:00");
});

test("the button appears only for the tools whose answer is a protocol, and only when there is one", () => {
  assert.deepStrictEqual(B.TOOLS, ["buffers", "serial-dilution", "pcr-mix", "transfection-mix", "lab-flow"]);
  const protocol = { rows: [["Tris", "10 g"], ["NaCl", "5 g"]] };
  // Not a browser: building the element needs XK.ui, so what is pinned here is the gate in front of it.
  assert.strictEqual(B.button(protocol, { toolId: "molarity" }), null, "a single-answer tool gets no button");
  assert.strictEqual(B.button({ rows: [["Tris", "10 g"]] }, { toolId: "buffers" }), null, "one line is not a protocol");
  assert.strictEqual(B.button({}, { toolId: "buffers" }), null, "nothing to walk through");
});

test("parseCommand maps spoken phrases to timers, navigation, checks and notes", () => {
  const M = require("../js/lib/bench-mode.js");
  assert.deepEqual(M.parseCommand("timer 5 minutes"), { type: "timer", seconds: 300 });
  assert.deepEqual(M.parseCommand("Set 30 min timer."), { type: "timer", seconds: 1800 });
  assert.deepEqual(M.parseCommand("start a ten second timer"), { type: "timer", seconds: 10 });
  assert.deepEqual(M.parseCommand("two hour timer"), { type: "timer", seconds: 7200 });
  assert.deepEqual(M.parseCommand("next step"), { type: "next" });
  assert.deepEqual(M.parseCommand("Previous step"), { type: "prev" });
  assert.deepEqual(M.parseCommand("check"), { type: "check" });
  assert.deepEqual(M.parseCommand("Tube 2 had slight bubbles, spun down"), { type: "note", text: "Tube 2 had slight bubbles, spun down" });
  assert.equal(M.parseCommand("  "), null);
});

test("elapsed-time text and the run summary", () => {
  const M = require("../js/lib/bench-mode.js");
  assert.equal(M.ago(20000), "just now");
  assert.equal(M.ago(14 * 60000 + 5000), "14m ago");
  assert.equal(M.ago(65 * 60000), "1h 5m ago");
  const at = new Date(2026, 11, 29, 14, 32).getTime();
  const t = M.runText("PCR", [{ text: "Add water" }, { text: "Mix" }], [{ at, tags: ["On ice"], notes: [{ at, text: "bubbles" }] }, { at: 0, tags: [], notes: [] }]);
  assert.match(t, /^PCR - 1 of 2 steps completed/);
  assert.match(t, /1\. Add water \[14:32; On ice; note 14:32: bubbles\]/);
  assert.match(t, /2\. Mix \[not done\]/);
});
