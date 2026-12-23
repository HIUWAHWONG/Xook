/* The multi-panel assembler: grid placement, y-axis spine alignment and the figure basket. */
const test = require("node:test");
const assert = require("node:assert");
const { install } = require("./helpers/fake-dom.js");
install();
// A minimal localStorage for the basket.
const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
require("../js/lib/plot.js");
require("../js/ui.js");
require("../js/lib/figui.js");
require("../js/lib/figassemble.js");
const A = globalThis.XK.figassemble, F = globalThis.XK.figui, B = globalThis.XK.figbasket;

const panel = (w, h, spine, extra) => Object.assign({ id: "p" + w + spine, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + 'mm" height="' + h + 'mm" viewBox="0 0 ' + w + " " + h + '" data-plot-left="' + spine + '"><rect width="' + w + '" height="' + h + '" fill="#fff"/><text x="1" y="3" font-size="2.12">axis</text></svg>', widthMm: w, heightMm: h, spineMm: spine, trimMm: 0 }, extra);

test("a 2x2 grid puts both panels of a column on the same spine x, to the thousandth of a millimetre", () => {
  const panels = [panel(89, 66.75, 8.2), panel(89, 66.75, 12.9), panel(89, 66.75, 13.7), panel(89, 66.75, 9.4)];
  const p = A.plan(panels, { widthMm: 183, layout: "2x2" });
  // column 0: panels a (index 0) and c (index 2)
  const spine = (i) => p.cells[i].x + panels[i].spineMm * p.cells[i].scale;
  assert.ok(Math.abs(spine(0) - spine(2)) < 1e-3, `${spine(0)} vs ${spine(2)}`);
  assert.ok(Math.abs(spine(1) - spine(3)) < 1e-3);
  assert.ok(Math.abs(p.columns[0].maxMarginLeftMm - 13.7) < 1e-3, "the widest left margin of the column is the spine");
  assert.ok(p.cells[0].offsetMm > 0 && p.cells[2].offsetMm === 0, "the narrower margin is padded more");
  assert.ok(Math.abs(p.cells[0].spineX - spine(0)) < 1e-3);
});

test("cells sit on a 2 mm gutter grid and never leave the frame", () => {
  const panels = [panel(89, 60, 9), panel(89, 60, 9), panel(89, 50, 9), panel(89, 50, 9)];
  const p = A.plan(panels, { widthMm: 183, layout: "2x2" });
  assert.strictEqual(A.GUTTER_MM, 2);
  assert.ok(Math.abs(p.cellWidthMm - 90.5) < 1e-9);
  assert.ok(Math.abs(p.cells[1].cellX - p.cells[0].cellX - (p.cellWidthMm + 2)) < 1e-9);
  assert.ok(Math.abs(p.cells[2].y - (p.cells[0].y + Math.max(60 * p.scale, 60 * p.scale) + 2)) < 1e-3);
  for (const c of p.cells) assert.ok(c.x + panels[c.index].widthMm * c.scale <= 183 + 1e-6);
  assert.ok(p.scale <= 1.25 && p.scale >= 1);
});

test("one scale for every panel: the tightest column sets it", () => {
  const panels = [panel(120, 60, 10), panel(89, 60, 10)];
  const p = A.plan(panels, { widthMm: 183, layout: "1x2" });
  assert.ok(p.scale < 1, "a 120 mm panel does not fit a 90.5 mm cell at 100%");
  assert.ok(Math.abs(120 * p.scale - 90.5) < 1e-6);
  assert.strictEqual(p.cells[0].scale, p.cells[1].scale);
});

test("layouts: 1 left + 2 stacked right, and 1 top banner + 2 bottom", () => {
  const L = A.plan([panel(89, 130, 9), panel(89, 60, 9), panel(89, 60, 9)], { widthMm: 183, layout: "1L2R" });
  assert.strictEqual(L.cells[0].y, 0);
  assert.ok(L.cells[0].cellH >= 130 * L.scale - 1e-6, "the left panel spans both rows");
  assert.strictEqual(L.cells[1].x > L.cells[0].x, true);
  assert.ok(Math.abs(L.cells[1].spineX - L.cells[2].spineX) < 1e-6, "the two stacked on the right share a spine");
  const T = A.plan([panel(183, 50, 9), panel(89, 60, 9), panel(89, 60, 9)], { widthMm: 183, layout: "1T2B" });
  assert.strictEqual(T.cells[0].cellW, 183);
  assert.ok(T.cells[1].y > T.cells[0].y && T.cells[1].y === T.cells[2].y);
});

