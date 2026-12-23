/* Xook - nucleic acid calculations: sequence handling, oligo Tm / GC / MW, A260 quantification,
 * mass <-> moles <-> copies. */
(function (root) {
  "use strict";

  const AVOGADRO = 6.02214076e23;
  const R = 1.987; // cal / (K·mol)

  const COMP = { A: "T", T: "A", G: "C", C: "G", U: "A", R: "Y", Y: "R", S: "S", W: "W", K: "M", M: "K",
    B: "V", V: "B", D: "H", H: "D", N: "N" };

  /** Upper-case, drop spaces, digits and line breaks (pasted FASTA bodies, numbered sequences). */
  function clean(seq) {
    return String(seq || "").replace(/^>.*$/gm, "").toUpperCase().replace(/[^A-Z]/g, "");
  }
  function invalidChars(seq, alphabet) {
    const bad = new Set();
    for (const c of seq) if (alphabet.indexOf(c) < 0) bad.add(c);
    return Array.from(bad);
  }
  function complement(seq, rna) {
    return clean(seq).split("").map((c) => (c === "A" && rna ? "U" : COMP[c] || "N")).join("");
  }
  function reverseComplement(seq, rna) { return complement(seq, rna).split("").reverse().join(""); }

  function counts(seq) {
    const c = { A: 0, C: 0, G: 0, T: 0, U: 0, other: 0 };
    for (const ch of seq) { if (ch in c) c[ch]++; else c.other++; }
    return c;
  }
  function gcPercent(seq) {
    const s = clean(seq); if (!s.length) return NaN;
    const c = counts(s);
    return ((c.G + c.C + (s.match(/S/g) || []).length) / s.length) * 100;
  }

  /** Wallace rule, for short oligos (< 14 nt) in ~0.9 M Na+: 2(A+T) + 4(G+C). */
  function tmWallace(seq) {
    const c = counts(clean(seq));
    return 2 * (c.A + c.T) + 4 * (c.G + c.C);
  }

  // SantaLucia (1998) unified nearest-neighbor parameters: dH (kcal/mol), dS (cal/K·mol).
  const NN = {
    AA: [-7.9, -22.2], TT: [-7.9, -22.2], AT: [-7.2, -20.4], TA: [-7.2, -21.3],
    CA: [-8.5, -22.7], TG: [-8.5, -22.7], GT: [-8.4, -22.4], AC: [-8.4, -22.4],
    CT: [-7.8, -21.0], AG: [-7.8, -21.0], GA: [-8.2, -22.2], TC: [-8.2, -22.2],
    CG: [-10.6, -27.2], GC: [-9.8, -24.4], GG: [-8.0, -19.9], CC: [-8.0, -19.9],
  };
  const INIT_GC = [0.1, -2.8], INIT_AT = [2.3, 4.1], SYM = [0, -1.4];

  /** Nearest-neighbor Tm (°C) of a DNA duplex formed by `seq` and its perfect complement.
   * oligoNM: oligo concentration in nM (each strand; Tm uses C/4 for two non-complementary strands, C for a
   * self-complementary one). naMM: monovalent cation concentration in mM, applied with the SantaLucia (1998)
   * entropy correction 0.368·(N-1)·ln[Na+]. */
  function tmNearestNeighbor(seq, opts) {
    const s = clean(seq);
    const o = Object.assign({ oligoNM: 250, naMM: 50 }, opts || {});
    if (s.length < 2) throw new Error("Enter at least 2 bases.");
    const bad = invalidChars(s, "ACGT");
    if (bad.length) throw new Error("Tm needs A, C, G and T only (found: " + bad.join(", ") + ").");
    if (!(o.oligoNM > 0) || !(o.naMM > 0)) throw new Error("Concentrations must be greater than 0.");
    let dH = 0, dS = 0;
    for (let i = 0; i < s.length - 1; i++) { const p = NN[s.substr(i, 2)]; dH += p[0]; dS += p[1]; }
    for (const end of [s[0], s[s.length - 1]]) {
      const p = end === "G" || end === "C" ? INIT_GC : INIT_AT; dH += p[0]; dS += p[1];
    }
    const selfComp = s === reverseComplement(s);
    if (selfComp) { dH += SYM[0]; dS += SYM[1]; }
    dS += 0.368 * (s.length - 1) * Math.log(o.naMM / 1000);
    const ct = o.oligoNM * 1e-9;
    const k = selfComp ? ct : ct / 4;
    return { tm: (dH * 1000) / (dS + R * Math.log(k)) - 273.15, dH, dS, selfComplementary: selfComp };
  }

  /** Molecular weight (g/mol) of an unmodified single-stranded DNA oligo with 5'-OH (IDT formula). */
  function oligoMW(seq) {
    const s = clean(seq);
    const bad = invalidChars(s, "ACGT");
    if (bad.length) throw new Error("Molecular weight needs A, C, G and T only (found: " + bad.join(", ") + ").");
    if (!s.length) return NaN;
    const c = counts(s);
    return c.A * 313.21 + c.T * 304.2 + c.C * 289.18 + c.G * 329.21 - 61.96;
  }

  // A260 = 1.0 (1 cm path) corresponds to these concentrations, in ng/µL.
  const A260_FACTOR = { dsDNA: 50, ssDNA: 33, RNA: 40 };

  /** Concentration (ng/µL) from absorbance. factor: ng/µL per A260 unit; dilution: fold dilution of the measured sample. */
  function a260Concentration({ a260, factor, dilution, pathCm }) {
    if (!(a260 >= 0)) throw new Error("A260 must be 0 or more.");
    if (!(factor > 0)) throw new Error("Choose the nucleic acid type or enter a factor.");
    return (a260 / (pathCm || 1)) * factor * (dilution || 1);
  }

  /** Purity ratio guidance (typical values for pure samples). */
  function purityNote(kind, ratio, which) {
    if (!isFinite(ratio)) return "";
    if (which === "260/280") {
      const target = kind === "RNA" ? 2.0 : 1.8;
      if (ratio < target - 0.2) return "Low: possible protein or phenol contamination (pure " + (kind === "RNA" ? "RNA ≈ 2.0" : "DNA ≈ 1.8") + ").";
      if (ratio > target + 0.25) return "High: often RNA in a DNA prep, or an unusual blank.";
      return "Typical for pure " + (kind === "RNA" ? "RNA" : "DNA") + ".";
    }
    if (ratio < 1.8) return "Low: possible carry-over of salts, guanidine, carbohydrate or phenol (pure ≈ 2.0–2.2).";
    if (ratio > 2.4) return "High: check the blank.";
    return "Typical for a clean sample.";
  }

  // Average molecular weights (g/mol) as used by common biochemistry calculators (NEB).
  function polymerMW(kind, length) {
    if (!(length > 0)) throw new Error("Length must be greater than 0.");
    switch (kind) {
      case "dsDNA": return length * 617.96 + 36.04;
      case "ssDNA": return length * 308.97 + 18.02;
      case "RNA": return length * 320.5 + 159.0;
      default: throw new Error("Unknown molecule type: " + kind);
    }
  }
  /** Mass (g) -> moles and copies for a molecule of `length` bp/nt. */
  function massToMoles(kind, length, massG) {
    const mw = polymerMW(kind, length);
    const mol = massG / mw;
    return { mw, mol, copies: mol * AVOGADRO };
  }
  function molesToMass(kind, length, mol) {
    const mw = polymerMW(kind, length);
    return { mw, mass: mol * mw, copies: mol * AVOGADRO };
  }

  /** Free energy of a nearest-neighbour step at 37 °C, kcal/mol: dG = dH - T·dS. */
  function nnFreeEnergy(step) {
    const p = NN[step];
    return p ? p[0] - 310.15 * p[1] / 1000 : null;
  }

  // ---------- secondary structure ----------
  const PAIR = { A: "T", T: "A", G: "C", C: "G" };
  /** Hairpin loop penalties, kcal/mol at 37 °C (SantaLucia & Hicks 2004, rounded). */
  const LOOP = { 3: 5.4, 4: 5.6, 5: 5.7, 6: 5.4, 7: 6.0, 8: 5.5, 9: 6.4, 10: 6.5 };
  const loopPenalty = (n) => (LOOP[n] !== undefined ? LOOP[n] : 6.5 + 1.75 * 0.001987 * 310.15 * Math.log(n / 10));

  /** Free energy of a run of matched pairs, as a stack of nearest neighbours plus initiation. */
  function runEnergy(topRun) {
    if (topRun.length < 2) return 0;
    let dg = 0;
    for (let i = 0; i < topRun.length - 1; i++) dg += nnFreeEnergy(topRun.substr(i, 2)) || 0;
    const init = (b) => (b === "G" || b === "C" ? INIT_GC : INIT_AT);
    for (const b of [topRun[0], topRun[topRun.length - 1]]) {
      const p = init(b);
      dg += p[0] - 310.15 * p[1] / 1000;
    }
    return dg;
  }

  /**
   * Slide seqB (written 3'->5') along seqA (5'->3') and keep the best-binding offset.
   * Returns {dg, offset, pairs, runs} with the matched positions.
   */
  function dimer(a, b) {
    const bRev = b.split("").reverse().join("");          // b 3'->5', under a
    let best = null;
    for (let off = -(bRev.length - 1); off < a.length; off++) {
      const marks = [];
      let anyPair = false;
      for (let i = 0; i < a.length; i++) {
        const j = i - off;
        const matched = j >= 0 && j < bRev.length && PAIR[a[i]] === bRev[j];
        marks.push(matched);
        if (matched) anyPair = true;
      }
      if (!anyPair) continue;
      // Sum the contiguous runs; a single isolated pair contributes nothing but a mismatch bubble.
      let dg = 0, runs = [], run = "";
      for (let i = 0; i <= a.length; i++) {
        if (i < a.length && marks[i]) run += a[i];
        else { if (run.length >= 2) { dg += runEnergy(run); runs.push({ seq: run, end: i - 1 }); } run = ""; }
      }
      if (!runs.length) continue;
      // A dimer that ends at the 3' end of either primer can be extended by the polymerase.
      const last = marks[a.length - 1];
      const bLastPaired = marks[(bRev.length - 1) + off] === true;
      if (best === null || dg < best.dg) best = { dg, offset: off, marks, runs, threePrimeA: last, threePrimeB: bLastPaired, bRev };
    }
    return best;
  }

  /** The strongest hairpin: a stem of at least 3 bp with a loop of at least 3 nt. */
  function hairpin(s) {
    let best = null;
    for (let i = 0; i < s.length; i++) {
      for (let j = i + 4; j < s.length; j++) {
        let k = 0;
        while (i + k < j - k - 2 && PAIR[s[i + k]] === s[j - k]) k++;
        if (k < 3) continue;
        const loop = (j - k + 1) - (i + k);
        if (loop < 3) continue;
        const stem = s.substr(i, k);
        const dg = runEnergy(stem) + loopPenalty(loop);
        if (best === null || dg < best.dg) best = { dg, start: i, end: j, stem: k, loop };
      }
    }
    return best;
  }


  // ---------- primer properties ----------
  /** The longest run of one base: "ACGGGGTA" -> 4. A long run mis-anneals by sliding. */
  function maxRun(seq) {
    const s = clean(seq);
    let best = 0, run = 0, prev = "";
    for (const b of s) { run = b === prev ? run + 1 : 1; prev = b; if (run > best) best = run; }
    return best;
  }

  /**
   * 3' end stability: the nearest-neighbour free energy of the last `n` bases, in kcal/mol.
   * Initiation is left out on purpose — this is the stack at the 3' end, not a whole duplex, and it
   * is Primer3's MAX_END_STABILITY quantity. More negative means a 3' end that grips harder, which
   * is what lets a primer extend from a partial match somewhere it should not.
   */
  function endStability(seq, n) {
    const s = clean(seq);
    const k = Math.min(n || 5, s.length);
    const tail = s.slice(s.length - k);
    let dg = 0;
    for (let i = 0; i < tail.length - 1; i++) dg += nnFreeEnergy(tail.substr(i, 2)) || 0;
    return dg;
  }

  /**
   * The GC clamp: a G or C at the very 3' end helps the polymerase start, but more than three G or C
   * in the last five makes that end stick wherever it lands. Returns both so a caller can ask for
   * one and reject the other.
   */
  function gcClamp(seq, n) {
    const s = clean(seq);
    const tail = s.slice(Math.max(0, s.length - (n || 5)));
    return { terminal: /[GC]$/.test(s), count: (tail.match(/[GC]/g) || []).length };
  }

  // ---------- primer design ----------
  const DESIGN_MODES = {
    pcr: { productMin: 200, productMax: 800, tmTarget: 60, tmTol: 3, tmDiffMax: 3,
      maxSelfDimer: -8, maxCrossDimer: -9, maxHairpin: -3, maxEndStability: -9, maxRun: 5 },
    qpcr: { productMin: 80, productMax: 200, tmTarget: 60, tmTol: 2, tmDiffMax: 1.5,
      maxSelfDimer: -6, maxCrossDimer: -7, maxHairpin: -2, maxEndStability: -8, maxRun: 4 },
  };

  /**
   * The cheap half: composition and melting temperature, all linear in the primer's length.
   * Folding a primer on itself and against itself costs far more, so it is left to the step below
   * and only paid for by the candidates that get that far — on a few thousand bases that is the
   * difference between a tool that redraws as you type and one that locks the page for seconds.
   */
  function primerBasics(seq, o) {
    const clamp = gcClamp(seq);
    return { seq, length: seq.length, gc: gcPercent(seq), run: maxRun(seq), endDG: endStability(seq),
      clamp3: clamp.terminal, clampCount: clamp.count,
      tm: tmNearestNeighbor(seq, { oligoNM: (o && o.oligoNM) || 250, naMM: (o && o.naMM) || 50 }).tm };
  }

  /** The expensive half: what the primer does to itself. */
  function primerStructure(p) {
    const self = dimer(p.seq, p.seq);
    const hp = hairpin(p.seq);
    p.selfDimerDG = self ? self.dg : 0;
    p.hairpinDG = hp ? hp.dg : 0;
    return p;
  }

  /** Everything about one candidate, for a caller that wants the lot. */
  function primerProperties(seq, o) { return primerStructure(primerBasics(seq, o)); }

  /**
   * Design PCR or qPCR primer pairs over a template.
   *
   * Candidates are every substring in the length range, kept only if each property is inside its
   * limit; pairs are then every forward and reverse whose product length fits, scored and sorted.
   * The score is a penalty: distance from the target Tm, distance from 50% GC, how far the product
   * is from the middle of the wanted range, and what the dimer and hairpin energies cost. Nothing
   * about it is Primer3's scoring, and it is not trying to be — the thermodynamics underneath are
   * the same SantaLucia (1998) values, but which pair comes out on top is a judgement, and the
   * numbers that judgement rests on are all shown so they can be disagreed with.
   *
   * When nothing survives, `rejected` says what did the rejecting, so the caller can tell the user
   * which limit to relax rather than showing an empty table.
   */
  function designPrimers(template, opts) {
    const o = Object.assign({
      mode: "pcr", lenMin: 18, lenMax: 24, gcMin: 40, gcMax: 60,
      requireClamp: true, maxPairs: 5, oligoNM: 250, naMM: 50,
    }, DESIGN_MODES[(opts && opts.mode) || "pcr"], opts || {});

    const full = clean(template);
    const bad = invalidChars(full, "ACGT");
    if (bad.length) throw new Error("The template needs A, C, G and T only (found: " + bad.join(", ") + ").");
    const from = Math.max(0, (o.regionStart || 1) - 1);
    const to = Math.min(full.length, o.regionEnd || full.length);
    const seq = full.slice(from, to);
    if (seq.length < o.productMin) {
      throw new Error(`The template region is ${seq.length} bases, shorter than the smallest product you asked for (${o.productMin} bp).`);
    }
    if (o.lenMin < 10 || o.lenMax < o.lenMin) throw new Error("The primer length range makes no sense.");

    const rejected = { tm: 0, gc: 0, run: 0, clamp: 0, hairpin: 0, selfDimer: 0, endStability: 0, crossDimer: 0 };
    const tmLo = o.tmTarget - o.tmTol, tmHi = o.tmTarget + o.tmTol;

    // Composition and Tm first, because they turn away most candidates for the price of reading the
    // sequence once; only what survives is folded, which is the part that costs.
    function keepBasic(p) {
      let ok = true;
      if (p.tm < tmLo || p.tm > tmHi) { rejected.tm++; ok = false; }
      if (p.gc < o.gcMin || p.gc > o.gcMax) { rejected.gc++; ok = false; }
      if (p.run > o.maxRun) { rejected.run++; ok = false; }
      if (o.requireClamp && !p.clamp3) { rejected.clamp++; ok = false; }
      if (p.clampCount > 3) { rejected.clamp++; ok = false; }
      if (p.endDG < o.maxEndStability) { rejected.endStability++; ok = false; }
      return ok;
    }
    function keepStructure(p) {
      let ok = true;
      if (p.hairpinDG < o.maxHairpin) { rejected.hairpin++; ok = false; }
      if (p.selfDimerDG < o.maxSelfDimer) { rejected.selfDimer++; ok = false; }
      return ok;
    }

    const forwards = [], reverses = [];
    for (let i = 0; i + o.lenMin <= seq.length; i++) {
      for (let L = o.lenMin; L <= o.lenMax && i + L <= seq.length; L++) {
        const f = seq.substr(i, L);
        const pf = primerBasics(f, o);
        if (keepBasic(pf) && keepStructure(primerStructure(pf))) {
          forwards.push(Object.assign(pf, { start: from + i, end: from + i + L - 1, strand: 1 }));
        }
        // The reverse primer is the reverse complement of the same stretch; its 3' end sits at i.
        const pr = primerBasics(reverseComplement(f), o);
        if (keepBasic(pr) && keepStructure(primerStructure(pr))) {
          reverses.push(Object.assign(pr, { start: from + i, end: from + i + L - 1, strand: -1 }));
        }
      }
    }

    // Pair by product length. Reverses are sorted by where they end on the template, so for each
    // forward only the slice that gives an allowed product is looked at, rather than all of them.
    reverses.sort((a, b) => a.end - b.end);
    const ends = reverses.map((r) => r.end);
    const lower = (v) => { let lo = 0, hi = ends.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ends[m] < v) lo = m + 1; else hi = m; } return lo; };
    const midProduct = (o.productMin + o.productMax) / 2;
    // Checking one forward against one reverse for a cross dimer costs about as much as everything
    // else about that pair put together, and on a few thousand bases there are hundreds of thousands
    // of pairs. So the pairs are first scored on what is already known — the two melting
    // temperatures, the composition, the product length — and only the best few hundred of those are
    // ever folded against each other. A pair good enough to be in the final five is in that shortlist
    // on the cheap score alone unless its cross dimer is what makes it good, which cannot happen:
    // the cross dimer only ever counts against a pair.
    const SHORTLIST = Math.max(200, o.maxPairs * 40);
    const partial = [];
    let considered = 0;
    for (const f of forwards) {
      const a = lower(f.start + o.productMin - 1), b = lower(f.start + o.productMax);
      for (let k = a; k < b; k++) {
        const r = reverses[k];
        if (r.start <= f.end) continue;                       // the two primers must not overlap
        const dTm = Math.abs(f.tm - r.tm);
        if (dTm > o.tmDiffMax) continue;
        considered++;
        const product = r.end - f.start + 1;
        const base =
          Math.abs(f.tm - o.tmTarget) + Math.abs(r.tm - o.tmTarget) + 2 * dTm +
          (Math.abs(f.gc - 50) + Math.abs(r.gc - 50)) / 10 +
          Math.abs(product - midProduct) / Math.max(1, o.productMax - o.productMin) +
          Math.max(0, -f.hairpinDG - 1) / 2 + Math.max(0, -r.hairpinDG - 1) / 2;
        partial.push({ f, r, product, dTm, base });
      }
    }
    partial.sort((a, b) => a.base - b.base);

    const pairs = [];
    for (const c of partial.slice(0, SHORTLIST)) {
      const cross = dimer(c.f.seq, c.r.seq);
      const crossDG = cross ? cross.dg : 0;
      if (crossDG < o.maxCrossDimer) { rejected.crossDimer++; continue; }
      pairs.push({ forward: c.f, reverse: c.r, product: c.product, dTm: c.dTm, crossDimerDG: crossDG,
        penalty: c.base + Math.max(0, -crossDG - 3) / 2,
        risk: dimerRisk(Math.min(crossDG, c.f.selfDimerDG, c.r.selfDimerDG)) });
    }
    pairs.sort((a, b) => a.penalty - b.penalty);

    // Five rows should be five designs. A primer shifted by a base, or the same reverse paired with
    // four different forwards, is one design wearing hats, so each 3' end is used once across the
    // list and anything sharing one is passed over however good its score.
    const usedF = new Set(), usedR = new Set(), top = [];
    for (const p of pairs) {
      if (usedF.has(p.forward.end) || usedR.has(p.reverse.start)) continue;
      usedF.add(p.forward.end); usedR.add(p.reverse.start);
      top.push(p);
      if (top.length >= o.maxPairs) break;
    }
    return { pairs: top, candidates: { forward: forwards.length, reverse: reverses.length },
      considered, rejected, region: { start: from + 1, end: to },
      templateGC: gcPercent(seq), settings: o };
  }

  /** A word for how much a duplex of this energy matters, so a table can say more than a number. */
  function dimerRisk(dg) {
    if (dg > -4) return "low";
    if (dg > -7) return "moderate";
    return "high";
  }


  // ---------- oligo diagnostics and the bulk order table ----------
  /**
   * Hairpin, self-dimer and cross-dimer energies for a set of oligos, from the same SantaLucia (1998)
   * nearest-neighbour stacks used above. Scope: only perfectly matched stems are searched (no mismatches,
   * bulges or internal loops beyond the simple loop term) and the salt is the fixed 1 M reference of the
   * table, so the numbers rank oligos against each other; they are not a measured or full-fold prediction.
   * list: [{ name, seq }]. Returns { oligos, cross } where cross holds every pair a x b (a before b).
   */
  function oligoDiagnostics(list, opts) {
    const o = Object.assign({ oligoNM: 250, naMM: 50 }, opts || {});
    const oligos = (list || []).map((x) => {
      const seq = clean(x.seq);
      const hp = seq.length >= 8 ? hairpin(seq) : null;
      const sd = seq.length >= 4 ? dimer(seq, seq) : null;
      const tm = seq.length >= 2 ? tmNearestNeighbor(seq, o).tm : null;
      const hairpinDG = hp ? hp.dg : 0, selfDimerDG = sd ? sd.dg : 0;
      return { name: x.name, seq, length: seq.length, gc: gcPercent(seq), tm, hairpinDG, hairpin: hp, selfDimerDG,
        selfDimer3p: !!(sd && sd.threePrimeA), risk: dimerRisk(Math.min(selfDimerDG, hairpinDG)) };
    });
    const cross = [];
    for (let i = 0; i < oligos.length; i++) {
      for (let j = i + 1; j < oligos.length; j++) {
        const d = dimer(oligos[i].seq, oligos[j].seq);
        const dg = d ? d.dg : 0;
        cross.push({ a: oligos[i].name, b: oligos[j].name, dg, threePrime: !!(d && (d.threePrimeA || d.threePrimeB)), risk: dimerRisk(dg) });
      }
    }
    return { oligos, cross };
  }

  const csvCell = (v) => {
    let t = v === null || v === undefined ? "" : String(v);
    // A leading = + - @ would be run as a formula by a spreadsheet; a quote keeps it text.
    if (/^[=+\-@]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = "'" + t;
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  /** A bulk oligo order sheet (CSV, CRLF) from the diagnostics: name, sequence 5'->3', length, GC, Tm, energies, notes. */
  const z1 = (v) => (Math.abs(v) < 0.05 ? 0 : v).toFixed(1);
  function orderCsv(diag) {
    const head = ["Name", "Sequence_5to3", "Length_nt", "GC_percent", "Tm_C", "Hairpin_dG_kcal_mol", "Self_dimer_dG_kcal_mol", "Notes"];
    const rows = diag.oligos.map((x) => {
      const notes = [];
      if (x.hairpinDG < -3) notes.push("hairpin");
      if (x.selfDimerDG < -6) notes.push("self-dimer");
      if (x.selfDimer3p && x.selfDimerDG < -4) notes.push("3' end can extend on itself");
      for (const c of diag.cross) if ((c.a === x.name || c.b === x.name) && c.dg < -7) notes.push("cross-dimer with " + (c.a === x.name ? c.b : c.a));
      return [x.name, x.seq, x.length, x.gc.toFixed(1), x.tm === null ? "" : x.tm.toFixed(1), z1(x.hairpinDG), z1(x.selfDimerDG), notes.join("; ")];
    });
    return [head].concat(rows).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  const api = { AVOGADRO, A260_FACTOR, clean, invalidChars, complement, reverseComplement, counts, gcPercent,
    tmWallace, tmNearestNeighbor, oligoMW, a260Concentration, purityNote, polymerMW, massToMoles, molesToMass,
    NN, INIT_GC, INIT_AT, nnFreeEnergy, dimer, hairpin, runEnergy, loopPenalty,
    maxRun, endStability, gcClamp, primerBasics, primerStructure, primerProperties, designPrimers, dimerRisk, DESIGN_MODES, oligoDiagnostics, orderCsv };
  root.XK = root.XK || {};
  root.XK.nucleic = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
