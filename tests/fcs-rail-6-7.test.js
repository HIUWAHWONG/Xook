"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("6.7.0: FCS left rail has the preview and quick-action cards above the support card", () => {
  const src = read("js/tools/fcs-viewer.js");
  for (const re of [/Active Population Preview/, /\+ Auto-Gate Cells & Singlets/, /Sync Gates to All Tubes/, /Export Gate Stats \(\.csv\)/, /Save Session \(\.xookflow\)/, /fcs-pv-bars/, /function updatePreview/, /function applyGatesToAll/])
    assert.match(src, re, String(re));
  assert.ok(/sideCard\("Quick Actions", quickActions[\s\S]*sideCard\("Live Cohort Comparison"/.test(src) && !/supportStrip\(true\)/.test(src), "the right column holds no duplicate support card");
  // The live preview is throttled like liveCount and unmapped channels raise a warning through the template mapper.
  assert.match(src, /90 - \(Date\.now\(\) - pv\.at\)/);
  assert.match(src, /G\.mapTemplate\(base, q\.ds\.channels\)/);
  assert.match(src, /could not be mapped/);
  assert.doesNotMatch(src, /innerHTML\s*\+=/);
});

test("6.7.0: one-click plot-style pills, Threshold Cutoff beside the axes, Flow Rate QC naming", () => {
  const src = read("js/tools/fcs-viewer.js"), css = read("css/app.css");
  assert.match(src, /\["pseudocolor", "Pseudocolor"\], \["contour", "Contour"\], \["zebra", "Zebra"\]/);
  for (const re of [/"KDE"/, /"ECDF"/, /Histogram \(overlay\)/, /"More", icon\("chevD", 12\)/]) assert.match(src, re, String(re));
  assert.match(src, /yAxisCtl, swapBtn, xAxisCtl, thrQuick/);
  assert.match(src, /Detect and gate out unstable flow rate \/ clogs over Time/);
  assert.doesNotMatch(src + read("js/lib/tour-content.js") + read("seo/guides/guide-flow-cytometry-gating-mfi.html"), /Flow Anomaly/);
  for (const re of [/\.fcs-pv-row/, /\.fcs-emptybox/, /\.fcs-quickactions/, /\.fcs-stylemore-panel/]) assert.match(css, re, String(re));
});

test("6.7.0: tour and manual follow the moved controls; changelog and version agree", () => {
  const tour = read("js/lib/tour-content.js");
  assert.match(tour, /Threshold Cutoff/);
  assert.match(tour, /plot-style pills/);
  assert.match(read("CHANGELOG.md").split("## 6.6.0")[0], /## 6\.7\.0[\s\S]*\[FCS flow cytometry analyzer\]\(#\/fcs-viewer\)/);
  assert.match(read("CHANGELOG.md"), /## 6\.7\.0/);
});
