/* FCS Phase 1: 3.2 mixed-type files, Integrity Guard repairs, auto-biexponential width, % Root, grouped export, Boolean gates. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const root = {};
for (const f of ["stats", "fcs-parser", "fcs-gate"]) new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/" + f + ".js"), "utf8").replace(/\}\)\(typeof window[^\n]*$/m, "})(globalThis);"))(root);
const F = root.XK.fcs, G = root.XK.fcsGate;

/** An FCS file whose channels carry their own $PnDATATYPE: types[i] is "F" (float32), "D" (double) or "I" (uint16). */
function buildMixed(o) {
  const w = { F: 4, D: 8, I: 2 };
  const types = o.types, rows = o.rows;
  const rowLen = types.reduce((a, t) => a + w[t], 0);
  const data = Buffer.alloc(rowLen * rows.length);
  let p = 0;
  for (const r of rows) r.forEach((v, i) => { const t = types[i]; if (t === "F") data.writeFloatLE(v, p); else if (t === "D") data.writeDoubleLE(v, p); else data.writeUInt16LE(v, p); p += w[t]; });
  const pad = (n) => String(n).padStart(16, "0");
  const build = (ds) => {
    const kv = [["$BEGINDATA", pad(ds)], ["$ENDDATA", pad(ds + data.length - 1)], ["$BYTEORD", "1,2,3,4"], ["$MODE", "L"], ["$NEXTDATA", "0"], ["$PAR", String(types.length)], ["$TOT", String(rows.length)]];
    if (o.dataType) kv.push(["$DATATYPE", o.dataType]);
    types.forEach((t, i) => { const n = i + 1; if (!o.noNames) kv.push(["$P" + n + "N", o.names ? o.names[i] : "CH" + n]); kv.push(["$P" + n + "B", String(w[t] * 8)], ["$P" + n + "R", t === "I" ? "65536" : "262144"], ["$P" + n + "E", "0,0"], ["$P" + n + "DATATYPE", t]); });
    for (const k of Object.keys(o.extra || {})) kv.push([k, o.extra[k]]);
    const d = o.delim || "/";
    return Buffer.from(d + kv.map(([k, v]) => k + d + v + d).join(""), "latin1");
  };
  let text = build(0);
  const ds = 58 + text.length;
  text = build(ds);
  const f8 = (n) => String(n).padStart(8, " ");
  const head = Buffer.from((o.version || "FCS3.2") + "    " + f8(58) + f8(57 + text.length) + f8(ds) + f8(ds + data.length - 1) + f8(0) + f8(0), "latin1");
  return Buffer.concat([head, text, data]);
}
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

test("FCS 3.2 reads per-channel $PnDATATYPE: uint16, float32 and double in one file", () => {
  const b = buildMixed({ types: ["I", "F", "D"], dataType: "F", names: ["FSC-A", "FITC-A", "PE-A"], rows: [[1000, 12.5, -3.25], [2000, -7.5, 1e9], [65535, 0, 0.125]] });
  const d = F.parse(ab(b));
  assert.strictEqual(d.version, "FCS3.2");
  assert.ok(!d.warnings.some((w) => /read as FCS 3\.1/.test(w)), "3.2 is a supported header");
  assert.deepStrictEqual(d.channels.map((c) => c.datatype), ["I", "F", "D"]);
  assert.deepStrictEqual(Array.from(d.columns[0]), [1000, 2000, 65535]);
  assert.deepStrictEqual(Array.from(d.columns[1]), [12.5, -7.5, 0]);
  assert.strictEqual(d.columns[2][0], -3.25);
  assert.strictEqual(d.columns[2][2], 0.125);
  assert.strictEqual(d.repairs.length, 0, "a clean file needs no repair");
});

test("FCS 3.2 file without $DATATYPE is read from the per-channel types and reported as repaired", () => {
  const b = buildMixed({ types: ["F", "D"], names: ["A", "B"], rows: [[1, 2], [3, 4]] });
  const d = F.parse(ab(b));
  assert.deepStrictEqual(Array.from(d.columns[1]), [2, 4]);
  assert.ok(d.repairs.some((m) => /\$DATATYPE/.test(m)));
});

