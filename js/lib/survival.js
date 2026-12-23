/* Survival analysis for the Kaplan-Meier tool: the product-limit estimator with Greenwood standard errors,
   the median survival time, the log-rank (Mantel-Cox) test for two or more groups, pairwise log-rank tests
   with a Holm adjustment, the log-rank estimate of the hazard ratio, survival at a chosen time and the
   number at risk.  Pure functions, no DOM; XK.biostats supplies the chi-square and normal tails.
   Every number is checked against independent computations in tests/survival-roc.test.js (the call that
   produced each expected value is named there).

   Conventions, stated once so the tool and the Methods text can repeat them:
   - Status is 1 for an event and 0 for a censored observation; a time of 0 or less is not accepted.
   - S(t) is right-continuous: it drops at an event time, so S(t) is the value at t after the events at t.
   - Greenwood: Var S(t) = S(t)^2 * sum d_i / (n_i (n_i - d_i)) over event times t_i <= t.
   - Confidence bands: "loglog" (default) is the exponential Greenwood interval, S^exp(+-z * se_ll) with
     se_ll = sqrt(sum d/(n(n-d))) / |ln S|, which stays inside [0, 1]; "plain" is S +- z * se, clipped to [0, 1].
   - Median survival: the smallest time at which S(t) <= 0.5; its interval is read where the upper and lower
     confidence limits first reach 0.5 (Brookmeyer and Crowley, 1982, applied to the chosen band).
   - Hazard ratio: the log-rank estimator exp((O - E) / V) with a Wald interval exp((O - E) / V +- z / sqrt(V)),
     where O, E and V are the observed events, the expected events and the hypergeometric variance of the log-rank
     statistic. It is not the Cox partial-likelihood estimate and can differ from it when the groups are far apart. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const B = new Proxy({}, { get: (_, k) => {
    if (!XK.biostats && typeof require === "function") { require("./stats.js"); require("./biostats.js"); }
    if (!XK.biostats) throw new Error("survival.js needs biostats.js");
    return XK.biostats[k];
  } });
  const Z95 = 1.959963984540054;
  const zOf = (level) => (level === undefined || level === 0.95 ? Z95 : root.XK.stats.normInv(1 - (1 - level) / 2));

  // ---------- reading a table ----------
  const COL = {
    time: ["time", "t", "days", "day", "months", "month", "weeks", "years", "os", "pfs", "dfs", "efs", "survivaltime", "futime", "followup", "duration"],
    status: ["status", "event", "events", "death", "dead", "censor", "censored", "outcome", "e", "delta", "cens", "eventobserved"],
    group: ["group", "arm", "treatment", "cohort", "condition", "strata", "stratum", "genotype", "class", "cluster", "id_group"],
  };
  const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]/g, "");
  const EVENT_WORDS = new Set(["1", "true", "yes", "y", "event", "dead", "death", "died", "deceased", "progressed", "progression", "relapse", "relapsed"]);
  const CENSOR_WORDS = new Set(["0", "false", "no", "n", "censored", "censor", "alive", "survived", "none"]);

  function splitRows(text) {
    const lines = String(text || "").replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "" && !/^\s*#/.test(l));
    const sep = lines.some((l) => l.includes("\t")) ? /\t/ : lines.some((l) => l.includes(",")) ? /\s*,\s*/ : lines.some((l) => l.includes(";")) ? /\s*;\s*/ : /\s+/;
    return lines.map((l) => l.trim().split(sep).map((c) => c.trim().replace(/^"(.*)"$/, "$1")));
  }

  /**
   * Parse Time, Status and (optionally) Group columns. Returns {records:[{time,status,group}], groups:[names in first-seen order],
   * dropped:[{row, why}], header}. Rows that cannot be used are dropped and reported, never repaired.
   */
  function parseTable(text) {
    const rows = splitRows(text);
    const out = { records: [], groups: [], dropped: [], header: null };
    if (!rows.length) return out;
    let idx = { time: 0, status: 1, group: 2 }, start = 0;
    const first = rows[0];
    const firstIsHeader = first.length >= 2 && !isFinite(parseFloat(first[0])) || (first.length >= 2 && Object.keys(COL).some((k) => first.some((c) => COL[k].includes(norm(c)))) && !isFinite(Number(first[0])));
    if (firstIsHeader) {
      start = 1; out.header = first;
      const find = (k, fallback) => {
        const i = first.findIndex((c) => COL[k].includes(norm(c)));
        return i >= 0 ? i : fallback;
      };
      const t = find("time", 0);
      let s = find("status", t === 1 ? 0 : 1);
      if (s === t) s = t === 0 ? 1 : 0;
      let g = find("group", -1);
      if (g < 0) g = [0, 1, 2].find((i) => i !== t && i !== s && i < first.length);
      idx = { time: t, status: s, group: g === undefined ? -1 : g };
    } else if (first.length < 3) idx.group = -1;
    rows.slice(start).forEach((r, i) => {
      const line = i + start + 1;
      const time = Number(String(r[idx.time]).replace(/,/g, ""));
      if (!isFinite(time) || r[idx.time] === "" || r[idx.time] === undefined) { out.dropped.push({ row: line, why: "time is not a number" }); return; }
      if (!(time > 0)) { out.dropped.push({ row: line, why: "time must be greater than 0" }); return; }
      const sw = norm(r[idx.status]);
      let status;
      if (EVENT_WORDS.has(sw)) status = 1; else if (CENSOR_WORDS.has(sw)) status = 0;
      else { out.dropped.push({ row: line, why: "status must be 1 (event) or 0 (censored)" }); return; }
      const group = idx.group >= 0 && r[idx.group] !== undefined && r[idx.group] !== "" ? String(r[idx.group]) : (idx.group >= 0 ? "(blank)" : "All");
      out.records.push({ time, status, group });
      if (!out.groups.includes(group)) out.groups.push(group);
    });
    return out;
  }

  // ---------- Kaplan-Meier ----------
  /**
   * times, status: parallel arrays. opts: {ci: "loglog" | "plain", level: 0.95}.
   * Returns {n, events, censored, steps:[{t, nRisk, nEvent, nCens, S, se, lo, hi}], censorMarks:[{t, S}], median, medianLo, medianHi,
   * ci, level}. steps[0] is time 0 with S = 1. median* are null when the curve never reaches 0.5 (not reached).
   */
  function kaplanMeier(times, status, opts) {
    opts = opts || {};
    const ci = opts.ci === "plain" ? "plain" : "loglog", z = zOf(opts.level), n = times.length;
    const idx = times.map((_, i) => i).sort((a, b) => times[a] - times[b]);
    const ts = [], at = new Map();
    for (const i of idx) {
      const t = times[i];
      if (!at.has(t)) { at.set(t, { t, d: 0, c: 0 }); ts.push(at.get(t)); }
      if (status[i]) at.get(t).d++; else at.get(t).c++;
    }
    const steps = [{ t: 0, nRisk: n, nEvent: 0, nCens: 0, S: 1, se: 0, lo: 1, hi: 1 }];
    const censorMarks = [];
    let atRisk = n, S = 1, gsum = 0, events = 0, censored = 0;
    for (const e of ts) {
      if (e.d > 0) {
        S *= 1 - e.d / atRisk;
        gsum += atRisk > e.d ? e.d / (atRisk * (atRisk - e.d)) : NaN;
        events += e.d;
      }
      censored += e.c;
      const se = S > 0 ? S * Math.sqrt(gsum) : (S === 0 ? 0 : NaN);
      let lo, hi;
      if (S >= 1) { lo = 1; hi = 1; }
      else if (S <= 0) { lo = 0; hi = 0; }
      else if (ci === "plain") { lo = Math.max(0, S - z * se); hi = Math.min(1, S + z * se); }
      else {
        const sell = Math.sqrt(gsum) / Math.abs(Math.log(S));
        lo = Math.pow(S, Math.exp(z * sell)); hi = Math.pow(S, Math.exp(-z * sell));
      }
      steps.push({ t: e.t, nRisk: atRisk, nEvent: e.d, nCens: e.c, S, se, lo, hi });
      for (let k = 0; k < e.c; k++) censorMarks.push({ t: e.t, S });
      atRisk -= e.d + e.c;
    }
    const firstBelow = (key) => { const s = steps.find((x) => x.t > 0 && x[key] <= 0.5); return s ? s.t : null; };
    return { n, events, censored, steps, censorMarks, ci, level: opts.level || 0.95,
      median: firstBelow("S"), medianLo: firstBelow("lo"), medianHi: firstBelow("hi") };
  }

  /** S(t) with its interval at a time (the last step at or before t). */
  function survivalAt(km, t) {
    let s = km.steps[0];
    for (const x of km.steps) { if (x.t <= t) s = x; else break; }
    return { t, S: s.S, lo: s.lo, hi: s.hi, se: s.se, beyond: t > km.steps[km.steps.length - 1].t };
  }

  /** Subjects still under observation at time t (time >= t). */
  const numberAtRisk = (times, t) => times.reduce((a, x) => a + (x >= t ? 1 : 0), 0);

  // ---------- log-rank ----------
  function solve(A, b) {
    const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((r, i) => r[n] / r[i]);
  }

  /**
   * groups: [{name, times, status}]. Log-rank (Mantel-Cox) test with weight 1 at every event time.
   * Returns {chi2, df, p, k, O, E, V, groups:[{name, n, events, O, E}]} where V is the covariance matrix of (O - E)
   * over all groups (rank k - 1). Null when fewer than two groups have data or there is no event.
   */
  function logRank(groups) {
    const g = groups.filter((x) => x.times.length);
    const k = g.length;
    if (k < 2) return null;
    const all = new Map();
    g.forEach((grp, gi) => grp.times.forEach((t, i) => {
      if (!all.has(t)) all.set(t, g.map(() => ({ n: 0, d: 0 })));
      const cell = all.get(t)[gi];
      cell.n++; if (grp.status[i]) cell.d++;
    }));
    const ts = Array.from(all.keys()).sort((a, b) => a - b);
    const nAt = g.map((x) => x.times.length);
    const O = g.map(() => 0), E = g.map(() => 0);
    const V = g.map(() => g.map(() => 0));
    let total = 0;
    for (const t of ts) {
      const cells = all.get(t);
      const ntot = nAt.reduce((a, b) => a + b, 0), d = cells.reduce((a, c) => a + c.d, 0);
      if (d > 0 && ntot > 0) {
        const f = ntot > 1 ? (ntot - d) / (ntot - 1) : 0;
        for (let a = 0; a < k; a++) {
          O[a] += cells[a].d; E[a] += d * nAt[a] / ntot;
          for (let b = 0; b < k; b++) V[a][b] += d * (nAt[a] / ntot) * ((a === b ? 1 : 0) - nAt[b] / ntot) * f;
        }
        total += d;
      }
      for (let a = 0; a < k; a++) nAt[a] -= cells[a].n;
    }
    if (!total) return null;
    const diff = O.map((o, i) => o - E[i]);
    // Drop the last group: the k - 1 remaining differences are linearly independent.
    const Vr = V.slice(0, k - 1).map((r) => r.slice(0, k - 1)), dr = diff.slice(0, k - 1);
    const sol = solve(Vr, dr);
    const chi2 = sol ? dr.reduce((a, x, i) => a + x * sol[i], 0) : NaN;
    return { chi2, df: k - 1, p: isFinite(chi2) ? B.chi2SF(Math.max(chi2, 0), k - 1) : NaN, k, O, E, V,
      groups: g.map((x, i) => ({ name: x.name, n: x.times.length, events: x.status.reduce((a, b) => a + b, 0), O: O[i], E: E[i] })) };
  }

  /** Log-rank estimate of the hazard ratio of group b relative to group a: exp((O_b - E_b) / V_bb) with a Wald interval. */
  function hazardRatio(a, b, opts) {
    const lr = logRank([a, b]);
    if (!lr) return null;
    const z = zOf(opts && opts.level), v = lr.V[1][1], lh = (lr.O[1] - lr.E[1]) / v, se = 1 / Math.sqrt(v);
    return { hr: Math.exp(lh), lo: Math.exp(lh - z * se), hi: Math.exp(lh + z * se), logHR: lh, se, O: lr.O, E: lr.E, V: v, chi2: lr.chi2, p: lr.p,
      ref: a.name, group: b.name };
  }

  /** Every pair, with a Holm-adjusted P over the family of pairs. */
  function pairwise(groups) {
    const out = [];
    for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
      const lr = logRank([groups[i], groups[j]]);
      if (lr) out.push({ i, j, a: groups[i].name, b: groups[j].name, chi2: lr.chi2, p: lr.p });
    }
    const order = out.map((_, i) => i).sort((x, y) => out[x].p - out[y].p);
    let run = 0;
    order.forEach((idx, rank) => { run = Math.max(run, Math.min(1, out[idx].p * (out.length - rank))); out[idx].padj = run; });
    return out;
  }

  /**
   * The whole analysis for a parsed table. opts: {ci, level, at (a time for S(t)), order (group names)}.
   * Returns {groups:[{name, times, status, km, atTime}], test (log-rank over all groups or null), pairs, hr (2 groups: B vs A) or hrs (vs first group)}.
   */
  function analyze(records, opts) {
    opts = opts || {};
    const names = opts.order && opts.order.length ? opts.order.filter((n) => records.some((r) => r.group === n)) : Array.from(new Set(records.map((r) => r.group)));
    const groups = names.map((name) => {
      const rs = records.filter((r) => r.group === name);
      const times = rs.map((r) => r.time), status = rs.map((r) => r.status);
      const km = kaplanMeier(times, status, opts);
      return { name, times, status, km, atTime: opts.at > 0 ? survivalAt(km, opts.at) : null };
    });
    const test = groups.length >= 2 ? logRank(groups) : null;
    const pairs = groups.length > 2 ? pairwise(groups) : [];
    const hrs = groups.length >= 2 ? groups.slice(1).map((g) => hazardRatio(groups[0], g, opts)).filter(Boolean) : [];
    return { groups, test, pairs, hrs, ci: opts.ci === "plain" ? "plain" : "loglog", level: opts.level || 0.95 };
  }

  // ---------- number formatting ----------
  const fmtTime = (t) => (t === null || t === undefined ? "not reached" : String(+Number(t).toPrecision(6)));

  // ---------- simulated sample data ----------
  // Both sets were generated once from a seeded Weibull model with random censoring; they are simulated, not patient or animal data.
  const SAMPLES = {
    xenograft: {
      label: "Mouse xenograft survival (simulated): Vehicle vs Treatment A vs Combination",
      data: "Day\tStatus\tGroup\n31\t1\tVehicle\n35\t1\tVehicle\n7\t1\tVehicle\n42\t1\tVehicle\n40\t1\tVehicle\n22\t1\tVehicle\n19\t1\tVehicle\n20\t0\tVehicle\n17\t1\tVehicle\n16\t1\tVehicle\n31\t1\tTreatment A\n41\t1\tTreatment A\n19\t1\tTreatment A\n36\t1\tTreatment A\n21\t0\tTreatment A\n50\t1\tTreatment A\n21\t1\tTreatment A\n10\t1\tTreatment A\n29\t1\tTreatment A\n34\t1\tTreatment A\n4\t0\tCombination\n29\t0\tCombination\n49\t1\tCombination\n60\t0\tCombination\n37\t1\tCombination\n50\t1\tCombination\n33\t1\tCombination\n42\t1\tCombination\n18\t0\tCombination\n60\t0\tCombination",
      unit: "days", note: "Simulated data: 10 mice per arm, endpoint at tumour volume limit, animals alive on day 60 are censored.",
    },
    pfs: {
      label: "Clinical cohort progression-free survival (simulated)",
      data: "Months\tStatus\tGroup\n3.4\t1\tStandard\n18.0\t1\tStandard\n2.2\t0\tStandard\n18.6\t0\tStandard\n2.3\t1\tStandard\n2.5\t1\tStandard\n20.2\t1\tStandard\n29.7\t1\tStandard\n6.3\t1\tStandard\n10.0\t1\tStandard\n11.9\t1\tStandard\n19.9\t0\tStandard\n15.0\t0\tStandard\n3.5\t0\tStandard\n31.4\t0\tStandard\n13.0\t1\tStandard\n1.0\t1\tStandard\n8.4\t1\tStandard\n12.9\t1\tStandard\n19.0\t1\tStandard\n14.8\t1\tStandard\n3.7\t1\tStandard\n27.6\t1\tStandard\n1.3\t0\tStandard\n18.9\t0\tStandard\n3.5\t1\tStandard\n1.6\t1\tStandard\n12.9\t1\tStandard\n13.5\t1\tStandard\n18.4\t1\tStandard\n1.6\t1\tStandard\n4.4\t1\tStandard\n14.1\t1\tStandard\n9.9\t1\tStandard\n11.7\t1\tStandard\n3.7\t1\tStandard\n16.9\t0\tStandard\n6.7\t1\tStandard\n8.4\t1\tStandard\n10.8\t1\tStandard\n27.7\t1\tExperimental\n8.0\t1\tExperimental\n3.6\t1\tExperimental\n12.3\t1\tExperimental\n2.5\t1\tExperimental\n5.2\t1\tExperimental\n20.1\t0\tExperimental\n15.6\t1\tExperimental\n0.5\t0\tExperimental\n19.4\t1\tExperimental\n12.4\t1\tExperimental\n30.7\t0\tExperimental\n0.1\t0\tExperimental\n8.6\t1\tExperimental\n5.8\t0\tExperimental\n22.6\t0\tExperimental\n16.7\t0\tExperimental\n28.5\t0\tExperimental\n14.2\t1\tExperimental\n17.9\t1\tExperimental\n22.7\t1\tExperimental\n16.4\t1\tExperimental\n5.6\t1\tExperimental\n11.1\t1\tExperimental\n5.3\t1\tExperimental\n17.6\t0\tExperimental\n19.3\t0\tExperimental\n29.7\t1\tExperimental\n17.3\t1\tExperimental\n11.6\t1\tExperimental\n15.7\t0\tExperimental\n15.2\t1\tExperimental\n8.0\t1\tExperimental\n16.4\t1\tExperimental\n2.6\t1\tExperimental\n22.4\t1\tExperimental\n6.6\t1\tExperimental\n15.6\t1\tExperimental\n27.3\t0\tExperimental\n21.8\t1\tExperimental",
      unit: "months", note: "Simulated data: two arms of 40 patients with staggered entry; patients without progression at the data cut-off or lost to follow-up are censored.",
    },
  };

  const api = { parseTable, kaplanMeier, survivalAt, numberAtRisk, logRank, hazardRatio, pairwise, analyze, fmtTime, SAMPLES, Z95 };
  XK.survival = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
