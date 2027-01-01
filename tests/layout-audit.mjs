/**
 * Layout audit: opens every tool page at desktop and phone size and reports layout faults that the
 * functional smoke test cannot see (clipped or overlapping toolbar items, stretched empty columns,
 * hidden canvases, bloated table cells, horizontal page overflow).
 *
 *   node tests/layout-audit.mjs            report counts per category; exit 1 on un-allowed findings
 *   node tests/layout-audit.mjs --report   report only, never fail
 *   node tests/layout-audit.mjs --pages=a,b   restrict to some tool ids
 *
 * `npm run smoke` runs this too (see tests/smoke.mjs). Findings that are deliberate are listed in
 * ALLOW below with the reason; keep every entry justified.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".xml": "application/xml", ".webmanifest": "application/manifest+json" };
const IGNORE = /googlesyndication|adtrafficquality|doubleclick|adsbygoogle|\/api\/hits|xook-stars\.|sync-status\.json/;

// Deliberate exceptions: "<tool-id>|<category>" -> reason. Nothing is allow-listed without a reason.
export const ALLOW = {
  "cloning-sim|fold": "The assembled map is an output: it sits under the vector and fragment inputs, which have to come first. Methodology figures (.gt-svg) are not counted as the canvas.",
  "gel-densitometry|wrap": "Status line of inline facts (fold change, tube chips); a short second line is natural for prose-like rows.",
  "plasmid-editor|wrap": "Dense editor toolbar with grouped selects and buttons; wraps into two clean rows at 1440px.",
  "plate-reader-analyzer|wrap": "Hand-over buttons with long destination names; second row holds the lone secondary action.",
  "restriction|cell": "Fragment-size list in a table cell wraps at commas on a 390px phone; wrapping beats a sideways scroll for a list.",
  "thermocycler-builder|wrap": "Export bar carries five actions including Import .svg; the import pill wraps by design.",
};

export const CATEGORIES = {
  overlap: "Overlapping or clipped siblings",
  wrap: "Toolbar wraps unevenly (dead space)",
  fold: "Primary canvas below the fold",
  tallcards: "Repeated cards taller than a compact row",
  void: "Stretched empty column void",
  cell: "Short table cell wraps to several lines",
  hscroll: "Page scrolls horizontally",
  narrowfield: "Phone: a text or number field squeezed below a usable width",
  pastcard: "Phone: a control runs past the edge of its card",
  tabclip: "Phone: a tab strip cuts off its labels instead of wrapping",
  pairbase: "Paired inputs sit on different baselines",
  chiprow: "Preset chip row wraps or leaves a lone chip",
  legacyhead: "Legacy header buttons (Copy Result & Link, Reset, Print, Embed)",
  checkbox: "Step checklist box is not a fixed square",
  cardedge: "Result text touches or crosses its card edge",
};

/** Runs inside the page. Returns [{cat, detail}]. */
function inPage(opts) {
  const out = [];
  const W = window.innerWidth;
  const desktop = W >= 1024;
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0";
  };
  const desc = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += "#" + el.id;
    else if (typeof el.className === "string" && el.className.trim()) s += "." + el.className.trim().split(/\s+/).slice(0, 2).join(".");
    const t = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 24);
    return t ? `${s} "${t}"` : s;
  };
  const root = document.querySelector(".tool-body") || document.body;
  const add = (cat, detail) => { if (out.length < 60) out.push({ cat, detail }); };

  // 0. horizontal scroll of the page itself
  const de = document.documentElement;
  if (de.scrollWidth > W) {
    add("hscroll", `scrollWidth ${de.scrollWidth} > ${W}`);
  } else {
    // Overflow clipped by html/body still means something is wider than the viewport.
    const wide = [...document.querySelectorAll(".topbar *, .tool-body > *, .tool-head *")]
      .filter((el) => vis(el) && getComputedStyle(el).position !== "fixed" && el.getBoundingClientRect().right > W + 2
        && !el.closest(".scroll-x, .table-scroll, [data-scroll], .dt-wrap, table, pre, .modal, .drawer, .palette"))
      .filter((el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === "auto" || o === "scroll" || o === "hidden") return false; } return true; });
    if (wide.length) add("hscroll", `${wide.length} element(s) past the right edge, e.g. ${desc(wide[0])}`);
  }

  // 1. siblings in flex/grid rows that intersect, and clipped text without an ellipsis
  const rows = [...document.querySelectorAll(".topbar, .topbar *, .tool-head, .tool-head *, .tool-body *")]
    .filter((el) => { const d = getComputedStyle(el).display; return (d === "flex" || d === "inline-flex" || d === "grid") && el.children.length >= 2 && vis(el); });
  const seenPairs = new Set();
  for (const row of rows) {
    const kids = [...row.children].filter((k) => {
      if (!vis(k)) return false;
      const p = getComputedStyle(k).position;
      return p !== "absolute" && p !== "fixed" && p !== "sticky";
    });
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
      const a = kids[i].getBoundingClientRect(), b = kids[j].getBoundingClientRect();
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 3 && iy > 3 && !kids[i].contains(kids[j]) && !kids[j].contains(kids[i])) {
        const key = desc(kids[i]) + "|" + desc(kids[j]);
        if (!seenPairs.has(key)) { seenPairs.add(key); add("overlap", `${desc(kids[i])} overlaps ${desc(kids[j])} (${Math.round(ix)}x${Math.round(iy)}px)`); }
      }
    }
  }
  for (const el of root.querySelectorAll("button, a, label, span, .pill, .badge, h1, h2, h3, .card-title, th, td, option")) {
    if (!vis(el) || el.children.length > 2) continue;
    const cs = getComputedStyle(el);
    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && (cs.overflowX === "hidden" || cs.overflowX === "clip")
      && cs.textOverflow !== "ellipsis" && (el.textContent || "").trim().length > 2 && !el.title) {
      add("overlap", `clipped without ellipsis: ${desc(el)} (${el.scrollWidth} > ${el.clientWidth})`);
    }
  }

  // 2. wrapped toolbars with a nearly empty last line (desktop only)
  if (desktop) {
    for (const el of root.querySelectorAll("*")) {
      const cs = getComputedStyle(el);
      if (cs.display !== "flex" || cs.flexWrap === "nowrap" || cs.flexDirection.startsWith("column") || !vis(el)) continue;
      const kids = [...el.children].filter(vis);
      if (kids.length < 3) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 600) continue;
      const lines = new Map();
      for (const k of kids) { const kr = k.getBoundingClientRect(); const key = Math.round(kr.top / 6); const l = lines.get(key) || { l: 1e9, r: -1e9 }; l.l = Math.min(l.l, kr.left); l.r = Math.max(l.r, kr.right); lines.set(key, l); }
      if (lines.size < 2) continue;
      const arr = [...lines.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
      const last = arr[arr.length - 1];
      const first = arr[0];
      if ((last.r - last.l) < r.width * 0.3 && (first.r - first.l) > r.width * 0.7 && cs.justifyContent !== "center" && cs.justifyContent !== "space-between" && kids.length <= 12) {
        add("wrap", `${desc(el)}: ${lines.size} lines, last holds ${Math.round((last.r - last.l) / r.width * 100)}% of the width`);
      }
    }
  }

  // 3. primary canvas/svg above the fold (desktop)
  if (desktop && window.innerHeight <= 900) {
    const big = [...root.querySelectorAll("canvas, svg")].filter((el) => {
      if (!vis(el) || el.closest("button, .icon, .glyph, [aria-hidden=true], .tool-head, .tour, .manual, .gt-svg, details:not([open])")) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 300 && r.height >= 200;
    });
    if (big.length) {
      const first = big.sort((a, b) => (a.getBoundingClientRect().top + scrollY) - (b.getBoundingClientRect().top + scrollY))[0];
      const top = first.getBoundingClientRect().top + scrollY;
      if (top > 520) add("fold", `${desc(first)} starts at ${Math.round(top)}px`);
    }
  }

  // 4. repeated sibling cards that are tall stacks of form controls
  for (const parent of root.querySelectorAll("*")) {
    const kids = [...parent.children].filter(vis);
    if (kids.length < 3) continue;
    const cls = (k) => (typeof k.className === "string" ? k.className.trim() : "");
    // Whole-section cards of a form column are layout, not repeated items.
    const same = kids.filter((k) => cls(k) && !/(^|\s)card(\s|$)/.test(cls(k)) && cls(k) === cls(kids[0]) && k.querySelectorAll("input:not([type=hidden]), select, textarea").length >= 3);
    if (same.length < 3) continue;
    const h = same[0].getBoundingClientRect().height;
    const cols = new Set(same.map((k) => Math.round(k.getBoundingClientRect().left / 8))).size;
    if (h > 190 && cols === 1) add("tallcards", `${same.length} x ${desc(same[0])} each ${Math.round(h)}px tall, stacked in one column`);
  }

  // 5. two-column voids: a column far taller than its content (desktop)
  if (desktop) {
    for (const g of root.querySelectorAll(".tool-grid, .fig-wrap, .wb-grid, .sc-grid, [class*=split], [class*=-cols]")) {
      const cs = getComputedStyle(g);
      if (cs.display !== "grid" && cs.display !== "flex") continue;
      if (cs.display === "grid" && cs.gridTemplateColumns.split(" ").length < 2) continue;
      for (const k of g.children) {
        if (!vis(k)) continue;
        const kr = k.getBoundingClientRect();
        let bottom = kr.top;
        for (const d of k.querySelectorAll("*")) {
          const dr = d.getBoundingClientRect();
          if (dr.height > 0 && dr.width > 0 && getComputedStyle(d).position !== "absolute") bottom = Math.max(bottom, dr.bottom);
        }
        const pad = parseFloat(getComputedStyle(k).paddingBottom) || 0;
        const empty = kr.bottom - bottom - pad;
        if (empty > 120 && kr.height > 300) add("void", `${desc(g)} > ${desc(k)}: ${Math.round(empty)}px empty at the bottom (align-items: ${cs.alignItems})`);
      }
    }
  }

  // 6. short table cells that wrap
  for (const c of root.querySelectorAll("td, th")) {
    if (!vis(c) || c.closest(".dt-wrap, .fcs-table")) continue;
    const txt = (c.textContent || "").trim();
    if (txt.length < 2 || txt.length > 22 || c.querySelector("input, select, textarea, table")) continue;
    // A single text node that spans several line boxes has wrapped; separate nodes (a pill beside
    // a label) legitimately sit at different offsets, so each node is measured alone.
    const walker = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    let wrapped = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if ((n.nodeValue || "").trim().length < 2) continue;
      const range = document.createRange(); range.selectNodeContents(n);
      const lines = new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top / 6)));
      if (lines.size > 1) wrapped = Math.max(wrapped, lines.size);
    }
    if (wrapped) add("cell", `"${txt}" wraps onto ${wrapped} lines in ${desc(c.closest("table"))}`);
  }

  // 7. phone-only: fields and controls that no longer fit their card, and tab strips that cut their labels
  if (W < 480) {
    const skip = ".sheet, table, .dt-wrap, .scroll-x, .table-scroll, [data-scroll], .fcs-table, pre";
    const FIELDS = "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]):not([type=hidden]), select, textarea";
    for (const el of root.querySelectorAll(FIELDS)) {
      if (!vis(el) || el.closest(skip)) continue;
      // Usable text width: the box minus its horizontal padding. Under 36px a three-character value no longer fits.
      const cs = getComputedStyle(el), w = el.getBoundingClientRect().width;
      const inner = w - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      if (inner < (el.tagName === "SELECT" ? 40 : 36)) add("narrowfield", `${desc(el)} is ${Math.round(w)}px wide (${Math.round(inner)}px of text room)`);
    }
    const scrolls = (el, stop) => { for (let p = el.parentElement; p && p !== stop; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === "auto" || o === "scroll") return true; } return false; };
    for (const el of root.querySelectorAll(FIELDS + ", button, .btn, .input-group, .segmented, .field, img, canvas")) {
      if (!vis(el) || el.closest(skip)) continue;
      const card = el.parentElement && el.parentElement.closest(".card, .inputs, .result-card, .fig-side, .fig-main, .ws-panel, .tool-grid");
      if (!card || scrolls(el, card)) continue;
      const cr = card.getBoundingClientRect(), r = el.getBoundingClientRect();
      if (r.right > cr.right + 1 || r.left < cr.left - 1) add("pastcard", `${desc(el)} spans ${Math.round(r.left)}-${Math.round(r.right)}px, its card ${Math.round(cr.left)}-${Math.round(cr.right)}px`);
    }
    for (const st of root.querySelectorAll("[role=tablist]:not(.pe-tabs), .sd-tabs, .ws-steps, .fcs-modebar, .fcs-wsbar")) {
      if (!vis(st)) continue;
      const o = getComputedStyle(st).overflowX;
      if ((o === "auto" || o === "scroll") && st.scrollWidth > st.clientWidth + 2) add("tabclip", `${desc(st)} scrolls sideways (${st.scrollWidth} > ${st.clientWidth})`);
    }
  }
  // 8. consolidated rules (see CLAUDE.md "Consolidated layout & component rules")
  const fieldSel = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]), select, textarea";
  // 8a. paired inputs: fields whose wrappers share a row must put their boxes on one line (tolerance 1px)
  const pairSeen = new Set();
  for (const el of root.querySelectorAll(".inputs-panel *, .inputs *, form *")) {
    const kids = [...el.children].filter(vis);
    if (kids.length < 2 || kids.length > 4) continue;
    const d = getComputedStyle(el).display;
    if (d !== "grid" && d !== "flex") continue;
    const boxes = kids.map((k) => (k.matches(fieldSel) ? k : k.querySelector(fieldSel))).map((f, i) => (f && vis(f) ? { f, k: kids[i] } : null));
    if (boxes.some((b) => !b)) continue;
    const tops = boxes.map((b) => b.k.getBoundingClientRect().top);
    if (Math.max(...tops) - Math.min(...tops) > 4) continue; // wrapped onto separate rows
    const ft = boxes.map((b) => b.f.getBoundingClientRect().top);
    if (Math.max(...ft) - Math.min(...ft) > 1.5) {
      const key = boxes.map((b) => desc(b.f)).join("|");
      if (!pairSeen.has(key)) { pairSeen.add(key); add("pairbase", `inputs differ by ${(Math.max(...ft) - Math.min(...ft)).toFixed(1)}px: ${boxes.map((b) => desc(b.f)).join(" / ")}`); }
    }
  }
  // 8b. preset chips: 4+ short buttons in one container must share a single row and fill it
  for (const el of root.querySelectorAll("*")) {
    const kids = [...el.children].filter(vis);
    if (kids.length < 4 || kids.length > 8) continue;
    if (!kids.every((k) => k.tagName === "BUTTON" && (k.textContent || "").trim().length <= 12)) continue;
    const tops = new Set(kids.map((k) => Math.round(k.getBoundingClientRect().top / 4)));
    if (tops.size > 1 && W >= 768) {
      const perRow = [...tops].map((t) => kids.filter((k) => Math.round(k.getBoundingClientRect().top / 4) === t).length);
      if (Math.min(...perRow) === 1) add("chiprow", `${desc(el)}: ${kids.length} chips in ${tops.size} rows, one row holds a lone chip`);
    } else if (tops.size === 1) {
      const r = el.getBoundingClientRect(), last = kids[kids.length - 1].getBoundingClientRect(), first = kids[0].getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (cs.display === "grid" && r.width > 200 && (r.right - last.right > 12 || first.left - r.left > 12) && !/center|space/.test(cs.justifyContent)) add("chiprow", `${desc(el)}: chips leave ${Math.round(r.right - last.right)}px unused at the right`);
    }
  }
  // 8c. legacy header buttons
  for (const b of document.querySelectorAll(".topbar button, .tool-head button, .tool-head a.btn, .topbar a.btn")) {
    if (vis(b) && /^(Copy Result\s*(&|and)\s*Link|Reset|Print|Embed)$/i.test((b.textContent || "").trim().replace(/\s+/g, " "))) add("legacyhead", `${desc(b)} still in the header`);
  }
  // 8d. checklist boxes: fixed square, at least 14px and no more than 22px
  for (const el of root.querySelectorAll("[class*=check] [class*=box], [class*=step] [class*=box], .step-box, .chk, [class*=checklist] [class*=mark]")) {
    if (!vis(el) || el.closest("table")) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 24 || r.height > 24 || Math.abs(r.width - r.height) > 1 || r.width < 14) add("checkbox", `${desc(el)} is ${Math.round(r.width)}x${Math.round(r.height)}px`);
  }
  // 8e. text inside a result card must keep a gutter from the card's right border
  for (const card of root.querySelectorAll(".results-panel, .result-card")) {
    if (!vis(card)) continue;
    const cr = card.getBoundingClientRect();
    if (cr.width < 200) continue;
    for (const el of card.querySelectorAll("td, dd, output, .val, .value, [class*=value], span, strong, b")) {
      if (!vis(el) || el.children.length || el.closest("svg, canvas, table.dt, .dt-wrap, pre, .scroll-x, .table-scroll, [data-scroll], button, a")) continue;
      const t = (el.textContent || "").trim();
      if (!t || t.length > 40) continue;
      const r = el.getBoundingClientRect();
      let scrolls = false;
      for (let p = el.parentElement; p && p !== card; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === "auto" || o === "scroll") { scrolls = true; break; } }
      if (scrolls) continue;
      // Crossing the border is always a fault; touching it is one for loose values, while a full-width table cell may end flush.
      const gap = cr.right - r.right;
      if (gap < -1 || (gap < 6 && !el.closest("td, th"))) { add("cardedge", `${desc(el)} ends ${Math.round(gap)}px from its card edge`); break; }
    }
  }
  return out;
}

