// Builds the static pages of the site from scripts/page-template.html:
//   index.html, one <tool-id>-calculator.html per tool (for search engines and direct links),
//   sitemap.xml, robots.txt, llms.txt, manifest.webmanifest and sw.js (offline cache).
// Run:  node scripts/build-pages.mjs          (writes files)
//       node scripts/build-pages.mjs --check  (fails if the generated files are out of date)
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
const { parseChangelog, parseRecentTools, versionScript } = createRequire(import.meta.url)("./changelog-updates.js");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const rel = (...p) => path.join(ROOT, ...p);
const read = (p) => fs.readFileSync(rel(p), "utf8");
const site = JSON.parse(read("site.json"));
const APP_VERSION = JSON.parse(read("package.json")).version;
// Fields shared by every SoftwareApplication block (home page and each tool page).
const APP_LD = { softwareVersion: APP_VERSION, applicationCategory: "ScienceApplication",
  applicationSubCategory: "Bioinformatics & Molecular Biology",
  operatingSystem: "Web, Windows, macOS, Linux, iOS, Android", isAccessibleForFree: true };
const SITE = site.url.replace(/\/$/, "");
const check = process.argv.includes("--check");

// ---------- languages ----------
// English is the default and is built at the root (/oligo-calculator). Any other language is built
// under a prefix of its own (/ja/oligo-calculator) from i18n/<code>.json, and may override the site
// text, a tool's own title and summary, and the written pages under i18n/<code>/seo/. Anything it
// does not translate falls back to English, so a half-finished language still builds.
//
// Adding a language is: write i18n/<code>.json, list the code in site.json "locales", rebuild.
// Nothing below branches on which language is being built, and with one language the extra markup
// (hreflang, per-language sitemap entries) is left out entirely rather than emitted pointing at
// itself. tests/i18n.test.js checks that a second language produces a complete, reciprocal set.
const DEFAULT_CODE = "en";
const localeCodes = [DEFAULT_CODE, ...(site.locales || []).filter((c) => c !== DEFAULT_CODE)];
const LOCALES = localeCodes.map((code) => {
  const f = `i18n/${code}.json`;
  if (!fs.existsSync(rel(f))) throw new Error(`site.json lists locale "${code}" but ${f} is missing`);
  const data = JSON.parse(read(f));
  if (data.code !== code) throw new Error(`${f} declares code "${data.code}" but is named for "${code}"`);
  const dir = code === DEFAULT_CODE ? "" : code + "/";
  return { code, dir, htmlLang: data.htmlLang || code, name: data.name || code,
    // How deep the page sits, so a page under /ja/ can still reach /css/app.css. Relative paths keep
    // the site working when the files are opened straight from disk, which an absolute /css/ would not.
    up: dir ? "../".repeat(dir.split("/").filter(Boolean).length) : "",
    strings: data.strings || {}, toolText: data.tools || {} };
});
const EN = LOCALES[0];
const multilingual = LOCALES.length > 1;

// A string in this language, falling back to English, with {placeholders} filled in.
function S(locale, key, vars) {
  let v = locale.strings[key];
  if (v === undefined) v = EN.strings[key];
  if (v === undefined) throw new Error(`No string "${key}" in i18n/${EN.code}.json`);
  return vars ? v.replace(/{(\w+)}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : v;
}
// A tool's title and summary in this language; untranslated tools keep the English from js/tools/.
const toolText = (locale, t) => ({ ...t, ...(locale.toolText[t.id] || {}) });
// A written page or SEO file in this language, falling back to the English original.
function localeRead(locale, file) {
  const own = `i18n/${locale.code}/${file}`;
  return read(fs.existsSync(rel(own)) ? own : file);
}
function localeExists(locale, file) {
  return fs.existsSync(rel(`i18n/${locale.code}/${file}`)) || fs.existsSync(rel(file));
}

// ---------- load tool definitions without a browser ----------
// Libraries only the figure tools need. They are fetched with the tool, not on every page.
const LAZY_LIBS = { plot: "js/lib/plot.js", stats: "js/lib/stats.js", figui: "js/lib/figui.js",
  grid: "js/lib/grid.js", datatable: "js/lib/datatable.js", badges: "js/lib/badges.js", sets: "js/lib/sets.js", chem: "js/lib/chem.js", abif: "js/lib/abif.js", flow: "js/lib/flow.js", biochem: "js/lib/biochem.js", gel: "js/lib/gel-physics.js", blotgeo: "js/lib/blot-geometry.js", qpcrcalc: "js/lib/qpcr-calc.js", flowpanel: "js/lib/flowpanel.js", crisprcalc: "js/lib/crispr-edit.js", enrichment: "js/lib/enrichment.js", cloning: "js/lib/cloning.js", "liquid-handler": "js/lib/liquid-handler.js", platemap: "js/lib/plate-map.js", beadcleanup: "js/lib/bead-cleanup.js", robot: "js/lib/robot-compiler.js", liquidclass: "js/lib/liquid-class.js", platereader: "js/lib/plate-analysis.js", thermocycler: "js/lib/thermocycler.js", hardwarebridge: "js/lib/hardware-bridge.js", figassemble: "js/lib/figassemble.js" };
const lazyLibFiles = new Set(Object.values(LAZY_LIBS));
// units.js holds the unit tables that solutions.js reads as it loads, so it has to be first:
// alphabetical order put it after solutions.js, which then captured undefined and made every
// dilution throw. Load order is a dependency, not a detail — tests/load-order.test.js guards it.
const LIBS_FIRST = ["js/lib/units.js", "js/lib/legacy-keys.js"];
const libFiles = [...LIBS_FIRST, ...fs.readdirSync(rel("js/lib")).filter((f) => f.endsWith(".js")).sort()
  .map((f) => "js/lib/" + f).filter((f) => !LIBS_FIRST.includes(f))];
// js/version.js is generated: the release number from package.json, and the home page update queue
// from the newest linked bullets of CHANGELOG.md. It is written before anything hashes or loads it.
const versionJs = versionScript(JSON.parse(read("package.json")).version, parseChangelog(read("CHANGELOG.md")), parseRecentTools(read("CHANGELOG.md")));
const versionStale = !fs.existsSync(rel("js/version.js")) || read("js/version.js") !== versionJs;
if (versionStale && !check) fs.writeFileSync(rel("js/version.js"), versionJs);
const coreScripts = ["js/version.js", ...libFiles.filter((f) => !lazyLibFiles.has(f)),
  "js/ui.js", "js/icons.js", "js/ads.js", "js/store.js", "js/tools-manifest.js"]
  .filter((f) => f === "js/tools-manifest.js" || fs.existsSync(rel(f)));
const toolFiles = fs.readdirSync(rel("js/tools")).filter((f) => f.endsWith(".js") && !f.startsWith("_")).sort().map((f) => "js/tools/" + f);

// Scripts and styles are requested at a URL carrying ?v=<buildId>. Without it a browser — or a
// service worker from the previous release — can pair a freshly fetched page with a cached copy of
// the last release's JavaScript. That half-updated state is what shipped a home page listing no tools.
const fingerprinted = ["css/app.css", "js/app.js", ...coreScripts, ...libFiles, ...toolFiles];
const buildHash = crypto.createHash("sha256");
for (const f of fingerprinted) if (f !== "js/tools-manifest.js") buildHash.update(fs.readFileSync(rel(f)));
const buildId = buildHash.digest("hex").slice(0, 10);
const fingerprintSet = new Set(fingerprinted);
const assetUrl = (f) => (fingerprintSet.has(f) ? f + "?v=" + buildId : f);

const sandbox = { console, Node: function () {}, navigator: { platform: "" }, setTimeout, clearTimeout };
sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.self = sandbox;
sandbox.requestAnimationFrame = () => {};
sandbox.document = { createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} }), addEventListener() {} };
vm.createContext(sandbox);
for (const f of [...coreScripts.filter((f) => f !== "js/tools-manifest.js"), ...libFiles.filter((f) => lazyLibFiles.has(f)), ...toolFiles]) {
  try { vm.runInContext(read(f), sandbox, { filename: f }); }
  catch (e) { console.error("Could not load " + f + ": " + e.message); process.exitCode = 1; }
}
const XK = sandbox.XK;
const tools = XK.tools.slice().sort((a, b) => a.title.localeCompare(b.title));
const ids = new Set();
for (const t of tools) {
  for (const k of ["id", "title", "category", "summary"]) if (!t[k]) throw new Error(`Tool in ${t.id || "?"} has no ${k}`);
  if (ids.has(t.id)) throw new Error("Duplicate tool id: " + t.id);
  ids.add(t.id);
}

