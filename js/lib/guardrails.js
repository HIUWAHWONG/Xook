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


  // ---- Dilution wording and the low-volume two-step plan (all volumes in uL) ----
  const MIN_STOCK_UL = 1;          // a stock transfer below this carries the warning
  const STEP_MIN_UL = 2;           // every pipetting step of the plan is at least this
  const INTERMEDIATES = [10, 20, 100];
  const MU = "\u00b5L";

  /** A volume in uL, or mL from 1000 uL up, with a fixed number of decimals at the bench scale. */
  function fmtUl(v) {
    if (v >= 1000) return (+(v / 1000).toPrecision(4)) + " mL";
    if (v >= 1) return v.toFixed(1) + " " + MU;
    return (+v.toPrecision(2)) + " " + MU;
  }
  /** "5X Factor / 1:4 Ratio" for a total/part factor: 1 part stock + (X - 1) parts diluent. */
  function factorText(factor) { return f(factor) + "X Factor / 1:" + f(factor - 1) + " Ratio"; }
  /** The plain bench sentence, e.g. "Take 20.0 uL Stock + 80.0 uL Diluent = 100.0 uL Total (5X Factor / 1:4 Ratio)". */
  function dilutionLine(takeUl, totalUl, what) {
    return "Take " + fmtUl(takeUl) + " " + (what || "Stock") + " + " + fmtUl(totalUl - takeUl) + " Diluent = " + fmtUl(totalUl) + " Total (" + factorText(totalUl / takeUl) + ")";
  }
  /** Dilution factor from the box value: factor mode takes X as is, mix mode takes Y diluent parts. */
  function toFactor(value, mode) { return mode === "mix" ? value + 1 : value; }
  function fromFactor(factor, mode) { return mode === "mix" ? factor - 1 : factor; }

  /**
   * A two-step plan for a stock transfer under 1 uL: a working stock of 10X, 20X or 100X made from 2 uL of stock,
   * then the final reaction from it, with every pipetting step at least 2 uL. Returns null when the final volume or
   * the overall factor leaves no such intermediate (a three-step dilution or a stronger stock is needed).
   */
  function twoStepPlan(totalUl, factor) {
    if (!(totalUl > 0) || !(factor > 1)) return null;
    for (const I of INTERMEDIATES) {
      if (I >= factor) break;
      const take = totalUl * I / factor;                 // from the working stock into the final volume
      if (take < STEP_MIN_UL - 1e-9 || totalUl - take < STEP_MIN_UL - 1e-9) continue;
      return { intermediate: I, step2Factor: factor / I, working: { stock: STEP_MIN_UL, diluent: STEP_MIN_UL * (I - 1), total: STEP_MIN_UL * I },
        final: { take, diluent: totalUl - take, total: totalUl } };
    }
    return null;
  }
  function planLines(plan) {
    return ["Step 1 (Working Stock): " + fmtUl(plan.working.stock) + " Stock + " + fmtUl(plan.working.diluent) + " Diluent = " + fmtUl(plan.working.total) + " (" + plan.intermediate + "X Working Stock)",
      "Step 2 (Final Reaction): Take " + fmtUl(plan.final.take) + " of " + plan.intermediate + "X Working Stock + " + fmtUl(plan.final.diluent) + " Diluent = " + fmtUl(plan.final.total) + " Final"];
  }

  /**
   * The bench card under a dilution result: the plain sentence and, when the stock transfer is under 1 uL, an amber
   * callout with a button that opens the two-step plan. opts: {takeUl, totalUl, what, open, onToggle}.
   */
  function dilutionExtras(opts) {
    const h = root.XK.ui.h, NS = "http://www.w3.org/2000/svg";
    const { takeUl, totalUl } = opts;
    if (!(takeUl > 0) || !(totalUl > takeUl)) return null;
    const wrap = h("div", { class: "dil-extras" }, [h("p", { class: "dil-line" }, dilutionLine(takeUl, totalUl, opts.what))]);
    if (takeUl >= MIN_STOCK_UL) return wrap;
    const icon = root.document.createElementNS(NS, "svg");
    icon.setAttribute("viewBox", "0 0 16 16"); icon.setAttribute("width", "14"); icon.setAttribute("height", "14"); icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("fill", "none"); icon.setAttribute("stroke", "currentColor"); icon.setAttribute("stroke-width", "1.5");
    const tri = root.document.createElementNS(NS, "path"); tri.setAttribute("d", "M8 2.5 14.5 13.5h-13zM8 6.5v3.2M8 11.6v.1");
    icon.appendChild(tri);
    const plan = twoStepPlan(totalUl, totalUl / takeUl);
    const btn = h("button", { type: "button", class: "btn-copy dil-plan-btn", "aria-expanded": opts.open ? "true" : "false" }, "Generate 2-Step Intermediate Dilution");
    btn.addEventListener("click", () => { if (opts.onToggle) opts.onToggle(!opts.open); });
    wrap.appendChild(h("div", { class: "dil-low", role: "status" }, [icon, h("span", null, "Low pipetting volume (< 1.0 " + MU + "): High error risk on standard pipettes."), btn]));
    if (opts.open) {
      wrap.appendChild(plan ? h("ol", { class: "dil-plan" }, planLines(plan).map((t) => h("li", null, t)))
        : h("p", { class: "dil-plan hint" }, "No single 10X, 20X or 100X working stock keeps every step at 2.0 " + MU + " or more here. Make a larger final volume or dilute in three steps."));
    }
    return wrap;
  }

  XK.guard = { fmtUl, factorText, dilutionLine, toFactor, fromFactor, twoStepPlan, planLines, dilutionExtras, MIN_STOCK_UL, LIMITS, pipetteVolume, smallTransfers, annealing, spriRatio, stockVsTarget, check };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.guard;
})(typeof globalThis !== "undefined" ? globalThis : this);
