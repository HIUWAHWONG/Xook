/* Global star counts: silent offline fallback, de-duplicated reports, and the return-to-home routing. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
require("../js/lib/star-counts.js");
const S = globalThis.XK.starCounts;

const memStore = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, data: m }; };
const okJson = (body) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) });

test("the API base is the xook-stars Worker", () => {
  assert.strictEqual(S.STAR_API_BASE, "https://xook-stars.xhuang1207.workers.dev");
});

test("load caches the table and ignores junk values", async () => {
  const urls = [];
  const c = S.create({ storage: memStore(), fetchFn: (u) => { urls.push(u); return okJson({ qpcr: 42, bad: -1, nan: "x", dil: 3.7 }); } });
  await c.load();
  assert.strictEqual(urls[0], S.STAR_API_BASE + "/counts");
  assert.strictEqual(c.count("qpcr"), 42);
  assert.strictEqual(c.count("dil"), 3);
  assert.strictEqual(c.count("bad"), 0);
  assert.strictEqual(S.label(42), "42");
  assert.strictEqual(S.label(0), "");
});

test("offline, a bad status or bad JSON never throws and leaves counts empty", async () => {
  for (const fetchFn of [
    () => Promise.reject(new TypeError("Failed to fetch")),
    () => Promise.resolve({ ok: false, json: () => Promise.resolve({}) }),
    () => Promise.resolve({ ok: true, json: () => Promise.reject(new Error("bad json")) }),
    () => { throw new Error("sync failure"); },
    null,
  ]) {
    const store = memStore();
    // With no injected fetch the client falls back to the global one; hide it so the test never hits the network.
    const realFetch = globalThis.fetch;
    if (!fetchFn) globalThis.fetch = undefined;
    let c;
    try {
      c = S.create({ storage: store, fetchFn: fetchFn || undefined });
      await c.load();
      assert.strictEqual(await c.report("qpcr", true), false);
    } finally { globalThis.fetch = realFetch; }
    assert.strictEqual(c.count("qpcr"), 0);
    assert.deepStrictEqual(c.reported(), {}, "a failed report is not remembered as sent");
  }
});

test("reports go out once per state change and carry the delta", async () => {
  const calls = [];
  const store = memStore();
  const c = S.create({ storage: store, fetchFn: (u, o) => { calls.push([o.method, u]); return okJson({ id: "qpcr", count: 5 }); } });
  assert.strictEqual(await c.report("qpcr", true), true);
  assert.strictEqual(await c.report("qpcr", true), false, "same state again is not sent");
  assert.strictEqual(await c.report("other", false), false, "never starred, never unstarred");
  assert.strictEqual(await c.report("qpcr", false), true);
  assert.deepStrictEqual(calls.map((x) => x[0]), ["POST", "POST"]);
  assert.ok(calls[0][1].endsWith("/star?id=qpcr&delta=1"));
  assert.ok(calls[1][1].endsWith("/star?id=qpcr&delta=-1"));
  assert.deepStrictEqual(c.reported(), {});
});

test("a rapid on, off, on sends the minimum number of requests in order", async () => {
  const deltas = [];
  const c = S.create({ storage: memStore(), fetchFn: (u) => { deltas.push(/delta=(-?1)/.exec(u)[1]); return okJson({ count: 1 }); } });
  await Promise.all([c.report("a", true), c.report("a", false), c.report("a", true)]);
  assert.deepStrictEqual(deltas, ["1", "-1", "1"]);
  assert.deepStrictEqual(c.reported(), { a: 1 });
});

test("the reported state survives a reload, so a returning visitor is not counted twice", async () => {
  const store = memStore();
  let n = 0;
  const fetchFn = () => { n++; return okJson({ count: 9 }); };
  await S.create({ storage: store, fetchFn }).report("qpcr", true);
  await S.create({ storage: store, fetchFn }).report("qpcr", true);
  assert.strictEqual(n, 1);
});

test("a count the Worker does not echo is adjusted locally and never below zero", async () => {
  const c = S.create({ storage: memStore(), fetchFn: () => okJson({}) });
  await c.report("a", true);
  assert.strictEqual(c.count("a"), 1);
  await c.report("a", false);
  await c.report("a", false);
  assert.strictEqual(c.count("a"), 0);
});

test("the shell routes the brand links home and closes the drawer", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "js", "app.js"), "utf8");
  assert.ok(/closest\("a\.brand, a\.brand-name"\)/.test(app), "one delegated handler serves the brand links");
  assert.ok(!/class: "back"/.test(app), "the logo is the way home; tool pages carry no second button");
  assert.ok(/classList\.remove\("nav-open"\)/.test(app));
  assert.ok(/location\.hash = "#\/"/.test(app));
  assert.ok(/stars\.report\(id, favorites\.includes\(id\)\)/.test(app), "toggling a favourite reports it");
  const css = fs.readFileSync(path.join(__dirname, "..", "css", "app.css"), "utf8");
  assert.ok(/\.fig-side \{ order: 1; \} \.fig-main \{ order: 2; \}/.test(css), "controls first on narrow screens");
  assert.ok(/touch-action: manipulation/.test(css));
});
