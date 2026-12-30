const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

// The sticky Result card scrolls over the docked Methodology/FAQ accordions. Their transformed
// summary chevrons painted above the card (stray ">" marks) until the card got its own z-index.
const css = fs.readFileSync(path.join(__dirname, "..", "css", "app.css"), "utf8");

test("sticky result card stacks above the bench-cards accordions", () => {
  const card = css.match(/^\.result-card \{[^}]*\}/m);
  assert.ok(card && /position: sticky/.test(card[0]) && /z-index: 2/.test(card[0]));
  const cards = css.match(/^\.bench-cards \{[^}]*\}/m);
  assert.ok(cards && /position: relative/.test(cards[0]) && /z-index: 0/.test(cards[0]));
});
