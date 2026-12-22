/*
 * Xook - Quick Guide content and first-visit memory for the Bench Log and Tubes panels.
 *
 * The guide card opens by itself the first time a panel is opened on a device, then stays out of
 * the way: the "? Quick Guide" pill brings it back any time. Whether it has been seen is kept in
 * localStorage under xk.help.<id>; a blocked or full store never throws, the guide just shows again.
 *
 * No DOM access: app.js builds the card from this data. Text uses **bold** markers (see segments()).
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const PREFIX = "xk.help.";

  const GUIDES = {
    benchlog: {
      heading: "Welcome to Bench Log \u2014 Your Digital Bench Scratchpad",
      intro: "Never lose a dilution volume or concentration written on a paper towel again. Bench Log quietly keeps track of your daily lab calculations.",
      steps: [
        { title: "Save in one click", text: "See a **+ Log** button next to any calculation result? Click it to save the formula, inputs, and result with a timestamp." },
        { title: "Browse 7 days of work", text: "Switch date tabs at the top to review up to **7 days** of recent records (up to 50 entries per day)." },
        { title: "Copy straight to your ELN", text: "Done for the day? Click **Copy for ELN** to copy clean Markdown ready to paste into Benchling or any electronic lab notebook." },
        { title: "Pair with Tube", text: "Keep your calculated recipes in **Bench Log** while organizing and labeling the physical tubes in **Tube** \u2014 everything stays locally on your device." },
      ],
    },
    tube: {
      heading: "Quick Guide to Tubes \u2014 No More Mystery Tubes",
      intro: "Keep track of the tubes in your ice bucket, rack, or freezer, print clean labels, and hand off sample setups to labmates in seconds.",
      steps: [
        { title: "Label & organize your tubes", text: "Enter sample names, concentrations, dates, or rack positions to map out every tube at your bench." },
        { title: "Print labels & QR codes", text: "Generate crisp tube labels and scannable QR codes so anyone in the lab can identify samples at a glance." },
        { title: "Share a rack in one link", text: "Click **Share with values** to generate an instant URL pre-filled with your tubes \u2014 great for sharing sample layouts with teammates." },
        { title: "Works hand-in-hand with Bench Log", text: "Calculate your dilutions first, hit **+ Log** to save the numbers in **Bench Log**, then map and label the tubes right here." },
      ],
    },
  };

  function store() {
    try { return typeof localStorage !== "undefined" && localStorage !== null ? localStorage : null; } catch (e) { return null; }
  }
  /** True once the guide for `id` has been dismissed (or opened and closed) on this device. */
  function seen(id, st) {
    st = st || store();
    try { return !!st && st.getItem(PREFIX + id) === "1"; } catch (e) { return false; }
  }
  function markSeen(id, st) {
    st = st || store();
    try { if (st) st.setItem(PREFIX + id, "1"); } catch (e) { /* storage blocked: the guide simply shows again next time */ }
  }
  /** Split "a **b** c" into [{t:"a "},{t:"b",b:true},{t:" c"}] so the DOM can be built without innerHTML. */
  function segments(text) {
    return String(text).split("**").map((t, i) => ({ t, b: i % 2 === 1 })).filter((s) => s.t);
  }

  XK.quickGuide = { PREFIX, GUIDES, seen, markSeen, segments };
})(typeof globalThis !== "undefined" ? globalThis : this);
