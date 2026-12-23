/* Gating, scaling and statistics for list-mode cytometry data (the engine behind the FCS workbench).
 *
 * Everything here is pure: columns in, numbers out. Counts, percentages and MFI are always computed on
 * every event; subsampling exists only to decide which points are drawn. Axis scaling is limited to
 * three open transforms: Linear, Log10 and the inverse hyperbolic sine, asinh(x / cofactor).
 *
 * Gate geometry is stored in the gate's own display space (the transform named in the gate), so a
 * polygon drawn on an asinh axis is tested against asinh-scaled events. Gates name their channels by
 * $PnN, so a template drawn on one tube applies to every tube that has the same detectors.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const DEFAULT_COFACTOR = 150;
  const SUBSAMPLE_ABOVE = 25000;

  // ---- axis transforms: Linear, Log10 and asinh(x / cofactor), nothing else ----
  // asinh(x / c) = ln( x / c + sqrt( (x / c)^2 + 1 ) ). It is linear near 0 (slope 1 / c), so negative and
  // near-zero compensated values stay visible, and logarithmic for x much larger than c. The cofactor c
  // sets where the change happens (150 is a common starting point for fluorescence). Display only: MFI and
  // gate membership statistics use the transformed value only when the gate was drawn on that axis.
  const KINDS = ["linear", "log10", "asinh"];
  function transformFn(kind, cofactor) {
    const cof = cofactor > 0 ? cofactor : DEFAULT_COFACTOR;
    if (kind === "log10") return (x) => (x > 1 ? Math.log10(x) : 0);
    if (kind === "asinh") return (x) => Math.asinh(x / cof);
    return (x) => x;
  }
  function inverseFn(kind, cofactor) {
    const cof = cofactor > 0 ? cofactor : DEFAULT_COFACTOR;
    if (kind === "log10") return (v) => Math.pow(10, v);
    if (kind === "asinh") return (v) => cof * Math.sinh(v);
    return (v) => v;
  }

  /** Ticks for an axis as {raw, pos, major, label parts}. Decades for log10 / asinh, round numbers for linear. */
  function axisTicks(kind, cofactor, lo, hi) {
    const f = transformFn(kind, cofactor), inv = inverseFn(kind, cofactor);
    const out = [];
    if (kind === "linear") {
      const span = hi - lo || 1, raw = span / 6, mag = Math.pow(10, Math.floor(Math.log10(raw)));
      const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).filter((s) => s >= raw)[0] || mag * 10;
      for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) {
        const raw2 = +v.toPrecision(10);
        out.push({ raw: raw2, pos: raw2, major: true, text: fmtLinear(raw2) });
      }
      return out;
    }
    if (kind === "asinh" && lo < 0) {
      for (let k = 5; k >= 2; k--) { const raw = -Math.pow(10, k), pos = f(raw); if (pos >= lo && pos <= hi) out.push({ raw, pos, major: true, sign: -1, exp: k }); }
    }
    if (kind === "asinh" && lo <= 0 && hi >= 0) out.push({ raw: 0, pos: 0, major: true, zero: true, text: "0" });
    const first = kind === "asinh" ? 2 : 0;
    for (let k = first; k <= 7; k++) {
      const raw = Math.pow(10, k), pos = f(raw);
      if (pos >= lo - 1e-9 && pos <= hi + 1e-9) out.push({ raw, pos, major: true, sign: 1, exp: k });
    }
    // Minor ticks: 2..9 x each decade, kept off the labelled ones.
    const minors = [];
    for (let k = (kind === "asinh" ? 2 : 0); k <= 7; k++) for (let m = 2; m <= 9; m++) {
      const raw = m * Math.pow(10, k), pos = f(raw);
      if (pos > lo && pos < hi) minors.push({ raw, pos, major: false });
    }
    void inv;
    return out.concat(minors);
  }
  function fmtLinear(v) {
    const a = Math.abs(v);
    if (a >= 1e6) return +(v / 1e6).toPrecision(3) + "M";
    if (a >= 1e3) return +(v / 1e3).toPrecision(4) + "K";
    return String(+v.toPrecision(4));
  }

  const quantileSorted = (a, q) => {
    if (!a.length) return NaN;
    const p = (a.length - 1) * q, i = Math.floor(p), f = p - i;
    return i + 1 < a.length ? a[i] * (1 - f) + a[i + 1] * f : a[i];
  };
  /** Values of `col` where `mask` is set (or all of them), sorted ascending, as a Float64Array. */
  function sortedValues(col, mask) {
    let n = 0;
    if (mask) { for (let i = 0; i < col.length; i++) if (mask[i] && isFinite(col[i])) n++; }
    else n = col.length;
    const out = new Float64Array(n);
    let k = 0;
    for (let i = 0; i < col.length; i++) if ((!mask || mask[i]) && isFinite(col[i])) out[k++] = col[i];
    return k === n ? out.sort() : out.subarray(0, k).sort();
  }
  function quantile(col, mask, q) { return quantileSorted(sortedValues(col, mask), q); }

  /** A sensible view of one axis in transformed units: [lo, hi]. */
  function axisView(col, kind, cofactor, rangeHint) {
    const f = transformFn(kind, cofactor);
    const s = sortedValues(col, null);
    const top = quantileSorted(s, 0.9995), bottom = quantileSorted(s, 0.0005);
    if (kind === "linear") {
      const hi = rangeHint > 0 && rangeHint >= top ? rangeHint : top * 1.08;
      return [Math.min(0, bottom), hi > 0 ? hi : 1];
    }
    const hiRaw = Math.max(rangeHint > 0 ? Math.min(rangeHint, top * 4) : 0, top * 1.1, 10);
    const hi = f(hiRaw);
    let lo = kind === "asinh" ? Math.min(f(bottom), 0) : 0;
    if (kind === "asinh") lo = Math.max(lo, f(-1e4));
    if (kind === "asinh" && lo > -0.35) lo = -0.35;
    return [lo, hi];
  }

  // ---- deterministic stratified subsample, for drawing only ----
  function subsampleIndices(n, max) {
    const m = max || SUBSAMPLE_ABOVE;
    if (n <= m) { const all = new Uint32Array(n); for (let i = 0; i < n; i++) all[i] = i; return all; }
    const out = new Uint32Array(m);
    let seed = 0x9e3779b1;
    for (let j = 0; j < m; j++) {
      // One event from each of m equal strata; the offset inside a stratum comes from a fixed generator.
      seed = (Math.imul(seed ^ (seed >>> 15), 0x85ebca6b) + 0x7f4a7c15) >>> 0;
      const lo = Math.floor((j * n) / m), hi = Math.floor(((j + 1) * n) / m);
      out[j] = lo + (seed % Math.max(1, hi - lo));
    }
    return out;
  }

  // ---- geometry ----
  /**
   * Ray-casting point-in-polygon test (even-odd rule): a horizontal ray from (x, y) towards +x is crossed by
   * the edges of the polygon; the point is inside when the number of crossings is odd. Edge i-j counts when
   * its endpoints lie on opposite sides of the ray's height and the crossing is to the right of the point.
   * Points exactly on an edge may fall either way.
   */
  function pointInPolygon(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /**
   * One gate over a set of columns. channels: the dataset channel table. parentMask: Uint8Array or null.
   * Returns {mask, ok, reason}. A gate that names a channel the tube does not have selects nothing.
   */
  function applyGate(gate, columns, channels, count, parentMask) {
    const mask = new Uint8Array(count);
    const find = (name) => channels.findIndex((c) => c.name === name);
    const xi = find(gate.x), yi = gate.y ? find(gate.y) : -1;
    if (xi < 0 || (gate.y && yi < 0)) return { mask, ok: false, reason: "channel not in this tube" };
    const fx = transformFn(gate.tx && gate.tx.kind, gate.tx && gate.tx.cof);
    const fy = gate.y ? transformFn(gate.ty && gate.ty.kind, gate.ty && gate.ty.cof) : null;
    const X = columns[xi], Y = yi >= 0 ? columns[yi] : null;
    const type = gate.type;
    for (let i = 0; i < count; i++) {
      if (parentMask && !parentMask[i]) continue;
      const x = X[i];
      if (!isFinite(x)) continue;
      const tx = fx(x);
      let hit = false;
      if (type === "interval" || type === "time") {
        hit = tx >= gate.interval.lo && tx <= gate.interval.hi;
      } else {
        const y = Y[i];
        if (!isFinite(y)) continue;
        const ty = fy(y);
        if (type === "rect") hit = tx >= gate.rect.x0 && tx <= gate.rect.x1 && ty >= gate.rect.y0 && ty <= gate.rect.y1;
        else if (type === "poly") hit = pointInPolygon(tx, ty, gate.poly);
        else if (type === "quad") {
          const right = tx >= gate.quad.sx, up = ty >= gate.quad.sy;
          // Q1 upper-left, Q2 upper-right, Q3 lower-right, Q4 lower-left.
          hit = gate.quad.q === 1 ? !right && up : gate.quad.q === 2 ? right && up : gate.quad.q === 3 ? right && !up : !right && !up;
        }
      }
      if (hit) mask[i] = 1;
    }
    return { mask, ok: true };
  }

  // ---- Boolean gates: set algebra on two populations ----
  const BOOL_OPS = { and: "AND", or: "OR", andnot: "AND NOT" };
  /** One event under a Boolean operation: and = A and B; or = A or B; andnot = A and not B (a and b are 0 or 1). */
  function booleanOp(op, a, b) {
    if (op === "and") return a && b ? 1 : 0;
    if (op === "or") return a || b ? 1 : 0;
    if (op === "andnot") return a && !b ? 1 : 0;
    return 0;
  }
  /** Text of a Boolean gate, e.g. "Blast AND NOT Dead". */
  function boolLabel(g, gates) {
    const nm = (id) => { const q = (gates || []).find((x) => x.id === id); return q ? q.name : "?"; };
    return nm(g.a) + " " + (BOOL_OPS[g.op] || "?") + " " + nm(g.b);
  }

  /** Masks for every gate of a template over one tube, parents first. Returns Map id -> {mask, count, ok}. */
  function gateMasks(gates, columns, channels, count) {
    const byId = new Map(gates.map((g) => [g.id, g]));
    const out = new Map();
    const run = (g, depth) => {
      if (out.has(g.id)) return out.get(g.id);
      if (depth > 64) throw new Error("Gate hierarchy is too deep or loops back on itself.");
      if (g.type === "bool") {
        // A Boolean gate combines two other gates event by event; it has no parent, so its % Parent is of all events.
        const ga = byId.get(g.a), gb = byId.get(g.b);
        const ra = ga ? run(ga, depth + 1) : null, rb = gb ? run(gb, depth + 1) : null;
        const mask = new Uint8Array(count);
        let n = 0;
        if (ra && rb) {
          for (let i = 0; i < count; i++) {
            const hit = booleanOp(g.op, ra.mask[i], rb.mask[i]);
            if (hit) { mask[i] = 1; n++; }
          }
        }
        const be = { mask, count: n, ok: !!(ra && rb && ra.ok && rb.ok), reason: ra && rb ? (ra.ok && rb.ok ? undefined : "an operand gate uses a channel this tube lacks") : "operand gate missing", parentCount: count };
        out.set(g.id, be);
        return be;
      }
      const parent = g.parent && byId.get(g.parent) ? run(byId.get(g.parent), depth + 1) : null;
      const r = applyGate(g, columns, channels, count, parent ? parent.mask : null);
      let n = 0;
      for (let i = 0; i < count; i++) n += r.mask[i];
      const entry = { mask: r.mask, count: n, ok: r.ok, reason: r.reason, parentCount: parent ? parent.count : count };
      out.set(g.id, entry);
      return entry;
    };
    for (const g of gates) run(g, 0);
    return out;
  }

  // ---- statistics on every event of a population ----
  /**
   * Robust scale of a sorted sample: MAD = median(|x_i - median|), and rSD = 1.4826 x MAD, the factor that makes
   * the MAD equal the standard deviation for normally distributed data. Returns {median, mad, rsd}.
   */
  function robustScale(sorted) {
    const n = sorted.length;
    if (!n) return { median: NaN, mad: NaN, rsd: NaN };
    const med = quantileSorted(sorted, 0.5);
    const dev = new Float64Array(n);
    for (let i = 0; i < n; i++) dev[i] = Math.abs(sorted[i] - med);
    dev.sort();
    const mad = quantileSorted(dev, 0.5);
    return { median: med, mad, rsd: 1.4826 * mad };
  }

  /**
   * Summary of one population in one channel (all values are the compensated, linear event values).
   *   mean    = sum(x) / n
   *   median  = 50th percentile (linear interpolation)
   *   cv      = SD / |mean| x 100, with the n-1 sample SD
   *   gmean   = geometric mean MFI = exp( (1/k) x sum ln(x_i) ) over the k events with x_i > 0; NaN when k = 0
   *             (events at or below zero, common after compensation, cannot enter a logarithm and are excluded)
   *   rcv     = robust CV% = 1.4826 x MAD / median x 100, MAD = median(|x_i - median|); NaN when the median is 0
   */
  function channelStats(col, mask) {
    const s = sortedValues(col, mask);
    const n = s.length;
    if (!n) return { n: 0, mean: NaN, median: NaN, cv: NaN, gmean: NaN, rcv: NaN, positive: 0 };
    let sum = 0, logSum = 0, pos = 0;
    for (let i = 0; i < n; i++) { sum += s[i]; if (s[i] > 0) { logSum += Math.log(s[i]); pos++; } }
    const mean = sum / n;
    let ss = 0;
    for (let i = 0; i < n; i++) ss += (s[i] - mean) * (s[i] - mean);
    const sd = n > 1 ? Math.sqrt(ss / (n - 1)) : NaN;
    const rs = robustScale(s);
    return { n, mean, median: rs.median, cv: mean !== 0 && isFinite(sd) ? (sd / Math.abs(mean)) * 100 : NaN,
      gmean: pos ? Math.exp(logSum / pos) : NaN, positive: pos,
      rcv: rs.median !== 0 ? (1.4826 * rs.mad) / Math.abs(rs.median) * 100 : NaN };
  }

  /**
   * Stain Index of a gated (positive) population against the rest of its parent in the same channel:
   *   SI = (median_in - median_out) / (2 x rSD_out),  rSD_out = 1.4826 x MAD_out.
   * `inMask` marks the gate, `parentMask` the parent population (null = every event); "out" is the parent
   * events outside the gate. Returns NaN when either side is empty or the spread of the outside is zero.
   */
  function stainIndex(col, inMask, parentMask) {
    const outMask = new Uint8Array(col.length);
    let nOut = 0;
    for (let i = 0; i < col.length; i++) if ((!parentMask || parentMask[i]) && !inMask[i]) { outMask[i] = 1; nOut++; }
    if (!nOut) return NaN;
    const a = robustScale(sortedValues(col, inMask)), b = robustScale(sortedValues(col, outMask));
    if (!isFinite(a.median) || !(b.rsd > 0)) return NaN;
    return (a.median - b.median) / (2 * b.rsd);
  }

  /**
   * Batch rows for one tube: one per gate, plus the "All events" root. mfiChannel: dataset channel index
   * (or -1). Returns [{gate, events, pctParent, pctTotal, mean, median, cv, gmean, rcv, si}]. `si` is set only
   * for 1D interval gates (the Stain Index of the interval's own channel against the rest of the parent).
   */
  function tubeRows(tubeName, gates, columns, channels, count, mfiChannel) {
    const masks = gateMasks(gates, columns, channels, count);
    const col = mfiChannel >= 0 ? columns[mfiChannel] : null;
    const rows = [];
    const stat = (mask) => (col ? channelStats(col, mask) : { mean: NaN, median: NaN, cv: NaN, gmean: NaN, rcv: NaN });
    const allStat = stat(null);
    rows.push({ sample: tubeName, gate: "All events", events: count, pctParent: 100, pctTotal: 100, mean: allStat.mean, median: allStat.median, cv: allStat.cv, gmean: allStat.gmean, rcv: allStat.rcv, si: NaN });
    for (const g of gates) {
      const m = masks.get(g.id), s = stat(m.mask);
      let si = NaN;
      if (m.ok && g.type === "interval") {
        const xi = channels.findIndex((c) => c.name === g.x);
        const pm = g.parent && masks.get(g.parent) ? masks.get(g.parent).mask : null;
        if (xi >= 0) si = stainIndex(columns[xi], m.mask, pm);
      }
      rows.push({ sample: tubeName, gate: g.name, id: g.id, events: m.count,
        pctParent: m.parentCount ? (m.count / m.parentCount) * 100 : NaN,
        pctTotal: count ? (m.count / count) * 100 : NaN, mean: s.mean, median: s.median, cv: s.cv, gmean: s.gmean, rcv: s.rcv, si, ok: m.ok });
    }
    return rows;
  }

  /** The chain of gate names from the root to a gate, with the percentages of one tube. */
  function breadcrumb(gates, id, masks, count) {
    const byId = new Map(gates.map((g) => [g.id, g]));
    const chain = [];
    for (let g = byId.get(id), d = 0; g && d < 64; g = byId.get(g.parent), d++) chain.unshift(g);
    const items = [{ id: null, name: "All events", pct: 100 }];
    for (const g of chain) {
      const m = masks.get(g.id);
      items.push({ id: g.id, name: g.name, pct: m && m.parentCount ? (m.count / m.parentCount) * 100 : NaN });
    }
    void count;
    return items;
  }

  // ---- one-click starter gates ----
  function findIdx(channels, re) { return channels.findIndex((c) => re.test(c.name)); }
  function median(col) { return quantile(col, null, 0.5); }

  /**
   * Cells (FSC-A x SSC-A) and Singlets (FSC-A x FSC-H) scaffolds, scaled to this file. They are starting
   * points to be adjusted by eye, not a result.
   */
  function starterGates(columns, channels, count) {
    const out = [], notes = [];
    const fsca = findIdx(channels, /^FSC[-_ ]?A$/i), ssca = findIdx(channels, /^SSC[-_ ]?A$/i);
    const fsch = findIdx(channels, /^FSC[-_ ]?H$/i);
    if (fsca < 0 || ssca < 0) { notes.push("Needs FSC-A and SSC-A channels to scaffold the Cells gate."); return { gates: out, notes }; }
    const range = (i) => (channels[i].range > 0 ? channels[i].range : quantile(columns[i], null, 0.9995) * 1.1);
    const mFsc = median(columns[fsca]);
    const lin = { kind: "linear", cof: DEFAULT_COFACTOR };
    // Debris sits at low forward scatter; saturated events pile up at the top of the range.
    const x0 = Math.max(0, mFsc * 0.35), x1 = range(fsca) * 0.98, y1 = range(ssca) * 0.98;
    out.push({ id: "g_cells", name: "Cells", type: "rect", parent: null, x: channels[fsca].name, y: channels[ssca].name,
      tx: lin, ty: lin, rect: { x0, x1, y0: 0, y1 } });
    if (fsch >= 0) {
      const masks = gateMasks(out, columns, channels, count);
      const cells = masks.get("g_cells").mask;
      const ratios = [];
      for (let i = 0; i < count; i++) if (cells[i] && columns[fsca][i] > 0) ratios.push(columns[fsch][i] / columns[fsca][i]);
      ratios.sort((a, b) => a - b);
      if (ratios.length > 50) {
        const med = quantileSorted(ratios, 0.5);
        const dev = ratios.map((r) => Math.abs(r - med)).sort((a, b) => a - b);
        const mad = quantileSorted(dev, 0.5) * 1.4826 || 0.02;
        const klo = Math.max(0.2, med - 4 * mad), khi = med + 4 * mad;
        const a0 = x0, a1 = x1;
        out.push({ id: "g_singlets", name: "Singlets", type: "poly", parent: "g_cells", x: channels[fsca].name, y: channels[fsch].name,
          tx: lin, ty: lin, poly: [[a0, a0 * klo], [a1, a1 * klo], [a1, a1 * khi], [a0, a0 * khi]] });
      }
    } else notes.push("No FSC-H channel, so no Singlets gate was added.");
    return { gates: out, notes };
  }

  /**
   * Time QC: events per time bin; the longest run of bins whose rate is within 0.5-1.5 x the median rate
   * is kept. Returns {lo, hi, bins, rate[], keptBins, cut} in the Time channel's own units, or null when
   * the acquisition was steady throughout (nothing to cut) or too short to judge.
   */
  function suggestTimeGate(timeCol, bins) {
    const n = timeCol.length;
    if (n < 500) return null;
    const nb = bins || 50;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const t = timeCol[i]; if (t < lo) lo = t; if (t > hi) hi = t; }
    if (!(hi > lo)) return null;
    const w = (hi - lo) / nb, rate = new Array(nb).fill(0);
    for (let i = 0; i < n; i++) rate[Math.min(nb - 1, Math.floor((timeCol[i] - lo) / w))]++;
    const sorted = rate.slice().sort((a, b) => a - b);
    const med = sorted[Math.floor(nb / 2)] || 1;
    const good = rate.map((r) => r >= 0.5 * med && r <= 1.5 * med);
    let best = [0, -1], start = -1;
    for (let b = 0; b <= nb; b++) {
      if (b < nb && good[b]) { if (start < 0) start = b; }
      else if (start >= 0) { if (b - 1 - start > best[1] - best[0]) best = [start, b - 1]; start = -1; }
    }
    if (best[1] < best[0]) return null;
    const kept = best[1] - best[0] + 1;
    const gateLo = lo + best[0] * w, gateHi = lo + (best[1] + 1) * w;
    return { lo: gateLo, hi: gateHi, bins: nb, rate, keptBins: kept, cut: kept < nb };
  }

  // ---- density for pseudocolor, contours and histograms ----
  /** Smoothed 2-D bin counts of transformed points. Returns {nx, ny, grid (Float32Array), max}. */
  function densityGrid(xs, ys, x0, x1, y0, y1, nx, ny) {
    const g = new Float32Array(nx * ny);
    const sx = nx / (x1 - x0), sy = ny / (y1 - y0);
    for (let i = 0; i < xs.length; i++) {
      const bx = Math.floor((xs[i] - x0) * sx), by = Math.floor((ys[i] - y0) * sy);
      if (bx >= 0 && bx < nx && by >= 0 && by < ny) g[by * nx + bx]++;
    }
    // Three passes of a 3-point box blur in each direction approximate a Gaussian.
    const tmp = new Float32Array(nx * ny);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        let s = 0, c = 0;
        for (let k = -1; k <= 1; k++) { const xx = x + k; if (xx >= 0 && xx < nx) { s += g[y * nx + xx]; c++; } }
        tmp[y * nx + x] = s / c;
      }
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        let s = 0, c = 0;
        for (let k = -1; k <= 1; k++) { const yy = y + k; if (yy >= 0 && yy < ny) { s += tmp[yy * nx + x]; c++; } }
        g[y * nx + x] = s / c;
      }
    }
    let max = 0;
    for (let i = 0; i < g.length; i++) if (g[i] > max) max = g[i];
    return { nx, ny, grid: g, max, x0, x1, y0, y1 };
  }

  /**
   * Gaussian-smoothed 2D kernel density on an nx x ny grid, from every event passed in (not a display subsample).
   * Events are binned, then blurred by a separable Gaussian of sigma = `sigma` bins (default 1.6) truncated at 3 sigma.
   * Returns {nx, ny, grid, max, x0, x1, y0, y1, n} with grid in events per cell (a smoothed count).
   */
  function kdeGrid(xs, ys, x0, x1, y0, y1, nx, ny, sigma) {
    const s = sigma > 0 ? sigma : 1.6;
    const g = new Float32Array(nx * ny);
    const sx = nx / (x1 - x0), sy = ny / (y1 - y0);
    let n = 0;
    for (let i = 0; i < xs.length; i++) {
      const bx = Math.floor((xs[i] - x0) * sx), by = Math.floor((ys[i] - y0) * sy);
      if (bx >= 0 && bx < nx && by >= 0 && by < ny) { g[by * nx + bx]++; n++; }
    }
    const r = Math.max(1, Math.ceil(3 * s)), k = new Float64Array(2 * r + 1);
    let ks = 0;
    for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-(i * i) / (2 * s * s)); ks += k[i + r]; }
    for (let i = 0; i < k.length; i++) k[i] /= ks;
    const tmp = new Float32Array(nx * ny);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      let a = 0;
      for (let j = -r; j <= r; j++) { const xx = x + j; if (xx >= 0 && xx < nx) a += g[y * nx + xx] * k[j + r]; }
      tmp[y * nx + x] = a;
    }
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      let a = 0;
      for (let j = -r; j <= r; j++) { const yy = y + j; if (yy >= 0 && yy < ny) a += tmp[yy * nx + x] * k[j + r]; }
      g[y * nx + x] = a;
    }
    let max = 0;
    for (let i = 0; i < g.length; i++) if (g[i] > max) max = g[i];
    return { nx, ny, grid: g, max, x0, x1, y0, y1, n };
  }

  /** Iso-density levels as fractions of the peak, used by the Contour and Filled Density plot types. */
  const CONTOUR_LEVELS = [0.05, 0.1, 0.2, 0.4, 0.6, 0.8];

  /**
   * Closed iso-density rings at `level` (absolute density), in grid units: [[[x,y], ...], ...]. The grid is padded with a
   * zero border first so that every ring closes, then marching-squares segments are chained end to end.
   */
  function contourRings(d, level) {
    const nx = d.nx + 2, ny = d.ny + 2, grid = new Float32Array(nx * ny);
    for (let y = 0; y < d.ny; y++) for (let x = 0; x < d.nx; x++) grid[(y + 1) * nx + x + 1] = d.grid[y * d.nx + x];
    const segs = contourSegments({ nx, ny, grid }, level);
    const key = (x, y) => Math.round(x * 1000) + "," + Math.round(y * 1000);
    const ends = new Map();
    segs.forEach((s, i) => {
      [key(s[0], s[1]), key(s[2], s[3])].forEach((kk) => { if (!ends.has(kk)) ends.set(kk, []); ends.get(kk).push(i); });
    });
    const used = new Uint8Array(segs.length), rings = [];
    const clamp = (p) => [Math.min(d.nx, Math.max(0, p[0] - 1)), Math.min(d.ny, Math.max(0, p[1] - 1))];
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const pts = [[segs[i][0], segs[i][1]], [segs[i][2], segs[i][3]]];
      for (;;) {
        const tail = pts[pts.length - 1], cand = ends.get(key(tail[0], tail[1])) || [];
        let nxt = -1;
        for (const c of cand) if (!used[c]) { nxt = c; break; }
        if (nxt < 0) break;
        used[nxt] = 1;
        const s = segs[nxt];
        pts.push(key(s[0], s[1]) === key(tail[0], tail[1]) ? [s[2], s[3]] : [s[0], s[1]]);
      }
      if (pts.length > 2) rings.push(pts.map(clamp));
    }
    return rings;
  }

  /** Ridgeline layout: the vertical offset of sample k of n so each curve of height `h` (0..1) stacks with `step`. */
  function ridgeOffsets(n, step) {
    return Array.from({ length: n }, (_, k) => k * step);
  }

  /** Marching-squares segments for one level of a density grid, in grid units: [[x1,y1,x2,y2], ...]. */
  function contourSegments(d, level) {
    const { nx, ny, grid } = d;
    const v = (x, y) => grid[y * nx + x];
    const segs = [];
    const lerp = (a, b) => (a === b ? 0.5 : (level - a) / (b - a));
    for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
      const a = v(x, y), b = v(x + 1, y), c = v(x + 1, y + 1), dd = v(x, y + 1);
      const code = (a >= level ? 1 : 0) | (b >= level ? 2 : 0) | (c >= level ? 4 : 0) | (dd >= level ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const top = [x + lerp(a, b), y], right = [x + 1, y + lerp(b, c)], bottom = [x + lerp(dd, c), y + 1], left = [x, y + lerp(a, dd)];
      const add = (p, q) => segs.push([p[0] + 0.5, p[1] + 0.5, q[0] + 0.5, q[1] + 0.5]);
      switch (code) {
        case 1: case 14: add(left, top); break;
        case 2: case 13: add(top, right); break;
        case 3: case 12: add(left, right); break;
        case 4: case 11: add(right, bottom); break;
        case 5: add(left, top); add(right, bottom); break;
        case 6: case 9: add(top, bottom); break;
        case 7: case 8: add(left, bottom); break;
        case 10: add(top, right); add(left, bottom); break;
        default: break;
      }
    }
    return segs;
  }

  /** A smoothed 1-D histogram of transformed values, normalised to its mode (1.0) or to unit area. */
  function histogram(col, mask, tf, lo, hi, bins, norm) {
    const h = new Float64Array(bins);
    const s = bins / (hi - lo);
    for (let i = 0; i < col.length; i++) {
      if (mask && !mask[i]) continue;
      const b = Math.floor((tf(col[i]) - lo) * s);
      if (b >= 0 && b < bins) h[b]++;
    }
    const sm = new Float64Array(bins);
    for (let i = 0; i < bins; i++) {
      let t = 0, c = 0;
      for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j < bins) { const wgt = 3 - Math.abs(k); t += h[j] * wgt; c += wgt; } }
      sm[i] = t / c;
    }
    let max = 0, area = 0;
    for (let i = 0; i < bins; i++) { if (sm[i] > max) max = sm[i]; area += sm[i]; }
    const div = norm === "area" ? area * ((hi - lo) / bins) : max;
    if (div > 0) for (let i = 0; i < bins; i++) sm[i] /= div;
    return sm;
  }

  // ---- single-stain compensation ----
  /** Otsu split of a sorted, asinh-scaled sample: the cut that best separates a negative from a positive mode. */
  function autoThreshold(col, cofactor) {
    const cof = cofactor || DEFAULT_COFACTOR;
    const bins = 256, h = new Float64Array(bins);
    const s = sortedValues(col, null);
    if (s.length < 20) return NaN;
    const lo = Math.asinh(quantileSorted(s, 0.001) / cof), hi = Math.asinh(quantileSorted(s, 0.999) / cof);
    if (!(hi > lo)) return NaN;
    for (let i = 0; i < s.length; i++) {
      const b = Math.floor(((Math.asinh(s[i] / cof) - lo) / (hi - lo)) * bins);
      h[Math.min(bins - 1, Math.max(0, b))]++;
    }
    const total = s.length;
    let sumAll = 0;
    for (let i = 0; i < bins; i++) sumAll += i * h[i];
    let wB = 0, sumB = 0, best = -1, cut = 0;
    for (let t = 0; t < bins; t++) {
      wB += h[t]; if (!wB) continue;
      const wF = total - wB; if (!wF) break;
      sumB += t * h[t];
      const mB = sumB / wB, mF = (sumAll - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; cut = t; }
    }
    return cof * Math.sinh(lo + ((cut + 1) / bins) * (hi - lo));
  }

  /**
   * Build a spillover matrix from single-stain controls.
   * stains: [{name, channel (index into channels), columns, count, mask?}] one per fluorochrome.
   * unstained: optional {columns, count}. channels: the shared channel table.
   * The positive and negative populations are split on the stain's own channel (above the unstained 99.5th
   * percentile when an unstained tube is given, else by an Otsu split on the asinh axis); each row of S is
   * (median_pos - median_neg) of every channel divided by the same difference in the primary channel.
   * Returns {names, matrix, warnings, detail[]}; matrix[i][j] is the signal of stain i seen in channel j.
   */
  function spilloverFromSingleStains(stains, unstained, channels, opts) {
    const o = opts || {};
    const warnings = [];
    const idx = stains.map((s) => s.channel);
    if (new Set(idx).size !== idx.length) throw new Error("Two single-stain tubes name the same primary channel.");
    const names = idx.map((i) => channels[i].name);
    const matrix = [], detail = [];
    stains.forEach((s, r) => {
      const prim = s.columns[s.channel];
      let thr;
      if (unstained && unstained.columns && unstained.columns[s.channel]) thr = quantile(unstained.columns[s.channel], null, 0.995);
      if (!(thr > 0)) thr = autoThreshold(prim, o.cofactor);
      if (!isFinite(thr)) throw new Error("Could not separate positive from negative events in " + s.name + ".");
      const n = s.count, pos = new Uint8Array(n), neg = new Uint8Array(n);
      let np = 0, nn = 0;
      for (let i = 0; i < n; i++) { if (prim[i] > thr) { pos[i] = 1; np++; } else { neg[i] = 1; nn++; } }
      if (np < 50) warnings.push(s.name + ": only " + np + " positive events above " + Math.round(thr) + "; the estimate is unreliable.");
      const useNeg = nn >= 50 ? { cols: s.columns, mask: neg } : unstained ? { cols: unstained.columns, mask: null } : null;
      if (!useNeg) warnings.push(s.name + ": no negative events or unstained tube, so a zero background was assumed.");
      const med = (cols, i, mask) => quantile(cols[i], mask, 0.5);
      const dPrim = med(s.columns, s.channel, pos) - (useNeg ? med(useNeg.cols, s.channel, useNeg.mask) : 0);
      if (!(dPrim > 0)) throw new Error(s.name + ": the positive population is not brighter than the negative in its own channel.");
      const row = idx.map((j, c) => {
        if (j === s.channel) return 1;
        const d = med(s.columns, j, pos) - (useNeg ? med(useNeg.cols, j, useNeg.mask) : 0);
        // A spillover is a fraction of the primary signal; a negative one is noise, so it is floored at 0.
        return Math.max(0, d / dPrim);
      });
      matrix.push(row);
      detail.push({ stain: s.name, channel: names[r], threshold: thr, positive: np, negative: nn, primaryDelta: dPrim });
    });
    return { names, matrix, warnings, detail };
  }

  /**
   * Spillover Spreading Matrix (Nguyen et al., Cytometry Part A 2013, doi:10.1002/cyto.a.22251) from single-stain controls.
   * stains: [{name, channel, columns (compensated linear values), count}], unstained as for spilloverFromSingleStains.
   * For stain C and detector P, with the stain's events split into positive and negative on C:
   *   SSM(C -> P) = sqrt( sigma_pos,P^2 - sigma_neg,P^2 ) / sqrt( MFI_pos,C - MFI_neg,C )
   * where sigma is the robust one-sided spread (84.13th minus 50th percentile) and MFI the median. The denominator carries
   * the square root of the intensity difference, as in the publication, which makes the value largely independent of how
   * bright the control is. A negative radicand (no measurable extra spread) is reported as 0. The diagonal is NaN.
   */
  function spilloverSpreadingMatrix(stains, unstained, channels, opts) {
    const o = opts || {}, warnings = [];
    const idx = stains.map((s) => s.channel);
    if (new Set(idx).size !== idx.length) throw new Error("Two single-stain tubes name the same primary channel.");
    const names = idx.map((i) => channels[i].name);
    const sd = (col, mask, med) => quantile(col, mask, 0.8413) - med;
    const matrix = [];
    stains.forEach((s) => {
      const prim = s.columns[s.channel];
      let thr;
      if (unstained && unstained.columns && unstained.columns[s.channel]) thr = quantile(unstained.columns[s.channel], null, 0.995);
      if (!(thr > 0)) thr = autoThreshold(prim, o.cofactor);
      if (!isFinite(thr)) throw new Error("Could not separate positive from negative events in " + s.name + ".");
      const n = s.count, pos = new Uint8Array(n), neg = new Uint8Array(n);
      let np = 0, nn = 0;
      for (let i = 0; i < n; i++) { if (prim[i] > thr) { pos[i] = 1; np++; } else { neg[i] = 1; nn++; } }
      if (np < 50 || nn < 50) { warnings.push(s.name + ": only " + np + " positive and " + nn + " negative events; the spread estimate is unreliable."); }
      const dC = quantile(prim, pos, 0.5) - quantile(prim, neg, 0.5);
      if (!(dC > 0)) throw new Error(s.name + ": the positive population is not brighter than the negative in its own channel.");
      matrix.push(idx.map((j) => {
        if (j === s.channel) return NaN;
        const col = s.columns[j];
        const mp = quantile(col, pos, 0.5), mn = quantile(col, neg, 0.5);
        const vp = sd(col, pos, mp), vn = sd(col, neg, mn);
        return Math.sqrt(Math.max(0, vp * vp - vn * vn)) / Math.sqrt(dC);
      }));
    });
    return { names, matrix, warnings };
  }
  function ssmCSV(ssm) {
    const head = ["Stain \\ Detector"].concat(ssm.names).map(csvCell).join(",");
    return [head].concat(ssm.matrix.map((r, i) => [ssm.names[i]].concat(r.map((v) => (isFinite(v) ? String(+v.toFixed(4)) : ""))).map(csvCell).join(","))).join("\n") + "\n";
  }

  /**
   * Map a gating template onto a sample's channel list. Channels are matched by $PnN name ignoring case, spaces and
   * hyphens, then by stain name. Returns {gates (with x/y renamed), missing: [channel names not found], renamed: n}.
   */
  function mapTemplate(gates, channels) {
    const norm = (s) => String(s || "").toLowerCase().replace(/[\s_\-]+/g, "");
    const byName = new Map(), byStain = new Map();
    channels.forEach((c) => { byName.set(norm(c.name), c.name); if (c.stain) byStain.set(norm(c.stain), c.name); });
    const missing = new Set();
    let renamed = 0;
    const find = (name) => {
      if (name == null) return name;
      if (channels.some((c) => c.name === name)) return name;
      const hit = byName.get(norm(name)) || byStain.get(norm(name));
      if (hit) { renamed++; return hit; }
      missing.add(name);
      return name;
    };
    const out = gates.map((g) => { const c = Object.assign({}, g); if (c.type !== "bool") { c.x = find(c.x); if (c.y != null) c.y = find(c.y); } return c; });
    return { gates: out, missing: Array.from(missing), renamed };
  }

  const COMP_SCHEMA = "xook.compensation/1";
  const compToJSON = (spill, meta) => JSON.stringify({ schema: COMP_SCHEMA, names: spill.names, matrix: spill.matrix, note: "Spillover matrix S; E_comp = E_raw x S^-1.", meta: meta || {} }, null, 2);
  function compFromJSON(text) {
    let o;
    try { o = JSON.parse(text); } catch (e) { throw new Error("That file is not valid JSON."); }
    if (!o || o.schema !== COMP_SCHEMA || !Array.isArray(o.names) || !Array.isArray(o.matrix)) throw new Error("Not an Xook compensation matrix (.json).");
    const n = o.names.length;
    if (!n || o.matrix.length !== n || o.matrix.some((r) => !Array.isArray(r) || r.length !== n || r.some((v) => typeof v !== "number" || !isFinite(v)))) throw new Error("The matrix is not square or has non-numeric values.");
    return { names: o.names.map(String), matrix: o.matrix };
  }

  // ---- gating templates (.json) ----
  const TEMPLATE_SCHEMA = "xook.fcs-gating/1";
  function templateToJSON(gates, meta) { return JSON.stringify({ schema: TEMPLATE_SCHEMA, gates, meta: meta || {} }, null, 2); }
  /** Read a template and return its gates plus the axis settings saved with it: {gates, axes: {kind, cof, globalCof}}. */
  function templateParse(text) {
    const gates = templateFromJSON(text);
    let meta = {};
    try { meta = JSON.parse(text).meta || {}; } catch (e) { meta = {}; }
    const ax = meta.axes && typeof meta.axes === "object" ? meta.axes : {};
    const clean = (o) => { const r = {}; if (o && typeof o === "object") for (const k of Object.keys(o)) r[k] = o[k]; return r; };
    return { gates, axes: { kind: clean(ax.kind), cof: clean(ax.cof), globalCof: isFinite(ax.globalCof) && ax.globalCof > 0 ? ax.globalCof : null }, meta };
  }
  function templateFromJSON(text) {
    let o;
    try { o = JSON.parse(text); } catch (e) { throw new Error("That file is not valid JSON."); }
    if (!o || o.schema !== TEMPLATE_SCHEMA || !Array.isArray(o.gates)) throw new Error("Not an Xook gating template (.json).");
    const ids = new Set();
    for (const g of o.gates) {
      if (!g || typeof g.id !== "string" || typeof g.name !== "string" || !["rect", "poly", "quad", "interval", "time", "bool"].includes(g.type) || (g.type !== "bool" && typeof g.x !== "string")) throw new Error("A gate in the template is malformed.");
      if (ids.has(g.id)) throw new Error("Duplicate gate id in the template.");
      ids.add(g.id);
      if (g.type === "bool") {
        if (!BOOL_OPS[g.op] || typeof g.a !== "string" || typeof g.b !== "string") throw new Error("Boolean gate '" + g.name + "' needs an operation and two operand gates.");
        continue;
      }
      const ok = g.type === "rect" ? g.rect && [g.rect.x0, g.rect.x1, g.rect.y0, g.rect.y1].every(isFinite)
        : g.type === "poly" ? Array.isArray(g.poly) && g.poly.length >= 3 && g.poly.every((p) => Array.isArray(p) && p.length === 2 && isFinite(p[0]) && isFinite(p[1]))
        : g.type === "quad" ? g.quad && isFinite(g.quad.sx) && isFinite(g.quad.sy) && [1, 2, 3, 4].includes(g.quad.q)
        : g.interval && isFinite(g.interval.lo) && isFinite(g.interval.hi);
      if (!ok) throw new Error("Gate '" + g.name + "' has invalid geometry.");
      if (g.type !== "interval" && g.type !== "time" && typeof g.y !== "string") throw new Error("Gate '" + g.name + "' needs a Y channel.");
    }
    for (const g of o.gates) if (g.parent && !ids.has(g.parent)) throw new Error("Gate '" + g.name + "' points at a parent that is not in the template.");
    for (const g of o.gates) if (g.type === "bool" && (!ids.has(g.a) || !ids.has(g.b) || g.a === g.id || g.b === g.id)) throw new Error("Boolean gate '" + g.name + "' points at a gate that is not in the template.");
    return o.gates;
  }

  // ---- batch statistics as CSV ----
  const csvCell = (v) => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function batchCSV(rows, channelLabel) {
    const head = ["Sample", "Gate", "Events", "% Parent", "% Total", "Mean MFI", "Median MFI", "Geometric mean MFI", "CV%", "Robust CV%", "Stain Index"];
    const f = (v, d) => (isFinite(v) ? String(+v.toFixed(d)) : "");
    const lines = [head.join(",")].concat(rows.map((r) => [r.sample, r.gate, r.events, f(r.pctParent, 3), f(r.pctTotal, 3), f(r.mean, 2), f(r.median, 2), f(r.gmean, 2), f(r.cv, 2), f(r.rcv, 2), f(r.si, 3)].map(csvCell).join(",")));
    if (channelLabel) lines.push("", csvCell("MFI channel: " + channelLabel));
    return lines.join("\n") + "\n";
  }

  // ---- simulated demo data: clearly not real patient data ----
  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const normal = () => { let x = 0; while (x === 0) x = u(); return Math.sqrt(-2 * Math.log(x)) * Math.cos(2 * Math.PI * u()); };
    return { u, normal };
  }
  const mkChannel = (i, name, stain, range) => ({ index: i, name, stain, label: stain ? name + " \u00b7 " + stain : name, bits: 32, range, log: { decades: 0, offset: 0 }, gain: 1, datatype: "F", isTime: name === "Time", isScatter: /^(FSC|SSC)/.test(name) });

  /**
   * Build a simulated tube. cfg.fluors: [{name, stain, pos: fractionPositive, med (positive median), spread}],
   * cfg.spill: optional {names, matrix} applied to the simulated "true" values, so that compensation recovers them.
   */
  function simulateTube(cfg) {
    const n = cfg.events, R = rng(cfg.seed), range = 262144;
    const fl = cfg.fluors;
    const channels = [mkChannel(0, "FSC-A", "", range), mkChannel(1, "FSC-H", "", range), mkChannel(2, "SSC-A", "", range)];
    fl.forEach((f, k) => channels.push(mkChannel(3 + k, f.name, f.stain, range)));
    channels.push(mkChannel(3 + fl.length, "Time", "", range));
    const cols = channels.map(() => new Float32Array(n));
    const truth = fl.map(() => new Float32Array(n));
    const clamp = (v) => Math.max(-2000, Math.min(range, v));
    for (let e = 0; e < n; e++) {
      const r = R.u();
      let fsc, ssc, ratio = 0.9 + R.normal() * 0.025, group = "cell";
      if (r < cfg.debris) { fsc = 6000 + Math.abs(R.normal()) * 9000; ssc = 3000 + Math.abs(R.normal()) * 7000; group = "debris"; }
      else if (r < cfg.debris + cfg.doublets) { fsc = 130000 + R.normal() * 22000; ssc = 50000 + R.normal() * 14000; ratio = 0.55 + R.normal() * 0.05; group = "doublet"; }
      else { const c = cfg.cellTypes(R); fsc = c.fsc + R.normal() * c.fscSd; ssc = c.ssc + R.normal() * c.sscSd; group = c.pop; }
      const fsca = clamp(fsc), ssca = clamp(ssc);
      cols[0][e] = fsca; cols[1][e] = clamp(fsca * ratio); cols[2][e] = ssca;
      for (let k = 0; k < fl.length; k++) {
        const f = fl[k];
        const on = f.decide(group, R);
        const v = on ? Math.exp(Math.log(f.med) + R.normal() * f.spread) : R.normal() * f.noise;
        truth[k][e] = v;
      }
    }
    // Time: a steady stream. A "clog" window keeps only a tenth of its events, so the event rate collapses there.
    const tcol = cols[3 + fl.length];
    for (let e = 0; e < n; e++) {
      let t = R.u() * cfg.duration;
      if (cfg.clog) {
        const t0 = cfg.clog[0] * cfg.duration, t1 = cfg.clog[1] * cfg.duration;
        if (t >= t0 && t <= t1 && R.u() < 0.9) { const rest = R.u() * (cfg.duration - (t1 - t0)); t = rest < t0 ? rest : rest + (t1 - t0); }
      }
      tcol[e] = t;
    }
    // Observed = true x S (a row vector times the matrix), so compensation with S^-1 recovers the truth.
    const S = cfg.spill && cfg.spill.matrix;
    for (let e = 0; e < n; e++) {
      for (let j = 0; j < fl.length; j++) {
        let v = 0;
        for (let i = 0; i < fl.length; i++) v += truth[i][e] * (S ? S[i][j] : (i === j ? 1 : 0));
        cols[3 + j][e] = clamp(v);
      }
    }
    return { channels, columns: cols, count: n, spill: cfg.spill || null, name: cfg.name, timeStep: 0.01, simulated: true, warnings: [], version: "simulated" };
  }

  /** Two simulated datasets. Every tube is labelled "(simulated)" and is generated, not measured. */
  function demoDatasets() {
    const lymphMix = (pT, pB) => (R) => {
      const u = R.u();
      if (u < 0.72) { const t = R.u(); return { pop: t < pT ? "T" : t < pT + pB ? "B" : "NK", fsc: 70000, fscSd: 9000, ssc: 28000, sscSd: 6000 }; }
      if (u < 0.86) return { pop: "mono", fsc: 120000, fscSd: 16000, ssc: 55000, sscSd: 12000 };
      return { pop: "gran", fsc: 100000, fscSd: 14000, ssc: 120000, sscSd: 20000 };
    };
    const pbmcSpill = { names: ["B530-A", "R670-A", "V450-A"], matrix: [[1, 0.002, 0.01], [0.04, 1, 0.02], [0.002, 0.15, 1]] };
    const pbmc = (name, seed, cd4, cd8, clog) => simulateTube({ name, seed, events: 20000, debris: 0.08, doublets: 0.05, duration: 60000, clog,
      cellTypes: lymphMix(0.62, 0.15), spill: pbmcSpill,
      fluors: [
        { name: "B530-A", stain: "CD3 FITC", med: 9000, spread: 0.45, noise: 90, decide: (g) => g === "T" },
        { name: "R670-A", stain: "CD4 APC", med: 8000, spread: 0.45, noise: 90, decide: (g, R) => g === "T" && R.u() < cd4 },
        { name: "V450-A", stain: "CD8 BV421", med: 12000, spread: 0.45, noise: 90, decide: (g, R) => g === "T" && R.u() < cd8 },
      ] });
    // The FMO tube has everything but CD4: its CD4 channel only shows background and spillover.
    const fmo = simulateTube({ name: "FMO CD4 (simulated)", seed: 303, events: 20000, debris: 0.08, doublets: 0.05, duration: 60000,
      cellTypes: lymphMix(0.62, 0.15), spill: pbmcSpill,
      fluors: [
        { name: "B530-A", stain: "CD3 FITC", med: 9000, spread: 0.45, noise: 90, decide: (g) => g === "T" },
        { name: "R670-A", stain: "CD4 APC", med: 8000, spread: 0.45, noise: 120, decide: () => false },
        { name: "V450-A", stain: "CD8 BV421", med: 12000, spread: 0.45, noise: 90, decide: (g, R) => g === "T" && R.u() < 0.3 },
      ] });
    const apoSpill = { names: ["B530-A", "Y585-A"], matrix: [[1, 0.2], [0.02, 1]] };
    const apo = (name, seed, early, late, necro) => simulateTube({ name, seed, events: 20000, debris: 0.06, doublets: 0.04, duration: 40000,
      cellTypes: (R) => {
        const u = R.u();
        return { pop: u < early ? "early" : u < early + late ? "late" : u < early + late + necro ? "necro" : "live", fsc: 105000, fscSd: 14000, ssc: 60000, sscSd: 13000 };
      },
      spill: apoSpill,
      fluors: [
        { name: "B530-A", stain: "Annexin V FITC", med: 8000, spread: 0.5, noise: 100, decide: (g) => g === "early" || g === "late" },
        { name: "Y585-A", stain: "PI", med: 9000, spread: 0.5, noise: 100, decide: (g) => g === "late" || g === "necro" },
      ] });
    return {
      pbmc: { title: "Human PBMC immunophenotyping (simulated)", note: "Simulated data: FSC-A, FSC-H, SSC-A, CD3, CD4, CD8 plus a CD4 FMO tube. Not from a real donor.",
        tubes: [
          { name: "PBMC donor A (simulated)", role: "sample", ds: pbmc("PBMC donor A (simulated)", 101, 0.62, 0.3) },
          { name: "PBMC donor B (simulated)", role: "sample", ds: pbmc("PBMC donor B (simulated)", 202, 0.45, 0.45, [0.5, 0.58]) },
          { name: "FMO CD4 (simulated)", role: "fmo", ds: fmo },
        ] },
      apoptosis: { title: "Annexin V / PI apoptosis assay (simulated)", note: "Simulated data: untreated versus treated cells. Not from a real experiment.",
        tubes: [
          { name: "Untreated (simulated)", role: "sample", ds: apo("Untreated (simulated)", 404, 0.04, 0.02, 0.02) },
          { name: "Treated (simulated)", role: "sample", ds: apo("Treated (simulated)", 505, 0.28, 0.2, 0.05) },
        ] },
    };
  }

  XK.fcsGate = { DEFAULT_COFACTOR, SUBSAMPLE_ABOVE, KINDS, transformFn, inverseFn, axisTicks, axisView, fmtLinear, quantile, sortedValues,
    subsampleIndices, pointInPolygon, applyGate, gateMasks, booleanOp, boolLabel, BOOL_OPS, channelStats, robustScale, stainIndex, tubeRows, breadcrumb, starterGates, suggestTimeGate, densityGrid, kdeGrid, contourRings, CONTOUR_LEVELS, ridgeOffsets,
    contourSegments, histogram, autoThreshold, spilloverFromSingleStains, spilloverSpreadingMatrix, ssmCSV, mapTemplate, compToJSON, compFromJSON, templateToJSON, templateFromJSON, templateParse,
    batchCSV, simulateTube, demoDatasets, TEMPLATE_SCHEMA, COMP_SCHEMA };
})(typeof globalThis !== "undefined" ? globalThis : this);
