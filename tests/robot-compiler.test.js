/* Robot protocol compiler: deck text, worklist import, pipette and tip checks, and both script generators. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const holder = {};
new Function("globalThis", fs.readFileSync(path.join(root, "js/lib/bead-cleanup.js"), "utf8"))(holder);
new Function("globalThis", fs.readFileSync(path.join(root, "js/lib/robot-compiler.js"), "utf8"))(holder);
const R = holder.XK.robot, B = holder.XK.beadCleanup;
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-9);

const DECK = "1: plate96 Plate_1\n2: tubes15 tuberack_1 A1=Buffer:1000 B1=Dye:200\n3: res1 reservoir_1\n10: tips20\n11: tips300";
const tr = (sw, dw, vol, extra) => Object.assign({ Action: "transfer", Reagent: "Buffer", Source_Labware: "tuberack_1", Source_Well: sw, Dest_Labware: "Plate_1", Dest_Well: dw, Volume_uL: String(vol) }, extra || {});
const cfg = (o) => Object.assign({ deck: "ot2", deckText: DECK, left: "p300", right: "p20", tipMode: "source" }, o || {});
const types = (res) => res.commands.map((c) => c.type);

test("the deck text round-trips and names labware by slot order", () => {
  const p = R.parseDeck(DECK, "ot2");
  assert.deepStrictEqual(p.errors, []);
  assert.strictEqual(p.slots["2"].contents.A1.volUl, 1000);
  assert.strictEqual(p.slots["3"].role, "reservoir_1");
  assert.strictEqual(R.serializeDeck(R.parseDeck(R.serializeDeck(p), "ot2")), R.serializeDeck(p));
  const unnamed = R.parseDeck("1: plate96\n2: plate96\n4: tubes20", "ot2");
  assert.deepStrictEqual(["1", "2", "4"].map((s) => unnamed.slots[s].role), ["Plate_1", "Plate_2", "tuberack_1"]);
});

test("a bad deck line is reported rather than ignored", () => {
  const p = R.parseDeck("12: plate96\n13: plate96\n1: banana\n2: magmod\n3 plate96", "flex");
  assert.ok(p.errors.length >= 4, p.errors.join(" | "));
  assert.ok(/trash|does not exist/.test(p.errors[0]));
  assert.ok(R.parseDeck("1: plate96 X\n2: plate96 x", "ot2").errors.some((e) => /each labware needs its own name/.test(e)));
  assert.ok(R.parseDeck("A1: magmod", "flex").errors.some((e) => /not available on the Flex/.test(e)));
});

test("worklist text finds columns by name and handles CSV, TSV and quotes", () => {
  const csv = 'Step,Reagent,Source_Labware,Source_Well,Dest_Plate,Dest_Well,Volume_uL,Mix_Cycles\r\n1,"Buffer, 10x",tuberack_1,A1,Plate_1,A1,50,2\r\n';
  const p = R.parseWorklistText(csv);
  assert.deepStrictEqual(p.errors, []);
  assert.strictEqual(p.rows[0].Reagent, "Buffer, 10x");
  assert.strictEqual(p.rows[0].Dest_Labware, "Plate_1");
  assert.strictEqual(p.rows[0].Mix_Cycles, "2");
  const tsv = R.parseWorklistText(R.rowsToText(p.rows));
  assert.deepStrictEqual(tsv.rows.map((r) => r.Dest_Well), ["A1"]);
  assert.ok(R.parseWorklistText("a,b\n1,2").errors.length, "a table with no known columns is explained");
  assert.ok(/^Action,/.test(R.rowsToCsv(p.rows)));
});

test("a plate map worklist imports and compiles on its own auto layout", () => {
  const json = {
    schema: "xook.plate-map-worklist/1", plate: { name: "Plate_1", format: 96 }, mix_cycles: 0,
    sources: [{ id: "S1", reagent: "Drug", labware: "tuberack_1", well: "A1", volume_to_load_uL: 300 }, { id: "S2", reagent: "Medium", labware: "tuberack_1", well: "B1", volume_to_load_uL: 900 }],
    transfers: [{ step: 1, reagent: "Drug", source_labware: "tuberack_1", source_well: "A1", dest_plate: "Plate_1", dest_well: "A1", volume_uL: 10, mix_cycles: 0 },
      { step: 2, reagent: "Medium", source_labware: "tuberack_1", source_well: "B1", dest_plate: "Plate_1", dest_well: "A2", volume_uL: 90, mix_cycles: 0 }],
  };
  const imp = R.importWorklist(JSON.stringify(json));
  assert.strictEqual(imp.rows.length, 2);
  assert.strictEqual(imp.rows[1].Dest_Labware, "Plate_1");
  const viaPipe = R.fromPipe({ kind: "plate-map-worklist", json });
  assert.strictEqual(viaPipe.rows.length, 2);
  const auto = R.autoDeck(imp.rows, { deck: "ot2", loads: imp.meta.sources.map((s) => ({ labware: s.labware, well: s.well, label: s.reagent, volUl: s.loadUl })) });
  assert.strictEqual(auto.left, "p300"); assert.strictEqual(auto.right, "p20");
  const res = R.compile(imp.rows, { deck: "ot2", deckText: auto.deckText, left: auto.left, right: auto.right });
  assert.deepStrictEqual(res.errors, []);
  assert.strictEqual(res.summary.transfers, 2);
  assert.ok(/Drug/.test(auto.deckText), "reagent names and volumes reach the tube rack");
  assert.ok(R.importWorklist("{}").error, "an unknown JSON is refused with a reason");
});

test("tips are consumed in robot order and a changed source gets a new tip", () => {
  const rows = [tr("A1", "A1", 50), tr("A1", "B1", 50), tr("B1", "C1", 50)];
  const res = R.compile(rows, cfg());
  assert.deepStrictEqual(res.errors, []);
  assert.deepStrictEqual(types(res), ["pickup", "aspirate", "dispense", "aspirate", "dispense", "drop", "pickup", "aspirate", "dispense", "drop"]);
  const picks = res.commands.filter((c) => c.type === "pickup");
  assert.deepStrictEqual(picks.map((c) => c.well), ["A1", "B1"]);
  assert.strictEqual(picks[0].slot, "11");
  assert.strictEqual(res.summary.tipsTotal, 2);
  assert.strictEqual(res.summary.tips[0].left, 94);
  const always = R.compile(rows, cfg({ tipMode: "always" }));
  assert.strictEqual(always.summary.tipsTotal, 3);
  const once = R.compile([tr("A1", "A1", 50), tr("B1", "B1", 50)], cfg({ tipMode: "once" }));
  assert.strictEqual(once.summary.tipsTotal, 1);
  const mixing = R.compile([tr("A1", "A1", 50, { Mix_Cycles: "3" }), tr("A1", "A2", 50, { Mix_Cycles: "3" })], cfg());
  assert.strictEqual(mixing.summary.tipsTotal, 2, "a transfer that mixes always gets a fresh tip");
  assert.strictEqual(mixing.commands.filter((c) => c.type === "mix").length, 2);
});

test("the tip column order is A1, B1 ... H1, A2 and rack 2 starts after 96 tips", () => {
  assert.deepStrictEqual(R.wellsColumnWise(R.LABWARE.tips300).slice(0, 10), ["A1", "B1", "C1", "D1", "E1", "F1", "G1", "H1", "A2", "B2"]);
  const rows = []; for (let i = 0; i < 100; i++) rows.push(tr("A1", "A1", 50));
  const one = R.compile(rows, cfg({ tipMode: "always" }));
  assert.ok(one.errors.some((e) => /out of Tip rack 300/.test(e.text)), "one rack cannot cover 100 tips");
  const two = R.compile(rows, cfg({ tipMode: "always", deckText: DECK + "\n9: tips300" }));
  assert.deepStrictEqual(two.errors, []);
  const picks = two.commands.filter((c) => c.type === "pickup");
  assert.strictEqual(picks[96].slot, "11");
  assert.strictEqual(picks[96].rack, "tips300_2");
  assert.strictEqual(picks[96].well, "A1");
});

test("a volume outside the pipette range is flagged, and one above the maximum is split", () => {
  const small = R.compile([tr("A1", "A1", 0.5)], cfg({ right: "none", left: "p300" }));
  assert.ok(small.warnings.some((w) => /below the 20 .L minimum/.test(w.text)), JSON.stringify(small.warnings));
  const withP20 = R.compile([tr("A1", "A1", 0.5)], cfg());
  assert.ok(withP20.warnings.some((w) => /below the 1 .L minimum/.test(w.text)));
  const fits = R.compile([tr("A1", "A1", 5)], cfg());
  assert.deepStrictEqual(fits.warnings, []);
  assert.strictEqual(fits.commands.find((c) => c.type === "aspirate").pipette, "p20");
  const big = R.compile([tr("A1", "A1", 700)], cfg({ deckText: DECK.replace("2: tubes15 tuberack_1 A1=Buffer:1000 B1=Dye:200", "2: tubes20 tuberack_1 A1=Buffer:5000") }));
  assert.ok(big.warnings.some((w) => /above the 300 .L maximum/.test(w.text)));
  const asp = big.commands.filter((c) => c.type === "aspirate");
  assert.strictEqual(asp.length, 3);
  assert.ok(asp.every((c) => near(c.vol, 700 / 3, 1e-6)));
  const same = R.compile([tr("A1", "A1", 50)], cfg({ left: "p300", right: "p300" }));
  assert.strictEqual(same.pipettes.length, 1);
  assert.ok(same.warnings.some((w) => /same pipette/.test(w.text)));
});

test("labware, wells, volumes and tips are validated with row numbers", () => {
  const bad = R.compile([tr("A1", "A1", 50, { Source_Labware: "nope" }), tr("Z9", "A1", 50), tr("A1", "A99", 50), tr("A1", "A1", 0), tr("A1", "A1", 50, { Action: "dance" })], cfg());
  assert.strictEqual(bad.errors.length, 5);
  assert.ok(bad.errors[0].text.startsWith("Row 1") && /no labware named/.test(bad.errors[0].text));
  assert.ok(/not a well/.test(bad.errors[1].text) || /not a well like/.test(bad.errors[1].text));
  assert.ok(R.compile([tr("A1", "A1", 50)], cfg({ deckText: DECK.replace("11: tips300", "") })).errors.some((e) => /needs a Tip rack 300/.test(e.text)));
  assert.ok(R.compile([tr("A1", "A1", 50)], cfg({ left: "none", right: "none" })).errors.some((e) => /at least one pipette/.test(e.text)));
  assert.ok(R.compile([tr("A1", "A1", 50)], cfg({ left: "f1000" })).errors.some((e) => /does not belong on the OT-2/.test(e.text)));
});

test("a source tube with a declared volume warns when the worklist asks for more", () => {
  const rows = []; for (let c = 1; c <= 12; c++) rows.push(tr("B1", "A" + c, 20));
  const res = R.compile(rows, cfg());
  assert.ok(res.warnings.some((w) => /runs out of liquid/.test(w.text) && /B1/.test(w.text)), JSON.stringify(res.warnings));
  const fine = R.compile(rows.slice(0, 5), cfg());
  assert.deepStrictEqual(fine.warnings, []);
  const over = R.compile([tr("A1", "A1", 80)].concat([tr("A1", "A1", 80)]), cfg({ deckText: DECK.replace("1: plate96 Plate_1", "1: plate96 Plate_1") }));
  assert.ok(over.warnings.some((w) => /more than the 96-well PCR plate holds/.test(w.text)), "the plate well would hold 160 uL");
});

test("waits, magnet moves and pauses drop the tip first and carry through", () => {
  const rows = [tr("A1", "A1", 50), { Action: "delay", Seconds: "30", Note: "Settle" }, { Action: "magnet_on", Source_Labware: "Plate_1" }, { Action: "pause", Note: "Swap plates" }];
  const res = R.compile(rows, cfg());
  assert.deepStrictEqual(types(res), ["pickup", "aspirate", "dispense", "drop", "delay", "magnet", "pause"]);
  assert.strictEqual(res.commands.find((c) => c.type === "magnet").module, false, "a plain plate is not a magnet module");
  const mag = R.compile(rows, cfg({ deckText: DECK.replace("1: plate96 Plate_1", "1: magmod Plate_1") }));
  assert.strictEqual(mag.commands.find((c) => c.type === "magnet").module, true);
  assert.ok(R.compile([{ Action: "delay" }], cfg()).errors.length === 1);
});

test("a saved liquid class reaches the commands and unknown classes warn", () => {
  const liquid = { Viscous: { aspirate_ul_s: 5, dispense_ul_s: 8, aspirate_delay_s: 2, blow_out: true } };
  const res = R.compile([tr("A1", "A1", 50, { Liquid_Class: "viscous" }), tr("A1", "A2", 50, { Liquid_Class: "mystery" })], cfg({ liquid }));
  const a = res.commands.filter((c) => c.type === "aspirate");
  assert.strictEqual(a[0].rateA, 5); assert.strictEqual(a[0].delayA, 2); assert.strictEqual(a[0].blow, true);
  assert.strictEqual(a[1].rateA, undefined);
  assert.ok(res.warnings.some((w) => /mystery/.test(w.text)));
  const py = R.generate(res, "opentrons").text;
  assert.ok(/flow_rate\.aspirate = 5/.test(py) && /protocol\.delay\(seconds=2\)/.test(py) && /blow_out/.test(py));
  assert.ok(/_default_flow/.test(py), "the default flow rate is restored for the next class");
});

test("the Opentrons script is well formed for the OT-2 and for the Flex", () => {
  const res = R.compile([tr("A1", "A1", 50), tr("B1", "A2", 20, { Mix_Cycles: "2" })], cfg());
  const g = R.generate(res, "opentrons", { title: "Demo" });
  assert.strictEqual(g.error, "");
  const t = g.text;
  assert.ok(/"apiLevel": "2\.16"/.test(t) && !/requirements/.test(t));
  assert.ok(/protocol\.load_labware\("nest_96_wellplate_100ul_pcr_full_skirt", "1", label="Plate_1"\)/.test(t));
  assert.ok(/load_labware\("opentrons_24_tuberack_nest_1\.5ml_snapcap", "2"/.test(t));
  assert.ok(/load_instrument\("p300_single_gen2", "left", tip_racks=\[tips300_1\]\)/.test(t));
  assert.ok(/p300\.aspirate\(50, tuberack_1\["A1"\]\)/.test(t));
  assert.ok(/p20\.mix\(2, 20, plate_1\["A2"\]\)/.test(t));
  assert.ok(/def run\(protocol: protocol_api\.ProtocolContext\):/.test(t));
  const bare = R.generate(res, "opentrons", { comments: false }).text;
  assert.ok(!/^\s*#/m.test(bare), "no comment lines when comments are off");
  const flexDeck = "D1: plate96 Plate_1\nD2: tubes15 tuberack_1 A1=Buffer:1000 B1=Dye:200\nA1: tips1000\nB1: tips50";
  const fr = R.compile([tr("A1", "A1", 50), tr("B1", "A2", 20)], { deck: "flex", deckText: flexDeck, left: "f1000", right: "f50" });
  assert.deepStrictEqual(fr.errors, []);
  const ft = R.generate(fr, "opentrons").text;
  assert.ok(/requirements = \{"robotType": "Flex", "apiLevel": "2\.16"\}/.test(ft));
  assert.ok(/load_trash_bin\("A3"\)/.test(ft) && /flex_1channel_1000/.test(ft) && /opentrons_flex_96_tiprack_50ul/.test(ft));
  assert.ok(!/"apiLevel"/.test(ft.split("requirements")[0]), "a Flex script carries the level in requirements only");
});

test("the PyLabRobot script uses the OT-2 deck, channels for two pipettes and refuses the Flex", () => {
  const res = R.compile([tr("A1", "A1", 50), tr("B1", "A2", 5)], cfg());
  const g = R.generate(res, "pylabrobot");
  assert.strictEqual(g.error, "");
  assert.ok(/from pylabrobot\.liquid_handling\.backends import OpentronsOT2Backend/.test(g.text));
  assert.ok(/lh\.deck\.assign_child_at_slot\(plate_1, slot=1\)/.test(g.text));
  assert.ok(/await lh\.pick_up_tips\(tips300_1\["A1"\], use_channels=\[0\]\)/.test(g.text));
  assert.ok(/await lh\.aspirate\(\[tuberack_1\.get_tube\("A1"\)\], vols=\[50\], use_channels=\[0\]\)/.test(g.text));
  assert.ok(/use_channels=\[1\]/.test(g.text), "the P20 is the second channel");
  assert.ok(/tuberack_1\[well\] = Tube\(/.test(g.text) && /asyncio\.run\(main\(\)\)/.test(g.text));
  const flex = R.generate(R.compile([tr("A1", "A1", 50)], { deck: "flex", deckText: "D1: plate96 Plate_1\nD2: tubes15 tuberack_1\nA1: tips1000", left: "f1000", right: "none" }), "pylabrobot");
  assert.ok(/OT-2 deck/.test(flex.error));
  assert.ok(R.generate(R.compile([tr("A1", "A1", 50, { Source_Labware: "nope" })], cfg()), "opentrons").error, "an erroring worklist exports nothing");
});

test("a PyLabRobot script is refused when a labware has no mapped resource", () => {
  const res = R.compile([tr("A1", "A1", 50, { Dest_Labware: "Plate_1" })], cfg({ deckText: DECK.replace("1: plate96 Plate_1", "1: plate384 Plate_1") }));
  assert.deepStrictEqual(res.errors, []);
  assert.ok(/No PyLabRobot resource/.test(R.generate(res, "pylabrobot").error));
  assert.strictEqual(R.generate(res, "opentrons").error, "");
});

test("every built-in template compiles cleanly on both decks and generates a script", () => {
  for (const deck of ["ot2", "flex"]) {
    for (const id of Object.keys(R.TEMPLATES)) {
      const t = R.TEMPLATES[id].build(deck, {}, { beadCleanup: B });
      assert.ok(!t.error, id + ": " + t.error);
      const res = R.compile(t.rows, { deck, deckText: t.deckText, left: t.left, right: t.right, tipMode: "source" });
      assert.deepStrictEqual(res.errors, [], deck + " " + id + ": " + JSON.stringify(res.errors));
      assert.deepStrictEqual(res.warnings, [], deck + " " + id + ": " + JSON.stringify(res.warnings));
      assert.ok(res.summary.transfers > 0 && res.summary.tipsTotal > 0);
      assert.strictEqual(R.generate(res, "opentrons").error, "");
      assert.strictEqual(R.generate(res, "pylabrobot").error === "", deck === "ot2", deck + " " + id);
    }
  }
});

test("the templates do what their names say", () => {
  const sd = R.TEMPLATES["serial-dilution"].build("ot2");
  assert.strictEqual(sd.rows.length, 88 + 8 + 80);
  assert.strictEqual(sd.rows[sd.rows.length - 1].Dest_Well, "H11");
  const pcr = R.TEMPLATES["pcr-mastermix"].build("ot2");
  assert.strictEqual(pcr.rows.length, 48);
  assert.strictEqual(R.compile(pcr.rows, { deck: "ot2", deckText: pcr.deckText, left: pcr.left, right: "none" }).summary.tipsTotal, 9, "one tip for the mix, one per template");
  const spri = R.TEMPLATES["spri-cleanup"].build("ot2", {}, { beadCleanup: B });
  assert.ok(/magmod Plate_1/.test(spri.deckText));
  assert.ok(spri.rows.some((r) => r.Action === "magnet_on") && spri.rows.some((r) => r.Action === "delay"));
  assert.ok(/Magnet|magnet/.test(R.TEMPLATES["spri-cleanup"].build("flex", {}, { beadCleanup: B }).notes.join(" ")), "no magnet module on the Flex");
});

test("bead cleanup steps become sample-by-sample transfers with the supernatant kept in double-sided mode", () => {
  const p = B.plan({ mode: "double", sampleUl: 50, samples: 4, overagePct: 10, ratio: 0.8, rightRatio: 0.6, leftRatio: 0.8, washUl: 200, washes: 2, elutionUl: 20 });
  const j = JSON.parse(B.toJson(p, B.steps(p, {}), {}, {}));
  const f = R.fromBeadCleanup(j);
  const keeps = f.rows.filter((r) => r.Action === "transfer" && /keep/i.test(r.Reagent));
  assert.strictEqual(keeps.length, 8, "supernatant and eluate for four samples");
  assert.ok(f.rows.some((r) => r.Action === "pause" && /Plate_2/.test(r.Note)), "the plate swap is a pause");
  const beadRows = f.rows.filter((r) => r.Reagent === "SPRI beads");
  assert.strictEqual(beadRows.length, 8, "two additions for four samples");
  assert.deepStrictEqual(beadRows.slice(0, 4).map((r) => r.Dest_Well), ["A1", "B1", "C1", "D1"]);
  const d = R.fromBeadCleanupDeck(j, "ot2");
  const res = R.compile(d.rows, { deck: "ot2", deckText: d.deckText, left: d.left, right: d.right });
  assert.deepStrictEqual(res.errors, []);
  assert.deepStrictEqual(res.warnings, [], "a plate swapped at the pause does not trigger a false empty-well warning");
});

test("worklist JSON round-trips through the importer", () => {
  const rows = [tr("A1", "A1", 50)];
  const text = R.worklistJson(rows, DECK, { version: "4.4.0", deck: "ot2" });
  const back = R.importWorklist(text);
  assert.strictEqual(back.rows.length, 1);
  assert.strictEqual(back.meta.deckText, DECK);
  assert.strictEqual(JSON.parse(text).schema, "xook.robot-worklist/1");
});

test("the log line states the protocol, tips and reagents", () => {
  const res = R.compile([tr("A1", "A1", 50), tr("A1", "A2", 50)], cfg());
  const line = R.logLine(res, { format: "opentrons", title: "Demo" });
  assert.ok(/Robot protocol \(OT-2, Opentrons API 2\.16\): 2 transfers, 100 .L moved, 1 .{1,3} 300 .L tips/.test(line), line);
  assert.ok(/Buffer 100 .L/.test(line));
});

test("the tool and its hand-over buttons are wired into the app", () => {
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  assert.ok(/robot: "js\/lib\/robot-compiler\.js"/.test(read("js/app.js")), "app.js lazy-loads the library");
  assert.ok(/robot: "js\/lib\/robot-compiler\.js"/.test(read("scripts/build-pages.mjs")), "the page generator knows the library");
  assert.ok(/target: "robot-protocol-compiler"/.test(read("js/tools/plate-map-designer.js")));
  assert.ok(/target: "robot-protocol-compiler"/.test(read("js/tools/bead-cleanup-simulator.js")));
  assert.ok(/XK\.consumePipe\("robot-protocol-compiler"/.test(read("js/tools/robot-protocol-compiler.js")));
  assert.ok(fs.existsSync(path.join(root, "robot-protocol-compiler-calculator.html")), "npm run build wrote the page");
  assert.ok(/robot-protocol-compiler-calculator/.test(read("sitemap.xml")));
  const seo = JSON.parse(read("seo/tools.json"))["robot-protocol-compiler"];
  assert.ok(seo.title.length >= 50 && seo.title.length <= 60, "title is " + seo.title.length + " characters");
  assert.ok(seo.faq.length >= 5 && seo.related.every((r) => JSON.parse(read("seo/tools.json"))[r]));
  const pkg = JSON.parse(read("package.json"));
  assert.ok(/^4\.4\./.test(pkg.version) || /^4\.[5-9]/.test(pkg.version) || /^[5-9]/.test(pkg.version));
});