// Extra text per tool (how it works, FAQ) lives in seo/tools.json, and in
// i18n/<code>/seo/tools.json for a language that has translated it; the page loop loads it per language.

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Where a page lives. `page` is a tool, or one of "", "about", "privacy".
const pagePath = (page) => (page && page.id ? `${page.id}-calculator` : page || "");
const pageUrl = (page, locale = EN) => `${SITE}/${locale.dir}${pagePath(page)}`;
// Where a page writes to on disk; the root language keeps the paths it has always had.
const pageFile = (page, locale = EN) => `${locale.dir}${page && page.id ? `${page.id}-calculator.html` : page ? page + ".html" : "index.html"}`;
// An asset, reached from a page in this language. A page under /ja/ walks back up to the root,
// so the site keeps working when the files are opened straight from disk.
const localeAsset = (f, locale = EN) => locale.up + assetUrl(f);
const scriptTags = (list, locale = EN) => list.map((f) => `  <script src="${localeAsset(f, locale)}"></script>`).join("\n");

// hreflang. Left out entirely while the site has one language: a lone self-referencing tag says
// nothing, and a set where A points at B without B pointing back is worse than none at all, so the
// tags are generated from one list for every language at once and tests/i18n.test.js checks them.
function hreflangTags(page) {
  if (!multilingual) return "";
  return LOCALES.map((l) => `  <link rel="alternate" hreflang="${l.htmlLang}" href="${pageUrl(page, l)}">`)
    .concat(`  <link rel="alternate" hreflang="x-default" href="${pageUrl(page, EN)}">`).join("\n");
}
// Search Console's ownership tag. It lives in site.json so it survives a rebuild: pasted straight
// into a generated page it would be wiped by the next build, and CI would fail the --check.
// A site answering on more than one hostname is more than one property in Search Console, and
// each issues its own token, so this takes a list as readily as a single string.
const verifyTokens = [].concat(site.googleVerification || []).filter(Boolean);
const verifyTag = verifyTokens
  .map((t) => `  <meta name="google-site-verification" content="${esc(t)}">`)
  .join("\n");

const ROOT_REFS = ["manifest.webmanifest", "favicon.svg", "icons/icon-192.png", "icons/apple-touch-icon.png", "icons/og-image.png"];
const fingerprintHtml = (html, locale = EN) => {
  let out = html
    .replace('href="css/app.css"', `href="${localeAsset("css/app.css", locale)}"`)
    .replace('src="js/app.js"', `src="${localeAsset("js/app.js", locale)}"`);
  // Everything else the templates name sits at the root and is shared between languages.
  if (locale.up) for (const f of ROOT_REFS) out = out.split(`"${f}"`).join(`"${locale.up}${f}"`);
  return out;
};
const template = read("scripts/page-template.html");

