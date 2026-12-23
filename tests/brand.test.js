const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const ROOT = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
function pngInfo(f) {
  const b = fs.readFileSync(path.join(ROOT, f));
  assert.strictEqual(b.slice(1, 4).toString(), "PNG", `${f} is not a PNG`);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colorType: b[25] };
}

test("favicon.svg carries the monoline mark with a dark-mode override", () => {
  const svg = read("favicon.svg");
  assert.match(svg, /^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /prefers-color-scheme:dark/);
  for (const c of ["#0B4F8A", "#0284C7", "#0B0F19", "#1E293B", "#38BDF8", "#3B82F6", "#E2E8F0"]) assert.ok(svg.includes(c), `favicon.svg is missing ${c}`);
  assert.strictEqual((svg.match(/<circle /g) || []).length, 3, "three rings");
  assert.ok(svg.endsWith("</svg>\n"), "the SVG is closed");
});

test("brand PNGs have the asked sizes and are opaque", () => {
  const want = { "icons/apple-touch-icon.png": [180, 180], "icons/icon-192.png": [192, 192], "icons/icon-512.png": [512, 512],
    "icons/icon-maskable-512.png": [512, 512], "icons/og-image.png": [1200, 630] };
  for (const [f, [w, h]] of Object.entries(want)) {
    const i = pngInfo(f);
    assert.deepStrictEqual([i.width, i.height], [w, h], f);
    assert.ok(i.colorType !== 6 && i.colorType !== 4, `${f} has an alpha channel`);
  }
});

test("the social banner is plain shapes and text, with no emoji (the repository-wide legal scan covers brand names)", () => {
  const svg = read("icons/og-image.svg");
  assert.match(svg, /viewBox="0 0 1200 630"/);
  assert.ok(!/\p{Extended_Pictographic}/u.test(svg + read("favicon.svg")), "emoji found");
  assert.ok(!/<image|href=/i.test(svg), "no external or embedded images");
});

test("the header mark is the compact tight-crop numeral and the manifest points at real icons", () => {
  const app = read("js/app.js");
  assert.match(app, /mark: '<svg viewBox="0 0 32 32"[^']*var\(--xm-a\)/);
  assert.match(read("css/app.css"), /--xm-bg: #0b1730/);
  const m = JSON.parse(read("manifest.webmanifest"));
  for (const i of m.icons) assert.ok(fs.existsSync(path.join(ROOT, i.src)), i.src);
});
