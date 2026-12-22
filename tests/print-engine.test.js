/* The 5.0 print engine: text measurement, the zero-clipping margin solver, journal presets,
   Unicode scientific notation, the SVG state round trip, millimetre serialization and preflight. */
const test = require("node:test");
const assert = require("node:assert");
const { install, El } = require("./helpers/fake-dom.js");
install();
require("../js/lib/plot.js");
require("../js/ui.js");
require("../js/lib/figui.js");
const P = globalThis.XK.plot, F = globalThis.XK.figui;

test("measureTextMm: fallback widths follow Arial and scale with the point size", () => {
  // A digit is 556/1000 em; at 10 pt (3.52778 mm) that is 1.9612 mm.
  assert.ok(Math.abs(P.measureTextMm("0", 10) - 0.556 * 10 * 0.352778) < 1e-4);
  assert.ok(Math.abs(P.measureTextMm("0000", 10) - 4 * P.measureTextMm("0", 10)) < 1e-9);
  assert.ok(Math.abs(P.measureTextMm("Ag", 20) - 2 * P.measureTextMm("Ag", 10)) < 1e-9);
  assert.ok(P.measureTextMm("Ag", 10, "bold") > P.measureTextMm("Ag", 10));
  assert.ok(Math.abs(P.MM_PER_PT - 0.352778) < 1e-6);
});

test("journal presets carry the exact widths and type sizes", () => {
  const J = F.JOURNAL;
  assert.deepStrictEqual([J.nature_single.width_mm, J.nature_single.tick_pt, J.nature_single.label_pt, J.nature_single.title_pt, J.nature_single.stroke_pt, J.nature_single.panel_pt, J.nature_single.panel_case], [89, 6, 7, 7.5, 0.75, 8, "lower"]);
  assert.deepStrictEqual([J.science_single.width_mm, J.science_single.tick_pt, J.science_single.stroke_pt, J.science_single.font], [57, 5.5, 0.6, "Helvetica, Arial, sans-serif"]);
  assert.deepStrictEqual([J.cell_double.width_mm, J.cell_double.tick_pt, J.cell_double.stroke_pt, J.cell_double.panel_pt], [174, 7, 1.0, 9]);
  assert.deepStrictEqual([J.screen_16_9.width_mm, J.screen_16_9.height_mm, J.screen_16_9.label_pt], [254, 142.88, 11]);
  assert.deepStrictEqual([J.pnas_single.width_mm, J.pnas_double.width_mm, J.elsevier_single.width_mm, J.elsevier_double.width_mm], [87, 178, 90, 190]);
  assert.strictEqual(F.journalHeightMm(J.nature_single), 66.75);
  assert.ok(F.journalHeightMm(J.nature_single, 10) <= 247, "never above the journal's maximum height");
});

test("formatScientificUnicode writes real superscripts", () => {
  assert.strictEqual(P.formatScientificUnicode(1.2e-5, 2), "1.2 \u00d7 10\u207b\u2075");
  assert.strictEqual(P.formatScientificUnicode(3.456e7, 3), "3.46 \u00d7 10\u2077");
  assert.strictEqual(P.formatScientificUnicode(1e-5, 2, { compact: true }), "10\u207b\u2075");
  assert.strictEqual(P.formatScientificUnicode(0), "0");
  assert.ok(!/e[+-]?\d/.test(P.fmtAxis(1.5e-6)), "an axis tick never shows e-notation");
});

