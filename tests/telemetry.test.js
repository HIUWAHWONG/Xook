/* Anonymous workflow counter: allowlist, throttle, silent failure, worker contract. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const T = require("../js/lib/telemetry.js");
const XK = globalThis.XK;

function setup(sent, ok = true) {
  XK.site = { metricsEndpoint: "/api/metrics" };
  T._reset();
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { sendBeacon: (u, b) => { sent.push([u, b]); return ok; } } });
}

test("only allowlisted events are sent, with a compact payload", async () => {
  const sent = []; setup(sent);
  assert.strictEqual(XK.trackMetric("bom_exported", "pcr-mix"), true);
  assert.strictEqual(XK.trackMetric("not_an_event", "pcr-mix"), false);
  assert.strictEqual(XK.trackMetric("eln_copied", "Bad Slug <script>"), true);
  assert.strictEqual(sent.length, 2);
  assert.deepStrictEqual(JSON.parse(await sent[0][1].text()), { e: "bom_exported", t: "pcr-mix" });
  assert.deepStrictEqual(JSON.parse(await sent[1][1].text()), { e: "eln_copied" });
});

test("identical events inside 5 seconds are counted once", () => {
  const sent = []; setup(sent);
  assert.ok(XK.trackMetric("tube_handoff", "molarity", 1000));
  assert.ok(!XK.trackMetric("tube_handoff", "molarity", 3000));
  assert.ok(XK.trackMetric("tube_handoff", "dilution", 3000));
  assert.ok(XK.trackMetric("tube_handoff", "molarity", 6001));
  assert.strictEqual(sent.length, 3);
});

test("it fails silently when unconfigured, offline or throwing", () => {
  const sent = []; setup(sent);
  XK.site.metricsEndpoint = "";
  assert.strictEqual(XK.trackMetric("embed_loaded", "molarity"), false);
  XK.site.metricsEndpoint = "/api/metrics";
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { sendBeacon() { throw new Error("blocked"); } } });
  globalThis.fetch = () => Promise.reject(new Error("offline"));
  assert.doesNotThrow(() => XK.trackMetric("embed_loaded", "dilution"));
});

test("worker and site config agree with the client allowlist and protect the summary", () => {
  const w = fs.readFileSync(path.join(root, "workers/metrics-worker.js"), "utf8");
  const list = JSON.parse(w.match(/const EVENTS = (\[[^\]]+\])/)[1]);
  assert.deepStrictEqual(list.slice().sort(), T.EVENTS.slice().sort());
  assert.ok(/ADMIN_STATS_TOKEN/.test(w) && /status: 401/.test(w) && /status: 413/.test(w));
  assert.ok(!/cf-connecting-ip|user-agent|x-forwarded-for/i.test(w.replace(/\/\*[\s\S]*?\*\//, "")));
  assert.ok(/XOOK_METRICS/.test(fs.readFileSync(path.join(root, "workers/wrangler.toml"), "utf8")));
  assert.ok(/metricsEndpoint/.test(fs.readFileSync(path.join(root, "js/lib/site-config.js"), "utf8")));
});

test("the worker counts and returns 204, and refuses an unauthorised summary", async () => {
  const src = fs.readFileSync(path.join(root, "workers/metrics-worker.js"), "utf8").replace("export default", "module.exports =");
  const m = { exports: {} }; new Function("module", src)(m);
  const store = new Map();
  const kv = { get: async (k) => store.get(k) || null, put: async (k, v) => { store.set(k, v); }, list: async () => ({ keys: [...store.keys()].map((name) => ({ name })), list_complete: true }) };
  const env = { XOOK_METRICS: kv, ADMIN_STATS_TOKEN: "s3cret" };
  const post = (body) => m.exports.fetch(new Request("https://xook.uk/api/metrics", { method: "POST", body, headers: { origin: "https://xook.uk" } }), env);
  assert.strictEqual((await post('{"e":"bom_exported","t":"pcr-mix"}')).status, 204);
  assert.strictEqual((await post('{"e":"nope"}')).status, 400);
  assert.strictEqual((await post("x".repeat(300))).status, 413);
  assert.strictEqual(store.get("total:bom_exported"), "1");
  assert.strictEqual(store.get("tool:bom_exported:pcr-mix"), "1");
  const bad = await m.exports.fetch(new Request("https://xook.uk/api/metrics/summary"), env);
  assert.strictEqual(bad.status, 401);
  const good = await m.exports.fetch(new Request("https://xook.uk/api/metrics/summary", { headers: { authorization: "Bearer s3cret" } }), env);
  assert.strictEqual((await good.json()).total.bom_exported, 1);
});
