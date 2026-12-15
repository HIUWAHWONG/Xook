/* Xook - solution calculations: molarity, dilution (C1V1 = C2V2), serial dilution.
 * All functions take and return base units (g, L, mol/L) unless noted. */
(function (root) {
  "use strict";
  const U = typeof module !== "undefined" && module.exports ? require("./units.js") : root.XK.units;

  function positive(name, v) {
    if (!(typeof v === "number" && isFinite(v) && v > 0)) throw new Error(name + " must be a number greater than 0.");
  }

  /** Molarity: mass (g) = concentration (mol/L) × volume (L) × MW (g/mol). Give any three; returns all four. */
  function molarity({ mass, volume, conc, mw }) {
    positive("Molecular weight", mw);
    const missing = [mass, volume, conc].filter((v) => v === undefined || v === null || isNaN(v)).length;
    if (missing !== 1) throw new Error("Enter exactly two of mass, volume and concentration.");
    if (mass === undefined || mass === null || isNaN(mass)) {
      positive("Volume", volume); positive("Concentration", conc);
      mass = conc * volume * mw;
    } else if (volume === undefined || volume === null || isNaN(volume)) {
      positive("Mass", mass); positive("Concentration", conc);
      volume = mass / (mw * conc);
    } else {
      positive("Mass", mass); positive("Volume", volume);
      conc = mass / (mw * volume);
    }
    return { mass, volume, conc, mw, moles: conc * volume };
  }

  /** C1·V1 = C2·V2. Concentrations are [value, unit] pairs of the same family; volumes in L.
   * Leave exactly one of c1, v1, c2, v2 empty (null). Returns all four in base units plus the diluent volume. */
  function dilution({ c1, c1Unit, v1, c2, c2Unit, v2 }) {
    if (U.concFamily(c1Unit) !== U.concFamily(c2Unit)) {
      throw new Error("Stock and final concentration must use the same kind of unit (e.g. both molar or both mass/volume).");
    }
    const vals = { c1: c1, v1: v1, c2: c2, v2: v2 };
    const empty = Object.keys(vals).filter((k) => vals[k] === null || vals[k] === undefined || isNaN(vals[k]));
    if (empty.length !== 1) throw new Error("Leave exactly one value empty: it will be calculated.");
    let C1 = empty[0] === "c1" ? null : U.concToBase(c1, c1Unit);
    let C2 = empty[0] === "c2" ? null : U.concToBase(c2, c2Unit);
    let V1 = v1, V2 = v2;
    for (const [k, v] of [["Stock concentration", C1], ["Stock volume", V1], ["Final concentration", C2], ["Final volume", V2]]) {
      if (v !== null && v !== undefined && !isNaN(v)) positive(k, v);
    }
    switch (empty[0]) {
      case "c1": C1 = (C2 * V2) / V1; break;
      case "v1": V1 = (C2 * V2) / C1; break;
      case "c2": C2 = (C1 * V1) / V2; break;
      case "v2": V2 = (C1 * V1) / C2; break;
    }
    if (C2 > C1 * (1 + 1e-9)) throw new Error("The final concentration cannot be higher than the stock concentration.");
    return { c1: C1, v1: V1, c2: C2, v2: V2, diluent: V2 - V1, factor: C1 / C2, solved: empty[0] };
  }

  /** Serial dilution: `steps` tubes, each diluted `factor`-fold from the previous one, each holding `volume` (L)
   * before its transfer to the next tube. Returns one row per tube. */
  function serialDilution({ stock, factor, steps, volume }) {
    positive("Starting concentration", stock);
    if (!(factor > 1)) throw new Error("Dilution factor must be greater than 1.");
    if (!(Number.isInteger(steps) && steps >= 1 && steps <= 50)) throw new Error("Number of dilutions must be a whole number from 1 to 50.");
    positive("Volume per tube", volume);
    const transfer = volume / factor;
    const rows = [];
    for (let i = 1; i <= steps; i++) {
      rows.push({ tube: i, conc: stock / Math.pow(factor, i), totalFactor: Math.pow(factor, i), transfer, diluent: volume - transfer });
    }
    return rows;
  }

  /* ---------------- percentage strengths ----------------
     A bottle of acid is labelled in percent and a protocol is written in molar. The conversion is
     where the arithmetic goes wrong, because "percent" means three different things depending on
     what is in the bottle. */

  /**
   * Grams of solute in a litre of solution, from a percentage.
   *
   *   % w/v  grams per 100 mL of solution        -> 10 x percent
   *   % w/w  grams per 100 g of solution         -> 10 x percent x solution density (g/mL)
   *   % v/v  mL of solute per 100 mL of solution -> 10 x percent x solute density (g/mL)
   *
   * w/w is the one that needs the bottle's own density, and it is the one every concentrated acid
   * is labelled with: 37% HCl is 37 g of HCl in 100 g of a solution weighing 1.18 g/mL, not in
   * 100 mL. Reading it as w/v puts the answer out by that density, an 18% error on HCl.
   */
  function percentToGramsPerLitre({ percent, kind, density }) {
    positive("Percentage", percent);
    if (percent > 100) throw new Error("A percentage strength cannot be above 100%.");
    if (kind === "wv") return percent * 10;
    positive(kind === "ww" ? "Solution density" : "Solute density", density);
    return percent * 10 * density;
  }

  /** Molar concentration of a solution given as a percentage. */
  function percentToMolar({ percent, kind, density, mw }) {
    positive("Molecular weight", mw);
    const gPerL = percentToGramsPerLitre({ percent, kind, density });
    return { molar: gPerL / mw, gramsPerLitre: gPerL, percent, kind, density, mw };
  }

  /** The percentage a molar concentration corresponds to - the same conversion, backwards. */
  function molarToPercent({ molar, kind, density, mw }) {
    positive("Molecular weight", mw);
    positive("Concentration", molar);
    const gPerL = molar * mw;
    if (kind === "wv") return { percent: gPerL / 10, gramsPerLitre: gPerL, kind, mw };
    positive(kind === "ww" ? "Solution density" : "Solute density", density);
    return { percent: gPerL / (10 * density), gramsPerLitre: gPerL, kind, density, mw };
  }

  /**
   * How much stock and how much solvent make a volume of a weaker solution.
   *
   * Refuses to go upwards: diluting cannot concentrate, and quietly returning a negative volume of
   * solvent is worse than saying so.
   */
  function fromStock({ stockMolar, targetMolar, finalVolumeML }) {
    positive("Stock concentration", stockMolar);
    positive("Target concentration", targetMolar);
    positive("Final volume", finalVolumeML);
    if (targetMolar > stockMolar) {
      throw new Error("The target is stronger than the stock. A dilution only goes down - check the units, or start from a more concentrated stock.");
    }
    const stockML = (targetMolar * finalVolumeML) / stockMolar;
    return { stockML, solventML: finalVolumeML - stockML, foldDilution: stockMolar / targetMolar };
  }

  /**
   * The bottles a lab actually reaches for. `percent` and `density` are the usual supplier figures
   * for the concentrated grade; a particular lot may differ a little and the label wins. `kind` is
   * how that reagent is labelled, which is the part people get wrong.
   */
  const REAGENTS = [
    { id: "hcl", name: "Hydrochloric acid, conc.", formula: "HCl", mw: 36.46, percent: 37, kind: "ww", density: 1.18, hazard: "acid" },
    { id: "h2so4", name: "Sulfuric acid, conc.", formula: "H2SO4", mw: 98.08, percent: 98, kind: "ww", density: 1.84, hazard: "acid" },
    { id: "hno3", name: "Nitric acid, conc.", formula: "HNO3", mw: 63.01, percent: 70, kind: "ww", density: 1.41, hazard: "acid" },
    { id: "h3po4", name: "Phosphoric acid, conc.", formula: "H3PO4", mw: 98.00, percent: 85, kind: "ww", density: 1.69, hazard: "acid" },
    { id: "acetic", name: "Acetic acid, glacial", formula: "CH3COOH", mw: 60.05, percent: 100, kind: "ww", density: 1.05, hazard: "acid" },
    { id: "nh3", name: "Ammonium hydroxide", formula: "NH3 (aq)", mw: 17.03, percent: 28, kind: "ww", density: 0.90, hazard: "base" },
    { id: "naoh", name: "Sodium hydroxide, 50%", formula: "NaOH", mw: 40.00, percent: 50, kind: "ww", density: 1.52, hazard: "base" },
    { id: "sds", name: "SDS, 10%", formula: "C12H25NaO4S", mw: 288.38, percent: 10, kind: "wv", density: null, hazard: null },
    { id: "glycerol", name: "Glycerol, 50%", formula: "C3H8O3", mw: 92.09, percent: 50, kind: "vv", density: 1.26, hazard: null },
    { id: "ethanol", name: "Ethanol, absolute", formula: "C2H5OH", mw: 46.07, percent: 100, kind: "vv", density: 0.789, hazard: null },
    { id: "methanol", name: "Methanol", formula: "CH3OH", mw: 32.04, percent: 100, kind: "vv", density: 0.792, hazard: null },
    { id: "h2o2", name: "Hydrogen peroxide, 30%", formula: "H2O2", mw: 34.01, percent: 30, kind: "ww", density: 1.11, hazard: null },
  ];

  /* ---------------- buffer pH ----------------
     Henderson-Hasselbalch, and the thing it leaves out: a buffer's pKa moves with temperature, so
     the pH you meter at the bench is not the pH in the cold room or the incubator. */

  /**
   * Buffering species. `pKa` is at 25 degrees; `dpKadT` is how far it moves per degree.
   *
   * Tris is the one that matters: -0.028 per degree means a Tris buffer titrated to 8.0 on the
   * bench is 8.6 at 4 degrees and 7.7 at 37. HEPES moves half as much and phosphate barely moves,
   * which is most of the reason phosphate and HEPES are used where temperature changes.
   */
  const BUFFERS = [
    { id: "tris", name: "Tris", pKa: [8.06], dpKadT: [-0.028], range: [7.0, 9.2],
      acid: { name: "Tris-HCl", mw: 157.60 }, base: { name: "Tris base", mw: 121.14 } },
    { id: "hepes", name: "HEPES", pKa: [7.48], dpKadT: [-0.014], range: [6.8, 8.2],
      acid: { name: "HEPES free acid", mw: 238.30 }, base: { name: "HEPES sodium salt", mw: 260.29 } },
    { id: "mes", name: "MES", pKa: [6.15], dpKadT: [-0.011], range: [5.5, 6.7],
      acid: { name: "MES free acid", mw: 195.24 }, base: { name: "MES sodium salt", mw: 217.22 } },
    { id: "mops", name: "MOPS", pKa: [7.20], dpKadT: [-0.013], range: [6.5, 7.9],
      acid: { name: "MOPS free acid", mw: 209.26 }, base: { name: "MOPS sodium salt", mw: 231.25 } },
    { id: "pipes", name: "PIPES", pKa: [6.76], dpKadT: [-0.0085], range: [6.1, 7.5],
      acid: { name: "PIPES free acid", mw: 302.37 }, base: { name: "PIPES disodium salt", mw: 346.33 } },
    { id: "tricine", name: "Tricine", pKa: [8.15], dpKadT: [-0.021], range: [7.4, 8.8],
      acid: { name: "Tricine free acid", mw: 179.17 }, base: { name: "Tricine sodium salt", mw: 201.15 } },
    { id: "bicine", name: "Bicine", pKa: [8.35], dpKadT: [-0.018], range: [7.6, 9.0],
      acid: { name: "Bicine free acid", mw: 163.17 }, base: { name: "Bicine sodium salt", mw: 185.15 } },
    { id: "caps", name: "CAPS", pKa: [10.40], dpKadT: [-0.018], range: [9.7, 11.1],
      acid: { name: "CAPS free acid", mw: 221.32 }, base: { name: "CAPS sodium salt", mw: 243.30 } },
    { id: "imidazole", name: "Imidazole", pKa: [6.95], dpKadT: [-0.020], range: [6.2, 7.8],
      acid: { name: "Imidazole-HCl", mw: 104.54 }, base: { name: "Imidazole", mw: 68.08 } },
    { id: "phosphate", name: "Phosphate", pKa: [2.15, 7.20, 12.35], dpKadT: [-0.005, -0.0028, -0.026], range: [5.8, 8.0],
      acid: { name: "NaH2PO4 (monobasic)", mw: 119.98 }, base: { name: "Na2HPO4 (dibasic)", mw: 141.96 }, useIndex: 1 },
    { id: "acetate", name: "Acetate", pKa: [4.76], dpKadT: [0.0002], range: [3.8, 5.8],
      acid: { name: "Acetic acid", mw: 60.05 }, base: { name: "Sodium acetate", mw: 82.03 } },
    { id: "citrate", name: "Citrate", pKa: [3.13, 4.76, 6.40], dpKadT: [-0.0024, -0.0018, 0.0], range: [3.0, 6.2],
      acid: { name: "Citric acid", mw: 192.12 }, base: { name: "Trisodium citrate", mw: 258.07 }, useIndex: 1 },
    { id: "carbonate", name: "Carbonate", pKa: [6.35, 10.33], dpKadT: [-0.0055, -0.009], range: [9.2, 10.8],
      acid: { name: "NaHCO3 (bicarbonate)", mw: 84.01 }, base: { name: "Na2CO3 (carbonate)", mw: 105.99 }, useIndex: 1 },
    { id: "glycine", name: "Glycine", pKa: [2.35, 9.78], dpKadT: [-0.002, -0.025], range: [8.8, 10.6],
      acid: { name: "Glycine", mw: 75.07 }, base: { name: "Glycine sodium salt", mw: 97.05 }, useIndex: 1 },
    { id: "borate", name: "Borate", pKa: [9.24], dpKadT: [-0.008], range: [8.5, 10.2],
      acid: { name: "Boric acid", mw: 61.83 }, base: { name: "Sodium tetraborate (as borate)", mw: 81.81 } },
  ];

  /** The pKa this buffer works at, and how it sits at a given temperature. */
  function pKaAt(buffer, tempC) {
    const i = buffer.useIndex || 0;
    return buffer.pKa[i] + (buffer.dpKadT[i] || 0) * ((tempC === undefined ? 25 : tempC) - 25);
  }

  /**
   * What to weigh out for a buffer of a given pH, and what that pH becomes at another temperature.
   *
   * Henderson-Hasselbalch gives the ratio: [base]/[acid] = 10^(pH - pKa). Once the two solids are
   * weighed that ratio is fixed, so when the buffer is used at a different temperature only the
   * pKa moves and the pH follows it one for one. Titrating to pH 8.0 with a meter at 22 degrees and
   * then running a Tris column in a 4 degree cold room gives a buffer at pH 8.5, which is a
   * different experiment from the one written down.
   */
  function bufferRecipe({ buffer, pH, totalMolar, volumeML, prepTempC, useTempC }) {
    positive("Total buffer concentration", totalMolar);
    positive("Volume", volumeML);
    if (!(pH > 0) || pH > 14) throw new Error("Enter a pH between 0 and 14.");
    const prepT = prepTempC === undefined || isNaN(prepTempC) ? 25 : prepTempC;
    const useT = useTempC === undefined || isNaN(useTempC) ? prepT : useTempC;

    const pKaPrep = pKaAt(buffer, prepT);
    const ratio = Math.pow(10, pH - pKaPrep);            // base over acid
    const fracBase = ratio / (1 + ratio);
    const litres = volumeML / 1000;
    const molesTotal = totalMolar * litres;
    const molesBase = molesTotal * fracBase;
    const molesAcid = molesTotal - molesBase;

    // The ratio is fixed by what was weighed, so the pH moves exactly as the pKa does.
    const pKaUse = pKaAt(buffer, useT);
    const pHAtUse = pH + (pKaUse - pKaPrep);

    // Van Slyke buffer capacity, in moles of strong base per litre per pH unit.
    const ka = Math.pow(10, -pKaPrep);
    const hPlus = Math.pow(10, -pH);
    const capacity = 2.303 * totalMolar * ((ka * hPlus) / Math.pow(ka + hPlus, 2));

    return {
      buffer, pH, pKaPrep, pKaUse, pHAtUse, prepTempC: prepT, useTempC: useT,
      ratio, fracBase, totalMolar, volumeML,
      base: { ...buffer.base, moles: molesBase, grams: molesBase * buffer.base.mw, molar: molesBase / litres },
      acid: { ...buffer.acid, moles: molesAcid, grams: molesAcid * buffer.acid.mw, molar: molesAcid / litres },
      capacity,
      /** How far the wanted pH sits from the pKa; past about 1 unit the buffer barely buffers. */
      distanceFromPKa: Math.abs(pH - pKaPrep),
    };
  }

  /** The pH a mixture of the two forms gives, which is the same equation run the other way. */
  function bufferPH({ buffer, molesAcid, molesBase, tempC }) {
    if (!(molesAcid > 0) || !(molesBase > 0)) throw new Error("Both the acid and the base form must be present.");
    return pKaAt(buffer, tempC === undefined ? 25 : tempC) + Math.log10(molesBase / molesAcid);
  }

  const api = { molarity, dilution, serialDilution, percentToGramsPerLitre, percentToMolar,
    molarToPercent, fromStock, REAGENTS, BUFFERS, pKaAt, bufferRecipe, bufferPH };
  root.XK = root.XK || {};
  root.XK.solutions = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
