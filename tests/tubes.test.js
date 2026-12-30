/* Active Tubes: the rack itself, the unit matching behind "Fill", and the share-link parameters.
 *
 * The rack is loaded the way a browser loads it - the real wrapper against a stand-in global - so a
 * module that hangs itself off the wrong object fails here rather than on the page. There is no
 * localStorage in node, which is the point of the memory fallback and is exercised throughout.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const root = {};
new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/tubes.js"), "utf8"))(root);
assert.ok(root.XK && root.XK.tubes, "the module must attach itself to root.XK");
const T = root.XK.tubes;

const fresh = () => T.clear();

test("the rack holds twelve tubes and refuses the thirteenth rather than dropping one", () => {
  fresh();
  for (let i = 0; i < T.MAX; i++) {
    const r = T.add({ value: String(i), unit: "µL" });
    assert.ok(r.ok, "tube " + i + " should be accepted");
  }
  assert.strictEqual(T.count(), 12);
  const over = T.add({ value: "99", unit: "µL" });
  assert.strictEqual(over.ok, false, "a full rack must refuse the save");
  assert.match(over.error, /full/i);
  // The refusal must not have cost the person a tube they already had.
  assert.strictEqual(T.count(), 12);
  assert.ok(T.all().some((x) => x.value === "0"), "the oldest tube is still there");
});

test("tubes are named, renamed, removed and cleared", () => {
  fresh();
  const a = T.add({ value: "50", unit: "ng/µL" }).tube;
  const b = T.add({ value: "20", unit: "ng/µL" }).tube;
  assert.strictEqual(a.name, "Sample #1", "a concentration is a sample");
  assert.strictEqual(b.name, "Sample #2", "the next free number, not a repeat");
  assert.strictEqual(T.add({ value: "5", unit: "µL" }).tube.name, "Volume #1", "a volume is named for what it is");
  assert.ok(a.id && b.id && a.id !== b.id, "every tube needs its own id");
  assert.ok(a.updatedAt > 0);

  assert.strictEqual(T.rename(a.id, "Eluate"), true);
  assert.strictEqual(T.all().find((x) => x.id === a.id).name, "Eluate");
  assert.strictEqual(T.rename("nope", "x"), false);
  // A blank name would leave an unlabelled tube on the rack, so the old one stands.
  T.rename(b.id, "   ");
  assert.strictEqual(T.all().find((x) => x.id === b.id).name, "Sample #2");

  assert.strictEqual(T.remove(b.id), true);
  assert.strictEqual(T.remove(b.id), false, "removing it twice is not an error, but changes nothing");
  assert.strictEqual(T.count(), 2);
  T.clear();
  assert.strictEqual(T.count(), 0);
});

test("one spelling for one unit, however micro was written", () => {
  assert.strictEqual(T.normUnit("µL"), "ul", "micro sign");
  assert.strictEqual(T.normUnit("μL"), "ul", "greek mu");
  assert.strictEqual(T.normUnit("uL"), "ul");
  assert.strictEqual(T.normUnit("mcg"), "ug", "the pharmacy spelling");
  assert.strictEqual(T.normUnit("ng / µL"), "ng/ul", "spaces around the slash");
  assert.notStrictEqual(T.normUnit("mL"), T.normUnit("µL"), "milli and micro stay apart");
});

test("a unit is placed in the right family", () => {
  assert.strictEqual(T.unitKind("µL"), "volume");
  assert.strictEqual(T.unitKind("mL"), "volume");
  assert.strictEqual(T.unitKind("ng"), "mass");
  assert.strictEqual(T.unitKind("pmol"), "amount");
  assert.strictEqual(T.unitKind("ng/µL"), "conc");
  assert.strictEqual(T.unitKind("µM"), "conc");
  assert.strictEqual(T.unitKind("X"), "conc");
  assert.strictEqual(T.unitKind("CFU/mL"), "conc");
  assert.strictEqual(T.unitKind(""), "other");
  assert.strictEqual(T.unitKind("bp"), "other");
});

test("only the tubes a tool can actually take are offered for filling", () => {
  fresh();
  const conc = T.add({ value: "50", unit: "ng/µL" }).tube;
  const vol = T.add({ value: "12.5", unit: "µL" }).tube;
  T.add({ value: "7", unit: "bp" });

  // A dilution tool offers volumes and concentrations; it spells micro with the micro sign.
  const offered = ["ng/µL", "µg/mL", "M", "µL", "mL"];
  const fill = T.fillable(offered).map((x) => x.id);
  assert.deepStrictEqual(fill, [conc.id, vol.id], "the bp tube has no field to go into");
  assert.strictEqual(T.matches(conc, offered), true);
  assert.strictEqual(T.matches(conc, ["µL"]), false, "a concentration does not go in a volume field");

  // The same tube saved from a tool that writes "uL" still matches a menu that writes "µL".
  const typed = T.add({ value: "3", unit: "uL" }).tube;
  assert.strictEqual(T.matches(typed, ["µL"]), true);
  // No conversion is ever attempted: a nM tube is not offered to a µM-only field.
  assert.strictEqual(T.matches(T.add({ value: "4", unit: "nM" }).tube, ["µM"]), false);
});

test("a value and its unit are read back out of a rendered result", () => {
  assert.deepStrictEqual(T.parseValue("12.5 µL"), { value: "12.5", unit: "µL" });
  assert.deepStrictEqual(T.parseValue("1,200 ng"), { value: "1200", unit: "ng" }, "thousands separator");
  assert.deepStrictEqual(T.parseValue("0.5"), { value: "0.5", unit: "" }, "a bare number is still a value");
  assert.deepStrictEqual(T.parseValue("-3.2 °C"), { value: "-3.2", unit: "°C" });
  assert.deepStrictEqual(T.parseValue("−40 µL"), { value: "-40", unit: "µL" }, "a typographic minus");
  // Scientific notation comes back in the form js/lib/units.js num() accepts, so it can be typed in.
  assert.deepStrictEqual(T.parseValue("1.48 × 10⁸ CFU/mL"), { value: "1.48e8", unit: "CFU/mL" });
  assert.deepStrictEqual(T.parseValue("2.0 × 10⁻³ M"), { value: "2.0e-3", unit: "M" });
  assert.deepStrictEqual(T.parseValue("3.1e-9 mol"), { value: "3.1e-9", unit: "mol" });
  // A note in brackets is commentary, not part of the unit.
  assert.deepStrictEqual(T.parseValue("25 µL (per reaction)"), { value: "25", unit: "µL" });
  for (const junk of ["", null, undefined, "not a number", "— ", "n/a"]) {
    assert.strictEqual(T.parseValue(junk), null, JSON.stringify(junk) + " is not a value");
  }
});

/* ---------- share links ----------
 * The key for an input is derived from its own label, so a link stays readable and survives a tool
 * gaining or losing a field. js/app.js owns that derivation; it runs inside the shell's closure, so
 * the rules are pinned here against the source itself and against the behaviour the app relies on.
 */
