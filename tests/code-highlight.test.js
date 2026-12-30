/* Python script preview highlighting: HTML-safe escaping and token classes on generated protocols. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = { XK: {} };
root.globalThis = root;
function loadLib(f) { new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib", f + ".js"), "utf8"))(root); }
["code-highlight", "thermocycler"].forEach(loadLib);
const H = root.XK.codeHighlight, T = root.XK.thermo;

test("escapes HTML before tokenising", () => {
  const html = H.toHtml('x = "<b>&</b>"  # a < b & c');
  assert.ok(!/<b>/.test(html));
  assert.ok(html.includes("&lt;b&gt;&amp;&lt;/b&gt;"));
  assert.ok(html.includes('<span class="hl-c"># a &lt; b &amp; c</span>'));
});

test("classifies comments, strings, keywords and numbers", () => {
  const html = H.toHtml("from opentrons import protocol_api\n# Stage 3: Final extension\ndef run(p):\n    t = 2.16\n    return 'ok' if True else None");
  for (const s of ['<span class="hl-k">from</span>', '<span class="hl-k">import</span>', '<span class="hl-c"># Stage 3: Final extension</span>', '<span class="hl-n">2.16</span>', '<span class="hl-s">\'ok\'</span>', '<span class="hl-k">True</span>', '<span class="hl-k">None</span>']) assert.ok(html.includes(s), s);
});

test("a hash inside a string is not a comment; identifiers with digits are not numbers", () => {
  const html = H.toHtml('s = "a # b"\nwell2 = 95');
  assert.ok(html.includes('<span class="hl-s">"a # b"</span>'));
  assert.ok(!html.includes("hl-c"));
  assert.ok(html.includes("well2 = <span") && html.includes('<span class="hl-n">95</span>'));
});

test("tokens concatenate back to the raw script (copy and download stay exact)", () => {
  const g = T.toOpentrons(T.preset("pcr3"), { robot: "ot2", comments: true, title: "x <y> & z" });
  assert.ok(g.text && !g.error);
  assert.strictEqual(H.tokenize(g.text).map((t) => t.text).join(""), g.text);
  const html = H.toHtml(g.text);
  assert.ok(html.includes("hl-c") && html.includes("hl-k") && html.includes("hl-n") && html.includes("hl-s"));
  assert.ok(!/<[^>]*[<]/.test(html.replace(/<\/?span[^>]*>/g, "")));
});
