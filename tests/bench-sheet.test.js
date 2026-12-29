/* Bench Sheet: scaling, sub-microlitre guardrail, result import, templates, handoffs and share round trip. */
const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../js/lib/bench-sheet.js");

test("scaling is volume x N x (1 + overage) plus the liquid-class allowance", () => {
  const sheet = B.normalise({ n: 8, overage_pct: 10, steps: [{ reagent: "water", volume_uL: 9 }, { reagent: "enzyme", volume_uL: 1, liquid_class: "viscous" }, { reagent: "fixed", volume_uL: 5, scale: false }, { reagent: "own", volume_uL: 2, overage_pct: 0 }] });
  const t = sheet.steps.map((s) => B.scaled(s, sheet).total);
  assert.deepEqual(t, [79.2, 11.8, 5, 16]);
});

test("a dispense under 1 uL is flagged with a working-stock suggestion", () => {
  const g = B.guard(B.makeStep({ reagent: "primer", volume_uL: 0.5 }));
  assert.equal(g.factor, 4);
  assert.equal(g.dispense_uL, 2);
  assert.deepEqual(g.intermediate, { take_uL: 1, diluent_uL: 3 });
  assert.equal(B.guard(B.makeStep({ reagent: "primer", volume_uL: 1 })), null);
  assert.equal(B.guard(B.makeStep({ action: "note", notes: "x" })), null);
});

test("parseVolume reads uL, mL and L and ignores masses", () => {
  assert.equal(B.parseVolume("12.5 \u00b5L"), 12.5);
  assert.equal(B.parseVolume("1.2 mL"), 1200);
  assert.equal(B.parseVolume("0.5 L"), 500000);
  assert.equal(B.parseVolume("6.057 g"), null);
});

test("fromResult turns a table into fixed-volume steps and weighs into notes", () => {
  const steps = B.fromResult({ table: { head: ["Component", "Per rxn", "Total"], rows: [["Master mix", "12.5 \u00b5L", "112.5 \u00b5L"], ["Tris base", "1", "6.057 g"]] } }, "PCR");
  assert.equal(steps[0].volume_uL, 112.5);
  assert.equal(steps[0].scale, false);
  assert.equal(steps[1].action, "weigh");
  assert.match(steps[1].notes, /6\.057 g/);
});

test("there are four starter templates and each loads", () => {
  assert.equal(B.TEMPLATES.length, 4);
  B.TEMPLATES.forEach((t) => { const s = B.fromTemplate(t.id); assert.ok(s.steps.length >= 6, t.id); assert.ok(s.n >= 1); });
});

test("exports: structured JSON, robot worklist and share round trip", () => {
  const sheet = B.fromTemplate("pcr-gel");
  const j = B.toRunJson(sheet);
  assert.equal(j.schema, "xook.bench-sheet/1");
  assert.deepEqual(Object.keys(j.steps[0]).sort(), ["action", "duration_s", "liquid_class", "notes", "overage_pct", "reagent", "volume_uL"]);
  const wl = B.toWorklist(sheet).split("\n");
  assert.match(wl[0], /^Action\tReagent\t/);
  assert.ok(wl.some((l) => l.startsWith("transfer\t2\u00d7 PCR master mix\t") && l.includes("\t113\t")), "12.5 x 8 x 1.1 + 3 dead = 113");
  assert.equal(B.toRobotPayload(sheet).kind, "robot-worklist");
  const back = B.decode(B.encode(sheet));
  assert.equal(back.title, sheet.title);
  assert.equal(back.steps.length, sheet.steps.length);
  assert.equal(back.n, 8);
  assert.equal(B.decode("not base64 !!"), null);
});

test("storage round trip and append cap", () => {
  B.write(B.emptySheet());
  assert.equal(B.append([{ reagent: "a", volume_uL: 1 }], "Run"), 1);
  assert.equal(B.read().title, "Run");
  assert.equal(B.count(), 1);
  assert.equal(B.append(new Array(B.MAX_STEPS).fill({ reagent: "x" })), -1);
});
