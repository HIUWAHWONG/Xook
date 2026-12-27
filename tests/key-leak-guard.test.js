/* Key leak guard: no private key may ever be committed. Scans every tracked text file for PEM private key
   blocks and for private JWK members, and every tracked file name for key-file patterns. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");

const ROOT = path.join(__dirname, "..");
// Built from pieces so this file never matches its own patterns.
const PEM = new RegExp("-----BEGIN [A-Z ]*PRIV" + "ATE KEY-----");
const JWK_D = new RegExp('"d"\\s*:\\s*"[A-Za-z0-9_-]{40,}"');
const NAME_PATTERNS = [/\.xookkey$/i, /private[^/]*\.jwk$/i, /master-key/i, /\.pem$/i];

function trackedFiles() {
  try { return cp.execSync("git ls-files -z", { cwd: ROOT, maxBuffer: 1 << 26 }).toString().split("\0").filter(Boolean); } catch (e) { /* not a git checkout: walk the tree */ }
  const out = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const rel = path.posix.join(dir, e.name);
      if (e.isDirectory()) walk(rel); else out.push(rel);
    }
  })(".");
  return out.map((f) => f.replace(/^\.\//, ""));
}
const looksText = (buf) => !buf.subarray(0, 4096).includes(0);
const leaks = (text) => PEM.test(text) || JWK_D.test(text);

test("the scanner flags private key material and ignores public keys", () => {
  assert.ok(leaks("-----BEGIN EC PRIV" + "ATE KEY-----\nabc"));
  assert.ok(leaks('{"kty":"EC","crv":"P-256","d":"' + "A".repeat(43) + '","x":"x","y":"y"}'));
  assert.ok(!leaks('{"kty":"EC","crv":"P-256","x":"' + "A".repeat(43) + '","y":"' + "B".repeat(43) + '"}'));
  assert.ok(!leaks("-----BEGIN PUBLIC KEY-----"));
  assert.ok(!leaks('"d": 5'));
});
test("no tracked file contains a private key", () => {
  const bad = [];
  for (const f of trackedFiles()) {
    const full = path.join(ROOT, f);
    let st; try { st = fs.statSync(full); } catch (e) { continue; }
    if (!st.isFile() || st.size > 8 * 1024 * 1024) continue;
    const buf = fs.readFileSync(full);
    if (looksText(buf) && leaks(buf.toString("utf8"))) bad.push(f);
  }
  assert.deepStrictEqual(bad, [], "private key material found in: " + bad.join(", "));
});
test("no tracked file name looks like a key file", () => {
  const bad = trackedFiles().filter((f) => NAME_PATTERNS.some((re) => re.test(f)));
  assert.deepStrictEqual(bad, [], "key-like files are tracked: " + bad.join(", "));
});
test(".gitignore blocks the key file patterns", () => {
  const ig = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8").split(/\r?\n/).map((l) => l.trim());
  for (const p of ["*.xookkey", "*private*.jwk", "*master-key*", "*.pem"]) assert.ok(ig.includes(p), p + " missing from .gitignore");
});
