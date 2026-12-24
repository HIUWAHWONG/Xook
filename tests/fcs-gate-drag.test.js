/* Polygon gate dragging: one vertex moves alone, the interior drag moves every vertex equally. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {};
for (const f of ["stats", "fcs-parser", "fcs-gate"]) new Function("globalThis", fs.readFileSync(path.join(__dirname, "../js/lib/" + f + ".js"), "utf8"))(root);
const G = root.XK.fcsGate;
const poly = [[0, 0], [10, 0], [10, 10], [0, 10]];

test("vertex drag moves only that vertex", () => {
  const out = G.dragPolygon(poly, { kind: "vertex", i: 2 }, 3, 4, { x: 13, y: 14 });
  assert.deepStrictEqual(out[2], [13, 14]);
  [0, 1, 3].forEach((i) => assert.deepStrictEqual(out[i], poly[i]));
  assert.deepStrictEqual(poly[2], [10, 10], "snapshot is not mutated");
});

test("interior drag translates every vertex equally", () => {
  const out = G.dragPolygon(poly, { kind: "move" }, 2.5, -1, { x: 0, y: 0 });
  out.forEach((v, i) => assert.deepStrictEqual(v, [poly[i][0] + 2.5, poly[i][1] - 1]));
  assert.ok(Math.abs(G.polygonArea(out) - G.polygonArea(poly)) < 1e-9, "area is unchanged by a rigid move");
});

test("viewer wires a 12 px handle hit area and the shared drag helper", () => {
  const src = fs.readFileSync(path.join(__dirname, "../js/tools/fcs-viewer.js"), "utf8");
  assert.match(src, /fcs-handle-hit/);
  assert.match(src, /r: 12/);
  assert.match(src, /G\.dragPolygon\(/);
});
