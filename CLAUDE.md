# CLAUDE.md: Xook Engineering, Design & Scientific Integrity Constitution

This file is the permanent, authoritative rulebook for every task in this repository. Xook is a zero-dependency, vanilla JS + SVG static lab calculator site. Apply every rule below without being reminded.

## 1. Core Identity & Scientific Rigor

- **Mission**: Built for the pace, precision, and future of modern bench science: relieving cognitive load during high-throughput wet-lab work while structuring liquid-handling semantics and error-controlled I/O for open laboratory automation.
- **Zero-PII & 100% browser-local**: All sequences, `.fcs` / `.ab1` files, calculations, presets, and `Bench Sheet` data stay strictly in the user's browser (`localStorage` / memory). Never add accounts, server uploads, or tracking cookies.
- **Mathematical & unit precision guard**: Never use rough approximations where exact peer-reviewed formulas exist (for example SantaLucia 1998, MIQE, Henderson&ndash;Hasselbalch, Spidlen et al. 2021, Parks et al. 2006, Maecker & Trotter 2006, Nguyen et al. 2013). Always validate unit scaling (`µL`/`mL`, `nM`/`µM`, `rpm`/`× g`) with deterministic unit tests, display explicit methodological boundaries, and retain `For Research Use Only (RUO)` notices. Never fabricate DOIs or citations.
- **Strict zero-trademark policy**: Never use third-party commercial software or hardware brand names in UI labels, buttons, export headers, or code comments (for example use `Grouped export` instead of graphing software brand names; use `biexponential` instead of "Logicle" in UI controls, keeping "Logicle" strictly verbatim inside the Parks et al. 2006 reference title only). This file is the one exempt file in the repository-wide scan in `tests/fcs-parser.test.js`; do not copy the forbidden names anywhere else.

## 2. Anti-Bloat & Feature Creep Discipline

- **Resist feature creep**: Prioritize depth, speed, and zero-bug reliability in core wet-lab tools over adding sprawling new modules. When a requested addition risks UI clutter or fragile complexity, proactively propose the simplest, highest-leverage implementation first.
- **No lab gimmicks**: Do not add noisy voice-recognition commands, audio metronomes, or speculative hardware widgets that fail or cause embarrassment in shared wet labs. Keep bench tools silent, tactile, and lag-free.
- **Suite-only heavy widgets**: Heavy multi-row interactive viewers and annotators (sequence rulers, `+ Annotate selection` / `Auto-tags` toolbars, `Raw | 3-mer | 10-mer` switchers) belong exclusively in flagship multi-step suites (`Plasmid & Cloning Suite`, the FCS flow cytometry analyzer, `Bench Mode`), never in lightweight single-purpose calculators. The one exception is the compact sgRNA track in the CRISPR sgRNA finder (`XK.seq.statusEl({ track: true })`). Simple sequence inputs get one header row only: title and live count on the left, `Clear`, `Paste` and `Import file` on the right.
- **Single-responsibility UI**: Never add duplicate controls for the same action (for example the floating `Timer` uses a single context-aware close/collapse icon; tool headers use a compact `?` help icon rather than wide tour buttons).

## 3. Obsessive-Grade Minimalist Scientific Aesthetic

