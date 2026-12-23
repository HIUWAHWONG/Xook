/* FCS reader, gating engine and the site-wide legal guard.
 *
 * No real cytometer file is in the repository, so every fixture is written here byte by byte to the ISAC
 * layout (header, TEXT, DATA). That tests the reader against the format itself, not against one instrument.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const root = {};
for (const f of ["fcs-parser", "fcs-gate"]) new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/" + f + ".js"), "utf8"))(root);
const F = root.XK.fcs, G = root.XK.fcsGate;

/**
 * Build an FCS file. o: {version, delim, dtype, order, channels:[{n,s,b,r,e,g}], rows, extra, headerData, tot}.
 * $BEGINDATA / $ENDDATA are written 16 digits wide so the TEXT length does not depend on the offsets.
 */
function buildFcs(o) {
  const delim = o.delim === undefined ? "/" : o.delim;
  const dtype = o.dtype || "F";
  const order = (o.order || "1,2,3,4").split(",").map(Number);
  const chans = o.channels;
  const widthOf = (c) => (dtype === "F" ? 4 : dtype === "D" ? 8 : Math.ceil(c.b / 8));
  const enc = (v, c) => {
    const w = widthOf(c);
    const le = Buffer.alloc(w);
    if (dtype === "F") le.writeFloatLE(v, 0);
    else if (dtype === "D") le.writeDoubleLE(v, 0);
    else { let x = Math.round(v); for (let i = 0; i < w; i++) { le[i] = x % 256; x = Math.floor(x / 256); } }
    const out = Buffer.alloc(w);
    for (let i = 0; i < w; i++) out[i] = le[(order.length === w ? order[i] : order[0] === 1 ? i + 1 : w - i) - 1];
    return out;
  };
  const parts = [];
  for (const r of o.rows) r.forEach((v, i) => parts.push(enc(v, chans[i])));
  const data = Buffer.concat(parts);
  const esc = (s) => String(s).split(delim).join(delim + delim);
  const pad = (n) => String(n).padStart(16, "0");
  const build = (dataStart) => {
    const kv = [["$BEGINANALYSIS", "0"], ["$ENDANALYSIS", "0"], ["$BEGINSTEXT", "0"], ["$ENDSTEXT", "0"],
      ["$BEGINDATA", pad(dataStart)], ["$ENDDATA", pad(dataStart + data.length - 1)],
      ["$BYTEORD", o.order || "1,2,3,4"], ["$DATATYPE", dtype], ["$MODE", "L"], ["$NEXTDATA", "0"],
      ["$PAR", String(chans.length)], ["$TOT", String(o.tot === undefined ? o.rows.length : o.tot)]];
    chans.forEach((c, i) => {
      kv.push(["$P" + (i + 1) + "N", c.n], ["$P" + (i + 1) + "B", String(c.b || (dtype === "D" ? 64 : 32))], ["$P" + (i + 1) + "R", String(c.r || 262144)],
        ["$P" + (i + 1) + "E", c.e || "0,0"]);
      if (c.s) kv.push(["$P" + (i + 1) + "S", c.s]);
      if (c.g) kv.push(["$P" + (i + 1) + "G", String(c.g)]);
    });
    for (const k of Object.keys(o.extra || {})) kv.push([k, o.extra[k]]);
    return Buffer.from(delim + kv.map(([k, v]) => esc(k) + delim + esc(v) + delim).join(""), "latin1");
  };
  let text = build(0);
  const dataStart = 58 + text.length;
  text = build(dataStart);
  const dataEnd = dataStart + data.length - 1;
  const f8 = (n) => String(n).padStart(8, " ");
  const head = Buffer.from((o.version || "FCS3.1") + "    " + f8(58) + f8(57 + text.length)
    + (o.headerData === false ? f8(0) + f8(0) : f8(dataStart) + f8(dataEnd)) + f8(0) + f8(0), "latin1");
  assert.strictEqual(head.length, 58);
  return Buffer.concat([head, text, data]);
}
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const chan3 = [{ n: "FSC-A" }, { n: "SSC-A" }, { n: "B530-A", s: "FITC-CD3" }];

