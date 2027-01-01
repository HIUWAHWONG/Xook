/* Methodology & Reference Formula and Bench FAQ cards: data integrity, JSON-LD in the generated pages, honesty of the
 * verification line. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const ctx = {};
for (const f of ["methods-cite", "bench-cards"]) new Function("globalThis", read("js/lib/" + f + ".js"))(ctx);
const C = ctx.XK.benchCards, REFS = ctx.XK.methodsCite.REFS;
const CORE = ["solution-dilution", "pcr-mix", "ligation", "cells", "centrifuge", "buffer-ph", "protein-wb", "qpcr", "sequence-converter", "oligo", "fcs-viewer", "doseresponse"];

test("every core tool has a card with formula, assumptions, a citation or an honest note, and three questions", () => {
  for (const id of CORE) {
    assert.ok(C.has(id), id);
    const d = C.DATA[id];
    assert.ok(d.formula.length >= 2, id + " formulas");
    assert.ok(d.assume.length >= 2, id + " assumptions");
    assert.ok(d.refs.length > 0 || d.refNote, id + " cites something or says why it does not");
    assert.equal(d.faq.length, 3, id + " has three questions");
    for (const r of d.refs) if (typeof r === "string") assert.ok(REFS[r], id + " cites unknown reference " + r);
  }
});

test("the bench flag matches the tools pinned by the golden benchmarks", () => {
  const bench = read("tests/scientific-benchmarks.test.mjs");
  const pinned = { "solution-dilution": /C1V1/, "oligo": /SantaLucia/, "qpcr": /Pfaffl/, "fcs-viewer": /Stain Index/, "doseresponse": /4PL/, "protein-wb": /linear standard curve/,
    "centrifuge": /RCF/, "cells": /hemocytometer/i, "pcr-mix": /master mix/i, "buffer-ph": /Henderson/ };
  for (const id of CORE) {
    const d = C.DATA[id];
    if (d.bench) assert.match(bench, pinned[id] || /$^/, id + " claims cross-validation but no benchmark pins it");
    assert.match(C.staticHtml(id), new RegExp(d.bench ? "Cross-validated against reference benchmarks" : "Covered by the repository unit tests"));
  }
});

test("FAQ text is plain, unique per page and free of markup in the JSON-LD source", () => {
  for (const id of CORE) {
    const qs = C.faqFor(id);
    assert.equal(qs.length, 3);
    assert.equal(new Set(qs.map(([q]) => q)).size, 3);
    for (const [q] of C.DATA[id].faq) assert.doesNotMatch(q, /[<&]/, id + ": a question stays plain so the heading and the JSON-LD name match exactly");
    for (const [q, a] of qs) { assert.ok(q.length > 8 && a.length > 40, id + " " + q); assert.doesNotMatch(q + a, /<|&[a-z]+;/, id + " leaves markup or an entity in plain text"); }
  }
});

test("generated pages carry one valid FAQPage that includes the bench questions, and the crawlable copy", () => {
  for (const id of CORE.filter((x) => x !== "protein-wb")) {   // protein-wb is a suite step with no page of its own
    const html = read(id + "-calculator.html");
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).flat();
    const faq = blocks.filter((b) => b["@type"] === "FAQPage");
    assert.equal(faq.length, 1, id + " has exactly one FAQPage");
    const names = faq[0].mainEntity.map((q) => q.name);
    assert.equal(new Set(names).size, names.length, id + " repeats a question");
    for (const [q] of C.faqFor(id)) assert.ok(names.includes(q), id + " is missing " + q);
    for (const q of faq[0].mainEntity) assert.ok(q["@type"] === "Question" && q.acceptedAnswer && q.acceptedAnswer.text, id);
    assert.match(html, /data-bench-static/, id + " static copy");
    assert.match(html, /Methodology &amp; Reference Formula/);
  }
});

test("cards carry no emoji (the repository-wide scan covers product names)", () => {
  const text = read("js/lib/bench-cards.js") + read("js/lib/bench-bom.js");
  assert.doesNotMatch(text, /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u);
});

test("the app draws the accordions under the tool and drops the crawlable copy", () => {
  const app = read("js/app.js");
  assert.match(app, /benchCards\.render\(t\.id\)/);
  assert.match(app, /\[data-bench-static\]/);
  assert.match(read("css/app.css"), /\.bcard-q > summary/);
});
