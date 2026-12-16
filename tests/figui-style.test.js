/* Label repulsion in js/lib/plot.js and the Style drawer logic in js/lib/figui.js.
   The drawer's DOM work is checked against a tiny fake element tree. */
const test = require("node:test");
const assert = require("node:assert");
globalThis.document = { createElementNS: () => ({ setAttribute() {}, appendChild() {} }) };
require("../js/lib/plot.js");
require("../js/ui.js");
require("../js/lib/figui.js");
const { repelLabels } = globalThis.XK.plot;
const F = globalThis.XK.figui;

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const bounds = { left: 40, top: 20, right: 600, bottom: 400 };

test("repelLabels separates labels that start on top of each other", () => {
  // Nine samples in one tight cluster, plus three exact duplicates.
  const items = [];
  for (let i = 0; i < 9; i++) items.push({ x: 300 + (i % 3) * 3, y: 200 + Math.floor(i / 3) * 3, text: "Sample_" + i, fontSize: 11, r: 6 });
  for (let i = 0; i < 3; i++) items.push({ x: 300, y: 200, text: "Dup_" + i, fontSize: 11, r: 6 });
  const out = repelLabels(items, bounds);
  assert.strictEqual(out.length, items.length);
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    assert.ok(!overlap(out[i], out[j]), `labels ${i} and ${j} still intersect`);
  }
});

test("repelLabels keeps boxes inside the bounds and is deterministic", () => {
  const items = [{ x: 45, y: 25, text: "corner", fontSize: 11, r: 6 }, { x: 598, y: 398, text: "far corner label", fontSize: 11, r: 6 }];
  const a = repelLabels(items, bounds), b = repelLabels(items, bounds);
  assert.deepStrictEqual(a, b);
  for (const o of a) assert.ok(o.x >= bounds.left && o.y >= bounds.top && o.x + o.w <= bounds.right && o.y + o.h <= bounds.bottom);
});

test("repelLabels draws a leader only for a label pushed away from its point", () => {
  const lone = repelLabels([{ x: 300, y: 200, text: "alone", fontSize: 11, r: 6 }], bounds)[0];
  assert.strictEqual(lone.leader, null);
  const crowd = repelLabels(Array.from({ length: 12 }, (_, i) => ({ x: 300, y: 200, text: "S" + i, fontSize: 11, r: 6 })), bounds);
  assert.ok(crowd.some((c) => c.leader && c.leader.x1 === 300 && c.leader.y1 === 200));
});

// A minimal element tree with just what applyStyle touches.
function el(tag, attrs, text) {
  const a = Object.assign({}, attrs);
  const e = { tagName: tag, localName: tag, parentNode: null, children: [], textContent: text || "",
    getAttribute: (k) => (k in a ? a[k] : null), setAttribute: (k, v) => { a[k] = String(v); },
    removeAttribute: (k) => { delete a[k]; }, attrs: a,
    querySelectorAll() { const r = []; const walk = (n) => n.children.forEach((c) => { r.push(c); walk(c); }); walk(e); return r; } };
  return e;
}
function figure() {
  const svg = el("svg", { width: 640, height: 420, viewBox: "0 0 640 420", "data-palette": "bright" });
  const add = (parent, c) => { c.parentNode = parent; parent.children.push(c); return c; };
  const bg = add(svg, el("rect", { fill: "#ffffff", "data-role": "bg" }));
  const grid = add(svg, el("g", { "data-layer": "grid" })), data = add(svg, el("g", { "data-layer": "data" }));
  const axes = add(svg, el("g", { "data-layer": "axes" })), labels = add(svg, el("g", { "data-layer": "labels" }));
  add(grid, el("line", { stroke: "#eee", "stroke-width": 1 }));
  const dot = add(data, el("circle", { fill: "#0a66ff", stroke: "#fff", "stroke-width": 1.5 }));
  const second = add(data, el("circle", { fill: "#ff6b35" }));
  const axis = add(axes, el("line", { stroke: "#1a1a1a", "stroke-width": 1.2 }));
  const tick = add(labels, el("text", { "font-size": 13 }, "0.5"));
  const title = add(labels, el("text", { "font-size": 16, "data-role": "title" }, "Old title"));
  const xl = add(labels, el("text", { "font-size": 14, "data-role": "xlabel" }, "x"));
  return { svg, bg, grid, dot, second, axis, tick, title, xl };
}

test("custom title and axis labels overwrite the drawn text, and empty restores it", () => {
  const f = figure();
  const st = Object.assign(F.defaultStyle(), { title: "My PCA", xLabel: "PC1" });
  F.applyStyle(f.svg, st, false);
  assert.strictEqual(f.title.textContent, "My PCA");
  assert.strictEqual(f.xl.textContent, "PC1");
  F.applyStyle(f.svg, F.defaultStyle(), false);
  assert.strictEqual(f.title.textContent, "Old title");
  assert.strictEqual(f.xl.textContent, "x");
});

test("presets change size, grid and stroke widths, and Standard restores them", () => {
  const f = figure();
  F.applyStyle(f.svg, Object.assign(F.defaultStyle(), { preset: "journal" }), false);
  assert.ok(Math.abs(parseFloat(f.svg.getAttribute("width")) - 321.26) < 0.01);
  assert.strictEqual(f.grid.getAttribute("display"), "none");
  assert.ok(parseFloat(f.axis.getAttribute("stroke-width")) > 1.2);
  F.applyStyle(f.svg, Object.assign(F.defaultStyle(), { preset: "slide" }), false);
  assert.strictEqual(f.svg.getAttribute("width"), "640");
  assert.strictEqual(f.grid.getAttribute("display"), null);
  assert.ok(parseFloat(f.tick.getAttribute("font-size")) > 13);
  assert.ok(parseFloat(f.dot.getAttribute("stroke-width")) > 1.5);
  F.applyStyle(f.svg, F.defaultStyle(), false);
  assert.strictEqual(f.tick.getAttribute("font-size"), "13");
  assert.strictEqual(f.axis.getAttribute("stroke-width"), "1.2");
});

test("palettes swap series colours by position and Default puts them back", () => {
  const f = figure();
  F.applyStyle(f.svg, Object.assign(F.defaultStyle(), { palette: "okabe" }), false);
  assert.strictEqual(f.dot.getAttribute("fill"), F.STYLE_PALETTES.okabe[0]);
  assert.strictEqual(f.second.getAttribute("fill"), F.STYLE_PALETTES.okabe[1]);
  assert.strictEqual(f.dot.getAttribute("stroke"), "#fff"); // not a palette colour, so unchanged
  F.applyStyle(f.svg, F.defaultStyle(), false);
  assert.strictEqual(f.dot.getAttribute("fill"), "#0a66ff");
});

test("transparent background applies to exports only and reaches the PNG options", () => {
  const f = figure();
  const st = Object.assign(F.defaultStyle(), { transparent: true });
  F.applyStyle(f.svg, st, false);
  assert.strictEqual(f.bg.getAttribute("fill-opacity"), null);
  F.applyStyle(f.svg, st, true);
  assert.strictEqual(f.bg.getAttribute("fill-opacity"), "0");
  assert.deepStrictEqual(F.pngOptions(st), { transparent: true });
  assert.deepStrictEqual(F.pngOptions(F.defaultStyle()), { transparent: false });
});
