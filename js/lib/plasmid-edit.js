/*
 * Xook - plasmid editor core: the construct model and everything that does not need a screen.
 *
 * A construct is {name, seq, circular, features, meta}. Coordinates are 0-based and half-open in memory
 * (a feature 1..10 in GenBank is start 0, end 10). A feature that crosses the origin of a circular
 * construct has start > end. Reads and writes GenBank and FASTA, edits a sequence while shifting the
 * features, finds restriction sites on both strands (including cuts made outside the site), and
 * annotates common elements by comparing against a small built-in library.
 *
 * The annotation library is a shortlist of standard elements typed from published descriptions. It has
 * not been checked against reference records here, so every hit is a suggestion to confirm on the map
 * of your own plasmid. Nothing in this file touches the DOM except banner(), which runs only when called.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // ---- sequence basics ----
  const COMP = { A: "T", T: "A", C: "G", G: "C", N: "N", R: "Y", Y: "R", K: "M", M: "K", S: "S", W: "W", B: "V", V: "B", D: "H", H: "D" };
  function rc(s) { let r = ""; for (let i = s.length - 1; i >= 0; i--) r += COMP[s[i]] || "N"; return r; }
  function clean(s) { return String(s || "").toUpperCase().replace(/[^A-Z]/g, "").replace(/U/g, "T"); }
  const mod = (a, n) => ((a % n) + n) % n;
  const gcPct = (s) => (s.length ? (100 * (s.match(/[GC]/g) || []).length) / s.length : 0);
  /** Text of the half-open span [a, b) on a circular or linear sequence (a may be larger than b when circular). */
  function span(seq, a, b, circular) {
    if (a <= b) return seq.slice(a, b);
    return circular ? seq.slice(a) + seq.slice(0, b) : "";
  }
  /** Characters from `a` for `len` bases, wrapping when circular. */
  function circSlice(seq, a, len) {
    const n = seq.length;
    let o = "";
    for (let i = 0; i < len; i++) o += seq[mod(a + i, n)];
    return o;
  }

  const CODONS = "FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG";
  const B4 = "TCAG";
  function codon(c) {
    const a = B4.indexOf(c[0]), b = B4.indexOf(c[1]), d = B4.indexOf(c[2]);
    return a < 0 || b < 0 || d < 0 ? "X" : CODONS[a * 16 + b * 4 + d];
  }
  /** Translate in frame from `start`, keeping stops as "*" (does not stop at the first one). */
  function translate(seq, start) {
    let p = "";
    for (let i = start || 0; i + 3 <= seq.length; i += 3) p += codon(seq.slice(i, i + 3));
    return p;
  }
  // Average residue masses (Da) as published for protein mass estimates; add one water for the chain.
  const AA_MASS = { G: 57.0519, A: 71.0788, S: 87.0782, P: 97.1167, V: 99.1326, T: 101.1051, C: 103.1388, L: 113.1594, I: 113.1594,
    N: 114.1038, D: 115.0886, Q: 128.1307, K: 128.1741, E: 129.1155, M: 131.1926, H: 137.1411, F: 147.1766, R: 156.1875, Y: 163.176, W: 186.2132 };
  function proteinKDa(prot) {
    let m = 18.0153, n = 0;
    for (const a of prot) { if (AA_MASS[a]) { m += AA_MASS[a]; n++; } }
    return n ? m / 1000 : null;
  }
  const AA_NAME = { A: "Ala", R: "Arg", N: "Asn", D: "Asp", C: "Cys", Q: "Gln", E: "Glu", G: "Gly", H: "His", I: "Ile", L: "Leu", K: "Lys",
    M: "Met", F: "Phe", P: "Pro", S: "Ser", T: "Thr", W: "Trp", Y: "Tyr", V: "Val", "*": "Stop" };
  function tmOf(s) {
    try { if (XK.nucleic && s.length >= 8 && s.length <= 200 && /^[ACGT]+$/.test(s)) return XK.nucleic.tmNearestNeighbor(s).tm; } catch (e) { /* no Tm */ }
    return null;
  }

  // ---- feature colours by type ----
  const TYPE_COLOR = { promoter: "#0a66ff", CDS: "#1f9d63", gene: "#1f9d63", terminator: "#6e6e73", polyA_signal: "#6e6e73", rep_origin: "#e07a10",
    misc_feature: "#7a3ff2", regulatory: "#0e8fa8", protein_bind: "#8a5a00", primer_bind: "#b3267a", misc_recomb: "#c2410c", source: "#9aa0a6" };
  const colorOf = (f) => (f && f.color) || TYPE_COLOR[f && f.type] || "#6e6e73";

  // ---- feature geometry ----
  /** Positions (absolute, top-strand index) a feature covers, in coding order (reversed for the minus strand). */
  function featurePositions(c, f) {
    const n = c.seq.length, out = [];
    const segs = f.locs && f.locs.length > 1 ? f.locs : f.start > f.end ? [[f.start, n], [0, f.end]] : [[f.start, f.end]];
    for (const [a, b] of segs) for (let i = a; i < b; i++) out.push(i);
    return f.strand === -1 ? out.reverse() : out;
  }
  function featureLen(c, f) {
    if (f.locs && f.locs.length > 1) return f.locs.reduce((s, l) => s + (l[1] - l[0]), 0);
    return f.start <= f.end ? f.end - f.start : c.seq.length - f.start + f.end;
  }
  /** The feature's bases read along its own strand (a minus-strand feature is reverse-complemented). */
  function featureSeq(c, f) {
    const pos = featurePositions(c, f);
    let s = "";
    for (const i of pos) s += c.seq[i];
    return f.strand === -1 ? complementText(s) : s;
  }
  function complementText(s) { let r = ""; for (const ch of s) r += COMP[ch] || "N"; return r; }
  function newFeature(o) {
    return Object.assign({ type: "misc_feature", label: "feature", start: 0, end: 0, strand: 1, color: "", q: {} }, o || {});
  }

  // ---- FASTA ----
  function parseFasta(text) {
    const recs = [];
    let cur = null;
    for (const raw of String(text || "").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line[0] === ">") { cur = { name: line.slice(1).trim().split(/\s+/)[0] || "sequence", header: line.slice(1).trim(), seq: "" }; recs.push(cur); }
      else { if (!cur) { cur = { name: "sequence", header: "", seq: "" }; recs.push(cur); } cur.seq += clean(line); }
    }
    return recs.filter((r) => r.seq);
  }
  function toFasta(c, width) {
    const w = width || 70, s = c.seq;
    const lines = [];
    for (let i = 0; i < s.length; i += w) lines.push(s.slice(i, i + w));
    return ">" + (c.name || "construct") + " " + s.length + " bp " + (c.circular ? "circular" : "linear") + "\n" + lines.join("\n") + "\n";
  }

  // ---- GenBank ----
  function parseLocation(loc, n) {
    let strand = 1, s = loc.replace(/\s+/g, "");
    const segs = [];
    function walk(t, st) {
      let m;
      if ((m = /^complement\((.*)\)$/.exec(t))) { strand = -1; walk(m[1], -st); return; }
      if ((m = /^(?:join|order)\((.*)\)$/.exec(t))) {
        let depth = 0, cur = "";
        for (const ch of m[1]) {
          if (ch === "(") depth++; if (ch === ")") depth--;
          if (ch === "," && depth === 0) { walk(cur, st); cur = ""; } else cur += ch;
        }
        if (cur) walk(cur, st);
        return;
      }
      const r = /^[<>]?(\d+)(?:\.\.|\^)?[<>]?(\d+)?$/.exec(t);
      if (r) { const a = +r[1], b = r[2] ? +r[2] : a; segs.push([a - 1, b]); }
    }
    walk(s, 1);
    if (!segs.length) return null;
    if (/^complement\(/.test(s)) strand = -1;
    let start = Math.min(...segs.map((x) => x[0])), end = Math.max(...segs.map((x) => x[1]));
    let locs = null;
    if (segs.length === 2 && segs[0][1] === n && segs[1][0] === 0 && segs[0][0] > segs[1][1]) { start = segs[0][0]; end = segs[1][1]; }
    else if (segs.length > 1) locs = segs;
    return { start, end, strand, locs };
  }
  function formatLocation(f, n) {
    const seg = (a, b) => (b - a === 1 ? String(a + 1) : (a + 1) + ".." + b);
    let t;
    if (f.locs && f.locs.length > 1) t = "join(" + f.locs.map((l) => seg(l[0], l[1])).join(",") + ")";
    else if (f.start > f.end) t = "join(" + seg(f.start, n) + "," + seg(0, f.end) + ")";
    else t = seg(f.start, f.end);
    return f.strand === -1 ? "complement(" + t + ")" : t;
  }
  function parseGenBank(text) {
    const lines = String(text || "").replace(/\r/g, "").split("\n");
    const recs = [];
    let i = 0;
    while (i < lines.length) {
      if (!/^LOCUS\s/.test(lines[i])) { i++; continue; }
      const loc = lines[i].split(/\s+/);
      const lenAt = loc.findIndex((t, k) => k > 1 && /^\d+$/.test(t));
      const c = { name: loc[1] || "construct", seq: "", circular: /circular/i.test(lines[i]), features: [], meta: { locusTail: "", header: [], molType: "DNA" } };
      const declared = lenAt > 0 ? +loc[lenAt] : 0;
      c.meta.molType = (/\b(ss-|ds-)?(DNA|RNA|mRNA)\b/i.exec(lines[i]) || ["", "", "DNA"])[0] || "DNA";
      const dateM = /(\d{2}-[A-Z]{3}-\d{4})\s*$/.exec(lines[i]);
      if (dateM) c.meta.date = dateM[1];
      i++;
      let mode = "head", feat = null, lastQ = null;
      for (; i < lines.length; i++) {
        const ln = lines[i];
        if (ln.startsWith("//")) { i++; break; }
        if (/^FEATURES/.test(ln)) { mode = "feat"; continue; }
        if (/^ORIGIN/.test(ln)) { mode = "seq"; continue; }
        if (mode === "head") { c.meta.header.push(ln); continue; }
        if (mode === "seq") { c.seq += clean(ln.replace(/[\d\s]/g, "")); continue; }
        // features
        if (/^ {5}\S/.test(ln)) {
          const m = /^ {5}(\S+)\s+(.+)$/.exec(ln);
          if (!m) continue;
          feat = { type: m[1], locText: m[2], q: {} };
          c._raw = c._raw || [];
          c._raw.push(feat);
          lastQ = null;
        } else if (feat && /^ {21}\//.test(ln)) {
          const m = /^ {21}\/([^=\s]+)(?:=(.*))?$/.exec(ln);
          if (m) { const v = m[2] === undefined ? "" : m[2]; (feat.q[m[1]] = feat.q[m[1]] || []).push(v); lastQ = [m[1], feat.q[m[1]].length - 1]; }
        } else if (feat && /^ {21}\S/.test(ln)) {
          const t = ln.trim();
          if (lastQ) { const arr = feat.q[lastQ[0]]; arr[lastQ[1]] += (lastQ[0] === "translation" ? "" : " ") + t; }
          else feat.locText += t;
        }
      }
      c.seq = c.seq || "";
      const n = c.seq.length;
      if (declared && declared !== n) c.meta.warn = "LOCUS declares " + declared + " bp but the sequence has " + n + " bp.";
      for (const rf of c._raw || []) {
        if (rf.type === "source") continue;
        const pl = parseLocation(rf.locText, n);
        if (!pl) continue;
        const q = {};
        for (const [k, v] of Object.entries(rf.q)) q[k] = v.map((x) => x.replace(/^"|"$/g, "").replace(/""/g, '"'));
        const label = (q.label && q.label[0]) || (q.gene && q.gene[0]) || (q.product && q.product[0]) || (q.note && q.note[0] && q.note[0].slice(0, 30)) || rf.type;
        const color = (q.xook_color && q.xook_color[0]) || (q.colour && q.colour[0]) || (q.color && q.color[0]) || "";
        const ex = {};
        for (const [k, v] of Object.entries(q)) if (!["label", "xook_color", "colour", "color"].includes(k)) ex[k] = v;
        c.features.push(newFeature({ type: rf.type, label, start: pl.start, end: pl.end, strand: pl.strand, locs: pl.locs || undefined, color, q: ex }));
      }
      delete c._raw;
      c.meta.header = c.meta.header.filter((l) => l.trim());
      recs.push(c);
    }
    return recs;
  }
  function toGenBank(c, opts) {
    const o = opts || {};
    const n = c.seq.length;
    const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
    const d = o.date || (c.meta && c.meta.date) || (() => { const t = new Date(); return String(t.getDate()).padStart(2, "0") + "-" + months[t.getMonth()] + "-" + t.getFullYear(); })();
    const name = String(c.name || "construct").replace(/\s+/g, "_").slice(0, 24);
    const L = [];
    L.push("LOCUS       " + name.padEnd(16) + " " + String(n).padStart(7) + " bp    DNA     " + (c.circular ? "circular" : "linear  ") + " SYN " + d);
    const head = (c.meta && c.meta.header) || [];
    if (head.length) head.forEach((h) => L.push(h)); else { L.push("DEFINITION  ."); L.push("ACCESSION   ."); }
    L.push("FEATURES             Location/Qualifiers");
    const wrapQ = (k, v) => {
      const body = "/" + k + "=" + (v === true ? "" : '"' + String(v).replace(/"/g, '""') + '"');
      if (v === true) return ["                     /" + k];
      const out = [];
      const pad = "                     ";
      let line = pad + body;
      if (line.length <= 80 || !/\s/.test(body)) return [line];
      const words = body.split(" ");
      line = pad + words[0];
      for (let w = 1; w < words.length; w++) {
        if ((line + " " + words[w]).length > 80) { out.push(line); line = pad + words[w]; } else line += " " + words[w];
      }
      out.push(line);
      return out;
    };
    L.push("     source          1.." + n);
    L.push("                     /organism=\"synthetic construct\"");
    L.push("                     /mol_type=\"other DNA\"");
    for (const f of c.features) {
      L.push("     " + String(f.type || "misc_feature").padEnd(15) + " " + formatLocation(f, n));
      wrapQ("label", f.label || f.type).forEach((x) => L.push(x));
      if (f.color) L.push("                     /xook_color=\"" + f.color + "\"");
      for (const [k, vals] of Object.entries(f.q || {})) for (const v of vals) wrapQ(k, v).forEach((x) => L.push(x));
    }
    L.push("ORIGIN");
    const s = c.seq.toLowerCase();
    for (let i = 0; i < n; i += 60) {
      const chunks = [];
      for (let j = i; j < Math.min(i + 60, n); j += 10) chunks.push(s.slice(j, Math.min(j + 10, n)));
      L.push(String(i + 1).padStart(9) + " " + chunks.join(" "));
    }
    L.push("//");
    return L.join("\n") + "\n";
  }
  /** Read a file's text as FASTA or GenBank (decided by its first meaningful line). */
  function parseAny(text) {
    const t = String(text || "");
    if (/^\s*LOCUS\s/m.test(t)) return parseGenBank(t);
    return parseFasta(t).map((r) => ({ name: r.name, seq: r.seq, circular: true, features: [], meta: { header: [] } }));
  }

  // ---- restriction enzymes ----
  // [name, site, top-strand cut offset from the site start, bottom-strand cut offset (both in top-strand
  // coordinates, counted from the first base of the site). Overhang = bottom - top: positive is a 5' overhang.
  const ENZ = [
    ["EcoRI", "GAATTC", 1, 5], ["BamHI", "GGATCC", 1, 5], ["HindIII", "AAGCTT", 1, 5], ["XhoI", "CTCGAG", 1, 5], ["SalI", "GTCGAC", 1, 5],
    ["NheI", "GCTAGC", 1, 5], ["XbaI", "TCTAGA", 1, 5], ["SpeI", "ACTAGT", 1, 5], ["NcoI", "CCATGG", 1, 5], ["NdeI", "CATATG", 2, 4],
    ["AgeI", "ACCGGT", 1, 5], ["BglII", "AGATCT", 1, 5], ["NotI", "GCGGCCGC", 2, 6], ["PstI", "CTGCAG", 5, 1], ["KpnI", "GGTACC", 5, 1],
    ["SacI", "GAGCTC", 5, 1], ["SphI", "GCATGC", 5, 1], ["ApaI", "GGGCCC", 5, 1], ["NsiI", "ATGCAT", 5, 1], ["EcoRV", "GATATC", 3, 3],
    ["SmaI", "CCCGGG", 3, 3], ["XmaI", "CCCGGG", 1, 5], ["MluI", "ACGCGT", 1, 5], ["ClaI", "ATCGAT", 2, 4], ["AscI", "GGCGCGCC", 2, 6],
    ["PacI", "TTAATTAA", 5, 3], ["AvrII", "CCTAGG", 1, 5], ["BsiWI", "CGTACG", 1, 5], ["BstBI", "TTCGAA", 2, 4], ["PvuII", "CAGCTG", 3, 3],
    ["StuI", "AGGCCT", 3, 3], ["ScaI", "AGTACT", 3, 3], ["HpaI", "GTTAAC", 3, 3], ["NruI", "TCGCGA", 3, 3], ["BspEI", "TCCGGA", 1, 5],
    ["BsrGI", "TGTACA", 1, 5], ["SbfI", "CCTGCAGG", 6, 2],
    // Type IIS: the cut lies outside the recognition site.
    ["BsaI", "GGTCTC", 7, 11], ["BsmBI", "CGTCTC", 7, 11], ["BbsI", "GAAGAC", 8, 12], ["SapI", "GCTCTTC", 8, 11],
  ];
  const ENZYMES = {};
  for (const [name, site, t, b] of ENZ) ENZYMES[name] = { name, site, t, b, ov: b - t, typeIIS: t > site.length };
  const ENZYME_NAMES = ENZ.map((e) => e[0]);
  // Enzymes that cut inside typical multiple cloning sites; used for the "MCS enzymes" display filter.
  const MCS_ENZYMES = ["EcoRI", "SacI", "KpnI", "SmaI", "XmaI", "BamHI", "XbaI", "SalI", "PstI", "SphI", "HindIII", "XhoI", "NheI", "NcoI", "NdeI", "NotI", "SpeI", "AgeI", "BglII", "ApaI", "MluI", "AscI"];
  const GOLDEN_GATE = ["BsaI", "BsmBI", "BbsI", "SapI"];

  /** Every cut of one enzyme: {at: site start, strand, top, bot}. Cut positions are the index of the first base after the cut. */
  function cuts(seq, circular, name) {
    const e = typeof name === "string" ? ENZYMES[name] : name;
    const n = seq.length, L = e.site.length, out = [];
    if (!e || !n) return out;
    const hay = circular ? seq + seq.slice(0, Math.max(L, e.b) - 1) : seq;
    const pal = rc(e.site) === e.site;
    const add = (at, strand) => {
      let top, bot;
      if (strand === 1) { top = at + e.t; bot = at + e.b; }
      else { top = at + L - e.b; bot = at + L - e.t; }
      if (!circular && (top < 0 || bot < 0 || top > n || bot > n)) return;
      if (!circular && (top === 0 || top === n) && top === bot) return;
      out.push({ at: at % n, strand, top: circular ? mod(top, n) : top, bot: circular ? mod(bot, n) : bot, d: bot - top, name: e.name });
    };
    let i = hay.indexOf(e.site);
    while (i !== -1 && i < n) { add(i, 1); i = hay.indexOf(e.site, i + 1); }
    if (!pal) {
      const r = rc(e.site);
      i = hay.indexOf(r);
      while (i !== -1 && i < n) { add(i, -1); i = hay.indexOf(r, i + 1); }
    }
    return out.sort((a, b) => a.top - b.top);
  }
  /** Cut counts for every known enzyme: {name: count}. */
  function cutCounts(seq, circular, names) {
    const out = {};
    for (const nm of names || ENZYME_NAMES) out[nm] = cuts(seq, circular, nm).length;
    return out;
  }
  /** The enzyme drawn as two stepped strands: {top, bottom, kind, overhang}. */
  function overhangDiagram(name) {
    const e = ENZYMES[name];
    const L = e.site.length, end = Math.max(L, e.t, e.b);
    const pad = (s) => s + "N".repeat(Math.max(0, end - s.length));
    const ins = (s, at) => s.slice(0, at) + "^" + s.slice(at);
    const topS = pad(e.site), botS = complementText(pad(e.site));
    const kind = e.ov > 0 ? "5' overhang" : e.ov < 0 ? "3' overhang" : "Blunt";
    const lo = Math.min(e.t, e.b), hi = Math.max(e.t, e.b);
    const lead = e.typeIIS ? "" : "";
    return { top: "5'-" + ins(topS, e.t) + "-3'", bottom: "3'-" + ins(botS, e.b) + "-5'", kind, overhang: e.ov === 0 ? "" : pad(e.site).slice(lo, hi), lead, length: Math.abs(e.ov) };
  }

  // ---- duplex fragments (a fragment keeps its sticky ends) ----
  // A fragment is {S, tl, bl, tr, br}: S is the top-strand text of the span covering both strands; the top
  // strand runs tl..tr and the bottom strand bl..br (offsets in S). Ends are read from those offsets.
  function endOf(f, side) {
    const t = side === "L" ? f.tl : f.tr, b = side === "L" ? f.bl : f.br;
    if (t === b) return { kind: "blunt", seq: "" };
    const a = Math.min(t, b), z = Math.max(t, b);
    const text = f.S.slice(a, z);
    if (side === "L") return { kind: b > t ? "5'" : "3'", seq: text };
    return { kind: b > t ? "5'" : "3'", seq: text };
  }
  function endsCompatible(rightEnd, leftEnd) {
    return rightEnd.kind === leftEnd.kind && rightEnd.seq === leftEnd.seq;
  }
  function rcFragment(f) {
    const len = f.S.length;
    return Object.assign({}, f, { S: rc(f.S), tl: len - f.br, bl: len - f.tr, tr: len - f.bl, br: len - f.tl,
      features: (f.features || []).map((x) => Object.assign({}, x, { start: (f.tr - f.tl) - x.end, end: (f.tr - f.tl) - x.start, strand: -x.strand })),
      reversed: !f.reversed, leftEnz: f.rightEnz, rightEnz: f.leftEnz });
  }

  /** Cut a construct with the named enzymes and return its duplex fragments, largest first. */
  function digest(c, enzymeNames) {
    const seq = c.seq, n = seq.length, circ = !!c.circular;
    let all = [];
    for (const nm of enzymeNames.filter(Boolean)) all = all.concat(cuts(seq, circ, nm));
    // One cut per top-strand position (two enzymes cutting at the same place count once).
    const seen = new Set();
    all = all.filter((k) => { const key = k.top + ":" + k.bot; if (seen.has(key)) return false; seen.add(key); return true; }).sort((a, b) => a.top - b.top);
    const mk = (L, R, Lc, Rc, wrapped) => {
      // L/R are cut objects or null (molecule end). Unwrapped coordinates.
      const tl = L ? L.top : 0, bl = L ? L.top + L.d : 0;
      let tr = R ? R.top : n, br = R ? R.top + R.d : n;
      if (circ && R && (R.top <= L.top)) { tr += n; br += n; }
      if (!circ && !R) { tr = n; br = n; }
      const lo = Math.min(tl, bl), hi = Math.max(tr, br);
      const S = circ ? circSlice(seq, lo, hi - lo) : seq.slice(Math.max(0, lo), Math.min(n, hi));
      const f = { S, tl: tl - lo, bl: bl - lo, tr: tr - lo, br: br - lo, size: tr - tl, startAbs: mod(tl, n || 1), leftEnz: L ? L.name : "", rightEnz: R ? R.name : "",
        features: [], reversed: false };
      // Features that sit entirely inside the top strand of the fragment.
      for (const ft of c.features) {
        const fl = featureLen(c, ft);
        const rel = circ ? mod(ft.start - tl, n) : ft.start - tl;
        if (rel >= 0 && rel + fl <= tr - tl && !(ft.locs && ft.locs.length > 1)) f.features.push(Object.assign({}, ft, { start: rel, end: rel + fl, q: Object.assign({}, ft.q) }));
      }
      return f;
    };
    let frags = [];
    if (!all.length) return [];
    if (circ) {
      for (let i = 0; i < all.length; i++) frags.push(mk(all[i], all[(i + 1) % all.length]));
    } else {
      frags.push(mk(null, all[0]));
      for (let i = 0; i + 1 < all.length; i++) frags.push(mk(all[i], all[i + 1]));
      frags.push(mk(all[all.length - 1], null));
    }
    frags = frags.filter((f) => f.size > 0);
    frags.forEach((f, i) => { f.index = i; });
    return frags;
  }
  const topText = (f) => f.S.slice(f.tl, f.tr);

  // ---- editing ----
  const clone = (c) => ({ name: c.name, seq: c.seq, circular: c.circular, meta: c.meta ? Object.assign({}, c.meta) : { header: [] },
    features: c.features.map((f) => Object.assign({}, f, { q: Object.assign({}, f.q), locs: f.locs ? f.locs.map((l) => l.slice()) : undefined })) });

  /**
   * Replace [start, end) with `insert` and shift every downstream feature. An edit inside a feature
   * stretches or trims it; a feature fully removed by a deletion is dropped and reported.
   */
  function edit(c, start, end, insert) {
    const ins = clean(insert);
    const n = c.seq.length;
    start = Math.max(0, Math.min(n, start)); end = Math.max(start, Math.min(n, end));
    const delta = ins.length - (end - start);
    const out = clone(c);
    out.seq = c.seq.slice(0, start) + ins + c.seq.slice(end);
    const removed = [];
    const mapPos = (p, isEnd) => {
      if (p < start) return p;
      if (p > end) return p + delta;
      if (p === start && !isEnd) return p;   // a start at the cut stays put
      if (p === end && end > start) return start + ins.length;
      return isEnd ? start + ins.length : start;   // inside a deleted span
    };
    out.features = [];
    for (const f of c.features) {
      const g = Object.assign({}, f, { q: Object.assign({}, f.q) });
      if (f.locs && f.locs.length > 1) {
        const ls = f.locs.map(([a, b]) => [mapPos(a, false), mapPos(b, true)]).filter(([a, b]) => b > a);
        if (!ls.length) { removed.push(f.label); continue; }
        g.locs = ls; g.start = Math.min(...ls.map((l) => l[0])); g.end = Math.max(...ls.map((l) => l[1]));
        out.features.push(g); continue;
      }
      if (f.start > f.end) {   // wraps the origin
        if (start >= f.start) { /* inside the part before the origin: the feature simply gets longer */ g.start = f.start; }
        else if (end <= f.end) { g.end = f.end + delta; }
        else if (start >= f.end && end <= f.start) { g.start = f.start + delta; }
        out.features.push(g); continue;
      }
      if (start === end) {   // pure insertion
        if (start <= f.start) { g.start = f.start + (start === f.start && ins.length ? delta : delta); g.end = f.end + delta; }
        else if (start >= f.end) { /* after the feature */ }
        else { g.end = f.end + delta; }
        if (start === f.start) { g.start = f.start + delta; g.end = f.end + delta; }
        out.features.push(g); continue;
      }
      let a = mapPos(f.start, false), b = mapPos(f.end, true);
      if (f.start >= start && f.end <= end && ins.length === 0) { removed.push(f.label); continue; }
      if (f.start >= start && f.end <= end) { removed.push(f.label); continue; }
      if (b <= a) { removed.push(f.label); continue; }
      g.start = a; g.end = b;
      out.features.push(g);
    }
    out.removedFeatures = removed;
    return out;
  }
  /** Move the origin of a circular construct so that base `k` becomes position 0. */
  function rotate(c, k) {
    const n = c.seq.length;
    k = mod(k, n);
    const out = clone(c);
    out.seq = c.seq.slice(k) + c.seq.slice(0, k);
    out.features = c.features.map((f) => {
      const g = Object.assign({}, f, { q: Object.assign({}, f.q) });
      const len = featureLen(c, f);
      g.start = mod(f.start - k, n); g.end = g.start + len;
      if (g.end > n) g.end -= n;
      if (f.locs && f.locs.length > 1) g.locs = f.locs.map(([a, b]) => [mod(a - k, n), mod(a - k, n) + (b - a)]);
      if (g.start === g.end && len === n) g.end = g.start;
      return g;
    });
    return out;
  }
  function sliceConstruct(c, start, end, circular) {
    const n = c.seq.length;
    let s = start, e = end;
    const d = c.circular && s > e ? rotate(c, s) : c;
    if (d !== c) { s = 0; e = (end - start + n) % n || n; }
    const seq = d.seq.slice(s, e);
    const feats = [];
    for (const f of d.features) if (f.start >= s && f.end <= e && f.start <= f.end && !(f.locs && f.locs.length > 1)) feats.push(Object.assign({}, f, { start: f.start - s, end: f.end - s, q: Object.assign({}, f.q) }));
    return { name: c.name + "_" + (start + 1) + "-" + end, seq, circular: !!circular, features: feats, meta: { header: [] } };
  }

  // ---- selection facts ----
  function selectionInfo(c, start, end) {
    const n = c.seq.length;
    const wrap = start > end;
    const s = wrap ? c.seq.slice(start) + c.seq.slice(0, end) : c.seq.slice(start, end);
    const len = s.length;
    let aa = "", kda = null;
    if (len >= 3) {
      const p = translate(s, 0);
      const stop = p.indexOf("*");
      const body = stop >= 0 ? p.slice(0, stop) : p;
      aa = len % 3 === 0 ? p : p + "+" + (len % 3);
      kda = body.length ? proteinKDa(body) : null;
    }
    return { start: start + 1, end: wrap ? end : end, length: len, gc: gcPct(s), tm: tmOf(s), aa, kDa: kda, wrap, seq: s, n };
  }

  // ---- built-in annotation library ----
  // DNA elements: matched on either strand allowing mismatches. Protein elements: matched at the protein
  // level in all six frames, so synonymous codon changes do not hide them. Sequences are typed from
  // published descriptions and are NOT verified against reference records here.
  // Provenance (checked in code review against NCBI GenBank records fetched in December 2026): CMV promoter =
  // pcDNA3.1 MN996867 nt 235..818 verbatim (boundaries chosen by Xook, the record has no promoter feature);
  // SV40 polyA and bGH polyA = exact matches in MN996867; T7 promoter = exact match in MN996867; pUC ori, lac operator
  // and the M13 primer sites = exact matches in pUC19 L09137; EGFP and KanR protein = exact translation of
  // U55762 (EGFP) and MN996867 (KanR); AmpR protein = translation of L09137 nt 1626..2486 (complement).
  // NOT checked against a record: EF-1a core, U6, WPRE, T7 terminator, loxP, FRT, T3, SP6, mCherry, PuroR, tags.
  const DNA_LIB = [
    { label: "CMV promoter", type: "promoter", min: 0.88,
      seq: "GACATTGATTATTGACTAGTTATTAATAGTAATCAATTACGGGGTCATTAGTTCATAGCCCATATATGGAGTTCCGCGTTACATAACTTACGGTAAATGGCCCGCCTGGCTGACCGCCCAACGACCCCCGCCCATTGACGTCAATAATGACGTATGTTCCCATAGTAACGCCAATAGGGACTTTCCATTGACGTCAATGGGTGGAGTATTTACGGTAAACTGCCCACTTGGCAGTACATCAAGTGTATCATATGCCAAGTACGCCCCCTATTGACGTCAATGACGGTAAATGGCCCGCCTGGCATTATGCCCAGTACATGACCTTATGGGACTTTCCTACTTGGCAGTACATCTACGTATTAGTCATCGCTATTACCATGGTGATGCGGTTTTGGCAGTACATCAATGGGCGTGGATAGCGGTTTGACTCACGGGGATTTCCAAGTCTCCACCCCATTGACGTCAATGGGAGTTTGTTTTGGCACCAAAATCAACGGGACTTTCCAAAATGTCGTAACAACTCCGCCCCATTGACGCAAATGGGCGGTAGGCGTGTACGGTGGGAGGTCTATATAAGCAGAGCT" },
    { label: "EF-1a core promoter", type: "promoter", min: 0.88,
      seq: "GGCTCCGGTGCCCGTCAGTGGGCAGAGCGCACATCGCCCACAGTCCCCGAGAAGTTGGGGGGAGGGGTCGGCAATTGAACCGGTGCCTAGAGAAGGTGGCGCGGGGTAAACTGGGAAAGTGATGTCGTGTACTGGCTCCGCCTTTTTCCCGAGGGTGGGGGAGAACCGTATATAAGTGCAGTAGTCGCCGTGAACGTTCTTTTTCGCAACGGGTTTGCCGCCAGAACACAG" },
    { label: "U6 promoter", type: "promoter", min: 0.9,
      seq: "GAGGGCCTATTTCCCATGATTCCTTCATATTTGCATATACGATACAAGGCTGTTAGAGAGATAATTGGAATTAATTTGACTGTAAACACAAAGATATTAGTACAAAATACGTGACGTAGAAAGTAATAATTTCTTGGGTAGTTTGCAGTTTTAAAATTATGTTTTAAAATGGACTATCATATGCTTACCGTAACTTGAAAGTATTTCGATTTCTTGGCTTTATATATCTTGTGGAAAGGACGAAACACC" },
    { label: "T7 promoter", type: "promoter", min: 1, seq: "TAATACGACTCACTATAG" },
    { label: "T3 promoter", type: "promoter", min: 1, seq: "AATTAACCCTCACTAAAGGG" },
    { label: "SP6 promoter", type: "promoter", min: 1, seq: "ATTTAGGTGACACTATAG" },
    { label: "T7 terminator", type: "terminator", min: 0.95, seq: "CTAGCATAACCCCTTGGGGCCTCTAAACGGGTCTTGAGGGGTTTTTTG" },
    { label: "lac operator", type: "protein_bind", min: 1, seq: "AATTGTGAGCGGATAACAATT" },
    { label: "M13 fwd primer site", type: "primer_bind", min: 1, seq: "GTAAAACGACGGCCAGT" },
    { label: "M13 rev primer site", type: "primer_bind", min: 1, seq: "CAGGAAACAGCTATGAC" },
    { label: "loxP", type: "misc_recomb", min: 1, seq: "ATAACTTCGTATAGCATACATTATACGAAGTTAT" },
    { label: "FRT", type: "misc_recomb", min: 1, seq: "GAAGTTCCTATTCTCTAGAAAGTATAGGAACTTC" },
    { label: "Kozak consensus", type: "regulatory", min: 1, seq: "GCCACCATGG" },
    { label: "SV40 polyA", type: "polyA_signal", min: 0.9,
      seq: "AACTTGTTTATTGCAGCTTATAATGGTTACAAATAAAGCAATAGCATCACAAATTTCACAAATAAAGCATTTTTTTCACTGCATTCTAGTTGTGGTTTGTCCAAACTCATCAATGTATCTTA" },
    { label: "bGH polyA", type: "polyA_signal", min: 0.9,
      seq: "CTGTGCCTTCTAGTTGCCAGCCATCTGTTGTTTGCCCCTCCCCCGTGCCTTCCTTGACCCTGGAAGGTGCCACTCCCACTGTCCTTTCCTAATAAAATGAGGAAATTGCATCGCATTGTCTGAGTAGGTGTCATTCTATTCTGGGGGGTGGGGTGGGGCAGGACAGCAAGGGGGAGGATTGGGAAGACAATAGCAGGCATGCTGGGGATGCGGTGGGCTCTATGG" },
    { label: "WPRE", type: "regulatory", min: 0.9,
      seq: "AATCAACCTCTGGATTACAAAATTTGTGAAAGATTGACTGGTATTCTTAACTATGTTGCTCCTTTTACGCTATGTGGATACGCTGCTTTAATGCCTTTGTATCATGCTATTGCTTCCCGTATGGCTTTCATTTTCTCCTCCTTGTATAAATCCTGGTTGCTGTCTCTTTATGAGGAGTTGTGGCCCGTTGTCAGGCAACGTGGCGTGGTGTGCACTGTGTTTGCTGACGCAACCCCCACTGGTTGGGGCATTGCCACCACCTGTCAGCTCCTTTCCGGGACTTTCGCTTTCCCCCTCCCTATTGCCACGGCGGAACTCATCGCCGCCTGCCTTGCCCGCTGCTGGACAGGGGCTCGGCTGTTGGGCACTGACAATTCCGTGGTGTTGTCGGGGAAATCATCGTCCTTTCCTTGGCTGCTCGCCTGTGTTGCCACCTGGATTCTGCGCGGGACGTCCTTCTGCTACGTCCCTTCGGCCCTCAATCCAGCGGACCTTCCTTCCCGCGGCCTGCTGCCGGCTCTGCGGCCTCTTCCGCGTCTTCGCCTTCGCCCTCAGACGAGTCGGATCTCCCTTTGGGCCGCCTCCCCGC" },
    { label: "pUC ori", type: "rep_origin", min: 0.9,
      seq: "TTGAGATCCTTTTTTTCTGCGCGTAATCTGCTGCTTGCAAACAAAAAAACCACCGCTACCAGCGGTGGTTTGTTTGCCGGATCAAGAGCTACCAACTCTTTTTCCGAAGGTAACTGGCTTCAGCAGAGCGCAGATACCAAATACTGTTCTTCTAGTGTAGCCGTAGTTAGGCCACCACTTCAAGAACTCTGTAGCACCGCCTACATACCTCGCTCTGCTAATCCTGTTACCAGTGGCTGCTGCCAGTGGCGATAAGTCGTGTCTTACCGGGTTGGACTCAAGACGATAGTTACCGGATAAGGCGCAGCGGTCGGGCTGAACGGGGGGTTCGTGCACACAGCCCAGCTTGGAGCGAACGACCTACACCGAACTGAGATACCTACAGCGTGAGCTATGAGAAAGCGCCACGCTTCCCGAAGGGAGAAAGGCGGACAGGTATCCGGTAAGCGGCAGGGTCGGAACAGGAGAGCGCACGAGGGAGCTTCCAGGGGGAAACGCCTGGTATCTTTATAGTCCTGTCGGGTTTCGCCACCTCTGACTTGAGCGTCGATTTTTGTGATGCTCGTCAGGGGGGCGGAGCCTATGGAAA" },
  ];
  const PROT_LIB = [
    { label: "EGFP", type: "CDS", min: 0.9, prot: "MVSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTLTYGVQCFSRYPDHMKQHDFFKSAMPEGYVQERTIFFKDDGNYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNYNSHNVYIMADKQKNGIKVNFKIRHNIEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSALSKDPNEKRDHMVLLEFVTAAGITLGMDELYK" },
    { label: "mCherry", type: "CDS", min: 0.9, prot: "MVSKGEEDNMAIIKEFMRFKVHMEGSVNGHEFEIEGEGEGRPYEGTQTAKLKVTKGGPLPFAWDILSPQFMYGSKAYVKHPADIPDYLKLSFPEGFKWERVMNFEDGGVVTVTQDSSLQDGEFIYKVKLRGTNFPSDGPVMQKKTMGWEASSERMYPEDGALKGEIKQRLKLKDGGHYDAEVKTTYKAKKPVQLPGAYNVNIKLDITSHNEDYTIVEQYERAEGRHSTGGMDELYK" },
    { label: "AmpR", type: "CDS", min: 0.9, prot: "MSIQHFRVALIPFFAAFCLPVFAHPETLVKVKDAEDQLGARVGYIELDLNSGKILESFRPEERFPMMSTFKVLLCGAVLSRIDAGQEQLGRRIHYSQNDLVEYSPVTEKHLTDGMTVRELCSAAITMSDNTAANLLLTTIGGPKELTAFLHNMGDHVTRLDRWEPELNEAIPNDERDTTMPVAMATTLRKLLTGELLTLASRQQLIDWMEADKVAGPLLRSALPAGWFIADKSGAGERGSRGIIAALGPDGKPSRIVVIYTTGSQATMDERNRQIAEIGASLIKHW" },
    { label: "KanR", type: "CDS", min: 0.9, prot: "MIEQDGLHAGSPAAWVERLFGYDWAQQTIGCSDAAVFRLSAQGRPVLFVKTDLSGALNELQDEAARLSWLATTGVPCAAVLDVVTEAGRDWLLLGEVPGQDLLSSHLAPAEKVSIMADAMRRLHTLDPATCPFDHQAKHRIERARTRMEAGLVDQDDLDEEHQGLAPAELFARLKARMPDGEDLVVTHGDACLPNIMVENGRFSGFIDCGRLGVADRYQDIALATRDIAEELGGEWADRFLVLYGIAAPDSQRIAFYRLLDEFF" },
    { label: "PuroR", type: "CDS", min: 0.9, prot: "MTEYKPTVRLATRDDVPRAVRTLAAAFADYPATRHTVDPDRHIERVTELQELFLTRVGLDIGKVWVADDGAAVAVWTTPESVEAGAVFAEIGPRMAELSGSRLAAQQQMEGLLAPHRPKEPAWFLATVGVSPDHQGKGLGSAVVLPGVEAAERAGVPAFLETSAPRNLPFYERLGFTVTADVEVPEGPRTWCMTRKPGA" },
    { label: "FLAG tag", type: "misc_feature", min: 1, prot: "DYKDDDDK" },
    { label: "HA tag", type: "misc_feature", min: 1, prot: "YPYDVPDYA" },
    { label: "Myc tag", type: "misc_feature", min: 1, prot: "EQKLISEEDL" },
    { label: "V5 tag", type: "misc_feature", min: 1, prot: "GKPIPNPLLGLDST" },
    { label: "Strep-tag II", type: "misc_feature", min: 1, prot: "WSHPQFEK" },
    { label: "6xHis tag", type: "misc_feature", min: 1, prot: "HHHHHH" },
  ];
  const LIBRARY = DNA_LIB.map((e) => ({ label: e.label, type: e.type, kind: "dna", length: e.seq.length }))
    .concat(PROT_LIB.map((e) => ({ label: e.label, type: e.type, kind: "protein", length: e.prot.length * 3 })));

  /** Match one DNA element on both strands by seeded, ungapped identity. Returns hits {start, end, strand, identity}. */
  function matchDna(seq, circular, el) {
    const n = seq.length, m = el.seq.length, K = Math.min(12, m);
    const ext = circular ? seq + seq.slice(0, m - 1) : seq;
    const hits = [];
    for (const strand of [1, -1]) {
      const q = strand === 1 ? el.seq : rc(el.seq);
      const idx = new Map();
      for (let i = 0; i + K <= ext.length; i++) { const k = ext.substr(i, K); let a = idx.get(k); if (!a) idx.set(k, (a = [])); a.push(i); }
      const diag = new Set();
      for (let j = 0; j + K <= m; j++) { const a = idx.get(q.substr(j, K)); if (a) for (const p of a) diag.add(p - j); }
      for (const d of diag) {
        if (d < 0 || d + m > ext.length) continue;
        let same = 0;
        for (let j = 0; j < m; j++) if (ext[d + j] === q[j]) same++;
        const id = same / m;
        if (id >= el.min && d < n) hits.push({ start: d, end: d + m, strand, identity: id });
      }
    }
    return hits;
  }
  /** Match one protein element in the six frames. Hits are reported as DNA spans on the top strand. */
  function matchProtein(seq, circular, el) {
    const n = seq.length, p = el.prot, m = p.length, K = Math.min(5, m);
    const hits = [];
    const ext = circular ? seq + seq.slice(0, m * 3 + 3) : seq;
    for (const strand of [1, -1]) {
      const s = strand === 1 ? ext : rc(ext);
      for (let fr = 0; fr < 3; fr++) {
        const pr = translate(s, fr);
        const seeds = new Map();
        for (let j = 0; j + K <= m; j++) seeds.set(p.substr(j, K), j);
        const diag = new Set();
        for (let i = 0; i + K <= pr.length; i++) { const key = pr.substr(i, K); if (seeds.has(key)) { for (let j = 0; j + K <= m; j++) if (p.substr(j, K) === key) diag.add(i - j); } }
        for (const d of diag) {
          if (d < 0 || d + m > pr.length) continue;
          let same = 0;
          for (let j = 0; j < m; j++) if (pr[d + j] === p[j]) same++;
          const id = same / m;
          if (id < el.min) continue;
          const a = fr + d * 3, b = a + m * 3;
          let start, end;
          if (strand === 1) { start = a; end = b; } else { start = s.length - b; end = s.length - a; }
          if (start >= n || start < 0 || end > ext.length) continue;
          hits.push({ start, end, strand, identity: id });
        }
      }
    }
    return hits;
  }
  /**
   * Detect library elements and return the new features (the construct is not changed).
   * Existing features with the same label and position are skipped. {added, found} - `found` counts all hits.
   */
  function annotate(c) {
    const n = c.seq.length, circ = !!c.circular;
    const seq = c.seq;
    const found = [];
    for (const el of DNA_LIB) for (const h of matchDna(seq, circ, el)) found.push({ label: el.label, type: el.type, start: h.start, end: h.end % n || n, strand: h.strand, identity: h.identity, short: el.seq.length < 40 });
    for (const el of PROT_LIB) for (const h of matchProtein(seq, circ, el)) found.push({ label: el.label, type: el.type, start: h.start, end: h.end > n ? h.end - n : h.end, strand: h.strand, identity: h.identity, short: el.prot.length * 3 < 60 });
    // Keep the best hit where long elements overlap the same bases.
    found.sort((a, b) => b.identity - a.identity || (b.end - b.start) - (a.end - a.start));
    const kept = [];
    const len = (h) => (h.start <= h.end ? h.end - h.start : n - h.start + h.end);
    const covers = (h) => { const s = new Set(); const l = len(h); for (let i = 0; i < l; i++) s.add((h.start + i) % n); return s; };
    for (const h of found) {
      if (h.short) { if (!kept.some((k) => k.label === h.label && k.start === h.start && k.strand === h.strand)) kept.push(h); continue; }
      const cv = covers(h);
      const dup = kept.some((k) => {
        if (k.short) return false;
        let ov = 0; const kc = covers(k);
        for (const x of cv) if (kc.has(x)) ov++;
        return ov > 0.5 * Math.min(cv.size, kc.size);
      });
      if (!dup) kept.push(h);
    }
    const have = (h) => c.features.some((f) => f.label === h.label && f.start === h.start && f.end === h.end);
    const added = kept.filter((h) => !have(h)).sort((a, b) => a.start - b.start)
      .map((h) => newFeature({ type: h.type, label: h.label, start: h.start, end: h.end, strand: h.strand,
        q: { note: ["Auto-annotated by Xook; " + Math.round(h.identity * 100) + "% identity to the built-in library element"] } }));
    return { added, found: found.length };
  }
  function applyAnnotation(c) {
    const r = annotate(c);
    const out = clone(c);
    out.features = out.features.concat(r.added);
    return { construct: out, added: r.added };
  }

  // ---- demo constructs ----
  // Illustrative composites built from the library elements, with a seeded neutral spacer. They are not
  // the published sequences of the plasmids they are named after.
  const BACK = { A: "GCG", R: "CGT", N: "AAC", D: "GAT", C: "TGC", Q: "CAG", E: "GAA", G: "GGC", H: "CAC", I: "ATT", L: "CTG", K: "AAA", M: "ATG", F: "TTT", P: "CCG", S: "AGC", T: "ACC", W: "TGG", Y: "TAT", V: "GTG" };
  const backTranslate = (p) => p.split("").map((a) => BACK[a]).join("");
  const MCS = "GAATTCGAGCTCGGTACCCGGGGATCCTCTAGAGTCGACCTGCAGGCATGCAAGCTT";
  function spacer(n, seed, avoid) {
    let x = seed;
    for (let attempt = 0; attempt < 400; attempt++) {
      let o = "";
      for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; o += "ACGT"[(x >> 16) & 3]; }
      if (!avoid.some((s) => o.includes(s) || o.includes(rc(s)))) return o;
    }
    return "A".repeat(n);
  }
  // Complete pUC19, GenBank L09137.2 (Yanisch-Perron et al. 1985), 2686 bp, fetched from NCBI. Numbering and
  // orientation follow that record (lacZ-alpha on the complementary strand; EcoRI site at 396..401).
  const PUC19_SEQ = (
    "TCGCGCGTTTCGGTGATGACGGTGAAAACCTCTGACACATGCAGCTCCCGGAGACGGTCACAGCTTGTCTGTAAGCGGAT" +
    "GCCGGGAGCAGACAAGCCCGTCAGGGCGCGTCAGCGGGTGTTGGCGGGTGTCGGGGCTGGCTTAACTATGCGGCATCAGA" +
    "GCAGATTGTACTGAGAGTGCACCATATGCGGTGTGAAATACCGCACAGATGCGTAAGGAGAAAATACCGCATCAGGCGCC" +
    "ATTCGCCATTCAGGCTGCGCAACTGTTGGGAAGGGCGATCGGTGCGGGCCTCTTCGCTATTACGCCAGCTGGCGAAAGGG" +
    "GGATGTGCTGCAAGGCGATTAAGTTGGGTAACGCCAGGGTTTTCCCAGTCACGACGTTGTAAAACGACGGCCAGTGAATT" +
    "CGAGCTCGGTACCCGGGGATCCTCTAGAGTCGACCTGCAGGCATGCAAGCTTGGCGTAATCATGGTCATAGCTGTTTCCT" +
    "GTGTGAAATTGTTATCCGCTCACAATTCCACACAACATACGAGCCGGAAGCATAAAGTGTAAAGCCTGGGGTGCCTAATG" +
    "AGTGAGCTAACTCACATTAATTGCGTTGCGCTCACTGCCCGCTTTCCAGTCGGGAAACCTGTCGTGCCAGCTGCATTAAT" +
    "GAATCGGCCAACGCGCGGGGAGAGGCGGTTTGCGTATTGGGCGCTCTTCCGCTTCCTCGCTCACTGACTCGCTGCGCTCG" +
    "GTCGTTCGGCTGCGGCGAGCGGTATCAGCTCACTCAAAGGCGGTAATACGGTTATCCACAGAATCAGGGGATAACGCAGG" +
    "AAAGAACATGTGAGCAAAAGGCCAGCAAAAGGCCAGGAACCGTAAAAAGGCCGCGTTGCTGGCGTTTTTCCATAGGCTCC" +
    "GCCCCCCTGACGAGCATCACAAAAATCGACGCTCAAGTCAGAGGTGGCGAAACCCGACAGGACTATAAAGATACCAGGCG" +
    "TTTCCCCCTGGAAGCTCCCTCGTGCGCTCTCCTGTTCCGACCCTGCCGCTTACCGGATACCTGTCCGCCTTTCTCCCTTC" +
    "GGGAAGCGTGGCGCTTTCTCATAGCTCACGCTGTAGGTATCTCAGTTCGGTGTAGGTCGTTCGCTCCAAGCTGGGCTGTG" +
    "TGCACGAACCCCCCGTTCAGCCCGACCGCTGCGCCTTATCCGGTAACTATCGTCTTGAGTCCAACCCGGTAAGACACGAC" +
    "TTATCGCCACTGGCAGCAGCCACTGGTAACAGGATTAGCAGAGCGAGGTATGTAGGCGGTGCTACAGAGTTCTTGAAGTG" +
    "GTGGCCTAACTACGGCTACACTAGAAGAACAGTATTTGGTATCTGCGCTCTGCTGAAGCCAGTTACCTTCGGAAAAAGAG" +
    "TTGGTAGCTCTTGATCCGGCAAACAAACCACCGCTGGTAGCGGTGGTTTTTTTGTTTGCAAGCAGCAGATTACGCGCAGA" +
    "AAAAAAGGATCTCAAGAAGATCCTTTGATCTTTTCTACGGGGTCTGACGCTCAGTGGAACGAAAACTCACGTTAAGGGAT" +
    "TTTGGTCATGAGATTATCAAAAAGGATCTTCACCTAGATCCTTTTAAATTAAAAATGAAGTTTTAAATCAATCTAAAGTA" +
    "TATATGAGTAAACTTGGTCTGACAGTTACCAATGCTTAATCAGTGAGGCACCTATCTCAGCGATCTGTCTATTTCGTTCA" +
    "TCCATAGTTGCCTGACTCCCCGTCGTGTAGATAACTACGATACGGGAGGGCTTACCATCTGGCCCCAGTGCTGCAATGAT" +
    "ACCGCGAGACCCACGCTCACCGGCTCCAGATTTATCAGCAATAAACCAGCCAGCCGGAAGGGCCGAGCGCAGAAGTGGTC" +
    "CTGCAACTTTATCCGCCTCCATCCAGTCTATTAATTGTTGCCGGGAAGCTAGAGTAAGTAGTTCGCCAGTTAATAGTTTG" +
    "CGCAACGTTGTTGCCATTGCTACAGGCATCGTGGTGTCACGCTCGTCGTTTGGTATGGCTTCATTCAGCTCCGGTTCCCA" +
    "ACGATCAAGGCGAGTTACATGATCCCCCATGTTGTGCAAAAAAGCGGTTAGCTCCTTCGGTCCTCCGATCGTTGTCAGAA" +
    "GTAAGTTGGCCGCAGTGTTATCACTCATGGTTATGGCAGCACTGCATAATTCTCTTACTGTCATGCCATCCGTAAGATGC" +
    "TTTTCTGTGACTGGTGAGTACTCAACCAAGTCATTCTGAGAATAGTGTATGCGGCGACCGAGTTGCTCTTGCCCGGCGTC" +
    "AATACGGGATAATACCGCGCCACATAGCAGAACTTTAAAAGTGCTCATCATTGGAAAACGTTCTTCGGGGCGAAAACTCT" +
    "CAAGGATCTTACCGCTGTTGAGATCCAGTTCGATGTAACCCACTCGTGCACCCAACTGATCTTCAGCATCTTTTACTTTC" +
    "ACCAGCGTTTCTGGGTGAGCAAAAACAGGAAGGCAAAATGCCGCAAAAAAGGGAATAAGGGCGACACGGAAATGTTGAAT" +
    "ACTCATACTCTTCCTTTTTCAATATTATTGAAGCATTTATCAGGGTTATTGTCTCATGAGCGGATACATATTTGAATGTA" +
    "TTTAGAAAAATAAACAAATAGGGGTTCCGCGCACATTTCCCCGAAAAGTGCCACCTGACGTCTAAGAAACCATTATTATC" +
    "ATGACATTAACCTATAAAAATAGGCGTATCACGAGGCCCTTTCGTC"
  );
  /** The real pUC19 (L09137.2) with features located on it: library hits plus lacZ-alpha and the polylinker. */
  function pUC19Record() {
    const c = { name: "pUC19", seq: PUC19_SEQ, circular: true, features: [],
      meta: { header: ["DEFINITION  Cloning vector pUC19c, complete sequence (GenBank L09137.2).", "ACCESSION   L09137"] } };
    const out = applyAnnotation(c).construct;
    const at = out.seq.indexOf(MCS);
    if (at >= 0) out.features.push(newFeature({ type: "misc_feature", label: "MCS", start: at, end: at + MCS.length, strand: 1, color: "#8a5a00" }));
    // lacZ-alpha: the ORF ATG..stop on the complementary strand, nt 146..469 of this record.
    out.features.push(newFeature({ type: "CDS", label: "lacZ alpha", start: 145, end: 469, strand: -1,
      q: { note: ["ORF located on the L09137 sequence by Xook (MTMITPSLHA... to stop); not copied from a record annotation"] } }));
    out.features.sort((a, b) => a.start - b.start);
    return out;
  }
  function demos() {
    const avoid = ["GAATTC", "GAGCTC", "GGTACC", "CCCGGG", "GGATCC", "TCTAGA", "GTCGAC", "CTGCAG", "GCATGC", "AAGCTT", "CTCGAG", "GCTAGC", "GGTCTC", "CGTCTC", "GAAGAC"];
    const sp = (n, s) => spacer(n, s, avoid);
    const dna = (l) => DNA_LIB.find((e) => e.label === l).seq;
    const prot = (l) => backTranslate(PROT_LIB.find((e) => e.label === l).prot) + "TAA";
    const mk = (name, parts, note) => {
      const c = { name, seq: parts.join(""), circular: true, features: [], meta: { header: ["DEFINITION  " + note, "ACCESSION   ."] } };
      const out = applyAnnotation(c).construct;
      const at = out.seq.indexOf(rc(MCS));
      if (at >= 0) out.features.push(newFeature({ type: "misc_feature", label: "MCS", start: at, end: at + MCS.length, strand: -1, color: "#8a5a00" }));
      return out;
    };
    return [
      pUC19Record(),
      mk("pCMV-EGFP-demo", [dna("CMV promoter"), sp(30, 21), "GCCACC" + prot("EGFP").slice(0, -3) + "AAA", "TAA", sp(40, 22), dna("SV40 polyA"), sp(100, 23), dna("pUC ori"), sp(100, 24), prot("KanR")], "Illustrative CMV-EGFP expression vector built from standard elements; not the published pEGFP sequence."),
      mk("pLenti-Puro-demo", [dna("U6 promoter"), sp(40, 31), dna("EF-1a core promoter"), "GCCACC" + prot("PuroR"), sp(30, 32), dna("WPRE"), sp(60, 33), dna("pUC ori"), sp(60, 34), prot("AmpR")], "Illustrative lentiviral-style vector built from standard elements; not a published plasmid."),
      { name: "EGFP-insert-demo", seq: "TTAAGAATTCGCCACC" + backTranslate(PROT_LIB[0].prot) + "TAAGGATCCTTAA", circular: false, features: [], meta: { header: ["DEFINITION  EGFP ORF flanked by EcoRI and BamHI, for the ligation demo.", "ACCESSION   ."] } },
    ];
  }

  // ---- hand-off to and from other tools ----
  function toPayload(c) {
    return { kind: "plasmid-construct", name: c.name, seq: c.seq, circular: !!c.circular,
      features: c.features.map((f) => ({ type: f.type, label: f.label, start: f.start, end: f.end, strand: f.strand, color: f.color || "" })) };
  }
  function fromPayload(p) {
    if (!p || typeof p !== "object") return null;
    const seq = clean(p.seq);
    if (seq.length < 2) return null;
    const n = seq.length;
    const feats = (Array.isArray(p.features) ? p.features : []).filter((f) => f && isFinite(f.start) && isFinite(f.end) && f.start >= 0 && f.end <= n)
      .map((f) => newFeature({ type: String(f.type || "misc_feature"), label: String(f.label || "feature"), start: +f.start, end: +f.end, strand: f.strand === -1 ? -1 : 1, color: /^#[0-9a-f]{6}$/i.test(f.color || "") ? f.color : "" }));
    return { name: String(p.name || "construct").slice(0, 60), seq, circular: p.circular !== false, features: feats, meta: { header: [] } };
  }
  /** A quiet banner that opens the full editor with the tool's current construct. `get` returns {name, seq, circular, features}. */
  function banner(container, get, note) {
    const h = XK.ui && XK.ui.h;
    if (!h || !container) return null;
    const btn = h("button", { type: "button", class: "btn pe-open-btn" }, "Open in Full Workbench \u2192");
    btn.addEventListener("click", () => {
      let c = null;
      try { c = get(); } catch (e) { c = null; }
      if (c && c.seq && XK.sendTo) XK.sendTo("plasmid-editor", toPayload(c));
      else if (root.location) root.location.hash = "#/plasmid-editor";
    });
    const el = h("div", { class: "pe-open-banner" }, [h("span", { class: "pe-open-text" }, note || "Edit, annotate and clone this sequence in one workspace."), btn]);
    container.insertBefore(el, container.firstChild);
    return el;
  }

  XK.plasmidEdit = { rc, clean, mod, gcPct, span, circSlice, translate, codon, proteinKDa, AA_NAME, AA_MASS, tmOf, TYPE_COLOR, colorOf,
    featurePositions, featureLen, featureSeq, newFeature, parseFasta, toFasta, parseGenBank, toGenBank, parseAny, parseLocation, formatLocation,
    ENZYMES, ENZYME_NAMES, MCS_ENZYMES, GOLDEN_GATE, cuts, cutCounts, overhangDiagram, endOf, endsCompatible, rcFragment, digest, topText,
    clone, edit, rotate, sliceConstruct, selectionInfo, spacer, LIBRARY, annotate, applyAnnotation, demos, backTranslate, MCS, toPayload, fromPayload, banner };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.plasmidEdit;
})(typeof globalThis !== "undefined" ? globalThis : this);