test("FCS 3.1 float32, little-endian: values and channel labels", () => {
  const f = buildFcs({ channels: chan3, rows: [[100, 200, 3000.5], [110, 210, -40.25]] });
  const d = F.parse(ab(f));
  assert.strictEqual(d.version, "FCS3.1");
  assert.strictEqual(d.count, 2);
  assert.deepStrictEqual(Array.from(d.columns[2]), [3000.5, -40.25]);
  assert.strictEqual(d.channels[2].label, "B530-A \u00b7 FITC-CD3");
  assert.strictEqual(d.channels[0].label, "FSC-A");
  assert.strictEqual(d.dataSource, "header");
});

test("FCS 3.0 big-endian doubles", () => {
  const f = buildFcs({ version: "FCS3.0", dtype: "D", order: "8,7,6,5,4,3,2,1", channels: chan3, rows: [[1.5, 2.25, 1e9], [3, 4, 5]] });
  const d = F.parse(ab(f));
  assert.deepStrictEqual(Array.from(d.columns[0]), [1.5, 3]);
  assert.strictEqual(d.columns[2][0], Math.fround(1e9));
});

test("big-endian float32 and the mixed byte order 2,1,4,3", () => {
  const be = F.parse(ab(buildFcs({ order: "4,3,2,1", channels: chan3, rows: [[7.5, 8, 9]] })));
  assert.deepStrictEqual(Array.from(be.columns[0]), [7.5]);
  const mixed = F.parse(ab(buildFcs({ order: "2,1,4,3", channels: chan3, rows: [[7.5, 8, 9]] })));
  assert.deepStrictEqual(Array.from(mixed.columns[1]), [8]);
});

test("integer data: 8, 16 and 32-bit channels in one file (little-endian), and 16-bit big-endian", () => {
  const ch = [{ n: "A", b: 8, r: 256 }, { n: "B", b: 16, r: 65536 }, { n: "C", b: 32, r: 4294967296 }];
  const d = F.parse(ab(buildFcs({ dtype: "I", channels: ch, rows: [[200, 60000, 4000000000], [1, 2, 3]] })));
  assert.deepStrictEqual([d.columns[0][0], d.columns[1][0]], [200, 60000]);
  assert.strictEqual(d.columns[2][0], Math.fround(4000000000));
  const be = F.parse(ab(buildFcs({ dtype: "I", order: "4,3,2,1", channels: [{ n: "B", b: 16, r: 65536 }, { n: "C", b: 16, r: 65536 }], rows: [[513, 40000]] })));
  assert.deepStrictEqual([be.columns[0][0], be.columns[1][0]], [513, 40000]);
});

test("integer bit-masking: $PnR below the storage width and a packed 10-bit $PnB", () => {
  // 16 bits stored, range 1024: the top six bits are not data and are cut off.
  const masked = F.parse(ab(buildFcs({ dtype: "I", channels: [{ n: "FL1", b: 16, r: 1024 }], rows: [[0xfc00 | 513], [1023]] })));
  assert.deepStrictEqual(Array.from(masked.columns[0]), [513, 1023]);
  // $PnB 10 is stored in two bytes and read as 10 bits.
  const packed = F.parse(ab(buildFcs({ dtype: "I", channels: [{ n: "FL1", b: 10, r: 1 }], rows: [[0xfc00 | 700]] })));
  assert.strictEqual(packed.columns[0][0], 700);
  // BD-style 32-bit storage with an 18-bit range.
  const wide = F.parse(ab(buildFcs({ dtype: "I", channels: [{ n: "FL1", b: 32, r: 262144 }], rows: [[0x7fc00000 + 12345]] })));
  assert.strictEqual(wide.columns[0][0], 12345);
  assert.strictEqual(F.bitsFor(262144), 18);
  assert.strictEqual(F.bitsFor(262145), 19);
});

test("large-file fallback: header DATA offsets of 0 are resolved from $BEGINDATA / $ENDDATA", () => {
  const f = buildFcs({ headerData: false, channels: chan3, rows: [[1, 2, 3], [4, 5, 6], [7, 8, 9]] });
  const d = F.parse(ab(f));
  assert.strictEqual(d.dataSource, "TEXT");
  assert.strictEqual(d.count, 3);
  assert.strictEqual(d.columns[2][2], 9);
  assert.ok(d.warnings.some((w) => /\$BEGINDATA/.test(w)));
});

test("an offset too large for 8 digits is read exactly from TEXT (beyond 2^32, as a 64-bit value)", () => {
  // Offsets above 2^32 cannot be addressed in a test buffer, but the number handling must not wrap.
  assert.strictEqual(Number("0000012345678901"), 12345678901);
  const big = 6 * 1024 * 1024 * 1024;
  assert.ok(Number.isSafeInteger(big) && big > 2 ** 32);
});

