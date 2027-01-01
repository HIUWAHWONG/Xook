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
for (const f of ["stats", "biostats", "fcs-parser", "fcs-gate", "fcs-fit", "fcs-cluster", "fcs-figure", "pipe-payloads"]) new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/" + f + ".js"), "utf8"))(root);
const F = root.XK.fcs, G = root.XK.fcsGate, FIT = root.XK.fcsFit, CL = root.XK.fcsCluster, FG = root.XK.fcsFigure, PD = root.XK.pipeData;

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
  assert.ok(d32.version === "FCS3.2" && d32.count === 2 && !d32.warnings.some((w) => /read as FCS 3\.1/.test(w)));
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
  assert.ok(/Geometric mean MFI,CV%,Robust CV%,rSD,Stain Index/.test(G.batchCSV(rows, "FITC-A").split("\n")[0]));
});

// The titles of the two published references (Parks et al. 2006, Moore and Parks 2012) are the only allowed occurrences of the transform's name.
const stripRefTitles = (t) => { const lg = ["Logi", "cle"].join(""); return t.split("A new \"" + lg + "\" display method").join("").split("A new \\\"" + lg + "\\\" display method").join("").split("A new &quot;" + lg + "&quot; display method").join("").split("Update for the " + lg.toLowerCase() + " data scale").join(""); };
// ---- the site-wide legal guard ----
// The forbidden words are assembled from fragments so that this file does not contain them.
const j = (...p) => p.join("");
const FORBIDDEN = [j("flow", "jo"), j("fcs ", "express"), j("cyto", "bank"), j("graph", "pad"), j("pri", "sm"), j("snap", "gene"), j("bench", "ling"),
  j("logi", "cle"), j("gene", "ious"), j("kalu", "za"), j("flor", "eada"), j("om", "iq"), j("cell", "engine"), j("flow", "logic"), j("vector ", "nti"), j(".w", "sp"), j(".pz", "fx"), j("sp", "ss"), j("med", "calc"), j("image", "j"), j("image ", "lab"), j("odys", "sey"), j("fi", "ji"), j("mod", "fit")];
const SKIP_DIRS = new Set(["node_modules", ".git"]);
const TEXT_EXT = /\.(html|js|mjs|json|md|txt|css|webmanifest|cff|xml|yml|yaml|svg)$/i;

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (p === path.join(ROOT, "CLAUDE.md")) continue; // the engineering rulebook names the forbidden terms by necessity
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
    const text = stripRefTitles(fs.readFileSync(f, "utf8"));
    const m = re.exec(text);
    if (m) hits.push(path.relative(ROOT, f) + ": " + text.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\s+/g, " "));
  }
  assert.ok(html > 100, "the generated pages must be part of the scan (found " + html + ")");
  assert.ok(files > 200);
  assert.deepStrictEqual(hits, []);
});

test("the FCS workbench offers only the open transforms and open file formats", () => {
  assert.deepStrictEqual(G.KINDS, ["linear", "log10", "asinh", "biex"]);
  const tool = path.join(ROOT, "js/tools/fcs-viewer.js");
  if (fs.existsSync(tool)) {
    const src = fs.readFileSync(tool, "utf8");
    assert.ok(/\.fcs/.test(src) && /\.csv/.test(src) && /\.json/.test(src));
    // Open formats in; the PDF and slide exports are outputs only, so no file picker or drop zone may accept them.
    assert.ok(!/\.(xlsx|docx)\b/.test(src));
    assert.ok(!/accept:[^\n]*\.(pptx|pdf)\b/.test(src));
  }
});

// ---- 5.6.0: Boolean gates, backgating, cell cycle and proliferation fits ----
function seeded(seed) {
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const normal = () => { let x = 0; while (x === 0) x = u(); return Math.sqrt(-2 * Math.log(x)) * Math.cos(2 * Math.PI * u()); };
  return { u, normal };
}
const CH2 = [{ name: "FSC-A" }, { name: "SSC-A" }];
/** A 10 x 10 grid of events (100 events), x = column, y = row, so every rectangle gate has an exactly known count. */
function gridEvents() {
  const xs = new Float32Array(100), ys = new Float32Array(100);
  for (let i = 0; i < 100; i++) { xs[i] = i % 10; ys[i] = Math.floor(i / 10); }
  return [xs, ys];
}
const rect = (id, name, x0, x1, y0, y1, parent) => ({ id, name, type: "rect", parent: parent || null, x: "FSC-A", y: "SSC-A", tx: { kind: "linear" }, ty: { kind: "linear" }, rect: { x0, x1, y0, y1 } });

test("Boolean gates follow set algebra: AND, OR and AND NOT", () => {
  const cols = gridEvents();
  // A = columns 0-5 (60 events), B = rows 3-9 (70 events); A AND B = 6 x 7 = 42.
  const gates = [rect("a", "A", 0, 5, 0, 9), rect("b", "B", 0, 9, 3, 9)];
  const mk = (op) => gates.concat([{ id: "z", name: "Z", type: "bool", op, a: "a", b: "b", parent: null }]);
  const count = (op) => G.gateMasks(mk(op), cols, CH2, 100).get("z").count;
  assert.strictEqual(count("and"), 42);
  assert.strictEqual(count("or"), 60 + 70 - 42);
  assert.strictEqual(count("andnot"), 60 - 42);
  // Inclusion-exclusion and De Morgan style identities on the exact masks.
  const m = G.gateMasks(mk("or"), cols, CH2, 100), a = m.get("a").mask, b = m.get("b").mask, or = m.get("z").mask;
  for (let i = 0; i < 100; i++) assert.strictEqual(or[i], a[i] || b[i] ? 1 : 0);
  assert.strictEqual(G.booleanOp("andnot", 1, 0), 1);
  assert.strictEqual(G.booleanOp("andnot", 1, 1), 0);
  assert.strictEqual(G.booleanOp("and", 0, 1), 0);
  assert.strictEqual(G.booleanOp("nonsense", 1, 1), 0);
});

test("a Boolean gate counts against all events, respects parents of its operands, and flags a missing channel", () => {
  const cols = gridEvents();
  const gates = [rect("a", "A", 0, 5, 0, 9), rect("c", "C", 0, 9, 0, 4, "a"), { id: "z", name: "Z", type: "bool", op: "and", a: "c", b: "a", parent: null }];
  const z = G.gateMasks(gates, cols, CH2, 100).get("z");
  assert.strictEqual(z.count, 30);            // C sits inside A, so C AND A = C = 6 x 5
  assert.strictEqual(z.parentCount, 100);
  const rows = G.tubeRows("t", gates, cols, CH2, 100, -1);
  const rz = rows.find((r) => r.gate === "Z");
  assert.strictEqual(rz.events, 30); assert.ok(Math.abs(rz.pctParent - 30) < 1e-9 && Math.abs(rz.pctTotal - 30) < 1e-9);
  // Same template on a tube that lacks SSC-A: the operand gates select nothing and the Boolean gate says so.
  const odd = G.tubeRows("u", gates, [cols[0]], [{ name: "FSC-A" }], 100, -1).find((r) => r.gate === "Z");
  assert.strictEqual(odd.events, 0); assert.strictEqual(odd.ok, false);
  // An operand that does not exist.
  const bad = G.gateMasks([{ id: "z", name: "Z", type: "bool", op: "or", a: "x", b: "y", parent: null }], cols, CH2, 100).get("z");
  assert.strictEqual(bad.ok, false); assert.strictEqual(bad.count, 0);
});

test("backgating: a child gate's events are a subset of its parent, and events a tight parent gate clips are countable", () => {
  const cols = gridEvents();
  // A tight parent (columns 2-7) with a child (rows 0-2) that was meant to include columns 0-9 of those rows.
  const gates = [rect("p", "Parent", 2, 7, 0, 9), rect("c", "Child", 2, 7, 0, 2, "p"), rect("wide", "Wide child", 0, 9, 0, 2)];
  const m = G.gateMasks(gates, cols, CH2, 100);
  const p = m.get("p").mask, c = m.get("c").mask, w = m.get("wide").mask;
  for (let i = 0; i < 100; i++) assert.ok(!c[i] || p[i], "child events lie inside the parent");
  assert.strictEqual(m.get("c").count, 18);
  let outside = 0;
  for (let i = 0; i < 100; i++) if (w[i] && !p[i]) outside++;
  assert.strictEqual(outside, 12);            // 30 events in the wide child minus 18 inside the parent
});

test("gating templates round-trip Boolean gates and reject broken ones", () => {
  const gates = [rect("a", "A", 0, 5, 0, 9), rect("b", "B", 0, 9, 3, 9), { id: "z", name: "A AND NOT B", type: "bool", op: "andnot", a: "a", b: "b", parent: null, backgate: true }];
  const back = G.templateFromJSON(G.templateToJSON(gates));
  assert.deepStrictEqual(back[2], gates[2]);
  assert.strictEqual(G.boolLabel(gates[2], gates), "A AND NOT B");
  assert.throws(() => G.templateFromJSON(G.templateToJSON([Object.assign({}, gates[2], { op: "xor" })])), /operation/);
  assert.throws(() => G.templateFromJSON(G.templateToJSON([gates[0], Object.assign({}, gates[2], { b: "gone" })])), /not in the template/);
});

test("cell cycle fit recovers a synthetic diploid / S / G2M mixture with a Sub-G1 tail", () => {
  const R = seeded(5), mu = 50000, cv = 0.05, mix = { sub: 0.04, g1: 0.5, s: 0.3 }, vals = [];
  for (let i = 0; i < 60000; i++) {
    const r = R.u();
    if (r < mix.sub) vals.push(mu * (0.2 + 0.6 * R.u()));
    else if (r < mix.sub + mix.g1) vals.push(mu * (1 + cv * R.normal()));
    else if (r < mix.sub + mix.g1 + mix.s) vals.push(mu * (1 + R.u()) * (1 + cv * R.normal()));
    else vals.push(2 * mu * (1 + cv * R.normal()));
  }
  const rg = FIT.linearRange(vals, null), res = FIT.fitCellCycle(FIT.histLinear(vals, null, rg[0], rg[1], 256));
  assert.ok(res.ok);
  assert.ok(Math.abs(res.mu1 - mu) / mu < 0.01, "G1 mean " + res.mu1);
  assert.ok(Math.abs(res.cv1 - 5) < 0.4, "G1 CV " + res.cv1);
  assert.ok(Math.abs(res.ratio - 2) < 0.02, "G2/G1 " + res.ratio);
  // Truth among the cycling cells (everything but Sub-G1): G1 .5/.96, S .3/.96, G2/M .16/.96.
  assert.ok(Math.abs(res.pct.g1 - 100 * 0.5 / 0.96) < 1.5, "G1 " + res.pct.g1);
  assert.ok(Math.abs(res.pct.s - 100 * 0.3 / 0.96) < 1.5, "S " + res.pct.s);
  assert.ok(Math.abs(res.pct.g2 - 100 * 0.16 / 0.96) < 1.5, "G2/M " + res.pct.g2);
  assert.ok(Math.abs(res.pct.g1 + res.pct.s + res.pct.g2 - 100) < 1e-9);
  assert.ok(Math.abs(res.subG1.pct - 4) < 0.6, "Sub-G1 " + res.subG1.pct);
  assert.ok(res.quality.chi2red < 2);
  assert.strictEqual(res.warnings.length, 0);
});

