/* Several bench timers at once: incubations, spins, washes and stains. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  // Two rows that combine, rather than fixed pairs: any step with any time is two taps.
  const STEPS = [["Spin", "blue"], ["Incubate", "orange"], ["Wash", "teal"], ["Block", "purple"],
    ["Digest", "green"], ["Ligation", "indigo"], ["Heat kill", "red"], ["Stain", "pink"]];
  const TIMES = [1, 3, 5, 10, 15, 30, 60, 120];
  const timeLabel = (m) => (m < 60 ? m + " min" : (m / 60) + " h");
  const fmt = (s) => {
    s = Math.max(0, Math.round(s));
    const h2 = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return (h2 ? h2 + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(sec).padStart(2, "0");
  };

  XK.registerTool({
    id: "timers", title: "Bench timers", symbol: "Ti", category: "Solutions & Cell Culture",
    remember: false,
    summary: "Run several named countdowns at once for incubations, spins and washes.",
    keywords: "timer countdown stopwatch incubation alarm multiple parallel bench reminder minutes",
    render(root) {
      // Timers survive a reload: each stores the time it should end.
      const store = XK.store("timers", { list: [] });
      const st = store.data;
      if (!Array.isArray(st.list)) st.list = [];
      let audioCtx = null;
      const prefs = XK.prefs || { get: (k, d) => d, set() {} };
      const muted = () => prefs.get("timerMuted", false) === true;

      /**
       * Open the audio output while a click is still being handled.
       *
       * Chrome and Safari create an AudioContext in the "suspended" state unless it is made during a
       * user gesture, and resume() from a setInterval is ignored. A timer started by a click is
       * therefore the moment to open it: the context stays open for the countdown, and the alarm an
       * hour later is allowed to sound. This has to run synchronously inside the click handler - an
       * await before it and the gesture is spent.
       */
      function unlockAudio() {
        try {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          if (!Ctx) return;
          audioCtx = audioCtx || new Ctx();
          if (audioCtx.state === "suspended") audioCtx.resume();
        } catch (e) { /* no audio on this device: the toast and the notification still arrive */ }
      }

      const list = h("div", { class: "timer-list" });
      const nameIn = h("input", { type: "text", placeholder: "What are you timing?", "aria-label": "Timer name" });
      const minIn = h("input", { type: "text", inputmode: "decimal", value: "5", "aria-label": "Minutes", class: "num-sm" });

      /**
       * Three soft two-note chimes, built on the spot.
       *
       * A rising pair (A5 to D6) reads as "finished" rather than as an alert, and three of them is
       * enough to hear across a bay without being the fire alarm. Nothing is downloaded.
       */
      function beep(force) {
        if (muted() && !force) return;
        unlockAudio();
        if (!audioCtx) return;
        try {
          const start = audioCtx.currentTime + 0.02;
          for (let i = 0; i < 3; i++) {
            [880, 1175].forEach((freq, n) => {
              const o = audioCtx.createOscillator(), g = audioCtx.createGain();
              o.type = "sine";
              o.frequency.setValueAtTime(freq, 0);
              const t0 = start + i * 0.72 + n * 0.22;
              g.gain.setValueAtTime(0.0001, t0);
              g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02);
              g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.26);
              o.connect(g); g.connect(audioCtx.destination);
              o.start(t0); o.stop(t0 + 0.3);
            });
          }
        } catch (e) { /* the toast and the notification still arrive */ }
      }

      /**
       * Flash the tab title while something is waiting to be acknowledged.
       *
       * The tab is usually in the background when a timer ends - that is the point of a timer - and
       * a flashing title is what is visible from across the room.
       */
      let flashTimer = null, pageTitle = document.title;
      function syncFlash() {
        const ringing = st.list.some((t) => t.done);
        if (ringing && !flashTimer) {
          pageTitle = document.title.indexOf("Timer done") === -1 ? document.title : pageTitle;
          let on = false;
          flashTimer = setInterval(() => {
            on = !on;
            document.title = on ? "\u23f0 Timer done!" : pageTitle;
          }, 900);
        } else if (!ringing && flashTimer) {
          clearInterval(flashTimer); flashTimer = null;
          document.title = pageTitle;
        }
      }
      function notify(t) {
        XK.toast(t.name + " is done");
        if ("Notification" in window && Notification.permission === "granted") {
          try { new Notification("Xook timer", { body: t.name + " is done", tag: "xk-" + t.id }); } catch (e) { /* ignore */ }
        }
      }

      function addTimer(name, seconds) {
        if (!(seconds > 0)) { XK.toast("Enter how many minutes"); return; }
        st.list.push({ id: Date.now() + "-" + Math.random().toString(36).slice(2, 6), name: name || "Timer",
          total: seconds, endsAt: Date.now() + seconds * 1000, paused: false, left: seconds, done: false });
        store.touch(); render();
        if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
      }
      const remaining = (t) => (t.paused ? t.left : (t.endsAt - Date.now()) / 1000);

      function render() {
        list.innerHTML = "";
        if (!st.list.length) { list.appendChild(h("p", { class: "muted" }, "No timers running. Pick a step and a time, or type your own.")); return; }
        for (const t of st.list) {
          const left = remaining(t);
          const pct = Math.max(0, Math.min(100, (left / t.total) * 100));
          const card = h("div", { class: "timer" + (left <= 0 ? " is-done" : "") + (t.paused ? " is-paused" : "") },
            h("div", { class: "timer-bar", style: `width:${pct}%` }),
            h("div", { class: "timer-body" },
              h("div", { class: "timer-text" }, h("strong", { class: "timer-left" }, left <= 0 ? "Done" : fmt(left)), h("span", { class: "timer-name" }, t.name)),
              h("div", { class: "row-inline tight" },
                left > 0 ? h("button", { type: "button", class: "btn", onclick: () => {
                  if (t.paused) { t.endsAt = Date.now() + t.left * 1000; t.paused = false; }
                  else { t.left = remaining(t); t.paused = true; }
                  store.touch(); render();
                } }, t.paused ? "Resume" : "Pause") : h("button", { type: "button", class: "btn", onclick: () => {
                  unlockAudio();
                  t.endsAt = Date.now() + t.total * 1000; t.paused = false; t.done = false;
                  store.touch(); render(); syncFlash();
                } }, "Again"),
                h("button", { type: "button", class: "btn btn-danger", onclick: () => { st.list.splice(st.list.indexOf(t), 1); store.touch(); render(); syncFlash(); } }, "Remove"))));
          list.appendChild(card);
        }
      }

      function tick() {
        let changed = false;
        for (const t of st.list) {
          if (t.paused || t.done) continue;
          if (remaining(t) <= 0) { t.done = true; changed = true; notify(t); }
        }
        // One alarm for the round, even when two timers end in the same quarter second.
        if (changed) { beep(); syncFlash(); }
        if (changed) store.touch();
        // Update the numbers without rebuilding the DOM.
        const cards = list.querySelectorAll(".timer");
        st.list.forEach((t, i) => {
          const card = cards[i]; if (!card) return;
          const left = remaining(t);
          card.classList.toggle("is-done", left <= 0);
          card.querySelector(".timer-left").textContent = left <= 0 ? "Done" : fmt(left);
          card.querySelector(".timer-bar").style.width = Math.max(0, Math.min(100, (left / t.total) * 100)) + "%";
        });
        if (changed) { render(); syncFlash(); }
      }
      const interval = setInterval(tick, 250);
      // Stop the clock when the tool page is replaced.
      new MutationObserver((muts, obs) => {
        if (!document.body.contains(list)) {
          clearInterval(interval);
          if (flashTimer) { clearInterval(flashTimer); flashTimer = null; document.title = pageTitle; }
          obs.disconnect();
        }
      }).observe(document.body, { childList: true, subtree: true });

      // ---- pick a step, pick a time ----
      const startBtn = h("button", { type: "button", class: "btn btn-primary" }, "Start");
      const COLOURS = ["blue", "orange", "teal", "purple", "green", "indigo", "red", "pink", "gray"];
      const paint = (el, colour) => {
        for (const c of COLOURS) el.classList.toggle("t-" + c, c === colour);
      };
      const stepChips = STEPS.map(([name, colour]) => {
        const b = h("button", { type: "button", class: "chip tint", title: name }, name);
        paint(b, colour);
        b.addEventListener("click", () => { nameIn.value = nameIn.value.trim() === name ? "" : name; sync(); });
        return b;
      });
      const timeChips = TIMES.map((m) => {
        const b = h("button", { type: "button", class: "chip num tint" }, timeLabel(m));
        paint(b, "gray");
        b.addEventListener("click", () => { minIn.value = String(m); sync(); });
        return b;
      });

      /** Keep the chips and the Start button showing what is actually in the two fields. */
      function sync() {
        const name = nameIn.value.trim(), mins = parseFloat(minIn.value) || 0;
        const step = STEPS.find((p) => p[0].toLowerCase() === name.toLowerCase());
        stepChips.forEach((b, i) => b.classList.toggle("is-on", STEPS[i] === step));
        // The times take the colour of the chosen step, so "Incubate" and "30 min" read as one thing.
        timeChips.forEach((b, i) => { paint(b, step ? step[1] : "gray"); b.classList.toggle("is-on", TIMES[i] === mins); });
        startBtn.textContent = mins > 0 ? "Start " + (name ? name + " " : "") + fmt(mins * 60) : "Start";
        startBtn.disabled = !(mins > 0);
      }
      function startFromFields() {
        unlockAudio();                           // while the click is still being handled
        addTimer(nameIn.value.trim(), (parseFloat(minIn.value) || 0) * 60);
        sync();                                  // the step and time stay put, so a repeat is one tap
      }
      startBtn.addEventListener("click", startFromFields);
      for (const el of [nameIn, minIn]) {
        el.addEventListener("input", sync);
        el.addEventListener("keydown", (e) => { if (e.key === "Enter") startFromFields(); });
      }

      // Check the volume before the experiment, not after a thirty minute incubation has gone silent.
      const testBtn = h("button", { type: "button", class: "pill-btn" }, "Test sound");
      testBtn.addEventListener("click", () => { unlockAudio(); beep(true); });
      const muteBtn = h("button", { type: "button", class: "pill-btn" });
      const syncMute = () => {
        muteBtn.textContent = muted() ? "Sound off" : "Sound on";
        muteBtn.setAttribute("aria-pressed", muted() ? "true" : "false");
        muteBtn.classList.toggle("is-off", muted());
        testBtn.disabled = muted();
      };
      muteBtn.addEventListener("click", () => { prefs.set("timerMuted", !muted()); unlockAudio(); syncMute(); });
      syncMute();

      root.appendChild(h("div", { class: "card" },
        h("div", { class: "timer-sound" }, testBtn, muteBtn),
        h("div", { class: "timer-new" }, nameIn,
          h("div", { class: "input-group has-unit" }, minIn, h("span", { class: "unit-tag" }, "min")), startBtn),
        h("div", { class: "chip-row", role: "group", "aria-label": "Step" }, stepChips),
        h("div", { class: "chip-row", role: "group", "aria-label": "How long" }, timeChips),
        list));
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "About these timers"),
        h("div", { class: "method-body", html:
          "<p>Timers keep running if you reload the page or open another tool, because each one stores the time it should finish. " +
          "They sound a beep and, if you allow notifications, show one when they are done.</p>" +
          "<p>Your browser may slow background tabs, so a timer in a hidden tab can ring a little late. For a step where seconds matter, keep the tab visible or use a hardware timer.</p>" })));
      sync();
      render();
    },
  });
})(window.XK);
