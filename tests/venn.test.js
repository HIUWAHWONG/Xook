// The 2- and 3-set Venn regions behind the Gene Venn diagram.  Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../js/lib/sets.js");

const A = { name: "A", items: "TP53\nMYC\nVEGFA\nEGFR" };
const B = { name: "B", items: "tp53\nMYC\nEPO" };
const C = { name: "C", items: "myc\nEGFR\nKRAS" };
const byMask = (r) => Object.fromEntries(r.regions.map((x) => [x.mask, x]));

test("two sets give three regions that partition the union", () => {
  const r = S.venn([A, B], { caseInsensitive: true });
  assert.equal(r.n, 2);
  assert.equal(r.regions.length, 3);
  const m = byMask(r);
  assert.deepEqual(m[3].items, ["MYC", "TP53"], "shared, first spelling kept");
  assert.deepEqual(m[1].items, ["EGFR", "VEGFA"]);
  assert.deepEqual(m[2].items, ["EPO"]);
  assert.equal(r.regions.reduce((t, x) => t + x.size, 0), r.union);
  assert.equal(r.union, 5);
});

test("three sets give seven disjoint regions", () => {
  const r = S.venn([A, B, C], { caseInsensitive: true });
  assert.equal(r.regions.length, 7);
  const m = byMask(r);
  assert.deepEqual(m[7].items, ["MYC"], "in all three");
  assert.deepEqual(m[3].items, ["TP53"], "A and B but not C");
  assert.deepEqual(m[5].items, ["EGFR"], "A and C but not B");
  assert.deepEqual(m[2].items, ["EPO"]);
  assert.deepEqual(m[4].items, ["KRAS"]);
  assert.equal(m[6].size, 0, "empty regions are kept at size 0");
  assert.equal(r.regions.reduce((t, x) => t + x.size, 0), r.union);
});

test("switching back to two sets ignores the third list but does not touch it", () => {
  const lists = [A, B, C];
  const three = S.venn(lists);
  const two = S.venn(lists.slice(0, 2));
  assert.equal(two.n, 2);
  assert.equal(three.n, 3);
  assert.equal(C.items, "myc\nEGFR\nKRAS", "the third list is untouched");
  assert.notEqual(two.union, three.union);
  assert.equal(S.venn(lists).setSizes[2], 3, "and comes back intact");
});

test("ignoring case merges TP53 and tp53; matching case does not", () => {
  const ci = S.venn([A, B], { caseInsensitive: true });
  assert.equal(byMask(ci)[3].size, 2);
  assert.deepEqual(ci.duplicates, [0, 0]);
  const cs = S.venn([A, B], { caseInsensitive: false });
  assert.equal(byMask(cs)[3].size, 1, "only MYC matches exactly");
  const dup = S.venn([{ name: "X", items: "TP53\ntp53\n TP53 \n\nMYC" }, B], { caseInsensitive: true });
  assert.equal(dup.setSizes[0], 2);
  assert.equal(dup.duplicates[0], 2);
});

test("fewer than two sets is an error and extra sets are ignored", () => {
  assert.throws(() => S.venn([A]));
  assert.equal(S.venn([A, B, C, C]).n, 3);
});

test("region CSV escapes cells and the all-regions CSV is rectangular", () => {
  const r = S.venn([{ name: 'He said "A"', items: "G1\nG2" }, { name: "B", items: "G2\nG3" }]);
  const m = byMask(r);
  assert.match(S.regionCSV(m[1]), /^"Only in He said ""A"""\nG1\n$/);
  const lines = S.allRegionsCSV(r).trim().split("\n");
  assert.equal(lines.length, 2, "header plus the longest column");
  assert.equal(lines[1].split(",").length, lines[0].split(",").length, "padded to the same width");
});

test("Excel-mangled gene names are recognised", () => {
  assert.deepEqual(S.excelDateGenes(["TP53", "1-Mar", "9-Sep", "Dec-01", "MARCH1", "SEPT9"]), ["1-Mar", "9-Sep", "Dec-01"]);
});
