/* The installable app: the icons Windows and iOS actually use, and the tags that offer them.
 *
 * A PWA that installs with a blank or letterboxed icon looks broken on the desktop and on the home
 * screen, and nothing in the build would otherwise notice: the pages render, the manifest parses,
 * and the icon is simply missing or transparent. These are file-level facts, so they are checked as
 * files - the bytes of the PNGs included.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");

/** Width, height and colour type straight out of the PNG header. */
function png(file) {
  const buf = fs.readFileSync(path.join(ROOT, file));
  assert.strictEqual(buf.slice(1, 4).toString("ascii"), "PNG", `${file} is not a PNG`);
  assert.strictEqual(buf.slice(12, 16).toString("ascii"), "IHDR", `${file} has no header`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25], bytes: buf.length };
}

test("the manifest offers the two sizes an install needs, plus a maskable one", () => {
  const m = JSON.parse(read("manifest.webmanifest"));
  const by = {};
  for (const icon of m.icons) by[icon.sizes + (icon.purpose === "maskable" ? " maskable" : "")] = icon;
  assert.ok(by["192x192"], "Windows and Android install from the 192");
  assert.ok(by["512x512"], "the 512 is what a desktop shortcut is drawn from");
  assert.ok(by["512x512 maskable"], "Android crops to its own shape without one");
  for (const icon of m.icons) {
    assert.strictEqual(icon.type, "image/png", `${icon.src} must be a PNG: an SVG alone leaves Windows with no icon`);
    const info = png(icon.src);
    const want = parseInt(icon.sizes, 10);
    assert.strictEqual(info.width, want, `${icon.src} is ${info.width} wide, not ${want}`);
    assert.strictEqual(info.height, want, `${icon.src} is ${info.height} tall, not ${want}`);
    // Colour type 6 is RGBA: a transparent install icon shows as a dark smudge on a Windows
    // taskbar and as a black tile on iOS, so the PNGs are written without an alpha channel.
    assert.notStrictEqual(info.colorType, 6, `${icon.src} carries an alpha channel`);
    assert.notStrictEqual(info.colorType, 4, `${icon.src} carries an alpha channel`);
    assert.ok(info.bytes > 500, `${icon.src} is too small to be a real icon`);
  }
  assert.ok(m.start_url !== undefined && m.display, "an install needs a start_url and a display mode");
});

test("the Apple touch icon exists at the size iOS asks for, and is opaque", () => {
  const info = png("icons/apple-touch-icon.png");
  assert.strictEqual(info.width, 180);
  assert.strictEqual(info.height, 180);
  assert.notStrictEqual(info.colorType, 6, "iOS ignores transparency and fills it with black");
  assert.notStrictEqual(info.colorType, 4, "iOS ignores transparency and fills it with black");
});

test("every generated page offers that icon and asks to be added to the home screen", () => {
  // Search Console's verification file is a bare token page, not one of ours.
  const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html") && !/^google[0-9a-f]+\.html$/.test(f) && !fs.readFileSync(path.join(ROOT, f), "utf8").includes('http-equiv="refresh"'));
  assert.ok(pages.length > 50, "the build should have produced the pages first");
  for (const file of pages) {
    const html = read(file);
    assert.match(html, /<link rel="apple-touch-icon" sizes="180x180" href="[^"]*icons\/apple-touch-icon\.png">/,
      `${file} has no 180x180 apple-touch-icon`);
    assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/, `${file} is not standalone on iOS`);
    assert.match(html, /<meta name="mobile-web-app-capable" content="yes">/, `${file} is missing the modern spelling`);
    assert.match(html, /<link rel="manifest" href="[^"]*manifest\.webmanifest">/, `${file} does not point at the manifest`);
  }
});

test("the icons are in the offline cache, so an installed copy still has them", () => {
  const sw = read("sw.js");
  for (const f of ["icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "manifest.webmanifest"]) {
    assert.ok(sw.includes(f), `${f} is not precached`);
  }
});