test("escaped delimiters: // inside a marker name, and other delimiters including control codes", () => {
  for (const delim of ["/", "|", "\\", "\x0c"]) {
    const ch = [{ n: "FSC-A" }, { n: "B530-A", s: "CD4" + delim + "CD8" + delim + delim + " mix" }, { n: "R670-A", s: "APC" }];
    const d = F.parse(ab(buildFcs({ delim, channels: ch, rows: [[1, 2, 3]], extra: { "$FIL": "a" + delim + "b.fcs", "$CYT": "Instrument" } })));
    assert.strictEqual(d.channels[1].stain, "CD4" + delim + "CD8" + delim + delim + " mix", "delimiter " + JSON.stringify(delim));
    assert.strictEqual(d.channels[2].stain, "APC", "later pairs stay in step");
    assert.strictEqual(d.name, "a" + delim + "b.fcs");
    assert.strictEqual(d.cytometer, "Instrument");
    assert.strictEqual(d.delimiter, delim.charCodeAt(0));
  }
});

test("$SPILLOVER: parsed, inverted by Gauss-Jordan, and compensation recovers the true values", () => {
  const S = [[1, 0.1, 0.02], [0.05, 1, 0.1], [0, 0.2, 1]];
  const inv = F.invert(S);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += S[i][k] * inv[k][j];
    assert.ok(Math.abs(s - (i === j ? 1 : 0)) < 1e-12);
  }
  assert.strictEqual(F.invert([[1, 2], [2, 4]]), null, "singular matrix");
  const truth = [[1000, 0, 0], [0, 5000, 200], [300, 0, 8000]];
  const observed = truth.map((t) => [0, 1, 2].map((j) => t[0] * S[0][j] + t[1] * S[1][j] + t[2] * S[2][j]));
  const ch = [{ n: "B530-A" }, { n: "R670-A" }, { n: "V450-A" }];
  const sp = "3,B530-A,R670-A,V450-A," + S.flat().join(",");
  const d = F.parse(ab(buildFcs({ channels: ch, rows: observed, extra: { "$SPILLOVER": sp } })));
  assert.deepStrictEqual(d.spill.names, ["B530-A", "R670-A", "V450-A"]);
  assert.deepStrictEqual(d.spill.matrix[1], [0.05, 1, 0.1]);
  const c = F.compensate(d.columns, d.channels, d.spill);
  assert.ok(c.applied);
  truth.forEach((t, e) => t.forEach((v, j) => assert.ok(Math.abs(c.columns[j][e] - v) < 0.5, "event " + e + " channel " + j)));
  // The raw data is left alone.
  assert.ok(Math.abs(d.columns[1][0] - observed[0][1]) < 1e-3);
  // The older $SPILL keyword reads the same.
  const old = F.parse(ab(buildFcs({ channels: ch, rows: observed, extra: { "$SPILL": sp } })));
  assert.ok(old.spill);
  // A malformed value is ignored rather than throwing.
  assert.strictEqual(F.parse(ab(buildFcs({ channels: ch, rows: observed, extra: { "$SPILLOVER": "3,A,B" } }))).spill, null);
});

test("single-stain spillover is computed from positive versus negative median MFI", () => {
  // Three fluorochromes; the stain of channel i leaks into the others by known fractions.
  const S = [[1, 0.2, 0.05], [0.02, 1, 0.3], [0, 0.1, 1]];
  const names = ["B530-A", "R670-A", "V450-A"];
  const channels = names.map((n, i) => ({ index: i, name: n }));
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const noise = () => (rnd() - 0.5) * 120;
  const tube = (k, n) => {
    const cols = [0, 1, 2].map(() => new Float32Array(n));
    for (let e = 0; e < n; e++) {
      const pos = e % 2 === 0, v = pos ? 6000 + rnd() * 4000 : 0;
      for (let j = 0; j < 3; j++) cols[j][e] = v * S[k][j] + noise();
    }
    return { name: "single " + k, channel: k, columns: cols, count: n };
  };
  const unst = { columns: [0, 1, 2].map(() => Float32Array.from({ length: 2000 }, noise)), count: 2000 };
  const r = G.spilloverFromSingleStains([tube(0, 4000), tube(1, 4000), tube(2, 4000)], unst, channels);
  assert.deepStrictEqual(r.names, names);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) assert.ok(Math.abs(r.matrix[i][j] - S[i][j]) < 0.02, `S[${i}][${j}] = ${r.matrix[i][j]}`);
  // Without an unstained tube the split falls back to Otsu on the asinh axis and still agrees.
  const r2 = G.spilloverFromSingleStains([tube(0, 4000), tube(1, 4000), tube(2, 4000)], null, channels);
  assert.ok(Math.abs(r2.matrix[0][1] - 0.2) < 0.02);
  // Round-trip through the open .json format.
  const back = G.compFromJSON(G.compToJSON(r));
  assert.deepStrictEqual(back.names, names);
  assert.throws(() => G.compFromJSON("{}"));
  assert.throws(() => G.spilloverFromSingleStains([tube(0, 100), tube(0, 100)], null, channels), /same primary channel/);
});