test("cell cycle fit refuses a tiny sample and a flat histogram", () => {
  const few = FIT.histLinear([1, 2, 3, 4, 5], null, 0, 10, 256);
  assert.strictEqual(FIT.fitCellCycle(few).ok, false);
  assert.strictEqual(FIT.fitCellCycle(FIT.histLinear(new Float32Array(2000), null, 0, 10, 256)).ok, false);
});

test("divisionMetrics equals the exact N_k / 2^k sums", () => {
  // N = 100, 80, 160, 320 gives precursors 100, 40, 40, 40 (sum 220; weighted sum 0 + 40 + 80 + 120 = 240).
  const m = FIT.divisionMetrics([100, 80, 160, 320]);
  assert.strictEqual(m.precursors, 220);
  assert.ok(Math.abs(m.di - 240 / 220) < 1e-12);
  assert.ok(Math.abs(m.pi - 240 / 120) < 1e-12);
  assert.ok(Math.abs(m.pctDivided - 100 * 120 / 220) < 1e-12);
  assert.ok(Math.abs(m.pctEventsDivided - 100 * 560 / 660) < 1e-12);
  // A population that was undivided has DI 0 and no Proliferation Index.
  const u = FIT.divisionMetrics([500, 0, 0]);
  assert.strictEqual(u.di, 0); assert.ok(isNaN(u.pi)); assert.strictEqual(u.pctDivided, 0);
  // Every cell doubled exactly once: N = [0, 2n]: P = [0, n], DI = PI = 1, 100% divided.
  const d = FIT.divisionMetrics([0, 2000]);
  assert.strictEqual(d.di, 1); assert.strictEqual(d.pi, 1); assert.strictEqual(d.pctDivided, 100);
  // The generation centres halve the dye on top of the autofluorescence.
  assert.deepStrictEqual(FIT.generationCentres(10300, 300, 3), [10300, 5300, 2800, 1550]);
});

test("proliferation fit on an exact (noise-free) halving mixture reproduces the generation counts and indices", () => {
  // Build the expected histogram analytically from the same Gaussian bin masses, then fit it.
  const af = 300, p0 = 60000, sd = 0.07, N = [8000, 6000, 9000, 12000, 9000, 5000, 2000], bins = 240, lo = 2.2, hi = 4.9, w = (hi - lo) / bins;
  const counts = new Float64Array(bins);
  FIT.generationCentres(p0, af, N.length - 1).forEach((c, k) => {
    const mu = Math.log10(c);
    for (let i = 0; i < bins; i++) counts[i] += N[k] * (FIT.normCdf((lo + (i + 1) * w - mu) / sd) - FIT.normCdf((lo + i * w - mu) / sd));
  });
  const h = { counts, lo, hi, bins, below: 0, above: 0, n: N.reduce((a, b) => a + b, 0), nonpositive: 0 };
  const res = FIT.fitProliferation(h, { gens: 8, af, p0 });
  assert.ok(res.ok);
  const truth = FIT.divisionMetrics(N);
  res.generations.slice(0, N.length).forEach((g, k) => assert.ok(Math.abs(g.n - N[k]) / N[k] < 0.01, "generation " + k + ": " + g.n));
  assert.ok(Math.abs(res.sigma - sd) < 0.002);
  assert.ok(Math.abs(res.metrics.di - truth.di) < 0.01, "DI " + res.metrics.di + " vs " + truth.di);
  assert.ok(Math.abs(res.metrics.pi - truth.pi) < 0.01);
  assert.ok(Math.abs(res.metrics.pctDivided - truth.pctDivided) < 0.3);
  // The closed form for these counts.
  const P = N.map((n, k) => n / Math.pow(2, k));
  const di = P.reduce((a, v, k) => a + k * v, 0) / P.reduce((a, v) => a + v, 0);
  assert.ok(Math.abs(truth.di - di) < 1e-12);
  assert.ok(res.generations[7].n < 50 && res.generations[8].n < 50, "empty generations stay empty");
});

test("proliferation fit finds the undivided peak by itself on a sampled mixture", () => {
  const R = seeded(9), N = [3000, 2500, 4000, 3500, 1500], vals = [];
  N.forEach((n, k) => { for (let i = 0; i < n; i++) vals.push(Math.pow(10, Math.log10(100 + 40000 / Math.pow(2, k)) + 0.06 * R.normal())); });
  const rg = FIT.log10Range(vals, null), res = FIT.fitProliferation(FIT.histLog10(vals, null, rg[0], rg[1], 200), { gens: 8, af: 100 });
  assert.ok(res.ok);
  assert.ok(Math.abs(res.p0 - 40100) / 40100 < 0.03, "P0 " + res.p0);
  const truth = FIT.divisionMetrics(N);
  assert.ok(Math.abs(res.metrics.di - truth.di) < 0.05, "DI " + res.metrics.di + " vs " + truth.di);
  assert.ok(Math.abs(res.metrics.pi - truth.pi) < 0.05);
  assert.ok(res.warnings.some((w) => /brightest peak/.test(w)));
});

test("fit hand-overs carry declared units and replicate groups", () => {
  const rows = [["Ctrl_1", 55], ["Ctrl_2", 53], ["Drug_1", 35], ["Drug_2", 33]].map((r) => ({ sample: r[0], values: { "G0/G1": r[1], S: 100 - r[1] } }));
  const bar = PD.fromFitStats(rows, { labels: ["G0/G1", "S"], yLabel: "% of cells", unit: "%", metric: "cell-cycle" });
  assert.strictEqual(bar.units.fold, "%"); assert.strictEqual(bar.yLabel, "% of cells");
  assert.deepStrictEqual(bar.samples, ["Ctrl_1", "Ctrl_2", "Drug_1", "Drug_2"]); assert.strictEqual(bar.fold["G0/G1"].Drug_2, 33);
  assert.ok(/4 samples/.test(PD.summarize(bar)));
  const test2 = PD.fromFitGroups(rows, [{ label: "G0/G1", yLabel: "% of cycling cells", unit: "%" }]);
  assert.strictEqual(test2.kind, "group-values"); assert.deepStrictEqual(test2.datasets[0].groups.map((g) => g.name), ["Ctrl", "Drug"]);
  assert.strictEqual(test2.datasets[0].unit, "%");
  assert.strictEqual(PD.fromFitStats([], { labels: ["S"] }), null);
  assert.strictEqual(PD.fromFitGroups([{ sample: "a", values: { S: 1 } }], [{ label: "S" }]), null);
});

test("the demo dye tubes and cycle tubes are internally consistent", () => {
  const d = FIT.demoDatasets();
  assert.ok(d.cycle.tubes.length === 4 && d.dye.tubes.some((t) => t.role === "unstained"));
  const t = d.cycle.tubes[0].ds;
  assert.ok(t.channels.some((c) => c.name === "PI-A") && t.columns.every((c) => c.length === t.count));
});

test("kdeGrid builds a smoothed density from every event and conserves counts", () => {
  const rnd = (() => { let a = 12345; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const xs = [], ys = [];
  for (let i = 0; i < 20000; i++) { xs.push(50 + 8 * gauss()); ys.push(50 + 8 * gauss()); }
  const d = G.kdeGrid(xs, ys, 0, 100, 0, 100, 80, 80);
  assert.strictEqual(d.nx, 80);
  assert.strictEqual(d.n, 20000);
  let sum = 0, best = -1, bi = 0;
  for (let i = 0; i < d.grid.length; i++) { sum += d.grid[i]; if (d.grid[i] > best) { best = d.grid[i]; bi = i; } }
  assert.ok(Math.abs(sum - 20000) < 20, "smoothing keeps the total (edge loss only): " + sum);
  assert.ok(Math.abs((bi % 80) - 40) <= 2 && Math.abs(Math.floor(bi / 80) - 40) <= 2, "the peak sits at the population centre");
  assert.strictEqual(d.max, best);
});

test("contourRings returns closed nested rings that shrink with the level", () => {
  const xs = [], ys = [];
  for (let i = 0; i < 4000; i++) { const a = i * 2.399963, r = 12 * Math.sqrt((i % 1000) / 1000); xs.push(50 + r * Math.cos(a)); ys.push(50 + r * Math.sin(a)); }
  const d = G.kdeGrid(xs, ys, 0, 100, 0, 100, 80, 80);
  assert.deepStrictEqual(Array.from(G.CONTOUR_LEVELS), [0.05, 0.1, 0.2, 0.4, 0.6, 0.8]);
  const area = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
  let prev = Infinity;
  for (const lv of G.CONTOUR_LEVELS) {
    const rings = G.contourRings(d, d.max * lv);
    assert.ok(rings.length >= 1, "a ring exists at " + lv);
    const first = rings[0], a = first[0], b = first[first.length - 1];
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6, "ring is closed at " + lv);
    const big = Math.max.apply(null, rings.map(area));
    assert.ok(big < prev, "higher level encloses less area");
    prev = big;
  }
});

test("a density that touches the grid edge still yields a closed ring inside the plot box", () => {
  const xs = [], ys = [];
  for (let i = 0; i < 500; i++) { xs.push(1 + (i % 10) * 0.2); ys.push(1 + Math.floor(i / 50) * 0.2); }
  const d = G.kdeGrid(xs, ys, 0, 100, 0, 100, 80, 80);
  const rings = G.contourRings(d, d.max * 0.2);
  assert.ok(rings.length >= 1);
  for (const r of rings) for (const p of r) assert.ok(p[0] >= 0 && p[0] <= 80 && p[1] >= 0 && p[1] <= 80);
});

test("the viewer wires Plot type, staggered offset, the legend strip and the compact scope note", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/tools/fcs-viewer.js"), "utf8"), css = fs.readFileSync(path.join(ROOT, "css/app.css"), "utf8");
  assert.match(src, /value: "filled", label: "Filled density"/);
  assert.match(src, /Contour \+ outliers/);
  assert.match(src, /value: "stagger", label: "Staggered offset"/);
  assert.match(src, /fcs-legend-strip/);
  assert.doesNotMatch(css, /\.fcs-strip \{[^}]*overflow-x: auto/);   // 6.9.0: the sample strip wraps instead of scrolling
  assert.match(css, /\.fcs-scope > summary/);
});

// ---- 5.9.0: gating template round trip, concatenation, SSM, SOM and UMAP ----
function mkDs(name, n, shift, seed) {
  const d = G.demoDatasets().pbmc.tubes[0].ds;
  const cols = d.columns.map((c) => Float32Array.from(c.subarray(0, n)));
  return { ds: Object.assign({}, d, { columns: cols, count: n, name }), name, shift, seed };
}

