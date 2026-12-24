/* Five biochemistry equations, each as a curve you can move with a slider. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const NS = "http://www.w3.org/2000/svg";

  const W = 700, H = 380, PAD = { top: 26, right: 20, bottom: 46, left: 62 };

  XK.registerTool({
    id: "biochem-sim", title: "Biochem equation visualizer", symbol: "Bs", category: "Proteins, Assays & Plots",
    needs: ["biochem", "figui"],
    remember: false,
    summary: "Hill, PCR, titration, FRET and peak resolution, each as a curve you can move.",
    keywords: "hill equation cooperativity pcr efficiency plateau titration buffer capacity van slyke fret forster chromatography resolution gaussian simulator sandbox",
    render(root) {
      const F = XK.figui, B = XK.biochem;
      let svg = null;

      const TABS = [
        { id: "hill", label: "Hill & cooperativity" },
        { id: "pcr", label: "PCR & plateau" },
        { id: "titration", label: "Titration & capacity" },
        { id: "fret", label: "FRET vs distance" },
        { id: "chrom", label: "Peak resolution" },
      ];
      let active = "hill";

      const state = {
        hill: { n: 2, Kd: 10 },
        pcr: { E: 0.95, ratio: 10, threshold: 1e4 },
        titration: { system: "phosphate", equiv: 1.5, temp: 25 },
        fret: { pair: "cfp-yfp", R0: 4.9, r: 5 },
        chrom: { dt: 4, sigma: 1, ratio: 1 },
      };

      const tabBar = h("div", { class: "sim-tabs" });
      const controls = h("div", { class: "sim-controls" });
      const metrics = h("div", { class: "sim-metrics" });
      const stage = h("div", { class: "fig-stage" });
      const report = h("div", { class: "card" });

      TABS.forEach((t) => {
        const b = h("button", { type: "button", class: "sim-tab", "data-tab": t.id }, t.label);
        b.addEventListener("click", () => { active = t.id; render(); });
        tabBar.appendChild(b);
      });

      F.frame(root, {
        controls: [tabBar, controls, metrics],
        stage: [stage, F.exportBar(() => svg, "biochem")],
        below: report,
      });

      /** A labelled slider that redraws as it moves, without rebuilding its own DOM. */
      function slider(label, value, min, max, step, format, onInput) {
        const out = h("span", { class: "sim-value" }, format(value));
        const input = h("input", { type: "range", min, max, step, value });
        input.addEventListener("input", () => {
          const v = Number(input.value);
          out.textContent = format(v);
          onInput(v);
          drawOnly();
        });
        return h("label", { class: "sim-slider" }, h("span", { class: "sim-label" }, label, out), input);
      }

      function select(label, value, options, onChange) {
        const sel = F.select(value, options, (e) => { onChange(e.target.value); render(); });
        return F.field(label, sel);
      }

      /* ---------------- drawing primitives ---------------- */

      const el = (name, attrs, text) => {
        const n = document.createElementNS(NS, name);
        for (const k in attrs) if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, String(attrs[k]));
        if (text !== undefined) n.textContent = text;
        return n;
      };

      /** A plot area with linear or log x, and the axes drawn for it. */
      function chart(opts) {
        const { xMin, xMax, yMin, yMax, xLabel, yLabel, logX, title, height } = opts;
        const h2 = height || H;
        const g = el("svg", { viewBox: `0 0 ${W} ${h2}`, width: "100%", height: h2, xmlns: NS,
          "font-family": "system-ui, sans-serif" });
        g.appendChild(el("rect", { x: 0, y: 0, width: W, height: h2, fill: "#fff" }));
        const px = (x) => {
          const f = logX ? (Math.log10(x) - Math.log10(xMin)) / (Math.log10(xMax) - Math.log10(xMin))
            : (x - xMin) / (xMax - xMin);
          return PAD.left + f * (W - PAD.left - PAD.right);
        };
        const py = (y) => PAD.top + (1 - (y - yMin) / (yMax - yMin)) * (h2 - PAD.top - PAD.bottom);

        g.appendChild(el("line", { x1: PAD.left, y1: py(yMin), x2: W - PAD.right, y2: py(yMin), stroke: "#1a1a1a", "stroke-width": 1 }));
        g.appendChild(el("line", { x1: PAD.left, y1: PAD.top, x2: PAD.left, y2: py(yMin), stroke: "#1a1a1a", "stroke-width": 1 }));

        const ticksX = logX
          ? (() => { const out = []; for (let e = Math.ceil(Math.log10(xMin)); e <= Math.log10(xMax); e++) out.push(Math.pow(10, e)); return out; })()
          : Array.from({ length: 6 }, (_, i) => xMin + (i / 5) * (xMax - xMin));
        for (const t of ticksX) {
          g.appendChild(el("line", { x1: px(t), y1: py(yMin), x2: px(t), y2: py(yMin) + 4, stroke: "#6e6e73" }));
          g.appendChild(el("text", { x: px(t), y: py(yMin) + 17, "font-size": 11, fill: "#6e6e73", "text-anchor": "middle" },
            logX ? fmtSci(t) : trim(t)));
        }
        for (let i = 0; i <= 4; i++) {
          const v = yMin + (i / 4) * (yMax - yMin);
          g.appendChild(el("line", { x1: PAD.left - 4, y1: py(v), x2: W - PAD.right, y2: py(v),
            stroke: i === 0 ? "#1a1a1a" : "#eceef0" }));
          g.appendChild(el("text", { x: PAD.left - 8, y: py(v) + 4, "font-size": 11, fill: "#6e6e73", "text-anchor": "end" }, trim(v)));
        }
        if (xLabel) g.appendChild(el("text", { x: (PAD.left + W - PAD.right) / 2, y: h2 - 8, "font-size": 12, fill: "#1a1a1a", "text-anchor": "middle" }, xLabel));
        if (yLabel) g.appendChild(el("text", { x: 14, y: (PAD.top + py(yMin)) / 2, "font-size": 12, fill: "#1a1a1a",
          "text-anchor": "middle", transform: `rotate(-90 14 ${(PAD.top + py(yMin)) / 2})` }, yLabel));
        if (title) g.appendChild(el("text", { x: PAD.left, y: 16, "font-size": 12, fill: "#6e6e73" }, title));
        return { g, px, py };
      }

      const trim = (v) => {
        const a = Math.abs(v);
        if (a >= 1000 || (a < 0.01 && a > 0)) return fmtSci(v);
        return String(Math.round(v * 1000) / 1000);
      };
      const fmtSci = (v) => {
        if (v === 0) return "0";
        const e = Math.floor(Math.log10(Math.abs(v)));
        const m = v / Math.pow(10, e);
        return (Math.abs(m - 1) < 1e-9 ? "10" : trimPlain(m) + "x10") + "^" + e;
      };
      const trimPlain = (v) => String(Math.round(v * 100) / 100);

      /** A polyline through a function, sampled across the plot. */
      function curve(c, fn, opts) {
        const o = opts || {};
        const steps = o.steps || 240;
        const pts = [];
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = o.logX
            ? Math.pow(10, Math.log10(o.xMin) + t * (Math.log10(o.xMax) - Math.log10(o.xMin)))
            : o.xMin + t * (o.xMax - o.xMin);
          const y = fn(x);
          if (!Number.isFinite(y)) continue;
          pts.push(`${c.px(x).toFixed(2)},${c.py(Math.max(o.clampMin === undefined ? -Infinity : o.clampMin,
            Math.min(o.clampMax === undefined ? Infinity : o.clampMax, y))).toFixed(2)}`);
        }
        return el("polyline", { points: pts.join(" "), fill: "none", stroke: o.stroke || "#0a66ff",
          "stroke-width": o.width || 2, "stroke-dasharray": o.dash || null, opacity: o.opacity || 1 });
      }

      function metric(label, value, note) {
        return h("div", { class: "sim-metric" }, h("b", null, value), h("span", null, label),
          note ? h("em", null, note) : null);
      }

      /* ---------------- the five tabs ---------------- */

      const VIEWS = {
        hill() {
          const s = state.hill;
          const xMin = s.Kd / 1000, xMax = s.Kd * 1000;
          const c = chart({ xMin, xMax, yMin: 0, yMax: 1, logX: true, xLabel: "Ligand [L]", yLabel: "Fraction bound",
            title: "Hill equation" });
          // The non-cooperative curve stays on screen as the thing to compare against.
          c.g.appendChild(curve(c, (x) => B.hill(x, 1, s.Kd), { xMin, xMax, logX: true, stroke: "#9aa0a6", dash: "5 4", width: 1.5 }));
          c.g.appendChild(curve(c, (x) => B.hill(x, s.n, s.Kd), { xMin, xMax, logX: true, stroke: "#0a66ff" }));

          const ec10 = B.ecFraction(0.1, s.n, s.Kd), ec90 = B.ecFraction(0.9, s.n, s.Kd);
          for (const [x, label] of [[ec10, "EC10"], [ec90, "EC90"]]) {
            c.g.appendChild(el("line", { x1: c.px(x), y1: PAD.top, x2: c.px(x), y2: c.py(0), stroke: "#d4342c", "stroke-dasharray": "3 3", opacity: 0.6 }));
            c.g.appendChild(el("text", { x: c.px(x), y: PAD.top - 6, "font-size": 10, fill: "#d4342c", "text-anchor": "middle" }, label));
          }
          c.g.appendChild(el("rect", { x: c.px(ec10), y: PAD.top, width: Math.max(0, c.px(ec90) - c.px(ec10)),
            height: c.py(0) - PAD.top, fill: "#d4342c", "fill-opacity": 0.06 }));

          const window90 = ec90 / ec10;
          return {
            svg: c.g,
            metrics: [metric("Hill coefficient", s.n.toFixed(2), s.n > 1 ? "positive cooperativity" : s.n < 1 ? "negative" : "independent sites"),
              metric("EC10 → EC90", window90.toFixed(1) + "-fold", "81^(1/n)"),
              metric("EC50", trim(s.Kd), "= Kd by definition")],
            formula: "theta = [L]^n / (Kd^n + [L]^n); n = " + s.n.toFixed(2) + ", Kd = " + trim(s.Kd)
              + "; EC10 = " + trim(ec10) + ", EC90 = " + trim(ec90) + ", window = " + window90.toFixed(1) + "-fold",
            controls: [
              slider("Hill coefficient n", s.n, 0.5, 4, 0.05, (v) => v.toFixed(2), (v) => { s.n = v; }),
              slider("Kd", s.Kd, 0.1, 100, 0.1, (v) => trim(v), (v) => { s.Kd = v; }),
            ],
            note: "The dashed line is n = 1, the same Kd without cooperativity. Raising n does not move the midpoint - "
              + "it narrows the range of ligand over which the response happens, from about 81-fold at n = 1 to about "
              + "3-fold at n = 4.",
          };
        },

        pcr() {
          const s = state.pcr;
          const cycles = 40, Nmax = 1e10, N0 = 10;
          const c = chart({ xMin: 0, xMax: cycles, yMin: 0, yMax: 11, xLabel: "Cycle", yLabel: "log10 copies",
            title: "Amplification" });
          const r = Math.log(1 + s.E);
          const logy = (v) => Math.log10(Math.max(1, v));
          for (const [start, stroke] of [[N0, "#0a66ff"], [N0 * s.ratio, "#1f9d63"]]) {
            c.g.appendChild(curve(c, (n) => logy(B.pcrIdeal(n, start, s.E)), { xMin: 0, xMax: cycles, stroke, dash: "5 4", width: 1.4, opacity: 0.8 }));
            c.g.appendChild(curve(c, (n) => logy(B.pcrLogistic(n, start, Nmax, r)), { xMin: 0, xMax: cycles, stroke, width: 2.2 }));
          }
          const thLog = logy(s.threshold);
          c.g.appendChild(el("line", { x1: PAD.left, y1: c.py(thLog), x2: W - PAD.right, y2: c.py(thLog),
            stroke: "#d4342c", "stroke-dasharray": "4 3" }));
          c.g.appendChild(el("text", { x: W - PAD.right, y: c.py(thLog) - 5, "font-size": 10, fill: "#d4342c", "text-anchor": "end" }, "threshold"));

          const ct1 = B.cycleAtThreshold(s.threshold, N0, s.E);
          const ct2 = B.cycleAtThreshold(s.threshold, N0 * s.ratio, s.E);
          const dct = B.deltaCt(N0, N0 * s.ratio, s.E);
          return {
            svg: c.g,
            metrics: [metric("Efficiency", (s.E * 100).toFixed(0) + "%", s.E > 1 ? "above 100% means inhibition or a bad curve" : null),
              metric("ΔCt", dct.toFixed(2) + " cycles", s.ratio + "-fold more template"),
              metric("Ct", ct1.toFixed(2) + " / " + ct2.toFixed(2), "low / high template")],
            formula: "N = N0 (1 + E)^n with E = " + s.E.toFixed(2) + "; plateau N = Nmax / (1 + (Nmax/N0 - 1) e^(-rn)). "
              + "Ct " + ct1.toFixed(2) + " vs " + ct2.toFixed(2) + " for a " + s.ratio + "-fold difference, dCt = " + dct.toFixed(2),
            controls: [
              slider("Efficiency E", s.E, 0.7, 1.05, 0.01, (v) => (v * 100).toFixed(0) + "%", (v) => { s.E = v; }),
              slider("Template ratio", s.ratio, 2, 100, 1, (v) => v + "x", (v) => { s.ratio = v; }),
              slider("Threshold (copies)", Math.log10(s.threshold), 2, 8, 0.1, (v) => fmtSci(Math.pow(10, v)), (v) => { s.threshold = Math.pow(10, v); }),
            ],
            note: "Dashed lines are the ideal exponential, solid ones the same reaction once primers and nucleotides "
              + "start running out. They agree only while the curve is still exponential, which is why Ct is read there "
              + "and not from the plateau. At perfect efficiency a tenfold difference in template is 3.32 cycles; "
              + "below it the same difference costs more.",
          };
        },

        titration() {
          const s = state.titration;
          const pKa = B.pKaAt(s.system, s.temp);
          const C = 0.1, maxEq = pKa.length + 0.5;
          const top = chart({ xMin: 0, xMax: maxEq, yMin: 0, yMax: 14, xLabel: "Equivalents of strong base",
            yLabel: "pH", title: (B.SYSTEMS[s.system] || {}).label + " at " + s.temp + " °C", height: 250 });
          // The buffering regions, which are what the curve is read for.
          for (const p of pKa) {
            const lo = B.equivalentsAtPH(p - 1, pKa, C), hi = B.equivalentsAtPH(p + 1, pKa, C);
            top.g.appendChild(el("rect", { x: top.px(Math.max(0, lo)), y: top.py(Math.min(14, p + 1)),
              width: Math.max(0, top.px(Math.min(maxEq, hi)) - top.px(Math.max(0, lo))),
              height: Math.max(0, top.py(p - 1) - top.py(p + 1)), fill: "#0a66ff", "fill-opacity": 0.08 }));
            top.g.appendChild(el("text", { x: top.px(Math.max(0, lo)) + 4, y: top.py(p) - 4, "font-size": 10, fill: "#0a66ff" },
              "pKa " + p.toFixed(2)));
          }
          top.g.appendChild(curve(top, (b) => B.pHAtEquivalents(b, pKa, C), { xMin: 0.001, xMax: maxEq, stroke: "#0a66ff", steps: 180 }));
          const pHnow = B.pHAtEquivalents(s.equiv, pKa, C);
          top.g.appendChild(el("circle", { cx: top.px(s.equiv), cy: top.py(pHnow), r: 5, fill: "#d4342c" }));

          const bot = chart({ xMin: 0, xMax: 14, yMin: 0, yMax: 0.09, xLabel: "pH",
            yLabel: "β (mol/L per pH)", title: "Buffer capacity (Van Slyke)", height: 200 });
          // Water's own capacity runs away at both extremes; clamp it to the frame rather than
          // drawing outside the axes.
          bot.g.appendChild(curve(bot, (pH) => B.bufferCapacity(pH, pKa, C),
            { xMin: 0.05, xMax: 13.95, stroke: "#7a3ff2", steps: 280, clampMin: 0, clampMax: 0.09 }));
          bot.g.appendChild(el("line", { x1: bot.px(pHnow), y1: PAD.top, x2: bot.px(pHnow), y2: bot.py(0), stroke: "#d4342c", "stroke-dasharray": "3 3" }));

          // Two figures in one exported file, stacked.
          const wrap = el("svg", { viewBox: `0 0 ${W} 450`, width: "100%", height: 450, xmlns: NS });
          wrap.appendChild(el("rect", { x: 0, y: 0, width: W, height: 450, fill: "#fff" }));
          const g1 = el("g", {}); g1.appendChild(top.g); wrap.appendChild(g1);
          const g2 = el("g", { transform: "translate(0 250)" }); g2.appendChild(bot.g); wrap.appendChild(g2);

          const beta = B.bufferCapacity(pHnow, pKa, C);
          return {
            svg: wrap,
            metrics: [metric("pH", pHnow.toFixed(2), s.equiv.toFixed(2) + " equivalents"),
              metric("Buffer capacity", beta.toFixed(4), beta < 0.01 ? "outside any buffering region" : "mol/L per pH unit"),
              metric("pKa values", pKa.map((p) => p.toFixed(2)).join(", "), s.system === "tris" ? "shifted by temperature" : null)],
            formula: (B.SYSTEMS[s.system] || {}).label + " at " + s.temp + " C, pKa " + pKa.map((p) => p.toFixed(2)).join("/")
              + ": " + s.equiv.toFixed(2) + " equivalents of strong base gives pH " + pHnow.toFixed(2)
              + ", buffer capacity " + beta.toFixed(4) + " mol/L per pH",
            controls: [
              select("System", s.system, Object.entries(B.SYSTEMS).map(([k, v]) => ({ value: k, label: v.label })), (v) => { s.system = v; }),
              slider("Equivalents of base", s.equiv, 0, maxEq, 0.01, (v) => v.toFixed(2), (v) => { s.equiv = v; }),
              slider("Temperature", s.temp, 4, 37, 1, (v) => v + " °C", (v) => { s.temp = v; }),
            ],
            note: "Shaded bands are pKa ± 1, where the buffer actually works, and the lower plot is the same thing "
              + "as a number. Tris is the one to watch: its pKa moves "
              + Math.abs(B.TRIS_DPK_DT).toFixed(3) + " per degree, so a buffer titrated on a warm bench is a different pH "
              + "in a cold room - about 0.6 units between 25 and 4 °C.",
          };
        },

        fret() {
          const s = state.fret;
          const pair = B.DYE_PAIRS.find((p) => p.id === s.pair);
          const R0 = pair && pair.R0 ? pair.R0 : s.R0;
          const c = chart({ xMin: 1, xMax: 12, yMin: 0, yMax: 1, xLabel: "Separation r (nm)",
            yLabel: "Transfer efficiency E", title: "FRET" });
          c.g.appendChild(curve(c, (r) => B.fret(r, R0), { xMin: 1, xMax: 12, stroke: "#0a66ff" }));
          // The usable window: outside roughly half to double R0 the measurement stops responding.
          c.g.appendChild(el("rect", { x: c.px(R0 * 0.5), y: PAD.top, width: c.px(R0 * 1.5) - c.px(R0 * 0.5),
            height: c.py(0) - PAD.top, fill: "#1f9d63", "fill-opacity": 0.07 }));
          c.g.appendChild(el("line", { x1: c.px(R0), y1: PAD.top, x2: c.px(R0), y2: c.py(0), stroke: "#1f9d63", "stroke-dasharray": "4 3" }));
          c.g.appendChild(el("text", { x: c.px(R0) + 4, y: PAD.top + 12, "font-size": 10, fill: "#1f9d63" }, "R0 = " + R0.toFixed(2) + " nm"));

          const E = B.fret(s.r, R0);
          c.g.appendChild(el("circle", { cx: c.px(s.r), cy: c.py(E), r: 5, fill: "#d4342c" }));
          // Donor and acceptor move in opposite directions by the same amount.
          c.g.appendChild(curve(c, (r) => 1 - B.fret(r, R0), { xMin: 1, xMax: 12, stroke: "#e07a10", dash: "5 4", width: 1.5 }));

          return {
            svg: c.g,
            metrics: [metric("Efficiency", (E * 100).toFixed(1) + "%", s.r.toFixed(2) + " nm apart"),
              metric("Donor remaining", ((1 - E) * 100).toFixed(1) + "%", "quenched by transfer"),
              metric("Half transfer at", R0.toFixed(2) + " nm", "the Forster radius")],
            formula: "E = 1 / (1 + (r/R0)^6) with R0 = " + R0.toFixed(2) + " nm and r = " + s.r.toFixed(2)
              + " nm gives E = " + (E * 100).toFixed(1) + "%; donor fluorescence falls to " + ((1 - E) * 100).toFixed(1) + "%",
            controls: [
              select("Dye pair", s.pair, B.DYE_PAIRS.map((p) => ({ value: p.id, label: p.label + (p.R0 ? " (R0 " + p.R0 + " nm)" : "") })), (v) => { s.pair = v; }),
              ...(pair && pair.R0 ? [] : [slider("R0", s.R0, 2, 8, 0.1, (v) => v.toFixed(1) + " nm", (v) => { s.R0 = v; })]),
              slider("Separation r", s.r, 1, 10, 0.1, (v) => v.toFixed(1) + " nm", (v) => { s.r = v; }),
            ],
            note: "The sixth power is what makes this a ruler and also what limits it: doubling the distance leaves a "
              + "sixty-fourth of the transfer. Inside the shaded band the signal responds to distance; outside it the "
              + "readout is near 0 or near 1 and a change in r barely moves it. The dashed line is the donor's own "
              + "fluorescence, which is what is usually measured.",
          };
        },

        chrom() {
          const s = state.chrom;
          const mu1 = 6, mu2 = 6 + s.dt;
          const a1 = 1, a2 = 1 / s.ratio;
          const xMin = 0, xMax = 20;
          const peak = Math.max(a1, a2, 1);
          const c = chart({ xMin, xMax, yMin: 0, yMax: peak * 1.15, xLabel: "Retention time (arbitrary)",
            yLabel: "Signal", title: "Two components" });
          c.g.appendChild(curve(c, (x) => B.gaussian(x, a1, mu1, s.sigma), { xMin, xMax, stroke: "#9aa0a6", dash: "5 4", width: 1.4 }));
          c.g.appendChild(curve(c, (x) => B.gaussian(x, a2, mu2, s.sigma), { xMin, xMax, stroke: "#9aa0a6", dash: "5 4", width: 1.4 }));
          c.g.appendChild(curve(c, (x) => B.gaussian(x, a1, mu1, s.sigma) + B.gaussian(x, a2, mu2, s.sigma),
            { xMin, xMax, stroke: "#0a66ff", width: 2.2, steps: 400 }));

          const Rs = B.resolution(s.dt, s.sigma, s.sigma);
          const verdict = Rs >= 1.5 ? "baseline separated" : Rs >= 1 ? "resolved, with overlap"
            : Rs >= 0.6 ? "a shoulder, not two peaks" : "one peak";
          return {
            svg: c.g,
            metrics: [metric("Resolution Rs", Rs.toFixed(2), verdict),
              metric("Peak ratio", "1 : " + (1 / a2).toFixed(0), a2 < 0.05 ? "the minor peak is easily missed" : null),
              metric("Separation", s.dt.toFixed(1) + " / σ " + s.sigma.toFixed(2), "2(σ1+σ2) = " + (2 * 2 * s.sigma).toFixed(2))],
            formula: "Rs = dt / (2(s1 + s2)) = " + s.dt.toFixed(2) + " / (2 x " + (2 * s.sigma).toFixed(2)
              + ") = " + Rs.toFixed(2) + " (" + verdict + "); peak ratio 1 : " + (1 / a2).toFixed(0),
            controls: [
              slider("Peak separation", s.dt, 0.5, 10, 0.1, (v) => v.toFixed(1), (v) => { s.dt = v; }),
              slider("Peak width σ", s.sigma, 0.2, 3, 0.05, (v) => v.toFixed(2), (v) => { s.sigma = v; }),
              slider("Height ratio 1 : x", s.ratio, 1, 100, 1, (v) => "1 : " + v, (v) => { s.ratio = v; }),
            ],
            note: "Rs of 1.5 is baseline separation. The number alone is not the whole story: at a height ratio of "
              + "1:100 a pair at Rs 1.0 still hides the minor component inside the tail of the major one, which is why "
              + "the two dashed components are drawn under the solid trace.",
          };
        },
      };

      /* ---------------- rendering ---------------- */

      let view = null;

      function drawOnly() {
        // Called while a slider moves: recompute the curve and swap the figure, leaving every
        // control, and the slider under the pointer, exactly where it is.
        view = VIEWS[active]();
        stage.textContent = "";
        svg = view.svg;
        stage.appendChild(svg);
        renderMetrics();
        renderReport();
      }

      function renderMetrics() {
        metrics.textContent = "";
        view.metrics.forEach((m) => metrics.appendChild(m));
      }

      function renderReport() {
        report.textContent = "";
        report.appendChild(h("p", { class: "note" }, view.note));
        const f = XK.formulaBar(view.formula);
        if (f) report.appendChild(f);
      }

      function render() {
        for (const b of tabBar.children) b.classList.toggle("is-active", b.dataset.tab === active);
        view = VIEWS[active]();
        controls.textContent = "";
        view.controls.forEach((c) => controls.appendChild(c));
        stage.textContent = "";
        svg = view.svg;
        stage.appendChild(svg);
        renderMetrics();
        renderReport();
      }

      render();
    },
  });
})(window.XK);
