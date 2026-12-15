/* Today's Bench Log: the storage limits, the filing by date and the Markdown handed to an ELN.
 *
 * The module is loaded the way a browser loads it - the real wrapper against a stand-in global -
 * so one that hangs itself off the wrong object fails here. There is no localStorage in node, so
 * the memory fallback is what is exercised; a stub localStorage covers the persistence path.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const SRC = fs.readFileSync(path.join(__dirname, "..", "js/lib/bench-log.js"), "utf8");
function load(extra) {
  const root = Object.assign({}, extra);
  // The module reads the bare name `localStorage`, so the stub is passed as a parameter of that name.
  new Function("globalThis", "localStorage", SRC)(root, root.localStorage);
  assert.ok(root.XK && root.XK.benchLog, "the module must attach itself to root.XK");
  return root.XK.benchLog;
}
const L = load();
const at = (s) => new Date(s); // local time: "2026-03-05T14:05:00"
const sample = (over) => Object.assign({
  tool: "Dilution Calculator", toolId: "dilution",
  inputs: [{ label: "Stock concentration", value: "100", unit: "µM" }, { label: "Final volume", value: "50", unit: "µL" }],
  result: { label: "Stock to add", value: "5 µL" },
  rows: [["Diluent", "45 µL"]],
  formula: "C1V1 = C2V2",
  warnings: ["Stock to add is below 1 µL"],
}, over);

test("an entry is filed under its local calendar date, not the UTC one", () => {
  L.clearAll();
  const r = L.add(sample(), at("2026-03-05T23:58:00"));
  assert.ok(r.ok);
  assert.strictEqual(r.date, "2026-03-05");
  assert.strictEqual(r.entry.time, "23:58");
  assert.deepStrictEqual(L.dates(), ["2026-03-05"]);
  assert.strictEqual(L.count("2026-03-05"), 1);
  assert.strictEqual(L.count("2026-03-06"), 0);
  assert.strictEqual(L.dateKey(at("2026-01-02T00:00:00")), "2026-01-02", "month and day are zero-padded");
});

test("entries keep their order and carry units, formula, result and warnings", () => {
  L.clearAll();
  L.add(sample({ tool: "First" }), at("2026-03-05T09:00:00"));
  L.add(sample({ tool: "Second" }), at("2026-03-05T10:30:00"));
  const day = L.get("2026-03-05");
  assert.deepStrictEqual(day.map((e) => e.tool), ["First", "Second"]);
  assert.strictEqual(day[0].inputs[0].unit, "µM");
  assert.strictEqual(day[0].formula, "C1V1 = C2V2");
  assert.deepStrictEqual(day[0].warnings, ["Stock to add is below 1 µL"]);
  assert.notStrictEqual(day[0].id, day[1].id);
});

test("a day holds fifty entries and refuses the fifty-first instead of dropping one", () => {
  L.clearAll();
  assert.strictEqual(L.MAX_PER_DAY, 50);
  for (let i = 0; i < 50; i++) assert.ok(L.add(sample({ tool: "T" + i }), at("2026-03-05T08:00:00")).ok);
  const r = L.add(sample({ tool: "extra" }), at("2026-03-05T20:00:00"));
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /full/);
  assert.strictEqual(L.count("2026-03-05"), 50);
  assert.strictEqual(L.get("2026-03-05")[0].tool, "T0", "the oldest entry is still there");
  assert.ok(L.add(sample(), at("2026-03-06T08:00:00")).ok, "the next day starts empty");
});

test("only the last seven days are kept", () => {
  L.clearAll();
  for (let d = 1; d <= 9; d++) L.add(sample(), at("2026-03-0" + d + "T12:00:00"));
  const kept = L.dates();
  assert.strictEqual(kept.length, 7);
  assert.strictEqual(kept[0], "2026-03-09", "newest first");
  assert.strictEqual(kept[6], "2026-03-03");
  assert.strictEqual(L.count("2026-03-01"), 0);
});

test("an entry with nothing in it is refused", () => {
  L.clearAll();
  const r = L.add({ tool: "Empty" }, at("2026-03-05T09:00:00"));
  assert.strictEqual(r.ok, false);
  assert.strictEqual(L.dates().length, 0);
});

test("one entry can be deleted, and a day can be cleared", () => {
  L.clearAll();
  const a = L.add(sample({ tool: "A" }), at("2026-03-05T09:00:00")).entry;
  L.add(sample({ tool: "B" }), at("2026-03-05T09:05:00"));
  L.add(sample({ tool: "C" }), at("2026-03-04T09:05:00"));
  assert.strictEqual(L.remove("2026-03-05", a.id), true);
  assert.strictEqual(L.remove("2026-03-05", a.id), false, "already gone");
  assert.deepStrictEqual(L.get("2026-03-05").map((e) => e.tool), ["B"]);
  assert.strictEqual(L.clearDay("2026-03-05"), true);
  assert.deepStrictEqual(L.dates(), ["2026-03-04"], "other days are untouched");
});

test("change listeners hear about every write", () => {
  L.clearAll();
  let n = 0;
  const off = L.onChange(() => n++);
  L.add(sample(), at("2026-03-05T09:00:00"));
  L.clearDay("2026-03-05");
  off();
  L.add(sample(), at("2026-03-05T09:00:00"));
  assert.strictEqual(n, 2);
});

test("Markdown has a dated title, a timed heading per entry and structured blocks", () => {
  L.clearAll();
  L.add(sample(), at("2026-03-05T14:05:00"));
  const md = L.toMarkdown("2026-03-05");
  assert.match(md, /^# Bench log - 2026-03-05\n/);
  assert.match(md, /1 entry/);
  assert.match(md, /### 14:05 - Dilution Calculator/);
  assert.match(md, /\*\*Inputs\*\*\n\n- Stock concentration: 100 µM\n- Final volume: 50 µL/);
  assert.match(md, /\*\*Result\*\*\n\n- Stock to add: \*\*5 µL\*\*\n- Diluent: 45 µL/);
  assert.match(md, /\*\*Formula\*\*\n\n`C1V1 = C2V2`/);
  assert.match(md, /\*\*Bench warnings\*\*\n\n> Stock to add is below 1 µL/);
  assert.ok(md.endsWith("\n") && !md.endsWith("\n\n"), "one trailing newline");
});

test("Markdown escapes characters that would be read as formatting, and keeps backticks out of the formula span", () => {
  L.clearAll();
  L.add(sample({ tool: "A*B_C", formula: "x = `y`", inputs: [{ label: "a|b", value: "1", unit: "" }] }), at("2026-03-05T09:00:00"));
  const md = L.toMarkdown("2026-03-05");
  assert.match(md, /A\\\*B\\_C/);
  assert.match(md, /a\\\|b: 1/);
  assert.match(md, /`x = 'y'`/);
});

test("an empty day gives a valid document that says so", () => {
  const md = L.toMarkdown("2026-01-01", []);
  assert.match(md, /^# Bench log - 2026-01-01/);
  assert.match(md, /0 entries/);
  assert.match(md, /_No entries\._/);
});

test("with a real localStorage the log persists, and a corrupt value does not break it", () => {
  const store = {};
  const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const A = load({ localStorage: ls });
  A.add(sample(), at("2026-03-05T09:00:00"));
  assert.ok(store["xk.benchlog"], "written under its key");
  const B = load({ localStorage: ls });
  assert.strictEqual(B.count("2026-03-05"), 1, "a second load sees the same log");
  store["xk.benchlog"] = "{not json";
  const C = load({ localStorage: ls });
  assert.deepStrictEqual(C.dates(), []);
  assert.ok(C.add(sample(), at("2026-03-05T09:00:00")).ok);
});

test("oversized or malformed stored data is trimmed on read", () => {
  const big = {};
  for (let d = 1; d <= 10; d++) big["2026-02-" + (d < 10 ? "0" : "") + d] = [{ id: "x" + d, time: "09:00", tool: "T", inputs: [], rows: [], warnings: [] }];
  big["junk"] = [{}];
  big["2026-02-11"] = Array.from({ length: 80 }, (_, i) => ({ id: "n" + i, time: "09:00", tool: "T", inputs: [], rows: [], warnings: [] }));
  const store = { "xk.benchlog": JSON.stringify(big) };
  const A = load({ localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } } });
  assert.strictEqual(A.dates().length, 7);
  assert.strictEqual(A.count("2026-02-11"), 50);
  assert.ok(!A.dates().includes("junk"));
});
