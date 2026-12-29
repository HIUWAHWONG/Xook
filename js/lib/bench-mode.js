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
 * No load-time dependencies: this file is loaded before js/ui.js, so XK.ui is reached only when a
 * card is actually built.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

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
  const prefs = () => XK.prefs || { get: (k, d) => d, set() {}, del() {} };
  const muted = () => prefs().get("benchMuted", false) === true;
  const setMuted = (on) => prefs().set("benchMuted", !!on);

  const SPEAKER = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"'
    + ' stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z"/>{{WAVES}}</svg>';
  const SPEAKER_ON = SPEAKER.replace("{{WAVES}}", '<path d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path d="M18 6.8a7.5 7.5 0 0 1 0 10.4"/>');
  const SPEAKER_OFF = SPEAKER.replace("{{WAVES}}", '<path d="M16 9.5l5 5M21 9.5l-5 5"/>');

  // ---------- elapsed time and the run summary (pure helpers) ----------
  const pad2 = (n) => (n < 10 ? "0" : "") + n;
  const hhmm = (d) => pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  /** "just now", "14m ago", "1h 5m ago": how long a sample has been sitting since a step was checked. */
  function ago(ms) {
    const m = Math.floor(Math.max(0, ms) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + "m ago";
    return Math.floor(m / 60) + "h " + (m % 60) + "m ago";
  }
  const TAGS = ["On ice", "Extra time", "Bubbles noted", "Lot verified"];
  const mmss = (sec) => { const t = Math.max(0, Math.round(sec)); return pad2(Math.floor(t / 60)) + ":" + pad2(t % 60); };
  /** The telemetry bits of one step mark: actual volumes, tube progress, overtime, tags and notes. */
  function markBits(m) {
    const bits = [m.at ? hhmm(new Date(m.at)) : "not done"];
    if (m.actual) bits.push("actual " + m.actual.sample_uL + " \u00b5L sample + " + m.actual.diluent_uL + " \u00b5L diluent at " + m.actual.conc + " ng/\u00b5L");
    if (m.tubesDone && m.tubesDone.length) bits.push("tubes " + m.tubesDone.filter(Boolean).length + "/" + m.tubesDone.length);
    if (m.actual_s) bits.push("timed " + mmss(m.actual_s));
    if (m.overtime_s) bits.push("overtime +" + mmss(m.overtime_s));
    if (m.tags && m.tags.length) bits.push(m.tags.join(", "));
    (m.notes || []).forEach((n) => bits.push("note " + hhmm(new Date(n.at)) + ": " + n.text));
    return bits;
  }
  /** The run as plain text: every step with its completion time, adjusted volumes, overtime, tags and notes. */
  function runText(title, items, marks) {
    const lines = [(title || "Bench run") + " - " + marks.filter((m) => m && m.at).length + " of " + items.length + " steps completed"];
    items.forEach((it, i) => lines.push((i + 1) + ". " + it.text + " [" + markBits(marks[i] || {}).join("; ") + "]"));
    return lines.join("\n");
  }

  // ---------- the overlay ----------
  let open = null;
  const SVG = (inner) => '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + "</svg>";
  const ICON_SUN = SVG('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>');
  const ICON_MOON = SVG('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>');
  const ICON_CLOCK = SVG('<circle cx="12" cy="13" r="7"/><path d="M12 13V9M9.5 3h5"/>');
  const ICON_BOLT = SVG('<path d="M13 2.5 5.5 13.5H12l-1 8 7.5-11H12Z"/>');

  function start(list, opts) {
    const h = XK.ui.h;
    const o = opts || {};
    const items = (list || []).filter((s) => s && s.text);
    if (!items.length) return null;
    if (open) open.close();

    let at = 0;                       // the step being worked on
    const marks = items.map((it) => ({ at: 0, tags: [], notes: [], tubesDone: it.tubes > 1 ? new Array(it.tubes).fill(0) : null }));   // completion time, quick tags, notes per step
    const done = () => marks.map((m) => !!m.at);
    let wakeLock = null;
    let tick = null;
    const timers = [];                // one countdown per card, cleared on close
    const prefs = () => XK.prefs || { get: (k, d) => d, set() {} };
    const dark = () => prefs().get("benchDark", false) === true;

    // ---- top HUD bar ----
    const exitBtn = h("button", { type: "button", class: "bench-exit", "aria-label": "Exit Bench Mode" }, "Exit", h("span", { class: "bench-exit-long" }, " Bench Mode"));
    const awake = h("span", { class: "bench-awake", hidden: true, title: "The screen will not dim while Bench Mode is open" }, h("i", { "aria-hidden": "true" }), h("span", null, h("span", { class: "bench-awake-pre" }, "Screen "), "Awake"));
    const calcBtn = h("button", { type: "button", class: "bench-icon bench-calcbtn", "aria-expanded": "false", "aria-label": "Quick Calc", title: "Quick Calc: C1V1, molarity, rpm and g" }, h("span", { html: ICON_BOLT }), h("small", null, "Calc"));
    const themeBtn = h("button", { type: "button", class: "bench-icon", "aria-label": "Anti-glare theme" });
    const muteBtn = h("button", { type: "button", class: "bench-icon", "aria-label": "Sound" });
    const timerBadge = h("button", { type: "button", class: "bench-timerbadge", hidden: true, "aria-label": "Open the bench timer" }, h("span", { html: ICON_CLOCK }), h("b", null, "0:00"));
    const barFill = h("i", { class: "bench-bar-fill" });
    const guard = h("div", { class: "bench-guard", hidden: true, role: "alertdialog", "aria-label": "Leave Bench Mode?" },
      h("span", null, "Leave Bench Mode? Check-offs and running timers on this screen will be lost."),
      h("span", { class: "bench-guard-acts" }, h("button", { type: "button", class: "bench-undo bench-stay" }, "Stay"), h("button", { type: "button", class: "bench-undo bench-leave" }, "Leave")));
    const cards = h("div", { class: "bench-cards" });
    const counter = h("span", { class: "bench-count bench-sr", role: "status" });
    const status = counter;
    const prevBtn = h("button", { type: "button", class: "bench-nav bench-prev" }, [h("span", { class: "arr arr-l", "aria-hidden": "true" }), "Prev"]);
    const nextBtn = h("button", { type: "button", class: "bench-nav bench-next bench-primary" }, ["Complete & Next", h("span", { class: "arr", "aria-hidden": "true" })]);
    const overlay = h("div", { class: "bench-overlay" + (dark() ? " is-dark" : ""), role: "dialog", "aria-modal": "true", "aria-label": "Bench Mode" },
      h("header", { class: "bench-head" },
        h("div", { class: "bench-hud" }, exitBtn, h("b", { class: "bench-sheet-title", title: o.title || "Bench Mode" }, o.title || "Bench Mode")),
        h("div", { class: "bench-head-acts" }, timerBadge, awake, themeBtn),
        h("div", { class: "bench-bar" }, barFill), guard),
      cards,
      h("footer", { class: "bench-foot" }, h("span", { class: "bench-foot-tools" }, calcBtn, muteBtn), prevBtn, nextBtn), counter);

    const syncMute = () => {
      muteBtn.innerHTML = (muted() ? SPEAKER_OFF : SPEAKER_ON) + "<small>Sound</small>";
      muteBtn.setAttribute("aria-pressed", muted() ? "true" : "false");
      muteBtn.title = muted() ? "Sound off" : "Sound on";
    };
    muteBtn.addEventListener("click", (e) => { e.stopPropagation(); setMuted(!muted()); syncMute(); });
    syncMute();
    const syncTheme = () => {
      const d = overlay.classList.contains("is-dark");
      themeBtn.innerHTML = d ? ICON_SUN : ICON_MOON;
      themeBtn.setAttribute("aria-pressed", d ? "true" : "false");
      themeBtn.title = d ? "Switch to the light theme" : "Switch to the anti-glare dark theme";
    };
    themeBtn.addEventListener("click", () => { overlay.classList.toggle("is-dark"); prefs().set("benchDark", overlay.classList.contains("is-dark")); syncTheme(); });
    syncTheme();

    const els = items.map((step, i) => {
      const tickEl = h("span", { class: "bench-tick", "aria-hidden": "true" });
      let body;
      if (step.bind) {
        const live = { conc: step.bind.conc, mass: step.bind.mass_ng, final: step.bind.final_uL };
        const volEl = h("b", { class: "bench-vol" }), dilEl = h("span", { class: "bench-name" });
        const badge = h("button", { type: "button", class: "bench-tubebadge", "aria-expanded": "false" });
        const inp = h("input", { type: "text", inputmode: "decimal", class: "bench-concin", "aria-label": "Measured concentration in ng per microlitre", autocomplete: "off" });
        const minus = h("button", { type: "button", class: "bench-step-btn", "aria-label": "Decrease concentration" }, "\u2212");
        const plus = h("button", { type: "button", class: "bench-step-btn", "aria-label": "Increase concentration" }, "+");
        const editor = h("div", { class: "bench-conced", hidden: true }, minus, inp, h("span", null, "ng/\u00b5L"), plus);
        const recalc = () => {
          const sample = live.conc > 0 ? Math.round((live.mass / live.conc) * 1000) / 1000 : 0;
          const dil = live.final > 0 && sample > 0 ? Math.max(0, Math.round((live.final - sample) * 1000) / 1000) : 0;
          volEl.textContent = sample > 0 ? fmtUl(sample) : "Set concentration";
          dilEl.textContent = (step.reagent || "Sample") + (live.final > 0 && sample > 0 ? " + " + fmtUl(dil) + " diluent (to " + fmtUl(live.final) + ")" : "");
          badge.textContent = (step.bind.tube || "Tube") + ": " + (live.conc > 0 ? live.conc + " ng/\u00b5L" : "tap to set");
          if (sample > 0) marks[i].actual = { conc: live.conc, sample_uL: sample, diluent_uL: dil };
        };
        const apply = (v) => { if (v > 0) { live.conc = Math.round(v * 100) / 100; inp.value = String(live.conc); recalc(); if (step.bind.onConc) step.bind.onConc(live.conc); } };
        badge.addEventListener("click", (e) => { e.stopPropagation(); editor.hidden = !editor.hidden; badge.setAttribute("aria-expanded", String(!editor.hidden)); if (!editor.hidden) { inp.value = live.conc ? String(live.conc) : ""; inp.focus(); } });
        inp.addEventListener("input", () => { const v = parseFloat(inp.value.replace(",", ".")); if (v > 0) { live.conc = v; recalc(); } });
        inp.addEventListener("click", (e) => e.stopPropagation());
        const nudge = (dir) => (e) => { e.stopPropagation(); const c = live.conc || 1; apply(c + dir * Math.max(0.1, Math.pow(10, Math.floor(Math.log10(c)) - 1))); };
        minus.addEventListener("click", nudge(-1)); plus.addEventListener("click", nudge(1));
        editor.addEventListener("click", (e) => e.stopPropagation());
        recalc();
        body = h("div", { class: "bench-bound" }, h("div", { class: "bench-strip" }, volEl, dilEl), badge, editor);
      } else if (step.volume > 0) {
        body = h("div", { class: "bench-strip" }, h("b", { class: "bench-vol" }, fmtUl(step.volume)), h("span", { class: "bench-name" }, step.reagent || step.text));
      } else {
        // The timer button already shows the duration, so a trailing "(30 min)" is dropped from the visible text.
        const shown = step.seconds ? step.text.replace(/\s*[\u2013\u2014-]?\s*\(\s*\d[^)]*\)\s*$/, "") || step.text : step.text;
        body = h("div", { class: "bench-text" }, shown);
      }
      const tubeRow = step.tubes > 1 ? h("div", { class: "bench-tubes", role: "group", "aria-label": "Tubes" }, Array.from({ length: step.tubes }, (_, k) => {
        const tb = h("button", { type: "button", class: "bench-tubebtn", "aria-pressed": "false", "aria-label": "Tube " + (k + 1) }, String(k + 1));
        tb.addEventListener("click", (e) => { e.stopPropagation(); toggleTube(i, k); });
        return tb;
      })) : null;
      const stamp = h("div", { class: "bench-stamp", hidden: true });
      const tagRow = h("div", { class: "bench-tags", role: "group", "aria-label": "Quick tags" }, TAGS.map((tg) => {
        const b = h("button", { type: "button", class: "bench-tag", "aria-pressed": "false" }, tg);
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          const m = marks[i], k = m.tags.indexOf(tg);
          if (k >= 0) m.tags.splice(k, 1); else m.tags.push(tg);
          b.setAttribute("aria-pressed", String(k < 0));
        });
        return b;
      }));
      const noteList = h("ul", { class: "bench-notes-list" });
      const card = h("section", { class: "bench-card", "data-step": String(i), tabindex: "0", role: "button",
        "aria-label": "Step " + (i + 1) + ": " + step.text },
        h("div", { class: "bench-step-n" }, "Step " + (i + 1)), body, tubeRow, stamp, noteList, tagRow, tickEl);
      if (step.seconds) { const tb = timerFor(step.seconds, card); card._timer = tb; card.appendChild(tb); }
      // The whole card is the target: a knuckle through a glove cannot aim at a checkbox.
      const hit = () => { if (!marks[i].at) complete(i); else uncomplete(i); };
      card.addEventListener("click", hit);
      card.addEventListener("keydown", (e) => { if (e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); hit(); } });
      cards.appendChild(card);
      card._stamp = stamp; card._notes = noteList; card._tubes = tubeRow;
      return card;
    });
    const summary = h("section", { class: "bench-summary", hidden: true });
    cards.appendChild(summary);

    function fmtUl(v) { return (Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : String(Math.round(v * 100) / 100)) + " \u00b5L"; }

    function timerFor(seconds, card) {
      let left = seconds, id = null, over = 0, startedAt = 0;
      const label = h("span", null, "Start " + clock(seconds) + " timer");
      const btn = h("button", { type: "button", class: "bench-timer" }, label);
      const stop = () => { clearInterval(id); id = null; };
      timers.push(stop);
      const reset = () => { stop(); left = seconds; over = 0; startedAt = 0; label.textContent = "Start " + clock(seconds) + " timer"; btn.classList.remove("is-running", "is-over", "is-done"); card.classList.remove("is-ready"); };
      btn.addEventListener("click", (e) => {
        e.stopPropagation();                  // the card tick is a separate action
        if (id) { reset(); return; }
        btn.classList.add("is-running");
        startedAt = Date.now();
        label.textContent = clock(left);
        id = setInterval(() => {
          if (left > 0) {
            left -= 1;
            label.textContent = clock(left);
            if (left <= 0) { btn.classList.add("is-over"); card.classList.add("is-ready"); beep("done"); label.textContent = "+00:00 over"; }
          } else {
            // Past zero the countdown turns into a count-up so the over-incubation time is always known.
            over += 1;
            label.textContent = "+" + mmss(over) + " over";
          }
        }, 1000);
      });
      // Called when the step is ticked off: stops the clock and reports the real duration.
      btn._finish = () => { const ran = !!startedAt; const elapsed = ran ? Math.round((Date.now() - startedAt) / 1000) : 0; stop(); return { elapsed, over: over }; };
      return btn;
    }
    const runningTimers = () => Array.from(cards.querySelectorAll(".bench-timer.is-running")).length;
    const ticker = { h: null };

    function stamps() {
      const now = Date.now();
      marks.forEach((m, i) => {
        const s = els[i]._stamp;
        s.hidden = !m.at;
        if (m.at) s.textContent = "\u2713 Done " + hhmm(new Date(m.at)) + " \u00b7 " + ago(now - m.at);
      });
      const t = root.XK && XK.benchTimerUi && XK.benchTimerUi.state ? XK.benchTimerUi.state.next(now) : null;
      timerBadge.hidden = !t;
      if (t) timerBadge.lastChild.textContent = XK.benchTimer.format(t.left);
    }

    function render() {
      const d = done();
      items.forEach((s, i) => {
        els[i].classList.toggle("is-done", d[i]);
        els[i].classList.toggle("is-current", i === at && !d[i]);
        els[i].classList.toggle("is-upcoming", i !== at && !d[i]);
      });
      const n = d.filter(Boolean).length;
      counter.textContent = "Step " + Math.min(at + 1, items.length) + " / " + items.length;
      barFill.style.width = Math.round((n / items.length) * 100) + "%";
      prevBtn.disabled = at <= 0;
      const tm = marks[at] && marks[at].tubesDone;
      const doneTubes = tm ? tm.filter(Boolean).length : 0;
      items.forEach((it, i) => { const mm = marks[i].tubesDone; if (mm) els[i]._tubes.querySelectorAll(".bench-tubebtn").forEach((b, k) => b.setAttribute("aria-pressed", String(!!mm[k]))); });
      const nextLabel = n === items.length ? "Finished" : tm && !d[at] && doneTubes < tm.length ? "\u2713 Next Tube (" + (doneTubes + 1) + "/" + tm.length + ")" : at === items.length - 1 && !d[at] ? "Complete & Finish" : "Complete & Next";
      nextBtn.textContent = nextLabel;
      if (nextLabel === "Complete & Next") nextBtn.appendChild(h("span", { class: "arr", "aria-hidden": "true" }));
      nextBtn.disabled = n === items.length;
      overlay.classList.toggle("is-finished", n === items.length);
      if (n === items.length) showSummary(); else summary.hidden = true;
      stamps();
    }

    function showSummary() {
      summary.hidden = false;
      summary.textContent = "";
      const text = runText(o.title, items, marks);
      const save = h("button", { type: "button", class: "bench-nav bench-primary" }, "Save Run to Bench Log");
      const copy = h("button", { type: "button", class: "bench-nav" }, "Copy for Lab Notebook");
      save.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!XK.benchLog) return;
        const res = XK.benchLog.add({ tool: o.title || "Bench run", toolId: "protocol-builder",
          inputs: [{ label: "Steps completed", value: items.length + " of " + items.length }]
            .concat(marks.some((m) => m.overtime_s) ? [{ label: "Overtime", value: "+" + mmss(marks.reduce((a, m) => a + (m.overtime_s || 0), 0)) }] : []),
          result: { label: "Run completed", value: hhmm(new Date(Math.max.apply(null, marks.map((m) => m.at)))) },
          rows: items.map((it, i) => [String(i + 1) + ". " + it.text, markBits(marks[i]).join("; ")]) });
        save.textContent = res.ok ? "Saved to Bench Log" : res.error;
        if (res.ok) save.disabled = true;
      });
      copy.addEventListener("click", async (e) => {
        e.stopPropagation();
        try { await navigator.clipboard.writeText(text); copy.textContent = "Copied"; } catch (err) { copy.textContent = "Could not copy"; }
      });
      summary.append(h("h2", null, "Run complete"), h("pre", { class: "bench-summary-text" }, text), h("div", { class: "bench-summary-acts" }, save, copy));
      if (XK.benchLog && XK.benchLog.makeEntry) { /* the entry is built on save so the time is the real completion time */ }
    }

    function toggleTube(i, k) {
      const m = marks[i];
      if (!m.tubesDone) return;
      m.tubesDone[k] = m.tubesDone[k] ? 0 : Date.now();
      beep("step");
      const btns = els[i]._tubes.querySelectorAll(".bench-tubebtn");
      btns[k].setAttribute("aria-pressed", String(!!m.tubesDone[k]));
      if (m.tubesDone.every(Boolean) && !m.at) { complete(i); return; }
      render();
    }
    function nextTube() {
      const m = marks[at];
      if (!m.tubesDone) return false;
      const k = m.tubesDone.findIndex((x) => !x);
      if (k === -1) return false;
      toggleTube(at, k);
      return true;
    }
    function complete(i) {
      const tb = els[i]._timer;
      if (tb && tb._finish && tb.classList.contains("is-running")) { const r = tb._finish(); marks[i].actual_s = r.elapsed; marks[i].overtime_s = r.over; tb.classList.remove("is-running"); }
      marks[i].at = Date.now();
      beep("step");
      const next = marks.findIndex((m) => !m.at);
      at = next === -1 ? items.length - 1 : next;
      render();
      const target = next === -1 ? summary : els[next];
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    function uncomplete(i) { marks[i].at = 0; at = i; render(); }
    function go(i) { at = Math.max(0, Math.min(items.length - 1, i)); render(); els[at].scrollIntoView({ behavior: "smooth", block: "start" }); }

    prevBtn.addEventListener("click", () => go(at - 1));
    nextBtn.addEventListener("click", () => { if (!marks[at].at && nextTube()) return; if (!marks[at].at) complete(at); else go(at + 1); });

    function addNote(text) {
      marks[at].notes.push({ at: Date.now(), text });
      const li = h("li", null, hhmm(new Date()) + " " + text);
      els[at]._notes.appendChild(li);
    }
    timerBadge.addEventListener("click", () => { if (XK.benchTimerUi) XK.benchTimerUi.open(); });

    // ---- slide-over Quick Calc: C1V1, molarity and rpm/g without leaving the run ----
    const calc = buildCalc();
    overlay.appendChild(calc.el);
    calcBtn.addEventListener("click", () => { const on = calc.el.classList.toggle("is-open"); calcBtn.setAttribute("aria-expanded", String(on)); calc.el.setAttribute("aria-hidden", String(!on)); if (on) calc.focus(); });
    function buildCalc() {
      const Q = XK.quickCalc;
      const el = h("aside", { class: "bench-calc", "aria-label": "Quick Calc", "aria-hidden": "true" });
      if (!Q) return { el, focus() {} };
      const field = (label, ph, val) => { const inp = h("input", { type: "text", inputmode: "decimal", placeholder: ph || "", value: val || "", autocomplete: "off", "aria-label": label }); return { inp, wrap: h("label", { class: "bench-calc-f" }, h("span", null, label), inp) }; };
      const tabs = [
        { id: "c1v1", label: "C1V1", fields: [["C1 (stock)", "", ""], ["C2 (target)", "", ""], ["V2 (\u00b5L)", "", "100"]],
          run: (v) => { const r = Q.c1v1({ c1: v[0], c2: v[1], v2: v[2] }); if (!r.error) { r.tube = { name: "Stock V1", value: r.v1, unit: "\u00b5L" }; } return r; } },
        { id: "mol", label: "Molarity", fields: [["MW (g/mol)", "", ""], ["Volume (mL)", "", "100"], ["Target (M)", "", ""], ["or mass (g)", "", ""]],
          run: (v) => { const r = Q.molarity({ mw: v[0], volumeL: parseFloat(v[1]) / 1000, molar: v[2], massG: v[3] }); if (!r.error) r.tube = r.massG ? { name: "Mass to weigh", value: r.massG, unit: "g" } : { name: "Molarity", value: r.molar, unit: "M" }; return r; } },
        { id: "g", label: "rpm / \u00d7 g", fields: [["Rotor radius (cm)", "", ""], ["rpm", "", ""], ["or \u00d7 g", "", ""]],
          run: (v) => { const r = v[1] ? Q.rcf(v[1], v[0]) : Q.rpm(v[2], v[0]); if (!r.error) r.tube = r.g ? { name: "RCF", value: r.g, unit: "\u00d7 g" } : { name: "Speed", value: r.rpm, unit: "rpm" }; return r; } },
      ];
      const head = h("div", { class: "bench-calc-head" }, h("b", null, "Quick Calc"));
      const tabRow = h("div", { class: "bench-calc-tabs", role: "tablist" });
      const pane = h("div", { class: "bench-calc-pane" });
      const out = h("p", { class: "bench-calc-out", role: "status" }, "");
      const pushTube = h("button", { type: "button", class: "bench-nav" }, "Push to Active Tube");
      const pushStep = h("button", { type: "button", class: "bench-nav" }, "Push to Current Step");
      let cur = null, last = null, inputs = [];
      function show(t) {
        cur = t; last = null; pane.textContent = ""; out.textContent = ""; inputs = [];
        tabRow.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.id === t.id)));
        t.fields.forEach((f) => { const fld = field(f[0], f[1], f[2]); fld.inp.addEventListener("input", compute); inputs.push(fld.inp); pane.appendChild(fld.wrap); });
      }
      function compute() {
        const r = cur.run(inputs.map((i) => i.value));
        last = r.error ? null : r;
        out.textContent = r.error || r.text;
        pushTube.disabled = pushStep.disabled = !last;
      }
      tabs.forEach((t) => { const b = h("button", { type: "button", role: "tab", class: "bench-calc-tab", "data-id": t.id }, t.label); b.addEventListener("click", () => { show(t); compute(); }); tabRow.appendChild(b); });
      pushTube.addEventListener("click", () => { if (!last || !last.tube || !XK.tubes) return; const res = XK.tubes.add(Object.assign({ toolId: "protocol-builder" }, last.tube)); out.textContent = res.ok ? "Saved to Active Tubes: " + last.tube.name + " " + last.tube.value + " " + last.tube.unit : res.error; });
      pushStep.addEventListener("click", () => { if (!last) return; addNote("Quick Calc: " + last.text); status.textContent = "Added to step " + (at + 1) + "."; out.textContent = "Added to step " + (at + 1) + "."; });
      el.append(head, tabRow, pane, out, h("div", { class: "bench-calc-acts" }, pushTube, pushStep));
      show(tabs[0]); compute();
      return { el, focus() { const f = el.querySelector("input"); if (f) f.focus(); } };
    }

    function requestExit() {
      const active = done().some(Boolean) && !done().every(Boolean) || runningTimers() > 0;
      if (!active) { close(); return; }
      guard.hidden = false;
      guard.querySelector(".bench-stay").focus();
    }
    guard.querySelector(".bench-stay").addEventListener("click", () => { guard.hidden = true; exitBtn.focus(); });
    guard.querySelector(".bench-leave").addEventListener("click", close);
    exitBtn.addEventListener("click", (e) => { e.stopPropagation(); requestExit(); });

    function onKey(e) {
      if (e.key === "Escape") { e.preventDefault(); if (calc.el.classList.contains("is-open")) { calcBtn.click(); } else if (!guard.hidden) { guard.hidden = true; } else requestExit(); }
      else if (e.key === "Enter" && document.activeElement === document.body) { e.preventDefault(); if (!marks[at].at) complete(at); }
    }

    async function lock() {
      // Gloves and a dark screen is the worst combination there is: a tap to wake costs a glove.
      try { if (navigator.wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); awake.hidden = false; } } catch (e) { /* denied or unsupported */ }
    }
    const relock = () => { if (document.visibilityState === "visible" && !wakeLock) lock(); };

    function close() {
      timers.forEach((stop) => stop());
      clearInterval(tick);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", relock);
      if (wakeLock) { try { wakeLock.release(); } catch (e) { /* already gone */ } wakeLock = null; }
      overlay.remove();
      document.body.classList.remove("bench-open", "bench-mode");
      open = null;
    }

    document.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", relock);
    document.body.appendChild(overlay);
    document.body.classList.add("bench-open", "bench-mode");
    lock();
    render();
    tick = setInterval(stamps, 15000);
    els[0].focus({ preventScroll: true });
    open = { close, el: overlay, items, marks };
    return open;
  }

  /** The pill under a result, for the tools whose answer is a protocol. */
  function button(result, opts) {
    const o = opts || {};
    if (o.toolId && !TOOLS.includes(o.toolId)) return null;
    const list = steps(result);
    if (list.length < 2) return null;                  // one line is not a protocol
    const b = XK.ui.h("button", { type: "button", class: "pill-btn bench-start",
      title: "Full screen, one step at a time, for the bench" }, "Start Bench Mode");
    b.addEventListener("click", () => start(list, { title: o.title }));
    return b;
  }

  XK.benchMode = { TOOLS, TAGS, steps, parseTimer, ago, hhmm, mmss, markBits, runText, clock, start, button, beep, muted, setMuted, isOpen: () => !!open };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.benchMode;
})(typeof globalThis !== "undefined" ? globalThis : this);