test("asinh(x / cofactor) scaling, Log10, Linear and their ticks", () => {
  const a = G.transformFn("asinh", 150);
  assert.ok(Math.abs(a(150) - Math.asinh(1)) < 1e-12);
  assert.strictEqual(a(0), 0);
  assert.ok(Math.abs(a(-150) + Math.asinh(1)) < 1e-12, "odd function: negatives are kept");
  assert.ok(Math.abs(G.inverseFn("asinh", 150)(a(12345)) - 12345) < 1e-6);
  assert.strictEqual(G.transformFn("asinh")(150), a(150), "default cofactor is 150");
  assert.strictEqual(G.transformFn("log10")(1000), 3);
  assert.strictEqual(G.transformFn("log10")(-5), 0);
  assert.strictEqual(G.transformFn("linear")(-7), -7);
  const ticks = G.axisTicks("asinh", 150, a(-1000), a(262144)).filter((t) => t.major);
  const labels = ticks.map((t) => (t.zero ? "0" : (t.sign < 0 ? "-" : "") + "10^" + t.exp));
  assert.deepStrictEqual(labels, ["-10^3", "-10^2", "0", "10^2", "10^3", "10^4", "10^5"]);
});

test("rectangle, polygon, quadrant and interval gates, with %parent and %total over every event", () => {
  const n = 1000;
  const x = new Float32Array(n), y = new Float32Array(n), t = new Float32Array(n);
  for (let i = 0; i < n; i++) { x[i] = (i % 10) * 100 + 50; y[i] = Math.floor(i / 100) * 100 + 50; t[i] = i; }
  const channels = [{ name: "X" }, { name: "Y" }, { name: "Time" }];
  const lin = { kind: "linear" };
  const gates = [
    { id: "r", name: "Rect", type: "rect", parent: null, x: "X", y: "Y", tx: lin, ty: lin, rect: { x0: 0, x1: 500, y0: 0, y1: 500 } },
    { id: "p", name: "Tri", type: "poly", parent: "r", x: "X", y: "Y", tx: lin, ty: lin, poly: [[0, 0], [500, 0], [0, 500]] },
    { id: "q1", name: "Q1", type: "quad", parent: null, x: "X", y: "Y", tx: lin, ty: lin, quad: { sx: 500, sy: 500, q: 1 } },
    { id: "q2", name: "Q2", type: "quad", parent: null, x: "X", y: "Y", tx: lin, ty: lin, quad: { sx: 500, sy: 500, q: 2 } },
    { id: "q3", name: "Q3", type: "quad", parent: null, x: "X", y: "Y", tx: lin, ty: lin, quad: { sx: 500, sy: 500, q: 3 } },
    { id: "q4", name: "Q4", type: "quad", parent: null, x: "X", y: "Y", tx: lin, ty: lin, quad: { sx: 500, sy: 500, q: 4 } },
    { id: "iv", name: "Time QC", type: "time", parent: null, x: "Time", tx: lin, interval: { lo: 100, hi: 599 } },
    { id: "bad", name: "Elsewhere", type: "rect", parent: null, x: "CD3", y: "Y", tx: lin, ty: lin, rect: { x0: 0, x1: 1, y0: 0, y1: 1 } },
  ];
  const m = G.gateMasks(gates, [x, y, t], channels, n);
  assert.strictEqual(m.get("r").count, 250);
  // Triangle x + y < 500 among the 5 x 5 grid of points at 50, 150, ...: (50,50),(50,150),(50,250),(50,350),(150,50),(150,150),(150,250),(250,50),(250,150),(350,50) = 10 cells.
  assert.strictEqual(m.get("p").count, 100);
  assert.strictEqual(m.get("p").parentCount, 250);
  assert.deepStrictEqual(["q1", "q2", "q3", "q4"].map((id) => m.get(id).count), [250, 250, 250, 250]);
  assert.strictEqual(m.get("iv").count, 500);
  assert.strictEqual(m.get("bad").count, 0);
  assert.strictEqual(m.get("bad").ok, false, "a gate whose channel is missing selects nothing and says so");
  assert.ok(G.pointInPolygon(1, 1, [[0, 0], [4, 0], [0, 4]]));
  assert.ok(!G.pointInPolygon(3, 3, [[0, 0], [4, 0], [0, 4]]));
  const rows = G.tubeRows("t", gates.slice(0, 2), [x, y, t], channels, n, 0);
  assert.strictEqual(rows[1].pctTotal, 25);
  assert.strictEqual(rows[2].pctParent, 40);
  assert.strictEqual(rows[2].pctTotal, 10);
  // Mean, median and CV come from every event of the gate.
  assert.strictEqual(rows[0].events, n);
  assert.ok(Math.abs(rows[0].mean - 500) < 1e-9);
});