const APP = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");

test("the shell builds named value links, not positional ones", () => {
  assert.match(APP, /function slugKey/, "keys come from labels");
  assert.match(APP, /function applyParams/, "and are read back on the way in");
  assert.match(APP, /function valueLink/, "the copied link is the readable one");
  // The older packed form still has to be honoured: links are already out there.
  assert.match(APP, /params\.get\("s"\) \? decodeState/);
  // A pasted table must not end up in a URL.
  assert.match(APP, /v\.length > 120/);
  // Both checkbox states travel, or a receiver whose default differs would keep their own.
  assert.match(APP, /f\.checked \? "1" : "0"/);
});

test("the key for a field is its label, with the bracketed symbol winning", () => {
  // The same derivation as js/app.js slugKey, exercised directly.
  const slugKey = new Function("text", APP.match(/function slugKey\(text\) \{([\s\S]*?)\n  \}/)[1]);
  assert.strictEqual(slugKey("Stock concentration (C1)"), "c1", "a short symbol is the better key");
  assert.strictEqual(slugKey("Final volume (V2)"), "v2");
  assert.strictEqual(slugKey("Number of reactions"), "number-of-reactions");
  assert.strictEqual(slugKey("Template (ng, per reaction)"), "template", "a bracketed phrase is not a symbol");
  assert.strictEqual(slugKey("  Mass  "), "mass");
  assert.strictEqual(slugKey(""), "", "an unlabelled field falls back to its position in app.js");
});
