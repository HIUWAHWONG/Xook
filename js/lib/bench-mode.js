/*
 * Xook - Bench Mode: the calculation, one step at a time, for a phone propped up at the bench.
 *
 * At the bench the person is wearing gloves, standing up, and holding a pipette in the other hand.
 * A table of numbers is the wrong shape for that: it has to be read, found again after each
 * addition, and kept track of in the head. Bench Mode turns the same result into one card per
 * action - large type, the whole card a tap target, no small controls to aim at - and remembers
 * which step they are on.
 *
 * It owns no arithmetic. steps() only reshapes a result a tool has already computed, which is why
 * every tool gets the same behaviour without a line of its own, and why the step list can be tested
 * without a browser.
 *
 * No load-time dependencies: this file is loaded before js/ui.js, so LK.ui is reached only when a
 * card is actually built.
 */
(function (root) {
  "use strict";
  const LK = (root.LK = root.LK || {});

  // The tools whose results are a protocol rather than a single answer.
  const TOOLS = ["buffers", "serial-dilution", "pcr-mix", "transfection-mix", "lab-flow"];

  const UNIT_SECONDS = { s: 1, sec: 1, secs: 1, second: 1, seconds: 1,
    min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600 };
  // Long enough to cover a digest or a transfer, short enough to leave overnight incubations alone:
  // nobody stands at the bench watching a six-hour countdown.
  const MAX_TIMER = 6 * 3600;

  /**
   * The waiting time a step describes, in seconds, or null.
   *
   * A range ("stand 15-20 min") takes the first number: the step is done when the shortest time is
   * up and the person can judge the rest. Plain quantities ("add 5 µL", "1 M Tris") carry no time
   * unit and are left alone.
   */
  function parseTimer(text) {
    const s = String(text || "").replace(/[–—]/g, "-");
    const m = s.match(/\b(\d+(?:\.\d+)?)\s*(?:-\s*\d+(?:\.\d+)?\s*)?(s|secs?|seconds?|min|mins?|minutes?|h|hrs?|hours?)\b/i);
    if (!m) return null;
    const seconds = Math.round(parseFloat(m[1]) * UNIT_SECONDS[m[2].toLowerCase()]);
    if (!(seconds > 0) || seconds > MAX_TIMER) return null;
    return seconds;
  }

  const clean = (v) => String(v == null ? "" : v instanceof Object && v.textContent !== undefined ? v.textContent : v)
    .replace(/\s+/g, " ").trim();

  /**
   * A result turned into the actions it describes.
   *
   * In order of preference: what the tool wrote for the bench, its own numbered steps, its table
   * (first column names the thing, last column is the amount actually pipetted - for a master mix
   * that is the whole mix, not the per-reaction figure), then its rows.
   */
  function steps(result) {
    if (!result) return [];
    const make = (text) => ({ text: clean(text), seconds: parseTimer(clean(text)) });
    const out = [];
    if (Array.isArray(result.bench) && result.bench.length) {
      for (const b of result.bench) {
        if (!b) continue;
        if (typeof b === "object") out.push({ text: clean(b.text), seconds: b.seconds === undefined ? parseTimer(clean(b.text)) : b.seconds });
        else out.push(make(b));
      }
    } else if (Array.isArray(result.steps) && result.steps.length) {
      result.steps.forEach((s) => out.push(make(s)));
    } else if (result.table && result.table.rows && result.table.rows.length) {
      const head = (result.table.head || []).map(clean);
      const last = head.length - 1;
      result.table.rows.forEach((row) => {
        const name = clean(row[0]);
        const amount = clean(row[last]);
        if (!name && !amount) return;
        // A total is the sum of the steps above it, not another thing to pipette.
        if (/^(total|sum|total volume|final volume)\b/i.test(name)) return;
        out.push(make(amount && amount !== name ? amount + " — " + name : name));
      });
    } else if (Array.isArray(result.rows) && result.rows.length) {
      result.rows.forEach(([k, v]) => {
        const name = clean(k), amount = clean(v);
        if (!name && !amount) return;
        out.push(make(amount ? amount + " — " + name : name));
      });
    }
    return out.filter((s) => s.text);
  }

  /** mm:ss, the way a timer is read at arm's length. */
  function clock(seconds) {
    const s = Math.max(0, Math.round(seconds));
    const m = Math.floor(s / 60);
    if (m >= 60) return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
    return m + ":" + String(s % 60).padStart(2, "0");
  }

  // ---------- sound ----------
  // One short tone, built on the spot. Nothing is downloaded and nothing plays until a step is
  // ticked off, which is also what lets the audio context start: browsers require a gesture.
  let audio = null;
  function beep(kind) {
    if (muted()) return;
    try {
      const Ctx = root.AudioContext || root.webkitAudioContext;
      if (!Ctx) return;
      audio = audio || new Ctx();
      if (audio.state === "suspended") audio.resume();
      const now = audio.currentTime;
      const osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(kind === "done" ? 660 : 880, now);
      if (kind === "done") osc.frequency.setValueAtTime(990, now + 0.12);
      // A soft attack and a short decay: a click at the bench, not an alarm.
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.09, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + (kind === "done" ? 0.42 : 0.18));
      osc.connect(gain); gain.connect(audio.destination);
      osc.start(now); osc.stop(now + (kind === "done" ? 0.45 : 0.2));
    } catch (e) { /* no audio on this device: the tick on the card is the feedback */ }
  }
  const prefs = () => LK.prefs || { get: (k, d) => d, set() {}, del() {} };
  const muted = () => prefs().get("benchMuted", false) === true;
  const setMuted = (on) => prefs().set("benchMuted", !!on);

  const SPEAKER = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"'
    + ' stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z"/>{{WAVES}}</svg>';
  const SPEAKER_ON = SPEAKER.replace("{{WAVES}}", '<path d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path d="M18 6.8a7.5 7.5 0 0 1 0 10.4"/>');
  const SPEAKER_OFF = SPEAKER.replace("{{WAVES}}", '<path d="M16 9.5l5 5M21 9.5l-5 5"/>');

  // ---------- the overlay ----------
  let open = null;

  function start(list, opts) {
    const h = LK.ui.h;
    const o = opts || {};
    const items = (list || []).filter((s) => s && s.text);
    if (!items.length) return null;
    if (open) open.close();

    let at = 0;                       // the step being worked on
    const done = items.map(() => false);
    let wakeLock = null;
    const timers = [];                // one countdown per card, cleared on close

    const counter = h("span", { class: "bench-count" });
    const barFill = h("i", { class: "bench-bar-fill" });
    const muteBtn = h("button", { type: "button", class: "bench-icon", "aria-label": "Sound" });
    const closeBtn = h("button", { type: "button", class: "bench-icon", "aria-label": "Leave Bench Mode" }, "×");
    const undoBtn = h("button", { type: "button", class: "bench-undo" }, "Undo last step");
    const cards = h("div", { class: "bench-cards" });
    const overlay = h("div", { class: "bench-overlay", role: "dialog", "aria-modal": "true", "aria-label": "Bench Mode" },
      h("header", { class: "bench-head" },
        h("div", { class: "bench-title" }, h("b", null, o.title || "Bench Mode"), counter),
        h("div", { class: "bench-head-acts" }, muteBtn, closeBtn),
        h("div", { class: "bench-bar" }, barFill),
        // Newcomer hint under the progress bar (\u00b7 is the middle dot)
        h("p", { class: "bench-sub" }, "Tap anywhere on a step card to check it off \u00b7 Tap again to undo")),
      cards,
      h("footer", { class: "bench-foot" }, undoBtn, h("span", { class: "bench-hint" }, "Tap a card to tick it off")));

    const syncMute = () => {
      muteBtn.innerHTML = muted() ? SPEAKER_OFF : SPEAKER_ON;
      muteBtn.setAttribute("aria-pressed", muted() ? "true" : "false");
      muteBtn.title = muted() ? "Sound off" : "Sound on";
    };
    muteBtn.addEventListener("click", (e) => { e.stopPropagation(); setMuted(!muted()); syncMute(); });
    syncMute();

    const els = items.map((step, i) => {
      const tick = h("span", { class: "bench-tick", "aria-hidden": "true" });
      const body = h("div", { class: "bench-text" }, step.text);
      const card = h("section", { class: "bench-card", "data-step": String(i), tabindex: "0", role: "button",
        "aria-label": "Step " + (i + 1) + ": " + step.text },
        h("div", { class: "bench-step-n" }, "Step " + (i + 1)), body, tick);
      if (step.seconds) card.appendChild(timerFor(step.seconds, card));
      // The whole card is the target: a knuckle through a glove cannot aim at a checkbox.
      const hit = () => { if (!done[i]) complete(i); else uncomplete(i); };
      card.addEventListener("click", hit);
      card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); hit(); } });
      cards.appendChild(card);
      return card;
    });

    function timerFor(seconds, card) {
      let left = seconds, id = null;
      const label = h("span", null, "Start " + clock(seconds) + " timer");
      const btn = h("button", { type: "button", class: "bench-timer" }, label);
      const stop = () => { clearInterval(id); id = null; };
      timers.push(stop);
      btn.addEventListener("click", (e) => {
        e.stopPropagation();                  // the card tick is a separate action
        if (id) { stop(); left = seconds; label.textContent = "Start " + clock(seconds) + " timer"; btn.classList.remove("is-running"); return; }
        btn.classList.add("is-running");
        label.textContent = clock(left);
        id = setInterval(() => {
          left -= 1;
          label.textContent = clock(left);
          if (left <= 0) {
            stop();
            btn.classList.remove("is-running");
            btn.classList.add("is-done");
            label.textContent = "Time is up";
            beep("done");
            card.classList.add("is-ready");
          }
        }, 1000);
      });
      return btn;
    }

    function render() {
      items.forEach((s, i) => {
        els[i].classList.toggle("is-done", done[i]);
        els[i].classList.toggle("is-current", i === at && !done[i]);
      });
      const n = done.filter(Boolean).length;
      counter.textContent = "Step " + Math.min(at + 1, items.length) + " / " + items.length;
      barFill.style.width = Math.round((n / items.length) * 100) + "%";
      undoBtn.disabled = n === 0;
      overlay.classList.toggle("is-finished", n === items.length);
    }

    function complete(i) {
      done[i] = true;
      beep("step");
      const next = done.findIndex((x) => !x);
      at = next === -1 ? items.length - 1 : next;
      render();
      if (next !== -1) els[next].scrollIntoView({ behavior: "smooth", block: "center" });
      else els[i].scrollIntoView({ behavior: "smooth", block: "center" });
    }
    function uncomplete(i) { done[i] = false; at = i; render(); }

    undoBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      for (let i = items.length - 1; i >= 0; i--) if (done[i]) { uncomplete(i); els[i].scrollIntoView({ behavior: "smooth", block: "center" }); return; }
    });

    function onKey(e) {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "Enter" && document.activeElement === document.body) { e.preventDefault(); complete(at); }
    }

    async function lock() {
      // Gloves and a dark screen is the worst combination there is: a tap to wake costs a glove.
      try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request("screen"); } catch (e) { /* denied or unsupported */ }
    }
    const relock = () => { if (document.visibilityState === "visible" && !wakeLock) lock(); };

    function close() {
      timers.forEach((stop) => stop());
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", relock);
      if (wakeLock) { try { wakeLock.release(); } catch (e) { /* already gone */ } wakeLock = null; }
      overlay.remove();
      document.body.classList.remove("bench-open");
      open = null;
    }
    closeBtn.addEventListener("click", (e) => { e.stopPropagation(); close(); });

    document.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", relock);
    document.body.appendChild(overlay);
    document.body.classList.add("bench-open");
    lock();
    render();
    els[0].focus({ preventScroll: true });
    open = { close, el: overlay, items };
    return open;
  }

  /** The pill under a result, for the tools whose answer is a protocol. */
  function button(result, opts) {
    const o = opts || {};
    if (o.toolId && !TOOLS.includes(o.toolId)) return null;
    const list = steps(result);
    if (list.length < 2) return null;                  // one line is not a protocol
    const b = LK.ui.h("button", { type: "button", class: "pill-btn bench-start",
      title: "Full screen, one step at a time, for the bench" }, "Start Bench Mode");
    b.addEventListener("click", () => start(list, { title: o.title }));
    return b;
  }

  LK.benchMode = { TOOLS, steps, parseTimer, clock, start, button, beep, muted, setMuted, isOpen: () => !!open };
})(typeof globalThis !== "undefined" ? globalThis : this);
