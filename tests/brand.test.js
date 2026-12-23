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

test("favicon.svg carries the split X mark with a dark-mode override", () => {
  const svg = read("favicon.svg");
  assert.match(svg, /^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /prefers-color-scheme:dark/);
  for (const c of ["#0044AA", "#0080E6", "#0B0F19", "#1E293B", "#38BDF8", "#3B82F6", "#E2E8F0"]) assert.ok(svg.includes(c), `favicon.svg is missing ${c}`);
  assert.strictEqual((svg.match(/<path /g) || []).length, 3, "one chevron and two bars");
  assert.ok(!/<circle /.test(svg), "no ring nodes");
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

test("the social cover is the supplied PNG, referenced by every social meta tag, and the generator never writes it", () => {
  assert.ok(!fs.existsSync(path.join(ROOT, "icons/og-image.svg")), "the old generated banner SVG is gone");
  assert.ok(!/og-image/.test(read("scripts/render-brand.mjs").replace(/^\/\/.*$/gm, "")), "render-brand must not touch og-image");
  for (const f of ["index.html", "scripts/page-template.html", "scripts/static-template.html"]) {
    const h = read(f);
    assert.match(h, /property="og:image" content="(https:\/\/xook\.uk|\{\{SITE\}\})\/icons\/og-image\.png"/, f);
    assert.match(h, /name="twitter:image" content="(https:\/\/xook\.uk|\{\{SITE\}\})\/icons\/og-image\.png"/, f);
  }
  assert.ok(!/\p{Extended_Pictographic}/u.test(read("favicon.svg")), "emoji found");
});

test("the header mark is the split X on a white tile and the manifest points at real icons", () => {
  const app = read("js/app.js");
  assert.match(app, /mark: '<svg viewBox="0 0 32 32"[^']*#0044AA[^']*#0080E6[^']*class="bm-bg"/);
  assert.ok(!/#0066FF/.test(app.match(/mark: '[^']*'/)[0]), "the solid blue square is gone");
  assert.match(read("css/app.css"), /\.brand-mark \.bm-bg \{ fill: #0B0F19/);
  const m = JSON.parse(read("manifest.webmanifest"));
  for (const i of m.icons) assert.ok(fs.existsSync(path.join(ROOT, i.src)), i.src);
});
