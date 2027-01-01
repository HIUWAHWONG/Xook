/**
 * Browser test for the FCS stages (Panel, Set up, Gate, Results with Stain Index, Figure):
 * switching keeps samples and gates, MFI fills from gates, the panel round-trips with the loaded sample,
 * Apply is undoable, and the stand-alone pages carry the hand-over button.
 *   node tests/fcs-suite-ui.mjs       (needs playwright and CHROME_PATH=/opt/pw-browsers/chromium if the browser is not found)
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const server = createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
    const file = join(ROOT, path === "/" ? "index.html" : path);
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" }); res.end(body);
  } catch { res.writeHead(404); res.end("nf"); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const ok = (c, m) => { if (!c) { failed++; console.error("FAIL " + m); } else console.log("ok   " + m); };
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/googlesyndication|adtrafficquality|xook-stars|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(base + "/fcs-viewer-calculator.html");
  await page.getByRole("button", { name: "PBMC + FMO" }).click();
  await page.waitForSelector(".fcs-tt tbody tr");
  const stage = (id) => page.locator(".fcs-stagebtn[data-stage=" + id + "]").click();
  await stage("gate");
  await page.getByRole("button", { name: "Auto Gates" }).first().click();
  await page.waitForTimeout(500);
  const gateNames = async () => (await page.locator(".fcs-strat b").allTextContents()).join("|");
  const gatesBefore = await gateNames();
  ok(gatesBefore.length > 0, "starter gates exist before switching (" + gatesBefore + ")");
  ok((await page.locator(".fcs-stage-name").allTextContents()).join("|") === "Panel|1Set up|2Gate|3Results|4Figure", "one stage bar: Panel, then the four numbered stages");
  const sampleCount = async () => (await page.locator(".fcs-strip-title").textContent());
  const before = await sampleCount();
  // Panel stage
  await stage("panel");
  await page.getByRole("button", { name: "Import from Loaded FCS" }).waitFor();
  await page.getByRole("button", { name: "Import from Loaded FCS" }).click();
  await page.waitForTimeout(400);
  const status = await page.locator(".fcs-suite-card [role=status]").first().textContent();
  console.log("import status:", status);
  ok(/Imported \d+ channels/.test(status) || /Fewer than two/.test(status), "import reports a result");
  // SSM heatmap toggle in the panel view (model estimate, hidden until switched on)
  ok((await page.locator(".fcs-ssm-card table.fcs-ssm").count()) === 0, "SSM heatmap is hidden until toggled");
  await page.getByRole("button", { name: "Spillover Spreading (SSM) Heatmap" }).click();
  await page.waitForTimeout(200);
  ok((await page.locator(".fcs-ssm-card table.fcs-ssm tbody tr").count()) >= 2, "SSM heatmap shows one row per panel channel");
  ok(/model estimate/i.test(await page.locator(".fcs-ssm-card .fcs-scope-line").textContent()), "SSM heatmap states it is a model estimate");
  await page.getByRole("button", { name: "Spillover Spreading (SSM) Heatmap" }).click();
  ok((await page.locator(".fcs-ssm-card table.fcs-ssm").count()) === 0, "SSM heatmap toggles off");
  const hasPanel = /Imported \d+ channels/.test(status);
  if (hasPanel) {
    const nCh = await page.locator(".fcs-suite-tool .fp-row:not(.fp-row-head)").count();
    ok(nCh >= 2, "panel has the imported channels (" + nCh + ")");
    const rows = await page.locator(".fcs-suite-card table tbody tr").count();
    ok(rows >= 2, "mapping table lists the panel channels");
    await page.locator(".fcs-suite-card select[aria-label^='Cells to apply']").selectOption("all");
    await page.getByRole("button", { name: "Apply Panel & Matrix to FCS" }).click();
    await page.waitForTimeout(300);
    const msg = await page.locator(".fcs-suite-card .fig-hint[role=status]").last().textContent();
    console.log("apply msg:", msg);
    ok(/Applied to/.test(msg), "apply goes through");
    await page.getByRole("button", { name: "Continue to Set up" }).click();
    await page.waitForTimeout(300);
    ok(/Panel plan/.test(await page.locator(".fcs-checks").textContent()), "Set up says the matrix comes from the panel plan");
    ok((await sampleCount()) === before, "samples survive the round trip");
    const labels = await page.locator(".fcs-wrap select option").allTextContents();
    ok(labels.includes("FITC \u00b7 CD3"), "axis labels read Fluorophore \u00b7 Antigen (" + labels.filter((t) => t.includes(" \u00b7 ")).slice(0, 3).join(", ") + ")");
    const compOn = await page.locator(".fcs-compbar input[type=checkbox]").isChecked();
    ok(compOn, "compensation is on");
    await stage("panel");
    await page.getByRole("button", { name: "Undo last apply" }).click();
    await stage("gate");
    await page.waitForTimeout(300);
    const after = await page.locator(".fcs-wrap select option").allTextContents();
    ok(!after.includes("FITC \u00b7 CD3"), "undo restores the original channel labels");
  }

  // Stain Index view of Results
  await stage("results");
  await page.getByRole("button", { name: "Stain Index", exact: true }).click();
  const posOpts = await page.locator("select[aria-label='Positive population'] option").allTextContents();
  ok(posOpts.join() === "Cells,Singlets", "the gates are offered (" + posOpts.join() + ")");
  ok(/the rest of Cells/.test(await page.locator("select[aria-label='Negative population'] option").first().textContent()), "the negative population defaults to the rest of the parent gate");
  const tableText = await page.locator(".fcs-sitable").textContent().catch(() => "");
  console.log("table:", tableText.slice(0, 300));
  ok(/Stain Index/.test(tableText), "stain index table is populated from gates");
  const useBtn = page.getByRole("button", { name: "Use in calculator" }).first();
  if (await useBtn.count()) {
    await useBtn.click();
    const v = await page.getByLabel("MFI, stained").inputValue();
    ok(v !== "" && v !== "4200", "Use in calculator fills the MFI fields (" + v + ")");
  }
  await page.locator("select[aria-label='Positive population']").selectOption({ label: "Cells" });
  await page.getByRole("button", { name: "Compare conditions" }).click();
  ok((await page.locator("select[aria-label='Gate to report'] option:checked").textContent()) === "Cells", "both results views report the same gate");
  await stage("gate");
  ok((await sampleCount()) === before, "samples unchanged after Results");
  ok((await gateNames()) === gatesBefore, "gates unchanged after all stage switches");

  // Stand-alone pages have the hand-over
  for (const [url, name] of [["/flow-panel-calculator.html", "panel"], ["/flow-cytometry-mfi-calculator.html", "mfi"]]) {
    const p2 = await browser.newPage();
    p2.on("pageerror", (e) => errors.push(e.message));
    await p2.goto(base + url);
    const b = p2.getByRole("button", { name: /Open in Full Workbench/ });
    ok(await b.count() === 1, name + " page has Open in Full Workbench");
    await b.click();
    await p2.waitForTimeout(1500);
    ok(/fcs-viewer/.test(p2.url()), name + " button navigates to the workbench");
    const active = await p2.locator(".fcs-stagebtn.is-on").getAttribute("data-stage").catch(() => "");
    ok(active === (name === "panel" ? "panel" : "results"), name + " hand-over opens its stage (" + active + ")");
    if (name === "mfi") ok(await p2.getByLabel("MFI, stained").isVisible(), "the hand calculator is open without a file");
    await p2.close();
  }
  // MIFlowCyt summary from the export dialog (clipboard is unavailable in headless: it falls back to a file download)
  // One demo study through all four stages.
  const s = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  s.on("pageerror", (e) => errors.push(e.message));
  await s.goto(base + "/fcs-viewer-calculator.html");
  const go = (id) => s.locator(".fcs-stagebtn[data-stage=" + id + "]").click();
  ok(await s.locator(".fcs-stagebtn[data-stage=gate]").isDisabled(), "Gate waits for a file");
  await s.getByRole("button", { name: "Control vs Treated" }).click();
  await s.waitForSelector(".fcs-tt tbody tr");
  ok((await s.locator(".fcs-tt tbody tr").count()) === 7, "Set up lists the seven samples");
  await s.getByRole("button", { name: "Start gating" }).click();
  await s.getByRole("button", { name: "+ Auto-Gate Cells & Singlets" }).click();
  await s.waitForSelector(".fcs-strat");
  ok((await s.locator(".fcs-strat b").allTextContents()).join() === "Cells,Singlets", "starter gates appear in the strategy strip");
  ok((await s.locator(".fcs-fit canvas").count()) === 7, "the gate is drawn on every sample");
  await s.locator(".fcs-fit").nth(3).click();
  await s.waitForTimeout(200);
  await s.locator(".fcs-only").click();
  await s.waitForTimeout(200);
  ok(/1 sample has its own boundary/.test(await s.locator(".fcs-fit-note").textContent()), "one sample can carry its own boundary");
  await s.locator(".fcs-only").click();
  for (const [item, probe] of [["Cell cycle fit", ".fcs-modal"], ["Proliferation fit", ".fcs-modal"], ["Clusters and 2D map", ".fcs-modal"], ["Combine gates", ".fcs-modal"], ["QC diagnostics", ".fcs-modal"]]) {
    await s.locator(".fcs-deep > summary").click();
    await s.locator(".fcs-deep-item", { hasText: item }).click();
    await s.waitForTimeout(250);
    ok(await s.locator(probe).first().isVisible(), "Go deeper opens " + item);
    await s.keyboard.press("Escape");
    await s.waitForTimeout(150);
    ok((await s.locator(".fcs-modal:visible").count()) === 0 && await s.locator("svg.fcs-plot").first().isVisible(), item + " closes back to the plot");
  }
  await go("results");
  ok((await s.locator(".fcs-rt tbody tr").count()) === 7 && /Welch/.test(await s.locator(".fcs-res-sum").textContent()), "Results shows the table and the Welch test");
  await go("figure");
  await s.waitForSelector(".fcs-figure-host svg");
  ok(await s.getByRole("button", { name: "Download SVG" }).first().isVisible(), "Figure offers the SVG download");
  await go("gate");
  ok(await s.locator("svg.fcs-plot").first().isVisible(), "the plot is back after the Figure stage");
  await go("results");
  await s.getByRole("button", { name: "Send to Stat Test" }).first().click();
  await s.waitForURL(/stat-test/);
  await s.waitForTimeout(800);
  const st = await s.locator("main").innerText() + (await s.locator("main input, main textarea").evaluateAll((els) => els.map((e) => e.value).join(" ")));
  ok(/Control/.test(st) && /Treated/.test(st) && !/No data/.test(st), "Stat Test receives the two conditions");
  await s.close();

  await stage("figure");
  await page.getByRole("button", { name: "Download the current plot" }).click();
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("blocked")); });
  const dl = page.waitForEvent("download", { timeout: 8000 });
  await page.getByRole("button", { name: /Copy Summary/ }).click();
  const d = await dl;
  const txt = await (await import("node:fs/promises")).readFile(await d.path(), "utf8");
  ok(/MIFlowCyt-style summary/.test(txt) && /Gating hierarchy/.test(txt) && /asinh\(x \/ cofactor\)/.test(txt) && /Compensation/.test(txt), "MIFlowCyt summary carries channels, transforms, gates and compensation");
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
} finally { await browser.close(); server.close(); }
process.exit(failed ? 1 : 0);
