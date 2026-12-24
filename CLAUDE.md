# Xook: working rules for Claude Code

Xook is a zero-dependency, vanilla JS + SVG static lab calculator site.

## Code rules

- Never use `innerHTML +=`. Build nodes with `XK.ui.h` or `textContent`.
- Use HTML entities (`&times;`, `&minus;`, `&deg;C`, `&micro;L`, `<sup>`, `<sub>`) instead of raw Unicode superscripts or unescaped `&`.
- Every code comment is in English.
- In `tests/edges.mjs`, locate form inputs by label text, never by positional index.
- `title` and `description` in `seo/*.json` use a plain `&` (the build escapes them with `esc()`); `guide` HTML uses entities.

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

## Xook Engineering & UI/UX Non-Negotiable Standards

1. No third-party commercial software trademarks anywhere (code, HTML, comments, tests, UI copy). No emoji in UI or icons: use monochrome 14&ndash;16px inline SVGs (`stroke="currentColor"`). Code comments and commit messages are in English only.
2. Two-column tools at 1024px and wider: controls 360&ndash;400px on the left, `minmax(0, 1fr)` on the right, `align-items: start` (no stretched empty areas). Visualization tools keep the primary canvas above the fold (top under 500px at 1440&times;900) and update live, with no manual Redraw/Calculate click.
3. Dense tables: `padding: 6px 10px`, `0.84rem`, `tabular-nums`, `vertical-align: middle`, `white-space: nowrap` on short labels, units and pills. Flex toolbars and breadcrumbs: `min-width: 0`, `overflow: hidden`, `text-overflow: ellipsis`, plus a `title` tooltip on dynamic names; `flex-shrink: 0` on action badges.
4. Put contextual actions where the user's focus is (local Undo/Redo beside edit actions, inline cell editing, single-vertex drag) with the standard shortcuts Ctrl/Cmd+Z, Ctrl/Cmd+Y and Esc.
5. Result bars: hand-offs on the left (+ Save Tube, + Log, Send to), publication exports on the right (SVG, 300 DPI PNG, vector PDF, CSV). Keep the toggleable xook.uk credit and the Support Xook pill (`XOOK_SUPPORT_URL`, monochrome heart) intact.
6. Ctrl/Cmd+K is handled in the `keydown` capture phase with `preventDefault()` and `stopPropagation()`, so the browser never takes it. No horizontal overflow and no overlapping top-right buttons at 360&ndash;480px.
7. Before merging run `npm run build`, `npm test` and `npm run smoke` (including the layout overlap and viewport checks).
