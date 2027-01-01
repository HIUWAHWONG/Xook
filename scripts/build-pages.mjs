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
const typeset = createRequire(import.meta.url)("../js/lib/typeset.js");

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
// The bench cards (Methodology & Reference Formula, Bench FAQ) live in js/lib/bench-cards.js and are read here so the
// crawlable copy and the FAQPage markup come from the same table as the accordions the app draws.
const BENCH = (() => {
  const ctx = {};
  for (const f of ["js/lib/methods-cite.js", "js/lib/bench-cards.js"]) new Function("globalThis", fs.readFileSync(rel(f), "utf8"))(ctx);
  return ctx.XK.benchCards;
})();
const LAZY_LIBS = { plot: "js/lib/plot.js", stats: "js/lib/stats.js", figui: "js/lib/figui.js",
  grid: "js/lib/grid.js", datatable: "js/lib/datatable.js", badges: "js/lib/badges.js", sets: "js/lib/sets.js", chem: "js/lib/chem.js", reagents: "js/lib/reagents.js", abif: "js/lib/abif.js", gel: "js/lib/gel-physics.js", blotgeo: "js/lib/blot-geometry.js", qpcrcalc: "js/lib/qpcr-calc.js", qpcrfold: "js/lib/qpcr-fold.js", flowpanel: "js/lib/flowpanel.js", crisprcalc: "js/lib/crispr-edit.js", crisprguide: "js/lib/crispr-guide.js", enrichment: "js/lib/enrichment.js", cloning: "js/lib/cloning.js", platemap: "js/lib/plate-map.js", beadcleanup: "js/lib/bead-cleanup.js", robot: "js/lib/robot-compiler.js", liquidclass: "js/lib/liquid-class.js", platereader: "js/lib/plate-analysis.js", thermocycler: "js/lib/thermocycler.js", codehl: "js/lib/code-highlight.js", figassemble: "js/lib/figassemble.js", fcs: "js/lib/fcs-parser.js", fcsgate: "js/lib/fcs-gate.js", fcsfit: "js/lib/fcs-fit.js", fcscluster: "js/lib/fcs-cluster.js", fcsvirtual: "js/lib/fcs-virtual.js", taskqueue: "js/lib/task-queue.js", fcsexplorer: "js/lib/fcs-explorer.js", fcscompare: "js/lib/fcs-compare.js", fcsstats: "js/lib/fcs-stats-table.js", fcsstages: "js/lib/fcs-stages.js", fcsstyle: "js/lib/fcs-style.js", pptx: "js/lib/pptx-slide.js", fcsfigure: "js/lib/fcs-figure.js", fcscompose: "js/lib/fcs-compose.js", biostats: "js/lib/biostats.js", gelnorm: "js/lib/gel-norm.js", deviz: "js/lib/de-viz.js", survival: "js/lib/survival.js", roc: "js/lib/roc.js", seqconvert: "js/lib/seq-convert.js", benchdiagrams: "js/lib/bench-diagrams.js", cloningdiagrams: "js/lib/cloning-diagrams.js", plasmidedit: "js/lib/plasmid-edit.js", plasmidclone: "js/lib/plasmid-clone.js", plasmidview: "js/lib/plasmid-view.js", fcssuite: "js/lib/fcs-suite.js", pdfsvg: "js/lib/pdf-svg.js", panelmolarity: "js/lib/panel-molarity.js", paneldilution: "js/lib/panel-dilution.js", panelserial: "js/lib/panel-serial-dilution.js", workflowsuite: "js/lib/workflow-suite.js", assay: "js/lib/assay-suite.js", panelassay: "js/lib/panel-assay.js", synergy: "js/lib/synergy.js", panelsynergy: "js/lib/panel-synergy.js", labelpdf: "js/lib/label-pdf.js", solcalc: "js/lib/solution-calc.js", constructbar: "js/components/construct-bar.js", equationlock: "js/components/equation-lock.js", labelprint: "js/components/label-print.js", plateheatmap: "js/components/plate-heatmap.js", cellgrid: "js/components/cell-grid.js", codonopt: "js/lib/codon-opt.js" };
