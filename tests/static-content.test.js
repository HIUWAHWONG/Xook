/* What a crawler sees without running any script: the trust pages, the guides, the footer on every
 * page, a robots.txt that names the search and AdSense crawlers, the AdSense tag, and no broken
 * internal link or fragment anywhere in the generated HTML. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html") && !fs.readFileSync(path.join(ROOT, f), "utf8").includes('http-equiv="refresh"'));
// Search Console's ownership file is not a page.
const real = pages.filter((f) => !/^google[0-9a-f]+\.html$/.test(f));
const GUIDES = JSON.parse(read("seo/guides.json"));
const guideSlugs = Object.keys(GUIDES);
const TRUST = ["about.html", "privacy.html", "terms.html", "contact.html", "guides.html"];

/** Visible words of the page body, with scripts, styles and markup removed. */
function words(html) {
  const body = (html.match(/<body[\s\S]*<\/body>/) || [html])[0]
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/&[#\w]+;/g, " ");
  return (body.match(/[A-Za-z0-9][\w'.%\/-]*/g) || []).length;
}

test("the trust pages exist, say something, and every page links them in its footer", () => {
  for (const f of TRUST) {
    assert.ok(pages.includes(f), f + " is missing");
    assert.ok(words(read(f)) >= 500, f + " has fewer than 500 words");
  }
  for (const f of real) {
    const html = read(f);
    for (const label of ["About", "Guides", "Privacy Policy", "Terms of Use", "Contact"]) {
      assert.ok(new RegExp(`<a href="(\\.\\./)?[a-z]+\\.html">${label}</a>`).test(html), `${f} footer lacks ${label}`);
    }
  }
});

test("the home page source links all guides and carries an editorial overview", () => {
  const html = read("index.html");
  assert.strictEqual(guideSlugs.length, 16);
  for (const g of guideSlugs) assert.ok(html.includes(`href="${g}.html"`), "index.html does not link " + g);
  assert.ok(words(html) >= 900, "the home page source is thin");
  assert.ok(/<h2>Our mission/.test(html) && /How methods are verified/.test(html));
});

test("each guide is a long article with a byline, a table of contents, references and TechArticle data", () => {
  for (const g of guideSlugs) {
    const html = read(g + ".html");
    // The bench-workflow guide is a deliberately compact 800-1,100 word checklist.
    const minWords = g === "guide-pcr-cloning-genotyping-workflow" ? 800 : 1500;
    assert.ok(words(read(`seo/guides/${g}.html`)) >= minWords, g + " is under " + minWords + " words");
    assert.match(html, /Compiled by the <a [^>]*>Xook Maintainer<\/a> &middot; Based on peer-reviewed molecular &amp; cell biology protocols/);
    assert.match(html, /class="guide-toc"/);
    assert.match(html, /\d+ min read/);
    assert.match(html, /"@type":"TechArticle"/);
    assert.match(html, /<h2 id="references">References<\/h2>/);
    assert.ok(GUIDES[g].tools.every((id) => html.includes(`href="${id}-calculator"`)), g + " does not link its calculators");
    // Both ways: each calculator names the guide.
    for (const id of GUIDES[g].tools) assert.ok(read(`${id}-calculator.html`).includes(`href="${g}.html"`), `${id} does not link back to ${g}`);
  }
});

test("robots.txt allows Googlebot and Mediapartners-Google and names the sitemap; ads.txt and the AdSense tag are intact", () => {
  const robots = read("robots.txt");
  for (const agent of ["Googlebot", "Mediapartners-Google"]) {
    assert.match(robots, new RegExp(`User-agent: ${agent}\\nAllow: /\\n`), agent + " is not allowed");
  }
  assert.match(robots, /Sitemap: https:\/\/xook\.uk\/sitemap\.xml/);
  assert.match(robots, /^Content-Signal: search=yes, ai-input=yes, ai-train=yes$/m, "Content-Signal is missing");
  assert.match(read("ads.txt"), /^google\.com, pub-4397402201565491, DIRECT, f08c47fec0942fa0/m);
  const tag = /<script async src="https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=ca-pub-4397402201565491" crossorigin="anonymous"><\/script>/;
  assert.ok(tag.test(read("index.html")) && tag.test(read("solution-dilution-calculator.html")), "the AdSense script is missing or broken in a tool or home page head");
});

test("guides, hub and trust pages are in the sitemap and llms.txt", () => {
  const sitemap = read("sitemap.xml"), llms = read("llms.txt");
  for (const g of guideSlugs) {
    assert.ok(sitemap.includes(`<loc>https://xook.uk/${g}</loc>`), g + " is not in the sitemap");
    assert.ok(llms.includes(`https://xook.uk/${g})`), g + " is not in llms.txt");
  }
  for (const p of ["guides", "about", "privacy"]) assert.ok(sitemap.includes(`<loc>https://xook.uk/${p}</loc>`), p);
  for (const p of ["terms", "contact"]) assert.ok(sitemap.includes(`<loc>https://xook.uk/${p}</loc>`), p);
  assert.match(sitemap, /<loc>https:\/\/xook\.uk\/guides<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
});

test("no internal link or fragment in the generated HTML is broken", () => {
  const bad = [];
  for (const f of real) {
    const html = read(f);
    for (const m of html.matchAll(/<a [^>]*?href="([^"]+)"/g)) {
      const href = m[1];
      if (/^(https?:|mailto:|#\/|javascript:)/.test(href)) continue;
      const [rawPath, hash] = href.split("#");
      const p = rawPath.replace(/\?.*$/, "");
      const dir = path.dirname(f);
      if (!p || p === "./") { if (hash && !html.includes(`id="${hash}"`)) bad.push(`${f} -> ${href}`); continue; }
      const target = [p, p + ".html"].map((x) => path.join(dir, x)).find((x) => fs.existsSync(path.join(ROOT, x)));
      if (!target) { bad.push(`${f} -> ${href}`); continue; }
      if (hash && target.endsWith(".html") && !read(target).includes(`id="${hash}"`)) bad.push(`${f} -> ${href}`);
    }
  }
  assert.deepStrictEqual(bad, []);
});

/** Words of the static article or main body, measured exactly as the build's thin-page gate does. */
function staticWords(html) {
  const m = html.match(/<main class="static-body">([\s\S]*?)<\/main>/) || html.match(/<article id="page-info"[^>]*>([\s\S]*?)<\/article>/);
  if (!m) return null;
  const text = m[1].replace(/<div class="tool-index">[\s\S]*?<\/div>/g, " ").replace(/<(script|style|nav)[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ").replace(/&[#\w]+;/g, " ");
  return (text.match(/[A-Za-z0-9][\w'.%\/-]*/g) || []).length;
}

test("zero thin-page leak: every indexable page has 650+ static words, and no noindex page is in the sitemap", () => {
  const sitemap = read("sitemap.xml");
  const thin = [], leaked = [];
  for (const f of real) {
    const html = read(f);
    const n = staticWords(html);
    assert.notStrictEqual(n, null, `${f} has no static article or main body`);
    const noindex = /<meta name="robots" content="noindex/.test(html);
    if (n < 650) thin.push(`${f} (${n} words)`);
    if (noindex && sitemap.includes("/" + f.replace(/\.html$/, "") + "<")) leaked.push(f);
    assert.ok(!html.includes("<!--robots-->"), `${f} still has the robots placeholder`);
  }
  assert.deepStrictEqual(thin, [], "pages under 650 static words should be expanded: " + thin.join(", "));
  assert.deepStrictEqual(leaked, []);
});
