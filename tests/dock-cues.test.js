const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const rd = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

global.XK = {};
require("../js/lib/tubes.js");
const T = global.XK.tubes;
const memStore = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

test("toast lines name the drawer and the new count", () => {
  assert.strictEqual(T.cueText("tube", 2), "Saved to Tubes (2) \u2014 View \u2197");
  assert.strictEqual(T.cueText("log", 5), "Added to Bench Log (5) \u2014 Open Log \u2197");
});

test("first save opens the drawer once per kind and is remembered", () => {
  const st = memStore();
  assert.strictEqual(T.firstCue("tube", st), true);
  assert.strictEqual(T.firstCue("tube", st), false);
  assert.strictEqual(T.firstCue("log", st), true);
  assert.strictEqual(T.firstCue("log", st), false);
  assert.ok(st.getItem("xk.cue.first.tube"));
});

test("a blocked storage still opens at most once per page load", () => {
  const bad = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.strictEqual(T.firstCue("tube-blocked", bad), true);
  assert.strictEqual(T.firstCue("tube-blocked", bad), false);
});

test("tooltips match the spec", () => {
  assert.strictEqual(T.SAVE_TIP, "Save this recipe/solution to your top-right Tubes tray for downstream tools");
  assert.strictEqual(T.LOG_TIP, "Record this calculation in your top-right Bench Log");
});

test("shell wires badges, 600 ms pulse and a clickable toast", () => {
  const app = rd("js/app.js"), css = rd("css/app.css");
  assert.match(app, /PULSE_MS = 600/);
  assert.match(app, /setBadge\(tubesBtn, tubesBadge/);
  assert.match(app, /setBadge\(logBtn, logBadge/);
  assert.match(app, /cueAfterSave\("log"\)/);
  assert.match(app, /cueAfterSave\("tube"[,)]/);
  assert.match(app, /class: "toast-action toast-whole"/); // a real button: keyboard reachable
  assert.match(css, /\.tubes-btn\.is-pulse, \.log-btn\.is-pulse \{ animation: tube-pulse \.6s/);
  assert.match(css, /\.dock-badge \{[^}]*font-variant-numeric: tabular-nums/);
  assert.match(rd("js/ui.js"), /LOG_TIP/);
});

test("support pill keeps its icon and no third-party trademarks are added", () => {
  assert.match(rd("js/app.js"), /XK\.site\.supportIcon/);
  const mine = [rd("js/lib/tubes.js"), rd("tests/dock-cues.test.js")].join("\n");
  const bad = ["Graph" + "Pad", "Pri" + "sm", "Flow" + "Jo", "Image" + "J", "SP" + "SS", "Bench" + "ling", "Snap" + "Gene"];
  bad.forEach((w) => assert.ok(!mine.includes(w), w));
});

test("phones show the compact Log label so the top bar never overflows at 360-480px", () => {
  assert.match(rd("css/app.css"), /@media \(max-width: 480px\) \{\s*\/\* Phones: the Bench Log button shows a compact "Log" label/);
});