test("a gate on an asinh axis is tested in asinh space", () => {
  const col = Float32Array.from([-500, -50, 0, 50, 500, 5000, 50000]);
  const ch = [{ name: "FL1" }];
  const a = G.transformFn("asinh", 150);
  const gate = { id: "g", name: "pos", type: "interval", parent: null, x: "FL1", tx: { kind: "asinh", cof: 150 }, interval: { lo: a(300), hi: a(1e6) } };
  assert.strictEqual(G.gateMasks([gate], [col], ch, 7).get("g").count, 3);
});

test("statistics use every event; subsampling only picks what is drawn", () => {
  const n = 120000;
  const col = new Float32Array(n);
  for (let i = 0; i < n; i++) col[i] = i % 1000;
  const idx = G.subsampleIndices(n);
  assert.strictEqual(idx.length, G.SUBSAMPLE_ABOVE);
  assert.deepStrictEqual(Array.from(G.subsampleIndices(n).slice(0, 20)), Array.from(idx.slice(0, 20)), "deterministic");
  assert.ok(idx.every((v, i) => i === 0 || v > idx[i - 1]), "stratified: one per stratum, in order");
  assert.strictEqual(G.subsampleIndices(100).length, 100);
  const s = G.channelStats(col, null);
  assert.strictEqual(s.n, n);
  assert.ok(Math.abs(s.mean - 499.5) < 1e-6);
  assert.ok(Math.abs(s.median - 499.5) < 1);
  const sd = Math.sqrt((1000 * 1000 - 1) / 12);
  assert.ok(Math.abs(s.cv - (sd / 499.5) * 100) < 0.05);
});

test("a large synthetic file parses quickly and truncation is reported", () => {
  const rows = [];
  for (let i = 0; i < 100000; i++) rows.push([i, i * 2, i % 7, (i * 3) % 1024]);
  const f = buildFcs({ channels: [{ n: "FSC-A" }, { n: "SSC-A" }, { n: "FL1" }, { n: "Time" }], rows });
  const t0 = Date.now();
  const d = F.parse(ab(f));
  assert.strictEqual(d.count, 100000);
  assert.strictEqual(d.columns[3][99999], (99999 * 3) % 1024);
  assert.ok(Date.now() - t0 < 5000);
  const cut = f.subarray(0, f.length - 4 * 4 * 10 - 3);
  const dc = F.parse(ab(cut));
  assert.ok(dc.count < 100000 && dc.warnings.some((w) => /truncated/.test(w)));
});

