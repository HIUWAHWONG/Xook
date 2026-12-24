/* Liquid class tuner: a bench technique card and robot liquid class parameters for a liquid, tip and volume. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  XK.registerTool({
    id: "liquid-class-tuner", title: "Liquid class tuner", symbol: "Lc", category: "Proteins, Assays & Plots",
    needs: ["figui", "liquidclass"],
    summary: "Tune pipetting for viscous, volatile or foaming liquids: a bench technique card and robot flow rates, air gap and delays.",
    keywords: "liquid class pipetting parameters viscous glycerol ethanol tween foaming genomic dna reverse pipetting pre-wet air gap blow out touch tip flow rate aspirate dispense delay "
      + "opentrons pylabrobot robot liquid handler tip size master mix viscosity temperature",
    render(root) {
      const F = XK.figui, C = XK.liquidClass, R = XK.robot;
      const store = XK.store("liquid-class-tuner", { fluid: "glycerol", vol: "10", tip: "20", temp: "22", visc: "5", tension: "60", volatility: "none", foaming: "none", stringy: false, name: "" });
      const st = store.data;
      if (!C.FLUIDS[st.fluid]) st.fluid = "glycerol";

      const set = (k, v) => { st[k] = v; store.touch(); run(); };
      const fluidSel = F.select(st.fluid, Object.keys(C.FLUIDS).map((k) => ({ value: k, label: C.FLUIDS[k].label })), () => { st.fluid = fluidSel.value; st.name = ""; store.touch(); run(); });
      fluidSel.id = fluidSel.name = "lc-fluid";
      const volIn = F.textInput(st.vol, "10", () => set("vol", volIn.value)); volIn.id = volIn.name = "lc-vol"; volIn.inputMode = "decimal";
      const tipSel = F.select(st.tip, [20, 300, 1000].map((t) => ({ value: String(t), label: C.TIPS[t].label })), () => { st.name = ""; set("tip", tipSel.value); });
      tipSel.id = tipSel.name = "lc-tip";
      const tempSel = F.select(String(st.temp) === "4" ? "4" : "22", [{ value: "4", label: "4 \u00b0C (on ice)" }, { value: "22", label: "22 \u00b0C (room temperature)" }], () => { st.name = ""; set("temp", tempSel.value); });
      tempSel.id = tempSel.name = "lc-temp";
      // Custom liquid
      const viscIn = F.textInput(st.visc, "5", () => set("visc", viscIn.value)); viscIn.id = viscIn.name = "lc-visc"; viscIn.inputMode = "decimal";
      const tensIn = F.textInput(st.tension, "60", () => set("tension", tensIn.value)); tensIn.id = tensIn.name = "lc-tension"; tensIn.inputMode = "decimal";
      const volaSel = F.select(st.volatility, [{ value: "none", label: "Not volatile" }, { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High (alcohols, ether)" }], () => set("volatility", volaSel.value));
      volaSel.id = volaSel.name = "lc-volatility";
      const foamSel = F.select(st.foaming, [{ value: "none", label: "Does not foam" }, { value: "some", label: "Foams a little" }, { value: "strong", label: "Foams strongly (detergents)" }], () => set("foaming", foamSel.value));
      foamSel.id = foamSel.name = "lc-foaming";
      const stringyBox = F.checkbox("Stringy or shear-sensitive (like long DNA)", st.stringy, () => set("stringy", stringyBox.querySelector("input").checked));
      stringyBox.querySelector("input").id = stringyBox.querySelector("input").name = "lc-stringy";
      const nameIn = F.textInput(st.name, "auto", () => { st.name = nameIn.value; store.touch(); renderOut(); }); nameIn.id = nameIn.name = "lc-name";
      const customCard = h("section", { class: "card fig-data" }, h("h2", { class: "card-title" }, "Custom liquid"),
        h("p", { class: "fig-hint" }, "Viscosity is the value at 22 \u00b0C in mPa\u00b7s (water is 1). Surface tension is in mN/m (water is 72)."),
        h("div", { class: "fig-opts" }, F.field("Viscosity at 22 \u00b0C (mPa\u00b7s)", viscIn), F.field("Surface tension (mN/m)", tensIn)),
        h("div", { class: "fig-opts" }, F.field("Volatility", volaSel), F.field("Foaming", foamSel)),
        stringyBox);

      const alertHost = h("div"), benchHost = h("div"), robotHost = h("div"), actionHost = h("div"), formulaHost = h("div");
      let res = null;
      const params = () => ({ fluid: st.fluid, vol: st.vol, tip: +st.tip, temp: st.temp, visc: st.visc, tension: st.tension, volatility: st.volatility, foaming: st.foaming, stringy: st.stringy });
      const btn = (label, fn, cls, title) => { const b = h("button", { type: "button", class: "btn" + (cls ? " " + cls : ""), title: title || null }, label); b.addEventListener("click", fn); return b; };
      const yn = (b) => (b ? "True" : "False");
      const profile = () => (nameIn.value.trim() || res.name);

      function renderOut() {
        alertHost.textContent = ""; benchHost.textContent = ""; robotHost.textContent = ""; actionHost.textContent = ""; formulaHost.textContent = "";
        customCard.style.display = st.fluid === "custom" ? "" : "none";
        res = C.compute(params());
        const items = res.errors.map((t) => ({ level: "err", text: t })).concat(res.warnings);
        const box = XK.benchAlerts(items); if (box) alertHost.appendChild(box);
        if (!res.robot) return;
        const b = res.bench, r = res.robot;
        benchHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Bench technique card"),
          h("dl", { class: "rows" },
            h("dt", null, "Mode"), h("dd", null, b.mode === "reverse" ? "Reverse pipetting" : "Forward pipetting"),
            h("dt", null, "Pre-wet"), h("dd", null, b.prewet ? b.prewet + " cycle" + (b.prewet > 1 ? "s" : "") : "Not needed"),
            h("dt", null, "Immersion depth"), h("dd", null, b.depth_mm + " mm"),
            h("dt", null, "Pause after aspiration"), h("dd", null, b.pause_s ? b.pause_s + " s" : "None"),
            h("dt", null, "Viscosity at " + st.temp + " \u00b0C"), h("dd", null, XK.liquidClass.fluidFrom(params()).visc === res.eta ? res.eta.toFixed(1) + " mPa\u00b7s" : "\u2248 " + res.eta.toFixed(1) + " mPa\u00b7s")),
          h("ol", { class: "lc-steps" }, b.steps.map((t) => h("li", null, t))),
          res.fluid.note ? h("p", { class: "fig-hint" }, res.fluid.note) : null));
        robotHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Robot liquid class"),
          h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, ["Parameter", "Value", "Unit"].map((c) => h("th", null, c)))),
            h("tbody", null, [
              ["aspirate_flow_rate", String(r.aspirate_flow_rate), "\u00b5L/s"], ["dispense_flow_rate", String(r.dispense_flow_rate), "\u00b5L/s"], ["air_gap", String(r.air_gap), "\u00b5L"],
              ["blow_out", yn(r.blow_out), ""], ["touch_tip", yn(r.touch_tip), ""], ["delay_seconds", String(r.delay_seconds), "s after aspirating"], ["dispense delay", String(r.dispense_delay_seconds), "s after dispensing"],
            ].map((row) => h("tr", null, row.map((c) => h("td", null, c))))))),
          h("p", { class: "fig-hint" }, "Flow rates are scaled from the pipette\u2019s default (" + C.TIPS[st.tip].aspirate + " \u00b5L/s for the " + C.TIPS[st.tip].cap + " \u00b5L tip) by the viscosity and foaming of the liquid. "
            + "Scope: these are rules of thumb, not measurements. Weigh 10 dispenses of your own liquid to check the volume before you rely on them.")));
        const name = profile();
        actionHost.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Use these settings"),
          h("div", { class: "fig-opts" }, F.field("Profile name", nameIn)),
          h("p", { class: "fig-hint" }, "The profile is saved in this browser. The robot protocol compiler applies it to every worklist row without a Liquid_Class; put \u201c" + name + "\u201d in a row to use it on that row only."),
          h("div", { class: "result-actions" },
            btn("Apply to Robot Compiler", applyAndOpen, "btn-primary btn-arrow", "Save this profile and open the robot protocol compiler"),
            btn("Copy robot JSON", copyJson),
            btn("Copy Liquid_Class name", () => copy(name, "Copied " + name)))));
        const text = C.logLine(params(), res, name);
        const bar = XK.formulaBar(text); if (bar) formulaHost.appendChild(bar);
      }
      async function copy(text, msg) {
        try { await navigator.clipboard.writeText(text); XK.toast(msg); } catch (e) { XK.toast("Copy was blocked by the browser"); }
      }
      function copyJson() { if (res && res.robot) copy(C.robotJson(res, profile()), "Copied the robot parameters"); }
      function applyAndOpen() {
        if (!res || !res.robot) { XK.toast("Fix the inputs first"); return; }
        const saved = C.saveProfile(res, profile());
        if (!saved) { XK.toast("This browser blocked storage, so the profile could not be saved"); return; }
        XK.toast("Saved \u201c" + saved + "\u201d for the robot compiler");
        // The profile itself is in storage; the packet carries its headline numbers so the compiler can show where they came from.
        const r = res.robot;
        XK.sendTo("robot-protocol-compiler", { kind: "liquid-class", name: saved, airGapUl: r.air_gap, aspirateUlS: r.aspirate_flow_rate, dispenseUlS: r.dispense_flow_rate,
          units: { airGapUl: { dim: "volume", unit: "\u00b5L" }, aspirateUlS: { dim: "flow", unit: "\u00b5L/s" }, dispenseUlS: { dim: "flow", unit: "\u00b5L/s" } } });
      }
      function run() { renderOut(); }

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" }, h("h2", { class: "card-title" }, "Liquid and transfer"),
            h("div", { class: "fig-opts" }, F.field("Liquid class", fluidSel), F.field("Transfer volume (\u00b5L)", volIn)),
            h("div", { class: "fig-opts" }, F.field("Pipette tip size", tipSel), F.field("Temperature", tempSel))),
          customCard,
        ],
        stage: [alertHost, benchHost, robotHost, actionHost, formulaHost],
      });
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"),
        h("div", { class: "method-body", html:
          "<p><b>Viscosity.</b> Each liquid has a viscosity at 22 &deg;C (water 1, 50% glycerol about 6, genomic DNA at high concentration about 12 mPa&middot;s) that rises as it gets colder: &eta;(T) = &eta;<sub>22</sub> &times; exp(k &times; (22 &minus; T)). "
          + "On ice a glycerol mix is about twice as thick as at room temperature.</p>"
          + "<p><b>Flow rate.</b> The robot rate is the pipette&rsquo;s default rate (OT-2: 7.56, 92.86 and 274.7 &micro;L/s for the P20, P300 and P1000) multiplied by 1 / (1 + 0.35 &times; (&eta; &minus; 1)), kept above 12%. "
          + "A foaming liquid is slowed further on aspiration and, more so, on dispensing; a stringy one by another 20%.</p>"
          + "<p><b>Air gap, blow out, touch tip.</b> An air gap of 10% of the tip (5% on ice) is used for volatile or low-surface-tension liquids that would drip; it is cut to fit the space left in the tip. "
          + "Blow out and touch tip are used for thick liquids to recover the last drop, and are switched off for foaming liquids. Thick liquids get a delay after aspirating of 0.65 &times; &radic;(&eta; &minus; 1) seconds, capped at 5.</p>"
          + "<p><b>Bench card.</b> Thick, foaming or stringy liquids are pipetted in reverse mode; volatile ones are pre-wetted three times.</p>"
          + "<p>Scope: the numbers are rules of thumb built on typical liquid properties, not a model of your pipette or tips, and a mixture can behave differently from its main component. Check by weighing, and adjust.</p>" })));
      run();
    },
  });
})(window.XK);
