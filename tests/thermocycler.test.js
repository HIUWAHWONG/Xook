/* Thermocycler profile builder: run-time maths, validation, primer hand-off and the Opentrons and PyLabRobot exports. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const holder = {};
new Function("globalThis", fs.readFileSync(path.join(root, "js/lib/thermocycler.js"), "utf8"))(holder);
const T = holder.XK.thermo;
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= (tol || 1e-9), (msg || "") + " expected " + b + " got " + a);

test("durations are read from seconds, m:ss and unit forms", () => {
  assert.deepStrictEqual(["90", "1:30", "1:02:03", "2m", "1h30m", "45s", "30"].map(T.parseDuration), [90, 90, 3723, 120, 5400, 45, 30]);
  assert.ok(Number.isNaN(T.parseDuration("abc")) && Number.isNaN(T.parseDuration("")));
});

test("hms formats seconds as hh:mm:ss", () => {
  assert.strictEqual(T.hms(0), "00:00:00");
  assert.strictEqual(T.hms(3723), "01:02:03");
  assert.strictEqual(T.hms(86399), "23:59:59");
  assert.strictEqual(T.hms(NaN), "00:00:00");
});

test("a simple two-temperature profile: holds are exact and ramps use the instrument rates", () => {
  const p = T.preset("pcr3");
  p.stages = [{ name: "c", cycles: 2, steps: [{ temp: 90, sec: 10 }, { temp: 50, sec: 20 }] }];
  p.rates = { heat: 4, cool: 2 };
  const tl = T.timeline(p);
  assert.strictEqual(tl.holdSec, 2 * 30);
  // 90 -> 50 cools 40 C at 2 C/s = 20 s; 50 -> 90 heats 40 C at 4 C/s = 10 s; then 90 -> 50 again 20 s.
  near(tl.rampSec, 20 + 10 + 20, 1e-9, "ramp");
  near(tl.totalSec, 60 + 50, 1e-9, "total");
  assert.strictEqual(tl.steps, 4);
  assert.strictEqual(tl.points[0].t, 0);
});

test("a step's own ramp rate overrides the instrument rate", () => {
  const p = T.preset("pcr3");
  p.stages = [{ name: "c", cycles: 1, steps: [{ temp: 50, sec: 10 }, { temp: 90, sec: 10, ramp: 1 }] }];
  near(T.timeline(p).rampSec, 40, 1e-9);
});

test("the standard 3-step preset runs about 1 h 22 min", () => {
  const tl = T.timeline(T.preset("pcr3"));
  assert.strictEqual(tl.holdSec, 180 + 30 * 120 + 300);
  assert.strictEqual(T.hms(tl.totalSec), "01:21:47");
});

test("every preset is valid and has a curve", () => {
  for (const id of Object.keys(T.PRESETS)) {
    const v = T.validate(T.preset(id));
    assert.deepStrictEqual(v.errors, [], id);
    assert.ok(T.timeline(T.preset(id)).totalSec > 0, id);
  }
});

test("touchdown lowers the annealing temperature every cycle", () => {
  const steps = T.unroll(T.preset("touchdown"));
  const anneal = steps.filter((s) => s.stage === 1 && s.step === 1).map((s) => s.temp);
  assert.deepStrictEqual(anneal, [65, 64, 63, 62, 61, 60, 59, 58, 57, 56]);
});

test("limits: temperature 4-99, lid 37-110, whole-number cycles, times of at least 1 s", () => {
  const bad = (edit) => { const p = T.preset("pcr3"); edit(p); return T.validate(p).errors; };
  assert.ok(bad((p) => { p.stages[1].steps[0].temp = 100; }).length);
  assert.ok(bad((p) => { p.stages[1].steps[0].temp = 3; }).length);
  assert.ok(bad((p) => { p.lid = 120; }).length);
  assert.ok(bad((p) => { p.lid = 30; }).length);
  assert.ok(bad((p) => { p.stages[1].cycles = 2.5; }).length);
  assert.ok(bad((p) => { p.stages[1].steps[0].sec = 0; }).length);
  assert.ok(bad((p) => { p.stages[1].steps[0].ramp = 50; }).length);
  assert.ok(bad((p) => { p.stages[1].steps[1].delta = -20; }).length, "touchdown that leaves the range");
  assert.deepStrictEqual(bad((p) => { p.stages[1].steps[0].temp = "99"; p.stages[1].steps[0].sec = "1:00"; }), []);
});

test("a low lid is a warning, not an error", () => {
  const p = T.preset("pcr3"); p.lid = 90;
  const v = T.validate(p);
  assert.deepStrictEqual(v.errors, []);
  assert.ok(v.warnings.some((w) => /lid/i.test(w)));
});

test("Ta is the lower Tm minus 5 and extension follows amplicon length and polymerase", () => {
  const r = T.fromPrimers({ tmF: 62, tmR: 60, bp: 1200, polymerase: "taq" });
  assert.strictEqual(r.ta, 55);
  assert.strictEqual(r.extSec, 72);
  assert.strictEqual(T.fromPrimers({ tmF: 62, tmR: 60, bp: 1200, polymerase: "phusion" }).extSec, 36);
  assert.strictEqual(T.fromPrimers({ tmF: 62, bp: 100, polymerase: "fast" }).extSec, 10, "never under 10 s");
  assert.strictEqual(T.fromPrimers({ tmF: 30, tmR: 31 }).ta, 40, "clamped");
  assert.ok(Number.isNaN(T.fromPrimers({}).ta));
});

test("applyPcr sets Ta and extension in the cycling stages and keeps a touchdown above it", () => {
  const p = T.applyPcr(T.preset("pcr3"), { ta: 55, extSec: 72 });
  assert.strictEqual(p.stages[1].steps[1].temp, 55);
  assert.strictEqual(p.stages[1].steps[2].sec, 72);
  assert.strictEqual(p.stages[0].steps[0].temp, 95, "the first denaturation is untouched");
  const t = T.applyPcr(T.preset("touchdown"), { ta: 58, extSec: 40 });
  const tdSteps = T.unroll(t).filter((s) => s.stage === 1 && s.step === 1).map((s) => s.temp);
  assert.strictEqual(tdSteps[0], 68);
  assert.strictEqual(tdSteps[tdSteps.length - 1], 59);
  assert.strictEqual(t.stages[2].steps[1].temp, 58);
});

test("the Opentrons export uses the Thermocycler Gen2 API", () => {
  const g = T.toOpentrons(T.preset("pcr3"), { robot: "ot2" });
  assert.strictEqual(g.error, "");
  assert.match(g.text, /requirements = \{"robotType": "OT-2", "apiLevel": "2\.16"\}/);
  assert.match(g.text, /load_module\("thermocyclerModuleV2"\)/);
  assert.match(g.text, /tc\.set_lid_temperature\(105\)/);
  assert.match(g.text, /tc\.execute_profile\(/);
  assert.match(g.text, /repetitions=30/);
  assert.match(g.text, /"temperature": 58, "hold_time_seconds": 30/);
  assert.match(g.text, /protocol\.pause\(/);
  assert.match(g.text, /tc\.set_block_temperature\(4\)/);
  assert.match(T.toOpentrons(T.preset("pcr3"), { robot: "flex" }).text, /"robotType": "Flex"/);
});

test("a touchdown stage is written as a loop of one-cycle profiles", () => {
  const t = T.toOpentrons(T.preset("touchdown")).text;
  assert.match(t, /for cycle in range\(10\):/);
  assert.match(t, /round\(65 \+ \(-1\) \* cycle, 2\)/);
});

test("a step with its own ramp uses set_block_temperature with ramp_rate", () => {
  const p = T.preset("pcr3"); p.stages[1].steps[1].ramp = 1.5;
  const t = T.toOpentrons(p).text;
  assert.match(t, /ramp_rate=1\.5/);
  assert.match(t, /for cycle in range\(30\):/);
});

test("a profile with no final hold switches the block off", () => {
  assert.match(T.toOpentrons(T.preset("fastqpcr")).text, /tc\.deactivate_block\(\)/);
});

test("the PyLabRobot export starts in dry-run and spells out the stages", () => {
  const g = T.toPyLabRobot(T.preset("pcr3"));
  assert.match(g.text, /DRY_RUN = True/);
  assert.match(g.text, /ThermocyclerChatterboxBackend/);
  assert.match(g.text, /Stage\(steps=\[Step\(temperature=\[95\], hold_seconds=30\), Step\(temperature=\[58\], hold_seconds=30\), Step\(temperature=\[72\], hold_seconds=60\)\], repeats=30\)/);
  assert.match(g.text, /set_lid_temperature\(\[105\]\)/);
  assert.match(g.text, /run_protocol\(profile, block_max_volume=50\)/);
  const td = T.toPyLabRobot(T.preset("touchdown")).text;
  assert.strictEqual((td.match(/repeats=1\)/g) || []).length, 1 + 10 + 1, "initial, ten touchdown cycles, final extension");
  assert.match(td, /temperature=\[56\]/);
});

test("an invalid profile is refused by both exports", () => {
  const p = T.preset("pcr3"); p.lid = 500;
  assert.ok(T.toOpentrons(p).error && !T.toOpentrons(p).text);
  assert.ok(T.toPyLabRobot(p).error);
});

test("the log line and JSON carry the run time", () => {
  assert.match(T.logLine(T.preset("pcr3")), /run time 01:21:47/);
  const j = JSON.parse(T.toJson(T.preset("pcr3"), { version: "4.6.0" }));
  assert.strictEqual(j.schema, "xook.thermal-profile/1");
  assert.strictEqual(j.total_seconds, 4907);
});

test("the tool is registered, linked and carries the SEO the build needs", () => {
  const seo = JSON.parse(read("seo/tools.json"))["thermocycler-builder"];
  assert.ok(seo.title.length >= 50 && seo.title.length <= 60, "title is " + seo.title.length);
  assert.ok(seo.faq.length >= 5 && seo.related.every((r) => JSON.parse(read("seo/tools.json"))[r]));
  assert.match(read("js/tools/thermocycler-builder.js"), /id: "thermocycler-builder"/);
  assert.match(read("js/tools/primer-designer.js"), /target: "thermocycler-builder"/);
  assert.match(read("README.md"), /thermocycler-builder-calculator/);
});
