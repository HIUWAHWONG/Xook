/* Blot panel geometry: pure functions with no DOM, so the crop, splice and layout arithmetic can be
   tested in Node. Crops are in source-image pixels; everything drawn is derived from them. */
(function (root) {
  "use strict";
  const LK = (root.LK = root.LK || {});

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

  LK.blotGeo = { clampCrop, linearLut, applyLinear, parseLabels, parseMarkers, markersInCrop, parseSplices,
    spliceX, laneCentres, panelLayout, isUpsampled, sourceLayout, describeStrip, demoBlot };
})(typeof globalThis !== "undefined" ? globalThis : this);