// BreadcrumbList for a page: crumbs is [[name, url], ...] and the last one is the page itself.
const crumbList = (crumbs) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: crumbs.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) });
// The home page has no page per category, so a category crumb points at its heading on the home page.
const ldScript = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>\n`;
const catId = (c) => "cat-" + c.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function allToolsList(locale, exceptId) {
  const cats = [];
  for (const t of tools) if (!cats.includes(t.category)) cats.push(t.category);
  return '<div class="tool-index">\n' + cats.map((c) => `<h3 id="${catId(c)}">${esc(c)}</h3>\n<p>`
    + tools.filter((t) => t.category === c && t.id !== exceptId)
      .map((t) => `<a href="${t.id}-calculator">${esc(toolText(locale, t).title)}</a>`).join(" &middot; ")
    + "</p>").join("\n") + "\n</div>";
}

/**
 * The nine tools people reach for most often.
 *
 * They sit above the categories on the home page so the commonest task is one click away, and they
 * are written into the HTML as ordinary links rather than drawn by script, so a crawler that runs
 * no JavaScript still sees them. The shell reorders this grid once it knows what the visitor has
 * pinned or used; a first-time visitor gets exactly what is in the HTML.
 */
const MOST_USED = ["molarity", "dilution", "serial-dilution", "pcr-mix", "oligo",
  "ligation", "cells", "lab-flow", "qpcr"];

function mostUsedList(locale) {
  const missing = MOST_USED.filter((id) => !tools.some((t) => t.id === id));
  if (missing.length) throw new Error(`MOST_USED names tools that do not exist: ${missing.join(", ")}`);
  return '<ul class="quick-list">\n'
    + MOST_USED.map((id) => tools.find((t) => t.id === id)).map((t) => {
      const x = toolText(locale, t);
      return `  <li><a href="${t.id}-calculator">${esc(x.title)}</a> &mdash; ${esc(x.summary)}</li>`;
    }).join("\n")
    + "\n</ul>";
}

function render({ tool, locale = EN, title, description, info, jsonld }) {
  const hreflang = hreflangTags(tool || "");
  return fingerprintHtml(template
    .replace("{{VERIFY}}\n", verifyTag ? verifyTag + "\n" : "")
    .replace("{{HREFLANG}}\n", hreflang ? hreflang + "\n" : "")
    .replace(/{{HTML_LANG}}/g, locale.htmlLang)
    .replace(/{{TITLE}}/g, esc(title))
    .replace(/{{DESCRIPTION}}/g, esc(description))
    .replace(/{{CANONICAL}}/g, pageUrl(tool || "", locale))
    .replace(/{{SITE}}/g, SITE)
    .replace(/{{ADSENSE}}/g, site.adsenseClient)
    .replace("{{AD_SLOTS}}", JSON.stringify(site.adSlots || {}))
    // The app registers the service worker and resolves tool scripts against this, so a page in a
    // language sub-directory still reaches the one copy at the root.
    .replace("{{XK_EXTRA}}", locale.up ? `,root:${JSON.stringify(locale.up)}` : "")
    .replace("{{JSONLD}}", JSON.stringify(jsonld).replace(/</g, "\\u003c"))
    .replace("{{HEAD_EXTRA}}", tool ? `  <script>if(!location.hash)history.replaceState(null,"","#/${tool.id}");</script>` : "")
    .replace("{{TOOL_ID}}", tool ? tool.id : "")
    .replace("{{PAGE_INFO}}", info.split("\n").map((l) => "    " + l).join("\n"))
    .replace("{{CORE_SCRIPTS}}", scriptTags(coreScripts, locale))
    // Tools load on demand (js/app.js). A tool's own page loads it up front so it is ready immediately.
    .replace("{{TOOL_SCRIPTS}}", tool
      ? scriptTags([...(tool.needs || []).map((n) => LAZY_LIBS[n]).filter(Boolean), "js/tools/" + tool.id + ".js"], locale)
      : ""), locale);
}

// ---------- pages ----------
const out = {};
// Recipes are read up front: the tool pages link to the index, and they are built first.
const RECIPES = JSON.parse(read("seo/recipes.json"));
const recipeSlugs = Object.keys(RECIPES);
const recipeFile = (slug) => slug + "-recipe.html";
const recipeUrl = (slug) => SITE + "/" + slug + "-recipe";
// Reference tables (ladder band sizes, enzyme reaction parameters) are read up front for the same
// reason: the calculator pages they belong to link to them and are built first.
const REFERENCE = JSON.parse(read("seo/reference.json"));
const refSlugs = Object.keys(REFERENCE);
const refFile = (slug) => slug + "-reference.html";
const refUrl = (slug) => SITE + "/" + slug + "-reference";
// The calculators that carry a block of links to the reference pages written for them.
const REFERENCE_TOOLS = ["restriction", "ligation", "gel-densitometry"];

out["js/tools-manifest.js"] = "/* GENERATED by scripts/build-pages.mjs. What the shell needs to list a tool before its code is loaded. */\n" +
  "(function (root) {\n  root.XK = root.XK || {};\n  root.XK.buildId = " + JSON.stringify(buildId) + ";\n  root.XK.toolManifest = " +
  JSON.stringify(tools.map((t) => ({ id: t.id, title: t.title, symbol: t.symbol, category: t.category,
    summary: t.summary, keywords: t.keywords || "", remember: t.remember !== false,
    needs: t.needs && t.needs.length ? t.needs : undefined, src: "js/tools/" + t.id + ".js" })), null, 2).replace(/\n/g, "\n  ") +
  ";\n  root.XK.libs = " + JSON.stringify(LAZY_LIBS) +
  ";\n  root.XK.mostUsed = " + JSON.stringify(MOST_USED) +
  ";\n  root.XK.recipeCount = " + recipeSlugs.length +
  ";\n  root.XK.referenceCount = " + refSlugs.length +
  // The recipe and reference pages the command palette can open (titles and keywords only).
  ";\n  root.XK.pageIndex = " + JSON.stringify([
    ...recipeSlugs.map((s) => ({ kind: "recipe", slug: s, title: RECIPES[s].h1.replace(/ Recipe$/, ""), group: RECIPES[s].group || "", keywords: RECIPES[s].keywords || "" })),
    ...refSlugs.map((s) => ({ kind: "reference", slug: s, title: REFERENCE[s].name, group: REFERENCE[s].group || "", keywords: REFERENCE[s].h1 || "" })),
  ]) +
  ";\n})(typeof globalThis !== \"undefined\" ? globalThis : this);\n";

const recipeName = (slug) => esc(RECIPES[slug].h1.replace(/ Recipe$/, ""));
/**
 * One line for a card: what the page gives you, rather than its title again.
 *
 * A description reads "How to make X: the quantities, and the step that matters." The half before
 * the colon is the card's own heading, so the card shows the half after it. Sentences are split on
 * a full stop followed by a space - "0.5M" and "pH 8.0" are not the ends of sentences.
 */
function cardBlurb(description) {
  const text = String(description || "");
  const tail = text.includes(": ") ? text.slice(text.indexOf(": ") + 2) : text;
  let first = tail.split(/\.\s/)[0].replace(/[.,]\s*$/, "");
  const cut = first.length > 96;
  if (cut) first = first.slice(0, first.lastIndexOf(" ", 96));
  return first.charAt(0).toUpperCase() + first.slice(1) + (cut ? "\u2026" : ".");
}
const recipeGroups = () => {
  const groups = new Map();
  for (const slug of recipeSlugs) {
    const g = RECIPES[slug].group || "Other";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(slug);
  }
  return groups;
};
/**
 * The recipes next to this one, which with forty of them means the ones in its own group; the whole
 * list lives on its own page. A flat run of forty links on every page would be noise to a reader and
 * a flat link graph to a crawler.
 */
function recipeIndex(exceptSlug) {
  const group = exceptSlug ? RECIPES[exceptSlug].group : null;
  const near = recipeSlugs.filter((s) => s !== exceptSlug && (!group || RECIPES[s].group === group));
  const links = (near.length ? near : recipeSlugs.filter((s) => s !== exceptSlug))
    .map((s) => `<a href="${s}-recipe">${recipeName(s)}</a>`);
  return `<h2>${group ? esc(group) : "Common lab recipes"}</h2>\n<div class="tool-index">\n<p>` + links.join(" &middot; ")
    + `</p>\n<p><a href="recipes"><b>All ${recipeSlugs.length} lab recipes &rarr;</b></a></p>\n</div>`;
}

/**
 * The reference pages written for one calculator: a restriction digest sends people to the enzyme
 * tables, a gel quantification to the ladder tables. Grouped as the hub groups them, with a way to
 * the whole list. `locale.up` keeps the links working from a page under a language prefix.
 */
function referenceLinks(toolId, locale) {
  const mine = refSlugs.filter((s) => (REFERENCE[s].related || []).includes(toolId));
  if (!mine.length) return "";
  const groups = [...new Set(mine.map((s) => REFERENCE[s].group))];
  return `<h2>Reference tables</h2>\n<div class="tool-index">\n`
    + groups.map((g) => `<h3>${esc(g)}</h3>\n<p>` + mine.filter((s) => REFERENCE[s].group === g)
      .map((s) => `<a href="${locale.up}${s}-reference">${esc(REFERENCE[s].name)}</a>`).join(" &middot; ") + "</p>").join("\n")
    + `\n<p><a href="${locale.up}reference"><b>All ${refSlugs.length} reference tables &rarr;</b></a></p>\n</div>`;
}

for (const locale of LOCALES) {
  const seoText = JSON.parse(localeExists(locale, "seo/tools.json") ? localeRead(locale, "seo/tools.json") : "{}");

  out[pageFile("", locale)] = render({
    tool: null, locale,
    title: S(locale, "home.title"),
    description: S(locale, "home.description", { count: tools.length }),
    info: `<h1 class="seo-h1">${S(locale, "home.h1")}</h1>\n`
      + localeRead(locale, "seo/home.html").trim()
      + `\n<h2>${esc(S(locale, "home.mostUsed"))}</h2>\n` + mostUsedList(locale)
      + `\n<h2>${esc(S(locale, "home.allTools"))}</h2>\n` + allToolsList(locale)
      // Hubs and site pages that no tool page links to, so every page is within two clicks of home.
      + `\n<h2>Recipes, reference tables &amp; site</h2>\n<div class="tool-index"><p>`
      + `<a href="${locale.up || ""}recipes">${recipeSlugs.length} lab recipes</a> &middot; `
      + `<a href="${locale.up || ""}reference">${refSlugs.length} reference tables</a> &middot; `
      + `<a href="${locale.up || ""}about.html">About &amp; contact</a> &middot; <a href="${locale.up || ""}privacy.html">Privacy</a></p></div>`,
    // Two objects: the site, and the application it serves. "Xook" alone is a coined word with no
    // meaning attached to it, so alternateName records the qualifier people put next to it when
    // they mean this site. It does not create recognition - it only lets Google tie a search that
    // already carries the qualifier to the same entity.
    jsonld: [
      { "@context": "https://schema.org", "@type": "WebSite", name: "Xook", alternateName: "Xook Lab",
        url: SITE + "/", description: S(locale, "site.tagline"),
        inLanguage: locale.htmlLang, publisher: { "@type": "Organization", name: "Xook", url: SITE + "/" } },
      { "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Xook Lab",
        alternateName: "Xook", url: SITE + "/", description: S(locale, "home.description", { count: tools.length }),
        ...APP_LD,
        ...(site.doi ? {
          identifier: { "@type": "PropertyValue", propertyID: "DOI", value: site.doi },
          sameAs: [`https://doi.org/${site.doi}`, "https://github.com/HIUWAHWONG/Xook"],
        } : {}),
        featureList: [...new Set(tools.map((t) => t.category)), "Runs entirely in your browser; nothing is uploaded", "Works offline once installed (PWA)"],
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } },
    ],
  });

  for (const tool of tools) {
    const t = toolText(locale, tool);
    const extra = seoText[t.id] || {};
    // The page's one <h1>, in the HTML rather than drawn by a script, so a crawler that does not run
    // JavaScript still sees what the page is about. The app removes it when it mounts: its own header
    // already carries the title, and two <h1>s on one screen would be one too many.
    const info = [`<h1 class="seo-h1">${extra.h1 || esc(t.title)}</h1>`,
      `<h2>${esc(S(locale, "tool.about", { title: t.title }))}</h2>`, `<p>${esc(t.summary)}</p>`];
    // Tools that compute something explain the formula; the organisation tools (boxes, plate layouts,
    // labels) have no formula to show, so they name their own heading instead.
    if (extra.method) info.push(`<h3>${esc(extra.methodTitle || S(locale, "tool.method"))}</h3>`, extra.method);
    for (const [q, a] of extra.faq || []) info.push(`<h3>${esc(q)}</h3>`, `<p>${a}</p>`);
    // A short, concrete bench scenario: who opens this tool, with what in hand, and what they leave with.
    if (extra.scenario) info.push(`<h2>${esc(S(locale, "tool.scenario"))}</h2>`, extra.scenario);
    // The bench guide: how the calculation is actually used, which is what somebody searching for
    // the protocol rather than the number has come for.
    if (extra.guide) info.push(`<h2>${esc(extra.guideTitle || "Protocol & bench guide")}</h2>`, extra.guide);
    // The three tools people open while making a reagent up get a way into the recipe pages.
    if (["buffers", "molarity", "dilution"].includes(t.id)) info.push(recipeIndex(null));
    if (REFERENCE_TOOLS.includes(t.id)) info.push(referenceLinks(t.id, locale));
    info.push(`<p>${esc(S(locale, "tool.privacy"))}</p>`);
    info.push(`<h2>${esc(S(locale, "tool.related", { category: t.category.toLowerCase() }))}</h2>`,
      "<p>" + tools.filter((x) => x.category === tool.category && x.id !== tool.id)
        .map((x) => `<a href="${x.id}-calculator">${esc(toolText(locale, x).title)}</a>`).join(" · ") + "</p>");
    // Tools in another category that belong to the same piece of bench work: the category list
    // already links everything alongside, so this is only for the ones it cannot reach. Each pair is
    // written by hand in seo/tools.json, in both directions, and a link is only worth having where
    // somebody finishing one tool would really open the other.
    const alsoSee = (extra.related || []).map((id) => tools.find((x) => x.id === id)).filter(Boolean);
    if (alsoSee.length) {
      info.push(`<h2>${esc(S(locale, "tool.alsoSee"))}</h2>`,
        "<p>" + alsoSee.map((x) => `<a href="${x.id}-calculator">${esc(toolText(locale, x).title)}</a>`).join(" · ") + "</p>");
    }
    const metaDesc = (extra.description || S(locale, "tool.description", { summary: t.summary })).slice(0, 300);
    out[pageFile(tool, locale)] = render({
      tool, locale,
      // A tool may write its own title and description in seo/tools.json. The generated pair names
      // the tool and says it is free; a hand-written one can name what people actually search for -
      // "RPM to RCF", "insert to vector molar ratio" - which the tool's own title does not contain.
      title: extra.title || S(locale, "tool.title", { title: t.title }),
      description: metaDesc,
      info: info.join("\n"),
      jsonld: [
        { "@context": "https://schema.org", "@type": ["SoftwareApplication", "WebApplication"], name: t.title + " (Xook)", url: pageUrl(tool, locale),
          inLanguage: locale.htmlLang, keywords: t.keywords || undefined,
          description: metaDesc, ...APP_LD,
          featureList: [t.summary, t.category, "Runs entirely in your browser; nothing is uploaded", "Works offline once installed (PWA)"],
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, isPartOf: { "@type": "WebSite", name: "Xook", url: SITE + "/" } },
        crumbList([["Home", pageUrl("", locale)], [t.category, pageUrl("", locale) + "#" + catId(t.category)], [t.title, pageUrl(tool, locale)]]),
        // The questions on the page, marked up as questions. Google has limited FAQ rich results to a
        // few kinds of site, so this is unlikely to change how the result looks; it costs nothing and
        // it states plainly what the page holds.
        ...(extra.faq && extra.faq.length ? [{ "@context": "https://schema.org", "@type": "FAQPage",
          mainEntity: extra.faq.map(([q, a]) => ({ "@type": "Question", name: q,
            acceptedAnswer: { "@type": "Answer", text: a } })) }] : []),
      ],
    });
  }
}

