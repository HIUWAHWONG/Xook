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

  // ---------- voice commands, elapsed time and the run summary (pure helpers) ----------
  const WORD_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60 };
  const numberOf = (t) => (/^\d+(?:\.\d+)?$/.test(t) ? parseFloat(t) : WORD_NUM[t] || null);
  /**
   * What a spoken phrase means: {type: "timer", seconds}, {type: "next"}, {type: "prev"}, {type: "check"} or {type: "note", text}.
   * "timer 5 minutes", "set 30 min timer" and "5 minute timer" all start a timer; anything else is kept as a note.
   */
  function parseCommand(text) {
    const raw = String(text || "").trim();
    const t = raw.toLowerCase().replace(/[.,!?]/g, "").replace(/\s+/g, " ");
    if (!t) return null;
    if (/^(next|next step|go next|forward)$/.test(t)) return { type: "next" };
    if (/^(previous|previous step|go back|back|last step)$/.test(t)) return { type: "prev" };
    if (/^(check|check it|check off|done|complete|step done|mark done)$/.test(t)) return { type: "check" };
    const m = t.match(/^(?:set |start |begin )?(?:a |the )?(?:timer|countdown)(?: for)? (\S+) ?(seconds?|secs?|minutes?|mins?|hours?|hrs?)$/)
      || t.match(/^(?:set |start |begin )?(?:a |an )?(\S+) ?(seconds?|secs?|minutes?|mins?|hours?|hrs?) (?:timer|countdown)$/);
    if (m) {
      const n = numberOf(m[1]);
      const unit = UNIT_SECONDS[m[2].replace(/s$/, "")] || UNIT_SECONDS[m[2]];
      if (n && unit && n * unit <= 24 * 3600) return { type: "timer", seconds: Math.round(n * unit) };
    }
    return { type: "note", text: raw };
  }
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
  /** The run as plain text: every step with its completion time, tags and notes. */
  function runText(title, items, marks) {
    const lines = [(title || "Bench run") + " - " + marks.filter((m) => m && m.at).length + " of " + items.length + " steps completed"];
    items.forEach((it, i) => {
      const m = marks[i] || {};
      const bits = [m.at ? hhmm(new Date(m.at)) : "not done"];
      if (m.tags && m.tags.length) bits.push(m.tags.join(", "));
      (m.notes || []).forEach((n) => bits.push("note " + hhmm(new Date(n.at)) + ": " + n.text));
      lines.push((i + 1) + ". " + it.text + " [" + bits.join("; ") + "]");
    });
    return lines.join("\n");
  }

  // ---------- the overlay ----------
  let open = null;
  const SVG = (inner) => '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + "</svg>";
  const ICON_SUN = SVG('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>');
  const ICON_MOON = SVG('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>');
  const ICON_MIC = SVG('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>');
  const ICON_CLOCK = SVG('<circle cx="12" cy="13" r="7"/><path d="M12 13V9M9.5 3h5"/>');
  const speechCtor = () => root.SpeechRecognition || root.webkitSpeechRecognition || null;

  function start(list, opts) {
    const h = XK.ui.h;
    const o = opts || {};
    const items = (list || []).filter((s) => s && s.text);
    if (!items.length) return null;
    if (open) open.close();

    let at = 0;                       // the step being worked on
    const marks = items.map(() => ({ at: 0, tags: [], notes: [] }));   // completion time, quick tags, notes per step
    const done = () => marks.map((m) => !!m.at);
    let wakeLock = null;
    let recog = null, listening = false;
    let tick = null;
    const timers = [];                // one countdown per card, cleared on close
    const prefs = () => XK.prefs || { get: (k, d) => d, set() {} };
    const dark = () => prefs().get("benchDark", false) === true;

    // ---- top HUD bar ----
    const exitBtn = h("button", { type: "button", class: "bench-exit" }, "Exit Bench Mode");
    const counter = h("span", { class: "bench-count" });
    const awake = h("span", { class: "bench-awake", hidden: true, title: "The screen will not dim while Bench Mode is open" }, h("i", { "aria-hidden": "true" }), "Screen Awake");
    const themeBtn = h("button", { type: "button", class: "bench-icon", "aria-label": "Anti-glare theme" });
    const muteBtn = h("button", { type: "button", class: "bench-icon", "aria-label": "Sound" });
    const timerBadge = h("button", { type: "button", class: "bench-timerbadge", hidden: true, "aria-label": "Open the bench timer" }, h("span", { html: ICON_CLOCK }), h("b", null, "0:00"));
    const barFill = h("i", { class: "bench-bar-fill" });
    const guard = h("div", { class: "bench-guard", hidden: true, role: "alertdialog", "aria-label": "Leave Bench Mode?" },
      h("span", null, "Leave Bench Mode? Check-offs and running timers on this screen will be lost."),
      h("span", { class: "bench-guard-acts" }, h("button", { type: "button", class: "bench-undo bench-stay" }, "Stay"), h("button", { type: "button", class: "bench-undo bench-leave" }, "Leave")));
    const cards = h("div", { class: "bench-cards" });
    const status = h("p", { class: "bench-sub", role: "status" }, "Tap a step to check it off. Tap a finished step to undo.");
    const prevBtn = h("button", { type: "button", class: "bench-nav bench-prev" }, "\u2190 Prev");
    const micBtn = h("button", { type: "button", class: "bench-nav bench-mic", hidden: !speechCtor(), "aria-pressed": "false",
      title: "Voice note or command. Your browser may send the audio to its speech service.", "aria-label": "Voice note or command" }, h("span", { html: ICON_MIC }), h("span", null, "Voice"));
    const nextBtn = h("button", { type: "button", class: "bench-nav bench-next bench-primary" }, "Complete & Next \u2192");
    const overlay = h("div", { class: "bench-overlay" + (dark() ? " is-dark" : ""), role: "dialog", "aria-modal": "true", "aria-label": "Bench Mode" },
      h("header", { class: "bench-head" },
        h("div", { class: "bench-hud" }, exitBtn, h("b", { class: "bench-sheet-title", title: o.title || "Bench Mode" }, o.title || "Bench Mode"), counter),
        h("div", { class: "bench-head-acts" }, timerBadge, awake, themeBtn, muteBtn),
        h("div", { class: "bench-bar" }, barFill), status, guard),
      cards,
      h("footer", { class: "bench-foot" }, prevBtn, micBtn, nextBtn));

    const syncMute = () => {
      muteBtn.innerHTML = muted() ? SPEAKER_OFF : SPEAKER_ON;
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
      const body = step.volume > 0
        ? h("div", { class: "bench-strip" }, h("b", { class: "bench-vol" }, fmtUl(step.volume)), h("span", { class: "bench-name" }, step.reagent || step.text))
        : h("div", { class: "bench-text" }, step.text);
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
        h("div", { class: "bench-step-n" }, "Step " + (i + 1)), body, stamp, noteList, tagRow, tickEl);
      if (step.seconds) card.appendChild(timerFor(step.seconds, card));
      // The whole card is the target: a knuckle through a glove cannot aim at a checkbox.
      const hit = () => { if (!marks[i].at) complete(i); else uncomplete(i); };
      card.addEventListener("click", hit);
      card.addEventListener("keydown", (e) => { if (e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); hit(); } });
      cards.appendChild(card);
      card._stamp = stamp; card._notes = noteList;
      return card;
    });
    const summary = h("section", { class: "bench-summary", hidden: true });
    cards.appendChild(summary);

    function fmtUl(v) { return (Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : String(Math.round(v * 100) / 100)) + " \u00b5L"; }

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
      btn._running = () => !!id;
      return btn;
    }
    const runningTimers = () => Array.from(cards.querySelectorAll(".bench-timer.is-running")).length;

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
      nextBtn.textContent = n === items.length ? "Finished" : at === items.length - 1 && !d[at] ? "Complete & Finish" : "Complete & Next \u2192";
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
          inputs: [{ label: "Steps completed", value: items.length + " of " + items.length }],
          result: { label: "Run completed", value: hhmm(new Date(Math.max.apply(null, marks.map((m) => m.at)))) },
          rows: items.map((it, i) => [String(i + 1) + ". " + it.text, [hhmm(new Date(marks[i].at))].concat(marks[i].tags, marks[i].notes.map((n) => n.text)).join("; ")]) });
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

    function complete(i) {
      marks[i].at = Date.now();
      beep("step");
      const next = marks.findIndex((m) => !m.at);
      at = next === -1 ? items.length - 1 : next;
      render();
      const target = next === -1 ? summary : els[next];
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    function uncomplete(i) { marks[i].at = 0; at = i; render(); }
    function go(i) { at = Math.max(0, Math.min(items.length - 1, i)); render(); els[at].scrollIntoView({ behavior: "smooth", block: "center" }); }

    prevBtn.addEventListener("click", () => go(at - 1));
    nextBtn.addEventListener("click", () => { if (!marks[at].at) complete(at); else go(at + 1); });

    function addNote(text) {
      marks[at].notes.push({ at: Date.now(), text });
      const li = h("li", null, hhmm(new Date()) + " " + text);
      els[at]._notes.appendChild(li);
    }
    function runCommand(cmd) {
      if (!cmd) return;
      if (cmd.type === "next") go(at + 1);
      else if (cmd.type === "prev") go(at - 1);
      else if (cmd.type === "check") { if (!marks[at].at) complete(at); }
      else if (cmd.type === "timer") {
        const ui = XK.benchTimerUi;
        if (ui) { ui.begin("Step " + (at + 1), cmd.seconds); status.textContent = "Timer started: " + clock(cmd.seconds) + "."; stamps(); }
      } else if (cmd.type === "note") { addNote(cmd.text); status.textContent = "Note added to step " + (at + 1) + "."; }
    }
    function toggleVoice() {
      const Ctor = speechCtor();
      if (!Ctor) return;
      if (listening && recog) { try { recog.stop(); } catch (e) { /* already stopped */ } return; }
      try {
        recog = new Ctor();
        recog.lang = (root.navigator && root.navigator.language) || "en-US";
        recog.interimResults = false; recog.maxAlternatives = 1;
        recog.onresult = (ev) => { const r = ev.results && ev.results[0] && ev.results[0][0]; if (r) { status.textContent = "Heard: " + r.transcript; runCommand(parseCommand(r.transcript)); } };
        recog.onerror = (ev) => {
          status.textContent = ev && (ev.error === "not-allowed" || ev.error === "service-not-allowed") ? "Microphone access was not allowed." : "Voice input stopped.";
          if (ev && (ev.error === "not-allowed" || ev.error === "service-not-allowed")) micBtn.hidden = true;
        };
        recog.onend = () => { listening = false; micBtn.setAttribute("aria-pressed", "false"); micBtn.classList.remove("is-live"); };
        recog.start(); listening = true;
        micBtn.setAttribute("aria-pressed", "true"); micBtn.classList.add("is-live"); status.textContent = "Listening: say a note, \u201cnext step\u201d, \u201ccheck\u201d or \u201ctimer 5 minutes\u201d.";
      } catch (e) { listening = false; status.textContent = "Voice input is not available here."; micBtn.hidden = true; }
    }
    micBtn.addEventListener("click", toggleVoice);
    timerBadge.addEventListener("click", () => { if (XK.benchTimerUi) XK.benchTimerUi.open(); });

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
      if (e.key === "Escape") { e.preventDefault(); if (!guard.hidden) { guard.hidden = true; } else requestExit(); }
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
      if (recog && listening) { try { recog.abort(); } catch (e) { /* already stopped */ } }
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
    open = { close, el: overlay, items, marks, runCommand };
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

  XK.benchMode = { TOOLS, TAGS, steps, parseTimer, parseCommand, ago, hhmm, runText, clock, start, button, beep, muted, setMuted, isOpen: () => !!open };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.benchMode;
})(typeof globalThis !== "undefined" ? globalThis : this);
