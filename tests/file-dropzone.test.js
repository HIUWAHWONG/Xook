const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
function walk(dir, out) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p, out); else if (f.name.endsWith(".js")) out.push(p);
  }
  return out;
}

test("no tool creates a visible native file input", () => {
  const files = walk(path.join(root, "js"), []);
  const bad = [];
  for (const f of files) {
    fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (!/type: ?"file"/.test(line)) return;
      const hidden = /hidden|display:none|file-dropzone-input|pe-file|pm-file/.test(line);
      if (!hidden) bad.push(path.relative(root, f) + ":" + (i + 1));
    });
  }
  assert.deepStrictEqual(bad, []);
});

test("dropzone CSS keeps the native input visually hidden and the primary blue button", () => {
  const css = fs.readFileSync(path.join(root, "css", "app.css"), "utf8");
  assert.match(css, /\.file-dropzone-input \{ position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none;/);
  assert.match(css, /\.file-dropzone:focus-within/);
  assert.match(css, /\.file-dropzone-btn \{[^}]*background: #2563EB; color: #FFFFFF; border-radius: 6px; padding: 8px 16px/);
});

test("CLAUDE.md codifies the dropzone rule", () => {
  assert.match(fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8"), /XK\.ui\.dropzone/);
});
