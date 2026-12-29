/*
 * Xook - working solutions and media: the pure arithmetic of eight bench calculators, plus the small
 * form engine they share.
 *
 *   completeMedia, freezing, ripa, pfa, facs, antibiotic, lbAgar, detergent
 *
 * Every function takes plain numbers and returns a result object in the shape XK.ui.showResult reads
 * (primary, rows, table, steps, formula, alerts, benchNotes, closing), so the tools stay thin and the
 * arithmetic can be tested without a browser. The figures are the usual bench recipes, not measurements:
 * check them against your own protocol or kit insert before relying on them.
 *
 * Volumes are in mL, masses in g, unless a name says otherwise.
 */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  const OVERAGE = 1.1;   // the "+10% Pipetting Overage" factor

  // ---------- formatting ----------
  const trim = (n, d) => String(Number(n.toFixed(d)));
  /** A volume given in mL, shown as uL below 1 mL. */
  function fmtVol(ml) {
    if (!isFinite(ml)) return "-";
    const ul = ml * 1000;
    if (Math.abs(ul) < 1000) return trim(ul, ul < 10 ? 2 : ul < 100 ? 1 : 0) + " \u00b5L";
    return trim(ml, ml < 10 ? 2 : 1) + " mL";
  }
  /** A mass given in g, shown as mg below 1 g. */
  function fmtMass(g) {
    if (!isFinite(g)) return "-";
    const mg = g * 1000;
    if (Math.abs(mg) < 1000) return trim(mg, mg < 10 ? 2 : mg < 100 ? 1 : 0) + " mg";
    return trim(g, g < 10 ? 2 : 1) + " g";
  }
  const pct = (n) => trim(n, 2) + "%";
  const pos = (n) => typeof n === "number" && isFinite(n) && n > 0;
  const need = (what) => ({ empty: "Enter " + what + " to see the result." });
  const rest = (total, parts) => total - parts.reduce((a, b) => a + b, 0);

  const WARM_CLOSING = "Double-check your pipette volume setting before dispensing. Wishing you clean results and a smooth day at the bench!";
  const finish = (r) => Object.assign({ closing: WARM_CLOSING }, r);
  const overNote = (factor) => (factor > 1 ? "Amounts include +10% pipetting overage." : null);

  // ---------- 1. complete cell culture medium ----------
  const BASE_MEDIA = ["DMEM", "RPMI 1640", "DMEM/F-12", "MEM alpha", "Other base medium"];

  function completeMedia(v) {
    const mode = v.mode === "prepare" ? "prepare" : "bottle";
    const factor = mode === "prepare" ? (v.overage || 1) : 1;
    const volume = mode === "prepare" ? v.prepVol : v.bottle;
    if (!pos(volume)) return need(mode === "prepare" ? "the volume to prepare" : "the bottle volume");
    const V = volume * factor;
    const parts = [];
    const add = (name, frac, how) => { if (frac > 0) parts.push({ name, how, frac, ml: V * frac }); };
    add("Fetal bovine serum (FBS)", (v.fbs || 0) / 100, pct(v.fbs || 0) + " v/v");
    add("Penicillin-Streptomycin (100X)", (v.ps || 0) / 100, pct(v.ps || 0) + " (" + trim(100 / (v.ps || 1), 0) + "X stock)");
    if (v.glut) add("L-Glutamine (" + (v.glutStock || 200) + " mM)", (v.glutFinal || 2) / (v.glutStock || 200), (v.glutFinal || 2) + " mM final");
    if (v.hepes) add("HEPES (1 M)", (v.hepesFinal || 10) / 1000, (v.hepesFinal || 10) + " mM final");
    if (v.neaa) add("MEM non-essential amino acids (100X)", 0.01, "1X final");
    const supp = parts.reduce((a, p) => a + p.ml, 0);
    if (supp >= V) return { error: "The supplements add up to " + fmtVol(supp) + ", at least the whole volume. Check the percentages." };
    const suppPct = (supp / V) * 100;
    const base = V - supp;
    const rows = [["Base medium", v.base || "DMEM"], ["Supplements", pct(suppPct) + " of the final volume"]];
    const table = { head: ["Component", "Final", "Volume"], rows: [] };
    let primary, steps, formula;
    if (mode === "bottle") {
      table.rows = parts.map((p) => [p.name, p.how, fmtVol(p.ml)]);
      table.rows.push(["Base medium kept in the bottle", "", fmtVol(base)]);
      primary = { label: "Remove from the " + trim(V, 0) + " mL bottle first", value: fmtVol(supp) };
      steps = ["In the hood, pipette " + fmtVol(supp) + " of " + (v.base || "base medium") + " out of the bottle and discard it.",
        ...parts.map((p) => "Add " + fmtVol(p.ml) + " of " + p.name.replace(/ \(.*\)$/, "") + "."),
        "Mix by gentle inversion, label with the date and the additions, and store at 4 \u00b0C."];
      formula = "Remove = bottle " + trim(V, 0) + " mL x total supplement fraction " + trim(suppPct, 2) + "% = " + trim(supp, 2) + " mL";
    } else {
      table.rows = [[v.base || "Base medium", "balance", fmtVol(base)], ...parts.map((p) => [p.name, p.how, fmtVol(p.ml)])];
      table.rows.push(["Total", "", fmtVol(V)]);
      primary = { label: "Base medium for " + trim(V, 0) + " mL", value: fmtVol(base) };
      steps = ["Pour " + fmtVol(base) + " of " + (v.base || "base medium") + " into a sterile container.",
        ...parts.map((p) => "Add " + fmtVol(p.ml) + " of " + p.name.replace(/ \(.*\)$/, "") + "."),
        "Mix gently, label and store at 4 \u00b0C."];
      formula = "Base = " + trim(V, 1) + " mL - supplements " + trim(supp, 2) + " mL = " + trim(base, 2) + " mL";
    }
    const alerts = [];
    if ((v.fbs || 0) > 20) alerts.push("FBS above 20% is unusual outside special protocols; confirm the number.");
    if (v.glut) alerts.push("Most DMEM and RPMI formulations already contain L-glutamine: add more only if yours is glutamine-free or your protocol says so.");
    const notes = [
      "Pipette the surplus out of the bottle first, so the supplements bring it back to its label volume and every final percentage stays true.",
      "Thaw FBS overnight at 4 \u00b0C and mix by inversion, not by vortexing; heat-inactivate only if your protocol asks for it (56 \u00b0C, 30 min).",
      "Aliquot Pen-Strep and L-glutamine at -20 \u00b0C; L-glutamine breaks down in warm medium, so complete medium is best used within about 4 weeks at 4 \u00b0C.",
      "Warm only the volume you need to 37 \u00b0C instead of the whole bottle, and write the date and your initials on the label.",
      "Phenol red turning yellow or the medium turning cloudy means it is time to discard, not to rescue.",
    ];
    if (mode === "prepare") notes.unshift(overNote(factor));
    return finish({ primary, rows, table, steps, formula, alerts, benchNotes: notes.filter(Boolean) });
  }

  // ---------- 2. cell freezing medium ----------
  const FREEZE_PRESETS = {
    fbs90: { label: "90% FBS + 10% DMSO", fbs: 90, dmso: 10, mediumName: "Medium" },
    medium70: { label: "70% medium + 20% FBS + 10% DMSO", fbs: 20, dmso: 10, mediumName: "Complete or base medium" },
    serumfree: { label: "Serum-free: 90% medium + 10% DMSO", fbs: 0, dmso: 10, mediumName: "Serum-free medium" },
    custom: { label: "Custom", fbs: NaN, dmso: NaN, mediumName: "Medium" },
  };

  function freezing(v) {
    if (!pos(v.vials)) return need("the number of cryovials");
    if (!pos(v.perVial)) return need("the volume per vial");
    const P = FREEZE_PRESETS[v.preset] || FREEZE_PRESETS.fbs90;
    const fbsPct = v.preset === "custom" ? (v.fbs || 0) : P.fbs;
    const dmsoPct = v.preset === "custom" ? v.dmso : P.dmso;
    if (!(dmsoPct >= 0)) return need("a DMSO percentage");
    if (fbsPct + dmsoPct > 100) return { error: "FBS and DMSO add up to more than 100%." };
    const factor = v.overage || 1;
    const V = v.vials * v.perVial * factor;
    const fbs = V * fbsPct / 100, dmso = V * dmsoPct / 100, med = V - fbs - dmso;
    const table = { head: ["Component", "Percent", "Volume"], rows: [] };
    if (med > 1e-9) table.rows.push([P.mediumName, pct(100 - fbsPct - dmsoPct), fmtVol(med)]);
    if (fbs > 0) table.rows.push(["FBS", pct(fbsPct), fmtVol(fbs)]);
    table.rows.push(["DMSO (cell-culture grade)", pct(dmsoPct), fmtVol(dmso)]);
    table.rows.push(["Total", "100%", fmtVol(V)]);
    const alerts = [];
    if (dmsoPct > 10) alerts.push("DMSO above 10% is toxic to most cells at the moment of thawing; 5-10% is the usual range.");
    const notes = [
      overNote(factor),
      "Make it fresh, keep it at 4 \u00b0C or on ice, and add the DMSO last, slowly, to cold liquid: DMSO mixing with water gives off heat and warm DMSO is hard on cells.",
      "Resuspend the cell pellet in the cold freezing medium and dispense right away; cells sit in DMSO at room temperature only as long as they have to.",
      "Cool at about -1 \u00b0C per minute in a freezing container at -80 \u00b0C overnight, then move to liquid nitrogen vapour for long-term storage.",
      "Label every vial with the line, passage, date and your initials; future you will be grateful.",
      "When thawing, warm quickly at 37 \u00b0C and dilute out the DMSO by dropwise addition of warm medium.",
    ];
    return finish({
      primary: { label: "Freezing medium to prepare", value: fmtVol(V) },
      rows: [["Cryovials", v.vials + " x " + trim(v.perVial, 2) + " mL"], ["Preset", P.label]],
      table, formula: "Total = " + v.vials + " vials x " + trim(v.perVial, 2) + " mL x " + trim(factor, 2) + " = " + trim(V, 2) + " mL",
      alerts, benchNotes: notes.filter(Boolean),
    });
  }

  // ---------- 3. RIPA working lysis buffer ----------
  const COCKTAIL_X = [100, 50, 25];

  function ripa(v) {
    if (!pos(v.samples)) return need("the number of samples");
    if (!pos(v.perSample)) return need("the volume per sample");
    const factor = v.overage || 1;
    const totalUl = v.samples * v.perSample * factor;
    const X = v.cocktailX || 100;
    const items = [];
    if (v.pmsf) items.push(["PMSF (100 mM stock, 100X)", totalUl / 100]);
    if (v.protease) items.push(["Protease inhibitor cocktail (" + X + "X)", totalUl / X]);
    if (v.phosphatase) items.push(["Phosphatase inhibitor cocktail (" + X + "X)", totalUl / X]);
    const addUl = items.reduce((a, i) => a + i[1], 0);
    const base = totalUl - addUl;
    const fmtUl = (ul) => fmtVol(ul / 1000);
    const table = { head: ["Component", "Volume"], rows: [["RIPA buffer (base)", fmtUl(base)], ...items.map((i) => [i[0], fmtUl(i[1])]), ["Total", fmtUl(totalUl)]] };
    const alerts = [];
    items.forEach((i) => { if (i[1] < 2) alerts.push("The " + i[0].split(" (")[0] + " volume is under 2 \u00b5L: make a bigger batch or pre-dilute."); });
    const notes = [
      overNote(factor),
      "Add the PMSF to the buffer right before lysis: in water its half-life is only tens of minutes. A fresh 100 mM stock in isopropanol or ethanol keeps at -20 \u00b0C.",
      "PMSF is toxic and a fume hood is kinder to you; wear gloves and add it to the buffer, not the other way round.",
      "Keep the buffer, the plate and the centrifuge cold, and scrape the cells quickly on ice.",
      "Phosphoprotein work needs the phosphatase inhibitors in from the first second; add them with the PMSF.",
      "Only mix the amount you will use today; store the base RIPA at 4 \u00b0C and the additives at -20 \u00b0C.",
    ];
    return finish({
      primary: { label: "Working lysis buffer to mix", value: fmtUl(totalUl) },
      rows: [["Samples", v.samples + " x " + trim(v.perSample, 0) + " \u00b5L"]],
      table, formula: "Total = " + v.samples + " x " + trim(v.perSample, 0) + " uL x " + trim(factor, 2) + " = " + trim(totalUl, 0) + " uL; each 100X additive = total / 100",
      alerts, benchNotes: notes.filter(Boolean),
    });
  }

  // ---------- 4. paraformaldehyde fixative ----------
  function pfa(v) {
    if (!pos(v.vol)) return need("the final volume");
    if (!pos(v.target)) return need("the target percentage");
    const factor = v.overage || 1;
    const V = v.vol * factor;
    const alerts = [], rows = [];
    let table, steps, primary, formula;
    if (v.mode === "powder") {
      const g = v.target * V / 100;
      const start = V * 0.8;
      primary = { label: "PFA powder for " + trim(V, 1) + " mL", value: fmtMass(g) };
      table = { head: ["Item", "Amount"], rows: [["PFA powder", fmtMass(g)], ["1X PBS to start (about 80%)", fmtVol(start)], ["1 M NaOH", "a few drops, only until clear"], ["1 M HCl", "a few drops to reach pH 7.2-7.4"], ["1X PBS to final volume", fmtVol(V)]] };
      steps = ["In a fume hood, heat " + fmtVol(start) + " of 1X PBS to about 60 \u00b0C on a stir plate; do not boil.",
        "Weigh " + fmtMass(g) + " of PFA powder (wear a mask and gloves) and add it to the warm PBS with stirring. It will look cloudy.",
        "Add 1 M NaOH a drop at a time until the solution clears.",
        "Let it cool to room temperature, then adjust to pH 7.2-7.4 with 1 M HCl.",
        "Bring to " + fmtVol(V) + " with 1X PBS, filter through 0.22 \u00b5m, and aliquot."];
      formula = "PFA = " + trim(v.target, 2) + "% x " + trim(V, 1) + " mL / 100 = " + trim(g, 3) + " g";
      rows.push(["Method", "From powder"]);
    } else {
      const stock = v.stock || 16;
      if (v.target >= stock) return { error: "The target (" + pct(v.target) + ") must be lower than the stock (" + stock + "%)." };
      const ml = v.target * V / stock;
      primary = { label: stock + "% PFA stock for " + trim(V, 1) + " mL", value: fmtVol(ml) };
      table = { head: ["Component", "Volume"], rows: [[stock + "% PFA (methanol-free ampoule)", fmtVol(ml)], ["1X PBS", fmtVol(V - ml)], ["Total", fmtVol(V)]] };
      steps = ["In a fume hood, add " + fmtVol(V - ml) + " of 1X PBS to a tube.", "Add " + fmtVol(ml) + " of " + stock + "% PFA.", "Mix by inversion and use the same day, or store at 4 \u00b0C protected from light."];
      formula = "V(stock) = C(final) x V(final) / C(stock) = " + trim(v.target, 2) + " x " + trim(V, 1) + " / " + stock + " = " + trim(ml, 2) + " mL";
      rows.push(["Method", "Dilute " + stock + "% ampoule"]);
      if (ml < 0.02) alerts.push("The PFA volume is under 20 \u00b5L: scale the batch up or dilute in steps.");
    }
    const notes = [
      overNote(factor),
      "PFA is toxic and a suspected carcinogen: work in a fume hood, wear gloves, and collect the waste in a labelled formaldehyde container.",
      "Heat only to about 60 \u00b0C; boiling PFA throws off formaldehyde gas and the solution turns acidic.",
      "Methanol-free ampoules give crisper membranes and cleaner staining than a methanol-stabilised stock, but open ampoules are best used the same day.",
      "Freshly made 4% PFA from powder keeps about a week at 4 \u00b0C; frozen aliquots at -20 \u00b0C keep for months. Warm to room temperature before use.",
      "Typical fixation of cultured cells is 10-15 minutes at room temperature; then rinse well with PBS.",
    ];
    return finish({ primary, rows, table, steps, formula, alerts, benchNotes: notes.filter(Boolean) });
  }

  // ---------- 5. FACS staining buffer ----------
  function facs(v) {
    if (!pos(v.vol)) return need("the batch volume");
    const factor = v.overage || 1;
    const V = v.vol * factor;
    const rows = [], table = { head: ["Component", "Final", "Amount"], rows: [] };
    const liquids = [];
    let protein = null;
    if (v.protein === "bsa" && v.proteinPct > 0) { protein = v.proteinPct * V / 100; table.rows.push(["BSA (fraction V, powder)", pct(v.proteinPct) + " w/v", fmtMass(protein)]); }
    if (v.protein === "fbs" && v.proteinPct > 0) { const ml = v.proteinPct * V / 100; liquids.push(ml); table.rows.push(["FBS", pct(v.proteinPct) + " v/v", fmtVol(ml)]); }
    if (v.edta > 0) { const ml = v.edta * V / 500; liquids.push(ml); table.rows.push(["EDTA, 0.5 M pH 8.0", trim(v.edta, 2) + " mM", fmtVol(ml)]); }
    if (v.azide && v.azidePct > 0) { const ml = v.azidePct * V / 10; liquids.push(ml); table.rows.push(["Sodium azide, 10% w/v stock", pct(v.azidePct) + " w/v", fmtVol(ml)]); }
    const pbs = rest(V, liquids);
    if (pbs <= 0) return { error: "The additions take up the whole volume. Check the percentages." };
    table.rows.unshift(["PBS (Ca/Mg-free)", "balance", fmtVol(pbs)]);
    table.rows.push(["Total", "", fmtVol(V)]);
    const alerts = [];
    if (v.azide) alerts.push("Sodium azide is highly toxic and kills live cells and blocks many functional assays: leave it out for sorting or live-cell work.");
    if (v.protein === "bsa" && protein && protein > 0) rows.push(["BSA", "dissolve in about 80% of the PBS first, then add the rest"]);
    const notes = [
      overNote(factor),
      "Dissolve BSA by sprinkling it on the PBS and letting it sit, rather than stirring hard: foam and clumps are the usual enemy.",
      "Filter through 0.22 \u00b5m to remove aggregates that can clog the sorter nozzle or add events to the plot.",
      "Use PBS without calcium and magnesium, and keep the buffer on ice during staining.",
      "Store at 4 \u00b0C and discard if it turns cloudy; with azide it keeps longer, without azide make smaller batches.",
      "For cells that stick, a little more EDTA (up to about 5 mM) can reduce clumping.",
    ];
    return finish({
      primary: { label: "Staining buffer to prepare", value: fmtVol(V) }, rows, table, alerts,
      formula: "Each liquid = final % x " + trim(V, 1) + " mL / 100; EDTA = mM x V / 500 mM; azide 10% stock = % x V / 10",
      benchNotes: notes.filter(Boolean),
    });
  }

  // ---------- 6. antibiotic stock and working dilution ----------
  const ANTIBIOTICS = {
    amp: { name: "Ampicillin", stock: 100, work: 100, solvent: "water", unit: "bacteria", storage: "-20 \u00b0C aliquots; plates 4 \u00b0C up to 2 weeks" },
    kan: { name: "Kanamycin", stock: 50, work: 50, solvent: "water", unit: "bacteria", storage: "-20 \u00b0C aliquots" },
    cm: { name: "Chloramphenicol", stock: 34, work: 34, solvent: "100% ethanol", unit: "bacteria", storage: "-20 \u00b0C, dark; do not filter ethanol stock through cellulose acetate" },
    puro: { name: "Puromycin", stock: 10, work: 2, solvent: "water", unit: "mammalian cells", storage: "-20 \u00b0C aliquots" },
    hygro: { name: "Hygromycin B", stock: 50, work: 200, solvent: "water or PBS", unit: "mammalian cells", storage: "4 \u00b0C protected from light" },
    g418: { name: "G418", stock: 50, work: 400, solvent: "water or HEPES buffer", unit: "mammalian cells", storage: "4 \u00b0C or -20 \u00b0C aliquots" },
  };

  function antibiotic(v) {
    const A = ANTIBIOTICS[v.drug] || ANTIBIOTICS.amp;
    if (!pos(v.stock)) return need("the stock concentration");
    if (!pos(v.work)) return need("the working concentration");
    if (!pos(v.stockVol)) return need("the stock volume to make");
    if (!pos(v.mediumVol)) return need("the medium volume");
    const potency = v.potency > 0 ? v.potency : 100;
    const stockVol = v.stockVol * (v.overage || 1);
    const massMg = v.stock * stockVol / (potency / 100);
    const fold = v.stock * 1000 / v.work;
    const ul = v.work * v.mediumVol / v.stock;
    const alerts = [];
    if (v.work > v.stock * 1000) alerts.push({ level: "err", text: "The working concentration is higher than the stock: no volume of this stock reaches it." });
    if (ul < 2 && ul > 0) alerts.push("The stock to add is under 2 \u00b5L: make an intermediate dilution rather than pipetting this.");
    const notes = [
      A.name + " is dissolved in " + A.solvent + ". Storage: " + A.storage + ".",
      "Filter-sterilise through 0.22 \u00b5m, never autoclave, and store in single-use aliquots to avoid freeze-thaw cycles.",
      A.solvent.includes("ethanol") ? "Ethanol stocks go into agar only after it has cooled to about 55 \u00b0C, or they flash off and precipitate." : "Add to agar only after it has cooled to about 55 \u00b0C.",
      A.unit === "mammalian cells" ? "Concentrations for selection vary by cell line: run a kill curve on the parental cells and use the lowest dose that clears them in 5-7 days." : "Satellite colonies on ampicillin plates mean it is time to pick or switch to carbenicillin.",
      potency < 100 ? "Powder potency is set to " + potency + "%, so the mass is scaled up to deliver the active amount." : "If the lot lists a potency below 100% (common for G418 and hygromycin), enter it and the mass is corrected.",
      overNote(v.overage || 1),
    ];
    return finish({
      primary: { label: A.name + " stock", value: v.stock + " mg/mL -> " + v.work + " \u00b5g/mL (1:" + trim(fold, 0) + ")" },
      rows: [["Powder to weigh", fmtMass(massMg / 1000) + " in " + fmtVol(stockVol) + " of " + A.solvent],
        ["Stock to add", fmtVol(ul / 1000) + " per " + trim(v.mediumVol, 0) + " mL medium"], ["Dilution", "1:" + trim(fold, 0) + (Math.abs(fold - 1000) < 1 ? " (the usual 1000X)" : "")]],
      formula: "Powder = " + v.stock + " mg/mL x " + trim(stockVol, 2) + " mL / " + trim(potency / 100, 2) + " = " + trim(massMg, 1) + " mg; add " + trim(ul, 2) + " uL per " + trim(v.mediumVol, 0) + " mL = working x V / stock",
      recipe: { components: [{ name: "Antibiotic powder (weigh)", text: fmtMass(massMg / 1000) }, { name: "Solvent (" + A.solvent + "), to " + fmtVol(stockVol), text: fmtVol(stockVol) },
        { name: "Stock added to " + trim(v.mediumVol, 0) + " mL medium", text: fmtVol(ul / 1000), noTube: true }] },
      alerts, benchNotes: notes.filter(Boolean),
    });
  }

  // ---------- 7. LB broth and agar plates ----------
  const PLATE_ML = { "10": 25, "6": 7 };
  const LB_TYPES = { lennox: { label: "Lennox (5 g/L NaCl)", nacl: 5 }, miller: { label: "Miller (10 g/L NaCl)", nacl: 10 } };
  const LB_ANTIBIOTICS = { none: { label: "None", stock: 0, work: 0 }, amp: { label: "Ampicillin", stock: 100, work: 100 }, carb: { label: "Carbenicillin", stock: 100, work: 100 }, kan: { label: "Kanamycin", stock: 50, work: 50 }, cm: { label: "Chloramphenicol", stock: 34, work: 34 }, custom: { label: "Custom", stock: 0, work: 0 } };

  function lbAgar(v) {
    const plates = v.mode !== "broth";
    let total;
    if (plates) {
      if (!pos(v.plates)) return need("the number of plates");
      if (!pos(v.mlPerPlate)) return need("the volume per plate");
      total = v.plates * v.mlPerPlate;
    } else {
      if (!pos(v.broth)) return need("the broth volume");
      total = v.broth;
    }
    total *= v.overage || 1;
    const T = LB_TYPES[v.lbType] || LB_TYPES.lennox;
    const agarPct = plates ? (v.agarPct >= 0 ? v.agarPct : 1.5) : 0;
    const L = total / 1000;
    const g = { tryptone: 10 * L, yeast: 5 * L, nacl: T.nacl * L, agar: agarPct * 10 * L };
    const table = { head: ["Ingredient", "Per litre", "Amount"], rows: [["Tryptone", "10 g", fmtMass(g.tryptone)], ["Yeast extract", "5 g", fmtMass(g.yeast)], ["NaCl", T.nacl + " g", fmtMass(g.nacl)]] };
    if (plates) table.rows.push(["Agar", trim(agarPct * 10, 1) + " g", fmtMass(g.agar)]);
    table.rows.push(["Water (to final volume)", "", fmtVol(total)]);
    const rows = [], alerts = [];
    if (v.work > 0 && v.abxStock > 0) {
      const ul = v.work * total / v.abxStock;
      rows.push(["Antibiotic (add at about 55 \u00b0C)", fmtVol(ul / 1000) + " of " + v.abxStock + " mg/mL stock"]);
      if (v.work > v.abxStock * 1000) alerts.push({ level: "err", text: "The working concentration is higher than the stock." });
    }
    const flask = total * 2;
    rows.push(["Flask size", "at least " + fmtVol(flask) + " (fill to half)"]);
    const steps = ["Weigh the ingredients, add them to a flask about twice the final volume, and dissolve in about 90% of the water with stirring.",
      "Bring to " + fmtVol(total) + " with water" + (plates ? "." : " and adjust the pH to 7.0 if needed."),
      "Autoclave on a liquid cycle at 121 \u00b0C for 20 minutes.",
      plates ? "Cool to about 55 \u00b0C in a water bath, swirl gently, add the antibiotic, and pour " + trim(v.mlPerPlate, 0) + " mL per plate." : "Let the broth cool and add any antibiotic before use."];
    const notes = [
      overNote(v.overage || 1),
      plates ? "Cool the agar to about 55 \u00b0C before adding antibiotics: hotter and the antibiotic breaks down, colder and the agar sets in the flask." : "Autoclave with the cap loose; tighten it only after the broth has cooled.",
      "Swirl gently when adding antibiotics and pop any bubbles with a flame or a pipette tip before the surface sets.",
      plates ? "Dry the plates upside down at room temperature overnight; wet plates give smeared colonies." : "Store the broth at room temperature; discard it if it is cloudy before use.",
      plates ? "Plates with ampicillin keep about 2 weeks at 4 \u00b0C; others keep 4-6 weeks, sealed and in the dark." : "Add antibiotic only on the day you use the broth.",
    ];
    return finish({
      primary: { label: plates ? "Total LB agar to prepare" : "Total LB broth to prepare", value: fmtVol(total) },
      rows, table, steps, alerts, benchNotes: notes.filter(Boolean),
      formula: plates ? "Total = " + v.plates + " plates x " + trim(v.mlPerPlate, 1) + " mL x " + trim(v.overage || 1, 2) + " = " + trim(total, 1) + " mL; masses = g/L x total / 1000" : "Masses = g/L x " + trim(total, 1) + " mL / 1000",
    });
  }

  // ---------- 8. viscous detergent stocks ----------
  const DETERGENTS = {
    sds: { name: "SDS", form: "powder", density: NaN, tips: "Weigh the powder in a fume hood or with a mask: the dust is irritating. Dissolve in about 80% of the water at 37-50 \u00b0C with slow stirring, then top up. Store at room temperature; a cold stock will crystallise, so just warm it back up." },
    triton: { name: "Triton X-100", form: "liquid", density: 1.07, tips: "Triton X-100 is very viscous: warm it to 37 \u00b0C and use a wide-bore or cut tip, or weigh it. Mix with slow stirring to keep foam down. Store at room temperature." },
    tween: { name: "Tween-20", form: "liquid", density: 1.095, tips: "Tween-20 is viscous and slow to pour: weigh it, or use a cut tip and pipette slowly. Stir gently to avoid foam, and keep aliquots away from light and air because it slowly forms peroxides." },
  };

  function detergent(v) {
    const D = DETERGENTS[v.det] || DETERGENTS.sds;
    if (!pos(v.pct)) return need("the target percentage");
    if (!pos(v.vol)) return need("the final volume");
    const alerts = [];
    let basis = v.basis === "vv" ? "vv" : "wv";
    if (D.form === "powder" && basis === "vv") { basis = "wv"; alerts.push("SDS is a powder, so it is made as w/v (grams per 100 mL); the calculation below uses w/v."); }
    const amount = v.pct * v.vol / 100;
    const rows = [], table = { head: ["Item", "Amount"], rows: [] };
    let primary, steps, formula;
    if (D.form === "powder") {
      primary = { label: pct(v.pct) + " w/v " + D.name + " in " + trim(v.vol, 1) + " mL", value: fmtMass(amount) };
      table.rows = [[D.name + " powder", fmtMass(amount)], ["Water", "to " + fmtVol(v.vol)]];
      steps = ["Weigh " + fmtMass(amount) + " of SDS and add it to about 80% of the final volume of water (" + fmtVol(v.vol * 0.8) + ").", "Warm to 37-50 \u00b0C and stir gently until clear.", "Bring to " + fmtVol(v.vol) + " with water. Do not shake."];
      formula = "SDS = " + trim(v.pct, 2) + "% x " + trim(v.vol, 1) + " mL / 100 = " + trim(amount, 3) + " g";
    } else if (basis === "vv") {
      primary = { label: pct(v.pct) + " v/v " + D.name + " in " + trim(v.vol, 1) + " mL", value: fmtVol(amount) };
      table.rows = [[D.name, fmtVol(amount)], ["Water", fmtVol(v.vol - amount) + " (to " + fmtVol(v.vol) + ")"]];
      rows.push(["Weight equivalent", fmtMass(amount * D.density) + " (density " + D.density + " g/mL)"]);
      steps = ["Add about 80% of the water (" + fmtVol((v.vol - amount) * 0.8) + ") to a bottle.", "Slowly add " + fmtVol(amount) + " of " + D.name + " with a cut tip, rinsing the tip by drawing water up and down once.", "Mix gently by slow inversion or a low-speed stir, then bring to " + fmtVol(v.vol) + " with water."];
      formula = D.name + " = " + trim(v.pct, 2) + "% x " + trim(v.vol, 1) + " mL / 100 = " + trim(amount, 3) + " mL";
    } else {
      const ml = amount / D.density;
      primary = { label: pct(v.pct) + " w/v " + D.name + " in " + trim(v.vol, 1) + " mL", value: fmtMass(amount) };
      table.rows = [[D.name + " (by weight)", fmtMass(amount)], ["Volume equivalent", fmtVol(ml) + " (density " + D.density + " g/mL)"], ["Water", "to " + fmtVol(v.vol)]];
      steps = ["Tare a beaker on the balance, then weigh " + fmtMass(amount) + " of " + D.name + " into it.", "Add about 80% of the water and stir slowly until uniform.", "Bring to " + fmtVol(v.vol) + " with water."];
      formula = D.name + " = " + trim(v.pct, 2) + "% x " + trim(v.vol, 1) + " mL / 100 = " + trim(amount, 3) + " g (" + trim(ml, 3) + " mL at " + D.density + " g/mL)";
    }
    const notes = [D.tips, "Sterile filtration through a 0.22 \u00b5m PES membrane is optional, and slow for viscous stocks; a 0.45 \u00b5m membrane is quicker.", "Label the bottle with the percentage, basis (w/v or v/v) and the date.",
      v.pct > 10 ? "Stocks stronger than 10% are very viscous and hard to pipette; 10% is the usual working stock." : null];
    return finish({ primary, rows, table, steps, formula, alerts, benchNotes: notes.filter(Boolean) });
  }

  // ---------- 9. primer / oligo resuspension and concentration ----------
  const NT_MW = 309;        // average mass of one DNA nucleotide in a single strand, g/mol (an approximation)
  const OD_UG = 33;         // ug of single-stranded DNA per A260 unit, the usual rule of thumb

  function primerResuspension(v) {
    const mode = v.mode === "a260" ? "a260" : "resuspend";
    const mw = pos(v.mw) ? v.mw : (pos(v.length) ? v.length * NT_MW : NaN);
    const notes = [
      "Spin the tube for 30 seconds before opening: the dried oligo is an almost invisible film on the wall or cap.",
      "TE (10 mM Tris, 0.1 mM EDTA, pH 8.0) keeps oligos longer than water in the freezer, because it buffers the pH and chelates metal ions; use water if EDTA would interfere with your assay.",
      "Let it sit for a few minutes, then vortex and spin briefly so the stock is fully dissolved and mixed before you pipette from it.",
      "Make a 100 \u00b5M stock, then a 10 \u00b5M working aliquot, and keep the stock at -20 \u00b0C so it goes through fewer freeze-thaw cycles.",
      "Label the tube with the name, concentration, diluent and date, and check the nmol figure on the tube against your order sheet.",
    ];
    if (mode === "a260") {
      if (!pos(v.a260)) return need("the A260 reading");
      if (!pos(mw)) return need("the oligo length or molecular weight");
      const dil = pos(v.dil) ? v.dil : 1;
      const ugMl = v.a260 * dil * OD_UG;
      const uM = ugMl * 1000 / mw;
      const alerts = [];
      if (v.a260 > 1.5) alerts.push("A260 above about 1.5 is outside the linear range of most spectrophotometers: dilute the sample and read again.");
      if (v.a260 < 0.05) alerts.push("A260 below about 0.05 is mostly noise: use a more concentrated sample.");
      return finish({
        primary: { label: "Oligo concentration", value: trim(uM, uM < 10 ? 2 : 1) + " \u00b5M" },
        rows: [["Mass concentration", trim(ugMl, 1) + " \u00b5g/mL"], ["Molecular weight used", trim(mw, 0) + " g/mol"]],
        formula: "ug/mL = A260 x dilution x " + OD_UG + "; uM = ug/mL x 1000 / MW = " + trim(ugMl, 2) + " x 1000 / " + trim(mw, 0),
        alerts, benchNotes: notes.slice(0, 1).concat(["A260 of 1 is about 33 \u00b5g/mL of single-stranded DNA only as a rule of thumb. The true value depends on base composition, so use the extinction coefficient from your synthesis sheet for anything that needs accuracy."]).concat(notes.slice(3)),
      });
    }
    if (!pos(v.amount)) return need("the amount on the tube");
    if (!pos(v.stock)) return need("the stock concentration");
    let nmol = v.amount, how = "nmol on the tube";
    if (v.unit === "ug") { if (!pos(mw)) return need("the oligo length or molecular weight"); nmol = v.amount * 1000 / mw; how = trim(v.amount, 2) + " \u00b5g at " + trim(mw, 0) + " g/mol"; }
    if (v.unit === "od") { if (!pos(mw)) return need("the oligo length or molecular weight"); nmol = v.amount * OD_UG * 1000 / mw; how = trim(v.amount, 2) + " OD260 units at " + trim(mw, 0) + " g/mol"; }
    const ul = nmol / v.stock * 1000;
    const rows = [["Amount", trim(nmol, 1) + " nmol" + (v.unit === "nmol" ? "" : " (" + how + ")")], ["Stock concentration", trim(v.stock, 1) + " \u00b5M"]];
    const alerts = [];
    if (ul < 20) alerts.push("The diluent volume is under 20 \u00b5L: that is hard to pipette accurately; choose a lower stock concentration.");
    if (pos(v.work) && pos(v.workVol)) {
      if (v.work >= v.stock) alerts.push({ level: "err", text: "The working concentration must be lower than the stock." });
      else {
        const take = v.work * v.workVol / v.stock;
        rows.push(["Working " + trim(v.work, 1) + " \u00b5M x " + trim(v.workVol, 0) + " \u00b5L", trim(take, 1) + " \u00b5L stock + " + trim(v.workVol - take, 1) + " \u00b5L diluent"]);
      }
    }
    return finish({
      primary: { label: "Add to the tube", value: fmtVol(ul / 1000) + " of " + (v.diluent === "water" ? "nuclease-free water" : "TE buffer (pH 8.0)") },
      rows, formula: "Volume (uL) = nmol / concentration (uM) x 1000 = " + trim(nmol, 2) + " / " + trim(v.stock, 2) + " x 1000 = " + trim(ul, 1) + " uL",
      alerts, benchNotes: notes,
    });
  }

  // ---------- 10. A280 protein concentration ----------
  function a280(v) {
    if (!pos(v.a280)) return need("the A280 reading");
    const path = pos(v.path) ? v.path : 1, dil = pos(v.dil) ? v.dil : 1;
    let eps = NaN, label = "";
    if (v.source === "manual") { eps = v.extManual; label = "entered"; }
    else if (v.source === "cystine") { eps = v.extOx; label = "from sequence, with cystines"; }
    else { eps = v.extRed; label = "from sequence, reduced"; }
    if (!pos(eps)) return need("an extinction coefficient (paste a sequence above, or enter one)");
    if (!pos(v.mw)) return need("a molecular weight (paste a sequence above)");
    const molar = v.a280 * dil / (eps * path);
    const mgMl = molar * v.mw;
    const alerts = [];
    if (v.a280 > 1.5) alerts.push("A280 above about 1.5 is outside the linear range of most spectrophotometers: dilute the sample and read again.");
    if (v.a280 < 0.05) alerts.push("A280 below about 0.05 is mostly noise: use a more concentrated sample or a longer path length.");
    return finish({
      primary: { label: "Protein concentration", value: trim(mgMl, mgMl < 1 ? 3 : 2) + " mg/mL" },
      rows: [["Molar concentration", trim(molar * 1e6, 2) + " \u00b5M"], ["Extinction coefficient", trim(eps, 0) + " M^-1 cm^-1 (" + label + ")"], ["Path length", trim(path, 2) + " cm"]],
      formula: "c (mg/mL) = A280 x dilution / (e x path) x MW = " + trim(v.a280, 3) + " x " + trim(dil, 2) + " / (" + trim(eps, 0) + " x " + trim(path, 2) + ") x " + trim(v.mw, 0),
      alerts,
      benchNotes: ["Blank with exactly the buffer the protein is in, and read after the lamp has warmed up.",
        "Nucleic acid absorbs at 280 nm too: a 260/280 ratio well above 0.6 for a protein usually means contaminating DNA or RNA is inflating the number.",
        "The coefficient is calculated from the sequence alone (tryptophan, tyrosine, cystine); it ignores modifications, bound cofactors and folding, so a measured coefficient is better when you have one.",
        "Stay in the linear range, roughly 0.1 to 1.0 absorbance units, by diluting and multiplying back."],
    });
  }

  // ---------- the shared form engine (browser only) ----------
  /*
   * mount(root, cfg): cfg.fields is a list of
   *   {key, kind: "number"|"select"|"check"|"overage", label, value, units, hint, options, show(v), after}
   * and cfg.compute(values) returns a result object. Number fields are read as numbers (NaN when blank),
   * selects as strings, checks as booleans, the overage switch as 1 or 1.1. cfg.onChange(key, api) may set
   * other fields (for a preset). Returns {values, set, run}.
   */
  function mount(rootEl, cfg) {
    const ui = XK.ui, h = ui.h;
    const ctl = {}, wraps = {};
    const run = () => {
      const v = values();
      cfg.fields.forEach((f) => { if (f.show && wraps[f.key]) wraps[f.key].hidden = !f.show(v); });
      ui.compute(result, () => cfg.compute(v));
    };
    const api = { set(key, value) {
      const c = ctl[key]; if (!c) return;
      if (c.kind === "check") c.input.checked = !!value; else if (c.kind === "select") c.select.value = value; else c.input.value = value;
    } };
    const onField = (f) => () => { if (cfg.onChange) cfg.onChange(f.key, values(), api); run(); };
    const els = cfg.fields.map((f) => {
      let c;
      if (f.kind === "select") { c = ui.selectField({ label: f.label, options: f.options, value: f.value, hint: f.hint, onChange: onField(f) }); c.kind = "select"; }
      else if (f.kind === "check") {
        const input = h("input", { type: "checkbox" }); input.checked = !!f.value; input.addEventListener("change", onField(f));
        c = { el: h("div", { class: "field" }, h("label", { class: "check" }, input, h("span", null, f.label)), f.hint ? h("div", { class: "hint" }, f.hint) : null), input, kind: "check" };
      } else if (f.kind === "overage") { c = ui.overageField({ label: f.label, checked: f.value, onChange: onField(f) }); c.kind = "check"; }
      else { c = ui.numberField({ label: f.label, value: f.value, units: f.units, hint: f.hint, onChange: onField(f) }); c.kind = "number"; }
      ctl[f.key] = c; wraps[f.key] = c.el;
      return c.el;
    });
    const result = ui.layout(rootEl, { inputs: els, method: cfg.method });
    function values() {
      const v = {};
      cfg.fields.forEach((f) => {
        const c = ctl[f.key];
        if (f.kind === "select") v[f.key] = c.select.value;
        else if (f.kind === "check") v[f.key] = c.input.checked;
        else if (f.kind === "overage") v[f.key] = c.factor();
        else v[f.key] = parseFloat(c.input.value);
      });
      return v;
    }
    run();
    return { values, set: api.set, run };
  }

  XK.solcalc = { OVERAGE, WARM_CLOSING, fmtVol, fmtMass, BASE_MEDIA, FREEZE_PRESETS, COCKTAIL_X, ANTIBIOTICS, PLATE_ML, LB_TYPES, LB_ANTIBIOTICS, DETERGENTS,
    completeMedia, freezing, ripa, pfa, facs, antibiotic, lbAgar, detergent, primerResuspension, a280, NT_MW, OD_UG, mount };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.solcalc;
})(typeof globalThis !== "undefined" ? globalThis : this);
