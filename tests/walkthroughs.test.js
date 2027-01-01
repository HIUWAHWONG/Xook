/* Home page lab walkthroughs: the data behind the cards, the links they open, and the scenario text on tool pages. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
require("../js/lib/onboarding.js");
const O = globalThis.XK.onboarding;
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const seo = JSON.parse(read("seo/tools.json"));
const manifest = read("js/tools-manifest.js");
const toolIds = [...manifest.matchAll(/"id": "([^"]+)",\n(?!\s*"host")/g)].map((m) => m[1]);

test("three walkthroughs, each with a title, a real paragraph and a Try this workflow link", () => {
  assert.strictEqual(O.WALKTHROUGHS.length, 3);
  assert.deepStrictEqual(O.WALKTHROUGHS.map((w) => w.title), [
    "From One Stock Tube to Safe 96-Well Dosing",
    "Turn Raw Plate & qPCR Readings into Publication Figures",
    "Zero-Code Sanger CRISPR & Transcriptome Visualization"]);
  for (const w of O.WALKTHROUGHS) {
    assert.ok(w.text.length > 200, w.id + " needs a readable intro paragraph");
    assert.match(w.href, /^#\/[a-z0-9-]+(\?.+)?$/);
  }
});

test("every tool a walkthrough names exists, and the link opens the first of them", () => {
  for (const w of O.WALKTHROUGHS) {
    for (const id of w.tools) assert.ok(toolIds.includes(id), id + " is not a tool");
    assert.strictEqual(w.href.slice(2).split("?")[0], w.tools[0] === "plate-reader-analyzer" ? "qpcr-plate" : w.tools[0]);
  }
});

test("the dosing link fills fields the serial dilution tool really has", () => {
  const params = new URLSearchParams(O.WALKTHROUGHS[0].href.split("?")[1]);
  const src = read("js/lib/panel-serial-dilution.js");
  const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const labels = [...src.matchAll(/label: "([^"]+)"/g)].map((m) => slug(m[1]));
  for (const k of params.keys()) if (k !== "tab") assert.ok(labels.includes(k), k + " is not a serial-dilution field");
});

test("a ?try=1 link finds a sample button in each tool it targets", () => {
  for (const id of ["qpcr-plate", "crispr-edit", "de-analysis"]) {
    const labels = [...read("js/tools/" + id + ".js").matchAll(/"(Load [^"]+)"/g)].map((m) => m[1]);
    // The shared sample bar (XK.sampleLoader) renders the "Try Sample Data" button for tools that mount it.
    if (/(?:sample: \{|sampleLoader\.bar\(\{)\s*id: "/.test(read("js/tools/" + id + ".js"))) labels.push("Try Sample Data");
    assert.ok(labels.some((l) => O.SAMPLE_BUTTON.test(l)), id + " has no Load example/demo button");
  }
  assert.ok(!O.SAMPLE_BUTTON.test("Clear"));
});

test("the home page builds the section above the category grid", () => {
  const app = read("js/app.js");
  assert.ok(app.includes("New here? Start with a real lab walkthrough"));
  assert.ok(app.includes("Try this workflow"));
  assert.ok(app.indexOf("const walk = walkthroughCards();") < app.indexOf("for (const c of categories()) section"));
});

test("every tool page carries a FAQ and a bench guide; walkthrough tools carry a scenario", () => {
  for (const id of toolIds) {
    assert.ok(seo[id] && seo[id].guide, id + " has no guide");
    assert.ok(seo[id].faq && seo[id].faq.length >= 1, id + " has no FAQ");
  }
  for (const w of O.WALKTHROUGHS) for (const id of w.tools) assert.ok(seo[id].scenario, id + " has no scenario");
});

test("built tool pages render the scenario and FAQ below the interface", () => {
  for (const id of ["cfu", "solution-dilution", "plate-reader-analyzer"]) {
    const html = read(id + "-calculator.html");
    assert.ok(html.includes("A typical bench scenario"), id);
    assert.ok(html.indexOf("A typical bench scenario") > html.indexOf("seo-h1"), id);
  }
});
