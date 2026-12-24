/*
 * Xook - drug combination synergy: Bliss independence and Loewe additivity on a dose checkerboard, and the
 * relative and absolute IC50 of a four-parameter fit.
 *
 * Input is a response matrix in percent of vehicle (100 = no effect, 0 = full effect): the first column holds the
 * doses of drug A, the header row the doses of drug B, a zero dose of each is required, and the zero row / zero column
 * are the single-agent curves. The effect is E = 1 - response / 100 (the inhibited fraction).
 *
 *   Bliss    expected E = Ea + Eb - Ea Eb from the measured single-agent effects at the same doses (Bliss 1939);
 *   Loewe    the expected response y solves a / Da(y) + b / Db(y) = 1, where Dx(y) is the dose of drug x alone that
 *            gives y on its own four-parameter fit (Loewe and Muischnek 1926); a single-agent curve that never
 *            reaches y has an infinite Dx, so its term is zero;
 *   score    excess over the expectation in percentage points of inhibition, observed minus expected, so a positive
 *            value is synergy and a negative one antagonism. Only the cells with both drugs present are scored.
 *
 * IC50: relative = the dose half way between the fitted plateaus (the `mid` of the 4PL); absolute = the dose at which the
 * fitted curve crosses 50% of the control window (response 50 on this scale), which is the same number only when the
 * plateaus are 0 and 100 (Sebaugh 2011). No DOM; the module is tested in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const sig = (v, n) => (typeof v === "number" && isFinite(v) ? +v.toPrecision(n || 6) : null);

  /** Read a pasted checkerboard. Returns {a, b, y} (a, b ascending; y[i][j] for a[i], b[j]) or {error}. Duplicate A rows are averaged. */
  function parseMatrix(text) {
    const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 3) return { error: "Paste a header row of drug B doses and one row per drug A dose." };
    const sep = lines.some((l) => l.indexOf("\t") >= 0) ? /\t/ : lines.some((l) => l.indexOf(",") >= 0) ? /\s*,\s*/ : /\s+/;
    const grid = lines.map((l) => l.split(sep).map((c) => c.trim()));
    const num = (s) => { const v = parseFloat(String(s).replace(",", ".")); return isFinite(v) && /^[-+]?[\d.]/.test(String(s)) ? v : NaN; };
    const head = grid[0].slice(1).map(num);
    if (head.length < 2 || head.some((v) => !isFinite(v) || v < 0)) return { error: "The header row must be the drug B doses (numbers, zero allowed) after one label cell." };
    if (new Set(head).size !== head.length) return { error: "Each drug B dose can appear once in the header row." };
    const rows = new Map();
    for (const r of grid.slice(1)) {
      const dose = num(r[0]);
      if (!isFinite(dose) || dose < 0) return { error: "The first cell of each row must be a drug A dose; found \"" + r[0] + "\"." };
      const vals = head.map((_, j) => num(r[j + 1]));
      if (vals.some((v) => !isFinite(v))) return { error: "Row for drug A dose " + dose + " has a missing or non-numeric response." };
      if (!rows.has(dose)) rows.set(dose, []);
      rows.get(dose).push(vals);
    }
    const a = Array.from(rows.keys()).sort((x, y) => x - y);
    const order = head.map((v, j) => j).sort((i, j) => head[i] - head[j]);
    const b = order.map((j) => head[j]);
    const y = a.map((d) => { const reps = rows.get(d); return order.map((j) => mean(reps.map((v) => v[j]))); });
    return { a, b, y, replicates: a.map((d) => rows.get(d).length) };
  }

  /** Dose of a single agent that gives response y on its fit, or Infinity beyond the plateau it never reaches. */
  function doseFor(fit, y) {
    const d = fit.doseFor(y);
    return isFinite(d) && d > 0 ? d : Infinity;
  }

  /**
   * Loewe-expected response for doses (a, b) given the fits of drug A and drug B (both falling with dose).
   * Returns {y, clamped}: clamped is true when the expected effect lies beyond a plateau and is reported at that plateau.
   */
  function loeweExpected(fa, fb, a, b) {
    const lo = Math.max(fa.top, fb.top), hi = Math.min(fa.bottom, fb.bottom);
    if (!(lo < hi)) return { y: NaN, clamped: false };
    const g = (y) => {
      let s = -1;
      if (a > 0) s += a / doseFor(fa, y);
      if (b > 0) s += b / doseFor(fb, y);
      return s;
    };
    const eps = (hi - lo) * 1e-9;
    let l = lo + eps, h = hi - eps;
    if (g(l) > 0) return { y: lo, clamped: true };
    for (let k = 0; k < 200; k++) { const m = (l + h) / 2; if (g(m) > 0) h = m; else l = m; }
    return { y: (l + h) / 2, clamped: false };
  }

  /** Relative and absolute IC50 of a fit4PL result. level is the response (in the data's own units) that counts as 50% of the control window. */
  function ic50(fit, level) {
    const lv = level === undefined ? 50 : level;
    const lo = Math.min(fit.top, fit.bottom), hi = Math.max(fit.top, fit.bottom);
    const reached = lv > lo && lv < hi;
    const abs = reached ? fit.doseFor(lv) : NaN;
    return { relative: fit.mid, relativeCI: fit.ci95 || null, absolute: isFinite(abs) ? abs : null, absoluteReached: reached && isFinite(abs),
      plateaus: [fit.bottom, fit.top] };
  }

  function fitAxis(S, x, y) {
    const pts = x.map((d, i) => [d, y[i]]).filter((p) => p[0] > 0);
    if (pts.length < 4) return { error: "needs at least four doses above zero" };
    try {
      const fit = S.fit4PL(pts.map((p) => p[0]), pts.map((p) => p[1]));
      return fit.decreasing ? { fit } : { error: "does not fall with dose (the model expects response to decrease)" };
    } catch (e) { return { error: e.message }; }
  }

  /**
   * Score a checkerboard. m = parseMatrix(...) result; opts: {S: XK.stats, threshold: percentage points, level}.
   * Returns {error} or {a, b, effect, bliss, loewe, singles, summary, warnings}; bliss and loewe are matrices of excess
   * (percentage points of inhibition, null on the axes and where undefined).
   */
  function analyze(m, opts) {
    const o = opts || {}, S = o.S || XK.stats, th = o.threshold === undefined ? 10 : o.threshold, warnings = [];
    if (!m || m.error) return { error: (m && m.error) || "No data." };
    const ia = m.a.indexOf(0), ib = m.b.indexOf(0);
    if (ia < 0 || ib < 0) return { error: "Include a zero dose of each drug (a row and a column of single-agent wells); both expectations are built from them." };
    if (m.a.length < 3 || m.b.length < 3) return { error: "A checkerboard needs at least two non-zero doses of each drug." };
    const clamp01 = (v) => Math.min(1, Math.max(0, v));
    const E = m.y.map((row) => row.map((v) => 1 - v / 100));
    const colB = m.a.map((_, i) => m.y[i][ib]), rowA = m.b.map((_, j) => m.y[ia][j]);
    const fa = fitAxis(S, m.a, colB), fb = fitAxis(S, m.b, rowA);
    const bliss = m.a.map(() => m.b.map(() => null)), loewe = m.a.map(() => m.b.map(() => null));
    let clamped = 0;
    for (let i = 0; i < m.a.length; i++) for (let j = 0; j < m.b.length; j++) {
      if (i === ia || j === ib) continue;
      const ea = clamp01(E[i][ib]), eb = clamp01(E[ia][j]);
      bliss[i][j] = (E[i][j] - (ea + eb - ea * eb)) * 100;
      if (fa.fit && fb.fit) {
        const r = loeweExpected(fa.fit, fb.fit, m.a[i], m.b[j]);
        if (isFinite(r.y)) { loewe[i][j] = r.y - m.y[i][j]; if (r.clamped) clamped++; }
      }
    }
    if (fa.error) warnings.push("Drug A single-agent curve: " + fa.error + ", so Loewe additivity was not scored.");
    if (fb.error) warnings.push("Drug B single-agent curve: " + fb.error + ", so Loewe additivity was not scored.");
    if (clamped) warnings.push(clamped + " combination" + (clamped === 1 ? "" : "s") + " reach an effect the fitted single-agent curves cannot; the Loewe expectation there is held at the plateau.");
    const bad = [];
    for (let i = 0; i < m.a.length; i++) for (let j = 0; j < m.b.length; j++) if (m.y[i][j] < -5 || m.y[i][j] > 130) bad.push(1);
    if (bad.length) warnings.push(bad.length + " response" + (bad.length === 1 ? " is" : "s are") + " far outside 0-100% of vehicle; check the normalisation.");
    const summarize = (M) => {
      const v = [];
      for (let i = 0; i < m.a.length; i++) for (let j = 0; j < m.b.length; j++) if (M[i][j] !== null) v.push({ x: M[i][j], i, j });
      if (!v.length) return null;
      const best = v.reduce((p, c) => (c.x > p.x ? c : p)), worst = v.reduce((p, c) => (c.x < p.x ? c : p));
      const mu = mean(v.map((c) => c.x));
      return { mean: mu, max: best.x, maxAt: [m.a[best.i], m.b[best.j]], min: worst.x, minAt: [m.a[worst.i], m.b[worst.j]], n: v.length,
        call: mu > th ? "synergistic" : mu < -th ? "antagonistic" : "additive" };
    };
    const singles = {
      A: fa.fit ? Object.assign({ fit: fa.fit }, ic50(fa.fit, o.level)) : null,
      B: fb.fit ? Object.assign({ fit: fb.fit }, ic50(fb.fit, o.level)) : null,
    };
    return { a: m.a, b: m.b, response: m.y, effect: E, bliss, loewe, singles, threshold: th,
      summary: { bliss: summarize(bliss), loewe: summarize(loewe) }, warnings };
  }

  /** The excess matrices as CSV (one row per drug A dose, one column per drug B dose; empty on the single-agent axes). */
  function toCSV(res, names) {
    const nm = names || { A: "Drug A", B: "Drug B" };
    const out = [];
    for (const [key, label] of [["response", "Response (% of vehicle)"], ["bliss", "Bliss excess (percentage points)"], ["loewe", "Loewe excess (percentage points)"]]) {
      out.push(label);
      out.push([nm.A + " \\ " + nm.B].concat(res.b).join(","));
      res.a.forEach((d, i) => out.push([d].concat(res[key][i].map((v) => (v === null ? "" : String(sig(v, 5))))).join(",")));
      out.push("");
    }
    return out.join("\n");
  }

  /** A diverging colour for an excess score: vermilion for synergy, blue for antagonism, white at zero (colour-blind safe pair). */
  function scoreColor(v, limit) {
    if (v === null || !isFinite(v)) return "#f2f2f2";
    const t = Math.min(1, Math.abs(v) / (limit || 30)), end = v >= 0 ? [213, 94, 0] : [0, 114, 178];
    const c = end.map((e) => Math.round(255 + (e - 255) * t));
    return "rgb(" + c.join(",") + ")";
  }

  // ---- the simulated example (labelled as such wherever it is offered) ----
  /**
   * A 7 x 7 checkerboard for the example button. Each drug alone follows y = 100 / (1 + dose / IC50) (IC50 1 and 5);
   * together the effective dose is a/1 + b/5 + 5 a b / 5, an interaction built in on purpose, plus 3% seeded noise.
   */
  function exampleText() {
    let s = 20261224;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());
    const a = [0, 0.25, 0.5, 1, 2, 4, 8], b = [0, 1, 2.5, 5, 10, 20, 40];
    const lines = ["Drug A dose\t" + b.join("\t")];
    for (const x of a) {
      lines.push([x].concat(b.map((z) => {
        const u = x / 1 + z / 5 + 5 * x * z / 5;
        return (x === 0 && z === 0 ? 100 : Math.max(0, 100 / (1 + u) * (1 + 0.03 * gauss()))).toFixed(1);
      })).join("\t"));
    }
    return lines.join("\n");
  }

  const API = { exampleText, parseMatrix, analyze, loeweExpected, ic50, toCSV, scoreColor };
  XK.synergy = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof globalThis !== "undefined" ? globalThis : this);
