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

## Share link and Copy Methods

- Every tool gets the header **Share** button for free: `js/app.js` packs the form fields (keyed by label) and every `XK.grid` table into `#/<tool-id>?s=<base64url UTF-8 JSON>` (`js/lib/share.js`), skips file inputs and values over `XK.share.MAX_VALUE`, and restores them on load with one calculation and a &ldquo;Loaded shared parameters&rdquo; bar. A tool that keeps data outside form fields and `XK.grid` must still keep its inputs in real fields, or the link will not carry them.
- High-level analysis and plotting tools offer a restrained **Copy Methods** button through `XK.methodsCite` (`js/lib/methods-cite.js`): `XK.methodsCite.row()` for figure tools, or `methods: () => text` in a `compute()` result. Build the text with `XK.methodsCite.build((cite) => [...])` from the settings on screen at click time.
- Honesty rules: describe only the test, fit or normalisation that tool's code applies (check the code, not the tool's name); cite only references in `XK.methodsCite.REFS`, and add a new one only after checking it against the publication; say plainly where a method is simplified (for example crispr-edit is not TIDE or ICE) and use square brackets for facts Xook cannot know (such as the enrichment software). The software is cited as Xook (xook.uk), the site URL in `site.json`.
- Currently wired: barplot, doseresponse, qpcr-plate, qpcr, de-analysis, heatmap, enrichment-plot, blot-composer, crispr-edit, oligo. Add it to any new analysis tool that reports a test, fit or normalisation.

## Ecosystem rules for new tools

1. Keep a tool `title` to 3&ndash;5 English words; put synonyms and instrument or kit model names in `keywords`.
2. Wire a new tool into the shared plumbing where it applies: `XK.sendTo` / `XK.consumePipe` (`js/lib/pipe.js`) for handing results to other tools, `XK.formulaBar` (the `+ Log` button) for logging a calculation, and `XK.benchAlerts` for warnings.
3. Every new or substantially upgraded tool needs the linked `- ` bullet at the top of `CHANGELOG.md` described above. That one line also drives the sidebar new/updated dot: `npm run build` writes the `#/<tool-id>` links of the newest two versions to `XK.recentTools`, and the dot disappears per tool once it is opened. Nothing else is maintained by hand.

## Naming

The global namespace is `XK` (it was `LK`, from LabKeeper). Browser storage keys use `xk.` and `xk-`; `js/lib/legacy-keys.js` copies old `lk.`/`lk-` keys once so returning visitors keep their data. Never reintroduce `LK`.
