/* The statistics behind the figure tools, checked against SciPy 1.18.
   The expected values in this file were produced by scipy.stats and scipy.optimize;
   the comment on each test names the call that produced them. */
const test = require("node:test");
const assert = require("node:assert");
require("../js/lib/stats.js");
const S = globalThis.XK.stats;

const a = [5.1, 4.9, 5.3, 5.0, 5.2];
const b = [6.2, 6.0, 6.4, 6.1, 5.9, 6.3];
const g1 = [12.1, 11.8, 12.5, 12.0], g2 = [14.2, 13.9, 14.8, 14.1], g3 = [13.0, 12.7, 13.4, 12.9];
const close = (got, want, tol, what) =>
  assert.ok(Math.abs(got - want) <= tol * Math.max(1, Math.abs(want)), `${what}: got ${got}, expected ${want}`);

test("descriptive statistics", () => {
  const d = S.describe([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.strictEqual(d.n, 8);
  assert.strictEqual(d.mean, 5);
  close(d.sd, 2.138089935299395, 1e-12, "sd");       // numpy.std(ddof=1)
  close(d.sem, 0.755928946018454, 1e-12, "sem");     // scipy.stats.sem
  close(d.ci95, 1.7874879182362098, 1e-9, "95% CI half-width");  // t.ppf(0.975, 7) × sem
  assert.strictEqual(d.median, 4.5);
});

test("Welch's t test matches scipy.stats.ttest_ind(equal_var=False)", () => {
  const r = S.tTest(a, b);
  close(r.t, -10.088073689720492, 1e-10, "t");
  close(r.df, 8.98936170212766, 1e-10, "df");
  close(r.p, 3.356218558615699e-6, 1e-7, "p");
});

test("Student's t test matches scipy.stats.ttest_ind(equal_var=True)", () => {
  const r = S.tTest(a, b, { pooled: true });
  close(r.t, -9.919927352439935, 1e-10, "t");
  assert.strictEqual(r.df, 9);
  close(r.p, 3.825723572114719e-6, 1e-7, "p");
});

test("paired t test matches scipy.stats.ttest_rel", () => {
  const r = S.tTest(a.slice(0, 4), g1, { paired: true });
  close(r.t, -111.65807770058322, 1e-9, "t");
  close(r.p, 1.5837072951836692e-6, 1e-6, "p");
  assert.throws(() => S.tTest([1, 2, 3], [1, 2], { paired: true }), /same number/);
});

test("Mann-Whitney U matches scipy.stats.mannwhitneyu (asymptotic)", () => {
  const r = S.mannWhitney(a, b);
  assert.strictEqual(r.U, 0);
  close(r.p, 0.00811311726556578, 1e-6, "p");
});

test("one-way ANOVA matches scipy.stats.f_oneway", () => {
  const r = S.anova([g1, g2, g3]);
  close(r.F, 43.26804123711337, 1e-10, "F");
  assert.strictEqual(r.df1, 2);
  assert.strictEqual(r.df2, 9);
  close(r.p, 2.41734069384373e-5, 1e-6, "p");
});

test("critical t values match scipy.stats.t.ppf", () => {
  close(S.tCrit(0.05, 4), 2.7764451051977934, 1e-9, "t(0.975, 4)");
  close(S.tCrit(0.05, 17), 2.1098155778333156, 1e-9, "t(0.975, 17)");
});

test("Holm correction steps up and never decreases", () => {
  const adj = S.holm([0.01, 0.04, 0.03]);
  close(adj[0], 0.03, 1e-12, "smallest × 3");
  close(adj[2], 0.06, 1e-12, "middle × 2");
  close(adj[1], 0.06, 1e-12, "largest is held at the running maximum");
  assert.deepStrictEqual(S.holm([0.2]), [0.2]);
});

test("asterisks follow the usual thresholds", () => {
  assert.strictEqual(S.stars(0.06), "ns");
  assert.strictEqual(S.stars(0.04), "*");
  assert.strictEqual(S.stars(0.004), "**");
  assert.strictEqual(S.stars(0.0004), "***");
  assert.strictEqual(S.stars(0.00004), "****");
});

test("linear regression matches scipy.stats.linregress", () => {
  const f = S.linfit([0, 1, 2, 3, 4, 5], [0.021, 0.205, 0.398, 0.612, 0.790, 0.995]);
  close(f.slope, 0.19540000000000005, 1e-12, "slope");
  close(f.intercept, 0.014999999999999847, 1e-10, "intercept");
  close(f.r2, 0.9995583915699469, 1e-12, "r²");
  close(f.seSlope, 0.002053568322977935, 1e-10, "SE of the slope");
  close(f.seIntercept, 0.006217486860227538, 1e-10, "SE of the intercept");
  close(f.inverse(0.5), (0.5 - f.intercept) / f.slope, 1e-12, "back-calculated x");
  assert.ok(f.inverseCI(0.5, 3) > 0, "a confidence interval is returned");
  assert.throws(() => S.linfit([1, 1, 1], [1, 2, 3]), /same/);
});

test("four-parameter fit recovers the parameters it was generated from", () => {
  const x = [0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30];
  const y = x.map((v) => 10 + (100 - 10) / (1 + Math.pow(v / 0.5, 1.5))); // IC50 0.5, decreasing
  const f = S.fit4PL(x, y);
  close(f.mid, 0.5, 1e-5, "IC50");
  close(Math.abs(f.hill), 1.5, 1e-4, "Hill slope");
  assert.ok(f.r2 > 0.9999, "r² on noiseless data");
  assert.strictEqual(f.decreasing, true);
  close(f.doseFor(55), 0.5, 1e-4, "dose for the half-way response");
});

test("four-parameter fit matches scipy.optimize.curve_fit on noisy data", () => {
  const x = [0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100];
  const y = [98.2, 96.4, 91.1, 74.3, 48.9, 24.2, 9.8, 4.1, 2.6];
  const f = S.fit4PL(x, y);
  close(f.bottom, 99.59953088654875, 1e-3, "bottom");
  close(f.top, 1.5125663219456644, 2e-2, "top");
  close(f.mid, 0.9138111862794324, 1e-3, "IC50");
  close(Math.abs(f.hill), 1.0016033558623283, 1e-3, "Hill slope");
  assert.ok(f.ci95 && f.ci95[0] < f.mid && f.ci95[1] > f.mid, "the CI brackets the estimate");
  assert.throws(() => S.fit4PL([1, 2, 3], [1, 2, 3]), /at least four/);
});

test("pairwise comparisons are corrected across the whole set", () => {
  const out = S.pairwise([g1, g2, g3]);
  assert.strictEqual(out.length, 3);
  out.forEach((o) => assert.ok(o.padj >= o.p, "adjusted p is never smaller than raw p"));
  const raw = S.pairwise([g1, g2, g3], { correction: "none" });
  raw.forEach((o) => assert.strictEqual(o.padj, o.p));
});

/* Michaelis-Menten. The expected values come from scipy.optimize.curve_fit on the same points,
   standard errors included — those are sqrt(diag(cov)) there, and the same quantity here. */
test("Michaelis-Menten fit matches scipy.optimize.curve_fit, standard errors included", () => {
  const s = [0.5, 1, 2, 5, 10, 20, 50, 100];
  const f = S.fitMM(s, [8.4, 18.1, 27.0, 52.3, 64.1, 83.7, 88.2, 99.0]);
  close(f.vmax, 101.52498351303667, 1e-4, "Vmax");
  close(f.km, 5.131689916330986, 1e-4, "Km");
  close(f.seVmax, 2.3659845159051004, 1e-3, "SE of Vmax");
  close(f.seKm, 0.45880281331049417, 1e-3, "SE of Km");
  close(f.r2, 0.9941854107024842, 1e-7, "r²"); // Nelder-Mead stops a little short of scipy's least-squares optimum
  assert.strictEqual(f.df, 6);
  assert.ok(f.ci95Km[0] < f.km && f.ci95Km[1] > f.km, "the CI brackets Km");
});

test("Michaelis-Menten fit holds up when the points sit far below or far above Km", () => {
  // Nothing past 3.2 against a Km of 1.43: the plateau is never reached, which is where a
  // double-reciprocal line is at its worst and the curve fit still has to behave.
  const low = S.fitMM([0.2, 0.4, 0.8, 1.6, 3.2], [11.2, 20.5, 33.1, 48.9, 64.0]);
  close(low.vmax, 92.55459827289993, 1e-3, "Vmax from points below Km");
  close(low.km, 1.4285700474719667, 1e-4, "Km from points below Km");
  const wide = S.fitMM([1, 3, 10, 30, 100, 300, 1000], [24, 56, 120, 172, 196, 205, 210]);
  close(wide.vmax, 211.86077596004665, 1e-3, "Vmax over three decades");
  close(wide.km, 7.744999103102717, 1e-4, "Km over three decades");
});

test("Michaelis-Menten fit says what it cannot do", () => {
  assert.throws(() => S.fitMM([1, 2], [10, 20]), /at least three/);
  assert.throws(() => S.fitMM([1, 2, 3], [0, 0, 0]), /all zero or negative/);
  // A substrate concentration of zero carries no information for the reciprocal and is dropped.
  const f = S.fitMM([0, 0.5, 1, 2, 5, 10, 20, 50, 100], [0, 9.09, 16.67, 28.57, 50, 66.67, 80, 90.91, 95.24]);
  assert.strictEqual(f.n, 8);
  close(f.vmax, 100.0014, 1e-2, "Vmax ignoring the zero point");
});

test("a fitted curve can be read in both directions", () => {
  const f = S.fitMM([0.5, 1, 2, 5, 10, 20, 50, 100], [9.09, 16.67, 28.57, 50.0, 66.67, 80.0, 90.91, 95.24]);
  close(f.predict(f.km), f.vmax / 2, 1e-6, "the rate at Km is half of Vmax");
  close(f.substrateFor(f.vmax / 2), f.km, 1e-6, "the substrate giving half of Vmax is Km");
  assert.ok(isNaN(f.substrateFor(f.vmax * 1.5)), "no substrate gives a rate above Vmax");
});

/* Benjamini-Hochberg. Expected values from scipy.stats.false_discovery_control(method="bh"),
   which is also what p.adjust(method = "BH") gives in R. */
test("Benjamini-Hochberg matches scipy, ties and all", () => {
  const ordinary = [0.001, 0.008, 0.039, 0.041, 0.042, 0.06, 0.074, 0.205, 0.212, 0.216, 0.222, 0.45, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
  const want = [0.018, 0.072, 0.1512, 0.1512, 0.1512, 0.18, 0.1902857142857143, 0.3632727272727273,
    0.3632727272727273, 0.3632727272727273, 0.3632727272727273, 0.675, 0.6923076923076923,
    0.7714285714285715, 0.84, 0.9, 0.9529411764705882, 1.0];
  S.benjaminiHochberg(ordinary).forEach((v, i) => close(v, want[i], 1e-12, "p " + ordinary[i]));

  // Equal p values must come out equal, and the sweep must never let the list fall as p rises.
  const ties = S.benjaminiHochberg([0.01, 0.01, 0.01, 0.04, 0.04, 0.2, 0.2, 0.9]);
  [0.02666666666666667, 0.02666666666666667, 0.02666666666666667, 0.064, 0.064,
    0.22857142857142856, 0.22857142857142856, 0.9].forEach((w, i) => close(ties[i], w, 1e-12, "tie " + i));
  for (let i = 1; i < ties.length; i++) assert.ok(ties[i] >= ties[i - 1] - 1e-15, "never falls");

  assert.deepStrictEqual(S.benjaminiHochberg([]), []);
  assert.deepStrictEqual(S.benjaminiHochberg([1, 1, 1]), [1, 1, 1]);
});

test("Benjamini-Hochberg is kinder than Holm, which is the point of it", () => {
  const ps = [0.001, 0.008, 0.039, 0.041, 0.042, 0.06];
  const bh = S.benjaminiHochberg(ps), hb = S.holm(ps);
  for (let i = 0; i < ps.length; i++) assert.ok(bh[i] <= hb[i] + 1e-12, "BH never exceeds Holm");
  // Ten real effects among a hundred tests is the case the two were built for: Holm, guarding
  // against a single false positive anywhere, gives up all ten; BH, accepting a known share of
  // the hits being wrong, keeps them. Which is why a gene list uses this one.
  const many = [...Array(10).fill(0.004), ...Array(90).fill(0.5)];
  assert.strictEqual(S.benjaminiHochberg(many).filter((p) => p < 0.05).length, 10);
  assert.strictEqual(S.holm(many).filter((p) => p < 0.05).length, 0);
});

/* PCA. Expected values from numpy.linalg.eigh on the same centred Gram matrix. */
test("PCA matches numpy on the variance each component carries", () => {
  const rows = [[1, 2, 3], [4, 5, 7], [2, 1, 0.5], [8, 8, 9.5]];
  const r = S.pca(rows, { components: 2 });
  close(r.components[0].explained, 95.9105719006516, 1e-10, "PC1 share");
  close(r.components[1].explained, 4.089428099348409, 1e-10, "PC2 share");
  assert.strictEqual(r.samples, 3);
  assert.strictEqual(r.features, 4);
  close(r.components[0].explained + r.components[1].explained, 100, 1e-9, "three samples have two components");
  // Distances in the plot are distances in the data.
  const d = Math.hypot(r.points[0][0] - r.points[2][0], r.points[0][1] - r.points[2][1]);
  const centred = rows.map((x) => { const m = S.mean(x); return x.map((v) => v - m); });
  const real = Math.sqrt(centred.reduce((t, f) => t + (f[0] - f[2]) ** 2, 0));
  close(d, real, 1e-8, "the distance between two samples survives the projection");
});

test("the same data always draws the same way round", () => {
  const rows = [[1, 2, 3, 4], [2, 1, 5, 3], [5, 3, 1, 2]];
  const a = S.pca(rows), b = S.pca(rows.map((r) => r.slice()));
  assert.deepStrictEqual(a.points, b.points);
  for (const c of a.components) {
    let big = 0;
    c.loadings.forEach((v, i) => { if (Math.abs(v) > Math.abs(c.loadings[big])) big = i; });
    assert.ok(c.loadings[big] > 0, "the largest loading of each component is positive");
  }
});

test("Jacobi finds what we already know the answer to", () => {
  const e = S.jacobiEigen([[2, 0, 0], [0, 3, 4], [0, 4, 9]]);          // eigenvalues 11, 2, 1
  close(e[0].value, 11, 1e-12, "largest");
  close(e[1].value, 2, 1e-12, "middle");
  close(e[2].value, 1, 1e-12, "smallest");
  // Av = λv for each pair
  for (const { value, vector } of e) {
    const A = [[2, 0, 0], [0, 3, 4], [0, 4, 9]];
    const Av = A.map((row) => row.reduce((t, x, j) => t + x * vector[j], 0));
    Av.forEach((v, i) => close(v, value * vector[i], 1e-10, "Av = λv"));
  }
});

test("PCA says what it cannot do", () => {
  assert.throws(() => S.pca([]), /at least one feature/);
  assert.throws(() => S.pca([[1]]), /at least two samples/);
  assert.throws(() => S.pca([[1, 2, 3], [1, 2]]), /value for every sample/);
});
