/* The built-in pUC19 demo is the published L09137.2 record, and its feature coordinates are the checked ones. */
const test = require("node:test");
const assert = require("node:assert");
require("../js/lib/nucleic.js");
require("../js/lib/plasmid-edit.js");
const E = globalThis.XK.plasmidEdit;

test("pUC19 demo is 2686 bp with the L09137 landmarks", () => {
  const c = E.demos()[0];
  assert.strictEqual(c.name, "pUC19");
  assert.strictEqual(c.seq.length, 2686);
  assert.ok(/^[ACGT]+$/.test(c.seq));
  const f = (l) => c.features.find((x) => x.label === l);
  const at = (l) => [f(l).start + 1, f(l).end];
  assert.deepStrictEqual(at("MCS"), [396, 452]);
  assert.strictEqual(c.seq.slice(395, 401), "GAATTC", "EcoRI starts the polylinker at 396");
  assert.deepStrictEqual(at("lacZ alpha"), [146, 469]);
  assert.deepStrictEqual(at("pUC ori"), [867, 1455]);
  assert.deepStrictEqual(at("AmpR"), [1629, 2486], "AmpR coding region without its stop codon (1626..1628)");
  assert.strictEqual(f("AmpR").strand, -1);
  assert.strictEqual(E.rc(c.seq.slice(1625, 1628)), "TAA");
});

test("lacZ-alpha and AmpR translate cleanly from the pUC19 sequence", () => {
  const c = E.demos()[0];
  const lac = E.translate(E.rc(c.seq.slice(145, 469)));
  assert.ok(lac.startsWith("MTMITPSLHA") && lac.endsWith("*") && lac.indexOf("*") === lac.length - 1);
  const amp = E.translate(E.rc(c.seq.slice(1625, 2486)));
  assert.strictEqual(amp.length, 287);
  assert.ok(amp.startsWith("MSIQHFRVAL") && amp.endsWith("HW*") && amp.indexOf("*") === 286);
});

test("library elements keep the sequences verified against GenBank records", () => {
  const d = E.demos();
  const names = (c) => c.features.map((f) => f.label);
  assert.ok(names(d[1]).includes("CMV promoter"));
  const cmv = E.LIBRARY.find((e) => e.label === "CMV promoter");
  assert.strictEqual(cmv.length, 584, "CMV element is the contiguous 584 bp of the pcDNA3.1 record");
});
