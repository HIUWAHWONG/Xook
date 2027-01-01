/**
 * Opens every generated page in a real browser and fails if any of them throws, shows an error, or
 * never finishes rendering.
 *
 * The unit tests cover the calculations; nothing covered the wiring, and that is where the damage
 * has come from: a library loaded in the wrong order left the dilution tool throwing on every
 * keystroke, and a release once shipped a home page that listed no tools. Both were obvious in a
 * browser and invisible to `node --test`.
 *
 *   npm run smoke          (needs: npx playwright install chromium)
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".xml": "application/xml", ".webmanifest": "application/manifest+json" };

// Ad and analytics requests go nowhere in CI; a page is not broken because they failed.
const IGNORE = /googlesyndication|adtrafficquality|doubleclick|adsbygoogle|\/api\/hits|xook-stars\.|sync-status\.json/;
const ERROR_TEXT = ["Cannot read propert", "is not a function", "is not defined", "undefined is not",
  "NaN undefined", "[object Object]"];

const serve = () => new Promise((resolve) => {
  const server = createServer(async (req, res) => {
    try {
      const path = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
      const file = join(ROOT, path === "/" ? "index.html" : path);
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
      res.end(body);
    } catch { res.writeHead(404); res.end("not found"); }
  });
  server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
});

let chromium;
try { ({ chromium } = await import("playwright")); }
catch {
  console.log("Playwright is not installed — skipping the smoke test.\n  npm i -D playwright && npx playwright install chromium");
  process.exit(0);
}

const { server, port } = await serve();
const base = `http://127.0.0.1:${port}`;
// CHROME_PATH lets this run against a Chromium that is already on the machine, for a sandbox that
// cannot reach Playwright's download host. CI installs its own and needs no override.
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const failures = [];
const note = (page, what) => failures.push(`${page}: ${what}`);

const watch = (page) => {
  const seen = [];
  page.on("pageerror", (e) => seen.push("threw " + String(e).split("\n")[0]));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // A blocked ad request reports only "Failed to load resource" in the message; the URL that
    // failed is in the location, so both have to be checked before calling it a fault of the page.
    const where = (m.location() && m.location().url) || "";
    if (IGNORE.test(m.text()) || IGNORE.test(where)) return;
    seen.push("console error: " + m.text().slice(0, 120) + (where ? " (" + where.replace(base, "") + ")" : ""));
  });
  // A request the browser itself cancels (net::ERR_ABORTED) is not a fault of the page: lazy
  // libraries are still in flight when the page is closed after "networkidle", and the runner
  // reports them as failed. A genuinely missing file is a 404 and is caught by the console check.
  page.on("requestfailed", (r) => {
    if (IGNORE.test(r.url())) return;
    const why = (r.failure() && r.failure().errorText) || "";
    if (/ERR_ABORTED|aborted|cancel/i.test(why)) return;
    seen.push("failed to load " + r.url().replace(base, "") + (why ? " (" + why + ")" : ""));
  });
  return seen;
};

const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const seen = watch(page);

// ---- the home page lists every tool, and loads none of them ----
const toolFiles = [];
page.on("request", (r) => { if (r.url().includes("/js/tools/")) toolFiles.push(r.url().split("/").pop().split("?")[0]); });
await page.goto(`${base}/index.html`, { waitUntil: "networkidle" });
const ids = await page.evaluate(() => (globalThis.XK.toolManifest || []).filter((t) => !t.host).map((t) => t.id));
const cards = await page.locator(".tool-card").count();
if (ids.length < 20) note("index.html", `the manifest holds only ${ids.length} tools`);
// The Core Workbenches grid repeats six tools that also appear under their categories, so the page
// carries more cards than there are tools. What matters is that every tool is reachable: count the
// distinct links instead of the cards.
const linked = new Set(await page.locator('.tool-card').evaluateAll(
  (els) => els.map((a) => (a.getAttribute("href") || "").replace(/^#\//, ""))));
const unreachable = ids.filter((id) => !linked.has(id));
if (unreachable.length) note("index.html", `no card links to ${unreachable.join(", ")}`);
// The status pill: a fresh browser has no badges and no visit figure, so it renders empty and
// proves nothing. Seed both and check each part actually reaches the pill - the badge library is
// not loaded on the home page by default, which once left the row permanently blank.
await page.addInitScript(() => {
  localStorage.setItem("xk-badges", JSON.stringify({ opens: 3, tools: { molarity: 1 }, categories: ["Solutions & buffers"],
    dayList: ["2026-12-01"], days: 1, earned: { first: "2026-12-01" }, firstSeen: "2026-12-01" }));
  localStorage.setItem("xk-visits", JSON.stringify({ n: 82, day: "2026-12-01" }));
});
await page.reload({ waitUntil: "networkidle" });
// The library loads when the page goes idle, so wait rather than sampling once.
try { await page.waitForSelector(".badge-row .badge-emblem", { timeout: 8000 }); }
catch (e) { note("index.html", "the seeded badge did not reach the status pill"); }
if (!(await page.locator(".hero-status .hit-count:visible").count())) note("index.html", "the seeded visit count did not reach the status pill");
const stray = await page.locator(".hero-status > *").evaluateAll(
  (els) => els.filter((el) => getComputedStyle(el).position !== "static").map((el) => el.className));
if (stray.length) note("index.html", `a status-pill child is positioned, so it can escape the pill: ${stray.join(", ")}`);

// The Workflow chains row reuses the quick-grid classes, so leave its cards out of both counts.
const chains = await page.locator(".chain-card").count();
const quick = await page.locator(".cards-quick .tool-card:not(.chain-card)").count();
if (quick !== 6) note("index.html", `the Core Workbenches grid holds ${quick} cards, expected 6`);
// The Workbenches row lists the four suites above the discipline groups; a suite that is not built yet is a "Coming soon" card, not a link.
const wbCards = await page.locator(".home-workbenches .tool-card").count();
if (wbCards !== 4) note("index.html", `the Workbenches row holds ${wbCards} cards, expected 4`);
const readySuites = await page.evaluate(() => XK.workbenches.list.filter((w) => w.ready).length);
if (await page.locator(".home-workbenches a.tool-card").count() !== readySuites) note("index.html", `${readySuites} workbench cards should be links`);
// Suite roots live only in the Workbenches row, so the discipline groups hold every other tool exactly once.
const suiteIds = await page.evaluate(() => XK.workbenches.list.filter((w) => w.ready).map((w) => w.id));
const grouped = ids.length - suiteIds.length;
if (cards - chains !== grouped + quick + wbCards) note("index.html", `${grouped} grouped tools + ${quick} quick cards + ${wbCards} workbench cards, but ${cards - chains} cards on the page`);
if (toolFiles.length) note("index.html", `downloaded ${toolFiles.length} tool files before any tool was opened`);
await page.fill("#search", "freezer");
await page.waitForTimeout(150);
if (!(await page.locator(".tool-card").count())) note("index.html", "a search for 'freezer' matched nothing");
if (toolFiles.length) note("index.html", "searching downloaded tool files");
if (seen.length) note("index.html", seen.join("; "));

// ?dev=1 must stop this browser adding to the public visit figure, and must survive the next
// page load: a flag that only works while the query is present would exclude nothing in practice.
const hits = [];
page.on("request", (r) => { if (r.url().includes("/api/hits")) hits.push(r.method()); });
await page.goto(`${base}/index.html?dev=1`, { waitUntil: "networkidle" });
const flag = await page.evaluate(() => localStorage.getItem("xook_dev_ignore"));
if (flag !== "1") note("index.html", `?dev=1 did not set the flag (got ${JSON.stringify(flag)})`);
hits.length = 0;
await page.goto(`${base}/index.html`, { waitUntil: "networkidle" });
await page.waitForTimeout(400);
if (hits.includes("POST")) note("index.html", "a ?dev=1 browser still posted a visit");
await page.goto(`${base}/index.html?dev=0`, { waitUntil: "networkidle" });
if (await page.evaluate(() => localStorage.getItem("xook_dev_ignore"))) note("index.html", "?dev=0 did not clear the flag");
await page.evaluate(() => localStorage.clear());

// Opening a tool in the shell must move the path, or analytics that count paths see one page view
// for the whole session. The hash has to survive it: the router reads it.
await page.goto(`${base}/index.html`, { waitUntil: "networkidle" });
await page.click('a[href="#/solution-dilution"]');
await page.waitForTimeout(300);
const url = new URL(page.url());
if (!url.pathname.endsWith("/solution-dilution-calculator")) note("index.html", `the path did not follow the tool: ${url.pathname}`);
if (url.hash !== "#/solution-dilution") note("index.html", `the hash was lost: ${JSON.stringify(url.hash)}`);

// ---- every tool page renders ----
for (const id of ids) {
  const p = await ctx.newPage();
  const errs = watch(p);
  const name = `${id}-calculator.html`;
  try {
    // A slow shared runner can miss the first load by a few seconds; one retry on a navigation
    // timeout keeps that from failing the run, while a page that really throws still fails.
    try { await p.goto(`${base}/${name}`, { waitUntil: "networkidle", timeout: 30000 }); }
    catch (e) {
      if (!/Timeout/i.test(String(e))) throw e;
      errs.length = 0;
      await p.goto(`${base}/${name}`, { waitUntil: "networkidle", timeout: 45000 });
    }
    await p.waitForTimeout(250);
    const text = await p.innerText("body");
    for (const bad of ERROR_TEXT) if (text.includes(bad)) errs.push(`shows "${bad}"`);
    if (await p.locator(".tool-body .loading").count()) errs.push("still says Loading…");
    if (!(await p.locator(".tool-body").evaluate((el) => el.childElementCount > 0).catch(() => false))) errs.push("rendered nothing");
    const title = await p.title();
    if (!title || title.length < 8) errs.push("has no title");
  } catch (e) { errs.push("did not load: " + String(e).split("\n")[0]); }
  if (errs.length) note(name, errs.join("; "));
  await p.close();
}

// ---- a result carried into the next tool, and a pasted column ----
await page.goto(`${base}/solution-dilution-calculator.html#/solution-dilution?tab=molarity`, { waitUntil: "networkidle" });
const chain = page.locator(".chain-link");
if (!(await chain.count())) note("molarity", "no link to carry the concentration into a dilution");
else {
  await chain.first().click();
  await page.waitForTimeout(400);
  if ((await page.locator(".sd-tab.is-active").getAttribute("data-tab")) !== "dilution") note("molarity", `the chain link did not open the dilution tool: ${page.url()}`);
  // C1 is the first field of the dilution tool; it should hold the molarity just calculated, in
  // the same unit, rather than the tool's own default of 100 µM.
  const c1 = await page.locator(".field input").first().inputValue();
  if (!(Number(c1) > 0) || Number(c1) === 100) note("dilution", `C1 was not pre-filled from the molarity (got ${JSON.stringify(c1)})`);
  // And the handoff must be spent: coming back must not refill it.
  await page.goto(`${base}/solution-dilution-calculator.html#/solution-dilution?tab=dilution`, { waitUntil: "networkidle" });
  const again = await page.locator(".field input").first().inputValue();
  if (Number(again) !== 100) note("dilution", `the handoff was not consumed: C1 is ${JSON.stringify(again)} on a fresh visit`);
}

await page.goto(`${base}/qpcr-calculator.html`, { waitUntil: "networkidle" });
const ct = page.locator('input[name="ct-control-target"]');
if (!(await ct.count())) note("qpcr", "the control target Ct field is gone");
else {
  // A row copied out of a spreadsheet arrives tab-separated and fills the grid from the focused cell.
  // Values that are not the field's own default, into an emptied field, so the check cannot pass
  // by accident.
  const box = page.locator(".qpcr-cell").first();
  await box.evaluate((el) => {
    const dt = new DataTransfer();
    dt.setData("text", "31.5\t32.25\t33\n");
    el.focus();
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(200);
  const got = await ct.inputValue();
  if (got !== "31.5, 32.25, 33") note("qpcr", `a pasted column was not split into replicates (got ${JSON.stringify(got)})`);
}

// ---- the written pages, and the recipe landing pages ----
const recipePages = Object.keys(JSON.parse(readFileSync(new URL("../seo/recipes.json", import.meta.url), "utf8")))
  .map((slug) => slug + "-recipe.html");
const referencePages = Object.keys(JSON.parse(readFileSync(new URL("../seo/reference.json", import.meta.url), "utf8")))
  .map((slug) => slug + "-reference.html");
for (const name of ["about.html", "privacy.html", "recipes.html", "reference.html", ...recipePages, ...referencePages]) {
  const p = await ctx.newPage();
  const errs = watch(p);
  await p.goto(`${base}/${name}`, { waitUntil: "networkidle" });
  if (!(await p.locator("h1").count())) errs.push("has no heading");
  if (errs.length) note(name, errs.join("; "));
  await p.close();
}

// ---- Ctrl/Cmd+K and "/" are claimed by the page; the update pill appears and dismisses ----
// This proves in-page handling only: the key reaches the page, the default action is cancelled before any
// bubbling listener runs (what stops the browser address bar from taking it), and focus lands in the search box.
// A real browser's omnibox cannot be driven from an automated page, so that part stays a manual check.
{
  const p = await ctx.newPage();
  const errs = watch(p);
  await p.goto(`${base}/index.html`, { waitUntil: "networkidle" });
  await p.evaluate(() => { window.__kseen = []; window.addEventListener("keydown", (e) => window.__kseen.push(e.key)); });
  for (const mod of ["Control", "Meta"]) {
    await p.keyboard.down(mod); await p.keyboard.press("k"); await p.keyboard.up(mod);
    const st = await p.evaluate(() => { const a = document.activeElement; return { cls: a && a.className, leaked: window.__kseen.some((x) => x.toLowerCase() === "k") }; });
    if (!/palette-input/.test(st.cls || "")) note("ctrl-k", `${mod}+K did not focus the search box`);
    if (st.leaked) note("ctrl-k", `${mod}+K was not stopped in the capture phase`);
    const cancelled = await p.evaluate((m) => !document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: m === "Control", metaKey: m === "Meta", bubbles: true, cancelable: true })), mod);
    if (!cancelled) note("ctrl-k", `${mod}+K default action was not cancelled`);
    await p.keyboard.type("stain");
    await p.keyboard.down(mod); await p.keyboard.press("k"); await p.keyboard.up(mod);
    const sel = await p.evaluate(() => { const i = document.activeElement; return i && i.selectionStart === 0 && i.selectionEnd === i.value.length && i.value.length > 0; });
    if (!sel) note("ctrl-k", `${mod}+K did not select the existing query`);
    await p.keyboard.press("Escape");
  }
  await p.keyboard.press("/");
  if (!(await p.evaluate(() => /palette-input/.test(document.activeElement.className)))) note("ctrl-k", "/ did not open the search box");
  await p.keyboard.press("Escape");
  await p.evaluate(() => XK.showUpdatePill());
  if (!(await p.locator(".update-pill").isVisible())) note("update-pill", "pill did not show");
  await p.locator(".update-pill-x").click();
  if (await p.locator(".update-pill").count()) note("update-pill", "pill did not dismiss");
  if (errs.length) note("ctrl-k", errs.join("; "));
  await p.close();
}

await browser.close();
server.close();

// ---- layout audit: overlaps, stretched columns, hidden canvases, bloated cells (see tests/layout-audit.mjs) ----
{
  const { runAudit, summarize, CATEGORIES } = await import("./layout-audit.mjs");
  const results = await runAudit({ chromium, executablePath: process.env.CHROME_PATH || undefined });
  const { real, counts } = summarize(results);
  for (const r of real) note(`${r.id} (${r.vp} layout)`, `${CATEGORIES[r.cat]}: ${r.detail}`);
  console.log("Layout audit: " + Object.entries(counts).map(([c, n]) => `${c} ${n}`).join(", ") + `, ${results.length - real.length} allow-listed.`);
}

// ---- hand-off banners (Send to) at four widths, and opaque white default exports (see tests/handoff-audit.mjs) ----
{
  const { runHandoffAudit } = await import("./handoff-audit.mjs");
  const problems = await runHandoffAudit({ chromium, executablePath: process.env.CHROME_PATH || undefined });
  for (const m of problems) note("hand-off audit", m);
  console.log(`Hand-off audit: ${problems.length} problem(s).`);
}

if (failures.length) {
  console.error(`\n${failures.length} page(s) in trouble:\n` + failures.map((f) => "  - " + f).join("\n") + "\n");
  process.exit(1);
}
console.log(`Smoke test passed: ${ids.length} tool pages, the home page, 3 written pages and `
  + `${recipePages.length} recipe pages, ${referencePages.length} reference pages, with no errors.`);
