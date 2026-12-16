/* The floating View result / Edit inputs pill: pure state logic in js/lib/figui.js. */
const test = require("node:test");
const assert = require("node:assert");
globalThis.document = { createElementNS: () => ({ setAttribute() {}, appendChild() {} }) };
require("../js/lib/plot.js");
require("../js/ui.js");
require("../js/lib/figui.js");
const { jumpState } = globalThis.XK.figui;

test("jumpState is hidden on desktop and on short pages", () => {
  assert.strictEqual(jumpState({ narrow: false, pageH: 5000, viewH: 800, mainTop: 1500 }), null);
  assert.strictEqual(jumpState({ narrow: true, pageH: 1200, viewH: 800, mainTop: 700 }), null);
  assert.strictEqual(jumpState({ narrow: true, pageH: 1200, viewH: 800, mainTop: 700 }), null);
});

test("jumpState points down at the inputs and up once the result is in view", () => {
  assert.strictEqual(jumpState({ narrow: true, pageH: 3000, viewH: 800, mainTop: 1500 }), "result");
  assert.strictEqual(jumpState({ narrow: true, pageH: 3000, viewH: 800, mainTop: 300 }), "inputs");
  assert.strictEqual(jumpState({ narrow: true, pageH: 3000, viewH: 800, mainTop: -400 }), "inputs");
});