- **Visual language**: Model UI restraint after Linear / Claude Settings: warm off-white left sidebar (`#F9F8F6`), pure white main workspace (`#FFFFFF`), `1px solid #E5E7EB` hairline borders, consistent radii (`10px` cards, `6px` inputs/buttons, `999px` pills), and flat architectural elevation (no heavy drop shadows).
- **Full-width segmented controls**: Every segmented control, toggle bar and button group inside `.inputs-panel` (`.inputs`, `.fig-side`) spans the full panel width as equal `1fr` columns (`display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr)`), with centred segment text, `min-height: 36px`, and identical left and right edges as the neighbouring fields. Preset chip rows and option button groups (`.wb-pills`: overage, reaction volume, polymerase preset and the like) follow the same rule: equal-width `1fr` grid columns with `8px` gaps, centred text and `36px` minimum height, flush with the input edges. Never leave a half-width control with trailing whitespace.
- **Paired input rows**: Side-by-side input rows inside `.inputs-panel` (`.row-2`, `.row-3`) use `align-items: start` with a uniform label line-height and `6px` label margin, so helper text beneath one input never pushes its box up relative to its neighbour; they stack below `480px`. Label and input rows are shared through subgrid, so both `<input>` boxes keep identical tops (`Math.abs(inputA.top - inputB.top) <= 1`) even when one label wraps to two lines.
- **Tabular precision**: Enforce `font-variant-numeric: tabular-nums` on all numeric inputs, outputs, timers, and reagent tables.
- **No input stretching**: Use `align-items: start` on two-column tool grids (`>= 900px`) with `position: sticky; top: 16px;` and `display: flex; flex-direction: column; gap: 12px; height: auto;` inside `.inputs-panel` forms so input fields never stretch vertically. Controls column 360&ndash;400px, results `minmax(0, 1fr)`. Place reminders and 600+ word guides full-width (`grid-column: 1 / -1`) below the workbench. Visualization tools keep the primary canvas above the fold (top under 500px at 1440&times;900) and update live, with no manual Redraw/Calculate click.
- **No cryptic glyphs in form labels**: Never put crosshair/target glyphs (such as a target icon or `\u2316`) or other ambiguous icons next to field labels. The active unknown of an inverse solver shows a horizontal `Solve for` text pill (`#EFF6FF` / `#1D4ED8` / `#BFDBFE`, `999px` radius, 11px); inactive variables show a quiet `Solve` text only on hover or focus (`js/components/equation-lock.js`).
- **Editorial restraint**: Do not clutter prose with boxed inline buttons. Clickable inline durations (`.inline-timer-trigger`) use a clean `1px dotted #9CA3AF` underline with subtle `:active` tap feedback.

## 4. iPad & Multi-Viewport Ergonomics

- **Breakpoints**: Collapse the left sidebar into a drawer below `1080px` (`max-width: 1079px`) so iPad Landscape (`1024px`) gets full width; stack two-column workbenches into 1 column below `900px` (`max-width: 899px`, iPad Portrait & mobile).
- **Zero overflow & overlap**: All form controls and step cards must use `min-width: 0; max-width: 100%; box-sizing: border-box;` and wrap cleanly at `768px` width. No horizontal overflow and no overlapping top-right buttons at 360&ndash;480px.

## 5. Unified Wet-Lab Workflow (`Bench Sheet` -> `Bench Mode HUD` -> `Bench Log`)

- **Stage 1, `Bench Sheet`**: Plan & scale protocols (`Sample Count N`, `+10% Overage`, `< 1.0 µL` accuracy guardrails, structured automation-ready JSON).
- **Stage 2, `Bench Mode HUD`**: Full-screen distraction-free execution. Strip sidebar, ads, and guides; spotlight the active step with oversized `28px–36px` volumes, `Screen Awake`, a sun/moon anti-glare theme toggle (monochrome SVG icons, never emoji), tap-to-strike reagent strips with a subtle Web Audio chime, a multi-tube tap counter (`[1]..[N]`), and inline timers auto-converting to `+MM:SS over` overtime.
- **Stage 3, `Bench Log`**: One-click archive of completed runs and actual adjusted volumes for ELN export.

## 6. Periodic Refactoring, State Hygiene & Verification Gate

