"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("the retired DNA reverse complement tool redirects to the DNA / RNA Converter", () => {
  const aliases = JSON.parse(read("seo/aliases.json"));
  assert.strictEqual(aliases["seq-tools"], "sequence-converter");
  const stub = read("seq-tools-calculator.html");
  assert.match(stub, /<link rel="canonical" href="https:\/\/xook\.uk\/sequence-converter-calculator">/);
  assert.match(stub, /http-equiv="refresh"/);
  assert.ok(!read("sitemap.xml").includes("seq-tools-calculator"), "a redirect stub is not in the sitemap");
  assert.ok(!fs.existsSync(path.join(root, "js/tools/seq-tools.js")));
  assert.match(read("js/tools-manifest.js"), /"toolAliases"|toolAliases = \{"seq-tools":"sequence-converter"\}/);
});

test("the converter carries one short title and the reverse complement search terms", () => {
  const manifest = read("js/tools-manifest.js");
  assert.ok(manifest.includes('"title": "DNA / RNA Converter"'));
  assert.ok(!manifest.includes("DNA reverse complement &"));
  const page = read("sequence-converter-calculator.html");
  assert.match(page, /<title>DNA \/ RNA Converter &amp; Reverse Complement \| Xook<\/title>/);
  const lib = require("../js/lib/seq-convert.js");
  const r = lib.convert("ATGGCCTAA", { strand: "coding" });
  assert.strictEqual(r.reverseComplement, "TTAGGCCAT");
  assert.strictEqual(r.proteinReverse.length, 3);
});
