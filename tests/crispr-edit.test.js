/* The Sanger CRISPR editing decomposition: guide location, the NNLS fit and the synthetic worked example. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {};
const load = (f) => new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", f), "utf8"))(root);
load("js/lib/crispr-edit.js");
load("js/lib/pipe-payloads.js");
const C = root.XK.crisprEdit;
const pct = (res, d) => res.rows[d + C.MAX_INDEL].fraction * 100;

test("the guide is found on the forward strand with the cut three bases from the PAM", () => {
  const site = C.locateGuide(C.DEMO_SEQ, C.DEMO_GUIDE);
  assert.strictEqual(site.strand, "+");
  assert.strictEqual(site.start, 58);
  assert.strictEqual(site.cut, 75);
  assert.ok(site.pamOk);
  assert.strictEqual(C.DEMO_SEQ.substr(site.start + 20, 3), "TGG");
});

test("a reverse-strand guide is found in a reverse-complemented read and cuts at the mirrored place", () => {
  const rcSeq = C.rc(C.DEMO_SEQ);
  const site = C.locateGuide(rcSeq, C.DEMO_GUIDE);
  assert.strictEqual(site.strand, "-");
  assert.ok(site.pamOk, "the PAM appears as CCN upstream in the read");
  // The same physical cut: between forward bases 74 and 75, i.e. before index N-75 of the reverse read.
  assert.strictEqual(site.cut, C.DEMO_SEQ.length - 75);
});

test("a guide with a PAM, lower case or spaces is accepted; a missing guide is reported", () => {
  const d = C.demo();
  const ok = C.analyze(d.wt, d.sample, d.guide.toLowerCase().replace(/(.{5})/g, "$1 ") + " TGG");
  assert.ok(ok.ok);
  const bad = C.analyze(d.wt, d.sample, "ACGTACGTACGTACGTACGT");
  assert.strictEqual(bad.ok, false);
  assert.ok(/not found/.test(bad.alerts[0].text));
  assert.strictEqual(C.analyze(d.wt, d.sample, "ACGT").ok, false);
});

test("the worked example recovers 40% WT / 35% -1 bp / 25% +1 bp to within 3 percentage points", () => {
  const d = C.demo();
  const r = C.analyze(d.wt, d.sample, d.guide);
  assert.ok(r.ok);
  assert.ok(Math.abs(pct(r, 0) - 40) < 3, "WT " + pct(r, 0));
  assert.ok(Math.abs(pct(r, -1) - 35) < 3, "-1 " + pct(r, -1));
  assert.ok(Math.abs(pct(r, 1) - 25) < 3, "+1 " + pct(r, 1));
  assert.ok(Math.abs(r.totalEditing * 100 - 60) < 3);
  assert.ok(r.r2 > 0.95);
  assert.ok(r.baselineMatch > 0.9);
  assert.deepStrictEqual(r.alerts, [], "a clean demo raises no alerts");
});

test("the frameshift score counts only indels that are not a multiple of three", () => {
  const seq = C.DEMO_SEQ, cut = C.locateGuide(seq, C.DEMO_GUIDE).cut;
  const wt = C.mixTrace(seq, cut, { 0: 1 }, { seed: 3 });
  // 30% WT, 30% -3 bp (in frame), 25% -2 bp, 15% +4 bp (the last two shift the frame).
  const ed = C.mixTrace(seq, cut, { 0: 0.3, "-3": 0.3, "-2": 0.25, "4": 0.15 }, { seed: 5 });
  const r = C.analyze(wt, ed, C.DEMO_GUIDE);
  assert.ok(r.ok);
  assert.ok(Math.abs(r.frameshift * 100 - 40) < 4, "frameshift " + r.frameshift * 100);
  assert.ok(Math.abs(r.inframe * 100 - 30) < 4, "in frame " + r.inframe * 100);
  assert.ok(Math.abs(r.frameshift + r.inframe - r.totalEditing) < 1e-9);
  assert.ok(Math.abs(r.frameshiftOfEdited - r.frameshift / r.totalEditing) < 1e-9);
  assert.strictEqual(C.indelClass(-3), "inframe");
  assert.strictEqual(C.indelClass(-2), "frameshift");
  assert.strictEqual(C.indelClass(0), "wt");
});

test("an edited read from the reverse strand is decomposed the same way", () => {
  const rcSeq = C.rc(C.DEMO_SEQ), site = C.locateGuide(rcSeq, C.DEMO_GUIDE);
  const wt = C.mixTrace(rcSeq, site.cut, { 0: 1 }, { seed: 11 });
  const ed = C.mixTrace(rcSeq, site.cut, { 0: 0.5, "-2": 0.3, "1": 0.2 }, { seed: 13 });
  const r = C.analyze(wt, ed, C.DEMO_GUIDE);
  assert.ok(r.ok && r.site.strand === "-");
  assert.ok(Math.abs(pct(r, -2) - 30) < 4, "-2 " + pct(r, -2));
  assert.ok(Math.abs(pct(r, 1) - 20) < 4, "+1 " + pct(r, 1));
  assert.ok(Math.abs(r.frameshift * 100 - 50) < 4);
});

test("an unedited sample reads as no editing, and below 5% a caveat is raised", () => {
  const d = C.demo();
  const none = C.analyze(d.wt, C.mixTrace(C.DEMO_SEQ, 75, { 0: 1 }, { seed: 23 }), d.guide);
  assert.ok(none.ok);
  assert.ok(none.totalEditing < 0.05, "background " + none.totalEditing);
  assert.ok(none.alerts.some((a) => /below about 5%/.test(a.text || a)));
});

test("mismatched reads raise the baseline alert and unrelated reads cannot be aligned", () => {
  const d = C.demo();
  // Upstream sequence scrambled in the sample: same length, different bases.
  const other = C.mixTrace(C.rc(C.DEMO_SEQ).slice(0, C.DEMO_SEQ.length), 75, { 0: 1 }, { seed: 2 });
  const r = C.analyze(d.wt, other, d.guide);
  assert.ok(!r.ok || r.alerts.some((a) => a.level === "err"));
});

test("a read that ends right after the cut is refused rather than fitted", () => {
  const d = C.demo();
  const short = C.mixTrace(C.DEMO_SEQ.slice(0, 85), 75, { 0: 1 }, { seed: 4 });
  const r = C.analyze(d.wt, short, d.guide);
  assert.strictEqual(r.ok, false);
  assert.ok(r.alerts.some((a) => a.level === "err"));
});

test("NNLS recovers non-negative weights and never returns a negative one", () => {
  const X = [[1, 0, 1], [0, 1, 1], [1, 1, 0], [2, 1, 1]];
  const w = C.nnls(X, [3, 4, 5, 8]);
  assert.ok(w.every((v) => v >= 0));
  const fit = X.map((r) => r.reduce((s, v, j) => s + v * w[j], 0));
  fit.forEach((v, i) => assert.ok(Math.abs(v - [3, 4, 5, 8][i]) < 1e-6));
  const neg = C.nnls([[1, 0], [0, 1]], [2, -3]);
  assert.deepStrictEqual(neg.map((v) => +v.toFixed(9)), [2, 0]);
});

test("the guide hand-over from the sgRNA finder validates and fills", () => {
  const D = root.XK.pipeData;
  const p = D.fromGuide({ guide: C.DEMO_GUIDE.toLowerCase(), pam: "tgg", strand: "-", pos: 59 });
  assert.deepStrictEqual(p, { guide: C.DEMO_GUIDE, pam: "TGG", strand: "-", pos: 59 });
  assert.strictEqual(D.fromGuide({ guide: "ACGT" }), null);
  assert.strictEqual(D.crisprEditFill(p).guide, C.DEMO_GUIDE);
  assert.strictEqual(D.crisprEditFill({ guide: "x" }), null);
});