// ---------- static pages (about, privacy) ----------
const staticTemplate = read("scripts/static-template.html");
const STATIC = ["about", "privacy"];

/* ---------------- recipe landing pages ----------------
 *
 * One static page per reagent, for the searches that name a reagent and a strength rather than a
 * calculation: "how to make 10X PBS", "1M Tris-HCl pH 8.0 recipe". Each carries the three volumes a
 * bench actually makes, the steps, the mistakes, and a way into the calculator for any other
 * volume. They are generated from seo/recipes.json through the same template as about and privacy,
 * so they inherit the shell, the styles and the fingerprinting.
 */
function recipeBody(slug) {
  const r = RECIPES[slug];
  const rows = r.rows.map((cells) =>
    "<tr>" + cells.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`)).join("") + "</tr>").join("\n");
  const related = (r.related || []).filter((id) => tools.some((t) => t.id === id));
  const primary = related[0];
  return [
    `<h1 class="seo-h1">${esc(r.h1)}</h1>`,
    r.intro,
    "<h2>Quantities</h2>",
    '<div class="table-wrap"><table class="tk-table recipe-table">',
    "<thead><tr><th>Component</th><th>100 mL</th><th>500 mL</th><th>1 L</th></tr></thead>",
    `<tbody>\n${rows}\n</tbody></table></div>`,
    r.noteCols ? `<p class="hint">${r.noteCols}</p>` : "",
    primary ? `<p class="recipe-cta"><a class="btn btn-primary" href="${primary}-calculator">Work out another volume in the `
      + `${esc(toolText(EN, tools.find((t) => t.id === primary)).title)} calculator</a></p>` : "",
    "<h2>How to make it</h2>",
    "<ol>\n" + r.steps.map((x) => `  <li>${x}</li>`).join("\n") + "\n</ol>",
    "<h2>What goes wrong</h2>",
    "<ul>\n" + r.pitfalls.map((x) => `  <li>${x}</li>`).join("\n") + "\n</ul>",
    r.faq && r.faq.length ? "<h2>FAQ</h2>\n" + r.faq.map(([q, a]) => `<h3>${esc(q)}</h3>\n<p>${a}</p>`).join("\n") : "",
    related.length > 1 ? "<h2>Calculators for this</h2>\n<div class=\"tool-index\"><p>"
      + related.map((id) => `<a href="${id}-calculator">${esc(toolText(EN, tools.find((t) => t.id === id)).title)}</a>`).join(" &middot; ")
      + "</p></div>" : "",
    recipeIndex(slug),
  ].filter(Boolean).join("\n");
}

for (const slug of recipeSlugs) {
  const r = RECIPES[slug];
  // A recipe is a HowTo: the steps, the yield and the things it is made from, which is what Google
  // renders as a rich result for a "how to make X" search.
  const jsonld = {
    "@context": "https://schema.org", "@type": "HowTo", name: r.h1, description: r.description,
    url: recipeUrl(slug),
    supply: r.rows.filter((x) => !/^Water, to$/i.test(x[0].replace(/<[^>]+>/g, "")))
      .map((x) => ({ "@type": "HowToSupply", name: x[0].replace(/<[^>]+>/g, "") })),
    step: r.steps.map((x, i) => ({ "@type": "HowToStep", position: i + 1, text: x.replace(/<[^>]+>/g, "") })),
    isPartOf: { "@type": "WebSite", name: "Xook", url: SITE + "/" },
  };
  const faqLd = r.faq && r.faq.length ? `\n<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: r.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a.replace(/<[^>]+>/g, "") } })) })}</script>\n` : "";
  out[recipeFile(slug)] = fingerprintHtml(staticTemplate
    .replace("{{VERIFY}}\n", verifyTag ? verifyTag + "\n" : "")
    .replace("{{HREFLANG}}\n", "")
    .replace(/{{HTML_LANG}}/g, EN.htmlLang)
    .replace(/{{TITLE}}/g, esc(r.title))
    .replace(/{{DESCRIPTION}}/g, esc(r.description))
    .replace(/{{CANONICAL}}/g, recipeUrl(slug))
    .replace(/{{SITE}}/g, SITE)
    .replace(/{{SOURCE}}/g, "recipes.json")
    .replace("{{CONTENT}}", `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>\n` + faqLd
      + ldScript(crumbList([["Home", SITE + "/"], ["Lab recipes", SITE + "/recipes"], [r.h1, recipeUrl(slug)]]))
      + recipeBody(slug).split("\n").map((l) => "      " + l).join("\n")), EN);
}


// ---------------- the recipe index page ----------------
// Every recipe on one page, grouped the way a bench thinks about them. It is the hub the forty
// landing pages link back to, and the one page a visitor can scan to find the strength they need.
{
  const groups = recipeGroups();
  const sections = [...groups].map(([name, slugs]) => `<section class="recipe-group">\n`
    + `<h2>${esc(name)} <span class="recipe-n">${slugs.length}</span></h2>\n`
    + `<div class="recipe-grid">\n`
    + slugs.map((s) => `<a class="recipe-card" href="${s}-recipe"><b>${recipeName(s)}</b>`
      + `<span>${esc(cardBlurb(RECIPES[s].description))}</span></a>`).join("\n")
    + `\n</div>\n</section>`).join("\n");
  const jsonld = {
    "@context": "https://schema.org", "@type": "CollectionPage",
    name: "Lab recipes", url: SITE + "/recipes",
    description: "Standard bench recipes with quantities for 100 mL, 500 mL and 1 L.",
    isPartOf: { "@type": "WebSite", name: "Xook", url: SITE + "/" },
    mainEntity: { "@type": "ItemList", numberOfItems: recipeSlugs.length,
      itemListElement: recipeSlugs.map((s, i) => ({ "@type": "ListItem", position: i + 1,
        name: RECIPES[s].h1.replace(/ Recipe$/, ""), url: recipeUrl(s) })) },
  };
  const body = `<h1>Lab recipes</h1>\n`
    + `<p class="lead">Standard solutions, with the quantities for 100 mL, 500 mL and 1 L side by side, `
    + `the steps, and the mistakes worth knowing about. Every one links to the calculator that works out `
    + `any other volume or strength.</p>\n` + sections
    + `\n<p class="recipe-back"><a href="./"><b>&larr; All ${tools.length} calculators and tools</b></a></p>`;
  out["recipes.html"] = fingerprintHtml(staticTemplate
    .replace("{{VERIFY}}\n", verifyTag ? verifyTag + "\n" : "")
    .replace("{{HREFLANG}}\n", "")
    .replace(/{{HTML_LANG}}/g, EN.htmlLang)
    .replace(/{{TITLE}}/g, esc(`All ${recipeSlugs.length} Lab Recipes - Buffers, Media & Stains | Xook`))
    .replace(/{{DESCRIPTION}}/g, esc(`Every standard bench recipe in one place: ${recipeSlugs.length} buffers, `
      + "media, stains and antibiotic stocks, each with quantities for 100 mL, 500 mL and 1 L."))
    .replace(/{{CANONICAL}}/g, SITE + "/recipes")
    .replace(/{{SITE}}/g, SITE)
    .replace(/{{SOURCE}}/g, "recipes.json")
    .replace("{{CONTENT}}", `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>\n`
      + ldScript(crumbList([["Home", SITE + "/"], ["Lab recipes", SITE + "/recipes"]]))
      + body.split("\n").map((l) => "      " + l).join("\n")), EN);
}


/* ---------------- reference table landing pages ----------------
 *
 * The same hub-and-spoke shape as the recipes, for the searches that name a catalogue product or an
 * enzyme and want its numbers: "1 kb Plus DNA ladder band sizes", "BsaI heat inactivation". Each
 * page is a few tables read from seo/reference.json, the tips that go with them, the vendor pages
 * the numbers came from, and a button into the calculator that uses them.
 */
const refName = (slug) => esc(REFERENCE[slug].name);
// A table's cells are written as HTML (entities, <sup>, <sub>); the first cell of a row is its header.
function refTable(t) {
  const head = "<tr>" + t.head.map((c) => `<th>${c}</th>`).join("") + "</tr>";
  const rows = t.rows.map((cells) => "<tr>" + cells.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`)).join("") + "</tr>");
  return [`<h2>${t.caption}</h2>`, '<div class="table-wrap"><table class="tk-table ref-table">',
    `<thead>${head}</thead>`, `<tbody>\n${rows.join("\n")}\n</tbody></table></div>`, t.note || ""].filter(Boolean).join("\n");
}
function refIndex(exceptSlug) {
  const group = REFERENCE[exceptSlug].group;
  const near = refSlugs.filter((s) => s !== exceptSlug && REFERENCE[s].group === group);
  return `<h2>${esc(group)}</h2>\n<div class="tool-index">\n<p>` + near.map((s) => `<a href="${s}-reference">${refName(s)}</a>`).join(" &middot; ")
    + `</p>\n<p><a href="reference"><b>All ${refSlugs.length} reference tables &rarr;</b></a></p>\n</div>`;
}
function referenceBody(slug) {
  const r = REFERENCE[slug];
  const related = (r.related || []).filter((id) => tools.some((t) => t.id === id));
  const title = (id) => esc(toolText(EN, tools.find((t) => t.id === id)).title);
  const cta = {
    restriction: "Find these sites in your own sequence with the restriction calculator",
    ligation: "Work out insert and vector amounts in the ligation calculator",
    "gel-densitometry": "Quantify your bands in the gel densitometry calculator",
  };
  // Enzymes lead with the restriction calculator; ladders with gel densitometry.
  const primary = related[0];
  return [
    `<h1 class="seo-h1">${esc(r.h1)}</h1>`,
    r.intro,
    ...r.tables.map(refTable),
    primary ? `<p class="recipe-cta"><a class="btn btn-primary" href="${primary}-calculator">${cta[primary] || `Open the ${title(primary)} calculator`}</a></p>` : "",
    "<h2>Practical notes</h2>",
    "<ul>\n" + r.tips.map((x) => `  <li>${x}</li>`).join("\n") + "\n</ul>",
    "<h2>Where the numbers come from</h2>",
    "<p>" + r.sources.map((x) => `<a href="${x.url}" target="_blank" rel="noopener">${esc(x.label)} &#8599;</a>`).join(" &middot; ")
      + "</p>\n<p class=\"hint\">Vendors revise products and lots. Treat these tables as a quick reference and confirm against the datasheet that shipped with your own lot before you rely on a value.</p>",
    related.length > 1 ? "<h2>Calculators for this</h2>\n<div class=\"tool-index\"><p>"
      + related.map((id) => `<a href="${id}-calculator">${title(id)}</a>`).join(" &middot; ") + "</p></div>" : "",
    refIndex(slug),
  ].filter(Boolean).join("\n");
}

