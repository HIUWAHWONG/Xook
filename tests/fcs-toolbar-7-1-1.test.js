const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");

test("FCS toolbar: icon gate pills, ellipsized sample name and a tall plot canvas", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/tools/fcs-viewer.js"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "css/app.css"), "utf8");
  for (const id of ["rect", "poly", "quad", "ellipse", "interval"]) assert.match(src, new RegExp('quickBtn\\("' + id + '"'), id);
  assert.match(src, /ON_BAR = \["rect", "poly", "quad", "ellipse", "interval", "lasso", "fquad"\]/);
  assert.match(src, /width: 14, height: 14, class: "fcs-gicon"/);
  assert.match(css, /\.fcs-wrap \.fcs-plothead \.fcs-sampletitle \{[^}]*text-overflow: ellipsis/);
  assert.match(css, /--plot-h: clamp\(340px/);
  assert.doesNotMatch(src, /innerHTML\s*\+=/);
});
