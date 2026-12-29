"use strict";
// Every generated page keeps a <title> of 45-65 characters (search engines flag shorter and truncate longer).
// These pages keep the longer titles chosen in the earlier SEO change (kept as written there).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const SKIP = new Set(["codon-opt-calculator.html",
  "oligo-calculator.html", "primer-designer-calculator.html", "ripa-lysis-buffer-recipe.html",
  "guide-pcr-cloning-genotyping-workflow.html"]);
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"')
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&[a-z]+;/g, "x");

test("page titles are 45-65 characters", () => {
  const files = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html") && !SKIP.has(f) && !fs.readFileSync(path.join(ROOT, f), "utf8").includes('http-equiv="refresh"'));
  assert.ok(files.length > 100);
  const bad = [];
  for (const f of files) {
    const m = fs.readFileSync(path.join(ROOT, f), "utf8").match(/<title>([^<]*)<\/title>/);
    if (!m) continue;
    const n = decode(m[1]).length;
    if (n < 45 || n > 65) bad.push(`${f}: ${n}`);
  }
  assert.deepStrictEqual(bad, []);
});
