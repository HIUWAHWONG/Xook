# Xook: working rules for Claude Code

Xook is a zero-dependency, vanilla JS + SVG static lab calculator site.

## Code rules

- Never use `innerHTML +=`. Build nodes with `LK.ui.h` or `textContent`.
- Use HTML entities (`&times;`, `&minus;`, `&deg;C`, `&micro;L`, `<sup>`, `<sub>`) instead of raw Unicode superscripts or unescaped `&`.
- Every code comment is in English.
- In `tests/edges.mjs`, locate form inputs by label text, never by positional index.
- `title` and `description` in `seo/*.json` use a plain `&` (the build escapes them with `esc()`); `guide` HTML uses entities.

## Delivery rule: announce every major feature in the home page update capsule

Whenever you add or substantially upgrade a major feature:

1. Add a `- ` bullet at the **top** of `CHANGELOG.md` (under the newest version heading, or a new one) that carries a direct link to the tool, `#/<tool-id>`, for example
   `- [Multi-gene qPCR plate analyzer](#/qpcr-plate) takes a raw Ct table and reports fold changes.`
   Use HTML entities inside the bullet (`&amp;`, `&#39;`). Use `#/log` only for the Bench Log drawer.
2. Run `npm run build && npm test` and make sure there are 0 errors.

`npm run build` reads the newest 8 linked `- ` bullets and writes them to `js/version.js` as `LK.updates`, which feeds the cycling capsule on the home page. Do not edit `js/version.js` by hand. Older `* ` bullets are prose and never reach the capsule.

`LK.version` in `js/version.js` is the release number from `package.json`. The capsule keys its dismissal (`seenVersion`) on the newest changelog heading instead, so a new `## x.y.z` heading with a linked bullet wakes it again for everyone who closed it.
