/* Liquid class tuner: physics presets, the robot profile, and its injection into compiled Opentrons and PyLabRobot scripts. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const holder = {};
["js/lib/bead-cleanup.js", "js/lib/robot-compiler.js", "js/lib/liquid-class.js"].forEach((f) => new Function("globalThis", fs.readFileSync(path.join(root, f), "utf8"))(holder));
const R = holder.XK.robot, C = holder.XK.liquidClass;

const base = { fluid: "aqueous", vol: 100, tip: 300, temp: 22 };
const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, m }; };

test("water keeps the pipette's default flow rate and needs no extras", () => {
  const r = C.compute(base).robot;
  assert.strictEqual(r.aspirate_flow_rate, 92.9);
  assert.strictEqual(r.dispense_flow_rate, 92.9);
  assert.deepStrictEqual([r.air_gap, r.blow_out, r.touch_tip, r.delay_seconds], [0, false, false, 0]);
});

test("a viscous liquid is slower, waits, and uses reverse pipetting with a touch-tip", () => {
  const w = C.compute(base), g = C.compute({ fluid: "glycerol", vol: 100, tip: 300, temp: 22 });
  assert.ok(g.robot.aspirate_flow_rate < 0.5 * w.robot.aspirate_flow_rate);
  assert.ok(g.robot.delay_seconds > 0 && g.robot.touch_tip && g.robot.blow_out && g.robot.air_gap === 0);
  assert.strictEqual(g.bench.mode, "reverse");
  assert.strictEqual(w.bench.mode, "forward");
});

test("on ice the same liquid is thicker and slower", () => {
  const warm = C.compute({ fluid: "glycerol", vol: 10, tip: 20, temp: 22 }), cold = C.compute({ fluid: "glycerol", vol: 10, tip: 20, temp: 4 });
  assert.ok(cold.eta > 1.8 * warm.eta);
  assert.ok(cold.robot.aspirate_flow_rate < warm.robot.aspirate_flow_rate);
  assert.ok(cold.robot.delay_seconds >= warm.robot.delay_seconds);
  assert.ok(/_cold$/.test(cold.name));
});

test("ethanol gets an air gap and three pre-wets; the gap is cut to fit the tip", () => {
  const e = C.compute({ fluid: "ethanol", vol: 100, tip: 300, temp: 22 });
  assert.strictEqual(e.robot.air_gap, 30);
  assert.strictEqual(e.bench.prewet, 3);
  const tight = C.compute({ fluid: "ethanol", vol: 290, tip: 300, temp: 22 });
  assert.strictEqual(tight.robot.air_gap, 10);
  assert.ok(tight.warnings.some((t) => /air gap is cut/.test(t)));
  const full = C.compute({ fluid: "ethanol", vol: 300, tip: 300, temp: 22 });
  assert.strictEqual(full.robot.air_gap, 0);
});

test("foaming liquids are dispensed slowly and never blown out", () => {
  const t = C.compute({ fluid: "surfactant", vol: 100, tip: 300, temp: 22 }).robot;
  assert.ok(t.dispense_flow_rate < t.aspirate_flow_rate);
  assert.strictEqual(t.blow_out, false);
  assert.strictEqual(t.touch_tip, false);
});

test("a custom liquid follows its own properties and bad input is an error", () => {
  const thick = C.compute({ fluid: "custom", vol: 50, tip: 300, temp: 22, visc: "20", tension: "60", volatility: "none", foaming: "none" });
  assert.ok(thick.robot.aspirate_flow_rate < C.compute(base).robot.aspirate_flow_rate * 0.3);
  assert.ok(C.compute({ fluid: "aqueous", vol: 400, tip: 300, temp: 22 }).errors.length);
  assert.ok(C.compute({ fluid: "aqueous", vol: "", tip: 300, temp: 22 }).errors.length);
  assert.strictEqual(C.compute({ fluid: "aqueous", vol: 400, tip: 300, temp: 22 }).robot, null);
});

test("saving a profile writes the compiler's storage keys and marks it as the default", () => {
  const res = C.compute({ fluid: "ethanol", vol: 50, tip: 300, temp: 22 }), st = mem();
  const name = C.saveProfile(res, "", st);
  assert.strictEqual(name, "ethanol_80_300uL");
  const all = JSON.parse(st.m[R.LIQUID_KEY]);
  assert.deepStrictEqual(Object.keys(all[name]).sort(), ["air_gap_ul", "aspirate_delay_s", "aspirate_ul_s", "blow_out", "dispense_delay_s", "dispense_ul_s", "touch_tip"]);
  assert.strictEqual(st.m[R.LIQUID_DEFAULT_KEY], name);
  C.saveProfile(C.compute({ fluid: "glycerol", vol: 10, tip: 20, temp: 22 }), "my class", st);
  assert.deepStrictEqual(Object.keys(JSON.parse(st.m[R.LIQUID_KEY])).sort(), ["ethanol_80_300uL", "my class"]);
});

const DECK = "1: plate96 Plate_1\n2: tubes15 tuberack_1 A1=Buffer:1000\n10: tips20\n11: tips300";
const row = (vol, lc) => ({ Action: "transfer", Reagent: "Buffer", Source_Labware: "tuberack_1", Source_Well: "A1", Dest_Labware: "Plate_1", Dest_Well: "A1", Volume_uL: String(vol), Liquid_Class: lc || "" });
const cfg = (liquid, def) => ({ deck: "ot2", deckText: DECK, left: "p300", right: "p20", tipMode: "source", liquid, liquidDefault: def });

test("a tuned profile reaches the Opentrons script: flow rates, air gap, delays, blow-out and touch-tip", () => {
  const res = C.compute({ fluid: "ethanol", vol: 100, tip: 300, temp: 22 }), st = mem();
  const name = C.saveProfile(res, "etoh", st);
  const compiled = R.compile([row(100)], cfg(C.readAll(st), name));
  assert.deepStrictEqual(compiled.errors, []);
  const py = R.generate(compiled, "opentrons").text;
  assert.ok(/flow_rate\.aspirate = 65\.4/.test(py), py);
  assert.ok(/flow_rate\.dispense = 65\.4/.test(py));
  assert.ok(/\.air_gap\(30\)/.test(py));
  assert.ok(/\.dispense\(130, /.test(py), "the air gap is pushed out with the dose");
  assert.ok(/blow_out\(/.test(py));
  const g = C.compute({ fluid: "glycerol", vol: 100, tip: 300, temp: 22 });
  C.saveProfile(g, "glyc", st);
  const py2 = R.generate(R.compile([row(100)], cfg(C.readAll(st), "glyc")), "opentrons").text;
  assert.ok(new RegExp("protocol\\.delay\\(seconds=" + g.robot.delay_seconds + "\\)").test(py2) && /touch_tip\(\)/.test(py2), py2);
});

test("a tuned profile reaches the PyLabRobot script as flow_rates, blow_out_air_volume and delays", () => {
  const st = mem();
  C.saveProfile(C.compute({ fluid: "ethanol", vol: 100, tip: 300, temp: 22 }), "etoh", st);
  const py = R.generate(R.compile([row(100)], cfg(C.readAll(st), "etoh")), "pylabrobot").text;
  assert.ok(/lh\.aspirate\(.*flow_rates=\[65\.4\], blow_out_air_volume=\[30\]/.test(py), py);
  assert.ok(/lh\.dispense\(.*flow_rates=\[65\.4\], blow_out_air_volume=\[30\]/.test(py));
  const g = C.compute({ fluid: "glycerol", vol: 100, tip: 300, temp: 22 });
  C.saveProfile(g, "glyc", st);
  const py2 = R.generate(R.compile([row(100)], cfg(C.readAll(st), "glyc")), "pylabrobot").text;
  assert.ok(new RegExp("asyncio\\.sleep\\(" + g.robot.delay_seconds + "\\)").test(py2), py2);
});

test("a row's own Liquid_Class wins over the applied default, and no profile changes nothing", () => {
  const st = mem();
  C.saveProfile(C.compute({ fluid: "glycerol", vol: 100, tip: 300, temp: 22 }), "glyc", st);
  C.saveProfile(C.compute({ fluid: "ethanol", vol: 100, tip: 300, temp: 22 }), "etoh", st);
  const map = C.readAll(st);
  const mixed = R.compile([row(100, "etoh"), row(100)], cfg(map, "glyc"));
  const asp = mixed.commands.filter((c) => c.type === "aspirate");
  assert.strictEqual(asp[0].cls, "etoh");
  assert.strictEqual(asp[1].cls, "glyc");
  const plain = R.generate(R.compile([row(100)], cfg({}, "")), "opentrons").text;
  assert.ok(!/flow_rate|air_gap/.test(plain));
});

test("an air gap that does not fit the pipette is cut with a warning", () => {
  const st = mem();
  C.saveProfile(C.compute({ fluid: "ethanol", vol: 100, tip: 300, temp: 22 }), "etoh", st);
  const res = R.compile([row(290)], cfg(C.readAll(st), "etoh"));
  const asp = res.commands.filter((c) => c.type === "aspirate")[0];
  assert.ok(asp.airGap <= 10 + 1e-9);
  assert.ok(res.warnings.some((w) => /air gap/.test(w.text)));
});

test("the tool is wired in: libraries, page, icon, SEO and the compiler's profile picker", () => {
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  assert.ok(/liquidclass: "js\/lib\/liquid-class\.js"/.test(read("js/app.js")) && /liquidclass: "js\/lib\/liquid-class\.js"/.test(read("scripts/build-pages.mjs")));
  assert.ok(fs.existsSync(path.join(root, "liquid-class-tuner-calculator.html")), "npm run build wrote the page");
  assert.ok(/liquid-class-tuner-calculator/.test(read("sitemap.xml")));
  assert.ok(/I\["liquid-class-tuner"\]/.test(read("js/icons.js")));
  assert.ok(/readLiquidDefault/.test(read("js/tools/robot-protocol-compiler.js")));
  assert.ok(/Apply to Robot Compiler/.test(read("js/tools/liquid-class-tuner.js")));
  const seo = JSON.parse(read("seo/tools.json"))["liquid-class-tuner"];
  assert.ok(seo.title.length >= 50 && seo.title.length <= 60, "title is " + seo.title.length);
  assert.ok(seo.faq.length >= 5);
});
