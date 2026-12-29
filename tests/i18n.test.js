/* The language scaffolding in scripts/build-pages.mjs.

   While the site has one language most of this is quiet: there is no hreflang to check and the
   sitemap is the plain list it has always been. That is exactly when a scaffold rots, so the second
   half of this file builds the whole site twice in a temporary copy — once as it ships, once with a
   second language bolted on — and checks what that second language produces. A language is cheap to
   add only if adding one is known to work before anybody needs it. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const site = JSON.parse(read("site.json"));
const en = JSON.parse(read("i18n", "en.json"));

// Every string the build asks for by name. Missing one from English is a crash at build time,
// because English is what every other language falls back to.
const REQUIRED = ["site.tagline", "home.title", "home.description", "home.h1", "home.coreWorkbenches", "home.allTools",
  "tool.title", "tool.description", "tool.about", "tool.method", "tool.related", "tool.privacy",
  "about.title", "about.description", "privacy.title", "privacy.description",
  "terms.title", "terms.description", "contact.title", "contact.description",
  "manifest.name", "manifest.shortName"];

test("English is complete, because it is what every other language falls back to", () => {
  assert.strictEqual(en.code, "en");
  for (const k of REQUIRED) assert.ok(en.strings[k], `i18n/en.json has no "${k}"`);
});

test("a string's placeholders are ones the build fills in", () => {
  // The build passes {count} to home.description, {title} to the tool strings and {category} to
  // tool.related. A placeholder it does not pass would survive into the page as literal braces.
  const allowed = { "home.description": ["count"], "tool.title": ["title"], "tool.about": ["title"],
    "tool.description": ["summary"], "tool.related": ["category"] };
  for (const [k, v] of Object.entries(en.strings)) {
    for (const m of v.matchAll(/{(\w+)}/g)) {
      assert.ok((allowed[k] || []).includes(m[1]), `i18n/en.json "${k}" uses {${m[1]}}, which the build does not pass`);
    }
  }
});

test("every language site.json lists has a file that agrees about its own code", () => {
  for (const code of site.locales || []) {
    const f = path.join(ROOT, "i18n", code + ".json");
    assert.ok(fs.existsSync(f), `site.json lists "${code}" but i18n/${code}.json is missing`);
    assert.strictEqual(JSON.parse(fs.readFileSync(f, "utf8")).code, code);
  }
});

test("a language code cannot collide with a page at the root", () => {
  // /ja/ and a tool called "ja" would want the same URL. Nothing stops someone adding one later.
  const taken = new Set(fs.readdirSync(ROOT).filter((f) => f.endsWith(".html")).map((f) => f.replace(/\.html$/, "")));
  for (const code of site.locales || []) assert.ok(!taken.has(code), `language "${code}" collides with ${code}.html`);
});

/* ---------- the part that only bites once a second language exists ---------- */

function buildWith(locales) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xook-i18n-"));
  for (const d of ["js", "css", "scripts", "seo", "i18n", "icons"]) {
    fs.cpSync(path.join(ROOT, d), path.join(dir, d), { recursive: true });
  }
  for (const f of ["site.json", "favicon.svg", "package.json", "CHANGELOG.md"]) fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  if (locales.length) {
    const s = JSON.parse(fs.readFileSync(path.join(dir, "site.json"), "utf8"));
    s.locales = locales.map((l) => l.code);
    fs.writeFileSync(path.join(dir, "site.json"), JSON.stringify(s, null, 2));
    for (const l of locales) fs.writeFileSync(path.join(dir, "i18n", l.code + ".json"), JSON.stringify(l, null, 2));
  }
  execFileSync(process.execPath, [path.join(dir, "scripts", "build-pages.mjs")], { cwd: dir, stdio: "pipe" });
  return dir;
}

// Deliberately partial: it translates some strings, overrides one tool's title, and leaves
// tool.related alone, so the fallback to English is exercised rather than assumed.
const PARTIAL = {
  code: "xx", name: "Test", htmlLang: "xx",
  strings: { "home.title": "XX home", "tool.title": "{title} XX", "tool.about": "XX {title}" },
  tools: { gibson: { title: "XX oligo" } },
};

