// Regenerates the brand assets from one geometry: favicon.svg, icons/og-image.svg and the PNGs in icons/.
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

// Inline header mark (30px tile, white with a hairline, tight padding). Colours come from the .bm-* classes in css/app.css so one string serves both themes.
// Glyph scale 20/256 maps the 128..384 span onto 6..26 of the 32 box.
export function inlineMark() {
  return `<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true" focusable="false"><defs><linearGradient id="bmg" gradientUnits="userSpaceOnUse" x1="6" y1="0" x2="26" y2="0"><stop class="bm-a" offset="0" stop-color="${LIGHT.a}"/><stop class="bm-b" offset="1" stop-color="${LIGHT.b}"/></linearGradient></defs><rect class="bm-bg" x=".5" y=".5" width="31" height="31" rx="7.5" fill="${LIGHT.bg}" stroke="${LIGHT.border}"/><g transform="translate(-4 -4) scale(.078125)">${glyph("bmg")}</g></svg>`;
}

// A standalone square asset: full-bleed light background, glyph centred and scaled so its farthest point sits `fill` of half the side from the centre.
function squareSvg(size, fill) {
  const s = (size / 2) * fill / GLYPH_BOX.reach;
  const tx = size / 2 - GLYPH_BOX.cx * s, ty = size / 2 - GLYPH_BOX.cy * s;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>${grad("g", LIGHT)}</defs><rect width="${size}" height="${size}" fill="${LIGHT.bg}"/><g transform="translate(${tx} ${ty}) scale(${s})">${glyph("g")}</g></svg>`;
}

// Deterministic pseudo-random numbers, so the banner is the same on every run.
function rng(seed) { let t = seed; return () => { t = (t + 0x6D2B79F5) | 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }

// One sine segment between phases t0 and t1 as a cubic Bezier (Hermite control points from the exact derivative).
function sineSeg(x0, period, yc, amp, sign, t0, t1) {
  const k = period / (2 * Math.PI), dt = t1 - t0;
  const X = (t) => x0 + t * k, Y = (t) => yc + sign * amp * Math.sin(t);
  const f = (n) => n.toFixed(2);
  return `M${f(X(t0))} ${f(Y(t0))}C${f(X(t0) + (k * dt) / 3)} ${f(Y(t0) + sign * amp * Math.cos(t0) * dt / 3)} ${f(X(t1) - (k * dt) / 3)} ${f(Y(t1) - sign * amp * Math.cos(t1) * dt / 3)} ${f(X(t1))} ${f(Y(t1))}`;
}

export function ogSvg() {
  const rand = rng(8), gauss = () => (rand() + rand() + rand() + rand() - 2) * 1.2;
  // Right zone: coordinate grid, then translucent UMAP-like clusters (soft density halo + dense core + scattered cells).
  const gx0 = 680, gx1 = 1140, gy0 = 70, gy1 = 400;
  let grid = "";
  for (let x = gx0; x <= gx1; x += 46) grid += `M${x} ${gy0}V${gy1}`;
  for (let y = gy0; y <= gy1; y += 33) grid += `M${gx0} ${y}H${gx1}`;
  const clusters = [[765, 175, 44, 32, 0], [915, 135, 38, 28, 1], [1035, 225, 42, 34, 0], [860, 300, 40, 28, 1], [985, 340, 30, 22, 0]];
  let halos = "", dots = "";
  clusters.forEach(([cx, cy, sx, sy, alt], k) => {
    halos += `<ellipse cx="${cx}" cy="${cy}" rx="${sx * 2.1}" ry="${sy * 2.1}" fill="url(#h${alt})"/>`;
    for (let i = 0; i < 70; i++) {
      const x = cx + gauss() * sx, y = cy + gauss() * sy;
      const d = Math.hypot((x - cx) / sx, (y - cy) / sy); // density falls off from the core
      const r = 2.2 + rand() * 1.8, o = Math.max(0.12, 0.5 - d * 0.14 + rand() * 0.12);
      dots += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" opacity="${o.toFixed(2)}"/>`;
    }
  });
  // DNA: two cubic-Bezier sine strands, front/back halves drawn at different opacity, rungs fade with depth.
  const x0 = 680, x1 = 1140, yc = 500, amp = 40, period = 115;
  const tEnd = ((x1 - x0) / period) * 2 * Math.PI, step = Math.PI / 2;
  let strands = "";
  for (let t = 0, i = 0; t < tEnd - 1e-6; t += step, i++) {
    const t1 = Math.min(t + step, tEnd), front = Math.sin(t + step / 2) > 0;
    strands += `<path d="${sineSeg(x0, period, yc, amp, 1, t, t1)}" stroke-opacity="${front ? 1 : 0.35}"/>`;
    strands += `<path d="${sineSeg(x0, period, yc, amp, -1, t, t1)}" stroke-opacity="${front ? 0.35 : 1}"/>`;
  }
  let rungs = "";
  for (let x = x0 + 10; x <= x1 - 10; x += 11.5) {
    const d = amp * Math.sin(((x - x0) / period) * 2 * Math.PI), a = (0.15 + 0.6 * Math.abs(d) / amp).toFixed(2);
    rungs += `<path d="M${x} ${(yc + d).toFixed(1)}V${(yc - d).toFixed(1)}" stroke-opacity="${a}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <!-- Social preview card. Generated by scripts/render-brand.mjs: edit that script, not this file. -->
  <defs>${grad("g", LIGHT)}<linearGradient id="gw" gradientUnits="userSpaceOnUse" x1="${x0}" y1="0" x2="${x1}" y2="0"><stop offset="0" stop-color="${LIGHT.a}"/><stop offset="1" stop-color="${LIGHT.b}"/></linearGradient>
  <radialGradient id="h0"><stop offset="0" stop-color="${LIGHT.b}" stop-opacity=".22"/><stop offset="1" stop-color="${LIGHT.b}" stop-opacity="0"/></radialGradient>
  <radialGradient id="h1"><stop offset="0" stop-color="${LIGHT.a}" stop-opacity=".2"/><stop offset="1" stop-color="${LIGHT.a}" stop-opacity="0"/></radialGradient></defs>
  <rect width="1200" height="630" fill="#FFFFFF"/>
  <line x1="640" y1="80" x2="640" y2="550" stroke="${LIGHT.border}" stroke-width="1"/>
  <g transform="translate(80 92) scale(0.140625)"><rect x="5" y="5" width="502" height="502" rx="118" fill="${LIGHT.bg}" stroke="${LIGHT.border}" stroke-width="10"/>${glyphTight("g")}</g>
  <g font-family="Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif" fill="#0F172A">
    <text x="80" y="330" font-size="112" font-weight="700" letter-spacing="-4">Xook</text>
    <text x="84" y="394" font-size="28" font-weight="400" fill="#475569">Free, private tools for the lab bench</text>
    <text x="84" y="446" font-size="24" font-weight="500" fill="${LIGHT.a}">Runs in your browser &#183; Nothing is uploaded</text>
    <text x="84" y="560" font-size="22" font-weight="400" fill="#64748B">xook.uk</text>
  </g>
  <path d="${grid}" stroke="#F1F5F9" stroke-width="1" fill="none"/>
  <path d="M${gx0} ${gy1}H${gx1}M${gx0} ${gy0}V${gy1}" stroke="${LIGHT.border}" stroke-width="1.5" fill="none"/>
  ${halos}
  <g fill="url(#gw)">${dots}</g>
  <g fill="none" stroke="url(#gw)" stroke-width="3" stroke-linecap="round">${strands}</g>
  <g fill="none" stroke="${LIGHT.a}" stroke-width="2" stroke-linecap="round">${rungs}</g>
</svg>
`;
}

async function main() {
  fs.writeFileSync(path.join(ROOT, "favicon.svg"), faviconSvg());
  fs.writeFileSync(path.join(ROOT, "icons/og-image.svg"), ogSvg());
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
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(`<body style="margin:0">${ogSvg()}</body>`);
  await page.screenshot({ path: path.join(ROOT, "icons/og-image.png") });
  await browser.close();
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