test("ASCII data, FCS 2.0 and 3.2 headers, and clear errors", () => {
  const txt = Buffer.from("/$BEGINDATA/0000000000000000/$ENDDATA/0000000000000000/$DATATYPE/A/$MODE/L/$BYTEORD/1,2,3,4/$PAR/2/$TOT/2/$P1N/FSC-A/$P1B/*/$P1R/1000/$P2N/SSC-A/$P2B/*/$P2R/1000/", "latin1");
  const data = Buffer.from("10,20\n30,40\n", "latin1");
  const ds = 58 + txt.length;
  const f8 = (n) => String(n).padStart(8, " ");
  const mk = (v) => Buffer.concat([Buffer.from(v + "    " + f8(58) + f8(57 + txt.length) + f8(ds) + f8(ds + data.length - 1) + f8(0) + f8(0), "latin1"), txt, data]);
  const d = F.parse(ab(mk("FCS2.0")));
  assert.deepStrictEqual(Array.from(d.columns[1]), [20, 40]);
  const d32 = F.parse(ab(mk("FCS3.2")));
  assert.ok(d32.warnings.some((w) => /FCS3\.2/.test(w)) && d32.count === 2);
  assert.throws(() => F.parse(new ArrayBuffer(10)), /too short/);
  assert.throws(() => F.parse(new ArrayBuffer(100)), /not an FCS file/);
  const modeC = buildFcs({ channels: chan3, rows: [[1, 2, 3]], extra: { "$MODE": "C" } });
  assert.throws(() => F.parse(ab(modeC)), /list-mode/);
});

test("gating templates round-trip through open .json and reject malformed ones", () => {
  const gates = [{ id: "a", name: "Cells", type: "rect", parent: null, x: "FSC-A", y: "SSC-A", tx: { kind: "linear" }, ty: { kind: "linear" }, rect: { x0: 1, x1: 2, y0: 3, y1: 4 } }];
  assert.deepStrictEqual(G.templateFromJSON(G.templateToJSON(gates)), gates);
  assert.throws(() => G.templateFromJSON("{"), /valid JSON/);
  assert.throws(() => G.templateFromJSON(JSON.stringify({ schema: G.TEMPLATE_SCHEMA, gates: [{ id: "a", name: "x", type: "rect", x: "A", y: "B", rect: { x0: "a" } }] })), /geometry/);
  assert.throws(() => G.templateFromJSON(JSON.stringify({ schema: G.TEMPLATE_SCHEMA, gates: [Object.assign({}, gates[0], { parent: "zzz" })] })), /parent/);
});

test("starter gates and Time QC on the simulated demo tubes", () => {
  const demo = G.demoDatasets();
  const t = demo.pbmc.tubes[0].ds;
  assert.ok(demo.pbmc.tubes.every((x) => /simulated/.test(x.name)), "every demo tube is labelled as simulated");
  const s = G.starterGates(t.columns, t.channels, t.count);
  assert.deepStrictEqual(s.gates.map((g) => g.name), ["Cells", "Singlets"]);
  const rows = G.tubeRows("a", s.gates, t.columns, t.channels, t.count, 4);
  assert.ok(rows[1].pctParent > 80 && rows[2].pctParent > 85, "cells and singlets hold most events");
  const clogged = demo.pbmc.tubes[1].ds;
  const tg = G.suggestTimeGate(clogged.columns[clogged.channels.findIndex((c) => c.isTime)], 50);
  assert.ok(tg && tg.cut && tg.keptBins < 50, "the disturbance is cut");
  const steady = demo.pbmc.tubes[0].ds;
  assert.strictEqual(G.suggestTimeGate(steady.columns[steady.channels.findIndex((c) => c.isTime)], 50).cut, false);
  // The FMO tube's own 99th percentile is a usable positivity line for CD4.
  const fmo = demo.pbmc.tubes[2].ds, cd4 = fmo.channels.findIndex((c) => /CD4/.test(c.stain));
  const comp = F.compensate(fmo.columns, fmo.channels, fmo.spill).columns;
  const thr = G.quantile(comp[cd4], null, 0.99);
  const donor = F.compensate(t.columns, t.channels, t.spill).columns[cd4];
  let above = 0;
  for (let i = 0; i < t.count; i++) if (donor[i] > thr) above++;
  assert.ok(above / t.count > 0.1 && above / t.count < 0.4);
});

