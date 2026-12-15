/* ABIF (.ab1) reader: Applied Biosystems' container for a Sanger trace.
 *
 * The format is a header, one root directory entry that says where the directory lives, and then a
 * list of 28-byte entries, each naming a tag and pointing at its data. Everything is big-endian,
 * and - the part that catches people out - when a value fits in four bytes it is stored *in* the
 * offset field rather than at it.
 *
 * Reference: Applied Biosystems, "ABIF File Format" specification (2006, revision 2).
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const TYPE = { BYTE: 1, CHAR: 2, WORD: 3, SHORT: 4, LONG: 5, FLOAT: 7, DOUBLE: 8, PSTRING: 18, CSTRING: 19 };

  /** One directory entry, 28 bytes. */
  function entryAt(view, at) {
    const name = String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
    return {
      name, number: view.getInt32(at + 4), type: view.getInt16(at + 8), size: view.getInt16(at + 10),
      count: view.getInt32(at + 12), bytes: view.getInt32(at + 16),
      // Four bytes or fewer live in the offset field itself, so keep both readings of it.
      offset: view.getInt32(at + 20), inline: at + 20,
    };
  }

  function readEntry(view, e) {
    const at = e.bytes <= 4 ? e.inline : e.offset;
    if (at < 0 || at + e.bytes > view.byteLength) throw new Error("tag " + e.name + " points outside the file");
    const out = [];
    switch (e.type) {
      case TYPE.BYTE: for (let i = 0; i < e.count; i++) out.push(view.getUint8(at + i)); return out;
      case TYPE.CHAR: {
        let s = "";
        for (let i = 0; i < e.count; i++) s += String.fromCharCode(view.getUint8(at + i));
        return s;
      }
      case TYPE.WORD: for (let i = 0; i < e.count; i++) out.push(view.getUint16(at + i * 2)); return out;
      case TYPE.SHORT: for (let i = 0; i < e.count; i++) out.push(view.getInt16(at + i * 2)); return out;
      case TYPE.LONG: for (let i = 0; i < e.count; i++) out.push(view.getInt32(at + i * 4)); return out;
      case TYPE.FLOAT: for (let i = 0; i < e.count; i++) out.push(view.getFloat32(at + i * 4)); return out;
      case TYPE.DOUBLE: for (let i = 0; i < e.count; i++) out.push(view.getFloat64(at + i * 8)); return out;
      case TYPE.PSTRING: {
        const n = view.getUint8(at);
        let s = "";
        for (let i = 0; i < n; i++) s += String.fromCharCode(view.getUint8(at + 1 + i));
        return s;
      }
      case TYPE.CSTRING: {
        let s = "";
        for (let i = 0; i < e.count; i++) {
          const c = view.getUint8(at + i);
          if (!c) break;
          s += String.fromCharCode(c);
        }
        return s;
      }
      default: return null;   // a type this reader does not need
    }
  }

  /**
   * Read an .ab1 file.
   *
   * Returns the four processed traces keyed by base, the base calls, where each call sits in the
   * trace, and the per-call quality. Channel order comes from the file's own FWO_ tag rather than
   * being assumed: it is not the same on every instrument, and guessing it swaps the colours.
   */
  function parse(buffer) {
    const view = new DataView(buffer);
    if (view.byteLength < 34) throw new Error("too short to be an .ab1 file");
    const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    if (magic !== "ABIF") throw new Error("not an .ab1 file (it does not start with ABIF)");

    const root = entryAt(view, 6);
    const dir = [];
    for (let i = 0; i < root.count; i++) {
      const e = entryAt(view, root.offset + i * 28);
      dir.push(e);
    }
    const find = (name, number) => dir.find((e) => e.name === name && (number === undefined || e.number === number));
    const get = (name, number) => { const e = find(name, number); return e ? readEntry(view, e) : null; };

    const order = (get("FWO_", 1) || "GATC").toUpperCase();
    if (!/^[ACGT]{4}$/.test(order)) throw new Error("the channel order tag is not four bases");

    // 9-12 are the processed traces; 1-4 are raw. Processed is what the base caller saw.
    const channels = [9, 10, 11, 12].map((n) => get("DATA", n));
    if (channels.some((c) => !c)) throw new Error("this file has no processed trace data (DATA 9-12)");

    const traces = {};
    order.split("").forEach((base, i) => { traces[base] = channels[i]; });

    const bases = (get("PBAS", 2) || get("PBAS", 1) || "").toUpperCase();
    const locs = get("PLOC", 2) || get("PLOC", 1) || [];
    const quals = get("PCON", 2) || get("PCON", 1) || [];
    const sample = get("SMPL", 1) || "";

    return { version: view.getInt16(4), order, traces, bases, locs, quals, sample,
      tags: dir.map((e) => e.name + String(e.number)) };
  }

  /**
   * Which calls look like two bases at once.
   *
   * At each called peak, compare the tallest channel with the next tallest. A real heterozygous
   * position gives two peaks of comparable height at the same place; the usual working threshold is
   * a second peak at 20-30% of the first. This is a flag for a human to look at the trace, not a
   * genotype: dye blobs, a slipped poly-A and the edge of a read all produce the same pattern.
   */
  function mixedBases(trace, threshold) {
    const t = threshold === undefined ? 0.25 : threshold;
    const out = [];
    const keys = Object.keys(trace.traces);
    for (let i = 0; i < trace.locs.length; i++) {
      const at = trace.locs[i];
      const heights = keys.map((k) => ({ base: k, h: trace.traces[k][at] || 0 })).sort((a, b) => b.h - a.h);
      if (!heights[0].h) continue;
      const ratio = heights[1].h / heights[0].h;
      if (ratio >= t) out.push({ index: i, position: at, called: trace.bases[i] || "N",
        primary: heights[0].base, secondary: heights[1].base, ratio });
    }
    return out;
  }

  /**
   * A trace made up from a sequence, so the viewer has something to show without a file.
   *
   * Deterministic: the same sequence always gives the same picture, which keeps the exported SVG
   * and the tests stable. `het` lists positions (0-based) to make look heterozygous.
   */
  function synthetic(seq, opts) {
    opts = opts || {};
    const spacing = opts.spacing || 12, width = opts.width || 3.6, peak = opts.peak || 900;
    const het = new Set(opts.het || []);
    const n = seq.length, len = (n + 2) * spacing;
    const traces = { A: new Array(len).fill(0), C: new Array(len).fill(0), G: new Array(len).fill(0), T: new Array(len).fill(0) };
    const locs = [], quals = [];
    // A small, repeatable pseudo-random source: a trace with no noise at all looks like a diagram.
    let seed = 20261209;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

    for (let i = 0; i < n; i++) {
      const base = seq[i].toUpperCase();
      if (!traces[base]) continue;
      const centre = (i + 1) * spacing;
      locs.push(centre);
      const mixed = het.has(i);
      const other = { A: "G", G: "A", C: "T", T: "C" }[base];
      const main = peak * (mixed ? 0.55 : 1) * (0.82 + 0.3 * rnd());
      for (let d = -spacing; d <= spacing; d++) {
        const x = centre + d;
        if (x < 0 || x >= len) continue;
        const g = Math.exp(-(d * d) / (2 * width * width));
        traces[base][x] += main * g;
        if (mixed) traces[other][x] += main * 0.85 * g;
      }
      // Quality falls off towards the end of a read, the way a real one does.
      const q = Math.round(Math.max(8, Math.min(62, 58 - Math.pow(i / n, 3) * 45 - rnd() * 4)));
      quals.push(mixed ? Math.min(q, 18) : q);
    }
    for (const k of Object.keys(traces)) for (let x = 0; x < len; x++) traces[k][x] += 8 + rnd() * 14;

    return { version: 0, order: "ACGT", traces, bases: seq.toUpperCase(), locs, quals,
      sample: opts.name || "synthetic trace", tags: [], synthetic: true };
  }

  XK.abif = { parse, mixedBases, synthetic, TYPE };
})(typeof globalThis !== "undefined" ? globalThis : this);