for (const slug of refSlugs) {
  const r = REFERENCE[slug];
  const jsonld = {
    "@context": "https://schema.org", "@type": "WebPage", name: r.h1, description: r.description,
    url: refUrl(slug), inLanguage: EN.htmlLang,
    isPartOf: { "@type": "WebSite", name: "Xook", url: SITE + "/" },
    breadcrumb: crumbList([["Home", SITE + "/"], ["Reference tables", SITE + "/reference"], [r.name, refUrl(slug)]]),
  };
  out[refFile(slug)] = fingerprintHtml(staticTemplate
    .replace("{{VERIFY}}\n", verifyTag ? verifyTag + "\n" : "")
    .replace("{{HREFLANG}}\n", "")
    .replace(/{{HTML_LANG}}/g, EN.htmlLang)
    .replace(/{{TITLE}}/g, esc(r.title))
    .replace(/{{DESCRIPTION}}/g, esc(r.description))
    .replace(/{{CANONICAL}}/g, refUrl(slug))
    .replace(/{{SITE}}/g, SITE)
    .replace(/{{SOURCE}}/g, "reference.json")
    .replace("{{CONTENT}}", `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>\n`
      + referenceBody(slug).split("\n").map((l) => "      " + l).join("\n")), EN);
}

// The index page: every reference table on one page, grouped, as the hub the spokes link back to.
{
  const groups = new Map();
  for (const s of refSlugs) { const g = REFERENCE[s].group; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(s); }
  const sections = [...groups].map(([name, slugs]) => `<section class="recipe-group">\n`
    + `<h2>${esc(name)} <span class="recipe-n">${slugs.length}</span></h2>\n<div class="recipe-grid">\n`
    + slugs.map((s) => `<a class="recipe-card" href="${s}-reference"><b>${refName(s)}</b>`
      + `<span>${esc(cardBlurb(REFERENCE[s].description))}</span></a>`).join("\n")
    + `\n</div>\n</section>`).join("\n");
  const jsonld = {
    "@context": "https://schema.org", "@type": "CollectionPage",
    name: "Reference tables", url: SITE + "/reference",
    description: "Band sizes for common DNA and protein ladders, and reaction parameters for common restriction enzymes.",
    isPartOf: { "@type": "WebSite", name: "Xook", url: SITE + "/" },
    mainEntity: { "@type": "ItemList", numberOfItems: refSlugs.length,
      itemListElement: refSlugs.map((s, i) => ({ "@type": "ListItem", position: i + 1, name: REFERENCE[s].name, url: refUrl(s) })) },
  };
  const body = `<h1>Reference tables</h1>\n`
    + `<p class="lead">Band sizes for the DNA and protein ladders people run every day, and the recognition site, overhang, `
    + `buffer, incubation and heat-inactivation conditions for the restriction enzymes they cut with. Each page names the vendor `
    + `page its numbers came from.</p>\n` + sections
    + `\n<p class="recipe-back"><a href="./"><b>&larr; All ${tools.length} calculators and tools</b></a></p>`;
  out["reference.html"] = fingerprintHtml(staticTemplate
    .replace("{{VERIFY}}\n", verifyTag ? verifyTag + "\n" : "")
    .replace("{{HREFLANG}}\n", "")
    .replace(/{{HTML_LANG}}/g, EN.htmlLang)
    .replace(/{{TITLE}}/g, esc(`${refSlugs.length} Reference Tables - DNA & Protein Ladders, Restriction Enzymes | Xook`))
    .replace(/{{DESCRIPTION}}/g, esc(`Quick reference: band sizes for ${refSlugs.length - 10} common DNA and protein ladders, and `
      + "recognition site, overhang, buffer and heat inactivation for 10 restriction enzymes."))
    .replace(/{{CANONICAL}}/g, SITE + "/reference")
    .replace(/{{SITE}}/g, SITE)
    .replace(/{{SOURCE}}/g, "reference.json")
    .replace("{{CONTENT}}", `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>\n`
      + ldScript(crumbList([["Home", SITE + "/"], ["Reference tables", SITE + "/reference"]]))
      + body.split("\n").map((l) => "      " + l).join("\n")), EN);
}


