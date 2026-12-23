// Zero-emoji scan: the support buttons use a shared line SVG, so no coffee emoji may reappear in source.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const SKIP = new Set(["node_modules", ".git", "_site"]);
function walk(dir, out) {
  for (const n of fs.readdirSync(dir)) {
    if (SKIP.has(n)) continue;
    const f = path.join(dir, n);
    const st = fs.statSync(f);
    if (st.isDirectory()) walk(f, out);
    else if (/\.(js|mjs|json|css|html|md|txt|xml)$/.test(n)) out.push(f);
  }
  return out;
}
test("no coffee emoji (raw, entity or escape) anywhere in the repository", () => {
  const re = new RegExp([String.fromCharCode(0x2615), "&#97" + "49;", "&#x26" + "15;", "\\\\u26" + "15"].join("|"), "i");
  const bad = walk(ROOT, []).filter((f) => re.test(fs.readFileSync(f, "utf8")));
  assert.deepStrictEqual(bad, []);
});
test("static template and app shell share the one SVG from site-config", () => {
  const cfg = fs.readFileSync(path.join(ROOT, "js/lib/site-config.js"), "utf8");
  assert.ok(/XOOK_SUPPORT_ICON = '<svg[^']*stroke-width="1.6"/.test(cfg));
  assert.ok(/\{\{SUPPORT_ICON\}\}/.test(fs.readFileSync(path.join(ROOT, "scripts/static-template.html"), "utf8")));
  assert.ok(/XK\.site\.supportIcon/.test(fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8")));
});
