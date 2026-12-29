/**
 * Xook - floating multi-channel bench timer.
 *
 * XK.benchTimer.parseDuration("1:30" | "90s" | "5m" | "1h15m" | "12") -> seconds (a bare number is minutes), or null.
 * XK.benchTimer.createState() is the pure model: channels with absolute end times, so a timer keeps counting
 * while the tab is in the background or the page reloads. XK.benchTimer.mount(btn, host, opts) builds the
 * floating panel that opens over the current calculator, so nothing already typed is lost when timing an
 * incubation or a stain. The panel never closes on an outside click; the Timer pill, Esc or the close button do.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const PRESETS = [{ s: 60, label: "1 min" }, { s: 300, label: "5 min" }, { s: 900, label: "15 min" }, { s: 1800, label: "30 min" }];
  const MAX_CHANNELS = 6;
  const MAX_SECONDS = 24 * 3600;
  const KEY = "xk.benchTimers";

  /** "1:30", "1:02:03", "90s", "5m", "1h15m", "1.5m" or a bare number of minutes. Returns whole seconds, or null. */
  function parseDuration(text) {
    const s = String(text == null ? "" : text).trim().toLowerCase().replace(/\s+/g, "");
    if (!s) return null;
    let total = null;
    let m;
    if ((m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(s))) {
      total = m[3] != null ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
    } else if (/^(\d+(\.\d+)?)$/.test(s)) {
      total = Math.round(parseFloat(s) * 60);
    } else if ((m = /^(?:(\d+(?:\.\d+)?)h(?:ours?|rs?)?)?(?:(\d+(?:\.\d+)?)m(?:in(?:ute)?s?)?)?(?:(\d+(?:\.\d+)?)s(?:ec(?:ond)?s?)?)?$/.exec(s)) && (m[1] || m[2] || m[3])) {
      total = Math.round((+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)));
    }
    if (total == null || !isFinite(total) || total <= 0 || total > MAX_SECONDS) return null;
    return total;
  }

  /** m:ss, or h:mm:ss from one hour up. */
  function format(seconds) {
    const t = Math.max(0, Math.ceil(seconds));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const p = (n) => String(n).padStart(2, "0");
    return h ? h + ":" + p(m) + ":" + p(s) : m + ":" + p(s);
  }

  /** The pure model. A channel is {id, label, total, end} while running and {id, label, total, left} while paused. */
  function createState(initial) {
    let seq = 1;
    const list = [];
    const api = {
      channels: list,
      add(label, seconds, now) {
        if (!(seconds > 0) || list.length >= MAX_CHANNELS) return null;
        const t = now == null ? Date.now() : now;
        const ch = { id: seq++, label: String(label || "").trim().slice(0, 28), total: seconds, end: t + seconds * 1000, done: false, acked: false };
        list.push(ch);
        return ch;
      },
      get: (id) => list.find((c) => c.id === id) || null,
      remaining(ch, now) {
        if (ch.done) return 0;
        const left = ch.end != null ? (ch.end - (now == null ? Date.now() : now)) / 1000 : ch.left;
        return Math.max(0, left);
      },
      pause(id, now) { const c = api.get(id); if (c && c.end != null && !c.done) { c.left = api.remaining(c, now); c.end = null; } return c; },
      resume(id, now) { const c = api.get(id); if (c && c.end == null && !c.done) { c.end = (now == null ? Date.now() : now) + c.left * 1000; c.left = undefined; } return c; },
      extend(id, seconds, now) {
        const c = api.get(id);
        if (!c) return null;
        if (c.done) { c.done = false; c.acked = false; c.end = (now == null ? Date.now() : now) + seconds * 1000; c.total = seconds; return c; }
        if (c.end != null) c.end += seconds * 1000; else c.left += seconds;
        c.total += seconds;
        return c;
      },
      remove(id) { const i = list.findIndex((c) => c.id === id); if (i >= 0) list.splice(i, 1); },
      /** Marks channels whose time is up and returns the ones that finished since the last call. */
      tick(now) {
        const fin = [];
        list.forEach((c) => { if (!c.done && c.end != null && c.end <= (now == null ? Date.now() : now)) { c.done = true; fin.push(c); } });
        return fin;
      },
      running: () => list.filter((c) => !c.done && c.end != null),
      /** The soonest running channel, for the pill. */
      next(now) {
        let best = null;
        api.running().forEach((c) => { if (!best || c.end < best.end) best = c; });
        return best ? { channel: best, left: api.remaining(best, now) } : null;
      },
      toJSON: () => list.map((c) => ({ label: c.label, total: c.total, end: c.end, left: c.left, done: c.done })),
    };
    (initial || []).forEach((c) => {
      if (!c || !(c.total > 0) || list.length >= MAX_CHANNELS) return;
      list.push({ id: seq++, label: String(c.label || "").slice(0, 28), total: +c.total, end: c.end == null ? null : +c.end, left: c.left == null ? undefined : +c.left, done: !!c.done, acked: !!c.done });
    });
    return api;
  }

  // ---------- inline durations in running text ----------
  const DUR_UNIT = { s: 1, sec: 1, secs: 1, second: 1, seconds: 1, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600 };
  const DUR_RE = /(\d+(?:\.\d+)?)(\s*[-\u2013]\s*\d+(?:\.\d+)?)?\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|h|s)\b/gi;
  /**
   * The waiting times named in a sentence: [{start, end, seconds}]. A range such as "15-20 min" yields its first number.
   * Times over six hours are left alone, as nobody stands at the bench for them.
   */
  function findDurations(text) {
    const out = [];
    const t = String(text == null ? "" : text);
    let m;
    DUR_RE.lastIndex = 0;
    while ((m = DUR_RE.exec(t))) {
      const sec = Math.round(parseFloat(m[1]) * DUR_UNIT[m[3].toLowerCase()]);
      // A bare "s" or "h" glued to a unit-less quantity ("5 s" of a gel run) is accepted; a leading letter ("ph 5 h") is not.
      if (sec > 0 && sec <= 6 * 3600) out.push({ start: m.index, end: m.index + m[0].length, seconds: sec });
    }
    return out;
  }
  /** Turns every duration in the text of `el` into a quiet inline button. onStart(seconds, phrase) is called on click. */
  function linkify(el, onStart) {
    const doc = root.document;
    if (!el || !doc || el.dataset.lk === "1") return 0;
    el.dataset.lk = "1";
    const walker = doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */, null);
    const nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentNode.closest && n.parentNode.closest("button, a, input, select, textarea, script, style, .inline-timer-trigger")) continue;
      if (findDurations(n.nodeValue).length) nodes.push(n);
    }
    let made = 0;
    nodes.forEach((n) => {
      const text = n.nodeValue, frag = doc.createDocumentFragment();
      let at = 0;
      findDurations(text).forEach((d) => {
        if (d.start > at) frag.appendChild(doc.createTextNode(text.slice(at, d.start)));
        const phrase = text.slice(d.start, d.end);
        const b = doc.createElement("button");
        b.type = "button"; b.className = "inline-timer-trigger"; b.title = "Click to start timer";
        b.setAttribute("data-seconds", String(d.seconds)); b.textContent = phrase;
        b.addEventListener("click", (e) => { e.stopPropagation(); onStart(d.seconds, phrase); });
        frag.appendChild(b); made++;
        at = d.end;
      });
      if (at < text.length) frag.appendChild(doc.createTextNode(text.slice(at)));
      n.parentNode.replaceChild(frag, n);
    });
    return made;
  }

  // ---------- system notifications ----------
  // Asked once, when the first timer starts. A notification only fires while the page is alive (a tab that iOS has
  // suspended cannot run its own timer); on iPhone and iPad web notifications exist only for a site added to the Home
  // Screen. Mirroring to a paired Apple Watch is decided by the phone, not by this page.
  function notifySupported() { return typeof root.Notification !== "undefined"; }
  function askPermission() {
    if (!notifySupported() || root.Notification.permission !== "default") return;
    try { const r = root.Notification.requestPermission(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* older engines take a callback only */ }
  }
  function notify(title, body, tag) {
    if (!notifySupported() || root.Notification.permission !== "granted") return false;
    const d = root.document;
    if (d && !d.hidden && d.hasFocus && d.hasFocus()) return false; // the in-app toast and sound are enough while the page is in front
    const opts = { body, tag: tag || "xk-timer", renotify: true, icon: (XK.root || "") + "icons/icon-192.png" };
    const plain = () => { try { new root.Notification(title, opts); } catch (e) { /* Android Chrome only allows the service worker route */ } };
    try {
      const sw = root.navigator && root.navigator.serviceWorker;
      if (sw && sw.getRegistration) sw.getRegistration().then((reg) => (reg ? reg.showNotification(title, opts) : plain())).catch(plain);
      else plain();
    } catch (e) { plain(); }
    return true;
  }

  const SVG_CLOCK = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="8" cy="9" r="5.2"/><path d="M8 9V6.2M6.4 1.8h3.2"/></svg>';

  /**
   * Builds the panel and wires the Timer pill `btn`. host receives the panel. opts: {toast(msg), onChange()}.
   * Returns {open, close, toggle, state}.
   */
  function mount(btn, host, opts) {
    const o = opts || {};
    const h = XK.ui.h;
    let saved = [];
    try { saved = JSON.parse(root.localStorage.getItem(KEY) || "[]"); } catch (e) { saved = []; }
    const state = createState(Array.isArray(saved) ? saved : []);
    const label = btn.querySelector(".dock-label");
    const badge = btn.querySelector(".dock-badge");
    let timerId = null, collapsed = false;

    const list = h("div", { class: "bt-list", role: "list" });
    const nameIn = h("input", { type: "text", class: "bt-name", placeholder: "Label (optional)", maxlength: "28", "aria-label": "Timer label", autocomplete: "off" });
    const timeIn = h("input", { type: "text", class: "bt-time", placeholder: "e.g. 90s, 2m, 05:00", "aria-label": "Custom time", inputmode: "text", autocomplete: "off" });
    const startB = h("button", { type: "button", class: "btn btn-primary bt-start" }, "Start");
    const closeB = h("button", { type: "button", class: "bt-close", "aria-label": "Close timer", title: "Close (timers keep running)" }, "\u00d7");
    const miniTime = h("span", { class: "bt-mini-time" }, "0:00");
    const mini = h("button", { type: "button", class: "bt-mini", "aria-label": "Open the bench timer", title: "Open the bench timer", hidden: true },
      h("span", { class: "dock-ico", "aria-hidden": "true", html: SVG_CLOCK }), miniTime);
    root.document.body.appendChild(mini);
    const hint = h("p", { class: "bt-hint", role: "status" }, "");
    const presetRow = h("div", { class: "bt-presets", role: "group", "aria-label": "Quick timers" }, PRESETS.map((p) => {
      const b = h("button", { type: "button", class: "bt-preset", "data-s": String(p.s) }, p.label);
      b.addEventListener("click", () => begin(nameIn.value, p.s));
      return b;
    }));
    const panel = h("div", { class: "bt-panel", id: "bt-panel", role: "dialog", "aria-label": "Bench timer", hidden: true },
      h("div", { class: "bt-head" }, h("b", null, "Bench Timer"), closeB),
      presetRow,
      h("div", { class: "bt-custom" }, nameIn, timeIn, startB),
      hint, list);
    host.appendChild(panel);

    const save = () => { try { root.localStorage.setItem(KEY, JSON.stringify(state.toJSON())); } catch (e) { /* storage full or blocked: timers still run for this visit */ } };

    function begin(name, seconds) {
      if (!(seconds > 0)) { hint.textContent = "Enter a time such as 12:30, 90s or 15m."; return; }
      if (!state.add(name, seconds)) { hint.textContent = "Up to " + MAX_CHANNELS + " timers at once. Remove one first."; return; }
      hint.textContent = "";
      askPermission();
      nameIn.value = ""; timeIn.value = "";
      save(); refresh(); schedule();
    }
    startB.addEventListener("click", () => begin(nameIn.value, parseDuration(timeIn.value)));
    timeIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); startB.click(); } });
    nameIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); timeIn.focus(); } });

    function row(c, now) {
      const left = state.remaining(c, now);
      const paused = c.end == null && !c.done;
      const pct = c.done ? 100 : Math.min(100, Math.max(0, (1 - left / c.total) * 100));
      const mk = (cls, text, title, fn) => { const b = h("button", { type: "button", class: "bt-act " + cls, title, "aria-label": title }, text); b.addEventListener("click", fn); return b; };
      const el = h("div", { class: "bt-row" + (c.done ? " is-done" : paused ? " is-paused" : ""), role: "listitem", "data-id": String(c.id) },
        h("div", { class: "bt-line" },
          h("span", { class: "bt-label", title: c.label || "Timer" }, c.label || format(c.total) + " timer"),
          h("span", { class: "bt-clock" }, c.done ? "Done" : format(left))),
        h("div", { class: "bt-bar", "aria-hidden": "true" }, h("span", { style: "width:" + pct.toFixed(1) + "%" })),
        h("div", { class: "bt-acts" },
          c.done ? null : mk("bt-pause", paused ? "Resume" : "Pause", paused ? "Resume this timer" : "Pause this timer", () => { paused ? state.resume(c.id) : state.pause(c.id); save(); refresh(); schedule(); }),
          mk("bt-plus", "+1 min", "Add one minute", () => { state.extend(c.id, 60); save(); refresh(); schedule(); }),
          mk("bt-rm", "Remove", "Remove this timer", () => { state.remove(c.id); save(); refresh(); })));
      return el;
    }

    /** Re-renders the rows and the pill. Light enough to run twice a second. */
    function refresh() {
      const now = Date.now();
      const fin = state.tick(now);
      if (fin.length) {
        save();
        fin.forEach((c) => {
          const name = (c.label || format(c.total) + " timer") + " is done";
          if (o.toast) o.toast(name);
          notify("Xook bench timer", name, "xk-timer-" + c.id + "-" + c.end);
        });
        try { if (XK.benchMode && XK.benchMode.beep) XK.benchMode.beep("done"); } catch (e) { /* sound is a courtesy */ }
        try { if (root.navigator && root.navigator.vibrate) root.navigator.vibrate([200, 100, 200]); } catch (e) { /* not on every device */ }
      }
      if (!panel.hidden) {
        list.textContent = "";
        if (!state.channels.length) list.appendChild(h("p", { class: "bt-empty" }, "Click any preset to start immediately \u00b7 Runs in background"));
        state.channels.forEach((c) => list.appendChild(row(c, now)));
      }
      const nx = state.next(now);
      const doneN = state.channels.filter((c) => c.done).length;
      const active = state.running().length;
      const running = active > 0;
      closeB.textContent = running ? "\u2212" : "\u00d7";
      closeB.title = running ? "Collapse to the running timer pill" : "Close the timer";
      closeB.setAttribute("aria-label", running ? "Collapse the timer panel to a corner pill" : "Close the timer panel");
      const showMini = collapsed && !panel.hidden && state.channels.length > 0;
      mini.hidden = !showMini;
      miniTime.textContent = nx ? format(nx.left) : doneN ? "Done" : "0:00";
      mini.classList.toggle("is-alarm", doneN > 0);
      btn.classList.toggle("is-running", active > 0);
      btn.classList.toggle("is-alarm", state.channels.some((c) => c.done && !c.acked));
      if (label) label.textContent = nx ? format(nx.left) : doneN ? "Done" : "Timer";
      if (badge) { badge.hidden = !(active + doneN); badge.textContent = String(active + doneN); }
      btn.setAttribute("aria-label", nx ? "Timer, next finishes in " + format(nx.left) : doneN ? "Timer, " + doneN + " finished" : "Open the bench timer");
      if (o.onChange) o.onChange();
    }
    function schedule() {
      const need = state.running().length > 0;
      if (need && !timerId) timerId = root.setInterval(() => { refresh(); if (!state.running().length) schedule(); }, 500);
      if (!need && timerId) { root.clearInterval(timerId); timerId = null; }
    }

    function open() {
      panel.hidden = false; collapsed = false;
      panel.classList.remove("is-collapsed");
      btn.setAttribute("aria-expanded", "true");
      // Opening acknowledges finished timers, so the alarm state on the pill does not linger.
      state.channels.forEach((c) => { c.acked = true; });
      refresh(); schedule();
    }
    function close() { panel.hidden = true; collapsed = false; btn.setAttribute("aria-expanded", "false"); mini.hidden = true; }
    /** Slides the panel away into the corner pill; used by the minimize button and when a drawer opens. */
    function minimize() {
      if (panel.hidden || collapsed) return;
      collapsed = true; panel.classList.add("is-collapsed"); refresh();
    }
    function toggle() { panel.hidden || collapsed ? open() : close(); }
    btn.addEventListener("click", (e) => { e.stopPropagation(); toggle(); });
    mini.addEventListener("click", open);
    // One smart control: with a timer running it collapses to the corner pill so the countdown stays visible; otherwise it closes.
    closeB.addEventListener("click", () => { if (state.running().length) { minimize(); mini.focus(); } else { close(); btn.focus(); } });
    root.document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden && panel.contains(root.document.activeElement)) { close(); btn.focus(); } });
    refresh(); schedule();
    return { open, close, minimize, toggle, state, panel, begin };
  }

  XK.benchTimer = { findDurations, linkify, notifySupported, askPermission, notify, PRESETS, MAX_CHANNELS, parseDuration, format, createState, mount, ICON: SVG_CLOCK };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.benchTimer;
})(typeof globalThis !== "undefined" ? globalThis : this);