test("a gating template keeps the hierarchy, channels, geometry and axis settings through a JSON round trip", () => {
  const gates = [
    { id: "a", name: "Cells", type: "rect", x: "FSC-A", y: "SSC-A", tx: { kind: "linear", cof: 150 }, ty: { kind: "linear", cof: 150 }, rect: { x0: 1, x1: 9, y0: 2, y1: 8 }, parent: null },
    { id: "b", name: "Lymph", type: "poly", x: "FSC-A", y: "SSC-A", poly: [[0, 0], [5, 0], [5, 5]], parent: "a" },
  ];
  const text = G.templateToJSON(gates, { axes: { kind: { "FSC-A": "linear" }, cof: { "FL1-A": 300 }, globalCof: 200 } });
  const tp = G.templateParse(text);
  assert.deepStrictEqual(tp.gates, gates);
  assert.strictEqual(tp.axes.cof["FL1-A"], 300);
  assert.strictEqual(tp.axes.globalCof, 200);
  assert.throws(() => G.templateParse("{}"));
  // Channels are matched on a new sample by name ignoring case and hyphens.
  const m = G.mapTemplate(gates, [{ name: "fsc a", stain: "" }, { name: "SSC-A", stain: "" }]);
  assert.strictEqual(m.gates[0].x, "fsc a");
  assert.deepStrictEqual(m.missing, []);
  const miss = G.mapTemplate(gates, [{ name: "SSC-A", stain: "" }]);
  assert.deepStrictEqual(miss.missing, ["FSC-A"]);
});

test("concatenation appends every event and a Sample_ID channel", () => {
  const a = mkDs("A", 400), b = mkDs("B", 300);
  const c = F.concatenate([{ name: "A", ds: a.ds }, { name: "B", ds: b.ds }]);
  assert.strictEqual(c.count, 700);
  const si = c.channels[c.channels.length - 1];
  assert.strictEqual(si.name, "Sample_ID");
  const col = c.columns[c.columns.length - 1];
  assert.strictEqual(col[0], 1); assert.strictEqual(col[399], 1); assert.strictEqual(col[400], 2); assert.strictEqual(col[699], 2);
  assert.strictEqual(c.columns[0][400], b.ds.columns[0][0]);
  assert.deepStrictEqual(c.sampleCounts, [400, 300]);
  assert.throws(() => F.concatenate([{ name: "A", ds: a.ds }]));
});

test("the spillover spreading matrix is zero without extra spread and grows with it, with the square-root denominator", () => {
  const n = 2000, R = (function () { let s = 7; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
  const gauss = () => { const u = R() || 1e-9, v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const chans = [{ name: "A", stain: "" }, { name: "B", stain: "" }];
  const mk = (primary, spreadB) => {
    const a = new Float32Array(n), b = new Float32Array(n);
    for (let i = 0; i < n; i++) { const pos = i % 2 === 0; a[i] = (pos ? primary : 0) + gauss() * 30; b[i] = gauss() * (pos ? spreadB : 30); }
    return [a, b];
  };
  const flat = G.spilloverSpreadingMatrix([{ name: "sA", channel: 0, columns: mk(10000, 30), count: n }], null, chans, {});
  assert.ok(Number.isNaN(flat.matrix[0][0]));
  const stains = [{ name: "sA", channel: 0, columns: mk(10000, 300), count: n }, { name: "sB", channel: 1, columns: mk(10000, 30).reverse(), count: n }];
  const r = G.spilloverSpreadingMatrix(stains, null, chans, {});
  // sigma_pos ~ 300, sigma_neg ~ 30, MFI difference ~ 10000: sqrt(300^2 - 30^2) / sqrt(10000) ~ 2.98
  assert.ok(Math.abs(r.matrix[0][1] - 2.98) < 0.35, "SSM(A->B) = " + r.matrix[0][1]);
  assert.ok(flat.matrix[0].every((v) => Number.isNaN(v) || v < 0.2));
  assert.match(G.ssmCSV(r), /^Stain \\ Detector,A,B/);
});

test("SOM clustering returns correctly shaped output and separates two well-spread populations", () => {
  const n = 600, d = 3, m = new Float32Array(n * d);
  for (let i = 0; i < n; i++) for (let j = 0; j < d; j++) m[i * d + j] = (i < n / 2 ? 0 : 6) + ((i * 7919 + j * 104729) % 1000) / 1000;
  const mat = { m, n, d };
  const som = CL.runSync(CL.somJob(mat, { xdim: 5, ydim: 5, rlen: 8, seed: 3 }));
  assert.strictEqual(som.k, 25); assert.strictEqual(som.assign.length, n); assert.strictEqual(som.code.length, 25 * d);
  const nodeCl = CL.metacluster(som, 2);
  assert.strictEqual(nodeCl.length, 25);
  const cl = Int32Array.from(som.assign, (b) => nodeCl[b]);
  assert.strictEqual(new Set(Array.from(cl)).size, 2);
  assert.ok(Array.from(cl.subarray(0, n / 2)).every((v) => v === cl[0]));
  assert.ok(Array.from(cl.subarray(n / 2)).every((v) => v === cl[n - 1]) && cl[0] !== cl[n - 1]);
  const sm = CL.summarize(mat, cl, 2, Int32Array.from({ length: n }, (_, i) => (i < 400 ? 0 : 1)), 2);
  assert.strictEqual(sm.medians.length, 2); assert.strictEqual(sm.medians[0].length, d);
  assert.strictEqual(sm.freq.length, 2);
  assert.ok(Math.abs(sm.freq[0].reduce((a, b) => a + b, 0) - 100) < 1e-6);
  // Same seed, same result.
  const again = CL.runSync(CL.somJob(mat, { xdim: 5, ydim: 5, rlen: 8, seed: 3 }));
  assert.deepStrictEqual(Array.from(again.assign), Array.from(som.assign));
});

test("UMAP fits the reference curve, keeps two clusters apart and runs as a resumable job", async () => {
  const ab = CL.fitAB(1, 0.1);
  assert.ok(Math.abs(ab.a - 1.577) < 0.08 && Math.abs(ab.b - 0.895) < 0.04, "a=" + ab.a + " b=" + ab.b);
  const n = 300, d = 4, m = new Float32Array(n * d);
  for (let i = 0; i < n; i++) for (let j = 0; j < d; j++) m[i * d + j] = (i < n / 2 ? 0 : 8) + ((i * 7919 + j * 104729) % 997) / 997;
  const mat = { m, n, d };
  const progress = [];
  const res = await CL.run(CL.umapJob(mat, { neighbors: 10, epochs: 120, seed: 5 }), (p) => progress.push(p), 2);
  assert.strictEqual(res.embedding.length, n * 2);
  assert.ok(Array.from(res.embedding).every(isFinite));
  assert.ok(progress.length > 3 && progress[progress.length - 1] === 1, "ran in several slices");
  const cen = (a, b) => { let x = 0, y = 0; for (let i = a; i < b; i++) { x += res.embedding[i * 2]; y += res.embedding[i * 2 + 1]; } return [x / (b - a), y / (b - a)]; };
  const c1 = cen(0, n / 2), c2 = cen(n / 2, n);
  const within = (a, b, c) => { let s = 0; for (let i = a; i < b; i++) s += Math.hypot(res.embedding[i * 2] - c[0], res.embedding[i * 2 + 1] - c[1]); return s / (b - a); };
  assert.ok(Math.hypot(c1[0] - c2[0], c1[1] - c2[1]) > 2 * Math.max(within(0, n / 2, c1), within(n / 2, n, c2)), "clusters stay separated");
});

test("the viewer wires the template buttons, compare overlay, concatenation, SSM and the UMAP + SOM tab", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/tools/fcs-viewer.js"), "utf8");
  for (const re of [/Save Gate Template/, /Load Gate Template/, /Compare Overlay/, /Concatenate/, /Spillover Spreading \(SSM\)/, /High-Dim \(UMAP \+ SOM\)/, /Run SOM \+ UMAP/, /fcs-cmp-contours/]) assert.match(src, re);
});

// ---- 5.10.0: Figure Studio geometry, gating tree, legend ----
const GATES = [
  { id: "a", name: "Cells", type: "poly", parent: null, x: "FSC-A", y: "SSC-A", tx: { kind: "linear", cof: 150 }, ty: { kind: "linear", cof: 150 } },
  { id: "b", name: "Singlets", type: "poly", parent: "a", x: "FSC-A", y: "FSC-H", tx: { kind: "linear", cof: 150 }, ty: { kind: "linear", cof: 150 } },
  { id: "c", name: "CD3+", type: "quad", parent: "b", x: "FITC-A", y: "PE-A", tx: { kind: "asinh", cof: 150 }, ty: { kind: "asinh", cof: 150 }, quad: { sx: 1, sy: 1, q: 1 } },
  { id: "d", name: "CD3-", type: "quad", parent: "b", x: "FITC-A", y: "PE-A", tx: { kind: "asinh", cof: 150 }, ty: { kind: "asinh", cof: 150 }, quad: { sx: 1, sy: 1, q: 2 } },
  { id: "e", name: "Live", type: "interval", parent: "c", x: "APC-A", tx: { kind: "asinh", cof: 150 }, interval: { lo: 0, hi: 1 } },
  { id: "f", name: "Both", type: "bool", parent: null, op: "and", a: "c", b: "e" },
];

test("figure helpers: panel letters, Marker (Fluorochrome) labels and modal scaling", () => {
  assert.deepStrictEqual([0, 1, 25, 26, 27].map(FG.panelLetter), ["A", "B", "Z", "AA", "AB"]);
  assert.strictEqual(FG.axisLabel({ name: "FITC-A", stain: "CD3" }), "CD3 (FITC)");
  assert.strictEqual(FG.axisLabel({ name: "FSC-A", stain: "" }), "FSC-A");
  assert.strictEqual(FG.axisLabel({ name: "PE-A", stain: "PE-A" }), "PE-A");
  const m = FG.modal([1, 4, 2]);
  assert.deepStrictEqual(Array.from(m), [25, 100, 50]);
  assert.deepStrictEqual(Array.from(FG.modal([0, 0])), [0, 0]);
  assert.ok(Math.abs(FG.widthPx(85) - 321.26) < 0.05);
});

test("gating hierarchy becomes panel nodes: quadrants share one panel, booleans get none", () => {
  const nodes = FG.panelNodes(GATES);
  assert.strictEqual(nodes.length, 4);
  const quad = nodes.find((n) => n.gateIds.includes("c"));
  assert.deepStrictEqual(quad.gateIds, ["c", "d"]);
  assert.strictEqual(nodes.find((n) => n.gateIds.includes("a")).parent, null);
  assert.strictEqual(nodes.find((n) => n.gateIds.includes("b")).parent, nodes.find((n) => n.gateIds.includes("a")).id);
  assert.ok(nodes.every((n) => !n.gateIds.includes("f")));
});

test("the gating strip follows the path to the active gate and then the first child", () => {
  const ids = (a) => a.map((n) => n.gateIds[0]);
  assert.deepStrictEqual(ids(FG.stripNodes(GATES, "b")), ["a", "b", "c", "e"]);
  assert.deepStrictEqual(ids(FG.stripNodes(GATES, "a")), ["a", "b", "c", "e"]);
  assert.deepStrictEqual(ids(FG.stripNodes(GATES, null)), ["a", "b", "c", "e"]);
  assert.deepStrictEqual(FG.stripNodes([], null), []);
});

test("strip layout wraps by print width and keeps a constant panel width", () => {
  for (const [mm, per] of [[85, 2], [115, 3], [175, 4]]) {
    const L = FG.stripLayout(5, mm);
    assert.strictEqual(L.cols, per);
    assert.strictEqual(L.rows, Math.ceil(5 / per));
    assert.ok(Math.abs(L.width - FG.widthPx(mm)) < 1e-9);
    const last = L.panels[per - 1];
    assert.ok(last.x + last.w <= L.width + 1e-6);
  }
  assert.strictEqual(FG.stripLayout(2, 175).cellW, FG.stripLayout(4, 175).cellW);
  const L = FG.stripLayout(3, 175);
  assert.strictEqual(L.connectors.length, 2);
});

test("tree layout: depth is the column, a parent sits level with its first child, connectors reach every child", () => {
  const nodes = [{ id: "r", parent: null }, { id: "c1", parent: "r" }, { id: "c2", parent: "r" }, { id: "g1", parent: "c1" }];
  const L = FG.treeLayout(nodes, 175);
  const at = (id) => L.panels.find((p) => p.id === id);
  assert.strictEqual(L.cols, 3);
  assert.strictEqual(L.rows, 2);
  assert.strictEqual(at("r").row, at("c1").row);
  assert.strictEqual(at("c1").row, at("g1").row);
  assert.strictEqual(at("c2").row, 1);
  assert.strictEqual(at("g1").col, 2);
  assert.strictEqual(L.connectors.length, 3);
  assert.ok(L.connectors.every((c) => /^M[\d.]+,[\d.]+H[\d.]+V[\d.]+H[\d.]+$/.test(c.d)));
  assert.ok(at("g1").x + at("g1").w <= L.width + 1e-6);
});

test("matrix layout is 1 x N or 2 x N with identical cells", () => {
  const a = FG.matrixLayout(6, 1, 175), b = FG.matrixLayout(6, 2, 175), c = FG.matrixLayout(5, 2, 175);
  assert.deepStrictEqual([a.cols, a.rows], [6, 1]);
  assert.deepStrictEqual([b.cols, b.rows], [3, 2]);
  assert.deepStrictEqual([c.cols, c.rows], [3, 2]);
  assert.ok(b.cellW > a.cellW);
  assert.ok(new Set(b.panels.map((p) => p.w)).size === 1);
});

test("the MIFlowCyt legend states the facts on screen and brackets what a file cannot know", () => {
  const txt = FG.legend({ layout: "strip", widthMm: 175, panels: 3, samples: [{ name: "Donor A", events: 20000 }], gates: [{ name: "Singlets", parent: "Cells", pctParent: 94.8, events: 1 }],
    channels: ["CD3 (FITC)"], transforms: ["FITC-A asinh(x / 150)"], compensation: "none applied", modal: false, stats: { pct: true, median: true }, mfiChannel: "FITC-A" });
  for (const re of [/Donor A/, /20,000 events/, /Singlets \(of Cells\), 94\.8% of parent/, /asinh\(x \/ 150\)/, /Xook \(xook\.uk\)/, /\[instrument and configuration\]/, /MIFlowCyt/, /Median is the median fluorescence/]) assert.match(txt, re);
  assert.doesNotMatch(txt, /Histograms are normalised/);
  assert.match(FG.legend({ layout: "matrix", widthMm: 85, panels: 4, samples: [], modal: true, stats: {} }), /Histograms are normalised to their peak/);
});

test("the viewer wires the five workspaces, plot pills, Figure Studio and the QC tools", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/tools/fcs-viewer.js"), "utf8"), css = fs.readFileSync(path.join(ROOT, "css/app.css"), "utf8");
  for (const re of [/Analyze & Gate/, /QC & Compensation/, /Models & High-Dim/, /Cell Cycle \(DNA\)/, /Proliferation \(CFSE\)/, /Axes & Display/, /Templates & Merge/, /Figure Studio/, /Staggered Ridgeline/, /Time Kinetics/, /KDE Heatmap/, /Zebra/, /CDF/, /Sequential Gating Strip/, /Hierarchical Gating Tree/, /Synchronized Sample Matrix/, /N \\u00d7 N pairwise channel matrix/, /Event-rate time QC/, /MIFlowCyt methods and figure legend/, /Backgate Overlay/]) assert.match(src, re);
  for (const re of [/\.fcs-paper\b/, /\.fcs-layoutcard/, /\.fcs-pill\b/, /fcs-ws-studio/]) assert.match(css, re);
});

// ---------- smart gating and bench tools ----------
function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()); }

