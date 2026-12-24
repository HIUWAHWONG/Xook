/* XK.share (serverless share links) and XK.methodsCite (Copy Methods text). */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

function load(file, XK) {
  const root = { XK: XK || {} };
  root.globalThis = root;
  new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", file), "utf8"))(root);
  return root.XK;
}
const S = () => load("js/lib/share.js").share;
const M = () => load("js/lib/methods-cite.js", { version: "9.9.9" }).methodsCite;

test("a state encodes to URL-safe text and decodes back", () => {
  const share = S();
  const state = { v: 1, f: { conc: "10", unit: "mM" }, g: ["Dose,A\n1,2"] };
  const s = share.encode(state);
  assert.match(s, /^[A-Za-z0-9_-]+$/, "no +, / or = in the payload");
  assert.deepStrictEqual(share.decode(s), state);
});

test("micro signs, Greek letters, accents, emoji and newlines survive", () => {
  const share = S();
  const f = { unit: "µM", note: "α-tubulin ΔΔCt\nline two\r\n\tcol", name: "café 🧪" };
  const out = share.decode(share.encode({ v: 1, f }));
  assert.deepStrictEqual(out.f, f);
});

test("pack keeps ordinary fields and grids and reports nothing skipped", () => {
  const share = S();
  const r = share.pack({ a: "1", b: "x\ny" }, ["g1\n1,2"]);
  assert.deepStrictEqual(r.skipped, []);
  const st = share.decode(r.s);
  assert.deepStrictEqual(st.f, { a: "1", b: "x\ny" });
  assert.deepStrictEqual(st.g, ["g1\n1,2"]);
});

test("a value over MAX_VALUE is left out and named", () => {
  const share = S();
  const big = "x".repeat(share.MAX_VALUE + 1);
  const r = share.pack({ small: "ok", big }, [big, "keep"]);
  assert.deepStrictEqual(r.skipped.sort(), ["big", "grid 1"]);
  const st = share.decode(r.s);
  assert.deepStrictEqual(st.f, { small: "ok" });
  assert.strictEqual(st.g[1], "keep");
});

test("the whole link stays under MAX_ENCODED: the largest values go first", () => {
  const share = S();
  const each = share.MAX_VALUE - 10;
  const fields = {};
  for (let i = 0; i < 12; i++) fields["f" + i] = String.fromCharCode(97 + i).repeat(each - i * 50);
  const r = share.pack(fields, []);
  assert.ok(r.s.length <= share.MAX_ENCODED, "payload " + r.s.length);
  assert.ok(r.skipped.length > 0 && r.skipped.length < 12);
  assert.ok(r.skipped.includes("f0"), "the largest field is dropped first");
  const kept = Object.keys(share.decode(r.s).f);
  assert.strictEqual(kept.length + r.skipped.length, 12);
});

test("garbage and non-object payloads decode to null instead of throwing", () => {
  const share = S();
  for (const bad of ["", "!!!", "e30=x", share.encode("just a string").slice(0, 3), "AAAA"]) assert.strictEqual(share.decode(bad), null, bad);
  assert.strictEqual(share.decode(share.encode([1, 2])), null, "an array is not a state");
  assert.strictEqual(share.decode(share.encode(5)), null);
});

test("an older positional payload ({s, v: []}) still decodes, for app.js to apply by position", () => {
  const share = S();
  const old = { s: "ii", v: ["10", "mM"] };
  assert.deepStrictEqual(share.decode(share.encode(old)), old);
});

test("app.js keeps file inputs and grid headers out of a link, and never presses a saving button", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "js/app.js"), "utf8");
  assert.match(app, /FIELD_SEL = "input:not\(\[type=file\]\)/);
  assert.match(app, /sheet-h/);
  const calc = app.match(/const CALC_BTN = (\/.*\/i);/);
  assert.ok(calc, "CALC_BTN is defined");
  const re = eval(calc[1]);
  for (const ok of ["Calculate Fold Change", "Plot Heatmap", "Run PCA", "Analyze Sequence"]) assert.ok(re.test(ok), ok);
  for (const no of ["Save vial", "+ Add equipment", "Apply", "Exclude flagged wells", "Load demo blots"]) assert.ok(!re.test(no), no);
});

