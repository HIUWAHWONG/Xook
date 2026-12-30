/**
 * Known answers, checked through the real interface.
 *
 * The smoke test proves a page runs; this proves it is right. Each expected value was worked out
 * independently — from Biopython, from SciPy, or by hand — never by reading what the tool
 * currently prints, which would only freeze a mistake in place.
 *
 *   npm run values          (needs: npx playwright install chromium)
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".xml": "application/xml", ".webmanifest": "application/manifest+json" };

const serve = () => new Promise((resolve) => {
  const server = createServer(async (req, res) => {
    try {
      const path = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
      const body = await readFile(join(ROOT, path === "/" ? "index.html" : path));
      res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
      res.end(body);
    } catch { res.writeHead(404); res.end("not found"); }
  });
  server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
});

let chromium;
try { ({ chromium } = await import("playwright")); }
catch { console.log("Playwright is not installed — skipping the value checks."); process.exit(0); }

const { server, port } = await serve();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
const failures = [];
const checked = [];

const near = (name, got, want, tol) => {
  checked.push(name);
  if (!(Math.abs(got - want) <= tol)) failures.push(`${name}: got ${got}, expected ${want} ±${tol}`);
};
// Superscript exponents in units (M\u22121) carry a real minus sign; drop them so only the value is read.
const num = (s) => parseFloat(String(s).replace(/\u2212[\d.]+/g, "").replace(/[^\d.eE+-]/g, ""));

/** Read a tool's result tiles as { label: value }. */
const tiles = (page, sel) => page.$$eval(sel, (els) => Object.fromEntries(els.map((el) => {
  const parts = el.innerText.split("\n").map((s) => s.trim()).filter(Boolean);
  return [parts[parts.length - 1], parts[0]];
})));

// ---------------------------------------------------------------- protein MW, pI, extinction
// Hen lysozyme (P00698 mature chain). Biopython 1.85:
//   ProteinAnalysis(seq).molecular_weight()          -> 14313.004
//   ProteinAnalysis(seq).isoelectric_point()         -> 9.32
//   ProteinAnalysis(seq).molar_extinction_coefficient() -> (37470, 37970)
{
  const seq = "KVFGRCELAAAMKRHGLDNYRGYSLGNWVCAAKFESNFNTQATNRNTDGSTDYGILQINSRWWCNDGRTPGSRNLCNIPCSALLSSDITASVNCAKKIVSDGNGMNAWVAWRNRCKGTDVQAWIRGCRL";
  const page = await ctx.newPage();
  await page.goto(`${base}/protein-mw-calculator.html`, { waitUntil: "networkidle" });
  await page.fill("textarea", seq);
  await page.waitForTimeout(250);
  const t = await tiles(page, ".tk-box");
  near("protein MW (Da)", num(t["Molecular Weight"].match(/\(([\d.]+)/)[1]), 14313.004, 0.05);
  near("protein pI", num(t["Theoretical pI"]), 9.32, 0.01);
  near("protein ε reduced", num(t["Extinction Coeff. (Reduced)"]), 37470, 0);
  near("protein ε cystines", num(t["Extinction Coeff. (Cystines)"]), 37970, 0);
  near("protein length", num(t.Length), seq.length, 0);
  await page.close();
}

// ---------------------------------------------------------------- qPCR, the Livak method
// Control target 25.10/25.22/25.18, reference 18.05/18.11/18.02;
// treated target 21.30/21.42/21.25, reference 18.10/18.08/18.15. By hand:
//   ΔCt control = 25.1667 - 18.0600 = 7.1067
//   ΔCt treated = 21.3233 - 18.1100 = 3.2133
//   ΔΔCt = -3.8933;  2^3.8933 = 14.86
{
  const page = await ctx.newPage();
  await page.goto(`${base}/qpcr-calculator.html`, { waitUntil: "networkidle" });
  // Addressed by name rather than by position: a field that moves in the layout should not
  // silently start feeding the wrong number into a figure this test is here to protect.
  await page.locator(\'input[name="ct-control-target"]\').evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); }, "25.10, 25.22, 25.18");
  await page.locator(\'input[name="ct-control-reference"]\').evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); }, "18.05, 18.11, 18.02");
  await page.locator(\'input[name="ct-treated-target"]\').evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); }, "21.30, 21.42, 21.25");
  await page.locator(\'input[name="ct-treated-reference"]\').evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); }, "18.10, 18.08, 18.15");
  await page.waitForTimeout(250);
  const t = await tiles(page, ".tk-box");
  near("qPCR control ΔCt", num(t["Control ΔCt"]), 7.1067, 0.005);
  near("qPCR treated ΔCt", num(t["Treatment ΔCt"]), 3.2133, 0.005);
  near("qPCR ΔΔCt", num(t["ΔΔCt"]), -3.8933, 0.005);
  near("qPCR fold change", num(t["Relative Fold Change"]), 14.86, 0.02);
  // Amplification efficiency from a standard curve slope: E = (10^(-1/slope) - 1) x 100.
  // slope -3.32 -> 100.07%; slope -3.58 -> 90.3%
  await page.fill('input[name="curve-slope"]', "-3.32");
  await page.waitForTimeout(200);
  const eff = await page.innerText(".qpcr-curve-out");
  near("qPCR efficiency at slope -3.32 (%)", num((eff.match(/([\d.]+)\s*%/) || [])[1]), 100.07, 0.3);
  await page.close();
}

await browser.close();
server.close();

if (failures.length) {
  console.error(`\n${failures.length} value(s) wrong:\n` + failures.map((f) => "  - " + f).join("\n") + "\n");
  process.exit(1);
}
console.log(`Values checked against Biopython and hand calculation: ${checked.length} figures, all correct.`);