- **English-only code & comments**: Keep all code, identifiers, commit messages, and comments strictly in English.
- **Periodic refactoring & deduplication**: Never layer quick CSS `!important` overrides or duplicate JS helpers on top of legacy code. Whenever modifying `css/app.css`, `js/ui.js`, or `js/lib/`, actively consolidate duplicate selectors, prune dead code and unused listeners, and extract oversized blocks into clean, single-purpose files. Xook is script-global (`XK.*`, lazy libs declared in `scripts/build-pages.mjs` and `js/app.js`, no bundler): use that pattern, not ES `import`/`export`.
- **State isolation & backward-safe storage**: Clean up `window`/`document` listeners, `WakeLock` sentinels, and active `setInterval` timers on view transitions. Guard all `localStorage` reads with safe JSON parsing and schema defaults so updates never break existing user presets or `Bench Sheet` data.
- **SEO & cache sync**: Keep `js/tools-manifest.js`, static `600+` word guides, `sitemap.xml`, `llms.txt`, and `sw.js` cache versioning synchronized on every build (`npm run build` does this; never edit generated files by hand).
- **Mandatory pre-completion checks**: Before finishing any task, run `npm run build`, `npm test` and `npm run smoke`, plus the Playwright layout audit (`tests/layout-audit.mjs`), verifying zero console errors, zero horizontal overflow (`scrollWidth <= innerWidth`), and zero overlapping bounding boxes at `1280x800`, `1024x768`, and `768x1024`. Delete any temporary audit scripts afterward.

## 7. Code rules

- Never use `innerHTML +=`. Build nodes with `XK.ui.h` or `textContent`.
- Use HTML entities (`&times;`, `&minus;`, `&deg;C`, `&micro;L`, `<sup>`, `<sub>`) instead of raw Unicode superscripts or unescaped `&`.
- In `tests/edges.mjs`, locate form inputs by label text, never by positional index.
- `title` and `description` in `seo/*.json` use a plain `&` (the build escapes them with `esc()`); `guide` HTML uses entities.
- No emoji in UI or icons: use monochrome 14&ndash;16px inline SVGs (`stroke="currentColor"`).

## Consolidated layout & component rules (single source, 2026-12-30)

These rules fold together the piecemeal UI requests of 2026-12-29/30. Where an older line elsewhere in this file or an older request disagrees, this section wins (for example step indicators are square checkboxes, never round dots). `tests/layout-audit.mjs` checks the measurable ones at 1440x900, 1024x768, 768x1024 and 375/390/430 phones.

