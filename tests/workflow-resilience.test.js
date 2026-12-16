/* Dirty-matrix cleaning (XK.dataTable.cleanMatrix), the Send to workflow breadcrumb chain (XK.pipe)
 * and the Pin baseline comparison (XK.baseline). All pure logic: no browser needed. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function loadDataTable() {
  const root = { XK: { ui: { h: () => ({}) } } };
  root.globalThis = root;
  for (const f of ["js/lib/grid.js", "js/lib/datatable.js"]) new Function("globalThis", read(f))(root);
  return root.XK.dataTable;
}
function loadPipe() {
  const data = new Map();
  const root = { location: { hash: "" }, sessionStorage: {
    getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) } };
  root.globalThis = root;
  new Function("globalThis", read("js/lib/pipe.js"))(root);
  return { XK: root.XK, root };
}
function loadUi() {
  const root = { requestAnimationFrame: () => {},
    document: { createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {}, classList: { add() {} } }),
      createTextNode: (t) => ({ textContent: String(t) }), addEventListener() {} },
    getComputedStyle: () => ({ getPropertyValue: () => "" }), navigator: { clipboard: null }, Node: function Node() {} };
  root.window = root; root.globalThis = root; root.self = root;
  new Function("globalThis", "window", "document", "navigator", "Node", read("js/ui.js"))(root, root, root.document, root.navigator, root.Node);
  return root.XK;
}
const D = loadDataTable();

// ---------- dirty data ----------

const dirty = () => D.parse([
  "Gene,Ctrl_1,Ctrl_2,Treat_1,Treat_2",
  "TP53,10,12,40,44",
  "MYC,5,6,30,28",
  "TP53,20,22,80,84",      // duplicate with a higher mean: this one wins
  "GAPDH,0,0,0,0",         // all zero
  "ACTB,NA,NaN,null,",     // all missing
  "IL6,3,NA,9,10",         // partly missing
  ",1,2,3,4",              // no identifier
  "VEGFA,7,8,9,10",
].join("\n"));

test("cleanMatrix skips NA, zero and unnamed rows and keeps the best duplicate", () => {
  const c = D.cleanMatrix(dirty(), { missing: "row" });
  assert.deepStrictEqual(c.rows.map((r) => r[0]), ["TP53", "MYC", "VEGFA"]);
  assert.deepStrictEqual(c.rows[0].slice(1), ["20", "22", "80", "84"], "the duplicate with the higher mean is kept");
  assert.deepStrictEqual(c.report, { duplicates: 1, allZero: 2, missingRows: 1, missingCells: 0, unnamed: 1 });
  assert.strictEqual(c.summary,
    "Auto-cleaned: 1 duplicate gene row deduplicated, 2 all-zero/NA rows skipped, 1 row with NA values skipped, 1 row without an ID skipped");
  for (const r of c.rows) for (const v of r.slice(1)) assert.ok(isFinite(Number(v)), "no NaN reaches the maths");
});

test("missing 'cell' mode keeps partly missing rows and only counts their cells", () => {
  const c = D.cleanMatrix(dirty(), { missing: "cell" });
  assert.deepStrictEqual(c.rows.map((r) => r[0]), ["TP53", "MYC", "IL6", "VEGFA"]);
  assert.strictEqual(c.report.missingCells, 1);
  assert.match(c.summary, /1 NA cell ignored/);
  assert.strictEqual(c.rows[2][2], "NA", "the cell is left as pasted for the tool to ignore");
});

test("clean data gives an empty summary, so nothing is shown", () => {
  const c = D.cleanMatrix(D.parse("Gene,A,B,C\nX,1,2,3\nY,4,5,6"), { missing: "row" });
  assert.strictEqual(c.summary, "");
  assert.strictEqual(c.rows.length, 2);
  assert.strictEqual(D.cleanMatrix(D.parse("Gene,A,B\nX,1,2\nX,3,4"), {}).summary, "Auto-cleaned: 1 duplicate gene row deduplicated");
});

test("a short row counts as missing and maxRows caps the output", () => {
  const c = D.cleanMatrix([["G", "A", "B"], ["x", "1"], ["y", "1", "2"], ["z", "3", "4"]], { maxRows: 1 });
  assert.strictEqual(c.report.missingRows, 1);
  assert.deepStrictEqual(c.rows.map((r) => r[0]), ["y"]);
});

test("dedupe keeps the higher score at the first position, and numOrNull reads only real numbers", () => {
  const d = D.dedupe([{ k: "a", s: 1 }, { k: "b", s: 5 }, { k: "a", s: 9 }, { k: "b", s: 2 }], (x) => x.k, (x) => x.s);
  assert.deepStrictEqual(d.items, [{ k: "a", s: 9 }, { k: "b", s: 5 }]);
  assert.strictEqual(d.removed, 2);
  assert.deepStrictEqual(["1.5", "-2e3", "NA", "NaN", "null", "", "-", "1,5", "abc"].map(D.numOrNull), [1.5, -2000, null, null, null, null, null, null, null]);
});

// ---------- workflow breadcrumb ----------

const dilution = { id: "serial-dilution", title: "Serial Dilution", summary: "3x, 8 steps, 200 uL", state: "ABC" };

test("sendTo records the sender in a chain that survives until the tool is left", () => {
  const { XK } = loadPipe();
  XK.sendTo("plate-reader-parser", { x: 1 }, dilution);
  const nodes = XK.pipe.chainFor("plate-reader-parser");
  assert.strictEqual(nodes.length, 1);
  assert.deepStrictEqual([nodes[0].id, nodes[0].summary, nodes[0].state], ["serial-dilution", "3x, 8 steps, 200 uL", "ABC"]);
  assert.strictEqual(XK.pipe.chainText(nodes, "Plate Reader Parser"),
    "Upstream: Serial Dilution (3x, 8 steps, 200 uL) → Current: Plate Reader Parser");
  XK.pipe.consumePipe("plate-reader-parser");              // the packet is single use, the chain is not
  assert.strictEqual(XK.pipe.chainFor("plate-reader-parser").length, 1, "a refresh keeps the breadcrumb");
  assert.deepStrictEqual(XK.pipe.chainFor("molarity"), [], "another tool has no chain");
  XK.pipe.settleChain("plate-reader-parser");
  assert.strictEqual(XK.pipe.chainFor("plate-reader-parser").length, 1, "still on the same tool");
  XK.pipe.settleChain("molarity");
  assert.strictEqual(XK.pipe.chainFor("plate-reader-parser").length, 0, "leaving the tool ends the chain");
});

test("a second hop extends the chain, and rewind cuts it and returns the hash with the upstream inputs", () => {
  const { XK } = loadPipe();
  XK.sendTo("plate-reader-parser", 1, dilution);
  XK.sendTo("stdcurve", 2, { id: "plate-reader-parser", title: "Plate Reader Parser", summary: "", state: "" });
  assert.deepStrictEqual(XK.pipe.chainFor("stdcurve").map((n) => n.id), ["serial-dilution", "plate-reader-parser"]);
  assert.strictEqual(XK.pipe.rewind(0), "#/serial-dilution?s=ABC");
  assert.deepStrictEqual(XK.pipe.chainFor("serial-dilution"), [], "the restored tool is now the current one");
  assert.strictEqual(XK.pipe.rewind(5), null);
});

test("a chain that does not end at the sender starts over, and a long chain is capped", () => {
  const { XK } = loadPipe();
  XK.sendTo("b", 1, { id: "a", title: "A" });
  XK.sendTo("d", 1, { id: "c", title: "C" });              // the person went elsewhere in between
  assert.deepStrictEqual(XK.pipe.chainFor("d").map((n) => n.id), ["c"]);
  const ids = "abcdefghij".split("");
  ids.forEach((id, i) => { if (i) XK.sendTo(id, 1, { id: ids[i - 1], title: ids[i - 1].toUpperCase() }); });
  assert.ok(XK.pipe.chainFor("j").length <= 6);
});

// ---------- Pin baseline ----------

test("metrics are read from the primary value and the rows", () => {
  const XK = loadUi();
  const m = XK.baseline.resultMetrics({ primary: { label: "Volume", value: "12.5 µL" }, rows: [["Fold", "3x"], ["Note", "n/a"], ["Total", "1,200 mL"]] });
  assert.deepStrictEqual(m.map((x) => [x.label, x.num, x.unit]), [["Volume", 12.5, "µL"], ["Fold", 3, "x"]]);
});

test("the difference line compares a baseline with the current numbers", () => {
  const XK = loadUi();
  const B = XK.baseline;
  assert.strictEqual(B.baselineLine([{ label: "DEGs", num: 142, unit: "DEGs" }], [{ label: "DEGs", num: 68, unit: "DEGs" }]),
    "Baseline: 142 DEGs | Current: 68 DEGs (-74)");
  assert.strictEqual(B.baselineLine([{ label: "Vol", num: 10, unit: "uL" }], [{ label: "Vol", num: 12.5, unit: "uL" }]),
    "Baseline: 10 uL | Current: 12.5 uL (+2.5)");
  assert.strictEqual(B.baselineLine([{ label: "Up", num: 5, unit: "" }, { label: "Down", num: 3, unit: "" }], [{ label: "Up", num: 5, unit: "" }, { label: "Down", num: 4, unit: "" }]),
    "Baseline: Up 5, Down 3 | Current: Up 5, Down 4 (Up no change, Down +1)");
  assert.strictEqual(B.baselineLine([{ label: "A", num: 1, unit: "" }], [{ label: "B", num: 1, unit: "" }]), "", "no shared metric, no line");
});

test("the baseline snapshot is kept per tool and can be removed", () => {
  const XK = loadUi();
  XK.baseline.set("dilution", [{ label: "V", num: 1, unit: "" }]);
  assert.strictEqual(XK.baseline.get("dilution")[0].num, 1);
  assert.strictEqual(XK.baseline.get("molarity"), null);
  XK.baseline.set("dilution", null);
  assert.strictEqual(XK.baseline.get("dilution"), null);
});
