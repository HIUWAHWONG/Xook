/* The reference-table pages (ladder band sizes, enzyme parameters): that they exist, carry the data
 * they claim, and are reachable from the hub, the sitemap, the offline cache and the calculators. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const REF = JSON.parse(read("seo", "reference.json"));
const slugs = Object.keys(REF);
const toolIds = new Set([...read("js", "tools-manifest.js").matchAll(/"id": "([^"]+)"/g)].map(([, id]) => id));
const LADDERS = "Ladders & Markers", ENZYMES = "Restriction Enzymes";
const strip = (h) => h.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&[a-z]+;/g, "");
// The ng column of a DNA ladder table, as numbers.
const masses = (t) => t.rows.map((r) => parseFloat(r[2]));

test("there are 20 reference pages: 10 ladders and 10 enzymes, each with a page and its fields", () => {
  assert.strictEqual(slugs.length, 20);
  assert.strictEqual(slugs.filter((s) => REF[s].group === LADDERS).length, 10);
  assert.strictEqual(slugs.filter((s) => REF[s].group === ENZYMES).length, 10);
  for (const slug of slugs) {
    const r = REF[slug];
    const html = read(slug + "-reference.html");
    for (const key of ["name", "h1", "title", "description", "intro", "tables", "tips", "sources", "related"]) {
      assert.ok(r[key] && r[key].length, `${slug} has no ${key}`);
    }
    // Titles and descriptions are escaped at build time, so an entity in the source would come out doubled.
    assert.ok(!/&amp;|&lt;|&gt;/.test(r.title + r.description + r.h1), `${slug} double-escapes its title`);
    assert.ok(html.includes("<title>"), `${slug} has no title tag`);
    assert.ok(html.includes(`<h1 class="seo-h1">${r.h1.replace(/&/g, "&amp;")}</h1>`), `${slug} does not show its own h1`);
    assert.ok(html.includes(`href="reference"`), `${slug} does not link to the index`);
    for (const t of r.tables) {
      assert.ok(t.rows.length, `${slug}: a table is empty`);
      for (const row of t.rows) assert.strictEqual(row.length, t.head.length, `${slug}: a row does not match its header`);
    }
    for (const s of r.sources) assert.ok(/^https:\/\//.test(s.url) && html.includes(s.url), `${slug} does not show its source ${s.url}`);
    for (const id of r.related) assert.ok(toolIds.has(id), `${slug}: ${id} is not a tool`);
    assert.ok(html.includes(`href="${r.related[0]}-calculator"`), `${slug} has no button into ${r.related[0]}`);
  }
});

test("the page names match the products asked for", () => {
  const want = { "1-kb-plus-dna-ladder": /1 kb Plus/, "1-kb-dna-ladder": /250 to 10,000 bp/, "100-bp-dna-ladder": /100 to 1,517 bp/,
    "50-bp-dna-ladder": /50 to 1,350 bp/, "low-range-dna-ladder": /25 to 766 bp/, "pageruler-plus-protein-ladder": /10 to 250 kDa/,
    "pageruler-unstained-protein-ladder": /10 to 200 kDa/, "precision-plus-dual-color": /10 to 250 kDa/,
    "seeblue-plus2-protein-standard": /SeeBlue Plus2/, "bluestar-prestained-protein-marker": /10 to 180 kDa/,
    "ecori-restriction-enzyme": /^EcoRI/, "bamhi-restriction-enzyme": /^BamHI/, "hindiii-restriction-enzyme": /^HindIII/,
    "xhoi-restriction-enzyme": /^XhoI/, "noti-restriction-enzyme": /^NotI/, "ndei-restriction-enzyme": /^NdeI/,
    "bsai-type-iis-enzyme": /^BsaI/, "bsmbi-type-iis-enzyme": /55 °C/, "dpni-methylation-enzyme": /^DpnI/, "sali-restriction-enzyme": /^SalI/ };
  assert.deepStrictEqual(Object.keys(want).sort(), slugs.slice().sort());
  for (const [slug, re] of Object.entries(want)) assert.ok(re.test(REF[slug].h1), `${slug}: h1 is "${REF[slug].h1}"`);
});

test("DNA ladders carry the band counts and masses that the vendors publish", () => {
  const rows = (slug, i = 0) => REF[slug].tables[i].rows;
  assert.strictEqual(rows("1-kb-plus-dna-ladder", 0).length, 19);
  assert.strictEqual(rows("1-kb-plus-dna-ladder", 1).length, 15);
  assert.strictEqual(rows("1-kb-dna-ladder", 0).length, 14);
  assert.strictEqual(rows("100-bp-dna-ladder").length, 12);
  assert.strictEqual(rows("50-bp-dna-ladder").length, 17);
  assert.strictEqual(rows("low-range-dna-ladder").length, 11);
  // The ng values of each ladder add up to the load they are printed for, which catches a mistyped band.
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const near = (v, w, tol) => assert.ok(Math.abs(v - w) <= tol, `${v} is not ${w} +/- ${tol}`);
  near(sum(masses(REF["1-kb-plus-dna-ladder"].tables[0])), 501, 2);
  near(sum(masses(REF["1-kb-dna-ladder"].tables[1])), 502, 3);
  near(sum(masses(REF["100-bp-dna-ladder"].tables[0])), 502, 3);
  near(sum(masses(REF["50-bp-dna-ladder"].tables[0])), 1000, 3);
  near(sum(masses(REF["low-range-dna-ladder"].tables[0])), 499, 3);
  // Percentages are derived from those masses, so each table adds up to 100.
  for (const slug of ["1-kb-plus-dna-ladder", "100-bp-dna-ladder", "50-bp-dna-ladder", "low-range-dna-ladder"]) {
    near(sum(REF[slug].tables[0].rows.map((r) => parseFloat(r[3]))), 100, 0.6);
  }
  // Spot values straight from the vendor tables.
  assert.deepStrictEqual(rows("1-kb-plus-dna-ladder")[5].slice(1), ["3,001", "60", "12.0%"]);
  assert.strictEqual(rows("1-kb-dna-ladder", 0)[13][1], "250");
  assert.strictEqual(rows("1-kb-dna-ladder", 0)[0][1], "10,000");
});

test("protein ladders carry the band counts the vendors publish", () => {
  const sizes = (slug) => REF[slug].tables[0].rows.map((r) => strip(r[1]).replace(/\D+.*$/, ""));
  assert.deepStrictEqual(sizes("pageruler-plus-protein-ladder"), ["250", "130", "100", "70", "55", "35", "25", "15", "10"]);
  assert.strictEqual(sizes("pageruler-unstained-protein-ladder").length, 14);
  assert.deepStrictEqual(sizes("precision-plus-dual-color"), ["250", "150", "100", "75", "50", "37", "25", "20", "15", "10"]);
  assert.deepStrictEqual(sizes("seeblue-plus2-protein-standard"), ["198", "98", "62", "49", "38", "28", "17", "14", "6", "3"]);
  // The BlueStar vendor documents do not list band sizes, so the page must say so and not invent any.
  const blue = read("bluestar-prestained-protein-marker-reference.html");
  assert.ok(/not listed here/.test(blue), "BlueStar does not say that its band sizes are missing");
});

test("every enzyme page states its site, overhang, buffer, incubation and heat inactivation", () => {
  const SITE = { ecori: "G^AATT_C", bamhi: "G^GATC_C", hindiii: "A^AGCT_T", xhoi: "C^TCGA_G", noti: "GC^GGCC_GC", ndei: "CA^TA_TG", sali: "G^TCGA_C" };
  const HI = { ecori: "65", bamhi: "No", hindiii: "80", xhoi: "65", noti: "65", ndei: "65", sali: "65", dpni: "80", bsmbi: "80" };
  const enzymes = slugs.filter((s) => REF[s].group === ENZYMES);
  for (const slug of enzymes) {
    const text = strip(REF[slug].tables.flatMap((t) => t.rows.map((r) => r.join(" "))).join("\n"));
    for (const word of ["Recognition site", "Incubation", "Recommended buffer", "Heat inactivation", "dam methylation", "dcm methylation", "CpG methylation"]) {
      assert.ok(text.includes(word) || text.toLowerCase().includes(word.toLowerCase()), `${slug} lacks ${word}`);
    }
    const key = slug.split("-")[0];
    if (SITE[key]) assert.ok(text.includes(SITE[key]), `${slug} has the wrong site`);
    if (HI[key]) assert.ok(new RegExp(`Heat inactivation\\s*${HI[key]}`).test(text), `${slug} has the wrong heat inactivation`);
  }
  const cell = (slug, label) => REF[slug].tables[0].rows.find((r) => r[0].startsWith(label));
  assert.ok(strip(cell("bsmbi-type-iis-enzyme", "Incubation")[1]).startsWith("55"), "BsmBI is not 55 C");
  assert.ok(strip(cell("noti-restriction-enzyme", "Recognition site")[1]).includes("8 bp"), "NotI is not an 8-bp cutter");
  assert.ok(cell("ecori-restriction-enzyme", "Overhang")[1].includes("AATT"));
  assert.ok(cell("ndei-restriction-enzyme", "Overhang")[1].includes("TA (2 nt"));
  assert.ok(/GGTCTC\(1\/5\)/.test(JSON.stringify(REF["bsai-type-iis-enzyme"].tables)));
  assert.ok(/CGTCTC\(1\/5\)/.test(JSON.stringify(REF["bsmbi-type-iis-enzyme"].tables)));
  assert.ok(/only when the site is methylated/.test(JSON.stringify(REF["dpni-methylation-enzyme"].tables)));
});

test("every link out of a reference page points at something that exists", () => {
  for (const slug of slugs) {
    const html = read(slug + "-reference.html");
    for (const [, id] of html.matchAll(/href="([a-z0-9-]+)-calculator"/g)) assert.ok(toolIds.has(id), `${slug} links to ${id}, which is not a tool`);
    for (const [, other] of html.matchAll(/href="([a-z0-9-]+)-reference"/g)) assert.ok(REF[other], `${slug} links to ${other}, which is not a reference page`);
    // Every page carries the others in its own group.
    for (const other of slugs.filter((s) => s !== slug && REF[s].group === REF[slug].group)) {
      assert.ok(html.includes(`href="${other}-reference"`), `${slug} does not link to ${other} in its own group`);
    }
    assert.ok(!/\binnerHTML\b/.test(html));
  }
});

test("the pages are in the sitemap and the offline cache", () => {
  const sitemap = read("sitemap.xml"), sw = read("sw.js");
  for (const slug of slugs) {
    assert.ok(sitemap.includes(`/${slug}-reference</loc>`), `${slug} is not in the sitemap`);
    assert.ok(sw.includes(`${slug}-reference.html`), `${slug} is not in the offline cache`);
  }
  assert.ok(sitemap.includes("/reference</loc>") && sw.includes('"reference.html'), "the index is not in the sitemap and cache");
});

test("the index page lists every reference page once, as a CollectionPage", () => {
  const html = read("reference.html");
  const links = [...html.matchAll(/class="recipe-card" href="([a-z0-9-]+)-reference"/g)].map(([, s]) => s);
  assert.deepStrictEqual(links.slice().sort(), slugs.slice().sort(), "every page appears exactly once");
  assert.ok(html.includes("Ladders &amp; Markers") && html.includes("Restriction Enzymes"));
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(\{"@context".*?CollectionPage.*?\})<\/script>/s)[1]);
  assert.strictEqual(ld.mainEntity["@type"], "ItemList");
  assert.strictEqual(ld.mainEntity.numberOfItems, 20);
  assert.strictEqual(ld.mainEntity.itemListElement.length, 20);
  assert.ok(ld.mainEntity.itemListElement.every((x, i) => x.position === i + 1 && /\/[a-z0-9-]+-reference$/.test(x.url)));
});

test("the home page and the three calculators point at the reference tables", () => {
  assert.ok(read("js/tools-manifest.js").includes("referenceCount = 20"), "the shell is not told how many reference pages there are");
  assert.ok(read("js/app.js").includes('href: (LK.root || "") + "reference.html"'), "the home page has no link to the index");
  assert.ok(read("js/app.js").includes('"Reference tables (" + LK.referenceCount + ")"'));
  for (const id of ["restriction", "ligation", "gel-densitometry"]) {
    const html = read(id + "-calculator.html");
    assert.ok(html.includes("<h2>Reference tables</h2>") && html.includes('href="reference"'), `${id} does not link the reference tables`);
    for (const slug of slugs.filter((s) => REF[s].related.includes(id))) assert.ok(html.includes(`href="${slug}-reference"`), `${id} does not link to ${slug}`);
  }
  assert.ok(!read("qpcr-calculator.html").includes("Reference tables"), "and the others do not");
  // restriction and ligation get the enzymes, gel densitometry the ladders.
  assert.ok(read("restriction-calculator.html").includes('href="ecori-restriction-enzyme-reference"'));
  assert.ok(read("gel-densitometry-calculator.html").includes('href="1-kb-plus-dna-ladder-reference"'));
});
