/* The protocol graph's evaluator: order, conservation, and the states it must refuse. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {};
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/flow.js"), "utf8"))(root);
assert.ok(root.LK && root.LK.flow, "the module attaches itself to root.LK");
const F = root.LK.flow;

const stock = (id, name, volume, conc, extra) =>
  ({ id, type: "stock", params: Object.assign({ name, volume, conc }, extra || {}) });
const edge = (from, to, fromPort, toPort) => ({ from, to, fromPort: fromPort || "out", toPort: toPort || "in" });

test("steps run in topological order, whatever order they were written in", () => {
  const g = { nodes: [
    { id: "read", type: "readout", params: {} },
    { id: "mix", type: "mix", params: {} },
    stock("a", "DNA", 10, 50),
  ], edges: [edge("mix", "read"), edge("a", "mix")] };
  const r = F.evaluate(g);
  assert.deepStrictEqual(r.order, ["a", "mix", "read"]);
  assert.strictEqual(r.cyclic, false);
});

test("a loop is reported rather than hung on", () => {
  const g = { nodes: [
    { id: "m1", type: "mix", params: {} },
    { id: "m2", type: "mix", params: {} },
  ], edges: [edge("m1", "m2"), edge("m2", "m1")] };
  const r = F.evaluate(g);
  assert.strictEqual(r.cyclic, true);
  assert.strictEqual(r.order.length, 0);
  assert.ok(r.issues.every((i) => i.level === "err"));
  assert.ok(r.issues.some((i) => /loop/.test(i.text)));
});

test("mixing conserves amount, so C1V1 falls out of it", () => {
  // 10 µL of 100 ng/µL into 90 µL of buffer is 1000 ng in 100 µL = 10 ng/µL.
  const g = { nodes: [
    stock("dna", "Insert", 10, 100, { kind: "dna", bp: 1000 }),
    stock("buf", "Buffer", 90, 0, { kind: "buffer" }),
    { id: "mix", type: "mix", params: {} },
    { id: "read", type: "readout", params: {} },
  ], edges: [edge("dna", "mix"), edge("buf", "mix"), edge("mix", "read")] };
  const r = F.evaluate(g);
  const tube = r.ports.read.out;
  assert.strictEqual(tube.volume, 100);
  const [sp] = F.concentrations(tube);
  assert.strictEqual(sp.amount, 1000, "the mass does not change on dilution");
  assert.ok(Math.abs(sp.conc - 10) < 1e-12, "C1V1 = C2V2");
});

test("making up to a final volume dilutes, and overfilling it is refused", () => {
  const base = () => ({ nodes: [
    stock("dna", "Insert", 10, 100, { kind: "dna" }),
    { id: "mix", type: "mix", params: { finalVolume: 50 } },
  ], edges: [edge("dna", "mix")] });

  const ok = F.evaluate(base());
  assert.strictEqual(ok.ports.mix.out.volume, 50);
  assert.ok(Math.abs(F.concentrations(ok.ports.mix.out)[0].conc - 20) < 1e-12, "1000 ng in 50 µL");
  assert.strictEqual(ok.issues.filter((i) => i.level === "err").length, 0);

  const over = base();
  over.nodes[1].params.finalVolume = 5;      // less than the 10 µL going in
  const bad = F.evaluate(over);
  const err = bad.issues.find((i) => i.level === "err");
  assert.ok(err, "a negative diluent volume is an error");
  assert.match(err.text, /more than the 5\.00 µL/);
  // And the tube is left as the parts, not silently shrunk to something impossible.
  assert.strictEqual(bad.ports.mix.out.volume, 10);
});

test("an enzyme is dead after a step at or above its inactivation temperature", () => {
  const g = (temp) => ({ nodes: [
    stock("dna", "Plasmid", 10, 50, { kind: "dna", bp: 5000 }),
    stock("enz", "EcoRI", 1, 10, { kind: "enzyme" }),
    { id: "mix", type: "mix", params: {} },
    { id: "heat", type: "incubate", params: { temp, minutes: 20 } },
  ], edges: [edge("dna", "mix"), edge("enz", "mix"), edge("mix", "heat")] });

  const warm = F.evaluate(g(37));
  assert.ok(warm.ports.heat.out.species.find((s) => s.name === "EcoRI").active, "37 °C leaves it working");
  assert.strictEqual(warm.issues.filter((i) => /inactivated/.test(i.text)).length, 0);

  const hot = F.evaluate(g(65));
  assert.strictEqual(hot.ports.heat.out.species.find((s) => s.name === "EcoRI").active, false);
  assert.ok(hot.issues.some((i) => /EcoRI/.test(i.text) && /inactivated/.test(i.text)));
  // The DNA is untouched by heat here - only things with a threshold are affected.
  assert.ok(hot.ports.heat.out.species.find((s) => s.name === "Plasmid").active);
});

test("a spin sends what sediments to the pellet and leaves the rest above it", () => {
  const g = { nodes: [
    stock("cells", "Cells", 1000, 2, { kind: "cells" }),
    stock("medium", "Medium", 0, 0, { kind: "buffer" }),
    { id: "spin", type: "spin", params: { rcf: 500, minutes: 5, pelletVolume: 20 } },
  ], edges: [edge("cells", "spin"), edge("medium", "spin")] };
  const r = F.evaluate(g);
  assert.strictEqual(r.ports.spin.pellet.volume, 20);
  assert.strictEqual(r.ports.spin.sup.volume, 980);
  // Every cell goes down; nothing is left in the supernatant.
  assert.strictEqual(r.ports.spin.pellet.species.find((s) => s.name === "Cells").amount, 2000);
  assert.strictEqual(r.ports.spin.sup.species.length, 0);
});

test("a dissolved species is only carried over in the pellet's own volume", () => {
  const g = { nodes: [
    stock("salt", "NaCl", 100, 1, { kind: "buffer" }),
    { id: "spin", type: "spin", params: { rcf: 10000, minutes: 5, pelletVolume: 10 } },
  ], edges: [edge("salt", "spin")] };
  const r = F.evaluate(g);
  // 10 of 100 µL stays behind, so a tenth of the salt goes with it - and the concentration in both
  // fractions is unchanged, which is the point: a spin does not concentrate what is dissolved.
  assert.ok(Math.abs(r.ports.spin.pellet.species[0].amount - 10) < 1e-12);
  assert.ok(Math.abs(r.ports.spin.sup.species[0].amount - 90) < 1e-12);
  assert.ok(Math.abs(F.concentrations(r.ports.spin.sup)[0].conc - 1) < 1e-12);
  assert.ok(r.issues.some((i) => /does not concentrate/.test(i.text)));
});

test("one port feeding two steps splits the tube instead of duplicating it", () => {
  const g = { nodes: [
    stock("a", "DNA", 20, 10, { kind: "dna" }),
    { id: "m1", type: "mix", params: {} },
    { id: "m2", type: "mix", params: {} },
  ], edges: [edge("a", "m1"), edge("a", "m2")] };
  const r = F.evaluate(g);
  assert.strictEqual(r.ports.m1.out.volume, 10, "half each, not twenty twice");
  assert.strictEqual(r.ports.m2.out.volume, 10);
  const total = r.ports.m1.out.species[0].amount + r.ports.m2.out.species[0].amount;
  assert.strictEqual(total, 200, "and the amount is conserved across the split");
});

test("the states that cannot happen are refused", () => {
  const zero = F.evaluate({ nodes: [stock("a", "DNA", 0, 10)], edges: [] });
  assert.ok(zero.issues.some((i) => i.level === "err" && /volume greater than zero/.test(i.text)));

  const orphan = F.evaluate({ nodes: [{ id: "m", type: "mix", params: {} }], edges: [] });
  assert.ok(orphan.issues.some((i) => i.level === "err" && /Nothing is connected/.test(i.text)));

  const fast = F.evaluate({ nodes: [stock("a", "Cells", 100, 1, { kind: "cells" }),
    { id: "s", type: "spin", params: { rcf: 50000, minutes: 1 } }], edges: [edge("a", "s")] });
  assert.ok(fast.issues.some((i) => i.level === "err" && /rated for/.test(i.text)));

  const cold = F.evaluate({ nodes: [stock("a", "DNA", 10, 1), { id: "i", type: "incubate", params: { temp: 400, minutes: 1 } }],
    edges: [edge("a", "i")] });
  assert.ok(cold.issues.some((i) => i.level === "err" && /outside anything a block/.test(i.text)));

  const dry = F.evaluate({ nodes: [stock("a", "DNA", 0, 0), { id: "r", type: "readout", params: {} }], edges: [edge("a", "r")] });
  assert.ok(dry.issues.some((i) => i.level === "err" && /volume is zero/.test(i.text)));
});

test("a template is cut only while an enzyme is still alive", () => {
  const g = (stopFirst) => ({ nodes: [
    stock("p", "Plasmid", 10, 100, { kind: "dna", bp: 5400, cutsTo: "3400, 2000" }),
    stock("e", "EcoRI", 1, 20, { kind: "enzyme", tInact: 65 }),
    { id: "mx", type: "mix", params: {} },
    { id: "step", type: "incubate", params: { temp: stopFirst ? 65 : 37, minutes: 60 } },
  ], edges: [edge("p", "mx"), edge("e", "mx"), edge("mx", "step")] });

  const digested = F.evaluate(g(false));
  const dna = digested.ports.step.out.species.filter((s) => s.kind === "dna");
  assert.deepStrictEqual(dna.map((s) => s.bp).sort((a, b) => b - a), [3400, 2000]);
  // Mass splits by length, and the total is unchanged: 1000 ng over 5400 bp.
  const total = dna.reduce((a, s) => a + s.amount, 0);
  assert.ok(Math.abs(total - 1000) < 1e-9);
  assert.ok(Math.abs(dna.find((s) => s.bp === 3400).amount - 1000 * (3400 / 5400)) < 1e-9);

  // Heat the enzyme first and nothing is cut - the failure this is here to show.
  const killed = F.evaluate(g(true));
  const uncut = killed.ports.step.out.species.filter((s) => s.kind === "dna");
  assert.strictEqual(uncut.length, 1);
  assert.strictEqual(uncut[0].bp, 5400);
  assert.ok(killed.issues.some((i) => /inactivated/.test(i.text)));
});