test("panels without an axis are placed without spine alignment", () => {
  const p = A.plan([panel(89, 60, 0), panel(89, 60, 10)], { widthMm: 183, layout: "1x2" });
  assert.strictEqual(p.cells[0].offsetMm, 0);
  assert.strictEqual(p.cells[0].spineX, null);
});

test("assemble: millimetre frame, live text kept, letters per journal case, guides only on request", () => {
  const panels = [panel(89, 60, 9), panel(89, 60, 11), panel(89, 60, 10)];
  const a = A.assemble(panels, { frame: "nature_double", layout: "2x2", guides: true });
  assert.ok(/^<svg [^>]*width="183mm"/.test(a.svg));
  assert.ok(a.svg.includes('viewBox="0 0 183 ' + +a.heightMm.toFixed(3) + '"'));
  assert.strictEqual((a.svg.match(/>axis<\/text>/g) || []).length, 3, "every panel's text survives");
  assert.ok(/>a<\/text>/.test(a.svg) && />b<\/text>/.test(a.svg) && />c<\/text>/.test(a.svg), "Nature letters are lower case");
  assert.ok(/font-size="2\.822" font-weight="700"/.test(a.svg), "8 pt bold corner letters");
  assert.ok(/data-guide/.test(a.svg));
  assert.ok(!/data-guide/.test(A.assemble(panels, { frame: "cell_double", layout: "2x2" }).svg));
  const cell = A.assemble(panels, { frame: "cell_double", layout: "2x2" });
  assert.ok(/>A<\/text>/.test(cell.svg) && /font-size="3\.175" font-weight="700"/.test(cell.svg), "Cell: 9 pt upper case");
  assert.ok(/^<svg [^>]*width="174mm"/.test(cell.svg));
  const px = A.assemble(panels, { frame: "nature_double", px: true });
  assert.ok(Math.abs(parseFloat(/width="([\d.]+)"/.exec(px.svg)[1]) - 183 * 96 / 25.4) < 0.01);
});

test("trim shortens a cell and clips the panel", () => {
  const a = A.assemble([panel(89, 60, 9, { trimMm: 10 }), panel(89, 60, 9)], { frame: "nature_double", layout: "1x2" });
  assert.ok(/clip-path="url\(#xk-clip-0\)"/.test(a.svg) && /<clipPath id="xk-clip-0">/.test(a.svg));
  assert.ok(a.plan.cells[0].cellH <= 60 * a.plan.scale + 1e-9);
});

test("a real figure keeps its spine through printSVGString and the basket", () => {
  const P = globalThis.XK.plot;
  P.toSVGString = (s) => '<?xml version="1.0" encoding="UTF-8"?>\n' + new globalThis.XMLSerializer().serializeToString(s);
  const j = F.journalOpts("nature_single");
  const fig = P.figure({ width: j.width, height: j.height, print: j.print, fontSize: j.fontSize, lineWidth: j.lineWidth, tickLength: j.tickLength, yLabel: "Signal (a.u.)" });
  fig.xBand(["a", "b"]); fig.yAxis(0, 5000); fig.axes();
  const text = F.printSVGString(fig.svg, { tool: "barplot" });
  const m = B.measure(text);
  assert.ok(Math.abs(m.widthMm - 89) < 0.01);
  assert.ok(Math.abs(m.spineMm - fig.pad.left * 25.4 / 96) < 0.01, `${m.spineMm} vs ${fig.pad.left * 25.4 / 96}`);
  const r = B.add(text, { tool: "barplot", title: "Bar plot" });
  assert.ok(r.ok && r.count === 1);
  assert.strictEqual(B.read()[0].spineMm, m.spineMm);
});

test("the basket keeps eight figures and says why a ninth is refused", () => {
  B.clear();
  const svg = '<svg width="89mm" height="60mm" viewBox="0 0 89 60" data-plot-left="9"><g/></svg>';
  for (let i = 0; i < 8; i++) assert.ok(B.add(svg, { title: "f" + i }).ok);
  const ninth = B.add(svg, {});
  assert.ok(!ninth.ok && /holds 8/.test(ninth.reason));
  assert.strictEqual(B.count(), 8);
  const first = B.read()[0].id;
  B.move(first, 1);
  assert.strictEqual(B.read()[1].id, first);
  B.remove(first);
  assert.strictEqual(B.count(), 7);
  assert.ok(!B.add("<svg></svg>", {}).ok, "a figure without a size is refused");
  assert.ok(typeof B.KEY === "string" && B.KEY === "xook_figure_basket");
});