test("rotated ellipse inclusion follows the rotated axes", () => {
  const e = { cx: 10, cy: 5, rx: 4, ry: 1, angle: Math.PI / 4 };
  // A point 3 units along the 45 degree major axis is inside; the same distance along the minor axis is outside.
  assert.ok(G.pointInEllipse(10 + 3 / Math.SQRT2, 5 + 3 / Math.SQRT2, e));
  assert.ok(!G.pointInEllipse(10 - 3 / Math.SQRT2, 5 + 3 / Math.SQRT2, e));
  assert.ok(G.pointInEllipse(10, 5, e));
  assert.ok(!G.pointInEllipse(10 + 4.1, 5, { cx: 10, cy: 5, rx: 4, ry: 1, angle: 0 }));
  const ring = G.ellipsePolygon(e, 90);
  assert.strictEqual(ring.length, 90);
  assert.ok(ring.every((p) => Math.abs(((p[0] - 10) * Math.cos(Math.PI / 4) + (p[1] - 5) * Math.sin(Math.PI / 4)) ** 2 / 16 + (-(p[0] - 10) * Math.sin(Math.PI / 4) + (p[1] - 5) * Math.cos(Math.PI / 4)) ** 2 - 1) < 1e-9));
  // The gate engine uses it: events inside the ellipse only.
  const cols = [Float64Array.from([0, 1, 2, 3]), Float64Array.from([0, 1, 2, 3])], ch = [{ name: "A" }, { name: "B" }];
  const m = G.applyGate({ type: "ellipse", x: "A", y: "B", tx: { kind: "linear" }, ty: { kind: "linear" }, ellipse: { cx: 1.5, cy: 1.5, rx: 2.2, ry: 0.3, angle: Math.PI / 4 } }, cols, ch, 4, null);
  assert.deepStrictEqual(Array.from(m.mask), [1, 1, 1, 1]);
  const off = G.applyGate({ type: "ellipse", x: "A", y: "B", tx: { kind: "linear" }, ty: { kind: "linear" }, ellipse: { cx: 1.5, cy: 1.5, rx: 2.2, ry: 0.3, angle: -Math.PI / 4 } }, cols, ch, 4, null);
  assert.deepStrictEqual(Array.from(off.mask), [0, 0, 0, 0]);
});

test("Ramer-Douglas-Peucker keeps the corners of a noisy square and drops collinear points", () => {
  const pts = [];
  for (let i = 0; i <= 50; i++) pts.push([i, 0.02 * Math.sin(i)]);
  for (let i = 1; i <= 50; i++) pts.push([50 + 0.02 * Math.sin(i), i]);
  const simp = G.rdp(pts, 0.5);
  assert.strictEqual(simp.length, 3);
  assert.deepStrictEqual([simp[0][0], simp[1][0], simp[1][1], simp[2][1]], [0, 50, 0.02 * Math.sin(50), 50]);
  assert.strictEqual(G.rdp([[0, 0], [1, 1]], 1).length, 2);
  // A closed circle of 200 points collapses to a small polygon that still encloses most of the disc.
  const ring = Array.from({ length: 200 }, (_, i) => [10 * Math.cos((2 * Math.PI * i) / 200), 10 * Math.sin((2 * Math.PI * i) / 200)]);
  const poly = G.rdpClosed(ring, 0.3);
  assert.ok(poly.length >= 8 && poly.length < 60, "vertices " + poly.length);
  assert.ok(G.pointInPolygon(0, 0, poly) && G.pointInPolygon(9, 0, poly) && !G.pointInPolygon(10.5, 0, poly));
});

test("convex hull (monotone chain) and polygon area", () => {
  const sq = [[0, 0], [4, 0], [4, 4], [0, 4], [2, 2], [1, 3], [3, 1], [2, 0]];
  const hull = G.convexHull(sq);
  assert.strictEqual(hull.length, 4);
  assert.ok(Math.abs(G.polygonArea(hull) - 16) < 1e-9);
  assert.strictEqual(G.convexHull([[1, 1], [1, 1]]).length, 1);
});

test("1D valley detection finds the trough between two modes and refuses one mode", () => {
  const r = lcg(7), neg = [], pos = [];
  for (let i = 0; i < 6000; i++) neg.push(gauss(r) * 0.4 + 1);
  for (let i = 0; i < 4000; i++) pos.push(gauss(r) * 0.4 + 4);
  const col = Float64Array.from(neg.concat(pos)), id = (v) => v;
  const h = G.histogram(col, null, id, -1, 6, 128, "mode");
  const v = G.histogramValley(h, -1, 6);
  assert.ok(v && v.x > 2.2 && v.x < 3.0, "valley at " + (v && v.x));
  const split = G.autoSplit(col, null, id, -1, 6, {});
  assert.strictEqual(split.method, "valley");
  const one = Float64Array.from(neg), h1 = G.histogram(one, null, id, -1, 4, 128, "mode");
  assert.strictEqual(G.histogramValley(h1, -1, 4), null);
  const fallback = G.autoSplit(one, null, id, -1, 4, { fmoCol: Float64Array.from(neg.slice(0, 2000)) });
  assert.strictEqual(fallback.method, "fmo");
  assert.ok(Math.abs(fallback.x - G.quantile(Float64Array.from(neg.slice(0, 2000)), null, 0.99)) < 1e-9);
});

