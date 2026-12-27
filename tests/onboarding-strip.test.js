/* Method attribution strip, Load Sample, guided workflows, demo lab profile and the 2,000-event demo .fcs. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
function load(files, extra) {
  const data = {};
  const ls = { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: (k) => { delete data[k]; } };
  const ctx = Object.assign({ localStorage: ls, TextEncoder, TextDecoder, Blob, Response, btoa, atob }, extra || {});
  for (const f of files) new Function("globalThis", read("js/lib/" + f + ".js"))(ctx);
  return { XK: ctx.XK, data, ls };
}

// ---------- method strip ----------
const { XK: S } = load(["methods-cite", "bench-cards", "method-strip"]);
const M = S.methodStrip;
const benchTitles = [...read("tests/scientific-benchmarks.test.mjs").matchAll(/^test\("([^"]+)"/gm)].map((m) => m[1]);

test("every strip entry has a formula card and a verification line no stronger than its tier", () => {
  for (const id of Object.keys(M.ENTRIES)) {
    const e = M.ENTRIES[id];
    assert.ok(M.dataOf(id), id + " has a Methodology card");
    assert.ok(e.method && e.cite, id + " names a method and a citation");
    const v = M.verifyText(id);
    assert.equal(v.startsWith(M.STRICT), e.tier === "strict", id + ": the \"tolerance \u2264 1e-6\" wording is for the strict tier only");
    if (e.tier === "checked") assert.ok(e.tol, id + " states its tolerance");
    if (e.tier === "unit") assert.match(v, /unit tests/);
  }
});

test("a tool may claim reference verification only if a named benchmark test exists", () => {
  for (const id of Object.keys(M.ENTRIES)) {
    const e = M.ENTRIES[id];
    if (e.tier === "unit") { assert.ok(!e.benchTest, id); continue; }
    assert.ok(e.benchTest, id + " names its benchmark test");
    for (const part of e.benchTest.split("|")) assert.ok(benchTitles.some((t) => t.includes(part)), id + ": no benchmark test titled like \"" + part + "\"");
  }
});

test("strip wording does not claim what the code does not do", () => {
  const oligo = M.ENTRIES.oligo.method;
  assert.match(oligo, /no Mg/);
  assert.ok(!/weighted/i.test(M.ENTRIES.doseresponse.method.replace(/unweighted/i, "")), "dose-response is unweighted");
  // The full forbidden-name scan lives in tests/fcs-parser.test.js; here a few names are built from fragments.
  const banned = new RegExp(["Graph" + "Pad", "Pri" + "sm", "SP" + "SS", "Flow" + "Jo", "Image" + "J", "Bench" + "ling", "Snap" + "Gene"].join("|"), "i");
  for (const id of Object.keys(M.ENTRIES)) assert.ok(!banned.test(JSON.stringify(M.ENTRIES[id])), id);
});

test("tools without their own Methods builder supply one that builds a paragraph with the software line", () => {
  for (const id of ["dilution", "serial-dilution", "molarity", "cells", "centrifuge", "buffer-ph"]) {
    const e = M.ENTRIES[id];
    assert.equal(typeof e.methods, "function", id);
    const text = S.methodsCite.build((cite) => e.methods(cite));
    assert.match(text, /Xook \(xook\.uk\)/);
    assert.ok(text.length > 80);
  }
});

// ---------- Load Sample ----------
const { XK: SM } = load(["samples"]);
test("samples open a tool exactly like a shared link", () => {
  for (const id of ["solution-dilution", "dilution", "pcr-mix", "qpcr", "doseresponse"]) assert.ok(SM.samples.has(id), id);
  const d = SM.samples.linkFor("solution-dilution");
  assert.equal(d.values.get("tab"), "dilution");
  assert.equal(d.values.get("c1"), "10"); assert.equal(d.values.get("c1-u"), "mg/mL");
  // 10 mg/mL -> 5 ug/mL in 50 uL needs 0.025 uL of stock: below the 1 uL pipetting limit.
  const stockUl = (Number(d.values.get("c2")) * Number(d.values.get("v2"))) / (Number(d.values.get("c1")) * 1000);
  assert.ok(stockUl < 1 && stockUl > 0);
  const p = SM.samples.linkFor("pcr-mix");
  assert.equal(p.values.get("reactions"), "8");
  assert.equal(Number(p.values.get("extra")), 100 / 8, "N + 1 overage is 100 / N percent");
  const dr = SM.samples.linkFor("doseresponse");
  assert.equal(dr.state.g.length, 1); assert.match(dr.state.g[0], /^Dose/);
  assert.equal(SM.samples.linkFor("nope"), null);
});

// ---------- guided workflows ----------
const { XK: W } = load(["workflows"]);
const toolIds = new Set([...read("js/tools-manifest.js").matchAll(/"id": "([a-z0-9-]+)"/g)].map((m) => m[1]));
test("the three workflows only name real tools and walk them in order", () => {
  const WF = W.workflows;
  assert.deepEqual(WF.WORKFLOWS.map((w) => w.steps.length), [3, 3, 2]);
  for (const w of WF.WORKFLOWS) for (const s of w.steps) { assert.ok(toolIds.has(s.tool), s.tool); assert.ok(s.href.startsWith("#/" + s.tool), s.href); }
  const store = { d: {}, getItem(k) { return k in this.d ? this.d[k] : null; }, setItem(k, v) { this.d[k] = v; }, removeItem(k) { delete this.d[k]; } };
  assert.equal(WF.barModel(store, "oligo"), null, "no bar before a workflow is started");
  WF.start(store, "cloning");
  const m = WF.barModel(store, "pcr-mix");
  assert.deepEqual([m.index, m.total, m.next.tool, m.last], [2, 3, "ligation", false]);
  assert.equal(WF.barModel(store, "ligation").last, true);
  assert.equal(WF.barModel(store, "cells"), null, "a tool outside the workflow shows no bar");
  WF.start(store, "cell-assay");
  assert.equal(WF.barModel(store, "serial-dilution").current.label, "Serial Dilution", "a suite panel counts as its host");
  WF.dismiss(store);
  assert.equal(WF.active(store), null);
});

// ---------- demo lab profile ----------
test("the demo profile adds, then removes, only what it added", () => {
  const { XK, ls } = load(["lab-memory", "demo-profile"]);
  const LM = XK.labMemory;
  LM.setPref("pcrVolumeUl", 50);
  LM.savePreset("pcr-mix", "Mine", { reactions: "3" });
  const fav = JSON.stringify(["qpcr", "timers"]); ls.setItem("xk.favorites", fav);
  const demo = XK.demoProfile.create(LM, ls);
  assert.ok(demo.load().ok && demo.isOn());
  assert.equal(LM.getPrefs().pcrVolumeUl, 25); assert.equal(LM.getPrefs().plateFormat, "96-well");
  assert.deepEqual(LM.getFavorites().sort(), ["fcs-viewer", "pcr-mix", "qpcr", "timers"]);
  assert.equal(LM.getPresets("pcr-mix").length, 2);
  assert.ok(XK.demoProfile.standardOn(ls));
  assert.ok(demo.load().already, "loading twice is harmless");
  demo.reset();
  assert.ok(!demo.isOn() && !XK.demoProfile.standardOn(ls));
  assert.equal(LM.getPrefs().pcrVolumeUl, 50); assert.equal(LM.getPrefs().plateFormat, undefined);
  assert.deepEqual(LM.getFavorites().sort(), ["qpcr", "timers"], "a favorite that was already there stays");
  assert.deepEqual(LM.getPresets("pcr-mix").map((p) => p.name), ["Mine"]);
  assert.equal(LM.getPresets("dilution").length, 0);
});

test("the demo profile carries no key material", () => {
  const text = read("js/lib/demo-profile.js");
  assert.ok(!/-----BEGIN|XOOK-PASS-|"d"\s*:/.test(text));
});

// ---------- demo .fcs ----------
test("the quick demo tube is a labelled, simulated three-tube (Unstained, Control, Treated) 6,000-event CD4 FITC / CD8 PE sample", () => {
  const ctx = {};
  new Function("globalThis", read("js/lib/fcs-gate.js"))(ctx);
  const q = ctx.XK.fcsGate.demoDatasets().quick;
  assert.deepEqual(q.tubes.map((t) => t.role), ["unstained", "sample", "sample"]);
  const ds = q.tubes[1].ds;
  assert.equal(ds.count, 6000);
  const names = ds.channels.map((c) => c.name);
  for (const n of ["FSC-A", "SSC-A", "FITC-A", "PE-A"]) assert.ok(names.includes(n), n);
  assert.deepEqual(ds.channels.filter((c) => c.stain).map((c) => c.stain), ["CD4 FITC", "CD8 PE"]);
  assert.ok(ds.simulated && /simulated/i.test(q.tubes[1].name) && /Simulated data/.test(q.note));
  const fitc = ds.columns[names.indexOf("FITC-A")], pe = ds.columns[names.indexOf("PE-A")];
  let both = 0, cd4 = 0, cd8 = 0;
  for (let i = 0; i < ds.count; i++) { const a = fitc[i] > 3000, b = pe[i] > 3000; if (a && b) both++; if (a) cd4++; if (b) cd8++; }
  assert.ok(cd4 > 900 && cd8 > 450, "both subsets are populated: " + cd4 + ", " + cd8);
  assert.ok(both < 120, "CD4 and CD8 are mutually exclusive apart from spillover: " + both);
});
