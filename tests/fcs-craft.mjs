/**
 * Browser test for the FCS craft features: three-tube demo, offscreen-canvas dot layer, gate halo, 6 px vertex handles,
 * vertex insert / delete, live gate pill with MFI, Sync Gates, rSD column, Overlay / Ridge, cofactor slider and Compose Figure.
 *   node tests/fcs-craft.mjs      (needs playwright; set CHROME_PATH if the browser is not found; SHOTS=dir saves screenshots)
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const server = createServer(async (req, res) => {
  try { const p = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, ""); const f = join(ROOT, p === "/" ? "index.html" : p); const b = await readFile(f); res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end("nf"); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const ok = (c, m) => { if (!c) { failed++; console.error("FAIL " + m); } else console.log("ok   " + m); };
const errors = [];
const shot = async (page, n) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, n + ".png") }); };
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/googlesyndication|adtrafficquality|xook-stars|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(base + "/fcs-viewer-calculator.html");
  await page.getByRole("button", { name: "Multicolor", exact: true }).click();
  await page.waitForSelector(".fcs-tt tbody tr");
  const chips = await page.locator(".fcs-tt-in").evaluateAll((els) => els.map((e) => e.value));
  const stripText = chips.join(" ");
  await page.locator(".fcs-stagebtn[data-stage=gate]").click();
  await page.waitForSelector("svg.fcs-plot", { timeout: 15000 });
  ok(/Unstained/.test(stripText) && /Control/.test(stripText) && /Treated/.test(stripText), "Basic Multicolor Panel demo opens Unstained, Control and Treated: " + stripText.slice(0, 80));
  ok((await page.locator("svg.fcs-plot image.fcs-raster").count()) === 1, "pseudocolor dots are one cached raster image under the SVG gate layer");
  ok((await page.locator("svg.fcs-plot .fcs-dots, svg.fcs-plot path[stroke-linecap=round]").count()) === 0, "the dot layer is not 25,000 vector marks on screen");

  // Draw a polygon gate: four clicks and Enter.
  await page.locator(".fcs-hit").scrollIntoViewIfNeeded();
  const box = await page.locator(".fcs-hit").boundingBox();
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  await page.mouse.click(5, 5); await page.keyboard.press("p");
  for (const [fx, fy] of [[0.2, 0.7], [0.45, 0.7], [0.45, 0.95], [0.2, 0.95]]) { const [x, y] = at(fx, fy); await page.mouse.click(x, y); }
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const shape = page.locator(".fcs-gate-layer polygon[data-gate]").first();
  ok(await shape.count() === 1, "polygon gate is drawn");
  ok(/drop-shadow\(0 0 1px rgba\(255,255,255,0\.9\)\)/.test((await shape.getAttribute("style")) || "") && (await shape.getAttribute("stroke-width")) === "1.5", "gate outline is 1.5 px with a white halo");
  const bb0 = await shape.boundingBox();
  await page.mouse.click(bb0.x + bb0.width / 2, bb0.y + bb0.height / 2);
  await page.waitForTimeout(200);
  const hs = page.locator("rect.fcs-handle");
  ok((await hs.count()) === 4 && (await hs.first().getAttribute("width")) === "6" && (await hs.first().getAttribute("fill")) === "#fff", "polygon vertices are 6 x 6 px white handles");
  // Double-click the middle of the top edge: a vertex is inserted.
  // Wait until the layout stops moving, then aim at the left edge of the polygon.
  let bb1 = await shape.boundingBox();
  for (let i = 0; i < 10; i++) { await page.waitForTimeout(150); const nb = await shape.boundingBox(); if (Math.abs(nb.y - bb1.y) < 0.5 && Math.abs(nb.x - bb1.x) < 0.5) break; bb1 = nb; }
  const edge = [bb1.x + 3.5, bb1.y + bb1.height / 2];
  await page.mouse.dblclick(edge[0], edge[1]);
  await page.waitForTimeout(250);
  ok((await page.locator("rect.fcs-handle").count()) === 5, "double-clicking an edge adds a vertex");
  // Select a vertex and delete it with Backspace.
  const hit = page.locator(".fcs-handle-hit").first(); const hb = await hit.boundingBox();
  await page.mouse.click(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.keyboard.press("Backspace");
  await page.waitForTimeout(250);
  ok((await page.locator("rect.fcs-handle").count()) === 4 && (await page.locator(".fcs-gate-layer polygon[data-gate]").count()) === 1, "Backspace removes the selected vertex, not the gate");
  // Live pill while dragging a vertex.
  const hit2 = page.locator(".fcs-handle-hit").first(); const h2 = await hit2.boundingBox();
  await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2); await page.mouse.down();
  await page.mouse.move(h2.x + h2.width / 2 + 12, h2.y + h2.height / 2 - 10, { steps: 4 });
  const pill = (await page.locator(".fcs-livepill-box").first().textContent()) || "";
  ok(/\d+(\.\d)?% \u00b7 MFI -?[\d,]+/.test(pill), "live gate pill shows percentage and MFI while dragging: " + pill);
  await shot(page, "drag");
  await page.mouse.up();
  await page.waitForTimeout(300);

  // Sync, table columns.
  await page.getByRole("button", { name: "Manage gates" }).click();
  await page.getByRole("button", { name: "Sync Gates to All Tubes" }).click();
  await page.waitForTimeout(400);
  await page.keyboard.press("Escape");
  const heads = await page.locator(".fcs-table th").allTextContents();
  ok(["% Parent", "% Root", "Median MFI", "rSD", "Stain Index"].every((c) => heads.includes(c)), "batch table has % Parent, % Root, Median MFI, rSD, Stain Index");
  const rowsTxt = await page.locator(".fcs-table tbody tr td:first-child").allTextContents();
  ok(["Unstained", "Control", "Treated"].every((n) => rowsTxt.some((r) => r.includes(n))), "batch table lists every loaded tube");

  // Overlay / Ridge.
  await page.getByRole("button", { name: "Overlay / Ridge" }).click();
  await page.waitForSelector("svg.fcs-plot");
  const fills = await page.locator("svg.fcs-plot path[fill-opacity='0.28']").count();
  ok(fills >= 3, "ridge view draws one 0.28-opacity filled curve per tube (" + fills + ")");
  const strokes = await page.locator("svg.fcs-plot path[stroke-width='1.5'][fill=none]").evaluateAll((els) => els.map((e) => e.getAttribute("stroke")));
  ok(strokes.includes("#0072B2") && strokes.includes("#E69F00"), "ridge curves use the Okabe-Ito palette");
  await shot(page, "ridge");
  await page.getByRole("button", { name: "Pseudocolor", exact: true }).first().click();

  // Cofactor: switch to fluorescence axes with asinh scaling.
  await page.locator(".fcs-axis-x select").first().selectOption("FITC-A");
  await page.locator(".fcs-axis-x select").nth(1).selectOption("asinh");
  await page.locator(".fcs-axis-y select").first().selectOption("PE-A");
  await page.locator(".fcs-axis-y select").nth(1).selectOption("asinh");
  await page.waitForSelector(".fcs-cof-range", { state: "visible" });
  const xRange = page.locator(".fcs-cof-row", { hasText: "X Cofactor" }).locator("input");
  const before = await page.locator(".fcs-cof-row", { hasText: "X Cofactor" }).locator("output").textContent();
  await xRange.focus();
  await page.evaluate(() => { const r = [...document.querySelectorAll(".fcs-cof-row")].find((e) => /X Cofactor/.test(e.textContent)).querySelector("input"); r.value = "900"; r.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForTimeout(300);
  const after = await page.locator(".fcs-cof-row", { hasText: "X Cofactor" }).locator("output").textContent();
  ok(before === "150" && Number(after) > 150 && Number(after) <= 5000, "cofactor slider changes the X cofactor from 150 to " + after);
  await page.evaluate(() => { const r = [...document.querySelectorAll(".fcs-cof-row")].find((e) => /X Cofactor/.test(e.textContent)).querySelector("input"); r.dispatchEvent(new WheelEvent("wheel", { deltaY: -300, bubbles: true, cancelable: true })); });
  await page.waitForTimeout(200);
  const afterWheel = await page.locator(".fcs-cof-row", { hasText: "X Cofactor" }).locator("output").textContent();
  ok(Number(afterWheel) > Number(after), "mouse wheel over the slider raises the cofactor (" + afterWheel + ")");
  ok((await xRange.getAttribute("min")) === "0" && (await xRange.getAttribute("max")) === "1000", "slider spans 50 to 5000 on a log scale");

  // Compose Figure.
  await page.locator(".fcs-stagebtn[data-stage=figure]").click();
  await page.getByRole("button", { name: "Arrange panels freely" }).click();
  await page.waitForSelector(".fcs-composed");
  const info = await page.evaluate(() => {
    const s = document.querySelector(".fcs-composed");
    return { letters: [...s.querySelectorAll(".fc-letter")].map((e) => e.textContent + ":" + e.getAttribute("font-weight")), axis: [...s.querySelectorAll(".fc-axis")].map((e) => e.getAttribute("stroke-width")), ticks: [...s.querySelectorAll(".fc-tick")].map((e) => Math.abs(Number(e.getAttribute("y2")) - Number(e.getAttribute("y1"))) + "," + Math.abs(Number(e.getAttribute("x2")) - Number(e.getAttribute("x1")))), bg: !!s.querySelector(":scope > rect"), w: s.getAttribute("width"), h: s.getAttribute("height"), panels: s.querySelectorAll("[data-panel]").length, plot: s.querySelectorAll("image,path").length };
  });
  ok(info.panels === 4 && info.letters.join() === "A:700,B:700,C:700,D:700", "2 x 2 composer has bold panel letters A to D: " + info.letters.join());
  ok(info.axis.length === 8 && info.axis.every((v) => v === "1.25"), "axis lines are 1.25 px");
  ok(info.ticks.every((t) => t === "4,0" || t === "0,4"), "ticks are 4 px");
  ok(info.bg, "composed SVG has an opaque white background");
  if (process.env.SHOTS) await page.locator(".fcs-compose-preview").screenshot({ path: join(process.env.SHOTS, "compose.png") });
  const [svgDl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download SVG (vector)" }).click()]);
  ok(/\.svg$/.test(svgDl.suggestedFilename()), "SVG export downloads");
  const [pngDl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByRole("button", { name: /PNG 300 DPI/ }).click()]);
  const pngPath = await pngDl.path();
  const { readFileSync } = await import("node:fs");
  const png = readFileSync(pngPath);
  const pw = png.readUInt32BE(16), ph = png.readUInt32BE(20), colourType = png[25];
  ok(Math.abs(pw - Math.round(info.w * 300 / 96)) <= 1 && ph >= Math.round(info.h * 300 / 96) - 1 && ph <= Math.round((Number(info.h) + 14) * 300 / 96) + 1, "PNG is 300 dpi sized: " + pw + " x " + ph + " for " + info.w + " x " + info.h);
  ok(colourType === 6, "PNG carries an alpha channel (transparent)");
  for (const lay of ["1x2", "1x3"]) {
    await page.locator(".fcs-compose select").first().selectOption(lay);
    const n = await page.locator(".fcs-composed [data-panel]").count();
    ok(n === (lay === "1x2" ? 2 : 3), lay + " draws " + n + " panels");
  }
  await page.keyboard.press("Escape");
  ok((await page.locator(".fcs-compose").count()) === 0, "Escape closes the composer");
} finally { await browser.close(); server.close(); }
if (errors.length) { failed++; console.error("Console errors:\n" + errors.join("\n")); }
process.exit(failed ? 1 : 0);
