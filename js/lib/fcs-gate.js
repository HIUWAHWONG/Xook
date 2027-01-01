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
  const KINDS = ["linear", "log10", "asinh", "biex"];

  // ---- biexponential display scale (Parks et al. 2006; Moore & Parks 2012) ----
  // S(x) = a e^{b x} - c e^{-d x} + f on x in [0, 1]: S(1) = T (top of scale), S(x1) = 0, linear through zero
  // and logarithmic above it. M = displayed decades, W = decades given to the negative range (Neg-Width),
  // A = 0 extra negative decades. The parameter d solves 2 (ln d - ln b) + w (b + d) = 0 (bisection). The
  // inverse is read from a fine table, so a transformed value costs one binary search and no iteration.
  // Display only: statistics are always computed on the linear values.
  const BIEX_T = 262144, BIEX_M = 4.5;
  const biexCache = new Map();
  function biexModel(W) {
    const wDec = Math.min(2, Math.max(0.05, W > 0 ? W : 0.5)), key = wDec.toFixed(4);
    let m = biexCache.get(key);
    if (m) return m;
    const w = wDec / BIEX_M, b = BIEX_M * Math.LN10, x1 = w, x0 = 2 * w;
    let lo = 0, hi = b;
    for (let i = 0; i < 80; i++) { const d = (lo + hi) / 2; if (2 * (Math.log(d) - Math.log(b)) + w * (b + d) < 0) lo = d; else hi = d; }
    const d = (lo + hi) / 2, ca = Math.exp(x0 * (b + d)), mfa = Math.exp(b * x1) - ca / Math.exp(d * x1);
    const a = BIEX_T / ((Math.exp(b) - mfa) - ca / Math.exp(d)), c = ca * a, f = -mfa * a;
    const S = (x) => a * Math.exp(b * x) - c * Math.exp(-d * x) + f;
    const N = 8192, xMin = -1.2, xMax = 1.15, xs = new Float64Array(N + 1), vs = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) { xs[i] = xMin + (xMax - xMin) * i / N; vs[i] = S(xs[i]); }
    m = { W: wDec, w, x1, S, xs, vs, N };
    if (biexCache.size > 64) biexCache.clear();
    biexCache.set(key, m);
    return m;
  }
  /** Position on the display axis (zero maps to 0, the top of scale to M - W) for a linear value. */
  function biexForward(W) {
    const m = biexModel(W), { xs, vs, N } = m, k = BIEX_M;
    return (v) => {
      if (!(v === v)) return NaN;
      if (v <= vs[0]) return (xs[0] - m.x1) * k;
      if (v >= vs[N]) return (xs[N] - m.x1) * k;
      let lo = 0, hi = N;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (vs[mid] <= v) lo = mid; else hi = mid; }
      const t = (v - vs[lo]) / (vs[hi] - vs[lo]);
      return (xs[lo] + t * (xs[hi] - xs[lo]) - m.x1) * k;
    };
  }
  function biexInverse(W) { const m = biexModel(W); return (p) => m.S(p / BIEX_M + m.x1); }
  /**
   * Data-driven negative width: W = (M - log10(T / |r|)) / 2, with r the 5th percentile of the negative values
   * (Parks et al. 2006). Fewer than 10 negatives, or r so small that W would be below zero, give the defaults
   * documented in the interface (0.5 with no negatives, otherwise the bound 0.05); the result is limited to [0.05, 2].
   */
  function estimateNegWidth(col, mask) {
    const neg = [];
    for (let i = 0; i < col.length; i++) if ((!mask || mask[i]) && col[i] < 0) neg.push(col[i]);
    if (neg.length < 10) return { W: 0.5, r: NaN, n: neg.length, auto: false };
    neg.sort((x, y) => x - y);
    const r = neg[Math.min(neg.length - 1, Math.floor(0.05 * (neg.length - 1)))];
    const W = (BIEX_M - Math.log10(BIEX_T / Math.abs(r))) / 2;
    return { W: Math.min(2, Math.max(0.05, +W.toFixed(3))), r, n: neg.length, auto: true };
  }
  const sigKind = (k) => k === "asinh" || k === "biex";
  function transformFn(kind, cofactor) {
    if (kind === "biex") return biexForward(cofactor);
    const cof = cofactor > 0 ? cofactor : DEFAULT_COFACTOR;
    if (kind === "log10") return (x) => (x > 1 ? Math.log10(x) : 0);
    if (kind === "asinh") return (x) => Math.asinh(x / cof);
    return (x) => x;
  }
  function inverseFn(kind, cofactor) {
    if (kind === "biex") return biexInverse(cofactor);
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
    if (sigKind(kind) && lo < 0) {
      for (let k = 5; k >= 2; k--) { const raw = -Math.pow(10, k), pos = f(raw); if (pos >= lo && pos <= hi) out.push({ raw, pos, major: true, sign: -1, exp: k }); }
    }
    if (sigKind(kind) && lo <= 0 && hi >= 0) out.push({ raw: 0, pos: 0, major: true, zero: true, text: "0" });
    const first = sigKind(kind) ? 2 : 0;
    for (let k = first; k <= 7; k++) {
      const raw = Math.pow(10, k), pos = f(raw);
      if (pos >= lo - 1e-9 && pos <= hi + 1e-9) out.push({ raw, pos, major: true, sign: 1, exp: k });
    }
    // Minor ticks: 2..9 x each decade, kept off the labelled ones.
    const minors = [];
    for (let k = (sigKind(kind) ? 2 : 0); k <= 7; k++) for (let m = 2; m <= 9; m++) {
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
  /** Median of the finite values of `col` where `mask` is set (or all), by quickselect: linear time, no full sort. */
  function medianOf(col, mask) {
    let n = 0;
    const tmp = new Float32Array(col.length);
    for (let i = 0; i < col.length; i++) if ((!mask || mask[i]) && isFinite(col[i])) tmp[n++] = col[i];
    if (!n) return NaN;
    const sel = (k) => {
      let lo = 0, hi = n - 1;
      while (lo < hi) {
        const pv = tmp[(lo + hi) >> 1];
        let i = lo, j = hi;
        while (i <= j) { while (tmp[i] < pv) i++; while (tmp[j] > pv) j--; if (i <= j) { const t = tmp[i]; tmp[i] = tmp[j]; tmp[j] = t; i++; j--; } }
        if (k <= j) hi = j; else if (k >= i) lo = i; else return tmp[k];
      }
      return tmp[k];
    };
    const mid = n >> 1, upper = sel(mid);
    if (n % 2) return upper;
    let lower = -Infinity;
    for (let i = 0; i < mid; i++) if (tmp[i] > lower) lower = tmp[i];
    return (lower + upper) / 2;
  }
  function quantile(col, mask, q) { return quantileSorted(sortedValues(col, mask), q); }

  /** A sensible view of one axis in transformed units: [lo, hi]. */
  const sortedAll = new WeakMap();
  function axisView(col, kind, cofactor, rangeHint) {
    const f = transformFn(kind, cofactor);
    // Columns are never modified after they are built, so the sorted copy used for the view limits is kept per column.
    let s = sortedAll.get(col);
    if (!s) { s = sortedValues(col, null); sortedAll.set(col, s); }
    const top = quantileSorted(s, 0.9995), bottom = quantileSorted(s, 0.0005);
    if (kind === "linear") {
      const hi = rangeHint > 0 && rangeHint >= top ? rangeHint : top * 1.08;
      return [Math.min(0, bottom), hi > 0 ? hi : 1];
    }
    const hiRaw = Math.max(rangeHint > 0 ? Math.min(rangeHint, top * 4) : 0, top * 1.1, 10);
    const hi = f(hiRaw);
    let lo = sigKind(kind) ? Math.min(f(bottom), 0) : 0;
    if (sigKind(kind)) lo = Math.max(lo, f(-1e4));
    if (sigKind(kind) && lo > -0.35) lo = -0.35;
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
    // Per-sample density adapt: a magnetic polygon is re-centred on this sample's own density peak (see adaptShift).
    let poly = gate.poly;
    if (type === "poly" && gate.adapt && Y) {
      const ex = [], ey = [], r = gate.adapt.range;
      for (let i = 0; i < count; i++) {
        if (parentMask && !parentMask[i]) continue;
        if (!isFinite(X[i]) || !isFinite(Y[i])) continue;
        const a = fx(X[i]), b = fy(Y[i]);
        if (a >= r.x0 && a <= r.x1 && b >= r.y0 && b <= r.y1) { ex.push(a); ey.push(b); }
      }
      const sh = adaptShift(gate.adapt, ex, ey);
      if (sh[0] || sh[1]) poly = gate.poly.map((q) => [q[0] + sh[0], q[1] + sh[1]]);
    }
    for (let i = 0; i < count; i++) {
      if (parentMask && !parentMask[i]) continue;
      const x = X[i];
      if (!isFinite(x)) continue;
      const tx = fx(x);
      let hit = false;
      if (type === "interval" || type === "time") {
        hit = tx >= gate.interval.lo && tx <= gate.interval.hi;
        // A Time QC gate that keeps several clean stretches stores the further ones in `extra`.
        if (!hit && gate.extra) for (const r of gate.extra) { if (tx >= r.lo && tx <= r.hi) { hit = true; break; } }
      } else {
        const y = Y[i];
        if (!isFinite(y)) continue;
        const ty = fy(y);
        if (type === "rect") hit = tx >= gate.rect.x0 && tx <= gate.rect.x1 && ty >= gate.rect.y0 && ty <= gate.rect.y1;
        else if (type === "poly") hit = pointInPolygon(tx, ty, poly);
        else if (type === "ellipse") hit = pointInEllipse(tx, ty, gate.ellipse);
        else if (type === "quad") {
          // Q1 upper-left, Q2 upper-right, Q3 lower-right, Q4 lower-left. Quadrants with their own ray angles use sectors.
          if (gate.quad.rays) { hit = quadSector(tx, ty, gate.quad) === gate.quad.q; if (hit) mask[i] = 1; continue; }
          const right = tx >= gate.quad.sx, up = ty >= gate.quad.sy;
          hit = gate.quad.q === 1 ? !right && up : gate.quad.q === 2 ? right && up : gate.quad.q === 3 ? right && !up : !right && !up;
        }
      }
      if (hit) mask[i] = 1;
    }
    return { mask, ok: true };
  }

  // ---- Boolean gates: set algebra on two populations ----
  const BOOL_OPS = { and: "AND", or: "OR", andnot: "AND NOT" };
  /** Complement gates use op "not" (all events outside A); they are created by a button and not offered in the operation list. */
  const NOT_OP = "not";
  /** One event under a Boolean operation: and = A and B; or = A or B; andnot = A and not B (a and b are 0 or 1). */
  function booleanOp(op, a, b) {
    if (op === "and") return a && b ? 1 : 0;
    if (op === "or") return a || b ? 1 : 0;
    if (op === "andnot") return a && !b ? 1 : 0;
    if (op === NOT_OP) return a ? 0 : 1;
    return 0;
  }
  /** Text of a Boolean gate, e.g. "Blast AND NOT Dead". */
  function boolLabel(g, gates) {
    const nm = (id) => { const q = (gates || []).find((x) => x.id === id); return q ? q.name : "?"; };
    if (g.op === NOT_OP) return "NOT " + nm(g.a);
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
    if (!n) return { n: 0, mean: NaN, median: NaN, cv: NaN, gmean: NaN, rcv: NaN, rsd: NaN, positive: 0 };
    let sum = 0, logSum = 0, pos = 0;
    for (let i = 0; i < n; i++) { sum += s[i]; if (s[i] > 0) { logSum += Math.log(s[i]); pos++; } }
    const mean = sum / n;
    let ss = 0;
    for (let i = 0; i < n; i++) ss += (s[i] - mean) * (s[i] - mean);
    const sd = n > 1 ? Math.sqrt(ss / (n - 1)) : NaN;
    const rs = robustScale(s);
    return { n, mean, median: rs.median, cv: mean !== 0 && isFinite(sd) ? (sd / Math.abs(mean)) * 100 : NaN,
      gmean: pos ? Math.exp(logSum / pos) : NaN, positive: pos,
      rcv: rs.median !== 0 ? (1.4826 * rs.mad) / Math.abs(rs.median) * 100 : NaN, rsd: 1.4826 * rs.mad };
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

  // % Parent divides by the gate's parent, % Root by every acquired event of the sample (the root of the tree), so the
  // two answer different questions (Maecker and Trotter 2006). A count n carries a Poisson CV of 100 / sqrt(n) %, and a
  // parent population under LOW_EVENTS events gives a % Parent too uncertain to interpret closely.
  const LOW_EVENTS = 100;
  const poissonCV = (n) => (n > 0 ? 100 / Math.sqrt(n) : NaN);
  /** "CD4+ / Live / Singlets": the gate first, then its ancestors up to the first gate drawn on all events. */
  function gatePath(gates, id) {
    const byId = new Map(gates.map((g) => [g.id, g]));
    const names = [];
    for (let g = byId.get(id), d = 0; g && d < 64; g = byId.get(g.parent), d++) names.push(g.name);
    return names.join(" / ");
  }
  /**
   * Pivot batch rows into a grouped table: one row per gate and metric, one column per FCS sample, samples side by side
   * under their condition (group). `rows` are tubeRows output of every sample (the "All events" rows are skipped),
   * `groupOf(sampleName)` gives the condition, `order` the sample order. Stain Index exists for 1D interval gates only,
   * so other cells stay empty. Returns {groups, samples, metrics, table} with table = [[label, v1, v2, ...], ...].
   */
  const GROUPED_METRICS = [["% Parent", "pctParent"], ["% Root", "pctRoot"], ["Count", "events"], ["gMFI", "gmean"], ["Stain Index", "si"]];
  function groupedWide(rows, groupOf, order) {
    const samples = (order && order.length ? order : [...new Set(rows.map((r) => r.sample))]).filter((n) => rows.some((r) => r.sample === n));
    const gOf = (n) => (groupOf ? groupOf(n) : n);
    const groups = [];
    samples.forEach((n) => { const g = gOf(n); if (groups.indexOf(g) < 0) groups.push(g); });
    // Samples are ordered by condition so that replicates of one condition sit next to each other.
    const sorted = [];
    groups.forEach((g) => samples.forEach((n) => { if (gOf(n) === g) sorted.push(n); }));
    const gateKeys = [];
    rows.forEach((r) => { if (r.gate !== "All events" && gateKeys.indexOf(r.path || r.gate) < 0) gateKeys.push(r.path || r.gate); });
    const table = [];
    for (const gk of gateKeys) {
      for (const [label, key] of GROUPED_METRICS) {
        const line = [gk, label];
        let any = false;
        for (const n of sorted) {
          const r = rows.find((q) => q.sample === n && (q.path || q.gate) === gk && q.ok !== false);
          const v = r ? r[key] : NaN;
          if (isFinite(v)) any = true;
          line.push(isFinite(v) ? +(+v).toFixed(key === "events" ? 0 : 4) : "");
        }
        if (any) table.push(line);
      }
    }
    return { groups, samples: sorted, groupOfSample: sorted.map(gOf), metrics: GROUPED_METRICS.map((m) => m[0]), table };
  }
  /** The grouped pivot as CSV: a metadata block of key,value lines, a blank line, a condition row, a sample row, then the data. */
  function groupedWideCSV(wide, meta) {
    const lines = [];
    (meta || []).forEach((m) => lines.push([m[0], m[1]].map(csvCell).join(",")));
    if (lines.length) lines.push("");
    lines.push(["Gate path", "Metric"].concat(wide.groupOfSample).map(csvCell).join(","));
    lines.push(["", "Sample"].concat(wide.samples).map(csvCell).join(","));
    wide.table.forEach((r) => lines.push(r.map(csvCell).join(",")));
    return lines.join("\n") + "\n";
  }

  /**
   * Batch rows for one tube: one per gate, plus the "All events" root. mfiChannel: dataset channel index
   * (or -1). Returns [{gate, events, pctParent, pctTotal, mean, median, cv, gmean, rcv, si}]. `si` is set only
   * for 1D interval gates (the Stain Index of the interval's own channel against the rest of the parent).
   */
  function tubeRows(tubeName, gates, columns, channels, count, mfiChannel) {
    const masks = gateMasks(gates, columns, channels, count);
    const pathOf = (id) => gatePath(gates, id);
    const col = mfiChannel >= 0 ? columns[mfiChannel] : null;
    const rows = [];
    const stat = (mask) => (col ? channelStats(col, mask) : { mean: NaN, median: NaN, cv: NaN, gmean: NaN, rcv: NaN, rsd: NaN });
    const allStat = stat(null);
    rows.push({ sample: tubeName, gate: "All events", path: "All events", parentCount: count, pctRoot: 100, poissonCV: poissonCV(count), lowEvents: count < LOW_EVENTS, events: count, pctParent: 100, pctTotal: 100, mean: allStat.mean, median: allStat.median, cv: allStat.cv, gmean: allStat.gmean, rcv: allStat.rcv, rsd: allStat.rsd, si: NaN });
    for (const g of gates) {
      const m = masks.get(g.id), s = stat(m.mask);
      let si = NaN;
      if (m.ok && g.type === "interval") {
        const xi = channels.findIndex((c) => c.name === g.x);
        const pm = g.parent && masks.get(g.parent) ? masks.get(g.parent).mask : null;
        if (xi >= 0) si = stainIndex(columns[xi], m.mask, pm);
      }
      rows.push({ sample: tubeName, gate: g.name, id: g.id, path: pathOf(g.id), events: m.count,
        parentCount: m.parentCount, pctRoot: count ? (m.count / count) * 100 : NaN, poissonCV: poissonCV(m.count), lowEvents: m.parentCount < LOW_EVENTS,
        pctParent: m.parentCount ? (m.count / m.parentCount) * 100 : NaN,
        pctTotal: count ? (m.count / count) * 100 : NaN, mean: s.mean, median: s.median, cv: s.cv, gmean: s.gmean, rcv: s.rcv, rsd: s.rsd, si, ok: m.ok });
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
      if (!g || typeof g.id !== "string" || typeof g.name !== "string" || !["rect", "poly", "quad", "interval", "time", "bool", "ellipse"].includes(g.type) || (g.type !== "bool" && typeof g.x !== "string")) throw new Error("A gate in the template is malformed.");
      if (ids.has(g.id)) throw new Error("Duplicate gate id in the template.");
      ids.add(g.id);
      if (g.type === "bool") {
        if ((!BOOL_OPS[g.op] && g.op !== NOT_OP) || typeof g.a !== "string" || typeof g.b !== "string") throw new Error("Boolean gate '" + g.name + "' needs an operation and two operand gates.");
        continue;
      }
      const ok = g.type === "rect" ? g.rect && [g.rect.x0, g.rect.x1, g.rect.y0, g.rect.y1].every(isFinite)
        : g.type === "poly" ? Array.isArray(g.poly) && g.poly.length >= 3 && g.poly.every((p) => Array.isArray(p) && p.length === 2 && isFinite(p[0]) && isFinite(p[1]))
        : g.type === "quad" ? g.quad && isFinite(g.quad.sx) && isFinite(g.quad.sy) && [1, 2, 3, 4].includes(g.quad.q)
          && (!g.quad.rays || (Array.isArray(g.quad.rays) && g.quad.rays.length === 4 && g.quad.rays.every((r) => Array.isArray(r) && isFinite(r[0]) && isFinite(r[1]) && (r[0] || r[1]))))
        : g.type === "ellipse" ? g.ellipse && [g.ellipse.cx, g.ellipse.cy, g.ellipse.rx, g.ellipse.ry, g.ellipse.angle].every(isFinite) && g.ellipse.rx > 0 && g.ellipse.ry > 0
        : g.interval && isFinite(g.interval.lo) && isFinite(g.interval.hi) && (!g.extra || (g.type === "time" && Array.isArray(g.extra) && g.extra.every((r) => r && isFinite(r.lo) && isFinite(r.hi))));
      if (!ok) throw new Error("Gate '" + g.name + "' has invalid geometry.");
      if (g.adapt && !(g.adapt.range && [g.adapt.x, g.adapt.y, g.adapt.range.x0, g.adapt.range.x1, g.adapt.range.y0, g.adapt.range.y1].every(isFinite))) throw new Error("Gate '" + g.name + "' has invalid density-adapt settings.");
      if (g.type !== "interval" && g.type !== "time" && typeof g.y !== "string") throw new Error("Gate '" + g.name + "' needs a Y channel.");
      if (g.thr && !(["x", "y"].includes(g.thr.axis) && isFinite(g.thr.v) && typeof g.thr.id === "string" && g.type === "rect")) throw new Error("Gate '" + g.name + "' has invalid threshold settings.");
    }
    validateOverrides(o.gates);
    for (const g of o.gates) if (g.parent && !ids.has(g.parent)) throw new Error("Gate '" + g.name + "' points at a parent that is not in the template.");
    for (const g of o.gates) if (g.type === "bool" && (!ids.has(g.a) || !ids.has(g.b) || g.a === g.id || g.b === g.id)) throw new Error("Boolean gate '" + g.name + "' points at a gate that is not in the template.");
    return o.gates;
  }

  // ---- batch statistics as CSV ----
  const csvCell = (v) => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function batchCSV(rows, channelLabel) {
    const head = ["Sample", "Gate", "Gate path", "Events", "Parent events", "% Parent", "% Root", "Poisson CV% of count", "Mean MFI", "Median MFI", "Geometric mean MFI", "CV%", "Robust CV%", "rSD", "Stain Index"];
    const f = (v, d) => (isFinite(v) ? String(+v.toFixed(d)) : "");
    const lines = [head.join(",")].concat(rows.map((r) => [r.sample, r.gate, r.path || r.gate, r.events, r.parentCount, f(r.pctParent, 3), f(r.pctRoot != null ? r.pctRoot : r.pctTotal, 3), f(r.poissonCV, 2), f(r.mean, 2), f(r.median, 2), f(r.gmean, 2), f(r.cv, 2), f(r.rcv, 2), f(r.rsd, 2), f(r.si, 3)].map(csvCell).join(",")));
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
    // A small two-colour panel for a first look: Unstained, Control and Treated tubes, CD4 FITC and CD8 PE on mutually exclusive T-cell subsets.
    const quickSpill = { names: ["FITC-A", "PE-A"], matrix: [[1, 0.12], [0.01, 1]] };
    const quickTube = (name, seed, pT4, pT8, stained) => simulateTube({ name, seed, events: 6000, debris: 0.06, doublets: 0.04, duration: 30000,
      cellTypes: (R) => {
        const u = R.u();
        if (u < pT4) return { pop: "T4", fsc: 70000, fscSd: 8000, ssc: 26000, sscSd: 5000 };
        if (u < pT4 + pT8) return { pop: "T8", fsc: 70000, fscSd: 8000, ssc: 26000, sscSd: 5000 };
        if (u < 0.70) return { pop: "other", fsc: 72000, fscSd: 9000, ssc: 28000, sscSd: 6000 };
        if (u < 0.85) return { pop: "mono", fsc: 120000, fscSd: 16000, ssc: 55000, sscSd: 12000 };
        return { pop: "gran", fsc: 100000, fscSd: 14000, ssc: 120000, sscSd: 20000 };
      },
      spill: quickSpill,
      fluors: [
        { name: "FITC-A", stain: "CD4 FITC", med: 9000, spread: 0.45, noise: 90, decide: (g) => stained && g === "T4" },
        { name: "PE-A", stain: "CD8 PE", med: 8000, spread: 0.45, noise: 90, decide: (g) => stained && g === "T8" },
      ] });
    // Two conditions with three replicates each, for the results table, the comparison and its test.
    const study = [["Control", 0.31, 0.15], ["Control", 0.28, 0.16], ["Control", 0.33, 0.14], ["Treated", 0.20, 0.25], ["Treated", 0.17, 0.28], ["Treated", 0.22, 0.24]].map(([group, p4, p8], i) => {
      const name = group + " " + ((i % 3) + 1) + " (simulated)";
      return { name, role: "sample", group, ds: quickTube(name, 28 + i, p4, p8, true) };
    });
    return {
      study: { title: "Control versus treated, three replicates each (simulated)", note: "Simulated data: an unstained tube and six stained tubes of 6,000 events with CD4 FITC and CD8 PE, generated in this browser. Not from a real experiment.",
        tubes: study.concat([
          { name: "Unstained (simulated)", role: "unstained", ds: quickTube("Unstained (simulated)", 20, 0.30, 0.15, false) },
        ]) },
      quick: { title: "Quick demo: CD4 FITC and CD8 PE (simulated)", note: "Simulated data: three tubes of 6,000 events (Unstained, Control, Treated) with FSC-A, SSC-A, CD4 FITC and CD8 PE, generated in this browser. Treated has a lower CD4 fraction and a higher CD8 fraction. Not from a real sample.",
        tubes: [
          { name: "Unstained (simulated)", role: "unstained", ds: quickTube("Unstained (simulated)", 7, 0.30, 0.15, false) },
          { name: "Control (simulated)", role: "sample", ds: quickTube("Control (simulated)", 8, 0.30, 0.15, true) },
          { name: "Treated (simulated)", role: "sample", ds: quickTube("Treated (simulated)", 9, 0.18, 0.27, true) },
        ] },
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


  // ---- geometry- and density-guided gates ----
  /** True when (x, y) lies inside a rotated ellipse {cx, cy, rx, ry, angle (radians, counter-clockwise from +x)}. */
  function pointInEllipse(x, y, e) {
    if (!(e.rx > 0) || !(e.ry > 0)) return false;
    const c = Math.cos(e.angle || 0), s = Math.sin(e.angle || 0), dx = x - e.cx, dy = y - e.cy;
    const u = dx * c + dy * s, v = -dx * s + dy * c;
    return (u * u) / (e.rx * e.rx) + (v * v) / (e.ry * e.ry) <= 1;
  }
  /** The outline of an ellipse as n polygon vertices (for drawing and export). */
  function ellipsePolygon(e, n) {
    const m = n || 72, c = Math.cos(e.angle || 0), s = Math.sin(e.angle || 0), out = [];
    for (let i = 0; i < m; i++) {
      const t = (2 * Math.PI * i) / m, u = e.rx * Math.cos(t), v = e.ry * Math.sin(t);
      out.push([e.cx + u * c - v * s, e.cy + u * s + v * c]);
    }
    return out;
  }

  /** Four ray directions of a quadrant gate as [dx, dy] in axis units, ordered counter-clockwise from +x: right, up, left, down. */
  function quadRays(quad) {
    const r = quad && quad.rays;
    return Array.isArray(r) && r.length === 4 ? r : [[1, 0], [0, 1], [-1, 0], [0, -1]];
  }
  /**
   * Which quadrant (1 upper-left, 2 upper-right, 3 lower-right, 4 lower-left) a point falls in when the four boundary
   * rays leave the centre at their own angles. Sectors run counter-clockwise: Q2 between ray 0 and 1, Q1 between 1 and 2,
   * Q4 between 2 and 3, Q3 between 3 and 0. With the default rays this equals the classic cross.
   */
  function quadSector(x, y, quad) {
    const rays = quadRays(quad), ang = (dx, dy) => (((Math.atan2(dy, dx) * 180) / Math.PI) % 360 + 360) % 360;
    const a0 = ang(rays[0][0], rays[0][1]), rel = (a) => ((a - a0) % 360 + 360) % 360;
    const d1 = rel(ang(rays[1][0], rays[1][1])), d2 = rel(ang(rays[2][0], rays[2][1])), d3 = rel(ang(rays[3][0], rays[3][1]));
    const r = rel(ang(x - quad.sx, y - quad.sy));
    return r < d1 ? 2 : r < d2 ? 1 : r < d3 ? 4 : 3;
  }
  /** Where a ray from (sx, sy) in direction (dx, dy) leaves the box [x0, x1] x [y0, y1], in axis units. */
  function rayToBox(sx, sy, dx, dy, x0, x1, y0, y1) {
    let t = Infinity;
    if (dx > 0) t = Math.min(t, (x1 - sx) / dx); else if (dx < 0) t = Math.min(t, (x0 - sx) / dx);
    if (dy > 0) t = Math.min(t, (y1 - sy) / dy); else if (dy < 0) t = Math.min(t, (y0 - sy) / dy);
    if (!isFinite(t) || t < 0) t = 0;
    return [sx + dx * t, sy + dy * t];
  }

  /**
   * Ramer-Douglas-Peucker simplification of a polyline of [x, y] points: keep the end points, find the point farthest
   * from the chord, and recurse on both halves when that distance exceeds `eps`. Returns a new array.
   */
  function rdp(pts, eps) {
    const n = pts.length;
    if (n < 3) return pts.map((p) => p.slice());
    const keep = new Uint8Array(n);
    keep[0] = keep[n - 1] = 1;
    const dist = (p, a, b) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
      if (!len2) return Math.hypot(p[0] - a[0], p[1] - a[1]);
      return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / Math.sqrt(len2);
    };
    const stack = [[0, n - 1]];
    while (stack.length) {
      const [lo, hi] = stack.pop();
      let far = -1, fd = eps;
      for (let i = lo + 1; i < hi; i++) { const d = dist(pts[i], pts[lo], pts[hi]); if (d > fd) { fd = d; far = i; } }
      if (far >= 0) { keep[far] = 1; stack.push([lo, far], [far, hi]); }
    }
    return pts.filter((_, i) => keep[i]).map((p) => p.slice());
  }
  /** Simplify a closed ring: the ring is cut at its two farthest-apart anchor points so neither end is privileged. */
  function rdpClosed(ring, eps) {
    const n = ring.length;
    if (n < 4) return ring.map((p) => p.slice());
    let a = 0;
    for (let i = 1; i < n; i++) if (ring[i][0] < ring[a][0]) a = i;
    let b = a, bd = -1;
    for (let i = 0; i < n; i++) { const d = Math.hypot(ring[i][0] - ring[a][0], ring[i][1] - ring[a][1]); if (d > bd) { bd = d; b = i; } }
    const rot = ring.slice(a).concat(ring.slice(0, a)), k = (b - a + n) % n;
    const h1 = rdp(rot.slice(0, k + 1), eps), h2 = rdp(rot.slice(k).concat([rot[0]]), eps);
    return h1.concat(h2.slice(1, -1));
  }

  /** Convex hull by Andrew's monotone chain. Returns the hull vertices counter-clockwise without repeating the first. */
  /**
   * Gate geometry for one drag step of a polygon or rectangle, from its snapshot.
   * kind "vertex": only vertex i follows p; "move": every point shifts by (dx, dy).
   */
  function dragPolygon(poly, sp, dx, dy, p) {
    return poly.map((v, i) => (sp.kind === "vertex" ? (i === sp.i ? [p.x, p.y] : v.slice()) : [v[0] + dx, v[1] + dy]));
  }
  function convexHull(points) {
    const p = points.filter((q) => isFinite(q[0]) && isFinite(q[1])).map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const uniq = p.filter((q, i) => !i || q[0] !== p[i - 1][0] || q[1] !== p[i - 1][1]);
    if (uniq.length < 3) return uniq;
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [], upper = [];
    for (const q of uniq) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
    for (let i = uniq.length - 1; i >= 0; i--) { const q = uniq[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
    lower.pop(); upper.pop();
    return lower.concat(upper);
  }
  /** Signed-area magnitude of a polygon (shoelace). */
  function polygonArea(poly) {
    let a = 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    return Math.abs(a) / 2;
  }

  /** Hill-climb on a density grid from the cell under (x, y) (axis units) to the nearest local maximum. Returns {ix, iy, value, x, y}. */
  function densityPeak(d, x, y) {
    let ix = Math.min(d.nx - 1, Math.max(0, Math.floor(((x - d.x0) / (d.x1 - d.x0)) * d.nx)));
    let iy = Math.min(d.ny - 1, Math.max(0, Math.floor(((y - d.y0) / (d.y1 - d.y0)) * d.ny)));
    for (let guard = 0; guard < d.nx * d.ny; guard++) {
      let best = d.grid[iy * d.nx + ix], bx = ix, by = iy;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = ix + dx, yy = iy + dy;
        if (xx < 0 || yy < 0 || xx >= d.nx || yy >= d.ny) continue;
        const v = d.grid[yy * d.nx + xx];
        if (v > best) { best = v; bx = xx; by = yy; }
      }
      if (bx === ix && by === iy) break;
      ix = bx; iy = by;
    }
    return { ix, iy, value: d.grid[iy * d.nx + ix], x: d.x0 + ((ix + 0.5) / d.nx) * (d.x1 - d.x0), y: d.y0 + ((iy + 0.5) / d.ny) * (d.y1 - d.y0) };
  }
  /**
   * Magnetic density gate: climb from the pointer to the local density peak, then take the closed iso-density contour at
   * `frac` x the peak density (marching squares) that encloses it, simplified by RDP to at most `maxVertices` vertices.
   * `d` is a kdeGrid. Returns {poly (axis units), peak: {x, y, value}, level} or null when the pointer is on empty ground.
   */
  function magneticContour(d, x, y, frac, maxVertices) {
    const pk = densityPeak(d, x, y);
    if (!(pk.value > 0)) return null;
    const f = Math.min(0.9, Math.max(0.02, frac || 0.2)), level = pk.value * f;
    const rings = contourRings(d, level);
    if (!rings.length) return null;
    const px = pk.ix + 0.5, py = pk.iy + 0.5;
    let ring = rings.filter((r) => pointInPolygon(px, py, r)).sort((a, b) => polygonArea(a) - polygonArea(b))[0];
    if (!ring) ring = rings.slice().sort((a, b) => polygonArea(b) - polygonArea(a))[0];
    const toData = (p) => [d.x0 + (p[0] / d.nx) * (d.x1 - d.x0), d.y0 + (p[1] / d.ny) * (d.y1 - d.y0)];
    let poly = ring.map(toData);
    const diag = Math.hypot(d.x1 - d.x0, d.y1 - d.y0), cap = maxVertices || 48;
    let eps = diag * 0.002;
    poly = rdpClosed(poly, eps);
    for (let k = 0; k < 12 && poly.length > cap; k++) { eps *= 1.5; poly = rdpClosed(poly, eps); }
    if (poly.length < 3) return null;
    return { poly, peak: { x: pk.x, y: pk.y, value: pk.value }, level };
  }
  /**
   * Per-sample density adapt: the shift (axis units) that re-centres a magnetic polygon on this sample's own density peak.
   * gate.adapt = {x, y (reference peak), range: {x0, x1, y0, y1}}. xs/ys are the transformed events of the parent population.
   * The shift is limited to 12% of each axis range so a stray population cannot drag the gate away.
   */
  function adaptShift(adapt, xs, ys) {
    if (!adapt || !adapt.range || xs.length < 200) return [0, 0];
    const r = adapt.range, d = kdeGrid(xs, ys, r.x0, r.x1, r.y0, r.y1, 64, 64);
    const pk = densityPeak(d, adapt.x, adapt.y);
    const lim = (v, span) => Math.max(-0.12 * span, Math.min(0.12 * span, v));
    return [lim(pk.x - adapt.x, r.x1 - r.x0), lim(pk.y - adapt.y, r.y1 - r.y0)];
  }

  /**
   * Valley between the two main modes of a smoothed 1D histogram (bins over [lo, hi]). A mode must reach 8% of the tallest
   * peak; the valley is the lowest bin between the two tallest modes and must sit below 85% of the lower one.
   * Returns {x, depth} (x in axis units, depth = valley height / lower mode) or null when the histogram has one mode.
   */
  function histogramValley(hist, lo, hi) {
    const n = hist.length, sm = new Float64Array(n);
    for (let i = 0; i < n; i++) { let t = 0, c = 0; for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j < n) { t += hist[j]; c++; } } sm[i] = t / c; }
    let max = 0;
    for (let i = 0; i < n; i++) if (sm[i] > max) max = sm[i];
    if (!(max > 0)) return null;
    const peaks = [];
    for (let i = 1; i < n - 1; i++) {
      let j = i; while (j < n - 1 && sm[j + 1] === sm[i]) j++;
      if (sm[i] > sm[i - 1] && sm[i] >= sm[j + 1 > n - 1 ? n - 1 : j + 1] && sm[i] >= 0.08 * max) peaks.push(i);
    }
    if (peaks.length < 2) return null;
    const top = peaks.slice().sort((a, b) => sm[b] - sm[a]).slice(0, 2).sort((a, b) => a - b);
    let vi = top[0];
    for (let i = top[0]; i <= top[1]; i++) if (sm[i] < sm[vi]) vi = i;
    const lower = Math.min(sm[top[0]], sm[top[1]]);
    if (!(sm[vi] < 0.85 * lower)) return null;
    return { x: lo + ((vi + 0.5) / n) * (hi - lo), depth: sm[vi] / lower };
  }
  /**
   * One-click negative / positive split of a 1D channel. Order: the density valley between two modes; else the 99th
   * percentile of a control (`fmoCol`, optionally masked) when one is given; else an Otsu split. Returns {x, method}
   * with x in the axis (transformed) space, or null when no split can be found.
   */
  function autoSplit(col, mask, tf, lo, hi, opts) {
    opts = opts || {};
    const v = histogramValley(histogram(col, mask, tf, lo, hi, 128, "mode"), lo, hi);
    if (v) return { x: v.x, method: "valley" };
    if (opts.fmoCol) { const q = quantile(opts.fmoCol, opts.fmoMask || null, 0.99); if (isFinite(q)) return { x: tf(q), method: "fmo" }; }
    const t = autoThreshold(col, opts.cofactor);
    return isFinite(t) ? { x: tf(t), method: "otsu" } : null;
  }

  /**
   * Stain Index of one channel (Maecker et al. 2004, doi:10.1002/cyto.a.20092): SI = (MFI_pos - MFI_neg) / (2 x rSD_neg), with
   * medians for MFI and rSD = 1.4826 x MAD of the negative events. Positive and negative are split at `threshold` (raw units),
   * or by an Otsu split when it is omitted. Returns {si, threshold, nPos, nNeg, mfiPos, mfiNeg, rsdNeg}; si is NaN with fewer than 30 events on a side.
   */
  function channelStainIndex(col, mask, threshold, cofactor) {
    const th = isFinite(threshold) ? threshold : autoThreshold(sortedValues(col, mask), cofactor);
    const out = { si: NaN, threshold: th, nPos: 0, nNeg: 0, mfiPos: NaN, mfiNeg: NaN, rsdNeg: NaN };
    if (!isFinite(th)) return out;
    const pos = [], neg = [];
    for (let i = 0; i < col.length; i++) { if (mask && !mask[i]) continue; const x = col[i]; if (!isFinite(x)) continue; (x >= th ? pos : neg).push(x); }
    out.nPos = pos.length; out.nNeg = neg.length;
    if (pos.length < 30 || neg.length < 30) return out;
    pos.sort((a, b) => a - b); neg.sort((a, b) => a - b);
    const rp = robustScale(pos), rn = robustScale(neg);
    out.mfiPos = rp.median; out.mfiNeg = rn.median; out.rsdNeg = rn.rsd;
    if (rn.rsd > 0) out.si = (rp.median - rn.median) / (2 * rn.rsd);
    return out;
  }

  /**
   * Flow anomaly scan on file load: events per time bin (50 bins) and the rolling median of each fluorescence channel.
   * A bin is flagged when its event rate is below half or above twice the median rate, or when a channel median moves
   * more than 5 robust SDs (1.4826 x MAD of the bin medians, never less than 25% of that channel's rSD) from its typical value in at least two neighbouring bins.
   * `chans`: [{name, col}]. Returns {flag, bins (flagged indices), nb, lo, hi, keep: {lo, hi} | null, reasons[]}; null for a run under 500 events.
   */
  function flowAnomaly(timeCol, chans, nb) {
    const n = timeCol.length, B = nb || 50;
    if (n < 500) return null;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const t = timeCol[i]; if (t < lo) lo = t; if (t > hi) hi = t; }
    if (!(hi > lo)) return null;
    const w = (hi - lo) / B, binOf = (t) => Math.min(B - 1, Math.floor((t - lo) / w));
    const rate = new Array(B).fill(0);
    for (let i = 0; i < n; i++) rate[binOf(timeCol[i])]++;
    const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
    const mr = med(rate), flagged = new Array(B).fill(false), reasons = new Set();
    for (let b = 0; b < B; b++) if (mr > 0 && (rate[b] < 0.5 * mr || rate[b] > 2 * mr)) { flagged[b] = true; reasons.add("event rate"); }
    for (const ch of chans || []) {
      const bins = Array.from({ length: B }, () => []);
      for (let i = 0; i < n; i++) { const v = ch.col[i]; if (isFinite(v)) bins[binOf(timeCol[i])].push(v); }
      const bm = bins.map((b) => (b.length >= 20 ? med(b) : NaN)), ok = bm.filter(isFinite);
      if (ok.length < 10) continue;
      const m = med(ok), mad = med(ok.map((v) => Math.abs(v - m)));
      const all = sortedValues(ch.col, null), rs = robustScale(all).rsd;
      const tol = 5 * Math.max(1.4826 * mad, 0.25 * (rs > 0 ? rs : 0));
      if (!(tol > 0)) continue;
      // A drifting or stepping channel moves several neighbouring bins; a lone bin is more often noise in a bimodal channel.
      const far = bm.map((v) => isFinite(v) && Math.abs(v - m) > tol);
      for (let b = 0; b < B; b++) if (far[b] && ((b > 0 && far[b - 1]) || (b < B - 1 && far[b + 1]))) { flagged[b] = true; reasons.add(ch.name + " median"); }
    }
    const bins = [];
    flagged.forEach((f, b) => { if (f) bins.push(b); });
    let best = [0, -1], start = -1;
    for (let b = 0; b <= B; b++) {
      if (b < B && !flagged[b]) { if (start < 0) start = b; }
      else if (start >= 0) { if (b - 1 - start > best[1] - best[0]) best = [start, b - 1]; start = -1; }
    }
    const keep = best[1] >= best[0] ? { lo: lo + best[0] * w, hi: lo + (best[1] + 1) * w } : null;
    return { flag: bins.length > 0, bins, nb: B, lo, hi, keep, reasons: Array.from(reasons), rate };
  }

  // ---- derived formula columns ----
  /**
   * Evaluate an arithmetic formula over named values. Grammar: numbers, [Reference], + - * / ^, unary minus, parentheses and
   * the functions log2, log10, ln, sqrt, abs. `resolve(name)` returns the number behind a [Reference]. Division by zero and
   * unknown references give NaN; a syntax error throws. No eval is used.
   */
  function formulaEval(expr, resolve) {
    const src = String(expr || ""), toks = [];
    for (let i = 0; i < src.length;) {
      const c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === "[") { const j = src.indexOf("]", i + 1); if (j < 0) throw new Error("Missing ] in the formula."); toks.push({ t: "ref", v: src.slice(i + 1, j).trim() }); i = j + 1; continue; }
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
      if (m) { toks.push({ t: "num", v: parseFloat(m[0]) }); i += m[0].length; continue; }
      const f = /^[a-z][a-z0-9]*/i.exec(src.slice(i));
      if (f) { toks.push({ t: "fn", v: f[0].toLowerCase() }); i += f[0].length; continue; }
      if ("+-*/^()".includes(c)) { toks.push({ t: c }); i++; continue; }
      throw new Error("Unexpected \u201c" + c + "\u201d in the formula.");
    }
    if (!toks.length) throw new Error("The formula is empty.");
    const FN = { log2: Math.log2, log10: Math.log10, ln: Math.log, sqrt: Math.sqrt, abs: Math.abs };
    let p = 0;
    const peek = () => (toks[p] ? toks[p].t : null);
    const expect = (t) => { if (peek() !== t) throw new Error("Expected " + t + " in the formula."); p++; };
    function sum() { let v = prod(); while (peek() === "+" || peek() === "-") { const o = toks[p++].t; const r = prod(); v = o === "+" ? v + r : v - r; } return v; }
    function prod() { let v = unary(); while (peek() === "*" || peek() === "/") { const o = toks[p++].t; const r = unary(); v = o === "*" ? v * r : (r === 0 ? NaN : v / r); } return v; }
    function unary() { if (peek() === "-") { p++; return -unary(); } if (peek() === "+") { p++; return unary(); } return pow(); }
    function pow() { const b = atom(); if (peek() === "^") { p++; return Math.pow(b, unary()); } return b; }
    function atom() {
      const k = toks[p];
      if (!k) throw new Error("The formula ends too early.");
      if (k.t === "num") { p++; return k.v; }
      if (k.t === "ref") { p++; const v = resolve(k.v); return typeof v === "number" ? v : NaN; }
      if (k.t === "fn") { p++; if (!FN[k.v]) throw new Error("Unknown function " + k.v + "."); expect("("); const v = sum(); expect(")"); return FN[k.v](v); }
      if (k.t === "(") { p++; const v = sum(); expect(")"); return v; }
      throw new Error("Unexpected " + k.t + " in the formula.");
    }
    const v = sum();
    if (p < toks.length) throw new Error("Unexpected " + toks[p].t + " in the formula.");
    return isFinite(v) ? v : NaN;
  }
  /** Names of the [References] in a formula, without the :suffix. */
  function formulaRefs(expr) {
    const out = [], re = /\[([^\]]*)\]/g;
    let m;
    while ((m = re.exec(String(expr || "")))) out.push(m[1].trim());
    return out;
  }
  /**
   * Derived columns for a batch. rowsByTube: Map tubeName -> that tube's tubeRows. defs: [{name, kind, expr, control?}].
   * A [Gate] reference is the gate's event count; [Gate:pct] its % of parent, [Gate:total] % of total, [Gate:mfi] its median
   * MFI, [Gate:gmfi] its geometric MFI. kind "fold" divides the formula value of each sample by the control sample's.
   * Returns {names, rows: [{sample, values: {name: number}}]}.
   */
  function derivedColumns(tubeNames, rowsByTube, defs) {
    const KEY = { pct: "pctParent", total: "pctTotal", mfi: "median", gmfi: "gmean", events: "events" };
    const valueOf = (tube, ref) => {
      const rows = rowsByTube.get(tube) || [];
      let name = ref, key = "events";
      const i = ref.lastIndexOf(":");
      if (i > 0 && KEY[ref.slice(i + 1).trim().toLowerCase()]) { name = ref.slice(0, i).trim(); key = KEY[ref.slice(i + 1).trim().toLowerCase()]; }
      const r = rows.find((q) => q.gate === name);
      return r && r.ok !== false ? r[key] : NaN;
    };
    const base = {};
    for (const d of defs) {
      base[d.name] = {};
      for (const t of tubeNames) base[d.name][t] = formulaEval(d.expr, (ref) => valueOf(t, ref));
    }
    const out = tubeNames.map((t) => ({ sample: t, values: {} }));
    for (const d of defs) {
      const ctrl = d.kind === "fold" ? base[d.name][d.control] : NaN;
      out.forEach((r) => { r.values[d.name] = d.kind === "fold" ? (ctrl > 0 && isFinite(base[d.name][r.sample]) ? base[d.name][r.sample] / ctrl : NaN) : base[d.name][r.sample]; });
    }
    return { names: defs.map((d) => d.name), rows: out };
  }
  /**
   * Absolute cell concentration from counting beads: cells / uL = (cell events / bead events) x (beads added per sample) /
   * (sample volume in uL). `beadsAdded` is the number of beads in the volume of bead suspension added. Returns the formula text.
   */
  function absoluteCountExpr(cellGate, beadGate, beadsAdded, sampleUl) {
    return "[" + cellGate + "] / [" + beadGate + "] * " + (+beadsAdded) + " / " + (+sampleUl);
  }


  // ---- 2D threshold line ----
  const THR_BOUND = 1e9;
  /** The two half-plane rectangles of a threshold at v (axis space): `neg` is below it, `pos` at or above it. */
  function thresholdRects(axis, v) {
    const B = THR_BOUND;
    return axis === "y"
      ? { neg: { x0: -B, x1: B, y0: -B, y1: v }, pos: { x0: -B, x1: B, y0: v, y1: B } }
      : { neg: { x0: -B, x1: v, y0: -B, y1: B }, pos: { x0: v, x1: B, y0: -B, y1: B } };
  }
  /** Move a threshold pair (gates sharing `thr.id`) to v; returns the gates touched. */
  function setThreshold(gates, thrId, v) {
    const hit = gates.filter((g) => g.thr && g.thr.id === thrId);
    for (const g of hit) {
      const r = thresholdRects(g.thr.axis, v);
      g.thr.v = v;
      g.rect = g.thr.side === "pos" ? r.pos : r.neg;
    }
    return hit;
  }
  /**
   * Partition a population at a raw-unit threshold. Returns {total, above, below, pctAbove, pctBelow, medAbove, medBelow};
   * events at exactly the threshold count as above. Non-finite values are ignored.
   */
  function thresholdSplit(col, mask, thr) {
    const a = [], b = [];
    for (let i = 0; i < col.length; i++) {
      if (mask && !mask[i]) continue;
      const x = col[i];
      if (!isFinite(x)) continue;
      (x >= thr ? a : b).push(x);
    }
    const med = (v) => { if (!v.length) return NaN; v.sort((p, q) => p - q); return v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2; };
    const total = a.length + b.length;
    return { total, above: a.length, below: b.length, pctAbove: total ? (a.length / total) * 100 : NaN, pctBelow: total ? (b.length / total) * 100 : NaN, medAbove: med(a), medBelow: med(b) };
  }
  /** Gaussian kernel density estimate of a transformed 1D sample on n grid points between lo and hi (Silverman bandwidth). */
  function kde1D(values, lo, hi, n) {
    const m = values.length, N = n || 256, out = new Float64Array(N);
    if (m < 2 || !(hi > lo)) return out;
    let mean = 0; for (let i = 0; i < m; i++) mean += values[i]; mean /= m;
    let v = 0; for (let i = 0; i < m; i++) v += (values[i] - mean) * (values[i] - mean);
    const sd = Math.sqrt(v / (m - 1));
    const s = values.slice().sort((a, b) => a - b), iqr = (s[Math.floor(0.75 * (m - 1))] - s[Math.floor(0.25 * (m - 1))]) / 1.34;
    const bw = 0.9 * Math.min(sd, iqr > 0 ? iqr : sd) * Math.pow(m, -0.2);
    if (!(bw > 0)) return out;
    // Bin first, then smooth the counts with the Gaussian kernel: O(bins x kernel) instead of O(events x grid).
    const dx = (hi - lo) / N, cnt = new Float64Array(N);
    for (let i = 0; i < m; i++) { const k = Math.floor((values[i] - lo) / dx); if (k >= 0 && k < N) cnt[k]++; }
    const sig = bw / dx, R = Math.min(N, Math.ceil(4 * sig));
    const ker = []; for (let k = -R; k <= R; k++) ker.push(Math.exp(-0.5 * (k / sig) * (k / sig)));
    for (let i = 0; i < N; i++) { let t = 0; for (let k = -R; k <= R; k++) { const j = i + k; if (j >= 0 && j < N && cnt[j]) t += cnt[j] * ker[k + R]; } out[i] = t; }
    return out;
  }
  /** Local density minimum between the two main modes of a channel (KDE of the transformed values); {x} in axis space, or null for a single mode. */
  function kdeValley(col, mask, tf, lo, hi) {
    const vals = [], idx = subsampleIndices(col.length, 40000);
    for (let k = 0; k < idx.length; k++) { const i = idx[k]; if (mask && !mask[i]) continue; const x = col[i]; if (!isFinite(x)) continue; const t = tf(x); if (isFinite(t)) vals.push(t); }
    if (vals.length < 50) return null;
    return histogramValley(kde1D(vals, lo, hi, 256), lo, hi);
  }

  // ---- rolling-window MAD acquisition QC ----
  /**
   * Rolling-MAD scan of acquisition stability. The run is cut into `nb` equal time bins (default 60). For the event rate and
   * for the median of every channel in `chans` ([{name, col}]), a window of `win` bins (odd, default 11) gives a rolling median
   * m_b and scaled MAD s_b (1.4826 x MAD). A bin is flagged when |x_b - m_b| > k x max(s_b, sigma/2) (a transient: clog, bubble,
   * pressure spike; for a channel median in two neighbouring bins) or when |m_b - median(x)| > k x sigma (a sustained drift or step, e.g. laser warm-up), where sigma is the
   * median of the s_b (the typical short-term noise, never below a small floor). k defaults to 5.
   * Returns {flag, nb, lo, hi, bins, flagged[], reasons[], segments[{b0,b1,t0,t1,reasons}], clean[{lo,hi}], keep, rate} or null (under 500 events or no time span).
   */
  function rollingMadQC(timeCol, chans, opts) {
    const o = opts || {}, n = timeCol.length, B = o.bins || 60, W = o.win || 11, K = o.k || 5, hw = W >> 1;
    if (n < 500) return null;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const t = timeCol[i]; if (t < lo) lo = t; if (t > hi) hi = t; }
    if (!(hi > lo)) return null;
    const w = (hi - lo) / B, binOf = (t) => Math.min(B - 1, Math.floor((t - lo) / w));
    const med = (a) => { const s = a.filter(isFinite).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
    const rate = new Array(B).fill(0);
    for (let i = 0; i < n; i++) rate[binOf(timeCol[i])]++;
    const series = [{ name: "event rate", x: rate, rate: true, floor: 0.03 * med(rate) }];
    for (const ch of chans || []) {
      const bins = Array.from({ length: B }, () => []);
      for (let i = 0; i < n; i++) { const v = ch.col[i]; if (isFinite(v)) bins[binOf(timeCol[i])].push(v); }
      const x = bins.map((b) => (b.length >= 20 ? med(b) : NaN));
      if (x.filter(isFinite).length < Math.max(W, 10)) continue;
      const rs = robustScale(sortedValues(ch.col, null)).rsd;
      series.push({ name: ch.name + " median", x, floor: 0.05 * (rs > 0 ? rs : 0) });
    }
    const flagged = new Array(B).fill(false), why = Array.from({ length: B }, () => new Set());
    for (const s of series) {
      const m = new Array(B), sc = new Array(B);
      for (let b = 0; b < B; b++) {
        const win = [];
        for (let j = Math.max(0, b - hw); j <= Math.min(B - 1, b + hw); j++) win.push(s.x[j]);
        m[b] = med(win);
        const md = med(win.map((v) => Math.abs(v - m[b])));
        sc[b] = 1.4826 * md;
      }
      const sigma = Math.max(med(sc), s.floor || 0);
      const glob = med(s.x);
      if (!(sigma > 0)) continue;
      // A channel median is a noisy estimate, so its transient needs two neighbouring bins; the event rate may flag a single bin.
      const far = s.x.map((v, b) => isFinite(v) && Math.abs(v - m[b]) > K * Math.max(sc[b], 0.5 * sigma));
      for (let b = 0; b < B; b++) {
        if (!isFinite(s.x[b])) continue;
        if (far[b] && (s.rate || (b > 0 && far[b - 1]) || (b < B - 1 && far[b + 1]))) { flagged[b] = true; why[b].add(s.name + " (transient)"); }
        else if (Math.abs(m[b] - glob) > K * sigma) { flagged[b] = true; why[b].add(s.name + " (drift)"); }
      }
    }
    const segments = [], clean = [];
    let st = -1;
    for (let b = 0; b <= B; b++) {
      const f = b < B && flagged[b];
      if (f && st < 0) st = b;
      if (!f && st >= 0) { const r = new Set(); for (let j = st; j < b; j++) why[j].forEach((x) => r.add(x)); segments.push({ b0: st, b1: b - 1, t0: lo + st * w, t1: lo + b * w, reasons: Array.from(r) }); st = -1; }
    }
    let cs = -1;
    for (let b = 0; b <= B; b++) {
      const ok = b < B && !flagged[b];
      if (ok && cs < 0) cs = b;
      if (!ok && cs >= 0) { clean.push({ lo: lo + cs * w, hi: lo + b * w }); cs = -1; }
    }
    const reasons = new Set(); segments.forEach((sg) => sg.reasons.forEach((r) => reasons.add(r)));
    const keep = clean.length ? clean.reduce((a, c) => (c.hi - c.lo > a.hi - a.lo ? c : a)) : null;
    const bins = []; flagged.forEach((f, b) => { if (f) bins.push(b); });
    return { flag: bins.length > 0, nb: B, lo, hi, bins, flagged, segments, clean, keep, reasons: Array.from(reasons), rate };
  }

  // ---- spectral unmixing (OLS / WLS, optional autofluorescence endmember) ----
  /** Solve the K x K system A x = b by Gauss-Jordan with partial pivoting; throws on a singular matrix. */
  function solveLinear(A, b) {
    const K = b.length, M = A.map((r, i) => r.slice().concat([b[i]]));
    for (let c = 0; c < K; c++) {
      let p = c; for (let r = c + 1; r < K; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (!(Math.abs(M[p][c]) > 1e-12)) throw new Error("The reference spectra are collinear, so they cannot be unmixed. Check the single-stain controls.");
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < K; r++) if (r !== c) { const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= K; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r[K] / r[i]);
  }
  /**
   * Unmixing matrix P (K x D) for reference spectra E (K rows of D detector values): the (weighted) least-squares solution of
   * y = E^T a is a = (E W E^T)^-1 E W y. `weights` (length D) is the diagonal of W; omit it for ordinary least squares.
   */
  function unmixingMatrix(E, weights) {
    const K = E.length, D = E[0].length, w = weights || new Array(D).fill(1);
    const A = E.map((ei) => E.map((ej) => { let t = 0; for (let d = 0; d < D; d++) t += ei[d] * w[d] * ej[d]; return t; }));
    const P = Array.from({ length: K }, () => new Float64Array(D));
    // Column d of P solves A p = E[:,d] w_d.
    for (let d = 0; d < D; d++) {
      const x = solveLinear(A, E.map((e) => e[d] * w[d]));
      for (let k = 0; k < K; k++) P[k][d] = x[k];
    }
    return P;
  }
  /**
   * Reference spectra and unmixing matrix from single-stain controls (and an optional unstained control used as an explicit
   * autofluorescence endmember). stains: [{name, channel, columns, count}], detectors: channel indices to use.
   * Each stain's spectrum is (median of positive events - median of negative events) in every detector, scaled so that its own
   * channel is 1; the AF spectrum is the unstained median in every detector, scaled to its maximum. method: "ols" | "wls".
   * WLS uses fixed per-detector weights 1 / (background variance + mean signal), a shot-noise-like model, not a per-event one.
   * Returns {names, primary[], detectors[], spectra[][], af, method, weights, P, warnings[]}.
   */
  function buildUnmixing(stains, unstained, channels, opts) {
    const o = opts || {}, warnings = [], det = o.detectors.slice();
    if (!stains.length) throw new Error("Tag at least one Single-Stain control first.");
    const useAF = !!o.af;
    if (useAF && !(unstained && unstained.columns)) throw new Error("Autofluorescence extraction needs an Unstained control FCS sample.");
    const K = stains.length + (useAF ? 1 : 0);
    if (det.length < K) throw new Error("Unmixing needs at least as many detectors (" + det.length + ") as reference spectra (" + K + ").");
    const spectra = [], primary = [];
    stains.forEach((s) => {
      if (!(s.channel >= 0) || det.indexOf(s.channel) < 0) throw new Error(s.name + ": its stained channel is not a fluorescence detector.");
      const prim = s.columns[s.channel];
      let thr;
      if (unstained && unstained.columns && unstained.columns[s.channel]) thr = quantile(unstained.columns[s.channel], null, 0.995);
      if (!(thr > 0)) thr = autoThreshold(prim, o.cofactor);
      if (!isFinite(thr)) throw new Error("Could not separate positive from negative events in " + s.name + ".");
      const pos = new Uint8Array(s.count), neg = new Uint8Array(s.count);
      let np = 0, nn = 0;
      for (let i = 0; i < s.count; i++) { if (prim[i] > thr) { pos[i] = 1; np++; } else { neg[i] = 1; nn++; } }
      if (np < 50) warnings.push(s.name + ": only " + np + " positive events; the spectrum is unreliable.");
      const negSrc = nn >= 50 ? { cols: s.columns, mask: neg } : unstained ? { cols: unstained.columns, mask: null } : null;
      if (!negSrc) warnings.push(s.name + ": no negative events, a zero background was assumed.");
      const sp = det.map((d) => quantile(s.columns[d], pos, 0.5) - (negSrc ? quantile(negSrc.cols[d], negSrc.mask, 0.5) : 0));
      const pd = sp[det.indexOf(s.channel)];
      if (!(pd > 0)) throw new Error(s.name + ": the positive population is not brighter than the negative in its own channel.");
      spectra.push(sp.map((v) => Math.max(0, v / pd)));
      primary.push(s.channel);
    });
    const names = stains.map((s) => channels[s.channel].name);
    if (useAF) {
      const sp = det.map((d) => Math.max(0, quantile(unstained.columns[d], null, 0.5)));
      const mx = Math.max.apply(null, sp);
      if (!(mx > 0)) throw new Error("The unstained control has no positive median signal to use as an autofluorescence spectrum.");
      spectra.push(sp.map((v) => v / mx)); names.push("AF");
    }
    let weights = null;
    if (o.method === "wls") {
      const ref = unstained && unstained.columns ? unstained : stains[0];
      weights = det.map((d) => {
        const col = ref.columns[d]; let m = 0, c = 0;
        for (let i = 0; i < ref.count; i += Math.max(1, Math.floor(ref.count / 20000))) { const v = col[i]; if (isFinite(v)) { m += v; c++; } }
        m = c ? Math.max(0, m / c) : 0;
        const sd = robustScale(sortedValues(col, null)).rsd;
        return 1 / ((sd > 0 ? sd * sd : 1) + m);
      });
      const top = Math.max.apply(null, weights); weights = weights.map((v) => v / top);
    }
    return { names, primary, detectors: det, spectra, af: useAF, method: o.method === "wls" ? "wls" : "ols", weights, P: unmixingMatrix(spectra, weights), warnings };
  }
  /** Apply a model to a sample's columns: returns {columns (stained channels replaced by abundances), af (Float64Array or null)}. */
  function applyUnmixing(model, columns, count) {
    const out = columns.slice(), D = model.detectors.length, K = model.spectra.length;
    const ab = Array.from({ length: K }, () => new Float64Array(count));
    const y = new Float64Array(D);
    for (let i = 0; i < count; i++) {
      for (let d = 0; d < D; d++) { const v = columns[model.detectors[d]][i]; y[d] = isFinite(v) ? v : 0; }
      for (let k = 0; k < K; k++) { const p = model.P[k]; let t = 0; for (let d = 0; d < D; d++) t += p[d] * y[d]; ab[k][i] = t; }
    }
    model.primary.forEach((ch, k) => { out[ch] = ab[k]; });
    return { columns: out, af: model.af ? ab[K - 1] : null };
  }

  // ---- workspace session (.xook.json) ----
  const SESSION_SCHEMA = "xook.fcs-session/1";
  /**
   * Serialise an analysis (not the events): sample roles, gates, axis transforms, compensation or unmixing settings, derived
   * columns and Figure Studio layout. `s` fields: samples[{name, role, stain}], gates, axes, comp, unmix, derived, studio, view, activeGate, meta.
   */
  /** Keep only well-formed sample tags: short plain-string values under short alphanumeric keys (Group, Timepoint, Donor...). */
  function cleanTags(t) {
    const r = {};
    if (t && typeof t === "object") for (const k of Object.keys(t)) if (/^[A-Za-z][A-Za-z0-9 _-]{0,23}$/.test(k) && typeof t[k] === "string" && t[k].length <= 60) r[k] = t[k];
    return r;
  }
  /** Virtual-concatenation settings: scope, events per sample (50..200000) and the integer seed. */
  function cleanVirtual(v) {
    if (!v || typeof v !== "object") return null;
    const cap = Math.round(Number(v.cap)), seed = Math.round(Number(v.seed));
    return { on: !!v.on, cap: isFinite(cap) ? Math.min(200000, Math.max(50, cap)) : 5000, seed: isFinite(seed) ? Math.abs(seed) % 4294967296 : 42 };
  }
  function sessionToJSON(s) {
    return JSON.stringify({ schema: SESSION_SCHEMA, meta: s.meta || {}, samples: s.samples || [], gates: s.gates || [], activeGate: s.activeGate || null, axes: s.axes || {}, comp: s.comp || null, unmix: s.unmix || null, derived: s.derived || [], studio: s.studio || null, view: s.view || {}, align: s.align || null, virtual: s.virtual || null }, null, 2);
  }
  /** Read and validate a session; throws a readable Error on a foreign or damaged file. */
  function sessionParse(text) {
    let o;
    try { o = JSON.parse(text); } catch (e) { throw new Error("That file is not valid JSON."); }
    if (!o || o.schema !== SESSION_SCHEMA) throw new Error("Not an Xook workspace session (.xook.json).");
    const gates = templateFromJSON(JSON.stringify({ schema: TEMPLATE_SCHEMA, gates: Array.isArray(o.gates) ? o.gates : [] }));
    const ROLE = ["sample", "fmo", "unstained", "single"];
    const samples = (Array.isArray(o.samples) ? o.samples : []).filter((s) => s && typeof s.name === "string").map((s) => ({ name: s.name, role: ROLE.includes(s.role) ? s.role : "sample", stain: typeof s.stain === "string" ? s.stain : null, group: typeof s.group === "string" ? s.group : "", batch: typeof s.batch === "string" ? s.batch : "", ref: !!s.ref, tags: cleanTags(s.tags), vc: !!s.vc }));
    const num = (v) => typeof v === "number" && isFinite(v);
    const ax = o.axes && typeof o.axes === "object" ? o.axes : {};
    const clean = (m) => { const r = {}; if (m && typeof m === "object") for (const k of Object.keys(m)) if (typeof m[k] === "string" || num(m[k])) r[k] = m[k]; return r; };
    let comp = null;
    if (o.comp && typeof o.comp === "object") {
      const m = o.comp.matrix;
      const okM = m && Array.isArray(m.names) && Array.isArray(m.matrix) && m.matrix.length === m.names.length && m.matrix.every((r) => Array.isArray(r) && r.length === m.names.length && r.every(num));
      comp = { on: !!o.comp.on, source: ["embedded", "custom"].includes(o.comp.source) ? o.comp.source : "embedded", matrix: okM ? { names: m.names.map(String), matrix: m.matrix } : null, note: typeof o.comp.note === "string" ? o.comp.note : "" };
    }
    let unmix = null;
    if (o.unmix && typeof o.unmix === "object") unmix = { enabled: !!o.unmix.enabled, method: o.unmix.method === "wls" ? "wls" : "ols", af: !!o.unmix.af };
    const derived = (Array.isArray(o.derived) ? o.derived : []).filter((d) => d && typeof d.name === "string" && typeof d.expr === "string").map((d) => Object.assign({ name: d.name, expr: d.expr, control: typeof d.control === "string" ? d.control : "" }, typeof d.kind === "string" ? { kind: d.kind } : {}));
    return { gates, activeGate: typeof o.activeGate === "string" ? o.activeGate : null, samples, axes: { kind: clean(ax.kind), cof: clean(ax.cof), globalCof: num(ax.globalCof) && ax.globalCof > 0 ? ax.globalCof : null }, comp, unmix, derived,
      studio: o.studio && typeof o.studio === "object" ? JSON.parse(JSON.stringify(o.studio)) : null, view: o.view && typeof o.view === "object" ? clean(o.view) : {}, align: o.align && typeof o.align === "object" ? { enabled: !!o.align.enabled, method: o.align.method === "spline" ? "spline" : "linear", nq: Math.min(201, Math.max(11, Math.round(Number(o.align.nq)) || 101)) } : null, virtual: cleanVirtual(o.virtual), meta: o.meta && typeof o.meta === "object" ? o.meta : {} };
  }


  // ---------------------------------------------------------------- 6.0: per-sample gate overrides and the .xookflow archive
  const GEOM_KEYS = ["rect", "interval", "poly", "ellipse", "quad"];
  /** Deep copy of the geometry fields of a gate (the part a per-sample override replaces). */
  function gateGeom(g) { const o = {}; GEOM_KEYS.forEach((k) => { if (g[k] !== undefined) o[k] = JSON.parse(JSON.stringify(g[k])); }); return o; }
  /** Gates as one sample sees them: a gate with an override for `tubeId` takes that geometry, every other sample keeps the global one. */
  function applyGateOverrides(gates, tubeId) {
    if (!gates.some((g) => g.ovr && g.ovr[tubeId])) return gates;
    return gates.map((g) => (g.ovr && g.ovr[tubeId] ? Object.assign({}, g, g.ovr[tubeId]) : g));
  }
  /** Names of the sample ids that carry an override of gate g. */
  const overrideIds = (g) => (g && g.ovr ? Object.keys(g.ovr) : []);
  /** Check the ovr field of every gate: only known geometry keys of the gate's own type, finite numbers. Throws a readable Error. */
  function validateOverrides(gates) {
    for (const g of gates) {
      if (g.ovr === undefined) continue;
      if (!g.ovr || typeof g.ovr !== "object" || Array.isArray(g.ovr) || g.type === "bool" || g.thr) throw new Error("Gate '" + g.name + "' has invalid per-sample overrides.");
      for (const id of Object.keys(g.ovr)) {
        const o = g.ovr[id], key = g.type === "time" ? "interval" : g.type;
        if (!o || typeof o !== "object" || Object.keys(o).some((k) => !GEOM_KEYS.includes(k)) || !o[key]) throw new Error("Gate '" + g.name + "' has an override with the wrong geometry.");
        const probe = Object.assign({}, g, { ovr: undefined }, o);
        const ok = key === "rect" ? [probe.rect.x0, probe.rect.x1, probe.rect.y0, probe.rect.y1].every(isFinite)
          : key === "poly" ? Array.isArray(probe.poly) && probe.poly.length >= 3 && probe.poly.every((p) => Array.isArray(p) && p.length === 2 && isFinite(p[0]) && isFinite(p[1]))
          : key === "quad" ? isFinite(probe.quad.sx) && isFinite(probe.quad.sy) && [1, 2, 3, 4].includes(probe.quad.q)
          : key === "ellipse" ? [probe.ellipse.cx, probe.ellipse.cy, probe.ellipse.rx, probe.ellipse.ry, probe.ellipse.angle].every(isFinite)
          : isFinite(probe.interval.lo) && isFinite(probe.interval.hi);
        if (!ok) throw new Error("Gate '" + g.name + "' has an override with invalid geometry.");
      }
    }
  }

  const FLOW_SCHEMA = "xook.flow/1";
  const TA = { Float32Array, Float64Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Uint8Array, Int8Array };
  function bytesToB64(u8) {
    let s = ""; const CH = 0x8000;
    for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }
  function b64ToBytes(b64) { const s = atob(b64), u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return u8; }
  /** Plain-JSON copy of a value: typed arrays become {$ta, b64} (little-endian bytes), NaN and +-Infinity become {$num}. */
  function flowEncode(v) {
    if (v === null || v === undefined) return v === undefined ? null : v;
    if (typeof v === "number") return isFinite(v) ? v : { $num: String(v) };
    if (typeof v !== "object") return v;
    if (ArrayBuffer.isView(v)) return { $ta: v.constructor.name, b64: bytesToB64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
    if (Array.isArray(v)) return v.map(flowEncode);
    const o = {}; for (const k of Object.keys(v)) { const e = flowEncode(v[k]); if (v[k] !== undefined) o[k] = e; }
    return o;
  }
  function flowDecode(v) {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(flowDecode);
    if (typeof v.$ta === "string" && typeof v.b64 === "string") {
      const C = TA[v.$ta]; if (!C) throw new Error("Unknown array type in the session file.");
      const u8 = b64ToBytes(v.b64), buf = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
      if (buf.byteLength % C.BYTES_PER_ELEMENT) throw new Error("A stored array in the session file is cut short.");
      return new C(buf);
    }
    if (typeof v.$num === "string" && Object.keys(v).length === 1) return Number(v.$num);
    const o = {}; for (const k of Object.keys(v)) o[k] = flowDecode(v[k]); return o;
  }
  /** Serialise to the bytes of a .xookflow file: the JSON text, gzip-compressed where the platform has CompressionStream. */
  async function flowPack(obj) {
    const text = JSON.stringify(Object.assign({ schema: FLOW_SCHEMA }, flowEncode(obj))), raw = new TextEncoder().encode(text);
    if (typeof CompressionStream === "undefined") return raw;
    const cs = new CompressionStream("gzip"), w = cs.writable.getWriter();
    w.write(raw).catch(() => {}); w.close().catch(() => {});
    return new Uint8Array(await new Response(cs.readable).arrayBuffer());
  }
  /** Read the bytes of a .xookflow file (gzip or plain JSON) back into an object; throws a readable Error on a foreign or damaged file. */
  async function flowUnpack(bytes) {
    let u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u8.length > 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
      if (typeof DecompressionStream === "undefined") throw new Error("This browser cannot unpack gzip files.");
      try { const ds = new DecompressionStream("gzip"), w = ds.writable.getWriter(); w.write(u8).catch(() => {}); w.close().catch(() => {}); u8 = new Uint8Array(await new Response(ds.readable).arrayBuffer()); }
      catch (e) { throw new Error("The .xookflow file is damaged (it could not be unpacked)."); }
    }
    let o;
    try { o = JSON.parse(new TextDecoder().decode(u8)); } catch (e) { throw new Error("That file is not a valid .xookflow archive."); }
    if (!o || o.schema !== FLOW_SCHEMA || !o.session) throw new Error("Not an Xook .xookflow archive.");
    const dec = flowDecode(o);
    const gates = sessionParse(JSON.stringify(Object.assign({ schema: SESSION_SCHEMA }, dec.session)));
    return Object.assign({}, dec, { session: gates });
  }

  // ---------------------------------------------------------------- group summary and hypothesis tests
  /**
   * Compare groups of FCS samples on a set of metrics. items: [{name, values: {metric: number}}] with one entry per FCS
   * sample (the replicate unit; events are never the unit). groupOf(name) gives the group of a sample (the caller passes
   * XK.pipeData.groupNameOf, which strips a trailing replicate number). bio is XK.biostats, so the P values are the same
   * code that runs in the Stat Test tool. Per metric: n, mean, SD, median and quartiles (linear interpolation) per group;
   * two groups get Welch's t test and the Mann-Whitney U test, three or more get one-way ANOVA and Kruskal-Wallis.
   * Nothing is corrected for the number of metrics tested.
   */
  function groupSummary(items, metrics, groupOf, bio) {
    const order = [], seen = {};
    for (const it of items) { const g = groupOf(it.name); if (seen[g] === undefined) { seen[g] = order.length; order.push(g); } }
    const rows = [];
    for (const metric of metrics) {
      const vals = order.map(() => []);
      for (const it of items) { const v = it.values[metric]; if (isFinite(v)) vals[seen[groupOf(it.name)]].push(v); }
      const use = order.map((g, i) => i).filter((i) => vals[i].length);
      const per = use.map((i) => {
        const v = vals[i], n = v.length, mean = v.reduce((a, b) => a + b, 0) / n;
        const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1)) : NaN;
        const s = v.slice().sort((a, b) => a - b);
        return { group: order[i], n, mean, sd, median: quantileSorted(s, 0.5), q1: quantileSorted(s, 0.25), q3: quantileSorted(s, 0.75), values: v };
      });
      const k = per.length, replicated = per.some((x) => x.n >= 2);
      let param = null, rank = null;
      if (!replicated) { /* one sample per group: no test is meaningful */ } else if (k === 2) {
        const a = per[0].values, b = per[1].values, t = bio.ttest(a, b, "welch"), u = bio.mannWhitney(a, b);
        param = { test: "Welch's t test", stat: t.t, df: t.df, p: t.p }; rank = { test: "Mann\u2013Whitney U test", stat: u.U, p: u.p, method: u.method };
      } else if (k >= 3) {
        const gs = per.map((x) => x.values), a = bio.oneWayAnova(gs), h = bio.kruskalWallis(gs);
        param = { test: "One-way ANOVA", stat: a.F, df: a.df1 + ", " + a.df2, p: a.p }; rank = { test: "Kruskal\u2013Wallis test", stat: h.H, p: h.p };
      }
      rows.push({ metric, k, per, param, rank });
    }
    return { groups: order, rows };
  }
  /** CSV of a groupSummary result, one line per metric and group, with the tests on the first line of each metric. */
  function groupSummaryCSV(res) {
    const q = (v) => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const f = (v) => (isFinite(v) ? +v.toPrecision(6) : "");
    const out = [["Metric", "Group", "n", "Mean", "SD", "Median", "Q1", "Q3", "Parametric test", "Parametric P", "Rank test", "Rank P"].map(q).join(",")];
    for (const r of res.rows) r.per.forEach((x, i) => out.push([r.metric, x.group, x.n, f(x.mean), f(x.sd), f(x.median), f(x.q1), f(x.q3), i === 0 && r.param ? r.param.test : "", i === 0 && r.param ? f(r.param.p) : "", i === 0 && r.rank ? r.rank.test : "", i === 0 && r.rank ? f(r.rank.p) : ""].map(q).join(",")));
    return out.join("\n") + "\n";
  }

  XK.fcsGate = { groupSummary, groupSummaryCSV, medianOf, DEFAULT_COFACTOR, SUBSAMPLE_ABOVE, KINDS, LOW_EVENTS, poissonCV, gatePath, groupedWide, groupedWideCSV, GROUPED_METRICS, transformFn, inverseFn, estimateNegWidth, BIEX_T, BIEX_M, axisTicks, axisView, fmtLinear, quantile, sortedValues,
    subsampleIndices, pointInPolygon, applyGate, gateMasks, booleanOp, boolLabel, BOOL_OPS, NOT_OP, channelStats, robustScale, stainIndex, tubeRows, breadcrumb, starterGates, suggestTimeGate, densityGrid, kdeGrid, contourRings, CONTOUR_LEVELS, ridgeOffsets,
    contourSegments, histogram, autoThreshold, spilloverFromSingleStains, spilloverSpreadingMatrix, ssmCSV, mapTemplate, compToJSON, compFromJSON, templateToJSON, templateFromJSON, templateParse,
    batchCSV, simulateTube, demoDatasets, TEMPLATE_SCHEMA, COMP_SCHEMA,
    pointInEllipse, ellipsePolygon, quadRays, quadSector, rayToBox, rdp, rdpClosed, dragPolygon, convexHull, polygonArea, densityPeak, magneticContour, adaptShift,
    histogramValley, autoSplit, channelStainIndex, flowAnomaly, formulaEval, formulaRefs, derivedColumns, absoluteCountExpr,
    thresholdRects, setThreshold, thresholdSplit, kde1D, kdeValley, rollingMadQC, solveLinear, unmixingMatrix, buildUnmixing, applyUnmixing, SESSION_SCHEMA, sessionToJSON, sessionParse, cleanTags, cleanVirtual, GEOM_KEYS, gateGeom, applyGateOverrides, overrideIds, validateOverrides, FLOW_SCHEMA, flowEncode, flowDecode, flowPack, flowUnpack };
})(typeof globalThis !== "undefined" ? globalThis : this);
