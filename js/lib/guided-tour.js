/*
 * Xook - Guided Tour and Quick Manual for the complex workbenches.
 *
 * A tool registers a config under its id:
 *   XK.guidedTour.register("stat-test", {
 *     prepare: () => {},                       // optional: runs once when the tour starts (e.g. load a sample)
 *     steps:   [{ target, title, text, before }],   // target: CSS selector (inside the tool), element, function or null
 *     manual:  [{ id, title, text, svg, html, keys }] // reference cards for the slide-over drawer
 *   });
 * app.js calls XK.guidedTour.mount(id, body) after a tool renders: it adds the "Guided Tour" and
 * "Quick Manual" buttons to the tool header. Everything in `svg` / `html` is static trusted markup
 * written in this repository, never user data.
 *
 * The tour controller (createTour), the manual search (filterManual) and the config registry are pure and
 * run without a DOM, so tests/guided-tour.test.js can exercise them in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const configs = {};

  /** Step navigation: next / back / skip with bounds, and a label such as "Step 2/6". */
  function createTour(steps) {
    const n = steps.length;
    const t = { index: 0, open: n > 0, finished: false, count: n };
    t.current = () => (t.open ? steps[t.index] : null);
    t.label = () => "Step " + (t.index + 1) + "/" + n;
    t.isFirst = () => t.index === 0;
    t.isLast = () => t.index === n - 1;
    t.next = () => { if (!t.open) return t; if (t.isLast()) { t.open = false; t.finished = true; } else t.index++; return t; };
    t.back = () => { if (t.open && t.index > 0) t.index--; return t; };
    t.skip = () => { t.open = false; t.finished = false; return t; };
    t.key = (e) => {
      if (!t.open) return false;
      if (e === "Escape") { t.skip(); return true; }
      if (e === "ArrowRight" || e === "Enter") { t.next(); return true; }
      if (e === "ArrowLeft") { t.back(); return true; }
      return false;
    };
    return t;
  }

  /** Case-insensitive search over card titles, text and keys; an empty query keeps every card. */
  function filterManual(cards, query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return cards.slice();
    const words = q.split(/\s+/);
    return cards.filter((c) => {
      const hay = [c.title, c.text, (c.keys || []).map((k) => k.join(" ")).join(" "), [].concat(c.steps || [], c.bullets || []).map((k) => k.join(" ")).join(" "), String(c.html || "").replace(/<[^>]+>/g, " ")].join(" ").toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }

  function register(id, cfg) { configs[id] = cfg; return cfg; }
  const get = (id) => configs[id] || null;

  // ---------- DOM ----------
  const ui = () => XK.ui;
  let active = null;   // { close } of the running tour
  let drawer = null;   // { el, close }

  function resolveTarget(spec, scope) {
    try {
      let el = typeof spec === "function" ? spec() : spec;
      if (typeof el === "string") el = (scope && scope.querySelector(el)) || document.querySelector(el);
      if (el && el.getClientRects && el.getClientRects().length) return el;
    } catch (e) { /* a missing target just centres the card */ }
    return null;
  }

  function startTour(id, scope) {
    const cfg = get(id);
    if (!cfg || !cfg.steps || !cfg.steps.length) return null;
    closeAll();
    const h = ui().h;
    try { if (cfg.prepare) cfg.prepare(); } catch (e) { /* the tour still runs on whatever is on screen */ }
    const tour = createTour(cfg.steps);
    const ring = h("div", { class: "gt-ring", "aria-hidden": "true" });
    const title = h("h3", { class: "gt-title" });
    const text = h("p", { class: "gt-text" });
    const count = h("span", { class: "gt-count" });
    const back = h("button", { type: "button", class: "btn" }, "Back");
    const skip = h("button", { type: "button", class: "btn gt-skip" }, "Skip");
    const next = h("button", { type: "button", class: "btn btn-primary" }, "Next");
    const card = h("div", { class: "gt-card", role: "dialog", "aria-modal": "false", "aria-live": "polite", "aria-label": "Guided tour" },
      h("div", { class: "gt-head" }, count, skip), title, text, h("div", { class: "gt-nav" }, back, next));
    const layer = h("div", { class: "gt-layer" }, ring, card);
    document.body.appendChild(layer);

    function place() {
      const step = tour.current();
      if (!step) return;
      const el = resolveTarget(step.target, scope);
      const vw = window.innerWidth, vh = window.innerHeight, cw = Math.min(340, vw - 24);
      card.style.width = cw + "px";
      if (!el) {
        ring.style.display = "none";
        card.style.left = Math.max(12, (vw - cw) / 2) + "px"; card.style.top = Math.max(12, vh / 3) + "px";
        return;
      }
      const r = el.getBoundingClientRect(), pad = 6;
      ring.style.display = "block";
      ring.style.left = r.left - pad + "px"; ring.style.top = r.top - pad + "px";
      ring.style.width = r.width + 2 * pad + "px"; ring.style.height = r.height + 2 * pad + "px";
      const ch = card.offsetHeight || 170;
      let top = r.bottom + pad + 12;
      if (top + ch > vh - 8) top = r.top - pad - 12 - ch;
      if (top < 8) top = Math.min(vh - ch - 8, Math.max(8, r.top + 12));
      let left = r.left;
      if (left + cw > vw - 8) left = vw - cw - 8;
      card.style.left = Math.max(8, left) + "px"; card.style.top = Math.max(8, top) + "px";
    }
    function show() {
      const step = tour.current();
      if (!step) return;
      try { if (step.before) step.before(); } catch (e) { /* ignore */ }
      title.textContent = step.title; text.textContent = step.text; count.textContent = tour.label();
      back.disabled = tour.isFirst(); next.textContent = tour.isLast() ? "Done" : "Next";
      const el = resolveTarget(step.target, scope);
      if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: "center", behavior: "auto" }); } catch (e) { /* ignore */ } }
      // The target may appear a frame after a tab switch or a sample load.
      place(); setTimeout(place, 60); setTimeout(place, 300);
    }
    function close() {
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true);
      window.removeEventListener("hashchange", close);
      layer.remove(); active = null;
      try { if (cfg.after) cfg.after(); } catch (e) { /* ignore */ }
    }
    function advance(fn) { fn(); if (tour.open) show(); else close(); }
    function onKey(e) {
      if (!/^(Escape|ArrowLeft|ArrowRight)$/.test(e.key)) return;
      const tag = (e.target && e.target.tagName) || "";
      if (e.key !== "Escape" && /^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
      e.preventDefault(); e.stopPropagation();
      advance(() => tour.key(e.key));
    }
    next.addEventListener("click", () => advance(() => tour.next()));
    back.addEventListener("click", () => advance(() => tour.back()));
    skip.addEventListener("click", () => advance(() => tour.skip()));
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
    window.addEventListener("hashchange", close);
    active = { close };
    show();
    next.focus();
    return tour;
  }

  /** Keeps aria-expanded on the Quick Manual button in step with the drawer (the CSS draws the active state from it). */
  function markManualBtn(id, on) {
    if (typeof document === "undefined") return;
    document.querySelectorAll('.gt-manual-btn[data-gt="' + id + '"]').forEach((b) => b.setAttribute("aria-expanded", on ? "true" : "false"));
  }

  function openManual(id) {
    const cfg = get(id);
    if (!cfg || !cfg.manual) return null;
    if (drawer && drawer.id === id) { drawer.close(); return null; }
    closeAll();
    const h = ui().h;
    const list = h("div", { class: "gt-cards" });
    const search = h("input", { type: "search", class: "gt-search", placeholder: "Search the manual", "aria-label": "Search the manual", "data-no-remember": "1" });
    function fill() {
      list.textContent = "";
      const cards = filterManual(cfg.manual, search.value);
      if (!cards.length) list.appendChild(h("p", { class: "muted" }, "Nothing in the manual matches \u201c" + search.value + "\u201d."));
      cards.forEach((c) => {
        const keys = c.keys ? h("table", { class: "gt-keys" }, h("tbody", null, c.keys.map((k) => h("tr", null, h("th", null, h("kbd", null, k[0])), h("td", null, k[1]))))) : null;
        const lead = (items, tag) => h(tag, { class: "gt-steps" }, items.map((k) => h("li", null, h("strong", null, k[0]), " ", k[1])));
        list.appendChild(h("section", { class: "gt-mcard", id: "gt-" + c.id },
          h("h4", null, c.title),
          c.svg ? h("div", { class: "gt-svg", role: "img", "aria-label": c.title + " diagram", html: c.svg }) : null,
          c.text ? h("p", null, c.text) : null,
          c.steps ? lead(c.steps, "ol") : null, c.bullets ? lead(c.bullets, "ul") : null,
          c.html ? h("div", { class: "gt-html", html: c.html }) : null, keys));
      });
    }
    search.addEventListener("input", fill);
    const x = h("button", { type: "button", class: "gt-x", "aria-label": "Close the manual", title: "Close (Esc)" }, "\u00d7");
    const el = h("aside", { class: "gt-drawer", "aria-label": "Quick Manual" }, h("div", { class: "gt-dhead" }, h("h3", null, cfg.manualTitle || "Quick Manual"), x), search, list);
    document.body.appendChild(el);
    document.body.classList.add("gt-manual-open");
    function onKey(e) { if (e.key === "Escape" && !(e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.value)) close(); }
    function close() {
      document.removeEventListener("keydown", onKey); window.removeEventListener("hashchange", close);
      el.remove(); document.body.classList.remove("gt-manual-open"); drawer = null; markManualBtn(id, false);
    }
    x.addEventListener("click", close);
    document.addEventListener("keydown", onKey); window.addEventListener("hashchange", close);
    drawer = { id, close };
    markManualBtn(id, true);
    fill();
    return el;
  }

  function closeAll() { if (active) active.close(); if (drawer) drawer.close(); }

  /** Adds the two header buttons to a rendered tool page; safe to call again after Reset. */
  function mount(id, body) {
    const cfg = get(id);
    if (!cfg || typeof document === "undefined") return false;
    const page = (body.closest && body.closest(".tool")) || document;
    const bar = page.querySelector(".tool-actions");
    if (!bar) return false;
    bar.querySelectorAll(".gt-btn, .gt-help-wrap").forEach((b) => b.remove());
    const h = ui().h;
    const hasTour = !!(cfg.steps && cfg.steps.length), hasManual = !!(cfg.manual && cfg.manual.length);
    if (!hasTour && !hasManual) return true;
    // One compact "?" button keeps the tool title clear on tablets. With both helpers it opens a two-item menu.
    const runTour = () => startTour(id, body), runManual = () => openManual(id);
    const btn = h("button", { type: "button", class: "action gt-btn gt-help", "aria-haspopup": hasTour && hasManual ? "menu" : null, "aria-expanded": "false", "data-gt": id,
      "aria-label": hasTour && hasManual ? "Help: Guided Tour and Quick Manual" : hasTour ? "Guided Tour" : "Quick Manual",
      title: hasTour && hasManual ? "Guided Tour and Quick Manual" : hasTour ? "Guided Tour: step-by-step walkthrough (Esc to leave)" : "Quick Manual: searchable reference beside the workspace" },
      h("span", { class: "gt-q", "aria-hidden": "true" }, "?"));
    if (hasManual && !hasTour) btn.classList.add("gt-manual-btn");
    const wrap = h("span", { class: "gt-help-wrap" }, btn);
    if (hasTour && hasManual) {
      const menu = h("div", { class: "gt-help-menu", role: "menu", hidden: true });
      const item = (label, title, fn, extra) => {
        const b = h("button", { type: "button", class: "gt-help-item" + (extra ? " " + extra : ""), role: "menuitem", title }, label);
        b.addEventListener("click", () => { closeMenu(); fn(); });
        return b;
      };
      const manualItem = item("Quick Manual", "Open a searchable reference beside the workspace", runManual, "gt-manual-btn");
      manualItem.setAttribute("data-gt", id);
      manualItem.setAttribute("aria-expanded", drawer && drawer.id === id ? "true" : "false");
      menu.append(item("Guided Tour", "Step-by-step walkthrough of the controls (Esc to leave)", runTour), manualItem);
      const closeMenu = () => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); document.removeEventListener("click", outside, true); };
      const outside = (e) => { if (!wrap.contains(e.target)) closeMenu(); };
      btn.addEventListener("click", () => {
        if (!menu.hidden) { closeMenu(); return; }
        menu.hidden = false; btn.setAttribute("aria-expanded", "true");
        document.addEventListener("click", outside, true);
      });
      menu.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeMenu(); btn.focus(); } });
      wrap.appendChild(menu);
    } else {
      btn.addEventListener("click", hasTour ? runTour : runManual);
    }
    bar.insertBefore(wrap, bar.firstChild);
    return true;
  }

  XK.guidedTour = { createTour, filterManual, register, get, mount, startTour, openManual, closeAll };
})(typeof window !== "undefined" ? window : globalThis);