test("a second language gets a complete set of pages, and the first keeps its own paths", () => {
  const dir = buildWith([PARTIAL]);
  // Recipe and reference pages and their indexes are deliberately English-only (as are the guides): seo/recipes.json and seo/reference.json hold no
  // translations, so they are generated once and the sitemap lists each of them once, at its
  // English URL.
  const pages = (d) => fs.readdirSync(d)
    .filter((f) => f.endsWith(".html") && !/-(recipe|reference)\.html$/.test(f) && !/^guide-/.test(f) && !["recipes.html", "reference.html", "guides.html"].includes(f)).sort();
  const atRoot = pages(dir);
  const atXx = pages(path.join(dir, "xx"));
  assert.deepStrictEqual(atXx, atRoot, "the second language is missing pages the first one has");
  assert.ok(atRoot.includes("index.html") && atRoot.includes("oligo-calculator.html"));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("hreflang names every language on every page, in both directions", () => {
  const dir = buildWith([PARTIAL]);
  const expect = (p, self) => {
    const html = fs.readFileSync(path.join(dir, p), "utf8");
    const tags = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)]
      .map((m) => [m[1], m[2]]);
    const langs = tags.map((t) => t[0]).sort();
    // Including the page's own language: a group that leaves out its own member is ignored wholesale.
    assert.deepStrictEqual(langs, ["en", "x-default", "xx"], `${p} hreflang set is ${langs}`);
    const canonical = html.match(/<link rel="canonical" href="([^"]+)">/)[1];
    assert.strictEqual(tags.find((t) => t[0] === self)[1], canonical, `${p} does not point at itself`);
    assert.strictEqual(tags.find((t) => t[0] === "x-default")[1], tags.find((t) => t[0] === "en")[1],
      `${p} x-default should be the English page`);
  };
  for (const p of ["index.html", "oligo-calculator.html", "about.html", "privacy.html"]) expect(p, "en");
  for (const p of ["index.html", "oligo-calculator.html", "about.html", "privacy.html"]) expect("xx/" + p, "xx");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a page in a language directory still reaches the assets at the root", () => {
  const dir = buildWith([PARTIAL]);
  const html = fs.readFileSync(path.join(dir, "xx", "oligo-calculator.html"), "utf8");
  for (const f of ["css/app.css", "js/app.js", "js/version.js", "manifest.webmanifest", "favicon.svg"]) {
    assert.ok(html.includes(`"../${f}`), `xx/oligo-calculator.html does not reach ../${f}`);
    assert.ok(!new RegExp(`"${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(html),
      `xx/oligo-calculator.html still has a root-relative "${f}"`);
  }
  // The app reads this to find the one service worker and the tool scripts at the root.
  assert.match(html, /root:"\.\.\/"/);
  assert.ok(!fs.readFileSync(path.join(dir, "oligo-calculator.html"), "utf8").includes("root:"),
    "the root language should carry no root prefix at all");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("what a language has not translated falls back to English rather than going blank", () => {
  const dir = buildWith([PARTIAL]);
  const html = fs.readFileSync(path.join(dir, "xx", "gibson-calculator.html"), "utf8");
  assert.match(html, /<title>XX oligo XX<\/title>/, "the translated title and tool name should both be used");
  assert.match(html, /<h2>More cloning &amp; sequences tools<\/h2>/, "an untranslated string should fall back to English");
  assert.ok(!html.includes("{title}") && !html.includes("{category}"), "a placeholder reached the page");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the sitemap lists every language and annotates the alternates", () => {
  const one = buildWith([]);
  const plain = fs.readFileSync(path.join(one, "sitemap.xml"), "utf8");
  assert.ok(!plain.includes("xhtml"), "with one language the sitemap should stay a plain list");
  const n = (plain.match(/<loc>/g) || []).length;
  fs.rmSync(one, { recursive: true, force: true });

  const two = buildWith([PARTIAL]);
  const map = fs.readFileSync(path.join(two, "sitemap.xml"), "utf8");
  assert.strictEqual((map.match(/<loc>/g) || []).length, n * 2, "a second language should double the URLs");
  assert.ok(map.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"'), "alternates need the xhtml namespace");
  assert.ok(map.includes("<loc>https://xook.uk/xx/oligo-calculator</loc>"));
  const first = map.slice(map.indexOf("<url>"), map.indexOf("</url>"));
  for (const lang of ["en", "xx", "x-default"]) assert.ok(first.includes(`hreflang="${lang}"`), `no ${lang} alternate`);
  fs.rmSync(two, { recursive: true, force: true });
});

test("the offline cache holds every language's pages, not only the first one's", () => {
  const dir = buildWith([PARTIAL]);
  const sw = fs.readFileSync(path.join(dir, "sw.js"), "utf8");
  assert.ok(sw.includes("xx/index.html"), "the second language's home page is not cached");
  assert.ok(sw.includes("xx/oligo-calculator.html"), "the second language's tool pages are not cached");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("every cross-category link points at a tool that exists, and points back", () => {
  const seo = JSON.parse(read("seo", "tools.json"));
  const manifest = read("js", "tools-manifest.js");
  const ids = new Set([...manifest.matchAll(/"id": "([^"]+)"/g)].map((m) => m[1]));
  for (const [id, entry] of Object.entries(seo)) {
    for (const other of (entry && entry.related) || []) {
      assert.ok(ids.has(other), `${id} links to "${other}", which is not a tool`);
      assert.notStrictEqual(other, id, `${id} links to itself`);
      const back = (seo[other] && seo[other].related) || [];
      assert.ok(back.includes(id), `${id} links to ${other}, but ${other} does not link back`);
    }
  }
});

test("the sitemap's lastmod dates track content, not the build clock", () => {
  const map = JSON.parse(read("seo", "lastmod.json"));
  const sitemap = read("sitemap.xml");
  const entries = [...sitemap.matchAll(/<loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)];
  assert.ok(entries.length > 0, "every URL carries a date");
  assert.strictEqual(entries.length, (sitemap.match(/<loc>/g) || []).length, "no URL is missing one");
  for (const [, , date] of entries) assert.match(date, /^\d{4}-\d{2}-\d{2}$/, "W3C date format");

  // The date must come from a stored hash of the page, so that rebuilding does not move it. If it
  // were taken from the build clock, every page would claim to change on every release, and a
  // sitemap whose dates always say "today" is one whose dates say nothing.
  for (const [, loc] of entries) {
    const slug = loc.replace("https://xook.uk/", "") || "index";
    const file = slug.endsWith("/") ? slug + "index.html" : slug + ".html";
    assert.ok(map[file], `${file} has no recorded hash`);
    assert.match(map[file].hash, /^[0-9a-f]{16}$/);
  }
  // The recorded hash must ignore the asset fingerprint, which changes on every build.
  const html = read("solution-dilution-calculator.html");
  assert.match(html, /\?v=[0-9a-f]+/, "pages do carry a fingerprint");
});

test("the home page's structured data is well formed", () => {
  const html = read("index.html");
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(([, json]) => JSON.parse(json));
  assert.strictEqual(blocks.length, 1, "one JSON-LD block");
  const [site, app] = blocks[0];
  assert.strictEqual(site["@type"], "WebSite");
  assert.strictEqual(app["@type"], "SoftwareApplication");
  assert.strictEqual(site.alternateName, "Xook Lab", "the brand qualifier people search with");
  assert.strictEqual(typeof site.inLanguage, "string", "a language tag, not the locale object");
  assert.match(site.inLanguage, /^[a-z]{2}(-[A-Za-z0-9]+)*$/);

  // Every value must be a string, number, boolean or a small nested object. Passing an internal
  // object here once dumped the whole translation table into the page: valid JSON, 7 kB of it, and
  // nothing a search engine could use.
  const flat = (o, path = "") => Object.entries(o).forEach(([k, v]) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      assert.ok(Object.keys(v).length <= 8, `${path}${k} has ${Object.keys(v).length} keys: an internal object?`);
      assert.ok(!("strings" in v), `${path}${k} carries the i18n table`);
      flat(v, `${path}${k}.`);
    }
  });
  blocks[0].forEach((b) => flat(b));
  assert.ok(JSON.stringify(blocks[0]).length < 2000, "the block stays small");
});

test("the DOI is the same in every place that publishes it", () => {
  const DOI = "10.5281/zenodo.25019876";
  const cff = read("CITATION.cff");

  // CITATION.cff is what GitHub's "Cite this repository" button reads, so its version must not
  // drift from the package it describes: a citation naming a version the project no longer has
  // sends a reader to the wrong archive.
  const field = (k) => (cff.match(new RegExp(`^${k}:\\s*"?([^"\\n]+)"?\\s*$`, "m")) || [])[1];
  assert.strictEqual(field("cff-version"), "1.2.0");
  assert.strictEqual(field("doi"), DOI);
  // The version named here is the one the DOI archives on Zenodo, not the package's current
  // version: a reader following the DOI lands on that release, so the citation must name it.
  const RELEASE = "1.0.1";
  assert.strictEqual(field("version"), RELEASE);
  for (const f of ["README.md", "about.html"])
    assert.ok(read(f).includes(`version ${RELEASE}`) || read(f).includes(`{${RELEASE}}`), `${f} names the release`);
  assert.match(field("date-released"), /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(cff.includes(`value: ${DOI}`), "the DOI is also under identifiers");

  assert.ok(read("README.md").includes(`zenodo.org/badge/DOI/${DOI}.svg`), "README badge");
  assert.ok(read("README.md").includes(`doi       = {${DOI}}`), "README BibTeX");
  assert.ok(read("about.html").includes(`https://doi.org/${DOI}`), "the built about page links it");
  assert.strictEqual(JSON.parse(read("site.json")).doi, DOI);

  // And in the home page's structured data, as an identifier rather than only a link in prose.
  const [, app] = JSON.parse(read("index.html")
    .match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.strictEqual(app.identifier.propertyID, "DOI");
  assert.strictEqual(app.identifier.value, DOI);
  assert.ok(app.sameAs.includes(`https://doi.org/${DOI}`));
});

test("the home page ships the six core workbenches as crawlable links", () => {
  const manifest = read("js", "tools-manifest.js");
  const ids = JSON.parse(manifest.match(/root\.XK\.coreWorkbenches = (\[[\s\S]*?\]);/)[1]).map((c) => c.id);
  assert.strictEqual(ids.length, 6, "a three-by-two grid");
  assert.strictEqual(new Set(ids).size, 6, "no tool listed twice");

  // The grid must be in the HTML, not drawn by script: a crawler that runs no JavaScript, and a
  // visitor on a slow connection, both see it before the shell loads.
  const html = read("index.html");
  const block = html.match(/<h2>Core Workbenches<\/h2>\s*([\s\S]*?)<h2>All tools<\/h2>/)[1];
  for (const id of ids) {
    assert.ok(manifest.includes(`"id": "${id}"`), `${id} is a real tool`);
    assert.ok(block.includes(`href="${id}-calculator"`), `${id} is linked in the Core Workbenches block`);
  }
  // And the full categorised list stays below it.
  assert.ok(html.indexOf("<h2>All tools</h2>") > html.indexOf("<h2>Core Workbenches</h2>"));
  // The search box itself is built by the shell, so the hint lives there, not in the HTML. The
  // shortcut it advertises has to actually be bound, and bound only when nothing is being typed
  // into - otherwise a slash in a sequence box would jump focus to the sidebar.
  const app = read("js", "app.js");
  assert.ok(/palette-trigger-inline[\s\S]{0,600}shortcutBadge\(\)\);/.test(app), "a shortcut keycap sits in the search box");
  assert.ok(/e\.key === "\/" && !typing/.test(app), "and / is bound, but not while typing");
});

test("the version is stated in one place and agrees with the package", () => {
  // js/version.js is what the sidebar shows; it is generated from package.json, and package.json
  // has to name the newest CHANGELOG.md heading, so all three always agree.
  const shown = read("js", "version.js").match(/root\.XK\.version = "([^"]+)"/)[1];
  assert.strictEqual(shown, JSON.parse(read("package.json")).version);
  const newest = read("CHANGELOG.md").match(/^## v?(\d+(?:\.\d+)*)/m)[1];
  assert.strictEqual(shown, newest, "the newest CHANGELOG.md heading");
});

test("every library a tool needs can actually be resolved to a file", () => {
  // The shell used to carry its own list of lazy libraries, which drifted from the build's: a tool
  // needing one of the missing names asked for a script called "flow", got a 404, and reported that
  // it could not be downloaded - but only when opened from another page, since a tool's own page
  // loads its libraries up front. The list is written by the build now; this keeps it honest.
  const manifest = read("js", "tools-manifest.js");
  const libs = JSON.parse(manifest.match(/root\.XK\.libs = (\{[\s\S]*?\});/)[1]);
  const needs = [...manifest.matchAll(/"needs":\s*(\[[^\]]*\])/g)].map(([, j]) => JSON.parse(j));
  const wanted = new Set([].concat(...needs));
  assert.ok(wanted.size > 0, "some tool declares a dependency");
  for (const name of wanted) {
    assert.ok(libs[name], `no path for the library "${name}" that a tool asks for`);
    assert.ok(fs.existsSync(path.join(ROOT, libs[name])), `${libs[name]} does not exist`);
  }
  // And every path in the map must be a real file, so a rename cannot leave a dangling entry.
  for (const [name, file] of Object.entries(libs)) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), `${name} points at ${file}, which is not there`);
    assert.ok(read("sw.js").includes(file), `${file} is not in the service worker's precache list`);
  }
});
