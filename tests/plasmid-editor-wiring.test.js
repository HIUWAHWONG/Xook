/* Plasmid editor workbench wiring: lazy libraries, tool registration, cross-link banners on the six single-purpose
 * tools, the featured home card, mobile CSS, SEO text and the no-commercial-names rule for the new files. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("the three plasmid libraries are lazy libs in both the build and the app shell, and the tool needs them", () => {
  for (const f of ["scripts/build-pages.mjs", "js/app.js"]) {
    const s = read(f);
    for (const [id, file] of [["plasmidedit", "plasmid-edit"], ["plasmidclone", "plasmid-clone"], ["plasmidview", "plasmid-view"]]) assert.ok(s.includes(id + ': "js/lib/' + file + '.js"'), f + " " + id);
  }
  const manifest = read("js/tools-manifest.js");
  const m = /"id": "plasmid-editor"[\s\S]*?"src"/.exec(manifest);
  assert.ok(m, "tool is in the manifest");
  for (const n of ["plasmidedit", "plasmidclone", "plasmidview", "abif", "gel"]) assert.ok(m[0].includes('"' + n + '"'), n);
  assert.ok(fs.existsSync(path.join(ROOT, "plasmid-editor-calculator.html")));
});

test("each of the six single-purpose tools keeps working and offers the quiet hand-over button", () => {
  for (const id of ["plasmid-map", "restriction", "cloning-sim", "primer-designer", "gibson", "ab1-viewer"]) {
    const src = read("js/tools/" + id + ".js");
    assert.ok(/plasmidEdit\.banner\(/.test(src), id + " has the banner");
    assert.ok(/needs: \[[^\]]*"plasmidedit"/.test(src), id + " loads the library");
    const seo = JSON.parse(read("seo/tools.json"));
    assert.ok(seo[id].related.includes("plasmid-editor"), id + " links to the workbench");
    assert.ok(seo["plasmid-editor"].related.includes(id), "and the workbench links back");
  }
  const lib = read("js/lib/plasmid-edit.js");
  assert.ok(read("js/lib/workbenches.js").includes("Open in Full Workbench"));
  assert.ok(lib.includes('XK.sendTo("plasmid-editor"'), "the hand-over goes through the shared pipe");
});

test("the featured card on the home page puts the workbench first", () => {
  const app = read("js/app.js");
  assert.ok(/const picks = \["plasmid-editor", /.test(app));
  assert.ok(app.includes('"plasmid-editor": \'<svg'), "it has its own schematic");
  assert.ok(read("js/icons.js").includes('I["plasmid-editor"]'));
});

test("the page text states its limits and uses the plain scientific terms", () => {
  const e = JSON.parse(read("seo/tools.json"))["plasmid-editor"];
  assert.ok(e.title.length >= 40 && e.title.length <= 60, "title length " + e.title.length);
  const all = JSON.stringify(e);
  for (const term of ["GenBank", "Golden Gate", "Sanger", "auto-annotat", "not been verified", "idealised"]) assert.ok(all.toLowerCase().includes(term.toLowerCase()), term);
  const log = read("CHANGELOG.md").split("\n").find((l) => l.startsWith("- ") && l.includes("(#/plasmid-editor)") && /illustrative composites/.test(l));
  assert.ok(log, "changelog bullet links the tool");
  assert.ok(/illustrative composites/.test(log) && /unverified/.test(log), "and says what is not verified");
});

test("mobile layout rules exist: panes stack, touch targets grow, and the map never scrolls the page sideways", () => {
  const css = read("css/app.css");
  assert.ok(/@media \(max-width: 980px\)\s*\{\s*\.pe-grid \{ grid-template-columns: minmax\(0, 1fr\); \}/.test(css));
  assert.ok(/@media \(max-width: 560px\)[\s\S]*\.pe-btn \{ min-height: 40px; \}/.test(css));
  assert.ok(/\.pe-map-svg \{ width: 100%; height: auto;/.test(css));
});

test("none of the new files names a commercial program, and the Support button is untouched", () => {
  const j = (...a) => a.join("");
  const words = [j("snap", "gene"), j("bench", "ling"), j("gene", "ious"), j("vector ", "nti"), j("lase", "rgene"), j("dna", "star"), j("sequ", "encher"), j("chro", "mas"), j("4pe", "aks"), j("serial ", "cloner"), j("clc ", "main"), j("ape ", "plasmid"), j("add", "gene")];
  const re = new RegExp(words.join("|"), "i");
  const files = ["js/lib/plasmid-edit.js", "js/lib/plasmid-clone.js", "js/lib/plasmid-view.js", "js/tools/plasmid-editor.js", "tests/plasmid-editor.test.js", "CHANGELOG.md"];
  for (const f of files) assert.ok(!re.test(read(f)), f);
  assert.ok(!re.test(JSON.stringify(JSON.parse(read("seo/tools.json"))["plasmid-editor"])));
  assert.ok(!re.test(read("plasmid-editor-calculator.html")));
  assert.match(read("plasmid-editor-calculator.html"), /Support Xook/);
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(read("js/tools/plasmid-editor.js") + read("js/lib/plasmid-edit.js")), "no emoji");
});

test("the library says plainly that its sequences are unverified, and the demo plasmids are labelled as composites", () => {
  const lib = read("js/lib/plasmid-edit.js");
  assert.ok(/not been checked against reference records/.test(lib));
  assert.ok(/not\s+the published/.test(lib) || /not the published/.test(lib));
  const names = new Function("globalThis", read("js/lib/nucleic.js") + "\n" + lib + "\nreturn globalThis.XK.plasmidEdit.demos().map((d) => d.meta.header.join(' '));")({}).join(" ");
  assert.ok(/not the published/.test(names) || /not a published/.test(names));
});
