/*
 * Xook - the numbers and schematic SVG builders behind the DNA ligation, restriction digest and PCR master mix workbenches.
 *
 * Pure functions: no DOM, so tests/cloning-workbench.test.js runs the same code in Node. The pictures are schematics:
 * fragment lengths, arcs and liquid heights follow the numbers, the tube and plasmid shapes themselves are not to scale.
 * Colours come from the wbd-* rules in css/app.css. The cut-site table is the one in js/lib/cloning.js (same offsets) plus
 * BsaI, and the gel positions come from XK.gelPhysics, so the mini gel agrees with the cloning simulator.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const BD = () => XK.benchDiagrams;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const n1 = (x) => (Math.round(x * 10) / 10).toString();
  const text = (x, y, s, cls, anchor) => '<text x="' + n1(x) + '" y="' + n1(y) + '" class="' + (cls || "") + '"' + (anchor ? ' text-anchor="' + anchor + '"' : "") + ">" + esc(s) + "</text>";
  const fmt = (x) => { if (!isFinite(x)) return "-"; const a = Math.abs(x); const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3; return String(Number(x.toFixed(d))); };
  const group = (n) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  // ------------------------------------------------------------------ ligation

  /** Average mass of one base pair of double-stranded DNA, g/mol. */
  const BP_MASS = 660;
  /** Picomoles of ds DNA: ng x 1e6 / (660 x bp) gives fmol. */
  const fmol = (ng, bp) => (ng * 1e6) / (BP_MASS * bp);

  /**
   * Insert mass for a vector : insert molar ratio of 1 : ratio.
   *   insert ng = ratio x vector ng x insert bp / vector bp
   * The recipe is a standard 10X-buffer T4 DNA ligase reaction: buffer is 1/10 of the volume, ligase 1/20 (0.5 uL per 10 uL), water fills.
   * vecConc / insConc (ng/uL) are optional; without them the DNA volumes are unknown and water cannot be filled in.
   */
  function ligationPlan(o) {
    const vl = o.vecLen, vm = o.vecNg, il = o.insLen, r = o.ratio, total = o.totalUl > 0 ? o.totalUl : 20;
    if (!(vl > 0) || !(il > 0)) throw new Error("A length has to be greater than zero: the ratio of the two lengths is what scales the insert.");
    if (!(vm > 0)) throw new Error("The vector mass has to be greater than zero.");
    if (!(r > 0)) throw new Error("The molar ratio has to be greater than zero.");
    const insNg = r * vm * il / vl;
    const plan = { vecNg: vm, insNg, vecFmol: fmol(vm, vl), insFmol: fmol(insNg, il), totalNg: vm + insNg, totalUl: total,
      bufferUl: total / 10, ligaseUl: total / 20, vecUl: NaN, insUl: NaN, waterUl: NaN };
    if (o.vecConc > 0) plan.vecUl = vm / o.vecConc;
    if (o.insConc > 0) plan.insUl = insNg / o.insConc;
    if (!isNaN(plan.vecUl) && !isNaN(plan.insUl)) plan.waterUl = total - plan.vecUl - plan.insUl - plan.bufferUl - plan.ligaseUl;
    return plan;
  }

  const dnaCol = "wbd-dna", insCol = "wbd-ins";
  /**
   * Linear vector + inserts -> circular recombinant. Inserts are drawn as many times as the ratio says (rounded, at most 8).
   * o: { vecLen, insLen, ratio, vecFmol, insFmol, vecNg, insNg }.
   */
  function ligation(o) {
    if (!(o.vecLen > 0) || !(o.insLen > 0) || !(o.ratio > 0)) return BD().empty("Enter the vector, the insert and the ratio to draw the ligation.");
    const W = 600, H = 210, n = Math.max(1, Math.min(8, Math.round(o.ratio))), more = Math.round(o.ratio) > 8;
    let s = '<svg viewBox="0 0 ' + W + " " + H + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Schematic of one linear vector and ' + n + ' insert fragments ligated into a circular plasmid">' + BD().arrowDefs;
    // Left: the linear vector, with its length and amount.
    const vx = 14, vw = 190, vy = 54;
    s += '<rect x="' + vx + '" y="' + vy + '" width="' + vw + '" height="16" rx="3" class="' + dnaCol + '"/>';
    s += text(vx + vw / 2, vy - 10, "Vector " + group(o.vecLen) + " bp", "wbd-t wbd-b", "middle");
    s += text(vx + vw / 2, vy + 34, fmol(o.vecNg, o.vecLen) >= 0 ? fmt(o.vecFmol) + " fmol (" + fmt(o.vecNg) + " ng)" : "", "wbd-s", "middle");
    // Inserts: widths follow the length ratio, clamped so a tiny insert stays visible, stacked in rows of up to 4.
    const iw = Math.max(18, Math.min(vw / 2, vw * o.insLen / o.vecLen)), gap = 8, perRow = Math.max(1, Math.min(4, Math.floor((vw + gap) / (iw + gap))));
    const iy0 = 112;
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / perRow), col = i % perRow;
      s += '<rect x="' + n1(vx + col * (iw + gap)) + '" y="' + (iy0 + row * 22) + '" width="' + n1(iw) + '" height="14" rx="3" class="' + insCol + '"/>';
    }
    const rows = Math.ceil(n / perRow);
    s += text(vx + vw / 2, iy0 - 8, (more ? "~" : "") + Math.round(o.ratio) + " x insert " + group(o.insLen) + " bp" + (more ? " (showing 8)" : ""), "wbd-t wbd-b", "middle");
    s += text(vx + vw / 2, iy0 + rows * 22 + 12, fmt(o.insFmol) + " fmol each (" + fmt(o.insNg) + " ng total)", "wbd-s", "middle");
    s += text(vx + vw / 2 + 98, vy + 12, "+", "wbd-t wbd-b", "middle");
    // Arrow and ligase label.
    s += '<path d="M236 100H340" class="wbd-arrow" marker-end="url(#wbd-ah)"/>' + text(288, 90, "T4 DNA ligase", "wbd-s", "middle") + text(288, 118, "vector : insert = 1 : " + fmt(o.ratio), "wbd-note", "middle");
    // Right: the circular product, arcs proportional to the two lengths (one insert per plasmid).
    const cx = 470, cy = 100, R = 52, total = o.vecLen + o.insLen, a0 = -Math.PI / 2, a1 = a0 + 2 * Math.PI * (o.vecLen / total);
    const pt = (a) => n1(cx + R * Math.cos(a)) + " " + n1(cy + R * Math.sin(a));
    const arc = (from, to) => "M" + pt(from) + "A" + R + " " + R + " 0 " + (to - from > Math.PI ? 1 : 0) + " 1 " + pt(to);
    s += '<path d="' + arc(a0, a1 - 0.0001) + '" class="wbd-ring wbd-ring-vec"/>';
    s += '<path d="' + arc(a1, a0 + 2 * Math.PI - 0.0001) + '" class="wbd-ring wbd-ring-ins"/>';
    s += text(cx, cy - 2, "1 vector +", "wbd-note", "middle") + text(cx, cy + 11, "1 insert", "wbd-note", "middle");
    s += text(cx, cy + R + 22, "Recombinant plasmid " + group(total) + " bp", "wbd-t wbd-b", "middle");
    s += text(W - 6, H - 6, "Schematic, not to scale: widths follow bp; inserts drawn = ratio, rounded.", "wbd-note", "end");
    return s + "</svg>";
  }

  // ------------------------------------------------------------------ restriction digest

  // [name, site, top-strand cut offset from the first base of the site]; the offsets match js/lib/cloning.js. BsaI cuts outside its site (N1 downstream; see cutsFor).
  const ENZYMES = [
    ["EcoRI", "GAATTC", 1], ["BamHI", "GGATCC", 1], ["HindIII", "AAGCTT", 1], ["XhoI", "CTCGAG", 1],
    ["NheI", "GCTAGC", 1], ["NotI", "GCGGCCGC", 2], ["XbaI", "TCTAGA", 1], ["SpeI", "ACTAGT", 1],
    ["SalI", "GTCGAC", 1], ["PstI", "CTGCAG", 5], ["KpnI", "GGTACC", 5], ["SacI", "GAGCTC", 5],
    ["NcoI", "CCATGG", 1], ["NdeI", "CATATG", 2], ["AgeI", "ACCGGT", 1], ["BsaI", "GGTCTC", 7],
  ];
  const ENZ = {};
  for (const e of ENZYMES) ENZ[e[0]] = { name: e[0], site: e[1], cut: e[2] };
  const rc = (s) => s.split("").reverse().map((c) => ({ A: "T", T: "A", C: "G", G: "C" }[c] || "N")).join("");

  /** Site starts (1-based) and top-strand cut positions (0-based index of the first base after the cut) for one enzyme. */
  function cutsFor(seq, circular, name) {
    const e = ENZ[name], n = seq.length;
    if (!e) return { name, site: "", sites: [], cuts: [] };
    const hay = circular ? seq + seq.slice(0, e.site.length - 1) : seq;
    const rev = rc(e.site), palin = rev === e.site;
    const sites = [], cuts = [];
    const scan = (motif, reverse) => {
      let i = hay.indexOf(motif);
      while (i !== -1 && i < n) {
        sites.push(i + 1);
        let c = reverse ? i - 5 : i + e.cut;      // only BsaI is non-palindromic here: its reverse site cuts 5 nt upstream on the top strand
        if (circular) c = ((c % n) + n) % n;
        if (circular || (c > 0 && c < n)) cuts.push(c);
        i = hay.indexOf(motif, i + 1);
      }
    };
    scan(e.site, false);
    if (!palin) scan(rev, true);
    sites.sort((a, b) => a - b); cuts.sort((a, b) => a - b);
    return { name, site: e.site, sites, cuts: cuts.filter((c, i) => i === 0 || c !== cuts[i - 1]) };
  }

  /** Fragments of a digest with one or two enzymes: [{ size, from, to }] (0-based cut coordinates), largest first, with mass % of the DNA. */
  function digest(seq, circular, names) {
    const n = seq.length;
    const per = names.filter(Boolean).map((nm) => cutsFor(seq, circular, nm));
    const cuts = [...new Set([].concat(...per.map((p) => p.cuts)))].sort((a, b) => a - b);
    let frags = [];
    if (!cuts.length) frags = [{ size: n, from: 0, to: n }];
    else if (circular) {
      if (cuts.length === 1) frags = [{ size: n, from: cuts[0], to: cuts[0] }];
      else cuts.forEach((c, i) => { const nx = cuts[(i + 1) % cuts.length]; frags.push({ size: i + 1 < cuts.length ? nx - c : n - c + cuts[0], from: c, to: nx }); });
    } else {
      const pts = [0, ...cuts, n];
      for (let i = 0; i + 1 < pts.length; i++) if (pts[i + 1] > pts[i]) frags.push({ size: pts[i + 1] - pts[i], from: pts[i], to: pts[i + 1] });
    }
    frags.forEach((f) => { f.pct = (100 * f.size) / n; });
    frags.sort((a, b) => b.size - a.size);
    return { length: n, circular, cuts, perEnzyme: per, fragments: frags };
  }

  /**
   * Reaction mix for a digest: 10X buffer is 1/10 of the volume, 1 uL of each enzyme (alert when the enzymes pass 10% of the
   * volume, since the glycerol they come in inhibits cutting), DNA volume from its concentration, water fills.
   */
  function digestMix(o) {
    const total = o.totalUl, enz = o.enzymes.filter(Boolean);
    if (!(total > 0)) throw new Error("The reaction volume has to be greater than zero.");
    if (!(o.ng > 0)) throw new Error("The DNA mass has to be greater than zero.");
    const alerts = [];
    const dnaUl = o.conc > 0 ? o.ng / o.conc : NaN;
    const bufferUl = total / 10, enzUl = enz.length;
    const fixed = (isNaN(dnaUl) ? 0 : dnaUl) + bufferUl + enzUl;
    const water = isNaN(dnaUl) ? NaN : total - fixed;
    const rows = [{ name: "Nuclease-free water", ul: water }];
    if (!isNaN(dnaUl)) rows.push({ name: "DNA (" + fmt(o.ng) + " ng)", ul: dnaUl });
    rows.push({ name: "10X reaction buffer", ul: bufferUl });
    enz.forEach((e) => rows.push({ name: e, ul: 1 }));
    if (!isNaN(dnaUl) && water < -1e-9) alerts.push("The DNA, buffer and enzymes add up to " + fmt(fixed) + " uL, more than the " + fmt(total) + " uL reaction. Use a more concentrated DNA stock or a larger reaction.");
    if (enzUl > 0.1 * total + 1e-9) alerts.push("Enzyme is " + fmt(100 * enzUl / total) + "% of the reaction; its glycerol should stay under about 5-10%. Use a larger volume or diluted enzyme.");
    return { rows, water, dnaUl, bufferUl, enzUl, totalUl: total, alerts };
  }

  /** The size window a gel percentage resolves, picking the percentage for the fragments (0.8 to 2%). */
  function gelPercent(sizes) {
    const lo = Math.min.apply(null, sizes), hi = Math.max.apply(null, sizes);
    if (lo < 250) return 2; if (lo < 500) return 1.5; if (hi > 8000) return 0.8; return 1;
  }

  const SZ_COL = "wbd-band";
  /**
   * A circular or linear map with the cut positions beside a mini agarose gel. d = digest(); o.lad = ladder key.
   * Band positions come from XK.gelPhysics (the same model as the gel simulator): schematic, not a prediction of millimetres.
   */
  function digestFigure(o) {
    const d = o.digest, G = XK.gelPhysics;
    if (!d || !(d.length > 0)) return BD().empty("Paste a sequence to draw the cut map and the gel.");
    const W = 600, H = 250, n = d.length;
    let s = '<svg viewBox="0 0 ' + W + " " + H + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Cut map of the ' + (d.circular ? "circular" : "linear") + ' DNA beside a simulated agarose gel">';
    // --- map (left)
    const label = (o.enzymes || []).filter(Boolean).join(" + ") || "uncut";
    if (d.circular) {
      const cx = 150, cy = 118, R = 70, ang = (p) => -Math.PI / 2 + 2 * Math.PI * (p / n);
      s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" class="wbd-ring wbd-ring-vec"/>';
      s += text(cx, cy - 2, "circular", "wbd-note", "middle") + text(cx, cy + 12, group(n) + " bp", "wbd-t wbd-b", "middle");
      const shown = d.cuts.slice(0, 12);
      shown.forEach((c, i) => {
        const a = ang(c), x1 = cx + (R - 7) * Math.cos(a), y1 = cy + (R - 7) * Math.sin(a), x2 = cx + (R + 9) * Math.cos(a), y2 = cy + (R + 9) * Math.sin(a);
        const lx = cx + (R + 15) * Math.cos(a), ly = cy + (R + 15) * Math.sin(a), right = Math.cos(a) >= 0;
        s += '<line x1="' + n1(x1) + '" y1="' + n1(y1) + '" x2="' + n1(x2) + '" y2="' + n1(y2) + '" class="wbd-cut"/>';
        s += text(lx + (right ? 2 : -2), ly + 3, String(c), "wbd-s", right ? "start" : "end");
      });
      if (d.cuts.length > 12) s += text(cx, cy + 28, "+" + (d.cuts.length - 12) + " more cuts", "wbd-note", "middle");
    } else {
      const x0 = 24, x1 = 270, y = 118;
      s += '<rect x="' + x0 + '" y="' + (y - 7) + '" width="' + (x1 - x0) + '" height="14" rx="3" class="wbd-dna"/>';
      s += text(x0, y + 32, "1", "wbd-note", "start") + text(x1, y + 32, group(n) + " bp", "wbd-note", "end");
      d.cuts.slice(0, 16).forEach((c, i) => {
        const x = x0 + (x1 - x0) * c / n, up = i % 2 === 0;
        s += '<line x1="' + n1(x) + '" y1="' + (y - 14) + '" x2="' + n1(x) + '" y2="' + (y + 14) + '" class="wbd-cut"/>';
        s += text(x, up ? y - 20 : y + 26, String(c), "wbd-s", "middle");
      });
      s += text((x0 + x1) / 2, y - 56, "linear", "wbd-note", "middle");
    }
    s += text(150, 224, label + (d.cuts.length ? ": " + d.cuts.length + " cut" + (d.cuts.length === 1 ? "" : "s") : ": no cut site"), "wbd-t wbd-b", "middle");
    // --- gel (right)
    const pct = o.percent || gelPercent(d.fragments.map((f) => f.size));
    const gx = 330, gy = 30, gw = 250, gh = 190, lanes = [{ name: "Ladder", ladder: true }, { name: "Digest" }];
    s += '<rect x="' + gx + '" y="' + gy + '" width="' + gw + '" height="' + gh + '" rx="4" class="wbd-gel"/>';
    s += text(gx, gy - 8, pct + "% agarose, schematic gel", "wbd-note", "start");
    const opts = { mode: "dna", percent: pct, volts: 100, minutes: 45 };
    const gelCm = G.GEL_CM.dna, front = Math.min(gelCm, G.frontCm(opts.volts, opts.minutes, "dna", pct));
    const ladder = G.LADDERS.dna[o.ladder || "1kb-plus"] || G.LADDERS.dna["1kb-plus"];
    const lad = G.lane(ladder.sizes, opts), smp = G.lane(d.fragments.map((f) => ({ size: f.size, amount: f.size })), opts);
    const Y = (cm) => gy + 14 + (cm / gelCm) * (gh - 22);
    const laneW = gw / 2, bandW = 54;
    lanes.forEach((ln, i) => {
      const lx = gx + i * laneW + laneW / 2;
      s += text(lx, gy + gh + 14, ln.name, "wbd-t", "middle");
      s += '<rect x="' + n1(lx - bandW / 2) + '" y="' + (gy + 5) + '" width="' + bandW + '" height="5" rx="1.5" class="wbd-well"/>';
      const bands = ln.ladder ? lad : smp;
      const strongest = Math.max(1, ...bands.map((b) => (ln.ladder ? 1 : b.amount || 0)));
      let lastY = -99;
      bands.slice().sort((a, b) => a.cm - b.cm).forEach((b) => {
        if (!b.onGel) return;
        const y = Y(b.cm), op = ln.ladder ? 0.55 : 0.35 + 0.65 * Math.sqrt((b.amount || 0) / strongest);
        s += '<rect x="' + n1(lx - bandW / 2) + '" y="' + n1(y - 1.5) + '" width="' + bandW + '" height="3" rx="1" class="' + SZ_COL + (ln.ladder ? " wbd-band-lad" : "") + '" opacity="' + n1(op) + '"/>';
        if (y - lastY > 9 && (!ln.ladder || ladder.bright.indexOf(b.size) >= 0 || b.size % 1000 === 0)) { s += text(lx + (ln.ladder ? -bandW / 2 - 4 : bandW / 2 + 4), y + 3, group(b.size), "wbd-note", ln.ladder ? "end" : "start"); lastY = y; }
      });
    });
    s += text(W - 6, H - 4, "Schematic, not to scale: real gels differ with run conditions and DNA topology.", "wbd-note", "end");
    return s + "</svg>";
  }

  // ------------------------------------------------------------------ PCR master mix

  const rank = (name) => /water/i.test(name) ? 0 : /dntp/i.test(name) ? 2 : /buffer|master\s*mix|ready\s*mix/i.test(name) ? 1 : /primer/i.test(name) ? 3 : /polymerase|taq|enzyme/i.test(name) ? 5 : 4;
  /** Rows in the order they go into the tube: water, buffer or ready mix, dNTPs, primers, anything else, polymerase last. Stable. */
  function pipettingOrder(rows) {
    return rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r.name) - rank(b.r.name) || a.i - b.i).map((x) => x.r);
  }

  /** Preset recipes per 25 uL: [name, uL]. Volumes scale with the reaction volume (the template does not). */
  const PRESETS = {
    mix2x: { label: "2X ready mix", rows: [["2X PCR master mix", 12.5], ["Forward primer (10 \u00b5M)", 1], ["Reverse primer (10 \u00b5M)", 1]] },
    taq: { label: "Taq, 10X buffer", rows: [["10X PCR buffer", 2.5], ["dNTP mix (10 mM each)", 0.5], ["Forward primer (10 \u00b5M)", 1.25], ["Reverse primer (10 \u00b5M)", 1.25], ["Taq DNA polymerase (5 U/\u00b5L)", 0.125]] },
    hifi: { label: "High-fidelity, 5X buffer", rows: [["5X reaction buffer", 5], ["dNTP mix (10 mM each)", 0.5], ["Forward primer (10 \u00b5M)", 1.25], ["Reverse primer (10 \u00b5M)", 1.25], ["High-fidelity polymerase", 0.25]] },
  };
  /** A preset's rows scaled to a reaction volume, rounded to 3 decimals. */
  function presetRows(key, rxn) {
    const p = PRESETS[key]; if (!p) return [];
    const k = rxn > 0 ? rxn / 25 : 1;
    return p.rows.map(([name, ul]) => [name, Math.round(ul * k * 1000) / 1000]);
  }

  /** Stacked tube + three-step cycle. o: { rows:[{name, perRxn}] in pipetting order incl. water, template, rxn, ta, bp }. */
  function pcrFigure(o) {
    const rxn = o.rxn;
    if (!(rxn > 0) || !o.rows || !o.rows.length) return BD().empty("Enter the reaction volume to draw the tube.");
    const W = 640, H = 230, top = 28, hh = 150, tw = 62, cx = 62, full = hh - 14;
    // Layers from the bottom: water first, so the top of the stack is the last thing added; the template goes on top.
    const layers = o.rows.map((r) => ({ name: r.name, v: r.perRxn })).concat(o.template > 0 ? [{ name: "Template", v: o.template }] : []).filter((l) => l.v > 0);
    const shades = ["wbd-l0", "wbd-l1", "wbd-l2", "wbd-l3", "wbd-l4", "wbd-l5"];
    const bands = layers.map((l, i) => ({ h: Math.max(2, full * l.v / rxn), cls: shades[i % shades.length] }));
    let s = '<svg viewBox="0 0 ' + W + " " + H + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Schematic of a PCR tube with reagent layers and a three-step thermal profile">' + BD().arrowDefs;
    s += BD().fill("wbd-pcr-c", cx, top, tw, hh, bands) + '<path d="' + BD().tubePath(cx, top, tw, hh) + '" class="wbd-tube"/>';
    s += '<path d="M' + (cx - tw / 2 - 5) + " " + top + "H" + (cx + tw / 2 + 5) + '" class="wbd-tube"/>';
    // Labels to the right of the tube, level with each layer's middle (thinned when layers are too close).
    let y = top + hh, last = 1e9;
    const labels = [];
    bands.forEach((b, i) => { y -= b.h; labels.push({ y: y + b.h / 2, l: layers[i] }); });
    labels.forEach((it) => {
      const ly = Math.min(it.y, last - 11);
      s += '<line x1="' + (cx + tw / 2) + '" y1="' + n1(it.y) + '" x2="' + (cx + tw / 2 + 14) + '" y2="' + n1(ly) + '" class="wbd-guide"/>';
      s += text(cx + tw / 2 + 18, ly + 3.5, it.l.name.replace(/\s*\(.*$/, "") + " " + fmt(it.l.v) + " \u00b5L", "wbd-t");
      last = ly;
    });
    s += text(cx, top + hh + 22, "per reaction: " + fmt(rxn) + " \u00b5L", "wbd-t wbd-b", "middle");
    // Thermal profile: three steps of the cycle, drawn as a step line.
    const x0 = 300, ta = o.ta > 0 ? o.ta : null;
    const yAt = (t) => 182 - (t - 40) * (182 - 40) / (98 - 40);
    const pts = [[x0, yAt(95)], [x0 + 70, yAt(95)], [x0 + 80, yAt(ta || 58)], [x0 + 150, yAt(ta || 58)], [x0 + 160, yAt(72)], [x0 + 230, yAt(72)]];
    s += '<path d="M' + pts.map((p) => n1(p[0]) + " " + n1(p[1])).join("L") + '" class="wbd-profile"/>';
    s += text(x0 + 35, yAt(95) - 12, "Denature 95 \u00b0C", "wbd-t", "middle");
    s += text(x0 + 115, yAt(ta || 58) + 16, "Anneal " + (ta ? fmt(ta) : "~55\u201365") + " \u00b0C", "wbd-t", "middle");
    s += text(x0 + 195, yAt(72) - 12, "Extend 72 \u00b0C", "wbd-t", "middle");
    if (o.bp > 0) s += text(x0 + 195, yAt(72) + 13, "1 min per kb with Taq: ~" + Math.max(15, Math.round(60 * o.bp / 1000)) + " s", "wbd-note", "middle");
    s += '<path d="M' + (x0 + 236) + " " + n1(yAt(72)) + "C" + (x0 + 270) + " " + n1(yAt(72)) + " " + (x0 + 270) + " " + n1(yAt(95)) + " " + (x0 + 236) + " " + n1(yAt(95)) + '" class="wbd-arrow" marker-end="url(#wbd-ah)"/>';
    // The repeat count sits to the right of the loop arrow, clear of the arc.
    s += text(x0 + 272, (yAt(72) + yAt(95)) / 2 + 3, "25\u201335\u00d7", "wbd-note");
    s += text(x0, 22, "Three-step cycle", "wbd-t wbd-b");
    s += text(W - 6, H - 4, "Schematic, not to scale: layers follow the volumes; cycle values are typical.", "wbd-note", "end");
    return s + "</svg>";
  }

  XK.cloningDiagrams = { BP_MASS, fmol, ligationPlan, ligation, ENZYMES, cutsFor, digest, digestMix, gelPercent, digestFigure,
    PRESETS, presetRows, pipettingOrder, pcrFigure, fmt, group };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.cloningDiagrams;
})(typeof globalThis !== "undefined" ? globalThis : this);
