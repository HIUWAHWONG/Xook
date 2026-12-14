/* The reagent recipe pages: that they exist, say what they claim, and are reachable. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const RECIPES = JSON.parse(read("seo", "recipes.json"));
const slugs = Object.keys(RECIPES);
const toolIds = new Set([...read("js", "tools-manifest.js").matchAll(/"id": "([^"]+)"/g)].map(([, id]) => id));

test("every recipe has a page, a title, a description and three volumes", () => {
  assert.strictEqual(slugs.length, 15);
  for (const slug of slugs) {
    const r = RECIPES[slug];
    const html = read(slug + "-recipe.html");
    for (const key of ["h1", "title", "description", "intro", "rows", "steps", "pitfalls"]) {
      assert.ok(r[key] && r[key].length, `${slug} has no ${key}`);
    }
    // Titles and descriptions are escaped when the page is built, so an entity in the source would
    // come out doubled. The body is raw, so there it has to be an entity.
    assert.ok(!/&amp;|&lt;|&gt;/.test(r.title + r.description), `${slug} double-escapes its title`);
    assert.ok(html.includes("<title>"), `${slug} has no title tag`);
    assert.ok(html.includes(r.h1), `${slug} does not show its own h1`);
    // Every quantity row gives a component and all three volumes.
    for (const row of r.rows) assert.strictEqual(row.length, 4, `${slug}: a row is not component + 3 volumes`);
    // The last row is always what it is made up to volume with - water for most, PBS for the fixative.
    assert.ok(r.rows.some((x) => /,\s*to$/i.test(x[0])), `${slug} never says what to make it up with`);
  }
});

test("the HowTo markup is valid and matches the page", () => {
  for (const slug of slugs) {
    const html = read(slug + "-recipe.html");
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.strictEqual(blocks.length, 1, `${slug} should carry one JSON-LD block`);
    const d = JSON.parse(blocks[0][1]);
    assert.strictEqual(d["@type"], "HowTo");
    assert.strictEqual(d.name, RECIPES[slug].h1);
    assert.strictEqual(d.step.length, RECIPES[slug].steps.length);
    d.step.forEach((s, i) => {
      assert.strictEqual(s.position, i + 1);
      assert.ok(s.text.length > 0);
      assert.ok(!/<[a-z]/i.test(s.text), "step text is plain, not markup");
    });
    assert.ok(d.supply.length > 0, `${slug} lists no supplies`);
    assert.ok(d.url.endsWith(slug + "-recipe"));
  }
});

test("every link out of a recipe points at something that exists", () => {
  for (const slug of slugs) {
    const html = read(slug + "-recipe.html");
    for (const [, id] of html.matchAll(/href="([a-z0-9-]+)-calculator"/g)) {
      assert.ok(toolIds.has(id), `${slug} links to ${id}, which is not a tool`);
    }
    for (const [, other] of html.matchAll(/href="([a-z0-9-]+)-recipe"/g)) {
      assert.ok(RECIPES[other], `${slug} links to ${other}, which is not a recipe`);
    }
    // Each page carries the index of the others, so none of them is an orphan.
    assert.ok(html.includes("Common lab recipes"), `${slug} has no index of the others`);
    for (const id of RECIPES[slug].related) assert.ok(toolIds.has(id), `${slug}: ${id} is not a tool`);
  }
});

test("the recipes are in the sitemap and the offline cache, and reachable from the tools", () => {
  const sitemap = read("sitemap.xml"), sw = read("sw.js");
  for (const slug of slugs) {
    assert.ok(sitemap.includes(`/${slug}-recipe</loc>`), `${slug} is not in the sitemap`);
    assert.ok(sw.includes(`${slug}-recipe.html`), `${slug} is not in the offline cache`);
  }
  // The three tools someone opens while making a reagent up carry the index.
  for (const id of ["buffers", "molarity", "dilution"]) {
    assert.ok(read(id + "-calculator.html").includes("Common lab recipes"), `${id} does not link the recipes`);
  }
  assert.ok(!read("qpcr-calculator.html").includes("Common lab recipes"), "and the others do not");
});
