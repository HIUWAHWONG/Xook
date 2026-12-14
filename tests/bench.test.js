/* The ELN formula bar, the bench alerts and the sequence cleaner.
 *
 * These decide what a tool tells someone to do at a bench, so each threshold is pinned here: a
 * change to one of them should be a deliberate edit to this file, not a silent drift.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

// ui.js builds DOM, so give it just enough of one to load, the way the build script does.
const root = { requestAnimationFrame: () => {},
  document: {
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {}, classList: { add() {} } }),
    createTextNode: (t) => ({ textContent: String(t) }),
    addEventListener() {} },
  getComputedStyle: () => ({ getPropertyValue: () => "" }),
  navigator: { clipboard: null },
  // h() asks whether a child is already a node, so the stub needs the constructor to exist.
  Node: function Node() {} };
root.window = root; root.globalThis = root; root.self = root;
new Function("globalThis", "window", "document", "navigator", "Node",
  fs.readFileSync(path.join(__dirname, "..", "js/ui.js"), "utf8"))(root, root, root.document, root.navigator, root.Node);
const LK = root.LK;

test("a volume under 1 µL is flagged with the dilution that fixes it", () => {
  const a = LK.benchAlerts.pipette(0.3, "Template");
  assert.strictEqual(typeof a, "string", "benchAlerts renders a plain string as an alert");
  assert.match(a, /0\.30 µL/);
  // The advice has to be arithmetic the user can follow: diluting 3.4-fold and taking 1.02 µL does
  // put the same mass in the tube, which is the point of quoting both numbers.
  assert.match(a, /3\.4-fold/);
  assert.match(a, /1\.02 µL/);
  assert.strictEqual(LK.benchAlerts.pipette(1, "Template"), null, "exactly 1 µL is fine");
  assert.strictEqual(LK.benchAlerts.pipette(12, "Template"), null);
  assert.strictEqual(LK.benchAlerts.pipette(0, "Template"), null, "zero is not a pipetting problem");
});

test("primer Tm is flagged outside 45-75 °C and when the pair differs by more than 5 °C", () => {
  assert.strictEqual(LK.benchAlerts.tm([["Forward", 60], ["Reverse", 62]]).length, 0, "a good pair passes");

  const cold = LK.benchAlerts.tm([["Forward", 42], ["Reverse", 44]]);
  assert.strictEqual(cold.length, 2, "both are under 45 °C, and they are within 5 °C of each other");
  assert.match(cold[0], /42\.0 °C/);

  const hot = LK.benchAlerts.tm([["Forward", 78], ["Reverse", 77]]);
  assert.strictEqual(hot.length, 2);
  assert.match(hot[0], /over 75/);

  const split = LK.benchAlerts.tm([["Forward", 58], ["Reverse", 66]]);
  assert.strictEqual(split.length, 1, "both are in range; only the gap is wrong");
  assert.match(split[0], /8\.0 °C/);

  // The boundaries themselves must not fire, or every ordinary primer carries a warning.
  assert.strictEqual(LK.benchAlerts.tm([["F", 45], ["R", 50]]).length, 0, "45 °C and a 5 °C gap are both allowed");
  assert.strictEqual(LK.benchAlerts.tm([["F", 75]]).length, 0, "75 °C is allowed");
  assert.strictEqual(LK.benchAlerts.tm([["F", 60], ["R", NaN]]).length, 0, "an unknown Tm is not a gap");
});

test("purity ratios are judged against the band for the sample type", () => {
  assert.strictEqual(LK.benchAlerts.purity(1.8, 2.0, "dna").length, 0, "1.8 is clean DNA");
  assert.strictEqual(LK.benchAlerts.purity(1.8, 2.0, "rna").length, 1, "but low for RNA");
  assert.match(LK.benchAlerts.purity(1.8, 2.0, "rna")[0], /protein or phenol/);
  assert.strictEqual(LK.benchAlerts.purity(2.0, 2.0, "rna").length, 0);
  const low230 = LK.benchAlerts.purity(2.0, 1.5, "rna");
  assert.strictEqual(low230.length, 1);
  assert.match(low230[0], /[Gg]uanidine/);
  assert.strictEqual(LK.benchAlerts.purity(NaN, NaN, "rna").length, 0, "nothing measured, nothing to say");
});

test("the sequence cleaner strips what a paste brings with it and says what it removed", () => {
  const r = LK.seqClean(">gi|123| my clone\nACGT acgt\n10 TTTT\n");
  assert.strictEqual(r.seq, "ACGTACGTTTTT", "header, spaces, line numbers and case all handled");
  assert.strictEqual(r.headers, 1);
  assert.strictEqual(r.invalid.length, 0);

  const bad = LK.seqClean("ACGTXXZ");
  assert.strictEqual(bad.seq, "ACGT");
  assert.deepStrictEqual(bad.invalid, ["X", "Z"]);
  assert.match(bad.alerts[0].text, /X ×2/);
  assert.match(bad.alerts[0].text, /Z ×1/);
  assert.strictEqual(bad.alerts[0].level, "err", "a stray character stops the calculation being trusted");

  // IUPAC ambiguity is kept, not thrown away: a degenerate primer is a legitimate input.
  const amb = LK.seqClean("ACGTRYN");
  assert.strictEqual(amb.seq, "ACGTRYN");
  assert.strictEqual(amb.ambiguous, 3);
  assert.ok(amb.alerts.some((a) => typeof a === "string" && /ambiguous/.test(a)));

  // And an empty paste is empty rather than NaN-producing.
  assert.strictEqual(LK.seqClean("").length, 0);
  assert.strictEqual(LK.seqClean(null).seq, "");
  assert.strictEqual(LK.seqClean("   \n>only a header\n").seq, "");
});

test("the formula bar takes the substituted arithmetic as one line", () => {
  // Upstream's bar takes a single string and renders it in a <code> with its own copy button; the
  // helpers above produce the text, so what is pinned here is that a string is accepted and an
  // empty one draws nothing.
  assert.ok(LK.formulaBar("Mass = 0.5 mol/L x 0.05 L x 58.44 g/mol = 1.461 g"));
  assert.strictEqual(LK.formulaBar(""), null);
  assert.strictEqual(LK.formulaBar(null), null);
});

test("seqClean can be told it is looking at protein, not nucleotides", () => {
  const aa = LK.seqClean("MKVLAA*", { alphabet: "ACDEFGHIKLMNPQRSTVWY*", reportAmbiguous: false });
  assert.strictEqual(aa.seq, "MKVLAA*");
  assert.strictEqual(aa.invalid.length, 0);
  // Without the flag every residue would be called an ambiguous base, which is nonsense here.
  assert.ok(!aa.alerts.some((a) => typeof a === "string" && /ambiguous/.test(a)));
  const withFlagOn = LK.seqClean("MKVLAA*", { alphabet: "ACDEFGHIKLMNPQRSTVWY*" });
  assert.ok(withFlagOn.alerts.some((a) => typeof a === "string" && /ambiguous/.test(a)),
    "and the default still reports them, for nucleotide callers");
  // A residue outside the alphabet is still an error either way.
  assert.deepStrictEqual(LK.seqClean("MKVLZZ", { alphabet: "ACDEFGHIKLMNPQRSTVWY*", reportAmbiguous: false }).invalid, ["Z"]);
});