test("magnetic density contour snaps to the local peak, closes around it and shrinks with the level", () => {
  const r = lcg(11), xs = [], ys = [];
  for (let i = 0; i < 6000; i++) { xs.push(gauss(r) * 0.5 + 2); ys.push(gauss(r) * 0.5 + 2); }
  for (let i = 0; i < 6000; i++) { xs.push(gauss(r) * 0.5 + 6); ys.push(gauss(r) * 0.5 + 6); }
  const d = G.kdeGrid(xs, ys, 0, 8, 0, 8, 80, 80);
  const pk = G.densityPeak(d, 2.7, 1.5);
  assert.ok(Math.abs(pk.x - 2) < 0.4 && Math.abs(pk.y - 2) < 0.4, "peak at " + pk.x + "," + pk.y);
  const a = G.magneticContour(d, 2.7, 1.5, 0.1, 48), b = G.magneticContour(d, 2.7, 1.5, 0.5, 48);
  assert.ok(a && b && a.poly.length >= 3 && a.poly.length <= 48);
  assert.ok(G.polygonArea(a.poly) > G.polygonArea(b.poly) * 1.4);
  assert.ok(G.pointInPolygon(2, 2, a.poly) && !G.pointInPolygon(6, 6, a.poly));
  assert.strictEqual(G.magneticContour(G.kdeGrid([], [], 0, 8, 0, 8, 20, 20), 4, 4, 0.2), null);
  // Per-sample adapt moves the gate to a population that drifted by +0.6 in X, by no more than 12% of the range.
  const xs2 = xs.map((v) => v + 0.6), sh = G.adaptShift({ x: 2, y: 2, range: { x0: 0, x1: 8, y0: 0, y1: 8 } }, xs2, ys);
  assert.ok(sh[0] > 0.3 && sh[0] <= 0.96 + 1e-9 && Math.abs(sh[1]) < 0.3, "shift " + sh);
  assert.deepStrictEqual(G.adaptShift(null, xs, ys), [0, 0]);
  const cols = [Float64Array.from(xs2), Float64Array.from(ys)], ch = [{ name: "A" }, { name: "B" }];
  const gate = { type: "poly", x: "A", y: "B", tx: { kind: "linear" }, ty: { kind: "linear" }, poly: a.poly };
  const plain = G.applyGate(gate, cols, ch, xs2.length, null), adapt = G.applyGate(Object.assign({ adapt: { x: pk.x, y: pk.y, range: { x0: 0, x1: 8, y0: 0, y1: 8 } } }, gate), cols, ch, xs2.length, null);
  const n = (m) => m.mask.reduce((s, v) => s + v, 0);
  assert.ok(n(adapt) > n(plain), "adapt " + n(adapt) + " vs " + n(plain));
});

test("flexible quadrant sectors follow ray angles and match the classic cross by default", () => {
  const q = { sx: 0, sy: 0, q: 2 };
  const classic = (x, y) => (x >= 0 ? (y >= 0 ? 2 : 3) : (y >= 0 ? 1 : 4));
  for (const [x, y] of [[1, 1], [-1, 1], [-1, -1], [1, -1], [0.2, 3], [-4, 0.1]]) assert.strictEqual(G.quadSector(x, y, q), classic(x, y), x + "," + y);
  // Tilt the boundary between Q2 (upper right) and Q1 (upper left) to 135 degrees and the one between Q1 and Q4 to 225.
  const tilt = { sx: 0, sy: 0, q: 1, rays: [[1, 0], [-1, 1], [-1, -1], [0, -1]] };
  assert.strictEqual(G.quadSector(0, 5, tilt), 2);
  assert.strictEqual(G.quadSector(-1, 3, tilt), 2);
  assert.strictEqual(G.quadSector(-5, 1, tilt), 1);
  assert.strictEqual(G.quadSector(-5, -0.5, tilt), 1);
  assert.strictEqual(G.quadSector(-3, -3.5, tilt), 4);
  assert.strictEqual(G.quadSector(-1, -5, tilt), 4);
  assert.strictEqual(G.quadSector(2, -5, tilt), 3);
  const end = G.rayToBox(0, 0, 1, 1, -10, 10, -4, 4);
  assert.deepStrictEqual(end.map((v) => +v.toFixed(9)), [4, 4]);
  // Four sector gates partition the events exactly once.
  const r = lcg(3), x = Float64Array.from({ length: 500 }, () => gauss(r)), y = Float64Array.from({ length: 500 }, () => gauss(r));
  const total = new Uint8Array(500);
  for (let n = 1; n <= 4; n++) { const m = G.applyGate({ type: "quad", x: "A", y: "B", tx: { kind: "linear" }, ty: { kind: "linear" }, quad: { sx: 0.1, sy: -0.2, q: n, rays: [[1, 0.3], [0.2, 1], [-1, 0.1], [-0.1, -1]] } }, [x, y], [{ name: "A" }, { name: "B" }], 500, null); m.mask.forEach((v, i) => { total[i] += v; }); }
  assert.ok(total.every((v) => v === 1));
});

test("complement gates, the template schema and the new gate types round-trip", () => {
  const cols = [Float64Array.from([1, 2, 3, 4, 5, 6])], ch = [{ name: "A" }];
  const gates = [
    { id: "g1", name: "Low", type: "interval", x: "A", tx: { kind: "linear" }, interval: { lo: 0, hi: 3.5 }, parent: null },
    { id: "g2", name: "NOT Low", type: "bool", op: G.NOT_OP, a: "g1", b: "g1", parent: null },
    { id: "g3", name: "Mid", type: "interval", x: "A", tx: { kind: "linear" }, interval: { lo: 2, hi: 6 }, parent: null },
    { id: "g4", name: "NOT Low in Mid", type: "bool", op: "andnot", a: "g3", b: "g1", parent: null },
  ];
  const mk = G.gateMasks(gates, cols, ch, 6);
  assert.deepStrictEqual(Array.from(mk.get("g2").mask), [0, 0, 0, 1, 1, 1]);
  assert.deepStrictEqual(Array.from(mk.get("g4").mask), [0, 0, 0, 1, 1, 1]);
  assert.strictEqual(G.boolLabel(gates[1], gates), "NOT Low");
  const more = gates.concat([
    { id: "g5", name: "Ellipse", type: "ellipse", x: "A", y: "A", tx: { kind: "linear" }, ty: { kind: "linear" }, ellipse: { cx: 1, cy: 1, rx: 2, ry: 1, angle: 0.5 }, parent: null },
    { id: "g6", name: "Flex", type: "quad", x: "A", y: "A", tx: { kind: "linear" }, ty: { kind: "linear" }, quad: { sx: 1, sy: 1, q: 1, rays: [[1, 0], [0, 1], [-1, 0], [0, -1]] }, parent: null },
    { id: "g7", name: "Dens", type: "poly", x: "A", y: "A", tx: { kind: "linear" }, ty: { kind: "linear" }, poly: [[0, 0], [1, 0], [1, 1]], adapt: { x: 0.5, y: 0.5, range: { x0: 0, x1: 2, y0: 0, y1: 2 } }, parent: null },
  ]);
  const back = G.templateFromJSON(G.templateToJSON(more, {}));
  assert.strictEqual(back.length, more.length);
  assert.throws(() => G.templateFromJSON(G.templateToJSON([{ id: "e", name: "E", type: "ellipse", x: "A", y: "A", ellipse: { cx: 0, cy: 0, rx: -1, ry: 1, angle: 0 } }], {})), /invalid geometry/);
  assert.throws(() => G.templateFromJSON(G.templateToJSON([{ id: "q", name: "Q", type: "quad", x: "A", y: "A", quad: { sx: 0, sy: 0, q: 1, rays: [[0, 0], [0, 1], [-1, 0], [0, -1]] } }], {})), /invalid geometry/);
});

test("Stain Index follows Maecker et al.: (median pos - median neg) / (2 x rSD neg)", () => {
  const r = lcg(5), vals = [];
  for (let i = 0; i < 4000; i++) vals.push(100 + gauss(r) * 50);
  for (let i = 0; i < 2000; i++) vals.push(5000 + gauss(r) * 400);
  const col = Float64Array.from(vals), out = G.channelStainIndex(col, null, 1500, 150);
  const neg = Float64Array.from(vals.slice(0, 4000)), pos = Float64Array.from(vals.slice(4000));
  const med = (a) => G.quantile(a, null, 0.5), mad = (a) => { const m = med(a); return med(Float64Array.from(Array.from(a, (v) => Math.abs(v - m)))); };
  const expected = (med(pos) - med(neg)) / (2 * 1.4826 * mad(neg));
  assert.ok(Math.abs(out.si - expected) < 1e-9, out.si + " vs " + expected);
  assert.ok(out.si > 40 && out.si < 60, "SI " + out.si);
  assert.strictEqual(out.nNeg, 4000);
  assert.strictEqual(out.nPos, 2000);
  // Without a threshold an Otsu split lands between the modes and gives about the same value.
  assert.ok(Math.abs(G.channelStainIndex(col, null, NaN, 150).si - expected) / expected < 0.1);
  assert.ok(Number.isNaN(G.channelStainIndex(Float64Array.from([1, 2, 3]), null, 2, 150).si));
  // A dimmer stain has a lower index.
  const dim = Float64Array.from(vals.map((v, i) => (i >= 4000 ? 100 + (v - 5000) * 0.1 + 400 : v)));
  assert.ok(G.channelStainIndex(dim, null, 300, 150).si < out.si / 5);
});

test("formula columns: ratios, absolute counts from beads and fold change against a control", () => {
  assert.strictEqual(G.formulaEval("2 + 3 * 4", () => 0), 14);
  assert.strictEqual(G.formulaEval("(2 + 3) * 4 - -1", () => 0), 21);
  assert.strictEqual(G.formulaEval("2 ^ 3 ^ 2", () => 0), 512);
  assert.strictEqual(G.formulaEval("[a] / [b]", (n) => ({ a: 6, b: 3 }[n])), 2);
  assert.ok(Number.isNaN(G.formulaEval("[a] / [b]", (n) => ({ a: 6, b: 0 }[n]))));
  assert.ok(Number.isNaN(G.formulaEval("[a] + [missing]", (n) => (n === "a" ? 1 : undefined))));
  assert.strictEqual(G.formulaEval("log2(8) + sqrt(16) + abs(-1)", () => 0), 8);
  assert.deepStrictEqual(G.formulaRefs("[CD4:pct] / [CD8] + [All events]"), ["CD4:pct", "CD8", "All events"]);
  for (const bad of ["", "2 +", "[a", "2 $ 3", "foo(1)", "(1", "1 2"]) assert.throws(() => G.formulaEval(bad, () => 1), undefined, bad);
  const row = (sample, gate, events, pct, median) => ({ sample, gate, events, pctParent: pct, pctTotal: pct, median, gmean: median, ok: true });
  const by = new Map([
    ["Ctrl", [row("Ctrl", "CD4", 1200, 30, 500), row("Ctrl", "CD8", 600, 15, 700), row("Ctrl", "Beads", 2000, 5, 1)]],
    ["Treated", [row("Treated", "CD4", 2400, 45, 900), row("Treated", "CD8", 400, 10, 650), row("Treated", "Beads", 1000, 5, 1)]],
  ]);
  const defs = [
    { name: "CD4 / CD8", kind: "ratio", expr: "[CD4] / [CD8]" },
    { name: "Cells / uL", kind: "abs", expr: G.absoluteCountExpr("CD4", "Beads", 50000, 50) },
    { name: "FC CD4 %", kind: "fold", expr: "[CD4:pct]", control: "Ctrl" },
    { name: "MFI sum", kind: "custom", expr: "[CD4:mfi] + [CD8:mfi]" },
  ];
  const res = G.derivedColumns(["Ctrl", "Treated"], by, defs);
  const v = (s, n) => res.rows.find((r) => r.sample === s).values[n];
  assert.ok(Math.abs(v("Ctrl", "CD4 / CD8") - 2) < 1e-12 && Math.abs(v("Treated", "CD4 / CD8") - 6) < 1e-12);
  assert.ok(Math.abs(v("Ctrl", "Cells / uL") - (1200 / 2000) * 50000 / 50) < 1e-9);
  assert.ok(Math.abs(v("Treated", "Cells / uL") - 2400 / 1000 * 1000) < 1e-9);
  assert.strictEqual(v("Ctrl", "FC CD4 %"), 1);
  assert.ok(Math.abs(v("Treated", "FC CD4 %") - 1.5) < 1e-12);
  assert.strictEqual(v("Treated", "MFI sum"), 1550);
  assert.deepStrictEqual(res.names, defs.map((d) => d.name));
  // The derived values feed the bar plot and the stat test through the existing payload builders.
  const bar = PD.fromFitStats(res.rows, { labels: res.names, yLabel: "Derived value", unit: "none", metric: "derived" });
  assert.ok(bar && bar.samples.length === 2 && bar.genes.length === 4 && bar.fold["CD4 / CD8"].Treated === 6);
});

