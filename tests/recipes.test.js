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
  assert.strictEqual(slugs.length, 40);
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

// Extra written notes (seo/notes/recipes-*.json) carry more FAQ entries, which join the FAQPage markup.
const NOTES = Object.assign({}, ...require("node:fs").readdirSync(require("node:path").join(__dirname, "..", "seo", "notes"))
  .filter((f) => f.startsWith("recipes-")).map((f) => JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "seo", "notes", f), "utf8"))));

test("the HowTo markup is valid and matches the page", () => {
  for (const slug of slugs) {
    const html = read(slug + "-recipe.html");
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .filter((m) => !/"BreadcrumbList"/.test(m[1]));
    assert.strictEqual(blocks.length, (RECIPES[slug].faq || (NOTES[slug] && NOTES[slug].faq && NOTES[slug].faq.length)) ? 2 : 1, `${slug} JSON-LD block count (HowTo, plus FAQPage when it has a faq)`);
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
    // Each page carries the recipes in its own group and a way to the whole list, so none of them
    // is an orphan and the link graph has a hub rather than forty flat pages.
    const group = RECIPES[slug].group;
    assert.ok(group, `${slug} is in no group`);
    assert.ok(html.includes(">" + group.replace(/&/g, "&amp;")), `${slug} does not name its group`);
    assert.ok(/href="recipes"/.test(html), `${slug} does not link to the full index`);
    const near = slugs.filter((s) => s !== slug && RECIPES[s].group === group);
    for (const other of near) {
      assert.ok(html.includes(`href="${other}-recipe"`), `${slug} does not link to ${other} in its own group`);
    }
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

test("the index page carries every recipe, grouped, and the home page points at it", () => {
  const html = read("recipes.html");
  // Every one of them, by link and by name: the page is the hub the forty landing pages fold into.
  for (const slug of slugs) {
    assert.ok(html.includes(`href="${slug}-recipe"`), `recipes.html does not link to ${slug}`);
    assert.ok(html.includes(RECIPES[slug].h1.replace(/ Recipe$/, "").replace(/&/g, "&amp;")),
      `recipes.html does not name ${slug}`);
  }
  const links = [...html.matchAll(/href="([a-z0-9-]+)-recipe"/g)].map(([, s]) => s);
  assert.strictEqual(new Set(links).size, slugs.length, "every recipe appears exactly once");
  // Four groups, and each recipe in exactly one of them.
  const groups = [...new Set(slugs.map((s) => RECIPES[s].group))];
  assert.strictEqual(groups.length, 4);
  for (const g of groups) assert.ok(html.includes(g.replace(/&/g, "&amp;")), `recipes.html has no ${g} section`);
  // The structured data says it is a list of that many things, which is what a crawler reads.
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(\{"@context".*?CollectionPage.*?\})<\/script>/s)[1]);
  assert.strictEqual(ld.mainEntity.numberOfItems, slugs.length);
  assert.strictEqual(ld.mainEntity.itemListElement.length, slugs.length);
  // In the sitemap, in the offline cache, and one click from the home page.
  assert.ok(read("sitemap.xml").includes("/recipes</loc>"), "the index is not in the sitemap");
  assert.ok(read("sw.js").includes("recipes.html"), "the index is not precached");
  assert.ok(read("js/tools-manifest.js").includes("recipeCount = " + slugs.length),
    "the shell is not told how many recipes there are, so the home page link cannot say");
  assert.ok(read("js/app.js").includes('href: (XK.root || "") + "recipes.html"'), "the home page has no link to it");
});
