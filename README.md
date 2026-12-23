<div align="center">

# Xook — Free, Offline-Capable Molecular Biology & Lab Workbench

**78 browser-based tools for the bench: cloning, qPCR, plots, buffers and plates. No sign-up, no upload.**

[![Live App](https://img.shields.io/badge/Live%20App-xook.uk-1f6feb)](https://xook.uk)
[![Release](https://img.shields.io/badge/release-v5.0.0-2da44e)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Client-side](https://img.shields.io/badge/100%25-client--side-8250df)](#your-data-stays-yours)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25019876.svg)](https://doi.org/10.5281/zenodo.25019876)

**[Open Xook → xook.uk](https://xook.uk)**

</div>

*Xook* (“shohk”) is Yucatec Maya for *to read* and *to count*.

<!-- SCREENSHOTS -->
<p align="center">
  <img src="docs/screenshot-workbench.png" alt="Xook workbench with a calculator open" width="48%">
  <img src="docs/screenshot-plasmid.png" alt="Xook plasmid map maker" width="48%">
</p>
<!-- /SCREENSHOTS -->

## Why researchers use Xook

- **78 interactive tools** across cloning, sequence analysis, plotting and statistics, cell culture and solution prep, plus 40 buffer recipes and 20 reference tables.
- **Client-side privacy.** Calculations run in your browser; sequences and data are never uploaded.
- **Offline PWA.** Install it from Chrome or Edge (or Add to Home Screen on iOS) and it keeps working without a connection.
- **Bench Log.** Your calculations from the last seven days, copied as Markdown for any electronic lab notebook in one click.
- **Tube rack & QR labels.** Print tube labels with QR codes and map your freezer boxes.
- **Shows its work.** Every tool lists the formula it uses; statistics are checked against SciPy in the test suite.

## Tool directory

Every link opens the tool on its own page at xook.uk.

### Cloning & Sequence Analysis

| Tool | What it does |
|---|---|
| [Agarose & SDS-PAGE gel simulator](https://xook.uk/gel-sim-calculator) | Run an agarose or SDS-PAGE gel on screen: ladder, voltage and time, before you pour one. |
| [Batch DNA/RNA QC](https://xook.uk/batch-nucleic-acid-qc-calculator) | Paste a run of readings: purity flags and the µL to pipette to bring every sample to one concentration. |
| [Kaplan-Meier survival analysis](https://xook.uk/survival-analysis-calculator) | Survival curves with censor ticks, Greenwood bands, number at risk, median survival, log-rank test and hazard ratio. |
| [ROC curve & AUC analyzer](https://xook.uk/roc-auc-calculator) | ROC curve, AUC with DeLong interval, Youden cutoff, live confusion matrix and Fisher's exact test; takes data from the FCS and plate reader analyzers. |
| [Stat Test analyzer](https://xook.uk/stat-test-calculator) | Normality and variance checks, a test advisor, t tests, Mann-Whitney, Wilcoxon, ANOVA, Kruskal-Wallis, Tukey, Dunnett, Dunn and two-way ANOVA, with a figure and a methods paragraph. |
| [FCS flow cytometry analyzer](https://xook.uk/fcs-viewer-calculator) | Open .fcs files in the browser: multi-tube gating, compensation, asinh axes, FMO overlay, counts, % parent and MFI. |
| [Chromatogram viewer](https://xook.uk/ab1-viewer-calculator) | Open an .ab1 trace in the browser: peaks, base calls, quality, and mixed positions. |
| [Codon optimizer](https://xook.uk/codon-opt-calculator) | Reverse-translate amino acid sequences using optimal high-frequency codons for E. coli or Human expression. |
| [CRISPR sgRNA finder](https://xook.uk/crispr-calculator) | Scan DNA sequences for SpCas9 (5'-NGG) sgRNA targets on both strands with GC% and efficiency heuristics. |
| [DNA & RNA quantity](https://xook.uk/nucleic-acid-calculator) | Concentration from A260 with purity checks, and mass ↔ moles ↔ copy number. |
| [DNA copy number](https://xook.uk/copy-number-calculator) | Convert DNA/RNA mass (ng, µg, pg) and fragment length (bp/nt) into exact molecule copy numbers. |
| [DNA ligation](https://xook.uk/ligation-calculator) | Calculate insert DNA mass (ng) and volume (µL) required for vector-to-insert molar ratios. |
| [DNA reverse complement & ORF](https://xook.uk/seq-tools-calculator) | Compute reverse complement, GC%, and 6-frame amino acid translations locally in your browser. |
| [Gibson cloning primers](https://xook.uk/gibson-calculator) | Automatically design forward and reverse overlap primers for Gibson Assembly or In-Fusion seamless cloning. |
| [In-silico cloning simulator](https://xook.uk/cloning-sim-calculator) | Assemble a vector and inserts on screen, then check the map, reading frame and a diagnostic gel before you cut or order anything. |
| [PCR & qPCR primer designer](https://xook.uk/primer-designer-calculator) | Design PCR or qPCR primer pairs over a template, with Tm, GC, dimer risk and where they land. |
| [PCR master mix](https://xook.uk/pcr-mix-calculator) | Scale a PCR or qPCR recipe to any number of reactions, with water filled in. |
| [Plasmid map maker](https://xook.uk/plasmid-map-calculator) | Draw publication-ready circular plasmid maps with directional gene features, promoters, and scale ticks. |
| [Primer & oligo](https://xook.uk/oligo-calculator) | Tm, GC content, molecular weight and reverse complement of a DNA oligo. |
| [Primer dimer & hairpin](https://xook.uk/dimer-calculator) | Check a primer pair for self-dimers, cross-dimers and hairpins, with the binding free energy and where it sits. |
| [Protein MW & pI](https://xook.uk/protein-mw-calculator) | Calculate protein molecular weight (kDa), theoretical isoelectric point (pI), and A280 extinction coefficient. |
| [Restriction digest](https://xook.uk/restriction-calculator) | Find common restriction enzyme cut sites and predict linear or circular plasmid fragment sizes (bp). |
| [Sanger CRISPR editing analyzer](https://xook.uk/crispr-edit-calculator) | Estimate CRISPR editing efficiency and frameshift rate from a control and an edited Sanger .ab1 read, locally in your browser. |
| [Sequence alignment plot](https://xook.uk/msa-viewer-calculator) | Visualize aligned FASTA sequences with color-coded bases, mismatch highlighting, and consensus PNG export. |
| [Transformation efficiency](https://xook.uk/transformation-efficiency-calculator) | Work out CFU per µg of DNA from a plate count, correcting for how much of the recovery you plated. |

### Scientific Plotting & Statistics

| Tool | What it does |
|---|---|
| [Multi-panel figure assembler](https://xook.uk/figure-assembler-calculator) | Pin figures from any plot tool, arrange them on a journal grid with aligned y-axis spines, and export one Illustrator SVG or a 600 dpi PNG. |
| [Bar & dot plot](https://xook.uk/barplot-calculator) | Mean ± SD/SEM with every data point, a t test or ANOVA, significance brackets, and a figure you can export. |
| [Biochem equation visualizer](https://xook.uk/biochem-sim-calculator) | Hill, PCR, titration, FRET and peak resolution, each as a curve you can move. |
| [DE analysis & volcano](https://xook.uk/de-analysis-calculator) | Run differential expression (log2FC, Welch's t-test, BH FDR) and generate interactive Volcano plots locally. |
| [Dose-response & IC50](https://xook.uk/doseresponse-calculator) | Fit a four-parameter curve to dose-response data and get IC50 or EC50 with its 95% confidence interval. |
| [Enrichment dot & bar plot](https://xook.uk/enrichment-plot-calculator) | Turn a GO or KEGG enrichment table into a publication-ready bubble plot or bar plot, locally. |
| [Enzyme kinetics & inhibitors](https://xook.uk/enzyme-kinetics-calculator) | See what an inhibitor does to a Michaelis-Menten curve, or fit Km and Vmax to your own readings. |
| [Expression heatmap](https://xook.uk/heatmap-calculator) | Generate row-scaled Z-score expression heatmaps from CSV/TSV matrices locally in your browser. |
| [Gel densitometry](https://xook.uk/gel-densitometry-calculator) | Normalise western blot bands to a loading control and to the control group (several targets, SD, SEM, Source Data), then send the fold changes to the Stat Test or bar plot. |
| [Gene Venn diagram](https://xook.uk/venn-calculator) | Compare 2 or 3 gene lists to find intersections, unique genes, and export publication-ready Venn diagrams. |
| [Multi-gene qPCR plate analyzer](https://xook.uk/qpcr-plate-calculator) | Paste a raw Ct table, flag bad replicates, normalise to one or more reference genes and get 2^(-ΔΔCt) for every gene. |
| [PCA analysis](https://xook.uk/pca-calculator) | Run Principal Component Analysis (PC1 vs PC2) on expression matrices to visualize sample clustering. |
| [Plate reader analyzer](https://xook.uk/plate-reader-analyzer-calculator) | Fit a linear or 4PL standard curve to a 96 or 384-well plate, flag high-CV replicates and export a cherry-pick worklist for the robot compiler. |
| [Plate reader parser](https://xook.uk/plate-reader-parser-calculator) | Paste an 8×12 grid, mark blanks and groups, and get blanked means with replicate CVs. |
| [Protein assay & Western loading](https://xook.uk/protein-wb-calculator) | Fit a BSA standard curve, then work out sample, lysis buffer and loading dye volumes for a Western blot. |
| [qPCR fold change & efficiency](https://xook.uk/qpcr-calculator) | Calculate relative gene expression fold change (2^-ΔΔCt) with SD and check qPCR primer efficiency from slope. |
| [Sample size & power](https://xook.uk/power-calculator) | How many samples per group you need, or the power of the n you have — for two means or two proportions. |
| [Standard curve](https://xook.uk/stdcurve-calculator) | Fit a standard curve (linear or 4PL), read unknown concentrations off it, and export the figure. |
| [UpSet plot](https://xook.uk/upset-plot-calculator) | Compare 3 to 8 gene or sample lists as an UpSet plot, and read off the genes in any intersection. |
| [Western blot panel composer](https://xook.uk/blot-composer-calculator) | Crop and label blot strips into a journal-ready panel, with splice dividers and an un-cropped source sheet. |

### Wet-Lab & Cell Culture

| Tool | What it does |
|---|---|
| [Acid & base molarity](https://xook.uk/acid-base-molarity-calculator) | What the concentrated bottle actually is in mol/L, and the volume to take for a target. |
| [Antibiotic stocks](https://xook.uk/antibiotics-calculator) | Stock and working concentrations for the usual antibiotics, and how much stock to add. |
| [Antibody dilution](https://xook.uk/antibody-calculator) | Calculate antibody stock and blocking buffer volumes by dilution ratio (1:X) or working concentration. |
| [Automated liquid handler simulator](https://xook.uk/liquid-handler-calculator) | Dry-run a pipetting protocol on a virtual deck, then export an Opentrons script or CSV worklist. |
| [Robot protocol compiler](https://xook.uk/robot-protocol-compiler-calculator) | Lay out an Opentrons deck, compile a worklist into an Opentrons or PyLabRobot script and dry-run every move first. |
| [Liquid class tuner](https://xook.uk/liquid-class-tuner-calculator) | Pipetting technique and robot flow rates, air gap and delays for viscous, volatile and foaming liquids; apply them to the robot compiler. |
| [Thermocycler profile builder](https://xook.uk/thermocycler-builder-calculator) | Design a PCR, touchdown, fast qPCR, Gibson or digest program, see the curve and exact run time, and export Opentrons or PyLabRobot code. |
| [Hardware bridge console](https://xook.uk/hardware-bridge-calculator) | Send commands to a serial lab device with WebSerial, hand a protocol to a local robot companion, or rehearse on a virtual device, with STOP and a dry-run guard. |
| [Bead cleanup simulator](https://xook.uk/bead-cleanup-simulator-calculator) | SPRI bead volumes for single and double-sided size selection, a modelled size profile and exportable automation steps. |
| [Bench timers](https://xook.uk/timers-calculator) | Run several named countdowns at once for incubations, spins and washes. |
| [Buffer pH & recipe](https://xook.uk/buffer-ph-calculator) | Work out what to weigh for a buffer at a given pH, and what that pH becomes at the temperature you use it. |
| [Buffer recipes](https://xook.uk/buffers-calculator) | Scale standard lab buffer recipes (1X/10X PBS, 1X/50X TAE, Tris-HCl, RIPA) to any target volume. |
| [Cell count & seeding](https://xook.uk/cells-calculator) | Cells per mL and viability from a hemocytometer, and how much to seed. |
| [Centrifuge speed](https://xook.uk/centrifuge-calculator) | Convert rpm to × g (RCF) and back for your rotor. |
| [CFU/mL](https://xook.uk/cfu-calculator) | Viable count from colony counts, the dilution plated and the volume spread. |
| [Doubling time & passage](https://xook.uk/doubling-calculator) | Doubling time from two counts, then how many cells to seed to have what you need on the day you need it. |
| [Equipment schedule](https://xook.uk/maintenance-calculator) | Keep calibration and service dates, see what is overdue, and export to your calendar. |
| [Flow cytometry MFI](https://xook.uk/flow-cytometry-mfi-calculator) | Staining index, MFI fold change, and cells/µL from counting beads. |
| [Flow cytometry panel & compensation](https://xook.uk/flow-panel-calculator) | Pick fluorophores for 2-8 antigens, see estimated spillover as a heat map, get bench alerts and a compensation controls checklist. |
| [Freezer box map](https://xook.uk/boxes-calculator) | Map what is in every position of your freezer and nitrogen boxes, and find a vial fast. |
| [Molarity](https://xook.uk/molarity-calculator) | Mass needed for a solution, or its volume or concentration. |
| [Molecular weight](https://xook.uk/molecular-weight-calculator) | Molecular weight from a chemical formula, hydrates included, and the grams to weigh out. |
| [Percent ↔ molarity](https://xook.uk/percent-molarity-calculator) | Convert between % w/v, % w/w and % v/v and molar concentration, then work out the dilution. |
| [Plate layout](https://xook.uk/plate-calculator) | Design a 96- or 384-well plate by dragging, then export CSV for your instrument. |
| [Plate map designer](https://xook.uk/plate-map-designer-calculator) | Lay out a 96 or 384-well plate with serial dilutions, replicates and controls, step through it at the bench, and export a CSV or JSON worklist. |
| [Reagent inventory](https://xook.uk/inventory-calculator) | Track reagents and supplies with locations, and see what is low or expiring. |
| [Rotor k-factor & spin time](https://xook.uk/rotor-k-calculator) | Convert a spin between rotors by k-factor, with the correction for running below top speed. |
| [Serial dilution](https://xook.uk/serial-dilution-calculator) | A dilution series: concentration, transfer and diluent volume for every tube. |
| [Stock dilution (C1V1)](https://xook.uk/dilution-calculator) | C1·V1 = C2·V2: how much stock to add, and how much diluent. |
| [Tally counter](https://xook.uk/tally-counter-calculator) | Two-channel click counter for cells or colonies, with viability and an undo. |
| [Transfection mix](https://xook.uk/transfection-mix-calculator) | Scale a Lipofectamine or PEI transfection to any number of wells, with the two tubes written out. |
| [Tube labels & QR](https://xook.uk/labels-calculator) | Print numbered cryovial and tube labels, with QR codes, on standard label sheets. |
| [Wet-lab flow simulator](https://xook.uk/lab-flow-calculator) | Wire up a protocol as blocks and run it: volumes, concentrations, heat kills and a virtual gel. |

### Common Buffer Recipes

- [10X PBS Buffer Recipe](https://xook.uk/10x-pbs-recipe)
- [1X TBS & 1X TBST (TBS + 0.1% Tween 20) Recipe](https://xook.uk/1x-tbst-recipe)
- [1M Tris-HCl pH 8.0 Recipe](https://xook.uk/1m-tris-hcl-ph-8-recipe)
- [0.5M EDTA pH 8.0 Recipe](https://xook.uk/0-5m-edta-ph-8-recipe)
- [10% SDS Solution Recipe](https://xook.uk/10-percent-sds-recipe)
- [50X TAE Buffer Recipe](https://xook.uk/50x-tae-recipe)
- [10X TBE Buffer Recipe](https://xook.uk/10x-tbe-recipe)
- [RIPA Lysis Buffer Recipe](https://xook.uk/ripa-lysis-buffer-recipe)
- [70% Ethanol Recipe](https://xook.uk/70-percent-ethanol-recipe)
- [50 mg/mL Kanamycin Stock Recipe](https://xook.uk/50mg-ml-kanamycin-recipe)
- [100 mg/mL Ampicillin Stock Recipe](https://xook.uk/100mg-ml-ampicillin-recipe)
- [1M MgCl2 Stock Recipe](https://xook.uk/1m-mgcl2-recipe)

All 40 recipes are at [xook.uk/recipes](https://xook.uk/recipes), and the reference tables (ladders, restriction enzymes) at [xook.uk/reference](https://xook.uk/reference).

## Install it / use it offline

Chrome and Edge show an **Install** button in the sidebar; on iPhone and iPad use **Share → Add to Home Screen**. You can also download the repository (**Code → Download ZIP**), unzip it and open `index.html` in any browser.

## Vision & Roadmap

Xook is growing from a zero-login wet-lab calculator suite into a browser-based protocol compiler for physical lab automation. It aims to bridge everyday bench calculations, in-silico protocol simulation and liquid-handling hardware, with a human in the loop for safety checks and everything running locally in your browser ([xook.uk](https://xook.uk)). Nothing is uploaded at any step.

| Phase | Status | What it covers |
| --- | --- | --- |
| **1. Bench-side calculator & simulation suite** | Live | 78 zero-login tools for molecular biology, cloning, buffer recipes and statistical plotting. Offline PWA, a 7-day `Bench Log` with one-click ELN Markdown export, and a `Tube` rack & QR label generator. |
| **2. Plate mapping & standardized worklist middleware** | Live | Interactive 96/384-well plate layout designer with guided human pipetting mode. SPRI magnetic bead cleanup and fragment size-selection simulator. Vendor-neutral transfer worklist export (`CSV` and structured `JSON`). |
| **3. Physical lab automation & robot protocol compiler** | Live (4.4) | Interactive SBS deck layout designer and visual dry-run simulator (pipette volume-bound and tip-count validation). One-click compilation to executable **Opentrons Python Protocol API** and hardware-agnostic **PyLabRobot** scripts. Structured protocol schema export (`LabOP` / `MCP`-compatible JSON) for reproducible self-driving lab workflows. The schema export is still planned. |
| **4. Closed-loop lab automation** | Live (4.5) | Design (plate map) → liquid tuning (`Liquid class tuner`) → robot execution (compiler) → plate reader QC (`Plate reader analyzer`, linear and 4PL standard curves, replicate CV flags) → cherry-pick worklist back to the compiler. Thermal profiles (`Thermocycler profile builder`) feed the same robots. |
| **5. Hardware execution layer** | Live (4.6) | `Hardware bridge console`: WebSerial for open-source lab hardware, a local companion on `localhost:8765` that receives a protocol from the compiler, a virtual device for rehearsal, a dry-run guard, STOP and Bench Log records. The WebSerial and companion paths are not yet tested on physical instruments. |

## Local development & contributing

No framework and no runtime dependencies. With Node.js 18 or newer:

```bash
npm install
npm run build     # regenerate tool pages, sitemap, llms.txt, manifest and offline cache
npm test          # run the test suite
```

Each tool is one file in `js/tools/`; see [CONTRIBUTING.md](CONTRIBUTING.md) for a step-by-step guide. Missing a tool you need every week? [Suggest one](https://github.com/HIUWAHWONG/Xook/issues/new?template=tool_request.md).

## Your data stays yours

Calculators keep nothing. The **lab management** tools do keep records, and they keep them in two places you control:

1. **This browser** — every change is saved locally, so a closed tab loses nothing.
2. **Your own file** — open and save a `.xook.json` file. Put that file on a lab shared drive and everyone works from the same records.

Nothing is ever uploaded. Favorites and your last-used inputs are also stored only on your device.

## Accuracy

- The calculations live in plain JavaScript files (`js/lib/`), separate from the pages, and are covered by automated tests (`tests/`) that run on every change.
- QR codes are generated here with no external library, and the output is checked against a real barcode scanner.
- The DE analysis tool is for quick exploration only — use DESeq2 or edgeR for results you publish.
- Primer Tm uses the SantaLucia (1998) nearest-neighbor parameters with the SantaLucia salt correction. It is checked against [Biopython](https://biopython.org)'s `Tm_NN` on 94 sequence and salt combinations (agreement within 0.01 °C).
- Always double-check values that matter for an experiment. Tm in a real PCR buffer also depends on Mg²⁺ and dNTPs.

## Citation

Xook is archived on Zenodo with a DOI, so a paper can cite a fixed version of it:

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25019876.svg)](https://doi.org/10.5281/zenodo.25019876)

Huang, X. (2026). *Xook: free, open-source calculators for the lab bench* (version 1.0.1) [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.25019876

```bibtex
@software{huang_xook_2026,
  author    = {Huang, Xiaohua},
  title     = {{Xook: free, open-source calculators for the lab bench}},
  year      = {2026},
  version   = {1.0.1},
  publisher = {Zenodo},
  doi       = {10.5281/zenodo.25019876},
  url       = {https://doi.org/10.5281/zenodo.25019876}
}
```

[CITATION.cff](CITATION.cff) carries the same metadata, so GitHub's **Cite this repository** button offers APA and BibTeX with the DOI already in them.

## License

[MIT](LICENSE) © 2026 Xiaohua Huang
