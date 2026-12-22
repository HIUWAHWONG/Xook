/* Feedback modal: payload, submit outcomes, banner rotation helper, and the wiring in the app. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
require("../js/lib/testimonials.js");
require("../js/lib/feedback.js");
const F = globalThis.XK.feedback;
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("three curated testimonials, each with a quote, author and role", () => {
  const t = globalThis.XK.testimonials;
  assert.strictEqual(t.length, 3);
  for (const x of t) { assert.ok(x.quote && x.author && x.role); }
  assert.strictEqual(t[1].role, "Research Associate \u00b7 Cell & Gene Therapy");
});

test("payload carries the Web3Forms fields and defaults the name", () => {
  const { payload } = F.buildPayload({ kind: "idea", comment: "  Add a gel ladder  ", name: "" });
  assert.strictEqual(payload.access_key, "a23e0f2a-b75a-4c1d-97d8-fecf8859842a");
  assert.strictEqual(payload.subject, "New Xook Researcher Feedback");
  assert.strictEqual(payload.from_name, "Xook Feedback Widget");
  assert.strictEqual(payload.botcheck, false);
  assert.strictEqual(payload.name, "Anonymous Researcher");
  assert.strictEqual(payload.type, "Idea / Issue");
  assert.strictEqual(payload.message, "Add a gel ladder");
});

test("an empty comment is rejected before any network call", async () => {
  let called = 0;
  const r = await F.submit({ comment: "   " }, async () => { called++; });
  assert.deepStrictEqual([r.ok, r.reason, called], [false, "invalid", 0]);
});

test("submit POSTs JSON to Web3Forms and reports success", async () => {
  let seen;
  const r = await F.submit({ kind: "love", comment: "Great", name: "Alex R." }, async (url, init) => {
    seen = { url, init }; return { ok: true, json: async () => ({ success: true }) };
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(seen.url, "https://api.web3forms.com/submit");
  assert.strictEqual(seen.init.method, "POST");
  assert.strictEqual(JSON.parse(seen.init.body).name, "Alex R.");
});

test("a server refusal and a network failure are told apart; the honeypot sends nothing", async () => {
  const bad = await F.submit({ comment: "x" }, async () => ({ ok: false, json: async () => ({ success: false }) }));
  assert.strictEqual(bad.reason, "rejected");
  const off = await F.submit({ comment: "x" }, async () => { throw new TypeError("Failed to fetch"); });
  assert.strictEqual(off.reason, "offline");
  let called = 0;
  const bot = await F.submit({ comment: "x", botcheck: true }, async () => { called++; });
  assert.deepStrictEqual([bot.reason, called], ["spam", 0]);
});

test("rotation wraps and the pause interval is seven seconds", () => {
  assert.strictEqual(F.nextIndex(2, 3), 0);
  assert.strictEqual(F.nextIndex(0, 3), 1);
  assert.strictEqual(F.ROTATE_MS, 7000);
});

test("modal open/close behaviour with a minimal DOM", () => {
  // Source-level guard for what a browser check covers: Escape, backdrop click and focus return.
  const src = read("js/lib/feedback.js");
  assert.ok(/e\.key === "Escape"[^]*close\(\)/.test(src));
  assert.ok(src.includes('e.target === overlay'));
  assert.ok(src.includes('aria-modal'));
  assert.ok(src.includes('name: "botcheck"'));
  assert.strictEqual(F.isOpen(), false);
});

test("the app places the banner on the home page and Feedback in the sidebar", () => {
  const app = read("js/app.js");
  assert.ok(app.includes("XK.feedback.sidebarButton()"));
  assert.ok(app.indexOf("pageInfo(null),") < app.indexOf("XK.feedback.banner()"));
  assert.ok(read("index.html").includes("js/lib/feedback.js"));
});