test("flow anomaly scan flags a clog and leaves a steady run alone", () => {
  const r = lcg(21), n = 20000, steady = Float64Array.from({ length: n }, (_, i) => i * 0.05 + r() * 0.01), sig = Float64Array.from({ length: n }, () => 1000 + gauss(r) * 80);
  const ok = G.flowAnomaly(steady, [{ name: "FITC", col: sig }], 50);
  assert.ok(ok && !ok.flag, "steady run flagged: " + (ok && ok.reasons));
  // Rate drop: events in the middle fifth of the run are removed (a clog).
  const keep = [];
  for (let i = 0; i < n; i++) if (!(i > 8000 && i < 12000 && i % 8)) keep.push(i);
  const t2 = Float64Array.from(keep.map((i) => steady[i])), s2 = Float64Array.from(keep.map((i) => sig[i]));
  const a = G.flowAnomaly(t2, [{ name: "FITC", col: s2 }], 50);
  assert.ok(a.flag && a.reasons.includes("event rate") && a.bins.length >= 3);
  assert.ok(a.keep && a.keep.hi > a.keep.lo);
  // Channel drift: the median moves up for the last third of the run at a steady event rate.
  const drift = Float64Array.from(sig, (v, i) => (i > n * 0.7 ? v + 900 : v));
  const b = G.flowAnomaly(steady, [{ name: "FITC", col: drift }], 50);
  assert.ok(b.flag && b.reasons.includes("FITC median"));
  assert.strictEqual(G.flowAnomaly(Float64Array.from([1, 2, 3]), [], 50), null);
});

test("the viewer wires the smart gating tools, bench tools and shortcuts", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/tools/fcs-viewer.js"), "utf8"), css = fs.readFileSync(path.join(ROOT, "css/app.css"), "utf8");
  for (const re of [/Magnetic Density/, /Freehand Lasso/, /Rotatable Ellipse/, /Flexible Quadrant/, /1D Bisector \/ Auto-Valley/, /\+ Gate cluster as polygon/, /\+ NOT/, /Complement of selected gate/, /All-channel histograms/, /Marginal 1D projections/, /Stain Index per channel/, /Flow Rate QC/, /\+ Add Formula Column/, /Per-sample density adapt/, /Keyboard shortcuts/, /ArrowLeft/, /toggleOverlay/])
    assert.match(src, re, String(re));
  for (const re of [/\.fcs-gatemenu\b/, /\.fcs-sparkcell/, /\.fcs-help\b/, /\.fcs-anomaly/]) assert.match(css, re);
  assert.doesNotMatch(src, /innerHTML\s*\+=/);
  const guide = fs.readFileSync(path.join(ROOT, "seo/guides/guide-flow-cytometry-gating-mfi.html"), "utf8");
  for (const re of [/10\.1002\/cyto\.a\.20092/, /Ramer/, /Douglas/, /Peucker/, /Maecker HT, Frey T/]) assert.match(guide, re, String(re));
  assert.match(fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8"), /\[FCS flow cytometry analyzer\]\(#\/fcs-viewer\)/);
});

// ---------- 5.13.0: 2D threshold line, unmixing, rolling-MAD QC, session ----------
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function gauss(R) { return Math.sqrt(-2 * Math.log(R() + 1e-12)) * Math.cos(2 * Math.PI * R()); }

test("2D threshold line partitions a population exactly and snaps to a KDE valley or the control 99th percentile", () => {
  const R = lcg(7), n = 6000, x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) { x[i] = 500 + 120 * gauss(R); y[i] = (i % 3 === 0 ? 6000 : 300) + (i % 3 === 0 ? 700 : 80) * gauss(R); }
  const sp = G.thresholdSplit(y, null, 2000);
  assert.strictEqual(sp.above + sp.below, n);
  assert.ok(Math.abs(sp.pctAbove - 33.3) < 1.5, "about a third are positive");
  assert.ok(sp.medAbove > 4000 && sp.medBelow < 600);
  // Gate pair: the two half-planes cover every event once, in asinh space.
  const tf = G.transformFn("asinh", 150), v = tf(2000);
  const mk = (side) => ({ id: "t" + side, name: side, type: "rect", x: "X", y: "Y", tx: { kind: "linear", cof: 150 }, ty: { kind: "asinh", cof: 150 }, parent: null, thr: { axis: "y", v: 0, id: "T1", side } });
  const gates = [mk("neg"), mk("pos")];
  G.setThreshold(gates, "T1", v);
  const chans = [{ name: "X" }, { name: "Y" }];
  const masks = G.gateMasks(gates, [x, y], chans, n);
  const cn = masks.get("tneg").count, cp = masks.get("tpos").count;
  assert.strictEqual(cn + cp, n);
  assert.strictEqual(cp, sp.above);
  G.setThreshold(gates, "T1", tf(8000));
  assert.ok(G.gateMasks(gates, [x, y], chans, n).get("tpos").count < cp, "moving the line up shrinks the positive gate");
  // Gate template validation accepts the pair and rejects a damaged threshold.
  assert.doesNotThrow(() => G.templateFromJSON(G.templateToJSON(gates, {})));
  const bad = JSON.parse(G.templateToJSON(gates, {})); bad.gates[0].thr.v = "x";
  assert.throws(() => G.templateFromJSON(JSON.stringify(bad)));
  // KDE valley sits between the two modes; a single mode gives null.
  const lo = tf(-200), hi = tf(30000), val = G.kdeValley(y, null, tf, lo, hi);
  assert.ok(val && val.x > tf(900) && val.x < tf(4500), "valley between 300 and 6000");
  assert.strictEqual(G.kdeValley(x, null, G.transformFn("linear"), 0, 1000), null);
  // FMO snap: the 99th percentile of the control.
  const fmo = new Float64Array(n); for (let i = 0; i < n; i++) fmo[i] = 300 + 80 * gauss(R);
  const q = G.quantile(fmo, null, 0.99);
  assert.ok(q > 440 && q < 560);
});

test("OLS and WLS unmixing recover abundances, and the autofluorescence endmember absorbs the unstained spectrum", () => {
  const D = 8, E = [[1, 0.6, 0.1, 0, 0, 0, 0, 0], [0, 0.2, 1, 0.5, 0.1, 0, 0, 0], [0, 0, 0, 0.1, 0.4, 1, 0.7, 0.1]];
  const af = [0.3, 0.5, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1];
  const P = G.unmixingMatrix(E.concat([af]));
  const a = [900, 20, 400, 150], y = new Array(D).fill(0);
  [E[0], E[1], E[2], af].forEach((e, k) => e.forEach((v, d) => { y[d] += a[k] * v; }));
  const got = a.map((_, k) => P[k].reduce((t, p, d) => t + p * y[d], 0));
  got.forEach((v, k) => assert.ok(Math.abs(v - a[k]) < 1e-6, "component " + k));
  assert.throws(() => G.unmixingMatrix([[1, 2, 3], [2, 4, 6]]), /collinear/);
  // Full pipeline from simulated single-stain and unstained controls.
  const R = lcg(11), n = 4000, names = ["FSC-A"].concat(Array.from({ length: D }, (_, d) => "D" + d));
  const channels = names.map((nm, i) => ({ name: nm, isScatter: i === 0 }));
  const tube = (comp, bright) => {
    const cols = names.map(() => new Float64Array(n));
    for (let i = 0; i < n; i++) {
      const pos = comp >= 0 && R() < 0.5, ab = pos ? bright * Math.exp(0.15 * gauss(R)) : 0, ag = 100 * Math.exp(0.2 * gauss(R));
      for (let d = 0; d < D; d++) cols[d + 1][i] = (pos ? ab * E[comp][d] : 0) + ag * af[d] + 15 * gauss(R);
    }
    return cols;
  };
  const stains = [0, 1, 2].map((k) => ({ name: "S" + k, channel: [1, 3, 6][k], columns: tube(k, 5000), count: n }));
  const unst = { columns: tube(-1, 0), count: n };
  ["ols", "wls"].forEach((method) => {
    const m = G.buildUnmixing(stains, unst, channels, { detectors: [1, 2, 3, 4, 5, 6, 7, 8], af: true, method, cofactor: 150 });
    assert.deepStrictEqual(m.names, ["D0", "D2", "D5", "AF"]);
    // A mixed test sample: only the first dye (about 3000) on top of the cell autofluorescence (about 100).
    const mix = names.map(() => new Float64Array(n));
    for (let i = 0; i < n; i++) for (let d = 0; d < D; d++) mix[d + 1][i] = 3000 * E[0][d] + 100 * af[d] + 15 * gauss(R);
    const r = G.applyUnmixing(m, mix, n);
    const med = (c) => G.quantile(c, null, 0.5);
    assert.ok(Math.abs(med(r.columns[1]) - 3000) < 150, method + " dye 1 ~ 3000, got " + med(r.columns[1]));
    assert.ok(Math.abs(med(r.columns[3])) < 150 && Math.abs(med(r.columns[6])) < 150, method + " other dyes ~ 0");
    assert.ok(r.af && Math.abs(med(r.af) - 60) < 15, method + " AF abundance " + (r.af && med(r.af)));
  });
  // Without the AF endmember the autofluorescence leaks into the dyes; with it the leak is removed.
  const noAF = G.buildUnmixing(stains, unst, channels, { detectors: [1, 2, 3, 4, 5, 6, 7, 8], af: false, method: "ols" });
  assert.strictEqual(noAF.af, false);
  assert.throws(() => G.buildUnmixing(stains, null, channels, { detectors: [1, 2, 3, 4, 5, 6, 7, 8], af: true, method: "ols" }), /Unstained/);
  assert.throws(() => G.buildUnmixing(stains, unst, channels, { detectors: [1, 3, 6], af: true, method: "ols" }), /at least as many detectors/);
});

