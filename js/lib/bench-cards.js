/*
 * Xook - "Methodology & Reference Formula" and "Bench FAQ" cards for the core bench tools.
 *
 * One data table (DATA) feeds three things, so they can never disagree:
 *   - the collapsed accordions drawn under the tool on screen (render),
 *   - the static, crawlable copy in the generated page (staticHtml), and
 *   - the FAQPage JSON-LD the build writes (faqFor).
 *
 * Text is HTML with entities (&times; &minus; &micro;L <sub> <sup>). References come from XK.methodsCite.REFS where
 * the entry exists (those were checked against the publication); the few inline ones carry no DOI because a DOI
 * could not be checked from the build environment. Where a formula is a plain definition, the card says so instead
 * of inventing a citation.
 *
 * `bench: true` marks a tool whose arithmetic is pinned by tests/scientific-benchmarks.test.mjs; the verification
 * line only claims cross-validation where that is true.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const VERIFIED = "Deterministic client-side calculation \u00b7 Cross-validated against reference benchmarks";
  const UNBENCHED = "Deterministic client-side calculation \u00b7 Covered by the repository unit tests";
  const DEFINITION = "No literature model: these are definitions and unit conversions, not fitted or empirical.";

  const DATA = {
    "solution-dilution": {
      title: "Dilutions, serial dilutions and molarity", bench: true,
      formula: [
        "C<sub>1</sub>V<sub>1</sub> = C<sub>2</sub>V<sub>2</sub>; dilution factor F = C<sub>1</sub>/C<sub>2</sub> = V<sub>2</sub>/V<sub>1</sub>; diluent = V<sub>2</sub> &minus; V<sub>1</sub>",
        "Mixing ratio 1:Y (1 part stock + Y parts diluent) is a dilution factor F = Y + 1",
        "Serial dilution: C<sub>n</sub> = C<sub>0</sub>/F<sup>n</sup>; transfer volume = V/F per tube",
        "Mass to weigh: m = C &times; V &times; MW, with MW including any water of crystallisation",
      ],
      assume: ["Volumes of stock and diluent are taken as additive (a good approximation for dilute aqueous solutions).",
        "Stock and target concentrations are in the same family of units (molar or mass per volume).",
        "The formula weight is the one printed on your bottle, hydrate included."],
      refs: [], refNote: DEFINITION,
      faq: [
        ["Is a 1:5 dilution the same as 5X?", "No. In the ratio convention 1:5 is 1 part stock plus 5 parts diluent, 6 parts in total, so it is a 6X dilution. A 5X dilution is 1 part stock in 5 parts total, which is written 1:4. Xook prints both, for example <i>Take 20.0 &micro;L Stock + 80.0 &micro;L Diluent = 100.0 &micro;L Total (5X Factor / 1:4 Ratio)</i>, and the toggle lets you enter either convention."],
        ["What if the stock volume comes out below one microlitre?", "A transfer below about 1 &micro;L is under the accuracy of a standard micropipette, so Xook warns and, when the final volume allows it, proposes a two-step plan: a 10X, 20X or 100X working stock made from at least 2 &micro;L of stock, then the final reaction made from that working stock, with every pipetting step at least 2 &micro;L. If no such plan fits, make a larger final volume or start from a weaker stock."],
        ["How is the step factor different from the total dilution in a series?", "The step factor F is what each tube does to the previous one; the total after n tubes is F<sup>n</sup>. In a 1:10 (10X) series, tube 3 holds 10<sup>&minus;3</sup> of the stock concentration, which is why the table shows both the concentration and the total dilution."],
      ],
    },
    "pcr-mix": {
      title: "PCR master mix", bench: true,
      formula: [
        "V<sub>mix,i</sub> = v<sub>i</sub> &times; N &times; (1 + o), for each component i with per-reaction volume v<sub>i</sub>",
        "Water per reaction = V<sub>rxn</sub> &minus; V<sub>template</sub> &minus; &Sigma;v<sub>i</sub>",
        "Final primer concentration = C<sub>stock</sub> &times; v<sub>primer</sub> / V<sub>rxn</sub>",
      ],
      assume: ["Per-reaction volumes follow your polymerase supplier; Xook does not know the enzyme.",
        "The overage o is a percentage of N and stands in for pipetting dead volume; it is not modelled further.",
        "Template is added to each tube separately unless you add it as a component."],
      refs: [{ html: "Saiki, R. K. et al. Primer-directed enzymatic amplification of DNA with a thermostable DNA polymerase. <i>Science</i> 239, 487&ndash;491 (1988)." }],
      refNote: "The master-mix arithmetic itself is volume bookkeeping and has no empirical model.",
      faq: [
        ["What is the difference between N + 1 and +10% overage?", "N + 1 adds one extra reaction, +10% adds a tenth of N. They agree at 10 reactions; at 24 reactions N + 1 is about 4% extra while +10% adds more than two reactions. Xook&rsquo;s <i>Apply N + 1 Overage</i> fix sets the percentage to about 100/N."],
        ["How do I check the final primer concentration?", "Use C<sub>final</sub> = C<sub>stock</sub> &times; v / V<sub>rxn</sub>. One &micro;L of a 10 &micro;M primer in a 25 &micro;L reaction is 0.4 &micro;M, which is the value Xook shows next to the table."],
        ["Should the controls be counted in N?", "Yes. A no-template and a positive control are tubes like any other, and each draws master mix. Include them in the reaction count before the overage is applied so the last tube is not short."],
      ],
    },
    "ligation": {
      title: "DNA ligation", bench: false,
      formula: [
        "insert (ng) = vector (ng) &times; (insert bp / vector bp) &times; R, where R is the insert : vector molar ratio",
        "fmol = ng &times; 10<sup>6</sup> / (660 &times; bp)",
        "volume (&micro;L) = mass (ng) / concentration (ng/&micro;L)",
      ],
      assume: ["Double-stranded DNA averages 660 g/mol per base pair.",
        "The ratio is molar, so it counts DNA ends of insert against vector; it does not model blunt versus sticky-end efficiency.",
        "Ligase, buffer and water amounts are a generic recipe; follow your supplier&rsquo;s numbers if they differ."],
      refs: [], refNote: DEFINITION,
      faq: [
        ["Should I think in ng or in fmol?", "They are the same quantity in two units. 50 ng of a 5,400 bp vector is 14.0 fmol, and a 3:1 insert ratio is 42.1 fmol of a 1,200 bp insert (33.3 ng). Xook shows both so you can match a protocol written in either."],
        ["What if the insert is longer than the vector?", "The arithmetic still holds, but the insert mass can become large. If the volume no longer fits the reaction, lower the vector mass or use a more concentrated insert preparation."],
        ["Why does the volume depend on my concentration reading?", "Xook only converts mass to volume (ng divided by ng/&micro;L), so an error in the concentration moves the ratio by the same factor. A fluorometric double-strand quantification is the safer input than a single absorbance reading."],
      ],
    },
    "gibson": {
      title: "Gibson assembly primers", bench: false,
      formula: [
        "Forward primer = last o nt of the upstream vector + first a nt of the insert",
        "Reverse primer = reverse complement of (first o nt of the downstream vector) + reverse complement of (last a nt of the insert)",
        "Annealing-region Tm: nearest-neighbour model (SantaLucia 1998), 250 nM primer, 50 mM Na<sup>+</sup>",
      ],
      assume: ["The overlap arms are exact vector sequence; the tool does not check them against a map.",
        "Tm is reported for the annealing region only, not for the whole primer.",
        "Hairpin and dimer checks use perfect stems only, with no mismatches and no Mg<sup>2+</sup>."],
      refs: ["gibson", "santalucia"],
      faq: [
        ["Which part of the primer sets the annealing temperature?", "The 3&prime; insert-specific region. In the first cycles only that part pairs with the template; the 5&prime; overlap is there so the products can assemble later. Xook therefore reports the annealing Tm of that region alone."],
        ["Can I order the primers straight from the result?", "Yes. The diagnostics panel under the primers gives hairpin, self-dimer and cross-dimer estimates for the two full-length primers and a CSV order sheet. Treat the estimates as a screen, since they model perfect stems only."],
        ["Does this list the assembly reaction amounts?", "No. Xook designs the primers and, in the Consumables List, assumes a generic 20 &micro;L reaction with 10 &micro;L of 2X master mix. Use your kit&rsquo;s own amounts for the fragments and the mix."],
      ],
    },
    "cells": {
      title: "Cell counting and seeding", bench: true,
      formula: [
        "cells/mL = (live count / squares) &times; dilution &times; 10<sup>4</sup>; viability = live / (live + dead)",
        "suspension (mL) = cells per well &times; wells &times; (1 + e) / cells per mL",
        "medium (mL) = volume per well &times; wells &times; (1 + e) &minus; suspension",
      ],
      assume: ["Each large counting square is 1 mm &times; 1 mm &times; 0.1 mm = 10<sup>&minus;4</sup> mL.",
        "The dilution factor includes the stain (1:1 with trypan blue is 2).",
        "The extra e only covers pipetting loss; it scales cells and medium together, so the final density is unchanged."],
      refs: [], refNote: DEFINITION,
      faq: [
        ["Why is the count multiplied by 10,000?", "One large square holds 1 mm<sup>2</sup> &times; 0.1 mm = 0.1 mm<sup>3</sup>, which is 10<sup>&minus;4</sup> mL. The average count per square therefore scales to cells per mL by a factor of 10<sup>4</sup>."],
        ["Does the extra percentage change the density in each well?", "No. The cell suspension and the medium are both scaled by the same factor, so the density is still cells per well divided by volume per well; the extra only covers what stays in the tip and the reservoir."],
        ["What does the 'cells are too dilute' message mean?", "The suspension you would need to supply that many cells is larger than the total volume you asked for. Spin the cells down and resuspend them in less medium, then count again."],
      ],
    },
    "centrifuge": {
      title: "Centrifuge RCF and RPM", bench: true,
      formula: [
        "RCF (&times; g) = 1.118 &times; 10<sup>&minus;5</sup> &times; r (cm) &times; rpm<sup>2</sup>",
        "rpm = &radic;(RCF / (1.118 &times; 10<sup>&minus;5</sup> &times; r))",
      ],
      assume: ["r is the distance from the rotation axis to the point of interest, usually r<sub>max</sub> at the bottom of the tube.",
        "The constant is (2&pi;/60)<sup>2</sup> / 980.665 cm s<sup>&minus;2</sup>, using standard gravity.",
        "The rotor reads true; a tachometer error of 2% in rpm is 4% in g."],
      refs: [], refNote: "A physical identity (centripetal acceleration over standard gravity), not an empirical model.",
      faq: [
        ["Why does the same rpm give a different g in another rotor?", "Because g grows with the radius. A rotor with a larger radius gives more force at the same rpm, so a protocol should always quote g (or the rotor and rpm), not rpm alone."],
        ["How exact is the constant in the RCF formula?", "It follows from standard gravity, 980.665 cm s<sup>&minus;2</sup>. Local gravity differs from that by well under 1%, which is far below the uncertainty of the rotor radius you enter."],
        ["Does the tool show the force at the top of the tube too?", "Yes. Add r<sub>min</sub> and Xook reports the force at r<sub>min</sub>, r<sub>av</sub> and r<sub>max</sub>, since the force across a spinning tube differs by the ratio of those radii."],
      ],
    },
    "buffer-ph": {
      title: "Buffer pH and recipe", bench: true,
      formula: [
        "pH = pK<sub>a</sub> + log<sub>10</sub>([base]/[acid]); base fraction = 10<sup>pH&minus;pK<sub>a</sub></sup> / (1 + 10<sup>pH&minus;pK<sub>a</sub></sup>)",
        "pK<sub>a</sub>(T) = pK<sub>a</sub>(25 &deg;C) + (dpK<sub>a</sub>/dT) &times; (T &minus; 25)",
        "Van Slyke capacity &beta; = 2.303 &times; C &times; K<sub>a</sub>[H<sup>+</sup>] / (K<sub>a</sub> + [H<sup>+</sup>])<sup>2</sup>",
      ],
      assume: ["Concentrations stand in for activities, so ionic strength is not corrected.",
        "The temperature coefficient of the pK<sub>a</sub> is treated as linear around 25 &deg;C.",
        "Once the two forms are weighed the ratio is fixed; only the pK<sub>a</sub> moves with temperature."],
      refs: [{ html: "Good, N. E. et al. Hydrogen ion buffers for biological research. <i>Biochemistry</i> 5, 467&ndash;477 (1966)." }],
      faq: [
        ["How far from the pKa can I make a buffer?", "The capacity falls steeply away from the pK<sub>a</sub> and peaks at pH = pK<sub>a</sub>, where &beta; = 0.576 &times; C. Past about one pH unit the buffer barely buffers, and Xook flags a target that far out."],
        ["Does ionic strength change the pH I get?", "Yes, a little. The Henderson-Hasselbalch step here uses concentrations, not activities, so a salty buffer can sit a few hundredths of a pH unit away from the prediction. Check the final pH with a calibrated electrode."],
        ["What does the buffer capacity number mean?", "It is the Van Slyke capacity in mol/L of strong acid or base per pH unit: how much you can add before the pH moves by one unit. Higher concentrations and a pH close to the pK<sub>a</sub> give a higher value."],
      ],
    },
    "protein-wb": {
      title: "Protein assay and Western loading", bench: true,
      formula: [
        "Standard curve: OD = m &times; c + b (least squares), or a four-parameter logistic",
        "c<sub>sample</sub> = (OD &minus; b) / m &times; dilution",
        "volume per lane = &micro;g per lane / c<sub>sample</sub>; dye = well volume / dye fold; lysis buffer = well volume &minus; sample &minus; dye",
      ],
      assume: ["Samples read inside the range of the standards; outside it the curve is an extrapolation.",
        "Standards and samples are in the same buffer, and the blank is already subtracted.",
        "Lane volumes are equalised with lysis buffer, so every lane has the same volume and composition."],
      refs: [{ html: "Smith, P. K. et al. Measurement of protein using bicinchoninic acid. <i>Anal. Biochem.</i> 150, 76&ndash;85 (1985)." },
        { html: "Bradford, M. M. A rapid and sensitive method for the quantitation of microgram quantities of protein utilizing the principle of protein-dye binding. <i>Anal. Biochem.</i> 72, 248&ndash;254 (1976)." }],
      faq: [
        ["Why is lysis buffer added to every lane?", "So each lane has the same total volume and the same buffer composition. Unequal volumes can overfill a well or change how the band runs, which makes lanes harder to compare."],
        ["Can I load replicate standards?", "Yes. Add a replicate column to the standards table and the curve is fitted to the readings you enter. Duplicates show a pipetting problem that a single reading hides."],
        ["What if the sample volume is larger than the room in the well?", "The result shows the room left after the loading dye. If a lane needs more sample than that, load fewer &micro;g, concentrate the lysate, or use a larger well volume; Xook will not shrink the dye to make it fit."],
      ],
    },
    "qpcr": {
      title: "qPCR relative quantification", bench: true,
      formula: [
        "&Delta;Ct = Ct<sub>target</sub> &minus; Ct<sub>reference</sub> per replicate; &Delta;&Delta;Ct = mean &Delta;Ct<sub>treated</sub> &minus; mean &Delta;Ct<sub>control</sub>; fold = 2<sup>&minus;&Delta;&Delta;Ct</sup>",
        "Efficiency-corrected (Pfaffl): fold = E<sub>target</sub><sup>&Delta;Ct<sub>target</sub></sup> / E<sub>ref</sub><sup>&Delta;Ct<sub>ref</sub></sup>, with &Delta;Ct = Ct<sub>control</sub> &minus; Ct<sub>treated</sub>",
        "E = 10<sup>&minus;1/slope</sup> from a standard curve; p value: Welch&rsquo;s t test on the per-replicate &Delta;Ct",
      ],
      assume: ["Without correction, both primer pairs are assumed to amplify at about 100% efficiency (E = 2).",
        "Replicate i of the target is paired with replicate i of each reference gene.",
        "Reference genes are stable across the conditions compared; Xook reports a stability value but does not validate the panel."],
      validation: [
        "Checked in tests/scientific-benchmarks.test.mjs against values worked out by hand in the test file, not read from the tool: &Delta;&Delta;Ct = &minus;3 gives an 8-fold change; a 1.5-cycle shift in both target and reference gives 1.0; the efficiency-corrected ratio equals E<sub>target</sub><sup>&Delta;Ct</sup> / E<sub>ref</sub><sup>&Delta;Ct</sup> for E = 1.9 and 2.0 (relative tolerance 10<sup>&minus;5</sup>); with both efficiencies at 2 it equals the 2<sup>&minus;&Delta;&Delta;Ct</sup> value; E = 10<sup>&minus;1/slope</sup> is exact for a slope of &minus;3.3219 (100%).",
        "Not claimed: agreement with the p values, error bars or reference-gene stability values of any other program. Those were not compared.",
      ],
      refs: ["livak", "pfaffl", "rieu2009"],
      faq: [
        ["Why are the error bars asymmetric?", "The spread is computed on &Delta;Ct, which is a log2 quantity, and then transformed back with 2<sup>&minus;x</sup>. A symmetric error in cycles becomes an asymmetric one in fold change."],
        ["Is the p value calculated on the fold change or on delta Ct?", "On &Delta;Ct, with Welch&rsquo;s t test. The &Delta;Ct values are on a log scale where the spread is closer to normal; testing the fold values directly would not be."],
        ["What does a fold change of 0.25 mean?", "2<sup>&minus;&Delta;&Delta;Ct</sup> = 0.25 is a &Delta;&Delta;Ct of +2 cycles, so the target is four-fold lower in the treated group than in the control group."],
      ],
    },
    "sequence-converter": {
      title: "DNA / RNA converter", bench: false,
      formula: [
        "Complement: A&harr;T (A&harr;U in RNA), C&harr;G; reverse complement = the complement read 3&prime;&rarr;5&prime;",
        "mRNA from a template strand = reverse complement of the input, spelled with U",
        "Translation: standard genetic code (NCBI table 1) in the chosen frame; &ldquo;All 6 Frames&rdquo; = three forward + three reverse-complement frames",
      ],
      assume: ["IUPAC ambiguity codes are complemented (N stays N); a codon that contains one translates to X.",
        "The standard nuclear code is used, not a mitochondrial or bacterial variant table.",
        "Frames are read from the first base you paste, so a missing base shifts the frame."],
      refs: [{ html: "Watson, J. D. &amp; Crick, F. H. C. Molecular structure of nucleic acids. <i>Nature</i> 171, 737&ndash;738 (1953)." },
        { html: "NCBI, The Genetic Codes, translation table 1 (standard code). https://www.ncbi.nlm.nih.gov/Taxonomy/Utils/wprintgc.cgi" }],
      faq: [
        ["Why do six frames matter?", "Coding sequence can sit on either strand and start at any of three offsets. Reading all six and looking for a long stretch without a stop codon is the quickest way to find which one is real."],
        ["Why does a codon with an N translate to X?", "An ambiguous base can stand for several nucleotides and so for several amino acids. Xook shows X for that codon instead of choosing one; resolve the base, or translate each possibility, if the residue matters."],
        ["Is my sequence sent to a server?", "No. The conversion runs in your browser; nothing is uploaded or stored on a server."],
      ],
    },
    "oligo": {
      title: "Oligo Tm and properties", bench: true,
      formula: [
        "Tm = &Delta;H &times; 1000 / (&Delta;S + R ln(C<sub>T</sub>/4)) &minus; 273.15, with R = 1.987 cal mol<sup>&minus;1</sup> K<sup>&minus;1</sup> (C<sub>T</sub> instead of C<sub>T</sub>/4 for a self-complementary oligo)",
        "&Delta;H and &Delta;S = sum of nearest-neighbour stacks + terminal initiation (G/C end +0.1 kcal, &minus;2.8 cal/K; A/T end +2.3, +4.1) + symmetry term (&minus;1.4 cal/K) when self-complementary",
        "Salt correction: &Delta;S<sub>salt</sub> = &Delta;S + 0.368 &times; (N &minus; 1) &times; ln[Na<sup>+</sup>]",
      ],
      assume: ["A perfectly matched DNA duplex that melts in a two-state transition.",
        "Defaults are 250 nM oligo and 50 mM Na<sup>+</sup>; there is no Mg<sup>2+</sup>, dNTP, DMSO or formamide correction.",
        "Only A, C, G and T are accepted; ambiguity codes are refused rather than averaged."],
      validation: [
        "Checked in tests/scientific-benchmarks.test.mjs: Tm agrees within 0.1 &deg;C with an independent re-implementation of the SantaLucia (1998) parameters, initiation terms, symmetry term and the 0.368 &times; (N &minus; 1) &times; ln[Na<sup>+</sup>] salt term, written separately in the test, for six sequences at 50 and 150 mM Na<sup>+</sup> (250 nM oligo); and within 0.1 &deg;C of a reference table of Tm values committed as tests/tm_reference.json, which the tests describe as computed with Biopython (the repository does not record the script or Biopython version used).",
        "Not claimed: agreement with any primer-design program or vendor calculator, Mg<sup>2+</sup>/dNTP-corrected values, or oligos with mismatches or modifications.",
      ],
      refs: ["santalucia"],
      faq: [
        ["How much does the salt concentration move the Tm?", "Noticeably. For AGCGGATAACAATTTCACACAGG the model gives 55.6 &deg;C at 50 mM Na<sup>+</sup> and 61.1 &deg;C at 150 mM, which is why two calculators can disagree by several degrees with identical sequences."],
        ["Which strand concentration is assumed?", "250 nM total oligo by default. For two different strands the model uses C<sub>T</sub>/4; for a self-complementary oligo it uses C<sub>T</sub> and adds the symmetry term."],
        ["Why is there no Tm for a primer with an N or R?", "The nearest-neighbour table needs a defined base at every position. Xook refuses ambiguity codes rather than inventing a value; calculate each possible sequence instead."],
      ],
    },
    "fcs-viewer": {
      title: "Flow cytometry FCS workbench", bench: true,
      formula: [
        "Stain Index SI = (median<sub>pos</sub> &minus; median<sub>neg</sub>) / (2 &times; rSD<sub>neg</sub>), with rSD = 1.4826 &times; MAD of the negative population",
        "Compensation: observed = M &times; true, so true = observed &times; M<sup>&minus;1</sup>, with M the spillover matrix (inverted by Gauss-Jordan elimination)",
        "Display scale: arcsinh(x / cofactor); gates and statistics are computed on the values of the chosen channel",
      ],
      assume: ["Spillover is linear in the detector signal and the single-stain controls are as bright as the stained sample.",
        "The negative population for the Stain Index is the rest of the parent gate, so it depends on how the gate is drawn.",
        "Research use only: this is not a validated clinical analysis."],
      validation: [
        "Checked in tests/scientific-benchmarks.test.mjs and tests/fcs-parser.test.js against hand-derived values: the Stain Index equals (median<sub>pos</sub> &minus; median<sub>neg</sub>) / (2 &times; 1.4826 &times; MAD<sub>neg</sub>) on a small dataset (tolerance 10<sup>&minus;6</sup>) and is unchanged by a common rescaling; the spillover inverse satisfies M &times; M<sup>&minus;1</sup> = I to 10<sup>&minus;6</sup> on a 4 &times; 4 matrix and matches the closed 2 &times; 2 inverse to 10<sup>&minus;12</sup>, and a singular matrix is refused.",
        "The file reader is tested on synthetic FCS 2.0, 3.0, 3.1 and 3.2 files written by the tests (float, double and integer channels, both byte orders, escaped delimiters, $SPILLOVER); values and channel labels round-trip exactly. No files from, and no output of, other cytometry software were compared.",
      ],
      refs: [{ html: "Maecker, H. T., Frey, T. R., Nomura, L. E. &amp; Trotter, J. Selecting fluorochrome conjugates for maximum sensitivity. <i>Cytometry A</i> 62, 169&ndash;173 (2004)." },
        { html: "Spidlen, J. et al. Data file standard for flow cytometry, version FCS 3.1. <i>Cytometry A</i> 77, 97&ndash;100 (2010)." }, "roederer2001", "nguyen2013"],
      faq: [
        ["How can I confirm that my .fcs file never leaves the browser?", "Open the browser&rsquo;s developer tools on the Network tab before you load the file: parsing, gating and plotting make no request that carries it. Once installed as an app the page also works offline."],
        ["Why is a Stain Index blank?", "It needs events both inside and outside the gate, and a non-zero spread outside. A gate that holds every event, or a perfectly constant negative, leaves nothing to divide by."],
        ["Why does the Stain Index use medians rather than means?", "Medians and the MAD-based rSD barely move for a few outlier events or a tail, so the index describes the bulk of the two populations instead of being pulled by debris."],
      ],
    },
    "doseresponse": {
      title: "Dose-response curve", bench: true,
      formula: [
        "y = bottom + (top &minus; bottom) / (1 + (IC<sub>50</sub> / x)<sup>h</sup>), with h the Hill slope",
        "Least-squares fit by Nelder&ndash;Mead on log<sub>10</sub> IC<sub>50</sub>, using points with x &gt; 0; bottom and top can be held fixed",
        "95% CI: IC<sub>50</sub> &times; 10<sup>&plusmn;t<sub>0.975,df</sub> &times; SE(log IC<sub>50</sub>)</sup>, with SE from the numerical Jacobian",
      ],
      assume: ["Responses follow a single sigmoid; biphasic or hormetic data are not described by it.",
        "Errors are roughly constant and independent across doses; there is no weighting.",
        "The interval is asymptotic and can be too narrow or too wide when the data barely reach a plateau."],
      refs: ["sebaugh2011", "nelder"],
      faq: [
        ["Why are doses of zero left out of the fit?", "The curve is fitted on a log dose scale, where zero does not exist. Put the untreated control in as the response at the lowest plateau (or fix the bottom) rather than as a dose of 0."],
        ["What does R squared tell me for a four-parameter fit?", "Xook reports 1 &minus; SS<sub>res</sub> / SS<sub>tot</sub>. It says how much of the spread the curve removes but it is not comparable between models with different numbers of parameters."],
        ["How many points do I need?", "At least as many doses above zero as free parameters: four, or two if you fix both plateaus. A confidence interval also needs spare degrees of freedom, so more doses on the slope of the curve help most."],
      ],
    },
  };

  const IDS = Object.keys(DATA);
  const has = (id) => Object.prototype.hasOwnProperty.call(DATA, id);

  /** Plain text of an HTML fragment, for JSON-LD: tags dropped, the entities used here decoded. */
  function plain(html) {
    const map = { amp: "&", lt: "<", gt: ">", quot: '"', rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d", micro: "\u00b5", times: "\u00d7", minus: "\u2212", deg: "\u00b0",
      prime: "\u2032", rarr: "\u2192", harr: "\u2194", radic: "\u221a", plusmn: "\u00b1", ndash: "\u2013", pi: "\u03c0", beta: "\u03b2", nbsp: " ", middot: "\u00b7", Delta: "\u0394", Sigma: "\u03a3", sup2: "\u00b2" };
    return String(html).replace(/<[^>]*>/g, "").replace(/&([a-zA-Z0-9]+);/g, (m, n) => (n in map ? map[n] : m)).replace(/\s+/g, " ").trim();
  }
  const refHtml = (r) => {
    if (typeof r === "object") return r.html;
    const REFS = XK.methodsCite && XK.methodsCite.REFS;
    const e = REFS && REFS[r];
    if (!e) return r;
    const t = e.full.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return e.doi ? t.replace("doi:" + e.doi, '<a href="https://doi.org/' + e.doi + '" target="_blank" rel="noopener noreferrer">doi:' + e.doi + "</a>") : t;
  };
  /** The questions of a tool as [question, answer] in plain text (for the FAQPage markup). */
  function faqFor(id) { return has(id) ? DATA[id].faq.map(([q, a]) => [plain(q), plain(a)]) : []; }
  const verifyLine = (d) => (d.bench ? VERIFIED : UNBENCHED);

  /** The same content as markup for the generated page (crawlable; the app removes it and draws the accordions). */
  function staticHtml(id, refResolver) {
    if (!has(id)) return "";
    const d = DATA[id];
    const rh = refResolver || refHtml;
    const out = ['<div class="bench-static" data-bench-static>', "<h2>Methodology &amp; Reference Formula</h2>", "<ul>" + d.formula.map((f) => "<li>" + f + "</li>").join("") + "</ul>",
      "<p><b>Assumptions.</b> " + d.assume.join(" ") + "</p>",
      d.refs.length ? "<p><b>References.</b> " + d.refs.map((r) => rh(r)).join(" ") + "</p>" : "<p>" + (d.refNote || DEFINITION) + "</p>",
      ...(d.validation ? ["<p><b>Validation &amp; Precision.</b> " + d.validation.join(" ") + "</p>"] : []),
      "<p>" + verifyLine(d) + "</p>", "<h2>Bench FAQ</h2>"];
    for (const [q, a] of d.faq) out.push("<h3>" + q + "</h3>", "<p>" + a + "</p>");
    out.push("</div>");
    return out.join("\n");
  }

  // ---------- DOM ----------
  const h = (...a) => XK.ui.h(...a);
  const OWN_METHOD = new Set(["fcs-viewer"]);
  /** The two accordions for a tool, collapsed; null for a tool without a card. */
  function render(id) {
    if (!has(id)) return null;
    const d = DATA[id];
    const refs = d.refs.length
      ? h("ol", { class: "bcard-refs" }, d.refs.map((r) => h("li", { html: refHtml(r) })))
      : h("p", { class: "bcard-note" }, d.refNote || DEFINITION);
    const method = h("details", { class: "card bcard bcard-method" }, h("summary", null, "Methodology & Reference Formula"),
      h("div", { class: "bcard-body" },
        h("h3", null, "Formula"), h("ul", { class: "bcard-formula" }, d.formula.map((f) => h("li", { html: f }))),
        h("h3", null, "Assumptions"), h("ul", null, d.assume.map((a) => h("li", { html: a }))),
        h("h3", null, d.refs.length ? "References" : "Citation"), refs,
        d.validation ? h("h3", null, "Validation & Precision") : null, d.validation ? h("ul", { class: "bcard-validation" }, d.validation.map((v) => h("li", { html: v }))) : null,
        h("p", { class: "bcard-verify" }, verifyLine(d))));
    const faq = h("section", { class: "card bcard bcard-faq", "aria-label": "Bench FAQ" }, h("h2", { class: "bcard-title" }, "Bench FAQ"),
      d.faq.map(([q, a]) => h("details", { class: "bcard-q" }, h("summary", { html: q }), h("div", { class: "bcard-a", html: a }))));
    // A tool that draws its own methodology and reference cards keeps only the FAQ here, so the page shows one set.
    return h("div", { class: "bench-cards" }, OWN_METHOD.has(id) ? null : method, faq);
  }

  XK.benchCards = { DATA, IDS, has, plain, faqFor, staticHtml, render, refHtml, VERIFIED, UNBENCHED };
  if (typeof module === "object" && module.exports) module.exports = XK.benchCards;
})(typeof globalThis !== "undefined" ? globalThis : this);
