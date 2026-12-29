/*
 * Xook - workflow suite shell: a numbered step strip over existing calculators.
 *
 * A suite page lists its steps; each step is a registered tool (rendered by XK.embedTool, exactly as the tool's
 * own page renders it, so its maths, remembered inputs and exports are the ones that tool already has) or a
 * panel (XK.registerPanel). A hand-over that a step sends to a tool of a later step (XK.sendTo) does not leave
 * the page: the shell shows that step and the receiving tool consumes the packet as usual.
 * The shell does no calculation of its own.
 */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  /**
   * cfg: { id, prefKey, steps: [{ id, label, title, hint, tool | panel }], intro }
   * Steps that name a `tool` are fetched on demand; `panel` steps must already be registered.
   */
  function mount(root, link, cfg) {
    const steps = cfg.steps, known = (id) => steps.some((s) => s.id === id);
    const fromLink = () => {
      const v = link && link.values && link.values.get && link.values.get("tab");
      const f = link && link.state && link.state.f && link.state.f["Calculator tab"];
      return known(v) ? v : known(f) ? f : null;
    };
    let saved = null;
    try { saved = XK.prefs && XK.prefs.get(cfg.prefKey, null); } catch (e) { saved = null; }
    let current = fromLink() || (known(saved) ? saved : steps[0].id);
    let firstLink = link || null;   // a shared link restores the first step shown only
    let token = 0;

    const strip = h("ol", { class: "ws-steps", "aria-label": cfg.title || "Steps" });
    const lead = h("p", { class: "ws-lead" });
    const host = h("div", { class: "ws-panel", role: "region" });
    const nav = h("div", { class: "ws-nav" });
    const back = h("button", { type: "button", class: "btn ws-back" }, "Back");
    const next = h("button", { type: "button", class: "btn btn-primary btn-arrow ws-next" }, "Next step");
    nav.appendChild(back); nav.appendChild(next);
    const buttons = {};
    steps.forEach((s, i) => {
      const b = h("button", { type: "button", class: "ws-step", "data-step": s.id, title: s.hint || s.title },
        h("span", { class: "ws-num" }, String(i + 1)), h("span", { class: "ws-label" }, s.label));
      b.addEventListener("click", () => go(s.id));
      buttons[s.id] = b;
      strip.appendChild(h("li", null, b));
    });
    root.appendChild(strip); root.appendChild(lead); root.appendChild(host); root.appendChild(nav);

    // The suite page ends with its own "How it's calculated" card for all steps; a step tool's copy would be a second, identical accordion.
    const pruneMethod = () => {
      if (!root.querySelector(":scope > details.method")) return;
      host.querySelectorAll("details.method").forEach((d) => {
        const sum = d.querySelector(":scope > summary");
        if (sum && /^How it.s calculated/i.test(sum.textContent.trim())) d.remove();
      });
    };
    if (typeof MutationObserver !== "undefined") {
      const mo = new MutationObserver(() => { if (!root.isConnected) { mo.disconnect(); return; } pruneMethod(); });
      mo.observe(host, { childList: true, subtree: true });
    }

    function go(id) {
      if (!known(id) || id === current) return;
      try { XK.prefs && XK.prefs.set(cfg.prefKey, id); } catch (e) { /* private mode */ }
      show(id, null);
      if (strip.scrollIntoView) strip.scrollIntoView({ block: "nearest" });
    }
    back.addEventListener("click", () => { const i = steps.findIndex((s) => s.id === current); if (i > 0) go(steps[i - 1].id); });
    next.addEventListener("click", () => { const i = steps.findIndex((s) => s.id === current); if (i < steps.length - 1) go(steps[i + 1].id); });

    function show(id, withLink) {
      current = id;
      const mine = ++token, i = steps.findIndex((s) => s.id === id), s = steps[i];
      strip.setAttribute("data-share-tab", id);
      steps.forEach((x) => { const on = x.id === id; buttons[x.id].classList.toggle("is-active", on); if (on) buttons[x.id].setAttribute("aria-current", "step"); else buttons[x.id].removeAttribute("aria-current"); });
      lead.textContent = s.hint || "";
      back.disabled = i === 0; next.hidden = i === steps.length - 1;
      host.textContent = "";
      host.appendChild(h("p", { class: "fig-hint" }, "Loading " + s.title + "\u2026"));
      const done = () => { if (mine !== token) return false; return true; };
      if (s.tool) {
        if (!XK.embedTool) { host.textContent = "This step could not be loaded."; return; }
        XK.embedTool(s.tool, host, withLink || null, cfg.id).then(() => { done(); }).catch((e) => { if (done()) host.textContent = "This step could not be loaded: " + e.message; });
      } else {
        const panel = XK.panels && XK.panels[s.panel];
        if (!panel) { host.textContent = "This step could not be loaded."; return; }
        panel.parent = cfg.id;
        XK.embedPanel(panel, host, withLink || null);
      }
    }

    // A tool sending to a tool of another step stays on this page. The check on the page itself lets an old hook die with it.
    if (XK.pipe) {
      XK.pipe.intercept = (target) => {
        if (!root.isConnected) return false;
        const s = steps.find((x) => x.tool === target);
        if (!s) return false;
        try { XK.prefs && XK.prefs.set(cfg.prefKey, s.id); } catch (e) { /* ignore */ }
        // The packet is already parked: the step's tool consumes it while it renders.
        show(s.id, null);
        if (strip.scrollIntoView) strip.scrollIntoView({ block: "nearest" });
        return true;
      };
    }
    show(current, firstLink);
    firstLink = null;
    return { show: go, steps };
  }

  XK.workflowSuite = { mount };
})(window.XK);
