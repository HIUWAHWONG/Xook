/* The command palette's matching over tools, recipes and reference tables, and its recent-tools list. */
const test = require("node:test");
const assert = require("node:assert");
require("../js/lib/command-palette.js");
const P = globalThis.XK.commandPalette;

const tools = [
  { id: "molarity", title: "Molarity calculator", category: "Solutions & Cell Culture", keywords: "mass mol concentration", summary: "" },
  { id: "qpcr", title: "qPCR analysis", category: "Proteins, Assays & Plots", keywords: "ddct fold change", summary: "" },
  { id: "restriction", title: "Restriction digest", category: "Cloning & Sequences", keywords: "ecori digest", summary: "" },
];
const pages = [
  { kind: "recipe", slug: "10x-pbs", title: "10X PBS Buffer", group: "Buffers & stocks", keywords: "phosphate buffered saline" },
  { kind: "recipe", slug: "50x-tae", title: "50X TAE Buffer", group: "Buffers & stocks", keywords: "tris acetate edta" },
  { kind: "reference", slug: "1-kb-plus-dna-ladder", title: "1 kb Plus DNA Ladder", group: "Ladders & Markers", keywords: "NEB Thermo" },
  { kind: "reference", slug: "ecori-restriction-enzyme", title: "EcoRI", group: "Restriction enzymes", keywords: "GAATTC" },
];
const entries = P.buildEntries(tools, pages);

test("matches tools by title, category and keyword", () => {
  assert.strictEqual(P.search(entries, "molar")[0].id, "molarity");
  assert.strictEqual(P.search(entries, "cloning")[0].id, "restriction");
  assert.strictEqual(P.search(entries, "ddct")[0].id, "qpcr");
});

test("matches recipes by name and by synonym", () => {
  assert.strictEqual(P.search(entries, "10x pbs")[0].id, "10x-pbs");
  assert.strictEqual(P.search(entries, "tae")[0].id, "50x-tae");
  assert.strictEqual(P.search(entries, "saline")[0].kind, "recipe");
  assert.strictEqual(P.search(entries, "10X PBS")[0].href, "/10x-pbs-recipe");
});

test("matches reference tables", () => {
  assert.strictEqual(P.search(entries, "1 kb plus")[0].id, "1-kb-plus-dna-ladder");

  const r = P.search(entries, "ecori").map((e) => e.id);
  assert.ok(r.includes("ecori-restriction-enzyme") && r.includes("restriction"));
  assert.strictEqual(P.search(entries, "ecori")[0].id, "ecori-restriction-enzyme", "a title match outranks a keyword match");
});

test("fuzzy: a skipped letter still finds the entry; nonsense finds nothing", () => {
  assert.strictEqual(P.search(entries, "mlarity")[0].id, "molarity");
  assert.strictEqual(P.search(entries, "zzzzqq").length, 0);
});

test("every word of the query must match", () => {
  assert.strictEqual(P.search(entries, "pbs tae").length, 0);
});

test("recent list: newest first, deduplicated, capped at four", () => {
  let r = [];
  for (const id of ["a", "b", "c", "d", "e"]) r = P.pushRecent(r, id);
  assert.deepStrictEqual(r, ["e", "d", "c", "b"]);
  r = P.pushRecent(r, "c");
  assert.deepStrictEqual(r, ["c", "e", "d", "b"]);
  assert.deepStrictEqual(P.pushRecent(null, "x"), ["x"]);
  assert.strictEqual(P.MAX_RECENT, 4);
});

test("empty query shows only the recent tools that still exist", () => {
  const list = P.initialList(entries, ["qpcr", "gone", "molarity"]);
  assert.deepStrictEqual(list.map((e) => e.id), ["qpcr", "molarity"]);
  assert.deepStrictEqual(P.initialList(entries, []), []);
});

test("suite titles and bench shorthand reach the right tool", () => {
  const tools2 = [
    { id: "fcs-viewer", title: "FCS flow cytometry analyzer", category: "Flow", keywords: "", summary: "" },
    { id: "plasmid-editor", title: "Plasmid editor workbench", category: "Cloning", keywords: "", summary: "" },
    { id: "solution-dilution", title: "Solution & Dilution Suite", category: "Solutions", keywords: "", summary: "" },
    { id: "protein-wb", title: "Protein assay & Western loading", category: "Proteins", keywords: "", summary: "" },
    { id: "plate-reader-analyzer", title: "Plate reader analyzer", category: "Assays", keywords: "bca", summary: "" },
  ];
  const e2 = P.buildEntries(tools2, []);
  const top = (q) => P.search(e2, q)[0].id;
  assert.strictEqual(top("Flow Cytometry Suite"), "fcs-viewer");
  assert.strictEqual(top("Stain Index"), "fcs-viewer");
  assert.strictEqual(top("FMO"), "fcs-viewer");
  assert.strictEqual(top("Plasmid & Cloning Suite"), "plasmid-editor");
  assert.strictEqual(top("Golden Gate"), "plasmid-editor");
  assert.strictEqual(top("C1V1"), "solution-dilution");
  assert.strictEqual(top("BCA"), "protein-wb");
});