const lazyLibFiles = new Set(Object.values(LAZY_LIBS));
// units.js holds the unit tables that solutions.js reads as it loads, so it has to be first:
// alphabetical order put it after solutions.js, which then captured undefined and made every
// dilution throw. Load order is a dependency, not a detail — tests/load-order.test.js guards it.
const LIBS_FIRST = ["js/lib/units.js", "js/lib/legacy-keys.js"];
const libFiles = [...LIBS_FIRST, ...fs.readdirSync(rel("js/lib")).filter((f) => f.endsWith(".js")).sort()
  .map((f) => "js/lib/" + f).filter((f) => !LIBS_FIRST.includes(f)),
  // Shared UI components (script-global, loaded after the libs).
  ...fs.readdirSync(rel("js/components")).filter((f) => f.endsWith(".js")).sort().map((f) => "js/components/" + f)];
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
const fingerprinted = ["css/app.css", "css/xook-tour.css", "js/app.js", ...coreScripts, ...libFiles, ...toolFiles];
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
const registered = XK.tools.slice().sort((a, b) => a.title.localeCompare(b.title));
// A tool with a `host` ("suite-id|tab") is a step of that suite and nothing else: its code ships, but it has no page
// of its own and is listed nowhere. Its old address redirects to the suite.
const tools = registered.filter((t) => !t.host);
const ids = new Set();
for (const t of registered) {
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
// The support link is configured once, in js/lib/site-config.js; the static footers read it from there.
const SUPPORT_URL = (read("js/lib/site-config.js").match(/var XOOK_SUPPORT_URL = "([^"]+)"/) || [])[1];
const SUPPORT_ICON = (read("js/lib/site-config.js").match(/var XOOK_SUPPORT_ICON = '([^']+)'/) || [])[1];
if (!SUPPORT_ICON) throw new Error("js/lib/site-config.js must define XOOK_SUPPORT_ICON");
if (!SUPPORT_URL) throw new Error("js/lib/site-config.js must define XOOK_SUPPORT_URL");
const fingerprintHtml = (html, locale = EN) => {
  let out = html
    .replace(/{{SUPPORT_ICON}}/g, () => SUPPORT_ICON)
    .replace(/{{SUPPORT_URL}}/g, esc(SUPPORT_URL))
    .replace(/{{UP}}/g, locale.up)
    .replace('src="js/contact.js"', `src="${locale.up}js/contact.js"`)
    .replace('href="css/app.css"', `href="${localeAsset("css/app.css", locale)}"`)
    .replace('href="css/xook-tour.css"', `href="${localeAsset("css/xook-tour.css", locale)}"`)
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
const CORE = [
  ["fcs-viewer", "Gate, compensate and report .fcs files without leaving the browser."],
  ["solution-dilution", "Molarity, stock dilution and serial series in one three-tab suite."],
  ["protocol-builder", "Scale a protocol to N samples, then run it step by step at the bench."],
  ["oligo", "Tm, GC content, molecular weight and reverse complement for primers and oligos."],
  ["qpcr", "Fold change with reference genes, efficiency, replicate QC and statistics."],
  ["wb-gel-workbench", "Protein loading, band densitometry and a statistics bar plot in three steps."],
];
const MOST_USED = CORE.map((c) => c[0]);

// Tools that read a raw instrument file in the browser. They are listed as one group on the home page and in the sidebar.
const PARSER_GROUP = ["fcs-viewer", "ab1-viewer", "plate-reader-analyzer"];
function parserList(locale) {
  const missing = PARSER_GROUP.filter((id) => !tools.some((t) => t.id === id));
  if (missing.length) throw new Error(`PARSER_GROUP names tools that do not exist: ${missing.join(", ")}`);
  return '<ul class="quick-list">\n'
    + PARSER_GROUP.map((id) => tools.find((t) => t.id === id)).map((t) => {
      const x = toolText(locale, t);
      return `  <li><a href="${t.id}-calculator">${esc(x.title)}</a> &mdash; ${esc(x.summary)}</li>`;
    }).join("\n")
    + "\n</ul>";
}

function mostUsedList(locale) {
  const missing = MOST_USED.filter((id) => !tools.some((t) => t.id === id));
  if (missing.length) throw new Error(`MOST_USED names tools that do not exist: ${missing.join(", ")}`);
  return '<ul class="quick-list">\n'
    + CORE.map(([id, line]) => [tools.find((t) => t.id === id), line]).map(([t, line]) => {
      const x = toolText(locale, t);
      return `  <li><a href="${t.id}-calculator">${esc(x.title)}</a> &mdash; ${esc(line)}</li>`;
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
// Longer written notes per page (what each component does, a worked example, storage, bench use and
// extra questions) live in seo/notes/<kind>-*.json so the data files stay readable. Several files are
// merged; a slug appears in exactly one of them.
function loadNotes(prefix) {
  const dir = rel("seo/notes"), merged = {};
  if (!fs.existsSync(dir)) return merged;
  for (const f of fs.readdirSync(dir).filter((x) => x.startsWith(prefix + "-") && x.endsWith(".json")).sort()) {
    for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))) {
      if (merged[k]) throw new Error(`seo/notes/${f}: duplicate note for ${k}`);
      merged[k] = v;
    }
  }
  return merged;
}
const RECIPE_NOTES = loadNotes("recipes");
const TOOL_NOTES = loadNotes("tools");
const recipeFaq = (slug) => [...(RECIPES[slug].faq || []), ...((RECIPE_NOTES[slug] || {}).faq || [])];
const recipeFile = (slug) => slug + "-recipe.html";
const recipeUrl = (slug) => SITE + "/" + slug + "-recipe";
// Reference tables (ladder band sizes, enzyme reaction parameters) are read up front for the same
// reason: the calculator pages they belong to link to them and are built first.
const REFERENCE = JSON.parse(read("seo/reference.json"));
const refSlugs = Object.keys(REFERENCE);
const refFile = (slug) => slug + "-reference.html";
const refUrl = (slug) => SITE + "/" + slug + "-reference";
// The long methodology guides (seo/guides.json, text in seo/guides/<slug>.html), read up front for
// the same reason: the calculator pages link to the guides written for them.
const GUIDES = JSON.parse(read("seo/guides.json"));
const guideSlugs = Object.keys(GUIDES);
const guideFile = (slug) => slug + ".html";
const guideUrl = (slug) => SITE + "/" + slug;
const GUIDE_DATE = "2026-12-22";
// A guide written later than the first batch names its own date in seo/guides.json ("updated").
const guideDate = (g) => g.updated || GUIDE_DATE;
const guideUpdated = (g) => { const d = new Date(guideDate(g) + "T00:00:00Z"); return `${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "long", timeZone: "UTC" })} ${d.getUTCFullYear()}`; };

// A shelf of the guides for the home page, written into the HTML so a crawler that runs no script sees it.
function guideShelf(locale) {
  return `\n<h2>Protocols &amp; guides</h2>\n<p>Long-form methodology guides with worked examples, troubleshooting tables and references. `
    + `Each one links to the calculators that do its arithmetic.</p>\n<ul class="guide-shelf">\n`
    + guideSlugs.map((g) => `  <li><a href="${locale.up || ""}${g}.html">${esc(GUIDES[g].h1)}</a> &mdash; ${esc(GUIDES[g].description)}</li>`).join("\n")
    + `\n</ul>\n<p><a href="${locale.up || ""}guides.html"><b>All ${guideSlugs.length} guides <span class="arr" aria-hidden="true"></span></b></a></p>`;
}
// The calculators that carry a block of links to the reference pages written for them.
const REFERENCE_TOOLS = ["restriction", "ligation", "wb-gel-workbench"];

// Retired tool ids that were folded into another tool: {oldId: newId}. The old id keeps resolving in the app
// (XK.toolAliases, js/app.js) and the old page address becomes a small redirect stub pointing at the new page.
const TOOL_ALIASES = Object.assign(JSON.parse(read("seo/aliases.json")),
  Object.fromEntries(registered.filter((t) => t.host).map((t) => [t.id, t.host])));
// A value may be "tool-id|tab" when the old tool became a tab of the new one.
for (const [from, spec] of Object.entries(TOOL_ALIASES)) {
  const to = spec.split("|")[0];
  if (tools.some((t) => t.id === from)) throw new Error(`seo/aliases.json: ${from} is still a tool`);
  if (!tools.some((t) => t.id === to)) throw new Error(`seo/aliases.json: ${from} points at unknown tool ${to}`);
}

out["js/tools-manifest.js"] = "/* GENERATED by scripts/build-pages.mjs. What the shell needs to list a tool before its code is loaded. */\n" +
  "(function (root) {\n  root.XK = root.XK || {};\n  root.XK.buildId = " + JSON.stringify(buildId) + ";\n  root.XK.toolManifest = " +
  JSON.stringify(registered.map((t) => ({ id: t.id, host: t.host, title: t.title, symbol: t.symbol, category: t.category,
    summary: t.summary, keywords: t.keywords || "", remember: t.remember !== false,
    needs: t.needs && t.needs.length ? t.needs : undefined, src: "js/tools/" + t.id + ".js" })), null, 2).replace(/\n/g, "\n  ") +
  ";\n  root.XK.toolAliases = " + JSON.stringify(TOOL_ALIASES) +
  ";\n  root.XK.libs = " + JSON.stringify(LAZY_LIBS) +
  ";\n  root.XK.coreWorkbenches = " + JSON.stringify(CORE.map(([id, line]) => ({ id, line }))) +
  ";\n  root.XK.parserGroup = " + JSON.stringify(PARSER_GROUP) +
  ";\n  root.XK.recipeCount = " + recipeSlugs.length +
  ";\n  root.XK.referenceCount = " + refSlugs.length +
  ";\n  root.XK.guideCount = " + guideSlugs.length +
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
    + `</p>\n<p><a href="recipes"><b>All ${recipeSlugs.length} lab recipes <span class="arr" aria-hidden="true"></span></b></a></p>\n</div>`;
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
    + `\n<p><a href="${locale.up}reference"><b>All ${refSlugs.length} reference tables <span class="arr" aria-hidden="true"></span></b></a></p>\n</div>`;
}

for (const locale of LOCALES) {
  const seoText = JSON.parse(localeExists(locale, "seo/tools.json") ? localeRead(locale, "seo/tools.json") : "{}");

  out[pageFile("", locale)] = render({
    tool: null, locale,
    title: S(locale, "home.title"),
    description: S(locale, "home.description", { count: tools.length }),
    info: `<h1 class="seo-h1">${S(locale, "home.h1")}</h1>\n`
      + localeRead(locale, "seo/home.html").trim()
      + `\n<h2>${esc(S(locale, "home.coreWorkbenches"))}</h2>\n` + mostUsedList(locale)
      + `\n<h2>${esc(S(locale, "home.parsers"))}</h2>\n` + parserList(locale)
      + `\n<h2>${esc(S(locale, "home.allTools"))}</h2>\n` + allToolsList(locale)
      // Hubs and site pages that no tool page links to, so every page is within two clicks of home.
      + `\n<h2>Recipes, reference tables &amp; site</h2>\n<div class="tool-index"><p>`
      + `<a href="${locale.up || ""}recipes">${recipeSlugs.length} lab recipes</a> &middot; `
      + `<a href="${locale.up || ""}reference">${refSlugs.length} reference tables</a> &middot; `
      + `<a href="${locale.up || ""}guides.html">${guideSlugs.length} methodology guides</a> &middot; `
      + `<a href="${locale.up || ""}about.html">About</a> &middot; <a href="${locale.up || ""}privacy.html">Privacy Policy</a> &middot; `
      + `<a href="${locale.up || ""}terms.html">Terms of Use</a> &middot; <a href="${locale.up || ""}contact.html">Contact</a></p></div>`
      + guideShelf(locale),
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
    const tn = TOOL_NOTES[t.id] || {};
    for (const [q, a] of [...(extra.faq || []), ...(tn.faq || [])]) info.push(`<h3>${esc(q)}</h3>`, `<p>${a}</p>`);
    // Methodology and three more bench questions for the core tools; the app draws these as accordions and drops this copy.
    if (locale === EN && BENCH.has(t.id)) info.push(BENCH.staticHtml(t.id));
    // Written notes (English only): a worked example with real numbers, then limits and bench cautions.
    if (tn.example) info.push(`<h2>Worked example</h2>`, tn.example);
    if (tn.notes) info.push(`<h2>Notes and limits</h2>`, tn.notes);
    // A short, concrete bench scenario: who opens this tool, with what in hand, and what they leave with.
    if (extra.scenario) info.push(`<h2>${esc(S(locale, "tool.scenario"))}</h2>`, extra.scenario);
    // The bench guide: how the calculation is actually used, which is what somebody searching for
    // the protocol rather than the number has come for.
    if (extra.guide) info.push(`<h2>${esc(extra.guideTitle || "Protocol & bench guide")}</h2>`, extra.guide);
    // The three tools people open while making a reagent up get a way into the recipe pages.
    if (["buffers", "solution-dilution"].includes(t.id)) info.push(recipeIndex(null));
    if (REFERENCE_TOOLS.includes(t.id)) info.push(referenceLinks(t.id, locale));
    const myGuides = guideSlugs.filter((g) => GUIDES[g].tools.includes(t.id));
    if (myGuides.length) {
      info.push(`<h2>${myGuides.some((g) => GUIDES[g].cluster) ? "Related Methodology Guides" : "Guides that use this tool"}</h2>`, "<p>" + myGuides.map((g) => `<a href="${locale.up}${g}.html">${esc(GUIDES[g].h1)}</a>`).join("<br>") + "</p>");
    }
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
    // One FAQPage per page: the hand-written questions, the written notes and the bench-card questions, each question once.
    const faqList = [];
    for (const [q, a] of [...(extra.faq || []), ...((TOOL_NOTES[t.id] || {}).faq || []), ...(locale === EN ? BENCH.faqFor(t.id) : [])]) {
      if (!faqList.some(([x]) => x === q)) faqList.push([q, a]);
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
        ...(faqList.length ? [{ "@context": "https://schema.org", "@type": "FAQPage",
          mainEntity: faqList.map(([q, a]) => ({ "@type": "Question", name: q,
            acceptedAnswer: { "@type": "Answer", text: a } })) }] : []),
      ],
    });
  }
}

