"use strict";
// Plot style: palettes, contour spacing, style sanitising and manual axis limits.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = {};
new Function("globalThis", fs.readFileSync(path.join(__dirname, "../js/lib/fcs-style.js"), "utf8"))(root);
const S = root.XK.fcsStyle;

test("palettes start and end on their published endpoints and stay monotone in lightness for grayscale", () => {
  assert.strictEqual(S.colourAt("viridis", 0), "#440154");
  assert.strictEqual(S.colourAt("viridis", 1), "#fde725");
  assert.strictEqual(S.colourAt("cividis", 0), "#00204d");
  const lum = (h) => parseInt(h.slice(1, 3), 16);
  let prev = 999;
  for (let t = 0; t <= 1.0001; t += 0.1) { const v = lum(S.colourAt("gray", t)); assert.ok(v <= prev); prev = v; }
  assert.match(S.colourAt("classic", 0.5), /^hsl\(120,/);
  assert.strictEqual(S.colourAt("viridis", 7), S.colourAt("viridis", 1), "t is clamped");
});
test("contour levels follow the chosen step and never reach the peak", () => {
  assert.deepStrictEqual(S.contourLevels(15), [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]);
  assert.strictEqual(S.contourLevels(5).length, 19);
  assert.strictEqual(S.contourLevels(10)[0], 0.1);
  assert.strictEqual(S.contourLevels(7).length, 9, "an unknown step falls back to 10%");
});
test("clean fills defaults and clamps hand-edited values", () => {
  const c = S.clean({ palette: "nope", opacity: 5, fs: 99, step: 3, grid: 1 });
  assert.deepStrictEqual(c, { palette: "classic", step: 10, opacity: 1, grid: true, fs: 16, parent: true, quad: true, axisTitles: true });
  assert.strictEqual(S.clean(null).fs, 12);
  assert.strictEqual(S.clean({ fs: 4 }).fs, 10);
});
test("manual range needs two numbers with max above min", () => {
  assert.deepStrictEqual(S.manualRange("-100", "2e5"), [-100, 200000]);
  assert.strictEqual(S.manualRange("", "5"), null);
  assert.strictEqual(S.manualRange("5", "5"), null);
  assert.strictEqual(S.manualRange("a", "5"), null);
});

test("the matrix layout honours a fixed column count and spacing", () => {
  const root2 = {};
  new Function("globalThis", fs.readFileSync(path.join(__dirname, "../js/lib/fcs-figure.js"), "utf8"))(root2);
  const F = root2.XK.fcsFigure;
  assert.ok(F, "XK.fcsFigure is defined");
  const a = F.matrixLayout(6, 1, 175), b = F.matrixLayout(6, 1, 175, { cols: 3 }), c = F.matrixLayout(6, 1, 175, { cols: 3, gap: 20 });
  assert.ok(b.height > a.height, "3 columns wrap to two rows");
  assert.strictEqual(b.cols, 3); assert.strictEqual(c.gap, 20); assert.ok(c.cellW < b.cellW, "wider spacing narrows the panels");
  assert.strictEqual(F.matrixLayout(6, 1, 175, { cols: 9 }).height, a.height, "out-of-range columns are ignored");
});
