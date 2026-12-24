/* Quick Guide content and first-visit memory for the Bench Log and Tubes panels. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

require("../js/lib/quick-guide.js");
const G = globalThis.XK.quickGuide;
const memoryStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test("both guides carry a heading, an intro and four steps", () => {
  ["benchlog", "tube"].forEach((id) => {
    const g = G.GUIDES[id];
    assert.ok(g.heading && g.intro);
    assert.strictEqual(g.steps.length, 4);
  });
  assert.match(G.GUIDES.benchlog.heading, /Welcome to Bench Log/);
  assert.match(G.GUIDES.tube.heading, /Quick Guide to Tubes/);
});

test("a guide shows until it is dismissed, then stays dismissed per panel", () => {
  const st = memoryStore();
  assert.strictEqual(G.seen("benchlog", st), false);
  G.markSeen("benchlog", st);
  assert.strictEqual(G.seen("benchlog", st), true);
  assert.strictEqual(G.seen("tube", st), false);
  assert.strictEqual(st.getItem("xk.help.benchlog"), "1");
});

test("blocked storage never throws and the guide simply shows again", () => {
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("full"); } };
  assert.doesNotThrow(() => G.markSeen("tube", broken));
  assert.strictEqual(G.seen("tube", broken), false);
});

test("bold markers become bold segments without any HTML", () => {
  assert.deepStrictEqual(G.segments("See **+ Log** now"), [{ t: "See ", b: false }, { t: "+ Log", b: true }, { t: " now", b: false }]);
});

test("the top bar names the drawer Bench Log and the guide pill is wired with aria-expanded", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "js/app.js"), "utf8");
  assert.match(app, /setBadge\(logBtn, logBadge, "Open your 7-day Bench Log", n\)/);
  assert.match(app, /h\("span", \{ class: "log-count", "data-short": "Log" \}, "Bench Log"\)/);
  assert.match(app, /Open your 7-day Bench Log/);
  assert.match(app, /"aria-expanded": guideOpen\[id\]/);
  assert.match(app, /Your Bench Log is empty for today/);
});
