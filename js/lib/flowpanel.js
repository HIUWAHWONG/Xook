/* Flow cytometry panel maths: pure functions with no DOM, so they can be tested in Node.
 *
 * Everything here is an ESTIMATE built from a deliberately simple spectral model: each fluorophore
 * has published-order excitation and emission peaks, and its spectra are approximated by
 * Gaussian-type curves. The spillover of dye A into the detector of dye B is
 *
 *     spill(A -> B) = exc_A(laser_B) * emission_A inside filter_B
 *                     ------------------------------------------------
 *                     exc_A(laser_A) * emission_A inside filter_A
 *
 * i.e. the signal A puts into B's detector relative to the signal A puts into its own detector.
 * Real spillover depends on the instrument, filters, PMT voltage and the lot of a tandem conjugate,
 * so the numbers rank risky combinations; they do not replace single-stain compensation controls. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // Rough long-wavelength emission tail shared by all dyes (vibronic shoulder). An assumption,
  // not a measurement: it only keeps far-red neighbours from reading as exactly zero.
  const TAIL = { weight: 0.03, offset: 40, sigma: 45 };

  // Asymmetric long-wave emission tail. Real organic and protein fluorophores fall off far more slowly
  // on the red side than a Gaussian predicts, which is why PE reads in a 695/40 channel at roughly
  // 15-20% on a 488 nm instrument. Modelled as an exponential decay starting at the emission peak:
  // `weight` is the share of emission in the tail, `tau` its decay length in nm. Again an assumption
  // tuned to published-order spillover values, not a measurement.
  const RED_TAIL = { weight: 0.06, tau: 70 };   // default; a dye may carry its own `tail` override

  /* Peaks are rounded values of the kind quoted in vendor spectrum viewers. Widths (sL, sR: standard
     deviations in nm on the blue and red side of an emission peak) are approximations chosen to give
     a plausible full width at half maximum. `leak` is the share of a tandem's emission that still
     comes from its donor, an illustrative default for a healthy conjugate. */
  const DYES = [
    { id: "BV421", name: "BV421", laser: 405, brightness: 5, tandem: false,
      ex: [{ p: 407, w: 1, s: 22 }], em: [{ p: 421, sL: 15, sR: 24, w: 1 }], det: { 405: { c: 450, w: 50 } } },
    { id: "Pacific Blue", name: "Pacific Blue", laser: 405, brightness: 2, tandem: false,
      ex: [{ p: 401, w: 1, s: 22 }], em: [{ p: 455, sL: 18, sR: 28, w: 1 }], det: { 405: { c: 450, w: 50 } } },
    { id: "FITC", name: "FITC", laser: 488, brightness: 3, tandem: false,
      ex: [{ p: 495, w: 1, s: 20 }], em: [{ p: 519, sL: 20, sR: 30, w: 1 }], det: { 488: { c: 530, w: 30 } } },
    { id: "AF488", name: "Alexa Fluor 488", laser: 488, brightness: 3, tandem: false,
      ex: [{ p: 499, w: 1, s: 19 }], em: [{ p: 520, sL: 18, sR: 28, w: 1 }], det: { 488: { c: 530, w: 30 } } },
    { id: "PE", name: "PE", laser: 488, brightness: 5, tandem: false, tail: { weight: 0.6, tau: 90 },
      ex: [{ p: 496, w: 0.55, s: 15 }, { p: 546, w: 0.8, s: 12 }, { p: 565, w: 1, s: 14 }],
      em: [{ p: 578, sL: 16, sR: 24, w: 1 }], det: { 488: { c: 585, w: 42 }, 561: { c: 582, w: 15 } } },
    { id: "PE-Texas Red", name: "PE-Texas Red", laser: 488, brightness: 3, tandem: true,
      ex: [{ p: 496, w: 0.55, s: 15 }, { p: 546, w: 0.8, s: 12 }, { p: 565, w: 1, s: 14 }],
      em: [{ p: 613, sL: 11, sR: 26, w: 0.92 }, { p: 578, sL: 16, sR: 24, w: 0.08 }],
      det: { 488: { c: 610, w: 20 }, 561: { c: 610, w: 20 } } },
    { id: "PerCP-Cy5.5", name: "PerCP-Cy5.5", laser: 488, brightness: 2, tandem: true,
      ex: [{ p: 482, w: 1, s: 20 }], em: [{ p: 695, sL: 22, sR: 28, w: 0.9 }, { p: 678, sL: 14, sR: 20, w: 0.1 }],
      det: { 488: { c: 695, w: 40 } } },
    { id: "PE-Cy7", name: "PE-Cy7", laser: 488, brightness: 3, tandem: true,
      ex: [{ p: 496, w: 0.55, s: 15 }, { p: 546, w: 0.8, s: 12 }, { p: 565, w: 1, s: 14 }],
      em: [{ p: 785, sL: 22, sR: 30, w: 0.9 }, { p: 578, sL: 16, sR: 24, w: 0.1 }],
      det: { 488: { c: 780, w: 60 }, 561: { c: 780, w: 60 } } },
    { id: "APC", name: "APC", laser: 640, brightness: 4, tandem: false,
      ex: [{ p: 650, w: 1, s: 22 }], em: [{ p: 660, sL: 10, sR: 20, w: 1 }], det: { 640: { c: 660, w: 20 } } },
    { id: "AF647", name: "Alexa Fluor 647", laser: 640, brightness: 4, tandem: false,
      ex: [{ p: 650, w: 1, s: 22 }], em: [{ p: 668, sL: 12, sR: 22, w: 1 }], det: { 640: { c: 660, w: 20 } } },
    { id: "APC-Cy7", name: "APC-Cy7", laser: 640, brightness: 2, tandem: true,
      ex: [{ p: 650, w: 1, s: 22 }], em: [{ p: 785, sL: 22, sR: 30, w: 0.9 }, { p: 660, sL: 10, sR: 20, w: 0.1 }],
      det: { 640: { c: 780, w: 60 } } },
  ];

  const ABUNDANCE = ["High", "Medium", "Low", "Tertiary"];
  // How much a channel suffers from spillover into it: a rare or dim antigen sits close to the noise.
  const SENSITIVITY = { High: 0.6, Medium: 1, Low: 1.8, Tertiary: 2.5 };
  const MIN_CHANNELS = 2, MAX_CHANNELS = 8;
  const SPILL_HIGH = 10, SPILL_MOD = 3;   // percent thresholds for the heat map and the alerts
  const LASER_NAMES = { 405: "violet", 488: "blue", 561: "yellow-green", 640: "red" };

  const byId = (id) => DYES.find((d) => d.id === id) || null;

  // ---------- spectra ----------
  function erf(x) {   // Abramowitz and Stegun 7.1.26, absolute error below 1.5e-7
    const s = x < 0 ? -1 : 1, a = Math.abs(x), t = 1 / (1 + 0.3275911 * a);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
    return s * y;
  }
  const phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));

  /** Share of a split-normal peak (different sigma on each side) lying below x. */
  function splitCdf(x, p, sL, sR) {
    const k = sL + sR;
    return x < p ? (2 * sL / k) * phi((x - p) / sL) : sL / k + (2 * sR / k) * (phi((x - p) / sR) - 0.5);
  }

  /** Share of the exponential red tail (starting at peak p) lying below x. */
  function expTailCdf(x, p, t) {
    return x <= p ? 0 : 1 - Math.exp(-(x - p) / t.tau);
  }

  /** Fraction of a dye's total emission falling between lo and hi nm. */
  function emissionBetween(dye, lo, hi) {
    let sum = 0;
    for (const c of dye.em) {
      const tail = c.w * TAIL.weight, red = c.w * (dye.tail || RED_TAIL).weight, main = c.w - tail - red;
      sum += main * (splitCdf(hi, c.p, c.sL, c.sR) - splitCdf(lo, c.p, c.sL, c.sR));
      sum += red * (expTailCdf(hi, c.p, dye.tail || RED_TAIL) - expTailCdf(lo, c.p, dye.tail || RED_TAIL));
      sum += tail * (splitCdf(hi, c.p + TAIL.offset, TAIL.sigma, TAIL.sigma) - splitCdf(lo, c.p + TAIL.offset, TAIL.sigma, TAIL.sigma));
    }
    return sum / dye.em.reduce((s, c) => s + c.w, 0);
  }

  /** Relative excitation efficiency at a laser line (1 is about the best this dye can do). */
  function excitationAt(dye, nm) {
    return dye.ex.reduce((s, c) => s + c.w * Math.exp(-((nm - c.p) * (nm - c.p)) / (2 * c.s * c.s)), 0);
  }

  // ---------- detectors ----------
  /** The detector a dye is read in. With a 561 nm laser fitted, PE and its tandems move onto it. */
  function detectorFor(dye, opts) {
    const useYG = !!(opts && opts.yg) && dye.det[561];
    const laser = useYG ? 561 : dye.laser;
    const f = dye.det[laser];
    return { laser, c: f.c, w: f.w, lo: f.c - f.w / 2, hi: f.c + f.w / 2,
      label: laser + " nm · " + f.c + "/" + f.w };
  }

  /** Estimated spillover, in percent of the dye's own-channel signal, of dye a into the detector of dye b. */
  function spillover(a, b, opts) {
    const da = detectorFor(a, opts), db = detectorFor(b, opts);
    const own = excitationAt(a, da.laser) * emissionBetween(a, da.lo, da.hi);
    if (!(own > 0)) return 0;
    return (100 * excitationAt(a, db.laser) * emissionBetween(a, db.lo, db.hi)) / own;
  }

  /** Normalise a channel: {dye: id, antigen, abundance}. Unknown dyes and abundances become null / Medium. */
  function normaliseChannel(ch) {
    const dye = byId(ch && ch.dye);
    return { dye, antigen: String((ch && ch.antigen) || "").trim(),
      abundance: ABUNDANCE.includes(ch && ch.abundance) ? ch.abundance : "Medium" };
  }

  // ---------- user overrides ----------
  // A user may replace a model estimate with a value measured on their own instrument. Overrides are keyed by the
  // dye pair ("FITC>PE"), not by channel position, so removing or reordering channels does not move them.
  // Every function below that reads the matrix takes them from opts.overrides.
  const overrideKey = (fromId, toId) => fromId + ">" + toId;
  const roundPct = (v) => Math.round(v * 100) / 100;

  /** Clamp one typed value to 0-100 %, or null when it is not a number. Accepts a decimal comma. */
  function parsePercent(text) {
    const t = String(text == null ? "" : text).trim().replace(",", ".").replace(/%$/, "").trim();
    if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return null;
    const v = parseFloat(t);
    return isFinite(v) ? roundPct(Math.min(100, Math.max(0, v))) : null;
  }

  /** Keep only overrides for two different known dyes with a finite value in 0-100. Returns a fresh plain object. */
  function sanitiseOverrides(o) {
    const out = {};
    if (!o || typeof o !== "object") return out;
    Object.keys(o).forEach((k) => {
      const [a, b] = k.split(">");
      if (!byId(a) || !byId(b) || a === b || k.split(">").length !== 2) return;
      const v = typeof o[k] === "number" ? o[k] : parsePercent(o[k]);
      if (v == null || !isFinite(v)) return;
      out[k] = roundPct(Math.min(100, Math.max(0, v)));
    });
    return out;
  }
  /** "FITC>PE=12.5;PE>APC=0.4": the form used in a share link. */
  const serialiseOverrides = (o) => Object.keys(sanitiseOverrides(o)).sort().map((k) => k + "=" + o[k]).join(";");
  function parseOverrides(text) {
    const o = {};
    String(text || "").split(";").forEach((part) => {
      const at = part.lastIndexOf("=");
      if (at < 1) return;
      o[part.slice(0, at).trim()] = part.slice(at + 1);
    });
    return sanitiseOverrides(o);
  }
  /** Drop overrides whose dye pair is not in the panel. */
  function pruneOverrides(o, channels) {
    const ids = new Set(channels.map(normaliseChannel).filter((c) => c.dye).map((c) => c.dye.id)), out = {};
    Object.keys(sanitiseOverrides(o)).forEach((k) => { const [a, b] = k.split(">"); if (ids.has(a) && ids.has(b)) out[k] = o[k]; });
    return out;
  }

  /** Square matrix of the MODEL estimate only: m[i][j] is the spillover of channel i into the detector of channel j (null on the diagonal). */
  function modelMatrix(channels, opts) {
    const cs = channels.map(normaliseChannel);
    return cs.map((a, i) => cs.map((b, j) => (i === j || !a.dye || !b.dye ? null : spillover(a.dye, b.dye, opts))));
  }

  /** The matrix every alert, score and checklist reads: the model estimate with any user override laid on top. */
  function spilloverMatrix(channels, opts) {
    const cs = channels.map(normaliseChannel), M = modelMatrix(channels, opts);
    const ov = opts && opts.overrides ? sanitiseOverrides(opts.overrides) : null;
    if (!ov) return M;
    return M.map((row, i) => row.map((v, j) => {
      if (v == null) return v;
      const k = overrideKey(cs[i].dye.id, cs[j].dye.id);
      return Object.prototype.hasOwnProperty.call(ov, k) ? ov[k] : v;
    }));
  }

  /**
   * Model estimate of the relative shot-noise spreading index for every channel pair, from a spillover matrix in percent.
   * Photons spilling from channel i into detector j are Poisson distributed, so the added variance in j grows with the spilled
   * signal and the spread per square root of the stain brightness grows with sqrt(spillover). The index is sqrt(spill / 100):
   * it ranks detector pairs by spreading risk. It is not a measured SSM (that needs single-stain controls and the instrument's
   * detector noise) and its values are not comparable between instruments. Null cells stay null.
   */
  function shotNoiseSpread(M) {
    return M.map((row) => row.map((v) => (v == null ? null : Math.sqrt(Math.max(0, v) / 100))));
  }

  /** Boolean matrix: true where the cell holds a user value. */
  function customCells(channels, opts) {
    const cs = channels.map(normaliseChannel);
    const ov = opts && opts.overrides ? sanitiseOverrides(opts.overrides) : {};
    return cs.map((a, i) => cs.map((b, j) => !!(i !== j && a.dye && b.dye && Object.prototype.hasOwnProperty.call(ov, overrideKey(a.dye.id, b.dye.id)))));
  }
  const countCustom = (channels, opts) => customCells(channels, opts).reduce((n, r) => n + r.filter(Boolean).length, 0);

  /** Channels that would be read in the same detector (same laser and filter): they cannot be told apart. */
  function detectorClashes(channels, opts) {
    const cs = channels.map(normaliseChannel), out = [];
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      if (!cs[i].dye || !cs[j].dye) continue;
      const a = detectorFor(cs[i].dye, opts), b = detectorFor(cs[j].dye, opts);
      if (a.laser === b.laser && a.c === b.c && a.w === b.w) out.push([i, j]);
    }
    return out;
  }

  const label = (c) => (c.antigen ? c.antigen + " " : "") + "(" + (c.dye ? c.dye.name : "no dye") + ")";
  const pct = (v) => (v < 0.1 ? "<0.1%" : v.toFixed(v < 10 ? 1 : 0) + "%");

  // ---------- alerts ----------
  /**
   * Bench alerts for a panel. Each is {level: "warn" | "err", kind, text}.
   * kinds: count, clash, spill, dim-dye, bright-dye, tandem.
   */
  function panelAlerts(channels, opts) {
    const cs = channels.map(normaliseChannel), M = spilloverMatrix(channels, opts), out = [];
    const C = customCells(channels, opts), model = modelMatrix(channels, opts);
    if (cs.length < MIN_CHANNELS) out.push({ level: "warn", kind: "count", text: "Add at least " + MIN_CHANNELS + " channels to see a spillover matrix." });
    if (cs.length > MAX_CHANNELS) out.push({ level: "warn", kind: "count", text: "A panel here is limited to " + MAX_CHANNELS + " channels." });

    const clashed = new Set();
    for (const [i, j] of detectorClashes(channels, opts)) {
      clashed.add(i + "," + j);
      out.push({ level: "err", kind: "clash", text: label(cs[i]) + " and " + label(cs[j]) + " are read in the same detector ("
        + detectorFor(cs[i].dye, opts).label + "). They cannot be separated; give one of them a different fluorophore." });
    }

    // Spillover pairs, worst first.
    const pairs = [];
    cs.forEach((a, i) => cs.forEach((b, j) => {
      if (i === j || !a.dye || !b.dye || clashed.has(Math.min(i, j) + "," + Math.max(i, j))) return;
      const s = M[i][j];
      if (s >= SPILL_MOD) pairs.push({ i, j, s });
    }));
    pairs.sort((x, y) => y.s - x.s);
    for (const { i, j, s } of pairs.slice(0, 6)) {
      const victimSensitive = SENSITIVITY[cs[j].abundance] >= 1.8;
      const level = s >= SPILL_HIGH && victimSensitive ? "err" : "warn";
      out.push({ level, kind: "spill", text: cs[i].dye.name + " → " + cs[j].dye.name + " spillover is about " + pct(s)
        + (C[i][j] ? " (user value; model estimate " + pct(model[i][j]) + "). " : " (estimate). ") + (victimSensitive ? (cs[j].antigen || cs[j].dye.name) + " is a " + cs[j].abundance.toLowerCase()
          + "-abundance marker, so the spread from " + cs[i].dye.name + " can hide it. Run an FMO control." : "Compensate with a single-stain control.") });
    }

    const nCustom = C.reduce((n, r) => n + r.filter(Boolean).length, 0);
    if (nCustom) {
      out.push({ level: "warn", kind: "custom", text: nCustom + " spillover " + (nCustom === 1 ? "value was" : "values were")
        + " edited by hand and replace" + (nCustom === 1 ? "s" : "") + " the model estimate in the alerts, score and checklist. Keep them only if they come from your own single-stain controls." });
    }

    // Brightness against abundance.
    cs.forEach((c, i) => {
      if (!c.dye) return;
      if ((c.abundance === "Low" && c.dye.brightness <= 2) || (c.abundance === "Tertiary" && c.dye.brightness <= 3)) {
        out.push({ level: "warn", kind: "dim-dye", text: label(c) + ": a " + c.abundance.toLowerCase() + "-abundance antigen on a brightness-"
          + c.dye.brightness + " dye may not resolve from the negative. Move it to a brighter fluorophore (4 or 5)." });
      }
      if (c.abundance === "High" && c.dye.brightness === 5) {
        const hit = cs.map((d, j) => ({ d, j })).filter(({ d, j }) => j !== i && d.dye && SENSITIVITY[d.abundance] >= 1.8 && M[i][j] >= 1);
        if (hit.length) {
          out.push({ level: "warn", kind: "bright-dye", text: label(c) + " is a very bright dye (5) on a high-abundance antigen, and it spills into "
            + hit.map(({ d, j }) => label(d) + " (" + pct(M[i][j]) + ")").join(", ")
            + ". The spread can mask that weak marker. Put the high antigen on a dimmer dye or the weak one on a channel that gets no spillover." });
        }
      }
    });

    // Tandem dyes.
    const tandems = cs.filter((c) => c.dye && c.dye.tandem).map((c) => c.dye.name);
    if (tandems.length) {
      out.push({ level: "warn", kind: "tandem", text: [...new Set(tandems)].join(", ") + (new Set(tandems).size > 1 ? " are tandem dyes. " : " is a tandem dye. ")
        + "Keep them in the dark and cold, and avoid long fixation or permeabilisation: a degraded tandem uncouples and leaks donor signal "
        + "(PE or APC) into the donor channel, a false positive that compensation made on a fresh tube will not remove. Use a single-stain control from the same lot." });
    }
    return out;
  }

  // ---------- scoring ----------
  /**
   * A 0-100 panel score. Spillover into a sensitive channel from a bright dye costs the most; a
   * shared detector or a brightness mismatch costs a fixed amount. It is a ranking aid, not a measurement.
   */
  function scorePanel(channels, opts) {
    const cs = channels.map(normaliseChannel), M = spilloverMatrix(channels, opts);
    let penalty = 0;
    const worst = [];
    cs.forEach((a, i) => cs.forEach((b, j) => {
      if (i === j || !a.dye || !b.dye) return;
      const s = M[i][j];
      const p = Math.min(40, s * SENSITIVITY[b.abundance] * (a.dye.brightness / 3) * 0.6);
      penalty += p;
      if (s >= 1) worst.push({ from: i, to: j, spill: s });
    }));
    worst.sort((x, y) => y.spill - x.spill);
    const clashes = detectorClashes(channels, opts).length;
    penalty += clashes * 40;
    const alerts = panelAlerts(channels, opts);
    penalty += alerts.filter((a) => a.kind === "dim-dye" || a.kind === "bright-dye").length * 5;
    const score = Math.max(0, Math.round(100 - penalty));
    const grade = score >= 85 ? "good" : score >= 65 ? "workable" : "risky";
    return { score, grade, clashes, worst: worst.slice(0, 5) };
  }

  // ---------- compensation checklist ----------
  /**
   * Controls to run. Rows are {name, type, method, note, priority}. The cells-or-beads rule of
   * thumb: antibody-capture beads give a bright, clean positive for any conjugate, so they are the
   * default; cells are only sensible where the antigen is abundant enough to give a clear positive
   * population. Tandem controls should always come from the same vial as the panel.
   */
  function compensationChecklist(channels, opts) {
    const cs = channels.map(normaliseChannel), M = spilloverMatrix(channels, opts), C = customCells(channels, opts);
    const rows = [{ name: "Unstained", type: "Unstained", method: "Cells", priority: "Required",
      note: "Same cells, same fixation and permeabilisation as the panel; sets autofluorescence and the negative." }];
    cs.forEach((c, i) => {
      if (!c.dye) return;
      const useCells = c.abundance === "High" && !c.dye.tandem;
      rows.push({ name: label(c), type: "Single stain", method: useCells ? "Cells (or beads)" : "Comp beads",
        priority: "Required",
        note: (useCells ? "Abundant antigen, so cells give a clear positive population. "
          : c.abundance === "Low" || c.abundance === "Tertiary" ? "Too few bright positive cells expected; beads give a clean positive. " : "Beads give a consistent positive. ")
          + (c.dye.tandem ? "Use the same lot and vial as the panel. " : "") + "The positive must be at least as bright as in the sample." });
    });
    cs.forEach((c, i) => {
      if (!c.dye) return;
      const inbound = Math.max(0, ...cs.map((d, k) => (k !== i && d.dye ? M[k][i] : 0)));
      const inboundCustom = cs.some((d, k) => k !== i && d.dye && M[k][i] === inbound && C[k][i]);
      const needed = c.abundance === "Low" || c.abundance === "Tertiary" || inbound >= SPILL_MOD;
      const priority = needed ? "Essential" : c.abundance === "Medium" ? "Recommended" : "Optional";
      rows.push({ name: "FMO " + label(c), type: "FMO", method: "Cells", priority,
        note: "All colours except " + c.dye.name + ". Sets the gate for " + (c.antigen || c.dye.name) + (needed
          ? (inbound >= SPILL_MOD ? "; it receives about " + pct(inbound) + (inboundCustom ? " (user value)" : "") + " spillover from the other channels." : "; a dim marker needs it.") : ".") });
    });
    const text = ["Compensation controls checklist (" + cs.filter((c) => c.dye).length + "-colour panel)"]
      .concat(rows.map((r, n) => (n + 1) + ". [" + r.priority + "] " + r.name + " - " + r.method + ". " + r.note)).join("\n");
    return { rows, text };
  }

  /** One-line summary for the bench log. */
  function summaryLine(channels, opts) {
    const cs = channels.map(normaliseChannel).filter((c) => c.dye);
    const sc = scorePanel(channels, opts), M = spilloverMatrix(channels, opts);
    const w = sc.worst[0];
    const comp = compensationChecklist(channels, opts).rows;
    return cs.length + "-colour panel: " + cs.map((c) => (c.antigen || "?") + "-" + c.dye.name + " (" + c.abundance.toLowerCase() + ")").join(", ")
      + "; estimated panel score " + sc.score + "/100 (" + sc.grade + ")"
      + (w ? "; worst spill " + normaliseChannel(channels[w.from]).dye.name + " -> " + normaliseChannel(channels[w.to]).dye.name + " " + pct(M[w.from][w.to]) : "")
      + "; controls: unstained + " + comp.filter((r) => r.type === "Single stain").length + " single stains + "
      + comp.filter((r) => r.type === "FMO").length + " FMO. Spillover values are model estimates, confirm with single-stain controls."
      + (countCustom(channels, opts) ? " " + countCustom(channels, opts) + " cell(s) hand-edited by the user." : "");
  }

  /** A starting panel: a T-cell example with a bright dye on a weak marker and two tandems. */
  const EXAMPLE = [
    { dye: "BV421", antigen: "CD3", abundance: "High" },
    { dye: "FITC", antigen: "CD4", abundance: "High" },
    { dye: "PE", antigen: "IL-17A", abundance: "Low" },
    { dye: "PerCP-Cy5.5", antigen: "CD8", abundance: "Medium" },
    { dye: "APC", antigen: "Foxp3", abundance: "Medium" },
    { dye: "APC-Cy7", antigen: "CD45", abundance: "High" },
  ];

  XK.flowPanel = { DYES, ABUNDANCE, SENSITIVITY, MIN_CHANNELS, MAX_CHANNELS, SPILL_HIGH, SPILL_MOD, LASER_NAMES, EXAMPLE,
    byId, emissionBetween, excitationAt, detectorFor, spillover, spilloverMatrix, modelMatrix, shotNoiseSpread, customCells, countCustom,
    overrideKey, parsePercent, sanitiseOverrides, serialiseOverrides, parseOverrides, pruneOverrides, detectorClashes, panelAlerts,
    scorePanel, compensationChecklist, summaryLine, pct, normaliseChannel };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.flowPanel;
})(typeof globalThis !== "undefined" ? globalThis : this);
