/* Thermocycler and incubator profile builder: design a thermal profile, see the curve and the run time, export it for a robot. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const NS = "http://www.w3.org/2000/svg";

  function svg(tag, attrs, children) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
    for (const c of [].concat(children || [])) if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    return el;
  }

  XK.registerTool({
    id: "thermocycler-builder", title: "Thermocycler profile builder", symbol: "Tc", category: "Simulations & workflows",
    needs: ["figui", "thermocycler"],
    summary: "Design a PCR, touchdown, qPCR, Gibson or digest profile, see the temperature curve and exact run time, and export Opentrons or PyLabRobot code.",
    keywords: "thermocycler pcr program touchdown pcr qpcr cycling annealing temperature ta extension time ramp rate heated lid gibson assembly restriction digest heat inactivation "
      + "run time hh:mm:ss opentrons thermocycler module gen2 execute_profile set_lid_temperature pylabrobot incubator profile simulator",
    render(root) {
      const F = XK.figui, T = XK.thermo;
      const store = XK.store("thermocycler-builder", { preset: "pcr3", profile: T.preset("pcr3"), polymerase: "taq", tmF: "", tmR: "", bp: "", robot: "ot2", format: "opentrons", comments: true });
      const st = store.data;
      if (!st.profile || !Array.isArray(st.profile.stages)) st.profile = T.preset("pcr3");
      if (!st.profile.rates) st.profile.rates = Object.assign({}, T.DEFAULT_RATES);
      const P = () => st.profile;
      const save = () => store.touch();

      const editorHost = h("div"), alertHost = h("div"), curveHost = h("div"), summaryHost = h("div"), exportHost = h("div"), formulaHost = h("div"), suggestHost = h("p", { class: "fig-hint" });
      const btn = (label, fn, cls, title) => { const b = h("button", { type: "button", class: "btn" + (cls ? " " + cls : ""), title: title || null }, label); b.addEventListener("click", fn); return b; };
      const field = (label, el, id) => { el.id = el.name = id; return F.field(label, el); };
      const bind = (id, label, get, set, ph) => { const i = F.textInput(String(get() === null || get() === undefined ? "" : get()), ph || "", () => { set(i.value); save(); renderOut(); }); i.inputMode = "decimal"; return field(label, i, id); };

      // ---- profile settings ----
      const presetSel = F.select(st.preset, Object.keys(T.PRESETS).map((k) => ({ value: k, label: T.PRESETS[k].label })), () => { st.preset = presetSel.value; st.profile = T.preset(st.preset); save(); renderEditor(); renderOut(); });
      presetSel.id = presetSel.name = "tc-preset";
      const settings = h("section", { class: "card fig-data" }, h("h2", { class: "card-title" }, "Profile"),
        F.field("Preset", presetSel),
        h("div", { class: "fig-opts" },
          bind("tc-lid", "Heated lid (\u00b0C)", () => P().lid, (v) => { P().lid = v; }, "105"),
          bind("tc-vol", "Block volume (\u00b5L)", () => P().volume, (v) => { P().volume = v; }, "50")),
        h("div", { class: "fig-opts" },
          bind("tc-hold", "Final hold (\u00b0C)", () => P().holdTemp, (v) => { P().holdTemp = v.trim() === "" ? null : v; }, "4, or empty to switch the block off")),
        h("details", { class: "fig-appearance" }, h("summary", null, "Instrument ramp rates"),
          h("div", { class: "fig-opts" },
            bind("tc-heat", "Heating (\u00b0C/s)", () => P().rates.heat, (v) => { P().rates.heat = v; }, "4"),
            bind("tc-cool", "Cooling (\u00b0C/s)", () => P().rates.cool, (v) => { P().rates.cool = v; }, "2")),
          h("p", { class: "fig-hint" }, "Typical for a Peltier block. They set the modelled time between steps; a step's own ramp rate overrides them.")));

      // ---- import from a primer pair ----
      const polySel = F.select(st.polymerase, Object.keys(T.POLYMERASES).map((k) => ({ value: k, label: T.POLYMERASES[k].label })), () => { st.polymerase = polySel.value; save(); showSuggestion(); });
      polySel.id = polySel.name = "tc-poly";
      const tmF = F.textInput(st.tmF, "60", () => { st.tmF = tmF.value; save(); showSuggestion(); }), tmR = F.textInput(st.tmR, "59", () => { st.tmR = tmR.value; save(); showSuggestion(); }), bp = F.textInput(st.bp, "850", () => { st.bp = bp.value; save(); showSuggestion(); });
      [tmF, tmR, bp].forEach((i) => { i.inputMode = "decimal"; });
      tmF.id = tmF.name = "tc-tmf"; tmR.id = tmR.name = "tc-tmr"; bp.id = bp.name = "tc-bp";
      const importCard = h("section", { class: "card fig-data" }, h("h2", { class: "card-title" }, "Annealing and extension from your primers"),
        h("div", { class: "fig-opts" }, F.field("Forward primer Tm (\u00b0C)", tmF), F.field("Reverse primer Tm (\u00b0C)", tmR)),
        h("div", { class: "fig-opts" }, F.field("Amplicon length (bp)", bp), F.field("Polymerase", polySel)),
        suggestHost,
        h("p", { class: "result-actions" }, btn("Apply Ta and extension", applySuggestion, "btn-primary", "Put the annealing temperature and extension time into the cycling stages")),
        h("p", { class: "fig-hint" }, "Opening this tool from the Primer & qPCR primer designer fills the three numbers for you."));
      function suggestion() { return T.fromPrimers({ tmF: tmF.value, tmR: tmR.value, bp: bp.value, polymerase: polySel.value }); }
      function showSuggestion() {
        const s = suggestion(), parts = [];
        if (isFinite(s.ta)) parts.push("Annealing Ta \u2248 " + s.ta + " \u00b0C");
        if (isFinite(s.extSec)) parts.push("extension " + s.extSec + " s");
        suggestHost.textContent = parts.length ? parts.join(", ") + ". " + s.note : "Enter at least one primer Tm or an amplicon length.";
      }
      function applySuggestion() {
        const s = suggestion();
        if (!isFinite(s.ta) && !isFinite(s.extSec)) { XK.toast("Enter a primer Tm or an amplicon length first"); return; }
        st.profile = T.applyPcr(st.profile, s);
        if (!st.profile.stages.some((x) => x.steps.some((y) => y.role === "anneal" || y.role === "extend"))) XK.toast("This preset has no annealing or extension step to change");
        else XK.toast("Applied " + (isFinite(s.ta) ? "Ta " + s.ta + " \u00b0C" : "") + (isFinite(s.ta) && isFinite(s.extSec) ? " and " : "") + (isFinite(s.extSec) ? "extension " + s.extSec + " s" : ""));
        save(); renderEditor(); renderOut();
      }

      // ---- stage editor ----
      function renderEditor() {
        editorHost.textContent = "";
        P().stages.forEach((s, si) => {
          const nameIn = F.textInput(s.name, "Stage name", () => { s.name = nameIn.value; save(); renderOut(); });
          nameIn.setAttribute("aria-label", "Stage " + (si + 1) + " name");
          const cyc = F.textInput(String(s.cycles), "1", () => { s.cycles = cyc.value; save(); renderOut(); }); cyc.inputMode = "numeric"; cyc.setAttribute("aria-label", "Stage " + (si + 1) + " cycles");
          const rows = s.steps.map((x, xi) => {
            const mk = (key, ph, label) => { const i = F.textInput(x[key] === null || x[key] === undefined ? "" : String(x[key]), ph, () => { x[key] = key === "ramp" && i.value.trim() === "" ? null : i.value; save(); renderOut(); }); i.inputMode = key === "sec" ? "text" : "decimal"; i.setAttribute("aria-label", "Stage " + (si + 1) + " step " + (xi + 1) + " " + label); i.style.minWidth = "3.4em"; return h("td", null, i); };
            const del = btn("\u00d7", () => { s.steps.splice(xi, 1); save(); renderEditor(); renderOut(); }, "btn-ghost", "Remove this step"); del.setAttribute("aria-label", "Remove stage " + (si + 1) + " step " + (xi + 1));
            return h("tr", null, mk("temp", "95", "temperature"), mk("sec", "30", "time"), mk("ramp", "auto", "ramp rate"), mk("delta", "0", "change per cycle"), h("td", null, del));
          });
          const addStep = btn("+ Step", () => { s.steps.push({ temp: 72, sec: 30, ramp: null, delta: 0, role: "" }); save(); renderEditor(); renderOut(); });
          const delStage = btn("Remove stage", () => { P().stages.splice(si, 1); save(); renderEditor(); renderOut(); }, "btn-ghost");
          editorHost.appendChild(h("section", { class: "card fig-data" }, h("h2", { class: "card-title" }, "Stage " + (si + 1)),
            h("div", { class: "fig-opts" }, F.field("Name", nameIn), F.field("Cycles", cyc)),
            h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, ["\u00b0C", "Time", "Ramp \u00b0C/s", "\u0394 \u00b0C/cycle", ""].map((c) => h("th", null, c)))), h("tbody", null, rows))),
            h("p", { class: "result-actions" }, addStep, delStage)));
        });
        editorHost.appendChild(h("p", { class: "fig-hint" }, "Time is seconds, or 1:30 (min:sec), 2m, 1h30m. Ramp is optional (empty uses the instrument rate). A negative change per cycle makes a touchdown."));
        editorHost.appendChild(h("p", { class: "result-actions" }, btn("+ Stage", () => { P().stages.push({ name: "New stage", cycles: 1, steps: [{ temp: 72, sec: 60, ramp: null, delta: 0, role: "" }] }); save(); renderEditor(); renderOut(); })));
      }

      // ---- the curve ----
      let curveSvg = null;
      function drawCurve(tl, v) {
        const W = 720, H = 280, L = 52, R = 14, Tp = 18, B = 44, pw = W - L - R, ph = H - Tp - B;
        const total = Math.max(tl.totalSec, 1), x = (t) => L + (t / total) * pw, y = (c) => Tp + ph - (c / 100) * ph;
        const minutes = total >= 5400 ? total / 3600 : total / 60, unit = total >= 5400 ? "h" : "min";
        const g = svg("svg", { xmlns: NS, viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": "Block temperature against time", style: "max-width:100%;height:auto" });
        g.appendChild(svg("rect", { x: 0, y: 0, width: W, height: H, fill: "#ffffff" }));
        for (let c = 0; c <= 100; c += 20) {
          g.appendChild(svg("line", { x1: L, x2: W - R, y1: y(c), y2: y(c), stroke: "#e5e5ea", "stroke-width": 1 }));
          g.appendChild(svg("text", { x: L - 8, y: y(c) + 4, "text-anchor": "end", "font-size": 11, fill: "#6e6e73" }, String(c)));
        }
        // Stage bands
        const bounds = [];
        v.profile.stages.forEach((s, si) => { const first = tl.marks.find((m) => m.stage === si); if (first) bounds.push({ si, t: first.t, name: s.name || "Stage " + (si + 1), cycles: s.cycles }); });
        bounds.forEach((b, i) => {
          const end = i + 1 < bounds.length ? bounds[i + 1].t : tl.totalSec;
          if (i % 2 === 0) g.appendChild(svg("rect", { x: x(b.t), y: Tp, width: Math.max(x(end) - x(b.t), 0), height: ph, fill: "#f5f5f7" }));
          const wpx = x(end) - x(b.t);
          if (wpx > 38) g.appendChild(svg("text", { x: x(b.t) + wpx / 2, y: H - 22, "text-anchor": "middle", "font-size": 10, fill: "#6e6e73" }, (b.name.length > Math.floor(wpx / 6) ? b.name.slice(0, Math.max(Math.floor(wpx / 6) - 1, 3)) + "\u2026" : b.name) + (b.cycles > 1 ? " \u00d7" + b.cycles : "")));
        });
        const d = tl.points.map((p, i) => (i ? "L" : "M") + x(p.t).toFixed(1) + " " + y(p.T).toFixed(1)).join(" ");
        g.appendChild(svg("path", { d, fill: "none", stroke: "#0a66ff", "stroke-width": 2, "stroke-linejoin": "round" }));
        g.appendChild(svg("line", { x1: L, x2: W - R, y1: y(0), y2: y(0), stroke: "#8e8e93", "stroke-width": 1 }));
        const nt = 5;
        for (let i = 0; i <= nt; i++) {
          const t = (total * i) / nt;
          g.appendChild(svg("text", { x: x(t), y: H - 8, "text-anchor": i === 0 ? "start" : i === nt ? "end" : "middle", "font-size": 11, fill: "#6e6e73" }, (minutes * i / nt).toFixed(minutes >= 10 ? 0 : 1) + " " + unit));
        }
        g.appendChild(svg("text", { x: 12, y: Tp + ph / 2, "text-anchor": "middle", "font-size": 11, fill: "#6e6e73", transform: "rotate(-90 12 " + (Tp + ph / 2) + ")" }, "Block temperature (\u00b0C)"));
        return g;
      }

      // ---- outputs ----
      let res = null;
      function renderOut() {
        alertHost.textContent = curveHost.textContent = summaryHost.textContent = exportHost.textContent = formulaHost.textContent = "";
        const v = T.validate(P());
        res = v;
        const items = v.errors.map((t) => ({ level: "err", text: t })).concat(v.warnings.map((t) => ({ level: "warn", text: t })));
        // Boundary guardrail: the cycling annealing step against the primer Tm values (advice only).
        if (!v.errors.length && XK.guard) {
          const an = [];
          v.profile.stages.forEach((s) => { if (+s.cycles > 1) s.steps.forEach((x) => { if (x.role === "anneal") an.push(+x.temp); }); });
          const g = an.length ? XK.guard.annealing(an[an.length - 1], parseFloat(st.tmF), parseFloat(st.tmR)) : null;
          if (g) items.push(g.text);
        }
        const box = XK.benchAlerts(items); if (box) alertHost.appendChild(box);
        if (v.errors.length) { curveSvg = null; return; }
        const tl = T.timeline(v.profile);
        curveSvg = drawCurve(tl, v);
        curveHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Temperature against time"), curveSvg, F.exportBar(() => curveSvg, "thermal-profile")));
        const cycles = v.profile.stages.reduce((a, s) => a + s.cycles, 0);
        summaryHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Run time"),
          h("p", { class: "tc-total" }, h("b", { style: "font-size:1.6em" }, T.hms(tl.totalSec)), " hh:mm:ss"),
          h("dl", { class: "rows" },
            h("dt", null, "Holding at temperature"), h("dd", null, T.hms(tl.holdSec)),
            h("dt", null, "Ramping between steps (modelled)"), h("dd", null, T.hms(tl.rampSec)),
            h("dt", null, "Steps run"), h("dd", null, String(tl.steps) + " in " + v.profile.stages.length + " stage" + (v.profile.stages.length > 1 ? "s" : "") + " (" + cycles + " cycles in total)"),
            h("dt", null, "Afterwards"), h("dd", null, v.profile.holdTemp !== null ? "Hold at " + v.profile.holdTemp + " \u00b0C until the plate is removed (not counted)" : "Block switched off")),
          h("p", { class: "fig-hint" }, "Scope: the holds are exact; the ramps are a model at the instrument's heating and cooling rate. The lid warm-up and the time to reach the first temperature from the room are not counted, so add about five minutes to book instrument time.")));
        renderExport(v);
        const bar = XK.formulaBar(T.logLine(v.profile)); if (bar) formulaHost.appendChild(bar);
      }

      function script() {
        const o = { robot: st.robot, comments: st.comments !== false, title: P().name };
        return st.format === "pylabrobot" ? T.toPyLabRobot(P(), o) : T.toOpentrons(P(), o);
      }
      const robotSel = F.select(st.robot, [{ value: "ot2", label: "Opentrons OT-2" }, { value: "flex", label: "Opentrons Flex" }], () => { st.robot = robotSel.value; save(); renderOut(); });
      robotSel.id = robotSel.name = "tc-robot";
      const fmtSel = F.select(st.format, [{ value: "opentrons", label: "Opentrons Python API" }, { value: "pylabrobot", label: "PyLabRobot" }], () => { st.format = fmtSel.value; save(); renderOut(); });
      fmtSel.id = fmtSel.name = "tc-format";
      const commentsBox = F.checkbox("Comments in the script", st.comments !== false, () => { st.comments = commentsBox.querySelector("input").checked; save(); renderOut(); });
      commentsBox.querySelector("input").id = commentsBox.querySelector("input").name = "tc-comments";
      function renderExport() {
        const g = script(), pyl = st.format === "pylabrobot";
        const pre = h("pre", { class: "lh-script rc-script", tabindex: "0" }, g.error || g.text);
        const copy = btn("Copy script", async () => { try { await navigator.clipboard.writeText(g.text); XK.toast("Script copied"); } catch (e) { XK.toast("Copy blocked by the browser: select the script and copy it by hand"); } });
        const dl = btn("Download .py", () => XK.data.download(pyl ? "xook-thermocycler-pylabrobot.py" : "xook-thermocycler-opentrons.py", g.text, "text/x-python;charset=utf-8"));
        const js = btn("Profile (.json)", () => XK.data.download("xook-thermal-profile.json", T.toJson(P(), { version: XK.version }), "application/json;charset=utf-8"));
        const bridge = btn("Send to Hardware Bridge", () => XK.sendTo("hardware-bridge", { kind: "robot-script", language: "python", format: st.format, title: P().name || "Thermal profile", filename: pyl ? "xook-thermocycler-pylabrobot.py" : "xook-thermocycler-opentrons.py", text: g.text,
          durationS: (() => { try { return T.timeline(P()).totalSec; } catch (e) { return null; } })(), units: { durationS: { dim: "time", unit: "s" } } }), "btn-primary btn-arrow", "Open the Hardware Bridge with this script");
        const rc = btn("Send to Robot Protocol Compiler", () => { const pl = T.toPipe(P()); if (pl) XK.sendTo("robot-protocol-compiler", pl); else XK.toast("Fix the profile errors first"); }, "btn-arrow",
          "Add this thermal profile to a robot protocol as a Thermocycler Module step");
        if (g.error) copy.disabled = dl.disabled = bridge.disabled = rc.disabled = true;
        const lines = g.text ? g.text.split("\n").length - 1 : 0;
        exportHost.appendChild(h("section", { class: "card" }, h("h2", { class: "card-title" }, "Robot and instrument export"),
          h("div", { class: "fig-opts" }, F.field("Format", fmtSel), pyl ? null : F.field("Robot", robotSel)), commentsBox,
          h("p", { class: "tally-actions" }, copy, dl, js, bridge, rc),
          h("p", { class: "hint" }, g.error ? g.error : pyl
            ? lines + " lines. Runs in dry-run mode until you set DRY_RUN = False and fill in the robot's IP and the module id. Written for PyLabRobot 0.2 and an Opentrons Thermocycler Gen2."
            : lines + " lines for the Thermocycler Module Gen2 on an " + (st.robot === "flex" ? "Opentrons Flex" : "OT-2") + ", apiLevel " + T.API_LEVEL + ". It pauses for you to load the plate. Check it with opentrons_simulate before the robot runs it."),
          pre));
      }

      // ---- a primer pair sent from the primer designer ----
      const piped = XK.consumePipe("thermocycler-builder", root);
      if (piped && piped.payload && piped.payload.kind === "primer-pair") {
        const p = piped.payload;
        tmF.value = st.tmF = p.tmF !== undefined ? String(Math.round(p.tmF * 10) / 10) : ""; tmR.value = st.tmR = p.tmR !== undefined ? String(Math.round(p.tmR * 10) / 10) : ""; bp.value = st.bp = p.bp !== undefined ? String(p.bp) : "";
        if (!/pcr/i.test(st.preset) && st.preset !== "pcr3" && st.preset !== "touchdown") { st.preset = "pcr3"; st.profile = T.preset("pcr3"); presetSel.value = "pcr3"; }
        st.profile = T.applyPcr(st.profile, suggestion());
        save();
      }

      // ---- PCR conditions sent from the PCR master mix: Ta and amplicon size ----
      const pcr = piped && XK.pipeData.pcrFill(piped.payload);
      if (piped && piped.payload && piped.payload.kind === "pcr-conditions" && pcr) {
        if (pcr.bp !== null) bp.value = st.bp = String(pcr.bp);
        if (pcr.rxnVolume !== null && pcr.rxnVolume <= T.LIMITS.volMax) P().volume = pcr.rxnVolume;
        if (!/pcr/i.test(st.preset) && st.preset !== "pcr3" && st.preset !== "touchdown") { st.preset = "pcr3"; st.profile = T.preset("pcr3"); presetSel.value = "pcr3"; }
        // Ta comes straight from the master mix; the extension time still follows the amplicon length and the polymerase.
        st.profile = T.applyPcr(st.profile, { ta: pcr.ta === null ? NaN : pcr.ta, extSec: pcr.bp === null ? NaN : T.fromPrimers({ bp: pcr.bp, polymerase: st.polymerase }).extSec });
        save();
      }

      F.frame(root, {
        controls: [settings, importCard, editorHost],
        stage: [alertHost, curveHost, summaryHost, exportHost, formulaHost],
      });
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"),
        h("div", { class: "method-body", html:
          "<p><b>Run time.</b> Every step is held for its set time, so the hold total is exact. Between two steps the block moves at the heating rate (default 4 &deg;C/s) or the cooling rate (2 &deg;C/s), or at the step&rsquo;s own ramp rate: time = |&Delta;T| &divide; rate. "
          + "The first step starts at its own temperature, so the warm-up from the room is not counted; the lid warm-up is not counted either.</p>"
          + "<p><b>Annealing and extension.</b> Ta is the lower of the two primer Tm values minus 5 &deg;C (a Taq-style rule of thumb, kept between 40 and 72 &deg;C). Extension time is the amplicon length in kb times the polymerase speed (Taq 60 s/kb, Phusion and Q5 30 s/kb, Pfu 120 s/kb), at least 10 s. "
          + "High-fidelity polymerases publish their own Ta rules and calculators; use them when the two disagree.</p>"
          + "<p><b>Touchdown.</b> A step with a change per cycle moves by that many &deg;C every cycle. The Opentrons export writes it as a loop of one-cycle profiles; PyLabRobot repeats a stage at one temperature, so each cycle is written out as its own stage.</p>"
          + "<p>Scope: this builds and times a thermal program. The Opentrons Thermocycler has no optical module, so a qPCR profile runs but records no fluorescence. The exported scripts were run through the vendor simulators (opentrons_simulate and the PyLabRobot chatterbox backend), not on a physical instrument.</p>" })));
      showSuggestion();
      renderEditor();
      renderOut();
    },
  });
})(XK);
