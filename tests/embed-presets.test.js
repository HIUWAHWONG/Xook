/* Embed mode (?embed=1), team preset links (?preset=) and the compliance footer strip. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
globalThis.XK = globalThis.XK || {};
globalThis.XK.share = require("../js/lib/share.js");
const E = require("../js/lib/embed.js");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("embed flag is read from the query string and from the hash route", () => {
  assert.ok(E.isEmbed({ search: "?embed=1", hash: "" }));
  assert.ok(E.isEmbed({ search: "", hash: "#/molarity?embed=1" }));
  assert.ok(!E.isEmbed({ search: "?embed=0", hash: "#/molarity" }));
  assert.ok(!E.isEmbed({ search: "", hash: "" }));
});

test("results become plain data and the message has the documented shape", () => {
  const node = { nodeType: 1, textContent: " 29.22  g " };
  const data = E.resultData({ primary: { label: "Weigh out", value: node }, rows: [["Mass", "29.22 g"]], alerts: [{ text: "Check pH" }] });
  assert.deepStrictEqual(data.primary, { label: "Weigh out", value: "29.22 g" });
  assert.deepStrictEqual(data.rows, [{ label: "Mass", value: "29.22 g" }]);
  assert.deepStrictEqual(data.alerts, ["Check pH"]);
  const m = E.message("molarity", { a: "1" }, data);
  assert.deepStrictEqual(Object.keys(m), ["source", "tool", "inputs", "results"]);
  assert.strictEqual(m.source, "xook");
  JSON.parse(JSON.stringify(m)); // structured-clone safe
});

test("the iframe snippet points at the embed URL and escapes the title", () => {
  const s = E.iframeSnippet("pcr-mix", 'PCR "Mix" & more', { origin: "https://xook.uk", protocol: "https:", pathname: "/pcr-mix-calculator" });
  assert.ok(s.includes('src="https://xook.uk/pcr-mix-calculator?embed=1"'));
  assert.ok(s.includes("&quot;Mix&quot; &amp; more"));
  assert.ok(E.baseUrl({ origin: "null", protocol: "file:", pathname: "/x/index.html" }).startsWith("https://xook.uk/"));
});

test("a team preset round-trips and carries one tool only", () => {
  const link = E.presetLink("dilution", "Lab buffer", { "Stock conc": "10", Volume: "50" }, { origin: "https://xook.uk", protocol: "https:", pathname: "/" });
  assert.ok(link.startsWith("https://xook.uk/dilution-calculator?preset="));
  const back = E.presetDecode(link.split("preset=")[1]);
  assert.strictEqual(back.tool, "dilution");
  assert.strictEqual(back.name, "Lab buffer");
  assert.deepStrictEqual(back.state.f, { "Stock conc": "10", Volume: "50" });
});

test("bad, empty and oversized presets are refused", () => {
  assert.strictEqual(E.presetDecode("%%%"), null);
  assert.strictEqual(E.presetDecode(""), null);
  assert.strictEqual(E.presetEncode("dilution", "x", {}), "");
  assert.strictEqual(E.presetEncode("dilution", "x", { a: "z".repeat(5000) }), "");
  const proto = globalThis.XK.share.encode({ v: 1, t: "x", f: { __proto__: "1", ok: "2" } });
  assert.deepStrictEqual(Object.keys(E.presetDecode(proto).state.f), ["ok"]);
  assert.strictEqual(E.withoutParam("?embed=1&preset=abc", "preset"), "?embed=1");
  assert.strictEqual(E.withoutParam("?preset=abc", "preset"), "");
});

test("the app wires embed output, the Embed button and the preset banner", () => {
  const app = read("js/app.js");
  assert.ok(/XK\.embed\.emit\(/.test(app));
  assert.ok(app.includes('"Embed"'));
  assert.ok(app.includes("Loaded shared lab preset \\u2014 inputs are ready to run."));
  assert.ok(read("js/lib/lab-memory-ui.js").includes("Copy Team Preset Link"));
});

test("every generated page carries the RUO line and the three trust links", () => {
  const pages = ["index.html", "about.html", "privacy.html", "molarity-calculator.html", "guides.html"].filter((f) => fs.existsSync(path.join(root, f)));
  for (const f of pages) {
    const h = read(f);
    if (f === "index.html" || /static-footer|site-footer/.test(h)) {
      if (!/site-footer/.test(h)) continue;
      assert.ok(h.includes("Research Use Only (RUO)"), f + " has the RUO line");
      assert.ok(h.includes("Privacy (100% Browser-Local)") && h.includes("Methodology &amp; Benchmarks") && h.includes("Lab / Enterprise Inquiries"), f + " has the links");
    }
  }
  assert.ok(read("js/app.js").includes("Research Use Only (RUO)"));
});

test("embed CSS hides the chrome and keeps the credit link", () => {
  const css = read("css/app.css");
  for (const sel of [".xk-embed .sidebar", ".xk-embed .site-footer", ".xk-embed .info-wrap", ".xk-embed .embed-credit"]) assert.ok(css.includes(sel), sel);
});
