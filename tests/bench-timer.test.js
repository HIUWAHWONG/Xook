/* Floating bench timer: duration parsing, formatting and the pure channel model. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const T = require("../js/lib/bench-timer.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("parseDuration reads clock, unit and bare-minute forms", () => {
  assert.equal(T.parseDuration("1:30"), 90);
  assert.equal(T.parseDuration("1:02:03"), 3723);
  assert.equal(T.parseDuration("90s"), 90);
  assert.equal(T.parseDuration("5m"), 300);
  assert.equal(T.parseDuration("1h15m"), 4500);
  assert.equal(T.parseDuration("12"), 720);
  assert.equal(T.parseDuration("1.5m"), 90);
  for (const bad of ["", "abc", "0", "-5", "99h", "m"]) assert.equal(T.parseDuration(bad), null, bad);
});

test("format shows m:ss and h:mm:ss", () => {
  assert.equal(T.format(0), "0:00");
  assert.equal(T.format(59.2), "1:00");
  assert.equal(T.format(754), "12:34");
  assert.equal(T.format(3723), "1:02:03");
});

test("channels count down on absolute end times, pause, extend and finish", () => {
  const s = T.createState();
  const c = s.add("Blocking", 60, 1000);
  assert.equal(s.remaining(c, 31000), 30);
  s.pause(c.id, 31000);
  assert.equal(s.remaining(c, 99000), 30);
  s.resume(c.id, 100000);
  assert.equal(s.remaining(c, 110000), 20);
  s.extend(c.id, 60, 110000);
  assert.equal(s.remaining(c, 110000), 80);
  assert.deepEqual(s.tick(120000), []);
  assert.equal(s.tick(190001).length, 1);
  assert.equal(s.tick(190002).length, 0);
  assert.equal(s.remaining(c, 190002), 0);
});

test("at most six channels and state survives a JSON round trip", () => {
  const s = T.createState();
  for (let i = 0; i < 8; i++) s.add("t" + i, 60, 0);
  assert.equal(s.channels.length, T.MAX_CHANNELS);
  const back = T.createState(JSON.parse(JSON.stringify(s.toJSON())));
  assert.equal(back.channels.length, T.MAX_CHANNELS);
  assert.equal(back.next(0).left, 60);
});

test("top bar wires the quartet, the quick tour step and the compact help icon", () => {
  const app = read("js/app.js"), css = read("css/app.css"), gt = read("js/lib/guided-tour.js");
  for (const k of ["bench-sheet", "timer", "tubes", "log"]) assert.ok(app.includes('"data-tour-target": "' + k + '"'), k);
  assert.match(app, /Print Label/);
  assert.match(css, /body\.bench-mode \.preset-chips \{ gap: 12px; \}/);
  assert.match(css, /body\.bench-mode :is\([^)]*\) \{ min-height: 48px; \}/);
  assert.match(gt, /gt-help/);
  assert.doesNotMatch(gt, /mk\("Guided Tour"/);
});

test("notifications are asked once, fire only for a page that is not in front and never throw", () => {
  const made = [];
  globalThis.Notification = function (t, o) { made.push([t, o.body]); };
  globalThis.Notification.permission = "granted";
  globalThis.document = { hidden: true, hasFocus: () => false };
  assert.equal(T.notify("Xook bench timer", "5 min timer is done", "t1"), true);
  assert.deepEqual(made[0], ["Xook bench timer", "5 min timer is done"]);
  globalThis.document = { hidden: false, hasFocus: () => true };
  assert.equal(T.notify("x", "y"), false);
  globalThis.Notification.permission = "denied";
  globalThis.document = { hidden: true, hasFocus: () => false };
  assert.equal(T.notify("x", "y"), false);
  let asked = 0;
  globalThis.Notification.permission = "default";
  globalThis.Notification.requestPermission = () => { asked++; return Promise.resolve("granted"); };
  T.askPermission(); assert.equal(asked, 1);
  globalThis.Notification.permission = "granted"; T.askPermission(); assert.equal(asked, 1);
  delete globalThis.Notification; delete globalThis.document;
  assert.equal(T.notify("x", "y"), false);
});

test("timer collapses into a corner pill when the Log or Tubes drawer opens", () => {
  const app = read("js/app.js");
  assert.match(app, /openTubes\(false\); benchTimerUi\.minimize\(\)/);
  assert.match(app, /renderTubes\(\); benchTimerUi\.minimize\(\)/);
  assert.match(read("css/app.css"), /\.bt-panel\.is-collapsed \{ opacity: 0;/);
  assert.match(read("js/app.js"), /\(max-width: 1079px\)"\) : null/);
});

test("findDurations finds waiting times in sentences and skips quantities and long spans", () => {
  const f = (t) => T.findDurations(t).map((d) => [t.slice(d.start, d.end), d.seconds]);
  assert.deepEqual(f("Incubate 5 min at 37 \u00b0C, then spin 30 seconds."), [["5 min", 300], ["30 seconds", 30]]);
  assert.deepEqual(f("Stand 15-20 min on ice"), [["15-20 min", 900]]);
  assert.deepEqual(f("Add 5 \u00b5L of 1 M Tris"), []);
  assert.deepEqual(f("Overnight, 16 h at 4 \u00b0C"), []);
  assert.deepEqual(f("Run for 1.5 hours"), [["1.5 hours", 5400]]);
});
