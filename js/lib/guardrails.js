/*
 * Xook - bench guardrails: plain checks that say when an input leaves the range a bench protocol can
 * honour. Each check returns a note {id, text} or null; a note is advice, never a block, and the tool
 * decides where to show it (XK.benchAlerts or a hint line). Limits are the usual working ranges, not
 * a vendor's specification: a pipette's own datasheet wins.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const LIMITS = { minPipetteUl: 0.5, taBelowTm: 8, spriMin: 0.4, spriMax: 2.5 };
  const note = (id, text) => ({ id, text });
  const f = (v) => String(+Number(v).toPrecision(4));

  /** A transfer volume (uL) below the accuracy of a standard micropipette. */
  function pipetteVolume(ul) {
    return ul > 0 && ul < LIMITS.minPipetteUl
      ? note("pipette-min", f(ul) + " \u00b5L is below " + LIMITS.minPipetteUl + " \u00b5L, the range of a standard micropipette. Dilute the stock or scale the batch up.") : null;
  }
  /** Many transfers at once (uL): one note that counts those below the micropipette limit and names the smallest. */
  function smallTransfers(volumes) {
    const small = (volumes || []).filter((v) => v > 0 && v < LIMITS.minPipetteUl);
    if (!small.length) return null;
    const lo = Math.min.apply(null, small);
    return note("pipette-min", small.length + " transfer" + (small.length === 1 ? " is" : "s are") + " below " + LIMITS.minPipetteUl + " \u00b5L (smallest " + f(lo)
      + " \u00b5L), under the range of a standard micropipette. Dilute the stock or scale the batch up.");
  }
  /** An annealing temperature further than 8 degC from either primer Tm (the lower Tm is the usual reference). */
  function annealing(ta, tmF, tmR) {
    if (!(isFinite(ta) && isFinite(tmF))) return null;
    const tms = [tmF, tmR].filter((t) => isFinite(t));
    const lo = Math.min.apply(null, tms), hi = Math.max.apply(null, tms);
    return ta > hi + LIMITS.taBelowTm || ta < lo - LIMITS.taBelowTm
      ? note("ta-range", "Ta " + f(ta) + " \u00b0C is more than " + LIMITS.taBelowTm + " \u00b0C from the primer Tm (" + f(lo) + (hi !== lo ? "\u2013" + f(hi) : "") + " \u00b0C). Expect no product or non-specific bands.") : null;
  }
  /** A SPRI bead-to-sample ratio outside 0.4X to 2.5X. */
  function spriRatio(x) {
    return x > 0 && (x < LIMITS.spriMin || x > LIMITS.spriMax)
      ? note("spri-range", f(x) + "X is outside the " + LIMITS.spriMin + "X\u2013" + LIMITS.spriMax + "X range where SPRI beads size-select reliably.") : null;
  }
  /** A stock that is not stronger than the target working concentration (both in the same unit). */
  function stockVsTarget(stock, target, unit) {
    return stock > 0 && target > 0 && stock <= target
      ? note("stock-low", "The stock (" + f(stock) + (unit ? " " + unit : "") + ") is not above the target (" + f(target) + (unit ? " " + unit : "") + "), so it cannot be diluted to it.") : null;
  }
  /** Run every check that has its inputs; returns the notes that fired. */
  function check(o) {
    o = o || {};
    return [pipetteVolume(o.volumeUl), annealing(o.ta, o.tmF, o.tmR), spriRatio(o.spriX), stockVsTarget(o.stock, o.target, o.unit)].filter(Boolean);
  }

  XK.guard = { LIMITS, pipetteVolume, smallTransfers, annealing, spriRatio, stockVsTarget, check };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.guard;
})(typeof globalThis !== "undefined" ? globalThis : this);