for (const locale of LOCALES) {
  for (const name of STATIC) {
    const source = name + ".html";
    const hreflang = hreflangTags(name);
    out[pageFile(name, locale)] = fingerprintHtml(staticTemplate
      .replace("{{VERIFY}}\n", verifyTag ? verifyTag + "\n" : "")
      .replace("{{HREFLANG}}\n", hreflang ? hreflang + "\n" : "")
      .replace(/{{HTML_LANG}}/g, locale.htmlLang)
      .replace(/{{TITLE}}/g, esc(S(locale, name + ".title")))
      .replace(/{{DESCRIPTION}}/g, esc(S(locale, name + ".description")))
      .replace(/{{CANONICAL}}/g, pageUrl(name, locale))
      .replace(/{{SITE}}/g, SITE)
      .replace(/{{SOURCE}}/g, source)
      .replace("{{CONTENT}}", ldScript(crumbList([
        ["Home", pageUrl("", locale)], [S(locale, name + ".title").replace(/ [|\u2013-] Xook.*$/, ""), pageUrl(name, locale)]]))
        + localeRead(locale, "seo/" + source).trim().split("\n").map((l) => "      " + l).join("\n")), locale);
  }
}

// The sitemap lists every page in every language. While there is one language it stays the plain
// list it has always been; a second language adds the alternates, which have to name every language
// including the page's own or Google ignores the group.
/**
 * When a page last really changed.
 *
 * Stamping every URL with the build date is worse than leaving lastmod out: a sitemap claiming
 * fifty-one pages changed today, every time the site is built, is a sitemap whose dates mean
 * nothing, and Google stops reading them. Taking the date from git does not help either, because
 * every tool page is generated from the one seo/tools.json, so editing any page's text moves them
 * all.
 *
 * So the date comes from the page itself: a hash of its content with the asset fingerprints removed
 * — those change on every release without the page saying anything new — compared against the hash
 * stored in seo/lastmod.json. A page whose content is unchanged keeps the date it had.
 */
