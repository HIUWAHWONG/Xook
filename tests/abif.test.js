/* The .ab1 reader, against a file this test builds byte by byte.
 *
 * There is no sample trace in the repository, so the fixture is written here to the published ABIF
 * layout. That also means the test fails if the reader and the format drift apart, rather than if
 * one particular instrument's file changes.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
// Load it as a browser would - the real wrapper, against a stand-in global - so that a module
// hanging itself off the wrong object fails here rather than on the page.
const root = {};
new Function("globalThis", fs.readFileSync(path.join(ROOT, "js/lib/abif.js"), "utf8"))(root);
assert.ok(root.XK && root.XK.abif, "the module must attach itself to root.XK");
const A = root.XK.abif;

const TYPE = { BYTE: 1, CHAR: 2, SHORT: 4, LONG: 5 };

/** Build an ABIF file from a list of tags, putting short values inline the way the format does. */
function buildAbif(tags) {
  const bodies = [];
  const entries = tags.map((t) => {
    let buf;
    if (t.type === TYPE.CHAR) buf = Buffer.from(t.value, "latin1");
    else if (t.type === TYPE.BYTE) buf = Buffer.from(t.value);
    else if (t.type === TYPE.SHORT) {
      buf = Buffer.alloc(t.value.length * 2);
      t.value.forEach((v, i) => buf.writeInt16BE(v, i * 2));
    } else {
      buf = Buffer.alloc(t.value.length * 4);
      t.value.forEach((v, i) => buf.writeInt32BE(v, i * 4));
    }
    return { ...t, buf, count: t.type === TYPE.CHAR ? buf.length : t.value.length };
  });

  const headerLen = 6 + 28;
  const dirLen = entries.length * 28;
  let at = headerLen + dirLen;
  for (const e of entries) {
    if (e.buf.length > 4) { e.at = at; at += e.buf.length; bodies.push(e); }
  }
  const out = Buffer.alloc(at);
  out.write("ABIF", 0, "latin1");
  out.writeInt16BE(101, 4);

  const writeEntry = (off, name, number, type, size, count, bytes, offsetOrInline) => {
    out.write(name, off, "latin1");
    out.writeInt32BE(number, off + 4);
    out.writeInt16BE(type, off + 8);
    out.writeInt16BE(size, off + 10);
    out.writeInt32BE(count, off + 12);
    out.writeInt32BE(bytes, off + 16);
    if (Buffer.isBuffer(offsetOrInline)) offsetOrInline.copy(out, off + 20);
    else out.writeInt32BE(offsetOrInline, off + 20);
    out.writeInt32BE(0, off + 24);
  };

  // The root entry describes the directory itself.
  writeEntry(6, "tdir", 1, TYPE.LONG, 28, entries.length, entries.length * 28, headerLen);
  entries.forEach((e, i) => {
    const size = e.type === TYPE.CHAR || e.type === TYPE.BYTE ? 1 : e.type === TYPE.SHORT ? 2 : 4;
    const inline = e.buf.length <= 4 ? Buffer.concat([e.buf, Buffer.alloc(4 - e.buf.length)]) : e.at;
    writeEntry(headerLen + i * 28, e.name, e.number, e.type, size, e.count, e.buf.length, inline);
  });
  for (const e of bodies) e.buf.copy(out, e.at);
  return out;
}

// Four channels in the file's own order, which here is deliberately not ACGT.
const chan = {
  G: [10, 900, 10, 10, 10, 10],
  A: [10, 10, 880, 10, 10, 10],
  T: [10, 10, 200, 950, 10, 10],
  C: [10, 10, 10, 10, 870, 10],
};
const file = buildAbif([
  { name: "FWO_", number: 1, type: TYPE.CHAR, value: "GATC" },
  { name: "DATA", number: 9, type: TYPE.SHORT, value: chan.G },
  { name: "DATA", number: 10, type: TYPE.SHORT, value: chan.A },
  { name: "DATA", number: 11, type: TYPE.SHORT, value: chan.T },
  { name: "DATA", number: 12, type: TYPE.SHORT, value: chan.C },
  { name: "PBAS", number: 2, type: TYPE.CHAR, value: "GATC" },
  { name: "PLOC", number: 2, type: TYPE.SHORT, value: [1, 2, 3, 4] },
  { name: "PCON", number: 2, type: TYPE.BYTE, value: [40, 38, 12, 41] },
  { name: "SMPL", number: 1, type: TYPE.CHAR, value: "test-read" },
]);

