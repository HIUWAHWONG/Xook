const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
globalThis.XK = globalThis.XK || {};
require("../js/lib/pdf-svg.js");
const L = require("../js/lib/label-pdf.js");

const tubes = (n) => Array.from({ length: n }, (_, i) => ({ id: "t" + i, name: "Lysate #" + (i + 1), value: "12.5", unit: "\u03bcg/\u03bcL", toolId: "molarity", updatedAt: Date.UTC(2026, 11, 24, 12) }));

test("layout fits whole labels on Letter and A4", () => {
  for (const pg of ["letter", "a4"]) for (const sz of ["micro", "cryo"]) {
    const g = L.layout(pg, sz);
    assert.ok(g.cols >= 3 && g.rows >= 10, pg + sz);
    assert.ok(g.x0 >= 35 && g.y0 >= 35, "grid stays inside the margins");
  }
  assert.strictEqual(L.layout("letter", "micro").perPage, 3 * 12);
  assert.ok(L.layout("letter", "cryo").perPage > L.layout("letter", "micro").perPage);
});

test("one PDF page per full sheet, with the page size in the MediaBox", () => {
  const per = L.layout("letter", "micro").perPage;
  let s = Buffer.from(L.build(tubes(per + 1), { page: "letter", size: "micro" })).toString("latin1");
  assert.match(s, /^%PDF-1\.4/);
  assert.match(s, /\/Count 2/);
  assert.match(s, /\/MediaBox \[0 0 612 792\]/);
  s = Buffer.from(L.build(tubes(2), { page: "a4", size: "cryo" })).toString("latin1");
  assert.match(s, /\/Count 1/);
  assert.match(s, /\/MediaBox \[0 0 595\.28 841\.89\]/);
});

test("label text is vector text with a normalised micro sign and a date", () => {
  const s = Buffer.from(L.build(tubes(1), { toolTitle: () => "Molarity" })).toString("latin1");
  assert.match(s, /\(Lysate #1\) Tj/);
  assert.match(s, /\(12\.5 \\265g\/\\265L\) Tj/);
  assert.match(s, /\(2026-12-24 \\267 Molarity\) Tj/);
  assert.ok(!/\/Subtype \/Image/.test(s), "no raster images");
});

test("xref offsets point at their objects", () => {
  const s = Buffer.from(L.build(tubes(40), {})).toString("latin1");
  const start = +/startxref\n(\d+)/.exec(s)[1];
  assert.strictEqual(s.slice(start, start + 4), "xref");
  const offs = [...s.slice(start).matchAll(/(\d{10}) 00000 n/g)].map((m) => +m[1]);
  offs.forEach((o, i) => assert.strictEqual(s.slice(o, o + (i + 1 + " 0 obj").length), (i + 1) + " 0 obj"));
});

test("long names are cut with an ellipsis to fit the label", () => {
  const t = tubes(1); t[0].name = "A very long sample name that cannot fit on a cryovial label";
  const cut = L.fit(t[0].name, 8, true, 84);
  assert.ok(cut.endsWith("\u2026") && cut.length < t[0].name.length);
});

test("drawer wiring", () => {
  const app = fs.readFileSync(__dirname + "/../js/app.js", "utf8");
  assert.ok(app.includes("Print Labels (PDF)") && app.includes("labelpdf"));
  assert.ok(!/innerHTML\s*\+=/.test(fs.readFileSync(__dirname + "/../js/lib/label-pdf.js", "utf8")));
});
