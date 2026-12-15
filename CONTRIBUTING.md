# Contributing to Xook

Thanks for helping make everyday lab work easier!

## Suggest a tool or report a problem

Open an [issue](https://github.com/HIUWAHWONG/Xook/issues). For a wrong result, please give the inputs you used, the result Xook showed and the result you expected (with its source, e.g. a kit manual or paper).

## Add a tool

A tool is one JavaScript file. No build step, no frameworks.

1. **Put the math in `js/lib/`** as plain functions with no page code, so it can be tested. Reuse what is there (`units.js` has unit tables and number formatting).
2. **Add tests** for those functions in `tests/` (`node:test`). Include at least one worked example from a trusted source.
3. **Create `js/tools/<your-tool>.js`** from this template:

```js
(function (LK) {
  "use strict";
  const { h, numberField, layout, compute } = LK.ui;
  const U = LK.units;

  LK.registerTool({
    id: "my-tool",                 // used in the address: #/my-tool
    title: "My tool",
    symbol: "Mt",                  // two letters for the tile
    category: "Solutions",         // Solutions, Molecular biology, Cell culture, Equipment, or a new one
    summary: "One sentence that says what it does.",
    keywords: "words people may search for",
    render(root) {
      const a = numberField({ label: "Input A", value: "1", units: U.VOLUME, unit: "mL", onChange: () => run() });
      const result = layout(root, { inputs: [a.el], method: "<p>The formula, written out.</p>" });
      function run() {
        compute(result, () => {
          if (isNaN(a.value())) return { empty: "Enter input A." };
          return { primary: { label: "Answer", value: U.best(a.base(), U.VOLUME).text }, rows: [["Detail", "…"]] };
        });
      }
      run();
    },
  });
})(window.LK);
```

4. **Draw an icon** for it in `js/icons.js`: one entry keyed by the tool id, on a 24 × 24 grid, `currentColor` strokes only (the file sets the stroke width, caps and joins for the whole set). Without one the two-letter `symbol` is used instead.
5. **Run `npm run build`.** It picks up the new file automatically and regenerates the tool manifest, `index.html`, the per-tool pages, the About and Privacy pages, the sitemap and the offline cache. Tools are loaded on demand, so the file name must match the tool `id`. Commit those generated files too; CI checks they are up to date.
6. Optionally add an explanation and FAQ for the tool's page in `seo/tools.json`.
7. Run `npm test`, open `index.html` in a browser and try the tool, then open a pull request.

## Announce it: the home page update capsule

Every new or substantially upgraded major feature must be announced the same way:

1. Add a `- ` bullet at the **top** of `CHANGELOG.md` with a direct link to the tool, `#/<tool-id>`:
   `- [My tool](#/my-tool) does one thing, in one sentence.` Write `&amp;`, `&#39;` and other entities as HTML.
2. Run `npm run build && npm test`.

The build copies the newest eight linked bullets into `js/version.js` (`LK.updates`), and the home page capsule cycles through them. Older `* ` bullets are ignored, and `js/version.js` is generated, so do not edit it by hand.

### Tools that store records

If your tool keeps data (a list, a map, a schedule), use the shared store so it behaves like the others:

```js
const store = LK.store("my-tool", { items: [] });   // saved in this browser
root.appendChild(LK.data.dataBar(store, {}));        // Open file / Save / Save as
store.data.items.push(...); store.touch();           // after every change
```

`LK.data` also has `download`, `toCSV`, `parseCSV` and `savePNG`. Set `remember: false` on a tool that manages its own data, so the shell does not also save its fields.

## Style

- Results update as you type; no "Calculate" button.
- Show the formula in `method` ("How it's calculated").
- Plain English labels, units next to every number, and helpful error messages instead of `NaN`.

## Code of conduct

Be kind and constructive. Harassment or disrespectful behaviour is not tolerated.

## The smoke test

`npm test` checks the calculations. `npm run smoke` opens every generated page in a real browser
and fails if one of them throws, shows an error, or never finishes rendering — the wiring faults
the unit tests cannot see. It needs Playwright once:

```
npm install
npx playwright install chromium
npm run build && npm run smoke
```

CI runs both on every push.
