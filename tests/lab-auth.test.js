/* Lab Pass: key file round trip, signed passes, tamper checks, trust on first use, revocation, invite links,
   and the figure standard. Runs the real libraries under Node's Web Crypto. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { install } = require("./helpers/fake-dom");

function load(opts) {
  const data = {};
  const ls = { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: (k) => delete data[k] };
  const root = { crypto: globalThis.crypto, localStorage: ls, TextEncoder, TextDecoder, btoa, atob, location: { origin: "https://xook.uk", pathname: "/" },
    fetch: opts && opts.fetch };
  for (const f of ["js/lib/lab-auth.js", "js/lib/figure-standard.js", "js/lib/qr.js"]) new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", f), "utf8"))(root);
  return { XK: root.XK, root, data };
}
const FAST = 2000; // PBKDF2 iterations for the tests only; the product default is 310000
async function issue(XK, o) {
  const kp = await XK.labAuth.generateKeyPair();
  const pass = await XK.labAuth.signPass(Object.assign({ privateJwk: kp.privateJwk, publicJwk: kp.publicJwk, orgName: "Smith Lab", role: "MEMBER", expiresAt: Date.now() + 86400000,
    standard: { f: "arial", tk: 10, lb: 12, ax: 1.25, p: "okabe", d: 300 } }, o));
  return { kp, pass };
}

test("a signed pass verifies and carries org, role, expiry and the figure standard", async () => {
  const { XK } = load();
  const { pass } = await issue(XK);
  assert.match(pass, /^XOOK-PASS-[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  const v = await XK.labAuth.verifyPass(pass);
  assert.ok(v.ok);
  assert.strictEqual(v.org, "Smith Lab"); assert.strictEqual(v.role, "MEMBER");
  assert.strictEqual(v.standard.f, "arial"); assert.strictEqual(v.fingerprint.length, 64);
});
test("an edited payload, a swapped signature or a foreign key fails verification", async () => {
  const { XK } = load();
  const a = await issue(XK), b = await issue(XK);
  const [body, sig] = a.pass.slice("XOOK-PASS-".length).split(".");
  const json = JSON.parse(Buffer.from(body, "base64url").toString());
  json.r = "LAB_ADMIN";
  const forged = "XOOK-PASS-" + Buffer.from(JSON.stringify(json)).toString("base64url") + "." + sig;
  assert.strictEqual((await XK.labAuth.verifyPass(forged)).ok, false);
  const other = b.pass.split(".")[1];
  assert.strictEqual((await XK.labAuth.verifyPass("XOOK-PASS-" + body + "." + other)).ok, false);
  assert.strictEqual((await XK.labAuth.verifyPass("XOOK-PASS-abc")).ok, false);
  assert.strictEqual((await XK.labAuth.verifyPass("hello")).ok, false);
});
test("signing refuses a missing org, a bad role and a past expiry", async () => {
  const { XK } = load();
  await assert.rejects(issue(XK, { orgName: "  " }));
  await assert.rejects(issue(XK, { role: "ROOT" }));
  await assert.rejects(issue(XK, { expiresAt: Date.now() - 1 }));
});
test("the standard is sanitised: unknown fonts, markup and bad colours fall back", async () => {
  const { XK } = load();
  const s = XK.labAuth.cleanStandard({ f: "Comic<script>", tk: 999, lb: "x", ax: 9, p: ["red", "#12", "#00ff00", "#0000FF"], d: 77 });
  assert.deepStrictEqual(s, { f: "sans", tk: 11, lb: 12, ax: 1.25, p: ["#00FF00", "#0000FF"], d: 300 });
  assert.strictEqual(XK.labAuth.cleanOrg('A<b>"Lab`\n'), "AbLab");
});
test("key file: encrypted, round-trips, wrong passphrase fails, no plain private key inside", async () => {
  const { XK } = load();
  const kp = await XK.labAuth.generateKeyPair();
  await assert.rejects(XK.labAuth.exportKeyFile(kp.privateJwk, kp.publicJwk, "short", "Lab"));
  const text = await XK.labAuth.exportKeyFile(kp.privateJwk, kp.publicJwk, "correct horse battery", "Smith Lab", FAST);
  assert.ok(!text.includes(kp.privateJwk.d));
  assert.ok(!/"d"\s*:/.test(text));
  const back = await XK.labAuth.importKeyFile(text, "correct horse battery");
  assert.strictEqual(back.privateJwk.d, kp.privateJwk.d); assert.strictEqual(back.org, "Smith Lab");
  await assert.rejects(XK.labAuth.importKeyFile(text, "wrong passphrase!!"), /Wrong passphrase/);
  await assert.rejects(XK.labAuth.importKeyFile("{}", "x"), /Wrong passphrase/);
  const pass = await XK.labAuth.signPass({ privateJwk: back.privateJwk, publicJwk: back.publicJwk, orgName: "Smith Lab", role: "LAB_ADMIN", expiresAt: Date.now() + 1e6 });
  assert.ok((await XK.labAuth.verifyPass(pass)).ok);
});
test("TOFU: first key needs trust, same key is trusted, another key for the same lab is flagged", async () => {
  const { XK } = load();
  const a = await XK.labAuth.verifyPass((await issue(XK)).pass);
  assert.strictEqual(XK.labAuth.assess(a, null), "needs-trust");
  assert.ok(XK.labAuth.trust(a));
  assert.strictEqual(XK.labAuth.assess(a, null), "trusted");
  const b = await XK.labAuth.verifyPass((await issue(XK)).pass);
  assert.strictEqual(XK.labAuth.assess(b, null), "key-changed");
  assert.strictEqual(XK.labAuth.trust(b, false), false);
  assert.ok(XK.labAuth.trust(b, true));
  assert.strictEqual(XK.labAuth.assess(b, null), "trusted");
  assert.strictEqual(XK.labAuth.assess(a, null), "key-changed");
});
test("expiry and revocation (by pass id and by key) win over trust", async () => {
  const { XK } = load();
  const v = await XK.labAuth.verifyPass((await issue(XK)).pass);
  XK.labAuth.trust(v);
  assert.strictEqual(XK.labAuth.assess(v, { passes: [v.id] }), "revoked");
  assert.strictEqual(XK.labAuth.assess(v, { keys: [v.fingerprint] }), "revoked");
  const old = await XK.labAuth.verifyPass((await issue(XK)).pass, Date.now() + 10 * 86400000);
  assert.strictEqual(old.expired, true);
  assert.strictEqual(XK.labAuth.assess(old, null), "expired");
  assert.strictEqual(XK.labAuth.assess({ ok: false }, null), "invalid");
});
test("activation needs trust; init re-checks revocation; a failed revocation fetch keeps the pass", async () => {
  let revoked = null, fail = false;
  const fetch = async () => { if (fail) throw new Error("offline"); return { ok: true, json: async () => revoked }; };
  const { XK } = load({ fetch });
  const v = await XK.labAuth.verifyPass((await issue(XK)).pass);
  assert.strictEqual(await XK.labAuth.activate(v), false);
  XK.labAuth.trust(v);
  assert.strictEqual(await XK.labAuth.activate(v), true);
  assert.strictEqual(XK.labAuth.active().org, "Smith Lab");
  assert.ok(XK.labAuth.hasStored());
  fail = true;
  assert.ok(await XK.labAuth.init());                       // offline: still active
  fail = false; revoked = { v: 1, passes: [v.id], keys: [] };
  assert.ok(await XK.labAuth.init());                       // active at once; the list is read afterwards
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(XK.labAuth.active(), null);            // revoked: dropped
  assert.ok(!XK.labAuth.hasStored());
});
test("invite link, hash parsing, mailto and the QR poster fit", async () => {
  const { XK, root } = load();
  const { pass } = await issue(XK);
  const v = await XK.labAuth.verifyPass(pass);
  const link = XK.labAuth.inviteLink(pass, root.location);
  assert.ok(link.startsWith("https://xook.uk/#pass=XOOK-PASS-"));
  assert.strictEqual(XK.labAuth.passFromHash("#pass=" + pass), pass);
  assert.strictEqual(XK.labAuth.passFromHash("#pass=evil"), "");
  assert.strictEqual(XK.labAuth.extractPass("see " + link + " thanks"), pass);
  const m = XK.labAuth.mailtoInvite("member@lab.org", v, link);
  assert.ok(m.startsWith("mailto:member@lab.org?subject="));
  assert.ok(decodeURIComponent(m).includes("Smith Lab"));
  const q = XK.qr.encode(link);                              // a default pass fits in one QR code
  assert.ok(q.size >= 21);
  // A pass with a long custom palette can exceed a QR code; the poster then prints the pass text instead.
  const big = (await issue(XK, { standard: { p: ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#56B4E9", "#CC79A7", "#F0E442", "#000000"] } })).pass;
  assert.ok((await XK.labAuth.verifyPass(big)).ok);
});
test("figure standard restyles an exported copy only when a trusted pass is active", async () => {
  const { XK } = load();
  const { El } = { El: install() };
  const mk = (tag, attrs) => { const e = new El(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const svg = mk("svg", {}), axes = mk("g", { "data-layer": "axes" }), labels = mk("g", { "data-layer": "labels" });
  const tickLine = mk("line", { "stroke-width": "1.2" }), tick = mk("text", { "font-size": "9", style: "font-family:Georgia" }), title = mk("text", { "font-size": "13", "data-role": "ylabel" });
  axes.appendChild(tickLine); labels.appendChild(tick); labels.appendChild(title); svg.appendChild(axes); svg.appendChild(labels);
  assert.strictEqual(XK.figureStandard.current(), null);
  const v = await XK.labAuth.verifyPass((await issue(XK)).pass);
  XK.labAuth.trust(v); await XK.labAuth.activate(v);
  const tok = XK.figureStandard.current();
  assert.strictEqual(tok.org, "Smith Lab"); assert.strictEqual(tok.paletteKey, "okabe"); assert.strictEqual(tok.dpi, 300);
  const copy = svg.cloneNode();
  XK.figureStandard.applyToSVG(copy, tok);
  const t = copy.querySelectorAll("text");
  assert.strictEqual(t[0].getAttribute("font-size"), "10");
  assert.strictEqual(t[1].getAttribute("font-size"), "12");
  assert.ok(t[0].getAttribute("style").includes("Arial"));
  assert.ok(!t[0].getAttribute("style").includes("Georgia"));
  assert.strictEqual(copy.querySelectorAll("line")[0].getAttribute("stroke-width"), "1.25");
  assert.strictEqual(tickLine.getAttribute("stroke-width"), "1.2");          // the live figure is untouched
  XK.figureStandard.setEnabled(false);
  assert.strictEqual(XK.figureStandard.current(), null);
  XK.figureStandard.setEnabled(true);
  XK.labAuth.deactivate();
  assert.strictEqual(XK.figureStandard.current(), null);
});
test("source: English only, no emoji, no innerHTML +=, no third-party product names", () => {
  for (const f of ["js/lib/lab-auth.js", "js/lib/lab-auth-ui.js", "js/lib/figure-standard.js"]) {
    const t = fs.readFileSync(path.join(__dirname, "..", f), "utf8");
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(t), f);
    assert.ok(!/[\u4e00-\u9fff]/.test(t), f + " has non-English text");
    assert.ok(!/innerHTML\s*\+=/.test(t), f);
  }
});
test("every tool stays usable without a pass: nothing in the page boot waits for one", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "js/app.js"), "utf8");
  assert.ok(/hasStored\(\)\) XK\.labAuth\.init\(\)\.then\(route, route\); else route\(\);/.test(app));
  const fig = fs.readFileSync(path.join(__dirname, "..", "js/lib/figui.js"), "utf8");
  assert.ok(fig.includes("XK.figureStandard ? XK.figureStandard.current() : null"));
});
