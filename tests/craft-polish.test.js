"use strict";
// Craft pass: number formatter, SVG export hygiene, and that the polish hooks exist.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const U = require("../js/lib/units.js");

test("formatSciNumber removes floating-point noise and strips zeros", () => {
  const f = U.formatSciNumber;
  assert.strictEqual(f(19.999999999999996), "20");
  assert.strictEqual(f(0.1 + 0.2), "0.3");
  assert.strictEqual(f(1.5000), "1.5");
  assert.strictEqual(f(0), "0");
  assert.strictEqual(f(16060), "16,060");
  assert.strictEqual(f(NaN), "\u2013");
  assert.strictEqual(f(-2.50), "\u22122.5");
});
test("formatSciNumber writes extreme magnitudes as x 10^n", () => {
  const f = U.formatSciNumber;
  assert.strictEqual(f(0.000015), "1.5 \u00d7 10\u207b\u2075");
  assert.strictEqual(f(2.5e9), "2.5 \u00d7 10\u2079");
  assert.strictEqual(f(0.000015, 4, { plain: true }), "1.5e-5");
  assert.strictEqual(f(-3e-7, 3, { plain: true }), "-3e-7");
});
test("units.fmt no longer shows representation noise", () => {
  assert.strictEqual(U.fmt(19.999999999999996), "20");
  assert.ok(!/\d{8,}/.test(U.fmt(0.30000000000000004)));
});
test("plot export keeps the sans-serif stack and rounds coordinates", () => {
  const src = fs.readFileSync(path.join(__dirname, "../js/lib/plot.js"), "utf8");
  assert.ok(src.includes("-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"));
  assert.ok(src.includes("roundGeometry(copy)"));
});
test("polish hooks are wired", () => {
  const app = fs.readFileSync(path.join(__dirname, "../js/app.js"), "utf8");
  assert.ok(app.includes("focusPrimaryInput"));
  assert.ok(/e\.key !== "Enter" \|\| !\(e\.metaKey \|\| e\.ctrlKey\)/.test(app));
  const css = fs.readFileSync(path.join(__dirname, "../css/app.css"), "utf8");
  assert.ok(css.includes("cubic-bezier(0.16, 1, 0.3, 1)"));
  assert.ok(css.includes("font-variant-numeric: tabular-nums"));
});
