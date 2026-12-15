/* Scales, ticks and number formatting for the figures. These are the parts of js/lib/plot.js
   that do not touch the DOM; the drawing itself is checked in a browser. */
const test = require("node:test");
const assert = require("node:assert");
globalThis.document = { createElementNS: () => ({ setAttribute() {}, appendChild() {} }) };
require("../js/lib/plot.js");
const P = globalThis.XK.plot;

test("tick steps round up to 1, 2, 2.5 or 5 times a power of ten", () => {
  assert.strictEqual(P.niceStep(0.0013), 0.002);
  assert.strictEqual(P.niceStep(3), 5);
  assert.strictEqual(P.niceStep(2.2), 2.5);
  assert.strictEqual(P.niceStep(7), 10);
  assert.strictEqual(P.niceStep(0), 1);
});

test("linear ticks are round numbers that cover the data", () => {
  const t = P.niceTicks(0, 0.83);
  assert.deepStrictEqual(t.ticks, [0, 0.2, 0.4, 0.6, 0.8, 1]); // no floating-point dust
  assert.ok(t.min <= 0 && t.max >= 0.83);
  assert.deepStrictEqual(P.niceTicks(-3, 17).ticks, [-5, 0, 5, 10, 15, 20]);
});

test("a flat series still gets an axis", () => {
  const t = P.niceTicks(5, 5);
  assert.ok(t.max > t.min, "the axis has a range");
  assert.ok(t.ticks.length >= 2);
});

test("log ticks are decades, with minors over a short range", () => {
  const t = P.logTicks(0.01, 30);
  assert.deepStrictEqual(t.ticks, [0.01, 0.1, 1, 10, 100]);
  assert.strictEqual(t.minors.length, 0, "five decades is too many for minor ticks");
  assert.ok(P.logTicks(1, 100).minors.includes(20));
  assert.deepStrictEqual(P.logTicks(0, 10).ticks, [1, 10], "a non-positive minimum falls back");
});

test("tick labels follow the step's precision", () => {
  assert.strictEqual(P.fmtTick(0.25, 0.05), "0.25");
  assert.strictEqual(P.fmtTick(1500, 500), "1500");
  assert.strictEqual(P.fmtTick(0, 0.1), "0");
  assert.strictEqual(P.fmtTick(0.00002), "2e-5");
});

test("values are shown to four significant figures", () => {
  assert.strictEqual(P.fmtVal(1234.5678), "1235");
  assert.strictEqual(P.fmtVal(0.000123456), "0.0001235");
  assert.strictEqual(P.fmtVal(0.0000123456), "1.235e-5");
  assert.strictEqual(P.fmtVal(12), "12");
  assert.strictEqual(P.fmtVal(NaN), "—");
});

test("jitter is bounded and repeatable", () => {
  for (let i = 0; i < 50; i++) {
    const j = P.jitter(i, 3);
    assert.ok(j >= -1 && j <= 1, "within ±1");
  }
  assert.strictEqual(P.jitter(7, 2), P.jitter(7, 2), "the same point lands in the same place twice");
  assert.notStrictEqual(P.jitter(7, 2), P.jitter(8, 2));
});
