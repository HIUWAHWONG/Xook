/* Xook - everyday bench calculations: centrifuge speed, cell counting and seeding, PCR master mix. */
(function (root) {
  "use strict";

  /** A value that has to be a real number above zero, named so the message says which one. */
  function positive(what, v) {
    if (v === undefined || v === null || isNaN(v) || !(v > 0)) throw new Error(what + " must be greater than 0.");
  }

  // ---- Centrifuge: RCF (x g) = 1.118 x 10^-5 x r (cm) x rpm^2 ----
  const RCF_K = 1.118e-5;
  function rpmToRcf(rpm, radiusCm) {
    if (!(rpm > 0) || !(radiusCm > 0)) throw new Error("Speed and rotor radius must be greater than 0.");
    return RCF_K * radiusCm * rpm * rpm;
  }
  function rcfToRpm(rcf, radiusCm) {
    if (!(rcf > 0) || !(radiusCm > 0)) throw new Error("Force and rotor radius must be greater than 0.");
    return Math.sqrt(rcf / (RCF_K * radiusCm));
  }

  /**
   * The force at the three radii a rotor manual quotes: r_max (bottom of the tube), r_av (middle of the liquid column,
   * the mean of r_min and r_max) and r_min (top of the liquid). r_min is optional; without it only r_max is returned.
   */
  function radiiRcf(rpm, rmaxCm, rminCm) {
    const out = { rmax: { r: rmaxCm, g: rpmToRcf(rpm, rmaxCm) }, rav: null, rmin: null };
    if (rminCm > 0 && rminCm < rmaxCm) {
      const rav = (rminCm + rmaxCm) / 2;
      out.rav = { r: rav, g: rpmToRcf(rpm, rav) };
      out.rmin = { r: rminCm, g: rpmToRcf(rpm, rminCm) };
    }
    return out;
  }

  // ---- Hemocytometer ----
  /** Cells/mL from a hemocytometer: mean count per large (1 mm^2) square x dilution factor x 10^4.
   * live, dead: total counted in `squares` large squares (dead optional, e.g. trypan blue). */
  function hemocytometer({ live, dead, squares, dilution }) {
    if (!(live >= 0)) throw new Error("Enter the number of live cells counted.");
    if (!(Number.isInteger(squares) && squares >= 1)) throw new Error("Number of squares counted must be a whole number of 1 or more.");
    if (!(dilution >= 1)) throw new Error("Dilution factor must be 1 or more (1:1 trypan blue = 2).");
    const d = dead >= 0 ? dead : 0;
    const liveMl = (live / squares) * dilution * 1e4;
    const totalMl = ((live + d) / squares) * dilution * 1e4;
    return { liveMl, totalMl, viability: live + d > 0 ? (live / (live + d)) * 100 : NaN, perSquare: live / squares };
  }

  /** Volume of cell suspension (mL) needed to seed `wells` wells with `cellsPerWell` cells each,
   * in `volumePerWell` mL, plus `extraPct` % to cover pipetting loss. */
  function seeding({ cellsPerMl, cellsPerWell, wells, volumePerWell, extraPct }) {
    if (!(cellsPerMl > 0)) throw new Error("Cell concentration must be greater than 0.");
    if (!(cellsPerWell > 0) || !(Number.isInteger(wells) && wells >= 1) || !(volumePerWell > 0)) {
      throw new Error("Cells per well, number of wells and volume per well must be greater than 0.");
    }
    const factor = 1 + (extraPct > 0 ? extraPct : 0) / 100;
    const totalCells = cellsPerWell * wells * factor;
    const totalVolume = volumePerWell * wells * factor;
    const suspension = totalCells / cellsPerMl;
    if (suspension > totalVolume * (1 + 1e-9)) {
      throw new Error("The cells are too dilute: you would need more suspension than the total volume. Spin down and resuspend in less medium.");
    }
    return { totalCells, totalVolume, suspension, medium: totalVolume - suspension, targetPerMl: cellsPerWell / volumePerWell };
  }

  // ---- PCR master mix ----
  /** components: [{name, perRxn (µL)}]; water fills each reaction up to rxnVolume minus template. */
  function masterMix({ components, reactions, extraPct, rxnVolume, templateVolume }) {
    if (!(Number.isInteger(reactions) && reactions >= 1)) throw new Error("Number of reactions must be a whole number of 1 or more.");
    if (!(rxnVolume > 0)) throw new Error("Reaction volume must be greater than 0.");
    const tpl = templateVolume > 0 ? templateVolume : 0;
    const used = components.reduce((s, c) => s + (c.perRxn > 0 ? c.perRxn : 0), 0);
    const water = rxnVolume - tpl - used;
    if (water < -1e-9) throw new Error("The components add up to more than the reaction volume.");
    const n = reactions * (1 + (extraPct > 0 ? extraPct : 0) / 100);
    const rows = components.filter((c) => c.perRxn > 0).map((c) => ({ name: c.name, perRxn: c.perRxn, total: c.perRxn * n }));
    rows.push({ name: "Nuclease-free water", perRxn: Math.max(0, water), total: Math.max(0, water) * n });
    const mixPerRxn = rxnVolume - tpl;
    return { rows, reactionsWithExtra: n, mixPerRxn, mixTotal: mixPerRxn * n, templateVolume: tpl };
  }

  /* ---------------- transformation ---------------- */

  /**
   * Transformation efficiency, in colonies per microgram of plasmid DNA.
   *
   *   CFU/ug = colonies x dilutionFactor / (DNA in ug x fraction of the recovery plated)
   *
   * The two corrections are the ones people leave out. Only part of the recovery goes on the plate,
   * so the colonies counted come from only that part of the DNA; and if the aliquot was diluted
   * first, each colony stands for that many cells. Leaving either out understates the result, often
   * by ten or a hundred fold, which is how a perfectly good batch of competent cells gets thrown.
   */
  function transformationEfficiency({ dnaNg, recoveryUL, platedUL, dilutionFactor, colonies }) {
    positive("DNA amount", dnaNg);
    positive("Recovery volume", recoveryUL);
    positive("Plated volume", platedUL);
    const dil = dilutionFactor === undefined || dilutionFactor === null || isNaN(dilutionFactor) ? 1 : dilutionFactor;
    positive("Dilution factor", dil);
    if (colonies === undefined || colonies === null || isNaN(colonies) || colonies < 0) {
      throw new Error("Enter the number of colonies counted (0 or more).");
    }
    if (platedUL > recoveryUL) {
      throw new Error("You cannot plate more than the whole transformation. Check the recovery and plated volumes.");
    }
    const fractionPlated = platedUL / recoveryUL;
    const dnaUg = dnaNg / 1000;
    const effective = colonies * dil;
    const efficiency = effective / (dnaUg * fractionPlated);
    return {
      efficiency, fractionPlated, dnaUg, dilutionFactor: dil,
      coloniesCounted: colonies,
      /** What the whole recovery would have given, which is the number people actually want. */
      totalTransformants: effective / fractionPlated,
      dnaPlatedNg: dnaNg * fractionPlated,
    };
  }

  /**
   * What a transformation efficiency means, and what to look at if it is poor.
   *
   * The count bands come from plate counting rather than from transformation: under about 30
   * colonies the Poisson scatter on a single plate is wide enough that the number is a guess, and
   * over about 300 colonies merge and are undercounted. Both are reasons to repeat the plating at
   * a different dilution rather than to doubt the cells.
   */
  const COMPETENCE_GRADES = [
    { min: 1e9, label: "Electrocompetent, high efficiency", note: "The range good electrocompetent cells reach. Library-scale work needs this." },
    { min: 1e7, label: "Commercial chemically competent", note: "The usual range for a bought cloning strain. Routine ligations and plasmid preps are comfortable here." },
    { min: 1e5, label: "Home-made chemically competent", note: "The usual range for cells made at the bench. Fine for re-transforming an intact plasmid, thin for a ligation." },
    { min: 0, label: "Below the usual range", note: "Something is wrong rather than merely weak." },
  ];

  function transformationNotes(r) {
    const out = [];
    if (r.coloniesCounted > 300) {
      out.push({ level: "warn", text: "Over 300 colonies on one plate: they start to merge and the count runs low, so this efficiency is an underestimate. Plate a smaller volume or a further dilution and count again." });
    } else if (r.coloniesCounted > 0 && r.coloniesCounted < 30) {
      out.push({ level: "warn", text: "Under 30 colonies on one plate: the Poisson scatter alone is about " + Math.round(100 / Math.sqrt(r.coloniesCounted)) + "% at this count, so treat the figure as an order of magnitude, not a measurement. Plate more of the recovery." });
    }
    if (r.coloniesCounted === 0) {
      out.push({ level: "warn", text: "No colonies. Before anything else, check that the plate's antibiotic matches the plasmid's marker and that a positive control transformed on the same day." });
    } else if (r.efficiency < 1e5) {
      out.push({ level: "warn", text: "Below 1e5 CFU/ug is low for any preparation. The usual causes, in order: cells thawed before the DNA went in or warmed during the heat shock; salt carried over from a ligation (dialyse or clean up the ligation first); or cells that have been through a freeze-thaw." });
    }
    const grade = COMPETENCE_GRADES.find((g) => r.efficiency >= g.min);
    return { notes: out, grade };
  }

  /* ---------------- transfection ---------------- */

  /**
   * The vessels people transfect in, with the DNA and the dilution volume per well that the
   * Lipofectamine and PEI protocols give for them. Growth area is the real quantity underneath:
   * everything else in a protocol scales with it, which is why the numbers look arbitrary until
   * you divide by it.
   */
  const VESSELS = [
    { id: "96w", name: "96-well plate", areaCm2: 0.32, dnaUg: 0.1, diluentUL: 10, mediumUL: 100 },
    { id: "48w", name: "48-well plate", areaCm2: 0.95, dnaUg: 0.25, diluentUL: 25, mediumUL: 250 },
    { id: "24w", name: "24-well plate", areaCm2: 1.9, dnaUg: 0.5, diluentUL: 50, mediumUL: 500 },
    { id: "12w", name: "12-well plate", areaCm2: 3.8, dnaUg: 1.0, diluentUL: 100, mediumUL: 1000 },
    { id: "6w", name: "6-well plate", areaCm2: 9.6, dnaUg: 2.5, diluentUL: 125, mediumUL: 2000 },
    { id: "35mm", name: "35 mm dish", areaCm2: 9.6, dnaUg: 2.5, diluentUL: 125, mediumUL: 2000 },
    { id: "60mm", name: "60 mm dish", areaCm2: 21, dnaUg: 5, diluentUL: 250, mediumUL: 4000 },
    { id: "100mm", name: "100 mm dish", areaCm2: 56, dnaUg: 12, diluentUL: 600, mediumUL: 10000 },
  ];

  /**
   * The two tubes of a standard lipid or PEI transfection, scaled to a number of wells.
   *
   * Tube A is DNA in serum-free medium, Tube B is the reagent in serum-free medium; they stand
   * apart, are combined, stand again, and go on the cells. The overage is not a safety margin on
   * the biology — it is pipetting: drawing six well-volumes out of exactly six well-volumes leaves
   * the last one short, because some of it stays on the walls and in the tip.
   */
  function transfectionMix({ wells, dnaUgPerWell, diluentULPerWell, ratio, overagePercent }) {
    positive("Number of wells", wells);
    positive("DNA per well", dnaUgPerWell);
    positive("Diluent per well", diluentULPerWell);
    positive("Reagent ratio", ratio);
    const over = overagePercent === undefined || overagePercent === null || isNaN(overagePercent) ? 10 : overagePercent;
    if (over < 0) throw new Error("Overage cannot be negative.");
    const factor = wells * (1 + over / 100);
    const reagentULPerWell = dnaUgPerWell * ratio;
    return {
      wells, factor, overagePercent: over,
      perWell: { dnaUg: dnaUgPerWell, reagentUL: reagentULPerWell, diluentUL: diluentULPerWell },
      tubeA: { diluentUL: diluentULPerWell * factor, dnaUg: dnaUgPerWell * factor },
      tubeB: { diluentUL: diluentULPerWell * factor, reagentUL: reagentULPerWell * factor },
      combinedUL: 2 * diluentULPerWell * factor,
      perWellCombinedUL: 2 * diluentULPerWell,
    };
  }

  /** Where a transfection is likely to cost you cells rather than express anything. */
  function transfectionNotes({ vessel, dnaUgPerWell, ratio }) {
    const out = [];
    if (vessel && vessel.areaCm2) {
      const perCm2 = dnaUgPerWell / vessel.areaCm2;
      if (perCm2 > 0.5) {
        out.push({ level: "warn", text: "That is " + perCm2.toFixed(2) + " ug of DNA per cm2, against about 0.25 in the usual protocols. Past roughly 0.5 the DNA itself becomes the toxic part and more of it buys less expression, not more." });
      }
    }
    if (ratio > 4) {
      out.push({ level: "warn", text: "A ratio above 1:4 is where lipid toxicity usually starts to show as rounding and detachment at 24 hours. If expression is the problem, more reagent is rarely the answer; the amount and quality of the DNA usually is." });
    }
    out.push({ level: "info", text: "Use serum-free medium for both tubes and antibiotic-free medium on the cells: antibiotics enter through the same transient holes the reagent makes and kill what you have just transfected. Change the medium at 4-6 hours if the cells look stressed, and by 24 hours in any case." });
    return out;
  }

  /* ---------------- rotor k-factor ----------------
     How long a spin takes in one rotor, given how long it took in another. */

  /**
   * The clearing factor of a rotor: k = 2.53e11 * ln(rmax/rmin) / rpm^2.
   *
   * It is the time, in hours, to pellet a 1 S particle at the rotor's maximum speed, so a smaller k
   * is a faster rotor. Time to pellet = k / s, with s the sedimentation coefficient in svedbergs.
   */
  function kFactor({ rMaxCm, rMinCm, rpmMax }) {
    positive("Maximum radius", rMaxCm);
    positive("Minimum radius", rMinCm);
    positive("Maximum speed", rpmMax);
    if (rMinCm >= rMaxCm) throw new Error("The minimum radius must be smaller than the maximum radius.");
    return (2.53e11 * Math.log(rMaxCm / rMinCm)) / (rpmMax * rpmMax);
  }

  /**
   * The k-factor at a speed below the rotor's maximum: k' = k * (rpmMax / rpm)^2.
   *
   * This is the correction almost everyone misses. A published k is quoted at the rotor's top
   * speed, so running the same rotor at half speed does not take the same time — it takes four
   * times as long. Comparing two rotors by their catalogue k values while running one of them slow
   * gives an answer that is out by that square.
   */
  function kAtSpeed(k, rpmMax, rpm) {
    positive("Maximum speed", rpmMax);
    positive("Running speed", rpm);
    if (rpm > rpmMax) throw new Error("The running speed is above the rotor's maximum.");
    return k * Math.pow(rpmMax / rpm, 2);
  }

  /**
   * The same separation in another rotor: t2 = t1 * k2 / k1, both k values taken at the speeds the
   * spins are actually run at rather than at each rotor's maximum.
   */
  function equivalentSpin({ from, to }) {
    const kFrom = kAtSpeed(kFactor(from), from.rpmMax, from.rpm || from.rpmMax);
    const kTo = kAtSpeed(kFactor(to), to.rpmMax, to.rpm || to.rpmMax);
    positive("Time", from.minutes);
    return {
      kFrom, kTo, minutes: (from.minutes * kTo) / kFrom, ratio: kTo / kFrom,
      rcfFrom: rpmToRcf(from.rpm || from.rpmMax, from.rMaxCm),
      rcfTo: rpmToRcf(to.rpm || to.rpmMax, to.rMaxCm),
    };
  }

  const api = { rpmToRcf, rcfToRpm, radiiRcf, kFactor, kAtSpeed, equivalentSpin, hemocytometer, seeding, masterMix,
    transformationEfficiency, transformationNotes, COMPETENCE_GRADES,
    transfectionMix, transfectionNotes, VESSELS };
  root.XK = root.XK || {};
  root.XK.bench = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
