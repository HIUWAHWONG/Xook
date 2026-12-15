/* The libraries are loaded in the order the generated pages load them, the way a browser does
   (no CommonJS), and then exercised. A library that captures another at load time breaks silently
   if the order is wrong — the page still renders, and every calculation throws. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const scripts = [...index.matchAll(/<script src="(js\/(?:version|lib\/[^"]+))\.js[^"]*"><\/script>/g)].map((m) => m[1] + ".js");

test("the generated page loads the libraries at all", () => {
  assert.ok(scripts.includes("js/lib/units.js"), "units.js is on the page");
  assert.ok(scripts.length >= 5, `found ${scripts.length} library scripts`);
});

test("loaded in page order, as a browser loads them, the libraries work", () => {
  // No `module` in scope, so each file takes its browser branch — including any load-time capture.
  const sandbox = { globalThis: null, console, Math, Date, JSON, Object, Array, String, Number, isFinite, parseFloat, parseInt, Proxy, Error, TypeError, RegExp, Map, Set, Symbol, Uint8Array };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of scripts) vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), sandbox, { filename: f });

  const XK = sandbox.XK;
  assert.ok(XK && XK.units && XK.solutions, "the libraries registered themselves");

  // C1V1 = C2V2: 100 µM stock, 100 µL of 10 µM wanted, so 10 µL of stock and 90 µL of diluent.
  // Volumes come back in the unit they were given in; concentrations come back in mol/L.
  const r = XK.solutions.dilution({ c1: 100, c1Unit: "µM", v1: null, v1Unit: "µL", c2: 10, c2Unit: "µM", v2: 100, v2Unit: "µL" });
  assert.ok(Math.abs(r.v1 - 10) < 1e-9, `10 µL of stock, got ${r.v1}`);
  assert.ok(Math.abs(r.diluent - 90) < 1e-9, `90 µL of diluent, got ${r.diluent}`);
  assert.ok(Math.abs(r.factor - 10) < 1e-9, `a 1:10 dilution, got ${r.factor}`);
  assert.strictEqual(r.solved, "v1", "it solved for the box left empty");
});
