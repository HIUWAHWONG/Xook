// Static scan: no typed caret exponents or typed arrows on buttons and navigation in the shipped pages and UI code.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html"));
const ARROWS = "\u2190\u2192\u2197\u2198\u2196\u2199";
const ARROW_ENT = "(?:&rarr;|&larr;|&nearr;|&#8594;|&#8592;|&#x2192;|&#x2190;)";

/** Strip script, style, code, pre and tag markup so only reader-visible prose remains. */
function visibleText(html) {
  return html.replace(/<(script|style|code|pre|textarea|svg)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
}

test("no page shows a typed caret exponent such as 10^-5", () => {
  const bad = [];
  for (const f of pages) {
    const m = visibleText(fs.readFileSync(path.join(ROOT, f), "utf8")).match(/\b10\^[-\u2212(]?\w+/);
    if (m) bad.push(f + ": " + m[0]);
  }
  assert.deepStrictEqual(bad, []);
});

test("no page link or button is labelled with a typed arrow character", () => {
  const re = new RegExp("<(a|button)\\b[^>]*>(?:(?!</\\1>)[\\s\\S])*?(?:[" + ARROWS + "]|" + ARROW_ENT + ")(?:(?!</\\1>)[\\s\\S])*?</\\1>", "gi");
  const bad = [];
  for (const f of pages) {
    const html = fs.readFileSync(path.join(ROOT, f), "utf8").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "");
    const m = html.match(re);
    if (m) bad.push(f + ": " + m[0].slice(0, 90));
  }
  assert.deepStrictEqual(bad, []);
});

test("UI code labels buttons and links with the line arrow, not a typed arrow", () => {
  const files = ["js/app.js", "js/lib/bench-mode.js", "js/lib/pipe.js", "js/tools/sequence-converter.js", "js/tools/plasmid-editor.js"];
  const bad = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    // A string literal that starts or ends with an arrow escape, or an arrow-only string, used as a label.
    const re = /"(?:\\u2190|\\u2192|\\u2197)[^"]*"|"[^"]*(?:\\u2190|\\u2192|\\u2197)\s*"(?=\s*[\])},])/g;
    for (const m of src.match(re) || []) bad.push(f + ": " + m.slice(0, 70));
  }
  assert.deepStrictEqual(bad, []);
});

test("the stylesheet draws no arrow glyph through content", () => {
  const css = fs.readFileSync(path.join(ROOT, "css/app.css"), "utf8");
  assert.ok(!/content:\s*"[^"]*(?:\\2190|\\2192|\\2197)/i.test(css));
});

test("the import banner offers a reset and the app exposes it", () => {
  assert.ok(/pipe-reset/.test(fs.readFileSync(path.join(ROOT, "js/lib/pipe.js"), "utf8")));
  assert.ok(/XK\.restoreDefault\s*=/.test(fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8")));
});
