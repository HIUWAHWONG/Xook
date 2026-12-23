/* Model fits for 1-D flow cytometry histograms: DNA-content cell cycle and dye-dilution proliferation.
 *
 * Pure functions (histogram in, numbers out). Both fits are least-squares deconvolutions of a histogram
 * into model components whose shapes are fixed by a few non-linear parameters; the component amplitudes
 * are then the non-negative least-squares solution for those parameters, so the optimiser only ever
 * searches the shape parameters (Nelder-Mead). Bin counts are weighted by 1 / sqrt(count + 1), the
 * Poisson standard deviation, so the tails carry their fair weight.
 *
 * CELL CYCLE (linear DNA-dye channel). Model, in the spirit of the Dean-Jett polynomial model and the
 * Watson pragmatic model:
 *   G0/G1 = A1 x Normal(mu1, s1)                          (area A1, mean mu1, SD s1)
 *   G2/M  = A2 x Normal(r x mu1, q x s1)                  (r = G2/G1 mean ratio, bounded 1.8-2.2; q bounded 1-3.2)
 *   S     = As x (1 / (mu2 - mu1)) x integral over u in [mu1, mu2] of Normal(u, s(u)) du,   mu2 = r x mu1
 *           with s(u) rising linearly from s1 to s2 = q x s1. This is a zero-order polynomial (a flat S-phase
 *           density) broadened by a Gaussian, the simplest Dean-Jett case; it is not the Watson Pragmatic
 *           model and it has no first or second order S-phase terms.
 *   Sub-G1 is not part of the fit: it is the count of events below mu1 - 3 s1, taken straight from the data.
 *   The fit window runs from mu1 - 3 s1 to mu2 + 3 s2, so debris, fragmented DNA and aggregates above it
 *   do not drag the peaks. Phase percentages are shares of the modelled cell-cycle population (G1 + S + G2/M).
 *
 * PROLIFERATION (dye dilution). Model: generation k is a Gaussian in log10 space, centred at
 *   I_k = I_af + (P0 - I_af) / 2^k          (linear units; P0 = observed centre of the undivided peak, I_af = autofluorescence)
 * with one shared width s (log10 units) for every generation and a free non-negative event count N_k.
 * Fitted in log10 space; the dye halves in the linear scale at each division.
 *   P_k = N_k / 2^k                (the number of original cells that gave rise to generation k)
 *   Division Index      = sum_{k>=0} k P_k / sum_{k>=0} P_k
 *   Proliferation Index = sum_{k>=1} k P_k / sum_{k>=1} P_k
 *   % Divided           = 100 x sum_{k>=1} P_k / sum_{k>=0} P_k
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // ---- numerics ----
  /** erfc(z) with fractional error below 1.2e-7 everywhere (rational Chebyshev form). */
  function erfc(z) {
    const x = Math.abs(z), t = 1 / (1 + 0.5 * x);
    const ans = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806
      + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return z >= 0 ? ans : 2 - ans;
  }
  const normCdf = (z) => 0.5 * erfc(-z / Math.SQRT2);

  /** Solve the square system M x = b by Gaussian elimination with partial pivoting; M and b are modified. */
  function solveLinear(M, b) {
    const n = b.length;
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-300) return null;
      if (p !== c) { const tr = M[p]; M[p] = M[c]; M[c] = tr; const tb = b[p]; b[p] = b[c]; b[c] = tb; }
      for (let r = c + 1; r < n; r++) {
        const f = M[r][c] / M[c][c];
        if (!f) continue;
        for (let k = c; k < n; k++) M[r][k] -= f * M[c][k];
        b[r] -= f * b[c];
      }
    }
    const x = new Array(n);
    for (let r = n - 1; r >= 0; r--) {
      let s = b[r];
      for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
      x[r] = s / M[r][r];
    }
    return x;
  }

  /**
   * Non-negative least squares (Lawson and Hanson active-set method): minimise |A x - y|^2 subject to x >= 0.
   * cols: the columns of A as arrays of length m. Returns Float64Array x.
   */
  function nnls(cols, y) {
    const n = cols.length, m = y.length;
    const x = new Float64Array(n), passive = new Array(n).fill(false);
    const dot = (a, b) => { let s = 0; for (let i = 0; i < m; i++) s += a[i] * b[i]; return s; };
    const gram = cols.map((a) => cols.map((b) => dot(a, b)));
    const aty = cols.map((a) => dot(a, y));
    const scale = Math.max(1e-300, Math.sqrt(dot(y, y)));
    const lsOnPassive = () => {
      const idx = []; for (let j = 0; j < n; j++) if (passive[j]) idx.push(j);
      const M = idx.map((i) => idx.map((j) => gram[i][j] + (i === j ? 1e-12 * (gram[i][i] || 1) : 0)));
      const sol = solveLinear(M, idx.map((i) => aty[i]));
      const z = new Float64Array(n);
      if (sol) idx.forEach((j, k) => { z[j] = sol[k]; });
      return z;
    };
    for (let outer = 0; outer < 3 * n + 10; outer++) {
      // w = A^T (y - A x) is the gradient; a positive entry on an active variable says it should enter.
      let best = -1, bw = 1e-10 * scale * scale;
      for (let j = 0; j < n; j++) {
        if (passive[j]) continue;
        let w = aty[j];
        for (let k = 0; k < n; k++) w -= gram[j][k] * x[k];
        if (w > bw) { bw = w; best = j; }
      }
      if (best < 0) break;
      passive[best] = true;
      for (let inner = 0; inner < 3 * n + 10; inner++) {
        const z = lsOnPassive();
        let ok = true;
        for (let j = 0; j < n; j++) if (passive[j] && z[j] <= 0) ok = false;
        if (ok) { for (let j = 0; j < n; j++) x[j] = z[j]; break; }
        let alpha = Infinity;
        for (let j = 0; j < n; j++) if (passive[j] && z[j] <= 0) alpha = Math.min(alpha, x[j] / (x[j] - z[j]));
        for (let j = 0; j < n; j++) x[j] += alpha * (z[j] - x[j]);
        for (let j = 0; j < n; j++) if (passive[j] && x[j] < 1e-12 * (1 + Math.abs(aty[j]))) { passive[j] = false; x[j] = 0; }
      }
    }
    return x;
  }

  /** Nelder-Mead simplex minimiser. Returns {x, f}. */
  function nelderMead(f, x0, steps, o) {
    o = o || {};
    const n = x0.length, maxIter = o.maxIter || 300, tol = o.tol || 1e-10;
    const S = [x0.slice()];
    for (let i = 0; i < n; i++) { const s = x0.slice(); s[i] += steps[i]; S.push(s); }
    let F = S.map(f);
    const order = () => { const ix = F.map((_, i) => i).sort((a, b) => F[a] - F[b]); S.splice(0, S.length, ...ix.map((i) => S[i])); F = ix.map((i) => F[i]); };
    for (let it = 0; it < maxIter; it++) {
      order();
      if (Math.abs(F[n] - F[0]) <= tol * (Math.abs(F[0]) + tol)) break;
      const c = new Array(n).fill(0);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += S[i][j] / n;
      const pt = (k) => c.map((v, j) => v + k * (S[n][j] - v));
      const xr = pt(-1), fr = f(xr);
      if (fr < F[0]) {
        const xe = pt(-2), fe = f(xe);
        if (fe < fr) { S[n] = xe; F[n] = fe; } else { S[n] = xr; F[n] = fr; }
      } else if (fr < F[n - 1]) { S[n] = xr; F[n] = fr; }
      else {
        const xc = fr < F[n] ? pt(-0.5) : pt(0.5), fc = f(xc);
        if (fc < Math.min(fr, F[n])) { S[n] = xc; F[n] = fc; }
        else for (let i = 1; i <= n; i++) { S[i] = S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])); F[i] = f(S[i]); }
      }
    }
    order();
    return { x: S[0], f: F[0] };
  }

  const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  /** Minimise over a box: the objective is evaluated at the clamped point and a quadratic penalty grows outside it. */
  function boxedMinimise(obj, x0, lo, hi, steps, o) {
    const base = Math.abs(obj(x0.map((v, i) => clampTo(v, lo[i], hi[i])))) + 1;
    const f = (x) => {
      let pen = 0;
      const c = x.map((v, i) => { const d = (v - clampTo(v, lo[i], hi[i])) / (hi[i] - lo[i] || 1); pen += d * d; return clampTo(v, lo[i], hi[i]); });
      return obj(c) + 1e3 * base * pen;
    };
    const r = nelderMead(f, x0, steps, o);
    const x = r.x.map((v, i) => clampTo(v, lo[i], hi[i]));
    return { x, f: obj(x) };
  }

  // ---- histograms ----
  /** Counts of `values` (where mask is set) in `bins` equal bins on [lo, hi]. below / above count the events outside. */
  function histLinear(values, mask, lo, hi, bins) {
    const counts = new Float64Array(bins), w = (hi - lo) / bins;
    let below = 0, above = 0, n = 0;
    for (let i = 0; i < values.length; i++) {
      if (mask && !mask[i]) continue;
      const v = values[i];
      if (!isFinite(v)) continue;
      n++;
      if (v < lo) below++; else if (v >= hi) above++; else counts[Math.min(bins - 1, Math.floor((v - lo) / w))]++;
    }
    return { counts, lo, hi, bins, below, above, n, nonpositive: 0 };
  }
  /** Histogram of log10(value) for the events above zero; events at or below zero are counted separately. */
  function histLog10(values, mask, lo, hi, bins) {
    const counts = new Float64Array(bins), w = (hi - lo) / bins;
    let below = 0, above = 0, n = 0, nonpositive = 0;
    for (let i = 0; i < values.length; i++) {
      if (mask && !mask[i]) continue;
      const v = values[i];
      if (!isFinite(v)) continue;
      if (!(v > 0)) { nonpositive++; continue; }
      const t = Math.log10(v);
      n++;
      if (t < lo) below++; else if (t >= hi) above++; else counts[Math.min(bins - 1, Math.floor((t - lo) / w))]++;
    }
    return { counts, lo, hi, bins, below, above, n, nonpositive };
  }
  const sortedFinite = (values, mask, keep) => {
    const out = [];
    for (let i = 0; i < values.length; i++) { if (mask && !mask[i]) continue; const v = values[i]; if (isFinite(v) && (!keep || keep(v))) out.push(v); }
    return Float64Array.from(out).sort();
  };
  const quantileOf = (s, q) => { if (!s.length) return NaN; const p = (s.length - 1) * q, i = Math.floor(p), f = p - i; return i + 1 < s.length ? s[i] * (1 - f) + s[i + 1] * f : s[i]; };
  /** A sensible linear range for a DNA histogram: from 0 to 1.15 x the 99.9th percentile. */
  function linearRange(values, mask) {
    const s = sortedFinite(values, mask);
    const top = quantileOf(s, 0.999);
    return top > 0 ? [0, top * 1.15] : [0, 1];
  }
  /** A log10 range for a dye histogram: from the 0.1th to the 99.95th percentile of the positive events. */
  function log10Range(values, mask) {
    const s = sortedFinite(values, mask, (v) => v > 0);
    if (s.length < 10) return null;
    return [Math.log10(Math.max(1e-3, quantileOf(s, 0.001))) - 0.05, Math.log10(quantileOf(s, 0.9995)) + 0.08];
  }
  /** Triangular smoothing over +-2 bins. */
  function smooth(c) {
    const n = c.length, out = new Float64Array(n);
    for (let i = 0; i < n; i++) { let t = 0, w = 0; for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j < n) { const q = 3 - Math.abs(k); t += c[j] * q; w += q; } } out[i] = t / w; }
    return out;
  }
  function localMaxima(sm, minHeight, from) {
    const out = [];
    for (let i = Math.max(1, from || 1); i < sm.length - 1; i++) if (sm[i] >= minHeight && sm[i] >= sm[i - 1] && sm[i] > sm[i + 1]) out.push(i);
    return out;
  }
  /** Probability mass of Normal(mu, sd) in each bin [edges[i], edges[i+1]). */
  function binMass(edges, mu, sd, out) {
    let prev = normCdf((edges[0] - mu) / sd);
    for (let i = 0; i < out.length; i++) { const c = normCdf((edges[i + 1] - mu) / sd); out[i] = c - prev; prev = c; }
    return out;
  }
  const edgesOf = (lo, hi, bins) => { const e = new Float64Array(bins + 1), w = (hi - lo) / bins; for (let i = 0; i <= bins; i++) e[i] = lo + i * w; return e; };

  /** Weighted NNLS of counts onto basis columns over the rows in `rows`; returns {amp, model (all bins), rss}. */
  function solveAmplitudes(basis, counts, rows) {
    const cols = basis.map((b) => Float64Array.from(rows, (i) => b[i] / Math.sqrt(counts[i] + 1)));
    const y = Float64Array.from(rows, (i) => counts[i] / Math.sqrt(counts[i] + 1));
    const amp = nnls(cols, y);
    const model = new Float64Array(counts.length);
    basis.forEach((b, j) => { for (let i = 0; i < model.length; i++) model[i] += amp[j] * b[i]; });
    let rss = 0;
    for (const i of rows) { const d = (counts[i] - model[i]) / Math.sqrt(counts[i] + 1); rss += d * d; }
    return { amp, model, rss };
  }
  /** Pearson chi-square per degree of freedom over bins whose model count is at least 5, and the RMS residual as % of the tallest bin. */
  function quality(counts, model, rows, nParams) {
    let chi = 0, n = 0, ss = 0, peak = 0;
    for (const i of rows) { if (counts[i] > peak) peak = counts[i]; ss += (counts[i] - model[i]) * (counts[i] - model[i]); if (model[i] >= 5) { chi += (counts[i] - model[i]) * (counts[i] - model[i]) / model[i]; n++; } }
    const dof = n - nParams;
    return { chi2red: dof > 0 ? chi / dof : NaN, dof, rmsPct: rows.length && peak ? 100 * Math.sqrt(ss / rows.length) / peak : NaN };
  }

  // ======================================================================================
  // Cell cycle
  // ======================================================================================
  const CYCLE = { rLo: 1.8, rHi: 2.2, qLo: 1, qHi: 3.2, subSd: 3, sPoints: 20 };

  /** Basis (unit-area) shapes of G1, S and G2/M for theta = [mu1, s1, r, q] on the given bin edges. */
  function cycleBasis(theta, edges) {
    const bins = edges.length - 1, mu1 = theta[0], s1 = theta[1], mu2 = theta[2] * mu1, s2 = theta[3] * s1;
    const g1 = binMass(edges, mu1, s1, new Float64Array(bins)), g2 = binMass(edges, mu2, s2, new Float64Array(bins)), s = new Float64Array(bins);
    const nU = CYCLE.sPoints, tmp = new Float64Array(bins);
    for (let j = 0; j < nU; j++) {
      const f = (j + 0.5) / nU;
      binMass(edges, mu1 + f * (mu2 - mu1), s1 + f * (s2 - s1), tmp);
      for (let i = 0; i < bins; i++) s[i] += tmp[i] / nU;
    }
    return [g1, s, g2];
  }

  /** Starting G1 position and width from the smoothed histogram (or from a user position). */
  function cycleInit(counts, lo, w, guess) {
    const sm = smooth(counts), n = counts.length;
    let mx = 0; for (let i = Math.floor(0.12 * n); i < n; i++) if (sm[i] > mx) mx = sm[i];
    if (!(mx > 0)) return null;
    let pk;
    if (guess > 0) {
      let b = Math.round((guess - lo) / w - 0.5), best = -1, bv = -1;
      for (let i = Math.max(0, b - 6); i <= Math.min(n - 1, b + 6); i++) if (sm[i] > bv) { bv = sm[i]; best = i; }
      pk = best;
    } else {
      const cands = localMaxima(sm, 0.1 * mx, Math.floor(0.12 * n));
      if (!cands.length) return null;
      pk = cands.reduce((a, b) => (sm[b] > sm[a] ? b : a));
      // If the tallest peak has a clear peak at about half its position, the tallest one is G2/M and the half-way one is G1.
      const half = cands.find((c) => Math.abs(c - pk / 2) <= 0.12 * pk && sm[c] >= 0.3 * sm[pk] && c < pk);
      if (half !== undefined) pk = half;
    }
    const h = sm[pk] / 2;
    let a = pk, b = pk;
    while (a > 0 && sm[a] > h) a--;
    while (b < n - 1 && sm[b] > h) b++;
    const hw = ((b - a) / 2) * w;
    return { mu: lo + (pk + 0.5) * w, sigma: Math.max(1.5 * w, hw / 1.1774) };
  }

  /**
   * Deconvolve a linear DNA-content histogram (see the model in the file header).
   * h: {counts, lo, hi, bins, below, above, n} from histLinear; opts: {g1Guess} a G1 position in the channel's units.
   */
  function fitCellCycle(h, opts) {
    opts = opts || {};
    const { counts, lo, hi, bins } = h, w = (hi - lo) / bins, edges = edgesOf(lo, hi, bins);
    const fail = (reason) => ({ ok: false, reason });
    if (h.n < 500) return fail("Too few events for a cell cycle fit (" + h.n + "; at least 500 are needed, and 10,000 or more is better).");
    const init = cycleInit(counts, lo, w, opts.g1Guess);
    if (!init) return fail("No clear G0/G1 peak was found. Check that the channel is a linear DNA-dye channel, or set the G1 position by hand.");
    const centre = (i) => lo + (i + 0.5) * w;
    const windowRows = (mu1, s1, r, q) => {
      const a = mu1 - CYCLE.subSd * s1, b = r * mu1 + CYCLE.subSd * q * s1, rows = [];
      for (let i = 0; i < bins; i++) if (centre(i) >= a && centre(i) <= b) rows.push(i);
      return rows;
    };
    let theta = [init.mu, init.sigma, 2, 2];
    const lower = [init.mu * 0.85, init.sigma * 0.35, CYCLE.rLo, CYCLE.qLo], upper = [init.mu * 1.15, init.sigma * 2.4, CYCLE.rHi, CYCLE.qHi];
    const steps = [init.mu * 0.02, init.sigma * 0.15, 0.03, 0.2];
    let rows = windowRows(theta[0], theta[1], 2, 3), res = null;
    for (let pass = 0; pass < 2; pass++) {
      if (rows.length < 12) return fail("The fit window holds too few bins; the histogram is too narrow for a cell cycle fit.");
      const r = boxedMinimise((t) => solveAmplitudes(cycleBasis(t, edges), counts, rows).rss, theta, lower, upper, steps, { maxIter: pass ? 260 : 360 });
      theta = r.x;
      rows = windowRows(theta[0], theta[1], theta[2], theta[3]);
      res = r;
    }
    const basis = cycleBasis(theta, edges), sol = solveAmplitudes(basis, counts, rows);
    const [mu1, s1, r, q] = theta, mu2 = r * mu1, s2 = q * s1;
    const A = { g1: sol.amp[0], s: sol.amp[1], g2: sol.amp[2] }, cyc = A.g1 + A.s + A.g2;
    if (!(cyc > 0)) return fail("The model found no cells inside the fit window.");
    const countBelow = (cut) => { let c = h.below; for (let i = 0; i < bins; i++) { const e0 = lo + i * w, e1 = e0 + w; if (e1 <= cut) c += counts[i]; else if (e0 < cut) c += counts[i] * (cut - e0) / w; } return c; };
    const subCut = mu1 - CYCLE.subSd * s1, aboveCut = mu2 + CYCLE.subSd * s2;
    const sub = countBelow(subCut), over = h.n - countBelow(aboveCut);
    const pct = { g1: 100 * A.g1 / cyc, s: 100 * A.s / cyc, g2: 100 * A.g2 / cyc };
    const warnings = [];
    if (r <= CYCLE.rLo + 0.005 || r >= CYCLE.rHi - 0.005) warnings.push("The G2/G1 ratio reached its limit (" + CYCLE.rLo + "\u2013" + CYCLE.rHi + "); the peaks may be misassigned or the dye may not bind DNA stoichiometrically.");
    if (q >= CYCLE.qHi - 0.01) warnings.push("The G2/M peak is much wider than expected; aggregates or debris may be inflating it.");
    if (100 * s1 / mu1 > 8) warnings.push("G1 CV is above 8%: the peaks overlap heavily and the S-phase share is less reliable.");
    if (100 * over / h.n > 5) warnings.push((100 * over / h.n).toFixed(1) + "% of events lie above the G2/M peak (aggregates or polyploid cells). They are outside the fit, so doublets are not removed here; gate singlets first (for example width against area).");
    if (100 * sub / h.n > 20) warnings.push("Sub-G1 is above 20% of events; much of the sample is fragmented DNA or debris.");
    const qual = quality(counts, sol.model, rows, 4 + 3);
    if (qual.chi2red > 8) warnings.push("The model describes the histogram poorly (chi-square per degree of freedom " + qual.chi2red.toFixed(1) + "); treat the phase shares as a rough estimate.");
    const curves = { x: Float64Array.from({ length: bins }, (_, i) => centre(i)), total: sol.model, g1: basis[0].map((v) => v * A.g1), s: basis[1].map((v) => v * A.s), g2: basis[2].map((v) => v * A.g2) };
    return { ok: true, n: h.n, mu1, sigma1: s1, mu2, sigma2: s2, ratio: r, cv1: 100 * s1 / mu1, cv2: 100 * s2 / mu2, amp: A, pct, rows: rows.length,
      subG1: { count: sub, pct: 100 * sub / h.n, cut: subCut }, above: { count: over, pct: 100 * over / h.n, cut: aboveCut },
      quality: qual, window: [centre(rows[0]), centre(rows[rows.length - 1])], curves, warnings, objective: res.f };
  }

  // ======================================================================================
  // Proliferation (dye dilution)
  // ======================================================================================
  /** Centres I_k = I_af + (P0 - I_af) / 2^k of generations 0..gens, in linear units. */
  function generationCentres(p0, af, gens) {
    const out = [];
    for (let k = 0; k <= gens; k++) out.push(af + (p0 - af) / Math.pow(2, k));
    return out;
  }

  /**
   * Division metrics from the event counts N_k of generations 0..n (exact sums, no fitting).
   * Returns {total, precursors, di, pi, pctDivided, pctEventsDivided, gens:[{k, n, pct, precursor}]}.
   */
  function divisionMetrics(N) {
    const P = N.map((v, k) => v / Math.pow(2, k));
    const sum = (a, from) => { let s = 0; for (let k = from; k < a.length; k++) s += a[k]; return s; };
    const wsum = (a, from) => { let s = 0; for (let k = from; k < a.length; k++) s += k * a[k]; return s; };
    const total = sum(N, 0), prec = sum(P, 0), prec1 = sum(P, 1);
    return { total, precursors: prec, di: prec > 0 ? wsum(P, 0) / prec : NaN, pi: prec1 > 0 ? wsum(P, 1) / prec1 : NaN,
      pctDivided: prec > 0 ? 100 * prec1 / prec : NaN, pctEventsDivided: total > 0 ? 100 * sum(N, 1) / total : NaN,
      gens: N.map((v, k) => ({ k, n: v, pct: total > 0 ? 100 * v / total : NaN, precursor: P[k] })) };
  }

  /**
   * Fit the halving-intensity Gaussian mixture to a log10 histogram (see the file header).
   * h: from histLog10 (range in log10 units). opts: {gens (default 8), af (linear, default 0),
   * p0 (observed linear centre of the undivided peak: fixed when given, auto-detected otherwise)}.
   */
  function fitProliferation(h, opts) {
    opts = opts || {};
    const { counts, lo, hi, bins } = h, w = (hi - lo) / bins, edges = edgesOf(lo, hi, bins);
    const gens = Math.max(1, Math.min(8, Math.round(opts.gens || 8))), af = opts.af > 0 ? opts.af : 0;
    const fail = (reason) => ({ ok: false, reason });
    if (h.n < 300) return fail("Too few events for a proliferation fit (" + h.n + "; at least 300 are needed).");
    const sm = smooth(counts);
    let mx = 0; for (let i = 0; i < bins; i++) if (sm[i] > mx) mx = sm[i];
    const centre = (i) => lo + (i + 0.5) * w;
    let pInit, sInit;
    if (opts.p0 > af) { pInit = Math.log10(opts.p0); }
    else {
      const cands = localMaxima(sm, 0.03 * mx, 1);
      if (!cands.length) return fail("No peak was found in this channel.");
      pInit = centre(cands[cands.length - 1]);
    }
    {
      // Width from the half-height point on the bright side of the undivided peak, which no other generation overlaps.
      let pk = Math.max(0, Math.min(bins - 1, Math.round((pInit - lo) / w - 0.5)));
      const hh = sm[pk] / 2; let b = pk;
      while (b < bins - 1 && sm[b] > hh) b++;
      sInit = Math.min(0.2, Math.max(0.03, ((b - pk) * w) / 1.1774));
    }
    if (!(Math.pow(10, pInit) > af * 1.02)) return fail("The undivided peak is not brighter than the autofluorescence value. Lower the autofluorescence or choose another undivided peak.");
    const fixP = opts.p0 > af, rows = Array.from({ length: bins }, (_, i) => i);
    const build = (p, s) => {
      const c = generationCentres(Math.pow(10, p), af, gens);
      return c.map((v) => binMass(edges, Math.log10(v), s, new Float64Array(bins)));
    };
    const obj = fixP ? (x) => solveAmplitudes(build(pInit, x[0]), counts, rows).rss : (x) => solveAmplitudes(build(x[0], x[1]), counts, rows).rss;
    const pLo = Math.max(lo, pInit - 0.15), pHi = Math.min(hi, pInit + 0.15);
    const r = fixP ? boxedMinimise(obj, [sInit], [0.015], [0.3], [0.01], { maxIter: 160 })
      : boxedMinimise(obj, [pInit, sInit], [pLo, 0.015], [pHi, 0.3], [0.03, 0.01], { maxIter: 300 });
    const p = fixP ? pInit : r.x[0], s = fixP ? r.x[0] : r.x[1];
    const basis = build(p, s), sol = solveAmplitudes(basis, counts, rows);
    const N = Array.from(sol.amp), metrics = divisionMetrics(N);
    const centres = generationCentres(Math.pow(10, p), af, gens);
    // A generation is resolved from its brighter neighbour when their centres are at least two peak widths apart (log10 units).
    let resolvedMax = 0;
    for (let k = 1; k <= gens; k++) { if (Math.log10(centres[k - 1]) - Math.log10(centres[k]) >= 2 * s) resolvedMax = k; else break; }
    const warnings = [];
    if (resolvedMax < gens) warnings.push("Generations above " + resolvedMax + " lie closer together than two peak widths (" + (2 * s).toFixed(2) + " log10 units), so how events are split between them rests on the model, not on visible peaks.");
    if (!fixP) warnings.push("The undivided peak was taken to be the brightest peak. If every cell has already divided, choose an undivided control tube or enter the position by hand.");
    if (100 * (h.nonpositive + h.below + h.above) / (h.n + h.nonpositive) > 5) warnings.push("More than 5% of events fall outside the histogram range or at or below zero; they are not in the fit.");
    const qual = quality(counts, sol.model, rows, (fixP ? 1 : 2) + gens + 1);
    if (qual.chi2red > 8) warnings.push("The model describes the histogram poorly (chi-square per degree of freedom " + qual.chi2red.toFixed(1) + "); treat the generation shares as a rough estimate.");
    const per = basis.map((b, k) => b.map((v) => v * N[k]));
    return { ok: true, n: h.n, gens, af, p0: Math.pow(10, p), sigma: s, cvPct: 100 * Math.sqrt(Math.exp(Math.pow(s * Math.LN10, 2)) - 1), fixed: fixP,
      generations: metrics.gens.map((g) => ({ k: g.k, centre: centres[g.k], n: g.n, pct: g.pct, precursor: g.precursor })), metrics, resolvedMax,
      quality: qual, curves: { x: Float64Array.from({ length: bins }, (_, i) => centre(i)), total: sol.model, gens: per }, warnings,
      outside: { below: h.below, above: h.above, nonpositive: h.nonpositive } };
  }

  // ======================================================================================
  // Simulated demo tubes (clearly labelled as simulated by the tool)
  // ======================================================================================
  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const normal = () => { let x = 0; while (x === 0) x = u(); return Math.sqrt(-2 * Math.log(x)) * Math.cos(2 * Math.PI * u()); };
    return { u, normal };
  }
  const chan = (i, name, stain, range) => ({ index: i, name, stain, label: stain ? name + " \u00b7 " + stain : name, bits: 32, range, log: { decades: 0, offset: 0 }, gain: 1, datatype: "F", isTime: name === "Time", isScatter: /^(FSC|SSC)/.test(name) });
  function buildTube(name, n, seed, signalName, stain, signal) {
    const R = rng(seed), range = 262144;
    const channels = [chan(0, "FSC-A", "", range), chan(1, "FSC-H", "", range), chan(2, "SSC-A", "", range), chan(3, signalName, stain, range), chan(4, "Time", "", range)];
    const cols = channels.map(() => new Float32Array(n));
    for (let e = 0; e < n; e++) {
      const fsc = Math.min(range, Math.max(8000, 110000 + R.normal() * 20000));
      cols[0][e] = fsc; cols[1][e] = fsc * (0.9 + R.normal() * 0.02); cols[2][e] = Math.min(range, Math.max(2000, 40000 + R.normal() * 12000));
      cols[3][e] = Math.min(range - 1, Math.max(-500, signal(R)));
      cols[4][e] = R.u() * 120;
    }
    return { channels, columns: cols, count: n, spill: null, name, timeStep: 0.01, simulated: true, warnings: [], version: "simulated" };
  }
  /** One simulated DNA-content tube: fractions {sub, g1, s, g2, agg} of events; the S-phase DNA content is uniform between G1 and G2/M. */
  function simulateCycleTube(name, n, seed, mix, mu1, cv) {
    return buildTube(name, n, seed, "PI-A", "PI", (R) => {
      const r = R.u();
      let c = 0;
      if (r < (c += mix.sub)) return mu1 * (0.15 + 0.7 * R.u());
      if (r < (c += mix.g1)) return mu1 * (1 + cv * R.normal());
      if (r < (c += mix.s)) { const u = mu1 * (1 + R.u()); return u * (1 + cv * R.normal()); }
      if (r < (c += mix.g2)) return 2 * mu1 * (1 + cv * R.normal());
      return mu1 * (2.7 + 0.9 * R.u());
    });
  }
  /** One simulated dye-dilution tube: gens = event fractions of generations 0..n, dye halving per division, log-normal spread. */
  function simulateDyeTube(name, n, seed, gens, p0, af, sdLog) {
    const tot = gens.reduce((a, b) => a + b, 0);
    return buildTube(name, n, seed, "FITC-A", "CFSE", (R) => {
      let r = R.u() * tot, k = 0;
      while (k < gens.length - 1 && r >= gens[k]) { r -= gens[k]; k++; }
      return Math.pow(10, Math.log10(af + (p0 - af) / Math.pow(2, k)) + sdLog * R.normal());
    });
  }
  function demoDatasets() {
    return {
      cycle: { title: "DNA content cell cycle (simulated)", note: "Simulated data: PI-A DNA content of control and drug-treated cells (G2/M arrest plus apoptosis). Not from a real experiment.", fit: { mode: "cycle", chan: "PI-A" },
        tubes: [
          { name: "Control_1", role: "sample", ds: simulateCycleTube("Control_1", 15000, 11, { sub: 0.02, g1: 0.52, s: 0.28, g2: 0.15, agg: 0.03 }, 50000, 0.05) },
          { name: "Control_2", role: "sample", ds: simulateCycleTube("Control_2", 15000, 12, { sub: 0.025, g1: 0.5, s: 0.3, g2: 0.15, agg: 0.03 }, 50500, 0.05) },
          { name: "Treated_1", role: "sample", ds: simulateCycleTube("Treated_1", 15000, 13, { sub: 0.11, g1: 0.3, s: 0.18, g2: 0.38, agg: 0.03 }, 49800, 0.055) },
          { name: "Treated_2", role: "sample", ds: simulateCycleTube("Treated_2", 15000, 14, { sub: 0.13, g1: 0.28, s: 0.17, g2: 0.39, agg: 0.03 }, 50200, 0.055) },
        ] },
      dye: { title: "CFSE dye dilution (simulated)", note: "Simulated data: FITC-A (CFSE) of unstimulated and stimulated cells, 0 to 6 divisions. Not from a real experiment.", fit: { mode: "prolif", chan: "FITC-A", p0Tube: 2 },
        tubes: [
          { name: "Stimulated_1", role: "sample", ds: simulateDyeTube("Stimulated_1", 12000, 23, [0.12, 0.1, 0.17, 0.22, 0.2, 0.13, 0.06], 60000, 300, 0.07) },
          { name: "Stimulated_2", role: "sample", ds: simulateDyeTube("Stimulated_2", 12000, 24, [0.14, 0.12, 0.18, 0.21, 0.18, 0.12, 0.05], 60400, 300, 0.07) },
          { name: "Unstimulated_1", role: "sample", ds: simulateDyeTube("Unstimulated_1", 12000, 21, [0.97, 0.03], 60000, 300, 0.07) },
          { name: "Unstimulated_2", role: "sample", ds: simulateDyeTube("Unstimulated_2", 12000, 22, [0.96, 0.04], 60500, 300, 0.07) },
          { name: "Unlabelled", role: "unstained", ds: buildTube("Unlabelled", 6000, 20, "FITC-A", "CFSE", (R) => Math.pow(10, Math.log10(300) + 0.12 * R.normal())) },
        ] },
    };
  }

  XK.fcsFit = { CYCLE, erfc, normCdf, nnls, nelderMead, histLinear, histLog10, linearRange, log10Range, cycleBasis, fitCellCycle, generationCentres, divisionMetrics,
    fitProliferation, demoDatasets, simulateCycleTube, simulateDyeTube };
})(typeof globalThis !== "undefined" ? globalThis : this);
