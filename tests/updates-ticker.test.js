/* The home page update capsule is fed by XK.updates, which the build derives from CHANGELOG.md.
   These tests cover the bullet parser and that the generated js/version.js carries the queue. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { parseChangelog, parseRecentTools, versionScript, MAX_UPDATES } = require("../scripts/changelog-updates.js");

const root = path.join(__dirname, "..");
const SAMPLE = [
  "# Changelog", "",
  "- [Ignored before any heading](#/nope) never counts.", "",
  "## 3.4.0 (2026-12-20)", "",
  "- [Gene Venn diagram (2 &amp; 3 sets)](#/venn) now has a switch. A second sentence is dropped.",
  "- [Today&#39;s Bench Log](#/log) keeps today&#39;s runs.",
  "- A bullet without a link is not an update.",
  "* [Star bullets](#/old) are prose and ignored.", "",
  "## 3.3.0 (2026-12-15)", "",
  "- **Bold lead** [Gel simulator](#/gel-sim) runs `agarose` gels.",
].join("\n");

test("only linked '- ' bullets under a version heading become updates, newest first", () => {
  const u = parseChangelog(SAMPLE);
  assert.deepStrictEqual(u.map((x) => x.href), ["#/venn", "#/log", "#/gel-sim"]);
  assert.deepStrictEqual(u.map((x) => x.version), ["3.4.0", "3.4.0", "3.3.0"]);
  assert.strictEqual(u[0].date, "2026-12-20");
});

test("entities are decoded and the description is one short sentence", () => {
  const u = parseChangelog(SAMPLE);
  assert.strictEqual(u[0].title, "Gene Venn diagram (2 & 3 sets)");
  assert.strictEqual(u[0].text, "now has a switch.");
  assert.strictEqual(u[1].title, "Today's Bench Log");
  assert.strictEqual(u[1].text, "keeps today's runs.");
  assert.strictEqual(u[2].text, "Bold lead runs agarose gels.", "markdown marks are stripped");
});

test("the queue is capped and long descriptions are cut on a word", () => {
  const many = "## 1.0.0 (2026-01-01)\n" + Array.from({ length: 20 }, (_, n) => `- [Tool ${n}](#/t${n}) text`).join("\n");
  assert.strictEqual(parseChangelog(many).length, MAX_UPDATES);
  assert.strictEqual(parseChangelog(many, 3).length, 3);
  const long = parseChangelog("## 1.0.0\n- [T](#/t) " + "word ".repeat(60))[0];
  assert.ok(long.text.length <= 141 && long.text.endsWith("…"));
});

test("the generated version script exposes XK.version and XK.updates", () => {
  const sandbox = {}; sandbox.globalThis = sandbox; vm.createContext(sandbox);
  vm.runInContext(versionScript("9.9.9", parseChangelog(SAMPLE)), sandbox);
  assert.strictEqual(sandbox.XK.version, "9.9.9");
  assert.strictEqual(sandbox.XK.updates.length, 3);
  assert.strictEqual(sandbox.XK.updates[1].href, "#/log");
});

test("the committed js/version.js matches the real changelog", () => {
  const sandbox = {}; sandbox.globalThis = sandbox; vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, "js", "version.js"), "utf8"), sandbox);
  const expected = parseChangelog(fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8"));
  assert.ok(expected.length >= 5, "the changelog has linked update bullets");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sandbox.XK.updates)), expected, "run npm run build");
  for (const id of ["molarity", "pca", "enrichment-plot", "cloning-sim"]) {
    assert.ok(expected.some((x) => x.href === "#/" + id), `${id} is announced`);
  }
  for (const u of expected) {
    if (u.href === "#/log") continue;
    const id = u.href.slice(2);
    assert.ok(fs.existsSync(path.join(root, "js", "tools", id + ".js")), `${u.href} points at a real tool`);
  }
});

test("recent tools are the route links of the newest two versions, deduplicated, without the log drawer", () => {
  assert.deepStrictEqual(parseRecentTools(SAMPLE), ["venn", "old", "gel-sim"]);
  assert.deepStrictEqual(parseRecentTools(SAMPLE, 1), ["venn", "old"]);
  const three = SAMPLE + "\n\n## 3.2.0 (2026-12-01)\n\n- [Old tool](#/ancient) was here.";
  assert.ok(!parseRecentTools(three).includes("ancient"), "older versions rotate out");
  assert.ok(!parseRecentTools(three, 3).includes("log"));
  assert.deepStrictEqual(parseRecentTools("- [x](#/before-heading)\n## 1.0.0\nplain"), []);
});

test("the generated version script and the committed js/version.js carry XK.recentTools", () => {
  const sandbox = {}; sandbox.globalThis = sandbox; vm.createContext(sandbox);
  vm.runInContext(versionScript("9.9.9", [], ["venn", "gel-sim"]), sandbox);
  assert.deepStrictEqual(Array.from(sandbox.XK.recentTools), ["venn", "gel-sim"]);
  const real = {}; real.globalThis = real; vm.createContext(real);
  vm.runInContext(fs.readFileSync(path.join(root, "js", "version.js"), "utf8"), real);
  const expected = parseRecentTools(fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8"));
  assert.ok(expected.includes("doseresponse"), "the newest changelog bullet links the table-entry update");
  assert.ok(expected.includes("de-analysis"), "the newest changelog bullet links the dirty-data and Pin baseline update");
  assert.deepStrictEqual(Array.from(real.XK.recentTools), expected, "run npm run build");
  for (const id of expected) assert.ok(fs.existsSync(path.join(root, "js", "tools", id + ".js")), id + " is a real tool");
});
