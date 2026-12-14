/* The equations behind the biochemistry sandbox, kept apart from the drawing so they can be tested.
 *
 * Every function here is pure and takes SI-ish units stated in its own comment. Nothing clamps a
 * parameter silently: a caller that asks for something physically impossible gets NaN or Infinity
 * and is expected to say so, rather than being handed a plausible number.
 */
(function (root) {
  "use strict";
  const LK = (root.LK = root.LK || {});

  /* ---------------- 1. Hill ---------------- */

  /** Fractional occupancy at ligand L, dissociation constant Kd, Hill coefficient n. */
  function hill(L, n, Kd) {
    if (!(L >= 0) || !(Kd > 0) || !(n > 0)) return NaN;
    const a = Math.pow(L, n), b = Math.pow(Kd, n);
    return a / (b + a);
  }

  /**
   * The ligand concentration giving a chosen occupancy.
   *
   * Inverting the Hill equation: L = Kd (f/(1-f))^(1/n). The ratio EC90/EC10 is 81^(1/n), which is
   * why cooperativity is described as sharpening the response - at n = 1 the window spans about two
   * orders of magnitude, at n = 4 about half of one.
   */
  function ecFraction(f, n, Kd) {
    if (!(f > 0 && f < 1) || !(Kd > 0) || !(n > 0)) return NaN;
    return Kd * Math.pow(f / (1 - f), 1 / n);
  }

  /* ---------------- 2. PCR ---------------- */

  /** Ideal exponential amplification: copies after n cycles at efficiency E (0-1). */
  function pcrIdeal(n, N0, E) {
    if (!(N0 > 0) || !(n >= 0) || !(E >= 0)) return NaN;
    return N0 * Math.pow(1 + E, n);
  }

  /** The same reaction once it runs out of something: logistic approach to a plateau. */
  function pcrLogistic(n, N0, Nmax, r) {
    if (!(N0 > 0) || !(Nmax > 0) || !(n >= 0)) return NaN;
    return Nmax / (1 + (Nmax / N0 - 1) * Math.exp(-r * n));
  }

  /** The cycle at which a curve crosses a threshold, interpolated between whole cycles. */
  function cycleAtThreshold(threshold, N0, E) {
    if (!(threshold > 0) || !(N0 > 0) || !(E > 0)) return NaN;
    if (threshold <= N0) return 0;
    return Math.log(threshold / N0) / Math.log(1 + E);
  }

  /**
   * The cycle difference between two starting amounts.
   *
   * At perfect efficiency a tenfold difference in template is log2(10) = 3.32 cycles, which is where
   * the familiar -3.32 slope of a standard curve comes from. Below perfect efficiency the same
   * tenfold difference costs more cycles, not fewer.
   */
  function deltaCt(N0a, N0b, E) {
    if (!(N0a > 0) || !(N0b > 0) || !(E > 0)) return NaN;
    return Math.log(N0b / N0a) / Math.log(1 + E);
  }

  /* ---------------- 3. Polyprotic titration ---------------- */

  /** Tris moves with temperature far more than most buffers: about -0.028 pH per degree. */
  const TRIS_DPK_DT = -0.028;

  const SYSTEMS = {
    phosphate: { label: "Phosphate", pKa: [2.15, 7.20, 12.35], dpKdT: 0 },
    histidine: { label: "Histidine", pKa: [1.80, 6.04, 9.33], dpKdT: 0 },
    tris: { label: "Tris", pKa: [8.06], dpKdT: TRIS_DPK_DT },
    acetate: { label: "Acetate", pKa: [4.76], dpKdT: 0 },
  };

  /** A system's pKa values at a given temperature. */
  function pKaAt(system, tempC) {
    const sys = SYSTEMS[system] || SYSTEMS.phosphate;
    const shift = (sys.dpKdT || 0) * ((tempC === undefined ? 25 : tempC) - 25);
    return sys.pKa.map((p) => p + shift);
  }

  /**
   * Equivalents of strong base per mole of acid needed to reach a given pH.
   *
   * From the charge balance, which is the only equation that holds everywhere on the curve:
   *   b = sum(i * alpha_i) + ([OH-] - [H+]) / C
   * where alpha_i is the fraction of the acid carrying i dissociations. Written this way the curve
   * is explicit in pH, so no iteration is needed to draw it - and the inverse, pH at a given b, is
   * then a bisection on a function known to be monotonic.
   */
  function equivalentsAtPH(pH, pKa, C) {
    const H = Math.pow(10, -pH), OH = Math.pow(10, -(14 - pH));
    const Ka = pKa.map((p) => Math.pow(10, -p));
    const n = Ka.length;
    let denom = 0, numer = 0, prod = 1;
    const terms = [];
    for (let i = 0; i <= n; i++) {
      if (i > 0) prod *= Ka[i - 1];
      terms.push(prod * Math.pow(H, n - i));
    }
    for (let i = 0; i <= n; i++) { denom += terms[i]; numer += i * terms[i]; }
    const bound = numer / denom;
    return bound + (OH - H) / C;
  }

  /** pH after adding b equivalents of strong base per mole of acid, by bisection. */
  function pHAtEquivalents(b, pKa, C) {
    let lo = -1, hi = 15;
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      if (equivalentsAtPH(mid, pKa, C) < b) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  /**
   * Van Slyke buffer capacity at a pH: how much strong base it takes to move the pH by one.
   *
   * Differentiated numerically from the explicit curve above, which is cheaper and better behaved
   * than the closed form once there is more than one pKa.
   */
  function bufferCapacity(pH, pKa, C) {
    const d = 1e-4;
    return C * (equivalentsAtPH(pH + d, pKa, C) - equivalentsAtPH(pH - d, pKa, C)) / (2 * d);
  }

  /* ---------------- 4. FRET ---------------- */

  /** Transfer efficiency at separation r for a pair with Forster radius R0, same units. */
  function fret(r, R0) {
    if (!(r >= 0) || !(R0 > 0)) return NaN;
    if (r === 0) return 1;
    return 1 / (1 + Math.pow(r / R0, 6));
  }

  /** The separation giving a chosen efficiency: the inverse of the above. */
  function fretDistance(E, R0) {
    if (!(E > 0 && E < 1) || !(R0 > 0)) return NaN;
    return R0 * Math.pow(1 / E - 1, 1 / 6);
  }

  const DYE_PAIRS = [
    { id: "cfp-yfp", label: "CFP - YFP", R0: 4.9 },
    { id: "cy3-cy5", label: "Cy3 - Cy5", R0: 5.4 },
    { id: "egfp-mcherry", label: "EGFP - mCherry", R0: 5.1 },
    { id: "custom", label: "Custom", R0: null },
  ];

  /* ---------------- 5. Chromatography ---------------- */

  /** One Gaussian peak. */
  function gaussian(x, amplitude, mu, sigma) {
    if (!(sigma > 0)) return NaN;
    const z = (x - mu) / sigma;
    return amplitude * Math.exp(-(z * z) / 2);
  }

  /**
   * Resolution between two peaks.
   *
   * Rs = 2(t2 - t1) / (w1 + w2) with baseline widths w = 4 sigma, so Rs = dt / (2(s1 + s2)).
   * 1.5 is baseline separation; 1.0 leaves about 2% of each peak under the other; below about 0.8
   * the smaller of two unequal peaks stops being a peak at all and becomes a shoulder.
   */
  function resolution(dt, sigma1, sigma2) {
    if (!(sigma1 > 0) || !(sigma2 > 0)) return NaN;
    return Math.abs(dt) / (2 * (sigma1 + sigma2));
  }

  LK.biochem = { hill, ecFraction, pcrIdeal, pcrLogistic, cycleAtThreshold, deltaCt,
    SYSTEMS, pKaAt, equivalentsAtPH, pHAtEquivalents, bufferCapacity, TRIS_DPK_DT,
    fret, fretDistance, DYE_PAIRS, gaussian, resolution };
})(typeof globalThis !== "undefined" ? globalThis : this);