test("FCS 2.0 and 3.0 headers are still accepted", () => {
  for (const v of ["FCS2.0", "FCS3.0", "FCS3.1"]) {
    const d = F.parse(ab(buildMixed({ version: v, types: ["F", "F"], dataType: "F", names: ["A", "B"], rows: [[1, 2]] })));
    assert.strictEqual(d.version, v);
    assert.ok(!d.warnings.some((w) => /read as FCS 3\.1/.test(w)));
  }
});

const spill = (value) => buildMixed({ types: ["F", "F", "F"], dataType: "F", names: ["FITC-A", "PE-A", "APC-A"], rows: [[1, 2, 3]], extra: { $SPILLOVER: value } });

test("Integrity Guard: a $SPILLOVER that is already valid is not flagged", () => {
  const d = F.parse(ab(spill("3,FITC-A,PE-A,APC-A,1,0.1,0,0.02,1,0,0,0,1")));
  assert.deepStrictEqual(d.spill.names, ["FITC-A", "PE-A", "APC-A"]);
  assert.strictEqual(d.spill.matrix[0][1], 0.1);
  assert.strictEqual(d.repairs.length, 0);
});

test("Integrity Guard: a wrong channel count in front of a square matrix is corrected", () => {
  const d = F.parse(ab(spill("4,FITC-A,PE-A,APC-A,1,0.1,0,0.02,1,0,0,0,1")));
  assert.strictEqual(d.spill.names.length, 3);
  assert.strictEqual(d.spill.matrix[1][0], 0.02);
  assert.ok(d.repairs.some((m) => /\$SPILLOVER/.test(m) && /3/.test(m)));
});

test("Integrity Guard: a $SPILLOVER without names takes them from the fluorescence channels", () => {
  const d = F.parse(ab(spill("3,1,0.1,0,0.02,1,0,0,0,1")));
  assert.deepStrictEqual(d.spill.names, ["CH1", "CH2", "CH3"].map((_, i) => ["FITC-A", "PE-A", "APC-A"][i]));
  assert.ok(d.repairs.some((m) => /no channel names/.test(m)));
});

test("Integrity Guard: an unrecoverable $SPILLOVER is dropped with a warning, never guessed", () => {
  const d = F.parse(ab(spill("3,FITC-A,PE-A,APC-A,1,0.1,0,0.02,1")));
  assert.strictEqual(d.spill, null);
  assert.ok(d.repairs.some((m) => /could not be recovered/.test(m)));
  const bad = F.parse(ab(spill("2,A,B,1,x,0,1")));
  assert.strictEqual(bad.spill, null);
  assert.ok(bad.repairs.length > 0);
});

test("Integrity Guard: missing channel names are filled in and reported", () => {
  const d = F.parse(ab(buildMixed({ types: ["F", "F"], dataType: "F", noNames: true, rows: [[1, 2]] })));
  assert.deepStrictEqual(d.channels.map((c) => c.name), ["P1", "P2"]);
  assert.strictEqual(d.repairs.filter((m) => /no \$P\dN name/.test(m)).length, 2);
});

test("Integrity Guard: an unusual TEXT delimiter is read and flagged", () => {
  const d = F.parse(ab(buildMixed({ delim: "\u0001", types: ["F"], dataType: "F", names: ["X"], rows: [[5]] })));
  assert.ok(d.repairs.some((m) => /delimiter/.test(m)));
  assert.strictEqual(d.columns[0][0], 5);
});

test("auto-biexponential Neg-Width follows W = (M - log10(T / |r|)) / 2 and stays inside [0.05, 2]", () => {
  const col = new Float32Array(2000);
  for (let i = 0; i < 2000; i++) col[i] = -(i % 200) - 1; // negatives -1 .. -200, 5th percentile of them = -10 (or so)
  const e = G.estimateNegWidth(col, null);
  assert.ok(e.auto);
  const expect = (G.BIEX_M - Math.log10(G.BIEX_T / Math.abs(e.r))) / 2;
  assert.ok(Math.abs(e.W - Math.min(2, Math.max(0.05, expect))) < 1e-3);
  const wide = new Float32Array(500).map((_, i) => -250000 - i); // very wide negatives: W is capped
  assert.strictEqual(G.estimateNegWidth(wide, null).W, 2);
  const none = G.estimateNegWidth(new Float32Array([1, 2, 3, 4]), null);
  assert.strictEqual(none.auto, false);
  assert.strictEqual(none.W, 0.5);
  // r = -100: W = (4.5 - log10(262144 / 100)) / 2 = 0.5398
  const c100 = new Float32Array(100).fill(-100);
  assert.ok(Math.abs(G.estimateNegWidth(c100, null).W - 0.54) < 0.005);
});