1. **Paired inputs share a baseline.** Side-by-side fields align both their labels and their `<input>` boxes: `Math.abs(inputA.top - inputB.top) <= 1`, whatever the label wrapping (`Dead cells counted (optional)`) or helper caption (`1 if you plated it neat`). Each field is a flex column; the label has a consistent `min-height`, the input sits at the bottom of the label block, and captions go below the box. Rows use `align-items: start`; never bottom-align a row so that one column floats above an empty void (`Target pH` above `Volume` presets).
2. **Preset chip rows are flush and equal.** Preset pills (`QUICK SPINS`, `OVERAGE`, `REACTION VOLUME`, `10 mL | 50 mL | 100 mL | 500 mL | 1 L`) and segmented controls (`Raw | 3-mer | 10-mer`) span 100% of the field width as `display: grid; grid-template-columns: repeat(auto-fit, minmax(0, 1fr)); gap: 6-8px;`. A five-chip volume row is one row (`repeat(5, minmax(0, 1fr))`), never a lone chip on a second line.
3. **Step checklists.** The shared `0 of N added` checklist uses fixed `18px x 18px` square boxes (`flex-shrink: 0`, `1.5px solid #CBD5E1`, `4px` radius), filled `#2563EB` with a white check when done, strikethrough and `#64748B` text on the row, whole row clickable (`cursor: pointer; padding: 8px 10px; border-radius: 6px`, `#F8FAFC` hover), a `Tap steps to check off` micro-hint, and a counter that turns emerald `#059669` at `N of N`. Never an oval or a stretched circle.
4. **One result footer.** A result card has one wrapping primary action row (`+ Bench Sheet`, `+ Save Tube`, `+ Log`, `Copy for Lab Notebook`, `Print Label`, `Save Preset`) with `flex-wrap: wrap; gap: 8px; max-width: 100%`. No stray `>` glyphs, no duplicate `Copy result / Save Tube / Share link` row, no dismissible "Running a multi-step experiment" banner. Right-aligned values keep at least `16px` of right padding and never touch the card border.
5. **Header bar.** The top-right bar carries only the utility pills (`Favorite`, `Share` (copies result and a reopening link), `Load Sample`, `Bench Sheet`, `Timer`, `Tubes`, `Bench Log`, `History`, `Support`). The legacy `Copy Result & Link`, `Reset`, `Print` and `Embed` buttons do not appear there, and the bar never scrolls horizontally.
6. **Two-column workbenches.** Inputs live in the left `.inputs-panel` and results (including the `RESULT` quantification card under the figure) in the right `.results-panel`; neither column may leave a void taller than 120px. On tall-input tools the results column is the sticky one (`position: sticky; top: 72px; max-height: calc(100vh - 88px); overflow-y: auto`) and ancestors keep `overflow: visible`. Side panels such as an inspector use `minmax(240px, 280px)`, the main column `minmax(0, 1fr)`, `min-width: 0; width: 100%; box-sizing: border-box` on every field, and stack below the grid under `900px`.
7. **Focus rings and grids.** A selected or `:focus-visible` cell/well gets `position: relative; z-index: 2`, and its grid container has `padding: 3px` so edge cells are never clipped.
8. **File entry.** Native `Choose File` inputs never show; use `XK.ui.dropzone` (centered dashed `#CBD5E1` panel on `#F8FAFC`, primary `#2563EB` button). Sequence boxes carry an `Import file` button on the label row, right-aligned flush with the textarea. Chart export rows wrap.
9. **Canvases and diagrams.** Canvas plots scale by `devicePixelRatio`, fit the container width (no right-edge clipping) and use `13-13.5px` monospace for sequence text. Inline schematic SVGs sit in `#F8FAFC` frames (`1px solid #E2E8F0`), palette `#2563EB #0D9488 #D97706 #334155`, `11-12px` labels. `In Suite` sub-pages show the primary launch card (`Open in Full Workbench`) directly under the header, before the static guide.
10. **Code listings.** Exported Python is highlighted without a dependency: comments `#15803D`, strings `#B45309`, keywords `#1D4ED8`, numbers `#0F766E`, with a top-right `Copy code` button.
11. **Suite-only heavy widgets.** Heavy multi-row interactive viewers and annotators (sequence ruler with `Start`/`Stop` pills, `+ Annotate selection`, `Auto-tags`, `Raw | 3-mer | 10-mer` switcher, stacked feature tracks) belong only in flagship multi-step suites (`Plasmid & Cloning Suite`, `FCS flow cytometry analyzer`, `Bench Mode`), never in lightweight single-purpose sequence utilities (`DNA / RNA Converter`, reverse complement, translate, GC content, Oligo Tm). `CRISPR sgRNA finder` shows only the Top 3 ranked guides (`#1`-`#3`) plus the selected candidate on a numbered ruler; a badge click selects its table row and highlights the span in the raw textarea. This overrides the earlier roll-out of the sequence track to every sequence tool.
12. **Sequence box header.** A sequence field has one header row (`display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap`): title and live `bp | GC%` counter on the left, `Clear`, `Paste` and `Import file` together on the right, never a second row for `Import file`.
13. **Measured at every width.** Zero horizontal overflow, no overlapping siblings, no control past its card edge, no field squeezed below a usable width, at all six audit viewports. WebKit (iOS Safari) cannot be installed in the build sandbox, so Safari-specific rendering is verified by hand on a device.

## Scope & Limitations for model-based tools

Any tool that rests on a model estimate, an approximation or a simplifying assumption (kinetic fits, spillover estimates, Sanger deconvolution, thermodynamic predictions and the like) must state its scope and limits in one short, restrained line, either in the result area or in the "How it's calculated" fold. Say where it stops being valid (for example, needs calibration against a measured control; not suited to large insertions). Keep the interface minimal: one line, no warning banners, but never present an estimate as a measurement.

