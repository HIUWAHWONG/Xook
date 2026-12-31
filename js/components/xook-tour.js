/* Xook interactive tour engine.
 * Two tracks (Quick Tour, Advanced Workflow) of action-driven steps: each step spotlights one element and advances
 * either when that element is clicked or with the Next button. Progress lives in localStorage under "xook_tour_state".
 * Pure helpers (state, progress, step lookup) have no DOM access, so they can be unit tested in Node. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const KEY = "xook_tour_state";
  const t = (sel) => ({ sel });

  /**
   * Step fields: id, title, text, targets (CSS selectors tried in order, first visible one wins),
   * advance ("click" completes the step when the target is clicked; "key" listens for a shortcut), hint (the checkpoint line).
   */
  const TRACKS = [
    {
      id: "quick", title: "Quick Tour", sub: "6 steps: navigation and search",
      steps: [
        { id: "welcome", title: "Your browser-local bench", text: "Calculators, recipes and analysis tools for the wet lab. Everything runs in your browser: no account, no upload.", targets: ['[data-tour-target="hero"]', ".main h1"], hint: "Select Next to continue." },
        { id: "search", title: "Jump anywhere with Ctrl+K", text: "Open the command palette to find a tool, a recipe or a reference by name. Try typing 1x TBST or dilution.", targets: ['[data-tour-target="search-box"]', '[data-tour-target="search"]', "#palette-trigger"], advance: "click", key: "k", hint: "Press Ctrl+K (Cmd+K on a Mac) or click the search button." },
        { id: "tools", title: "Browse by workbench", text: "The left menu groups tools by task. On a phone it opens with the menu button.", targets: ['[data-tour-target="menu-list"]', '[data-tour-target="menu"]', ".sidebar"], hint: "Select Next to continue." },
        { id: "favorite", title: "Pin your daily tools", text: "The bookmark on a tool card keeps it under Favorites at the top of the home page.", targets: ['[data-tour-target="bookmark"]'], advance: "click", hint: "Click a bookmark to pin a tool." },
        { id: "sheet", title: "Plan a run in the Bench Sheet", text: "Queue results from any calculator here, scale them to your sample count, then print or run them.", targets: ['[data-tour-target="bench-sheet"]'], advance: "click", hint: "Click Bench Sheet to open it." },
        { id: "timer", title: "Keep time at the bench", text: "A floating timer with 1, 5, 15 and 30 minute presets. Durations written in protocol steps start it with one click.", targets: ['[data-tour-target="timer"]'], advance: "click", hint: "Click Timer to open it." },
      ],
    },
    {
      id: "advanced", title: "Advanced Workflow", sub: "4 steps: bench execution, ELN copy and labels",
      steps: [
        { id: "tubes", title: "Send results to Active Tubes", text: "Use + Save Tube on a result to keep its value, then load it into the next tool (a dilution into a PCR or ligation setup).", targets: [".save-tube-btn", '[data-tour-target="tubes"]'], advance: "click", hint: "Click + Save Tube, or open Tubes to see what is stored." },
        { id: "bench-mode", title: "Run it in Bench Mode", text: "Start Bench Mode for large, high-contrast step cards with tap-to-strike reagents, timers and bench alerts for temperature and stability. Built for gloved hands. Raw .fcs, .ab1 and plate reader files are parsed locally in the browser.", targets: [".bench-start", '[data-tour-target="bench-sheet"]'], advance: "click", hint: "Click Start Bench Mode (or open the Bench Sheet to queue steps first)." },
        { id: "eln", title: "Copy a timestamped ELN summary", text: "Copy for Lab Notebook pastes the tool, inputs, result and time as plain text into your electronic lab notebook.", targets: [".eln-btn", '[data-tour-target="log"]'], advance: "click", hint: "Click Copy for Lab Notebook on any result." },
        { id: "label", title: "Print a bottle label", text: "Print Label builds a label with the reagent, concentration and date, as a thermal label or a one-label PDF.", targets: [".print-label-btn", '[data-tour-target="log"]'], advance: "click", hint: "Click Print Label on a result." },
      ],
    },
  ];

  const trackById = (id) => TRACKS.find((x) => x.id === id) || null;

  // ---------- state (pure) ----------
  function blank() { const s = { v: 1, tracks: {} }; for (const tr of TRACKS) s.tracks[tr.id] = { step: 0, done: false }; return s; }
  /** Parse stored JSON defensively: anything unreadable or out of range falls back to the defaults. */
  function parseState(raw) {
    const s = blank();
    let o = null;
    try { o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
    if (!o || typeof o !== "object" || !o.tracks || typeof o.tracks !== "object") return s;
    for (const tr of TRACKS) {
      const r = o.tracks[tr.id];
      if (!r || typeof r !== "object") continue;
      const step = Number(r.step);
      s.tracks[tr.id] = { step: Number.isInteger(step) && step >= 0 && step < tr.steps.length ? step : 0, done: r.done === true };
    }
    return s;
  }
  function loadState(storage) { try { return parseState((storage || root.localStorage).getItem(KEY)); } catch (e) { return blank(); } }
  function saveState(state, storage) { try { (storage || root.localStorage).setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; } }
  /** "Completed", "Step 3 of 6" or "Not started" for a track in a state. */
  function progressLabel(state, id) {
    const tr = trackById(id), r = state.tracks[id];
    if (!tr || !r) return "";
    if (r.done) return "Completed";
    return r.step > 0 ? "Step " + (r.step + 1) + " of " + tr.steps.length : "Not started";
  }
  function setStep(state, id, step) { const r = state.tracks[id]; if (r) { r.step = Math.max(0, Math.min(step, trackById(id).steps.length - 1)); r.done = false; } return state; }
  function finish(state, id) { const r = state.tracks[id]; if (r) { r.done = true; r.step = 0; } return state; }

  const api = { KEY, TRACKS, trackById, blank, parseState, loadState, saveState, progressLabel, setStep, finish };
  XK.tour = api;
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  // ---------- DOM ----------
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const visible = (n) => { if (!n || !n.getBoundingClientRect) return false; const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight * 4; };
  const find = (step) => { for (const s of step.targets || []) { const n = Array.from(document.querySelectorAll(s)).find(visible); if (n) return n; } return null; };
  const ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M2.5 3.2h4.2c.8 0 1.3.5 1.3 1.2v8.4c0-.6-.5-1-1.2-1H2.5z"/><path d="M13.5 3.2H9.3C8.5 3.2 8 3.7 8 4.4v8.4c0-.6.5-1 1.2-1h4.3z"/></svg>';

  let run = null; // the active tour: { track, i, state, parts, cleanup }
  let menu = null;

  function stop() {
    if (!run) return;
    run.cleanup();
    run = null;
  }

  function start(trackId, from) {
    const track = trackById(trackId);
    if (!track) return;
    closeMenu();
    stop();
    const state = loadState();
    const i = typeof from === "number" ? from : state.tracks[trackId].done ? 0 : state.tracks[trackId].step;
    const spot = el("div", "xt-spot"), card = el("div", "xt-card");
    card.setAttribute("role", "dialog"); card.setAttribute("aria-label", track.title);
    const count = el("span", "xt-count"), title = el("h2", "xt-title"), text = el("p", "xt-text"), hint = el("p", "xt-hint");
    const close = el("button", "xt-close", "\u00d7"); close.type = "button"; close.setAttribute("aria-label", "Close tour");
    const back = el("button", "xt-btn", "Back"), next = el("button", "xt-btn xt-primary", "Next");
    back.type = next.type = "button";
    const dots = el("div", "xt-dots"); dots.setAttribute("aria-hidden", "true");
    track.steps.forEach(() => dots.appendChild(el("span", "xt-dot")));
    const actions = el("div", "xt-actions"); actions.append(back, next);
    card.append(close, count, title, text, hint, dots, actions);
    document.body.append(spot, card);

    let target = null, raf = 0;
    const r = (run = { track, i, state, cleanup() { cancelAnimationFrame(raf); document.removeEventListener("click", onClick, true); document.removeEventListener("keydown", onKey, true); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); spot.remove(); card.remove(); } });

    function place() {
      if (run !== r) return;
      const vw = window.innerWidth, vh = window.innerHeight, pad = 6;
      if (!target || !visible(target)) { spot.style.display = "none"; card.classList.add("xt-center"); card.style.cssText = ""; return; }
      card.classList.remove("xt-center");
      const b = target.getBoundingClientRect();
      const x = Math.max(0, b.left - pad), y = Math.max(0, b.top - pad), w = Math.min(vw - x, b.width + pad * 2), h = Math.min(vh - y, b.height + pad * 2);
      spot.style.cssText = "display:block;left:" + x + "px;top:" + y + "px;width:" + w + "px;height:" + h + "px";
      if (vw < 600) { card.style.cssText = ""; return; }
      const cw = Math.min(340, vw - 24), ch = card.offsetHeight || 180;
      const below = y + h + 12 + ch <= vh, above = y - 12 - ch >= 0;
      const top = below ? y + h + 12 : above ? y - 12 - ch : Math.max(12, vh - ch - 12);
      card.style.cssText = "width:" + cw + "px;left:" + Math.min(Math.max(12, x), vw - cw - 12) + "px;top:" + top + "px";
    }
    function settle() { let n = 0; const tick = () => { if (run !== r) return; place(); if (n++ < 20) raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); }

    function show() {
      const step = track.steps[r.i];
      target = find(step);
      count.textContent = track.title + " \u00b7 Step " + (r.i + 1) + " of " + track.steps.length;
      title.textContent = step.title;
      text.textContent = step.text;
      hint.textContent = target ? (step.hint || "") : "Open a calculator to see this control, or select Next.";
      hint.hidden = !hint.textContent;
      Array.from(dots.children).forEach((d, k) => { d.classList.toggle("on", k === r.i); d.classList.toggle("past", k < r.i); });
      back.disabled = r.i === 0;
      next.textContent = r.i === track.steps.length - 1 ? "Finish" : "Next";
      if (target && target.scrollIntoView && !target.closest(".topbar, .tubes-dock, .sidebar")) target.scrollIntoView({ block: "center", behavior: "smooth" });
      setStep(state, track.id, r.i); saveState(state);
      place(); settle();
    }
    function go(n) {
      if (n >= track.steps.length) { finish(state, track.id); saveState(state); stop(); return; }
      if (n < 0) return;
      r.i = n; show();
    }
    // Clicking the highlighted control advances the tour; the click itself still reaches the page.
    function onClick(e) {
      if (run !== r || !target) return;
      if (card.contains(e.target)) return;
      if (track.steps[r.i].advance === "click" && target.contains(e.target)) setTimeout(() => { if (run === r) go(r.i + 1); }, 60);
    }
    function onKey(e) {
      if (run !== r) return;
      if (e.key === "Escape") { e.preventDefault(); stop(); return; }
      const step = track.steps[r.i];
      if (step.key && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === step.key) setTimeout(() => { if (run === r) go(r.i + 1); }, 60);
    }
    back.addEventListener("click", () => go(r.i - 1));
    next.addEventListener("click", () => go(r.i + 1));
    close.addEventListener("click", stop);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    show();
    next.focus({ preventScroll: true });
    refreshTrigger();
  }

  // ---------- "Guides & Tours" menu ----------
  let trigger = null;
  function closeMenu() {
    if (!menu) return;
    menu.remove(); menu = null;
    document.removeEventListener("keydown", onMenuKey, true);
    document.removeEventListener("pointerdown", onMenuOutside, true);
    window.removeEventListener("resize", closeMenu);
    if (trigger) trigger.setAttribute("aria-expanded", "false");
  }
  function onMenuKey(e) { if (e.key === "Escape") { e.stopPropagation(); closeMenu(); if (trigger) trigger.focus(); } }
  function onMenuOutside(e) { if (menu && !menu.contains(e.target) && !(trigger && trigger.contains(e.target))) closeMenu(); }
  function openMenu() {
    if (!trigger) return;
    stop();
    const state = loadState();
    menu = el("div", "xt-menu"); menu.setAttribute("role", "menu"); menu.setAttribute("aria-label", "Guides and tours");
    for (const tr of TRACKS) {
      const item = el("button", "xt-item"); item.type = "button"; item.setAttribute("role", "menuitem");
      const done = state.tracks[tr.id].done;
      const strong = el("strong", null, tr.title), sub = el("small", null, tr.sub), prog = el("span", "xt-prog" + (done ? " done" : ""), progressLabel(state, tr.id));
      const txt = el("span", "xt-item-txt"); txt.append(strong, sub);
      item.append(txt, prog);
      item.addEventListener("click", () => start(tr.id, done ? 0 : undefined));
      menu.appendChild(item);
    }
    const guides = el("a", "xt-item xt-link"); guides.setAttribute("role", "menuitem"); guides.href = "guides";
    const gt = el("span", "xt-item-txt"); gt.append(el("strong", null, "Browse written guides"), el("small", null, "Long-form methods and troubleshooting"));
    guides.appendChild(gt);
    menu.appendChild(guides);
    document.body.appendChild(menu);
    const b = trigger.getBoundingClientRect(), w = menu.offsetWidth;
    menu.style.top = Math.round(b.bottom + 8) + "px";
    menu.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, b.right - w)) + "px";
    trigger.setAttribute("aria-expanded", "true");
    document.addEventListener("keydown", onMenuKey, true);
    document.addEventListener("pointerdown", onMenuOutside, true);
    window.addEventListener("resize", closeMenu);
    menu.querySelector("button").focus();
  }
  function refreshTrigger() {
    if (!trigger) return;
    const state = loadState();
    trigger.classList.toggle("has-new", TRACKS.some((x) => !state.tracks[x.id].done && state.tracks[x.id].step === 0));
  }
  /** Build the top-bar "Guides & Tours" pill; app.js places it next to the other dock pills. */
  function mount() {
    if (trigger) return trigger;
    trigger = el("button", "dock-pill tour-pill");
    trigger.type = "button";
    trigger.setAttribute("data-tour-target", "tours");
    trigger.setAttribute("aria-haspopup", "menu"); trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-label", "Guides and tours"); trigger.title = "Guides & Tours";
    const ico = el("span", "dock-ico"); ico.setAttribute("aria-hidden", "true"); ico.innerHTML = ICON;
    trigger.append(ico, el("span", "dock-label", "Guides & Tours"));
    trigger.addEventListener("click", () => (menu ? closeMenu() : openMenu()));
    refreshTrigger();
    return trigger;
  }
  Object.assign(api, { start, stop, mount, isOpen: () => !!run });
})(typeof globalThis !== "undefined" ? globalThis : this);
