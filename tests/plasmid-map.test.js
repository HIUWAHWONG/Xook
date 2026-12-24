const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const pdf = require("../js/lib/pdf-svg.js");

// A tiny stand-in for the SVG DOM: enough for the writer, which only reads attributes, children and text.
const node = (tag, attrs, kids, text) => ({ nodeType: 1, tagName: tag, children: kids || [], textContent: text || "", getAttribute: (k) => (k in (attrs || {}) ? attrs[k] : null) });

test("arc conversion ends exactly at the requested point", () => {
  const out = [];
  pdf.arcToCurves(100, 0, 100, 0, 1, 0, 100, out);   // quarter circle, positive sweep
  assert.strictEqual(out.length, 1);
  const nums = out[0].split(" ").map(Number);
  assert.ok(Math.abs(nums[4]) < 1e-2 && Math.abs(nums[5] - 100) < 1e-2);
  // control points stay near the circle (radius 100): a cubic quarter arc bulges by < 0.03%
  // the first control point of a unit quarter arc sits at (r, 0.5523 r), so the centre was found correctly
  assert.ok(Math.abs(nums[0] - 100) < 0.1 && Math.abs(nums[1] - 55.23) < 0.1);
});

test("path parser handles M A Z and a large arc", () => {
  const ops = pdf.pathOps("M10 10 A50 50 0 1 1 60 60 Z");
  assert.ok(ops[0].endsWith(" m") && ops[ops.length - 1] === "h" && ops.length > 3);
});

test("text width uses Helvetica metrics", () => {
  assert.strictEqual(Math.round(pdf.textWidth("i", 1000, false)), 222);
  assert.ok(pdf.textWidth("Hello", 10, true) > pdf.textWidth("Hello", 10, false));
});

test("toPDF writes a one-page vector PDF with an xref that points at its objects", () => {
  const svg = node("svg", { width: "200", height: "100", viewBox: "0 0 200 100" }, [
    node("rect", { x: 0, y: 0, width: 200, height: 100, fill: "#ffffff" }),
    node("path", { d: "M10 50 A40 40 0 0 1 90 50", fill: "none", stroke: "#d12f2f", "stroke-width": 5 }),
    node("polygon", { points: "100,10 120,10 110,30", fill: "#0a66ff" }),
    node("text", { x: 100, y: 90, "font-size": 12, "text-anchor": "middle", fill: "#111827" }, [], "AmpR (1..861) \u00b7 test")
  ]);
  const bytes = pdf.toPDF(svg);
  const s = Buffer.from(bytes).toString("latin1");
  assert.match(s, /^%PDF-1\.4/);
  assert.match(s, /\/Count 1/);
  assert.match(s, /\/MediaBox \[0 0 150 75\]/);
  assert.match(s, / c\n/);       // Bezier arc segments
  assert.match(s, /\(AmpR \\\(1\.\.861\\\) \\267 test\) Tj/);
  const start = +/startxref\n(\d+)/.exec(s)[1];
  assert.strictEqual(s.slice(start, start + 4), "xref");
  const first = +/0000000000 65535 f \n(\d{10})/.exec(s)[1];
  assert.strictEqual(s.slice(first, first + 7), "1 0 obj");
});

test("tool wiring: live redraw, rows, exports, credit, forbidden names", () => {
  const src = fs.readFileSync(__dirname + "/../js/tools/plasmid-map.js", "utf8");
  assert.ok(!/Redraw Map/.test(src), "no manual redraw button");
  for (const s of ["Download SVG", "Download PNG (300 DPI)", "Download PDF", "Export GenBank (.gb)", "+ Add Feature", "Transparent", "Bulk paste / import .gb or FASTA", "XK.credit.toggle", "plasmid-view", "XK.plasmidEdit.banner"].map((x) => x.replace("plasmid-view", "plasmidView")))
    assert.ok(src.includes(s), s);
  assert.ok(src.includes("illustrative"), "presets are labelled illustrative");
  assert.ok(!/innerHTML\s*\+=/.test(src));
  // The repository-wide legal scan (fcs-parser.test.js) already covers these files for third-party names.
  const css = fs.readFileSync(__dirname + "/../css/app.css", "utf8");
  assert.match(css, /\.pm-grid\s*\{[^}]*grid-template-columns/);
  assert.match(css, /@media \(max-width: 1023px\)[\s\S]*\.pm-grid \{ display: flex; flex-direction: column/);
  const lib = fs.readFileSync(__dirname + "/../js/app.js", "utf8");
  assert.ok(lib.includes('pdfsvg: "js/lib/pdf-svg.js"'));
});