test("the biexponential scale is monotone, odd around zero in sign, zero at zero and inverts exactly", () => {
  for (const W of [0.2, 0.5, 1]) {
    const f = G.transformFn("biex", W), inv = G.inverseFn("biex", W);
    assert.ok(Math.abs(f(0)) < 1e-6);
    let prev = -Infinity;
    for (const v of [-5000, -500, -50, -5, 0, 5, 50, 500, 5000, 50000, 262144]) {
      const x = f(v);
      assert.ok(x > prev, "monotone at " + v);
      prev = x;
      if (Math.abs(v) >= 5) assert.ok(Math.abs(inv(x) / v - 1) < 2e-3, "round trip at " + v + " W " + W);
    }
    assert.ok(f(-50) < 0 && f(50) > 0);
    // Above the linear zone the scale is logarithmic: one decade is a constant step.
    const step2 = f(1e5) - f(1e4);
    assert.ok(Math.abs(step2 - 1) < 0.05, "one decade is about one display unit");
  }
  // A scale changes positions only: the statistics are computed on the linear values.
  const col = new Float32Array([1, 2, 3, 4, 100]);
  assert.strictEqual(G.medianOf(col, null), 3);
});

const CH2 = [{ name: "FSC-A" }, { name: "SSC-A" }];
const grid = () => { const xs = new Float32Array(100), ys = new Float32Array(100); for (let i = 0; i < 100; i++) { xs[i] = i % 10; ys[i] = Math.floor(i / 10); } return [xs, ys]; };
const rect = (id, name, x0, x1, y0, y1, parent) => ({ id, name, type: "rect", parent: parent || null, x: "FSC-A", y: "SSC-A", tx: { kind: "linear" }, ty: { kind: "linear" }, rect: { x0, x1, y0, y1 } });

test("% Root divides by all events, % Parent by the parent; path runs gate to root; low-event flag at 100", () => {
  const cols = grid();
  const gates = [rect("a", "Live", 0, 9, 0, 4), rect("b", "Singlets", 0, 4, 0, 4, "a"), rect("c", "CD4+", 0, 1, 0, 4, "b")];
  const rows = G.tubeRows("S1", gates, cols, CH2, 100, 0);
  const by = (n) => rows.find((r) => r.gate === n);
  assert.strictEqual(by("Live").events, 50);
  assert.strictEqual(by("Live").pctParent, 50);
  assert.strictEqual(by("Live").pctRoot, 50);
  assert.strictEqual(by("Singlets").events, 25);
  assert.strictEqual(by("Singlets").pctParent, 50);
  assert.strictEqual(by("Singlets").pctRoot, 25);
  assert.strictEqual(by("CD4+").events, 10);
  assert.strictEqual(by("CD4+").pctParent, 40);
  assert.strictEqual(by("CD4+").pctRoot, 10);
  assert.strictEqual(by("CD4+").path, "CD4+ / Singlets / Live");
  assert.strictEqual(G.gatePath(gates, "a"), "Live");
  // Parents of 50, 25 and 25 events are all under 100 events.
  assert.ok(by("Singlets").lowEvents && by("CD4+").lowEvents);
  assert.ok(Math.abs(by("CD4+").poissonCV - 100 / Math.sqrt(10)) < 1e-9);
  const big = G.tubeRows("S1", [rect("a", "Live", 0, 9, 0, 9)], cols, CH2, 100, 0).find((r) => r.gate === "Live");
  assert.strictEqual(big.lowEvents, false, "a parent of exactly 100 events is not low");
});

