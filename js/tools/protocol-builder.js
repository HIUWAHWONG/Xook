/* Bench Sheet: plan and scale a run (protocol builder), then hand it to Bench Mode, a printout, a teammate or the robot compiler. */
(function (XK) {
  "use strict";
  XK.registerTool({
    id: "protocol-builder",
    title: "Bench Sheet protocol builder",
    symbol: "Bs",
    category: "Proteins, Assays & Plots",
    summary: "Build a bench checklist from calculator results or a starter template, scale it to N samples with pipetting overage, then print it, run it in Bench Mode or hand it off.",
    keywords: "bench sheet protocol builder checklist pocket bench sheet master mix scale samples overage pipetting overage sub microliter guardrail bench mode run sheet team handoff robot worklist notebook",
    remember: false,
    render(root) {
      const { h } = XK.ui;
      const B = XK.benchSheet;
      let sheet = B.read();
      const q = (location.hash.split("?")[1] || "");
      const shared = new URLSearchParams(q).get("sheet");
      if (shared) {
        const d = B.decode(shared);
        if (d) { sheet = B.write(d); XK.toast("Loaded the shared bench sheet."); }
      }
      const save = () => { B.write(sheet); };

      // ---------- settings ----------
      const field = (label, input, hint) => h("div", { class: "field" }, h("label", null, label), input, hint ? h("div", { class: "hint" }, hint) : null);
      const titleIn = h("input", { type: "text", value: sheet.title, maxlength: "80", autocomplete: "off" });
      const nIn = h("input", { type: "text", inputmode: "decimal", value: String(sheet.n), autocomplete: "off" });
      const ovIn = h("input", { type: "text", inputmode: "decimal", value: String(sheet.overage_pct), autocomplete: "off" });
      const tplSel = h("select", null, h("option", { value: "" }, "Choose a template"), B.TEMPLATES.map((t) => h("option", { value: t.id }, t.title)));
      const loadTpl = h("button", { type: "button", class: "btn" }, "Load template");
      const scope = h("p", { class: "hint" }, "Totals are volume \u00d7 N \u00d7 (1 + overage) plus a rule-of-thumb allowance for viscous or volatile stocks. Starter templates are generic starting points: check every volume against your own reagent datasheets and calibrate the allowances to your pipettes.");

      // ---------- steps ----------
      const tbody = h("div", { class: "bs-steps" });
      const guardHost = h("div", { class: "bs-guards", role: "status" });
      const countLine = h("div", { class: "bs-count" });
      const mk = (cls, label, title, fn) => { const b = h("button", { type: "button", class: cls, title, "aria-label": title }, label); b.addEventListener("click", fn); return b; };

      function totalsFor(s, cell) {
        const sc = B.scaled(s, sheet);
        cell.textContent = sc.total > 0 ? B.fmt(sc.total) + " \u00b5L" : "";
      }
      function refreshGuards() {
        guardHost.textContent = "";
        B.guards(sheet).forEach(({ step, g }) => {
          const b = h("button", { type: "button", class: "pill-btn" }, "Make working stock in Tubes");
          b.addEventListener("click", () => {
            const res = XK.tubes.add({ name: (step.reagent || "Stock") + " 1:" + g.factor, value: g.factor, unit: "\u00d7 dilution", toolId: "protocol-builder" });
            XK.toast(res.ok ? "Saved a 1:" + g.factor + " working stock to Tubes. Dispense " + g.dispense_uL + " \u00b5L." : res.error);
          });
          guardHost.appendChild(h("div", { class: "bench-alert warn bs-guard" }, h("span", null, (step.reagent || "Step") + ": " + g.text), b));
        });
        const done = sheet.steps.filter((s) => s.done).length;
        countLine.textContent = sheet.steps.length ? sheet.steps.length + " steps, " + done + " checked off" : "No steps yet. Load a template, add a step, or use + Bench Sheet on any calculator result.";
        pocket.replaceWith(pocket = buildPocket());
      }

      function row(s, i) {
        const act = h("select", { "aria-label": "Action" }, B.ACTIONS.map((a) => h("option", { value: a, selected: a === s.action }, a)));
        const reag = h("input", { type: "text", value: s.reagent, placeholder: "Reagent or step", "aria-label": "Reagent", autocomplete: "off" });
        const vol = h("input", { type: "text", inputmode: "decimal", value: s.volume_uL ? String(s.volume_uL) : "", placeholder: "\u00b5L", "aria-label": "Volume in microlitres", autocomplete: "off" });
        const liq = h("select", { "aria-label": "Liquid class" }, Object.keys(B.LIQUID).map((k) => h("option", { value: k, selected: k === s.liquid_class }, B.LIQUID[k].label.split(" (")[0])));
        const dur = h("input", { type: "text", inputmode: "decimal", value: s.duration_s ? String(Math.round(s.duration_s / 6) / 10) : "", placeholder: "min", "aria-label": "Duration in minutes", autocomplete: "off" });
        const notes = h("textarea", { rows: "1", class: "bs-notes-in", placeholder: "Notes", "aria-label": "Notes", autocomplete: "off" }, s.notes || "");
        const fit = () => { notes.style.height = "auto"; notes.style.height = Math.min(notes.scrollHeight, 160) + "px"; };
        notes.addEventListener("input", fit); setTimeout(fit, 0);
        const total = h("output", { class: "bs-total" });
        const tick = h("button", { type: "button", class: "bs-check", "aria-pressed": s.done ? "true" : "false", "aria-label": "Mark step " + (i + 1) + " done" }, s.done ? "\u2611" : "\u2610");
        const lab = (text, ctl) => h("label", { class: "bs-param" }, h("span", null, text), ctl);
        // A sample step takes its volume from a mass and a measured concentration; the tube picker fills the concentration.
        const mass = h("input", { type: "text", inputmode: "decimal", value: s.mass_ng ? String(s.mass_ng) : "", placeholder: "ng", "aria-label": "Mass in nanograms", autocomplete: "off" });
        const conc = h("input", { type: "text", inputmode: "decimal", value: s.conc ? String(s.conc) : "", placeholder: "ng/\u00b5L", "aria-label": "Concentration in ng per microlitre", autocomplete: "off" });
        const fin = h("input", { type: "text", inputmode: "decimal", value: s.final_uL ? String(s.final_uL) : "", placeholder: "\u00b5L", "aria-label": "Final volume in microlitres", autocomplete: "off" });
        const tubes = XK.tubes ? XK.tubes.all() : [];
        const tubeSel = h("select", { "aria-label": "Active Tube" }, h("option", { value: "" }, "None"), tubes.map((t) => h("option", { value: t.name, selected: t.name === s.tube }, t.name + " (" + t.value + " " + t.unit + ")")));
        const isSample = s.action === "sample";
        const params = isSample
          ? [lab("Mass (ng)", mass), lab("Concentration (ng/\u00b5L)", conc), lab("Final volume (\u00b5L)", fin), lab("Active Tube", tubeSel), lab("Sample per tube", total)]
          : [lab("Volume (\u00b5L)", vol), lab("Liquid class", liq), lab("Duration (min)", dur), lab("Total to prepare", total)];
        const tr = h("div", { class: "protocol-step bs-step" + (s.done ? " is-done" : ""), role: "group", "aria-label": "Step " + (i + 1) },
          h("div", { class: "bs-top" }, tick, h("span", { class: "bs-num", "aria-hidden": "true" }, String(i + 1)), act, reag,
            h("span", { class: "bs-ops" }, mk("bs-op", "\u2191", "Move up", () => move(i, -1)), mk("bs-op", "\u2193", "Move down", () => move(i, 1)), mk("bs-op", "\u00d7", "Delete step", () => { sheet.steps.splice(i, 1); save(); draw(); }))),
          h("div", { class: "bs-params" }, params),
          h("div", { class: "bs-notes" }, notes));
        tick.addEventListener("click", () => { s.done = !s.done; save(); tr.classList.toggle("is-done", s.done); tick.textContent = s.done ? "\u2611" : "\u2610"; tick.setAttribute("aria-pressed", String(s.done)); refreshGuards(); });
        const numOf = (el) => Math.max(0, parseFloat(el.value.replace(",", ".")) || 0);
        const upd = () => {
          const changed = act.value !== s.action;
          s.action = act.value; s.reagent = reag.value; s.liquid_class = liq.value; s.notes = notes.value;
          if (s.action === "sample") {
            s.mass_ng = numOf(mass); s.conc = numOf(conc); s.final_uL = numOf(fin); s.tube = tubeSel.value;
            s.volume_uL = s.mass_ng > 0 && s.conc > 0 ? Math.round((s.mass_ng / s.conc) * 1000) / 1000 : 0;
          } else s.volume_uL = numOf(vol);
          s.duration_s = Math.round(numOf(dur) * 60);
          save();
          if (changed) { draw(); return; }
          totalsFor(s, total); refreshGuards();
        };
        tubeSel.addEventListener("change", () => {
          const t = tubes.find((x) => x.name === tubeSel.value);
          const c = t ? B.concToNgUl(t.value, t.unit) : null;
          if (c) conc.value = String(c);
          upd();
        });
        [act, reag, vol, liq, dur, notes, mass, conc, fin].forEach((el) => el.addEventListener(el.tagName === "SELECT" ? "change" : "input", upd));
        totalsFor(s, total);
        return tr;
      }
      function move(i, d) { const j = i + d; if (j < 0 || j >= sheet.steps.length) return; const t = sheet.steps[i]; sheet.steps[i] = sheet.steps[j]; sheet.steps[j] = t; save(); draw(); }
      function draw() {
        tbody.textContent = "";
        sheet.steps.forEach((s, i) => tbody.appendChild(row(s, i)));
        empty.hidden = sheet.steps.length > 0;
        floatBar.hidden = !sheet.steps.length;
        refreshGuards();
      }
      function redrawTotals() { draw(); }

      titleIn.addEventListener("input", () => { sheet.title = titleIn.value; save(); refreshGuards(); });
      nIn.addEventListener("input", () => { sheet.n = Math.max(1, Math.round(parseFloat(nIn.value) || 1)); save(); redrawTotals(); });
      ovIn.addEventListener("input", () => { sheet.overage_pct = Math.max(0, parseFloat(ovIn.value.replace(",", ".")) || 0); save(); redrawTotals(); });
      function loadTemplate(id) {
        sheet = B.write(B.fromTemplate(id));
        titleIn.value = sheet.title; nIn.value = String(sheet.n); ovIn.value = String(sheet.overage_pct);
        tplSel.value = id;
        draw();
      }
      loadTpl.addEventListener("click", () => {
        if (!tplSel.value) { XK.toast("Choose a template first."); return; }
        loadTemplate(tplSel.value);
      });
      // Empty state: the four starter templates, one tap to fill the sheet and one more (or the same tap) to run it.
      const empty = h("div", { class: "bs-empty" },
        h("p", { class: "bs-empty-lead" }, "Start from a template, or queue results with + Bench Sheet on any calculator."),
        h("div", { class: "bs-empty-grid" }, B.TEMPLATES.map((t) => {
          const load = h("button", { type: "button", class: "bs-tpl" }, h("b", null, t.title), h("span", null, t.steps.length + " steps, N = " + t.n));
          load.addEventListener("click", () => loadTemplate(t.id));
          const run = h("button", { type: "button", class: "bs-tpl-run" }, "Load and start Bench Mode");
          run.addEventListener("click", () => { loadTemplate(t.id); start.click(); });
          return h("div", { class: "bs-tpl-card" }, load, run);
        })));
      const addStep = mk("btn", "Add step", "Append an empty step", () => { sheet.steps.push(B.makeStep({ action: "add" })); save(); draw(); });

      // ---------- pocket sheet (print only) ----------
      function buildPocket() {
        const lines = sheet.steps.map((s, i) => {
          const sc = B.scaled(s, sheet);
          return h("li", { class: "ps-step" },
            h("span", { class: "ps-box", "aria-hidden": "true" }, "\u2610"),
            h("span", { class: "ps-text" }, h("b", null, sc.total > 0 ? B.fmt(sc.total) + " \u00b5L " : ""), (s.reagent || "") + (s.notes ? (s.reagent ? " \u2013 " : "") + s.notes : "") + (s.duration_s ? " (" + Math.round(s.duration_s / 60) + " min)" : "")),
            h("span", { class: "ps-line" }, "Time / Lot #: ______________"));
        });
        return h("section", { class: "pocket-sheet", "aria-hidden": "true" },
          h("h2", null, sheet.title), h("p", { class: "ps-meta" }, "N = " + sheet.n + " \u00b7 +" + B.fmt(sheet.overage_pct) + "% overage \u00b7 " + new Date().toISOString().slice(0, 10) + " \u00b7 xook.uk"),
          h("ol", null, lines));
      }
      let pocket = buildPocket();

      // ---------- outputs ----------
      const need = () => { if (!sheet.steps.length) { XK.toast("Add some steps first."); return false; } return true; };
      const start = h("button", { type: "button", class: "btn btn-primary bs-start" }, "Start Bench Mode");
      const floatBar = h("div", { class: "bs-float" }, start);
      start.addEventListener("click", () => {
        if (!need()) return;
        if (XK.benchMode && XK.benchMode.start) XK.benchMode.start(B.toBenchSteps(sheet), { title: sheet.title, sheet: true });
      });
      const print = mk("btn", "Print Pocket Bench Sheet", "Print a compact checklist with write-in lines", () => { if (need()) window.print(); });
      const share = mk("btn", "Share Prep Handoff", "Copy a link that opens this sheet for a teammate", async () => {
        if (!need()) return;
        const url = location.origin + location.pathname + "#/protocol-builder?sheet=" + B.encode(sheet);
        try { await navigator.clipboard.writeText(url); XK.toast("Handoff link copied."); } catch (e) { XK.toast("Could not copy the link."); }
      });
      const robot = mk("btn btn-secondary bs-wide", "Send to Robot Protocol Compiler", "Pass the structured steps to the compiler as a worklist", () => {
        if (!need()) return;
        XK.sendTo("robot-protocol-compiler", B.toRobotPayload(sheet));
      });
      const copy = mk("btn", "Copy for Lab Notebook", "Copy the sheet as plain text", async () => {
        if (!need()) return;
        try { await navigator.clipboard.writeText(B.toText(sheet)); XK.toast("Copied."); } catch (e) { XK.toast("Could not copy."); }
      });
      const json = mk("btn", "JSON", "Structured steps for other software", () => { if (need()) XK.data.download("xook-bench-sheet.json", JSON.stringify(B.toRunJson(sheet), null, 2), "application/json"); });
      const clear = mk("btn btn-danger", "Clear sheet", "Remove every step", () => { sheet = B.write(B.emptySheet()); titleIn.value = sheet.title; nIn.value = "1"; ovIn.value = "10"; draw(); });

      const table = h("div", { class: "bs-list" }, tbody);
      draw();

      root.appendChild(h("div", { class: "bs-grid" },
        h("div", { class: "card inputs bs-side" },
          h("h2", { class: "card-title" }, "Plan and scale"),
          field("Sheet title", titleIn),
          field("Sample count (N)", nIn, "Reactions or samples to prepare for"),
          field("Pipetting overage (%)", ovIn, "10% is a common allowance for losses to tips and tube walls"),
          field("Starter template", tplSel), loadTpl, scope),
        h("div", { class: "card result-card bs-main" },
          h("h2", { class: "card-title" }, "Steps"),
          countLine, guardHost,
          empty, h("div", { class: "bs-wrap" }, table),
          h("div", { class: "result-actions bs-actions" }, addStep, print, share),
          h("div", { class: "result-actions bs-actions" }, robot, copy, json, clear),
          floatBar,
          h("p", { class: "hint" }, "Bench Sheet plans and scales the run; Bench Log records what you did. Steps are saved only in this browser, in a structured format that other tools can read.")),
        pocket));
    },
  });
})(window.XK);
