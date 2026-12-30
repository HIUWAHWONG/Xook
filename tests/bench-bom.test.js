/* Bench Card and Consumables List: the pure inference rules, the two exports and the wiring.
 * The DOM parts (modal, print node) are exercised in the browser smoke run; here the numbers are pinned. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const B = require("../js/lib/bench-bom.js");
const part = (o) => Object.assign({ primary: null, rows: [], tables: [], steps: [], note: "", formula: "", alerts: [] }, o);
const find = (list, re) => list.find((x) => re.test(x.item));

test("parseQty reads volumes and masses and rejects everything else", () => {
  assert.deepEqual(B.parseQty("93.5 \u00b5L"), { value: 93.5, unit: "\u00b5L", kind: "vol", base: 93.5 });
  assert.equal(B.parseQty("1.32 mL").base, 1320);
  assert.equal(B.parseQty("29.22 g").base, 29220);
  assert.equal(B.parseQty("250 ug").unit, "\u00b5g");
  assert.equal(B.parseQty("2,500 \u00b5L").base, 2500);
  assert.equal(B.parseQty("enter concentration"), null);
  assert.equal(B.parseQty("0.0280 mol/L per pH unit"), null);
  assert.equal(B.parseQty("20.9 mM"), null);
});

test("PCR master mix: strips are ceil(N / 8), reagents come from the master-mix column, overage included", () => {
  const bom = B.buildBom({ toolId: "pcr-mix", title: "PCR master mix", fields: { "Template per reaction": "2" },
    parts: [part({ note: "Master mix volumes are for 11 reactions (10 + 10% extra).",
      tables: [{ head: ["Component", "Per reaction", "Master mix"], rows: [["Nuclease-free water", "8.5 \u00b5L", "93.5 \u00b5L"], ["2X PCR master mix", "12.5 \u00b5L", "137.5 \u00b5L"],
        ["Forward primer (10 \u00b5M)", "1 \u00b5L", "11 \u00b5L"], ["Reverse primer (10 \u00b5M)", "1 \u00b5L", "11 \u00b5L"], ["Total", "23 \u00b5L", "253 \u00b5L"]] }] })] });
  assert.equal(find(bom.reagents, /water/).qty, 93.5);
  assert.equal(find(bom.reagents, /2X PCR/).qty, 137.5, "the overage the tool applied is what is listed");
  assert.equal(bom.reagents.some((r) => /^total/i.test(r.item)), false, "the Total row is not a reagent");
  assert.equal(find(bom.reagents, /Template/).qty, 20, "2 uL x 10 tubes");
  assert.equal(find(bom.consumables, /8-tube strips/).qty, 2, "ceil(10 / 8)");
  assert.match(bom.basis, /11 reactions \(10 \+ 10% extra\)/);
  assert.equal(bom.consumables.every((c) => c.category === "Consumable"), true);
  const strips = (n) => B.buildBom({ toolId: "pcr-mix", title: "x", fields: {}, parts: [part({ note: "for " + n + " reactions", tables: [{ head: ["C", "Per reaction", "Master mix"], rows: [["Water", "1 \u00b5L", n + " \u00b5L"]] }] })] }).consumables;
  assert.equal(find(strips(8), /strips/).qty, 1);
  assert.equal(find(strips(9), /strips/).qty, 2);
  assert.equal(find(strips(96), /strips/).qty, 12);
});

test("cell seeding: plate format follows the volume per well and plates are ceil(wells / format)", () => {
  assert.deepEqual([B.plateFor(0.1).label, B.plateFor(0.5).label, B.plateFor(1).label, B.plateFor(2).label], ["96-well", "24-well", "12-well", "6-well"]);
  const bom = B.buildBom({ toolId: "cells", title: "Cell count & seeding", fields: { "Wells / dishes": "30" },
    parts: [part({ primary: { label: "Mix", value: "1.32 mL cells + 11.9 mL medium" }, rows: [["Total volume", "13.2 mL"], ["Then", "add 500 \u00b5L to each well"]] })] });
  assert.equal(find(bom.consumables, /24-well/).qty, 2, "30 wells need two 24-well plates");
  assert.equal(find(bom.reagents, /medium/).qty, 11.9);
  assert.equal(B.pipetteFor(13.2).size, 25);
  assert.equal(B.pipetteFor(60).n, 3);
});

test("western loading: sums each volume column over the lanes and counts gels", () => {
  const rows = Array.from({ length: 12 }, (_, i) => ["S" + i, "2.0", "10.00", "6.00", "4.00"]);
  const bom = B.buildBom({ toolId: "protein-wb", title: "WB", fields: {}, parts: [part({ tables: [{ head: ["Sample", "Conc \u00b5g/\u00b5L", "Sample \u00b5L", "Lysis \u00b5L", "5\u00d7 dye \u00b5L"], rows }] })] });
  assert.equal(find(bom.reagents, /Sample lysate/).qty, 120);
  assert.equal(find(bom.reagents, /Lysis/).qty, 72);
  assert.equal(find(bom.consumables, /microcentrifuge/).qty, 12);
  assert.equal(find(bom.consumables, /gels/).qty, 2, "ceil(12 / 9): one ladder lane per gel");
});

test("solution tools: C1V1, serial series and molarity each get their own rules", () => {
  const dil = B.buildBom({ toolId: "dilution", title: "C1V1", parts: [part({ rows: [["Add stock", "10 \u00b5L"], ["Diluent", "90 \u00b5L"], ["Final volume", "100 \u00b5L"]] })] });
  assert.equal(find(dil.reagents, /Stock/).qty, 10);
  assert.equal(find(dil.reagents, /Diluent/).qty, 90);
  const serial = B.buildBom({ toolId: "serial-dilution", title: "Serial", parts: [part({ tables: [{ head: ["Tube", "Concentration", "Total dilution", "Transfer", "Diluent"],
    rows: [1, 2, 3, 4].map((n) => [String(n), "x", "1 : 10", "100 \u00b5L", "900 \u00b5L"]) }] })] });
  assert.equal(find(serial.reagents, /Diluent/).qty, 3.6, "4 x 900 uL in mL");
  assert.equal(find(serial.consumables, /microcentrifuge/).qty, 4);
  const mol = B.buildBom({ toolId: "molarity", title: "Molarity", parts: [part({ primary: { label: "Weigh out", value: "29.22 g" }, rows: [["Volume", "500 mL"]] })] });
  assert.equal(find(mol.reagents, /Solute/).qty, 29.22);
  assert.match(find(mol.consumables, /bottle/).item, /^1000 mL/, "next bottle with headroom above 500 mL");
});

test("buffers: reagents from the result rows, the volume in the heading is not a reagent", () => {
  const bom = B.buildBom({ toolId: "buffers", title: "Buffers", parts: [part({ primary: { label: "1X PBS (pH 7.4)", value: "1 L" },
    rows: [["NaCl (MW 58.44)", "8 g"], ["KCl (MW 74.55)", "0.2 g"]] })] });
  assert.deepEqual(bom.reagents.map((r) => r.item), ["NaCl", "KCl"]);
  assert.equal(find(bom.reagents, /KCl/).qty, 200);
  assert.equal(find(bom.reagents, /KCl/).unit, "mg");
  assert.match(bom.basis, /1000 mL/);
});

test("a tool without rules gets no BOM, and the recipe tools are exactly the supported set", () => {
  assert.equal(B.buildBom({ toolId: "oligo", title: "Oligo", parts: [] }), null);
  for (const id of ["dilution", "serial-dilution", "molarity", "pcr-mix", "ligation", "gibson", "buffers", "buffer-ph", "cells", "protein-wb"]) assert.equal(B.supports(id), true, id);
  assert.equal(B.supports("fcs-viewer"), false);
});

test("procurement CSV has the agreed header, quotes commas and carries SKU and notes", () => {
  const bom = { title: "T", basis: "", reagents: [{ category: "Reagent", item: "Tris, base", qty: 2.5, unit: "g", sku: "T-100", note: 'say "hi"' }],
    consumables: [{ category: "Consumable", item: "Tips", qty: 12, unit: "tips", note: "" }, { category: "Reagent", item: "Water", qty: null, unit: "", note: "q.s." }] };
  const lines = B.toCsv(bom).trim().split("\n");
  assert.equal(lines[0], "Category,Item,Required_Qty,Unit,Catalog_SKU,Notes");
  assert.equal(lines[1], 'Reagent,"Tris, base",2.5,g,T-100,"say ""hi"""');
  assert.equal(lines[2], "Consumable,Tips,12,tips,,");
  assert.equal(lines[3], "Reagent,Water,,,,q.s.");
});

test("markdown export is a checklist with both sections and the attribution line", () => {
  const md = B.toMarkdown({ title: "PCR master mix", basis: "11 reactions", reagents: [{ item: "Water", qty: 93.5, unit: "\u00b5L", aliquot: "250 \u00b5L aliquot", sku: "W-1" }], consumables: [{ item: "Strips", qty: 2, unit: "strips" }] }, "https://xook.uk/pcr-mix-calculator");
  assert.match(md, /^\*\*Reagent & Consumable BOM: PCR master mix\*\* \(11 reactions\)/);
  assert.match(md, /- \[ \] Water: 93\.5 \u00b5L \(Cat# W-1\)/);
  assert.match(md, /\*\*Lab consumables\*\*\n- \[ \] Strips: 2 strips/);
  assert.match(md, /Calculated locally via https:\/\/xook\.uk\/pcr-mix-calculator/);
});

test("wiring: hooks, print rules, modal styles and the attribution line are in place", () => {
  const app = read("js/app.js"), css = read("css/app.css"), src = read("js/lib/bench-bom.js");
  assert.doesNotMatch(app, /benchBom\.row\(/, "the result card no longer carries the second action row");
  assert.match(css, /body\.bench-printing > \*:not\(\.bench-print-card\)/);
  assert.match(css, /\.bench-print-card \.bc-box/);
  assert.match(src, /Print Bench Card/);
  assert.match(src, /Consumables List/);
  assert.match(src, /Copy Markdown \(ELN \/ Slack\)/);
  assert.match(src, /Download Procurement CSV/);
  assert.match(src, /Date: ___________/);
  assert.match(src, /Operator: ___________/);
  assert.match(src, /Calculated locally via/);
  assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u, "no emoji in the UI");
  assert.match(read("js/tools/gibson.js"), /benchBom\.setCard/);
});
