/**
 * Browser benchmark for the FCS gating plot: three simulated tubes of 100,000 events are written as real .fcs files,
 * opened through the file input, and a polygon vertex is dragged while frame times are recorded.
 *   node tests/fcs-bench.mjs      (needs playwright; set CHROME_PATH if the browser is not found)
 * The numbers depend on the machine; the script reports medians and the 95th percentile and fails only on errors.
 */
import { createServer } from "node:http";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const require = createRequire(import.meta.url);
const fs = require("node:fs");
const g = {};
for (const f of ["stats", "fcs-parser", "fcs-gate"]) new Function("globalThis", fs.readFileSync(join(ROOT, "js/lib/" + f + ".js"), "utf8"))(g);
const G = g.XK.fcsGate;

/** Write a float32 little-endian FCS 3.1 file from a simulated dataset. */
function toFcs(ds) {
  const n = ds.count, P = ds.channels.length, data = Buffer.alloc(n * P * 4);
  for (let e = 0; e < n; e++) for (let c = 0; c < P; c++) data.writeFloatLE(ds.columns[c][e], (e * P + c) * 4);
  const pad = (v) => String(v).padStart(16, "0"), f8 = (v) => String(v).padStart(8, " ");
  const build = (s) => {
    const kv = [["$BEGINANALYSIS", "0"], ["$ENDANALYSIS", "0"], ["$BEGINSTEXT", "0"], ["$ENDSTEXT", "0"], ["$BEGINDATA", pad(s)], ["$ENDDATA", pad(s + data.length - 1)],
      ["$BYTEORD", "1,2,3,4"], ["$DATATYPE", "F"], ["$MODE", "L"], ["$NEXTDATA", "0"], ["$PAR", String(P)], ["$TOT", String(n)]];
    ds.channels.forEach((c, i) => { kv.push(["$P" + (i + 1) + "N", c.name], ["$P" + (i + 1) + "B", "32"], ["$P" + (i + 1) + "R", "262144"], ["$P" + (i + 1) + "E", "0,0"]); if (c.stain) kv.push(["$P" + (i + 1) + "S", c.stain]); });
    return Buffer.from("/" + kv.map(([k, v]) => k + "/" + v + "/").join(""), "latin1");
  };
  let text = build(0); const s = 58 + text.length; text = build(s);
  return Buffer.concat([Buffer.from("FCS3.1    " + f8(58) + f8(57 + text.length) + f8(s) + f8(s + data.length - 1) + f8(0) + f8(0), "latin1"), text, data]);
}
function tube(name, seed, cd4) {
  return G.simulateTube({ name, seed, events: 100000, debris: 0.08, doublets: 0.05, duration: 60000,
    cellTypes: (R) => { const u = R.u(); return u < 0.72 ? { pop: "T", fsc: 70000, fscSd: 9000, ssc: 28000, sscSd: 6000 } : { pop: "mono", fsc: 120000, fscSd: 16000, ssc: 55000, sscSd: 12000 }; },
    spill: null, fluors: [{ name: "B530-A", stain: "CD3 FITC", med: 9000, spread: 0.45, noise: 90, decide: (p) => p === "T" }, { name: "R670-A", stain: "CD4 APC", med: 8000, spread: 0.45, noise: 90, decide: (p, R) => p === "T" && R.u() < cd4 }] });
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const server = createServer(async (req, res) => {
  try { const p = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, ""); const f = join(ROOT, p === "/" ? "index.html" : p); const b = await readFile(f); res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end("nf"); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
const dir = await mkdtemp(join(tmpdir(), "fcsbench-"));
const files = [];
for (const [nm, seed, cd4] of [["Unstained", 11, 0], ["Control", 12, 0.5], ["Treated", 13, 0.2]]) { const p = join(dir, nm + ".fcs"); await writeFile(p, toFcs(tube(nm, seed, cd4))); files.push(p); }
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const errors = [];
const pct = (a, q) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/googlesyndication|adtrafficquality|xook-stars|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(base + "/fcs-viewer-calculator.html");
  await page.locator("input[type=file][accept*='.fcs']").first().setInputFiles(files);
  await page.waitForSelector("svg.fcs-plot", { timeout: 60000 });
  await page.waitForTimeout(800);
  await page.locator(".fcs-hit").scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 250));
  const box = await page.locator(".fcs-hit").boundingBox();
  // Draw a rectangle gate, then drag its upper-right corner while sampling frame times.
  await page.screenshot({ path: "/tmp/bench0.png" });
  await page.mouse.click(5, 5); await page.keyboard.press("r");
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.5); await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.95, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: /Parent/ }).first().click(); await page.waitForTimeout(500);
  await page.locator(".fcs-gate-layer [data-gate]").first().click({ force: true }); await page.waitForTimeout(300);
  await page.screenshot({ path: "/tmp/bench1.png" }); console.log(await page.evaluate(() => document.querySelectorAll(".fcs-gate-layer *").length + " gate els; handles " + document.querySelectorAll(".fcs-handle").length));
  const handle = page.locator(".fcs-handle-hit").first();
  const hb = await handle.boundingBox();
  const frames = await page.evaluate(() => { window.__ft = []; let last = performance.now(); const tick = (t) => { window.__ft.push(t - last); last = t; window.__raf = requestAnimationFrame(tick); }; window.__raf = requestAnimationFrame(tick); return true; });
  let cdp = null;
  if (process.env.PROFILE) { cdp = await page.context().newCDPSession(page); await cdp.send("Profiler.enable"); await cdp.send("Profiler.start"); }
  const t0 = Date.now();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down();
  for (let i = 0; i < 60; i++) { await page.mouse.move(hb.x + hb.width / 2 + i * 3, hb.y + hb.height / 2 + i * 2); }
  await page.mouse.up();
  const wall = Date.now() - t0;
  if (cdp) {
    const { profile } = await cdp.send("Profiler.stop"); const self = new Map(), dt = profile.timeDeltas, byId = new Map(profile.nodes.map((n) => [n.id, n]));
    profile.samples.forEach((id, i) => { const n = byId.get(id), k = n.callFrame.functionName + ":" + n.callFrame.lineNumber; self.set(k, (self.get(k) || 0) + (dt[i] || 0)); });
    console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => (v / 1000).toFixed(0) + " ms  " + k).join("\n"));
  }
  const ft = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__ft; });
  const per = wall / 60;
  console.log("events per tube 100000, tubes " + files.length);
  console.log("drag: 60 moves in " + wall + " ms (" + per.toFixed(1) + " ms per move incl. input dispatch)");
  console.log("rAF intervals ms: median " + pct(ft, 0.5).toFixed(1) + ", p95 " + pct(ft, 0.95).toFixed(1) + ", max " + Math.max(...ft).toFixed(1) + " (n=" + ft.length + ")");
  void frames;
} finally { await browser.close(); server.close(); }
if (errors.length) { console.error("Console errors:\n" + errors.join("\n")); process.exit(1); }
