"use strict";
// Pure parts of js/components: construct bar geometry, thermal label model and the unit-safe label size table.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const root = { XK: {} };
root.window = root;
for (const f of ["construct-bar", "label-print"]) new Function("window", "globalThis", fs.readFileSync(path.join(__dirname, "..", "js/components/" + f + ".js"), "utf8"))(root, root);
const CB = root.XK.constructBar, LP = root.XK.labelPrint;

test("construct bar widths are proportional to bp and sum to the bar", () => {
  const L = CB.layout(CB.fromVectorInserts({ bp: 5400 }, [{ bp: 1200 }, { bp: 2400 }]), 560);
  assert.strictEqual(L.total, 9000);
  assert.ok(Math.abs(L.boxes[0].w / L.boxes[1].w - 5400 / 1200) < 1e-9);
  assert.ok(Math.abs(L.boxes.reduce((a, b) => a + b.w, 0) - 560) < 1e-9);
});

test("a very short insert keeps a visible minimum width", () => {
  const L = CB.layout(CB.fromVectorInserts({ bp: 10000 }, [{ bp: 50 }]), 560);
  assert.ok(L.boxes[1].w >= 28 - 1e-9);
  assert.ok(Math.abs(L.boxes.reduce((a, b) => a + b.w, 0) - 560) < 1e-9);
});

test("construct bar svg states the assembled total and ignores empty input", () => {
  assert.match(CB.svg({ segments: CB.fromVectorInserts({ bp: 5400 }, [{ bp: 1200 }]) }), /Total: 6,600 bp/);
  assert.strictEqual(CB.svg({ segments: CB.fromVectorInserts({ bp: 0 }, []) }), "");
});

test("thermal label model caps lines to the label size and drops the repeated headline", () => {
  const parts = [{ primary: { label: "Weigh out", value: "29.22 g" }, rows: [["Mass", "29.22 g"], ["Volume", "500 mL"], ["Concentration", "1 M"], ["Moles", "0.5 mol"], ["Extra", "x"]], tables: [] }];
  const a = LP.model("NaCl stock", parts, "2.25x1.25", "2026-12-29"), b = LP.model("NaCl stock", parts, "2.625x1", "2026-12-29");
  assert.strictEqual(a.main.value, "29.22 g");
  assert.strictEqual(a.date, "2026-12-29");
  assert.ok(a.lines.length <= 4 && b.lines.length <= 3);
  assert.ok(!a.lines.some(([, v]) => v === "29.22 g"));
});

test("label sizes are the two stated physical sizes in inches", () => {
  assert.deepStrictEqual([LP.SIZES["2.25x1.25"].w, LP.SIZES["2.25x1.25"].h], [2.25, 1.25]);
  assert.deepStrictEqual([LP.SIZES["2.625x1"].w, LP.SIZES["2.625x1"].h], [2.625, 1]);
});