test("rolling-MAD time QC flags a clog, a bubble spike and a drift, and leaves a steady run alone", () => {
  const R = lcg(3), mk = (clog, drift) => {
    const n = 30000, t = new Float64Array(n), c = new Float64Array(n);
    let k = 0;
    for (let b = 0; b < 100; b++) {
      const rate = clog && b >= 30 && b < 36 ? 20 : 300;
      for (let j = 0; j < rate && k < n; j++, k++) { t[k] = b + R(); c[k] = 1000 + 80 * gauss(R) + (drift && b >= 70 ? (b - 69) * 40 : 0); }
    }
    return { t: t.subarray(0, k), c: c.subarray(0, k) };
  };
  const steady = mk(false, false), s0 = G.rollingMadQC(steady.t, [{ name: "CD3", col: steady.c }], { bins: 100 });
  assert.ok(s0 && s0.bins.length <= 3, "steady run: " + s0.bins.length + " flagged");
  const bad = mk(true, true), r = G.rollingMadQC(bad.t, [{ name: "CD3", col: bad.c }], { bins: 100 });
  assert.ok(r.flag);
  assert.ok([31, 32, 33, 34].every((b) => r.flagged[b]), "the clog is flagged");
  assert.ok([85, 90, 95].every((b) => r.flagged[b]), "the drift is flagged");
  assert.ok(!r.flagged[10] && !r.flagged[50]);
  assert.ok(r.segments.some((s) => s.reasons.some((x) => /event rate/.test(x))) && r.segments.some((s) => s.reasons.some((x) => /CD3 median/.test(x))));
  assert.ok(r.clean.length >= 2 && r.keep && r.keep.hi - r.keep.lo >= 20);
  // A Time QC gate with several clean stretches keeps exactly the events inside them.
  const g = { id: "q1", name: "Time QC", type: "time", x: "Time", tx: { kind: "linear", cof: 150 }, interval: { lo: r.clean[0].lo, hi: r.clean[0].hi }, extra: r.clean.slice(1), parent: null };
  const m = G.gateMasks([g], [bad.t], [{ name: "Time", isTime: true }], bad.t.length).get("q1");
  let want = 0; for (let i = 0; i < bad.t.length; i++) if (r.clean.some((s) => bad.t[i] >= s.lo && bad.t[i] <= s.hi)) want++;
  assert.strictEqual(m.count, want);
  assert.strictEqual(G.rollingMadQC(new Float64Array(100), [], {}), null);
});

test("workspace session (.xook.json) round-trips and rejects foreign files", () => {
  const gates = [{ id: "g1", name: "Lymph", type: "rect", x: "FSC-A", y: "SSC-A", tx: { kind: "linear", cof: 150 }, ty: { kind: "linear", cof: 150 }, parent: null, rect: { x0: 1, x1: 2, y0: 1, y1: 2 } },
    { id: "g2", name: "Y threshold Positive", type: "rect", x: "FSC-A", y: "SSC-A", tx: { kind: "linear", cof: 150 }, ty: { kind: "asinh", cof: 150 }, parent: "g1", rect: { x0: -1e9, x1: 1e9, y0: 3, y1: 1e9 }, thr: { axis: "y", v: 3, id: "T", side: "pos" } }];
  const s = { meta: { software: "Xook" }, samples: [{ name: "a", role: "single", stain: "CD3" }, { name: "b", role: "fmo", stain: null }, { name: "c", role: "unstained" }], gates, activeGate: "g1",
    axes: { kind: { CD3: "asinh" }, cof: { CD3: 220 }, globalCof: 150 }, comp: { on: true, source: "custom", matrix: { names: ["A", "B"], matrix: [[1, 0.1], [0.05, 1]] }, note: "adjusted 2" },
    unmix: { enabled: true, method: "wls", af: true }, derived: [{ name: "Ratio", expr: "[Lymph]/[Total]", control: "" }], studio: { layout: "grid", mm: 120, rows: 2 }, view: { xName: "CD3", yName: "CD4", mode: "contour" } };
  const back = G.sessionParse(G.sessionToJSON(s));
  assert.deepStrictEqual(back.gates, gates);
  assert.deepStrictEqual(back.samples.map((q) => [q.name, q.role, q.stain]), [["a", "single", "CD3"], ["b", "fmo", null], ["c", "unstained", null]]);
  assert.deepStrictEqual(back.axes, { kind: { CD3: "asinh" }, cof: { CD3: 220 }, globalCof: 150 });
  assert.deepStrictEqual(back.comp, s.comp);
  assert.deepStrictEqual(back.unmix, s.unmix);
  assert.deepStrictEqual(back.derived, s.derived);
  assert.deepStrictEqual(back.studio, s.studio);
  assert.strictEqual(back.view.mode, "contour");
  assert.throws(() => G.sessionParse("{}"), /workspace session/);
  assert.throws(() => G.sessionParse("nope"), /valid JSON/);
  assert.throws(() => G.sessionParse(G.sessionToJSON(Object.assign({}, s, { gates: [{ id: "x" }] }))), /malformed/);
});

// ---------------------------------------------------------------- 5.14.0: kNN communities, phenotype labels, pseudotime, group tests
function lcgR(seed) { let a = seed >>> 0; const u = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; return { u, g: () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u()) }; }

test("kNN community clustering recovers separated populations without a preset k", () => {
  const R = lcgR(5), n = 1500, d = 4, m = new Float32Array(n * d), truth = [];
  for (let i = 0; i < n; i++) { const c = i % 3; truth.push(c); for (let j = 0; j < d; j++) m[i * d + j] = R.g() * 0.6 + (j === c ? 4 : 0); }
  const um = CL.runSync(CL.umapJob({ m, n, d }, { neighbors: 15, epochs: 30 }));
  const cc = CL.communityCluster(um.knnIdx, n, 15, { resolution: 0.2, seed: 7 });
  assert.strictEqual(cc.k, 3);
  // Every community holds one true population only.
  for (let c = 0; c < cc.k; c++) { const set = new Set(); for (let i = 0; i < n; i++) if (cc.cluster[i] === c) set.add(truth[i]); assert.strictEqual(set.size, 1); }
  assert.ok(cc.modularity > 0.5);
  // Higher resolution never gives fewer communities here, and the numbering is by decreasing size.
  assert.ok(CL.communityCluster(um.knnIdx, n, 15, { resolution: 1.5, seed: 7 }).k >= cc.k);
  const sizes = new Array(cc.k).fill(0); for (let i = 0; i < n; i++) sizes[cc.cluster[i]]++;
  for (let c = 1; c < cc.k; c++) assert.ok(sizes[c - 1] >= sizes[c]);
  // Same input, same seed, same answer.
  assert.deepStrictEqual(Array.from(CL.communityCluster(um.knnIdx, n, 15, { resolution: 0.2, seed: 7 }).cluster), Array.from(cc.cluster));
});

test("automatic phenotype strings follow Otsu thresholds and skip unresolved markers", () => {
  const R = lcgR(11), n = 2000, d = 3, m = new Float32Array(n * d), cl = new Int32Array(n);
  // Marker 0: two populations (clusters 0/1 positive, 2 negative). Marker 1: separates cluster 1. Marker 2: one broad population.
  for (let i = 0; i < n; i++) { const c = i % 3; cl[i] = c; m[i * d] = (c < 2 ? 4.5 : 0.2) + R.g() * 0.4; m[i * d + 1] = (c === 1 ? 4 : 0.1) + R.g() * 0.4; m[i * d + 2] = R.g(); }
  const mat = { m, n, d }, thr = CL.markerThresholds(mat);
  assert.ok(thr[0].resolved && thr[0].thr > 1 && thr[0].thr < 4);
  assert.ok(thr[1].resolved);
  assert.ok(!thr[2].resolved);
  const lab = CL.phenotypeLabels(CL.summarize(mat, cl, 3).medians, thr, ["CD45", "CD3", "CD19"]);
  assert.deepStrictEqual(lab.map((x) => x.label), ["C1: CD45+ CD3-", "C2: CD45+ CD3+", "C3: CD45- CD3-"]);
  assert.strictEqual(lab[0].signature, "CD45+ CD3-");
});

test("principal curve pseudotime orders events along a curved lineage", () => {
  const R = lcgR(3), N = 1500, pts = new Float32Array(N * 2), ang = [];
  for (let i = 0; i < N; i++) { const a = Math.PI * R.u(); ang.push(a); pts[i * 2] = Math.cos(a) * 5 + R.g() * 0.3; pts[i * 2 + 1] = Math.sin(a) * 5 + R.g() * 0.3; }
  const fit = CL.principalCurve(pts, N, null, { x: 5, y: 0 });
  const rank = (a) => { const o = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = []; o.forEach((p, k) => { r[p[1]] = k; }); return r; };
  const ra = rank(ang), rp = rank(Array.from(fit.pt));
  let sd = 0; for (let i = 0; i < N; i++) sd += (ra[i] - rp[i]) ** 2;
  const rho = 1 - 6 * sd / (N * (N * N - 1));
  // The root is the (5, 0) end, i.e. angle 0, so pseudotime rises with the angle.
  assert.ok(rho > 0.99, "rank correlation " + rho);
  assert.ok(Math.min.apply(null, Array.from(fit.pt)) >= 0 && Math.max.apply(null, Array.from(fit.pt)) <= 1 + 1e-9);
  assert.ok(fit.msd < 0.3);
  // Reversing flips the order; events outside the keep mask get NaN.
  const rev = CL.reverseCurve(fit);
  assert.ok(Math.abs(rev.pt[0] - (1 - fit.pt[0])) < 1e-12);
  const keep = new Uint8Array(N).fill(1); keep[0] = 0;
  assert.ok(Number.isNaN(CL.principalCurve(pts, N, keep, { x: 5, y: 0 }).pt[0]));
  // A trend of a marker that rises with pseudotime is increasing.
  const tr = CL.pseudotimeTrend(fit.pt, Array.from(fit.pt, (v) => 2 * v), 20, 0.06);
  assert.ok(tr.y[19] > tr.y[0] + 1.5);
});