// ---------- static pages (about, privacy) ----------
const staticTemplate = read("scripts/static-template.html");
const STATIC = ["about", "privacy", "terms", "contact"];

/* ---------------- recipe landing pages ----------------
 *
 * One static page per reagent, for the searches that name a reagent and a strength rather than a
 * calculation: "how to make 10X PBS", "1M Tris-HCl pH 8.0 recipe". Each carries the three volumes a
 * bench actually makes, the steps, the mistakes, and a way into the calculator for any other
 * volume. They are generated from seo/recipes.json through the same template as about and privacy,
 * so they inherit the shell, the styles and the fingerprinting.
 */
// The static copy of the Bench Notes & Friendly Reminders card (the app draws the same card under a result).
function benchNotesHtml(items) {
  if (!items || !items.length) return "";
  return '<aside class="bench-notes" aria-label="Bench Notes &amp; Friendly Reminders">\n<h3>Bench Notes &amp; Friendly Reminders</h3>\n<ul>\n'
    + items.map((x) => `<li>${x}</li>`).join("\n") + "\n</ul>\n</aside>\n"
    + '<p class="bench-closing">Double-check your pipette volume setting before dispensing. Wishing you clean results and a smooth day at the bench!</p>';
}
function recipeBody(slug) {
  const r = RECIPES[slug];
  const rows = r.rows.map((cells) =>
    "<tr>" + cells.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`)).join("") + "</tr>").join("\n");
  const related = (r.related || []).filter((id) => tools.some((t) => t.id === id));
  const primary = related[0];
  const n = RECIPE_NOTES[slug] || {};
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
    '<script src="js/recipe-scale.js" defer></script>',
    n.mass ? "<h2>Mass for other volumes</h2>\n" + n.mass : "",
    "<h2>How to make it</h2>",
    "<ol>\n" + r.steps.map((x) => `  <li>${x}</li>`).join("\n") + "\n</ol>",
    "<h2>What goes wrong</h2>",
    "<ul>\n" + r.pitfalls.map((x) => `  <li>${x}</li>`).join("\n") + "\n</ul>",
    n.bench ? '<div class="bench-notes"><h3>Bench Note</h3>\n' + n.bench + "</div>" : "",
    n.why ? "<h2>What each component does</h2>\n" + n.why : "",
    n.example ? "<h2>Worked example</h2>\n" + n.example : "",
    n.use ? "<h2>Using it at the bench</h2>\n" + n.use : "",
    n.storage ? "<h2>Storage and shelf life</h2>\n" + n.storage : "",
    n.extra || "",
    benchNotesHtml(n.benchNotes),
    recipeFaq(slug).length ? "<h2>FAQ</h2>\n" + recipeFaq(slug).map(([q, a]) => `<h3>${esc(q)}</h3>\n<p>${a}</p>`).join("\n") : "",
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
  const faqLd = recipeFaq(slug).length ? `\n<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: recipeFaq(slug).map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a.replace(/<[^>]+>/g, "") } })) })}</script>\n` : "";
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
    + `\n<p class="recipe-back"><a href="./"><b><span class="arr arr-l" aria-hidden="true"></span>All ${tools.length} calculators and tools</b></a></p>`;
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
const REF_NOTES = loadNotes("reference");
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
    + `</p>\n<p><a href="reference"><b>All ${refSlugs.length} reference tables <span class="arr" aria-hidden="true"></span></b></a></p>\n</div>`;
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
  const n = REF_NOTES[slug] || {};
  return [
    `<h1 class="seo-h1">${esc(r.h1)}</h1>`,
    r.intro,
    ...r.tables.map(refTable),
    primary ? `<p class="recipe-cta"><a class="btn btn-primary" href="${primary}-calculator">${cta[primary] || `Open the ${title(primary)} calculator`}</a></p>` : "",
    "<h2>Practical notes</h2>",
    "<ul>\n" + r.tips.map((x) => `  <li>${x}</li>`).join("\n") + "\n</ul>",
    n.how ? "<h2>How to read and use these values</h2>\n" + n.how : "",
    n.example ? "<h2>Worked example</h2>\n" + n.example : "",
    n.details ? "<h2>At the bench</h2>\n" + n.details : "",
    n.faq && n.faq.length ? "<h2>Common questions</h2>\n" + n.faq.map(([q, a]) => `<h3>${esc(q)}</h3>\n<p>${a}</p>`).join("\n") : "",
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
    + `page its numbers came from.</p>\n`
    + `<h2>How to use these tables</h2>\n`
    + `<p>The ladder pages list the size of each band so that you can label a gel, estimate the size of an unknown band against the nearest `
    + `markers, and check how much DNA or protein a marker band carries when the vendor publishes it. Where a vendor does not publish a value, `
    + `the page says so rather than filling the gap. The enzyme pages give the recognition sequence, the kind of end the enzyme leaves, the `
    + `reaction buffer and temperature, whether the enzyme can be heat inactivated, and notes on sensitivity to methylation, so that a digest `
    + `or a Golden Gate design can be planned before the tube is opened.</p>\n`
    + `<p>Vendors revise products and lots, and a datasheet shipped with your own reagent always takes precedence over a summary table. The `
    + `calculators linked from each page, the gel densitometry, ligation and restriction tools, take these values as their starting point, and `
    + `the <a href="guides.html">methodology guides</a> explain when each method is appropriate.</p>\n`
    + `<h2>Reading a band table</h2>\n`
    + `<p>A DNA ladder is read on a logarithmic scale: distance migrated is roughly linear in the logarithm of fragment length, so two neighbouring bands near the top of a gel are closer together in size than their spacing suggests. Prestained protein markers carry dye that shifts mobility, so their apparent masses are approximate and depend on the gel percentage and running buffer. Where an enzyme page lists a heat-inactivation temperature, an entry of &ldquo;no&rdquo; means a column or extraction step is needed instead.</p>\n` + sections
    + `\n<p class="recipe-back"><a href="./"><b><span class="arr arr-l" aria-hidden="true"></span>All ${tools.length} calculators and tools</b></a></p>`;
  out["reference.html"] = fingerprintHtml(staticTemplate
    .replace("{{VERIFY}}\n", verifyTag ? verifyTag + "\n" : "")
    .replace("{{HREFLANG}}\n", "")
    .replace(/{{HTML_LANG}}/g, EN.htmlLang)
    .replace(/{{TITLE}}/g, esc(`${refSlugs.length} Reference Tables: DNA & Protein Ladders, Enzymes | Xook`))
    .replace(/{{DESCRIPTION}}/g, esc(`Quick reference: band sizes for ${refSlugs.length - 10} common DNA and protein ladders, and `
      + "recognition site, overhang, buffer and heat inactivation for 10 restriction enzymes."))
    .replace(/{{CANONICAL}}/g, SITE + "/reference")
    .replace(/{{SITE}}/g, SITE)
    .replace(/{{SOURCE}}/g, "reference.json")
    .replace("{{CONTENT}}", `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>\n`
      + ldScript(crumbList([["Home", SITE + "/"], ["Reference tables", SITE + "/reference"]]))
      + body.split("\n").map((l) => "      " + l).join("\n")), EN);
}


/* ---------------- methodology guides ----------------
 *
 * Long-form guides (seo/guides/<slug>.html, metadata in seo/guides.json) and the hub that lists
 * them. A guide is a TechArticle: a byline, a reading time, a table of contents built from its
 * headings, its own references, and links both ways to the calculators it explains. The text is
 * written in the source file; the page only adds the frame, so a number is never typed twice.
 */
const READ_WPM = 220;
const wordsOf = (html) => (String(html).replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ")
  .replace(/&[#\w]+;/g, " ").match(/[A-Za-z0-9][\w'.%\/-]*/g) || []).length;
const slugify = (x) => x.replace(/<[^>]+>/g, "").replace(/&[#\w]+;/g, " ").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const toolLink = (id) => { const t = tools.find((x) => x.id === id); return t ? `<a href="${id}-calculator">${esc(toolText(EN, t).title)}</a>` : null; };
for (const g of guideSlugs) for (const id of GUIDES[g].tools) if (!tools.some((t) => t.id === id)) throw new Error(`${g} names a tool that does not exist: ${id}`);

// Tool action cards: a thin-bordered white card per calculator, a 14px line arrow, no text arrows.
const CARD_ARROW = `<svg class="tool-action-arrow" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4"/></svg>`;
const firstSentence = (txt) => { const m = String(txt).match(/^.*?[.!?](?=\s|$)/); const s = (m ? m[0] : String(txt)).trim(); return s.length > 110 ? s.slice(0, 107).replace(/\s+\S*$/, "") + "..." : s; };
function toolActionCards(ids, label) {
  const cards = ids.map((id) => {
    const t = tools.find((x) => x.id === id); if (!t) return "";
    const tt = toolText(EN, t);
    return `<a class="tool-action-card" href="${id}-calculator"><span class="tool-action-body"><b>${esc(tt.title)}</b><span>${esc(firstSentence(tt.summary))}</span></span>${CARD_ARROW}</a>`;
  }).filter(Boolean).join("\n");
  return `<div class="tool-action-cards" role="group" aria-label="${esc(label)}">\n${cards}\n</div>`;
}
// One compact strip of up to three cards in the middle of the article (before an <h2>, a third of the way down).
function withToolStrip(body, ids) {
  const heads = [...body.matchAll(/<h2[ >]/g)].map((m) => m.index);
  if (heads.length < 3) return body;
  const at = heads[Math.max(1, Math.floor(heads.length / 3))];
  return body.slice(0, at) + toolActionCards(ids.slice(0, 3), "Run this step in Xook") + "\n" + body.slice(at);
}

