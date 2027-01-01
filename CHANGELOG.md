# Changelog

## 7.65.0

- The Set up step of the [FCS flow cytometry analyzer](#/fcs-viewer) shows a small scatter preview beside every sample, so an empty or odd file is visible before gating.

## 7.64.0

- The home page now names the main areas instead of quoting a tool count.
- A shorter tool list: Panel &amp; Spillover and MFI now live only in the [FCS flow cytometry analyzer](#/fcs-viewer), loading and densitometry only in the [Western Blot &amp; Gel Suite](#/wb-gel-workbench), and plate maps only in the [96-Well Assay &amp; IC50 Suite](#/assay-plate-workbench).
- Removed: the hardware bridge, liquid handler simulator, liquid class tuner, wet-lab flow simulator, biochem visualizer, tally counter, plate reader parser, plasmid map maker and Gibson primer tool. Old links open the closest replacement.

## 7.63.0

- New History button in the top bar reopens the tools you used last, such as the [FCS flow cytometry analyzer](#/fcs-viewer).
- The extra &ldquo;All tools&rdquo; button above each tool is gone; the Xook logo leads home.

## 7.62.0

- [FCS flow cytometry analyzer](#/fcs-viewer) is now one path instead of three tabs: plan the Panel and its spillover matrix first if you need to, then Set up, Gate, Results and Figure. Stain Index is a view of Results and uses the same gate and channel.

## 7.61.0

- [FCS flow cytometry analyzer](#/fcs-viewer) now works in four stages: Set up, Gate, Results and Figure. Check one gate on every sample side by side, then read the table, the chart and the test by condition.

## 7.60.0 (2027-01-01)

- [FCS flow cytometry analyzer](#/fcs-viewer) keeps every gate outline visible and draggable when you are inside that gate or one of its children, the inline Ko-fi banner is gone, and the collapsed navigation rail shows an icon-only expand button beside the Xook logo.

## 7.59.0 (2027-01-01)

- [FCS flow cytometry analyzer](#/fcs-viewer) now lays the plot controls out on three edges: gate tools and plot settings on top, the Y channel, scale and swap button down the left side, and the X channel and scale centred below the canvas. Empty axis pickers show Y Channel and X Channel placeholders, and Quick Actions is a compact two-column card.

## 7.58.0 (2027-01-01)

- [FCS flow cytometry analyzer](#/fcs-viewer) gets a polish pass: every gate tool is one icon button in a single row, Quick Actions is a compact grid, the cohort cards show an Active badge, QC Diagnostics opens in one dialog with Event Rate, Pairwise and SSM views, figure exports sit behind one Export &amp; Figure menu, and the site navigation folds into a 44px icon rail.

## 7.57.0 (2027-01-01)

- [FCS flow cytometry analyzer](#/fcs-viewer) is now one single-screen workbench: gates and samples on the left, the plot with its file bar in the centre, quick actions and a live cohort comparison on the right. The workspace tabs are gone, the empty page shows a muted skeleton with a drop zone and a Load Demo menu, and Batch Stats, Compose Figure, Compensation, Plot Style, Boolean gates, Templates &amp; Merge and the single-cell models open as centred dialogs.

## 7.56.0 (2026-12-31)

- [FCS flow cytometry analyzer](#/fcs-viewer) has a Figure Composer modal: a gating sequence for one sample or a comparison grid of one gate across samples grouped by condition, with 1&ndash;6 columns, panel spacing, panel letters and titles, and exports as vector SVG, PNG (300 or 600 dpi, white or transparent), vector PDF with the legend set under the figure, and an editable .pptx slide with a native title, caption and optional stats table. Everything is written in your browser.

## 7.55.0 (2026-12-31)

- [FCS flow cytometry analyzer](#/fcs-viewer) has a Plot Style popover: pseudocolor, smooth contour (levels every 5, 10 or 15% of peak), zebra or monochrome dot plots, colour-blind-safe palettes (Viridis, Cividis, Ocean Blue, Classic Heat, Grayscale), point size, opacity, a background grid, annotation toggles with a 10&ndash;16 px font, and a per-channel axis editor (linear, log, asinh or biexponential scale, cofactor or negative width, manual min and max). The Active Plot and the cohort mini-plots follow the same style.

## 7.54.0 (2026-12-31)

- [FCS flow cytometry analyzer](#/fcs-viewer) now has a Batch Stats Table in a resizable bottom drawer: samples grouped by condition tag, a column for every gate and metric you pick (event count, % of parent, % of total, MFI, geometric mean, robust CV), optional mean &plusmn; SD and median (IQR) rows per condition, click-through from any value to that sample and gate, and Copy (TSV), full CSV and grouped summary CSV exports.

## 7.53.0 (2026-12-31)

- [FCS flow cytometry analyzer](#/fcs-viewer) has a new horizontal layout: one header bar with a 2D Gating or Single-Cell Explorer switch and Compensation, Batch Stats Table and Figure Composer triggers, a sample strip with condition dots and multi-select, a gating breadcrumb with child gates and Draw Gate, and a Live Cohort Comparison card that draws one cached mini-plot per sample beside the active plot. The duplicate sample-data bar is gone (demos live in the empty state and a Demo menu), touch devices get larger targets and a wider gate-handle hit area, and phones get a read-only viewer.

## 7.52.0 (2026-12-31)

- [FCS flow cytometry analyzer](#/fcs-viewer) can now compare conditions in a shared embedding: a local neighbourhood abundance overlay, a volcano plot of cluster frequency or marker intensity with Welch or Mann-Whitney tests across replicates, Benjamini-Hochberg FDR and draggable thresholds, split violin and box plots with per-sample medians, and SVG and CSV export.

## 7.51.0 (2026-12-31)

- [FCS flow cytometry analyzer](#/fcs-viewer) gains a Cluster Explorer: linked embedding, cluster-by-marker heatmap (consensus or per-parameter scale, hierarchical rows), marker profile with IQR ribbons and abundance by sample or group, click or lasso brushing, Boolean-OR cluster merging, custom names and marker enrichment (MEM) labels such as CD8+7 CD45RA+5.

## 7.50.0 (2026-12-31)

- [FCS flow cytometry analyzer](#/fcs-viewer) now runs UMAP, SOM, community detection and projection in a background worker with a compact progress pill (task, percent, elapsed time, Cancel), and reuses the sampled matrix and UMAP when you change only the clustering method or resolution.

## 7.49.0 (2026-12-31)

- [Standard curve](#/stdcurve), [qPCR plate analyzer](#/qpcr-plate), [FCS flow analyzer](#/fcs-viewer), [Enzyme kinetics](#/enzyme-kinetics), [Dose-response](#/doseresponse) and the other analysis and parser tools now share one &ldquo;Try Sample Data&rdquo; bar with a Clear button and a one-line tip on reading and exporting the result.

## 7.48.0 (2026-12-31)

- [Guides &amp; Tours](#/solution-dilution) adds a Guides &amp; Tours button to the top bar with a 6-step Quick Tour (search, menu, favorites, Bench Sheet, Timer) and a 4-step Advanced Workflow (Active Tubes, Bench Mode, lab-notebook copy, bottle labels). Each step spotlights its control and advances when you click it or press Next; progress is remembered on this device.

## 7.47.0 (2026-12-31)

- [FCS flow cytometry analyzer](#/fcs-viewer) can now pool several samples as a virtual concatenation with Group, Timepoint and Donor tags, draw a seeded per-sample event cap for UMAP and clustering, project the clusters back onto every event by nearest neighbours, and keep the tags in saved sessions.

## 7.46.2 (2026-12-31)

- [FCS flow cytometry analyzer](#/fcs-viewer) no longer freezes the plot over the page: it scrolls with the page in a compact 340-420px frame, and a small Pin Plot button (off by default) docks it only when you ask.

## 7.46.1 (2026-12-30)

* The header Support pill now opens a small menu with Support Xook (Ko-fi) and Leave a review (the feedback form) instead of jumping straight to the donation page.
* qPCR fold change: the Ct grid now fits its card (fixed first column, equal replicate columns, no clipped values or stray scrollbar on phones), the result tiles are smaller, and the equation and methods sit in a collapsed fold so the result card matches the input column.

## 7.46.0 (2026-12-30)

- [Molecular weight calculator](#/molecular-weight) now recognises reagent names (Tris, EDTA, HEPES, SDS, DTT, IPTG, glucose and more) and shows the resolved formula, has a categorised reagent library, a one-click hydrate switch (Anhydrous, &middot;2H<sub>2</sub>O, &middot;6H<sub>2</sub>O, &middot;7H<sub>2</sub>O where they exist), a Purity (%) input, an element composition bar and weighing tips with a Make 10&times; Stock shortcut.

## 7.45.1 (2026-12-30)

- [Primer &amp; oligo](#/oligo) and the other tools with a sticky Result card no longer show stray small chevrons over the result buttons: the card now stacks above the Methodology and FAQ accordions that scroll beneath it.

## 7.45.0 (2026-12-30)

- [Agarose gel simulator](#/gel-sim) has a brighter dark-gel canvas (labels pass 4.5:1 contrast), a WT / Het / KO genotyping preset, Rapid, Standard and High-Res run pills with 1-minute run-time steps, and a tip when two bands in one lane sit under 2.5 mm apart.

## 7.44.1 (2026-12-30)

- [Transformation efficiency presets](#/transformation-efficiency) now show three realistic pills per volume (250 &micro;L, 500 &micro;L, 1 mL for recovery; 50, 100, 200 &micro;L for plated), no longer clip the unit and sit on one baseline across both columns.

## 7.44.0 (2026-12-30)

- [Codon optimizer for synthesis](#/codon-opt) adds balanced weighted sampling with Re-roll, restriction-site avoidance, a synthesis-readiness badge, a DNA-input check and a Continuous/Triplets view.

## 7.43.0 (2026-12-30)

- [CRISPR sgRNA finder](#/crispr) shows GC% and TTTT badges per guide with an expandable Cloning Oligos drawer, the [DNA / RNA converter](#/sequence-converter) reports stripped FASTA headers and has one Copy button per output, and [DNA ligation](#/ligation) adds a 1:3 Standard ratio pill and a sub-0.5 &micro;L insert warning.

## 7.42.0 (2026-12-30)

- [Formula trace and trust strip](#/solution-dilution) put the equation, your numbers substituted into it and a DOI link (where a paper exists) in the Result card of the dilution, molarity, PCR mix, qPCR, oligo, buffer pH and centrifuge tools, add a sidebar and home strip for the MIT source, browser-local policy and reference tests, and list in the qPCR, oligo and FCS methodology cards what the tests compare and what they do not.
* sgRNA finder: the sequence map has a hover and click readout (span, strand, guide and PAM), the map lists the same guides as the table and a click on a Spacer or PAM picks its table row; the input box folds to three lines and no longer syncs its selection with the map.

## 7.41.1 (2026-12-30)

- [Freezer box map](#/boxes) wells no longer overlap on phones; volume presets fill one row site-wide.
* Site-wide layout pass: consolidated layout rules in CLAUDE.md, five new automatic checks in the layout audit, one-row volume presets and a single Share button in the tool header.

## 7.41.0 (2026-12-30)

- [qPCR Ct spreadsheet grid](#/qpcr) puts every Ct value in one Excel-style table (Rep 1&ndash;3 plus a + column), accepts multi-row TSV/CSV paste from any cell, moves with Enter and the arrow keys, and gives the data column more room than the compact chart.

## 7.40.7 (2026-12-30)

- [Aligned input panels](#/transformation-efficiency) make segmented controls and preset pill rows span the full panel width and keep paired inputs on one line even when a label wraps.

## 7.40.6 (2026-12-30)

- [Buffer pH &amp; recipe](#/buffer-ph) stacks Target pH and Volume as full-width rows with a one-line volume preset strip, and the page header now keeps only Favorite (Copy Result &amp; Link, Reset, Print and Embed moved to a quiet row under the workbench).

## 7.40.5 (2026-12-30)

- [Protein assay &amp; Western loading](#/protein-wb) now shows the full Conc (µg/µL) grid header, Title Case unit headings in the result table, and wrapped summary and equation text so nothing clips at the right edge.

## 7.40.4 (2026-12-30)

* Cloning simulator: the map and gel column now stays in view beside long vector and fragment inputs instead of leaving an empty void.

## 7.40.3 (2026-12-30)

- [Suite launch card and figure polish](#/cloning-sim) replaces the narrow gray strip on suite sub-pages with a prominent Open in Full Workbench card that opens the matching suite tab, drops Copy Result &amp; Link and Reset from suite page headers so the top bar fits, and redraws the sticky-end, blunt-end, gel, primer, overlap, plasmid and ligation diagrams in one publication-style palette.

## 7.40.2 (2026-12-30)

* Molecular weight: single-row Formula input and hairline preset pills with an active state.

## 7.40.1 (2026-12-30)

- [qPCR replicate Ct boxes](#/qpcr) replace the comma-separated fields with Rep 1, Rep 2, Rep 3 boxes, a + button for more replicates and smart paste of tab, comma or newline separated Ct columns, with one shared left edge and roomier 40px inputs.
* The step checklist (0 of N added) now uses square 18&times;18 checkboxes that fill blue with a white check, grey out and strike through done rows, show a &ldquo;Tap steps to check off&rdquo; hint and turn green at all steps added; volume presets sit on one equal-width row.

## 7.40.0 (2026-12-30)

- [Linked sequence track](#/crispr) now jumps both ways: click a base, Spacer or PAM bar in the cleaned view to select the exact bases in the raw box (FASTA headers and whitespace handled), select in the box to highlight the span below, and the Raw / 3-mer / 10-mer switch and action bar span the full input width.
- [Typeset formulas and line-art arrows](#/qpcr) turn caret exponents such as 2^(- -2.88) into proper superscripts with true minus signs, show &Delta;Ct and &Delta;&Delta;Ct with subscripts, and replace every typed arrow and accordion triangle with one set of stroke icons.
* Python script previews in the Robot Protocol Compiler, Thermocycler Builder, Liquid Handler and Hardware Bridge are now syntax-highlighted (comments, strings, keywords, numbers) with a Copy code button; Copy and .py downloads still export the exact plain script.
* Layout: on long inputs (primer designer, oligo) the left column now scrolls naturally while the results column stays pinned in view, so no empty void on the right.
* Every file picker is now one centered dropzone with a primary blue button (Chromatogram viewer, FCS workbench, Plate reader analyzer, CRISPR edit, Plasmid Editor, blot composer); the browser-default Choose File widget is gone.

## 7.39.1 (2026-12-30)

- [Phone fit pass](#/solution-dilution) stops unit selects from swallowing the number field on phones, wraps tab strips instead of cutting labels, shortens the FCS spillover button, keeps Bench Sheet buttons on one line, hides the stray vertical scrollbar on tab bars, and adds phone checks to the layout audit (narrow fields, controls past their card, clipped tab strips at 375, 390 and 430 px).

## 7.39.0 (2026-12-30)

- [Primer &amp; oligo](#/oligo) and the other sequence tools now show an annotated Sequence Track under the box: coordinate ruler, 5&#39;/3&#39; anchors, GC/AT colouring, Raw/3-mer/10-mer grouping, drag-to-annotate labels with length and Tm, and optional auto-tags for primer, digest, CRISPR and coding sequences.
* Result cards now end in one action row (+ Bench Sheet, Copy for Lab Notebook, Print Label, Save Preset). The label size moved into the Print Label dialog, and the second row and the one-time tip bar were removed.

## 7.38.0 (2026-12-29)

- [Plate reader analyzer](#/plate-reader-analyzer) now shows a clickable plate heatmap (96 or 384 wells) with standard, control and unknown rings; click a well to exclude it and the curve, R&sup2; and sample concentrations recalculate while your pasted text stays as it is. [Cell count &amp; seeding](#/cells) gains a tap-count hemocytometer board with a CV warning and a plate layout preview.

## 7.37.0 (2026-12-29)

- [DNA ligation](#/ligation) now draws the vector and insert to scale in bp with the assembled total; the same construct bar appears in Gibson primers and the in-silico cloning simulator.
- [Solve-for lock](#/centrifuge) puts a small target icon beside each variable of the stock dilution, molarity and centrifuge cards, so the unknown is chosen in the same card.
- [Thermal lab label](#/solution-dilution) prints the key numbers of a result on a compact black-and-white 2.25 &times; 1.25 in or 2.625 &times; 1 in label from the bench card row.

## 7.36.0 (2026-12-29)

- [Bench pipetting checklist &amp; tube view](#/pcr-mix) turns the recipe tools (PCR master mix, buffer recipes, solution &amp; dilution suite, transfection mix, antibiotic stock) into a tap-to-check list with a Reset button, flags any single volume under 1 &micro;L with a 1:10 pre-dilution toggle, warns when a total will not fit its tube, and draws a schematic tube whose layers follow each volume.

## 7.35.1 (2026-12-29)

- [Compact Quick Tour button](#/solution-dilution) is now a small badge-sized pill labelled Quick Tour with a 11px play icon, matching the update capsule beside it.

## 7.35.0 (2026-12-29)

- [FCS flow cytometry analyzer](#/fcs-viewer) now has a one-tap &ldquo;Back to&rdquo; button after any Send to hand-over (for example to Bar Plot); going back restores the open samples, gates and settings as you left them.

## 7.34.4 (2026-12-29)

- [Quick Tour button](#/solution-dilution) is now a primary blue action labelled Quick Tour (30s) with a play icon, and pulses three times for first-time visitors only.

## 7.34.3 (2026-12-29)

- [FCS QC &amp; Compensation layout](#/fcs-viewer) keeps long sidebar buttons inside the panel, shows the QC views on one scrolling row that follows the Matrix / SSM switch, moves the batch tables and methodology cards into the right-hand column, and hides the column delete icon in data grids until the header is hovered or focused.

## 7.34.2 (2026-12-29)

- [Desktop layout fixes](#/fcs-viewer) open the compensation controls checklist in a wide dialog, give the qPCR method and FAQ cards the full page width, lay the 96-well plate cards out in a grid, keep column delete buttons off header text, and add a 14px gap above chart export bars.

## 7.34.1 (2026-12-29)

- [Phone home grid](#/fcs-viewer) keeps Core Workbenches to one column on phones and two on tablets, so titles and summaries are no longer cut off.

## 7.34.0 (2026-12-29)

- [Hand-off banner with reset](#/plasmid-editor): a tool opened through Send to shows one compact banner at the top (where the data came from, with Restore example or Reset and Clear), now also on grid-layout tools where it used to land at the bottom of the page.
* Final QA sweep: the layout audit and the smoke test now check 375, 768, 1024 and 1440 px for page-level horizontal scroll and overlaps; new hand-off and export-background audits run in the smoke test.
* Exports: the composed FCS figure (SVG and PNG) and canvas PNG downloads default to an opaque white background; low-contrast series-coloured annotation text (Number at risk, ROC cutoff, power curve) is darkened until it reads on white.
* Typography: typed arrow characters on buttons, links and navigation (bench mode, home cards, nudge buttons, static page back links, the Plasmid Editor and Sequence Converter) are replaced by the line-icon arrow; Henderson&ndash;Hasselbalch exponents in the buffer pH method are real superscripts.

## 7.33.2 (2026-12-29)

* Methodology guides: every guide now carries tool action cards, a strip of up to three calculators a third of the way down and the full set at the end, generated from the tool list in seo/guides.json so a new guide gets them without hand edits. The old plain link line is replaced.

## 7.33.1 (2026-12-29)

* New methodology guide PCR Cloning &amp; Genotyping Bench Workflow (guide-pcr-cloning-genotyping-workflow): genotyping vs cloning PCR settings, primer resuspension, master mix with 10% overage, agarose percentage and 1:3 / 1:5 ligation ratios, with linked tool cards.
- [Phone button rows](#/fcs-viewer) wrap instead of squeezing (Apply Panel &amp; Matrix to FCS, Undo last apply and Back to Analyze FCS now stack), the detector mapping rows use the full card width, and the floating Edit inputs pill no longer covers the last lines of a page.

## 7.33.0 (2026-12-29)

* FCS flow cytometry analyzer: Overlay / Ridge and CDF modes show a tick on every sample chip to leave a sample out of the overlay; gate percentages, spillover read-outs and the statistics and fit tables use right-aligned tabular numbers; axis channel menus widen to show the full channel name.
* FCS flow cytometry analyzer: fixed-size square-cornered sample chips with the role selector and remove button on every chip, an action bar (Apply Compensation, Add, Clear, Templates &amp; Merge) under a hairline, a Parent / sample breadcrumb with a population selector, a three-group view toolbar with line icons instead of text arrows, and full-width mode buttons in the side panel.
- [Layout and typesetting polish](#/fcs-viewer): Panel &amp; Spillover uses three columns on wide screens and two on tablets with no nested scrolling, the freezer box plate takes the main column with an always-visible position editor, formula rows sit in their own block above one button group, exponents render as real superscripts, the Formula &amp; Citation drawer shows display equations with fractions, units live in one select, and sequence boxes accept files and report ignored characters.
* Sidebar footer tidied: Lab Key and History sit in two equal columns, Guides, GitHub and Suggest a tool spread evenly on one line, Feedback and the version share one aligned row, and the sidebar no longer shows a horizontal scrollbar.

## 7.32.0 (2026-12-29)

- [Core Workbenches](#/solution-dilution) are now pinned at the top of the sidebar and shown as a six-card home grid ([FCS flow cytometry analyzer](#/fcs-viewer), Solution &amp; Dilution Suite, Bench Sheet, Primer &amp; oligo, qPCR fold change, Western Blot &amp; Gel Suite), and entry calculators such as DNA &amp; RNA quantity, Primer resuspension and Buffer recipes offer a quiet Next step link into the deeper workflow.

## 7.31.3 (2026-12-29)

* Bench Mode on phones: quieter type, no repeated duration in step text, finished steps keep their volume and reagent, the active card scrolls to the top without clipping, shorter Exit button, slimmer chips and bottom bar, labelled Calc and Sound buttons, and the end button hides once the run is finished. The Bench Sheet page gets an equal-width action grid, a floating Start Bench Mode button, a compact step header, auto-height notes and a plain-language footer note.

## 7.31.2 (2026-12-29)

- [Save Preset](#/solution-dilution) keeps the inputs of a recurring calculator on this device and reloads or deletes them from a small menu beside Copy for Lab Notebook. Quick Tour step 9 now covers scaling, printing and compiling bench protocols.

## 7.31.1 (2026-12-29)

* Quick Tour: the bench step now describes the Bench Sheet, Bench Mode and Timer without voice claims, mentions Bench Sheet scaling and the compiler hand-off, and the reminders step says many recipes and calculators.

## 7.31.0 (2026-12-29)

- [Bench Mode co-pilot](#/protocol-builder) lets a sample step in a Bench Sheet read its concentration from an Active Tube and recalculates the sample and diluent volumes as you correct the measured value, tracks each tube with a tap array and a Next Tube button, turns a finished countdown into an overtime count-up that is logged, and adds a Quick Calc drawer (C1V1, molarity, rpm and g) that can push results to a tube or the current step. The HUD bar is now minimal, voice input is removed, and the floating Timer has one smart close control.
- [FCS flow cytometry analyzer](#/fcs-viewer) now reads FCS 3.2 files (mixed integer, float and double channels), shows an Integrity Guard badge whenever it had to repair a file, adds an Auto-biexponential axis with a Neg-Width slider (display only; all statistics stay on linear values), % Root next to % Parent with full gate paths and a low-event warning, a Grouped export that pivots samples into condition columns, a Staggered offset slider, and a Methodology, Caveats &amp; References section.

## 7.30.1 (2026-12-29)

- [Bench Sheet steps](#/protocol-builder) now sit in two-tier cards that never overflow on iPad, an empty sheet offers the four starter templates with a one-tap load and start, and durations such as 5 min or 30 min in recipe steps, bench notes and Bench Mode are quiet dotted-underline links that start a timer.

## 7.30.0 (2026-12-29)

- [Bench Mode execution HUD](#/protocol-builder) now runs a Bench Sheet as a full-screen checklist: the current step is spotlighted with large tabular volumes, each step records its completion time with a live &ldquo;done 14m ago&rdquo; badge, one-tap tags (On ice, Extra time, Bubbles noted, Lot verified) and voice notes attach to steps, a bottom thumb bar steps through the run, an exit guard protects running timers, an anti-glare dark theme and Screen Awake badge are built in, and a finished run can be saved to the Bench Log. Voice input uses your browser&#39;s speech service where the browser offers one.

## 7.29.0 (2026-12-29)

- [Bench Sheet protocol builder](#/protocol-builder) plans and scales a run: queue results with + Bench Sheet or load one of four starter templates, set the sample count and pipetting overage, get a warning and a working-stock suggestion for any dispense under 1 &micro;L, then print a pocket checklist, run it in Bench Mode, share a handoff link or pass the steps to the Robot Protocol Compiler. It replaces the Bench Mode pill in the top bar.

## 7.28.1 (2026-12-29)

- [Bench Timer corner pill](#/solution-dilution) keeps a running timer visible as a small clock pill when you minimize it or open Bench Log or Tubes, asks once for browser notification permission so a finished timer can alert you where your device supports it, and the Wet-Lab Quartet now sits inside the top bar on iPad landscape so it never covers the search button.

## 7.28.0 (2026-12-29)

- [Wet-Lab Quartet in the top bar](#/solution-dilution) puts Bench Mode, a floating multi-channel Timer (1, 5, 15 and 30 min presets or a custom time), Tubes and Bench Log side by side with a compact Support heart, on one clean row down to phone width. Bench Mode now switches the whole page to glove-friendly 48 px targets, larger numbers and wider volume chips; tool headers use a compact ? help button, and results offer Print Label next to Copy for Lab Notebook.

## 7.27.1 (2026-12-29)

- [Quick Tour](#/solution-dilution) now has ten steps: it adds bench reminders and the +10% overage toggle, raw instrument file parsing, publication-ready figures with the methodology guides, and one-click notebook copy, labels and share links.

## 7.27.0 (2026-12-29)

- [Bench-side shortcuts](#/solution-dilution) add a Copy for Lab Notebook button to every result (plain text with exact amounts, notes and a source line), one-tap 10 mL to 1 L volume chips under total-volume inputs, select-on-focus with Enter to move to the next input, and a clean Print card with a date and operator line.

## 7.26.0 (2026-12-29)

- [Primer Resuspension Calculator](#/primer-resuspension) turns the nmol on a tube into the TE or water volume for a 100 &micro;M stock, with working dilutions and oligo concentration from A260; the [A280 Protein Concentration Calculator](#/protein-mw) and a Cell Culture Split Ratio and plate-format Seeding Calculator in [Cells](#/cells) arrive with it, plus new 10% sodium deoxycholate and IP lysis buffer recipes and expanded RIPA, Ponceau S, Coomassie, transfer and running buffer, and freezing protocol pages with Bench Notes.

## 7.25.0 (2026-12-29)

- [Eight working-solution calculators](#/complete-media) cover complete cell culture medium (with the volume to remove from the bottle first), [freezing medium](#/freezing-medium), [RIPA lysis buffer](#/ripa-lysis), [4% PFA fixative](#/pfa-fixative), [FACS staining buffer](#/facs-buffer), [antibiotic working dilutions](#/antibiotic-working), [LB agar plates](#/lb-agar-plates) and [viscous detergent stocks](#/detergent-stock), each with a +10% Pipetting Overage switch and a Bench Notes &amp; Friendly Reminders card under the result.

## 7.24.1 (2026-12-29)

- [Quick Tour](#/solution-dilution) grows to six steps (workspace, recipe search, Active Tubes, Bench Log, Favorites, bench conditions), highlights each target exactly through dedicated tour hooks, and shows its card as a bottom sheet on phones so it never covers the highlighted icon.

## 7.24.0 (2026-12-28)

- [Spotlight Quick Tour](#/solution-dilution) is now a four-step walkthrough that dims the page and highlights the workflow cards, search, Favorites bookmark and Transfer Key, and the four home cards are clickable launchers with non-overlapping copy.

## 7.23.0 (2026-12-27)

- [FCS gating craft](#/fcs-viewer) caches the pseudocolor dots in an offscreen canvas under a light SVG gate layer (a gate drag on 100,000 events went from about 215 ms to about 26 ms per move in our benchmark), adds a 1.5 px gate outline with a white halo, 6 px vertex handles with edge double-click insert and Delete for a vertex, a floating gate pill with the population percentage and median MFI, Sync Gates to All Tubes with an rSD column, an Overlay / Ridge plot style in the colour-vision-safe Okabe-Ito palette, inline arcsinh Cofactor sliders (50 to 5000, slider or mouse wheel), a three-tube Load Demo .FCS (Unstained, Control, Treated), and a Compose Figure window that lays out up to four views on a 1 &times; 2, 1 &times; 3 or 2 &times; 2 grid for a transparent 300 dpi PNG or a vector SVG.

* Fix: Bench Mode step cards were hidden by the print-card rule that shared their class name (now `bench-print-card`); the dilution FAQ no longer names a reagent vendor; the home page keeps a single Transfer entry and a Publication-Ready Figures quick-start; the flow sub-tools are titled Panel &amp; Spillover and MFI &amp; Stain Index; form controls cannot overflow on phones.

## 7.22.0 (2026-12-27)

- [Continue Workflow](#/oligo) adds a one-line "Next:" pill under finished Oligo Tm, PCR Master Mix, Cell Count and Protein Std Curve results that saves the number to Active Tubes and opens the next bench tool, and the home page gains four Quick-Start Shortcuts.

## 7.21.0 (2026-12-27)

- [Load Sample and method strip](#/solution-dilution) adds a visible Method line with a Formula &amp; Citation drawer under the result of the core calculators, a Load Sample button for the dilution, PCR master mix, qPCR and dose-response tools, a 2,000-event simulated Load Demo .FCS, three Guided Bench Workflows with a step bar, a Quick Tour and a Demo Lab Profile.

## 7.20.0 (2026-12-27)

* Transfer Key on the home page adds a one-line &ldquo;100% Browser-Local &middot; No Account Needed&rdquo; strip with an Open Transfer / Restore pill (it shows your saved count or active Lab Pass), a Transfer Key / Team Pass quick-start pill, and a dismissible first-action tip.

## 7.19.0 (2026-12-27)

- [Lab Pass and figure standard](#/barplot) lets a PI sign a Member Pass offline (ECDSA P-256 with a passphrase-protected .xookkey file) and share it by link, e-mail or a printable QR poster; members who trust the lab&#39;s key get one house style (font, tick and title sizes, 1.25 px axes, Okabe-Ito or custom palette, 300 dpi) on their figure exports. Every tool stays free and unchanged without a pass.

## 7.18.0 (2026-12-27)

- [Anonymous workflow counter](#/solution-dilution) counts only fixed event names (such as a Consumables List export or a local .fcs parse) and an optional tool name, with no cookies, IP addresses or inputs; the privacy page and footer say so, and the optional Cloudflare Worker stores integers only.

## 7.17.0 (2026-12-27)

- [Bench Card &amp; Consumables List](#/pcr-mix) puts a Print Bench Card button (one sheet with check boxes, Date and Operator lines and guardrail notes) and a Consumables List button (reagent and lab-consumable bill of materials with editable catalog numbers, Markdown and procurement CSV export) on the dilution, serial dilution, molarity, PCR master mix, ligation, Gibson, buffer, cell seeding and Western loading tools; thirteen core tools also gain a collapsed Methodology &amp; Reference Formula panel and three Bench FAQ questions with matching FAQPage markup, all checked by a new golden benchmark test suite.

## 7.16.0 (2026-12-27)

- [Embed mode and team presets](#/solution-dilution) let a lab put any calculator in a notebook page or wiki with the new Embed button (add ?embed=1 for a chrome-free card that posts each result to the host page), share one tool&#39;s saved preset with a read-only Copy Team Preset Link in Lab Key &amp; Backup, and every page now ends with a quiet Research Use Only line plus Privacy, Methodology and Lab / Enterprise links.

## 7.15.0 (2026-12-27)

- [Bench craft polish](#/solution-dilution) steadies every number with fixed-width digits, formats results without floating-point noise (1.5 &times; 10<sup>&minus;4</sup>), moves drawers and toggles on one damped curve, focuses the first input on desktop, copies the result with Ctrl/Cmd+Enter, and draws calmer empty states and cleaner exported figures.

## 7.14.0 (2026-12-27)

- [Lab Key &amp; Backup](#/solution-dilution) keeps your lab defaults, favorites and saved presets in this browser only, and moves them to another device with a Sync Key, a Magic Link, an e-mail draft or a .json file; a History drawer restores recent calculations and saves named presets, and warning banners now share one quieter look.

## 7.13.0 (2026-12-27)

- [Bench Guardrail Banner](#/pcr-mix) gives every warning in Xook one look: rose blockers that lock Copy and Save until fixed, amber bench warnings with a one-click fix (scale the reaction, apply N + 1 overage, reduce &micro;g or switch to a thicker gel) and blue notes for clean-ups the tool did for you, shown at the top of the result and capped at three.

## 7.12.0 (2026-12-27)

- [Dilution calculators](#/solution-dilution) now state every dilution in plain words (Take 20.0 &micro;L Stock + 80.0 &micro;L Diluent = 100.0 &micro;L Total, 5X Factor / 1:4 Ratio), the serial dilution and antibody tools have a Dilution Factor (1 in X) or Mixing Ratio (1 : Y) toggle, and a stock transfer under 1 &micro;L gets a warning with a two-step intermediate dilution plan.

## 7.11.0 (2026-12-26)

- [Active Tubes](#/solution-dilution) are easier to find and use: the Tubes pill shows a filled tube with a count and previews your latest tubes on hover (with Copy as ELN Note), saving a result flies a dot to the pill, finished results offer &ldquo;Save &amp; continue&rdquo; chips for the next calculator, and a slim bar offers to fill matching blank fields from your tubes.

## 7.10.0 (2026-12-24)

- The Tubes drawer prints a vector PDF sheet of [tube &amp; cryovial labels](#/labels) (Letter or A4), a &ldquo;Restore Previous Session&rdquo; bar brings back tables and pasted data after an accidental refresh, closing the tab warns only when a loaded data file or an unsaved edit would be lost, and Copy Methods now also covers the Western blot protein loading, ligation, PCR mix, restriction digest, Gibson primer, standard curve, enzyme kinetics, flow panel and staining index tools.
* A small line-art seasonal logo now decorates the original Xook mark with a festive accessory such as a hat, ears or antlers (one random design per session, or ?variant=N to preview) on fixed, floating and lunar holidays and science days (calculated for every year; Easter, Thanksgiving and the Lunar New Year, Qixi and Mid-Autumn festivals included) (add ?holiday=pi-day to the address to preview any badge).

## 7.9.0 (2026-12-24)

- The [Plasmid &amp; Cloning Suite](#/plasmid-editor) Golden Gate step now screens the assembly&#39;s 4-nt overhangs for palindromes, duplicates, reverse-complement pairs and one-base near-matches, and suggests an example non-interfering set. This is a heuristic Hamming-distance screen, not measured ligation fidelity data.

## 7.8.0 (2026-12-24)

- The [96-Well Assay &amp; IC50 Suite](#/assay-plate-workbench) gains Step 4, drug combination synergy: paste a dose checkerboard and get a Loewe additivity and Bliss independence score heatmap (excess inhibition in percentage points) beside the single-agent 4PL curves, with SVG, PNG, PDF and CSV export and a Copy Methods paragraph. The dose-response fit now reports the relative IC50 (mid-point between plateaus) and the absolute IC50 (50% of the control window) side by side. Bliss, Loewe and absolute IC50 are checked against scipy and closed forms in `tests/synergy.test.js`.

## 7.7.0 (2026-12-24)

- The [Flow Cytometry Suite](#/fcs-viewer) now has a toggleable Spillover Spreading (SSM) heatmap in the Panel &amp; Spillover view, drawn from the panel&#39;s own spillover matrix as a relative shot-noise index, or from measured single-stain controls when they are tagged. A one-click MIFlowCyt-style summary (Quick Actions: copy or save as text) lists the detector channels, compensation, asinh cofactors, gating hierarchy and clustering settings, with square brackets for what the files cannot tell Xook.

## 7.6.0 (2026-12-24)

- The [qPCR fold change calculator](#/qpcr) now takes one to three reference genes (geometric-mean normalisation with a geNorm-style stability M), an optional Pfaffl efficiency-corrected ratio, replicate QC with one-click exclusion, a Welch&#39;s t test on &Delta;Ct with stars and asymmetric error bars, a bar-and-dots figure with SVG, PNG, PDF and CSV export, and a Copy Methods paragraph. Ct fields no longer overflow the card on phones.

## 7.5.1 (2026-12-24)

- The [Plasmid Editor](#/plasmid-editor) now opens with the real 2,686 bp pUC19 (GenBank L09137.2) with lacZ&alpha;, polylinker, pUC ori and AmpR at their record coordinates; the CMV promoter and AmpR library entries were corrected against GenBank records.
* Ctrl/Cmd+K is now claimed in the capture phase so the browser address bar never takes it, the search box selects its existing text, and workbench names and bench shorthand (Stain Index, FMO, C1V1, BCA, Golden Gate) find their tools. A small dismissible &ldquo;New Xook update ready&rdquo; pill offers a reload when a new release has been installed. CLAUDE.md gained the engineering and UI standards.

## 7.5.0 (2026-12-24)

* Site-wide layout pass: two-column tools no longer stretch the shorter column, input columns stay 360&ndash;400px, tables use a compact tabular-number style with short cells kept on one line, and `tests/layout-audit.mjs` (part of `npm run smoke`) checks every tool at 1440&times;900 and 390&times;844 for overlaps, hidden canvases and bloated cells.
- The [96-Well Assay &amp; IC50 Suite](#/assay-plate-workbench) joins plate layout, reader normalisation and dose-response fitting: paint blanks, controls and a dilution series and get the serial-dilution tube volumes, paste the reader matrix to express every well as percent of the vehicle (blank-subtracted, optional kill-control 0% level, Z&#39; shown), then fit 4PL IC50 curves with Hill slope and r&sup2;. The example assay is simulated and its fit agrees with scipy.optimize.curve_fit.
- The [Western Blot &amp; Gel Suite](#/wb-gel-workbench) takes a blot from protein assay to figure in three steps: standard curve and equal-loading volumes, band densitometry with a rolling baseline and loading control, then a bar plot with statistics. Each step is the calculator that has its own page, and fold changes move from Step 2 to Step 3 without leaving the page. Version 7.5.0 follows 7.4.0 (7.1.0 was already used).

## 7.4.0 (2026-12-24)

- The [Solution &amp; Dilution Suite](#/solution-dilution) merges Molarity &amp; mass, Stock dilution (C1V1) and Serial dilution into one three-tab workbench; the old addresses (and their Share links) open the matching tab.
- The sidebar and home page now start with Workbenches (Flow Cytometry Suite, Plasmid &amp; Cloning Suite, and two suites marked Coming soon) and group every tool into four disciplines: Flow &amp; Single-Cell, Cloning &amp; Sequences, Solutions &amp; Cell Culture, and Proteins, Assays &amp; Plots; tools that also live in a suite carry an In Suite badge and an Open in Full Workbench banner.
* `XK.pipeline` (js/lib/xook-pipeline.js) is a thin layer over the existing hand-over bus: it names the kinds of packet, resolves retired tool ids to their suite tab and can save protein or dose values as Tubes.

## 7.3.1 (2026-12-24)

- The [Plasmid Editor](#/plasmid-editor) now has inline Undo and Redo buttons beside Replace and Delete, with step counts and Ctrl/Cmd+Z, Ctrl/Cmd+Y and Ctrl/Cmd+Shift+Z shortcuts that leave text fields alone; Undo on a fresh cloning product closes its tab and Redo reopens it.

## 7.3.0 (2026-12-24)

- The [DNA / RNA Converter](#/sequence-converter) now balances its two columns: a Composition &amp; Properties card (GC bar, base counts, single-strand molecular weight, estimated Tm for 8&ndash;60 nt, cleanup buttons and a Plasmid Editor hand-off) sits under the input, and the outputs are four cards (reverse complement, complement, mRNA, reverse or cDNA) with the translation below.
- The [Plasmid map maker](#/plasmid-map) is now a live split-pane workbench: structured feature rows with map highlight sync, circular or linear topology, GenBank or FASTA import, and SVG, 300 DPI PNG, vector PDF and GenBank export.

## 7.2.0 (2026-12-24)

- [Tubes and Bench Log feedback](#/log): the top-right Tubes and Bench Log buttons now show a live count and pulse when you press + Save Tube or + Log, a toast confirms where the item went and opens that drawer on click, and the first save on a device opens the drawer once.

## 7.1.3 (2026-12-24)

- The [DNA / RNA Converter](#/sequence-converter) now includes the former DNA reverse complement &amp; ORF tool: Reverse Complement leads the results, GC content stays, and translation can show all six frames. The old address still redirects.

## 7.1.2 (2026-12-24)

- The [FCS flow cytometry analyzer](#/fcs-viewer) has a clearer layout: the three modes are a compact segmented switcher, the four workspace tabs appear only inside Analyze FCS, Batch statistics and the export bar stay in Analyze FCS, and Panel &amp; Spillover and MFI &amp; Stain Index open as two-pane views with the matrix, alerts and live Stain Index visible beside the inputs.

## 7.1.1 (2026-12-24)

- The [FCS flow cytometry analyzer](#/fcs-viewer) header is tighter: gating tools are icon pills (Auto, Rect, Polygon, Quad, Ellipse, Range), the sample name is ellipsized instead of colliding with the breadcrumb, and the plot canvas is at least 480px tall on desktop.

## 7.1.0 (2026-12-24)

- The [FCS flow cytometry analyzer](#/fcs-viewer) is now an integrated workbench with three modes above the workspace tabs: Analyze FCS, Panel &amp; Spillover and MFI &amp; Stain Index. Switching keeps your samples and gates. The panel mode reads the fluorophores and the $SPILLOVER matrix of the loaded sample and can apply a panel matrix back through the normal compensation path (undoable, axis labels read Fluorophore &middot; Antigen); the MFI mode fills median or geometric mean MFI, rSD, Stain Index and signal-to-noise from a positive and a negative gate across every loaded sample. The stand-alone panel and MFI pages stay and gain an Open in Integrated FCS Workbench button.

## 7.0.1 (2026-12-24)

- The [Flow cytometry panel &amp; compensation](#/flow-panel) spillover matrix is now editable: click any off-diagonal cell to type your own percentage (Enter or click away to keep it, Escape to cancel). Edited cells carry a blue dot and a &ldquo;Custom value (Model estimate: X%)&rdquo; tooltip, feed the bench alerts, panel score, compensation checklist and the PNG/SVG exports, ride in the Share link, and one <em>Reset edits</em> button restores the model estimates. Channels are now compact one-line rows, and the matrix has crosshair hover and no longer clips long dye names. Typed values are yours, not model estimates: they replace the estimate only for the alerts and checklist, so confirm them with single-stain controls.

## 7.0.0 (2026-12-24)

- The new [Plasmid Editor Workbench](#/plasmid-editor) opens GenBank and FASTA plasmids as tabs in one browser-only workspace: a circular or linear map with unique-cutter display and a stepped cut diagram for each enzyme, a dual-strand base editor with live translation that shifts features as you edit, auto-annotation of common elements, a digest with a simulated gel, restriction ligation, Gibson-style overlap primers, Golden Gate assembly, site-directed mutagenesis primers, primer-site scanning and Sanger .ab1 alignment. The plasmid map, restriction digest, cloning simulator, primer designer, Gibson and chromatogram tools each gained an understated &ldquo;Open in Full Plasmid Editor Workbench&rdquo; button that carries the current sequence across. The built-in demo plasmids are illustrative composites, not the published sequences, and the annotation library is unverified against reference records.

## 6.10.0 (2026-12-23)

- The home page is now a quiet, monochrome workspace: one category row, a compact hero, two featured tools such as the [FCS flow cytometry analyzer](#/fcs-viewer), and uniform three-column cards with one 1.6px line icon per tool (22 tools gained an icon) and outline bookmarks for favorites. No version bump.
- The new [Xook mark](#/solution-dilution): the Maya numeral 8 redrawn as a monoline &ldquo;data bus&rdquo; (three hollow nodes over one capped bar) in a blue-to-cyan gradient, with an automatic dark-mode version. It replaces the favicon, the sidebar brand mark, the home-screen and PWA icons and the social preview banner. All of them are generated by <code>scripts/render-brand.mjs</code>.
- Every calculator&#39;s [Copy Result &amp; Link](#/solution-dilution) now copies a clean result line plus a reproducible link: the inputs ride in the address (up to about 4 KB, otherwise the plain tool URL is copied), a colleague who opens it sees the same inputs and the same result without retyping, and an oversized or malformed link is ignored safely. Older share links keep working.
- Exported figures carry an optional, understated &ldquo;Generated with xook.uk&rdquo; line in a strip below the figure, so it never touches axes, legends or data. The &ldquo;Include subtle xook.uk credit&rdquo; checkbox in the Style drawer (and beside the plasmid map and alignment PNG buttons) is on by default and remembers your choice; switch it off for a clean journal figure.

## 6.9.0 (2026-12-23)

- The [DNA ligation](#/ligation), [Restriction digest](#/restriction) and [PCR master mix](#/pcr-mix) calculators are now compact two-column workbenches. Ligation: vector : insert ratio pills, a schematic of the vector and inserts closing into the recombinant plasmid, fmol amounts and a pipetting recipe with Copy Recipe. Digest: one or two enzymes, a circular or linear cut map beside a simulated agarose gel, a fragment table with mass percentages and the exact enzyme, buffer and water volumes. Master mix: overage, volume and polymerase-preset pills, a layered tube drawing with a three-step cycle, and a checklist in pipetting order. All formulas are unchanged.
- The [FCS flow cytometry analyzer](#/fcs-viewer) sample strip now wraps onto several rows instead of clipping: 28 px chips, the role menu and remove button only on the active sample, Show all / Collapse above eight samples, and Add, Clear and Templates &amp; Merge pinned at the end.

## 6.8.0 (2026-12-23)

- The [Stock dilution (C1V1)](#/dilution) calculator is now a compact two-column workbench: C1, V1, C2 and V2 with unit pills and Solve-for pills on the left, and a live mixing schematic (stock + diluent into the final tube, liquid heights proportional to the volumes) above a bench card that says exactly what to pipette.
- The [Serial dilution](#/serial-dilution) calculator gains 1:2, 1:5, 1:10 and Custom factor pills, a tube-cascade schematic with transfer arrows and a concentration under every tube, and a tube-by-tube table with transfer and diluent volumes and a Copy CSV button.
- The [Centrifuge speed](#/centrifuge) calculator gains an RPM &rarr; RCF / RCF &rarr; RPM switch, cm/mm radius pills, one-click spins (300, 12,000 and 16,000 &times; g), an optional r<sub>min</sub> field, a rotor cross-section schematic and a side-by-side summary of the force at r<sub>max</sub>, r<sub>av</sub> and r<sub>min</sub>. All formulas are unchanged.

## 6.7.0 (2026-12-23)

- The [DNA/RNA sequence converter](#/sequence-converter) is now a compact two-column workspace: sequence and a three-card input-strand selector (coding DNA, template DNA, single-stranded RNA) on the left, a clickable strand and base-pairing diagram with copy and FASTA output cards on the right, and Frame +1/+2/+3/All translation pills.
- [FCS flow cytometry analyzer](#/fcs-viewer) gets a richer left rail and a clearer toolbar: an Active Population Preview card shows events, % of parent, % of total and live median bars for every fluorescence channel while you drag a gate, a dashed empty state offers one-click Auto-Gate Cells &amp; Singlets, and a Quick Actions card applies the gates to all tubes (with a warning for unmapped channels), exports the gate statistics and saves the .xookflow session. Plot styles are one-click pills (Pseudocolor, Contour, Zebra, More for KDE, Histogram and ECDF), Threshold Cutoff sits beside the X and Y axis pills, and Flow Anomaly is now called Flow Rate QC.

## 6.6.0 (2026-12-23)

* The Support Xook buttons now use a thin monochrome heart outline instead of a colour emoji, matching the other header icons.
- A **Support Xook** button now sits in the top bar of every page, on desktop and phone, and the [Flow Cytometry Analyzer](#/fcs-viewer) has a quiet support card under the Figure Studio export bar and at the foot of its controls. The home page and the four flow cytometry guides carry a short callout, and every footer reads &ldquo;Support Xook on Ko-fi&rdquo;. It is a plain link to ko-fi.com/xook: nothing is tracked, nothing pops up.

## 6.5.0 (2026-12-23)

- [Stat Test](#/stat-test) and the [bar &amp; dot plot](#/barplot) now offer Bonferroni, Holm&ndash;Bonferroni and Benjamini&ndash;Hochberg FDR corrections: Dunn and pairwise Welch t tests list the raw P with all three adjusted columns side by side, Tukey HSD and Dunn are selectable in the bar plot, and significance brackets (*, **, ***, ns) use the adjustment you pick. Adjusted values are checked against statsmodels and SciPy.
- [Kaplan&ndash;Meier survival](#/survival-analysis), [ROC / AUC](#/roc-auc), the bar plot and Stat Test share the published Okabe&ndash;Ito colour-blind-safe palette, and every figure size menu gains single-column (85 mm) and full-width (175 mm) vector presets.
* The Support Xook link now points to the live Ko-fi page (ko-fi.com/xook).
* Sprint summary: 6.2.0 added the CRISPR chromatogram and sgRNA workbenches, 6.3.0 the DE heatmap/MA plot, gel lane profiles and guided tours for DE, bar plot and plate reader, 6.4.0 the plasmid map, primer and Gibson diagnostics, and 6.5.0 adds multiple-testing correction and unified figure standards. The existing Copy Legend and Copy Methods text now names the correction used.

## 6.4.0 (2026-12-23)

- [DNA/RNA sequence converter](#/sequence-converter) turns a pasted sequence into its complement (3&prime;&rarr;5&prime;), reverse, reverse complement, mRNA (coding or template strand) and first-strand cDNA, with copy buttons, GC%, a base-pairing view, optional translation, a 3-step Guided Tour and a Quick Manual. References Watson &amp; Crick 1953, Baltimore 1970 and Cornish-Bowden 1985 were entered as supplied and could not be checked offline.
- [In-silico cloning simulator](#/cloning-sim) now draws the assembled plasmid as a circular or linear SVG map with base coordinates, cut positions, insert junctions and the reading frame, beside a virtual gel with a 1 kb Plus, 1 kb or 100 bp ladder, a 5-step Guided Tour, a Quick Manual and literature cards (REBASE); [PCR &amp; qPCR primer designer](#/primer-designer) and [Gibson cloning primers](#/gibson) add hairpin, self-dimer and cross-dimer &Delta;G diagnostics, nearest-neighbour Tm for the Gibson annealing region, a bulk oligo order CSV, tours, manuals and formula cards.

## 6.3.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) trims its Analyze &amp; Gate header to two toolbar rows: breadcrumb with Undo, Redo, Reset and Axes &amp; Display, then gating tools with the plot-style menu, Marginals and joined Y / X axis pills. The duplicate Plot style card and the faint header icons are gone, and the compensation notice is one line.
- [DE analysis &amp; volcano](#/de-analysis) now draws a MA plot and a clustered Z-score heatmap of the top genes beside the volcano plot, with live |log2FC| and FDR sliders, click-to-highlight genes in all three figures, SVG and 600 dpi PNG export, a 5-step Guided Tour, a Quick Manual and formula cards citing Benjamini &amp; Hochberg 1995 and Love et al. 2014. [Gel densitometry](#/gel-densitometry) can integrate a band from a pasted lane profile with a rolling baseline or local lane background, adds method cards on normalisation and linearity, and sends normalized ratios to Stat Test or the bar plot. The [Bar &amp; dot plot](#/barplot) (4 steps) and the [Plate reader analyzer](#/plate-reader-analyzer) (5 steps, plus a Send to Barplot button) gain a Guided Tour and Quick Manual. Reference DOIs were entered as supplied or from memory and could not be checked offline.

## 6.2.0 (2026-12-23)

- [Sanger CRISPR editing analyzer](#/crispr-edit) now shows aligned control and edited chromatograms with the 20-nt guide, PAM and cut site marked, fit R&sup2; and pre-cut background, and an indel plot from &minus;20 to +20 bp coloured by frameshift or in-frame (only &minus;10 to +10 bp are fitted; the rest are marked not fitted). It gains a 5-step Guided Tour, a Quick Manual with a cut-site diagram and &ldquo;How it&#39;s calculated&rdquo; cards with formulas and references. The [CRISPR sgRNA finder](#/crispr) adds Cas12a (5&prime;-TTTV), a mismatch specificity score within the pasted sequence, a 4-step tour, a manual, method cards and BbsI/BsmBI cloning oligo export. Reference DOIs were entered as supplied and could not be checked offline.

## 6.1.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) is the headline of this release line: 6.1.0 rolls up everything since 5.19.0, namely the 6.0.0 cluster &times; marker Z-score heatmap with differential cluster abundance, per-sample gate overrides, the self-contained .xookflow session archive and quantile or spline batch alignment. The site version badge now reads 6.1.0.

## 6.0.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) adds four advanced modules: a cluster &times; marker Z-score heatmap (SVG and PNG export, exact medians on hover) with a differential cluster abundance table (log2 fold change, Welch and Mann&ndash;Whitney P values per group); per-sample gate overrides with a pin in the Gates list; a self-contained .xookflow session archive (samples with events, gates, results and Figure Studio in one gzip file); and quantile or spline batch alignment of reference samples before pooled clustering. The Quick Manual and How it&#39;s calculated cards document all four.

## 5.19.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) is tidier and smarter by default: the 2D drawing toolbar now hides in Models &amp; High-Dim and Figure Studio so plots gain vertical space; Plot style in the left rail is one compact row (Pseudocolor, Contour, Zebra, KDE) plus a &ldquo;More 1D/Time&rdquo; dropdown; High-Dim channel ticks start with flat or unstained channels unticked (over 95% of events at or below zero, or almost no spread) and a note says which; Leiden resolution now starts at 0.5; the UMAP cluster legend moved into a multi-column footer under the plot so it never overlaps the C-numbers; and Cell Cycle (DNA) shows a plain notice when the chosen channel has almost no signal. Also in this release (from PR #55): a table-header MFI selector, a Bench Log toast and selector, and corrected Figure Studio title spacing and gate-label overlaps.

## 5.18.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) gained a Guided Tour (six spotlight steps over the real controls, loading the simulated PBMC sample if the workspace is empty) and a searchable Quick Manual drawer with diagrams for debris and singlet gating, plot styles and cutoff lines, compensation and FMO controls, and keyboard shortcuts. &quot;How it&#39;s calculated&quot; is now a set of reference cards with equations, diagrams and citations. The same tour and manual now also open on Stat Test, Kaplan-Meier, ROC, gel densitometry and the multi-gene qPCR plate analyzer.

## 5.17.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) is now a compact single-screen workstation: a highlighted FCS samples bar with inline roles and Clear All, a slim compensation bar with an Apply Compensation switch, a 270&nbsp;px rail with a two-column plot-style grid and a one-row-per-gate tree with % Parent pills, channel and scale controls on the plot axes, 1D density marginals on the top and right edges, a live cutoff and gate readout (% above / below or in gate, with event counts, and dimmed outside events) while you drag, and Undo / Redo (Ctrl+Z, Ctrl+Y), a Parent button and a Reset menu.

## 5.16.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) gains three new methodology guides (Stain Index &amp; antibody titration with a quick calculator, spectral unmixing &amp; autofluorescence, and high-dimensional UMAP &amp; Leiden analysis), a Related Methodology Guides link mesh across all four flow cytometry guides, a dismissible support note, and a &ldquo;Support Open Tools&rdquo; footer link whose address is set once in js/lib/site-config.js.

## 5.15.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) adds Leiden community detection (Traag et al. 2019) beside SOM Grid and Louvain in Models &amp; High-Dim, as the recommended default for rare-cell discovery, with an adjustable resolution &gamma; (0.2&ndash;2.5); communities stay connected and feed the automatic phenotype labels and the principal-curve trajectory.

## 5.14.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) adds kNN community clustering (Louvain, no preset cluster number) beside the SOM, automatic marker-signature labels for every cluster (for example C1: CD45+ CD3+), a principal-curve pseudotime trajectory with a marker-versus-pseudotime plot, and a Group Summary &amp; Hypothesis Test panel (mean &plusmn; SD, median and IQR, Welch, Mann&ndash;Whitney, ANOVA, Kruskal&ndash;Wallis) in the Batch statistics table.

## 5.13.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) adds a 2D Threshold Line (hover preview with Above / Below split, drag, type or arrow-key nudging, snap to FMO 99% or the density valley, apply to all samples), clickable spillover-matrix sliders with a live scatter preview, OLS / WLS spectral unmixing with an optional autofluorescence spectrum, a rolling-MAD Auto Time-QC with one-click cleanup, and full workspace sessions saved as .xook.json.

## 5.12.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) is regrouped into four tabs: Analyze &amp; Gate, QC &amp; Compensation (matrix, SSM heatmap, Stain Index, pairwise matrix, event-rate QC as sub-views), Models &amp; High-Dim (Cell Cycle, Proliferation, UMAP + SOM behind one switcher) and Figure Studio. Axes and display options move into an Axes &amp; Display popover, and gate templates and sample concatenation into a Templates &amp; Merge popover. Every figure export bar is now left-aligned (two columns on phones) with a clearer Pin to Figure Tray button and an Open Composer link, and the Batch statistics table keeps its sample column in view on narrow screens.

## 5.11.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) gains density-guided gating behind one compact Draw gate menu: a Magnetic Density gate that snaps to the local density peak and follows an iso-density contour (optional per-sample re-centring), a Freehand Lasso simplified by Ramer&ndash;Douglas&ndash;Peucker, a rotatable Ellipse, a Flexible Quadrant with draggable arm angles, a 1D Bisector with automatic valley split, cluster-to-gate convex hulls from the SOM and a one-click Complement (NOT). Bench additions: an all-channel histogram strip, marginal histograms, per-channel Stain Index, a Flow Anomaly badge with one-click time trimming, derived formula columns (ratios, bead-calibrated cells per &micro;L, fold change) that send to Barplot and Stat Test, and keyboard shortcuts (press ? for the list).

## 5.10.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) is reorganised into five task workspaces (Gate &amp; Plot, QC &amp; Comp, Fit, High-Dim, Figure Studio) with plot-type pills and three new views (Zebra, KDE heatmap, CDF, Time Kinetics). QC &amp; Comp adds an N &times; N pairwise channel matrix, an SSM heatmap and event-rate QC. Figure Studio lays out a gating strip, a gating tree or a synchronised sample matrix at 85, 115 or 175 mm, with Marker (Fluorochrome) labels, in-plot gate statistics, panel letters, SVG and 600 dpi PNG export, a hand-off to the Figure Assembler and a copyable MIFlowCyt methods and figure legend.

## 5.9.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) adds five open-method modules: Save and Load Gate Template (.json, with axis settings and channel matching), a two-sample Compare Overlay in contrasting contours, Concatenate for pooled samples with a Sample_Index channel, a Spillover Spreading Matrix (SSM) diagnostic with CSV export, and a UMAP + SOM tab (self-organizing map metaclustering, cluster &times; marker heatmap and a 2D UMAP, computed in short slices so the page stays responsive). The page and the gating guide gain an Open Methodology section listing every method and its source.

## 5.8.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) adds three 2D plot types for figures: Pseudocolor, Contour + outliers (smoothed 80 &times; 80 density from every gated event, iso-density rings at 5&ndash;80% of the peak as clean vector paths, sparse events as dots) and Filled density, plus a Staggered offset layout for overlaid histograms with per-sample Median and gMFI call-outs. On phones the sample cards stack into two rows and scroll with snapping, the fit legend moves into a compact strip below the plot, model-scope notes fold behind an info toggle, and the Bench Log button shortens to &ldquo;Log&rdquo; on very narrow screens.

## 5.7.1 (2026-12-23)

* AdSense compliance pass: every indexable page now carries at least 650 static words (26 recipe, reference and tool pages gained a worked FAQ), the guides index carries the same byline as the guides, and tests/adsense-compliance.test.js audits word counts, canonical and footer links, bylines, product names and crawler files.

## 5.7.0 (2026-12-23)

- [Stat Test](#/stat-test) and the bar plot now take a whole set of Active Tubes at once: tick two or more saved tubes in the drawer and send them on, where names ending in a number (Ctrl_1, Ctrl_2) form one group and the target opens with a dismissible &ldquo;Loaded from&rdquo; banner. The empty drawer no longer prints a stray &ldquo;null&rdquo;, the FCS workbench calls its loaded files FCS samples so they cannot be confused with Active Tubes, and compact + Save Tube buttons now sit next to % Parent, median MFI and gMFI, normalized fold change, median survival, and AUC with its optimal cutoff. A local mirror can show a quiet &ldquo;Mirror synced&rdquo; badge in the footer from an optional <code>sync-status.json</code>; the public site is unchanged.

## 5.6.0 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) now fits DNA-content cell cycle histograms (Sub-G1, G0/G1, S, G2/M, G2/G1 ratio and G1 CV) and dye-dilution proliferation (generations 0&ndash;8 with Division Index, Proliferation Index and % Divided), adds a backgate overlay for any gate and Boolean AND, OR and AND NOT gates that flow into the batch table, and sends the fitted values to the bar plot and Stat Test analyzer.

## 5.5.1 (2026-12-23)

- [FCS flow cytometry analyzer](#/fcs-viewer) now lets you edit gates after drawing them: drag the corners, edges, vertices or cross of the selected gate with live % parent and MFI, rename and recolour it, show or hide on-plot labels, swap X and Y, set the point size and press Delete to remove it. The left panel is 310 px wide with Plot, Compensation and Gates tabs and the plot stays in view. Tubes are renamed, tagged and removed from a compact strip. The table adds geometric mean MFI, robust CV% and, for 1D interval gates, the Stain Index.

## 5.5.0 (2026-12-23)

- [Kaplan&ndash;Meier survival analysis](#/survival-analysis) reads one row per subject (time, status 1 or 0, group) and draws step curves with censor ticks, optional 95% bands and a number-at-risk table aligned under the time axis. It reports median survival with its interval, the log-rank (Mantel&ndash;Cox) test, Holm-adjusted pairwise tests and the log-rank hazard ratio with its 95% interval, with a Statistical Analysis paragraph, Source Data and two simulated sample data sets. The numbers are checked against lifelines and SciPy.
- [ROC curve &amp; AUC analyzer](#/roc-auc) draws the ROC curve for a control and a case column, reports AUC with DeLong and Hanley&ndash;McNeil intervals and a test against 0.5, finds the Youden cutoff, and shows a live 2&nbsp;&times;&nbsp;2 table with sensitivity, specificity, predictive values (at the prevalence you enter), likelihood ratios and Fisher&#39;s exact test. The FCS analyzer and the plate reader analyzer can send values to it. Two new guides cover Kaplan&ndash;Meier analysis and ROC curves; the numbers are checked against scikit-learn and SciPy.

## 5.4.0 (2026-12-22)

- [Western blot normalization](#/gel-densitometry) takes one row per band (sample, group, protein, intensity, background), subtracts background, divides each target by the loading control in the same lane and expresses every lane against the control-group mean (= 1.00), with group mean, SD, SEM and n for several targets at once. A simulated one-click sample blot (p-AKT, Total AKT, GAPDH; three lanes each of Control, Drug A and Drug B) lets you try it, and Source Data (.csv) lists raw intensities, ratios and fold changes. Send Normalized Fold Changes to Stat Test and Send to Barplot hand the replicate values over with their unit declared.

## 5.3.0 (2026-12-22)

- [Stat Test analyzer](#/stat-test) checks normality (Shapiro&ndash;Wilk) and equal variance (Brown&ndash;Forsythe), recommends a test, and runs Student&#39;s, Welch&#39;s and paired t tests, Mann&ndash;Whitney, Wilcoxon, one-way, Welch and Brown&ndash;Forsythe ANOVA, Kruskal&ndash;Wallis and a two-way ANOVA, with Tukey, Games&ndash;Howell, Dunnett, Dunn and simple-effect comparisons. It draws a scatter, bar, box or violin figure with exact P value or asterisk brackets, writes a Statistical Analysis paragraph, and takes data from the FCS analyzer, the qPCR plate analyzer, the plate reader analyzer and gel densitometry. A new guide covers choosing a test. The engine is checked against SciPy and statsmodels.

## 5.2.0 (2026-12-22)

- [FCS flow cytometry analyzer](#/fcs-viewer) opens .fcs files (FCS 2.0, 3.0 and 3.1) in the browser, gates them across tubes on one canvas (rectangle, polygon, quadrant, interval and Time QC gates), compensates from $SPILLOVER or from single-stain controls, draws Linear, Log10 or asinh axes with an FMO reference line, and reports counts, % parent, % total, MFI and CV for every tube. It adds a Raw Instrument Data Parsers group and a methods guide, &ldquo;Flow Cytometry Gating, Compensation &amp; MFI&rdquo;. The demo datasets are simulated.
- The bar plot now accepts gate statistics from the FCS analyzer with the unit (%) declared, and every product name that was not Xook&#39;s own was removed from site text and metadata.

## 5.1.1 (2026-12-22)

- The [Gene Venn diagram](#/venn) page no longer crashes on load (no longer crashes on load from rendering (&ldquo;Cannot read properties of null&rdquo;); the export bar nowldquo;Cannot read properties of nullno longer crashes on load from rendering (&ldquo;Cannot read properties of null&rdquo;); the export bar nowrdquo;); the export bar now copes with the figure not being drawn yet.

## 5.1.0 (2026-12-22)

- [Protocols &amp; Guides](#/solution-dilution) adds eight long methodology guides (qPCR design and MIQE, Western blot normalisation, Gibson vs Golden Gate vs ligation, SPRI bead size selection, journal figures, lab automation, buffer chemistry, cell seeding and IC50 fitting), each linked to the calculators it uses, plus new Terms of Use and Contact pages and a full footer on every page. Every calculator, recipe and reference page now carries a worked example, notes on limits and extra FAQ entries (600+ words of static text), and the build refuses to index any page under 600 words.

## 5.0.0 (2026-12-22)

- [Multi-panel figure assembler](#/figure-assembler) places up to eight pinned figures on a Nature, Cell, Science or PNAS grid with the y-axis spines aligned, and exports one Illustrator-ready SVG or a 600 dpi PNG. Every figure tool now exports in exact journal sizes (millimetre SVG with live text, a pre-flight check for type size, line weight and colour safety, a pixel read-out, and a re-editable embedded state), draws dense points with density-aware transparency and beeswarm replicates, and offers Source Data (.csv) and Copy Legend. The [blot composer](#/blot-composer) adds Export Compliance Pair: the panel plus the annotated raw membrane at 600 dpi.

## 4.9.1 (2026-12-22)

- The last three hand-overs are connected: [PCR master mix](#/pcr-mix) takes an optional Ta and amplicon size (pre-filled from the primer designer) and sends them to the [thermocycler builder](#/thermocycler-builder), which sends its thermal profile (lid temperature and steps) on to the [robot protocol compiler](#/robot-protocol-compiler) as a Thermocycler Module block in the Opentrons and PyLabRobot scripts, and the [plate reader analyzer](#/plate-reader-analyzer) sends its interpolated sample concentrations to [Protein assay &amp; Western loading](#/protein-wb), where imported rows are marked and skip the OD curve.

## 4.9.0 (2026-12-22)

- [Primer designer](#/primer-designer) now hands its amplicon to the gel simulator and the ligation calculator as well as the thermocycler, Cell count &amp; seeding sends its plan to the plate map designer, the plate map sends its doses to dose-response, every hand-over declares its units, a tuned liquid class arrives in the robot compiler with a provenance pill, amber notes flag transfers under 0.5 &micro;L and a stock no stronger than its target, and the last glyph buttons are now line icons.

## 4.8.0 (2026-12-22)

- [Primer designer](#/primer-designer) hand-overs now arrive with a provenance pill (&ldquo;Imported from Primer designer &middot; Ta 61.5 &deg;C, 840 bp&rdquo;) and unit-safe values, amber boundary notes warn about Ta far from Tm and SPRI ratios outside 0.4X&ndash;2.5X, numbers no longer jitter, and every copy shows an inline Copied pill.

## 4.6.0 (2026-12-22)

- [Thermocycler profile builder](#/thermocycler-builder) designs PCR, touchdown, fast qPCR, Gibson and digest programs, draws the temperature curve with the exact run time in hh:mm:ss, takes Ta and extension time from the primer designer, and exports Opentrons Thermocycler Gen2 and PyLabRobot code.
- [Hardware bridge console](#/hardware-bridge) sends commands to a serial lab device with WebSerial, hands a protocol to a local robot companion on localhost:8765, or rehearses on a virtual device, with a dry-run guard, STOP and automatic Bench Log records. The robot protocol compiler gets a Send to Hardware Bridge button.

## 4.5.0 (2026-12-22)

- [Liquid class tuner](#/liquid-class-tuner) turns a liquid, tip size, volume and temperature into a bench technique card and robot flow rates, air gap, blow-out and delays; Apply to Robot Compiler makes the robot protocol compiler use them in its Opentrons and PyLabRobot scripts.
- [Plate reader analyzer](#/plate-reader-analyzer) blanks a 96 or 384-well plate, fits linear and 4PL standard curves, flags high-CV replicates, and sends a cherry-pick worklist to the robot protocol compiler.

## 4.4.0 (2026-12-22)

- [Robot protocol compiler](#/robot-protocol-compiler) lays out an Opentrons OT-2 or Flex deck, compiles a plate map or bead cleanup worklist into an Opentrons or PyLabRobot Python script, checks pipette ranges and tips, and dry-runs every move on the deck before the robot does. The plate map designer and bead cleanup simulator now have a Robot Compiler hand-over button.

## 4.3.0 (2026-12-22)

- [Plate map designer](#/plate-map-designer) lays out a 96 or 384-well plate with serial dilutions, replicates and controls, steps through it at the bench, and exports a CSV or JSON pipetting worklist.
- [Bead cleanup simulator](#/bead-cleanup-simulator) works out SPRI bead volumes for single and double-sided size selection, previews the modelled size profile and exports automation steps.

## 4.2.1 (2026-12-22)

- [Bench Log is now named in full](#/log) in the top bar, and both the Bench Log and Tubes panels open with a friendly &quot;? Quick Guide&quot; card on first use that you can bring back any time.

## 4.2.0 (2026-12-22)

- [Researcher feedback and testimonials](#/solution-dilution) add a quiet rotating quote banner above the home page footer and a Feedback button at the bottom of the sidebar that opens a short, login-free form.

## 4.1.0 (2026-12-18)

- [Guided lab walkthroughs on the home page](#/serial-dilution) walk a new visitor through three bench stories (stock tube to 96-well dosing, plate and qPCR readings to figures, Sanger CRISPR and RNA-seq without code), each with a one-click &quot;Try this workflow&quot; start. Tool pages also gained a short bench scenario, and eight tools gained a method note and FAQ.

## 4.0.6 (2026-12-16)

- [One search box in the sidebar](#/solution-dilution) now doubles as the command-palette trigger: type to filter tools, or click the Ctrl K keycap inside the box. The separate Jump to row is gone.

## 4.0.5 (2026-12-16)

- [Phone top bar is one row](#/solution-dilution) with search, Tubes and Log sitting inside the bar so Log can no longer be clipped at the screen edge, and the drawer now has a single search row instead of two.

## 4.0.4 (2026-12-16)

- [Cleaner phone top bar](#/solution-dilution) with evenly sized menu, search, Tubes and Log controls that no longer run past the screen edge, and no keyboard-shortcut badges on touch screens.

## 4.0.3 (2026-12-16)

- [Opening another tool now starts at the top of the page](#/dilution) from the home cards, sidebar, search, Send to and related links, even when you were scrolled far down; the jump is immediate instead of a slow glide that a loading tool could interrupt.

## 4.0.2 (2026-12-16)

- [What&#39;s New panel on phones](#/solution-dilution) now opens as a clean, opaque panel above the tool cards instead of overlapping them, scrolls when long and has larger tap targets.

## 4.0.1 (2026-12-16)

- [A View result / Edit inputs button for phones](#/cloning-sim) adds a small floating button at the bottom of long two-column tools on narrow screens. It reads View result while you are at the inputs and switches to Edit inputs once the figure is in view; a tap scrolls smoothly to the other half (instantly if you prefer reduced motion). Desktop is unchanged.

## 4.0.0 (2026-12-16)

- [A steadier touch, an in-silico cloning layout that starts with the inputs &amp; global star counts](#/cloning-sim) makes every button, link and card answer a tap at once with a small press effect and no accidental text selection. The Xook logo and the All tools capsule on each tool page always take you home, closing the menu and clearing the search. On phones the controls now come first on every two-column tool, so you can enter data straight away and scroll down to the figure. The star on each tool shows how many people have starred it in total (for example 42) once anyone has; starring still works offline and is kept on your device.

## 3.20.0 (2026-12-16)

- [BLAST and g:Profiler hand-offs, tidier sequence input &amp; a one-sheet print layout](#/oligo) adds a Check on NCBI BLAST button to the primer &amp; oligo tool, the PCR primer designer (both primers of the top pair as one query) and the reverse complement tool, and a Copy DEGs &amp; open g:Profiler button under the differential expression volcano plot. Primer, PCR primer designer, CRISPR sgRNA, codon optimizer, restriction digest, Gibson and reverse complement inputs now show one grey line such as Clean DNA: 24 bp &middot; GC 54.2% (FASTA header &amp; whitespace stripped), so you can see what a paste was reduced to. Pin baseline now works on every tool that shows a formula line, not only the ones that use the shared result card, and printing gives a single US Letter or A4 sheet (0.5 in margins) with the sidebar and top bar hidden and the formula, tables and vector figures kept whole.

## 3.19.0 (2026-12-16)

- [Table entry on every screen, and no more bare text boxes](#/doseresponse) lets you paste a block of cells straight into any table cell (Ctrl/Cmd+V, or the Paste cells button) and it fills across columns and adds the rows it needs. Numeric cells open the decimal keypad on phones and tablets, the header stays in view on narrow screens, cells have a 40 px touch target, and each row has a Duplicate row button for replicates and dilution series. Dose-response &amp; IC50, standard curve, enzyme kinetics, protein assay, batch DNA/RNA QC, gel densitometry and PCA now use the same column-contract table with a header, example placeholders and a Template (.csv) download. The site build now also writes llms-full.txt (every tool, recipe and reference table with formulas, questions, steps and tables) next to llms.txt, and the pages carry Twitter Card tags and SoftwareApplication structured data.

## 3.18.0 (2026-12-16)

- [Dirty-data tolerance, workflow breadcrumb &amp; Pin baseline](#/de-analysis) makes the matrix tools (differential expression, heatmap, PCA, enrichment plot) skip NA, NaN, null, blank and all-zero rows and keep one row per repeated gene or term, with a faint &ldquo;Auto-cleaned&rdquo; line above the figure only when something was cleaned. After a Send to hop the next tool shows an Upstream &rarr; Current path that survives a refresh and takes you back with the upstream inputs, and the formula bar gains a Pin baseline button that shows how later changes compare with the pinned numbers.

## 3.17.0 (2026-12-16)

- [Automated liquid handler simulator](#/liquid-handler) dry-runs a pipetting protocol on a virtual deck before a robot touches it: it blocks any step that would draw a tube below its dead volume (and says how much more to load), changes the tip only when a different reagent or a high-to-low concentration step requires it, and rings in red every well above the DMSO limit with the adjustment. A clean run exports an Opentrons OT-2 or Flex Python protocol or a CSV worklist, and the serial dilution, plate layout and PCR master mix tools can send their results to it. It never puts a tip that has touched a plate well back into a stock tube, refuses to export a script in which every transfer is blocked, supports Aqueous, Viscous and Volatile liquid classes, auto-mixes wells that receive several liquids or feed later steps, offers a multi-dispense mode, estimates runtime and tip racks, and previews the Python script before download. It checks protocol logic only (volumes are additive; flow rates, pauses and the runtime are generic estimates), so confirm the script in the Opentrons simulator and with a water test.

## 3.16.0 (2026-12-16)

- [Workflow chains &amp; quiet onboarding](#/crispr) adds three **Workflow chains** cards to the home page (CRISPR design to Sanger KO, CCK-8 plate to IC50, qPCR plate to bar plot), a faint Ctrl+K / &#8984;K hint on the search buttons, a one-time tip under results that closes for good, and a short What&#39;s New summary when you click the update capsule.
* Fixed the mobile top bar: Tubes and Log no longer overlap the search button on narrow phones, which now shows a compact search icon.

## 3.15.0 (2026-12-16)

- [Command palette](#/solution-dilution): press **Ctrl+K** (**Cmd+K** on a Mac), or **/** outside a text box, or the new **Search** button, to jump straight to any tool, recipe (such as 10X PBS or 50X TAE) or reference table (such as the 1 kb Plus DNA Ladder or EcoRI). Matching is forgiving, &uarr;/&darr; moves, Enter opens and Esc closes. An empty box lists the last four tools you opened, remembered only in this browser.

## 3.14.0 (2026-12-16)

- [PCA analysis](#/pca) no longer lets sample names pile up: **Labels: Smart** pushes overlapping names apart with thin leader lines, **Hover** (the default above 25 samples) shows a name and its PC1/PC2 values on pointing, and **Off** hides them. Every figure&#39;s download bar also gained a collapsed **Style** drawer with Standard, Journal (85 mm) and Slide / PPT presets, your own title and axis labels, Okabe-Ito, Nature / NPG and grayscale palettes, and a transparent-background PNG option. The HPDFTool link left the tool lists and stays in the footer and About page.

## 3.13.0 (2026-12-16)

- [Enrichment dot &amp; bar plot](#/enrichment-plot), the [qPCR plate analyzer](#/qpcr-plate), the [bar plot](#/barplot), the [heatmap](#/heatmap) and [DE analysis](#/de-analysis) now take their data in a table built from the tool&#39;s own columns: a visual grid with typed cells (a bad number is outlined), a Paste CSV/TSV view that stays in step with it, a **Template (.csv)** download with a header and two example rows, and .csv/.tsv/.txt files by Open file or drag and drop. Tables over 40 rows open in the paste view, an instrument export with extra header lines is used exactly as pasted, and Share links carry the table as before.

## 3.12.0 (2026-12-16)

- [In-silico cloning simulator](#/cloning-sim) assembles a vector and up to three inserts by Gibson-style overlaps or two-enzyme restriction ligation, draws the plasmid map and a diagnostic digest or colony PCR gel, checks overlaps, orientation and reading frame, and exports FASTA. It rehearses ideal sequence only; confirm real constructs by sequencing the junctions.

## 3.11.0 (2026-12-15)

- [Sample size &amp; power](#/power) and every other tool&#39;s header now has **Copy Result &amp; Link**, which copies two plain lines for a lab notebook or message, &ldquo;Result: &hellip;&rdquo; and &ldquo;Reproduce: https://xook.uk/#/&hellip;?s=&hellip;&rdquo;, and says &ldquo;Result &amp; link copied&rdquo; (before a result exists it copies the link alone and says so). All eleven references behind Copy Methods were re-checked against PubMed or the publisher and now carry their DOI, and Sample size, Standard curve, PCA, Enzyme kinetics, Protein MW, Dose-response, qPCR, Heatmap and Bar plot gained a &ldquo;How it&#39;s calculated&rdquo; fold with the formula, its source where one was verified, and where it stops being valid.

## 3.10.0 (2026-12-15)

- [Bar &amp; dot plot](#/barplot) and the other publication tools now have a quiet Share button that copies a link carrying your inputs and pasted tables (opening it refills everything, recalculates once and says &ldquo;Loaded shared parameters&rdquo;), and a Copy Methods button on the bar plot, dose-response, qPCR, DE analysis, heatmap, enrichment plot, blot composer, CRISPR editing and oligo tools that writes a Materials and Methods paragraph with real references for the settings you chose. It describes only what the tool computed; fill in anything in square brackets yourself.

## 3.9.0 (2026-12-15)

- [Enrichment dot &amp; bar plot](#/enrichment-plot) turns a GO or KEGG table from clusterProfiler, DAVID, Metascape, Enrichr or g:Profiler into a bubble, lollipop or bar plot (point area = gene count, colour = &minus;log<sub>10</sub>FDR), locally in your browser.

## 3.8.0 (2026-12-15)

- [Plate reader parser](#/plate-reader-parser) can now express blanked wells as a percentage of a control group (with SD), loads a CCK-8 viability demo, and sends the doses and viability straight to [Dose-response &amp; IC50](#/doseresponse), which fits the curve on arrival. Normalization is only valid inside the assay&#39;s linear absorbance range.

## 3.7.0 (2026-12-15)

- [Sanger CRISPR editing analyzer](#/crispr-edit) takes a wild-type and an edited .ab1 read plus your guide and estimates editing efficiency, frameshift rate and the indel spectrum, locally in your browser. It is a simplified trace-decomposition estimate, not a copy of either, and the sgRNA finder can now send a guide straight to it.

## 3.6.0 (2026-12-15)

- [DNA &amp; RNA quantity](#/nucleic-acid), [multi-gene qPCR plate analyzer](#/qpcr-plate), [DE analysis &amp; volcano](#/de-analysis) and [protein assay &amp; Western loading](#/protein-wb) now have a quiet &ldquo;Send to&rdquo; row that carries the result into ligation, copy number, a bar plot, a heatmap, a Venn diagram, an UpSet plot or the blot composer, already filled in and calculated.
* **Shorter names.** &ldquo;Dilution&rdquo; is now &ldquo;Stock dilution (C1V1)&rdquo; and &ldquo;Western blot &amp; gel panel composer&rdquo; is now &ldquo;Western blot panel composer&rdquo;. Search still finds them by the old words, and instrument names such as Qubit, QuantStudio, CCK-8 and FACS were added to the matching tools.

## 3.5.0 (2026-12-15)

- [Flow cytometry panel &amp; compensation](#/flow-panel) now models the long red tail of PE emission, so PE into PerCP-Cy5.5 reads about 18% instead of near zero. The values are still estimates, not measurements.
* **Home page.** The old static &ldquo;featured pair&rdquo; banner is gone; the update capsule is the only announcement. The sidebar marks tools named in the newest two changelog sections with a small dot until you open them, and searching &ldquo;new&rdquo; or &ldquo;updated&rdquo; lists them.
* **Cross-tool pipe.** `XK.sendTo(toolId, payload)` and `XK.consumePipe(toolId, container)` hand a result from one tool to another through `sessionStorage`: ten minute expiry, single use, and a closable &ldquo;Loaded data from &hellip;&rdquo; bar on arrival. No tool uses it yet.
* **Ecosystem rules** for new tools are now written down in `CLAUDE.md`.

## 3.4.0 (2026-12-15)

- [Flow cytometry panel &amp; compensation](#/flow-panel) matches fluorophores to your antigens, draws an estimated spillover heat map, warns about dim-dye and tandem-dye traps and writes the unstained, single-stain and FMO control checklist.

## 3.3.0 (2026-12-15)

- [Multi-gene qPCR plate analyzer](#/qpcr-plate) takes a raw Ct table, flags bad replicates, normalises to one or more reference genes and reports 2<sup>&minus;&Delta;&Delta;Ct</sup> for every gene.
- [Western blot &amp; gel panel composer](#/blot-composer) crops and labels blot strips into a journal-ready panel, with splice dividers and an un-cropped source sheet.
- [Today&#39;s Bench Log](#/log) keeps the calculations you ran today and copies them as Markdown for your ELN.
- [Agarose &amp; SDS-PAGE gel simulator](#/gel-sim) runs an agarose or SDS-PAGE gel on screen with a ladder, voltage and time, before you pour one.
- [Gene Venn diagram (2 &amp; 3 sets)](#/venn) now has a 2 Sets / 3 Sets switch, one-click 2- and 3-set examples, per-list unique counts, an ignore-case toggle, click-to-inspect regions with Copy list and CSV export, and an Excel date-mangled gene name warning.

## 3.2.0 (2026-12-09)

Four tools that fill holes in what was already here rather than opening a new subject: the site had antibody dilutions but no antibiotics, protein molecular weight but no small-molecule one, buffer recipes but no pH, and rpm↔×g but no way to move a spin between rotors.

* **Buffer pH.** Henderson-Hasselbalch gives what to weigh. What it leaves out is that a buffer's pKa moves with temperature, and once the two solids are weighed the ratio is fixed — so only the pKa moves and the pH follows it exactly. **Tris titrated to 8.0 at 22 °C is 8.50 in a 4 °C cold room and 7.58 at 37 °C.** The tool says so, and says what to titrate to instead. Fifteen buffers with their temperature coefficients, and the Van Slyke capacity, which it uses to tell you when the pH you asked for is too far from the pKa for the buffer to be doing anything.
* **Molecular weight,** from a formula rather than a table, because the thing that goes wrong is hydrates. The bottle is usually the hydrate and the protocol usually quotes the anhydrous weight; MgCl₂·6H₂O against MgCl₂ is 2.135×. Both weights are given whenever a formula carries water, with what to weigh from each bottle. Brackets nest, the hydrate dot can be typed four ways, and a fractional count works for CaSO₄·0.5H₂O.
* **Antibiotic stocks.** Fifteen entries with solvent, storage and working concentrations for bacteria and for mammalian selection, and the failure mode each one actually has: why ampicillin grows satellites and carbenicillin does not, why chloramphenicol can precipitate out of hot agar, why a G418 selection weighed by powder instead of by base is 20–30% short, and why blasticidin dies in a tube that has been opened a dozen times.
* **Rotor k-factor.** Two rotors at the same ×g do not pellet the same thing in the same time. k = 2.53×10¹¹·ln(r_max/r_min)/rpm² makes them comparable — and the correction almost everyone misses is that a catalogue k is quoted at the rotor's top speed, so **running at half speed takes four times as long, not twice**. Both rotors are corrected to the speeds actually used, and the tool says when the force ratio and the time ratio disagree, which is the whole reason for the method.
* The arithmetic is in `js/lib/chem.js` (new), `js/lib/solutions.js`, `js/lib/labdata.js` and `js/lib/bench.js`, with sixteen tests — including that every buffer gives a 50:50 mix at its own pKa, that capacity peaks at 0.576×C there, and that every antibiotic's stock and working pair is a dilution somebody could actually pipette.

## 3.1.0 (2026-12-09)

* **New tool: UpSet plot.** Three sets fit in a Venn diagram, four is read with a finger on the page, and six cannot be drawn with circles at all. The UpSet layout — Lex, Gehlenborg, Strobelt, Vuillemot & Pfister, *IEEE TVCG* 20(12):1983–1992 (2014), and *Nature Methods* 11:779 (2014) — stops drawing the regions and names them instead: a row per set, a column per combination, a dot in each set involved, a bar for the size. Three to eight lists, sorted by size or by degree, exported as SVG or 300 dpi PNG, in the site's accent colour or in black and white for a journal.
* **Click a bar and it lists exactly the genes behind it**, one per line, with a copy button — ready to paste into Enrichr, DAVID or g:Profiler without anything being uploaded to produce it.
* The regions are disjoint, which is the usual misreading, so the tool says so where it matters rather than only in the method text: a bar with dots on two sets is what is in those two **and in no others**, and when that differs from the number shared by those sets however many others they are also in, clicking the bar shows both figures and explains the difference. It is what lets the bars add up to the number of distinct elements, which a Venn diagram's overlaps do not.
* The set arithmetic is `js/lib/sets.js` — bitmask decomposition, parsing, sorting, limiting — with twelve tests, including one that checks the bars partition the data at eight sets and one that checks a repeated gene keeps the spelling it was first pasted with.

## 2.11.0 (2026-12-09)

* **Percent ↔ molarity.** The bottle says 37% and the protocol says 1 M, and the step between them is where the mistake happens, because "percent" means three different things. % w/v is grams per 100 mL, % w/w is grams per 100 **grams** and needs the solution's density, % v/v is millilitres per 100 mL and needs the solute's. Every concentrated acid on a shelf is labelled w/w: read 37% HCl as w/v and it comes out at 10.1 M instead of 12.0, an 18% error with nothing about the arithmetic looking wrong. Twelve reagent presets carry the right kind for each bottle, the dilution follows underneath, and a target stronger than the stock is refused rather than returned as a negative volume of water.
* **Transformation efficiency.** CFU per µg from a plate count, with the two corrections people leave out: only part of the recovery went on the plate, and the aliquot may have been diluted first. Missing either understates the result ten or a hundred fold, which is how a good batch of competent cells gets thrown away. It flags a plate over 300 colonies as an undercount and one under 30 as Poisson scatter rather than a measurement, says what to check first when a plate is empty, and places the result against what home-made, commercial and electrocompetent cells actually reach.
* **Transfection mix.** The two tubes of a Lipofectamine or PEI transfection scaled to any number of wells, with eight vessel presets at about 0.25 µg of DNA per cm². The overage is pipetting rather than biology — six well-volumes drawn from exactly six leaves the last one short — and the whole worksheet copies to the clipboard for a notebook. It warns when the DNA per cm² or the reagent ratio crosses into where transfection costs cells instead of expressing anything, and reminds you that antibiotics enter through the same holes the reagent makes.
* The arithmetic for all three is in `js/lib/solutions.js` and `js/lib/bench.js` with eleven new tests, including one that checks every reagent preset works out at a real concentration and every vessel preset at a sane µg/cm².

## 2.10.0 (2026-12-09)

* **The volcano plot, PCA, heatmap and Venn diagram export as SVG.** All four were drawn on a canvas, which can only ever be saved as a picture of a figure; a journal wants the figure. Each now has a **Download SVG** button beside the PNG one, and the PNG is rendered at 300 dpi rather than at screen size.
* The volcano and PCA are drawn by `js/lib/plot.js`, so they have the same axes, ticks, gridlines, type and palette as every other figure on the site — and gained proper axis labels, a legend and a tick scale they did not have. Hovering a point names the gene or sample; on the canvas that needed the page to track the pointer, and on a phone it did not work at all.
* The heatmap and the Venn diagram are laid out in pixels rather than in data coordinates, so rather than rebuilding them around scales they do not have, they draw through `XK.plot.svgContext` — a surface that accepts the handful of canvas calls they use and writes SVG instead. The rotated column labels, the colour bar and the translucent circles come out as vectors with the drawing code untouched.

## 2.9.0 (2026-12-09)

* **Thirteen tools looked like they came from a different website, and now they do not.** Each one carried a small stylesheet of its own, injected when it rendered: the same dozen rules under a different two-letter prefix each time, in a blue borrowed from another design system, with no dark mode at all. They share one set of classes now, written in the site's own tokens, so they follow the theme, the type scale and the focus rings like everything else. The tools: plasmid map, PCA, DE & volcano, heatmap, Venn, qPCR, CRISPR, Gibson, codon optimiser, sequence tools, restriction map, alignment viewer and protein MW.
* Colours a tool draws with — into a canvas or a hand-built SVG, where a stylesheet cannot reach — now come from `XK.ui.theme()`, read at the moment of drawing. The page a figure is drawn on stays white in both themes on purpose: a figure that will be exported, pasted into a protocol or printed is a figure on paper, and a dark one arrives as a black rectangle.
* **The volcano tool and PCA no longer carry their own statistics.** Welch's t test, the Benjamini-Hochberg correction and the eigen decomposition move into `js/lib/stats.js` as `benjaminiHochberg`, `pca` and `jacobiEigen`, checked against `scipy.stats.false_discovery_control` and `numpy.linalg.eigh`. On each tool's own demo data nothing visible changes: the same 21 genes pass at FDR 0.05, and PCA reports the same 88.1% and 10.4%.
* What did change is accuracy, in the direction you would want. The volcano's p values move by at most 1.5 × 10⁻⁸, the library's incomplete beta being tighter than the copy that was in the tool. PCA's components were found by power iteration with deflation, which loses ground on the second component as the error in the first is subtracted back in; by Jacobi rotation every component arrives at once, and agreement with NumPy goes from 1.2 × 10⁻⁷ to 2.8 × 10⁻¹⁴.
* The qPCR fields the value test drives are addressed by name rather than by position now, so a field that moves in the layout cannot quietly start feeding the wrong number into a figure that test exists to protect.

## 2.8.0 (2026-12-09)

* **New tool: PCR & qPCR primer designer.** Paste a template, pick Standard PCR or qPCR, and get five pairs with their melting temperatures, composition, dimer risk and a diagram of where they land on the template. Each 3' end is used once across the five, so they are five designs rather than one shifted five times.
* **It will not pretend.** When nothing meets the conditions, it names the condition that turned away the most candidates, says which one to relax and what the template's own GC content is, and shows the full breakdown — instead of an empty table or a forced pair that will not work. And it says, on the page and in the FAQ, that nothing here checks specificity: every primer is judged on itself and its partner and on nothing else in the genome it came from, so anything beyond a plasmid wants Primer-BLAST, which needs a whole genome and cannot be done in a browser.
* The search is `designPrimers` in `js/lib/nucleic.js`, with `maxRun`, `endStability` (Primer3's 3'-end stability, hand-checked against the SantaLucia table) and `gcClamp` alongside it. Fourteen tests check that every pair returned really meets every condition it was given, that each primer is on the template where it says it is, that a region narrows the search, and that an AT-rich template reports why rather than going quiet.
* It is also fast enough to redraw as you type: composition and Tm turn away most candidates before anything is folded, and pairs are shortlisted on what is already known before any cross-dimer is computed. A 5,000-base template went from 5.5 seconds to 0.8.
* **Tools in different categories can now point at each other.** The list at the foot of each page only reaches tools alongside it in the same category; seven pairs that belong to the same piece of bench work — the primer designer and qPCR, the blot and the standard curve, kinetics and the dilution series — now link both ways. A test fails if a link is one-way or points at nothing.

## 2.7.0 (2026-12-09)

* **New tool: Enzyme kinetics & inhibitors.** Two jobs that are not the same job, so they are two modes rather than one crowded page. The **simulator** has Vmax, Km and [I]/Ki on sliders and the four inhibitor cases on a menu, draws the uninhibited curve in grey beside the inhibited one, and marks Vmax as the ceiling and Km where the curve is half way there — switch to the double reciprocal and the lines meet on the y axis for competitive, on the x axis for non-competitive, and never for uncompetitive, which is the quickest way to tell them apart. **Your data** takes a substrate column and a rate column and fits Km and Vmax with standard errors, a 95% interval and r², exporting the curve as SVG or PNG.
* The fit is `fitMM` in `js/lib/stats.js`, not a copy of an optimiser living in the tool, and it is checked against `scipy.optimize.curve_fit` on four sets of points — parameters and standard errors both, to about one part in a million. It is seeded from the Lineweaver-Burk line and then refined on the readings themselves: taking reciprocals hands the lowest and noisiest concentrations most of the leverage, so the straight line is a good picture and a poor estimator.
* It says when the answer is thinner than it looks: a highest substrate concentration under about three times Km means Vmax is being extrapolated rather than measured, and a standard error on Km above a quarter of Km means the readings do not pin it down.
* Sliders are now part of the figure toolkit (`figui.slider`), with the value shown beside the name, because on a phone the thumb covers the track.

## 2.6.0 (2026-12-09)

* **The BCA / Bradford tool used to turn a bad plate into a clean number.** A reading below the blank was clamped to zero and shown as `0.00`; a reading above the top standard was extrapolated off the end of the line and shown like any other result. Both now say what they are. A reading below the blank reports no concentration and says it is the plate — a bubble, the wrong blank well, a plate read too early — rather than a very dilute sample. A reading outside the standards is marked as extrapolated, with the advice to dilute and read again. An R² under 0.98 says plainly that nothing read off the line is trustworthy, and a sample too dilute to reach the target micrograms now says how many micrograms will actually fit.
* **The same tool now reports a confidence interval**, because the curve is fitted by `js/lib/stats.js` — which is checked against SciPy — instead of by a second copy of least squares living in the tool. The fitted line is unchanged to the last digit; what is new is the ± beside each concentration, which widens at the ends of the curve and with a poorer fit, and is what tells you whether two lanes really differ.
* It looked like a different website. It carried its own stylesheet with its own blues and greys, it was the only tool with a **Calculate** button rather than updating as you type, and it was the last data tool still taking numbers in a plain text box instead of the spreadsheet grid. It now uses the same grid, the same cards and the same type as everything else.
* **The qPCR page now says which error-bar convention it uses.** The spread is the treated sample's own ΔCt, with the control taken as the calibrator and its replicate spread left out — Livak & Schmittgen's convention, and the reason the control's fold change is exactly 1 with no bar. A paper that propagates the calibrator's variance too will report wider bars; neither is wrong, but a reader cannot tell which they are looking at unless it is written down.
* A unit in a table heading is no longer mangled. Headings are uppercased, and uppercasing µ gives Greek capital Mu, so `Sample µL` was coming out as `SAMPLE ML`.

## 2.5.0 (2026-12-09)

* **The category you are looking at stays on screen.** The heading in the sidebar now pins to the top as its own tools scroll past it and is handed over by the next one, the way a grouped iOS list behaves. With 38 tools open at once the headings used to scroll away and you lost track of which group you were in. Folding every category shut would have fixed that too, by hiding the tools — the wrong trade on a site where coming across a tool you did not know about is half the point. Folding is still there, still remembered, still yours to use; it is just not the answer to this.
* The headings were 11px uppercase grey, which was deliberately quiet and now reads as faint. They are 13px, normal case, in the text colour, with the count beside them in grey.
* **"Equipment & bench" held one tool and "Cell culture" held two.** A heading above a single item is not a category, it is a second name for that item. Both are now **Cell culture & bench** — cell counting, doubling time and centrifuge speed — which leaves seven categories of three to eight tools each instead of eight that included two almost empty ones.

## 2.4.0 (2026-12-09)

* **The site can be built in more than one language.** Nothing is translated yet and nothing about the site changes today: English is still built at the root and the pages it produces are identical to yesterday's. What is new is that adding a language is now writing `i18n/<code>.json`, listing the code in `site.json` and rebuilding — the language's URL prefix, `hreflang`, the sitemap alternates, the `<html lang>`, the paths back up to the shared CSS and scripts, and the offline cache all follow from that list. `i18n/README.md` explains it.
* A language only has to translate what it has translated. Any string, any tool title, and any of the written pages under `seo/` falls back to English when the language does not provide it, so a half-finished translation builds and reads sensibly instead of going blank.
* `tests/i18n.test.js` builds the whole site twice in a temporary copy, once as it ships and once with a second language added, and checks what the second language produces: a complete set of pages, an `hreflang` group that names every language in both directions including its own, assets reached back at the root, untranslated strings falling back, and both languages in the sitemap and the offline cache. A scaffold nobody has used yet is exactly the kind that rots quietly.

## 2.3.1 (2026-12-08)

* The repository is now `HIUWAHWONG/Xook`, so the links to it from the About and Privacy pages, the README, the contributing guide and the citation file point at the new name. GitHub redirects the old address, so nothing that already pointed at it breaks.

## 2.3.0 (2026-12-08)

* **Every page now names itself in plain HTML.** Each page opens with an `<h1>` written into the file rather than drawn by a script, so a crawler that does not run JavaScript still sees what the page is for. The app takes the heading out when it starts, since its own header already carries the title; the twelve tools people search for by name carry a fuller heading, such as "Primer & Oligo Tm Calculator (SantaLucia 1998)".
* **The six lab-management pages had almost no text of their own.** Freezer box map, reagent inventory, tube labels, equipment schedule, plate layout and bench timers each had about 55 words and no questions answered, against 200–350 for the calculators, because they have no formula to print. They now explain how they work — box formats, label sheet dimensions, the CSV a plate reader expects, how a timer survives a reload — and answer the two questions each that people actually ask.
* The questions on a tool page are marked up as `FAQPage` structured data alongside the existing `WebApplication` entry. Google has narrowed FAQ rich results to a few kinds of site, so this is unlikely to change how a result looks; it costs nothing and states plainly what the page holds.
* **The social preview image still said LabKeeper.** It is redrawn as Xook, with the current mark, and `icons/og-image.svg` is now in the repository as its source so the two cannot drift apart again.

## 2.2.0 (2026-12-08)

* **The advertising slots have their unit IDs, so they actually render.** They had been empty since the slots were built, and the code renders nothing without an ID — the site has been carrying no advertising at all. One slot below the tool list on the home page, one below the tool on each tool page; never inside a tool, so nothing moves under the pointer while someone is working.

## 2.1.1 (2026-12-08)

* **Fixed: a browser that had used the site before could not follow the move to the new address.** A navigation carries redirect mode "manual", so the 302 arrived at the service worker as an opaque redirect; the Cache API refuses to store one, and that rejection escaped and failed the navigation — the page came up as ERR_FAILED instead of moving to xook.uk. Redirects are now handed straight back to the browser, and nothing that is not a plain successful page is cached.
* The retired addresses serve a service worker whose only job is to unregister itself, drop its caches and reload whatever is open, so a browser still holding the old one lets go of it.

## 2.1.0 (2026-12-08)

* **The site's address is now https://xook.uk.** Canonical links, the sitemap, the structured data, robots.txt and the documentation all point there. The domain watch follows it too, with the new expiry.
* The forwarding from the old addresses is deliberately held back until the new one is answering: a redirect to a host that does not resolve would take the site down at the address people already have.

## 2.0.0 (2026-12-08) — LabKeeper is now Xook

The old name was taken, several times over: a commercial lab-monitoring product sells under it, and four or five projects on GitHub carry it. It also said *lab*, and the tools are about to reach past the lab bench to the workshop one.

* **Xook**, pronounced *shohk*, is Yucatec Maya for *to read* and *to count* — in the phrase *xook k'iin*, the count of days. It is an everyday verb rather than a ceremonial term, which is why it was chosen over the name of a calendar or a deity, and the About page says where it comes from.
* **A new mark**: a Maya bar-and-dot numeral, three dots over a bar. Plain geometry that also reads as a scale, and that belongs to no one discipline the way a flask did.
* The heading is now "Read the number. Get it right."
* Data files are written as `.xook.json`; a `.labkeeper.json` file written before today still opens, and is saved back under the name it already has. Nothing stored in your browser is touched by the rename — favourites, remembered inputs, lab records and badges all survive.
* The address has not changed yet, and neither has the repository name.

## 1.12.1 (2026-12-08)

* Badges can be saved to a file and restored on another computer; the two records are merged, so neither side loses anything. Without an account a badge belongs to one browser on one machine, and the page now says so plainly. The app also asks the browser for persistent storage once there is something worth keeping, so the record is less likely to be evicted when the device is short of space.

## 1.12.0 (2026-12-08)

* **Badges.** Twelve small things worth noticing — ten different tools used, a calculation between midnight and five, a single tool reached for twenty-five times — with a quiet note in the corner when one turns up and a page of its own at **Badges** in the sidebar. They are kept in this browser like everything else: no account, no server, nothing sent anywhere, and the note can be switched off on that page. A day at the bench is mostly not interesting; this is a small aside, and it changes nothing about what the tools do.

## 1.11.0 (2026-12-08)

* **Protein MW and pI now agree with ExPASy ProtParam.** The pI used an older pKa set and came out a few tenths away from the value ProtParam gives for the same sequence; it now uses the Bjellqvist values ProtParam uses, including the shift each terminus takes depending on its residue. The mass table subtracted the monoisotopic water from average amino-acid masses, which cost about 0.6 Da over a 130-residue protein. Checked against Biopython: mass within 0.004 Da, pI and both extinction coefficients exact.
* **`npm run values`** checks known answers through the real interface — protein mass, pI and extinction coefficients against Biopython, the qPCR Livak calculation and amplification efficiency by hand — and runs on every push. Every expected figure was worked out independently, never read off the tool.

## 1.10.0 (2026-12-08)

* **Every page is now opened in a real browser on every push.** `npm run smoke` loads the home page, all 38 tool pages and the two written pages, and fails if any of them throws, logs an error, fails to fetch a file, shows a broken value, or never finishes rendering. It also checks that the home page lists every tool while downloading none of them. The unit tests cover the arithmetic; this covers the wiring, which is where the faults that reached the site actually came from — put the library load order back the way it was in 1.1.0 and the smoke test fails on the dilution tool, which is how that bug should have been caught.
* The site is verified for Google Search Console.

## 1.9.1 (2026-12-08)

* Search Console's ownership tag can be set in `site.json` (`googleVerification`) and is written into the head of every generated page. Pasted into a page by hand it would be overwritten by the next build.

## 1.9.0 (2026-12-08)

* **The site has an address of its own: https://labkeeper.dpdns.org.** Canonical links, the sitemap, the structured data and the documentation all point there now, so the two hostnames stop competing for the same search results. A request that still arrives at `labkeeper-730.pages.dev` is forwarded; preview deployments keep their own hosts.
* A scheduled check opens a GitHub issue when the domain is within 120 days of expiry, or when it stops answering.

## 1.8.0 (2026-12-08)

* **The visit counter is a proper badge** — a capsule in the iOS manner with an eye, the number in full size, and the word beside it in grey. On a narrow screen it sits above the heading instead of floating over it.
* **The icon backdrop is two offset rows**, the second half a step along from the first, rather than a diagonal scatter. The same band, in the tool's own category colour, now runs along the top of every tool page.
* **Built for a touch screen.** Every field is 16px on a phone or tablet, which is what stops Safari zooming the page in the moment you tap one. Buttons and chips are at least 44px tall, taps answer with a brief shrink instead of a hover state, the grey tap flash is gone, and the layout keeps clear of the notch, the home indicator and the rounded corners in landscape.

## 1.7.1 (2026-12-08)

* The visit counter asks again once if the first request fails (a function waking up from cold can take a moment), never sends more than one increment per session whatever happens to local storage, and bypasses the HTTP cache.

## 1.7.0 (2026-12-08)

* **Tables are a spreadsheet now, not a wall of text.** Every tool that takes a matrix — DE analysis, heatmap, PCA, bar plot, standard curve, dose-response — shows a grid with a header row, numbered rows and right-aligned numbers, instead of a monospace blob in a text box. Cells are editable, Tab and Enter move between them, columns and rows can be added or removed, and **a block pasted from Excel fills the cells it needs** rather than landing as one lump of text. Pasting into the corner replaces the whole table. A matrix too large to edit (past about 4000 cells) is shown as a preview of the first 60 rows and kept whole underneath, so a 20 000-gene matrix still loads.

## 1.6.0 (2026-12-08)

* **A visit counter on the home page**, top right, in small grey type. It is one integer on this site's own Cloudflare endpoint — no cookie, no identifier, no record of which tools anyone opened — and a visit counts once a day per browser. Until the KV namespace is bound the endpoint answers 204 and the number simply does not appear. The privacy page now describes it.

## 1.5.0 (2026-12-08)

* **Fixed: the dilution tool could not calculate anything.** The libraries were loaded in alphabetical order, which put `solutions.js` ahead of `units.js` — the one it reads as it loads. It captured nothing, and every dilution ended in "Cannot read properties of undefined" instead of an answer. Load order is now part of the build, and a test loads the libraries exactly as a page does and runs a dilution through them, so this cannot come back quietly. Introduced in 1.1.0.
* **Timer chips are an even grid, in colour.** Every chip is the same width and the two rows line up. Each step carries one of the iOS system colours — a quiet tint at rest, the full colour when chosen — and the time chips take the colour of the chosen step, so "Incubate" and "30 min" read as one thing. The resting text uses a darker step of each colour so even the pale ones stay legible, in both light and dark.
* **A backdrop for the home page**, made from the tools' own icons with their tiles stripped off, scattered and faded behind the heading.

## 1.4.2 (2026-12-08)

* **Bench timers: pick a step, pick a time.** The shortcuts used to be fixed pairs — "Wash 5:00", "Incubate 30:00" — so a ten-minute wash meant typing it out. They are now two rows that combine: eight steps and eight times, 64 combinations in two taps. The Start button spells out what it will start ("Start Wash 10:00"), and the choice stays selected afterwards, so a second wash is one more tap. Every option stays visible on a phone instead of scrolling off the edge.

## 1.4.1 (2026-12-08)

* **Fixed: printed freezer box sheets did not fill the page.** Cells had a fixed height but a width of one ninth of the page, so a 9 × 9 box came out as flat rectangles filling only the top half of a Letter sheet. Cells are now sized from the paper: they fill the width, and the height too wherever that keeps them close to square, so the sheet looks like the box on the bench and leaves room to write in. Row letters and column numbers run along the edges, the position label sits faint in the corner of each cell, and a box wider than it is tall (12 × 8) prints landscape. Each box is one page, with no blank page after the last one.

## 1.4.0 (2026-12-07)

Six new tools, and the statistics and drawing libraries behind them.

**Figures**

* **Bar & dot plot** — mean ± SD, SEM or 95% CI with every data point shown, as bars, dots or a box plot. Welch's or Student's t test, the Mann-Whitney U test, or one-way ANOVA with every pair compared and corrected by the Holm method, drawn as significance brackets.
* **Standard curve** — fit standards as a straight line or a four-parameter curve, read unknowns off it with their dilution applied, and see which ones fall outside the standards.
* **Dose-response & IC50** — four-parameter logistic fit on a log dose axis, several compounds at once, IC50/EC50 with a 95% confidence interval from the fit, and plateaus that can be held at a known value.
* **Sample size & power** — how many per group, or the power of the n you have, for two means or two proportions, with the power curve and a sentence you can paste into a protocol.

Figures are plain SVG with no stylesheet, so a downloaded file opens in Illustrator or Inkscape exactly as it looks here; PNG export is 300 dpi. Title, axis labels, colours, font, text size and figure size are all adjustable, and the settings are remembered per tool.

**Bench**

* **Primer dimer & hairpin** — slides a primer pair against each other in every register, scores the runs with nearest-neighbour free energies, and says whether the structure sits at a 3' end, where the polymerase can extend it.
* **Doubling time & passage** — doubling time and population doublings from two counts, then what to seed today for the cells you need on a given day.

**Under the hood**

* New `js/lib/stats.js` (t tests, Mann-Whitney, ANOVA, Holm, regression, 4PL fitting, noncentral t) and `js/lib/plot.js` (scales, axes, error bars, brackets, export). Both are checked against SciPy 1.18 in the test suite, which is now 59 tests.
* Power uses the noncentral t distribution rather than the normal approximation, which understates power by several percentage points at the sample sizes an animal study actually uses.
* These two libraries and the figure controls load only with the tools that need them, so pages that do not draw figures are no larger than before.

## 1.3.1 (2026-12-07)

* **Fixed: the tool list could come up empty right after a release.** Scripts were cached under a plain name, so a browser that had the previous release stored could hand a newly fetched page the *old* JavaScript — which knows nothing of the new tool manifest, and listed nothing. Every script and stylesheet is now requested at a URL carrying the build's fingerprint, so the two halves of the app can no longer come from different releases, and the offline cache matches those exact URLs. As a last resort the app notices an empty list, clears its caches and reloads once.
* **A shorter home page.** The opening line is one sentence instead of three, the star tip is four words, and the background article at the foot of each page is folded into a single line on a phone (open on a wide screen) — the text stays in the page for search engines either way. Headings, category descriptions and spacing are tuned for a narrow screen.

## 1.3.0 (2026-12-07)

* **Tools load only when you open them.** The home page listed 32 tools and downloaded all of them; now it downloads none. A tool's code arrives when you open it (or as soon as you point at its card), so the first page is a fraction of the size — 14 script files instead of 45. A tool's own page still loads it up front, and the offline cache still holds everything.
* **Privacy page rewritten to match what the site actually does.** It now states exactly what is kept in your browser (favorites, last inputs, lab management records), what happens to a `.labkeeper.json` file you save, what the offline cache holds, and what Google AdSense does — including the consent asked for in the EEA, UK and Switzerland.
* **About and Privacy look like the rest of the site**: same typography, same dark mode, same header and footer. They are generated from `seo/about.html` and `seo/privacy.html` by the build script.

## 1.2.0 (2026-12-07)

* **A drawn icon for every tool.** The two-letter tiles are replaced by a set of 32 line icons drawn on one 24 × 24 grid with the same stroke weight and rounded ends, so the whole app reads as one family: a balance for molarity, a thermometer for primer Tm, scissors for a restriction digest, a rotor for the centrifuge, a freezer box with a lid, a stopwatch for the timers.
* **Fixed advertising slots** below the tool cards on the home page and below the results on a tool page — never inside a tool, so nothing moves while you work. Slot IDs live in `site.json`; with none set, nothing is rendered.
* The site is published from Cloudflare Pages only.

## 1.1.0 (2026-12-07)

**Six lab management tools** — these keep records, so they store data on your own computer: every change is saved in your browser, and you can open and save a `.labkeeper.json` file (put it on a shared drive to work from one copy as a lab).

* **Plate layout** — design a 96- or 384-well plate by dragging, auto-number replicates, export CSV, a plate-shaped table for Excel, or a PNG.
* **Freezer box map** — map every position of your freezer and nitrogen boxes, search across all boxes, print box sheets.
* **Tube labels & QR** — numbered cryovial and tube labels with QR codes, laid out for standard label sheets.
* **Reagent inventory** — reagents and supplies with locations, with low-stock and expiry warnings, CSV import/export and an order list.
* **Equipment schedule** — calibration and service dates, what is overdue, and an `.ics` export for your calendar.
* **Bench timers** — several named countdowns at once; they survive a reload.

**Site**

* Tools are grouped into seven clearer categories, with a collapsible sidebar and counts.
* **Favorites** (★) pin tools to the top of the sidebar and the home page; recently used tools appear on the home page.
* Each tool **remembers your last inputs**, and **Copy link** shares a tool with those inputs filled in.
* Every tool page has Favorite, Copy link, Reset and Print; print styles show just the tool and its results.
* `Ctrl`/`⌘` + `K` or `/` jumps to search; `Enter` opens the first match.
* **Installable and offline**: install LabKeeper as an app from Chrome or Edge, or Add to Home Screen on iPhone and iPad.

**Fixes and accuracy**

* Demo sequences now appear in the tools that use a text area (protein MW & pI, CRISPR, codon optimizer and others) — they previously opened blank.
* **DE analysis** states plainly that it is for quick exploration and that DESeq2 or edgeR should be used for published results, and documents exactly what it does and does not do.
* Every tool page now has its own title, description, article and structured data, instead of 26 identical copies.
* QR encoding, plate layouts, box maps, inventory status, label series and maintenance schedules are covered by automated tests (32 in total); the QR output is checked against a real scanner.

## 1.0.0 (2026-12-07)
First release: eight calculators (molarity, dilution, serial dilution, primer & oligo, DNA & RNA quantity, PCR master mix, cell count & seeding, centrifuge speed), search, light and dark themes, mobile layout, automated tests.
