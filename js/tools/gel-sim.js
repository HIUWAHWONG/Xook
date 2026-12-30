/* Virtual electrophoresis: run a gel before running the gel. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) n.setAttribute(k, String(v));
    if (text !== undefined) n.textContent = String(text);
    return n;
  };

  const DNA_PERCENTS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
  const PAGE_PERCENTS = [6, 8, 10, 12, 15, 18];
  const MAX_LANES = 6;

  XK.registerTool({
    id: "gel-sim", title: "Agarose & SDS-PAGE gel simulator", symbol: "Gel", category: "Cloning & Sequences",
    needs: ["figui", "plot", "gel"],
    summary: "Run an agarose or SDS-PAGE gel on screen: ladder, voltage and time, before you pour one.",
    keywords: "gel electrophoresis simulator agarose sds-page ladder 1kb plus 100bp dna ladder pageruler "
      + "precision plus dual color migration bromophenol blue dye front resolution virtual gel bands",
    render(root) {
      const F = XK.figui, G = XK.gelPhysics, P = G.PALETTE;

      const state = {
        mode: "dna",
        percent: "1",
        ladder: "1kb-plus",
        volts: 100,
        minutes: 45,
        lanes: [{ sizes: "5400, 1200", load: "40" }, { sizes: "3400, 2000", load: "40" }],
      };

      // An expected amplicon sent from the primer designer (XK.sendTo) is loaded as the first lane, consumed once.
      const piped = XK.consumePipe("gel-sim", root), amp = piped && XK.pipeData.ampliconFill(piped.payload);
      if (amp) state.lanes[0] = { sizes: String(amp.bp), load: "40" };

      const stage = h("div", { class: "gel-stage" });
      const alerts = h("div", { class: "gel-alerts" });
      const tip = h("div", { class: "gel-tip", role: "status" });
      let svg = null;

      // ---- controls ----
      const modeSel = F.select(state.mode, [{ value: "dna", label: "DNA · agarose" },
        { value: "protein", label: "Protein · SDS-PAGE" }], (e) => {
        state.mode = e.target.value;
        state.percent = state.mode === "dna" ? "1" : "12";
        state.ladder = state.mode === "dna" ? "1kb-plus" : "pageruler";
        state.lanes = state.mode === "dna"
          ? [{ sizes: "5400, 1200", load: "40" }, { sizes: "3400, 2000", load: "40" }]
          : [{ sizes: "72, 42", load: "1.5" }, { sizes: "95, 42", load: "1.5" }];
        state.volts = state.mode === "dna" ? 100 : 120;
        rebuild();
      });

      modeSel.setAttribute("aria-label", "Gel type");

      const percentSel = h("select", { "aria-label": "Gel percentage" });
      const ladderSel = h("select", { "aria-label": "Ladder" });
      const fillSelects = () => {
        percentSel.innerHTML = "";
        const list = state.mode === "dna" ? DNA_PERCENTS : PAGE_PERCENTS;
        for (const p of list) percentSel.appendChild(h("option", { value: String(p) }, p + "% " + (state.mode === "dna" ? "agarose" : "acrylamide")));
        if (state.mode === "protein") percentSel.appendChild(h("option", { value: "gradient" }, G.GRADIENT.label));
        percentSel.value = state.percent;
        ladderSel.innerHTML = "";
        for (const [id, l] of Object.entries(G.LADDERS[state.mode])) ladderSel.appendChild(h("option", { value: id }, l.label));
        ladderSel.value = state.ladder;
      };
      percentSel.addEventListener("change", () => { state.percent = percentSel.value; draw(); });
      ladderSel.addEventListener("change", () => { state.ladder = ladderSel.value; draw(); });

      const laneBox = h("div", { class: "gel-lanes" });
      const addBtn = h("button", { type: "button", class: "btn" }, "Add lane");
      addBtn.addEventListener("click", () => {
        if (state.lanes.length >= MAX_LANES) return;
        state.lanes.push({ sizes: "", load: state.mode === "dna" ? "40" : "1.5" });
        renderLanes(); draw();
      });

      function renderLanes() {
        laneBox.innerHTML = "";
        const unit = state.mode === "dna" ? "bp" : "kDa";
        const loadUnit = state.mode === "dna" ? "ng" : "µg";
        state.lanes.forEach((lane, i) => {
          const sizes = h("input", { type: "text", value: lane.sizes, class: "gel-sizes",
            placeholder: state.mode === "dna" ? "5400, 1200" : "72, 42", "aria-label": "Lane " + (i + 1) + " sizes in " + unit });
          sizes.addEventListener("input", () => { lane.sizes = sizes.value; draw(); });
          const load = h("input", { type: "text", inputmode: "decimal", value: lane.load, class: "gel-load",
            "aria-label": "Lane " + (i + 1) + " load in " + loadUnit });
          load.addEventListener("input", () => { lane.load = load.value; draw(); });
          const del = h("button", { type: "button", class: "tube-icon", title: "Remove this lane",
            "aria-label": "Remove lane " + (i + 1) }, "×");
          del.addEventListener("click", () => { state.lanes.splice(i, 1); renderLanes(); draw(); });
          laneBox.appendChild(h("div", { class: "gel-lane-row" },
            h("span", { class: "gel-lane-n", title: lane.name || "" }, i + 2),           // lane 1 is the ladder
            sizes,
            h("div", { class: "input-group has-unit gel-load-group" }, load, h("span", { class: "unit-tag" }, loadUnit)),
            state.lanes.length > 1 ? del : null));
        });
        addBtn.disabled = state.lanes.length >= MAX_LANES;
      }

      const voltsSlider = F.slider("Voltage", { min: 20, max: 200, step: 5, value: state.volts,
        format: (v) => v + " V", onChange: (v) => { state.volts = v; syncPills(); draw(); } });
      const timeSlider = F.slider("Run time", { min: 5, max: 180, step: 1, value: state.minutes,
        format: (v) => (v < 60 ? v + " min" : Math.floor(v / 60) + " h " + (v % 60 ? (v % 60) + " min" : "")),
        onChange: (v) => { state.minutes = v; syncPills(); draw(); } });

      // ---- genotyping preset (DNA only): WT, Het and KO reference lanes from two amplicon sizes ----
      const wtIn = h("input", { type: "text", inputmode: "decimal", value: "250", "aria-label": "WT bp" });
      const mutIn = h("input", { type: "text", inputmode: "decimal", value: "400", "aria-label": "Mutant bp" });
      const applyBtn = h("button", { type: "button", class: "btn" }, "Apply");
      applyBtn.addEventListener("click", () => {
        const wt = parseFloat(wtIn.value), mut = parseFloat(mutIn.value);
        if (!(wt > 0) || !(mut > 0)) { wtIn.setAttribute("aria-invalid", String(!(wt > 0))); mutIn.setAttribute("aria-invalid", String(!(mut > 0))); return; }
        wtIn.removeAttribute("aria-invalid"); mutIn.removeAttribute("aria-invalid");
        state.lanes = [{ name: "WT", sizes: String(wt), load: "40" },
          { name: "Het", sizes: wt + ", " + mut, load: "40" },
          { name: "KO", sizes: String(mut), load: "40" }];
        renderLanes(); draw();
      });
      const genoRow = h("div", { class: "fig-field gel-geno" },
        h("span", { class: "fig-label" }, "Genotyping preset"),
        h("div", { class: "gel-geno-row" },
          h("label", { class: "gel-geno-f" }, h("span", null, "WT bp"), wtIn),
          h("label", { class: "gel-geno-f" }, h("span", null, "Mutant bp"), mutIn),
          applyBtn));

      // ---- quick run protocols ----
      const PROTOCOLS = [{ value: "rapid", label: "Rapid (180V \u00b7 16m)", v: 180, m: 16 },
        { value: "standard", label: "Standard (120V \u00b7 30m)", v: 120, m: 30 },
        { value: "highres", label: "High-Res (120V \u00b7 60m)", v: 120, m: 60 }];
      const syncPills = () => {
        const hit = PROTOCOLS.find((x) => x.v === state.volts && x.m === state.minutes);
        protoPills.set(hit ? hit.value : "");
      };
      const syncSliders = () => {
        voltsSlider.set(state.volts);
        timeSlider.set(state.minutes);
        syncPills();
        draw();
      };
      const protoPills = XK.ui.pills("Quick run protocol", PROTOCOLS, (val) => {
        const pr = PROTOCOLS.find((x) => x.value === val);
        state.volts = pr.v; state.minutes = pr.m; syncSliders();
      });

      // ---- the gel ----
      const W = 520, H = 420, TOP = 46, LEFT = 74, BOTTOM = 26;
      const unitOf = () => (state.mode === "dna" ? "bp" : "kDa");

      function draw() {
        const mode = state.mode;
        const ladder = G.LADDERS[mode][state.ladder];
        const opts = { mode, percent: state.percent === "gradient" ? "gradient" : Number(state.percent),
          volts: state.volts, minutes: state.minutes };
        const gelCm = G.GEL_CM[mode];
        const front = Math.min(gelCm, G.frontCm(state.volts, state.minutes, mode, opts.percent));

        const lanes = [{ name: "Ladder", ladder: true,
          bands: G.lane(ladder.sizes.map((s) => ({ size: s, label: String(s),
            colour: (ladder.colours || {})[s] || ladder.base || null,
            amount: null, strong: (ladder.bright || []).includes(s) })), opts) }];
        state.lanes.forEach((lane, i) => {
          const sizes = G.parseSizes(lane.sizes);
          const per = sizes.length ? (parseFloat(lane.load) || 0) / sizes.length : 0;
          lanes.push({ name: lane.name || "Lane " + (i + 2),
            bands: G.lane(sizes.map((s) => ({ size: s, amount: per })), opts) });
        });

        // Keep what was typed: the ladder's own entries carry their colour through G.lane.
        lanes[0].bands.forEach((b, i) => {
          const src = ladder.sizes[i];
          b.colour = (ladder.colours || {})[src] || ladder.base || "#eaf2ff";
          b.strong = (ladder.bright || []).includes(src);
        });

        const g = el("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, xmlns: NS, class: "gel-svg",
          "font-family": "system-ui, -apple-system, sans-serif" });
        g.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: P.page }));
        const gelW = W - LEFT - 16, gelH = H - TOP - BOTTOM;
        g.appendChild(el("rect", { x: LEFT, y: TOP, width: gelW, height: gelH, rx: 4, fill: P.gel }));

        const y = (cm) => TOP + (cm / gelCm) * gelH;
        const laneW = gelW / lanes.length;
        const bandW = Math.min(64, laneW - 14);

        // The centimetre scale down the side: the gel is a ruler, and a band position only means
        // something against one.
        for (let cm = 0; cm <= gelCm; cm += 1) {
          g.appendChild(el("line", { x1: LEFT - 6, y1: y(cm), x2: LEFT, y2: y(cm), stroke: "#3a3f45", "stroke-width": 1 }));
          g.appendChild(el("text", { x: LEFT - 10, y: y(cm) + 3, "font-size": 9.5, fill: P.textMuted, "text-anchor": "end" }, cm));
        }

        lanes.forEach((lane, i) => {
          const cx = LEFT + i * laneW + laneW / 2;
          g.appendChild(el("text", { x: cx, y: 18, "font-size": 11, fill: P.text, "text-anchor": "middle" }, lane.name));
          // The well, drawn where it is: everything is measured from its lower edge.
          g.appendChild(el("rect", { x: cx - bandW / 2, y: TOP - 9, width: bandW, height: 7, rx: 1.5,
            fill: "#0a0c0e", stroke: "#2b3036", "stroke-width": 1 }));
          const strongest = Math.max(1e-9, ...lane.bands.map((b) => b.amount || 1));
          const labels = [];
          for (const b of lane.bands) {
            if (!b.onGel) continue;
            const amount = b.amount === null ? (b.strong ? 1 : 0.62) : Math.sqrt((b.amount || 0) / strongest);
            const opacity = (0.3 + 0.7 * Math.min(1, amount)).toFixed(3);
            const height = lane.ladder ? (b.strong ? 5 : 3.4) : 4.6;
            g.appendChild(el("rect", { x: cx - bandW / 2, y: y(b.cm) - height / 2, width: bandW, height, rx: 1.4,
              fill: b.colour || "#eaf2ff", "fill-opacity": opacity }));
            if (lane.ladder) labels.push({ y: y(b.cm), text: b.label, strong: b.strong });
          }
          // Where a ladder compresses, its sizes would print on top of each other. The bands are all
          // drawn; the labels are placed down the gel, and one that would collide with the last one
          // placed is left off. Sizes are listed smallest first, which is bottom first, so they are
          // ordered by position before anything is decided.
          labels.sort((a, b) => a.y - b.y);
          let lastLabel = -99;
          for (const lab of labels) {
            if (lab.y - lastLabel < 9) continue;
            lastLabel = lab.y;
            g.appendChild(el("text", { x: LEFT - 22, y: lab.y + 3, "font-size": 9,
              fill: lab.strong ? P.textStrong : P.textMuted, "text-anchor": "end" }, lab.text));
          }
        });

        // Bromophenol blue: the thing you actually watch while the gel runs.
        g.appendChild(el("line", { x1: LEFT, y1: y(front), x2: LEFT + gelW, y2: y(front),
          stroke: "#4b7bec", "stroke-width": 2, "stroke-dasharray": "5 4" }));
        g.appendChild(el("text", { x: LEFT + gelW - 4, y: y(front) - 5, "font-size": 10, fill: P.dye,
          "text-anchor": "end" }, "bromophenol blue · " + front.toFixed(1) + " cm"));

        const win = G.window(mode, opts.percent);
        const pct = state.percent === "gradient" ? G.GRADIENT.label : state.percent + "%";
        g.appendChild(el("text", { x: LEFT, y: H - 9, "font-size": 10, fill: P.textMuted },
          pct + " · " + state.volts + " V · " + state.minutes + " min · resolves "
          + Math.round(win.lo) + "–" + Math.round(win.hi) + " " + unitOf()));

        stage.innerHTML = "";
        stage.appendChild(g);
        svg = g;

        updateTip(lanes, opts);
        const found = G.problems(lanes, opts);
        alerts.innerHTML = "";
        const box = XK.benchAlerts(found.map((p) => (p.level === "err" ? { level: "err", text: p.text } : p.text)));
        if (box) alerts.appendChild(box);
      }

      // Warn when two bands of one lane sit under 2.5 mm apart, and name a change that would help.
      function updateTip(lanes, opts) {
        tip.innerHTML = "";
        const pairs = G.closePairs(lanes);
        if (!pairs.length) return;
        const rerun = (o) => G.closePairs(lanes.map((l) => l.ladder ? l : { name: l.name,
          bands: G.lane(l.bands.map((b) => ({ size: b.size, amount: b.amount })), o) }));
        const list = state.mode === "dna" ? DNA_PERCENTS : PAGE_PERCENTS;
        const cur = Number(opts.percent);
        const better = isFinite(cur) ? list.find((p) => p > cur && !rerun(Object.assign({}, opts, { percent: p })).length) : null;
        const longer = [30, 45, 60, 90, 120, 180].find((m) => m > state.minutes
          && !rerun(Object.assign({}, opts, { minutes: m })).length && G.frontCm(state.volts, m, state.mode, opts.percent) <= G.GEL_CM[state.mode]);
        const first = pairs[0];
        const unit = unitOf();
        let advice = better ? "Try " + better + "%" + (longer ? " or a longer run (" + longer + " min)." : ".")
          : longer ? "Try a longer run (about " + longer + " min)."
            : state.mode === "dna" ? "Try a higher agarose percentage such as 2.0%, or a slightly longer run." : "Try a higher percentage or a longer run.";
        tip.appendChild(h("span", { class: "gel-tip-badge" }, first.lane + ": " + first.a.size + " and " + first.b.size + " " + unit
          + " are " + (first.gapCm * 10).toFixed(1) + " mm apart (under 2.5 mm). " + advice
          + (pairs.length > 1 ? " (" + (pairs.length - 1) + " more pair" + (pairs.length > 2 ? "s" : "") + ")" : "")));
      }

      function rebuild() {
        fillSelects();
        renderLanes();
        genoRow.hidden = state.mode !== "dna";
        syncSliders();
      }

      F.frame(root, {
        controls: [
          F.field("Gel", modeSel),
          F.field("Percentage", percentSel),
          F.field("Lane 1 ladder", ladderSel),
          genoRow,
          h("div", { class: "fig-field" }, h("span", { class: "fig-label" }, "Samples"), laneBox,
            h("p", { class: "list-actions list-actions-single" }, addBtn)),
          voltsSlider.el,
          timeSlider.el,
          protoPills.el,
          h("p", { class: "hint" }, "Sizes are separated by commas. The load is for the whole lane and is "
            + "shared between its bands, which is what sets how bright each one is."),
        ],
        stage: h("div", null, stage, tip, alerts,
          F.exportBar(() => svg, "gel")),
      });

      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"),
        h("div", { class: "method-body", html:
          "<p>Both gels separate on the logarithm of size, and each percentage has a published window it "
          + "resolves. That window is the input here: relative mobility is fitted so a fragment at the top of "
          + "the window sits just out of the well and one at the bottom runs near the dye, and the curve "
          + "carries on smoothly outside it — which is why very large fragments pile up together and very "
          + "small ones run off the end.</p>"
          + "<p>Voltage and time move the bromophenol blue front, and the bands are placed as a fraction of "
          + "it, so a short run shows an unseparated gel rather than a wrong one. It is calibrated so that "
          + "100 V for 30 min on a 1% agarose gel puts the front about 4.5 cm down a standard mini gel.</p>"
          + "<p>This is a teaching model: it is right about order, spacing and what will go wrong, not about "
          + "millimetres on your own rig.</p>" })));

      rebuild();
    },
  });
})(window.XK);