// Every text of a figure must sit inside the SVG: x/y positions plus the measured width of the string.
function textBoxes(svg, widthPx) {
  const boxes = [];
  for (const t of svg.querySelectorAll("*")) {
    if (t.tagName !== "text") continue;
    const pt = parseFloat(t.getAttribute("font-size")) / P.PX_PER_PT;
    const w = P.mmToPx(P.measureTextMm(t.textContent, pt, t.getAttribute("font-weight") === "700" || t.getAttribute("font-weight") === "600" ? "bold" : "normal"));
    const x = parseFloat(t.getAttribute("x")), anchor = t.getAttribute("text-anchor");
    const rotated = /rotate\(-90/.test(t.getAttribute("transform") || "");
    if (rotated) boxes.push({ text: t.textContent, left: x - 0.905 * parseFloat(t.getAttribute("font-size")), right: x + 0.21 * parseFloat(t.getAttribute("font-size")) });
    else boxes.push({ text: t.textContent, left: anchor === "end" ? x - w : anchor === "middle" ? x - w / 2 : x, right: anchor === "end" ? x : anchor === "middle" ? x + w / 2 : x + w });
  }
  return boxes;
}

test("margin solver: no label clips at the border, even on a 57 mm column", () => {
  for (const key of ["science_single", "nature_single", "cell_double"]) {
    const j = F.journalOpts(key);
    const fig = P.figure({ width: j.width, height: j.height, font: j.font, fontSize: j.fontSize, lineWidth: j.lineWidth, tickLength: j.tickLength, print: j.print,
      xLabel: "Treatment", yLabel: "Relative expression (fold change)", title: "Expression" });
    fig.xBand(["Control", "Treated with inhibitor", "Vehicle"], 0.3);
    fig.yAxis(0, 123456);
    fig.axes();
    for (const b of textBoxes(fig.svg, j.width)) {
      assert.ok(b.left >= -0.01, `${key}: "${b.text}" clips on the left (${b.left.toFixed(2)})`);
      assert.ok(b.right <= j.width + 0.01, `${key}: "${b.text}" clips on the right`);
    }
    // marginLeft = widest y tick + y title height + 2.5 mm
    const yTick = Math.max(...fig.yTicksForTest || [0]);
    void yTick;
    const needMm = P.measureTextMm("120000", j.print.tickPt) + j.print.labelPt * P.MM_PER_PT * 1.2 + 2.5;
    assert.ok(fig.pad.left / P.PX_PER_MM >= needMm - 0.01, `${key}: left margin ${fig.pad.left / P.PX_PER_MM} mm < ${needMm} mm`);
    assert.ok(fig.plotWidth > 0 && fig.plotHeight > 0);
  }
});

test("a print figure uses the preset's point sizes for ticks, labels and strokes", () => {
  const j = F.journalOpts("nature_single");
  const fig = P.figure({ width: j.width, height: j.height, font: j.font, fontSize: j.fontSize, lineWidth: j.lineWidth, tickLength: j.tickLength, print: j.print, xLabel: "x", yLabel: "y" });
  fig.xAxis(0, 10); fig.yAxis(0, 10); fig.axes();
  const sizes = new Set(fig.svg.querySelectorAll("*").filter((e) => e.tagName === "text").map((e) => +(parseFloat(e.getAttribute("font-size")) / P.PX_PER_PT).toFixed(2)));
  assert.deepStrictEqual([...sizes].sort(), [6, 7]);
  const axisLine = fig.svg.querySelectorAll("*").find((e) => e.tagName === "line" && e.getAttribute("stroke-linecap") === "square");
  assert.ok(Math.abs(parseFloat(axisLine.getAttribute("stroke-width")) / P.PX_PER_PT - 0.75) < 1e-3);
  const tick = fig.svg.querySelectorAll("*").filter((e) => e.tagName === "line" && e.getAttribute("x1") !== e.getAttribute("x2") && e.getAttribute("y1") === e.getAttribute("y2"))[0];
  assert.ok(tick);
});

test("x ticks are thinned to one per 14 mm", () => {
  const j = F.journalOpts("science_single");   // 57 mm wide: at most 3 numeric x ticks
  const fig = P.figure({ width: j.width, height: j.height, print: j.print, fontSize: j.fontSize, lineWidth: j.lineWidth, tickLength: j.tickLength });
  fig.xAxis(0, 100, "linear", { tickCount: 10 }); fig.yAxis(0, 1); fig.axes();
  const labels = fig.svg.querySelectorAll("*").filter((e) => e.tagName === "text" && e.getAttribute("text-anchor") === "middle");
  assert.ok(labels.length <= Math.floor(fig.plotWidth / P.PX_PER_MM / 14), `${labels.length} x labels`);
});

test("bakeToMm: width, height and viewBox in millimetres, geometry scaled, text kept", () => {
  const svg = new El("svg");
  svg.setAttribute("width", "336.38"); svg.setAttribute("height", "252.28"); svg.setAttribute("viewBox", "0 0 336.38 252.28");
  const t = new El("text"); t.setAttribute("x", "100"); t.setAttribute("y", "50"); t.setAttribute("font-size", "8"); t.textContent = "IL-6"; svg.appendChild(t);
  const p = new El("path"); p.setAttribute("d", "M0,0L96,96A5,5 0 1,0 10,0Z"); p.setAttribute("stroke-width", "1"); svg.appendChild(p);
  const r = new El("text"); r.setAttribute("transform", "rotate(-90 20 100)"); svg.appendChild(r);
  const size = F.bakeToMm(svg);
  assert.strictEqual(svg.getAttribute("width"), size.widthMm + "mm");
  assert.ok(Math.abs(size.widthMm - 89) < 0.01);
  assert.strictEqual(svg.getAttribute("viewBox"), `0 0 ${size.widthMm} ${size.heightMm}`);
  assert.strictEqual(svg.getAttribute("xmlns"), "http://www.w3.org/2000/svg");
  assert.ok(Math.abs(parseFloat(t.getAttribute("x")) - 100 * 25.4 / 96) < 1e-3);
  assert.ok(Math.abs(parseFloat(t.getAttribute("font-size")) / P.MM_PER_PT - 6) < 0.01, "8 px is 6 pt");
  assert.strictEqual(t.textContent, "IL-6");
  assert.ok(/^M0 0L25\.4 25\.4A1\.3229 1\.3229 0 1 0 2\.6458 0Z$/.test(p.getAttribute("d")) || /A1\.3229 1\.3229 0 1 0 2\.6458 0Z/.test(p.getAttribute("d")), p.getAttribute("d"));
  assert.ok(/^rotate\(-90 5\.2917 26\.4583\)$/.test(r.getAttribute("transform")), r.getAttribute("transform"));
});

test("resolveCssColors replaces variables and currentColor", () => {
  const svg = new El("svg"); const a = new El("rect"); a.setAttribute("fill", "var(--panel)"); a.setAttribute("stroke", "currentColor"); svg.appendChild(a);
  F.resolveCssColors(svg);
  assert.strictEqual(a.getAttribute("fill"), "#ffffff");
  assert.strictEqual(a.getAttribute("stroke"), "#1a1a1a");
});

test("the SVG state survives a round trip, including markup characters in the data", () => {
  const state = { tool: "barplot", preset: "nature_single", palette: "okabe", style: { title: 'A "quoted" <title> & more' },
    data: { v: 1, f: { "Test": "t <test>" }, g: ["Control\tTreated\n1\t2\n"] } };
  const text = F.embedState('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="89mm"><g/></svg>', state);
  assert.ok(/<svg[^>]*><metadata id="xook-figure-state">/.test(text));
  const back = F.readSvgState(text);
  assert.strictEqual(back.format, "xook-figure");
  assert.deepStrictEqual(back.data, state.data);
  assert.strictEqual(back.style.title, state.style.title);
  assert.strictEqual(back.tool, "barplot");
  assert.strictEqual(F.readSvgState("<svg><g/></svg>"), null);
  assert.strictEqual(F.readSvgState('<svg><metadata id="xook-figure-state">not json</metadata></svg>'), null);
});

test("printSVGString makes an Illustrator-ready file that carries its state", () => {
  const j = F.journalOpts("nature_single");
  const fig = P.figure({ width: j.width, height: j.height, print: j.print, fontSize: j.fontSize, lineWidth: j.lineWidth, tickLength: j.tickLength, yLabel: "Signal" });
  fig.xBand(["a", "b"]); fig.yAxis(0, 5); fig.axes(); fig.bar(0, 3);
  globalThis.XK.plot.toSVGString = (s) => '<?xml version="1.0" encoding="UTF-8"?>\n' + new globalThis.XMLSerializer().serializeToString(s);
  const out = F.printSVGString(fig.svg, { tool: "barplot", data: { f: { x: "1" }, g: [] } });
  assert.ok(/<svg[^>]* width="89mm"/.test(out), out.slice(0, 200));
  assert.ok(/viewBox="0 0 89 66\.75"/.test(out));
  assert.ok(/<text /.test(out) && !/<path[^>]*d="[^"]*"[^>]*font/.test(out), "text stays text");
  assert.ok(!/var\(--/.test(out));
  assert.strictEqual(F.readSvgState(out).tool, "barplot");
});

test("preflight: font floor, stroke floor, colour safety and output pixels", () => {
  const mk = (fontPx, strokePx, fills, textFill) => {
    const svg = new El("svg"); svg.setAttribute("width", "336.38"); svg.setAttribute("height", "252.28"); svg.setAttribute("viewBox", "0 0 336.38 252.28");
    const t = new El("text"); t.setAttribute("font-size", fontPx); t.setAttribute("fill", textFill || "#1a1a1a"); t.textContent = "label"; svg.appendChild(t);
    const l = new El("line"); l.setAttribute("stroke", "#1a1a1a"); l.setAttribute("stroke-width", strokePx); svg.appendChild(l);
    (fills || []).forEach((c) => { const r = new El("rect"); r.setAttribute("fill", c); svg.appendChild(r); });
    return svg;
  };
  const ok = F.preflight(mk(8, 1, ["#0072B2"]), { dpi: 1000, palette: "okabe" });
  assert.ok(ok.font.ok && ok.stroke.ok && ok.colour.ok);
  assert.ok(/Okabe-Ito/.test(ok.colour.text));
  assert.strictEqual(ok.output.text, "89.0 \u00d7 66.8 mm \u00b7 1000 DPI = 3504 \u00d7 2628 px");
  const small = F.preflight(mk(5, 1), {});          // 5 px = 3.75 pt
  assert.ok(!small.font.ok && /under 5 pt/.test(small.font.text));
  const thin = F.preflight(mk(8, 0.2), {});         // 0.2 px = 0.15 pt
  assert.ok(!thin.stroke.ok && /under 0.25 pt/.test(thin.stroke.text));
  const rg = F.preflight(mk(8, 1, ["#d62728", "#2ca02c"]), { palette: "default" });
  assert.ok(!rg.colour.ok && /red and green/i.test(rg.colour.text));
  const pale = F.preflight(mk(8, 1, [], "#bbbbbb"), { palette: "default" });
  assert.ok(!pale.colour.ok && /4\.5:1/.test(pale.colour.text));
  assert.ok(F.contrastRatio([0, 0, 0], [255, 255, 255]) > 20.9);
});
