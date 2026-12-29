/**
 * Xook - the three small calculations a bench run keeps needing, as pure functions for the Bench Mode scratchpad.
 *   c1v1({c1, c2, v2})    stock volume and diluent for a target concentration and volume (any one consistent unit per quantity)
 *   molarity({massG, mw, volumeL, molar})   grams to weigh for a molar solution, or the molarity of a weighed amount
 *   rcf / rpm             relative centrifugal force from rotor radius and speed, and back (RCF = 1.118e-5 x r(cm) x rpm^2)
 * Results are plain numbers with a short label so the scratchpad can push them to an Active Tube or a step note.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const num = (v) => { const x = parseFloat(String(v == null ? "" : v).replace(",", ".")); return isFinite(x) ? x : NaN; };
  const round = (x, d) => { const p = Math.pow(10, d == null ? 3 : d); return Math.round(x * p) / p; };
  const sig = (x) => (Math.abs(x) >= 100 ? round(x, 1) : Math.abs(x) >= 1 ? round(x, 2) : round(x, 4));

  function c1v1(o) {
    const c1 = num(o.c1), c2 = num(o.c2), v2 = num(o.v2);
    if (!(c1 > 0) || !(c2 > 0) || !(v2 > 0)) return { error: "Enter C1, C2 and V2." };
    if (c2 > c1) return { error: "The target is more concentrated than the stock." };
    const v1 = (c2 * v2) / c1;
    return { v1: sig(v1), diluent: sig(v2 - v1), factor: sig(c1 / c2), text: "Take " + sig(v1) + " of stock and " + sig(v2 - v1) + " of diluent for " + sig(v2) + " at " + sig(c2) + " (1:" + sig(c1 / c2) + ")" };
  }
  function molarity(o) {
    const mw = num(o.mw), v = num(o.volumeL);
    if (!(mw > 0) || !(v > 0)) return { error: "Enter the molecular weight and the volume." };
    const m = num(o.molar), g = num(o.massG);
    if (m > 0) return { massG: sig(m * v * mw), text: "Weigh " + sig(m * v * mw) + " g for " + sig(v) + " L of " + sig(m) + " M (MW " + sig(mw) + ")" };
    if (g > 0) return { molar: sig(g / mw / v), text: sig(g) + " g in " + sig(v) + " L is " + sig(g / mw / v) + " M (MW " + sig(mw) + ")" };
    return { error: "Enter either the target molarity or the mass." };
  }
  const K = 1.118e-5;
  function rcf(rpm, radiusCm) {
    const n = num(rpm), r = num(radiusCm);
    if (!(n > 0) || !(r > 0)) return { error: "Enter the speed and the rotor radius." };
    const g = K * r * n * n;
    return { g: sig(g), text: sig(n) + " rpm at " + sig(r) + " cm is " + sig(g) + " \u00d7 g" };
  }
  function rpm(g, radiusCm) {
    const x = num(g), r = num(radiusCm);
    if (!(x > 0) || !(r > 0)) return { error: "Enter the force and the rotor radius." };
    const n = Math.sqrt(x / (K * r));
    return { rpm: Math.round(n), text: sig(x) + " \u00d7 g at " + sig(r) + " cm is " + Math.round(n) + " rpm" };
  }
  XK.quickCalc = { c1v1, molarity, rcf, rpm, K };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.quickCalc;
})(typeof globalThis !== "undefined" ? globalThis : this);
