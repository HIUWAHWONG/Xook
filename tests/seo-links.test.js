// Internal-link graph, BreadcrumbList and FAQ markup of the generated static pages.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

const sitemap = read("sitemap.xml");
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const origin = new URL(locs[0]).origin;
const slugOf = (u) => new URL(u).pathname.replace(/^\//, "").replace(/\/$/, "") || "index";
const pages = new Map(locs.map((l) => [slugOf(l), l]));

const ldBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  .flatMap((m) => [].concat(JSON.parse(m[1])))
  .flatMap((b) => (b.breadcrumb ? [b, b.breadcrumb] : [b]));

test("every sitemap page is reachable from home within two clicks", () => {
  const links = new Map();
  for (const s of pages.keys()) {
    const html = read(s + ".html");
    const set = new Set();
    for (const m of html.matchAll(/<a\b[^>]*href="([^"#?]*)/g)) {
      let h = m[1];
      if (/^https?:/.test(h)) { if (!h.startsWith(origin)) continue; h = h.slice(origin.length); }
      h = h.replace(/^\.?\//, "").replace(/\.html$/, "").replace(/\/$/, "") || "index";
      set.add(h);
    }
    links.set(s, set);
  }
  const depth = new Map([["index", 0]]);
  let frontier = ["index"];
  while (frontier.length) {
    const next = [];
    for (const s of frontier) for (const t of links.get(s)) if (pages.has(t) && !depth.has(t)) { depth.set(t, depth.get(s) + 1); next.push(t); }
    frontier = next;
  }
  const far = [...pages.keys()].filter((s) => !depth.has(s) || depth.get(s) > 2);
  assert.deepStrictEqual(far, []);
});

test("every sitemap page carries a valid BreadcrumbList starting at Home and ending at itself", () => {
  for (const [s, url] of pages) {
    if (s === "index") continue;
    const bc = ldBlocks(read(s + ".html")).find((b) => b["@type"] === "BreadcrumbList");
    assert.ok(bc, s + " has no BreadcrumbList");
    const items = bc.itemListElement;
    assert.ok(items.length >= 2, s);
    items.forEach((it, i) => { assert.strictEqual(it.position, i + 1, s); assert.ok(it.name && it.item, s); });
    assert.strictEqual(items[0].name, "Home", s);
    assert.strictEqual(items[0].item, origin + "/", s);
    assert.strictEqual(items[items.length - 1].item, url, s);
  }
});

test("FAQPage JSON-LD stays in step with the visible questions", () => {
  for (const [s] of pages) {
    const html = read(s + ".html");
    const faq = ldBlocks(html).find((b) => b["@type"] === "FAQPage");
    if (!faq) continue;
    for (const q of faq.mainEntity) {
      const esc = q.name.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      assert.ok(html.includes(`<h3>${esc}</h3>`) || html.includes(`<h3>${q.name}</h3>`), s + ": " + q.name);
    }
  }
  const need = { "antibody-calculator": "1:1000 dilution", "oligo-calculator": "100 &micro;M stock",
    "primer-designer-calculator": "IDT or NEB", "codon-opt-calculator": "vendor codon optimization" };
  for (const [f, text] of Object.entries(need)) {
    const faq = ldBlocks(read(f + ".html")).find((b) => b["@type"] === "FAQPage");
    assert.ok(faq.mainEntity.some((q) => q.name.includes(text)), f);
  }
});
