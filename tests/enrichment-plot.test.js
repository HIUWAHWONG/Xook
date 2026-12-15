// Enrichment table parsing and plot mapping.  Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../js/lib/enrichment.js");

const near = (a, b, eps) => assert.ok(Math.abs(a - b) < (eps || 1e-9), a + " vs " + b);

test("a GeneRatio is read as a fraction, a decimal or a percentage", () => {
  near(E.parseRatio("15/200"), 0.075);
  near(E.parseRatio('"12/180"'), 12 / 180);
  near(E.parseRatio("0.067"), 0.067);
  near(E.parseRatio("6.7%"), 0.067);
  assert.equal(E.parseRatio("5/0"), null);
  assert.equal(E.parseRatio("abc"), null);
  assert.equal(E.parseRatio(""), null);
});

test("-log10 of a P value, floored so an underflowed zero still plots", () => {
  near(E.negLog10(1e-5), 5);
  near(E.negLog10(0.05), 1.30103, 1e-5);
  near(E.negLog10(1), 0);
  assert.equal(E.negLog10(0), 300);
  assert.equal(E.negLog10(2), null);
  assert.equal(E.negLog10(null), null);
});

test("clusterProfiler: GeneRatio, BgRatio and p.adjust give count, rich factor and significance", () => {
  const t = "ID\tDescription\tGeneRatio\tBgRatio\tpvalue\tp.adjust\tqvalue\tCount\n"
    + "GO:1\tinflammatory response\t15/200\t100/18000\t1e-6\t1e-4\t5e-5\t15\n"
    + "GO:2\tcell division\t8/200\t400/18000\t0.01\t0.2\t0.1\t8";
  const r = E.parseTable(t);
  assert.equal(r.rows.length, 2);
  assert.equal(r.adjusted, true);
  const a = r.rows[0];
  assert.equal(a.term, "inflammatory response");
  assert.equal(a.count, 15);
  near(a.geneRatio, 0.075);
  near(a.richFactor, 0.15);
  near(a.nlp, 4);
});

test("a table with only a decimal GeneRatio and a CSV layout still reads", () => {
  const r = E.parseTable('Term,GeneRatio,Count,FDR\n"Cell cycle, mitotic",0.067,12,0.001');
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].term, "Cell cycle, mitotic");
  near(r.rows[0].geneRatio, 0.067);
  near(r.rows[0].nlp, 3);
});

test("DAVID: the term id is stripped, rich factor comes from Pop Hits and FDR is preferred to PValue", () => {
  const t = "Category\tTerm\tCount\t%\tPValue\tList Total\tPop Hits\tPop Total\tFold Enrichment\tBenjamini\tFDR\n"
    + "GOTERM_BP_DIRECT\tGO:0006955~immune response\t20\t5\t1e-8\t300\t80\t18000\t9\t1e-6\t1e-5";
  const r = E.parseTable(t);
  assert.equal(r.rows[0].term, "immune response");
  near(r.rows[0].richFactor, 0.25);
  near(r.rows[0].geneRatio, 20 / 300);
  near(r.rows[0].nlp, 5);
});

test("Enrichr: Overlap 12/180 gives the count and the overlap fraction; the adjusted column is used", () => {
  const t = "Term\tOverlap\tP-value\tAdjusted P-value\tOdds Ratio\tCombined Score\tGenes\n"
    + "TNF signaling pathway (GO:0033209)\t12/180\t1e-7\t1e-5\t9\t100\tA;B";
  const r = E.parseTable(t);
  assert.equal(r.rows[0].term, "TNF signaling pathway");
  assert.equal(r.rows[0].count, 12);
  near(r.rows[0].richFactor, 12 / 180);
  near(r.rows[0].nlp, 5);
  assert.equal(r.adjusted, true);
});

test("Metascape: log10(q) is negative and becomes a positive -log10", () => {
  const r = E.parseTable("Category\tDescription\tCount\tLog10(P)\tLog10(q-value)\nGO\tapoptosis\t30\t-9.5\t-6.2");
  near(r.rows[0].nlp, 6.2);
  assert.equal(r.adjusted, true);
});

