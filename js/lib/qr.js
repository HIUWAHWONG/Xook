/* Xook - QR codes for labels. Byte mode, error correction level M, versions 1-16.
 * Returns a square matrix of booleans (true = dark module) that the label tools draw as SVG.
 * Implemented here so labels work offline, with no external library. */
(function (root) {
  "use strict";

  // ---- Galois field GF(256) with the QR primitive polynomial 0x11D ----
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

  function rsGenerator(n) {
    let poly = [1];
    for (let i = 0; i < n; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) { next[j] ^= poly[j]; next[j + 1] ^= mul(poly[j], EXP[i]); }
      poly = next;
    }
    return poly;
  }
  function rsEncode(data, ecLen) {
    const gen = rsGenerator(ecLen), res = new Array(ecLen).fill(0);
    for (const byte of data) {
      const factor = byte ^ res[0];
      res.shift(); res.push(0);
      if (factor !== 0) for (let i = 0; i < ecLen; i++) res[i] ^= mul(gen[i + 1], factor);
    }
    return res;
  }

  // ---- Version tables for error correction level M ----
  // [total data codewords, EC codewords per block, blocks group1, data per block g1, blocks g2, data per block g2]
  const VER_M = {
    1: [16, 10, 1, 16, 0, 0], 2: [28, 16, 1, 28, 0, 0], 3: [44, 26, 1, 44, 0, 0], 4: [64, 18, 2, 32, 0, 0],
    5: [86, 24, 2, 43, 0, 0], 6: [108, 16, 4, 27, 0, 0], 7: [124, 18, 4, 31, 0, 0], 8: [154, 22, 2, 38, 2, 39],
    9: [182, 22, 3, 36, 2, 37], 10: [216, 26, 4, 43, 1, 44], 11: [254, 30, 1, 50, 4, 51], 12: [290, 22, 6, 36, 2, 37],
    13: [334, 22, 8, 37, 1, 38], 14: [365, 24, 4, 40, 5, 41], 15: [415, 24, 5, 41, 5, 42], 16: [453, 28, 7, 45, 3, 46],
  };
  const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42],
    9: [6, 26, 46], 10: [6, 28, 50], 11: [6, 30, 54], 12: [6, 32, 58], 13: [6, 34, 62], 14: [6, 26, 46, 66],
    15: [6, 26, 48, 70], 16: [6, 26, 50, 74] };
  // Pre-computed format information for level M and masks 0-7 (15 bits, already XOR-masked).
  const FORMAT_M = [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0];
  // Version information (18 bits) for versions 7 and up.
  const VERSION_BITS = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3, 11: 0x0bbf6, 12: 0x0c762, 13: 0x0d847,
    14: 0x0e60d, 15: 0x0f928, 16: 0x10b78 };

  function utf8(str) {
    const out = [];
    for (const byte of new TextEncoder().encode(str)) out.push(byte);
    return out;
  }

  /** Encode text as a QR matrix. Returns {size, modules: [[bool]]} or throws if the text is too long. */
  function encode(text) {
    const bytes = utf8(String(text));
    let version = 0;
    for (let v = 1; v <= 16; v++) {
      const cap = VER_M[v][0] - 2 - (v >= 10 ? 1 : 0); // mode + length field
      if (bytes.length <= cap) { version = v; break; }
    }
    if (!version) throw new Error("Too much text for a QR code (max about 450 characters).");
    const [totalData, ecLen, g1, d1, g2, d2] = VER_M[version];
    const lenBits = version < 10 ? 8 : 16;

    // ---- bit stream: mode 0100 (byte), length, data, terminator, pad ----
    const bits = [];
    const push = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push((value >> i) & 1); };
    push(0b0100, 4);
    push(bytes.length, lenBits);
    for (const b of bytes) push(b, 8);
    for (let i = 0; i < 4 && bits.length < totalData * 8; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
    for (let i = 0; data.length < totalData; i++) data.push(i % 2 ? 0x11 : 0xec);

    // ---- split into blocks, add error correction, interleave ----
    const blocks = [], ecBlocks = [];
    let pos = 0;
    for (let i = 0; i < g1 + g2; i++) {
      const n = i < g1 ? d1 : d2;
      const block = data.slice(pos, pos + n); pos += n;
      blocks.push(block); ecBlocks.push(rsEncode(block, ecLen));
    }
    const finalBytes = [];
    for (let i = 0; i < Math.max(d1, d2); i++) for (const b of blocks) if (i < b.length) finalBytes.push(b[i]);
    for (let i = 0; i < ecLen; i++) for (const b of ecBlocks) finalBytes.push(b[i]);

    // ---- place modules ----
    const size = version * 4 + 17;
    const m = Array.from({ length: size }, () => new Array(size).fill(null)); // null = free
    const set = (r, c, v) => { if (r >= 0 && c >= 0 && r < size && c < size) m[r][c] = v; };
    const finder = (r0, c0) => {
      for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
        const rr = r0 + r, cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const inRing = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6));
        const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        set(rr, cc, inRing || inCore);
      }
    };
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
    for (let i = 8; i < size - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const r of ALIGN[version]) for (const c of ALIGN[version]) {
      if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 9) || (r >= size - 9 && c <= 8)) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++)
        set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
    set(size - 8, 8, true); // dark module
    // Reserve format areas
    for (let i = 0; i < 9; i++) { if (m[8][i] === null) set(8, i, false); if (m[i][8] === null) set(i, 8, false); }
    for (let i = 0; i < 8; i++) { if (m[8][size - 1 - i] === null) set(8, size - 1 - i, false); if (m[size - 1 - i][8] === null) set(size - 1 - i, 8, false); }
    const reserved = m.map((row) => row.map((v) => v !== null));
    if (version >= 7) for (let i = 0; i < 18; i++) { reserved[Math.floor(i / 3)][size - 11 + (i % 3)] = true; reserved[size - 11 + (i % 3)][Math.floor(i / 3)] = true; }

    // Zigzag data placement
    let bi = 0;
    const bitAt = (i) => (i >> 3) < finalBytes.length && ((finalBytes[i >> 3] >> (7 - (i & 7))) & 1) === 1;
    for (let right = size - 1; right > 0; right -= 2) {
      if (right === 6) right = 5;
      for (let v = 0; v < size; v++) {
        for (let k = 0; k < 2; k++) {
          const c = right - k;
          const upward = ((right + 1) & 2) === 0;
          const r = upward ? size - 1 - v : v;
          if (reserved[r][c]) continue;
          m[r][c] = bi < finalBytes.length * 8 ? bitAt(bi) : false;
          bi++;
        }
      }
    }

    // ---- masking: try all 8, keep the lowest penalty ----
    const maskFns = [
      (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
    ];
    let best = null, bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      const t = m.map((row, r) => row.map((v, c) => (reserved[r][c] ? v : v !== maskFns[mask](r, c) ? true : false)));
      // format info
      const fmt = FORMAT_M[mask];
      for (let i = 0; i < 15; i++) {
        const bit = ((fmt >> i) & 1) === 1;
        // Copy 1: down the left of the top-right finder, and right of the top-left finder (qrcode.js order)
        if (i < 6) t[i][8] = bit; else if (i < 8) t[i + 1][8] = bit; else t[size - 15 + i][8] = bit;
        // Copy 2
        if (i < 8) t[8][size - 1 - i] = bit; else if (i === 8) t[8][7] = bit; else t[8][14 - i] = bit;
      }
      if (version >= 7) {
        const vb = VERSION_BITS[version];
        for (let i = 0; i < 18; i++) {
          const bit = ((vb >> i) & 1) === 1;
          t[Math.floor(i / 3)][size - 11 + (i % 3)] = bit;
          t[size - 11 + (i % 3)][Math.floor(i / 3)] = bit;
        }
      }
      const score = penalty(t, size);
      if (score < bestScore) { bestScore = score; best = t; }
    }
    return { size, modules: best, version };
  }

  function penalty(m, size) {
    let p = 0;
    // Rule 1: runs of five or more
    for (let i = 0; i < size; i++) {
      for (const line of [m[i], m.map((r) => r[i])]) {
        let run = 1;
        for (let j = 1; j < size; j++) {
          if (line[j] === line[j - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; }
          else run = 1;
        }
      }
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++)
      if (m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) p += 3;
    // Rule 3: finder-like patterns
    const pat = [true, false, true, true, true, false, true, false, false, false, false];
    const rpat = pat.slice().reverse();
    for (let r = 0; r < size; r++) for (let c = 0; c <= size - 11; c++) {
      const row = m[r].slice(c, c + 11), col = m.slice(0, size).map((x) => x[r]).slice(c, c + 11);
      for (const p11 of [pat, rpat]) {
        if (row.every((v, i) => v === p11[i])) p += 40;
        if (col.every((v, i) => v === p11[i])) p += 40;
      }
    }
    // Rule 4: dark/light balance
    let dark = 0;
    for (const row of m) for (const v of row) if (v) dark++;
    p += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
    return p;
  }

  /** SVG path data for a QR matrix, one module = 1 unit. */
  function pathData(qr) {
    let d = "";
    for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++)
      if (qr.modules[r][c]) d += `M${c} ${r}h1v1h-1z`;
    return d;
  }

  const api = { encode, pathData };
  root.XK = root.XK || {};
  root.XK.qr = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