/** The four breakpoints the site is checked at: iPhone portrait, iPad portrait, iPad landscape, wide desktop. */
export const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "ipad-landscape", width: 1024, height: 768 },
  { name: "ipad-portrait", width: 768, height: 1024 },
  { name: "mobile", width: 375, height: 812 },
  { name: "phone-390", width: 390, height: 844 },
  { name: "phone-430", width: 430, height: 932 },
];
/** Consolidated-rule checks run at every viewport. */
const RULE_CATS = ["pairbase", "chiprow", "legacyhead", "checkbox", "cardedge"];
const PHONE_CATS = ["overlap", "hscroll", "cell", "narrowfield", "pastcard", "tabclip"];
/** Tab-like controls that swap the visible panel; each one is opened in turn on phones so the states behind tabs are audited too. */
const TAB_SELECTOR = ".tool-body [role=tab], .sd-tab, .ws-step, .fcs-mode, .fcs-tab";

export async function runAudit({ chromium, executablePath, pages, only, log = () => {} }) {
  const server = createServer(async (req, res) => {
    try {
      const path = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
      const body = await readFile(join(ROOT, path === "/" ? "index.html" : path));
      res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
      res.end(body);
    } catch { res.writeHead(404); res.end("not found"); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath });
  const results = []; // {id, vp, cat, detail}
  try {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.width < 1024 });
      await ctx.route(IGNORE, (r) => r.abort());
      const p = await ctx.newPage();
      if (!pages) {
        await p.goto(`${base}/index.html`, { waitUntil: "networkidle" });
        pages = await p.evaluate(() => (globalThis.XK.toolManifest || []).filter((t) => !t.host).map((t) => t.id));
      }
      const list = only && only.length ? pages.filter((id) => only.includes(id)) : pages;
      for (const id of list) {
        try {
          await p.goto(`${base}/${id}-calculator.html`, { waitUntil: "load", timeout: 20000 });
          await p.waitForTimeout(450);
          const found = await p.evaluate(inPage, {});
          const keep = (f) => (RULE_CATS.includes(f.cat) || (vp.width < 480 ? PHONE_CATS.includes(f.cat) : vp.width >= 1440 || ["overlap", "hscroll", "cell"].includes(f.cat)));
          for (const f of found) if (keep(f)) results.push({ id, vp: vp.name, ...f });
          if (vp.width < 480) {
            const labels = await p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((b) => b.offsetParent && b.getAttribute("aria-selected") !== "true" && !/(^|\s)(is-active|is-on)(\s|$)/.test(b.className)).map((b) => (b.textContent || "").trim()).filter(Boolean).slice(0, 8), TAB_SELECTOR);
            const seenTab = new Set(found.map((f) => f.cat + f.detail));
            for (const label of labels) {
              try {
                await p.locator(TAB_SELECTOR).filter({ hasText: label }).first().click({ timeout: 2000 });
                await p.waitForTimeout(350);
                for (const f of await p.evaluate(inPage, {})) {
                  const key = f.cat + f.detail;
                  if (keep(f) && !seenTab.has(key)) { seenTab.add(key); results.push({ id, vp: vp.name, cat: f.cat, detail: `[tab "${label.slice(0, 24)}"] ${f.detail}` }); }
                }
              } catch (e) { /* the tab is not clickable here; the initial state was audited */ }
            }
          }
        } catch (e) { results.push({ id, vp: vp.name, cat: "hscroll", detail: "did not load: " + String(e).split("\n")[0] }); }
      }
      await ctx.close();
      log(`${vp.name}: ${list.length} pages`);
    }
  } finally { await browser.close(); server.close(); }
  return results;
}

