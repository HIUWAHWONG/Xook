/* Source Data (.csv) and the figure legend: only what a tool computed is written. */
const test = require("node:test");
const assert = require("node:assert");
const { install } = require("./helpers/fake-dom.js");
install();
require("../js/lib/plot.js");
require("../js/ui.js");
require("../js/lib/figui.js");
const F = globalThis.XK.figui;

const SRC = {
  what: "Bars show the group mean, with individual replicates overlaid.",
  groups: [
    { name: "Control", values: [100, 94, 108], mean: 100.6667, sd: 7.0238, sem: 4.0552, n: 3 },
    { name: 'Treated, "high"', values: [168, 181], mean: 174.5, sd: 9.19, sem: 6.5, n: 2 },
  ],
  errorBar: "SD",
  tests: [{ label: "Control vs Treated", test: "Welch t test", p: 0.00012, padj: 0.00036 }],
  testText: "The two groups were compared with a two-sided Welch\u2019s t test.",
  starKey: "*P < 0.05, **P < 0.01, ***P < 0.001, ****P < 0.0001; ns, not significant.",
};

test("Source Data CSV: BOM, metadata comments, the ten tidy columns", () => {
  const csv = F.sourceDataCSV(SRC, { tool: "barplot", preset: "Nature single column (89 mm)", timestamp: "2026-12-22T21:00:00.000Z" });
  assert.strictEqual(csv.charCodeAt(0), 0xfeff, "UTF-8 byte order mark");
  const lines = csv.slice(1).split("\n");
  assert.deepStrictEqual(lines.slice(0, 3), ["# Tool: barplot", "# Journal Preset: Nature single column (89 mm)", "# Timestamp: 2026-12-22T21:00:00.000Z"]);
  const header = lines.find((l) => !l.startsWith("#"));
  assert.strictEqual(header, "Group,Replicate_ID,Raw_Value,Mean,SD,SEM,N,Statistical_Test,P_Value,Adjusted_P_Value");
  // one row per replicate (3 + 2) plus one comparison row
  const body = lines.slice(lines.indexOf(header) + 1).filter(Boolean);
  assert.strictEqual(body.length, 6);
  assert.strictEqual(body[0], "Control,1,100,100.6667,7.0238,4.0552,3,,,");
  assert.ok(body[3].startsWith('"Treated, ""high""",1,168,'), body[3]);
  assert.strictEqual(body[5], "Control vs Treated,,,,,,,Welch t test,0.00012,0.00036");
  for (const row of body) assert.strictEqual(row.replace(/"[^"]*"/g, "x").split(",").length, 10, "ten columns: " + row);
});

test("Source Data CSV: SD and SEM are left empty for a single value", () => {
  const csv = F.sourceDataCSV({ groups: [{ name: "one", values: [5], mean: 5, sd: 0, sem: 0, n: 1 }] }, { tool: "t", preset: "p", timestamp: "x" });
  assert.ok(/\none,1,5,5,,,1,,,\n$/.test(csv), JSON.stringify(csv));
});

test("Source Data CSV: a table source keeps its own columns and leaves missing values empty", () => {
  const csv = F.sourceDataCSV({ columns: ["Sample", "PC1", "PC2"], rows: [["a", 1.5, null], ["b", NaN, 2]], comments: ["PC1 explains 60%"] }, { tool: "pca", preset: "Screen", timestamp: "t" });
  assert.ok(/# PC1 explains 60%/.test(csv));
  assert.ok(/\na,1\.5,\nb,,2\n$/.test(csv), JSON.stringify(csv));
});

test("legend: n, error bar definition, test name and the P key come from the source", () => {
  const t = F.legendText(SRC);
  assert.ok(t.startsWith("Bars show the group mean"));
  assert.ok(/n = Control 3, Treated, "high" 2\./.test(t), t);
  assert.ok(/Error bars show the standard deviation \(SD\)\./.test(t));
  assert.ok(/Welch\u2019s t test/.test(t));
  assert.ok(/\*P < 0\.05, \*\*P < 0\.01, \*\*\*P < 0\.001/.test(t));
  const sem = F.legendText(Object.assign({}, SRC, { errorBar: "SEM", groups: SRC.groups.map((g) => Object.assign({}, g, { n: 6 })) }));
  assert.ok(/n = 6 per group\./.test(sem) && /standard error of the mean \(SEM\)/.test(sem));
});

test("legend never claims a test or error bars the tool did not compute", () => {
  const t = F.legendText({ what: "Dose-response.", groups: [{ name: "x", values: [1, 2], n: 2 }], errorBar: "none" });
  assert.ok(/No error bars are shown\./.test(t));
  assert.ok(/No statistical test was applied\./.test(t));
  assert.ok(!/P < 0\.05/.test(t), "no P key without a test");
  const noKeyWithoutTests = F.legendText({ what: "w", errorBar: "SD", testText: "ran a test", starKey: "*P < 0.05", tests: [] });
  assert.ok(!/\*P/.test(noKeyWithoutTests));
});
