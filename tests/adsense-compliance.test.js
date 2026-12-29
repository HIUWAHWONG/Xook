/* AdSense content-quality audit of the built site: every sitemap page has enough visible text, the
 * footer trust links and a canonical URL, the guides carry one consistent byline, no third-party
 * product names appear, and the crawler files are in place. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const MIN_WORDS = 650;

const sitemap = read("sitemap.xml");
const pages = [...new Set([...sitemap.matchAll(/<loc>https:\/\/xook\.uk\/?([^<]*)<\/loc>/g)].map((m) => {
  let p = m[1].replace(/^[a-z]{2}(-[A-Za-z]+)?\//, (x) => (fs.existsSync(path.join(ROOT, x)) ? x : ""));
  if (!p) return "index.html";
  if (!/\.html$/.test(p)) p += ".html";
  return p;
}))].filter((f) => fs.existsSync(path.join(ROOT, f)));

const wordCount = (html) => (html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
  .replace(/&[#\w]+;/g, " ").match(/[A-Za-z0-9][\w'.%\/-]*/g) || []).length;

test("the sitemap lists pages and each has at least 650 visible words", () => {
  assert.ok(pages.length > 100, "sitemap resolved to too few pages: " + pages.length);
  const thin = pages.filter((f) => wordCount(read(f)) < MIN_WORDS);
  assert.deepStrictEqual(thin, []);
});

test("every sitemap page has a canonical URL and the five trust links in its footer", () => {
  for (const f of pages) {
    const html = read(f);
    assert.match(html, /<link rel="canonical" href="https:\/\/xook\.uk[^"]*">/, f + " lacks a canonical link");
    const footer = (html.match(/<footer[\s\S]*?<\/footer>/) || [""])[0];
    for (const p of ["about", "guides", "privacy", "terms", "contact"]) {
      assert.ok(new RegExp(`href="(\\.\\./|/)?${p}\\.html"`).test(footer), `${f} footer lacks ${p}.html`);
    }
  }
});

test("guides.html and every guide carry the unified byline and no editorial-team wording", () => {
  const files = ["guides.html", ...fs.readdirSync(ROOT).filter((f) => /^guide-.*\.html$/.test(f))];
  assert.ok(files.length >= 13);
  for (const f of files) {
    const html = read(f);
    assert.ok(/Compiled by the (<a [^>]*>)?Xook Maintainer/.test(html), f + " lacks the byline");
    assert.ok(!/Editorial Team/i.test(html), f + " mentions an editorial team");
    assert.ok(!/reviewedBy/.test(html), f + " declares reviewedBy");
  }
});

// The titles of the two published references (Parks et al. 2006, Moore and Parks 2012) are the only allowed occurrences of the transform's name.
const stripRefTitles = (t) => { const lg = ["Logi", "cle"].join(""); return t.split("A new \"" + lg + "\" display method").join("").split("A new \\\"" + lg + "\\\" display method").join("").split("A new &quot;" + lg + "&quot; display method").join("").split("Update for the " + lg.toLowerCase() + " data scale").join(""); };
test("no third-party product name appears in built pages or scripts", () => {
  // Built from fragments so this file does not contain the names itself.
  const names = [["Flow", "Jo"], ["FCS ", "Express"], ["Cyto", "bank"], ["Graph", "Pad"], ["Pri", "sm"], ["SP", "SS"], ["Med", "Calc"],
    ["Snap", "Gene"], ["Bench", "ling"], ["Image", "J"], ["Image ", "Lab"], ["Odys", "sey"], ["Logi", "cle"]].map((x) => x.join(""));
  const re = new RegExp("\\b(" + names.join("|") + ")\\b", "i");
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
    const rel = path.posix.join(d, e.name);
    if (e.isDirectory()) walk(rel); else if (/\.js$/.test(e.name)) files.push(rel); } };
  walk("js");
  for (const f of [...fs.readdirSync(ROOT).filter((x) => x.endsWith(".html") && !fs.readFileSync(path.join(ROOT, x), "utf8").includes('http-equiv="refresh"')), ...files]) {
    const m = stripRefTitles(read(f)).match(re);
    assert.ok(!m, `${f} mentions a third-party product: ${m && m[0]}`);
  }
});

test("robots.txt admits the search and AdSense crawlers and ads.txt is in place", () => {
  const robots = read("robots.txt");
  for (const bot of ["Googlebot", "Mediapartners-Google"]) {
    const block = robots.split(/\n\s*\n/).find((b) => new RegExp("User-agent:\\s*" + bot, "i").test(b));
    assert.ok(block && /Allow:\s*\//.test(block) && !/Disallow:\s*\/\s*$/m.test(block), bot + " is not allowed");
  }
  assert.ok(read("ads.txt").startsWith("google.com, pub-"));
});
