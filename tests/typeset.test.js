/* Caret exponents become superscripts, clipboard text gets Unicode superscripts, and the drawer builds display equations. */
const test = require("node:test");
const assert = require("node:assert");
const T = require("../js/lib/typeset.js");
const M = require("../js/lib/method-strip.js");

test("caret exponents become sup markup with a real minus sign", () => {
  assert.strictEqual(T.html("1 \u00d7 10^-5 mg/mL"), "1 \u00d7 10<sup>\u22125</sup> mg/mL");
  assert.strictEqual(T.html("2^-\u0394\u0394Ct"), "2<sup>\u2212\u0394\u0394Ct</sup>");
  assert.strictEqual(T.html("M^-1 cm^-1"), "M<sup>\u22121</sup> cm<sup>\u22121</sup>");
});

test("a restriction-site caret in a sequence is left alone", () => {
  assert.strictEqual(T.html("G^GATCC"), "G^GATCC");
});

test("plain text for the clipboard uses Unicode superscripts for numeric exponents", () => {
  assert.strictEqual(T.plain("10^-5 and 10^7"), "10\u207b\u2075 and 10\u2077");
});

test("the drawer turns one top-level division into a stacked fraction and splits a where clause", () => {
  const b = M.equationBlocks("fmol = ng &times; 10<sup>6</sup> / (660 &times; bp)");
  assert.strictEqual(b.length, 1);
  assert.match(b[0].eq, /class="eq-frac"/);
  const c = M.equationBlocks("insert (ng) = vector (ng) &times; R, where R is the insert : vector molar ratio");
  assert.strictEqual(c[0].note, "where R is the insert : vector molar ratio");
  const rows = M.notationRows("C<sub>1</sub>, V<sub>1</sub>: stock; C<sub>2</sub>: final.");
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[1].text, "final");
});

test("typeset: parenthesised exponents, delta Ct names and arrows", () => {
  assert.equal(T.html("2^(- -2.88)"), "2<sup>\u2212(\u22122.88)</sup>");
  assert.equal(T.html("dCt_control ddCt"), "\u0394Ct<sub>control</sub> \u0394\u0394Ct");
  assert.ok(/<svg class="xk-arrow"/.test(T.html("5\u2032 \u2192 3\u2032")));
  assert.ok(!/\u2192/.test(T.arrowsInHtml("<p>a &rarr; b</p><pre>&rarr;</pre>").split("<pre>")[0]));
});