test("g:Profiler: negative_log10_of_adjusted_p_value is used as given and term_size gives the rich factor", () => {
  const r = E.parseTable("source\tterm_name\tadjusted_p_value\tnegative_log10_of_adjusted_p_value\tterm_size\tquery_size\tintersection_size\nGO:BP\tcell cycle\t1e-4\t4\t100\t500\t25");
  near(r.rows[0].nlp, 4);
  near(r.rows[0].richFactor, 0.25);
  near(r.rows[0].geneRatio, 0.05);
  assert.equal(r.rows[0].count, 25);
});

test("a table with only a raw P value says it is not corrected; one with no term column is refused", () => {
  const raw = E.parseTable("Term\tCount\tPValue\nx\t3\t0.01");
  assert.equal(raw.adjusted, false);
  assert.ok(raw.warnings.some((w) => /not corrected/i.test(w)));
  const bad = E.parseTable("a\tb\n1\t2");
  assert.deepEqual(bad.rows, []);
  assert.ok(bad.warnings[0].length > 0);
});

test("Top N: filter by FDR, sort best first, ties broken without regard to input order", () => {
  const rows = [
    { term: "c", count: 5, richFactor: 0.1, p: 1e-3, nlp: 3 },
    { term: "a", count: 9, richFactor: 0.3, p: 1e-5, nlp: 5 },
    { term: "b", count: 7, richFactor: 0.2, p: 1e-5, nlp: 5 },
    { term: "d", count: 2, richFactor: 0.9, p: 0.2, nlp: 0.7 },
  ];
  const byP = E.select(rows, { maxP: 0.05, by: "nlp", n: 2 });
  assert.deepEqual(byP.rows.map((r) => r.term), ["a", "b"]);
  assert.equal(byP.passing, 3);
  assert.equal(byP.total, 4);
  assert.deepEqual(E.select(rows, { maxP: null, by: "richFactor", n: 4 }).rows.map((r) => r.term), ["d", "a", "b", "c"]);
  assert.deepEqual(E.select(rows, { maxP: 0.05, by: "count", n: 5 }).rows.map((r) => r.term), ["a", "b", "c"]);
  assert.deepEqual(E.select(rows.slice().reverse(), { maxP: 0.05, by: "nlp", n: 3 }).rows.map((r) => r.term), ["a", "b", "c"]);
});

test("point area is proportional to count", () => {
  const r4 = E.radius(4, 16, 10), r16 = E.radius(16, 16, 10);
  near(r16, 10);
  near((r16 * r16) / (r4 * r4), 4);
});

test("the colour scale maps -log10(FDR) from the cold end to the hot end", () => {
  assert.equal(E.colorAt("blue-red", 0), E.SCALES["blue-red"][0]);
  assert.equal(E.colorAt("blue-red", 1), E.SCALES["blue-red"][4]);
  assert.equal(E.colorAt("viridis", 1), "#fde725");
  assert.match(E.colorAt("teal-coral", 0.37), /^#[0-9a-f]{6}$/);
  assert.equal(E.colorAt("blue-red", 5), E.colorAt("blue-red", 1));
  const range = E.colorRange([{ nlp: 2 }, { nlp: 8 }, { nlp: null }]);
  assert.deepEqual(range, { min: 2, max: 8 });
  const flat = E.colorRange([{ nlp: 3 }, { nlp: 3 }]);
  assert.ok(flat.max > flat.min);
});

test("long labels are truncated or wrapped to the width asked for", () => {
  const s = "positive regulation of neuroinflammatory response";
  assert.deepEqual(E.fitLabel("short", 40, "truncate"), ["short"]);
  const t = E.fitLabel(s, 30, "truncate");
  assert.equal(t.length, 1);
  assert.ok(t[0].length <= 30 && t[0].endsWith("…"));
  const w = E.fitLabel(s, 30, "wrap");
  assert.equal(w.length, 2);
  assert.ok(w.every((l) => l.length <= 30));
});

test("size legend values are round and do not exceed the largest count", () => {
  assert.deepEqual(E.legendCounts(58), [10, 25, 50]);
  assert.ok(E.legendCounts(7).every((v) => v <= 7));
  assert.deepEqual(E.legendCounts(0), []);
});
