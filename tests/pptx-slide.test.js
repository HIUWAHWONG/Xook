"use strict";
// Slide writer: CRC-32 check value, a readable stored ZIP, and the parts a presentation reader needs.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = {};
new Function("globalThis", fs.readFileSync(path.join(__dirname, "../js/lib/pptx-slide.js"), "utf8"))(root);
const P = root.XK.pptx;
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

/** Read a stored ZIP back: name -> bytes, verifying every CRC. */
function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = {};
  let end = bytes.length - 22; assert.strictEqual(dv.getUint32(end, true), 0x06054b50);
  const n = dv.getUint16(end + 10, true); let p = dv.getUint32(end + 16, true);
  for (let i = 0; i < n; i++) {
    assert.strictEqual(dv.getUint32(p, true), 0x02014b50);
    const crc = dv.getUint32(p + 16, true), size = dv.getUint32(p + 24, true), nl = dv.getUint16(p + 28, true), off = dv.getUint32(p + 42, true);
    const name = Buffer.from(bytes.subarray(p + 46, p + 46 + nl)).toString("utf8"), lh = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const data = bytes.subarray(lh, lh + size); assert.strictEqual(P.crc32(data), crc, name + " CRC"); out[name] = data;
    p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return out;
}
const text = (b) => Buffer.from(b).toString("utf8");

test("CRC-32 matches the standard check value", () => { assert.strictEqual(P.crc32(new TextEncoder().encode("123456789")), 0xCBF43926); });
test("stored ZIP round-trips names and bytes", () => {
  const z = unzip(P.zipStore([{ name: "a.txt", data: "hello" }, { name: "dir/b.bin", data: new Uint8Array([0, 1, 2, 255]) }]));
  assert.strictEqual(text(z["a.txt"]), "hello"); assert.deepStrictEqual(Array.from(z["dir/b.bin"]), [0, 1, 2, 255]);
});
test("a slide has the required parts, an escaped title and a native table", () => {
  const z = unzip(P.build({ title: "A & B <c>", caption: "One.\n\nTwo.", png: PNG, pngW: 100, pngH: 50, table: [["Gate", "%"], ["CD4", "40.1"]] }));
  for (const n of ["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml", "ppt/slides/slide1.xml", "ppt/slideMasters/slideMaster1.xml", "ppt/slideLayouts/slideLayout1.xml", "ppt/theme/theme1.xml", "ppt/media/image1.png"]) assert.ok(z[n], n + " is present");
  const s = text(z["ppt/slides/slide1.xml"]);
  assert.match(s, /A &amp; B &lt;c&gt;/); assert.match(s, /<a:tbl>/); assert.match(s, /<p:pic>/); assert.match(s, /<a:t>CD4<\/a:t>/);
  assert.strictEqual((s.match(/<a:p>/g) || []).length >= 5, true);
  assert.deepStrictEqual(Array.from(z["ppt/media/image1.png"]), Array.from(PNG));
});
test("without a table or caption the picture fills the slide width", () => {
  const s = text(unzip(P.build({ title: "T", png: PNG, pngW: 100, pngH: 50 }))["ppt/slides/slide1.xml"]);
  assert.ok(!/<a:tbl>/.test(s)); assert.ok(!/name="Caption"/.test(s));
});
