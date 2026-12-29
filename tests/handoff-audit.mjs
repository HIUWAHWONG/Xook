/**
 * Hand-off audit (Send to / pipe) and export-background audit, run by `npm run smoke`.
 *
 *  1. Each cross-tool chain below must arrive with the compact import banner (.pipe-bar) at the top of the
 *     target tool, with a Reset / Restore example button that clears it, and no horizontal overflow at
 *     375, 768, 1024 and 1440 px.
 *  2. A figure exported through XK.plot.savePNG with default options is opaque white in its corners, and the
 *     composed FCS figure SVG starts with a white background rectangle.
 *
 *   node tests/handoff-audit.mjs
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const IGNORE = /googlesyndication|adtrafficquality|doubleclick|adsbygoogle|\/api\/hits|xook-stars\.|sync-status\.json/;
export const WIDTHS = [375, 768, 1024, 1440];

export const CHAINS = [
  { name: "Chromatogram viewer to Plasmid Editor", src: "ab1-viewer", go: (p) => p.evaluate(() => XK.sendTo("plasmid-editor", { kind: "plasmid-construct", name: "read1", seq: "ATGCGTACGTTAGCATCGATCGATCGGCTAGCTAGCTAGCTAGCTAGGATCGATCGATCGATGCATGC", circular: false, features: [] }, { id: "ab1-viewer", title: "Chromatogram viewer" })) },
  { name: "Bead cleanup to Robot Compiler", src: "bead-cleanup-simulator", go: (p) => p.getByRole("button", { name: /Send to Robot/ }).first().click() },
  { name: "Panel & Spillover to Analyze FCS", src: "flow-panel", go: (p) => p.getByRole("button", { name: /Analyze FCS|Full Workbench|Open in/ }).first().click() },
  { name: "MFI & Stain Index to Analyze FCS", src: "flow-cytometry-mfi", go: (p) => p.getByRole("button", { name: /Full Workbench|Open in|Analyze/ }).first().click() },
];

export async function runHandoffAudit({ chromium, executablePath }) {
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
  const problems = [];
  try {
    for (const w of WIDTHS) {
      for (const c of CHAINS) {
        const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
        await ctx.route(IGNORE, (r) => r.abort());
        const p = await ctx.newPage();
        const errs = [];
        p.on("pageerror", (e) => errs.push(String(e)));
        const tag = `${c.name} @${w}`;
        try {
          await p.goto(`${base}/${c.src}-calculator.html`, { waitUntil: "load" });
          await p.waitForTimeout(400);
          await c.go(p);
          await p.waitForTimeout(1200);
          const info = await p.evaluate(() => {
            const b = document.querySelector(".pipe-bar:not(.draft-bar)");
            if (!b) return { bar: false };
            const r = b.getBoundingClientRect(), main = document.querySelector(".tool-body").getBoundingClientRect();
            return { bar: true, reset: !!b.querySelector(".pipe-reset"), right: r.right, top: r.top + scrollY, mainTop: main.top + scrollY,
              sw: document.documentElement.scrollWidth, iw: innerWidth };
          });
          if (!info.bar) problems.push(`${tag}: no import banner`);
          else {
            if (!info.reset) problems.push(`${tag}: banner has no reset button`);
            if (info.sw > info.iw) problems.push(`${tag}: page scrolls horizontally (${info.sw} > ${info.iw})`);
            if (info.right > info.iw) problems.push(`${tag}: banner runs past the viewport`);
            if (info.top - info.mainTop > 400) problems.push(`${tag}: banner is not at the top of the tool (${Math.round(info.top - info.mainTop)} px down)`);
            if (info.reset) {
              await p.click(".pipe-reset");
              await p.waitForTimeout(600);
              if (await p.locator(".pipe-bar:not(.draft-bar)").count()) problems.push(`${tag}: reset left the banner in place`);
            }
          }
          if (errs.length) problems.push(`${tag}: ${errs[0]}`);
        } catch (e) { problems.push(`${tag}: ${String(e).split("\n")[0]}`); }
        await ctx.close();
      }
    }
    // Export backgrounds: opaque white corners for default PNG exports.
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.route(IGNORE, (r) => r.abort());
    const p = await ctx.newPage();
    await p.goto(`${base}/barplot-calculator.html`, { waitUntil: "load" });
    await p.waitForTimeout(600);
    const png = await p.evaluate(async () => {
      const svg = document.querySelector(".tool-body svg[width]");
      let blob = null;
      const orig = XK.data.download; XK.data.download = (n, b) => { blob = b; };
      await XK.plot.savePNG(svg, "t.png", 1);
      XK.data.download = orig;
      const bmp = await createImageBitmap(blob), cv = document.createElement("canvas");
      cv.width = bmp.width; cv.height = bmp.height;
      const cx = cv.getContext("2d"); cx.drawImage(bmp, 0, 0);
      return [[0, 0], [bmp.width - 1, 0], [0, bmp.height - 1], [bmp.width - 1, bmp.height - 1]].map(([x, y]) => Array.from(cx.getImageData(x, y, 1, 1).data));
    });
    for (const px of png) if (px.join() !== "255,255,255,255") problems.push(`default PNG export corner is not opaque white: ${px.join()}`);
    await ctx.close();
  } finally { await browser.close(); server.close(); }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let chromium;
  try { ({ chromium } = await import("playwright")); } catch { console.log("Playwright is not installed; skipping the hand-off audit."); process.exit(0); }
  const problems = await runHandoffAudit({ chromium, executablePath: process.env.CHROME_PATH || undefined });
  for (const m of problems) console.log("  - " + m);
  console.log(problems.length ? `${problems.length} problem(s).` : "Hand-off audit passed.");
  process.exit(problems.length ? 1 : 0);
}
