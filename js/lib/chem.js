/* Chemical formulas: parsing them, and what they weigh.

   The reason this is a parser and not a lookup table is hydrates. CuSO4·5H2O and CuSO4 are the same
   entry in most people's heads and 1.56× apart on the balance, and the bottle on the shelf is
   usually the hydrate. Getting that wrong is one of the quietest ways to be 56% out on a
   concentration, so the parser understands the dot and says what it found. */
(function (root) {
  "use strict";

  /* Standard atomic weights, IUPAC 2021. Elements with no stable isotope carry the mass number of
     their longest-lived one, in brackets in the tables; those are included because a few turn up in
     a lab (technetium in imaging, uranium in salts) and leaving them out would reject the formula
     rather than warn about it. */
  const MASS = {
    H: 1.008, He: 4.0026, Li: 6.94, Be: 9.0122, B: 10.81, C: 12.011, N: 14.007, O: 15.999,
    F: 18.998, Ne: 20.180, Na: 22.990, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06,
    Cl: 35.45, Ar: 39.95, K: 39.098, Ca: 40.078, Sc: 44.956, Ti: 47.867, V: 50.942, Cr: 51.996,
    Mn: 54.938, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38, Ga: 69.723, Ge: 72.630,
    As: 74.922, Se: 78.971, Br: 79.904, Kr: 83.798, Rb: 85.468, Sr: 87.62, Y: 88.906, Zr: 91.224,
    Nb: 92.906, Mo: 95.95, Tc: 98, Ru: 101.07, Rh: 102.91, Pd: 106.42, Ag: 107.87, Cd: 112.41,
    In: 114.82, Sn: 118.71, Sb: 121.76, Te: 127.60, I: 126.90, Xe: 131.29, Cs: 132.91, Ba: 137.33,
    La: 138.91, Ce: 140.12, Pr: 140.91, Nd: 144.24, Pm: 145, Sm: 150.36, Eu: 151.96, Gd: 157.25,
    Tb: 158.93, Dy: 162.50, Ho: 164.93, Er: 167.26, Tm: 168.93, Yb: 173.05, Lu: 174.97, Hf: 178.49,
    Ta: 180.95, W: 183.84, Re: 186.21, Os: 190.23, Ir: 192.22, Pt: 195.08, Au: 196.97, Hg: 200.59,
    Tl: 204.38, Pb: 207.2, Bi: 208.98, Po: 209, At: 210, Rn: 222, Fr: 223, Ra: 226, Ac: 227,
    Th: 232.04, Pa: 231.04, U: 238.03, Np: 237, Pu: 244, Am: 243, Cm: 247,
    D: 2.0141, T: 3.0160,          // deuterium and tritium, written as their own symbols
  };

  // The dot between a salt and its water: the interpunct, the bullet, a full stop, or an asterisk,
  // because people type whatever their keyboard offers. A full stop between two digits is a decimal
  // point and not a separator, so CaSO4·0.5H2O keeps its half-water.
  const HYDRATE_DOT = /[·•∙⋅*]/;
  /**
   * Which dots separate a salt from its water.
   *
   * A full stop is ambiguous: in CuSO4.5H2O it is the separator, and in CaSO4·0.5H2O it is a
   * decimal point. The rule is that a real hydrate dot wins — if the formula contains one, full
   * stops in it are decimals; if it contains none, full stops are the separators. So both common
   * spellings read correctly, and the one that is ambiguous either way (CaSO4.0.5H2O) is rejected
   * with a message rather than quietly weighed wrong.
   */
  const splitParts = (text) => (HYDRATE_DOT.test(text) ? text.split(HYDRATE_DOT) : text.split("."));

  /**
   * Parse a formula into a map of element -> atom count.
   *
   * Understands nested brackets of any kind — Ca(NO3)2, K3[Fe(CN)6] — a leading multiplier on a
   * hydrate part, and the dot that separates them. Fractional hydrate counts (CaSO4·0.5H2O) are
   * accepted because the bottles exist.
   */
  function parseFormula(input) {
    const text = String(input || "").replace(/\s+/g, "");
    if (!text) throw new Error("Enter a chemical formula.");
    const parts = splitParts(text).filter((p) => p.length);
    if (!parts.length) throw new Error("Enter a chemical formula.");
    const total = {};
    const pieces = [];
    for (const part of parts) {
      // A hydrate part can carry a count in front: 5H2O, 0.5H2O.
      const m = part.match(/^(\d+(?:\.\d+)?)(.*)$/);
      const multiplier = m ? parseFloat(m[1]) : 1;
      const body = m ? m[2] : part;
      if (!body) throw new Error(`"${part}" is a number with no formula after it.`);
      const counts = parseGroup(body);
      pieces.push({ formula: body, multiplier, counts });
      for (const [el, n] of Object.entries(counts)) total[el] = (total[el] || 0) + n * multiplier;
    }
    return { counts: total, parts: pieces, hydrate: pieces.length > 1 };
  }

  const OPEN = { "(": ")", "[": "]", "{": "}" };
  const CLOSE = new Set([")", "]", "}"]);

  function parseGroup(s) {
    const stack = [{}];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (OPEN[c]) { stack.push({}); i++; continue; }
      if (CLOSE.has(c)) {
        if (stack.length === 1) throw new Error(`"${s}" closes a bracket that was never opened.`);
        const group = stack.pop();
        i++;
        const n = readNumber(s, i); i = n.next;
        const top = stack[stack.length - 1];
        for (const [el, k] of Object.entries(group)) top[el] = (top[el] || 0) + k * n.value;
        continue;
      }
      if (!/[A-Z]/.test(c)) throw new Error(`"${c}" is not the start of an element symbol. Element symbols begin with a capital letter.`);
      let sym = c; i++;
      while (i < s.length && /[a-z]/.test(s[i])) { sym += s[i]; i++; }
      if (!(sym in MASS)) throw new Error(`"${sym}" is not an element.`);
      const n = readNumber(s, i); i = n.next;
      const top = stack[stack.length - 1];
      top[sym] = (top[sym] || 0) + n.value;
    }
    if (stack.length > 1) throw new Error(`"${s}" has a bracket that is never closed.`);
    return stack[0];
  }

  function readNumber(s, i) {
    let j = i;
    while (j < s.length && /[\d.]/.test(s[j])) j++;
    if (j === i) return { value: 1, next: i };
    const v = parseFloat(s.slice(i, j));
    if (!isFinite(v) || v <= 0) throw new Error(`"${s.slice(i, j)}" is not a count.`);
    return { value: v, next: j };
  }

  /**
   * Molecular weight, with the breakdown.
   *
   * `anhydrousMW` is what the salt alone weighs, which is the number a protocol usually quotes and
   * the number that is wrong if the bottle is a hydrate.
   */
  function molecularWeight(input) {
    const parsed = parseFormula(input);
    let mw = 0;
    const breakdown = [];
    for (const [el, n] of Object.entries(parsed.counts)) {
      const mass = MASS[el] * n;
      mw += mass;
      breakdown.push({ element: el, count: n, atomicMass: MASS[el], mass });
    }
    breakdown.sort((a, b) => b.mass - a.mass);
    for (const b of breakdown) b.percent = (b.mass / mw) * 100;

    const salt = parsed.parts[0];
    let anhydrousMW = 0;
    for (const [el, n] of Object.entries(salt.counts)) anhydrousMW += MASS[el] * n * salt.multiplier;
    const waters = parsed.parts.slice(1)
      .filter((p) => Object.keys(p.counts).join("") === "HO" && p.counts.H === 2 && p.counts.O === 1)
      .reduce((t, p) => t + p.multiplier, 0);

    return {
      formula: String(input).trim(), mw, counts: parsed.counts, breakdown,
      hydrate: parsed.hydrate, anhydrousMW, waterCount: waters,
      atoms: Object.values(parsed.counts).reduce((t, n) => t + n, 0),
      parts: parsed.parts.map((p) => p.formula),
    };
  }

  /** Grams to weigh out for a volume at a concentration. The point of knowing the weight. */
  function massFor({ mw, molar, litres }) {
    if (!(mw > 0)) throw new Error("Molecular weight must be greater than 0.");
    if (!(molar > 0)) throw new Error("Concentration must be greater than 0.");
    if (!(litres > 0)) throw new Error("Volume must be greater than 0.");
    return mw * molar * litres;
  }

  const api = { MASS, parseFormula, molecularWeight, massFor };
  root.XK = root.XK || {};
  root.XK.chem = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
