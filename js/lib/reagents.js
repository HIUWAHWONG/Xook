/* Common wet-lab reagents: names, synonyms, hydrate states and the weighing tips that follow from a mass.

   The molecular weight calculator accepts a formula or a bench name. This file is the table that turns
   "Tris", "EDTA" or "SDS" into a formula, and the list of hydrate states each bottle really comes in,
   so the one-click hydrate switch only offers states that exist on a shelf.

   Every `formula` is the anhydrous (or free-acid) form; `waters` lists the hydrate states offered and
   `def` is the one a name resolves to when nothing more specific is typed (the form most commonly
   sold as the reagent-grade bottle). A formula typed on its own is always taken literally: "CaCl2" is
   anhydrous, never silently promoted to the dihydrate. Pure functions only, no DOM. */
(function (root) {
  "use strict";

  const CATEGORIES = ["Salts", "Buffers", "Detergents & Chelators", "Sugars & Media"];

  // [id, category, display name, formula, hydrate water counts, default water count, extra names]
  const ROWS = [
    ["nacl", 0, "Sodium chloride", "NaCl", [0], 0, ["table salt"]],
    ["kcl", 0, "Potassium chloride", "KCl", [0], 0, []],
    ["mgcl2", 0, "Magnesium chloride", "MgCl2", [0, 6], 6, []],
    ["cacl2", 0, "Calcium chloride", "CaCl2", [0, 2, 6], 2, []],
    ["na2hpo4", 0, "Sodium phosphate dibasic", "Na2HPO4", [0, 2, 7, 12], 7, ["disodium phosphate", "disodium hydrogen phosphate", "dibasic sodium phosphate"]],
    ["nah2po4", 0, "Sodium phosphate monobasic", "NaH2PO4", [0, 1, 2], 1, ["monosodium phosphate", "sodium dihydrogen phosphate", "monobasic sodium phosphate"]],
    ["kh2po4", 0, "Potassium phosphate monobasic", "KH2PO4", [0], 0, ["monopotassium phosphate", "potassium dihydrogen phosphate"]],
    ["cuso4", 0, "Copper sulfate", "CuSO4", [0, 5], 5, ["cupric sulfate", "copper(II) sulfate", "copper sulphate"]],
    ["mgso4", 0, "Magnesium sulfate", "MgSO4", [0, 7], 7, ["epsom salt", "magnesium sulphate"]],
    ["feso4", 0, "Iron(II) sulfate", "FeSO4", [0, 7], 7, ["ferrous sulfate", "ferrous sulphate"]],
    ["znso4", 0, "Zinc sulfate", "ZnSO4", [0, 7], 7, ["zinc sulphate"]],
    ["mncl2", 0, "Manganese chloride", "MnCl2", [0, 4], 4, ["manganese(II) chloride"]],
    ["nh42so4", 0, "Ammonium sulfate", "(NH4)2SO4", [0], 0, ["ammonium sulphate"]],
    ["naoac", 0, "Sodium acetate", "C2H3NaO2", [0, 3], 0, ["naoac", "naac", "sodium ethanoate"]],
    ["nahco3", 0, "Sodium bicarbonate", "NaHCO3", [0], 0, ["sodium hydrogen carbonate", "baking soda"]],
    ["naoh", 0, "Sodium hydroxide", "NaOH", [0], 0, ["caustic soda"]],
    ["borax", 0, "Sodium tetraborate", "Na2B4O7", [0, 5, 10], 10, ["borax", "sodium borate"]],

    ["tris", 1, "Tris base", "C4H11NO3", [0], 0, ["tris", "tris(hydroxymethyl)aminomethane", "tromethamine"]],
    ["tris-hcl", 1, "Tris-HCl", "C4H12ClNO3", [0], 0, ["tris hydrochloride", "tris chloride"]],
    ["hepes", 1, "HEPES", "C8H18N2O4S", [0], 0, []],
    ["mops", 1, "MOPS", "C7H15NO4S", [0], 0, []],
    ["mes", 1, "MES", "C6H13NO4S", [0], 0, []],
    ["pipes", 1, "PIPES", "C8H18N2O6S2", [0], 0, []],
    ["glycine", 1, "Glycine", "C2H5NO2", [0], 0, []],
    ["bicine", 1, "Bicine", "C6H13NO4", [0], 0, []],
    ["imidazole", 1, "Imidazole", "C3H4N2", [0], 0, []],
    ["boric-acid", 1, "Boric acid", "H3BO3", [0], 0, []],
    ["citric-acid", 1, "Citric acid", "C6H8O7", [0, 1], 0, []],
    ["na3citrate", 1, "Trisodium citrate", "C6H5Na3O7", [0, 2], 2, ["sodium citrate"]],

    ["sds", 2, "SDS", "C12H25NaO4S", [0], 0, ["sodium dodecyl sulfate", "sodium dodecyl sulphate", "sodium lauryl sulfate"]],
    ["edta", 2, "EDTA free acid", "C10H16N2O8", [0], 0, ["edta", "edta acid", "edta free acid", "ethylenediaminetetraacetic acid"]],
    ["edta-na2", 2, "EDTA disodium", "C10H14N2Na2O8", [0, 2], 2, ["edta-na2", "na2edta", "edta 2na", "disodium edta", "edta disodium", "edta disodium dihydrate"]],
    ["egta", 2, "EGTA", "C14H24N2O10", [0], 0, []],
    ["doc", 2, "Sodium deoxycholate", "C24H39NaO4", [0], 0, ["deoxycholate", "doc"]],
    ["chaps", 2, "CHAPS", "C32H58N2O7S", [0], 0, []],
    ["dtt", 2, "DTT", "C4H10O2S2", [0], 0, ["dithiothreitol"]],
    ["urea", 2, "Urea", "CH4N2O", [0], 0, []],
    ["guhcl", 2, "Guanidine HCl", "CH6ClN3", [0], 0, ["guanidine hydrochloride", "guanidinium chloride"]],

    ["glucose", 3, "Glucose", "C6H12O6", [0, 1], 0, ["d-glucose", "dextrose", "anhydrous glucose"]],
    ["sucrose", 3, "Sucrose", "C12H22O11", [0], 0, []],
    ["lactose", 3, "Lactose", "C12H22O11", [0, 1], 1, []],
    ["trehalose", 3, "Trehalose", "C12H22O11", [0, 2], 2, []],
    ["mannitol", 3, "Mannitol", "C6H14O6", [0], 0, []],
    ["sorbitol", 3, "Sorbitol", "C6H14O6", [0], 0, []],
    ["glycerol", 3, "Glycerol", "C3H8O3", [0], 0, ["glycerin"]],
    ["iptg", 3, "IPTG", "C9H18O5S", [0], 0, ["isopropyl thiogalactoside", "isopropyl beta-d-thiogalactopyranoside"]],
  ];

  const LIBRARY = ROWS.map(([id, cat, name, formula, waters, def, names]) =>
    ({ id, category: CATEGORIES[cat], name, formula, waters, def, names }));

  const PREFIX = { 1: "mono", 2: "di", 3: "tri", 4: "tetra", 5: "penta", 6: "hexa", 7: "hepta", 8: "octa", 9: "nona", 10: "deca", 12: "dodeca" };

  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

  // name -> entry; the first entry that claims a name keeps it.
  const BY_NAME = new Map();
  for (const e of LIBRARY) {
    for (const n of [e.name, e.id].concat(e.names)) { const k = norm(n); if (k && !BY_NAME.has(k)) BY_NAME.set(k, e); }
  }
  // base formula -> first entry with it (sucrose before lactose and trehalose, which share C12H22O11).
  const BY_FORMULA = new Map();
  for (const e of LIBRARY) if (!BY_FORMULA.has(e.formula)) BY_FORMULA.set(e.formula, e);

  /** "5" -> "·5H2O", 0 -> "" (the text appended to a formula). */
  function waterSuffix(n) { return n > 0 ? "\u00B7" + (n === 1 ? "" : n) + "H2O" : ""; }
  /** The formula text for an entry at a hydrate state. */
  function formulaFor(entry, waters) { return entry.formula + waterSuffix(waters || 0); }
  /** "hexahydrate", "dihydrate"; "" for anhydrous. */
  function hydrateName(n) { return n > 0 ? (PREFIX[n] || n + "-") + "hydrate" : ""; }

  /**
   * What a typed text means. Returns null when it is neither a library name nor a library formula
   * (a formula the library does not know is still a perfectly good formula, it just gets no badge).
   * Otherwise { entry, waters, formula, via }: `formula` is the text to weigh, `via` is "name" or "formula".
   */
  function resolve(text) {
    const raw = String(text || "").trim();
    if (!raw) return null;
    const byName = BY_NAME.get(norm(raw));
    // A formula, with or without water: CaCl2, CaCl2·2H2O, CaCl2.2H2O, CaCl2*2H2O.
    const compact = raw.replace(/\s+/g, "");
    const m = /^(.+?)[\u00B7\u2022\u2219\u22C5*.](\d*)H2O$/.exec(compact);
    const base = m ? m[1] : compact;
    const entry = BY_FORMULA.get(base);
    if (entry) {
      const waters = m ? (m[2] === "" ? 1 : parseInt(m[2], 10)) : 0;
      return { entry, waters, formula: formulaFor(entry, waters), via: "formula" };
    }
    if (byName) return { entry: byName, waters: byName.def, formula: formulaFor(byName, byName.def), via: "name" };
    return null;
  }

  /** The label shown under the input: "Magnesium chloride hexahydrate · MgCl2·6H2O". */
  function badgeText(r) {
    if (!r) return "";
    const hy = hydrateName(r.waters);
    return r.entry.name + (hy ? " " + hy : "") + " \u00B7 " + r.formula;
  }

  /** Mass to weigh from the theoretical (pure) mass and a purity in percent: adjusted = theoretical / (purity / 100). */
  function adjustForPurity(theoreticalG, purityPct) {
    const p = Number(purityPct);
    if (!(theoreticalG >= 0) || !(p > 0) || p > 100) throw new Error("Purity has to be greater than 0 and at most 100%.");
    return theoreticalG / (p / 100);
  }

  /** Weighing advice from the mass in grams: "low" under 10 mg, "high" over 50 g, otherwise null. */
  function weighingTip(massG) {
    if (!(massG > 0)) return null;
    if (massG < 0.01) return "low";
    if (massG > 50) return "high";
    return null;
  }

  const api = { CATEGORIES, LIBRARY, resolve, formulaFor, waterSuffix, hydrateName, badgeText, adjustForPurity, weighingTip, norm };
  root.XK = root.XK || {};
  root.XK.reagents = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