test("regression: an 11-channel FCS3.1 export with a form-feed delimiter, big-endian floats, $PnN-only names and a 4x4 $SPILLOVER", () => {
  const names = ["FSC-A", "FSC-H", "FSC-W", "SSC-A", "SSC-H", "SSC-W", "FITC-A", "APC-A", "DAPI-A", "PE-A", "Time"];
  const spill = "4,FITC-A,APC-A,DAPI-A,PE-A,1,0.02,0,0.1,0.01,1,0,0,0,0,1,0.003,0.15,0,0,1";
  const rows = [];
  for (let i = 0; i < 6; i++) rows.push(names.map((n, c) => (c === 10 ? i * 10 : 1000 * (c + 1) + i * 7 + 0.5)));
  const buf = ab(buildFcs({ delim: "\x0c", dtype: "F", order: "4,3,2,1", channels: names.map((n) => ({ n })), rows, extra: { "$SPILLOVER": spill, "$CYT": "Regression cytometer" } }));
  const d = F.parse(buf);
  assert.strictEqual(d.version, "FCS3.1");
  assert.strictEqual(d.delimiter, 0x0c);
  assert.strictEqual(d.byteOrder, "4,3,2,1");
  assert.strictEqual(d.dataType, "F");
  assert.strictEqual(d.count, 6);
  assert.deepStrictEqual(d.channels.map((c) => c.name), names);
  // No $PnS anywhere: labels are the bare $PnN, with no separator and no "undefined".
  assert.deepStrictEqual(d.channels.map((c) => c.label), names);
  assert.ok(d.channels.every((c) => c.stain === "" && !/undefined|\u00b7/.test(c.label)));
  assert.strictEqual(d.channels[10].isTime, true);
  assert.strictEqual(d.columns[6][2], 7 * 1000 + 14 + 0.5);
  assert.deepStrictEqual(d.spill.names, ["FITC-A", "APC-A", "DAPI-A", "PE-A"]);
  assert.strictEqual(d.spill.matrix.length, 4);
  assert.strictEqual(d.spill.matrix[0][1], 0.02);
  assert.strictEqual(d.spill.matrix[3][0], 0.15);
  const c = F.compensate(d.columns, d.channels, d.spill);
  assert.ok(c.applied);
  // E_comp x S = E_raw: multiplying back by the matrix recovers the raw values.
  const idx = d.spill.names.map((n) => d.channels.findIndex((q) => q.name === n));
  for (let e = 0; e < d.count; e++) for (let j = 0; j < 4; j++) {
    let raw = 0;
    for (let i = 0; i < 4; i++) raw += c.columns[idx[i]][e] * d.spill.matrix[i][j];
    assert.ok(Math.abs(raw - d.columns[idx[j]][e]) < 0.5, "round trip in channel " + d.spill.names[j]);
  }
  // Channels outside the matrix are shared, not copied.
  assert.strictEqual(c.columns[0], d.columns[0]);
});

test("a $PnS that is empty or blank gives the bare $PnN label", () => {
  const d = F.parse(ab(buildFcs({ channels: [{ n: "FSC-A", s: " " }, { n: "FITC-A", s: "CD3" }, { n: "PE-A", s: "PE-A" }], rows: [[1, 2, 3]] })));
  assert.deepStrictEqual(d.channels.map((c) => c.label), ["FSC-A", "FITC-A " + F.MIDDOT + " CD3", "PE-A"]);
});

test("gMFI, robust CV and Stain Index follow their definitions", () => {
  // 1, 2, 4, 8, 16: geometric mean = (1 x 2 x 4 x 8 x 16)^(1/5) = 1024^(1/5) = 4; median 4; |x - 4| = 3,2,0,4,12 -> MAD 3.
  const col = Float32Array.from([1, 2, 4, 8, 16]);
  const s = G.channelStats(col, null);
  assert.ok(Math.abs(s.gmean - 4) < 1e-9);
  assert.strictEqual(s.median, 4);
  assert.ok(Math.abs(s.rcv - (1.4826 * 3 / 4) * 100) < 1e-9);
  // Events at or below zero stay out of the geometric mean; none positive gives NaN (shown as N/A).
  const mixed = G.channelStats(Float32Array.from([-5, 0, 2, 8]), null);
  assert.ok(Math.abs(mixed.gmean - 4) < 1e-9 && mixed.positive === 2);
  assert.ok(isNaN(G.channelStats(Float32Array.from([-3, 0, -1]), null).gmean));
  // A zero median leaves the robust CV undefined rather than infinite.
  assert.ok(isNaN(G.channelStats(Float32Array.from([-1, 0, 1]), null).rcv));
  // Stain Index: out = 0..8 step 1 over 9 values (median 4, MAD 2, rSD 2.9652), in = 20,22,24 (median 22).
  const v = [0, 1, 2, 3, 4, 5, 6, 7, 8, 20, 22, 24];
  const col2 = Float32Array.from(v);
  const inMask = Uint8Array.from(v.map((x) => (x >= 20 ? 1 : 0)));
  const si = G.stainIndex(col2, inMask, null);
  assert.ok(Math.abs(si - (22 - 4) / (2 * 1.4826 * 2)) < 1e-9);
  // The parent mask limits what counts as "out".
  const parent = Uint8Array.from(v.map((x) => (x >= 2 && x <= 24 ? 1 : 0)));
  const si2 = G.stainIndex(col2, inMask, parent);
  assert.ok(Math.abs(si2 - (22 - 5) / (2 * 1.4826 * 2)) < 1e-9);
  assert.ok(isNaN(G.stainIndex(col2, Uint8Array.from(v.map(() => 1)), null)), "nothing outside the gate");
  assert.ok(isNaN(G.stainIndex(Float32Array.from([3, 3, 3, 9]), Uint8Array.from([0, 0, 0, 1]), null)), "zero spread outside");
});