## Delivery rule: announce every major feature in the home page update capsule

Whenever you add or substantially upgrade a major feature:

1. Add a `- ` bullet at the **top** of `CHANGELOG.md` (under the newest version heading, or a new one) that carries a direct link to the tool, `#/<tool-id>`, for example
   `- [Multi-gene qPCR plate analyzer](#/qpcr-plate) takes a raw Ct table and reports fold changes.`
   Use HTML entities inside the bullet (`&amp;`, `&#39;`). Use `#/log` only for the Bench Log drawer.
2. Run `npm run build && npm test` and make sure there are 0 errors.

`npm run build` reads the newest 8 linked `- ` bullets and writes them to `js/version.js` as `XK.updates`, which feeds the cycling capsule on the home page. Do not edit `js/version.js` by hand. Older `* ` bullets are prose and never reach the capsule.

`XK.version` in `js/version.js` is generated from `package.json`, and `package.json` must carry the same number as the newest `## x.y.z` heading of `CHANGELOG.md` (a test checks it). When you add a new heading, bump `package.json` (and the two version fields at the top of `package-lock.json`) with it. The capsule keys its dismissal (`seenVersion`) on that newest heading, so a new heading with a linked bullet wakes it again for everyone who closed it.

## Multi-column data input: XK.dataTable

Any tool that takes a table of several columns declares a **column schema** and uses `XK.dataTable` (`js/lib/datatable.js`, lazy lib `datatable`, listed in `needs` after `grid`) instead of a bare textarea or `XK.grid`:

- `columns: [{ key, label, type: "text" | "number" | "ratio", placeholder, required, aliases, allow, example }]`. `aliases` are the other header names a pasted export may use (matched ignoring case and punctuation); `allow` is a regexp of words that are valid in a numeric column (for example `Undetermined`); `example` is two values for the template. `allowDynamicColumns: true` adds sample columns after the leading `columns` (`dynamicLabel`, `dynamicName`, `minDynamic`, `addLabel`, `dynamicExample`); a barplot-style tool passes `columns: []`.
- The component gives a Visual Grid and a Paste CSV/TSV view over one text, a Template (.csv) download (header plus two example rows) and .csv/.tsv/.txt import by file or drop. More than 40 data rows opens the paste view. `onChange` fires on every edit and on `load()` (the Share link restores through it); `value` reads and writes the text without firing, like `XK.grid`.
- The text is the one source of truth and is only rewritten (as TSV) when a cell is edited in the grid. A table that is not a plain table of the contract, such as an instrument export with metadata lines, is shown read-only and used exactly as pasted, so a tool's own vendor-format detection keeps working. Never make the grid the only way in.
- Do not reach for the grid's header or cell internals from a tool; use the schema. Types are checked for display only (an outlined cell); the tool's parser stays the authority on what it computes.
- Wired: enrichment-plot, qpcr-plate, barplot, heatmap, de-analysis, liquid-handler. Tests: `tests/datatable.test.js` (pure functions) and the `datatable` block in `tests/edges.mjs`.

## Share link and Copy Methods

