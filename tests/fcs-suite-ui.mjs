/**
 * Browser test for the FCS suite modes (Analyze FCS / Panel & Spillover / MFI & Stain Index):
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
  await page.getByRole("button", { name: "Demo: PBMC + FMO (simulated)" }).click();
  await page.waitForSelector(".fcs-strip .fcs-chip, .fcs-strip button", { timeout: 15000 }).catch(() => {});
  const modes = page.locator(".fcs-modebar .fcs-mode");
  await page.getByRole("button", { name: "Auto Gates" }).first().click();
  await page.waitForTimeout(500);
  const gateNames = async () => (await page.locator(".fcs-crumb").allTextContents()).join("|");
  const gatesBefore = await gateNames();
  ok(gatesBefore.length > 0, "starter gates exist before switching (" + gatesBefore + ")");
  ok((await modes.allTextContents()).join("|") === "Analyze FCS|Panel & Spillover|MFI & Stain Index", "mode bar has the three modes");
  const sampleCount = async () => (await page.locator(".fcs-stripwrap .fcs-strip-title").textContent());
  const before = await sampleCount();
  const tabsVisible = () => page.locator(".fcs-wsbar").isVisible();
  ok(await tabsVisible(), "Analyze FCS shows the workspace tabs");

  // Panel mode
  await modes.nth(1).click();
  await page.getByRole("button", { name: "Import from Loaded FCS" }).waitFor();
  ok(!(await tabsVisible()), "Panel mode hides the analysis tabs");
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
    await page.getByRole("button", { name: "Back to Analyze FCS" }).click();
    await page.waitForTimeout(300);
    ok(await tabsVisible(), "back to Analyze FCS shows the tabs again");
    ok((await sampleCount()) === before, "samples survive the round trip");
    const labels = await page.locator(".fcs-wrap select option").allTextContents();
    ok(labels.includes("FITC \u00b7 CD3"), "axis labels read Fluorophore \u00b7 Antigen (" + labels.filter((t) => t.includes(" \u00b7 ")).slice(0, 3).join(", ") + ")");
    const compOn = await page.locator(".fcs-compbar input[type=checkbox]").isChecked();
    ok(compOn, "compensation is on");
    await modes.nth(1).click();
    await page.getByRole("button", { name: "Undo last apply" }).click();
    await modes.nth(0).click();
    await page.waitForTimeout(300);
    const after = await page.locator(".fcs-wrap select option").allTextContents();
    ok(!after.includes("FITC \u00b7 CD3"), "undo restores the original channel labels");
  }

  // MFI mode
  await modes.nth(2).click();
  await page.getByText("Populate from active FCS gates").waitFor();
  const posOpts = await page.locator(".fcs-suite-card select[aria-label='Positive population'] option").allTextContents();
  console.log("positive gates:", posOpts);
  ok(posOpts.length >= 1, "gate list is offered");
  await page.locator(".fcs-suite-card select[aria-label='Negative population']").selectOption("__all");
  const tableText = await page.locator(".fcs-suite table.fcs-table").first().textContent().catch(() => "");
  console.log("table:", tableText.slice(0, 300));
  ok(/Stain Index/.test(tableText), "stain index table is populated from gates");
  const useBtn = page.getByRole("button", { name: "Use in calculator" }).first();
  if (await useBtn.count()) {
    await useBtn.click();
    const v = await page.getByLabel("MFI, stained").inputValue();
    ok(v !== "" && v !== "4200", "Use in calculator fills the MFI fields (" + v + ")");
  }
  await modes.nth(0).click();
  ok((await sampleCount()) === before, "samples unchanged after MFI mode");
  ok((await gateNames()) === gatesBefore, "gates unchanged after all mode switches");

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
    const active = await p2.locator(".fcs-modebar .fcs-mode.is-on").textContent().catch(() => "");
    ok(name === "panel" ? /Panel/.test(active) : /MFI/.test(active), name + " hand-over selects its mode (" + active + ")");
    await p2.close();
  }
  // MIFlowCyt summary from Quick Actions (clipboard is unavailable in headless: it falls back to a file download)
  await modes.nth(0).click();
  await page.waitForTimeout(300);
  const dl = page.waitForEvent("download", { timeout: 8000 });
  await page.getByRole("button", { name: "Save MIFlowCyt Summary (.txt)" }).click();
  const d = await dl;
  const txt = await (await import("node:fs/promises")).readFile(await d.path(), "utf8");
  ok(/MIFlowCyt-style summary/.test(txt) && /Gating hierarchy/.test(txt) && /asinh\(x \/ cofactor\)/.test(txt) && /Compensation/.test(txt), "MIFlowCyt summary carries channels, transforms, gates and compensation");
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
} finally { await browser.close(); server.close(); }
process.exit(failed ? 1 : 0);