export function summarize(results) {
  const real = results.filter((r) => !ALLOW[`${r.id}|${r.cat}`]);
  const counts = Object.fromEntries(Object.keys(CATEGORIES).map((c) => [c, 0]));
  const pagesBy = Object.fromEntries(Object.keys(CATEGORIES).map((c) => [c, new Set()]));
  for (const r of real) { counts[r.cat]++; pagesBy[r.cat].add(r.id + (r.vp === "desktop" ? "" : "@" + r.vp)); }
  return { real, counts, pagesBy, allowed: results.length - real.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let chromium;
  try { ({ chromium } = await import("playwright")); } catch { console.log("Playwright is not installed; skipping the layout audit."); process.exit(0); }
  const arg = (n) => (process.argv.find((a) => a.startsWith(`--${n}=`)) || "").split("=")[1];
  const only = arg("pages") ? arg("pages").split(",") : null;
  const results = await runAudit({ chromium, executablePath: process.env.CHROME_PATH || undefined, only, log: console.log });
  const { real, counts, pagesBy, allowed } = summarize(results);
  for (const [c, label] of Object.entries(CATEGORIES)) {
    console.log(`\n== ${label}: ${counts[c]} finding(s) on ${pagesBy[c].size} page(s)`);
    if (process.argv.includes("--verbose") || process.argv.includes("--detail")) {
      for (const r of real.filter((x) => x.cat === c)) console.log(`  ${r.id} [${r.vp}] ${r.detail}`);
    } else console.log("  " + [...pagesBy[c]].join(", "));
  }
  console.log(`\n${real.length} finding(s), ${allowed} allow-listed.`);
  if (real.length && !process.argv.includes("--report")) process.exit(1);
}
