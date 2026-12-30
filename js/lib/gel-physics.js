/*
 * Xook - how far a band runs: the migration model behind the gel simulator.
 *
 * Both agarose and SDS-PAGE separate on the logarithm of size, and both have a practical window
 * outside which everything piles up at the well or runs with the dye front. That window is what the
 * gel percentage sets, and it is the one number a bench actually chooses, so the model is built the
 * other way round from most: the published resolving range of each percentage is the input, and the
 * curve is fitted to it.
 *
 * For a gel of range lo..hi, relative mobility is
 *
 *     Rf(size) = 1 / (1 + (size / half)^k)
 *
 * with k and half chosen so that Rf(lo) = 0.9 and Rf(hi) = 0.1 - the ends of the window are where a
 * band is nearly at the dye front and barely out of the well. It is smooth, strictly decreasing in
 * size, and it keeps behaving outside the window the way a real gel does: huge fragments compress
 * against the well, tiny ones run off the end.
 *
 * Rf is a fraction of how far the tracking dye has travelled, so the clock and the voltage only move
 * the front, and the bands follow it. That is also why a short run shows nothing: the dye has not
 * carried the pattern far enough down the gel to separate anything.
 *
 * This is a teaching model, not a prediction: it is right about order, spacing and what will go
 * wrong, not about millimetres.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // Published resolving ranges, in bp. Linear interpolation on log10 between the listed percentages.
  const AGAROSE = [
    [0.5, 1000, 30000], [0.75, 700, 15000], [1.0, 500, 10000], [1.25, 300, 7000],
    [1.5, 200, 4000], [2.0, 50, 2000], [2.5, 25, 1500], [3.0, 10, 1000],
  ];
  // Resolving ranges in kDa for Tris-glycine SDS-PAGE. The gradient gel is listed as its own entry.
  const PAGE = [
    [6, 50, 250], [8, 30, 200], [10, 20, 150], [12, 10, 100], [15, 5, 60], [18, 3, 40],
  ];
  const GRADIENT = { label: "4–20% gradient", lo: 5, hi: 250 };

  // How long the gel is, from the well to the end, in centimetres: a standard mini gel.
  const GEL_CM = { dna: 8, protein: 7.5 };
  // Two bands closer together than this are one band to the eye.
  const RESOLVE_CM = 0.15;
  // Two bands in one lane closer than this (2.5 mm) are too close to call clearly by eye.
  const MIN_SEPARATION_CM = 0.25;
  // Colours of the dark gel picture. Every text colour clears 4.5:1 against both backgrounds (WCAG AA).
  const PALETTE = { page: "#0e1013", gel: "#15181c", text: "#cfd3d8", textStrong: "#e6e9ec",
    textMuted: "#aeb4ba", dye: "#9db8f5" };
  // Per band, in a standard well. Past this a band smears into the lanes beside and below it.
  const OVERLOAD = { dna: 100, protein: 3 };          // ng of DNA, µg of protein

  const log10 = (x) => Math.log(x) / Math.LN10;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

  /** The resolving window of this gel, interpolated between the published percentages. */
  function window_(mode, percent) {
    if (mode === "protein" && percent === "gradient") return { lo: GRADIENT.lo, hi: GRADIENT.hi };
    const table = mode === "protein" ? PAGE : AGAROSE;
    const p = clamp(Number(percent), table[0][0], table[table.length - 1][0]);
    for (let i = 0; i < table.length - 1; i++) {
      const [p0, lo0, hi0] = table[i], [p1, lo1, hi1] = table[i + 1];
      if (p >= p0 && p <= p1) {
        const f = p1 === p0 ? 0 : (p - p0) / (p1 - p0);
        return {
          lo: Math.pow(10, log10(lo0) + f * (log10(lo1) - log10(lo0))),
          hi: Math.pow(10, log10(hi0) + f * (log10(hi1) - log10(hi0))),
        };
      }
    }
    const last = table[table.length - 1];
    return { lo: last[1], hi: last[2] };
  }

  /**
   * Relative mobility: 0 at the well, 1 at the dye front.
   *
   * Strictly decreasing in size, for any gel, which is the one property the whole picture rests on.
   */
  function rf(size, mode, percent) {
    const n = Number(size);
    if (!(n > 0)) return NaN;
    const { lo, hi } = window_(mode, percent);
    // Rf(lo) = 0.9 and Rf(hi) = 0.1 give both constants: (hi/lo)^k = 81.
    const k = Math.log(81) / Math.log(hi / lo);
    const half = hi * Math.pow(9, -1 / k);
    return 1 / (1 + Math.pow(n / half, k));
  }

  /**
   * How far the tracking dye has run, in centimetres.
   *
   * Proportional to volts and to time, and slower in a denser gel. Calibrated so that the textbook
   * run - 100 V for 30 min on a 1% agarose gel - puts the front about 4.5 cm down, which is where it
   * is on the bench.
   */
  function frontCm(volts, minutes, mode, percent) {
    const v = Math.max(0, Number(volts)), t = Math.max(0, Number(minutes));
    const p = percent === "gradient" ? 10 : Number(percent);
    const drag = mode === "protein" ? 0.55 + 0.045 * p : 0.75 + 0.25 * p;
    const rate = (mode === "protein" ? 0.0011 : 0.0015) / drag;
    return v * t * rate;
  }

  /**
   * Where every band in a lane ends up.
   *
   * Returns one entry per band with its distance from the well in cm, whether it is still on the
   * gel, and the dye front it was measured against. A band past the end of the gel is reported, not
   * dropped: running the product off the bottom is the mistake the simulator exists to show.
   */
  function lane(sizes, opts) {
    const o = opts || {};
    const mode = o.mode === "protein" ? "protein" : "dna";
    const gel = GEL_CM[mode];
    const front = frontCm(o.volts, o.minutes, mode, o.percent);
    return (sizes || []).map((entry) => {
      const size = typeof entry === "object" ? entry.size : entry;
      const value = rf(size, mode, o.percent);
      const cm = value * front;
      return {
        size: Number(size),
        amount: typeof entry === "object" && entry.amount !== undefined ? entry.amount : null,
        label: typeof entry === "object" ? entry.label : undefined,
        colour: typeof entry === "object" ? entry.colour : undefined,
        rf: value,
        cm,
        onGel: cm <= gel,
      };
    });
  }

  /**
   * What is about to go wrong with this gel.
   *
   * Only things the run itself causes: bands that will not be told apart, product carried off the
   * end, a lane overloaded into a smear, and a run too short to have separated anything yet.
   */
  function problems(lanes, opts) {
    const o = opts || {};
    const mode = o.mode === "protein" ? "protein" : "dna";
    const gel = GEL_CM[mode];
    const unit = mode === "protein" ? "kDa" : "bp";
    const out = [];
    const front = frontCm(o.volts, o.minutes, mode, o.percent);

    if (front < 1) {
      out.push({ level: "err", text: "The dye front has only moved " + front.toFixed(1)
        + " cm. Nothing is separated yet - give it longer, or raise the voltage." });
    } else if (front > gel) {
      out.push({ level: "err", text: "The dye front ran off the end of the gel at about "
        + Math.round((gel / front) * o.minutes) + " min. Anything smaller than the dye is gone." });
    }

    for (const l of lanes || []) {
      const bands = (l.bands || []).filter((b) => isFinite(b.cm));
      const off = bands.filter((b) => !b.onGel);
      if (off.length) {
        out.push({ level: "err", text: l.name + ": " + off.map((b) => b.size + " " + unit).join(", ")
          + (off.length === 1 ? " has" : " have") + " run off the bottom of the gel." });
      }
      // A ladder is compressed at both ends by design - that is what the unused half of it is for -
      // so only the lanes someone loaded are checked for bands too close to tell apart.
      if (l.ladder) continue;
      // Order by distance so neighbours are compared, whatever order they were typed in.
      const on = bands.filter((b) => b.onGel).slice().sort((a, b) => a.cm - b.cm);
      for (let i = 1; i < on.length; i++) {
        const gap = on[i].cm - on[i - 1].cm;
        if (gap < RESOLVE_CM) {
          out.push({ text: l.name + ": " + on[i - 1].size + " and " + on[i].size + " " + unit
            + " are " + (gap * 10).toFixed(1) + " mm apart and will read as one band. "
            + (mode === "protein" ? "A different percentage, or a gradient gel, separates them."
              : "A higher percentage of agarose separates them.") });
        }
      }
      const heavy = bands.filter((b) => b.amount !== null && b.amount > OVERLOAD[mode]);
      if (heavy.length) {
        out.push({ text: l.name + ": " + heavy.map((b) => b.size + " " + unit).join(", ")
          + " above " + OVERLOAD[mode] + (mode === "protein" ? " µg" : " ng")
          + " in one band. It will trail and bow rather than run as a line." });
      }
    }
    return out;
  }

  /**
   * Pairs of bands in one loaded lane that sit closer than minCm (default 2.5 mm) on the gel.
   *
   * Ladder lanes are skipped (they compress at the ends by design). Bands off the gel are ignored.
   * Returns { lane, a, b, gapCm } with a the smaller fragment (further down the gel).
   */
  function closePairs(lanes, minCm) {
    const limit = minCm === undefined ? MIN_SEPARATION_CM : minCm;
    const out = [];
    for (const l of lanes || []) {
      if (l.ladder) continue;
      const on = (l.bands || []).filter((b) => isFinite(b.cm) && b.onGel).slice().sort((x, y) => x.cm - y.cm);
      for (let i = 1; i < on.length; i++) {
        const gapCm = on[i].cm - on[i - 1].cm;
        if (gapCm < limit) out.push({ lane: l.name, a: on[i], b: on[i - 1], gapCm });
      }
    }
    return out;
  }

  /**
   * Commercial ladders, by the sizes and reference bands their suppliers publish.
   *
   * Prestained protein ladders are coloured, and the colours are how a gel is read at a glance, so
   * they are kept: the reference bands of each ladder are drawn in their own colour.
   */
  const LADDERS = {
    dna: {
      "1kb-plus": { label: "1 kb Plus DNA Ladder",
        sizes: [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1200, 1500, 2000, 3000, 4000, 5000, 6000, 8000, 10000],
        bright: [1000, 3000] },
      "1kb": { label: "1 kb DNA Ladder",
        sizes: [500, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 8000, 10000], bright: [3000] },
      "100bp": { label: "100 bp DNA Ladder",
        sizes: [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1200, 1517], bright: [500, 1000] },
    },
    protein: {
      pageruler: { label: "PageRuler Plus (10–250 kDa)",
        sizes: [10, 15, 25, 35, 55, 70, 100, 130, 250],
        colours: { 10: "#2fa84f", 25: "#e8821a", 70: "#e8821a" }, base: "#3f7fd6" },
      "precision-plus": { label: "Precision Plus Dual Color (10–250 kDa)",
        sizes: [10, 15, 20, 25, 37, 50, 75, 100, 150, 250],
        colours: { 25: "#e2518b", 75: "#e2518b" }, base: "#3f7fd6", bright: [25, 50, 75] },
    },
  };

  /** "5400, 1200" or "5400 1200" - the way fragment sizes are written down. */
  function parseSizes(text) {
    return String(text || "").split(/[\s,;]+/).map(Number).filter((n) => n > 0 && isFinite(n));
  }

  XK.gelPhysics = { AGAROSE, PAGE, GRADIENT, GEL_CM, RESOLVE_CM, OVERLOAD,
    MIN_SEPARATION_CM, PALETTE, closePairs,
    window: window_, rf, frontCm, lane, problems, LADDERS, parseSizes };
})(typeof globalThis !== "undefined" ? globalThis : this);
