/* FCS reader: ISAC Flow Cytometry Standard 2.0, 3.0, 3.1 and 3.2, including 3.2 per-channel $PnDATATYPE
 * (a file may mix integer, float and double channels).
 *
 * A file is a 58-byte ASCII header that gives the byte ranges of the TEXT, DATA and ANALYSIS segments,
 * a TEXT segment of delimiter-separated keyword/value pairs, and the DATA segment of list-mode events.
 * Real files bend the rules in predictable ways, and this reader is written around them:
 *   - the header offsets are 8 digits wide, so a DATA segment past 99,999,999 bytes is written as 0
 *     there and the real range is only in $BEGINDATA / $ENDDATA of TEXT;
 *   - the TEXT delimiter is whatever byte 0 of TEXT is (any ASCII character, including control codes),
 *     and a delimiter inside a keyword or value is written twice;
 *   - $BYTEORD can be little-endian (1,2,3,4), big-endian (4,3,2,1) or a rarer permutation;
 *   - integer channels may be narrower than their storage ($PnB 10 in 16 bits) and are cut to $PnR;
 *   - $SPILLOVER (or the older $SPILL) carries the compensation matrix, which is inverted here.
 * Only open FCS is read. Multi-dataset files ($NEXTDATA) yield the first dataset, with a warning.
 * No file is ever sent anywhere: the parser takes an ArrayBuffer and returns typed arrays.
 *
 * Integrity guard: every quirk repaired on the way (a $SPILLOVER whose size disagrees with its values, a missing
 * $PnN, an unusual TEXT delimiter, a missing $DATATYPE) is listed in the result's `repairs` array, so the
 * interface can warn the user to check the compensation matrix. Nothing is repaired silently.
 *
 * Reference: Spidlen et al. (2021), "Data File Standard for Flow Cytometry, Version FCS 3.2", Cytometry Part A
 * 99(1):100-102, doi:10.1002/cyto.a.24225.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const MIDDOT = "\u00b7";

  /** Decode a byte range to text: UTF-8 when it is valid, else Latin-1 (older files are not UTF-8). */
  function decode(bytes, from, to) {
    const slice = bytes.subarray(from, to);
    let ascii = true;
    for (let i = 0; i < slice.length; i++) if (slice[i] > 127) { ascii = false; break; }
    if (ascii) { let s = ""; for (let i = 0; i < slice.length; i += 8192) s += String.fromCharCode.apply(null, slice.subarray(i, i + 8192)); return s; }
    if (typeof TextDecoder !== "undefined") {
      try { return new TextDecoder("utf-8", { fatal: true }).decode(slice); } catch (e) { /* not UTF-8 */ }
    }
    let s = "";
    for (let i = 0; i < slice.length; i++) s += String.fromCharCode(slice[i]);
    return s;
  }

  /**
   * Split TEXT into keyword/value pairs with a character-level scanner. byte 0 is the delimiter.
   * Two delimiters in a row are one literal delimiter inside a token, never a separator, so a marker
   * such as "CD4//CD8" reads back as "CD4/CD8" and every later pair stays in step.
   */
  function parseText(bytes, start, end) {
    const delim = bytes[start];
    const tokens = [];
    let cur = [];
    let i = start + 1;
    const flush = () => { tokens.push(cur); cur = []; };
    while (i < end) {
      const b = bytes[i];
      if (b === delim) {
        if (i + 1 < end && bytes[i + 1] === delim) { cur.push(delim); i += 2; continue; }
        flush(); i++; continue;
      }
      cur.push(b); i++;
    }
    // A segment that stops without its closing delimiter still holds a last token.
    if (cur.length) flush();
    const toStr = (arr) => decode(Uint8Array.from(arr), 0, arr.length);
    const params = {};
    const warnings = [];
    for (let t = 0; t + 1 < tokens.length; t += 2) {
      const key = toStr(tokens[t]).trim().toUpperCase();
      if (!key) { warnings.push("An empty keyword in TEXT was skipped."); continue; }
      params[key] = toStr(tokens[t + 1]).trim();
    }
    if (tokens.length % 2) warnings.push("TEXT ends with a keyword that has no value; it was dropped.");
    return { params, delimiter: delim, warnings };
  }

  const num = (v) => { const n = Number(String(v == null ? "" : v).trim()); return isFinite(n) && String(v).trim() !== "" ? n : NaN; };

  /** Look a keyword up with or without its leading dollar sign. */
  function kw(p, name) {
    const k = name.toUpperCase();
    if (p["$" + k] !== undefined) return p["$" + k];
    return p[k];
  }

  /** ceil(log2(n)) for an integer n >= 1, exactly. */
  function bitsFor(range) {
    let bits = 0, v = 1;
    while (v < range && bits < 53) { v *= 2; bits++; }
    return bits;
  }

  /** The 8-character right-justified header fields. */
  function headerInt(bytes, at) {
    const s = decode(bytes, at, at + 8).trim();
    if (!s) return 0;
    const n = Number(s);
    return isFinite(n) && n >= 0 ? Math.floor(n) : NaN;
  }

  /**
   * Resolve the DATA byte range. The header is used when it is usable; when it is 0 (too large for
   * 8 digits), inverted or beyond the file, $BEGINDATA / $ENDDATA decide. The end is last because a
   * writer that miscounts it loses nothing: the event count and size are what bound the read.
   */
  function resolveData(h, params, fileLen) {
    const warn = [];
    let start = h.dataStart, end = h.dataEnd;
    const tStart = num(kw(params, "BEGINDATA")), tEnd = num(kw(params, "ENDDATA"));
    let source = "header";
    const bad = (s, e) => !(s > 0) || !(e >= s) || s >= fileLen;
    if (bad(start, end)) {
      if (tStart > 0 && tEnd >= tStart) { start = tStart; end = tEnd; source = "TEXT"; warn.push("DATA offsets were taken from $BEGINDATA/$ENDDATA because the header offsets are 0 or invalid."); }
      else if (start > 0 && start < fileLen) { end = NaN; warn.push("The DATA end offset is missing or invalid; the event count decides how much is read."); }
      else if (tStart > 0 && tStart < fileLen) { start = tStart; end = NaN; source = "TEXT"; }
    }
    return { start, end, source, warnings: warn };
  }

  /** Read the integer value of `nbytes` bytes at `p`, given a byte-significance list (1 = least significant). */
  function readUint(view, p, nbytes, order) {
    let v = 0;
    for (let k = 0; k < nbytes; k++) v += view.getUint8(p + k) * Math.pow(256, order[k] - 1);
    return v;
  }

  /** Parse the $BYTEORD list into a per-position significance array for a width, or null if unusable. */
  function byteOrder(text, width) {
    const parts = String(text || "").split(/[,\s]+/).map(Number).filter((n) => isFinite(n));
    if (!parts.length) return null;
    const littleFull = parts.every((v, i) => v === i + 1);
    const bigFull = parts.every((v, i) => v === parts.length - i);
    const lsb = (n) => Array.from({ length: n }, (_, i) => i + 1);
    const msb = (n) => Array.from({ length: n }, (_, i) => n - i);
    if (parts.length === width) {
      const sorted = parts.slice().sort((a, b) => a - b);
      if (!sorted.every((v, i) => v === i + 1)) return null;
      return { order: parts, little: littleFull, big: bigFull };
    }
    // A list of another length: an ordinary little or big endian list is applied at this width.
    if (littleFull) return { order: lsb(width), little: true, big: false };
    if (bigFull) return { order: msb(width), little: false, big: true };
    return null;
  }

  /**
   * Build the channel table from $PnN, $PnS, $PnB, $PnR, $PnE, $PnG.
   * `label` is what the interface shows: "$PnN \u00b7 $PnS" when a stain name ($PnS) exists and differs from
   * the detector name, and the bare $PnN otherwise. A missing, empty or whitespace-only $PnS never leaves a
   * trailing separator and the text "undefined" is never produced.
   */
  function channelTable(params, n, repairs) {
    const out = [];
    for (let i = 1; i <= n; i++) {
      const stainRaw = kw(params, "P" + i + "S");
      let name = String(kw(params, "P" + i + "N") || "").trim();
      if (!name) {
        // A missing $PnN falls back to the stain name, then to a positional name that stays unique.
        const st = stainRaw == null ? "" : String(stainRaw).trim();
        name = st && !out.some((c) => c.name === st) ? st : "P" + i;
        if (repairs) repairs.push("Channel " + i + " has no $P" + i + "N name; it is called " + name + ".");
      }
      const stain = stainRaw == null ? "" : String(stainRaw).trim();
      const bitsRaw = String(kw(params, "P" + i + "B") || "").trim();
      const range = num(kw(params, "P" + i + "R"));
      const e = String(kw(params, "P" + i + "E") || "0,0").split(",").map(Number);
      const gain = num(kw(params, "P" + i + "G"));
      const dt = String(kw(params, "P" + i + "DATATYPE") || "").trim().toUpperCase();
      out.push({
        index: i - 1, name, stain,
        label: stain && stain !== name ? name + " " + MIDDOT + " " + stain : name,
        bits: bitsRaw === "*" ? 0 : num(bitsRaw), variable: bitsRaw === "*",
        range: isFinite(range) ? range : NaN,
        log: { decades: isFinite(e[0]) ? e[0] : 0, offset: isFinite(e[1]) ? e[1] : 0 },
        gain: isFinite(gain) && gain > 0 ? gain : 1,
        datatype: /^[FDIA]$/.test(dt) ? dt : "",
        isTime: /^time$/i.test(name),
        isScatter: /^(FSC|SSC)/i.test(name),
      });
    }
    return out;
  }

  /**
   * $SPILLOVER / $SPILL: "n,name1..namen,v11,v12,...,vnn", row-major, where row i holds the fraction of the
   * signal of stain i that is seen in each detector j (the matrix S of the compensation equation below).
   * Returns {names, matrix}, or null when the keyword is absent or malformed.
   */
  function parseSpillover(params, channels, repairs) {
    const raw = kw(params, "SPILLOVER") || kw(params, "SPILL");
    if (!raw) return null;
    const fix = (m) => { if (repairs) repairs.push(m); };
    const parts = String(raw).split(",").map((s) => s.trim());
    // A trailing comma writes one empty item that belongs to no value.
    while (parts.length > 1 && parts[parts.length - 1] === "") { parts.pop(); fix("$SPILLOVER ended with a stray comma; it was ignored."); }
    const L = parts.length;
    const declared = parseInt(parts[0], 10);
    const fluor = (channels || []).filter((c) => !c.isTime && !c.isScatter && !c.synthetic).map((c) => c.name);
    let n = NaN, hasNames = true;
    if (declared >= 1 && L === 1 + declared + declared * declared) n = declared;
    else if (declared >= 1 && L === 1 + declared * declared) { n = declared; hasNames = false; fix("$SPILLOVER has no channel names; the fluorescence channels were assumed in file order."); }
    else {
      // The count in front disagrees with the number of values: look for the square matrix that fits.
      for (let k = 1; k <= 64 && !(n >= 1); k++) if (L === 1 + k + k * k) { n = k; fix("$SPILLOVER says " + (isFinite(declared) ? declared : "?") + " channels but holds a " + k + "\u00d7" + k + " matrix; the matrix size was taken from the values."); }
      for (let k = 1; k <= 64 && !(n >= 1); k++) if (L === 1 + k * k) { n = k; hasNames = false; fix("$SPILLOVER says " + (isFinite(declared) ? declared : "?") + " channels but holds " + k + "\u00d7" + k + " values without names; names were assumed from the fluorescence channels."); }
    }
    if (!(n >= 1)) { fix("$SPILLOVER could not be recovered (its dimensions do not describe a square matrix); no compensation matrix was loaded."); return null; }
    let names;
    if (hasNames) names = parts.slice(1, 1 + n);
    else {
      if (fluor.length !== n) { fix("$SPILLOVER has " + n + " rows but the file has " + fluor.length + " fluorescence channels; no compensation matrix was loaded."); return null; }
      names = fluor.slice();
    }
    const vals = parts.slice(hasNames ? 1 + n : 1).map(Number);
    if (vals.length !== n * n || vals.some((v) => !isFinite(v))) { fix("$SPILLOVER holds a value that is not a number; no compensation matrix was loaded."); return null; }
    if (channels && channels.length) {
      const have = new Set(channels.map((c) => c.name));
      const bad = names.filter((nm) => !have.has(nm));
      if (bad.length) fix("$SPILLOVER names " + bad.join(", ") + " that are not channels of this file; those rows cannot be applied.");
    }
    const matrix = [];
    for (let r = 0; r < n; r++) matrix.push(vals.slice(r * n, (r + 1) * n));
    return { names, matrix };
  }

  /**
   * Matrix inverse by Gauss-Jordan elimination with partial pivoting: [A | I] is reduced to [I | A^-1] by
   * row operations, choosing in each column the row with the largest absolute pivot to limit round-off.
   * Returns null for a non-square or (numerically) singular matrix, meaning a pivot below 1e-12.
   */
  function invert(m) {
    const n = m.length;
    if (!n || m.some((r) => r.length !== n)) return null;
    const a = m.map((r, i) => r.map(Number).concat(Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))));
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
      if (!(Math.abs(a[piv][c]) > 1e-12)) return null;
      if (piv !== c) { const t = a[piv]; a[piv] = a[c]; a[c] = t; }
      const d = a[c][c];
      for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = a[r][c];
        if (f === 0) continue;
        for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
      }
    }
    return a.map((r) => r.slice(n));
  }

  /**
   * Compensation: E_comp = E_raw x S^-1, where E_raw is the 1 x n row of linear values of the n channels the
   * matrix names (one row per event), S the spillover matrix and S^-1 its inverse, so that
   * E_comp[j] = sum over i of E_raw[i] x (S^-1)[i][j]. `columns` is a list of Float32Array, one per
   * channel; `channels` is the channel table. Returns a new list of columns (the others are shared, not copied)
   * and never touches the raw data. spill = {names, matrix} with names matching $PnN.
   */
  function compensate(columns, channels, spill) {
    if (!spill || !spill.matrix) return { columns, applied: false, reason: "no matrix" };
    const inv = invert(spill.matrix);
    if (!inv) return { columns, applied: false, reason: "the spillover matrix is singular and cannot be inverted" };
    const idx = spill.names.map((nm) => channels.findIndex((c) => c.name === nm));
    if (idx.some((i) => i < 0)) return { columns, applied: false, reason: "a channel named in the matrix is not in this file" };
    const n = idx.length, count = columns[0] ? columns[0].length : 0;
    const out = columns.slice();
    for (let j = 0; j < n; j++) out[idx[j]] = new Float32Array(count);
    for (let e = 0; e < count; e++) {
      for (let j = 0; j < n; j++) {
        let s = 0;
        for (let i = 0; i < n; i++) s += columns[idx[i]][e] * inv[i][j];
        out[idx[j]][e] = s;
      }
    }
    return { columns: out, applied: true, inverse: inv, channels: idx };
  }

  /**
   * Read an FCS file.
   * @param {ArrayBuffer|Uint8Array} input
   * @returns {{version, params, channels, columns, count, spill, warnings, ...}} Never throws for a quirk it can
   * work around; throws an Error with a plain message for a file it cannot read at all.
   */
  function parse(input) {
    const buf = input instanceof ArrayBuffer ? input : (input && input.buffer ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) : null);
    if (!buf) throw new Error("Expected the bytes of an .fcs file.");
    const bytes = new Uint8Array(buf);
    const fileLen = bytes.length;
    if (fileLen < 58) throw new Error("The file is too short to be an FCS file.");
    const id = decode(bytes, 0, 6);
    if (!/^FCS[23]\.\d$/.test(id)) throw new Error("This is not an FCS file (the header should start with FCS3.2, FCS3.1, FCS3.0 or FCS2.0).");
    const warnings = [];
    const repairs = [];
    if (!/^FCS(2\.0|3\.0|3\.1|3\.2)$/.test(id)) warnings.push("Header says " + id + ": read as FCS 3.1 where the layout matches.");

    const header = {
      textStart: headerInt(bytes, 10), textEnd: headerInt(bytes, 18),
      dataStart: headerInt(bytes, 26), dataEnd: headerInt(bytes, 34),
      anStart: headerInt(bytes, 42), anEnd: headerInt(bytes, 50),
    };
    if (!(header.textStart >= 58) || header.textStart >= fileLen) throw new Error("The TEXT segment offset in the header is invalid.");
    let textEnd = header.textEnd;
    if (!(textEnd > header.textStart) || textEnd >= fileLen) {
      // A header that lost its TEXT end: stop at the DATA start when that is sane, else at the file end.
      textEnd = header.dataStart > header.textStart && header.dataStart < fileLen ? header.dataStart - 1 : fileLen - 1;
      warnings.push("The TEXT end offset in the header is invalid; TEXT was read up to the DATA start.");
    }
    const text = parseText(bytes, header.textStart, textEnd + 1);
    warnings.push.apply(warnings, text.warnings);
    const params = text.params;
    if (!(text.delimiter > 32 && text.delimiter < 127) || /[0-9A-Za-z]/.test(String.fromCharCode(text.delimiter))) repairs.push("The TEXT delimiter is an unusual character (code " + text.delimiter + "); the keywords were still read, so check the channel names and the compensation matrix.");

    const mode = String(kw(params, "MODE") || "L").toUpperCase();
    if (mode !== "L") throw new Error("Only list-mode ($MODE L) files can be read; this file is mode " + mode + ".");
    const par = num(kw(params, "PAR"));
    if (!(par >= 1)) throw new Error("The file does not say how many parameters it holds ($PAR).");
    let dtype = String(kw(params, "DATATYPE") || "").trim().toUpperCase();
    const channels = channelTable(params, par, repairs);
    if (!/^[FDIA]$/.test(dtype)) {
      // FCS 3.2 lets every channel carry its own $PnDATATYPE; a file that does can lose $DATATYPE and still be read.
      const per = channels.map((c) => c.datatype).filter(Boolean);
      if (per.length === channels.length) { dtype = per[0]; repairs.push("$DATATYPE is missing or invalid; the per-channel $PnDATATYPE values were used."); }
      else throw new Error("Unknown $DATATYPE '" + dtype + "'. Expected F, D, I or A.");
    }
    for (const c of channels) if (!c.datatype) c.datatype = dtype;

    const nextData = num(kw(params, "NEXTDATA"));
    if (nextData > 0) warnings.push("The file holds more than one dataset ($NEXTDATA); only the first is read.");

    // Bytes per value and how to read it.
    const widths = channels.map((c) => {
      if (c.datatype === "F") { if (c.bits && c.bits !== 32) warnings.push("$P" + (c.index + 1) + "B is not 32 for float data; read as 32-bit."); return 4; }
      if (c.datatype === "D") { if (c.bits && c.bits !== 64) warnings.push("$P" + (c.index + 1) + "B is not 64 for double data; read as 64-bit."); return 8; }
      if (c.datatype === "I") {
        if (!(c.bits >= 1)) throw new Error("$P" + (c.index + 1) + "B is missing for integer data.");
        return Math.ceil(c.bits / 8);
      }
      return 0; // ASCII is handled apart
    });

    const dataSeg = resolveData(header, params, fileLen);
    warnings.push.apply(warnings, dataSeg.warnings);
    if (!(dataSeg.start > 0)) throw new Error("The DATA segment could not be located.");
    const totKw = num(kw(params, "TOT"));

    let count = 0;
    const columns = channels.map(() => null);

    if (dtype === "A" || channels.some((c) => c.datatype === "A")) {
      // ASCII list mode: fixed-width fields ($PnB characters) or values split by white space / commas.
      const stop = isFinite(dataSeg.end) ? Math.min(dataSeg.end + 1, fileLen) : fileLen;
      const txt = decode(bytes, dataSeg.start, stop);
      let values;
      if (channels.every((c) => c.bits >= 1 && !c.variable)) {
        const rowW = channels.reduce((s, c) => s + c.bits, 0);
        const clean = txt.replace(/[\r\n]/g, "");
        const rows = Math.floor(clean.length / rowW);
        values = [];
        for (let r = 0; r < rows; r++) {
          let p = r * rowW;
          for (const c of channels) { values.push(Number(clean.slice(p, p + c.bits))); p += c.bits; }
        }
      } else {
        values = txt.split(/[\s,]+/).filter((s) => s !== "").map(Number);
      }
      count = Math.floor(values.length / par);
      if (isFinite(totKw) && totKw >= 0 && totKw < count) count = totKw;
      for (let c = 0; c < par; c++) {
        const col = new Float32Array(count);
        for (let e = 0; e < count; e++) col[e] = values[e * par + c];
        columns[c] = col;
      }
    } else {
      const eventBytes = widths.reduce((s, w) => s + w, 0);
      const stop = isFinite(dataSeg.end) ? Math.min(dataSeg.end + 1, fileLen) : fileLen;
      const avail = Math.max(0, stop - dataSeg.start);
      const fit = Math.floor(avail / eventBytes);
      count = isFinite(totKw) && totKw >= 0 ? totKw : fit;
      if (count > fit) {
        warnings.push("The file is truncated: $TOT says " + count + " events but the DATA segment holds " + fit + ". Read " + fit + ".");
        count = fit;
      } else if (isFinite(totKw) && fit > count && isFinite(dataSeg.end) && dataSeg.end + 1 - dataSeg.start >= count * eventBytes + eventBytes) {
        warnings.push("The DATA segment is longer than $TOT events; the extra bytes were ignored.");
      }
      const view = new DataView(buf, 0, fileLen);
      const bo = {};
      for (const w of new Set(widths)) {
        const parsed = byteOrder(kw(params, "BYTEORD"), w);
        if (!parsed) throw new Error("Unsupported $BYTEORD '" + kw(params, "BYTEORD") + "'.");
        bo[w] = parsed;
      }
      for (let c = 0; c < par; c++) columns[c] = new Float32Array(count);
      // Offsets of each channel inside one event.
      const offs = []; let acc = 0;
      for (const w of widths) { offs.push(acc); acc += w; }
      const masks = channels.map((c, i) => {
        if (c.datatype !== "I") return 0;
        const storage = widths[i] * 8;
        const rangeBits = c.range > 1 ? bitsFor(c.range) : 0;
        const bits = rangeBits ? rangeBits : c.bits;
        // Non-byte widths ($PnB 10 in two bytes) and ranges below the storage width both cut the value.
        const effective = Math.min(bits, c.bits || storage, storage);
        return effective > 0 && effective < storage ? effective : 0;
      });
      const scratch = new DataView(new ArrayBuffer(8));
      let handled = false;
      // Fast path: every channel the same width and a plain endianness.
      const w0 = widths[0];
      const uniform = widths.every((w) => w === w0) && channels.every((c) => c.datatype === dtype);
      const okWidth = dtype === "F" ? w0 === 4 : dtype === "D" ? w0 === 8 : w0 === 1 || w0 === 2 || w0 === 4;
      if (uniform && okWidth && !masks.some(Boolean)) {
        const b = bo[w0];
        if (b.little || b.big || w0 === 1) {
          const le = b.little || w0 === 1;
          for (let e = 0; e < count; e++) {
            let p = dataSeg.start + e * eventBytes;
            for (let c = 0; c < par; c++, p += w0) {
              let v;
              if (dtype === "F") v = view.getFloat32(p, le);
              else if (dtype === "D") v = view.getFloat64(p, le);
              else v = w0 === 1 ? view.getUint8(p) : w0 === 2 ? view.getUint16(p, le) : w0 === 4 ? view.getUint32(p, le) : 0;
              columns[c][e] = v;
            }
          }
          handled = true;
        }
      }
      if (!handled) {
        for (let e = 0; e < count; e++) {
          const base = dataSeg.start + e * eventBytes;
          for (let c = 0; c < par; c++) {
            const w = widths[c], p = base + offs[c], t = channels[c].datatype, b = bo[w];
            let v;
            if (t === "F" || t === "D") {
              // Reassemble into little-endian order, then read it as a float.
              for (let k = 0; k < w; k++) scratch.setUint8(b.order[k] - 1, view.getUint8(p + k));
              v = t === "F" ? scratch.getFloat32(0, true) : scratch.getFloat64(0, true);
            } else {
              v = readUint(view, p, w, b.order);
              if (masks[c]) v = v % Math.pow(2, masks[c]); // same as bit-masking, safe above 32 bits
            }
            columns[c][e] = v;
          }
        }
      }
    }

    // Log-amplified and gain-scaled integer channels are returned in linear units, as the standard defines.
    const scaled = [];
    channels.forEach((c, i) => {
      if (c.datatype === "I" && c.log.decades > 0 && c.range > 0) {
        const f2 = c.log.offset > 0 ? c.log.offset : 1;
        const col = columns[i];
        for (let e = 0; e < col.length; e++) col[e] = Math.pow(10, c.log.decades * col[e] / c.range) * f2;
        scaled.push(c.name + " (log amplifier)");
      } else if (c.datatype === "I" && c.gain !== 1) {
        const col = columns[i];
        for (let e = 0; e < col.length; e++) col[e] /= c.gain;
        scaled.push(c.name + " (gain " + c.gain + ")");
      }
    });
    if (scaled.length) warnings.push("Converted to linear units: " + scaled.join(", ") + ".");

    const timeStep = num(kw(params, "TIMESTEP"));
    const spill = parseSpillover(params, channels, repairs);
    return {
      version: id, params, channels, columns, count, spill,
      timeStep: timeStep > 0 ? timeStep : 1,
      name: kw(params, "FIL") || "", cytometer: kw(params, "CYT") || "", date: kw(params, "DATE") || "",
      dataSource: dataSeg.source, delimiter: text.delimiter, byteOrder: kw(params, "BYTEORD") || "",
      dataType: dtype, warnings, repairs,
    };
  }

  /** Find the first channel whose name matches a pattern (case-insensitive). */
  function findChannel(ds, re) { return ds.channels.findIndex((c) => re.test(c.name)); }

  /**
   * Concatenate samples into one virtual dataset. items: [{name, ds}]. Only channels (matched by $PnN) that every sample
   * carries are kept, in the first sample's order, and a synthetic "Sample_ID" channel (1..k, the sample's position in
   * items) is appended. Per-channel values are copied as acquired; no scaling is applied.
   * Returns a dataset shaped like parse() output, with sampleNames and sampleCounts.
   */
  function concatenate(items) {
    if (!items || items.length < 2) throw new Error("Select at least two FCS samples to concatenate.");
    const first = items[0].ds;
    const keep = first.channels.filter((c) => items.every((it) => it.ds.channels.some((q) => q.name === c.name)));
    if (!keep.length) throw new Error("The selected FCS samples share no channel names.");
    const total = items.reduce((a, it) => a + it.ds.count, 0);
    const cols = keep.map(() => new Float32Array(total)), idxCol = new Float32Array(total);
    let at = 0;
    items.forEach((it, s) => {
      keep.forEach((c, j) => { cols[j].set(it.ds.columns[it.ds.channels.findIndex((q) => q.name === c.name)], at); });
      idxCol.fill(s + 1, at, at + it.ds.count);
      at += it.ds.count;
    });
    const channels = keep.map((c, j) => Object.assign({}, c, { index: j }));
    channels.push({ index: channels.length, name: "Sample_ID", stain: "", label: "Sample_ID", bits: 32, range: items.length, log: { decades: 0, offset: 0 }, gain: 1, datatype: "F", isTime: false, isScatter: false, synthetic: true });
    cols.push(idxCol);
    // The spillover matrix is kept only when every sample carries the same one.
    const sp = first.spill && items.every((it) => it.ds.spill && JSON.stringify(it.ds.spill) === JSON.stringify(first.spill)) ? first.spill : null;
    const dropped = first.channels.length - keep.length;
    return {
      version: "concatenated", params: {}, channels, columns: cols, count: total, spill: sp, timeStep: first.timeStep || 1,
      name: "Concatenated", cytometer: first.cytometer || "", date: "", dataSource: "concatenated", delimiter: "", byteOrder: "", dataType: "F",
      warnings: dropped > 0 ? [dropped + " channel(s) were not present in every sample and were left out."] : [],
      concatenated: true, sampleNames: items.map((it) => it.name), sampleCounts: items.map((it) => it.ds.count),
      simulated: items.every((it) => it.ds.simulated),
    };
  }

  XK.fcs = { concatenate, parse, parseText, parseSpillover, invert, compensate, findChannel, bitsFor, byteOrder, MIDDOT };
})(typeof globalThis !== "undefined" ? globalThis : this);
