const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const rd = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

global.XK = {};
require("../js/lib/tubes.js");
require("../js/lib/tube-ux.js");
const U = global.XK.tubeUx;
const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

test("units are classified for the next-step chips", () => {
  assert.strictEqual(U.classify("ng/\u00b5L"), "massconc");
  assert.strictEqual(U.classify("\u00b5g/mL"), "massconc");
  assert.strictEqual(U.classify("cells/mL"), "cells");
  assert.strictEqual(U.classify("mM"), "molar");
  assert.strictEqual(U.classify("\u00b5L"), "other");
});

test("chips point at real routes and leave out the open calculator", () => {
  const ids = (unit, cur) => U.chipsFor(unit, cur).map((c) => c.label);
  assert.deepStrictEqual(ids("ng/\u00b5L", "nucleic-acid"), ["Dilution Calculator", "PCR Master Mix", "Molarity Converter"]);
  assert.deepStrictEqual(ids("ng/\u00b5L", "dilution"), ["PCR Master Mix", "Molarity Converter"]);
  assert.deepStrictEqual(ids("cells/mL", "cells"), ["Dilution Calculator"]);
  assert.deepStrictEqual(ids("mM", "molarity"), ["Serial Dilution", "Buffer / Solution Prep"]);
  assert.deepStrictEqual(ids("\u00b5L", "x"), []);
  const sb = { globalThis: null };
  sb.globalThis = sb;
  require("node:vm").runInNewContext(rd("js/tools-manifest.js"), sb);
  const tools = new Set(((sb.XK || {}).toolManifest || []).map((t) => t.id));
  assert.ok(tools.size > 10, "manifest loaded");
  Object.values(U.NEXT).flat().forEach((c) => {
    assert.ok(/^#\/[a-z-]+(\?tab=[a-z-]+)?$/.test(c.hash), c.hash);
    const base = c.hash.slice(2).split("?")[0];
    assert.ok(tools.has(base), "unknown route " + base);
  });
});

test("the ELN note is timestamped Markdown with the source tool", () => {
  const t = [{ name: "Sample_A", value: "250", unit: "ng/\u00b5L", toolId: "nucleic-acid" }];
  const note = U.elnNote(t, { now: new Date(2026, 11, 26, 9, 5), toolTitle: () => "DNA & RNA quantity" });
  assert.match(note, /^\*\*Xook Tubes\*\* - 2026-12-26 09:05/);
  assert.match(note, /- Sample_A: 250 ng\/\u00b5L \(from DNA & RNA quantity\)/);
  assert.match(U.elnNote([], { now: new Date(2026, 0, 2, 3, 4) }), /No tubes saved/);
});

test("autofill offers newest tubes to blank or default fields by unit, once each", () => {
  const tubes = [{ name: "old", value: "5", unit: "ng/\u00b5L" }, { name: "new", value: "250", unit: "ng/\u00b5L" }, { name: "v", value: "50", unit: "\u00b5L" }];
  const fields = [{ label: "C1", units: ["ng/\u00b5L", "\u00b5g/mL"], empty: true }, { label: "C2", units: ["ng/\u00b5L"], empty: false }, { label: "V", units: ["\u00b5L", "mL"], empty: true }];
  const o = U.autofillOffers(tubes, fields, 2);
  assert.deepStrictEqual(o.map((x) => [x.tube.name, x.label]), [["v", "V"], ["new", "C1"]]);
  assert.deepStrictEqual(U.autofillOffers([{ name: "n", value: "abc", unit: "\u00b5L" }, { name: "u", value: "1", unit: "" }], fields), []);
});

test("the onboarding tip shows once, only with an empty rack", () => {
  const st = mem();
  assert.strictEqual(U.ONBOARD_KEY, "xook_tube_onboarding_seen");
  assert.strictEqual(U.onboardingDue(st, 0), true);
  assert.strictEqual(U.onboardingDue(st, 2), false);
  U.markSeen(st);
  assert.strictEqual(st.getItem(U.ONBOARD_KEY), "true");
  assert.strictEqual(U.onboardingDue(st, 0), false);
});

test("shell wires the pill, preview, chips, banner and tip", () => {
  const app = rd("js/app.js"), css = rd("css/app.css");
  ["tubes-peek", "elnButton", "XK.resultExtras.push", "offerAutofill", "tubeFull", "flyTo", "Copied!", "Got it"].forEach((k) => assert.ok(app.includes(k), k));
  ["tube-fly", "next-chips", "tube-autofill", "tube-tip", "tubes-peek"].forEach((k) => assert.ok(css.includes("." + k), k));
  assert.ok(!/innerHTML\s*\+=/.test(app));
});