const LASTMOD_FILE = "seo/lastmod.json";
const storedLastmod = fs.existsSync(rel(LASTMOD_FILE)) ? JSON.parse(read(LASTMOD_FILE)) : {};
const today = new Date().toISOString().slice(0, 10);
const nextLastmod = {};
function lastmodFor(file, html) {
  // The fingerprint is a property of the release, not of the page.
  const stable = html.replace(/\?v=[0-9a-f]+/g, "");
  const hash = crypto.createHash("sha256").update(stable).digest("hex").slice(0, 16);
  const prev = storedLastmod[file];
  const date = prev && prev.hash === hash ? prev.date : today;
  nextLastmod[file] = { hash, date };
  return date;
}

const sitemapEntries = [];
for (const locale of LOCALES) {
  for (const slug of recipeSlugs) {
    const file = recipeFile(slug);
    sitemapEntries.push({ page: slug, loc: recipeUrl(slug), lastmod: lastmodFor(file, out[file] || "") });
  }
  sitemapEntries.push({ page: "recipes", loc: SITE + "/recipes", lastmod: lastmodFor("recipes.html", out["recipes.html"] || "") });
  for (const slug of refSlugs) {
    const file = refFile(slug);
    sitemapEntries.push({ page: slug, loc: refUrl(slug), lastmod: lastmodFor(file, out[file] || "") });
  }
  sitemapEntries.push({ page: "reference", loc: SITE + "/reference", lastmod: lastmodFor("reference.html", out["reference.html"] || "") });
  for (const page of ["", ...tools, ...STATIC]) {
    const file = pageFile(page, locale);
    sitemapEntries.push({ page, loc: pageUrl(page, locale), lastmod: lastmodFor(file, out[file] || "") });
  }
}
const alternates = (page) => (!multilingual ? "" : LOCALES
  .map((l) => `\n    <xhtml:link rel="alternate" hreflang="${l.htmlLang}" href="${pageUrl(page, l)}"/>`)
  .join("") + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${pageUrl(page, EN)}"/>\n  `);
const urls = sitemapEntries.map((e) => e.loc);
out[LASTMOD_FILE] = JSON.stringify(nextLastmod, null, 1) + "\n";
out["sitemap.xml"] = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"' +
  (multilingual ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : "") + ">\n" +
  sitemapEntries.map((e) => `  <url><loc>${e.loc}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ""}${alternates(e.page)}</url>`).join("\n") + "\n</urlset>\n";
out["robots.txt"] = `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`;
// llms.txt: a plain-text map of the site for AI search engines and crawlers - every tool, recipe and
// reference table, one line each, in the llms.txt convention (H1, blockquote summary, H2 link lists).
// llms-full.txt carries the same pages with their content (formula, questions, steps, tables), so a
// model can answer from it without fetching every page. Both are built from the same sources as the
// pages themselves, so the counts and URLs can never drift from the site.
{
  const plain = (x) => String(x).replace(/\s+/g, " ").trim();
  // HTML from the seo files to plain text: tags dropped, the few entities in use decoded.
  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", times: "\u00d7", minus: "\u2212", deg: "\u00b0", micro: "\u00b5",
    ndash: "\u2013", mdash: "\u2014", ldquo: "\u201c", rdquo: "\u201d", lsquo: "\u2018", rsquo: "\u2019", hellip: "\u2026",
    rarr: "\u2192", larr: "\u2190", plusmn: "\u00b1", divide: "\u00f7", middot: "\u00b7", le: "\u2264", ge: "\u2265", asymp: "\u2248", alpha: "\u03b1", beta: "\u03b2", sigma: "\u03c3", epsilon: "\u03b5", bull: "\u2022", harr: "\u2194", prime: "\u2032", prop: "\u221d", radic: "\u221a", sup1: "\u00b9", sup2: "\u00b2", sup3: "\u00b3", theta: "\u03b8" };
  const text = (html) => plain(String(html == null ? "" : html)
    .replace(/<sup>(.*?)<\/sup>/g, "^$1").replace(/<sub>(.*?)<\/sub>/g, "_$1")
    .replace(/<\/(p|li|h[1-6]|tr|div)>/g, " ").replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#39;/g, "'")
    .replace(/&(\w+);/g, (m, n) => (n in ENT ? ENT[n] : m)));
  const seoEn = JSON.parse(read("seo/tools.json"));
  const lines = ["# Xook", "", "> " + plain(S(EN, "site.tagline")), "",
    `Xook has ${tools.length} free browser-based calculators and tools, ${recipeSlugs.length} lab recipes and ${refSlugs.length} reference tables. `
    + "Everything runs in the visitor's browser; no data is uploaded. Full content for every page: " + SITE + "/llms-full.txt", ""];
  const byCat = new Map();
  for (const t of tools) { if (!byCat.has(t.category)) byCat.set(t.category, []); byCat.get(t.category).push(t); }
  for (const [cat, list] of byCat) {
    lines.push("## " + cat, "");
    for (const t of list) lines.push(`- [${plain(t.title)}](${pageUrl(t.id, EN)}): ${plain(t.summary)}`);
    lines.push("");
  }
  lines.push("## Recipes", "");
  for (const slug of recipeSlugs) lines.push(`- [${plain(RECIPES[slug].h1)}](${recipeUrl(slug)}): ${text(RECIPES[slug].description)}`);
  lines.push("- [All recipes](" + SITE + "/recipes)", "", "## Reference tables", "");
  for (const slug of refSlugs) lines.push(`- [${plain(REFERENCE[slug].name)}](${refUrl(slug)}): ${text(REFERENCE[slug].description)}`);
  lines.push("- [All reference tables](" + SITE + "/reference)", "");
  out["llms.txt"] = lines.join("\n");

  const full = ["# Xook: full content", "", "> " + plain(S(EN, "site.tagline")), "",
    `${tools.length} tools, ${recipeSlugs.length} recipes, ${refSlugs.length} reference tables. Index: ${SITE}/llms.txt`, "", "# Tools", ""];
  for (const t0 of tools) {
    const t = toolText(EN, t0), x = seoEn[t.id] || {};
    full.push(`## ${plain(t.title)}`, "", `URL: ${pageUrl(t.id, EN)}`, `Category: ${t.category}`, "", plain(t.summary), "");
    const method = text(x.method || t0.method);
    if (method) full.push(`How it is calculated: ${method}`, "");
    if (t0.keywords) full.push(`Used for: ${plain(t0.keywords)}`, "");
    for (const [q, a] of x.faq || []) full.push(`Q: ${text(q)}`, `A: ${text(a)}`, "");
    if (x.scenario) full.push(`At the bench: ${text(x.scenario)}`, "");
    if (x.guide) full.push(`${text(x.guideTitle || "Bench guide")}: ${text(x.guide)}`, "");
  }
  full.push("# Recipes", "");
  for (const slug of recipeSlugs) {
    const r = RECIPES[slug];
    full.push(`## ${plain(r.h1)}`, "", `URL: ${recipeUrl(slug)}`, "", text(r.description), "",
      "Quantities (100 mL | 500 mL | 1 L):");
    for (const row of r.rows) full.push("- " + row.map(text).join(" | "));
    full.push("", "Steps:");
    r.steps.forEach((st, i) => full.push(`${i + 1}. ${text(st)}`));
    if (r.pitfalls && r.pitfalls.length) { full.push("", "Pitfalls:"); for (const pf of r.pitfalls) full.push("- " + text(pf)); }
    for (const [q, a] of r.faq || []) full.push("", `Q: ${text(q)}`, `A: ${text(a)}`);
    full.push("");
  }
  full.push("# Reference tables", "");
  for (const slug of refSlugs) {
    const r = REFERENCE[slug];
    full.push(`## ${plain(r.h1)}`, "", `URL: ${refUrl(slug)}`, "", text(r.description), "");
    for (const tb of r.tables || []) {
      full.push(text(tb.caption) + ":", tb.head.map(text).join(" | "));
      for (const row of tb.rows) full.push(row.map(text).join(" | "));
      full.push("");
    }
    for (const tip of r.tips || []) full.push("- " + text(tip));
    if ((r.sources || []).length) full.push("", "Sources: " + r.sources.map((q) => `${q.label} (${q.url})`).join("; "));
    full.push("");
  }
  out["llms-full.txt"] = full.join("\n");
}
out["manifest.webmanifest"] = JSON.stringify({
  name: S(EN, "manifest.name"), short_name: S(EN, "manifest.shortName"), description: S(EN, "site.tagline"),
  start_url: "./", scope: "./", display: "standalone", background_color: "#f5f5f7", theme_color: "#0a66ff",
  icons: [{ src: "icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }],
}, null, 2) + "\n";

// Offline cache: the app shell plus every script; the cache name changes whenever any of them changes.
const assets = ["./", ...Object.keys(out).filter((f) => f.endsWith(".html") && !f.startsWith("seo/")), "css/app.css", "favicon.svg", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
  ...coreScripts, ...libFiles.filter((f) => lazyLibFiles.has(f)), ...toolFiles, ...fs.readdirSync(rel("js")).filter((f) => f.startsWith("vendor")).flatMap((d) =>
    fs.statSync(rel("js", d)).isDirectory() ? fs.readdirSync(rel("js", d)).map((f) => `js/${d}/${f}`) : []), "js/app.js"]
  .map(assetUrl);
const hash = crypto.createHash("sha256");
for (const a of assets) {
  if (a === "./") continue;
  const f = a.split("?")[0];
  hash.update(out[f] !== undefined ? out[f] : fs.readFileSync(rel(f)));
}
const version = hash.digest("hex").slice(0, 12);
out["sw.js"] = read("scripts/sw-template.js").replace("__VERSION__", version).replace("__ASSETS__", JSON.stringify(assets, null, 2));

// ---------- write or check ----------
let stale = [];
if (versionStale && check) stale.push("js/version.js");
for (const [f, content] of Object.entries(out)) {
  const p = rel(f);
  const old = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
  if (old === content) continue;
  if (check) stale.push(f);
  else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content); }
}
// Remove pages of tools that no longer exist
for (const locale of LOCALES) {
  const dir = locale.dir ? rel(locale.dir) : ROOT;
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith("-calculator.html"))) {
    const f = locale.dir + name;
    if (!out[f]) { if (check) stale.push(f + " (obsolete)"); else fs.unlinkSync(rel(f)); }
  }
}
if (check && stale.length) { console.error("Generated files are out of date: " + stale.join(", ") + "\nRun: node scripts/build-pages.mjs"); process.exit(1); }
const langs = multilingual ? ` in ${LOCALES.length} languages (${LOCALES.map((l) => l.code).join(", ")})` : "";
console.log(`${check ? "Checked" : "Built"} ${tools.length} tool pages, index, sitemap (${urls.length} URLs), manifest and sw.js (cache ${version})${langs}.`);
