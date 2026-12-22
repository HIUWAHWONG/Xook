/* Blot panel geometry: pure functions with no DOM, so the crop, splice and layout arithmetic can be
   tested in Node. Crops are in source-image pixels; everything drawn is derived from them. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  /** Keep a crop rectangle inside a W x H image, in whole pixels, at least 1 x 1. */
  function clampCrop(c, W, H) {
    W = Math.max(1, Math.round(W)); H = Math.max(1, Math.round(H));
    const num = (v, d) => (isFinite(Number(v)) ? Number(v) : d);
    let w = Math.min(W, Math.max(1, Math.round(num(c && c.w, W))));
    let h = Math.min(H, Math.max(1, Math.round(num(c && c.h, H))));
    const x = Math.min(W - w, Math.max(0, Math.round(num(c && c.x, 0))));
    const y = Math.min(H - h, Math.max(0, Math.round(num(c && c.y, 0))));
    return { x, y, w, h };
  }

  /**
   * One whole-image linear adjustment: out = contrast x (in - 128) + 128 + brightness, clamped to 8 bit.
   * It is the same two numbers for every pixel, which is what journals allow; no local or non-linear
   * (gamma, curves) step exists here on purpose.
   */
  function linearLut(brightness, contrast) {
    const b = isFinite(brightness) ? brightness : 0, c = isFinite(contrast) ? contrast : 1;
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) lut[v] = Math.round(c * (v - 128) + 128 + b);
    return lut;
  }
  const applyLinear = (v, brightness, contrast) => linearLut(brightness, contrast)[Math.max(0, Math.min(255, Math.round(v)))];

  /** "Ctrl, KD-1; KD-2 +Drug" is not split on spaces: commas, semicolons and new lines only. */
  function parseLabels(text) {
    return String(text || "").split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
  }

  /** Marker text "250@40, 100@120" = kDa@y pixel in the SOURCE image. Sorted top to bottom. */
  function parseMarkers(text) {
    const out = [];
    for (const part of String(text || "").split(/[,;\n]+/)) {
      const m = part.trim().match(/^([\d.]+)\s*(?:kDa)?\s*[@:]\s*(-?[\d.]+)$/i);
      if (!m) continue;
      const kda = Number(m[1]), y = Number(m[2]);
      if (kda > 0 && isFinite(y)) out.push({ kda, y });
    }
    return out.sort((a, b) => a.y - b.y);
  }

  /** Markers that fall inside the crop, as a fraction (0 top, 1 bottom) of the crop's height. */
  function markersInCrop(markers, crop) {
    return markers.filter((m) => m.y >= crop.y && m.y <= crop.y + crop.h)
      .map((m) => ({ kda: m.kda, fy: (m.y - crop.y) / crop.h }));
  }

  /** "2, 4" = a splice after lane 2 and after lane 4. Only boundaries between two lanes count. */
  function parseSplices(text, laneCount) {
    const set = new Set();
    for (const t of String(text || "").split(/[\s,;]+/)) {
      const k = Number(t);
      if (Number.isInteger(k) && k >= 1 && k <= laneCount - 1) set.add(k);
    }
    return [...set].sort((a, b) => a - b);
  }

  /** X of the divider after lane k, when n lanes share a strip of width w that starts at x0. */
  const spliceX = (k, n, w, x0) => (x0 || 0) + (k / n) * w;
  /** Centres of n equal lanes across a strip of width w starting at x0. */
  const laneCentres = (n, w, x0) => Array.from({ length: n }, (_, i) => (x0 || 0) + ((i + 0.5) / n) * w);

  /**
   * The composed panel. Every strip is as wide as the lanes it carries and keeps the aspect ratio of
   * its crop, so no band is stretched. strips: [{cw, ch}].
   * opts: laneCount, laneW (px per lane), left, top, right, bottom, gap.
   */
  function panelLayout(strips, opts) {
    const o = Object.assign({ laneCount: 4, laneW: 40, left: 110, top: 38, right: 14, bottom: 10, gap: 12 }, opts);
    const stripW = o.laneCount * o.laneW;
    let y = o.top;
    const items = strips.map((s) => {
      const h = Math.max(4, Math.round((stripW * s.ch) / s.cw));
      const it = { x: o.left, y, w: stripW, h };
      y += h + o.gap;
      return it;
    });
    return { width: o.left + stripW + o.right, height: (strips.length ? y - o.gap : o.top) + o.bottom,
      stripW, items, laneW: o.laneW, left: o.left, top: o.top };
  }

  /** Whether a strip had to be enlarged to fill the lanes when exported at `scale` (3 = 300 dpi). */
  const isUpsampled = (cropW, stripW, scale) => cropW < stripW * (scale || 3);

  /**
   * The supplementary sheet: each un-cropped source drawn once, no larger than maxW, one under another.
   * sources: [{W, H}]. Returns the canvas size and where each image goes.
   */
  function sourceLayout(sources, opts) {
    const o = Object.assign({ maxW: 1200, left: 64, right: 16, head: 26, gap: 18 }, opts);
    let y = 8;
    const items = sources.map((s) => {
      const k = Math.min(1, o.maxW / s.W);
      const it = { scale: k, x: o.left, y: y + o.head, w: Math.round(s.W * k), h: Math.round(s.H * k), headY: y };
      y += o.head + it.h + o.gap;
      return it;
    });
    const widest = items.reduce((m, it) => Math.max(m, it.w), 0);
    return { width: o.left + widest + o.right, height: y, items };
  }

  /** The line kept for the lab notebook or a legend: size, crop and the whole-image linear numbers. */
  function describeStrip(name, W, H, crop, brightness, contrast) {
    const sign = brightness >= 0 ? "+" : "-";
    return name + ": source " + W + "x" + H + " px; crop x=" + crop.x + ", y=" + crop.y + ", w=" + crop.w + ", h=" + crop.h
      + "; whole-image linear brightness " + sign + Math.abs(brightness) + ", contrast x" + Number(contrast).toFixed(2);
  }

  /** Small deterministic generator, so the worked example is the same picture every time. */
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * A made-up film-like blot: light background, dark bands, one ladder lane then the sample lanes.
   * opts: w, h, amps (band strength 0..1 per sample lane), bandY, bandH, ladder: [{kda, y}], seed.
   * Returns {w, h, gray (w*h, 0-255), markers, crop} where crop frames the sample lanes.
   */
  function demoBlot(opts) {
    const o = Object.assign({ w: 360, h: 200, amps: [0.8, 0.35, 0.3, 0.95], bandY: 100, bandH: 9, ladder: [], seed: 1 }, opts);
    const { w, h } = o, rand = rng(o.seed), gray = new Uint8ClampedArray(w * h);
    const lanes = o.amps.length + 1, laneW = w / lanes;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let dark = 0;
        const lane = Math.floor(x / laneW), dx = (x - (lane + 0.5) * laneW) / (laneW * 0.34);
        const flat = Math.exp(-Math.pow(Math.abs(dx), 4));
        if (lane === 0) {
          for (const m of o.ladder) dark += 0.55 * flat * Math.exp(-Math.pow((y - m.y) / 1.6, 2));
        } else {
          dark += o.amps[lane - 1] * flat * Math.exp(-Math.pow((y - o.bandY) / o.bandH, 2));
          dark += 0.08 * flat * Math.exp(-Math.pow((y - o.bandY * 0.55) / (o.bandH * 1.4), 2));   // a faint non-specific band
        }
        const bg = 232 - 10 * (y / h) + (rand() - 0.5) * 6;
        gray[y * w + x] = Math.round(Math.max(0, Math.min(255, bg * (1 - Math.min(0.95, dark)))));
      }
    }
    const x0 = Math.round(laneW);
    return { w, h, gray, markers: o.ladder.slice(), crop: { x: x0, y: Math.round(o.bandY - o.bandH * 4), w: w - x0, h: Math.round(o.bandH * 8) } };
  }

  // ---------- compliance pair: a physically sized panel and an annotated raw sheet ----------
  const MM_PER_PT = 25.4 / 72, PX_PER_MM = 96 / 25.4;
  const xmlEsc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const n3 = (v) => String(+Number(v).toFixed(3));
  /** Rough text width in mm when no measuring function is given (about 0.55 em per character). */
  const roughMm = (text, pt) => String(text).length * pt * MM_PER_PT * 0.55;
  const imageTag = (x, y, w, h, href) => '<image x="' + n3(x) + '" y="' + n3(y) + '" width="' + n3(w) + '" height="' + n3(h)
    + '" preserveAspectRatio="none" href="' + xmlEsc(href) + '" xlink:href="' + xmlEsc(href) + '"/>';

  /**
   * The clean panel as SVG text, laid out in millimetres at a journal preset's type sizes: lane
   * headers, kDa markers aligned to the strips, strip names, splice dividers and a panel badge
   * (a, b, ... or A, B, ... as the preset sets it). Text is live <text>. opts: preset (a figui
   * journal preset), widthMm, strips [{name, cw, ch, markers: [{kda, fy}], splices: [k], href}],
   * lanes, spliceStyle ("dash" | "white"), letter, measure(text, pt, weight) in mm, px (true: width and
   * height in CSS pixels for rasterising, else in mm). Returns {svg, widthMm, heightMm}.
   */
  function panelSVG(opts) {
    const o = Object.assign({ widthMm: 89, strips: [], lanes: [], spliceStyle: "dash", letter: "a" }, opts);
    const pr = Object.assign({ label_pt: 7, tick_pt: 6, stroke_pt: 0.75, panel_pt: 8, panel_case: "lower", font: "Arial, Helvetica, sans-serif" }, o.preset);
    const meas = o.measure || ((t, pt) => roughMm(t, pt));
    const lblMm = pr.label_pt * MM_PER_PT, tickMm = pr.tick_pt * MM_PER_PT, sw = pr.stroke_pt * MM_PER_PT, tick = 1.1;
    const n = Math.max(1, o.lanes.length);
    const letter = o.letter ? (pr.panel_case === "upper" ? String(o.letter).toUpperCase() : String(o.letter).toLowerCase()) : "";
    const nameW = Math.max(0, ...o.strips.map((s) => meas(s.name || "", pr.label_pt, "normal")));
    const kdaW = Math.max(meas("250", pr.tick_pt, "normal"), ...o.strips.map((s) => Math.max(0, ...s.markers.map((m) => meas(String(m.kda), pr.tick_pt, "normal")))));
    const left = 0.8 + nameW + 1.2 + kdaW + 0.8 + tick;
    const imgW = Math.max(10, o.widthMm - left - 1.5), laneW = imgW / n;
    const longest = Math.max(0, ...o.lanes.map((l) => meas(l, pr.label_pt, "normal")));
    const rotate = longest > laneW - 0.8;
    const badgeH = letter ? pr.panel_pt * MM_PER_PT : 0;
    const head = Math.max(badgeH + 0.8, rotate ? longest * 0.7071 + lblMm * 0.7071 + 1.2 : lblMm + 1.4) + 0.4;
    const out = [], font = ' font-family="' + xmlEsc(pr.font) + '" fill="#111111"';
    let y = head;
    if (letter) out.push('<text x="0.3" y="' + n3(badgeH * 0.92) + '" font-size="' + n3(badgeH) + '" font-weight="700"' + font + ">" + xmlEsc(letter) + "</text>");
    o.lanes.forEach((l, i) => {
      const cx = left + (i + 0.5) * laneW, by = head - 0.6;
      out.push(rotate
        ? '<text x="' + n3(cx) + '" y="' + n3(by) + '" font-size="' + n3(lblMm) + '" text-anchor="start" transform="rotate(-45 ' + n3(cx) + " " + n3(by) + ')"' + font + ">" + xmlEsc(l) + "</text>"
        : '<text x="' + n3(cx) + '" y="' + n3(by) + '" font-size="' + n3(lblMm) + '" text-anchor="middle"' + font + ">" + xmlEsc(l) + "</text>");
    });
    o.strips.forEach((s, idx) => {
      const h = imgW * s.ch / s.cw;
      out.push(imageTag(left, y, imgW, h, s.href));
      out.push('<rect x="' + n3(left) + '" y="' + n3(y) + '" width="' + n3(imgW) + '" height="' + n3(h) + '" fill="none" stroke="#111111" stroke-width="' + n3(sw) + '"/>');
      out.push('<text x="' + n3(left - tick - 0.6 - kdaW - 1.2) + '" y="' + n3(y + h / 2 + tickMm * 0.35) + '" font-size="' + n3(lblMm) + '" text-anchor="end"' + font + ">" + xmlEsc(s.name || "") + "</text>");
      if (s.markers.length) out.push('<text x="' + n3(left - tick - 0.6) + '" y="' + n3(y - 0.5) + '" font-size="' + n3(tickMm) + '" text-anchor="end"' + font + ">kDa</text>");
      let lastLabelY = -1e9;
      for (const m of s.markers) {
        const my = y + m.fy * h;
        out.push('<line x1="' + n3(left - tick) + '" x2="' + n3(left) + '" y1="' + n3(my) + '" y2="' + n3(my) + '" stroke="#111111" stroke-width="' + n3(sw) + '"/>');
        // A label that would touch the previous one is left off; its tick stays.
        if (my - lastLabelY < tickMm * 1.05) continue;
        lastLabelY = my;
        out.push('<text x="' + n3(left - tick - 0.6) + '" y="' + n3(my + tickMm * 0.35) + '" font-size="' + n3(tickMm) + '" text-anchor="end"' + font + ">" + xmlEsc(String(m.kda)) + "</text>");
      }
      for (const k of s.splices || []) {
        const x = spliceX(k, n, imgW, left);
        out.push(o.spliceStyle === "white"
          ? '<rect x="' + n3(x - 0.4) + '" y="' + n3(y - 0.1) + '" width="0.8" height="' + n3(h + 0.2) + '" fill="#ffffff"/>'
          : '<line x1="' + n3(x) + '" x2="' + n3(x) + '" y1="' + n3(y) + '" y2="' + n3(y + h) + '" stroke="#111111" stroke-width="' + n3(sw * 1.5) + '" stroke-dasharray="1,0.7"/>');
      }
      y += h + (idx < o.strips.length - 1 ? 2 : 0);
    });
    const widthMm = o.widthMm, heightMm = +(y + 1).toFixed(2);
    const wAttr = o.px ? n3(widthMm * PX_PER_MM) : widthMm + "mm", hAttr = o.px ? n3(heightMm * PX_PER_MM) : heightMm + "mm";
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + wAttr + '" height="' + hAttr + '" viewBox="0 0 ' + widthMm + " " + heightMm + '">'
      + '<rect width="' + widthMm + '" height="' + heightMm + '" fill="#ffffff"/>' + out.join("") + "</svg>";
    return { svg, widthMm, heightMm };
  }

  /** The red dashed box that marks a crop on the raw membrane: #D93025, 1.5 pt, dashes 4,3 (user unit = 1 pt). */
  const CROP_BOX = { color: "#D93025", widthPt: 1.5, dash: "4,3" };
  /**
   * The raw, un-cropped sheet as SVG text in points: every source image whole, a dashed red rectangle
   * on the exact cropped region, lane numbers over the crop and kDa ladder positions down the side.
   * opts: sheetWidthMm, strips [{name, file, W, H, crop, markers: [{kda, y}], splices, href}], lanes, labelPt,
   * tickPt, font, px (true: width/height in CSS pixels for rasterising, else in pt). Returns {svg, widthPt, heightPt}.
   */
  function complianceSheetSVG(opts) {
    const o = Object.assign({ sheetWidthMm: 120, strips: [], lanes: [], labelPt: 7, tickPt: 6, font: "Arial, Helvetica, sans-serif" }, opts);
    const W = o.sheetWidthMm / MM_PER_PT, m = 18, gutter = 34, left = m + gutter, imgW = W - left - m;
    const n = Math.max(1, o.lanes.length), font = ' font-family="' + xmlEsc(o.font) + '"';
    const out = [];
    let y = m;
    o.strips.forEach((s, i) => {
      const k = imgW / s.W, imgH = s.H * k, c = s.crop;
      out.push('<text x="' + n3(m) + '" y="' + n3(y + o.labelPt) + '" font-size="' + o.labelPt + '" font-weight="700" fill="#111111"' + font + ">"
        + xmlEsc("Raw un-cropped membrane " + (i + 1) + ": " + (s.name || "unnamed") + (s.file ? " (" + s.file + ")" : "")) + "</text>");
      out.push('<text x="' + n3(m) + '" y="' + n3(y + o.labelPt + o.tickPt + 2) + '" font-size="' + o.tickPt + '" fill="#555555"' + font + ">"
        + xmlEsc(s.W + " \u00d7 " + s.H + " px; red dashed box = cropped region (x=" + c.x + ", y=" + c.y + ", w=" + c.w + ", h=" + c.h + "); no image adjustment applied on this sheet") + "</text>");
      const top = y + o.labelPt + o.tickPt + 2 + 16;           // room for the lane numbers
      out.push(imageTag(left, top, imgW, imgH, s.href));
      out.push('<rect x="' + n3(left) + '" y="' + n3(top) + '" width="' + n3(imgW) + '" height="' + n3(imgH) + '" fill="none" stroke="#111111" stroke-width="0.5"/>');
      out.push('<text x="' + n3(left - 6) + '" y="' + n3(top - 2) + '" font-size="' + o.tickPt + '" text-anchor="end" fill="#111111"' + font + ">kDa</text>");
      for (const mk of s.markers) {
        const my = top + mk.y * k;
        if (my < top || my > top + imgH) continue;
        out.push('<line x1="' + n3(left - 4) + '" x2="' + n3(left) + '" y1="' + n3(my) + '" y2="' + n3(my) + '" stroke="#111111" stroke-width="0.5"/>');
        out.push('<text x="' + n3(left - 6) + '" y="' + n3(my + o.tickPt * 0.35) + '" font-size="' + o.tickPt + '" text-anchor="end" fill="#111111"' + font + ">" + xmlEsc(String(mk.kda)) + "</text>");
      }
      const cx0 = left + c.x * k, cy0 = top + c.y * k, cw = c.w * k, ch = c.h * k;
      laneCentres(n, cw, cx0).forEach((cx, j) => {
        if (!o.lanes[j]) return;
        out.push('<text x="' + n3(cx) + '" y="' + n3(top - 5) + '" font-size="' + o.labelPt + '" text-anchor="middle" fill="' + CROP_BOX.color + '"' + font + ">" + (j + 1) + "</text>");
        out.push('<line x1="' + n3(cx) + '" x2="' + n3(cx) + '" y1="' + n3(top - 3) + '" y2="' + n3(cy0) + '" stroke="' + CROP_BOX.color + '" stroke-width="0.4" stroke-dasharray="1,2"/>');
      });
      for (const j of s.splices || []) {
        const x = spliceX(j, n, cw, cx0);
        out.push('<line x1="' + n3(x) + '" x2="' + n3(x) + '" y1="' + n3(cy0) + '" y2="' + n3(cy0 + ch) + '" stroke="' + CROP_BOX.color + '" stroke-width="0.8" stroke-dasharray="1,2"/>');
      }
      out.push('<rect x="' + n3(cx0) + '" y="' + n3(cy0) + '" width="' + n3(cw) + '" height="' + n3(ch) + '" fill="none" stroke="' + CROP_BOX.color + '" stroke-width="' + CROP_BOX.widthPt + '" stroke-dasharray="' + CROP_BOX.dash + '"/>');
      y = top + imgH + m;
    });
    const H = y;
    const wAttr = o.px ? n3(W * 96 / 72) : n3(W) + "pt", hAttr = o.px ? n3(H * 96 / 72) : n3(H) + "pt";
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + wAttr + '" height="' + hAttr + '" viewBox="0 0 ' + n3(W) + " " + n3(H) + '">'
      + '<rect width="' + n3(W) + '" height="' + n3(H) + '" fill="#ffffff"/>' + out.join("") + "</svg>";
    return { svg, widthPt: W, heightPt: H, imageWidthPt: imgW };
  }

  // ---------- PNG resolution tag ----------
  let crcTable = null;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
    }
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  /** A PNG (Uint8Array) with a pHYs chunk that declares `dpi`, so a viewer or layout program reads 600 dpi, not 72. */
  function pngWithDpi(png, dpi) {
    const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    if (png.length < 33 || sig.some((b, i) => png[i] !== b)) return png;
    const ihdrEnd = 8 + 8 + 13 + 4;                         // signature, chunk header, IHDR data, CRC
    const ppm = Math.round(dpi / 0.0254);
    const chunk = new Uint8Array(4 + 4 + 9 + 4), dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9);
    chunk.set([0x70, 0x48, 0x59, 0x73], 4);                 // "pHYs"
    dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
    dv.setUint32(17, crc32(chunk.subarray(4, 17)));
    const out = new Uint8Array(png.length + chunk.length);
    out.set(png.subarray(0, ihdrEnd), 0); out.set(chunk, ihdrEnd); out.set(png.subarray(ihdrEnd), ihdrEnd + chunk.length);
    return out;
  }

  XK.blotGeo = { clampCrop, linearLut, applyLinear, parseLabels, parseMarkers, markersInCrop, parseSplices,
    spliceX, laneCentres, panelLayout, isUpsampled, sourceLayout, describeStrip, demoBlot, panelSVG, complianceSheetSVG, CROP_BOX, pngWithDpi, crc32 };
})(typeof globalThis !== "undefined" ? globalThis : this);