function guideParts(slug) {
  let body = read(`seo/guides/${slug}.html`).trim();
  const toc = [];
  body = body.replace(/<h2>([\s\S]*?)<\/h2>/g, (m, inner) => { const id = slugify(inner); toc.push([id, inner]); return `<h2 id="${id}">${inner}</h2>`; });
  return { body, toc, words: wordsOf(body) };
}
const guideWords = {};

// A soft callout on the flow cytometry guides: one mid-article, one at the end. Plain link, no script, no popup.
const guideSupport = (text) => `<aside class="guide-support"><p>${text} <a href="${esc(SUPPORT_URL)}" target="_blank" rel="noopener noreferrer">Support Xook on Ko-fi <span class="arr" aria-hidden="true"></span></a></p></aside>`;
function withMidSupport(body) {
  const heads = [...body.matchAll(/<h2[ >]/g)].map((m) => m.index);
  if (heads.length < 4) return body;
  const at = heads[Math.floor(heads.length / 2)];
  return body.slice(0, at) + guideSupport("Xook is free, browser-local and open-methodology. If this guide saved you time at the bench, you can help keep it independent.") + "\n" + body.slice(at);
}
function guideBody(slug) {
  const g = GUIDES[slug];
  const parts = guideParts(slug);
  const { toc, words } = parts;
  const body = withToolStrip(g.cluster === "flow" ? withMidSupport(parts.body) : parts.body, g.tools);
  guideWords[slug] = words;
  const mins = Math.max(1, Math.round(words / READ_WPM));
  const others = guideSlugs.filter((x) => x !== slug);
  return [
    `<p class="guide-topic">${esc(g.topic)} &middot; Protocols &amp; Guides</p>`,
    `<h1 class="seo-h1">${esc(g.h1)}</h1>`,
    `<p class="guide-byline">Compiled by the <a href="about.html#editorial-policy">Xook Maintainer</a> &middot; Based on peer-reviewed molecular &amp; cell biology protocols</p>`,
    `<p class="guide-meta"><span>${mins} min read</span> &middot; <span>${words.toLocaleString("en-US")} words</span> &middot; <span>Updated ${guideUpdated(g)}</span></p>`,
    `<nav class="guide-toc" aria-label="Contents"><h2 class="guide-toc-title">Contents</h2><ol>`
      + toc.map(([id, t]) => `<li><a href="#${id}">${t}</a></li>`).join("") + `</ol></nav>`,
    body,
    ...(g.cluster === "flow" ? [guideSupport("Found this methodology useful? Xook is free, runs in your browser and never uploads your data.")] : []),
    "<h2 id=\"calculators-for-this-guide\">Calculators for this guide</h2>",
    toolActionCards(g.tools, "Calculators for this guide"),
    ...(g.cluster ? [
      "<h2 id=\"related-methodology-guides\">Related Methodology Guides</h2>",
      `<div class="recipe-grid">` + guideSlugs.filter((x) => x !== slug && GUIDES[x].cluster === g.cluster)
        .map((x) => `<a class="recipe-card" href="${x}.html"><b>${esc(GUIDES[x].h1)}</b><span>${esc(GUIDES[x].description)}</span></a>`).join("\n") + `</div>`,
    ] : []),
    `<p class="hint">Editorial note: this guide is compiled by the Xook Maintainer, is not itself peer reviewed, and cites published sources so that you can check it. Spotted a mistake? Tell us on the <a href="contact.html">contact page</a>. See the <a href="about.html#editorial-policy">editorial policy</a> and the <a href="terms.html">research disclaimer</a>.</p>`,
    "<h2 id=\"more-guides\">More guides</h2>",
    "<ul>\n" + others.map((o) => `  <li><a href="${o}.html">${esc(GUIDES[o].h1)}</a></li>`).join("\n") + "\n</ul>",
    `<p><a href="guides.html"><b><span class="arr arr-l" aria-hidden="true"></span>All ${guideSlugs.length} guides</b></a></p>`,
  ].join("\n");
}

