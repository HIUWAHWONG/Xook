/* XK.dataTable: the column-schema contract, type validation, template generation and the
 * two-view text/matrix round trip. The pure functions run in Node; the grid and the DOM are
 * covered by tests/edges.mjs in a browser. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

function load() {
  const root = { XK: { ui: { h: () => ({}) } } };
  root.globalThis = root;
  for (const f of ["js/lib/grid.js", "js/lib/datatable.js"]) {
    new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", f), "utf8"))(root);
  }
  return root.XK.dataTable;
}
const D = load();

const enrichment = () => D.normalize({ columns: [
  { key: "Term", label: "Term", type: "text", required: true, aliases: ["description", "pathway"] },
  { key: "GeneRatio", label: "GeneRatio", type: "ratio" },
  { key: "Count", label: "Count", type: "number", allow: /^\d+\s*\/\s*\d+$/ },
  { key: "FDR", label: "FDR", type: "number", required: true, aliases: ["padjust", "padj", "pvalue"] },
] });
const qpcr = () => D.normalize({ columns: [
  { key: "Sample", label: "Sample", required: true, aliases: ["samplename"] },
  { key: "Gene", label: "Gene", required: true, aliases: ["target", "targetname"] },
  { key: "Ct", label: "Ct", type: "number", required: true, aliases: ["cq"], allow: /^undetermined$/i },
] });
const matrixSchema = () => D.normalize({ columns: [{ key: "Gene", label: "Gene", required: true, aliases: ["symbol"] }],
  allowDynamicColumns: true, dynamicLabel: "Sample", minDynamic: 2 });
const groups = () => D.normalize({ columns: [], allowDynamicColumns: true, dynamicLabel: "Group", dynamicName: (i) => "Group " + i, minDynamic: 3 });

test("a fixed contract is completed with keys, types and labels", () => {
  const s = D.normalize({ columns: [{ label: "Sample Name" }, { key: "x", type: "bogus" }, { key: "n", type: "number" }] });
  assert.deepStrictEqual(s.columns.map((c) => c.key), ["samplename", "x", "n"]);
  assert.deepStrictEqual(s.columns.map((c) => c.type), ["text", "text", "number"]);
  assert.strictEqual(s.dynamic, false);
  assert.deepStrictEqual(D.defaultHeader(qpcr()), ["Sample", "Gene", "Ct"]);
});

test("a dynamic contract starts with its leading columns plus default sample columns", () => {
  assert.deepStrictEqual(D.defaultHeader(matrixSchema()), ["Gene", "Sample_1", "Sample_2"]);
  assert.deepStrictEqual(D.defaultHeader(groups()), ["Group 1", "Group 2", "Group 3"]);
});

test("headers bind by key, label or alias, ignoring case and punctuation", () => {
  const b = D.bind(enrichment(), ["ID", "Description", "GeneRatio", "BgRatio", "pvalue", "p.adjust", "qvalue", "Count"]);
  assert.strictEqual(b[1].col.key, "Term");
  assert.strictEqual(b[2].col.key, "GeneRatio");
  assert.strictEqual(b[7].col.key, "Count");
  assert.strictEqual(b[5].col.key, "FDR", "the adjusted P column wins over the raw one when it is listed first in the aliases");
  assert.strictEqual(b[0].col, null);
});

test("an instrument export binds to the qPCR contract; a metadata block does not", () => {
  const s = qpcr();
  const ok = D.layout(s, D.parse("Well\tSample Name\tTarget Name\tCT\nA1\tCtrl\tGAPDH\t18.1"));
  assert.strictEqual(ok.status, "ok");
  const metadata = D.layout(s, D.parse("* Block Type = 96-Well\n[Results]\nWell,Sample Name,Target Name,CT\n1,Ctrl,GAPDH,18.1"));
  assert.strictEqual(metadata.status, "foreign", "rows longer than the first line are free-form text");
  const noGene = D.layout(s, D.parse("Sample\tCt\nA\t18"));
  assert.strictEqual(noGene.status, "foreign");
  assert.match(noGene.reason, /Gene/);
  assert.strictEqual(D.layout(s, []).status, "empty");
});

test("with dynamic columns the leading column falls back to its position", () => {
  const s = matrixSchema();
  const b = D.bind(s, ["gene_id", "Ctrl_1", "Treat_1"]);
  assert.strictEqual(b[0].col.key, "Gene");
  assert.ok(b[1].dynamic && b[2].dynamic);
  const g = D.bind(groups(), ["A", "B"]);
  assert.ok(g.every((x) => x.dynamic && !x.col));
});

test("number cells that are not numbers are flagged, allowed words are not, and a required Ct may not be empty", () => {
  const s = qpcr();
  const v = D.validate(s, D.parse("Sample\tGene\tCt\nA\tG\t18.2\nA\tG\tUndetermined\nA\tG\t18,5\nA\tG\tabc\nA\tG\t"));
  assert.deepStrictEqual(v.issues.map((i) => [i.row, i.header, i.message]), [[3, "Ct", "Not a number"], [4, "Ct", "Not a number"], [5, "Ct", "Ct is required"]]);
  assert.strictEqual(v.rows, 5);
});

test("ratio cells take a fraction, a decimal or a percentage", () => {
  assert.strictEqual(D.checkValue("ratio", "58/412"), "");
  assert.strictEqual(D.checkValue("ratio", "0.14"), "");
  assert.strictEqual(D.checkValue("ratio", "14%"), "");
  assert.match(D.checkValue("ratio", "5/0"), /Denominator/);
  assert.match(D.checkValue("ratio", "many"), /fraction/);
});

test("Enrichr overlap fractions are allowed in the Count column only", () => {
  const s = enrichment();
  const v = D.validate(s, D.parse("Term\tGeneRatio\tCount\tFDR\nT1\t0.1\t12/180\t0.01\nT2\t0.1\tfew\tnope"));
  assert.deepStrictEqual(v.issues.map((i) => i.header), ["Count", "FDR"]);
});

test("a required column left empty in a row that has data is flagged", () => {
  const v = D.validate(enrichment(), D.parse("Term\tGeneRatio\tCount\tFDR\n\t0.1\t5\t0.01\nT2\t0.1\t5\t"));
  assert.deepStrictEqual(v.issues.map((i) => [i.row, i.header, i.message]), [[1, "Term", "Term is required"], [2, "FDR", "FDR is required"]]);
  const blank = D.validate(enrichment(), D.parse("Term\tGeneRatio\tCount\tFDR\n\t\t\t\nT\t0.1\t5\t0.01"));
  assert.strictEqual(blank.issues.length, 0, "an entirely blank row is just a blank row");
});

test("dynamic sample columns are numeric; a text cell in a sample column is flagged", () => {
  const v = D.validate(matrixSchema(), D.parse("Gene,S1,S2,S3\nA,1,2,3\nB,4,x,6\n,7,8,9"));
  assert.deepStrictEqual(v.issues.map((i) => [i.row, i.header, i.message]), [[2, "S2", "Not a number"], [3, "Gene", "Gene is required"]]);
  const none = D.validate(groups(), D.parse("Control\tTreated\n100\t168\n94\t181"));
  assert.strictEqual(none.issues.length, 0);
});

test("the template is the header plus two example rows, from the contract", () => {
  assert.strictEqual(D.template(enrichment()), "Term,GeneRatio,Count,FDR\nTerm 1,12/150,12.5,12.5\nTerm 2,0.08,14.1,14.1\n");
  const withExamples = D.normalize({ columns: [{ key: "Sample", example: ["Ctrl", "Drug"] }, { key: "Gene", example: ["GAPDH", "GAPDH"] }, { key: "Ct", type: "number", example: ["18.2", "18.4"] }] });
  assert.strictEqual(D.template(withExamples), "Sample,Gene,Ct\nCtrl,GAPDH,18.2\nDrug,GAPDH,18.4\n");
  const m = D.template(matrixSchema()).trim().split("\n");
  assert.strictEqual(m.length, 3);
  assert.strictEqual(m[0], "Gene,Sample_1,Sample_2");
  assert.strictEqual(m[1].split(",").length, 3);
  assert.deepStrictEqual(D.template(groups()).split("\n")[0], "Group 1,Group 2,Group 3");
});

test("a template is a valid table of its own contract", () => {
  for (const s of [enrichment(), qpcr(), matrixSchema(), groups()]) {
    const m = D.parse(D.template(s));
    assert.strictEqual(D.layout(s, m).status, "ok");
    assert.strictEqual(D.validate(s, m).issues.length, 0, JSON.stringify(D.validate(s, m).issues));
    assert.strictEqual(m.length, 3);
  }
});

test("template cells with commas are quoted so a spreadsheet reads them back", () => {
  const s = D.normalize({ columns: [{ key: "Term", example: ["regulation of A, B", 'say "hi"'] }] });
  assert.deepStrictEqual(D.parse(D.template(s)), [["Term"], ["regulation of A, B"], ['say "hi"']]);
});

test("grid to text: TSV, blank rows dropped, tabs inside cells flattened", () => {
  const s = matrixSchema();
  const text = D.serialize(s, [["Gene", "S1", "S2"], ["A", "1", "2"], ["", "", ""], ["B,x", "3", "4\t5"], ["", "", ""]]);
  assert.strictEqual(text, "Gene\tS1\tS2\nA\t1\t2\nB,x\t3\t4 5");
});

test("an untouched default grid serializes to an empty text; a renamed or filled one does not", () => {
  const s = matrixSchema();
  assert.strictEqual(D.serialize(s, D.emptyMatrix(s, 4)), "");
  assert.strictEqual(D.serialize(s, [["Gene", "S1", "S2", "S3"], ["", "", "", ""]]), "Gene\tS1\tS2\tS3");
  assert.strictEqual(D.serialize(s, [["Gene", "Sample_1", "Sample_2"], ["A", "1", "2"]]), "Gene\tSample_1\tSample_2\nA\t1\t2");
});

test("the two views stay in step: text to matrix to text is lossless for a clean table", () => {
  const s = enrichment();
  const text = "Term\tGeneRatio\tCount\tFDR\nregulation of A, B\t58/412\t58\t8.4e-20\nT2\t0.08\t14\t0.02";
  const matrix = D.parse(text);
  assert.strictEqual(D.serialize(s, matrix), text);
  // A cell edited in the grid is what the text view shows next.
  matrix[2][3] = "0.03";
  assert.strictEqual(D.serialize(s, matrix), text.replace("0.02", "0.03"));
  // A row typed in the text view is what the grid shows next.
  const grown = D.parse(text + "\nT3\t0.1\t5\t0.5");
  assert.strictEqual(grown.length, 4);
  assert.deepStrictEqual(grown[3], ["T3", "0.1", "5", "0.5"]);
});

test("CSV pasted from Excel or R round-trips to TSV with quoted commas intact", () => {
  const s = matrixSchema();
  const m = D.parse('Gene,Ctrl,Treat\n"A, B",1,2\nC,3,4');
  assert.deepStrictEqual(m[1], ["A, B", "1", "2"]);
  assert.strictEqual(D.serialize(s, m), "Gene\tCtrl\tTreat\nA, B\t1\t2\nC\t3\t4");
});

test("past the row limit the text view is the default", () => {
  assert.strictEqual(D.AUTO_TEXT_ROWS, 40);
});
