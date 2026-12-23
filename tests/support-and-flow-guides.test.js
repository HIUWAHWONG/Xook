"use strict";
// The support link is configured once, and the three flow cytometry guides added in 5.16.0 build cleanly.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const NEW = ["guide-stain-index-antibody-titration", "guide-spectral-unmixing-autofluorescence", "guide-high-dimensional-umap-leiden-cytometry"];
const FLOW = ["guide-flow-cytometry-gating-mfi", ...NEW];
const url = (read("js/lib/site-config.js").match(/var XOOK_SUPPORT_URL = "([^"]+)"/) || [])[1];

test("site-config defines the support URL and label for the whole site", () => {
  assert.ok(url && /^https:\/\//.test(url));
  const sandbox = {}; new Function("window", read("js/lib/site-config.js").replace(/\}\)\(typeof window[\s\S]*$/, "})(window);"))(sandbox);
  assert.strictEqual(url, "https://ko-fi.com/xook");
  assert.strictEqual(sandbox.XOOK_SUPPORT_URL, url);
  assert.strictEqual(sandbox.XOOK_SUPPORT_LABEL, "Support Xook Development");
  assert.strictEqual(sandbox.XK.site.supportUrl, url);
});

test("every static page footer carries the Support Xook on Ko-fi link from the config", () => {
  for (const f of ["index.html", "fcs-viewer-calculator.html", "guides.html", ...NEW.map((g) => g + ".html")]) {
    const html = read(f);
    assert.ok(html.includes(`href="${url}"`) && html.includes("Support Xook on Ko-fi"), f);
    assert.match(html, /<a class="support-link" href="[^"]+" target="_blank" rel="noopener noreferrer"/, f);
  }
  assert.ok(/support-card/.test(read("js/tools/fcs-viewer.js")) && /noopener noreferrer/.test(read("js/tools/fcs-viewer.js")));
});

test("the three new guides carry TechArticle JSON-LD, a quick calculator or tables, references and a sitemap entry", () => {
  const sitemap = read("sitemap.xml");
  for (const g of NEW) {
    const html = read(g + ".html");
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    assert.ok(blocks.some((b) => b["@type"] === "TechArticle" && b.dateModified === "2026-12-23"), g + " TechArticle");
    assert.ok(blocks.some((b) => b["@type"] === "BreadcrumbList"), g + " breadcrumb");
    assert.match(html, /property="og:title"/);
    assert.match(html, /<h2 id="references">References<\/h2>/);
    assert.match(html, /For Research Use Only \(RUO\)/);
    assert.ok(html.includes('href="fcs-viewer-calculator"'), g + " links the analyzer");
    assert.ok(sitemap.includes(`<loc>https://xook.uk/${g}</loc>`), g + " is in the sitemap");
  }
  assert.ok(read(NEW[0] + ".html").includes('id="si-table"'), "quick Stain Index calculator");
  for (const doi of ["10.1002/cyto.a.20333", "10.1002/cyto.a.22272", "10.1002/cyto.a.22251", "10.1038/s41598-019-41695-z", "10.1088/1742-5468/2008/10/P10008", "10.2307/2289936"]) {
    assert.ok(NEW.some((g) => read(g + ".html").includes(doi)), doi);
  }
  assert.ok(read(NEW[2] + ".html").includes("1802.03426"));
});

test("all four flow cytometry guides and the analyzer page link each other", () => {
  for (const g of FLOW) {
    const html = read(g + ".html");
    assert.ok(html.includes("Related Methodology Guides"), g);
    for (const o of FLOW.filter((x) => x !== g)) assert.ok(html.includes(`href="${o}.html"`), `${g} -> ${o}`);
  }
  const page = read("fcs-viewer-calculator.html");
  assert.ok(page.includes("Related Methodology Guides"));
  for (const g of FLOW) assert.ok(page.includes(`href="${g}.html"`), "analyzer -> " + g);
});

test("the new guides name no third-party commercial software or proprietary transforms", () => {
  // Built from fragments so this file does not contain the words itself.
  const bad = [["Flo", "wJo"], ["Fl", "owJo"], ["Kalu", "za"], ["Logi", "cle"], ["Hyper", "log"], ["Cyto", "bank"], ["FCS", " Express"], ["Gra", "phPad"], ["\\.", "wsp"]].map((p) => new RegExp(p.join(""), "i"));
  for (const f of [...NEW.map((g) => g + ".html"), ...NEW.map((g) => `seo/guides/${g}.html`), "js/lib/site-config.js"]) {
    for (const re of bad) assert.ok(!re.test(read(f)), f + " matches " + re);
  }
});

test("6.6.0: header pill, home banner, FCS cards and guide callouts all point at the one Ko-fi URL", () => {
  assert.ok(!/ko-fi\.com\/xookuk/.test(["js/app.js", "js/lib/site-config.js", "scripts/build-pages.mjs", "index.html"].map(read).join("")));
  const app = read("js/app.js");
  assert.ok(/class: "support-pill"/.test(app) && /support-banner/.test(app) && /Buy Xook a Coffee on Ko-fi/.test(app));
  assert.ok(/{{SUPPORT_ICON}}/.test(read("scripts/static-template.html")));
  const fcs = read("js/tools/fcs-viewer.js");
  assert.ok(/support-card/.test(fcs) && fcs.indexOf("exportBar, supportStrip(false)") > 0 && /panes\.studio, (quickActions, )?supportStrip\(true\)/.test(fcs));
  for (const g of FLOW) {
    const html = read(g + ".html");
    assert.strictEqual((html.match(/class="guide-support"/g) || []).length, 2, g + " mid and end callouts");
    assert.ok(/class="support-pill" href="https:\/\/ko-fi\.com\/xook" target="_blank" rel="noopener noreferrer"/.test(html), g + " header pill");
    assert.ok(html.includes("Support Xook on Ko-fi"), g + " footer");
  }
  assert.ok(!/guide-support/.test(read("guide-qpcr-experimental-design-miqe.html").replace(/\.guide-support[^}]*}/g, "")), "other guides: footer link only");
  const css = read("css/app.css");
  assert.ok(/\.support-pill \{[^}]*#EFF6FF[^}]*#0066FF/.test(css) && /\.support-pill:hover[^}]*#0066FF/.test(css));
});