test("grouped export pivots five metrics into side-by-side condition columns", () => {
  const cols = grid();
  const gates = [rect("a", "Live", 0, 9, 0, 4)];
  const rows = ["Ctrl_1", "Ctrl_2", "Drug_1"].flatMap((n, i) => G.tubeRows(n, [rect("a", "Live", 0, 9 - i, 0, 4)], cols, CH2, 100, 0));
  void gates;
  const groupOf = (n) => n.replace(/_\d+$/, "");
  const w = G.groupedWide(rows, groupOf, ["Drug_1", "Ctrl_1", "Ctrl_2"]);
  assert.deepStrictEqual(w.groups, ["Drug", "Ctrl"]);
  assert.deepStrictEqual(w.samples, ["Drug_1", "Ctrl_1", "Ctrl_2"], "replicates of one condition sit together");
  const line = (m) => w.table.find((r) => r[1] === m);
  assert.deepStrictEqual(line("Count").slice(2), [40, 50, 45]);
  assert.deepStrictEqual(line("% Root").slice(2), [40, 50, 45]);
  assert.deepStrictEqual(line("% Parent").slice(2), [40, 50, 45]);
  assert.ok(line("gMFI"));
  assert.ok(!line("Stain Index"), "Stain Index exists for interval gates only");
  const csv = G.groupedWideCSV(w, [["Export", "test"], ["Note", "a, b"]]);
  const lines = csv.trim().split("\n");
  assert.strictEqual(lines[0], "Export,test");
  assert.strictEqual(lines[1], 'Note,"a, b"');
  assert.strictEqual(lines[3], "Gate path,Metric,Drug,Ctrl,Ctrl");
  assert.strictEqual(lines[4], ",Sample,Drug_1,Ctrl_1,Ctrl_2");
  assert.ok(/^Live,Count,40,50,45$/m.test(csv));
});

test("Boolean gates: AND, OR, AND NOT and NOT on exact counts", () => {
  const cols = grid();
  const gates = [rect("a", "A", 0, 5, 0, 9), rect("b", "B", 0, 9, 3, 9)];
  const count = (op, extra) => G.gateMasks(gates.concat([Object.assign({ id: "z", name: "Z", type: "bool", op, a: "a", b: "b", parent: null }, extra || {})]), cols, CH2, 100).get("z").count;
  assert.strictEqual(count("and"), 42);
  assert.strictEqual(count("or"), 88);
  assert.strictEqual(count("andnot"), 18);
  const notA = G.gateMasks(gates.concat([{ id: "n", name: "NOT A", type: "bool", op: "not", a: "a", b: "a", parent: null }]), cols, CH2, 100).get("n");
  assert.strictEqual(notA.count, 40);
});

// The titles of the two published references (Parks et al. 2006, Moore and Parks 2012) are the only allowed occurrences of the transform's name.
const stripRefTitles = (t) => { const lg = ["Logi", "cle"].join(""); return t.split("A new \"" + lg + "\" display method").join("").split("A new \\\"" + lg + "\\\" display method").join("").split("A new &quot;" + lg + "&quot; display method").join("").split("Update for the " + lg.toLowerCase() + " data scale").join(""); };
test("the two reference titles that carry the transform's name are the only allowed occurrences", () => {
  const js = fs.readFileSync(path.join(ROOT, "js/tools/fcs-viewer.js"), "utf8");
  for (const doi of ["10.1002/cyto.a.24225", "10.1002/cyto.a.20258", "10.1002/cyto.a.22030", "10.1002/cyto.a.22251", "10.1002/cyto.a.20333"]) assert.ok(js.includes(doi), doi);
  assert.ok(!new RegExp(["logi", "cle"].join(""), "i").test(stripRefTitles(js)), "the name appears only inside the two reference titles");
  for (const f of ["seo/tools.json", "CHANGELOG.md", "js/lib/fcs-gate.js", "js/lib/fcs-parser.js"]) assert.ok(!new RegExp(["logi", "cle"].join(""), "i").test(stripRefTitles(fs.readFileSync(path.join(ROOT, f), "utf8"))), f);
});