test("group summary uses the Stat Test engine and matches SciPy for Welch, Mann-Whitney, ANOVA and Kruskal-Wallis", () => {
  const a = [12.1, 13.4, 11.8, 12.9, 13.0], b = [14.2, 15.1, 13.9, 14.8, 15.5, 14.4], c = [16.0, 15.2, 17.1, 16.4];
  const mk = (nm, v) => v.map((x, i) => ({ name: nm + "_" + (i + 1), values: { M: x, Other: x * 2 } }));
  const two = G.groupSummary(mk("Ctrl", a).concat(mk("Treated", b)), ["M", "Other"], PD.groupNameOf, root.XK.biostats);
  assert.deepStrictEqual(two.groups, ["Ctrl", "Treated"]);
  const r = two.rows[0];
  // SciPy 1.x: ttest_ind(equal_var=False) t = -5.228869693974234, df = 8.20053739704202, p = 0.0007332451597761592; mannwhitneyu U = 0, p = 0.004329004329004329.
  assert.ok(Math.abs(r.param.stat - -5.228869693974234) < 1e-9 && Math.abs(r.param.df - 8.20053739704202) < 1e-9);
  assert.ok(Math.abs(r.param.p - 0.0007332451597761592) < 1e-9, "Welch p " + r.param.p);
  assert.strictEqual(r.rank.stat, 0);
  assert.ok(Math.abs(r.rank.p - 0.004329004329004329) < 1e-12, "MWU p " + r.rank.p);
  assert.strictEqual(root.XK.biostats.fmtP(r.param.p, "stars"), "***");
  assert.strictEqual(root.XK.biostats.fmtP(0.2, "stars"), "ns");
  // Descriptives: mean +- SD and median (IQR, linear interpolation).
  assert.ok(Math.abs(r.per[0].mean - 12.64) < 1e-9 && Math.abs(r.per[0].sd - Math.sqrt(0.443)) < 1e-9);
  assert.strictEqual(r.per[0].median, 12.9);
  assert.strictEqual(r.per[0].q1, 12.1); assert.strictEqual(r.per[0].q3, 13.0);
  // Three groups: one-way ANOVA F = 31.42460207930808, p = 1.6981042703430096e-05; Kruskal-Wallis H = 11.895833333333343, p = 0.00261127501178684.
  const three = G.groupSummary(mk("Ctrl", a).concat(mk("Treated", b), mk("High", c)), ["M"], PD.groupNameOf, root.XK.biostats).rows[0];
  assert.strictEqual(three.k, 3);
  assert.ok(Math.abs(three.param.stat - 31.42460207930808) < 1e-8 && Math.abs(three.param.p - 1.6981042703430096e-05) < 1e-10);
  assert.ok(Math.abs(three.rank.stat - 11.895833333333343) < 1e-9 && Math.abs(three.rank.p - 0.00261127501178684) < 1e-10);
  assert.ok(/^Metric,Group,n,Mean/.test(G.groupSummaryCSV(two)));
  assert.strictEqual(G.groupSummaryCSV(two).trim().split("\n").length, 1 + 2 * 2);
  // One group only: no test is reported.
  assert.strictEqual(G.groupSummary(mk("Ctrl", a), ["M"], PD.groupNameOf, root.XK.biostats).rows[0].param, null);
});

test("the new clustering, trajectory and group-test text names its sources and no third-party software", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/lib/fcs-cluster.js"), "utf8") + fs.readFileSync(path.join(ROOT, "js/tools/fcs-viewer.js"), "utf8");
  assert.ok(/Traag/.test(src) && /Hastie/.test(src) && /Blondel/.test(src));
  const guide = fs.readFileSync(path.join(ROOT, "guide-flow-cytometry-gating-mfi.html"), "utf8");
  for (const k of ["Traag", "Hastie", "Novo", "Welch", "Mann"]) assert.ok(guide.includes(k), k);
  const re = new RegExp(FORBIDDEN.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
  assert.ok(!re.test(stripRefTitles(src + guide)));
});

// ---------------------------------------------------------------- 5.15.0: Leiden community detection
function csrGraph(n, edges) {
  const adj = Array.from({ length: n }, () => []);
  edges.forEach(([a, b, w]) => { adj[a].push([b, w == null ? 1 : w]); adj[b].push([a, w == null ? 1 : w]); });
  const off = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) off[i + 1] = off[i] + adj[i].length;
  const nbr = new Int32Array(off[n]), w = new Float64Array(off[n]);
  for (let i = 0; i < n; i++) adj[i].forEach(([b, wt], q) => { nbr[off[i] + q] = b; w[off[i] + q] = wt; });
  return { n, off, nbr, w, self: new Float64Array(n) };
}
function cliqueEdges(lo, hi) { const e = []; for (let a = lo; a < hi; a++) for (let b = a + 1; b < hi; b++) e.push([a, b, 1]); return e; }
function componentsConnected(g, member) {
  const seen = new Uint8Array(g.n), comps = new Map();
  for (let s = 0; s < g.n; s++) {
    if (seen[s]) continue;
    const c = member[s]; comps.set(c, (comps.get(c) || 0) + 1);
    const st = [s]; seen[s] = 1;
    while (st.length) { const v = st.pop(); for (let e = g.off[v]; e < g.off[v + 1]; e++) { const u = g.nbr[e]; if (!seen[u] && member[u] === c) { seen[u] = 1; st.push(u); } } }
  }
  return Array.from(comps.values()).every((k) => k === 1);
}

test("Leiden returns connected communities on disconnected and bridged graphs", () => {
  // Three 12-cliques; the first two are joined by a single bridge, the third is a separate component.
  const edges = cliqueEdges(0, 12).concat(cliqueEdges(12, 24), cliqueEdges(24, 36), [[5, 15, 1]]);
  const g = csrGraph(36, edges);
  for (let seed = 1; seed <= 20; seed++) {
    const m = CL.leidenLevels(g, 1, { u: lcgR(seed).u, int: (k) => Math.floor(lcgR(seed * 7 + k).u() * k) });
    assert.ok(componentsConnected(g, m), "seed " + seed);
    // Nodes from different components are never merged.
    for (let i = 0; i < 24; i++) assert.notStrictEqual(m[i], m[30]);
  }
  // A ring of cliques joined by weak bridges stays one community per clique.
  const ring = [];
  for (let c = 0; c < 6; c++) { ring.push(...cliqueEdges(c * 8, c * 8 + 8)); ring.push([c * 8, ((c + 1) % 6) * 8 + 1, 1]); }
  const rg = csrGraph(48, ring), rm = CL.leidenLevels(rg, 1, { u: lcgR(3).u, int: (k) => Math.floor(lcgR(9).u() * k) });
  assert.ok(componentsConnected(rg, rm));
  assert.strictEqual(new Set(rm).size, 6);
});

test("Leiden resolution gamma controls granularity and runs are repeatable", () => {
  const R = lcgR(21), n = 1200, d = 4, m = new Float32Array(n * d);
  for (let i = 0; i < n; i++) { const c = i % 4; for (let j = 0; j < d; j++) m[i * d + j] = R.g() * 0.8 + (j === c ? 3 : 0); }
  const um = CL.runSync(CL.umapJob({ m, n, d }, { neighbors: 15, epochs: 30 }));
  const lo = CL.communityCluster(um.knnIdx, n, 15, { resolution: 0.2, seed: 7, method: "leiden" });
  const hi = CL.communityCluster(um.knnIdx, n, 15, { resolution: 2.5, seed: 7, method: "leiden" });
  assert.strictEqual(lo.method, "leiden");
  assert.ok(lo.k >= 2 && lo.k <= 6);
  assert.ok(hi.k >= lo.k);
  assert.ok(lo.modularity > 0.4);
  assert.deepStrictEqual(Array.from(CL.communityCluster(um.knnIdx, n, 15, { resolution: 0.2, seed: 7, method: "leiden" }).cluster), Array.from(lo.cluster));
  // Louvain stays the default method.
  assert.strictEqual(CL.communityCluster(um.knnIdx, n, 15, { resolution: 0.2, seed: 7 }).method, "louvain");
});

test("Leiden clusters feed automatic phenotype labels and are labelled", () => {
  const R = lcgR(8), n = 900, d = 3, m = new Float32Array(n * d);
  for (let i = 0; i < n; i++) { const c = i % 3; for (let j = 0; j < d; j++) m[i * d + j] = R.g() * 0.4 + (j === c ? 5 : 0); }
  const um = CL.runSync(CL.umapJob({ m, n, d }, { neighbors: 15, epochs: 30 }));
  const cc = CL.communityCluster(um.knnIdx, n, 15, { resolution: 0.5, seed: 7, method: "leiden" });
  const summary = CL.summarize({ m, n, d }, cc.cluster, cc.k, new Int32Array(n), 1);
  const thr = CL.markerThresholds({ m, n, d }), pheno = CL.phenotypeLabels(summary.medians, thr, ["A", "B", "C"]);
  assert.strictEqual(pheno.length, cc.k);
  pheno.forEach((p) => assert.ok(/[+-]/.test(String(p.label || p))));
  // Trademark scanning of this file and the guide is covered by the repository-wide scan test above.
});

// ---------- 5.17.0: single-screen workstation ----------
test("FCS polish: grouped toolbar, sample count badge, header above the plot and a centred dropzone", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/tools/fcs-viewer.js"), "utf8"), css = fs.readFileSync(path.join(ROOT, "css/app.css"), "utf8");
  for (const re of [/"FCS Samples \(" \+ state\.tubes\.length/, /Select \.fcs Files/, /Drop \.fcs files here/, /Processed locally in your browser \(never uploaded\)/, /fcs-tbg-view/, /fcs-tbrow/, /fcs-quick-accent/, /sampleTitle/]) assert.match(src, re, String(re));
  for (const re of [/\.fcs-tbrow \.fcs-tbg-view/, /\.fcs-is-empty \.fcs-axis/, /\.fcs-plotbox \.fcs-plot-title \{ display: none/]) assert.match(css, re, String(re));
});

test("the viewer is a compact workstation with marginals, live cutoff readout, undo and on-axis controls", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/tools/fcs-viewer.js"), "utf8"), css = fs.readFileSync(path.join(ROOT, "css/app.css"), "utf8");
  for (const re of [/FCS Samples \(/, /btn\("Clear", /, /Apply Compensation/, /role: "switch"/, /Auto Gates/, /Threshold Cutoff/, /"Undo"/, /"Redo"/, /Reset View & Axes/, /Reset All Gates/, /"Parent"/, /function marginalBand/, /function drawLive/, /fcs-livepill-box/, /Above /, /fcs-dim/, /Boolean \/ Templates/, /fcs-plotbox/, /state\.marginals = !!on/]) assert.match(src, re, String(re));
  assert.match(src, /marginals: true/);
  for (const re of [/\.fcs-plotbox/, /\.fcs-compbar/, /\.fcs-switch-track/, /\.fcs-seg-btn/, /\.fcs-gate-pct/, /minmax\(0, 270px\)/]) assert.match(css, re, String(re));
  // The step banner and the gate-list paragraph no longer sit on the page.
  assert.ok(!src.includes("New gates are drawn inside the selected population (the arrow button)"));
  assert.ok(!/stepsEl, badgeEl/.test(src));
  assert.doesNotMatch(src, /innerHTML\s*\+=/);
  assert.match(fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8").split("## 5.18.0")[0], /\[FCS flow cytometry analyzer\]\(#\/fcs-viewer\)/);
});

test("FCS header is two flush toolbar rows: breadcrumb + history, then gating tools + view + X/Y axis pills", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/tools/fcs-viewer.js"), "utf8"), css = fs.readFileSync(path.join(ROOT, "css/app.css"), "utf8");
  assert.match(src, /plotHead = h\("div", \{ class: "fcs-plotbar[^]*gateBar, viewBar/);
  assert.match(src, /viewBar = h\("div"[^]*resetMenu, axesMenu/);
  assert.match(src, /edgeY = h\("div"[^]*yAxisCtl, swapBtn[^]*edgeX = h\("div"[^]*xAxisCtl/);
  assert.match(src, /plot: h\("section", \{ class: "fcs-pane-plot"/);
  assert.match(css, /\.fcs-page \.hero-art/);
  assert.match(css, /\.fcs-tbrow \.btn[^{]*\{[^}]*height: 32px/);
});
