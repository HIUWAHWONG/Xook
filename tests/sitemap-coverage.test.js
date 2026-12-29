/* Every indexable generated page must be listed in sitemap.xml under its clean URL (no .html), and
 * redirect stubs and noindex pages must not be. Guards against a tool page silently dropping out. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const sitemap = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

test("sitemap URLs are clean and unique", () => {
  assert.ok(locs.length > 160);
  assert.strictEqual(new Set(locs).size, locs.length);
  for (const u of locs) assert.ok(!/\.html$/.test(u), u);
});

test("every indexable page is in the sitemap, no stub or noindex page is", () => {
  const files = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html") && !/^google[0-9a-f]+\.html$/.test(f) && f !== "index.html");
  for (const f of files) {
    const html = fs.readFileSync(path.join(ROOT, f), "utf8");
    const url = "https://xook.uk/" + f.replace(/\.html$/, "");
    const hidden = /name="robots"[^>]*noindex/i.test(html) || html.includes('http-equiv="refresh"');
    assert.strictEqual(locs.includes(url), !hidden, `${f}: ${hidden ? "should not be" : "missing"} in sitemap`);
  }
});

test("named tool and recipe pages are listed", () => {
  for (const s of ["acid-base-molarity-calculator", "cfu-calculator", "cloning-sim-calculator", "fcs-viewer-calculator", "1m-iptg-stock-recipe"])
    assert.ok(locs.includes("https://xook.uk/" + s), s);
  assert.ok(!locs.includes("https://xook.uk/iptg-1m-stock-recipe"));
});