for (const slug of guideSlugs) {
  const g = GUIDES[slug];
  const inner = guideBody(slug);
  const words = guideWords[slug];
  const jsonld = {
    "@context": "https://schema.org", "@type": "TechArticle", headline: g.h1, name: g.h1, description: g.description,
    url: guideUrl(slug), mainEntityOfPage: guideUrl(slug), inLanguage: EN.htmlLang,
    datePublished: guideDate(g), dateModified: guideDate(g), wordCount: words,
    timeRequired: "PT" + Math.max(1, Math.round(words / READ_WPM)) + "M", articleSection: g.topic,
    proficiencyLevel: "Expert",
    author: { "@type": "Organization", name: "Xook Maintainer", url: SITE + "/about.html" },
    publisher: { "@type": "Organization", name: "Xook", url: SITE + "/", logo: { "@type": "ImageObject", url: SITE + "/icons/icon-512.png" } },
    isPartOf: { "@type": "WebSite", name: "Xook", url: SITE + "/" },
    image: SITE + "/icons/og-image.png",
  };
  out[guideFile(slug)] = fingerprintHtml(staticTemplate
    .replace("{{VERIFY}}\n", verifyTag ? verifyTag + "\n" : "")
    .replace("{{HREFLANG}}\n", "")
    .replace(/{{HTML_LANG}}/g, EN.htmlLang)
    .replace(/{{TITLE}}/g, esc(g.title))
    .replace(/{{DESCRIPTION}}/g, esc(g.description))
    .replace(/{{CANONICAL}}/g, guideUrl(slug))
    .replace(/{{SITE}}/g, SITE)
    .replace(/{{SOURCE}}/g, "guides/" + slug + ".html")
    .replace("{{CONTENT}}", `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>\n`
      + ldScript(crumbList([["Home", SITE + "/"], ["Guides", SITE + "/guides"], [g.h1, guideUrl(slug)]]))
      + inner.split("\n").map((l) => "      " + l).join("\n")), EN);
}

