"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const P = require("../js/components/pipetting-checklist.js");

test("parseAmount reads volumes and masses to uL and mg", () => {
  assert.deepStrictEqual(P.parseAmount("12.5 \u00b5L"), { ul: 12.5 });
  assert.deepStrictEqual(P.parseAmount("1.5 mL"), { ul: 1500 });
  assert.deepStrictEqual(P.parseAmount("2 L"), { ul: 2e6 });
  assert.deepStrictEqual(P.parseAmount("1,250 uL"), { ul: 1250 });
  assert.deepStrictEqual(P.parseAmount("0.5 g"), { mg: 500 });
  assert.deepStrictEqual(P.parseAmount("20 \u00b5g plasmid"), { mg: 0.02 });
  assert.strictEqual(P.parseAmount("balance"), null);
  assert.strictEqual(P.parseAmount("1 : 10"), null);
});

test("plan takes the total from a Total row and skips it as a component", () => {
  const p = P.plan([{ name: "Water", text: "8 \u00b5L" }, { name: "Primer", text: "1 \u00b5L" }, { name: "Total", text: "9 \u00b5L" }]);
  assert.strictEqual(p.comps.length, 2);
  assert.strictEqual(p.totalUl, 9);
  assert.strictEqual(P.plan([{ name: "A", text: "3 \u00b5L" }, { name: "B", text: "2 \u00b5L" }]).totalUl, 5);
  const t = P.plan([{ name: "Stock", text: "x", noTube: true, ul: 5 }]);
  assert.strictEqual(t.comps[0].ul, null);
});

test("classify stacks water first and enzymes last", () => {
  assert.strictEqual(P.classify("Nuclease-free water"), "water");
  assert.strictEqual(P.classify("Forward primer (10 \u00b5M)"), "reagent");
  assert.strictEqual(P.classify("Taq polymerase"), "enzyme");
  assert.strictEqual(P.classify("10X buffer"), "buffer");
});

test("predilute moves 9x the volume out of the diluent line and keeps the total", () => {
  const p = P.plan([{ name: "Water", text: "10 \u00b5L" }, { name: "Primer", text: "0.4 \u00b5L" }, { name: "Mix", text: "5 \u00b5L" }]);
  const sum = (c) => c.reduce((s, x) => s + x.ul, 0);
  const r = P.predilute(p.comps, ["Primer"]);
  const primer = r.comps.find((c) => c.name === "Primer");
  assert.ok(Math.abs(primer.ul - 4) < 1e-9 && primer.pre);
  assert.ok(Math.abs(r.comps[0].ul - 6.4) < 1e-9);
  assert.ok(Math.abs(sum(r.comps) - sum(p.comps)) < 1e-9);
  assert.strictEqual(p.comps[1].ul, 0.4, "the input is not mutated");
  // a volume of 1 uL or more is left alone
  assert.ok(!P.predilute(p.comps, ["Mix"]).comps[2].pre);
});

test("predilute refuses when the diluent line is too small", () => {
  const p = P.plan([{ name: "Water", text: "2 \u00b5L" }, { name: "Primer", text: "0.5 \u00b5L" }]);
  const r = P.predilute(p.comps, ["Primer"]);
  assert.ok(!r.comps[1].pre);
  assert.strictEqual(r.notes.length, 1);
});

test("capacity warnings: 1.5 mL microcentrifuge tube and 0.2 mL PCR tube", () => {
  assert.strictEqual(P.capacityWarnings({ vessel: "micro", totalUl: 1500 }).length, 0);
  assert.match(P.capacityWarnings({ vessel: "micro", totalUl: 1501 })[0], /1\.5 mL microcentrifuge/);
  assert.strictEqual(P.capacityWarnings({ totalUl: 5000 }).length, 0, "a bottle-scale recipe has no tube limit");
  assert.strictEqual(P.capacityWarnings({ reactionUl: 200 }).length, 0);
  assert.match(P.capacityWarnings({ reactionUl: 250 })[0], /0\.2 mL PCR tube/);
});

test("tubeFor picks the vessel by total volume", () => {
  assert.strictEqual(P.tubeFor(100).id, "micro");
  assert.strictEqual(P.tubeFor(1500).id, "micro");
  assert.strictEqual(P.tubeFor(1501).id, "c15");
  assert.strictEqual(P.tubeFor(20000).id, "c50");
  assert.strictEqual(P.tubeFor(60000), null);
  assert.strictEqual(P.tubeFor(0), null);
});

test("tubeSvg layers are proportional and ordered water first", () => {
  const p = P.plan([{ name: "Enzyme", text: "2 \u00b5L" }, { name: "Water", text: "6 \u00b5L" }, { name: "Buffer", text: "2 \u00b5L" }]);
  const svg = P.tubeSvg(p.comps, p.totalUl, P.tubeFor(p.totalUl));
  const hs = [...svg.matchAll(/<rect [^>]*height="([\d.]+)"[^>]*fill="(#\w+)"/g)].filter((m) => m[2] !== "#F1F5F9");
  assert.strictEqual(hs.length, 3);
  const h = hs.map((m) => parseFloat(m[1]) - 0.4);
  assert.ok(Math.abs(h[0] / h[1] - 3) < 0.01, "water is 3x the buffer");
  assert.strictEqual(hs[0][2], P.COLORS.water);
  assert.strictEqual(hs[2][2], P.COLORS.enzyme);
  assert.match(svg, /stroke-dasharray/);
  assert.doesNotMatch(svg, /undefined|NaN/);
});

test("the component is wired in: hook, build list, styles, English only", () => {
  const read = (f) => fs.readFileSync(require("path").join(__dirname, "..", f), "utf8");
  assert.match(read("js/ui.js"), /XK\.resultDecorators/);
  assert.match(read("js/app.js"), /pipettingChecklist\.decorate/);
  assert.match(read("scripts/build-pages.mjs"), /js\/components/);
  assert.match(read("css/app.css"), /\.pc-panel/);
  assert.doesNotMatch(read("js/components/pipetting-checklist.js"), /[\u4e00-\u9fff]/);
  assert.ok(Object.keys(P.TOOLS).includes("pcr-mix") && Object.keys(P.TOOLS).includes("transfection-mix"));
});
