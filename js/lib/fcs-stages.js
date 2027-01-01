/* Xook FCS workbench stages: Panel (optional), then Set up, Gate, Results, Figure. The viewer (js/tools/fcs-viewer.js) owns the data, the plot and
 * every calculation; this file lays its controls out by stage and renders the tube table, the gating strategy strip, the
 * "same gate in every sample" grid and the results view. Pure functions first, DOM mount last. Research Use Only. */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  const STAGES = [["panel", "Panel"], ["setup", "Set up"], ["gate", "Gate"], ["results", "Results"], ["figure", "Figure"]];
  /** What the person wants to find out: picks the first readout and the next step offered after gating. */
  const GOALS = [
    { id: "positive", title: "How many cells are positive?", text: "One gate or four quadrants, by condition", metric: "pctParent" },
    { id: "bright", title: "How bright is the marker?", text: "Median intensity and Stain Index", metric: "median", view: "stain" },
    { id: "cycle", title: "Are cells cycling or dividing?", text: "DNA content or dye dilution fits", metric: "pctParent" },
    { id: "clusters", title: "Which populations are there?", text: "Clusters and a 2D map", metric: "pctParent" },
  ];

  /**
   * Condition of every sample. An explicit tag always wins. Without one, names that differ only by a trailing number are
   * replicates of one condition, but only when at least one such set exists (otherwise nothing is guessed and "" is returned).
   * items: [{name, group}]; nameOf strips a trailing replicate number (XK.pipeData.groupNameOf).
   */
  function conditions(items, nameOf) {
    const guess = items.map((o) => nameOf(o.name)), n = {};
    guess.forEach((g) => { n[g] = (n[g] || 0) + 1; });
    const replicated = Object.keys(n).some((k) => n[k] > 1);
    return items.map((o, i) => o.group || (replicated ? guess[i] : ""));
  }

  /** Gates in drawing order of the tree (parents first); chained is true when a gate directly follows its parent. */
  function gateOrder(gates) {
    const out = [], ids = new Set(gates.map((g) => g.id));
    const walk = (pid, depth) => gates.filter((g) => ((g.parent && ids.has(g.parent) ? g.parent : null)) === pid && g.type !== "bool").forEach((g) => {
      const prev = out[out.length - 1];
      out.push({ gate: g, depth, chained: !out.length || (prev ? prev.gate.id : null) === pid });
      if (depth < 64) walk(g.id, depth + 1);
    });
    walk(null, 0);
    gates.filter((g) => g.type === "bool").forEach((g) => out.push({ gate: g, depth: 0, chained: false }));
    return out;
  }

  const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  const sd = (v) => { if (v.length < 2) return NaN; const m = mean(v); return Math.sqrt(v.reduce((a, b) => a + (b - m) * (b - m), 0) / (v.length - 1)); };

  /**
   * Group a readout by condition and test it. rows: [{name, cond, value}]; rows without a condition are left out.
   * Two conditions: Welch's t test; three or more: Welch's ANOVA. Each condition needs two tubes, and the test is skipped otherwise.
   */
  function compare(rows, bio) {
    const groups = [];
    rows.forEach((r) => {
      if (!r.cond || !isFinite(r.value)) return;
      let g = groups.find((q) => q.name === r.cond);
      if (!g) groups.push(g = { name: r.cond, values: [], samples: [] });
      g.values.push(r.value); g.samples.push(r.name);
    });
    groups.forEach((g) => { g.mean = mean(g.values); g.sd = sd(g.values); });
    let test = null, why = "";
    if (groups.length < 2) why = "Give the samples at least two conditions in Set up to compare them.";
    else if (groups.some((g) => g.values.length < 2)) why = "A test needs at least two samples in every condition.";
    else {
      const t = groups.length === 2 ? bio.ttest(groups[0].values, groups[1].values, "welch") : bio.welchAnova(groups.map((g) => g.values));
      if (isFinite(t.p)) test = { name: t.test, p: t.p }; else why = "The values do not vary enough within a condition to test them.";
    }
    return { groups, test, why };
  }

  /** Axis maximum and ticks for values from zero: about five round steps. */
  function niceTicks(max) {
    if (!(max > 0) || !isFinite(max)) return [0, 1];
    const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw - 1e-12);
    const out = []; for (let i = 0; i * step < max + step - 1e-9 && i < 12; i++) out.push(+(i * step).toPrecision(12));
    return out;
  }

  /**
   * Mount the four stages. ctx (all supplied by the viewer):
   *   h, sv, btn, sel, icon, state; tubes(), activeTube(), tubeColour(i), condColour(name), condOf() -> [condition per tube];
   *   masks(t), rows() -> tubeRows of every tube, mini(t, gate, w, h) -> canvas or null, pct(v), count(v);
   *   parts: { drop, demos, addBtn, addIn, demoSel, clearBtn, mergeBtn, title, comp, integrity, error, strip, plot, extra, batch, studio, panel, stain, paper, methods, mfi };
   *   setActive(i), setRole(t, role), setName(t, name), setGroup(t, text), removeTube(i), reveal(id), addInside(id), autoGate(), override(gate, on), manage(),
   *   checks() -> { comp, flow: [names], channels }, actions: { ... }, onStage(id).
   */
  function mount(ctx) {
    const h = ctx.h, st = ctx.state, P = ctx.parts;
    let stage = "setup", timer = 0;
    st.goal = st.goal || "positive";
    st.resView = st.resView || "compare";
    st.readout = st.readout || { metric: "pctParent", gate: "" };
    const plain = (el) => { el.setAttribute("data-no-remember", "1"); return el; };
    const gateById = (id) => st.gates.find((g) => g.id === id) || null;
    const isOpen = () => ctx.tubes().length > 0;

    // ---------- stage bar ----------
    const nav = h("div", { class: "fcs-stagebar", role: "tablist", "aria-label": "Analysis stage" });
    const navBtns = {};
    STAGES.forEach(([id, label], i) => {
      const note = h("span", { class: "fcs-stage-note" });
      const b = h("button", { type: "button", class: "fcs-stagebtn", role: "tab", "data-stage": id }, h("span", { class: "fcs-stage-name" }, i ? h("span", { class: "fcs-stage-num" }, String(i)) : null, label), note);
      b.addEventListener("click", () => go(id));
      navBtns[id] = { b, note }; nav.appendChild(b);
    });

    // ---------- 1 Set up ----------
    const goalBtns = GOALS.map((g) => {
      const b = h("button", { type: "button", class: "fcs-goal" }, h("b", null, g.title), h("span", null, g.text));
      b.addEventListener("click", () => { st.goal = g.id; st.readout.metric = g.metric; st.resView = g.view || "compare"; sync(); });
      return [g.id, b];
    });
    const table = h("div", { class: "fcs-tubetable" });
    const checks = h("div", { class: "fcs-checks" });
    const startBtn = ctx.btn("Start gating", () => go("gate"), "btn-primary fcs-next", "Draw gates on the loaded samples");
    const setup = h("section", { class: "fcs-stagepane fcs-setup", "aria-label": "Set up" },
      h("h2", { class: "fcs-h" }, "What do you want to find out?"),
      h("div", { class: "fcs-goals" }, goalBtns.map((g) => g[1])),
      h("div", { class: "fcs-setup-grid" },
        h("div", { class: "fcs-setup-main" },
          h("div", { class: "fcs-rowhead" }, P.title, h("span", { class: "fcs-rowhead-acts" }, P.addIn, P.demoSel, P.mergeBtn, P.clearBtn, P.addBtn)),
          table),
        h("div", { class: "fcs-setup-side" }, h("h3", { class: "fcs-h3" }, "Before you gate"), checks, startBtn,
          h("p", { class: "fcs-ruo" }, "For Research Use Only (RUO). Files stay in this browser."))));

    function renderTable() {
      const tubes = ctx.tubes();
      const focused = document.activeElement && table.contains(document.activeElement) ? document.activeElement.getAttribute("data-cell") : null;
      table.textContent = "";
      [P.demoSel, P.mergeBtn, P.clearBtn, P.addBtn].forEach((b) => { b.hidden = !tubes.length; });
      if (!tubes.length) { table.append(P.drop, P.demos); return; }
      const conds = ctx.condOf(), flow = ctx.checks().flow;
      const body = tubes.map((t, i) => {
        const name = plain(h("input", { type: "text", class: "fcs-tt-in", "aria-label": "Name of sample " + t.name, "data-cell": "n" + i })); name.value = t.name;
        name.addEventListener("change", () => ctx.setName(t, name.value.trim() || t.name));
        const role = plain(ctx.sel(t.role, ctx.roles.map((r) => ({ value: r[0], label: r[1] })), () => ctx.setRole(t, role.value)));
        role.setAttribute("aria-label", "Used as, sample " + t.name); role.setAttribute("data-cell", "r" + i);
        const own = t.group || "", guess = !own && conds[i] ? conds[i] : "";
        const cond = plain(h("input", { type: "text", class: "fcs-tt-in" + (guess ? " is-guess" : ""), list: "fcs-cond-list", placeholder: t.role === "sample" ? "Add condition" : "Control", "aria-label": "Condition of sample " + t.name, "data-cell": "c" + i,
          title: guess ? "Taken from the sample name; type to change it" : null }));
        cond.value = own || guess; cond.disabled = t.role !== "sample";
        cond.addEventListener("change", () => ctx.setGroup(t, cond.value.trim()));
        const del = h("button", { type: "button", class: "fcs-tt-del", title: "Remove " + t.name, "aria-label": "Remove sample " + t.name }, XK.ui.glyph("close", 12));
        del.addEventListener("click", () => ctx.removeTube(i));
        const bad = flow.indexOf(t.name) >= 0, fixed = (t.ds.repairs || []).length;
        const look = bad ? h("button", { type: "button", class: "fcs-link is-warn" }, "Flow rate to review") : h("span", { class: fixed ? "is-warn" : "is-ok" }, fixed ? "Read after repair" : "Ready");
        if (bad) look.addEventListener("click", () => { ctx.setActive(i); ctx.actions.qc(); });
        const thumb = ctx.preview(t);
        if (thumb) thumb.setAttribute("title", "All events, FSC against SSC where the file has them");
        return h("tr", null, h("td", null, h("span", { class: "fcs-tt-sample" }, name, thumb || h("span", { class: "fcs-mini-none" }))), h("td", null, role),
          h("td", null, h("span", { class: "fcs-tt-cond" }, h("span", { class: "fcs-tube-dot", style: "background:" + (conds[i] ? ctx.condColour(conds[i]) : "#CBD5E1") }), cond)),
          h("td", { class: "is-num" }, t.ds.count.toLocaleString("en-US")), h("td", null, look), h("td", null, del));
      });
      const list = h("datalist", { id: "fcs-cond-list" }, Array.from(new Set(conds.filter(Boolean))).map((c) => h("option", { value: c })));
      table.append(h("div", { class: "table-wrap" }, h("table", { class: "fcs-tt" },
        h("thead", null, h("tr", null, ["Sample", "Used as", "Condition", "Events", "Check", ""].map((c, i) => h("th", { class: i === 3 ? "is-num" : null }, c)))), h("tbody", null, body))), list);
      if (focused) { const el = table.querySelector('[data-cell="' + focused + '"]'); if (el) el.focus(); }
    }
    function renderChecks() {
      const c = ctx.checks();
      const row = (name, tag, ok, text, link, fn) => h("div", { class: "fcs-check" }, h("div", { class: "fcs-check-top" }, h("b", null, name), h("span", { class: ok === null ? "" : ok ? "is-ok" : "is-warn" }, tag)), h("p", null, text), link ? linkBtn(link, fn) : null);
      checks.textContent = "";
      if (!isOpen()) { checks.appendChild(h("div", { class: "fcs-check" }, h("p", null, "Compensation, flow rate and channel names are checked here once a file is open."))); return; }
      const comp = h("div", { class: "fcs-check" }, P.comp, h("p", null, c.matrix), h("span", { class: "fcs-check-links" }, linkBtn("Review matrix", ctx.actions.comp), linkBtn(c.planned ? "Edit panel plan" : "Use a panel plan", ctx.actions.panel)));
      checks.append(comp,
        row("Flow rate", c.flow.length ? c.flow.length + " to review" : "Steady", !c.flow.length, c.flow.length ? c.flow.slice(0, 3).join(", ") + (c.flow.length > 3 ? " and " + (c.flow.length - 3) + " more" : "") + ": the event rate or signal shifts over time." : "No unsteady stretch found.", "Look at the time plots", ctx.actions.qc),
        row("Channels", c.channels.ok ? "All match" : "Differ", c.channels.ok, c.channels.text));
    }
    const linkBtn = (label, fn) => { const b = h("button", { type: "button", class: "fcs-link" }, label); b.addEventListener("click", fn); return b; };

    // ---------- 2 Gate ----------
    const strategy = h("div", { class: "fcs-strategy", role: "group", "aria-label": "Gating strategy" });
    const fitTitle = h("h3", { class: "fcs-h3" }), fitNote = h("span", { class: "fcs-fit-note" });
    const fitGrid = h("div", { class: "fcs-fitgrid" });
    const readout = h("span", { class: "fcs-gate-read", "aria-live": "polite" });
    const deepPanel = h("div", { class: "fcs-pop-panel fcs-deep-panel" }), deepName = h("span", null, "Go deeper");
    const deep = h("details", { class: "fcs-pop fcs-deep" }, h("summary", { class: "btn fcs-pop-sum" }, deepName, ctx.icon("chevD", 12)), deepPanel);
    [["Cell cycle fit", "G0/G1, S and G2/M fractions", "cycle"], ["Proliferation fit", "Generations from dye dilution", "prolif"], ["Clusters and 2D map", "Groups found across all markers", "clusters"],
      ["Combine gates", "AND, OR and NOT of existing gates", "bool"], ["Overlay samples", "Histograms of one channel from every sample", "overlay"], ["QC diagnostics", "Event rate, channel pairs and spreading", "qc"]].forEach(([t, d, k]) => {
      const b = h("button", { type: "button", class: "fcs-deep-item" }, h("b", null, t), h("span", null, d));
      b.addEventListener("click", () => { deep.open = false; ctx.actions[k](); });
      deepPanel.appendChild(b);
    });
    const nextBtn = ctx.btn("See results", () => nextStep(), "btn-primary fcs-next", null);
    const onlyBtn = ctx.btn("", () => { const g = shownGate(), t = ctx.activeTube(); if (g && t) ctx.override(g, !(g.ovr && g.ovr[t.id])); }, "fcs-only", null);
    const gatePane = h("section", { class: "fcs-stagepane fcs-gatepane", "aria-label": "Gate" }, strategy,
      h("div", { class: "fcs-gate-grid" },
        h("div", { class: "fcs-gate-main" }, P.plot, h("div", { class: "fcs-gate-foot" }, readout, deep)),
        h("div", { class: "fcs-gate-fit" }, h("div", { class: "fcs-rowhead" }, fitTitle, fitNote), fitGrid, h("div", { class: "fcs-fit-acts" }, onlyBtn, nextBtn))),
      P.strip, P.extra);

    /** The gate being checked: the selected one, else the gate that made the shown population. */
    const shownGate = () => gateById(st.selGate) || gateById(st.activeGate);
    function stats(t, g) {
      const ms = ctx.masks(t), m = g ? ms.get(g.id) : null;
      if (!g) return { n: t.ds.count, pct: 100 };
      if (!m) return { n: NaN, pct: NaN };
      const pm = g.parent ? ms.get(g.parent) : null, den = g.type === "bool" || !pm ? t.ds.count : pm.count;
      return { n: m.count, pct: den ? (m.count / den) * 100 : NaN };
    }
    const parentName = (g) => (g && g.type !== "bool" && gateById(g.parent) ? gateById(g.parent).name : "all events");

    function renderStrategy() {
      const t = ctx.activeTube(), keep = strategy.scrollLeft; strategy.textContent = "";
      if (!t) return;
      const shown = shownGate(), order = gateOrder(st.gates);
      if (!order.length) {
        strategy.append(h("div", { class: "fcs-strategy-empty" }, h("b", null, "No gates yet"), h("span", null, "Draw one on the plot, or start from a first guess of cells and singlets and adjust it by eye.")),
          ctx.btn("+ Auto-Gate Cells & Singlets", () => ctx.autoGate(), "btn-primary fcs-empty-go", "Add starter Cells (FSC-A / SSC-A) and Singlets (FSC-A / FSC-H) gates scaled to this file"));
        return;
      }
      order.forEach((o, i) => {
        const g = o.gate, s = stats(t, g);
        if (i) strategy.appendChild(o.chained ? h("span", { class: "fcs-strat-arrow", "aria-hidden": "true" }, ctx.icon("chevron", 16)) : h("span", { class: "fcs-strat-gap", "aria-hidden": "true" }));
        const b = h("button", { type: "button", class: "fcs-strat" + (shown && shown.id === g.id ? " is-on" : ""), "data-strat": g.id, "aria-pressed": shown && shown.id === g.id ? "true" : "false", title: "Show and edit " + g.name + "; double-click to rename it" },
          ctx.mini(t, g, 84, 70) || h("span", { class: "fcs-mini-none" }),
          h("span", { class: "fcs-strat-text" }, h("b", null, g.name), h("span", { class: "fcs-strat-pct" }, ctx.pct(s.pct)), h("span", { class: "fcs-strat-of" }, "of " + parentName(g))));
        b.addEventListener("click", () => ctx.reveal(g.id));
        b.addEventListener("dblclick", () => ctx.rename(g.id));
        strategy.appendChild(b);
      });
      const inside = shown && shown.type !== "bool" ? shown : null;
      strategy.append(h("span", { class: "fcs-strat-acts" },
        ctx.btn(inside ? "Gate inside " + inside.name : "Add gate", () => ctx.addInside(inside ? inside.id : null), "fcs-strat-add", "Show only these events and draw the next gate on them"),
        ctx.btn("Manage gates", () => ctx.manage(), "", "Rename, recolour, backgate, combine or delete gates; load and save gate templates")));
      strategy.scrollLeft = keep;
      const on = strategy.querySelector(".is-on");
      if (on && stage === "gate" && (on.offsetLeft < strategy.scrollLeft || on.offsetLeft + on.offsetWidth > strategy.scrollLeft + strategy.clientWidth)) strategy.scrollLeft = on.offsetLeft - 40;
    }
    function renderFit() {
      const t0 = ctx.activeTube(), g = shownGate(), tubes = ctx.tubes(); if (!t0) return;
      const keep = fitGrid.scrollTop;
      fitTitle.textContent = g ? "Does " + g.name + " fit every sample?" : "Every sample, all events";
      const pinned = g && g.ovr ? tubes.filter((t) => g.ovr[t.id]).length : 0;
      fitNote.textContent = !g ? "" : pinned ? pinned + " sample" + (pinned === 1 ? " has its" : "s have their") + " own boundary" : "One gate for all samples";
      const conds = ctx.condOf();
      fitGrid.textContent = "";
      tubes.forEach((t, i) => {
        const s = stats(t, g), on = t === t0;
        const b = h("button", { type: "button", class: "fcs-fit" + (on ? " is-on" : ""), "data-tube": t.id, "aria-pressed": on ? "true" : "false", title: t.name + (conds[i] ? " (" + conds[i] + ")" : "") },
          ctx.mini(t, g, 180, 120) || h("span", { class: "fcs-mini-none" }, "Channel not in this sample"),
          h("span", { class: "fcs-fit-line" }, h("span", { class: "fcs-tube-dot", style: "background:" + (conds[i] ? ctx.condColour(conds[i]) : "#94A3B8") }), h("span", { class: "fcs-fit-name" }, t.name), h("b", null, ctx.pct(s.pct))));
        b.addEventListener("click", () => { if (!on) ctx.setActive(i); });
        fitGrid.appendChild(b);
      });
      fitGrid.scrollTop = keep;
      const s = stats(t0, g);
      readout.textContent = "";
      readout.append(h("span", null, h("b", null, ctx.count(s.n)), " events"), g ? h("span", null, h("b", null, ctx.pct(s.pct)), " of " + parentName(g)) : h("span", null, "in " + t0.name));
      deepName.textContent = g ? "Go deeper on " + g.name : "Go deeper";
      const own = !!(g && g.ovr && g.ovr[t0.id]);
      onlyBtn.hidden = !g || g.type === "bool" || !!g.thr || tubes.length < 2;
      onlyBtn.textContent = own ? "Use the shared gate again" : "Adjust only " + t0.name;
      onlyBtn.title = own ? "Drop this sample's own boundary" : "Give this sample its own boundary; the other samples keep the shared gate";
      nextBtn.textContent = st.goal === "cycle" ? "Fit cell cycle" : st.goal === "clusters" ? "Find populations" : "See results";
    }
    function nextStep() { if (st.goal === "cycle") ctx.actions.cycle(); else if (st.goal === "clusters") ctx.actions.clusters(); else go("results"); }

    // ---------- 3 Results ----------
    const resHost = h("div", { class: "fcs-res" });
    const viewBtns = [["compare", "Compare conditions"], ["stain", "Stain Index"]].map(([id, label]) => {
      const b = h("button", { type: "button", class: "fcs-resview", "data-view": id }, label);
      b.addEventListener("click", () => { st.resView = id; if (allowed("results")) render(); else go("setup"); });
      return [id, b];
    });
    const allStats = h("details", { class: "card fcs-allstats" }, h("summary", null, h("b", null, "Every gate and metric"), h("span", { class: "fig-hint" }, " full table, condition summaries, group tests, derived columns and Bench Log")), P.batch);
    const resPane = h("section", { class: "fcs-stagepane fcs-respane", "aria-label": "Results" }, h("div", { class: "fcs-resviews", role: "group", "aria-label": "Results view" }, viewBtns.map((v) => v[1])), resHost, P.stain, allStats);
    const METRICS = [{ value: "pctParent", label: "% of parent" }, { value: "pctTotal", label: "% of all events" }, { value: "median", label: "median intensity" }, { value: "events", label: "event count" }];
    function resultModel() {
      const gates = gateOrder(st.gates).map((o) => o.gate), R = st.readout;
      if (!gates.length) return null;
      const g = gateById(readGate()), conds = ctx.condOf(), tubes = ctx.tubes(), all = ctx.rows(), per = st.gates.length + 1;   // one block of rows per tube, in tube order
      const rows = tubes.map((t, i) => {
        const r = all.slice(i * per, (i + 1) * per).find((q) => q.id === g.id) || {};
        return { i, name: t.name, role: t.role, cond: t.role === "sample" ? conds[i] : "", parent: r.parentCount, events: r.events, pct: r.pctParent, median: r.median, value: r.ok === false ? NaN : r[R.metric] };
      });
      const order = []; rows.forEach((r) => { if (r.cond && order.indexOf(r.cond) < 0) order.push(r.cond); });
      const rank = (r) => (r.role !== "sample" ? -1 : r.cond ? order.indexOf(r.cond) : 999);
      rows.sort((a, b) => rank(a) - rank(b) || a.i - b.i);
      return { g, gates, rows, cmp: compare(rows, XK.biostats) };
    }
    const isPct = (m) => m === "pctParent" || m === "pctTotal";
    const show = (v) => (isPct(st.readout.metric) ? ctx.pct(v) : isFinite(v) ? ctx.count(v) : "n/a");
    const readoutName = (m) => (st.readout.metric === "median" ? "Median " + ctx.mfiLabel() : st.readout.metric === "events" ? "Events" : st.readout.metric === "pctTotal" ? "% of all events" : "% of " + parentName(m.g));
    /** The gate both results views report: the one picked there, else the gate on screen, else the last one drawn. */
    const readGate = () => { const o = gateOrder(st.gates), g = gateById(st.readout.gate) || shownGate() || (o.length ? o[o.length - 1].gate : null); return g ? g.id : ""; };
    function renderResults() {
      const stain = st.resView === "stain";
      viewBtns.forEach(([id, b]) => { b.classList.toggle("is-on", id === st.resView); b.setAttribute("aria-pressed", id === st.resView ? "true" : "false"); });
      resHost.hidden = allStats.hidden = stain; P.stain.hidden = !stain;
      if (stain) { ctx.actions.stain(); return; }
      resHost.textContent = "";
      const m = resultModel();
      if (!m) { resHost.append(h("div", { class: "fcs-res-empty" }, h("h2", { class: "fcs-h" }, "No gate to report yet"), h("p", null, "Draw a gate first; its numbers for every sample appear here."), ctx.btn("Go to gating", () => go("gate"), "btn-primary", null))); return; }
      const mSel = plain(ctx.sel(st.readout.metric, METRICS, () => { st.readout.metric = mSel.value; renderResults(); })); mSel.setAttribute("aria-label", "Readout");
      const gSel = plain(ctx.sel(m.g.id, m.gates.map((g) => ({ value: g.id, label: g.name })), () => { st.readout.gate = gSel.value; renderResults(); })); gSel.setAttribute("aria-label", "Gate to report");
      const med = st.readout.metric === "median";
      resHost.appendChild(h("div", { class: "fcs-sentence" }, h("span", null, "Show"), mSel, med ? h("span", null, "of") : null, med ? ctx.mfiSelect() : null, h("span", null, med ? "in" : "of"), gSel, h("span", null, "by condition")));
      const head = ["Sample", "Condition", parentName(m.g) === "all events" ? "All events" : parentName(m.g), m.g.name, "% of " + parentName(m.g), "Median " + ctx.mfiLabel().split(" \u00b7 ").pop()];
      const num = (v, on) => h("td", { class: "is-num" + (on ? " is-key" : "") }, v);
      const body = m.rows.map((r) => {
        const open = h("button", { type: "button", class: "fcs-link", title: "Open this sample and gate in the plot" }, r.name);
        open.addEventListener("click", () => { ctx.setActive(r.i); ctx.reveal(m.g.id); go("gate"); });
        return h("tr", { class: r.role === "sample" ? null : "is-control" }, h("td", null, open),
          h("td", null, h("span", { class: "fcs-tt-cond" }, h("span", { class: "fcs-tube-dot", style: "background:" + (r.cond ? ctx.condColour(r.cond) : "#CBD5E1") }), r.role === "sample" ? r.cond || "No condition" : ctx.roles.find((q) => q[0] === r.role)[1])),
          num(ctx.count(r.parent)), num(ctx.count(r.events)), num(ctx.pct(r.pct), isPct(st.readout.metric)), num(isFinite(r.median) ? ctx.count(r.median) : "n/a", med));
      });
      const c = m.cmp, fmtSd = (v) => (isPct(st.readout.metric) ? v.toFixed(1) : ctx.count(v));
      const summary = h("div", { class: "fcs-res-sum" },
        c.groups.map((g) => h("div", null, h("b", null, g.name + ": " + show(g.mean)), h("span", null, (isFinite(g.sd) ? " \u00b1 " + fmtSd(g.sd) + " SD" : "") + ", n = " + g.values.length))),
        h("p", null, c.test ? c.test.name + ", " + XK.biostats.fmtP(c.test.p) + ". One value per sample; check the assumptions in Stat Test before you report it." : c.why));
      resHost.appendChild(h("div", { class: "fcs-res-grid" },
        h("div", { class: "fcs-res-main" },
          h("div", { class: "table-wrap" }, h("table", { class: "fcs-tt fcs-rt" }, h("thead", null, h("tr", null, head.map((x, i) => h("th", { class: i > 1 ? "is-num" : null }, x)))), h("tbody", null, body))),
          h("p", { class: "fig-hint" }, "Controls and samples without a condition are listed but left out of the chart and the test."),
          h("div", { class: "result-actions" }, ctx.btn("Copy table", () => copyTable(head, m), "", "Tab-separated, ready to paste into a spreadsheet"), ctx.btn("Gate stats (.csv)", ctx.actions.csv, "", "Every sample and gate: counts, percentages and MFI"),
            ctx.btn("Grouped export (.csv)", ctx.actions.grouped, "", "One column block per condition, ready for a statistics or graphing program"), ctx.btn("Send to Stat Test", ctx.actions.stat, "btn-arrow", "Checks, post-hoc tests and a significance figure"))),
        h("div", { class: "fcs-res-side" }, c.groups.length ? chart(c, readoutName(m)) : null, summary, ctx.btn("Make the figure", () => go("figure"), "btn-primary fcs-next", null))));
    }
    function copyTable(head, m) {
      const f = (v, d) => (isFinite(v) ? (+v).toFixed(d) : "");
      const text = [head.join("\t")].concat(m.rows.map((r) => [r.name, r.role === "sample" ? r.cond : ctx.roles.find((q) => q[0] === r.role)[1], f(r.parent, 0), f(r.events, 0), f(r.pct, 2), f(r.median, 1)].join("\t"))).join("\n");
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => XK.toast && XK.toast("Table copied"), () => XK.toast && XK.toast("Could not copy: use the .csv download instead"));
    }
    /** Bars show the mean, whiskers the SD, points the tubes. */
    function chart(c, title) {
      const W = 420, H = 340, L = 58, R = 10, T = 30, B = 44, sv = ctx.sv, pct = isPct(st.readout.metric);
      const top = Math.max.apply(null, c.groups.map((g) => Math.max(g.mean + (isFinite(g.sd) ? g.sd : 0), Math.max.apply(null, g.values))));
      const ticks = niceTicks(top), hi = ticks[ticks.length - 1], Y = (v) => T + (1 - v / hi) * (H - T - B), step = (W - L - R) / c.groups.length, bw = Math.min(88, step * 0.62);
      const s = sv("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": title + " by condition", class: "fcs-res-chart" });
      s.appendChild(sv("text", { x: L, y: 14, "font-size": 12.5, "font-weight": 600, fill: "#111827" }, title));
      ticks.forEach((v) => { s.appendChild(sv("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: v ? "#E5E7EB" : "#475569" })); s.appendChild(sv("text", { x: L - 8, y: Y(v) + 4, "text-anchor": "end", "font-size": 12, fill: "#475569" }, (v >= 1000 ? v.toLocaleString("en-US") : String(v)) + (pct ? "%" : ""))); });
      c.groups.forEach((g, i) => {
        const cx = L + step * (i + 0.5), col = ctx.condColour(g.name), max = Math.max(4, Math.floor(step / 7.2));
        s.appendChild(sv("rect", { x: cx - bw / 2, y: Y(Math.max(0, g.mean)), width: bw, height: Math.max(0, Y(0) - Y(Math.max(0, g.mean))), fill: col, "fill-opacity": 0.18 }));
        s.appendChild(sv("line", { x1: cx - bw / 2, x2: cx + bw / 2, y1: Y(g.mean), y2: Y(g.mean), stroke: col, "stroke-width": 2 }));
        if (isFinite(g.sd)) s.appendChild(sv("path", { d: "M" + cx + " " + Y(g.mean + g.sd) + "V" + Y(Math.max(0, g.mean - g.sd)) + "M" + (cx - 6) + " " + Y(g.mean + g.sd) + "h12M" + (cx - 6) + " " + Y(Math.max(0, g.mean - g.sd)) + "h12", stroke: "#111827", "stroke-width": 1.4, fill: "none" }));
        const n = g.values.length, gap = Math.min(18, (bw - 12) / Math.max(1, n - 1));
        g.values.forEach((v, k) => s.appendChild(sv("circle", { cx: cx + (k - (n - 1) / 2) * gap, cy: Y(v), r: 4.5, fill: col, stroke: "#fff", "stroke-width": 1.4 })));
        const lab = sv("text", { x: cx, y: H - B + 20, "text-anchor": "middle", "font-size": 12.5, fill: "#111827" }, g.name.length > max ? g.name.slice(0, max - 1) + "\u2026" : g.name);
        lab.appendChild(sv("title", {}, g.name)); s.appendChild(lab);
      });
      return s;
    }

    // ---------- 4 Figure ----------
    const figPane = h("section", { class: "fcs-stagepane fcs-figpane", "aria-label": "Figure" },
      h("div", { class: "fcs-fig-side" }, P.studio, h("div", { class: "fcs-fig-more" }, ctx.btn("Arrange panels freely", ctx.actions.compose, "", "Up to four panels of your choice: gates, scatter, histograms and a summary chart"), ctx.btn("Download the current plot", ctx.actions.plotExport, "", "SVG, PNG and source data of the plot in Gate, gate statistics and the session file"))),
      h("div", { class: "fcs-fig-main" }, P.paper, P.methods));

    const panelPane = h("section", { class: "fcs-stagepane", "aria-label": "Panel" }, P.panel);
    const panes = { panel: panelPane, setup, gate: gatePane, results: resPane, figure: figPane };
    const el = h("div", { class: "fcs-flow" }, P.error, P.integrity, panelPane, setup, gatePane, resPane, figPane);

    /** Panel, Set up and the Stain Index calculator work without a file; the rest needs one. */
    const allowed = (id) => isOpen() || id === "panel" || id === "setup" || (id === "results" && st.resView === "stain");
    function go(id) {
      if (!panes[id]) return;
      if (!allowed(id)) { P.error.textContent = "Open an FCS sample first."; id = "setup"; }
      const from = stage; stage = id;
      Object.keys(panes).forEach((k) => { panes[k].hidden = k !== id; });
      ctx.onStage(id, from);
      render();
    }
    function renderNav() {
      const n = ctx.tubes().length, flow = n ? ctx.checks().flow.length : 0, conds = new Set(ctx.condOf().filter(Boolean)).size, g = st.gates.length;
      navBtns.panel.note.textContent = n && ctx.checks().planned ? "Matrix in use" : "Optional plan";
      navBtns.setup.note.textContent = n ? n + " sample" + (n === 1 ? "" : "s") + (flow ? ", " + flow + " flag" + (flow === 1 ? "" : "s") : "") : "Open .fcs files";
      navBtns.gate.note.textContent = g ? g + " gate" + (g === 1 ? "" : "s") : "Draw gates";
      navBtns.results.note.textContent = conds ? conds + " condition" + (conds === 1 ? "" : "s") : "Table and test";
      navBtns.figure.note.textContent = "Build and export";
      STAGES.forEach(([id]) => { const o = navBtns[id].b, on = id === stage; o.classList.toggle("is-on", on); o.setAttribute("aria-selected", on ? "true" : "false"); o.disabled = !allowed(id); });
    }
    function render() {
      timer = 0;
      renderNav();
      goalBtns.forEach(([id, b]) => { b.classList.toggle("is-on", id === st.goal); b.setAttribute("aria-pressed", id === st.goal ? "true" : "false"); });
      startBtn.disabled = !isOpen();
      if (!allowed(stage)) { go("setup"); return; }
      if (stage === "setup") { renderTable(); renderChecks(); }
      if (stage === "gate") { P.strip.hidden = !ctx.overlaid(); renderStrategy(); renderFit(); }
      if (stage === "results") renderResults();
    }
    /** Repaint the stage on screen soon; calls made while a gate is dragged are merged into one. */
    function sync() { if (!timer) timer = setTimeout(render, 60); }
    Object.keys(panes).forEach((k) => { panes[k].hidden = k !== stage; });
    render();
    return { el, nav, go, sync, render, stage: () => stage, readGate, showStain: () => { st.resView = "stain"; go("results"); } };
  }

  XK.fcsStages = { STAGES, GOALS, conditions, gateOrder, compare, niceTicks, mount };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.fcsStages;
})(typeof globalThis !== "undefined" ? globalThis : this);
