/*
 * Xook - SPRI magnetic bead cleanup and size selection: the volumes, a size-retention model and the
 * automation step list.
 *
 * Volumes are exact arithmetic. A bead ratio is bead volume divided by the ORIGINAL sample volume
 * (0.8X of 50 uL is 40 uL), and in a double-sided selection both ratios are counted against that same
 * original volume (the convention of the SPRIselect and AMPure XP instructions):
 *   - right-side cut (first, lower ratio): large fragments bind and are discarded with the beads; the
 *     supernatant, volume V x (1 + right ratio), is kept;
 *   - left-side cut (second, higher ratio): beads are added to that supernatant up to the cumulative
 *     ratio, so the second addition is V x (left ratio - right ratio); the fragments that bind now are
 *     kept and the small ones stay in the supernatant that is discarded.
 *
 * The retention curve and the recovery are NOT exact. The size at which half of the fragments bind is
 * modelled as L50(R) = L50_AT_1X x R^-L50_EXPONENT, a smooth power law drawn through the commonly quoted
 * cut-offs of a PEG / NaCl bead (about 190 bp at 1.0X, a few hundred bp at 0.8X, near 50 bp at 1.8X), and
 * the transition around it is a logistic in ln(size). Real cut-offs move with the bead lot, the PEG and
 * salt content of the buffer, the DNA concentration and the temperature. Use it to choose a starting
 * ratio and check the result on a Bioanalyzer, TapeStation or gel.
 *
 * No DOM and no dependencies, so the whole module is tested in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const L50_AT_1X = 190;        // bp at which half of the fragments bind at a 1.0X ratio
  const L50_EXPONENT = 2.2;     // how fast the cut-off size falls as the ratio rises
  const STEEPNESS = 4;          // sharpness of the binding transition, per ln(size)
  const MAX_RECOVERY = 0.9;     // binding plus elution recovery of fragments well above the cut-off
  const MIN_BP = 50, MAX_BP = 10000;
  const GRID = 241;
  const DIMER_BP = 80;
  const SCHEMA = "xook.bead-cleanup-steps/1";

  const fmt = (v) => (typeof v === "number" && isFinite(v) ? String(+v.toPrecision(5)) : "");
  const l50 = (ratio) => L50_AT_1X * Math.pow(ratio, -L50_EXPONENT);
  /** Fraction of fragments of this size that bind at this cumulative ratio (before the recovery loss). */
  const binds = (bp, ratio) => 1 / (1 + Math.pow(l50(ratio) / bp, STEEPNESS));

  /**
   * Volumes for one run. o: {mode: "single" | "double", sampleUl, samples, overagePct, ratio (single),
   * rightRatio, leftRatio (double), washUl, washes, elutionUl}. Returns {errors} or the plan.
   */
  function plan(o) {
    const errors = [];
    const mode = o.mode === "double" ? "double" : "single";
    const V = +o.sampleUl, n = Math.floor(+o.samples), over = +o.overagePct, washUl = +o.washUl, washes = Math.floor(+o.washes), elute = +o.elutionUl;
    if (!(V > 0)) errors.push("Enter the sample volume in \u00b5L.");
    if (!(n >= 1 && n <= 384)) errors.push("The number of samples has to be a whole number from 1 to 384.");
    if (!(over >= 0 && over <= 100)) errors.push("The overage has to be between 0 and 100%.");
    if (!(washUl >= 0)) errors.push("The ethanol wash volume cannot be negative.");
    if (!(washes >= 0 && washes <= 5)) errors.push("Use 0 to 5 ethanol washes.");
    if (!(elute > 0)) errors.push("Enter the elution volume in \u00b5L.");
    let ratios;
    if (mode === "single") {
      const r = +o.ratio;
      if (!(r >= 0.1 && r <= 3)) errors.push("The bead ratio has to be between 0.1X and 3.0X.");
      ratios = [r];
    } else {
      const a = +o.rightRatio, b = +o.leftRatio;
      if (!(a >= 0.1 && a <= 3) || !(b >= 0.1 && b <= 3)) errors.push("Both bead ratios have to be between 0.1X and 3.0X.");
      else if (!(b > a)) errors.push("The left-side (second, cumulative) ratio has to be higher than the right-side (first) ratio.");
      ratios = [a, b];
    }
    if (errors.length) return { errors };

    const mult = n * (1 + over / 100);
    const out = { errors: [], mode, sampleUl: V, samples: n, overagePct: over, ratios, washUl, washes, elutionUl: elute, multiplier: mult };
    if (mode === "single") {
      out.bead1Ul = ratios[0] * V;
      out.bead2Ul = 0;
      out.totalBeadUl = out.bead1Ul;
      out.mixUl = V + out.bead1Ul;
      out.supernatantUl = 0;
    } else {
      out.bead1Ul = ratios[0] * V;
      out.supernatantUl = V + out.bead1Ul;
      out.bead2Ul = (ratios[1] - ratios[0]) * V;
      out.totalBeadUl = ratios[1] * V;
      out.mixUl = out.supernatantUl + out.bead2Ul;
    }
    out.ethanolPerSampleUl = washUl * washes;
    out.master = { beadUl: out.totalBeadUl * mult, bead1Ul: out.bead1Ul * mult, bead2Ul: out.bead2Ul * mult,
      ethanolUl: out.ethanolPerSampleUl * mult, elutionUl: elute * mult };
    out.elutedTransferUl = Math.max(0, elute - Math.min(2, elute * 0.2));
    out.warnings = [];
    if (out.bead1Ul < 5) out.warnings.push("The first bead addition is " + fmt(out.bead1Ul) + " \u00b5L: below about 5 \u00b5L a pipette is too inaccurate for beads. Scale up the sample or use a master batch.");
    if (mode === "double" && out.bead2Ul > 0 && out.bead2Ul < 5) out.warnings.push("The second bead addition is " + fmt(out.bead2Ul) + " \u00b5L, which is too small to pipette accurately.");
    if (out.mixUl > 200 && out.mixUl <= 1500) out.warnings.push("The bead and sample mix is " + fmt(out.mixUl) + " \u00b5L, which does not fit a 96-well PCR plate (about 200 \u00b5L): use tubes or a deep-well plate.");
    if (out.mixUl > 1500) out.warnings.push("The bead and sample mix is " + fmt(out.mixUl) + " \u00b5L, which is more than a 1.5 mL tube holds.");
    if (washUl > 0 && washUl < out.mixUl / 2 && washUl < 100) out.warnings.push("A " + fmt(washUl) + " \u00b5L wash may not cover the bead pellet on the magnet; 150\u2013200 \u00b5L is usual.");
    return out;
  }

  /**
   * The modelled size distribution before and after the cleanup, on a log size axis.
   * o: {mode, ratio | rightRatio + leftRatio, peakBp, spread (fold, >1), dimerPct}.
   * Returns {grid: [{bp, input, retained}], recovery: {main, dimer, overall}, cutoffs}. Heights are
   * relative fluorescence (area of the input = 1 per ln unit), and drawing scales them together.
   */
  function simulate(o) {
    const mode = o.mode === "double" ? "double" : "single";
    const peak = Math.min(MAX_BP, Math.max(MIN_BP, +o.peakBp || 400));
    const sigma = Math.log(Math.max(1.05, +o.spread || 1.5));
    const dimer = Math.min(0.9, Math.max(0, (+o.dimerPct || 0) / 100));
    const dimerSigma = Math.log(1.08);
    const retained = (bp) => {
      if (mode === "single") return MAX_RECOVERY * binds(bp, +o.ratio);
      return MAX_RECOVERY * (1 - binds(bp, +o.rightRatio)) * binds(bp, +o.leftRatio);
    };
    const gauss = (x, mu, s) => Math.exp(-0.5 * Math.pow((x - mu) / s, 2)) / (s * Math.sqrt(2 * Math.PI));
    const lo = Math.log(MIN_BP), hi = Math.log(MAX_BP), step = (hi - lo) / (GRID - 1);
    const grid = [];
    let mainTot = 0, mainKept = 0, dimTot = 0, dimKept = 0;
    for (let i = 0; i < GRID; i++) {
      const x = lo + i * step, bp = Math.exp(x), ret = retained(bp);
      const m = (1 - dimer) * gauss(x, Math.log(peak), sigma), d = dimer * gauss(x, Math.log(DIMER_BP), dimerSigma);
      mainTot += m; mainKept += m * ret; dimTot += d; dimKept += d * ret;
      grid.push({ bp, input: m + d, retained: (m + d) * ret });
    }
    const tot = mainTot + dimTot;
    return { grid, mode, peakBp: peak,
      recovery: { main: mainTot ? mainKept / mainTot : 0, dimer: dimTot ? dimKept / dimTot : 0, overall: tot ? (mainKept + dimKept) / tot : 0 },
      cutoffs: mode === "single" ? { lower: l50(+o.ratio), upper: null } : { lower: l50(+o.leftRatio), upper: l50(+o.rightRatio) } };
  }

  /**
   * The bench / robot step list for a plan. t: {mixCycles, bindMin, magnetMin, washDwellS, dryMin,
   * elutionMin, elutionMagnetMin}. Each step has an action, a plain-English text and the numbers a
   * script needs (volume_uL, duration_s, cycles).
   */
  function steps(p, t) {
    t = Object.assign({ mixCycles: 10, bindMin: 5, magnetMin: 5, washDwellS: 30, dryMin: 5, elutionMin: 2, elutionMagnetMin: 2 }, t || {});
    const list = [];
    const add = (action, text, extra) => list.push(Object.assign({ step: list.length + 1, action, text }, extra || {}));
    const bindAndSettle = (label) => {
      add("mix", "Mix " + label + " by pipetting " + t.mixCycles + " times, or vortex until homogeneous", { cycles: t.mixCycles });
      add("incubate", "Incubate " + t.bindMin + " min at room temperature", { duration_s: t.bindMin * 60 });
      add("magnet_engage", "Place on the magnetic stand for " + t.magnetMin + " min, until the liquid is clear", { duration_s: t.magnetMin * 60 });
    };
    add("prepare", "Bring the beads to room temperature and vortex until fully resuspended");
    if (p.mode === "single") {
      add("add_beads", "Add " + fmt(p.bead1Ul) + " \u00b5L of beads (" + fmt(p.ratios[0]) + "X) to each " + fmt(p.sampleUl) + " \u00b5L sample", { volume_uL: p.bead1Ul, ratio: p.ratios[0] });
      bindAndSettle("sample and beads");
      add("remove_supernatant", "Remove and discard " + fmt(p.mixUl) + " \u00b5L of supernatant; leave the beads on the magnet", { volume_uL: p.mixUl, keep: "beads" });
    } else {
      add("add_beads", "Right-side cut: add " + fmt(p.bead1Ul) + " \u00b5L of beads (" + fmt(p.ratios[0]) + "X) to each " + fmt(p.sampleUl) + " \u00b5L sample", { volume_uL: p.bead1Ul, ratio: p.ratios[0] });
      bindAndSettle("sample and beads");
      add("transfer_supernatant", "Transfer " + fmt(p.supernatantUl) + " \u00b5L of supernatant to a new well or tube and KEEP it; discard the beads (large fragments)", { volume_uL: p.supernatantUl, keep: "supernatant" });
      add("add_beads", "Left-side cut: add " + fmt(p.bead2Ul) + " \u00b5L of beads to the supernatant (" + fmt(p.ratios[1]) + "X in total)", { volume_uL: p.bead2Ul, ratio: p.ratios[1] });
      bindAndSettle("supernatant and beads");
      add("remove_supernatant", "Remove and discard " + fmt(p.mixUl) + " \u00b5L of supernatant (small fragments); leave the beads on the magnet", { volume_uL: p.mixUl, keep: "beads" });
    }
    for (let i = 1; i <= p.washes; i++) {
      add("add_ethanol", "Wash " + i + " of " + p.washes + ": add " + fmt(p.washUl) + " \u00b5L of fresh 80% ethanol without disturbing the beads", { volume_uL: p.washUl });
      add("incubate", "Wait " + t.washDwellS + " s on the magnet", { duration_s: t.washDwellS });
      add("remove_ethanol", "Remove and discard the ethanol", { volume_uL: p.washUl });
    }
    add("remove_residual", "Remove the last traces of ethanol with a small-volume tip");
    add("air_dry", "Air-dry the beads for " + t.dryMin + " min on the magnet. Stop when the pellet turns matte; cracks mean it is over-dried", { duration_s: t.dryMin * 60 });
    add("magnet_release", "Take the sample off the magnet");
    add("add_elution", "Add " + fmt(p.elutionUl) + " \u00b5L of elution buffer or water and resuspend fully", { volume_uL: p.elutionUl });
    add("incubate", "Incubate " + t.elutionMin + " min at room temperature", { duration_s: t.elutionMin * 60 });
    add("magnet_engage", "Place on the magnetic stand for " + t.elutionMagnetMin + " min until clear", { duration_s: t.elutionMagnetMin * 60 });
    add("transfer_eluate", "Transfer " + fmt(p.elutedTransferUl) + " \u00b5L of eluate to a clean tube or plate and KEEP it", { volume_uL: p.elutedTransferUl, keep: "eluate" });
    return list;
  }

  /** The step list as JSON text: the settings, the volumes and the ordered steps. */
  function toJson(p, stepList, t, meta) {
    return JSON.stringify({
      schema: SCHEMA,
      generator: "Xook SPRI bead cleanup simulator" + (meta && meta.version ? " " + meta.version : ""),
      mode: p.mode === "double" ? "double-sided size selection" : "single-sided cleanup",
      ratios: p.mode === "double" ? { right_side: p.ratios[0], left_side_cumulative: p.ratios[1] } : { single: p.ratios[0] },
      sample_volume_uL: p.sampleUl,
      samples: p.samples,
      overage_pct: p.overagePct,
      per_sample_uL: { bead_first: p.bead1Ul, bead_second: p.bead2Ul, bead_total: p.totalBeadUl, supernatant_transfer: p.supernatantUl || null,
        ethanol: p.ethanolPerSampleUl, elution: p.elutionUl },
      master_batch_uL: { beads: p.master.beadUl, ethanol_80pct: p.master.ethanolUl, elution_buffer: p.master.elutionUl },
      timing: t,
      steps: stepList,
    }, null, 2) + "\n";
  }

  XK.beadCleanup = { L50_AT_1X, L50_EXPONENT, STEEPNESS, MAX_RECOVERY, MIN_BP, MAX_BP, DIMER_BP, SCHEMA, l50, binds, plan, simulate, steps, toJson, fmt };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.beadCleanup;
})(typeof globalThis !== "undefined" ? globalThis : this);
