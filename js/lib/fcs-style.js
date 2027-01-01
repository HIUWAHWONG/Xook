/* Xook FCS plot style: colour-blind-safe palettes, contour level spacing and the sanitised style object shared by the
 * Active Plot, the cohort mini-plots and figure exports. Pure functions, no DOM. Research Use Only. */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  /** Colour stops from low to high density. "classic" is the legacy blue-to-red hue ramp and has no stops. */
  const PALETTES = {
    classic: { label: "Classic Heat", stops: null },
    viridis: { label: "Viridis", stops: ["#440154", "#3B528B", "#21908C", "#5DC863", "#FDE725"] },
    cividis: { label: "Cividis", stops: ["#00204D", "#31446B", "#666970", "#958F78", "#CBBA69", "#FFEA46"] },
    ocean: { label: "Ocean Blue", stops: ["#DBEAFE", "#93C5FD", "#3B82F6", "#1D4ED8", "#1E3A8A"] },
    gray: { label: "Grayscale", stops: ["#D1D5DB", "#9CA3AF", "#6B7280", "#374151", "#111827"] },
  };
  const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
  const toHex = (a) => "#" + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

  /** Colour at position t in [0, 1] along a palette. */
  function colourAt(name, t) {
    const p = PALETTES[name] || PALETTES.classic, x = Math.max(0, Math.min(1, isFinite(t) ? t : 0));
    if (!p.stops) return "hsl(" + Math.round(240 - 240 * x) + ",85%," + Math.round(52 - 6 * x) + "%)";
    const n = p.stops.length - 1, i = Math.min(n - 1, Math.floor(x * n)), f = x * n - i, a = hex(p.stops[i]), b = hex(p.stops[i + 1]);
    return toHex(a.map((v, k) => v + (b[k] - v) * f));
  }
  /** A function t -> colour for one palette. */
  const ramp = (name) => (t) => colourAt(name, t);

  /** Contour levels as fractions of the peak density: every `step` percent, from `step` up to below 100. */
  function contourLevels(step) {
    const s = [5, 10, 15].indexOf(Number(step)) >= 0 ? Number(step) : 10, out = [];
    for (let p = s; p < 100; p += s) out.push(p / 100);
    return out;
  }

  const DEFAULTS = { palette: "classic", step: 10, opacity: 1, grid: false, fs: 12, parent: true, quad: true, axisTitles: true };
  const num = (v, lo, hi, d) => { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  /** Sanitise any stored style (old or hand-edited) into a complete one. */
  function clean(s) {
    s = s && typeof s === "object" ? s : {};
    return {
      palette: PALETTES[s.palette] ? s.palette : DEFAULTS.palette,
      step: [5, 10, 15].indexOf(Number(s.step)) >= 0 ? Number(s.step) : DEFAULTS.step,
      opacity: num(s.opacity, 0.2, 1, DEFAULTS.opacity), grid: !!s.grid, fs: Math.round(num(s.fs, 10, 16, DEFAULTS.fs)),
      parent: s.parent === undefined ? true : !!s.parent, quad: s.quad === undefined ? true : !!s.quad, axisTitles: s.axisTitles === undefined ? true : !!s.axisTitles,
    };
  }
  /** Parse a manual axis limit pair typed in raw data units; returns [lo, hi] or null when unusable. */
  function manualRange(minText, maxText) {
    const a = Number(String(minText).trim()), b = Number(String(maxText).trim());
    if (String(minText).trim() === "" || String(maxText).trim() === "" || !isFinite(a) || !isFinite(b) || !(b > a)) return null;
    return [a, b];
  }

  XK.fcsStyle = { PALETTES, DEFAULTS, colourAt, ramp, contourLevels, clean, manualRange };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.fcsStyle;
})(typeof globalThis !== "undefined" ? globalThis : this);
