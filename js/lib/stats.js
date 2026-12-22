/* Statistics for the figure tools: descriptive statistics, t tests, one-way ANOVA,
   the Mann-Whitney U test, linear regression and four-parameter logistic fitting.
   Pure functions, no dependencies, no DOM. Checked against SciPy in tests/stats.test.js. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // ---------- descriptive ----------
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const mean = (a) => (a.length ? sum(a) / a.length : NaN);
  function variance(a) { // sample variance (n - 1)
    if (a.length < 2) return 0;
    const m = mean(a);
    return sum(a.map((v) => (v - m) * (v - m))) / (a.length - 1);
  }
  const sd = (a) => Math.sqrt(variance(a));
  const sem = (a) => (a.length ? sd(a) / Math.sqrt(a.length) : 0);
  function median(a) {
    const s = a.slice().sort((x, y) => x - y), n = s.length;
    if (!n) return NaN;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }
  /** mean, sd, sem and the half-width of the 95% CI of the mean. */
  function describe(a) {
    const n = a.length, m = mean(a), s = sd(a), e = sem(a);
    return { n, mean: m, sd: s, sem: e, ci95: n > 1 ? tCrit(0.05, n - 1) * e : 0, min: Math.min(...a), max: Math.max(...a), median: median(a) };
  }

  // ---------- distributions ----------
  const LG = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  function lgamma(x) { // Lanczos
    let y = x, tmp = x + 5.5;
    tmp -= (x + 0.5) * Math.log(tmp);
    let ser = 1.000000000190015;
    for (let j = 0; j < 6; j++) ser += LG[j] / ++y;
    return -tmp + Math.log(2.5066282746310005 * ser / x);
  }
  function betacf(a, b, x) { // continued fraction, Numerical Recipes
    const EPS = 3e-14, FPMIN = 1e-300;
    const qab = a + b, qap = a + 1, qam = a - 1;
    let c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 300; m++) {
      const m2 = 2 * m;
      let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }
  /** Regularised incomplete beta I_x(a, b). */
  function ibeta(a, b, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  /** Two-tailed p of Student's t. */
  function tP(t, df) {
    if (!isFinite(t) || !isFinite(df) || df <= 0) return NaN;
    return ibeta(df / 2, 0.5, df / (df + t * t));
  }
  /** Upper-tail p of the F distribution. */
  function fP(F, df1, df2) {
    if (!(F > 0) || !(df1 > 0) || !(df2 > 0)) return NaN;
    return ibeta(df2 / 2, df1 / 2, df2 / (df2 + df1 * F));
  }
  /** Standard normal CDF. */
  function normCDF(z) { return 0.5 * (1 + erf(z / Math.SQRT2)); }
  /** Regularised lower incomplete gamma P(a, x): series below the turning point, continued
      fraction above it (Numerical Recipes). This is what makes erf, and so every p value, accurate. */
  function gammp(a, x) {
    if (!(x > 0)) return 0;
    if (x < a + 1) {
      let ap = a, del = 1 / a, s = del;
      for (let n = 0; n < 500; n++) {
        ap += 1; del *= x / ap; s += del;
        if (Math.abs(del) < Math.abs(s) * 1e-16) break;
      }
      return s * Math.exp(-x + a * Math.log(x) - lgamma(a));
    }
    const FPMIN = 1e-300;
    let b = x + 1 - a, c = 1 / FPMIN, d = 1 / b, hh = d;
    for (let i = 1; i < 500; i++) {
      const an = -i * (i - a);
      b += 2;
      d = an * d + b; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = b + an / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      const del = d * c;
      hh *= del;
      if (Math.abs(del - 1) < 1e-16) break;
    }
    return 1 - Math.exp(-x + a * Math.log(x) - lgamma(a)) * hh;
  }
  function erf(x) { return x < 0 ? -gammp(0.5, x * x) : gammp(0.5, x * x); }
  /** The inverse of the standard normal CDF (Acklam's rational approximation, refined once). */
  function normInv(p) {
    if (!(p > 0) || !(p < 1)) return p <= 0 ? -Infinity : Infinity;
    const a = [-3.969683028665376e+1, 2.209460984245205e+2, -2.759285104469687e+2, 1.383577518672690e+2, -3.066479806614716e+1, 2.506628277459239];
    const b = [-5.447609879822406e+1, 1.615858368580409e+2, -1.556989798598866e+2, 6.680131188771972e+1, -1.328068155288572e+1];
    const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
    const pl = 0.02425;
    let x;
    if (p < pl) { const q = Math.sqrt(-2 * Math.log(p));
      x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    } else if (p <= 1 - pl) { const q = p - 0.5, r = q * q;
      x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    } else { const q = Math.sqrt(-2 * Math.log(1 - p));
      x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    const e = normCDF(x) - p;                       // one Halley step, to full double precision
    const u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
    return x - u / (1 + x * u / 2);
  }

  /** P(T <= t) for a noncentral t (Lenth 1989, AS 243). Used for statistical power. */
  function nctCDF(t, df, delta) {
    if (!isFinite(t)) return t > 0 ? 1 : 0;
    if (t < 0) return 1 - nctCDF(-t, df, -delta);
    const x = (t * t) / (t * t + df);
    const tail = normCDF(-delta);
    if (x <= 0) return tail;
    const d2 = delta * delta;
    let p = 0.5 * Math.exp(-0.5 * d2);
    let q = Math.sqrt(2 / Math.PI) * p * delta;
    let s = 0.5 - p;
    let a = 0.5, b = 0.5 * df;
    const rxb = Math.pow(1 - x, b);
    const albeta = lgamma(a) + lgamma(b) - lgamma(a + b);
    let xodd = ibeta(a, b, x);
    let godd = 2 * rxb * Math.exp(a * Math.log(x) - albeta);
    let xeven = 1 - rxb;
    let geven = b * x * rxb;
    let tnc = p * xodd + q * xeven;
    for (let it = 1; it <= 1000; it++) {
      a += 1;
      xodd -= godd;
      xeven -= geven;
      godd *= x * (a + b - 1) / a;
      geven *= x * (a + b - 0.5) / (a + 0.5);
      p *= d2 / (2 * it);
      q *= d2 / (2 * it + 1);
      s -= p;
      tnc += p * xodd + q * xeven;
      if (2 * s * (xodd - godd) < 1e-13) break;
    }
    return Math.min(1, Math.max(0, tnc + tail));
  }

  /** The two-tailed critical value of t for a given alpha (bisection on tP). */
  function tCrit(alpha, df) {
    let lo = 0, hi = 1000;
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2;
      if (tP(mid, df) > alpha) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // ---------- tests ----------
  /** Two-sample t test. opts: {pooled} for Student's, {paired}; Welch's by default. */
  function tTest(a, b, opts) {
    opts = opts || {};
    if (opts.paired) {
      if (a.length !== b.length) throw new Error("A paired test needs the same number of values in both groups");
      const d = a.map((v, i) => v - b[i]);
      const n = d.length;
      if (n < 2) return { t: NaN, df: NaN, p: NaN };
      const t = mean(d) / (sd(d) / Math.sqrt(n));
      return { t, df: n - 1, p: tP(t, n - 1), test: "Paired t test" };
    }
    const na = a.length, nb = b.length;
    if (na < 2 || nb < 2) return { t: NaN, df: NaN, p: NaN };
    const va = variance(a), vb = variance(b), diff = mean(a) - mean(b);
    let t, df;
    if (opts.pooled) {
      df = na + nb - 2;
      const sp = ((na - 1) * va + (nb - 1) * vb) / df;
      t = diff / Math.sqrt(sp * (1 / na + 1 / nb));
    } else {
      const sa = va / na, sb = vb / nb;
      t = diff / Math.sqrt(sa + sb);
      df = (sa + sb) * (sa + sb) / (sa * sa / (na - 1) + sb * sb / (nb - 1));
    }
    return { t, df, p: tP(t, df), test: opts.pooled ? "Student's t test" : "Welch's t test" };
  }

  /** Mann-Whitney U (normal approximation, corrected for ties and continuity). */
  function mannWhitney(a, b) {
    const na = a.length, nb = b.length;
    if (!na || !nb) return { U: NaN, p: NaN };
    const all = a.map((v) => ({ v, g: 0 })).concat(b.map((v) => ({ v, g: 1 }))).sort((x, y) => x.v - y.v);
    let i = 0, tieTerm = 0;
    while (i < all.length) { // average ranks within each tie group
      let j = i;
      while (j + 1 < all.length && all[j + 1].v === all[i].v) j++;
      const r = (i + j + 2) / 2, t = j - i + 1;
      for (let k = i; k <= j; k++) all[k].rank = r;
      if (t > 1) tieTerm += t * t * t - t;
      i = j + 1;
    }
    const Ra = sum(all.filter((o) => o.g === 0).map((o) => o.rank));
    const U = Ra - na * (na + 1) / 2;
    const n = na + nb;
    const mu = na * nb / 2;
    const sigma = Math.sqrt((na * nb / 12) * (n + 1 - tieTerm / (n * (n - 1))));
    if (!(sigma > 0)) return { U, p: 1, test: "Mann-Whitney U" };
    const z = (Math.abs(U - mu) - 0.5) / sigma;
    return { U, z, p: 2 * (1 - normCDF(z)), test: "Mann-Whitney U" };
  }

  /** One-way ANOVA over an array of groups. */
  function anova(groups) {
    const gs = groups.filter((g) => g.length);
    const k = gs.length, N = sum(gs.map((g) => g.length));
    if (k < 2 || N <= k) return { F: NaN, p: NaN };
    const grand = sum(gs.map(sum)) / N;
    const ssB = sum(gs.map((g) => g.length * (mean(g) - grand) ** 2));
    const ssW = sum(gs.map((g) => { const m = mean(g); return sum(g.map((v) => (v - m) ** 2)); }));
    const df1 = k - 1, df2 = N - k;
    const F = (ssB / df1) / (ssW / df2);
    return { F, df1, df2, p: fP(F, df1, df2), test: "One-way ANOVA" };
  }

  /**
   * Benjamini-Hochberg: the adjusted p values that control the false discovery rate, matching
   * scipy.stats.false_discovery_control and p.adjust(method = "BH") in R.
   *
   * Sort the p values, scale each by n/rank, then sweep down from the largest enforcing that the
   * list never rises — the step that keeps the answer monotonic and is the easiest to leave out.
   * Holm, above, controls the chance of any false positive at all and is far stricter; this one
   * accepts a known share of the hits being wrong, which is what a list of thousands of genes wants.
   */
  function benjaminiHochberg(ps) {
    const n = ps.length;
    if (!n) return [];
    const order = ps.map((p, i) => i).sort((i, j) => ps[i] - ps[j]);
    const adj = new Array(n);
    let running = 1;
    for (let rank = n; rank >= 1; rank--) {
      const idx = order[rank - 1];
      running = Math.min(running, (ps[idx] * n) / rank);
      adj[idx] = Math.min(1, running);
    }
    return adj;
  }

  /** Holm-Bonferroni adjusted p values, in the order given. */
  function holm(ps) {
    const n = ps.length;
    const order = ps.map((p, i) => i).sort((i, j) => ps[i] - ps[j]);
    const adj = new Array(n);
    let running = 0;
    order.forEach((idx, rank) => {
      running = Math.max(running, Math.min(1, (n - rank) * ps[idx]));
      adj[idx] = running;
    });
    return adj;
  }

  /** Every pair of groups, tested and (by default) corrected for multiple comparisons. */
  function pairwise(groups, opts) {
    opts = opts || {};
    const run = opts.test === "mann-whitney" ? mannWhitney : (a, b) => tTest(a, b, opts);
    const out = [];
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        if (groups[i].length < 2 || groups[j].length < 2) continue;
        const r = run(groups[i], groups[j]);
        out.push({ i, j, p: r.p, t: r.t, U: r.U, df: r.df, test: r.test });
      }
    }
    if (opts.correction !== "none" && out.length > 1) {
      const adj = holm(out.map((o) => o.p));
      out.forEach((o, k) => { o.padj = adj[k]; });
    } else out.forEach((o) => { o.padj = o.p; });
    return out;
  }

  /** The conventional asterisks. */
  function stars(p) {
    if (!isFinite(p)) return "";
    if (p < 0.0001) return "****";
    if (p < 0.001) return "***";
    if (p < 0.01) return "**";
    if (p < 0.05) return "*";
    return "ns";
  }

  // ---------- regression ----------
  /** Ordinary least squares y = slope*x + intercept, with standard errors. */
  function linfit(x, y) {
    const n = Math.min(x.length, y.length);
    if (n < 2) throw new Error("A straight line needs at least two points");
    const mx = mean(x.slice(0, n)), my = mean(y.slice(0, n));
    let sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxx += (x[i] - mx) ** 2; sxy += (x[i] - mx) * (y[i] - my); syy += (y[i] - my) ** 2; }
    if (!(sxx > 0)) throw new Error("All x values are the same, so no line can be fitted");
    const slope = sxy / sxx, intercept = my - slope * mx;
    const ssRes = sum(x.slice(0, n).map((xi, i) => (y[i] - (slope * xi + intercept)) ** 2));
    const df = n - 2;
    const s2 = df > 0 ? ssRes / df : 0;
    const seSlope = df > 0 ? Math.sqrt(s2 / sxx) : NaN;
    const seIntercept = df > 0 ? Math.sqrt(s2 * (1 / n + mx * mx / sxx)) : NaN;
    return {
      n, slope, intercept, df,
      r2: syy > 0 ? 1 - ssRes / syy : 1,
      r: sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN,
      sy: Math.sqrt(s2), seSlope, seIntercept, sxx, meanX: mx,
      predict: (xi) => slope * xi + intercept,
      inverse: (yi) => (yi - intercept) / slope,
      /** Half-width of the 95% CI on x back-calculated from a single reading. */
      inverseCI: (yi, replicates) => {
        if (!(df > 0) || !(slope !== 0)) return NaN;
        const m = replicates || 1;
        const xi = (yi - intercept) / slope;
        return tCrit(0.05, df) * (Math.sqrt(s2) / Math.abs(slope)) * Math.sqrt(1 / m + 1 / n + (xi - mx) ** 2 / sxx);
      },
    };
  }

  // ---------- optimisation ----------
  /** Nelder-Mead simplex: minimise f over start[]. */
  function nelderMead(f, start, opts) {
    opts = opts || {};
    const n = start.length, maxIter = opts.maxIter || 800, tol = opts.tol || 1e-10;
    const simplex = [start.slice()];
    for (let i = 0; i < n; i++) {
      const p = start.slice();
      p[i] = p[i] !== 0 ? p[i] * 1.05 : 0.05;
      simplex.push(p);
    }
    let vals = simplex.map(f);
    for (let it = 0; it < maxIter; it++) {
      const order = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]);
      const s = order.map((i) => simplex[i]), v = order.map((i) => vals[i]);
      for (let i = 0; i <= n; i++) { simplex[i] = s[i]; vals[i] = v[i]; }
      if (Math.abs(vals[n] - vals[0]) <= tol * (Math.abs(vals[0]) + tol)) break;
      const centroid = new Array(n).fill(0);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) centroid[j] += simplex[i][j] / n;
      const worst = simplex[n];
      const refl = centroid.map((c, j) => c + (c - worst[j]));
      const fr = f(refl);
      if (fr < vals[0]) {
        const exp = centroid.map((c, j) => c + 2 * (c - worst[j]));
        const fe = f(exp);
        if (fe < fr) { simplex[n] = exp; vals[n] = fe; } else { simplex[n] = refl; vals[n] = fr; }
      } else if (fr < vals[n - 1]) { simplex[n] = refl; vals[n] = fr; }
      else {
        const con = centroid.map((c, j) => c + 0.5 * (worst[j] - c));
        const fc = f(con);
        if (fc < vals[n]) { simplex[n] = con; vals[n] = fc; }
        else { // shrink
          for (let i = 1; i <= n; i++) {
            simplex[i] = simplex[i].map((p, j) => simplex[0][j] + 0.5 * (p - simplex[0][j]));
            vals[i] = f(simplex[i]);
          }
        }
      }
    }
    const best = vals.indexOf(Math.min(...vals));
    return { x: simplex[best], fx: vals[best] };
  }

  /** Invert a small square matrix by Gauss-Jordan; null if it is singular. */
  function inverse(M) {
    const n = M.length;
    const A = M.map((row, i) => row.concat(row.map((_, j) => (i === j ? 1 : 0))));
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      if (Math.abs(A[piv][c]) < 1e-14) return null;
      [A[c], A[piv]] = [A[piv], A[c]];
      const d = A[c][c];
      for (let j = 0; j < 2 * n; j++) A[c][j] /= d;
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = A[r][c];
        if (!f) continue;
        for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[c][j];
      }
    }
    return A.map((row) => row.slice(n));
  }

  /** The standard four-parameter logistic (the standard form, as in R's drc package):
      y = bottom + (top - bottom) / (1 + (mid / x)^hill)
      bottom is the plateau at low dose, top the plateau at high dose, mid the EC50/IC50
      (the dose half way between them) and hill the slope. Fitted to the points with x > 0. */
  function fit4PL(x, y, opts) {
    opts = opts || {};
    const pts = [];
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] > 0 && isFinite(y[i])) pts.push([x[i], y[i]]);
    const nFree = 4 - [opts.fixBottom, opts.fixTop].filter((v) => v !== undefined).length;
    if (pts.length < nFree) throw new Error("A four-parameter curve needs at least four points with a dose above zero");
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const loY = Math.min(...ys), hiY = Math.max(...ys);
    const first = ys[xs.indexOf(Math.min(...xs))], last = ys[xs.indexOf(Math.max(...xs))];
    const model = (p, xi) => p[0] + (p[1] - p[0]) / (1 + Math.pow(Math.pow(10, p[2]) / xi, p[3]));
    // bottom and top can be held at a known value (0% and 100% of control, say); the rest are free.
    const fixed = [opts.fixBottom, opts.fixTop, undefined, undefined];
    const free = [0, 1, 2, 3].filter((i) => fixed[i] === undefined);
    const expand = (q) => { const p = [0, 0, 0, 0]; let k = 0; for (let i = 0; i < 4; i++) p[i] = fixed[i] === undefined ? q[k++] : fixed[i]; return p; };
    const sse = (q) => {
      const p = expand(q);
      if (!(p[3] !== 0) || !isFinite(p[2])) return 1e300;
      let s = 0;
      for (let i = 0; i < xs.length; i++) { const d = ys[i] - model(p, xs[i]); s += d * d; }
      return isFinite(s) ? s : 1e300;
    };
    const midY = (loY + hiY) / 2;
    let guessMid = xs[0], best = Infinity;
    for (let i = 0; i < xs.length; i++) if (Math.abs(ys[i] - midY) < best) { best = Math.abs(ys[i] - midY); guessMid = xs[i]; }
    const start0 = [first, last, Math.log10(guessMid), 1];
    let fit = nelderMead(sse, free.map((i) => start0[i]));
    fit = nelderMead(sse, fit.x); // restart, so a first run that stalls early still converges
    const [bottom, top, logMid, hill] = expand(fit.x);
    const n = xs.length, df = n - free.length;
    const ssRes = fit.fx;
    const myY = mean(ys);
    const ssTot = sum(ys.map((v) => (v - myY) ** 2));
    // Asymptotic standard errors from a numerical Jacobian.
    let seLogMid = NaN;
    if (df > 0) {
      const J = xs.map((xi) => fit.x.map((p, j) => {
        const step = Math.max(1e-6, Math.abs(p) * 1e-6);
        const up = fit.x.slice(), dn = fit.x.slice();
        up[j] = p + step; dn[j] = p - step;
        return (model(expand(up), xi) - model(expand(dn), xi)) / (2 * step);
      }));
      const JtJ = fit.x.map((_, a) => fit.x.map((__, b) => sum(J.map((row) => row[a] * row[b]))));
      const cov = inverse(JtJ);
      const midCol = free.indexOf(2);
      if (cov && midCol >= 0) seLogMid = Math.sqrt(Math.max(0, (ssRes / df) * cov[midCol][midCol]));
    }
    const mid = Math.pow(10, logMid);
    const tc = df > 0 ? tCrit(0.05, df) : NaN;
    return {
      n, df, bottom, top, hill, mid, logMid, seLogMid, decreasing: top < bottom,
      ci95: isFinite(seLogMid) ? [Math.pow(10, logMid - tc * seLogMid), Math.pow(10, logMid + tc * seLogMid)] : null,
      r2: ssTot > 0 ? 1 - ssRes / ssTot : 1,
      rmse: df > 0 ? Math.sqrt(ssRes / df) : NaN,
      predict: (xi) => model([bottom, top, logMid, hill], xi),
      /** The dose giving a given response, read off the fitted curve. */
      doseFor: (yi) => {
        const f = (top - yi) / (yi - bottom);
        if (!(f > 0)) return NaN;
        return mid / Math.pow(f, 1 / hill);
      },
    };
  }

  /**
   * Eigenvalues and eigenvectors of a real symmetric matrix, by cyclic Jacobi rotation.
   *
   * Returned largest eigenvalue first, each vector normalised and signed so its largest component
   * is positive — eigenvectors are only defined up to a sign, and fixing one here means the same
   * data draws the same way round every time instead of flipping between runs.
   *
   * Jacobi rather than power iteration with deflation: it gives every component at once to machine
   * precision, where deflation loses accuracy on the second and later components as the error in
   * the first is subtracted back in.
   */
  function jacobiEigen(matrix, opts) {
    const n = matrix.length;
    const a = matrix.map((r) => r.slice());
    let v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
    const sweeps = (opts && opts.sweeps) || 100;
    const eps = (opts && opts.tol) || 1e-14;
    for (let sweep = 0; sweep < sweeps; sweep++) {
      let off = 0;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
      if (Math.sqrt(2 * off) < eps) break;
      for (let p0 = 0; p0 < n - 1; p0++) {
        for (let q = p0 + 1; q < n; q++) {
          if (Math.abs(a[p0][q]) < 1e-300) continue;
          const theta = (a[q][q] - a[p0][p0]) / (2 * a[p0][q]);
          const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
          const c = 1 / Math.sqrt(t * t + 1), sn = t * c;
          for (let k = 0; k < n; k++) {
            const akp = a[k][p0], akq = a[k][q];
            a[k][p0] = c * akp - sn * akq; a[k][q] = sn * akp + c * akq;
          }
          for (let k = 0; k < n; k++) {
            const apk = a[p0][k], aqk = a[q][k];
            a[p0][k] = c * apk - sn * aqk; a[q][k] = sn * apk + c * aqk;
          }
          for (let k = 0; k < n; k++) {
            const vkp = v[k][p0], vkq = v[k][q];
            v[k][p0] = c * vkp - sn * vkq; v[k][q] = sn * vkp + c * vkq;
          }
        }
      }
    }
    const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => a[j][j] - a[i][i]);
    return order.map((idx) => {
      let vec = v.map((row) => row[idx]);
      const norm = Math.sqrt(vec.reduce((t, x) => t + x * x, 0)) || 1;
      vec = vec.map((x) => x / norm);
      let big = 0;
      for (let i = 1; i < vec.length; i++) if (Math.abs(vec[i]) > Math.abs(vec[big])) big = i;
      if (vec[big] < 0) vec = vec.map((x) => -x);
      return { value: a[idx][idx], vector: vec };
    });
  }

  /**
   * Principal components of a features-by-samples matrix: one row per feature, one column per
   * sample, which is how expression data arrives. Each feature is centred across the samples, the
   * sample-by-sample Gram matrix is decomposed, and the coordinates returned are the ones to plot.
   *
   * Scores are eigenvector * sqrt(eigenvalue), so distances between samples in the plot are the
   * distances in the data; the share of variance each component carries is its eigenvalue over
   * their total. This matches numpy.linalg.eigh on the same Gram matrix, and sklearn's PCA on the
   * transpose up to the sign of each component.
   */
  function pca(rows, opts) {
    const o = Object.assign({ components: 2, center: true }, opts || {});
    if (!rows.length) throw new Error("PCA needs at least one feature row");
    const nS = rows[0].length;
    if (nS < 2) throw new Error("PCA needs at least two samples");
    if (rows.some((r) => r.length !== nS)) throw new Error("Every feature must have a value for every sample");

    const centred = o.center ? rows.map((r) => { const m = mean(r); return r.map((x) => x - m); }) : rows.map((r) => r.slice());
    const K = Array.from({ length: nS }, () => new Array(nS).fill(0));
    for (const f of centred) {
      for (let i = 0; i < nS; i++) for (let j = i; j < nS; j++) K[i][j] += f[i] * f[j];
    }
    for (let i = 0; i < nS; i++) for (let j = 0; j < i; j++) K[i][j] = K[j][i];

    const eig = jacobiEigen(K);
    const total = eig.reduce((t, e) => t + Math.max(0, e.value), 0) || 1;
    const k = Math.min(o.components, nS);
    const comps = eig.slice(0, k).map((e) => {
      const value = Math.max(0, e.value);
      return { eigenvalue: value, explained: (value / total) * 100,
        scores: e.vector.map((x) => x * Math.sqrt(value)), loadings: e.vector };
    });
    return {
      components: comps, eigenvalues: eig.map((e) => Math.max(0, e.value)), total, samples: nS,
      features: centred.length,
      /** One [PC1, PC2, ...] point per sample, which is what gets plotted. */
      points: Array.from({ length: nS }, (_, i) => comps.map((c) => c.scores[i])),
    };
  }

  /**
   * Michaelis-Menten: v = Vmax * S / (Km + S), fitted to the readings themselves.
   *
   * The Lineweaver-Burk line is used only to start the search. As an answer it is a poor one: taking
   * reciprocals pushes the lowest, noisiest substrate concentrations to the far right of the plot and
   * gives them most of the leverage, so a straight line through them can be well away from the curve
   * that actually fits the data. The fit returned here is the least-squares fit to v against S.
   *
   * The search runs on log(Vmax) and log(Km), which keeps both positive and conditions the problem;
   * the standard errors are then taken on the natural parameters, so they mean what the same figures
   * mean in scipy.optimize.curve_fit, against which this is checked.
   */
  function fitMM(sIn, vIn) {
    const pts = [];
    for (let i = 0; i < Math.min(sIn.length, vIn.length); i++) {
      if (isFinite(sIn[i]) && isFinite(vIn[i]) && sIn[i] > 0) pts.push([sIn[i], vIn[i]]);
    }
    if (pts.length < 3) throw new Error("A Michaelis-Menten fit needs at least three points with a substrate concentration above zero");
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    if (!(Math.max(...ys) > 0)) throw new Error("The rates are all zero or negative, so there is no curve to fit");

    const model = (p, xi) => (p[0] * xi) / (p[1] + xi);

    // Start from the double-reciprocal line: 1/v = (Km/Vmax)(1/S) + 1/Vmax.
    let vmax0 = Math.max(...ys) * 1.1, km0 = median(xs);
    const usable = pts.filter((p) => p[1] > 0);
    if (usable.length >= 2) {
      try {
        const lb = linfit(usable.map((p) => 1 / p[0]), usable.map((p) => 1 / p[1]));
        if (lb.intercept > 0 && lb.slope > 0) { vmax0 = 1 / lb.intercept; km0 = lb.slope * vmax0; }
      } catch (e) { /* the line says nothing useful; the fallbacks above stand */ }
    }
    if (!(vmax0 > 0) || !isFinite(vmax0)) vmax0 = Math.max(...ys) * 1.1;
    if (!(km0 > 0) || !isFinite(km0)) km0 = median(xs);

    const sse = (q) => {
      const p = [Math.exp(q[0]), Math.exp(q[1])];
      if (!isFinite(p[0]) || !isFinite(p[1])) return 1e300;
      let acc = 0;
      for (let i = 0; i < xs.length; i++) { const d = ys[i] - model(p, xs[i]); acc += d * d; }
      return isFinite(acc) ? acc : 1e300;
    };
    let fit = nelderMead(sse, [Math.log(vmax0), Math.log(km0)]);
    fit = nelderMead(sse, fit.x); // restart, so a first run that stalls early still converges
    const vmax = Math.exp(fit.x[0]), km = Math.exp(fit.x[1]);

    const n = xs.length, df = n - 2;
    const ssRes = fit.fx;
    const myY = mean(ys);
    const ssTot = sum(ys.map((v) => (v - myY) ** 2));

    // Asymptotic standard errors from a numerical Jacobian on Vmax and Km themselves.
    let seVmax = NaN, seKm = NaN;
    if (df > 0) {
      const p = [vmax, km];
      const J = xs.map((xi) => p.map((pv, j) => {
        const step = Math.max(1e-8, Math.abs(pv) * 1e-6);
        const up = p.slice(), dn = p.slice();
        up[j] = pv + step; dn[j] = pv - step;
        return (model(up, xi) - model(dn, xi)) / (2 * step);
      }));
      const JtJ = p.map((_, a) => p.map((__, b) => sum(J.map((row) => row[a] * row[b]))));
      const cov = inverse(JtJ);
      if (cov) {
        const s2 = ssRes / df;
        seVmax = Math.sqrt(Math.max(0, s2 * cov[0][0]));
        seKm = Math.sqrt(Math.max(0, s2 * cov[1][1]));
      }
    }
    const tc = df > 0 ? tCrit(0.05, df) : NaN;
    const ci = (val, se) => (isFinite(se) ? [val - tc * se, val + tc * se] : null);
    return {
      n, df, vmax, km, seVmax, seKm,
      ci95Vmax: ci(vmax, seVmax), ci95Km: ci(km, seKm),
      r2: ssTot > 0 ? 1 - ssRes / ssTot : 1,
      rmse: df > 0 ? Math.sqrt(ssRes / df) : NaN,
      predict: (xi) => model([vmax, km], xi),
      /** The substrate concentration giving a given rate, read off the fitted curve. */
      substrateFor: (vi) => (vi > 0 && vi < vmax ? (km * vi) / (vmax - vi) : NaN),
    };
  }

  XK.stats = { sum, mean, variance, sd, sem, median, describe, lgamma, gammp, erf, ibeta, tP, fP, normCDF, normInv, nctCDF, tCrit,
    tTest, mannWhitney, anova, holm, benjaminiHochberg, pairwise, stars, linfit, nelderMead, inverse, jacobiEigen, pca, fit4PL, fitMM };
})(typeof globalThis !== "undefined" ? globalThis : this);
