/* The geometry behind the blot panel composer: crops, the linear adjustment, splices and layout. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {};
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/blot-geometry.js"), "utf8"))(root);
const G = root.XK.blotGeo;

test("a crop is kept inside the image, in whole pixels", () => {
  assert.deepStrictEqual(G.clampCrop({ x: -5, y: 10.4, w: 50, h: 20 }, 100, 80), { x: 0, y: 10, w: 50, h: 20 });
  assert.deepStrictEqual(G.clampCrop({ x: 90, y: 70, w: 50, h: 50 }, 100, 80), { x: 50, y: 30, w: 50, h: 50 });
  assert.deepStrictEqual(G.clampCrop({ x: 3, y: 3, w: 0, h: -4 }, 100, 80), { x: 3, y: 3, w: 1, h: 1 });
  assert.deepStrictEqual(G.clampCrop({}, 100, 80), { x: 0, y: 0, w: 100, h: 80 }, "no crop means the whole image");
});

test("the linear adjustment is one map for every pixel and clamps at 8 bits", () => {
  assert.strictEqual(G.applyLinear(100, 0, 1), 100, "identity");
  assert.strictEqual(G.applyLinear(100, 20, 1), 120, "brightness shifts");
  assert.strictEqual(G.applyLinear(128, 0, 2), 128, "mid grey is the pivot of contrast");
  assert.strictEqual(G.applyLinear(138, 0, 2), 148);
  assert.strictEqual(G.applyLinear(250, 50, 1), 255);
  assert.strictEqual(G.applyLinear(5, -50, 1), 0);
  const lut = G.linearLut(10, 1.5);
  for (let v = 1; v < 256; v++) assert.ok(lut[v] >= lut[v - 1], "monotonic, so no band is reordered");
});

test("lane labels split on commas, not on spaces", () => {
  assert.deepStrictEqual(G.parseLabels("Ctrl, KD-1;KD-2\n+Drug ,, "), ["Ctrl", "KD-1", "KD-2", "+Drug"]);
});

test("marker text is read as kDa@y, sorted top to bottom, and filtered by the crop", () => {
  const m = G.parseMarkers("55@100, 250@30; junk, 35 kDa@135");
  assert.deepStrictEqual(m.map((x) => x.kda), [250, 55, 35]);
  const inCrop = G.markersInCrop(m, { x: 0, y: 90, w: 10, h: 40 });
  assert.deepStrictEqual(inCrop, [{ kda: 55, fy: 0.25 }], "only the marker inside the crop, as a fraction of its height");
});

test("a splice position must lie between two lanes", () => {
  assert.deepStrictEqual(G.parseSplices("2, 2, 0, 4, 9, x", 4), [2]);
  assert.deepStrictEqual(G.parseSplices("1 3", 4), [1, 3]);
  assert.deepStrictEqual(G.parseSplices("1", 1), [], "a single lane has nothing to splice");
  assert.strictEqual(G.spliceX(2, 4, 160, 10), 90);
});

test("lanes are centred in equal widths", () => {
  assert.deepStrictEqual(G.laneCentres(4, 160, 10), [30, 70, 110, 150]);
});

test("strips fill the lanes and keep their aspect ratio", () => {
  const lay = G.panelLayout([{ cw: 200, ch: 40 }, { cw: 100, ch: 50 }], { laneCount: 4, laneW: 40, left: 100, top: 30, right: 10, bottom: 8, gap: 12 });
  assert.strictEqual(lay.stripW, 160);
  assert.deepStrictEqual(lay.items[0], { x: 100, y: 30, w: 160, h: 32 });
  assert.deepStrictEqual(lay.items[1], { x: 100, y: 74, w: 160, h: 80 });
  assert.strictEqual(lay.width, 270);
  assert.strictEqual(lay.height, 154 + 8);
});

test("upsampling is flagged when the crop has fewer pixels than the export", () => {
  assert.strictEqual(G.isUpsampled(300, 160, 3), true);
  assert.strictEqual(G.isUpsampled(480, 160, 3), false);
});

test("the source sheet scales wide images down and never up", () => {
  const lay = G.sourceLayout([{ W: 2400, H: 1200 }, { W: 600, H: 300 }], { maxW: 1200, left: 64, right: 16, head: 26, gap: 18 });
  assert.strictEqual(lay.items[0].scale, 0.5);
  assert.strictEqual(lay.items[0].w, 1200);
  assert.strictEqual(lay.items[1].scale, 1);
  assert.ok(lay.items[1].y > lay.items[0].y + lay.items[0].h, "the second image sits below the first");
  assert.strictEqual(lay.width, 64 + 1200 + 16);
});

test("the notebook line carries size, crop and the linear numbers", () => {
  const s = G.describeStrip("GAPDH", 360, 160, { x: 10, y: 20, w: 100, h: 30 }, -5, 1.25);
  assert.match(s, /GAPDH: source 360x160 px; crop x=10, y=20, w=100, h=30;/);
  assert.match(s, /brightness -5, contrast x1.25/);
});

test("the demo blot is repeatable and its bands are darker where the lanes are stronger", () => {
  const opts = { w: 300, h: 120, amps: [0.9, 0.2], bandY: 60, bandH: 6, seed: 3, ladder: [{ kda: 55, y: 60 }] };
  const a = G.demoBlot(opts), b = G.demoBlot(opts);
  assert.deepStrictEqual(a.gray, b.gray, "the same seed gives the same picture");
  const laneW = 100, at = (lane, y) => a.gray[y * 300 + Math.round((lane + 0.5) * laneW)];
  assert.ok(at(1, 60) < at(2, 60) && at(2, 60) < at(1, 10), "strong band < weak band < background");
  assert.ok(at(0, 60) < at(0, 20), "the ladder lane has its marker band");
  assert.ok(a.crop.x >= 0 && a.crop.x + a.crop.w <= 300 && a.crop.y + a.crop.h <= 120, "the suggested crop is inside the image");
});

// ---------- the compliance pair ----------
const strip = (o) => Object.assign({ name: "p-ERK", cw: 240, ch: 40, markers: [{ kda: 50, fy: 0.25 }, { kda: 37, fy: 0.75 }], splices: [], href: "data:image/png;base64,AAAA" }, o);

test("panelSVG is millimetre-scaled, keeps live text and uses the preset's type sizes", () => {
  const preset = { label_pt: 6.5, tick_pt: 5.5, stroke_pt: 0.6, panel_pt: 10, panel_case: "upper", font: "Helvetica, Arial, sans-serif" };
  const r = G.panelSVG({ preset, widthMm: 57, lanes: ["Ctrl", "KD-1", "KD-2", "+Drug"], letter: "b", strips: [strip({ splices: [2] }), strip({ name: "Tubulin" })] });
  assert.ok(/^<svg [^>]*width="57mm"/.test(r.svg));
  assert.ok(new RegExp('viewBox="0 0 57 ' + r.heightMm + '"').test(r.svg));
  assert.ok(/<text [^>]*>B<\/text>/.test(r.svg), "the letter follows the preset's case (upper)");
  const mm = 25.4 / 72;
  assert.ok(r.svg.includes('font-size="' + +(10 * mm).toFixed(3) + '" font-weight="700"'), "badge at 10 pt bold");
  assert.ok(r.svg.includes('font-size="' + +(5.5 * mm).toFixed(3) + '"'), "kDa labels at 5.5 pt");
  assert.ok(/>kDa<\/text>/.test(r.svg) && />50<\/text>/.test(r.svg) && />37<\/text>/.test(r.svg));
  assert.ok(!/<path/.test(r.svg), "no outlined text");
  const px = G.panelSVG({ preset, widthMm: 57, lanes: ["a"], strips: [strip()], px: true });
  assert.ok(Math.abs(parseFloat(/width="([\d.]+)"/.exec(px.svg)[1]) - 57 * 96 / 25.4) < 0.01);
});

test("panelSVG: kDa ticks sit at the same fraction of each strip's height", () => {
  const r = G.panelSVG({ widthMm: 89, lanes: ["a", "b"], letter: "", strips: [strip({ cw: 100, ch: 50, markers: [{ kda: 50, fy: 0.5 }] })] });
  const rect = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="none"/.exec(r.svg);
  const tickY = parseFloat(/<line x1="[\d.]+" x2="[\d.]+" y1="([\d.]+)"/.exec(r.svg)[1]);
  assert.ok(Math.abs(tickY - (parseFloat(rect[2]) + 0.5 * parseFloat(rect[4]))) < 0.002);
});

test("complianceSheetSVG marks the crop with a #D93025, 1.5 pt, 4,3 dashed rectangle", () => {
  const s = { name: "p-ERK", file: "gel1.tif", W: 2000, H: 1200, crop: { x: 400, y: 500, w: 1200, h: 200 }, markers: [{ kda: 50, y: 520 }, { kda: 37, y: 640 }, { kda: 15, y: 5000 }], splices: [], href: "data:image/png;base64,AAAA" };
  const r = G.complianceSheetSVG({ sheetWidthMm: 120, lanes: ["Ctrl", "KD", "Drug"], strips: [s] });
  assert.ok(/<rect [^>]*fill="none" stroke="#D93025" stroke-width="1\.5" stroke-dasharray="4,3"\/>/.test(r.svg));
  // the box sits exactly on the crop: its x/width are the crop's fractions of the image width
  const box = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="none" stroke="#D93025"/.exec(r.svg).slice(1).map(Number);
  const img = /<image x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(r.svg).slice(1).map(Number);
  assert.ok(Math.abs((box[0] - img[0]) / img[2] - 400 / 2000) < 1e-3);
  assert.ok(Math.abs(box[2] / img[2] - 1200 / 2000) < 1e-3);
  assert.ok(Math.abs((box[1] - img[1]) / img[3] - 500 / 1200) < 1e-3);
  assert.ok(Math.abs(box[3] / img[3] - 200 / 1200) < 1e-3);
  // lane numbers 1..3 and the ladder inside the image only (15 kDa at y = 5000 is off the image)
  for (const t of ["1", "2", "3"]) assert.ok(new RegExp('fill="#D93025"[^>]*>' + t + "</text>").test(r.svg) || new RegExp('text-anchor="middle" fill="#D93025"[^>]*>' + t + "</text>").test(r.svg));
  assert.ok(/>50<\/text>/.test(r.svg) && />37<\/text>/.test(r.svg) && !/>15<\/text>/.test(r.svg));
  assert.ok(/>2000 \u00d7 1200 px; red dashed box/.test(r.svg));
});

test("pngWithDpi inserts a pHYs chunk after IHDR and keeps the file valid", () => {
  // The smallest PNG: 1x1 grey pixel.
  const b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==";
  const png = new Uint8Array(Buffer.from(b64, "base64"));
  const out = G.pngWithDpi(png, 600);
  assert.strictEqual(out.length, png.length + 21);
  const dv = new DataView(out.buffer);
  assert.strictEqual(String.fromCharCode(...out.subarray(37, 41)), "pHYs");
  assert.strictEqual(dv.getUint32(41), 23622);              // 600 dpi in pixels per metre
  assert.strictEqual(dv.getUint32(45), 23622);
  assert.strictEqual(out[49], 1);
  assert.strictEqual(dv.getUint32(50), G.crc32(out.subarray(37, 50)));
  assert.deepStrictEqual(Array.from(out.subarray(out.length - 12)), Array.from(png.subarray(png.length - 12)), "IEND is untouched");
});