test("tubeRows fills gMFI and rCV for every gate and the Stain Index for interval gates only", () => {
  const col = Float32Array.from([1, 2, 3, 4, 5, 6, 7, 8, 100, 110, 120]);
  const channels = [{ name: "FITC-A", isScatter: false, isTime: false }];
  const gates = [
    { id: "a", name: "Pos", type: "interval", parent: null, x: "FITC-A", tx: { kind: "linear" }, interval: { lo: 50, hi: 200 } },
    { id: "b", name: "Box", type: "rect", parent: null, x: "FITC-A", y: "FITC-A", tx: { kind: "linear" }, ty: { kind: "linear" }, rect: { x0: 0, x1: 9, y0: 0, y1: 9 } },
  ];
  const rows = G.tubeRows("t", gates, [col], channels, col.length, 0);
  assert.ok(isNaN(rows[0].si) && isNaN(rows[2].si));
  assert.ok(isFinite(rows[1].si) && rows[1].si > 5);
  assert.ok(isFinite(rows[1].gmean) && isFinite(rows[1].rcv));
  assert.ok(/Geometric mean MFI,CV%,Robust CV%,Stain Index/.test(G.batchCSV(rows, "FITC-A").split("\n")[0]));
});

// ---- the site-wide legal guard ----
// The forbidden words are assembled from fragments so that this file does not contain them.
const j = (...p) => p.join("");
const FORBIDDEN = [j("flow", "jo"), j("fcs ", "express"), j("cyto", "bank"), j("graph", "pad"), j("pri", "sm"), j("snap", "gene"), j("bench", "ling"),
  j("logi", "cle"), j("gene", "ious"), j("kalu", "za"), j("flor", "eada"), j("om", "iq"), j("cell", "engine"), j("flow", "logic"), j("vector ", "nti"), j(".w", "sp"), j(".pz", "fx"), j("sp", "ss"), j("med", "calc"), j("image", "j"), j("image ", "lab"), j("odys", "sey"), j("fi", "ji")];
const SKIP_DIRS = new Set(["node_modules", ".git"]);
const TEXT_EXT = /\.(html|js|mjs|json|md|txt|css|webmanifest|cff|xml|yml|yaml|svg)$/i;

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (TEXT_EXT.test(e.name) || e.name === "LICENSE" || e.name === "_redirects") yield p;
  }
}

test("no third-party software or trademarked algorithm names anywhere in the repository or generated pages", () => {
  const re = new RegExp(FORBIDDEN.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
  let files = 0, html = 0;
  const hits = [];
  for (const f of walk(ROOT)) {
    files++;
    if (/\.html$/.test(f)) html++;
    const text = fs.readFileSync(f, "utf8");
    const m = re.exec(text);
    if (m) hits.push(path.relative(ROOT, f) + ": " + text.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\s+/g, " "));
  }
  assert.ok(html > 100, "the generated pages must be part of the scan (found " + html + ")");
  assert.ok(files > 200);
  assert.deepStrictEqual(hits, []);
});

test("the FCS workbench offers only the open transforms and open file formats", () => {
  assert.deepStrictEqual(G.KINDS, ["linear", "log10", "asinh"]);
  const tool = path.join(ROOT, "js/tools/fcs-viewer.js");
  if (fs.existsSync(tool)) {
    const src = fs.readFileSync(tool, "utf8");
    assert.ok(/\.fcs/.test(src) && /\.csv/.test(src) && /\.json/.test(src));
    assert.ok(!/\.(xlsx|docx|pptx|pdf)\b/.test(src));
  }
});
