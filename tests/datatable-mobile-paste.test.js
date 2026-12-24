/* Multi-cell paste into a table, the mobile keypad hint, the header a bare table receives, and the
 * llms.txt / llms-full.txt / sitemap files that the build writes. All pure: no DOM needed. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
function load() {
  const root = { XK: { ui: { h: () => ({}) } } };
  root.globalThis = root;
  for (const f of ["js/lib/grid.js", "js/lib/datatable.js"]) {
    new Function("globalThis", fs.readFileSync(path.join(ROOT, f), "utf8"))(root);
  }
  return root.XK;
}
const XK = load();
const D = XK.dataTable, G = XK.grid;
const matrix = () => [["Dose", "A", "B"], ["", "", ""], ["", "", ""]];

test("a pasted block fills across columns and adds the rows it needs", () => {
  const block = G.parse("1\t10\t11\n2\t20\t21\n3\t30\t31\n4\t40\t41");
  const m = G.applyBlock(matrix(), 1, 0, block, { fixedCols: false });
  assert.strictEqual(m.length, 5);
  assert.deepStrictEqual(m[4], ["4", "40", "41"]);
  assert.deepStrictEqual(m[0], ["Dose", "A", "B"]);
});

test("a block starting mid-table lands from that cell and leaves the rest alone", () => {
  const m = matrix(); m[1] = ["9", "9", "9"];
  G.applyBlock(m, 1, 1, G.parse("5,6\n7,8"), {});
  assert.deepStrictEqual(m[1], ["9", "5", "6"]);
  assert.deepStrictEqual(m[2], ["", "7", "8"]);
});

test("columns grow sideways unless the schema is fixed", () => {
  const grown = G.applyBlock(matrix(), 1, 2, G.parse("1\t2\t3"), {});
  assert.strictEqual(grown[0].length, 5);
  const fixed = G.applyBlock(matrix(), 1, 2, G.parse("1\t2\t3"), { fixedCols: true });
  assert.strictEqual(fixed[0].length, 3);
  assert.strictEqual(fixed[1][2], "1");
});

test("a table pasted into the first header cell replaces everything", () => {
  const m = G.applyBlock(matrix(), 0, 0, G.parse("x\ty\n1\t2"), {});
  assert.deepStrictEqual(m, [["x", "y"], ["1", "2"]]);
});

test("number and ratio columns ask for the decimal keypad, text columns do not", () => {
  const schema = D.normalize({ columns: [{ key: "Sample", type: "text" }, { key: "Ct", type: "number" }, { key: "Frac", type: "ratio" }],
    allowDynamicColumns: true });
  const binding = D.bind(schema, ["Sample", "Ct", "Frac", "Extra"]);
  assert.strictEqual(D.inputModeFor(schema, binding, 0), "");
  assert.strictEqual(D.inputModeFor(schema, binding, 1), "decimal");
  assert.strictEqual(D.inputModeFor(schema, binding, 2), "decimal");
  assert.strictEqual(D.inputModeFor(schema, binding, 3), "decimal");   // a sample column is numeric
});

test("the grid source sets inputmode on cells and offers Duplicate row", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/lib/grid.js"), "utf8");
  assert.match(src, /setAttribute\("inputmode", im\)/);
  assert.match(src, /Duplicate row/);
  const dt = fs.readFileSync(path.join(ROOT, "js/lib/datatable.js"), "utf8");
  assert.match(dt, /Paste cells/);
});

test("a table without a header gets the contract's header, only when the schema asks", () => {
  const cols = [{ key: "Sample", type: "text" }, { key: "Reading", type: "number" }];
  const on = D.normalize({ columns: cols, ensureHeader: true, positional: true });
  assert.strictEqual(D.withHeader(on, "Lysate A\t0.64\nLysate B\t1.10"), "Sample\tReading\nLysate A\t0.64\nLysate B\t1.10");
  assert.strictEqual(D.withHeader(on, "Sample\tReading\nA\t1"), "Sample\tReading\nA\t1");
  assert.strictEqual(D.withHeader(D.normalize({ columns: cols }), "Lysate A\t0.64"), "Lysate A\t0.64");
});

test("a positional schema binds renamed headers by position instead of going read-only", () => {
  const s = D.normalize({ columns: [{ key: "S", label: "[S] (uM)", type: "number", required: true }, { key: "v", label: "v", type: "number", required: true }], positional: true });
  assert.strictEqual(D.layout(s, D.parse("conc\trate\n1\t2")).status, "ok");
  const strict = D.normalize({ columns: [{ key: "S", label: "[S] (uM)", type: "number", required: true }] });
  assert.strictEqual(D.layout(strict, D.parse("conc\n1")).status, "foreign");
});

test("the migrated tools use XK.dataTable and load the lib", () => {
  for (const id of ["doseresponse", "stdcurve", "enzyme-kinetics", "protein-wb", "batch-nucleic-acid-qc", "gel-densitometry", "pca"]) {
    const src = fs.readFileSync(path.join(ROOT, "js/tools", id + ".js"), "utf8");
    assert.match(src, /XK\.dataTable\.create/, id);
    assert.match(src, /needs:\s*\[[^\]]*"datatable"/, id);
    assert.doesNotMatch(src, /XK\.grid\.create/, id);
  }
});

// ---- build products ----
const llms = fs.readFileSync(path.join(ROOT, "llms.txt"), "utf8");
const full = fs.readFileSync(path.join(ROOT, "llms-full.txt"), "utf8");
const sitemap = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
const countOf = (re) => (llms.match(re) || []).length;

test("llms.txt links every tool, recipe and reference table", () => {
  assert.match(llms, /^# Xook\n\n> /);
  const tools = fs.readdirSync(ROOT).filter((f) => /-calculator\.html$/.test(f) && !fs.readFileSync(path.join(ROOT, f), "utf8").includes('http-equiv="refresh"'));
  const recipes = fs.readdirSync(ROOT).filter((f) => /-recipe\.html$/.test(f));
  const refs = fs.readdirSync(ROOT).filter((f) => /-reference\.html$/.test(f));
  assert.ok(tools.length >= 60 && recipes.length >= 40 && refs.length >= 20);
  assert.strictEqual(countOf(/\]\(https:\/\/[^)]+\/[a-z0-9-]+-recipe\)/g), recipes.length);
  assert.strictEqual(countOf(/\]\(https:\/\/[^)]+\/[a-z0-9-]+-reference\)/g), refs.length);
  for (const f of tools) assert.ok(llms.includes("/" + f.replace(/-calculator\.html$/, "") + ")"), f);
});

test("llms-full.txt carries one section per page, with content and no raw entities", () => {
  const pages = fs.readdirSync(ROOT).filter((f) => (/-(calculator|recipe|reference)\.html$/.test(f) || /^guide-.*\.html$/.test(f)) && !fs.readFileSync(path.join(ROOT, f), "utf8").includes('http-equiv="refresh"')).length;
  assert.strictEqual((full.match(/^URL: https:\/\//gm) || []).length, pages);
  assert.match(full, /^# Tools$/m);
  assert.match(full, /How it is calculated: /);
  assert.match(full, /Steps:\n1\. /);
  assert.doesNotMatch(full, /&[a-z0-9]+;/);
  assert.doesNotMatch(full, /<\/?(p|b|sub|sup|ul|li)>/);
});

test("sitemap.xml lists every generated page", () => {
  const pages = fs.readdirSync(ROOT).filter((f) => /-(calculator|recipe|reference)\.html$/.test(f) && !fs.readFileSync(path.join(ROOT, f), "utf8").includes('http-equiv="refresh"'));
  for (const f of pages) assert.ok(sitemap.includes("/" + f.replace(/\.html$/, "") + "</loc>"), f);
  for (const p of ["recipes", "reference"]) assert.ok(sitemap.includes("/" + p + "</loc>"), p);
});

test("pages carry Twitter Card tags and software structured data", () => {
  const tool = fs.readFileSync(path.join(ROOT, "doseresponse-calculator.html"), "utf8");
  assert.match(tool, /name="twitter:title"/);
  assert.match(tool, /"@type":\["SoftwareApplication","WebApplication"\]/);
  const recipe = fs.readFileSync(path.join(ROOT, "10x-pbs-recipe.html"), "utf8");
  assert.match(recipe, /property="og:title"/);
  assert.match(recipe, /name="twitter:image"/);
  assert.match(recipe, /"@type":"HowTo"/);
});
