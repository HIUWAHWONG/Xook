/* 6.10.0: reproducible share links (size cap, sanitising, back-compat) and the figure credit toggle. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { install } = require("./helpers/fake-dom.js");
install();
const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
require("../js/lib/share.js");
require("../js/lib/plot.js");
require("../js/ui.js");
require("../js/lib/figui.js");
const XK = globalThis.XK, S = XK.share, C = XK.credit;

test("state round-trips through pack, parse and formatCopy", () => {
  const fields = { "Stock concentration": "10", "Unit": "mM", "Note": "\u00b5M \u0394\u0394Ct\nline" };
  const r = S.pack(fields, ["a\tb\n1\t2"]);
  assert.ok(r.s.length <= S.MAX_ENCODED && r.skipped.length === 0);
  const st = S.parse(r.s);
  assert.deepStrictEqual(st.f, fields);
  assert.deepStrictEqual(st.g, ["a\tb\n1\t2"]);
  const out = S.formatCopy("Molarity: 1 M", "molarity", r.s);
  assert.match(out.text, /^Result: Molarity: 1 M\nReproduce: https:\/\/xook\.uk\/#\/molarity\?s=[A-Za-z0-9_-]+$/);
});

test("oversized input falls back to the plain tool URL", () => {
  const r = S.pack({ seq: "ACGT".repeat(2000) }, []);
  assert.strictEqual(r.s, "");
  assert.deepStrictEqual(r.skipped, ["seq"]);
  assert.strictEqual(S.formatCopy("x", "seq-tools", r.s).url, "https://xook.uk/#/seq-tools");
  const many = {};
  for (let i = 0; i < 40; i++) many["f" + i] = "x".repeat(1000);
  assert.ok(S.pack(many, []).s.length <= S.MAX_ENCODED);
});

test("invalid, oversized and hostile hashes are refused or cleaned", () => {
  assert.strictEqual(S.parse("%%%not-base64"), null);
  assert.strictEqual(S.parse(""), null);
  assert.strictEqual(S.parse("A".repeat(S.MAX_DECODE + 1)), null);
  assert.strictEqual(S.parse(S.encode([1, 2])), null);
  assert.strictEqual(S.parse(S.encode({ v: 1, f: {} })), null);
  const evil = S.parse(S.encode({ v: 1, f: { ok: "1", nested: { a: 1 }, n: 5, "__proto__": "x", constructor: "y" }, g: [3, "t"] }));
  assert.deepStrictEqual(evil.f, { ok: "1", n: "5" });
  assert.deepStrictEqual(evil.g, ["", "t"]);
  assert.strictEqual(({}).x, undefined);
  assert.strictEqual(Object.getPrototypeOf(evil.f), Object.prototype);
});

test("older positional links still parse", () => {
  const st = S.parse(S.encode({ s: ["a"], v: ["10", true, 3] }));
  assert.deepStrictEqual(st.v, ["10", true, "3"]);
});

function figure() {
  const svg = document.createElementNS("", "svg");
  svg.setAttribute("width", "300"); svg.setAttribute("height", "200"); svg.setAttribute("viewBox", "0 0 300 200");
  const t = document.createElementNS("", "text"); t.textContent = "axis"; svg.appendChild(t);
  return svg;
}

test("credit is on by default, persists, and can be turned off", () => {
  assert.strictEqual(C.enabled(), true);
  C.set(false); assert.strictEqual(C.enabled(), false); assert.strictEqual(store["xk.figCredit"], "0");
  C.set(true); assert.strictEqual(C.enabled(), true);
});

test("credit goes into a strip below the figure, bottom-right, muted", () => {
  const svg = figure();
  assert.ok(C.addToSVG(svg));
  assert.strictEqual(svg.getAttribute("height"), "214");
  assert.strictEqual(svg.getAttribute("viewBox"), "0 0 300 214");
  const t = svg.querySelectorAll("text").find((e) => e.textContent === "Generated with xook.uk");
  assert.ok(t);
  assert.strictEqual(t.getAttribute("text-anchor"), "end");
  assert.ok(parseFloat(t.getAttribute("y")) > 200, "below the original figure area");
  assert.strictEqual(t.getAttribute("fill"), "#64748B");
  assert.strictEqual(t.getAttribute("fill-opacity"), "0.65");
  assert.strictEqual(+t.getAttribute("font-size"), 8);
  assert.strictEqual(C.addToSVG(svg), false, "never added twice");
});

test("exported SVG text has the credit when ON and none when OFF", () => {
  const F = XK.figui;
  const withCredit = figure(); C.addToSVG(withCredit);
  assert.match(F.printSVGString(withCredit, {}), /Generated with xook\.uk/);
  assert.ok(!/Generated with xook\.uk/.test(F.printSVGString(figure(), {})));
  const mm = F.printSVGString(withCredit, {});
  assert.match(mm, /height="[\d.]+mm"/);
});