// The hub: every guide on one page, each with its topic, reading time and the calculators it uses.
{
  const cards = guideSlugs.map((slug) => {
    const g = GUIDES[slug];
    const mins = Math.max(1, Math.round(guideWords[slug] / READ_WPM));
    return `<a class="recipe-card" href="${slug}.html"><b>${esc(g.h1)}</b><span>${esc(g.description)} `
      + `<em>${esc(g.topic)} &middot; ${mins} min read</em></span></a>`;
  }).join("\n");
  const jsonld = {
    "@context": "https://schema.org", "@type": "CollectionPage", name: "Protocols & Guides", url: SITE + "/guides",
    description: "Long-form wet-lab and bioinformatics methodology guides with worked examples and references.",
    isPartOf: { "@type": "WebSite", name: "Xook", url: SITE + "/" },
    mainEntity: { "@type": "ItemList", numberOfItems: guideSlugs.length,
      itemListElement: guideSlugs.map((s, i) => ({ "@type": "ListItem", position: i + 1, name: GUIDES[s].h1, url: guideUrl(s) })) },
  };
  const body = `<h1>Protocols &amp; Guides</h1>\n`
    + `<p class="lead">${guideSlugs.length} long-form methodology guides for the wet lab and the analysis that follows it: experimental design, `
    + `normalisation, cloning, sequencing library clean-up, figures, automation, buffers, cell-based assays, flow cytometry, choosing a statistical test, survival curves and diagnostic ROC analysis. Each gives concrete `
    + `concentrations and equations, worked examples with real numbers, a troubleshooting table and a list of published references, `
    + `and links to the Xook calculators that do the arithmetic.</p>\n`
    + `<p class="guide-byline">Compiled by the <a href="about.html#editorial-policy">Xook Maintainer</a> &middot; Based on peer-reviewed molecular &amp; cell biology protocols</p>\n`
    + `<p class="hint">Guides are not themselves peer reviewed. `
    + `See the <a href="about.html#editorial-policy">editorial policy</a>; corrections are welcome on the <a href="contact.html">contact page</a>.</p>\n`
    + `<section class="recipe-group">\n<div class="recipe-grid">\n${cards}\n</div>\n</section>\n`
    + `<h2>How the guides are written</h2>\n`
    + `<p>Each guide starts from the decisions a bench scientist actually faces, in the order they come up, and writes the arithmetic out `
    + `so that it can be checked: the equation, then a worked example with real numbers, then the common ways the result goes wrong. `
    + `Where a value depends on a vendor, a kit lot or an instrument, the guide says so and points to the manual instead of quoting a number `
    + `from memory. References are published papers, standards and vendor documents, cited by author, year and journal. Where a method is `
    + `simplified, the final section of the guide states where it stops being valid.</p>\n`
    + `<h3>Using the guides with the calculators</h3>\n`
    + `<p>Every guide ends with a list of the Xook calculators that carry out its arithmetic, and each of those calculator pages links back `
    + `to the guides that use it. A typical route is to read the guide once to choose the design, then use the calculators for the numbers: `
    + `for example the qPCR guide with the qPCR plate analyser, the cloning guide with the ligation and Gibson tools, or the buffer guide with the `
    + `buffer pH tool and the molarity calculator. The calculators run in your browser and send nothing anywhere.</p>\n`
    + `<h3>Limits and corrections</h3>\n`
    + `<p>The guides describe widely used methods and are not a substitute for the manual of your kit, the datasheet of your reagents or your `
    + `institution&rsquo;s safety procedures. They are prepared by the Xook maintainer, are not peer reviewed and are updated when an error is `
    + `found; the date at the top of each guide shows when it last changed. Please report mistakes on the <a href="contact.html">contact page</a>.</p>\n`
    + `<p class="recipe-back"><a href="./"><b><span class="arr arr-l" aria-hidden="true"></span>All ${tools.length} calculators and tools</b></a></p>`;
  out["guides.html"] = fingerprintHtml(staticTemplate
    .replace("{{VERIFY}}\n", verifyTag ? verifyTag + "\n" : "")
    .replace("{{HREFLANG}}\n", "")
    .replace(/{{HTML_LANG}}/g, EN.htmlLang)
    .replace(/{{TITLE}}/g, esc("Protocols & Guides: Wet-Lab Methods & Analysis | Xook"))
    .replace(/{{DESCRIPTION}}/g, esc(`${guideSlugs.length} long-form methodology guides: qPCR design, Western blot normalisation, cloning, SPRI bead selection, journal figures, lab automation, buffers, IC50 analysis, flow cytometry, statistics, survival and ROC analysis.`))
    .replace(/{{CANONICAL}}/g, SITE + "/guides")
    .replace(/{{SITE}}/g, SITE)
    .replace(/{{SOURCE}}/g, "guides.json")
    .replace("{{CONTENT}}", `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>\n`
      + ldScript(crumbList([["Home", SITE + "/"], ["Guides", SITE + "/guides"]]))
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

// Thin-page gate. Every generated page is measured by the words a crawler can read without running
// JavaScript (the static article or main body, minus the link index, navigation and scripts). A page
// under THIN_WORDS is marked noindex,follow and dropped from the sitemap; all others lose the placeholder.
// The aim is zero such pages: expand them rather than hide them. Any page caught here is printed.
const THIN_WORDS = 650;
const staticWords = (html) => {
  const m = html.match(/<main class="static-body">([\s\S]*?)<\/main>/) || html.match(/<article id="page-info"[^>]*>([\s\S]*?)<\/article>/);
  if (!m) return null;
  const text = m[1].replace(/<div class="tool-index">[\s\S]*?<\/div>/g, " ").replace(/<(script|style|nav)[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ").replace(/&[#\w]+;/g, " ");
  return (text.match(/[A-Za-z0-9][\w'.%\/-]*/g) || []).length;
};
const thinPages = new Set();
for (const f of Object.keys(out)) {
  if (!f.endsWith(".html") || /^google[0-9a-f]+\.html$/.test(f)) continue;
  const words = staticWords(out[f]);
  if (words === null) continue;
  if (words < THIN_WORDS) {
    thinPages.add(f);
    out[f] = out[f].replace("<!--robots-->", '<meta name="robots" content="noindex, follow">');
    console.warn(`THIN PAGE (${words} words): ${f} is marked noindex and left out of sitemap.xml`);
  }
}
for (const f of Object.keys(out)) if (f.endsWith(".html")) out[f] = out[f].replace("<!--robots-->", "");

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
  for (const slug of guideSlugs) {
    const file = guideFile(slug);
    sitemapEntries.push({ page: slug, loc: guideUrl(slug), lastmod: lastmodFor(file, out[file] || "") });
  }
  sitemapEntries.push({ page: "guides", loc: SITE + "/guides", lastmod: lastmodFor("guides.html", out["guides.html"] || "") });
  for (const page of ["", ...tools, ...STATIC]) {
    const file = pageFile(page, locale);
    sitemapEntries.push({ page, loc: pageUrl(page, locale), lastmod: lastmodFor(file, out[file] || "") });
  }
}
const alternates = (page) => (!multilingual ? "" : LOCALES
  .map((l) => `\n    <xhtml:link rel="alternate" hreflang="${l.htmlLang}" href="${pageUrl(page, l)}"/>`)
  .join("") + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${pageUrl(page, EN)}"/>\n  `);
for (let i = sitemapEntries.length - 1; i >= 0; i--) {
  if ([...thinPages].some((f) => sitemapEntries[i].loc.endsWith("/" + f.replace(/\.html$/, "")) || sitemapEntries[i].loc.endsWith("/" + f))) sitemapEntries.splice(i, 1);
}
const urls = sitemapEntries.map((e) => e.loc);
out[LASTMOD_FILE] = JSON.stringify(nextLastmod, null, 1) + "\n";
out["sitemap.xml"] = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"' +
  (multilingual ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : "") + ">\n" +
  sitemapEntries.map((e) => `  <url><loc>${e.loc}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ""}${alternates(e.page)}</url>`).join("\n") + "\n</urlset>\n";
// Search and AdSense crawlers are named so that nobody has to guess whether the wildcard covers them.
// Content-Signal (contentsignals.org): public calculators and recipes are open to search, AI answers and training.
out["robots.txt"] = `User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=yes\nAllow: /\n\nUser-agent: Googlebot\nAllow: /\n\nUser-agent: Mediapartners-Google\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`;
// llms.txt: a plain-text map of the site for AI search engines and crawlers - every tool, recipe and
// reference table, one line each, in the llms.txt convention (H1, blockquote summary, H2 link lists).
// llms-full.txt carries the same pages with their content (formula, questions, steps, tables), so a
// model can answer from it without fetching every page. Both are built from the same sources as the
// pages themselves, so the counts and URLs can never drift from the site.
{
  const plain = (x) => String(x).replace(/\s+/g, " ").trim();
  // HTML from the seo files to plain text: tags dropped, the few entities in use decoded.
  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", times: "\u00d7", minus: "\u2212", deg: "\u00b0", micro: "\u00b5",
    ndash: "\u2013", chi: "\u03c7", sum: "\u2211", aacute: "\u00e1", iacute: "\u00ed", Scaron: "\u0160", mdash: "\u2014", ldquo: "\u201c", rdquo: "\u201d", lsquo: "\u2018", rsquo: "\u2019", hellip: "\u2026",
    rarr: "\u2192", larr: "\u2190", plusmn: "\u00b1", divide: "\u00f7", middot: "\u00b7", le: "\u2264", ge: "\u2265", asymp: "\u2248", alpha: "\u03b1", beta: "\u03b2", sigma: "\u03c3", epsilon: "\u03b5", bull: "\u2022", harr: "\u2194", prime: "\u2032", prop: "\u221d", radic: "\u221a", sup1: "\u00b9", sup2: "\u00b2", sup3: "\u00b3", theta: "\u03b8", frac12: "\u00bd", Omega: "\u03a9", Sigma: "\u03a3", Delta: "\u0394" };
  const text = (html) => plain(String(html == null ? "" : html)
    .replace(/<sup>(.*?)<\/sup>/g, "^$1").replace(/<sub>(.*?)<\/sub>/g, "_$1")
    .replace(/<\/(p|li|h[1-6]|tr|div|td|th)>/g, " ").replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#39;/g, "'")
    .replace(/&(\w+);/g, (m, n) => (n in ENT ? ENT[n] : m)));
  const seoEn = JSON.parse(read("seo/tools.json"));
  const lines = ["# Xook", "", "> " + plain(S(EN, "site.tagline")), "",
    `Xook has ${tools.length} free browser-based calculators and tools, ${guideSlugs.length} methodology guides, ${recipeSlugs.length} lab recipes and ${refSlugs.length} reference tables. `
    + "Everything runs in the visitor's browser; no data is uploaded. Full content for every page: " + SITE + "/llms-full.txt", ""];
  const byCat = new Map();
  for (const t of tools) { if (!byCat.has(t.category)) byCat.set(t.category, []); byCat.get(t.category).push(t); }
  for (const [cat, list] of byCat) {
    lines.push("## " + cat, "");
    for (const t of list) lines.push(`- [${plain(t.title)}](${pageUrl(t.id, EN)}): ${plain(t.summary)}`);
    lines.push("");
  }
  lines.push("## Guides", "");
  for (const g of guideSlugs) lines.push(`- [${plain(GUIDES[g].h1)}](${guideUrl(g)}): ${plain(GUIDES[g].description)}`);
  lines.push("- [All guides](" + SITE + "/guides)", "",
    "## About and policies", "", `- [About and editorial policy](${SITE}/about)`, `- [Privacy Policy](${SITE}/privacy)`,
    `- [Terms of Use and research disclaimer](${SITE}/terms)`, `- [Contact and corrections](${SITE}/contact)`, "");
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
  full.push("# Guides", "");
  for (const g of guideSlugs) {
    full.push(`## ${plain(GUIDES[g].h1)}`, "", `URL: ${guideUrl(g)}`, "", plain(GUIDES[g].description), "", text(read(`seo/guides/${g}.html`)), "");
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

// Redirect stubs for retired tool pages: the canonical is the page the tool moved to, and the hash is
// rewritten to the new id so bookmarks and Share links (#/old-id?s=...) still open the right tool.
for (const locale of LOCALES) {
  for (const [from, spec] of Object.entries(TOOL_ALIASES)) {
    const [to, tab] = spec.split("|");
    const target = tools.find((t) => t.id === to);
    const url = pageUrl(target, locale), dest = `${to}-calculator`;
    const name = esc(toolText(locale, target).title);
    out[`${locale.dir}${from}-calculator.html`] = `<!DOCTYPE html>
<html lang="${locale.htmlLang}">
<head>
  <meta charset="utf-8">
  <title>${name} | Xook</title>
  <meta name="robots" content="noindex,follow">
  <link rel="canonical" href="${url}">
  <meta http-equiv="refresh" content="0; url=${dest}">
  <script>(function () { var h = location.hash${tab ? ` || "#/${from}"` : ""}; h = h.replace("#/${from}", "#/${to}");${tab ? ` h += (h.indexOf("?") < 0 ? "?" : "&") + "tab=${tab}";` : ""} location.replace("${dest}" + location.search + h); })();</script>
</head>
<body>
  <p>This tool moved: <a href="${dest}">${name}</a>.</p>
</body>
</html>
`;
  }
}

// Offline cache: the app shell plus every script; the cache name changes whenever any of them changes.
const assets = ["./", ...Object.keys(out).filter((f) => f.endsWith(".html") && !f.startsWith("seo/")), "css/app.css", "css/xook-tour.css", "favicon.svg", "js/recipe-scale.js", "js/workers/fcs-worker.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
  ...coreScripts, ...libFiles.filter((f) => lazyLibFiles.has(f)), ...toolFiles, ...fs.readdirSync(rel("js")).filter((f) => f.startsWith("vendor")).flatMap((d) =>
    fs.statSync(rel("js", d)).isDirectory() ? fs.readdirSync(rel("js", d)).map((f) => `js/${d}/${f}`) : []), "js/app.js"]
  .map(assetUrl);
// Typed arrows in static page text become the inline line icons (js/lib/typeset.js); the head keeps plain text.
for (const f of Object.keys(out)) {
  if (!f.endsWith(".html") || typeof out[f] !== "string") continue;
  out[f] = out[f].replace(/(<body[^>]*>)([\s\S]*)(<\/body>)/, (m, open, body, close) => open + typeset.arrowsInHtml(body) + close);
}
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
