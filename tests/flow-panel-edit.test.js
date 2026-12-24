/* Flow panel: user-edited spillover cells flow through the matrix, alerts, checklist and summary, and reset cleanly. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {};
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/flowpanel.js"), "utf8"))(root);
const FP = root.XK.flowPanel;
const panel = FP.EXAMPLE;
const idx = (id) => panel.findIndex((c) => c.dye === id);
const FITC = idx("FITC"), PE = idx("PE"), PERCP = idx("PerCP-Cy5.5");

test("parsePercent accepts decimals, commas and a trailing percent sign, and rejects text", () => {
  assert.strictEqual(FP.parsePercent("12.5"), 12.5);
  assert.strictEqual(FP.parsePercent(" 3,25 % "), 3.25);
  assert.strictEqual(FP.parsePercent("150"), 100);
  assert.strictEqual(FP.parsePercent("0"), 0);
  assert.strictEqual(FP.parsePercent("abc"), null);
  assert.strictEqual(FP.parsePercent("-4"), null);
  assert.strictEqual(FP.parsePercent(""), null);
});

test("an override replaces exactly one cell and leaves the model matrix untouched", () => {
  const base = FP.spilloverMatrix(panel, {});
  const ov = { "FITC>PE": 4 };
  const M = FP.spilloverMatrix(panel, { overrides: ov });
  assert.strictEqual(M[FITC][PE], 4);
  for (let i = 0; i < panel.length; i++) for (let j = 0; j < panel.length; j++) {
    if (i === FITC && j === PE) continue;
    assert.strictEqual(M[i][j], base[i][j]);
  }
  assert.deepStrictEqual(FP.modelMatrix(panel, { overrides: ov }), base, "modelMatrix ignores overrides");
  const C = FP.customCells(panel, { overrides: ov });
  assert.strictEqual(C[FITC][PE], true);
  assert.strictEqual(FP.countCustom(panel, { overrides: ov }), 1);
  assert.strictEqual(FP.countCustom(panel, {}), 0);
});

test("the 10% heat-map threshold follows the edited value", () => {
  const hi = FP.spilloverMatrix(panel, { overrides: { "FITC>PE": 9.9 } })[FITC][PE];
  const lo = FP.spilloverMatrix(panel, { overrides: { "FITC>PE": 10 } })[FITC][PE];
  assert.ok(hi < FP.SPILL_HIGH && lo >= FP.SPILL_HIGH);
});

test("alerts, score and checklist are recalculated from the edited value", () => {
  const spillAlert = (o) => FP.panelAlerts(panel, o).find((a) => a.kind === "spill" && /^FITC \u2192 PE/.test(a.text));
  assert.ok(spillAlert({}), "the model flags FITC into PE");
  assert.ok(!spillAlert({ overrides: { "FITC>PE": 0.5 } }), "a low user value removes the alert");
  const custom = spillAlert({ overrides: { "FITC>PE": 40 } });
  assert.match(custom.text, /about 40%/);
  assert.match(custom.text, /user value; model estimate/);
  assert.ok(FP.panelAlerts(panel, { overrides: { "FITC>PE": 40 } }).some((a) => a.kind === "custom"));
  assert.ok(!FP.panelAlerts(panel, {}).some((a) => a.kind === "custom"));
  assert.ok(FP.scorePanel(panel, { overrides: { "FITC>PE": 40 } }).score < FP.scorePanel(panel, {}).score);
  const fmo = (o) => FP.compensationChecklist(panel, o).rows.find((r) => r.name.startsWith("FMO CD8"));
  const withEdit = fmo({ overrides: { "PE>PerCP-Cy5.5": 3.5 } }), without = fmo({});
  assert.ok(/receives about 18%/.test(without.note));
  assert.match(withEdit.note, /receives about 3\.5%/);
  const inbound = FP.compensationChecklist(panel, { overrides: { "PE>PerCP-Cy5.5": 55 } }).rows.find((r) => r.name.startsWith("FMO CD8"));
  assert.match(inbound.note, /55% \(user value\)/);
  assert.match(FP.summaryLine(panel, { overrides: { "FITC>PE": 40 } }), /1 cell\(s\) hand-edited by the user/);
  assert.doesNotMatch(FP.summaryLine(panel, {}), /hand-edited/);
});

test("overrides serialise for the share link, survive a round trip and are sanitised", () => {
  const o = { "FITC>PE": 4, "PE>PerCP-Cy5.5": 12.5 };
  const text = FP.serialiseOverrides(o);
  assert.strictEqual(text, "FITC>PE=4;PE>PerCP-Cy5.5=12.5");
  assert.deepStrictEqual(FP.parseOverrides(text), o);
  assert.deepStrictEqual(FP.parseOverrides("FITC>FITC=3;Nope>PE=2;FITC>PE=abc;FITC>PE>APC=1;__proto__>PE=1"), {});
  assert.deepStrictEqual(FP.parseOverrides("FITC>PE=999"), { "FITC>PE": 100 });
  assert.deepStrictEqual(FP.sanitiseOverrides(null), {});
  assert.ok(text.length < 3000, "well inside the share-link field limit");
  const pruned = FP.pruneOverrides({ "FITC>PE": 4, "APC>AF647": 9 }, panel);
  assert.deepStrictEqual(pruned, { "FITC>PE": 4 }, "pairs outside the panel are not written to a link");
});

test("overrides are keyed by dye pair, so removing a channel does not move them", () => {
  const ov = { "FITC>PE": 4 };
  const smaller = panel.filter((c) => c.dye !== "BV421");
  const M = FP.spilloverMatrix(smaller, { overrides: ov });
  const f = smaller.findIndex((c) => c.dye === "FITC"), p = smaller.findIndex((c) => c.dye === "PE");
  assert.strictEqual(M[f][p], 4);
});

test("flow panel sources contain no third-party commercial software names", () => {
  const j = (...p) => p.join("");
  const re = new RegExp([j("flow", "jo"), j("fcs ", "express"), j("graph", "pad"), j("pri", "sm"), j("snap", "gene"), j("bench", "ling"), j("kalei", "da"), j("cyto", "bank")].join("|"), "i");
  for (const f of ["js/lib/flowpanel.js", "js/tools/flow-panel.js", "tests/flow-panel-edit.test.js"]) {
    const src = fs.readFileSync(path.join(__dirname, "..", f), "utf8").split("\n").filter((l) => !/j\(|j\("/.test(l)).join("\n");
    assert.ok(!re.test(src), f + " mentions a forbidden name: " + (src.match(re) || [])[0]);
  }
});