- Every tool gets the header **Share** button for free: `js/app.js` packs the form fields (keyed by label) and every `XK.grid` table into `#/<tool-id>?s=<base64url UTF-8 JSON>` (`js/lib/share.js`), skips file inputs and values over `XK.share.MAX_VALUE`, and restores them on load with one calculation and a &ldquo;Loaded shared parameters&rdquo; bar. An `XK.dataTable` registers itself in the same `XK.grid.live` list (its `value` is the text, its `load()` restores it), and its own textarea carries `data-no-remember` so the table is not packed twice. A tool that keeps data outside form fields and `XK.grid` must still keep its inputs in real fields, or the link will not carry them.
- High-level analysis and plotting tools offer a restrained **Copy Methods** button through `XK.methodsCite` (`js/lib/methods-cite.js`): `XK.methodsCite.row()` for figure tools, or `methods: () => text` in a `compute()` result. Build the text with `XK.methodsCite.build((cite) => [...])` from the settings on screen at click time.
- Honesty rules: describe only the test, fit or normalisation that tool's code applies (check the code, not the tool's name); cite only references in `XK.methodsCite.REFS`, and add a new one only after checking it against the publication; say plainly where a method is simplified (for example crispr-edit is a simplified decomposition, not a validated pipeline) and use square brackets for facts Xook cannot know (such as the enrichment software). The software is cited as Xook (xook.uk), the site URL in `site.json`.
- Currently wired: fcs-viewer, barplot, doseresponse, qpcr-plate, qpcr, de-analysis, heatmap, enrichment-plot, blot-composer, crispr-edit, oligo, liquid-handler. Add it to any new analysis tool that reports a test, fit or normalisation.

## Ecosystem rules for new tools

1. Keep a tool `title` to 3&ndash;5 English words; put synonyms and instrument or kit model names in `keywords`.
2. Wire a new tool into the shared plumbing where it applies: `XK.sendTo` / `XK.consumePipe` (`js/lib/pipe.js`) for handing results to other tools, `XK.formulaBar` (the `+ Log` button) for logging a calculation, and `XK.benchAlerts` for warnings.
3. Every new or substantially upgraded tool needs the linked `- ` bullet at the top of `CHANGELOG.md` described above. That one line also drives the sidebar new/updated dot: `npm run build` writes the `#/<tool-id>` links of the newest two versions to `XK.recentTools`, and the dot disappears per tool once it is opened. Nothing else is maintained by hand.

## Naming

The global namespace is `XK` (it was `LK`, from LabKeeper). Browser storage keys use `xk.` and `xk-`; `js/lib/legacy-keys.js` copies old `lk.`/`lk-` keys once so returning visitors keep their data. Never reintroduce `LK`.

## File inputs: XK.ui.dropzone only

Never ship an unstyled native `<input type="file">` (the browser-default `Choose File | No file chosen` widget). Every file entry point uses `XK.ui.dropzone` (`js/ui.js`, CSS `.file-dropzone` at the end of `css/app.css`): a centered dashed panel (`1.5px dashed #CBD5E1`, `10px` radius, hover and dragover `#EFF6FF` / `#2563EB`) with a primary blue button (`#2563EB`, white text, `6px` radius, `8px 16px`, e.g. `Select .ab1 file`) and a filename status line. The native input stays visually hidden but focusable (`:focus-within` ring), drag-and-drop works, and `tests/file-dropzone.test.js` fails on any visible native file input. A compact secondary `.btn` that triggers a hidden input is allowed only inside toolbars where a full dropzone would clutter the layout.

## Further UI standards

1. Dense tables: `padding: 6px 10px`, `0.84rem`, `tabular-nums`, `vertical-align: middle`, `white-space: nowrap` on short labels, units and pills. Flex toolbars and breadcrumbs: `min-width: 0`, `overflow: hidden`, `text-overflow: ellipsis`, plus a `title` tooltip on dynamic names; `flex-shrink: 0` on action badges.
2. Put contextual actions where the user's focus is (local Undo/Redo beside edit actions, inline cell editing, single-vertex drag) with the standard shortcuts Ctrl/Cmd+Z, Ctrl/Cmd+Y and Esc.
3. Result bars: hand-offs on the left (+ Save Tube, + Log, Send to), publication exports on the right (SVG, 300 DPI PNG, vector PDF, CSV). Keep the toggleable xook.uk credit and the Support Xook pill (`XOOK_SUPPORT_URL`, monochrome heart) intact.
4. Ctrl/Cmd+K is handled in the `keydown` capture phase with `preventDefault()` and `stopPropagation()`, so the browser never takes it.
