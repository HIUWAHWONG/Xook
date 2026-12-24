/* Manual tally counter: two channels, counted by hand at the microscope. */
(function (XK) {
  "use strict";
  const { h, layout, compute } = XK.ui;
  const U = XK.units;

  XK.registerTool({
    id: "tally-counter", title: "Tally counter", symbol: "Ta", category: "Solutions & Cell Culture",
    summary: "Two-channel click counter for cells or colonies, with viability and an undo.",
    keywords: "tally counter clicker hand count colonies live dead viability haemocytometer hemocytometer",
    render(root) {
      // One array of events, not two numbers: undo is then a single pop, and nobody has to think
      // about which counter a mistaken click went to.
      const log = [];
      let beep = false, audio = null;

      /**
       * A short click, made rather than loaded.
       *
       * Counting down a microscope means eyes on the eyepiece, not on the screen, so the only
       * confirmation a click happened is a sound. It is off until asked for: a tool that makes a
       * noise the first time you press a key in a shared lab is a tool people close.
       */
      function click(channel) {
        if (!beep) return;
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          audio = audio || new AC();
          if (audio.state === "suspended") audio.resume();
          const osc = audio.createOscillator(), gain = audio.createGain();
          osc.frequency.value = channel === "a" ? 880 : 620;
          gain.gain.value = 0.05;
          osc.connect(gain); gain.connect(audio.destination);
          const t = audio.currentTime;
          gain.gain.setValueAtTime(0.05, t);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
          osc.start(t); osc.stop(t + 0.06);
        } catch (e) { /* no audio here: counting still works */ }
      }

      const add = (channel) => { log.push(channel); click(channel); run(); };
      const undo = () => { log.pop(); run(); };
      const reset = () => { log.length = 0; run(); };

      const bigBtn = (label, sub, channel, cls) => {
        const b = h("button", { type: "button", class: "tally-btn " + cls },
          h("b", null, label), h("span", null, sub));
        b.addEventListener("click", () => add(channel));
        return b;
      };
      const btnA = bigBtn("A", "Live / total · Space or 1", "a", "tally-a");
      const btnB = bigBtn("B", "Dead / other · 2", "b", "tally-b");

      const smallBtn = (label, fn) => {
        const b = h("button", { type: "button", class: "btn" }, label);
        b.addEventListener("click", fn);
        return b;
      };
      const sound = h("input", { type: "checkbox" });
      sound.addEventListener("change", () => { beep = sound.checked; });

      /**
       * The keys are the point of the tool, so they are bound on the document - but only while this
       * tool is on screen, and never while something is being typed into.
       *
       * The listener removes itself once the tool's own element has left the page, which is how the
       * shell replaces a view: there is no teardown hook to hang this on.
       */
      function onKey(e) {
        if (!root.isConnected) { document.removeEventListener("keydown", onKey); return; }
        const el = document.activeElement, tag = el && el.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el && el.isContentEditable)) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const k = e.key;
        if (k === " " || k === "1") { e.preventDefault(); add("a"); }
        else if (k === "2") { e.preventDefault(); add("b"); }
        else if (k === "u" || k === "U" || k === "Backspace") { e.preventDefault(); undo(); }
        else if (k === "r" || k === "R") { e.preventDefault(); reset(); }
      }
      document.addEventListener("keydown", onKey);

      const result = layout(root, {
        inputs: [
          h("p", { class: "lead" }, "Click, or use the keyboard: Space or 1 for A, 2 for B, U to undo, R to reset."),
          h("div", { class: "tally-pad" }, btnA, btnB),
          h("p", { class: "tally-actions" }, smallBtn("Undo (U)", undo), smallBtn("Reset (R)", reset),
            h("label", { class: "fig-check" }, sound, h("span", null, "Click sound"))),
        ],
        method: "<p>Channel A is whatever you are counting; channel B is the second population — dead cells with " +
          "trypan blue, or colonies of a different morphology.</p><p><b>Viability = A ÷ (A + B) × 100%</b>. " +
          "Nothing is counted for you: these are your clicks, kept in this browser.</p>",
      });

      function run() {
        compute(result, () => {
          const a = log.filter((x) => x === "a").length, b = log.length - a;
          btnA.firstChild.textContent = "A · " + a;
          btnB.firstChild.textContent = "B · " + b;
          if (!log.length) return { empty: "Start clicking, or press Space." };
          const total = a + b;
          const pct = (a / total) * 100;
          return {
            primary: { label: "Channel A", value: String(a) },
            rows: [["Channel B", String(b)], ["Total", String(total)],
              ["A of total", U.fmt(pct, 3) + " %"], ["B of total", U.fmt(100 - pct, 3) + " %"]],
            formula: "A / (A + B) = " + a + " / " + total + " = " + U.fmt(pct, 3) + "%",
            alerts: [
              // The same counting window as a haemocytometer: too few and the proportion is noise.
              total < 20 ? "Only " + total + " counted. A proportion from fewer than about 20 events carries an error "
                + "of several per cent per event, so treat " + U.fmt(pct, 3) + "% as a rough figure until there are more." : null,
              total >= 20 && Math.min(a, b) === 0 ? "One channel is still at zero after " + total
                + " counts. If that is right the proportion is at a boundary and its error is not symmetric; if it is "
                + "not, check which key is bound to which channel." : null,
            ].filter(Boolean),
          };
        });
      }

      /** Counts are the input to the next step, whether that is seeding or a plate count. */
      function chainNote(a, b) {
        const seed = h("a", { class: "chain-link", href: "#/cells" }, "→ Use in Cell Seeding");
        seed.addEventListener("click", (e) => {
          e.preventDefault();
          XK.handoff.send("cells", { live: { value: String(a) }, dead: { value: String(b) } });
        });
        const cfu = h("a", { class: "chain-link", href: "#/cfu" }, "→ Use in CFU");
        cfu.addEventListener("click", (e) => {
          e.preventDefault();
          XK.handoff.send("cfu", { colonies: { value: String(a) } });
        });
        return h("span", null, seed, cfu);
      }

      run();
    },
  });
})(window.XK);