test("the reader follows the file's own channel order", () => {
  const t = A.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  assert.strictEqual(t.order, "GATC");
  // FWO_ says DATA 9 is G, 10 is A, 11 is T, 12 is C. Assuming ACGT here swaps the colours, which
  // is the one mistake in this format that still produces a plausible-looking picture.
  assert.deepStrictEqual(t.traces.G, chan.G);
  assert.deepStrictEqual(t.traces.A, chan.A);
  assert.deepStrictEqual(t.traces.T, chan.T);
  assert.deepStrictEqual(t.traces.C, chan.C);
});

test("base calls, peak positions and quality come back as written", () => {
  const t = A.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  assert.strictEqual(t.bases, "GATC");
  assert.deepStrictEqual(t.locs, [1, 2, 3, 4]);
  assert.deepStrictEqual(t.quals, [40, 38, 12, 41]);
  assert.strictEqual(t.sample, "test-read");
  assert.strictEqual(t.version, 101);
});

test("a value of four bytes or fewer is read from the offset field, not from it", () => {
  // PLOC above is 8 bytes and lives in the body; PCON is 4 and is stored inline. Both must read.
  const t = A.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  assert.deepStrictEqual(t.quals, [40, 38, 12, 41], "the inline case");
  assert.strictEqual(t.bases.length, 4, "and a 4-char string, also inline");
});

test("a second peak at a called position is reported as mixed", () => {
  const t = A.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  const mixed = A.mixedBases(t, 0.2);
  // At position 2 the A channel is 880 and T is 200: 0.227, over the threshold, under 0.25.
  assert.strictEqual(mixed.length, 1);
  assert.strictEqual(mixed[0].position, 2);
  assert.strictEqual(mixed[0].primary, "A");
  assert.strictEqual(mixed[0].secondary, "T");
  assert.ok(Math.abs(mixed[0].ratio - 200 / 880) < 1e-12);
  assert.strictEqual(A.mixedBases(t, 0.25).length, 0, "and not at the usual 25% threshold");
});

test("a file that is not ABIF is refused, rather than read as zeros", () => {
  const junk = Buffer.alloc(64);
  junk.write("RIFF", 0, "latin1");
  assert.throws(() => A.parse(junk.buffer.slice(0, 64)), /not an \.ab1 file/);
  assert.throws(() => A.parse(Buffer.alloc(8).buffer), /too short/);
});

test("the synthetic trace is deterministic and has a peak under every call", () => {
  const seq = "ACGTACGTAC";
  const a = A.synthetic(seq, { het: [4] });
  const b = A.synthetic(seq, { het: [4] });
  assert.deepStrictEqual(a.traces.A, b.traces.A, "the same sequence gives the same trace");
  assert.strictEqual(a.bases, seq);
  assert.strictEqual(a.locs.length, seq.length);
  assert.strictEqual(a.quals.length, seq.length);
  for (let i = 0; i < seq.length; i++) {
    const at = a.locs[i], called = seq[i];
    const others = ["A", "C", "G", "T"].filter((k) => k !== called);
    if (i === 4) continue;                        // the heterozygous one is meant to be ambiguous
    for (const k of others) assert.ok(a.traces[called][at] > a.traces[k][at],
      `at call ${i} the ${called} channel should be the tallest, not ${k}`);
  }
  const mixed = A.mixedBases(a, 0.25);
  assert.strictEqual(mixed.length, 1, "only the position asked for looks mixed");
  assert.strictEqual(mixed[0].index, 4);
});
