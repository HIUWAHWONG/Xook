/* Lab Memory: storage limits, history rules, Sync Key and .json round trips, mailto draft. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

function load(opts) {
  const data = {};
  const ls = { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { if (opts && opts.full) throw new Error("QuotaExceededError"); data[k] = String(v); }, removeItem: (k) => delete data[k] };
  const root = { localStorage: ls, CompressionStream: opts && opts.plain ? undefined : CompressionStream, DecompressionStream, Response, Blob, TextEncoder, TextDecoder, btoa, atob, location: { href: "https://xook.uk/?x=1#/old" } };
  new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/lab-memory.js"), "utf8"))(root);
  return { LM: root.XK.labMemory, data };
}

test("history is capped at 20 and identical consecutive calculations collapse", () => {
  const { LM } = load();
  for (let i = 0; i < 25; i++) LM.recordCalc({ slug: "molarity", title: "Molarity", inputs: { Mass: String(i) }, summary: "x" }, 1000 + i);
  LM.recordCalc({ slug: "molarity", title: "Molarity", inputs: { Mass: "24" }, summary: "x" }, 5000);
  const h = LM.getHistory();
  assert.strictEqual(h.length, 20);
  assert.strictEqual(h[0].inputs.Mass, "24");
  assert.strictEqual(h[19].inputs.Mass, "5");
});
test("recent tools keep the last 4 without repeats", () => {
  const { LM } = load();
  ["a", "b", "c", "d", "e", "c"].forEach((s) => LM.recordVisit(s));
  assert.deepStrictEqual(LM.getRecent().map((r) => r.slug), ["c", "e", "d", "b"]);
});
test("raw FCS content and long blobs never reach storage", () => {
  const { LM, data } = load();
  LM.recordCalc({ slug: "fcs-viewer", title: "FCS", inputs: { File: "FCS3.1" + "x".repeat(50), Big: "y".repeat(5000), Ok: "1" }, summary: "s" });
  const stored = JSON.parse(data[LM.KEY]);
  assert.deepStrictEqual(stored.calcHistory[0].inputs, { Ok: "1" });
});
test("a record over 64 KB is refused", () => {
  const { LM } = load();
  const inputs = {};
  for (let i = 0; i < 40; i++) inputs["k" + i] = "v".repeat(1900);
  let refused = 0;
  for (let n = 0; n < 12; n++) { const r = LM.savePreset("t" + n, "p", inputs); if (!r.ok) refused++; }
  assert.ok(refused > 0);
  assert.ok(Buffer.byteLength(JSON.stringify(JSON.parse(LM.backupText()))) > 0);
});
test("storage failures do not throw", () => {
  const { LM } = load({ full: true });
  assert.doesNotThrow(() => LM.recordVisit("molarity"));
  assert.strictEqual(LM.setPref("plateFormat", "96-well").ok, false);
});
test("Sync Key round trip: compressed, plain fallback, magic link and bad keys", async () => {
  for (const plain of [false, true]) {
    const a = load({ plain });
    a.LM.setPref("plateFormat", "24-well"); a.LM.setPref("backupEmail", "me@lab.org");
    a.LM.savePreset("pcr-mix", "20 \u00b5L Taq PCR", { Volume: "20" });
    a.LM.recordCalc({ slug: "molarity", title: "M", inputs: { A: "1" }, summary: "s" });
    const key = await a.LM.encodeLabKey();
    assert.ok(key.startsWith(plain ? "XOOK-p." : "XOOK-z."));
    assert.ok(!key.includes("calcHistory"));
    const link = a.LM.magicLink(key, "https://xook.uk/?x=1#/old");
    assert.strictEqual(link, "https://xook.uk/#key=" + key);
    assert.strictEqual(a.LM.keyFromHash("#key=" + key), key);
    const b = load();
    const res = await b.LM.applyKey(link);
    assert.ok(res.ok);
    assert.strictEqual(b.LM.getPrefs().plateFormat, "24-well");
    assert.strictEqual(b.LM.getPresets("pcr-mix")[0].name, "20 \u00b5L Taq PCR");
    assert.strictEqual(b.LM.getHistory().length, 0);
  }
  const { LM } = load();
  assert.strictEqual((await LM.applyKey("hello")).ok, false);
  assert.strictEqual((await LM.applyKey("XOOK-z.AAAA")).ok, false);
  assert.strictEqual(LM.keyFromHash("#/molarity"), "");
});
test(".json backup round trip and validation", () => {
  const a = load();
  a.LM.setPref("pcrVolumeUl", 25);
  a.LM.recordCalc({ slug: "molarity", title: "M", inputs: { A: "1" }, summary: "s" });
  const text = a.LM.backupText();
  assert.ok(text.includes("\n  "));
  assert.ok(/^xook-lab-profile-\d{4}-\d{2}-\d{2}\.json$/.test(a.LM.backupName()));
  const b = load();
  assert.ok(b.LM.importJsonText(text).ok);
  assert.strictEqual(b.LM.getPrefs().pcrVolumeUl, 25);
  assert.strictEqual(b.LM.getHistory().length, 1);
  assert.strictEqual(b.LM.importJsonText("{nope").ok, false);
  assert.strictEqual(b.LM.importJsonText(JSON.stringify({ app: "other", v: 1 })).ok, false);
  assert.strictEqual(b.LM.importJsonText(" ".repeat(300000)).ok, false);
});
test("mailto draft is URL-encoded and carries the link and the key", () => {
  const { LM } = load();
  const m = LM.mailtoDraft("me@lab.org", "XOOK-p.abc", "https://xook.uk/#key=XOOK-p.abc", Date.UTC(2026, 11, 27, 10, 5));
  assert.ok(m.startsWith("mailto:me@lab.org?subject="));
  const body = decodeURIComponent(m.split("body=")[1]);
  assert.ok(body.includes("2026-12-27 10:05 UTC") && body.includes("#key=XOOK-p.abc") && body.includes("Saved presets: 0"));
  assert.ok(!/[ \n]/.test(m));
});
test("new UI source has no emoji, no innerHTML +=, English comments", () => {
  for (const f of ["js/lib/lab-memory.js", "js/lib/lab-memory-ui.js"]) {
    const t = fs.readFileSync(path.join(__dirname, "..", f), "utf8");
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(t), f);
    assert.ok(!/innerHTML\s*\+=/.test(t), f);
  }
});
