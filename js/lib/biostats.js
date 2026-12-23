/* Biostatistics for the Stat Test tool: assumption checks, two-group and multi-group tests,
   post-hoc comparisons, two-way ANOVA, a test advisor and the Statistical Analysis paragraph.
   Pure functions, no DOM, no dependencies except XK.stats (distributions, descriptive statistics).
   Every function is checked against SciPy and statsmodels in tests/biostats.test.js; the call that
   produced each expected number is named next to it there. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  // stats.js is resolved at call time, so this file can be loaded (and listed) on its own.
  const S = new Proxy({}, { get: (_, k) => {
    if (!XK.stats && typeof require === "function") require("./stats.js");
    if (!XK.stats) throw new Error("biostats.js needs stats.js");
    return XK.stats[k];
  } });
  const sum = (a) => S.sum(a), mean = (a) => S.mean(a), variance = (a) => S.variance(a), median = (a) => S.median(a);
  const lgamma = (x) => S.lgamma(x), gammp = (a, x) => S.gammp(a, x), normCDF = (z) => S.normCDF(z), normInv = (p) => S.normInv(p);
  const fP = (F, a, b) => S.fP(F, a, b), tP = (t, df) => S.tP(t, df);
  const sd = (a) => Math.sqrt(variance(a));
  const clamp01 = (p) => (p < 0 ? 0 : p > 1 ? 1 : p);

  // ---------- distribution tails ----------
  /** Upper regularised incomplete gamma Q(a, x), computed directly so a tiny p value keeps its digits. */
  function gammq(a, x) {
    if (!(x > 0)) return 1;
    if (x < a + 1) return 1 - gammp(a, x);
    const FPMIN = 1e-300;
    let b = x + 1 - a, c = 1 / FPMIN, d = 1 / b, hh = d;
    for (let i = 1; i < 1000; i++) {
      const an = -i * (i - a);
      b += 2;
      d = an * d + b; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = b + an / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      const del = d * c;
      hh *= del;
      if (Math.abs(del - 1) < 1e-16) break;
    }
    return Math.exp(-x + a * Math.log(x) - lgamma(a)) * hh;
  }
  /** Upper tail of the chi-square distribution. */
  const chi2SF = (x, df) => (x > 0 ? clamp01(gammq(df / 2, x / 2)) : 1);
  /** Upper tail of the standard normal distribution, accurate far into the tail. */
  function normSF(z) {
    if (z <= 0) return 1 - 0.5 * gammq(0.5, z * z / 2);
    return 0.5 * gammq(0.5, z * z / 2);
  }
  const twoSidedZ = (z) => clamp01(2 * normSF(Math.abs(z)));

  // ---------- Gauss-Legendre quadrature (nodes found by Newton's method) ----------
  const GL = (function (n) {
    const x = [], w = [];
    for (let i = 0; i < (n + 1) >> 1; i++) {
      let z = Math.cos(Math.PI * (i + 0.75) / (n + 0.5)), pp = 1;
      for (let it = 0; it < 100; it++) {
        let p1 = 1, p2 = 0;
        for (let j = 0; j < n; j++) { const p3 = p2; p2 = p1; p1 = ((2 * j + 1) * z * p2 - j * p3) / (j + 1); }
        pp = n * (z * p1 - p2) / (z * z - 1);
        const dz = p1 / pp;
        z -= dz;
        if (Math.abs(dz) < 1e-15) break;
      }
      x[i] = -z; x[n - 1 - i] = z;
      w[i] = w[n - 1 - i] = 2 / ((1 - z * z) * pp * pp);
    }
    return { x, w };
  })(16);
  /** Composite 16-point Gauss-Legendre over [a, b] in `panels` equal pieces. */
  function integrate(f, a, b, panels) {
    let total = 0;
    const width = (b - a) / panels;
    for (let p = 0; p < panels; p++) {
      const lo = a + p * width, mid = lo + width / 2, half = width / 2;
      for (let i = 0; i < GL.x.length; i++) total += GL.w[i] * f(mid + half * GL.x[i]);
    }
    return total * (b - a) / panels / 2;
  }

  // ---------- Shapiro-Wilk (Royston 1992 / 1995, algorithm AS R94) ----------
  const poly = (c, x) => { let r = 0; for (let i = c.length - 1; i >= 0; i--) r = r * x + c[i]; return r; };
  /**
   * W and its p value for 3 <= n <= 5000. The coefficients come from Royston's polynomial approximation
   * to the expected normal order statistics, so W is an approximation to the original 1965 tables
   * (agreement to about three decimals); the p value uses Royston's normal transformation of ln(1 - W).
   */
  function shapiroWilk(values) {
    const x = values.filter((v) => isFinite(v)).sort((a, b) => a - b), n = x.length;
    if (n < 3) return { W: NaN, p: NaN, n, note: "Needs at least 3 values" };
    if (n > 5000) return { W: NaN, p: NaN, n, note: "Defined for n up to 5000" };
    const range = x[n - 1] - x[0];
    if (!(range > 0)) return { W: NaN, p: NaN, n, note: "All values are identical" };
    const nn2 = n >> 1, a = new Array(nn2 + 1).fill(0);
    if (n === 3) a[1] = Math.SQRT1_2;
    else {
      const an25 = n + 0.25, m = [0];
      let summ2 = 0;
      for (let i = 1; i <= nn2; i++) { m[i] = normInv((i - 0.375) / an25); summ2 += m[i] * m[i]; }
      summ2 *= 2;
      const ssumm2 = Math.sqrt(summ2), rsn = 1 / Math.sqrt(n);
      const c1 = [0, 0.221157, -0.147981, -2.07119, 4.434685, -2.706056];
      const c2 = [0, 0.042981, -0.293762, -1.752461, 5.682633, -3.582633];
      const a1 = poly(c1, rsn) - m[1] / ssumm2;
      let i1, fac;
      if (n > 5) {
        i1 = 3;
        const a2 = -m[2] / ssumm2 + poly(c2, rsn);
        fac = Math.sqrt((summ2 - 2 * m[1] * m[1] - 2 * m[2] * m[2]) / (1 - 2 * a1 * a1 - 2 * a2 * a2));
        a[2] = a2;
      } else {
        i1 = 2;
        fac = Math.sqrt((summ2 - 2 * m[1] * m[1]) / (1 - 2 * a1 * a1));
      }
      a[1] = a1;
      for (let i = i1; i <= nn2; i++) a[i] = -m[i] / fac;
    }
    const mu = mean(x);
    let ss = 0, num = 0;
    for (let i = 0; i < n; i++) ss += (x[i] - mu) * (x[i] - mu);
    for (let i = 1; i <= nn2; i++) num += a[i] * (x[n - i] - x[i - 1]);
    let W = num * num / ss;
    if (W > 1) W = 1;
    let p;
    if (n === 3) {
      p = 1.90985931710274 * (Math.asin(Math.sqrt(W)) - 1.04719755119660);   // 6/pi * (asin(sqrt W) - asin(sqrt 3/4))
      if (p < 0) p = 0;
    } else {
      const y = Math.log(1 - W), xx = Math.log(n);
      let m, s, yy = y;
      if (n <= 11) {
        const gamma = poly([-2.273, 0.459], n);
        if (y >= gamma) return { W, p: 1e-99, n };
        yy = -Math.log(gamma - y);
        m = poly([0.544, -0.39978, 0.025054, -6.714e-4], n);
        s = Math.exp(poly([1.3822, -0.77857, 0.062767, -0.0020322], n));
      } else {
        m = poly([-1.5861, -0.31082, -0.083751, 0.0038915], xx);
        s = Math.exp(poly([-0.4803, -0.082676, 0.0030302], xx));
      }
      p = normSF((yy - m) / s);
    }
    return { W, p: clamp01(p), n };
  }

  // ---------- homogeneity of variance ----------
  /** Levene's test (center "mean") or the Brown-Forsythe variant (center "median", the default). */
  function levene(groups, opts) {
    const center = opts && opts.center === "mean" ? "mean" : "median";
    const gs = groups.filter((g) => g.length);
    const k = gs.length, N = sum(gs.map((g) => g.length));
    if (k < 2 || N <= k) return { F: NaN, p: NaN, center };
    const z = gs.map((g) => { const c = center === "mean" ? mean(g) : median(g); return g.map((v) => Math.abs(v - c)); });
    const zbar = z.map(mean), grand = sum(z.map(sum)) / N;
    const num = sum(z.map((zi, i) => zi.length * (zbar[i] - grand) ** 2));
    const den = sum(z.map((zi, i) => sum(zi.map((v) => (v - zbar[i]) ** 2))));
    if (!(den > 0)) return { F: num > 0 ? Infinity : NaN, df1: k - 1, df2: N - k, p: num > 0 ? 0 : NaN, center };
    const F = (N - k) / (k - 1) * num / den;
    return { F, df1: k - 1, df2: N - k, p: fP(F, k - 1, N - k), center };
  }

  // ---------- two groups: t tests with a confidence interval of the difference ----------
  /** type: "student" | "welch" | "paired". Two-sided; diff is mean(a) - mean(b) (mean of differences if paired). */
  function ttest(a, b, type) {
    type = type || "welch";
    let diff, se, df, t;
    if (type === "paired") {
      if (a.length !== b.length) throw new Error("A paired test needs the same number of values in both groups");
      const d = a.map((v, i) => v - b[i]), n = d.length;
      if (n < 2) return { t: NaN, df: NaN, p: NaN, test: "Paired t test" };
      diff = mean(d); se = sd(d) / Math.sqrt(n); df = n - 1;
    } else {
      const na = a.length, nb = b.length;
      if (na < 2 || nb < 2) return { t: NaN, df: NaN, p: NaN, test: type === "student" ? "Student's t test" : "Welch's t test" };
      const va = variance(a), vb = variance(b);
      diff = mean(a) - mean(b);
      if (type === "student") {
        df = na + nb - 2;
        se = Math.sqrt(((na - 1) * va + (nb - 1) * vb) / df * (1 / na + 1 / nb));
      } else {
        const sa = va / na, sb = vb / nb;
        se = Math.sqrt(sa + sb);
        df = (sa + sb) * (sa + sb) / (sa * sa / (na - 1) + sb * sb / (nb - 1));
      }
    }
    t = diff / se;
    const p = tP(t, df), tc = S.tCrit(0.05, df);
    return { t, df, p, diff, se, ciLow: diff - tc * se, ciHigh: diff + tc * se,
      test: type === "paired" ? "Paired t test" : type === "student" ? "Student's t test" : "Welch's t test" };
  }

  // ---------- ranks ----------
  /** Average ranks of the pooled values, and the sum of (t^3 - t) over tie groups. */
  function rankAll(vals) {
    const order = vals.map((v, i) => i).sort((i, j) => vals[i] - vals[j]);
    const ranks = new Array(vals.length);
    let ties = 0, i = 0;
    while (i < order.length) {
      let j = i;
      while (j + 1 < order.length && vals[order[j + 1]] === vals[order[i]]) j++;
      const r = (i + j + 2) / 2, t = j - i + 1;
      for (let k = i; k <= j; k++) ranks[order[k]] = r;
      if (t > 1) ties += t * t * t - t;
      i = j + 1;
    }
    return { ranks, ties };
  }

  /** Number of ways to pick m of 1..N with each possible rank sum: counts[s]. */
  function rankSumCounts(N, m) {
    const maxS = m * (2 * N - m + 1) / 2;
    const dp = [];
    for (let j = 0; j <= m; j++) dp.push(new Float64Array(maxS + 1));
    dp[0][0] = 1;
    for (let i = 1; i <= N; i++) for (let j = Math.min(i, m); j >= 1; j--) {
      const from = dp[j - 1], to = dp[j];
      for (let s = maxS - i; s >= 0; s--) if (from[s]) to[s + i] += from[s];
    }
    return dp[m];
  }
  /** Exact distribution of the Mann-Whitney U statistic: P(U <= u) for u = 0..n1*n2. */
  function mwCdf(n1, n2) {
    const counts = rankSumCounts(n1 + n2, n1), base = n1 * (n1 + 1) / 2;
    let total = 0;
    for (let s = 0; s < counts.length; s++) total += counts[s];
    const cdf = [];
    let run = 0;
    for (let u = 0; u <= n1 * n2; u++) { run += counts[u + base] || 0; cdf.push(run / total); }
    return cdf;
  }

  /**
   * Mann-Whitney U. method "auto" is exact when there are no ties and n1 + n2 <= 40, otherwise the
   * normal approximation with the tie correction and a continuity correction of 0.5.
   * U is the statistic of the first sample (as SciPy reports it); Umin is the smaller of U1 and U2.
   */
  function mannWhitney(a, b, opts) {
    const n1 = a.length, n2 = b.length;
    if (!n1 || !n2) return { U: NaN, p: NaN, test: "Mann-Whitney U test" };
    const pooled = a.concat(b), { ranks, ties } = rankAll(pooled);
    const R1 = sum(ranks.slice(0, n1)), U1 = R1 - n1 * (n1 + 1) / 2, U2 = n1 * n2 - U1;
    const method = (opts && opts.method) || "auto";
    const exact = method === "exact" || (method === "auto" && ties === 0 && n1 + n2 <= 40);
    let p, z, how;
    if (exact && ties === 0) {
      const cdf = mwCdf(n1, n2), u = Math.round(U1);
      const lower = cdf[u], upper = 1 - (u > 0 ? cdf[u - 1] : 0);
      p = Math.min(1, 2 * Math.min(lower, upper));
      how = "exact";
    } else {
      const n = n1 + n2, mu = n1 * n2 / 2;
      const sigma = Math.sqrt((n1 * n2 / 12) * (n + 1 - ties / (n * (n - 1))));
      if (!(sigma > 0)) { p = 1; how = "normal approximation"; }
      else {
        z = (Math.abs(U1 - mu) - 0.5) / sigma;
        if (z < 0) z = 0;
        p = twoSidedZ(z);
        how = "normal approximation (ties corrected)";
      }
    }
    return { U: U1, Umin: Math.min(U1, U2), n1, n2, z, p, method: how, ties: ties > 0, test: "Mann-Whitney U test" };
  }

  /**
   * Wilcoxon signed-rank test on the paired differences a - b. Zero differences are dropped (the
   * Wilcoxon convention). Exact when no differences tie and n <= 50, otherwise the normal approximation
   * with the tie correction and a continuity correction of 0.5. W is the smaller of the two rank sums.
   */
  function wilcoxon(a, b, opts) {
    if (a.length !== b.length) throw new Error("A paired test needs the same number of values in both groups");
    const d = a.map((v, i) => v - b[i]).filter((v) => v !== 0 && isFinite(v));
    const n = d.length, zeros = a.length - n;
    if (n < 1) return { W: NaN, p: NaN, n, zeros, test: "Wilcoxon signed-rank test" };
    const { ranks, ties } = rankAll(d.map(Math.abs));
    let Wp = 0, Wm = 0;
    d.forEach((v, i) => { if (v > 0) Wp += ranks[i]; else Wm += ranks[i]; });
    const W = Math.min(Wp, Wm);
    const method = (opts && opts.method) || "auto";
    let p, how;
    if ((method === "exact" || (method === "auto" && n <= 50)) && ties === 0) {
      const counts = new Float64Array(n * (n + 1) / 2 + 1);
      counts[0] = 1;
      for (let i = 1; i <= n; i++) for (let s = counts.length - 1 - i; s >= 0; s--) if (counts[s]) counts[s + i] += counts[s];
      const total = Math.pow(2, n);
      let cdf = 0;
      for (let s = 0; s <= Math.round(W); s++) cdf += counts[s];
      p = Math.min(1, 2 * cdf / total);
      how = "exact";
    } else {
      const mu = n * (n + 1) / 4, sigma = Math.sqrt(n * (n + 1) * (2 * n + 1) / 24 - ties / 48);
      let z = (Math.abs(Wp - mu) - 0.5) / sigma;
      if (z < 0) z = 0;
      p = sigma > 0 ? twoSidedZ(z) : 1;
      how = "normal approximation" + (ties ? " (ties corrected)" : "");
    }
    return { W, Wplus: Wp, Wminus: Wm, n, zeros, p, method: how, test: "Wilcoxon signed-rank test" };
  }

  // ---------- k groups: ANOVA family and Kruskal-Wallis ----------
  function groupStats(groups) {
    return groups.map((g) => ({ n: g.length, mean: mean(g), var: variance(g) }));
  }
  /** Ordinary one-way ANOVA with the full table. */
  function oneWayAnova(groups) {
    const gs = groups.filter((g) => g.length), k = gs.length, N = sum(gs.map((g) => g.length));
    if (k < 2 || N <= k) return { F: NaN, p: NaN, test: "One-way ANOVA" };
    const grand = sum(gs.map(sum)) / N;
    const ssB = sum(gs.map((g) => g.length * (mean(g) - grand) ** 2));
    const ssW = sum(gs.map((g) => { const m = mean(g); return sum(g.map((v) => (v - m) ** 2)); }));
    const df1 = k - 1, df2 = N - k, msW = ssW / df2;
    const F = (ssB / df1) / msW;
    return { F, df1, df2, p: fP(F, df1, df2), ssB, ssW, msB: ssB / df1, msW, N, k, test: "One-way ANOVA" };
  }
  /** Welch's ANOVA (Welch 1951): does not assume equal variances. Needs n >= 2 and a nonzero variance in every group. */
  function welchAnova(groups) {
    const gs = groups.filter((g) => g.length), k = gs.length;
    const st = groupStats(gs);
    if (k < 2 || st.some((s) => s.n < 2 || !(s.var > 0))) return { F: NaN, p: NaN, test: "Welch's ANOVA" };
    const w = st.map((s) => s.n / s.var), W = sum(w);
    const m = sum(w.map((wi, i) => wi * st[i].mean)) / W;
    const A = sum(w.map((wi, i) => wi * (st[i].mean - m) ** 2)) / (k - 1);
    const lam = sum(w.map((wi, i) => (1 - wi / W) ** 2 / (st[i].n - 1)));
    const F = A / (1 + 2 * (k - 2) / (k * k - 1) * lam);
    const df1 = k - 1, df2 = (k * k - 1) / (3 * lam);
    return { F, df1, df2, p: fP(F, df1, df2), test: "Welch's ANOVA" };
  }
  /** Brown-Forsythe ANOVA (F*, Brown & Forsythe 1974): the other unequal-variance one-way test. */
  function brownForsytheAnova(groups) {
    const gs = groups.filter((g) => g.length), k = gs.length, st = groupStats(gs), N = sum(st.map((s) => s.n));
    if (k < 2 || st.some((s) => s.n < 2) || !(sum(st.map((s) => (1 - s.n / N) * s.var)) > 0)) return { F: NaN, p: NaN, test: "Brown-Forsythe ANOVA" };
    const grand = sum(st.map((s) => s.n * s.mean)) / N;
    const num = sum(st.map((s) => s.n * (s.mean - grand) ** 2));
    const parts = st.map((s) => (1 - s.n / N) * s.var), den = sum(parts);
    const F = num / den;
    const df2 = 1 / sum(parts.map((c, i) => (c / den) ** 2 / (st[i].n - 1)));
    return { F, df1: k - 1, df2, p: fP(F, k - 1, df2), test: "Brown-Forsythe ANOVA" };
  }
  /** Kruskal-Wallis H with the tie correction; p from the chi-square distribution (approximate for very small groups). */
  function kruskalWallis(groups) {
    const gs = groups.filter((g) => g.length), k = gs.length, N = sum(gs.map((g) => g.length));
    if (k < 2 || N < 3) return { H: NaN, p: NaN, test: "Kruskal-Wallis test" };
    const { ranks, ties } = rankAll([].concat(...gs));
    let off = 0, h = 0;
    const meanRanks = [];
    for (const g of gs) {
      const r = sum(ranks.slice(off, off + g.length));
      h += r * r / g.length; meanRanks.push(r / g.length); off += g.length;
    }
    let H = 12 / (N * (N + 1)) * h - 3 * (N + 1);
    const corr = 1 - ties / (N * N * N - N);
    if (!(corr > 0)) return { H: NaN, p: NaN, test: "Kruskal-Wallis test" };
    H /= corr;
    return { H, df: k - 1, p: chi2SF(H, k - 1), meanRanks, N, ranks, ties, test: "Kruskal-Wallis test" };
  }

  // ---------- studentized range (Tukey) ----------
  /** Density-weighted integral over s = sqrt(chi2_df / df): calls g(s) with the chi density already applied. */
  function chiMixture(df, g) {
    if (!isFinite(df) || df > 1e6) return g(1);
    const logC = Math.log(2) + (df / 2) * Math.log(df / 2) - lgamma(df / 2);
    const dens = (s) => Math.exp(logC + (df - 1) * Math.log(s) - df * s * s / 2);
    const hi = Math.sqrt((df + 9 * Math.sqrt(2 * df) + 40) / df);
    if (df < 12) {   // s = hi * u^2 removes the s^(df-1) end-point behaviour for small df
      return integrate((u) => { const s = hi * u * u; return g(s) * dens(s) * 2 * hi * u; }, 0, 1, 10);
    }
    const lo = Math.sqrt(Math.max(df - 9 * Math.sqrt(2 * df) - 20, 0) / df);
    return integrate((s) => g(s) * dens(s), lo, hi, 8);
  }
  /** P(range of k standard normal values <= w). */
  function rangeCdf(w, k) {
    if (w <= 0) return 0;
    const f = (z) => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * Math.pow(Math.max(normCDF(z) - normCDF(z - w), 0), k - 1);
    return clamp01(k * integrate(f, -8.5, 8.5, 8));
  }
  /** Upper-tail p of the studentized range q for k means and df error degrees of freedom. */
  function tukeyP(q, k, df) {
    if (!(q > 0)) return 1;
    if (k < 2) return NaN;
    const cdf = chiMixture(df, (s) => rangeCdf(q * s, k));
    return clamp01(1 - cdf);
  }
  const tukeyCache = new Map();
  function tukeyPCached(q, k, df) {
    const key = q.toPrecision(12) + "|" + k + "|" + (isFinite(df) ? df.toPrecision(12) : "inf");
    if (!tukeyCache.has(key)) { if (tukeyCache.size > 2000) tukeyCache.clear(); tukeyCache.set(key, tukeyP(q, k, df)); }
    return tukeyCache.get(key);
  }

  /** All pairs after a one-way ANOVA with Tukey-Kramer adjustment (equal n gives Tukey's HSD). */
  function tukeyHSD(groups) {
    const a = oneWayAnova(groups), k = a.k, out = [];
    if (!(k >= 2) || !isFinite(a.F)) return { pairs: [], anova: a };
    const idx = []; groups.forEach((g, i) => { if (g.length) idx.push(i); });
    for (let x = 0; x < idx.length; x++) for (let y = x + 1; y < idx.length; y++) {
      const i = idx[x], j = idx[y], ni = groups[i].length, nj = groups[j].length;
      const diff = mean(groups[i]) - mean(groups[j]);
      const se = Math.sqrt(a.msW / 2 * (1 / ni + 1 / nj));
      const q = Math.abs(diff) / se;
      const p = tukeyPCached(q, k, a.df2);
      const half = null;
      out.push({ i, j, diff, q, p, padj: p, half });
    }
    return { pairs: out, anova: a, test: "Tukey's HSD" };
  }
  /** Games-Howell: all pairs with Welch standard errors and df, for groups of unequal variance. */
  function gamesHowell(groups) {
    const idx = []; groups.forEach((g, i) => { if (g.length > 1) idx.push(i); });
    const k = idx.length, out = [];
    for (let x = 0; x < k; x++) for (let y = x + 1; y < k; y++) {
      const i = idx[x], j = idx[y];
      const vi = variance(groups[i]) / groups[i].length, vj = variance(groups[j]) / groups[j].length;
      const diff = mean(groups[i]) - mean(groups[j]);
      const df = (vi + vj) * (vi + vj) / (vi * vi / (groups[i].length - 1) + vj * vj / (groups[j].length - 1));
      const q = Math.abs(diff) / Math.sqrt((vi + vj) / 2);
      const p = vi + vj > 0 ? tukeyPCached(q, k, df) : NaN;
      out.push({ i, j, diff, q, df, p, padj: p });
    }
    return { pairs: out, test: "Games-Howell test" };
  }

  // ---------- Dunnett's test against a control ----------
  /**
   * Dunnett's multiple comparisons with a control (two-sided). The adjusted p of each comparison is
   * P(max |T| >= |t|) under the exact multivariate t distribution, whose correlations
   * lambda_i lambda_j with lambda_i = sqrt(n_i / (n_i + n_0)) are integrated by quadrature, so unequal
   * group sizes are handled exactly.
   */
  function dunnettTail(c, lam, df) {
    const root1 = lam.map((l) => Math.sqrt(1 - l * l));
    return chiMixture(df, (s) => integrate((z0) => {
      let prod = Math.exp(-z0 * z0 / 2) / Math.sqrt(2 * Math.PI);
      for (let i = 0; i < lam.length; i++) {
        prod *= normCDF((c * s - lam[i] * z0) / root1[i]) - normCDF((-c * s - lam[i] * z0) / root1[i]);
        if (prod === 0) break;
      }
      return prod;
    }, -8.5, 8.5, 8));
  }
  function dunnett(groups, control) {
    control = control || 0;
    const a = oneWayAnova(groups);
    const ctrl = groups[control];
    if (!ctrl || !ctrl.length || !isFinite(a.F)) return { pairs: [], anova: a };
    const ids = []; groups.forEach((g, i) => { if (i !== control && g.length) ids.push(i); });
    const lam = ids.map((i) => Math.sqrt(groups[i].length / (groups[i].length + ctrl.length)));
    const pairs = ids.map((i) => {
      const diff = mean(groups[i]) - mean(ctrl);
      const se = Math.sqrt(a.msW * (1 / groups[i].length + 1 / ctrl.length));
      const t = diff / se;
      const p = clamp01(1 - dunnettTail(Math.abs(t), lam, a.df2));
      return { i, j: control, diff, t, p, padj: p };
    });
    return { pairs, anova: a, df: a.df2, test: "Dunnett's test" };
  }

  // ---------- multiple-testing correction ----------
  /** Adjusted p values in the order given: "bonferroni", "holm" (step-down) or "bh" (Benjamini-Hochberg false discovery rate); "none" returns them unchanged. */
  function adjustP(ps, method) {
    if (method === "bonferroni") return ps.map((p) => Math.min(1, p * ps.length));
    if (method === "holm") return S.holm(ps);
    if (method === "bh" || method === "fdr") return S.benjaminiHochberg(ps);
    return ps.slice();
  }
  /** All three corrections at once, for a table that shows them side by side. */
  function adjustAll(ps) { return { bonferroni: adjustP(ps, "bonferroni"), holm: adjustP(ps, "holm"), bh: adjustP(ps, "bh") }; }
  const ADJUST_NAMES = { bonferroni: "Bonferroni", holm: "Holm\u2013Bonferroni", bh: "Benjamini\u2013Hochberg FDR", none: "no" };

  /** Every pair compared with a two-sided Welch's t test; the family is corrected with `adjust` (default Holm). Raw and all three adjusted p values are kept. */
  function pairwiseWelch(groups, adjust) {
    adjust = adjust || "holm";
    const idx = []; groups.forEach((g, i) => { if (g.length > 1) idx.push(i); });
    const out = [];
    for (let x = 0; x < idx.length; x++) for (let y = x + 1; y < idx.length; y++) {
      const i = idx[x], j = idx[y], r = ttest(groups[i], groups[j], "welch");
      out.push({ i, j, diff: mean(groups[i]) - mean(groups[j]), p: r.p });
    }
    const all = adjustAll(out.map((o) => o.p)), pick = adjustP(out.map((o) => o.p), adjust);
    out.forEach((o, n) => { o.pBonferroni = all.bonferroni[n]; o.pHolm = all.holm[n]; o.pBH = all.bh[n]; o.padj = pick[n]; });
    return { pairs: out, test: "Pairwise Welch's t tests", adjust };
  }

  // ---------- Dunn's test after Kruskal-Wallis ----------
  /** adjust: "holm" (default) | "bonferroni" | "none". Uses the tie-corrected variance of the rank sums. */
  function dunn(groups, adjust) {
    adjust = adjust || "holm";
    const idx = []; groups.forEach((g, i) => { if (g.length) idx.push(i); });
    const N = sum(idx.map((i) => groups[i].length));
    const { ranks, ties } = rankAll([].concat(...idx.map((i) => groups[i])));
    const mr = {};
    let off = 0;
    for (const i of idx) { mr[i] = mean(ranks.slice(off, off + groups[i].length)); off += groups[i].length; }
    const sigma2 = N * (N + 1) / 12 - ties / (12 * (N - 1));
    const out = [];
    for (let x = 0; x < idx.length; x++) for (let y = x + 1; y < idx.length; y++) {
      const i = idx[x], j = idx[y];
      const se = Math.sqrt(sigma2 * (1 / groups[i].length + 1 / groups[j].length));
      const z = (mr[i] - mr[j]) / se;
      out.push({ i, j, diff: mr[i] - mr[j], z, p: twoSidedZ(z) });
    }
    const raw = out.map((o) => o.p);
    const adj = adjustP(raw, adjust), all = adjustAll(raw);
    out.forEach((o, n) => { o.padj = adj[n]; o.pBonferroni = all.bonferroni[n]; o.pHolm = all.holm[n]; o.pBH = all.bh[n]; });
    return { pairs: out, test: "Dunn's test", adjust };
  }

  // ---------- two-way ANOVA (Type III sums of squares, sum-to-zero coding) ----------
  /**
   * cells: [{a, b, y}] one record per observation, a and b the level names of the two factors.
   * Returns the ANOVA table for A, B and A x B plus the cell means. Unbalanced designs use Type III
   * sums of squares, which agree with the classical balanced table when every cell has the same n.
   * Every combination of the two factors needs at least one value; with exactly one value per
   * combination the interaction cannot be separated from error and is left out.
   */
  function twoWayAnova(recs) {
    const A = [], B = [];
    for (const r of recs) { if (!A.includes(r.a)) A.push(r.a); if (!B.includes(r.b)) B.push(r.b); }
    const a = A.length, b = B.length, N = recs.length;
    if (a < 2 || b < 2) throw new Error("Each factor needs at least two levels");
    const cell = {};
    for (const r of recs) { const key = A.indexOf(r.a) + "|" + B.indexOf(r.b); (cell[key] = cell[key] || []).push(r.y); }
    for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) if (!cell[i + "|" + j]) throw new Error("Every combination of the two factors needs at least one value (" + A[i] + " \u00d7 " + B[j] + " is empty)");
    const replicated = N > a * b;
    const code = (lvl, n) => { const row = new Array(n - 1).fill(0); if (lvl < n - 1) row[lvl] = 1; else row.fill(-1); return row; };
    const cols = (useA, useB, useAB) => recs.map((r) => {
      const ia = A.indexOf(r.a), ib = B.indexOf(r.b), ca = code(ia, a), cb = code(ib, b);
      let row = [1];
      if (useA) row = row.concat(ca);
      if (useB) row = row.concat(cb);
      if (useAB) for (const x of ca) for (const y of cb) row.push(x * y);
      return row;
    });
    const y = recs.map((r) => r.y);
    const rss = (X) => {
      const p = X[0].length;
      const XtX = Array.from({ length: p }, () => new Array(p).fill(0)), Xty = new Array(p).fill(0);
      X.forEach((row, n) => { for (let i = 0; i < p; i++) { Xty[i] += row[i] * y[n]; for (let j = 0; j < p; j++) XtX[i][j] += row[i] * row[j]; } });
      const inv = S.inverse(XtX);
      if (!inv) throw new Error("The design is singular; check that every combination has data");
      const beta = inv.map((r) => sum(r.map((v, j) => v * Xty[j])));
      return sum(X.map((row, n) => (y[n] - sum(row.map((v, j) => v * beta[j]))) ** 2));
    };
    const full = cols(true, true, replicated);
    const rssFull = rss(full);
    const dfRes = N - full[0].length;
    if (!(dfRes > 0)) throw new Error("There are no residual degrees of freedom: add replicates");
    const msE = rssFull / dfRes;
    const term = (name, X, df) => { const ss = rss(X) - rssFull, ms = ss / df, F = ms / msE; return { name, ss, df, ms, F, p: fP(F, df, dfRes) }; };
    const table = [
      term("A", cols(false, true, replicated), a - 1),
      term("B", cols(true, false, replicated), b - 1),
    ];
    if (replicated) table.push(term("A\u00d7B", cols(true, true, false), (a - 1) * (b - 1)));
    const cells = [];
    for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) {
      const v = cell[i + "|" + j];
      cells.push({ a: A[i], b: B[j], ia: i, ib: j, n: v.length, mean: mean(v), sd: v.length > 1 ? sd(v) : NaN, values: v });
    }
    return { table, residual: { ss: rssFull, df: dfRes, ms: msE }, cells, levelsA: A, levelsB: B, N, replicated, msE, dfRes,
      test: "Two-way ANOVA" };
  }
  /**
   * Simple-effect comparisons of cell means after a two-way ANOVA, using its pooled error.
   * scope: "B within A" (compare the levels of B inside each level of A), "A within B", or "all" cell means.
   * method: "sidak" (default), "tukey" or "bonferroni"; the family is the set of means compared together.
   */
  function twoWayPost(fit, scope, method) {
    scope = scope || "B within A"; method = method || "sidak";
    const families = [];
    if (scope === "all") families.push({ label: "all cells", cells: fit.cells });
    else if (scope === "A within B") fit.levelsB.forEach((bl) => families.push({ label: fit.factorB ? fit.factorB + " = " + bl : String(bl), cells: fit.cells.filter((c) => c.b === bl) }));
    else fit.levelsA.forEach((al) => families.push({ label: fit.factorA ? fit.factorA + " = " + al : String(al), cells: fit.cells.filter((c) => c.a === al) }));
    const out = [];
    for (const fam of families) {
      const m = fam.cells.length * (fam.cells.length - 1) / 2;
      for (let x = 0; x < fam.cells.length; x++) for (let y = x + 1; y < fam.cells.length; y++) {
        const c1 = fam.cells[x], c2 = fam.cells[y];
        const diff = c1.mean - c2.mean, se = Math.sqrt(fit.msE * (1 / c1.n + 1 / c2.n));
        const t = diff / se, p = tP(t, fit.dfRes);
        let padj;
        if (method === "tukey") padj = tukeyPCached(Math.abs(diff) / (se / Math.SQRT2), fam.cells.length, fit.dfRes);
        else if (method === "bonferroni") padj = Math.min(1, p * m);
        else padj = 1 - Math.pow(1 - p, m);
        out.push({ family: fam.label, c1, c2, diff, se, t, p, padj: clamp01(padj), m });
      }
    }
    return { comparisons: out, method, scope };
  }

  // ---------- the advisor ----------
  /**
   * Which test to run. info: {k groups, paired, normal (bool), equalVar (bool), minN, smallestN}.
   * Returns {test, post, why[], caution[]}. This is a decision aid, not a rule: with few values the
   * normality and variance checks have little power, which is said in the caution list.
   */
  function advise(info) {
    const k = info.k, why = [], caution = [];
    let test, post = null;
    const small = info.minN < 8;
    if (small) caution.push("With fewer than 8 values in a group the normality and variance checks have little power: a pass does not show the assumption holds. Judge from the design and the points as well.");
    if (k === 2) {
      if (info.paired) {
        if (info.normal) { test = "paired"; why.push("Paired values with normally distributed differences."); }
        else { test = "wilcoxon"; why.push("Paired values; the differences do not look normal, so a rank-based test is used."); }
      } else if (info.normal) {
        if (info.equalVar) { test = "student"; why.push("Two independent groups, no sign of non-normality, similar variances."); }
        else { test = "welch"; why.push("Two independent groups, no sign of non-normality, but unequal variances: Welch's test does not assume equal variances."); }
      } else { test = "mannwhitney"; why.push("Two independent groups; at least one does not look normal, so a rank-based test is used."); }
    } else if (k >= 3) {
      if (info.paired) caution.push("Repeated-measures designs need a repeated-measures ANOVA or Friedman test, which this tool does not run. The groups here are treated as independent.");
      if (info.normal) {
        if (info.equalVar) { test = "anova"; post = "tukey"; why.push("Three or more independent groups, no sign of non-normality, similar variances."); }
        else { test = "welch-anova"; post = "gameshowell"; why.push("Three or more independent groups, no sign of non-normality, but unequal variances: Welch's ANOVA with Games-Howell comparisons."); }
      } else { test = "kruskal"; post = "dunn"; why.push("Three or more independent groups; at least one does not look normal, so a rank-based test is used."); }
    }
    if (test === "wilcoxon" && info.nPairs < 6) caution.push("With fewer than 6 pairs the exact two-sided Wilcoxon p value cannot fall below 0.05.");
    if (test === "mannwhitney" && info.minN < 4 && info.k === 2) caution.push("With 3 or fewer values in a group the exact two-sided Mann-Whitney p value cannot fall below 0.05 unless the other group is larger.");
    return { test, post, why, caution };
  }

  // ---------- one entry point for the tool ----------
  const TEST_NAMES = { student: "Student's t test", welch: "Welch's t test", paired: "Paired t test", mannwhitney: "Mann-Whitney U test",
    wilcoxon: "Wilcoxon signed-rank test", anova: "One-way ANOVA", "welch-anova": "Welch's ANOVA", "bf-anova": "Brown-Forsythe ANOVA", kruskal: "Kruskal-Wallis test" };
  const POST_NAMES = { tukey: "Tukey's HSD", dunnett: "Dunnett's test", dunn: "Dunn's test", pairt: "Pairwise Welch's t tests", gameshowell: "Games-Howell test", none: "none" };

  /**
   * analyze({groups: [{name, values}], paired, test: "auto" | key, post: "auto" | key | "none", control: index, dunnAdjust})
   * Runs the assumption checks, asks the advisor, runs the chosen test and post-hoc comparisons.
   */
  function analyze(cfg) {
    const groups = cfg.groups.filter((g) => g.values.length);
    const names = groups.map((g) => g.name), vals = groups.map((g) => g.values);
    const k = groups.length;
    if (k < 2) throw new Error("Need at least two groups with values");
    const paired = !!cfg.paired && k === 2;
    if (paired && vals[0].length !== vals[1].length) throw new Error("A paired test needs the same number of values in both groups");
    const describe = vals.map((v) => ({ n: v.length, mean: mean(v), sd: v.length > 1 ? sd(v) : NaN, sem: v.length > 1 ? sd(v) / Math.sqrt(v.length) : NaN, median: median(v) }));
    // Normality is checked on the values per group, or on the paired differences when the design is paired.
    const normalityInput = paired ? [vals[0].map((v, i) => v - vals[1][i])] : vals;
    const normalityNames = paired ? ["Differences (" + names[0] + " \u2212 " + names[1] + ")"] : names;
    const normality = normalityInput.map((v, i) => Object.assign({ name: normalityNames[i] }, shapiroWilk(v)));
    const usable = normality.filter((r) => isFinite(r.p));
    const normal = usable.length > 0 && usable.every((r) => r.p >= 0.05) && usable.length === normality.length;
    const variance = paired ? null : levene(vals, { center: "median" });
    const equalVar = paired ? true : !(isFinite(variance.p) && variance.p < 0.05);
    const minN = Math.min(...vals.map((v) => v.length));
    const advice = advise({ k, paired, normal: normal || (!usable.length && minN < 3), equalVar, minN, nPairs: paired ? vals[0].length : 0 });
    if (!usable.length) advice.caution.push("Normality could not be checked (fewer than 3 values or all values equal); the advisor assumes it.");
    else if (usable.length < normality.length) advice.caution.push("Some groups have fewer than 3 values, so their normality could not be checked.");
    let test = cfg.test && cfg.test !== "auto" ? cfg.test : advice.test;
    if (k === 2 && ["anova", "welch-anova", "bf-anova", "kruskal"].includes(test)) test = advice.test;
    if (k > 2 && ["student", "welch", "paired", "mannwhitney", "wilcoxon"].includes(test)) test = advice.test;
    if (test === "paired" || test === "wilcoxon") { if (k !== 2) throw new Error("Paired tests need exactly two groups"); }
    let post = cfg.post && cfg.post !== "auto" ? cfg.post : advice.post;
    if (k < 3) post = null;
    if (k >= 3) {
      if (post === null || post === undefined) post = "tukey";
      // A post-hoc procedure must belong to the family of the omnibus test.
      if (test === "kruskal" && post !== "dunn" && post !== "none") post = "dunn";
      if (post === "pairt" && test === "kruskal") post = "dunn";
      if (test !== "kruskal" && post === "dunn") post = test === "welch-anova" || test === "bf-anova" ? "gameshowell" : "tukey";
      if ((test === "welch-anova" || test === "bf-anova") && (post === "tukey" || post === "dunnett")) post = "gameshowell";
    }
    let main, pairs = [];
    if (test === "paired") main = ttest(vals[0], vals[1], "paired");
    else if (test === "student") main = ttest(vals[0], vals[1], "student");
    else if (test === "welch") main = ttest(vals[0], vals[1], "welch");
    else if (test === "mannwhitney") main = mannWhitney(vals[0], vals[1]);
    else if (test === "wilcoxon") main = wilcoxon(vals[0], vals[1]);
    else if (test === "anova") main = oneWayAnova(vals);
    else if (test === "welch-anova") main = welchAnova(vals);
    else if (test === "bf-anova") main = brownForsytheAnova(vals);
    else if (test === "kruskal") main = kruskalWallis(vals);
    else throw new Error("Unknown test " + test);
    if (k >= 3 && post && post !== "none") {
      if (post === "tukey") pairs = tukeyHSD(vals).pairs;
      else if (post === "gameshowell") pairs = gamesHowell(vals).pairs;
      else if (post === "dunn") pairs = dunn(vals, cfg.dunnAdjust || "holm").pairs;
      else if (post === "pairt") pairs = pairwiseWelch(vals, cfg.dunnAdjust || "holm").pairs;
      else if (post === "dunnett") pairs = dunnett(vals, cfg.control || 0).pairs;
    }
    return { names, values: vals, k, paired, describe, normality, normal, variance, equalVar, advice, test, testName: TEST_NAMES[test], main,
      post: k >= 3 ? post : null, postName: k >= 3 ? POST_NAMES[post] : null, pairs, control: post === "dunnett" ? (cfg.control || 0) : null,
      dunnAdjust: post === "dunn" || post === "pairt" ? (cfg.dunnAdjust || "holm") : null, overridden: !!(cfg.test && cfg.test !== "auto" && cfg.test !== advice.test) };
  }

  // ---------- formatting and the methods paragraph ----------
  /** "P = 0.0032", "P < 0.0001" (three significant figures below 0.001 are not honest for an approximate p). */
  function fmtP(p, style) {
    if (!isFinite(p)) return "\u2014";
    if (style === "stars") return p < 0.0001 ? "****" : p < 0.001 ? "***" : p < 0.01 ? "**" : p < 0.05 ? "*" : "ns";
    if (p < 0.0001) return "P < 0.0001";
    if (p < 0.001) return "P = " + p.toPrecision(2);
    return "P = " + (p >= 0.1 ? p.toFixed(2) : p.toFixed(4).replace(/0+$/, "").replace(/\.$/, ""));
  }
  /**
   * The Statistical Analysis paragraph for a report from analyze(). cite("key") returns an in-text
   * citation string or "" (the tool passes XK.methodsCite's cite function, or null to omit citations).
   * Only what the run applied is described; the paragraph states n per group, the checks, the test,
   * the post-hoc procedure and the threshold.
   */
  function methodsText(rep, opts, cite) {
    cite = cite || (() => "");
    opts = opts || {};
    const c = (...k) => { const t = cite.apply(null, k); return t ? " " + t : ""; };
    const sizes = rep.names.map((n, i) => n + " n = " + rep.describe[i].n).join(", ");
    const out = [];
    out.push("Group sizes were " + sizes + ".");
    const nrm = rep.normality.filter((r) => isFinite(r.p));
    out.push((rep.paired ? "Normality of the paired differences" : "Normality within each group") + " was assessed with the Shapiro\u2013Wilk test" + c("royston")
      + (nrm.length ? " (" + (rep.normal ? "no departure from normality at P < 0.05" : "P < 0.05 for " + nrm.filter((r) => r.p < 0.05).map((r) => r.name).join(", ")) + ")" : " (not possible with fewer than three values)")
      + (rep.paired ? "." : " and homogeneity of variance with the Brown\u2013Forsythe test" + c("bf") + (rep.variance && isFinite(rep.variance.p) ? " (" + (rep.equalVar ? "no evidence of unequal variances at P < 0.05" : "unequal variances, P < 0.05") + ")" : "") + "."));
    const t = rep.test;
    const names = {
      student: "an unpaired two-sided Student's t test", welch: "an unpaired two-sided Welch's t test (unequal variances)" + c("welch"),
      paired: "a two-sided paired t test", mannwhitney: "a two-sided Mann\u2013Whitney U test" + c("mannwhitney") + " (" + (rep.main.method || "normal approximation") + ")",
      wilcoxon: "a two-sided Wilcoxon signed-rank test" + c("wilcoxon") + " (" + (rep.main.method || "") + ")",
      anova: "a one-way analysis of variance (ANOVA)", "welch-anova": "Welch's one-way ANOVA (unequal variances)" + c("welchanova"),
      "bf-anova": "the Brown\u2013Forsythe one-way ANOVA" + c("bfanova"), kruskal: "the Kruskal\u2013Wallis test" + c("kruskal"),
    };
    out.push(rep.k === 2 ? "The two groups were compared with " + names[t] + "." : "The groups were compared with " + names[t] + ".");
    if (rep.k >= 3 && rep.post && rep.post !== "none") {
      const postText = { tukey: "Tukey's honestly significant difference test (Tukey\u2013Kramer for unequal group sizes)" + c("tukey"),
        gameshowell: "the Games\u2013Howell test" + c("gameshowell"), dunnett: "Dunnett's test against the control group " + rep.names[rep.control] + c("dunnett"),
        dunn: "Dunn's test with " + ADJUST_NAMES[rep.dunnAdjust || "holm"] + " adjustment" + c("dunn", rep.dunnAdjust === "holm" ? "holm" : rep.dunnAdjust === "bh" ? "bh" : ""),
        pairt: "pairwise two-sided Welch's t tests" + c("welch") + " with " + ADJUST_NAMES[rep.dunnAdjust || "holm"] + " adjustment" + c(rep.dunnAdjust === "holm" ? "holm" : rep.dunnAdjust === "bh" ? "bh" : "") };
      out.push("Pairwise comparisons used " + postText[rep.post] + ", and the reported P values are adjusted for multiple comparisons.");
    }
    out.push("Tests were two-sided and P < 0.05 was considered significant. " + (opts.approx || ""));
    return out.join(" ").trim();
  }

  XK.biostats = {
    gammq, chi2SF, normSF, shapiroWilk, levene, ttest, mannWhitney, wilcoxon, oneWayAnova, welchAnova, brownForsytheAnova, kruskalWallis,
    adjustP, adjustAll, pairwiseWelch, ADJUST_NAMES, tukeyP, tukeyHSD, gamesHowell, dunnett, dunn, twoWayAnova, twoWayPost, advise, analyze, fmtP, methodsText, rankAll,
    TEST_NAMES, POST_NAMES,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.biostats;
})(typeof globalThis !== "undefined" ? globalThis : this);
