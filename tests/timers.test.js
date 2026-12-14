/* The bench timer alarm: the one thing about it that a browser test cannot show.
 *
 * Chrome and Safari create an AudioContext suspended unless it is made during a user gesture, and a
 * resume() from a setInterval is ignored - so a timer whose audio is opened when it rings is silent
 * on a real machine. Headless Chromium does not enforce that policy, with or without
 * --autoplay-policy=user-gesture-required, so tests/edges.mjs can only show that an output is opened
 * and running. The ordering that makes it work is pinned here, against the source.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const SRC = fs.readFileSync(path.join(__dirname, "..", "js/tools/timers.js"), "utf8");

test("the audio output is opened inside the click, not when the alarm rings", () => {
  // Start is the gesture that has to open it: a timer may be set an hour before it rings.
  const start = SRC.match(/function startFromFields\(\) \{([\s\S]*?)\n      \}/);
  assert.ok(start, "startFromFields must exist");
  const firstLine = start[1].trim().split("\n")[0];
  assert.match(firstLine, /^unlockAudio\(\);/,
    "unlockAudio() has to be the first thing Start does, and has to be called directly: "
    + "wrapped in a setTimeout, a promise or an await, the gesture is already spent");
  // And it must not be deferred anywhere else either.
  assert.ok(!/setTimeout\(\s*unlockAudio/.test(SRC), "unlockAudio must never be deferred");
  assert.ok(!/await[^\n]*unlockAudio/.test(SRC), "nothing may be awaited before unlockAudio");
});

test("the context is created once and resumed when it has been suspended", () => {
  const fn = SRC.match(/function unlockAudio\(\) \{([\s\S]*?)\n      \}/);
  assert.ok(fn, "unlockAudio must exist");
  assert.match(fn[1], /audioCtx = audioCtx \|\| new Ctx\(\)/, "one context for the page, not one per timer");
  assert.match(fn[1], /state === "suspended"[\s\S]*resume\(\)/, "a context the browser suspended has to be resumed");
  assert.match(fn[1], /catch/, "a device with no audio must not break the timer");
});

test("the alarm is a built tone, not a file, and respects the mute switch", () => {
  assert.match(SRC, /createOscillator\(\)/, "no audio file is fetched: the site works offline");
  assert.match(SRC, /createGain\(\)/, "a bare oscillator clicks; it needs an envelope");
  assert.match(SRC, /\[880, 1175\]/, "the two notes of the chime");
  assert.match(SRC, /for \(let i = 0; i < 3; i\+\+\)/, "three chimes");
  // Muting silences the alarm but never the test tone, which is how the volume gets checked.
  assert.match(SRC, /function beep\(force\)[\s\S]*if \(muted\(\) && !force\) return;/);
  assert.match(SRC, /testBtn\.addEventListener\("click", \(\) => \{ unlockAudio\(\); beep\(true\); \}\)/);
});

test("the tab title flashes while something is waiting, and is put back afterwards", () => {
  assert.match(SRC, /\\u23f0 Timer done!/, "the flashing title");
  assert.match(SRC, /document\.title = pageTitle/, "and the page's own title is restored");
  // Leaving the tool has to stop the flashing, or every other page carries it.
  const cleanup = SRC.match(/if \(!document\.body\.contains\(list\)\) \{([\s\S]*?)\n        \}/);
  assert.ok(cleanup, "there must be a cleanup when the tool page is replaced");
  assert.match(cleanup[1], /clearInterval\(flashTimer\)/);
  assert.match(cleanup[1], /document\.title = pageTitle/);
});