// ---------- Copy Result & Link ----------
test("summarize takes the headline value, then the first rows, and adds the formula", () => {
  const share = S();
  assert.strictEqual(share.summarize({ primary: { label: "Fold change", value: "2.4" }, formula: "2^-ddCt" }), "Fold change: 2.4 (2^-ddCt)");
  assert.strictEqual(share.summarize({ rows: [["A", "1"], ["B", "2"]] }), "A: 1; B: 2");
  assert.strictEqual(share.summarize({ primary: { label: "Tm", value: "62\n\u00b0C" } }), "Tm: 62 \u00b0C", "line breaks collapse");
  for (const none of [null, {}, { error: "bad" }, { empty: "Fill in" }]) assert.strictEqual(share.summarize(none), "");
});

test("formatCopy gives two plain lines with the canonical hash route, or the link alone", () => {
  const share = S();
  const two = share.formatCopy("Tm: 62 \u00b0C", "oligo", "abc_-9");
  assert.strictEqual(two.text, "Result: Tm: 62 \u00b0C\nReproduce: https://xook.uk/#/oligo?s=abc_-9");
  assert.strictEqual(two.linkOnly, false);
  const only = share.formatCopy("", "oligo", "abc");
  assert.strictEqual(only.text, "https://xook.uk/#/oligo?s=abc");
  assert.strictEqual(only.linkOnly, true);
  assert.strictEqual(share.formatCopy("  ", "dilution", "").text, "https://xook.uk/#/dilution", "no inputs, no ?s=");
  assert.ok(share.ORIGIN.startsWith(JSON.parse(fs.readFileSync(path.join(__dirname, "..", "site.json"), "utf8")).url));
});

// ---------- Copy Methods ----------
test("methodsCite numbers references in order of first citation and ends with Xook", () => {
  const m = M();
  const text = m.build((cite) => ["A " + cite("welch", "holm") + ".", "B " + cite("welch") + " " + cite("bh") + "."]);
  assert.match(text, /\(Welch, 1947; Holm, 1979\)/);
  const refs = text.split("References\n")[1].split("\n");
  assert.match(refs[0], /^1\. Welch, B\. L\./);
  assert.match(refs[1], /^2\. Holm, S\./);
  assert.match(refs[2], /^3\. Benjamini/);
  assert.match(refs[3], /^4\. Huang, X\. Xook.*version 9\.9\.9.*https:\/\/xook\.uk/);
  assert.match(text, /Xook \(xook\.uk\)/);
});

test("methodsCite refuses a reference that is not in the checked list", () => {
  assert.throws(() => M().build((cite) => [cite("made-up-2024")]), /unknown reference/);
});

test("every listed reference has a short form and a full form with a year", () => {
  const { REFS } = M();
  for (const [k, r] of Object.entries(REFS)) {
    assert.ok(/\d{4}$/.test(r.short), k + " short ends in a year");
    assert.ok(r.full.includes(r.short.match(/\d{4}$/)[0]), k + " full carries the same year");
  }
});

test("the site address Copy Methods cites is the one in site.json and CITATION.cff", () => {
  const site = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "site.json"), "utf8"));
  const cff = fs.readFileSync(path.join(__dirname, "..", "CITATION.cff"), "utf8");
  const m = M();
  assert.strictEqual(m.URL, site.url);
  assert.strictEqual(m.SITE, site.url.replace(/^https?:\/\//, ""));
  assert.ok(cff.includes(m.URL + "/"));
  assert.strictEqual(m.DOI, site.doi);
});

test("each of the ten tools builds its methods from methodsCite and cites only what its code applies", () => {
  const dir = path.join(__dirname, "..", "js", "tools");
  const read = (f) => fs.readFileSync(path.join(dir, f + ".js"), "utf8");
  for (const f of ["barplot", "doseresponse", "qpcr-plate", "qpcr", "de-analysis", "heatmap", "enrichment-plot", "blot-composer", "crispr-edit", "oligo"]) {
    assert.match(read(f), /XK\.methodsCite\.(build|row|button)/, f + " uses methodsCite");
  }
  // The qPCR tool cites Pfaffl and Vandesompele only inside the branches that apply them.
  assert.match(read("qpcr"), /eff \? .*cite\("pfaffl"\)/, "qpcr cites Pfaffl only with efficiency correction on");
  assert.match(read("qpcr"), /nRefs > 1 \? " " \+ cite\("vandesompele"\)/, "qpcr cites Vandesompele only with several references");
  // The heatmap and enrichment plotter apply no test.
  for (const f of ["heatmap", "enrichment-plot"]) assert.ok(!/cite\("(welch|holm|bh|mannwhitney)"\)/.test(read(f)), f + " cites no test");
  assert.match(read("qpcr-plate"), /cite\("vandesompele"\)/);
  assert.match(read("de-analysis"), /cite\("bh"\)/);
  assert.match(read("oligo"), /cite\("santalucia"\)/);
});
