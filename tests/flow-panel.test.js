/* Flow panel maths: the spillover estimate, bench alerts, scoring and the controls checklist. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = {};
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/flowpanel.js"), "utf8"))(root);
const FP = root.XK.flowPanel;
const dye = (id) => FP.byId(id);
const ch = (d, antigen, abundance) => ({ dye: d, antigen, abundance });

test("the database holds the requested dyes with sane values", () => {
  const need = ["BV421", "Pacific Blue", "FITC", "AF488", "PE", "PE-Texas Red", "PerCP-Cy5.5", "PE-Cy7", "APC", "AF647", "APC-Cy7"];
  for (const id of need) {
    const d = dye(id);
    assert.ok(d, id + " exists");
    assert.ok(d.brightness >= 1 && d.brightness <= 5, id + " brightness is 1-5");
    assert.ok([405, 488, 561, 640].includes(d.laser), id + " laser");
    assert.ok(FP.detectorFor(d, {}).w > 0);
  }
  assert.strictEqual(dye("PE").brightness, 5);
  assert.strictEqual(dye("BV421").brightness, 5);
  assert.deepStrictEqual(FP.DYES.filter((d) => d.tandem).map((d) => d.id).sort(), ["APC-Cy7", "PE-Cy7", "PE-Texas Red", "PerCP-Cy5.5"]);
});

test("emission fractions are probabilities and add up across the whole spectrum", () => {
  for (const d of FP.DYES) {
    const all = FP.emissionBetween(d, 200, 5000);
    assert.ok(Math.abs(all - 1) < 1e-5, d.id + " total emission is 1, got " + all);
    assert.ok(FP.emissionBetween(d, 0, 100) < 1e-6);
  }
});

test("FITC spills into PE on the blue laser, and the yellow-green laser removes most of it", () => {
  const blue = FP.spillover(dye("FITC"), dye("PE"), { yg: false });
  const yg = FP.spillover(dye("FITC"), dye("PE"), { yg: true });
  assert.ok(blue > FP.SPILL_MOD && blue < 60, "FITC into PE is a clear but partial overlap: " + blue);
  assert.ok(yg < blue / 10, "561 nm excitation of FITC is negligible: " + yg);
});

test("neighbouring dyes overlap more than distant ones, and different lasers do not talk", () => {
  assert.ok(FP.spillover(dye("PE"), dye("PE-Texas Red"), {}) > FP.spillover(dye("PE"), dye("PE-Cy7"), {}));
  assert.ok(FP.spillover(dye("FITC"), dye("PE"), {}) > FP.spillover(dye("FITC"), dye("PerCP-Cy5.5"), {}));
  assert.strictEqual(FP.spillover(dye("BV421"), dye("FITC"), {}) < 0.01, true);
  assert.ok(FP.spillover(dye("APC"), dye("BV421"), {}) < 0.01, "red laser does not excite violet detectors");
});

test("long-wave tails: PE reaches PerCP-Cy5.5 at a realistic 15-22%, and FITC/APC neighbours stay plausible", () => {
  const peIntoPercp = FP.spillover(dye("PE"), dye("PerCP-Cy5.5"), {});
  assert.ok(peIntoPercp >= 15 && peIntoPercp <= 22, "PE into PerCP-Cy5.5: " + peIntoPercp);
  const fitcIntoPe = FP.spillover(dye("FITC"), dye("PE"), {});
  assert.ok(fitcIntoPe >= 10 && fitcIntoPe <= 40, "FITC into PE: " + fitcIntoPe);
  const apcIntoApcCy7 = FP.spillover(dye("APC"), dye("APC-Cy7"), {});
  assert.ok(apcIntoApcCy7 >= 1 && apcIntoApcCy7 <= 10, "APC into APC-Cy7: " + apcIntoApcCy7);
  // The tail is asymmetric: the same distance on the blue side gives far less.
  assert.ok(FP.emissionBetween(dye("PE"), 675, 715) > 5 * FP.emissionBetween(dye("PE"), 441, 481));
});

test("a tandem leaks its donor, so the tandem into its donor channel exceeds the reverse", () => {
  const apcCy7IntoApc = FP.spillover(dye("APC-Cy7"), dye("APC"), {});
  const apcIntoApcCy7 = FP.spillover(dye("APC"), dye("APC-Cy7"), {});
  assert.ok(apcCy7IntoApc > FP.SPILL_MOD, "APC-Cy7 into APC: " + apcCy7IntoApc);
  assert.ok(apcCy7IntoApc > apcIntoApcCy7 * 2);
  assert.ok(FP.spillover(dye("PE-Cy7"), dye("PE"), {}) > FP.spillover(dye("PE"), dye("PE-Cy7"), {}));
});

test("spilloverMatrix is square, has a null diagonal and skips unknown dyes", () => {
  const m = FP.spilloverMatrix([ch("FITC"), ch("PE"), ch("nonsense")], {});
  assert.strictEqual(m.length, 3);
  assert.strictEqual(m[0][0], null);
  assert.ok(m[0][1] > 0);
  assert.strictEqual(m[0][2], null);
  assert.strictEqual(m[2][0], null);
});

test("two dyes in one detector are reported as a clash", () => {
  assert.deepStrictEqual(FP.detectorClashes([ch("FITC"), ch("AF488"), ch("PE")], {}), [[0, 1]]);
  assert.deepStrictEqual(FP.detectorClashes([ch("BV421"), ch("Pacific Blue")], {}), [[0, 1]]);
  assert.deepStrictEqual(FP.detectorClashes([ch("FITC"), ch("PE")], {}), []);
  assert.deepStrictEqual(FP.detectorClashes([ch("PE-Cy7"), ch("APC-Cy7")], {}), [], "same filter, different laser");
  const alerts = FP.panelAlerts([ch("FITC", "CD4", "High"), ch("AF488", "CD8", "High")], {});
  assert.ok(alerts.some((a) => a.kind === "clash" && a.level === "err"));
});

test("a bright-dye-on-high-antigen next to a weak marker raises the masking alert", () => {
  const alerts = FP.panelAlerts([ch("PE", "CD3", "High"), ch("PE-Texas Red", "IL-17A", "Low")], {});
  const a = alerts.find((x) => x.kind === "bright-dye");
  assert.ok(a, "alert present");
  assert.ok(/IL-17A/.test(a.text) && /PE/.test(a.text));
  // A weak marker that gets no spillover does not trigger it.
  const quiet = FP.panelAlerts([ch("PE", "CD3", "High"), ch("APC", "IL-17A", "Low")], {});
  assert.ok(!quiet.some((x) => x.kind === "bright-dye"));
});

test("a weak antigen on a dim dye raises the dim-dye alert, a bright dye does not", () => {
  assert.ok(FP.panelAlerts([ch("PerCP-Cy5.5", "Foxp3", "Low"), ch("BV421", "CD3", "High")], {}).some((a) => a.kind === "dim-dye"));
  assert.ok(FP.panelAlerts([ch("Pacific Blue", "Foxp3", "Low"), ch("APC", "CD3", "High")], {}).some((a) => a.kind === "dim-dye"));
  assert.ok(!FP.panelAlerts([ch("PE", "Foxp3", "Low"), ch("APC", "CD3", "High")], {}).some((a) => a.kind === "dim-dye"));
  assert.ok(FP.panelAlerts([ch("FITC", "X", "Tertiary"), ch("APC", "CD3", "High")], {}).some((a) => a.kind === "dim-dye"), "tertiary on a 3 dye");
});

test("tandem dyes raise one degradation alert naming them, and plain dyes do not", () => {
  const alerts = FP.panelAlerts([ch("PE-Cy7", "CD25", "Medium"), ch("APC-Cy7", "CD45", "High"), ch("PerCP-Cy5.5", "CD8", "Medium"), ch("FITC", "CD4", "High")], {});
  const t = alerts.filter((a) => a.kind === "tandem");
  assert.strictEqual(t.length, 1);
  for (const n of ["PE-Cy7", "APC-Cy7", "PerCP-Cy5.5"]) assert.ok(t[0].text.includes(n), n);
  assert.ok(!t[0].text.includes("FITC"));
  assert.ok(!FP.panelAlerts([ch("FITC", "CD4", "High"), ch("APC", "CD8", "High")], {}).some((a) => a.kind === "tandem"));
});

test("scoring ranks a clean panel above a clashing or masked one", () => {
  const clean = [ch("BV421", "CD3", "High"), ch("FITC", "CD4", "High"), ch("APC", "CD8", "Medium")];
  const masked = [ch("BV421", "CD3", "High"), ch("FITC", "CD4", "High"), ch("PE", "IL-17A", "Tertiary")];
  const clash = [ch("FITC", "CD4", "High"), ch("AF488", "CD8", "High")];
  const sClean = FP.scorePanel(clean, {}), sMasked = FP.scorePanel(masked, {}), sClash = FP.scorePanel(clash, {});
  assert.ok(sClean.score > sMasked.score, `${sClean.score} > ${sMasked.score}`);
  assert.ok(sMasked.score > sClash.score);
  for (const s of [sClean, sMasked, sClash]) assert.ok(s.score >= 0 && s.score <= 100);
  assert.strictEqual(sClash.clashes, 1);
  assert.deepStrictEqual(sMasked.worst[0] && [sMasked.worst[0].from, sMasked.worst[0].to], [1, 2], "FITC into PE is the worst pair");
  assert.ok(FP.scorePanel(masked, { yg: true }).score > sMasked.score, "the 561 nm laser helps");
});

test("the checklist has an unstained tube, one single stain per dye and one FMO per dye", () => {
  const panel = FP.EXAMPLE;
  const cl = FP.compensationChecklist(panel, {});
  const by = (t) => cl.rows.filter((r) => r.type === t);
  assert.strictEqual(by("Unstained").length, 1);
  assert.strictEqual(by("Single stain").length, panel.length);
  assert.strictEqual(by("FMO").length, panel.length);
  assert.ok(cl.rows.every((r) => r.method && r.priority && r.note));
  assert.ok(by("Single stain").find((r) => /APC-Cy7/.test(r.name)).method === "Comp beads", "tandem uses beads");
  assert.ok(by("Single stain").find((r) => /CD4 \(FITC\)/.test(r.name)).method.startsWith("Cells"), "abundant antigen allows cells");
  assert.ok(by("Single stain").find((r) => /IL-17A/.test(r.name)).method === "Comp beads", "low antigen uses beads");
  assert.strictEqual(by("FMO").find((r) => /IL-17A/.test(r.name)).priority, "Essential");
  assert.ok(cl.text.split("\n").length === cl.rows.length + 1, "copy text has a title and one line a row");
});

test("normaliseChannel tolerates junk and the summary line stays one line", () => {
  const c = FP.normaliseChannel({ dye: "nope", antigen: "  CD4 ", abundance: "weird" });
  assert.strictEqual(c.dye, null);
  assert.strictEqual(c.antigen, "CD4");
  assert.strictEqual(c.abundance, "Medium");
  const line = FP.summaryLine(FP.EXAMPLE, {});
  assert.ok(!line.includes("\n"));
  assert.ok(/6-colour panel/.test(line) && /estimates/.test(line));
});

test("no source file carries CJK text or a stray LK namespace", () => {
  for (const f of ["js/lib/flowpanel.js", "js/tools/flow-panel.js"]) {
    const s = fs.readFileSync(path.join(__dirname, "..", f), "utf8");
    assert.ok(!/[㐀-鿿]/.test(s), f + " has no CJK");
    assert.ok(!/\bLK\b/.test(s), f + " does not use LK");
    assert.ok(!/innerHTML\s*\+=/.test(s), f);
  }
});
