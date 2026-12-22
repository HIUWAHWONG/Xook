/*
 * Xook - liquid class and pipetting parameter tuner: the pure logic.
 *
 * A fluid is described by a few physical properties (viscosity at 22 C, surface tension, volatility,
 * foaming). From those, a tip size, a transfer volume and a temperature, compute() returns a bench
 * technique card and a robot liquid class (aspirate and dispense flow rate, air gap, blow out, touch tip,
 * delays). The numbers are rules of thumb built on the pipette's default flow rate, not measurements:
 * confirm them gravimetrically with your own liquid and labware.
 *
 * The robot profile is stored in the shape the robot protocol compiler reads:
 *   xk.robot.liquidClasses   {name: {aspirate_ul_s, dispense_ul_s, aspirate_delay_s, dispense_delay_s, air_gap_ul, blow_out, touch_tip}}
 *   xk.robot.liquidDefault   the name applied last
 *
 * No DOM here: plain data in, plain data out, tested in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const LIQUID_KEY = "xk.robot.liquidClasses";
  const DEFAULT_KEY = "xk.robot.liquidDefault";

  // Default flow rates (uL/s) of the Opentrons OT-2 single-channel pipettes; the tip size picks the pipette.
  const TIPS = {
    20: { id: 20, label: "20 \u00b5L tip (P20)", cap: 20, aspirate: 7.56, dispense: 7.56, depth: 1 },
    300: { id: 300, label: "300 \u00b5L tip (P300)", cap: 300, aspirate: 92.86, dispense: 92.86, depth: 2 },
    1000: { id: 1000, label: "1000 \u00b5L tip (P1000)", cap: 1000, aspirate: 274.7, dispense: 274.7, depth: 3 },
  };

  // visc: mPa.s at 22 C; tempCoef: how fast viscosity rises as it gets colder (per C); tension: mN/m;
  // volatility and foam: 0 to 1; stringy: long strands (genomic DNA).
  const FLUIDS = {
    aqueous: { id: "aqueous", label: "Aqueous buffer (1X PBS / water)", visc: 1.0, tempCoef: 0.026, tension: 72, volatility: 0.05, foam: 0, stringy: false,
      note: "Water-like: the pipette's default settings are a fair start." },
    glycerol: { id: "glycerol", label: "50% glycerol / enzyme master mix", visc: 6.0, tempCoef: 0.038, tension: 64, volatility: 0, foam: 0.1, stringy: false,
      note: "About 6 mPa\u00b7s at 22 \u00b0C (50% w/w glycerol), and about twice that on ice." },
    ethanol: { id: "ethanol", label: "80% ethanol / isopropanol", visc: 2.2, tempCoef: 0.02, tension: 25, volatility: 0.9, foam: 0, stringy: false,
      note: "Low surface tension and high vapour pressure: it drips from the tip unless the tip is pre-wetted and an air gap holds the liquid." },
    surfactant: { id: "surfactant", label: "0.1% Tween-20 / SDS", visc: 1.1, tempCoef: 0.026, tension: 36, volatility: 0.05, foam: 0.9, stringy: false,
      note: "Foams: bubbles form when the liquid is pushed out fast or blown out." },
    gdna: { id: "gdna", label: "High-concentration genomic DNA", visc: 12, tempCoef: 0.03, tension: 60, volatility: 0, foam: 0.1, stringy: true,
      note: "Viscous and stringy; use wide-bore tips (or cut the tip) and slow movements to avoid shearing the DNA." },
    custom: { id: "custom", label: "Custom liquid (enter its properties)", visc: 1.0, tempCoef: 0.03, tension: 60, volatility: 0, foam: 0, stringy: false, note: "" },
  };
  const VOLATILITY = { none: 0, low: 0.2, medium: 0.5, high: 0.9 };
  const FOAMING = { none: 0, some: 0.4, strong: 0.9 };

  const num = (v) => { const n = typeof v === "number" ? v : parseFloat(String(v == null ? "" : v).replace(",", ".")); return isFinite(n) ? n : NaN; };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const round = (v, d) => { const k = Math.pow(10, d); return Math.round(v * k) / k; };
  const fmt = (v) => String(+Number(v).toPrecision(4));

  /** Viscosity (mPa.s) at a temperature, from the value at 22 C. */
  function viscosityAt(fluid, tempC) {
    return fluid.visc * Math.exp(fluid.tempCoef * (22 - tempC));
  }

  /** The fluid described by the form: a preset, or the custom values. */
  function fluidFrom(p) {
    const base = FLUIDS[p.fluid] || FLUIDS.aqueous;
    if (base.id !== "custom") return base;
    const visc = num(p.visc), tension = num(p.tension);
    return Object.assign({}, base, {
      visc: visc > 0 ? visc : 1, tension: tension > 0 ? tension : 60,
      volatility: VOLATILITY[p.volatility] != null ? VOLATILITY[p.volatility] : 0, foam: FOAMING[p.foaming] != null ? FOAMING[p.foaming] : 0,
      stringy: !!p.stringy,
    });
  }

  /** A name for the saved profile, safe to write in a worklist cell: "glycerol_50_20uL" style. */
  function profileName(p) {
    const f = fluidFrom(p), tip = TIPS[p.tip] || TIPS[300];
    const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    const short = { aqueous: "aqueous", glycerol: "glycerol_50", ethanol: "ethanol_80", surfactant: "surfactant", gdna: "gdna", custom: "custom" }[f.id] || slug(f.label);
    return short + "_" + tip.id + "uL" + (num(p.temp) <= 10 ? "_cold" : "");
  }

  /**
   * p: {fluid, vol (uL), tip (20 | 300 | 1000), temp (C), visc, tension, volatility, foaming, stringy}.
   * Returns {errors, warnings, fluid, eta, robot, bench, name}; robot and bench are null when there are errors.
   */
  function compute(p) {
    p = p || {};
    const errors = [], warnings = [];
    const fluid = fluidFrom(p), tip = TIPS[p.tip];
    const vol = num(p.vol);
    const temp = isFinite(num(p.temp)) ? num(p.temp) : 22;
    if (!tip) errors.push("Choose a tip size (20, 300 or 1000 \u00b5L).");
    if (!(vol > 0)) errors.push("Enter the transfer volume in \u00b5L.");
    if (tip && vol > tip.cap + 1e-9) errors.push(fmt(vol) + " \u00b5L does not fit a " + tip.cap + " \u00b5L tip; choose a larger tip or split the transfer.");
    if (temp < 0 || temp > 40) errors.push("Temperature should be between 0 and 40 \u00b0C.");
    if (errors.length) return { errors, warnings, fluid, eta: NaN, robot: null, bench: null, name: "" };

    const eta = viscosityAt(fluid, temp);
    const viscous = eta >= 3, foamy = fluid.foam >= 0.4, volatile = fluid.volatility >= 0.5 || fluid.tension < 30;
    const cold = temp <= 10;

    // Slower as the liquid gets thicker; foaming liquids are also pushed out slowly. Never above the pipette default.
    const slow = clamp(1 / (1 + 0.35 * (eta - 1)), 0.12, 1);
    const aspMul = slow * (1 - 0.3 * fluid.foam) * (fluid.stringy ? 0.8 : 1);
    const dispMul = slow * (1 - 0.5 * fluid.foam) * (fluid.stringy ? 0.8 : 1);
    const rate = (base, mul) => round(Math.max(0.5, base * mul), base < 20 ? 2 : 1);
    const aspirate = rate(tip.aspirate, aspMul), dispense = rate(tip.dispense, dispMul);

    // Time for the liquid to follow the plunger (aspirate) and to leave the tip wall (dispense).
    const aspDelay = viscous ? round(clamp(0.65 * Math.sqrt(eta - 1), 0, 5), 1) : (foamy ? 1 : 0);
    const dispDelay = viscous ? round(aspDelay * 0.6, 1) : 0;

    // An air gap stops a low-tension or volatile liquid from dripping; it only suits thin liquids.
    let airGap = 0;
    if (volatile && !viscous) airGap = Math.max(1, round(tip.cap * 0.1 * (cold ? 0.5 : 1), 1));
    if (airGap > tip.cap - vol) {
      if (tip.cap - vol >= 0.5) { airGap = round(tip.cap - vol, 1); warnings.push("The air gap is cut to " + fmt(airGap) + " \u00b5L because " + fmt(vol) + " \u00b5L fills most of the " + tip.cap + " \u00b5L tip."); }
      else { airGap = 0; warnings.push("No air gap fits: " + fmt(vol) + " \u00b5L fills the " + tip.cap + " \u00b5L tip. A larger tip would leave room for one."); }
    }
    const blowOut = (viscous || volatile || fluid.stringy) && !foamy;
    const touchTip = (viscous || fluid.stringy) && !foamy;

    if (vol < 0.1 * tip.cap) warnings.push(fmt(vol) + " \u00b5L is under 10% of the " + tip.cap + " \u00b5L tip, where pipetting error grows; a smaller tip is better if you have one.");
    if (viscous && tip.cap === 20) warnings.push("Viscous liquids are hard to pipette with a 20 \u00b5L tip; check the volume by weighing.");
    if (fluid.stringy) warnings.push("Use wide-bore or cut-off tips so that the DNA does not shear or clog the tip.");
    if (cold && !fluid.stringy) warnings.push("On ice the liquid is about " + fmt(round(eta / fluid.visc, 1)) + "\u00d7 thicker than at 22 \u00b0C (" + fmt(round(eta, 1)) + " mPa\u00b7s); warm it slightly if the assay allows.");
    if (foamy) warnings.push("Blow out is switched off because it makes bubbles; keep the tip just under the surface.");

    // Bench technique
    const reverse = viscous || foamy || fluid.stringy;
    const prewet = volatile ? 3 : (!viscous && !foamy ? (tip.cap >= 300 ? 1 : 0) : 0);
    const depth = Math.max(1, tip.depth + (viscous ? 1 : 0) - (foamy ? 1 : 0));
    const pause = viscous ? Math.max(1, Math.round(aspDelay * 1.5)) : (foamy ? 1 : 0);
    const steps = [];
    steps.push(reverse
      ? "Reverse pipetting: press to the second stop, release slowly to draw up the liquid, dispense to the first stop and discard the leftover in the tip."
      : "Forward pipetting: press to the first stop, draw up the liquid, dispense to the second stop.");
    if (prewet) steps.push("Pre-wet the tip " + prewet + " time" + (prewet > 1 ? "s" : "") + " with the liquid before the real transfer" + (volatile ? " (this saturates the air in the tip so that it does not drip)." : "."));
    steps.push("Immerse the tip " + depth + " mm below the surface" + (foamy ? ", and keep it there while releasing the plunger." : "."));
    if (pause) steps.push("Hold still for " + pause + " s after aspirating so the liquid can catch up with the plunger.");
    steps.push(viscous || foamy || fluid.stringy ? "Move the plunger slowly and evenly, both ways." : "Use a smooth, medium plunger speed.");
    if (airGap) steps.push("Draw a small air gap (about " + fmt(airGap) + " \u00b5L) after the liquid, and move quickly to the target.");
    steps.push(touchTip ? "Touch the tip to the wall of the receiving vessel to remove the drop that clings to it." : (blowOut ? "Blow out the last drop into the receiving vessel." : "Do not blow out; withdraw the tip from the liquid surface while the plunger is still pressed."));

    const robot = { aspirate_flow_rate: aspirate, dispense_flow_rate: dispense, air_gap: airGap, blow_out: blowOut, touch_tip: touchTip, delay_seconds: aspDelay, dispense_delay_seconds: dispDelay };
    const bench = { mode: reverse ? "reverse" : "forward", prewet, depth_mm: depth, pause_s: pause, steps };
    return { errors, warnings, fluid, eta, robot, bench, name: profileName(p) };
  }

  /** The profile entry the robot protocol compiler reads. */
  function toProfile(res) {
    const r = res.robot;
    return { aspirate_ul_s: r.aspirate_flow_rate, dispense_ul_s: r.dispense_flow_rate, aspirate_delay_s: r.delay_seconds, dispense_delay_s: r.dispense_delay_seconds,
      air_gap_ul: r.air_gap, blow_out: r.blow_out, touch_tip: r.touch_tip };
  }

  /** The robot parameters as the JSON a person would paste into their own protocol. */
  function robotJson(res, name) {
    const r = res.robot;
    return JSON.stringify({ name: name || res.name, aspirate_flow_rate: r.aspirate_flow_rate, dispense_flow_rate: r.dispense_flow_rate, air_gap: r.air_gap,
      blow_out: r.blow_out, touch_tip: r.touch_tip, delay_seconds: r.delay_seconds, dispense_delay_seconds: r.dispense_delay_seconds, units: { flow_rate: "uL/s", air_gap: "uL", delay: "s" } }, null, 2) + "\n";
  }

  const store = (s) => s || (typeof localStorage !== "undefined" ? localStorage : null);
  function readAll(storage) {
    try { const st = store(storage), raw = st && st.getItem(LIQUID_KEY), o = raw ? JSON.parse(raw) : null; return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; }
  }
  /** Save (or replace) a named profile and make it the one the compiler applies to rows without a Liquid_Class. Returns false when storage is blocked. */
  function saveProfile(res, name, storage) {
    const nm = String(name || res.name || "").trim().replace(/[\t\r\n,]+/g, "_");
    if (!nm || !res.robot) return false;
    try {
      const st = store(storage);
      if (!st) return false;
      const all = readAll(st);
      all[nm] = toProfile(res);
      st.setItem(LIQUID_KEY, JSON.stringify(all));
      st.setItem(DEFAULT_KEY, nm);
      return nm;
    } catch (e) { return false; }
  }

  /** The one-line Bench Log entry. */
  function logLine(p, res, name) {
    const r = res.robot, f = res.fluid, tip = TIPS[p.tip];
    return "Liquid class \"" + (name || res.name) + "\": " + f.label + ", " + fmt(num(p.vol)) + " \u00b5L with a " + tip.cap + " \u00b5L tip at " + fmt(num(p.temp)) + " \u00b0C; "
      + res.bench.mode + " pipetting; robot aspirate " + fmt(r.aspirate_flow_rate) + " \u00b5L/s, dispense " + fmt(r.dispense_flow_rate) + " \u00b5L/s, air gap " + fmt(r.air_gap) + " \u00b5L, "
      + "delay " + fmt(r.delay_seconds) + " s, blow out " + (r.blow_out ? "yes" : "no") + ", touch tip " + (r.touch_tip ? "yes" : "no");
  }

  XK.liquidClass = { LIQUID_KEY, DEFAULT_KEY, TIPS, FLUIDS, VOLATILITY, FOAMING, viscosityAt, fluidFrom, profileName, compute, toProfile, robotJson, readAll, saveProfile, logLine };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.liquidClass;
})(typeof globalThis !== "undefined" ? globalThis : this);
