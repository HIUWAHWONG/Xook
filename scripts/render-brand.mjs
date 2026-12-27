// Regenerates the brand assets from one geometry: favicon.svg and the square PNGs in icons/.
// icons/og-image.png (the 1200x630 social cover) is a supplied artwork and is never generated or overwritten here.
//   npm i --no-save playwright   (only if it is not installed)   then   node scripts/render-brand.mjs
// The SVG is rasterised by Chromium (the Playwright browser), so no native image library is needed.
// The mark is a split geometric X: one continuous rounded chevron on the left, two separate rounded diagonal bars on the right (512 box geometry).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIGHT = { a: "#0044AA", b: "#0080E6", bg: "#FFFFFF", border: "#E2E8F0" };
const DARK = { a: "#3B82F6", b: "#38BDF8", bg: "#0B0F19", border: "#1E293B" };

// Glyph in a 512 x 512 box, measured from the supplied artwork (1024 px, halved): round strokes 50 wide.
// Chevron centre line (153.5,153.5) > (256,256) > (153.5,358.5) with round caps and a round join; right bars (358.5,153.5)-(308.5,203.5)
// and (308.5,308.5)-(358.5,358.5). The glyph spans 128..384 on both axes; the gap between chevron apex and bars is about 28.
const GLYPH_BOX = { cx: 256, cy: 256, reach: 170 }; // reach: farthest glyph point from the centre (cap centre 144.9 + half stroke 25)
function glyph(gradId) {
  return `<g fill="none" stroke="url(#${gradId})" stroke-width="50" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M153.5 153.5L256 256L153.5 358.5"/><path d="M358.5 153.5L308.5 203.5"/><path d="M308.5 308.5L358.5 358.5"/></g>`;
}
// The same glyph enlarged about the tile centre, for tiles that carry their own padding (favicon, banner emblem).
const glyphTight = (gradId) => `<g transform="translate(256 256) scale(1.22) translate(-256 -256)">${glyph(gradId)}</g>`;
const grad = (id, c) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="128" y1="0" x2="384" y2="0"><stop offset="0" stop-color="${c.a}"/><stop offset="1" stop-color="${c.b}"/></linearGradient>`;

export function faviconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><title>Xook</title>
<style>
.bg{fill:${LIGHT.bg};stroke:${LIGHT.border}}.a{stop-color:${LIGHT.a}}.b{stop-color:${LIGHT.b}}
@media (prefers-color-scheme:dark){.bg{fill:${DARK.bg};stroke:${DARK.border}}.a{stop-color:${DARK.a}}.b{stop-color:${DARK.b}}}
</style>
<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="128" y1="0" x2="384" y2="0"><stop class="a" offset="0"/><stop class="b" offset="1"/></linearGradient></defs>
<rect class="bg" x="5" y="5" width="502" height="502" rx="118" stroke-width="10"/>
${glyphTight("g")}
</svg>
`;
}

// Inline header mark (40px tile, white with a hairline, tight padding). Colours come from the .bm-* classes in css/app.css so one string serves both themes.
// Glyph scale 20/256 maps the 128..384 span onto 6..26 of the 32 box.
export function inlineMark() {
  return `<svg viewBox="0 0 32 32" width="40" height="40" aria-hidden="true" focusable="false"><defs><linearGradient id="bmg" gradientUnits="userSpaceOnUse" x1="6" y1="0" x2="26" y2="0"><stop class="bm-a" offset="0" stop-color="${LIGHT.a}"/><stop class="bm-b" offset="1" stop-color="${LIGHT.b}"/></linearGradient></defs><rect class="bm-bg" x=".5" y=".5" width="31" height="31" rx="7.5" fill="${LIGHT.bg}" stroke="${LIGHT.border}"/><g transform="translate(-4 -2.4) scale(.078125)">${glyph("bmg")}</g></svg>`;
}

// A standalone square asset: full-bleed light background, glyph centred and scaled so its farthest point sits `fill` of half the side from the centre.
function squareSvg(size, fill) {
  const s = (size / 2) * fill / GLYPH_BOX.reach;
  const tx = size / 2 - GLYPH_BOX.cx * s, ty = size / 2 - GLYPH_BOX.cy * s;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>${grad("g", LIGHT)}</defs><rect width="${size}" height="${size}" fill="${LIGHT.bg}"/><g transform="translate(${tx} ${ty}) scale(${s})">${glyph("g")}</g></svg>`;
}

async function main() {
  fs.writeFileSync(path.join(ROOT, "favicon.svg"), faviconSvg());
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const jobs = [
    ["icons/apple-touch-icon.png", 180, squareSvg(180, 0.7)],
    ["icons/icon-192.png", 192, squareSvg(192, 0.7)],
    ["icons/icon-512.png", 512, squareSvg(512, 0.7)],
    // Maskable: every glyph point stays inside the central 80% circle (radius 0.4 of the side); fill 0.74 puts the farthest point at 0.37.
    ["icons/icon-maskable-512.png", 512, squareSvg(512, 0.74)],
  ];
  for (const [file, size, svg] of jobs) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<body style="margin:0;background:#fff">${svg}</body>`);
    await page.screenshot({ path: path.join(ROOT, file), omitBackground: false });
    await page.close();
  }
  await browser.close();
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
