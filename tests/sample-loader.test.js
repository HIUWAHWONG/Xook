/* XK.sampleLoader: the shared "Try Sample Data" / "Clear" bar and its wiring in the analysis tools. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

// A tiny element stub: enough for the bar to build, click and hide its tip.
class Stub {
  constructor(tag, attrs) { this.tag = tag; this.attrs = attrs || {}; this.children = []; this.listeners = {}; this.cls = new Set(String(this.attrs.class || "").split(/\s+/).filter(Boolean)); this.parent = null; }
  appendChild(c) { if (c) { c.parent = this; this.children.push(c); } return c; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  click() { if (this.listeners.click) this.listeners.click(); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  get classList() { return { add: (c) => this.cls.add(c), remove: (c) => this.cls.delete(c), contains: (c) => this.cls.has(c) }; }
  find(fn) { if (fn(this)) return this; for (const c of this.children) { const r = c.find && c.find(fn); if (r) return r; } return null; }
}
function h(tag, attrs, ...kids) {
  const e = new Stub(tag, attrs);
  const add = (k) => { if (k === null || k === undefined || k === false) return; if (Array.isArray(k)) k.forEach(add); else e.appendChild(typeof k === "object" ? k : { tag: "#text", text: String(k), children: [] }); };
  kids.forEach(add);
  return e;
}
const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
globalThis.XK = { ui: { h, glyph: () => new Stub("svg") }, toast: () => {} };
const L = require("../js/lib/sample-loader.js");

test("the bar needs a load callback and wires Try Sample Data and Clear", () => {
  assert.strictEqual(L.bar({}), null);
  let loaded = 0, cleared = 0;
  const b = L.bar({ id: "t1", load: () => loaded++, clear: () => cleared++, tip: "Read the curve." });
  const tryBtn = b.find((e) => e.attrs && e.attrs["data-sample"] === "load");
  const clearBtn = b.find((e) => e.attrs && e.attrs["data-sample"] === "clear");
  tryBtn.click(); assert.strictEqual(loaded, 1); assert.ok(b.classList.contains("is-loaded"));
  clearBtn.click(); assert.strictEqual(cleared, 1); assert.ok(!b.classList.contains("is-loaded"));
});

test("a dismissed tip stays hidden and corrupt storage is ignored", () => {
  const b = L.bar({ id: "t2", load() {}, clear() {}, tip: "A tip." });
  const close = b.find((e) => e.attrs && e.attrs.class === "sample-tip-close");
  assert.ok(close);
  close.click();
  assert.ok(!b.find((e) => e.attrs && /sample-tip\b/.test(e.attrs.class || "") && e.tag === "p"));
  assert.ok(JSON.parse(store[L.KEY]).t2);
  assert.ok(!L.bar({ id: "t2", load() {}, tip: "A tip." }).find((e) => e.tag === "p"));
  store[L.KEY] = "{not json";
  assert.ok(L.bar({ id: "t3", load() {}, tip: "Again." }).find((e) => e.tag === "p"));
});

test("every tool that mounts the bar supplies load, clear and a tip, and no old demo button remains", () => {
  const dir = path.join(__dirname, "..", "js", "tools");
  const ids = [];
  for (const f of fs.readdirSync(dir)) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    const hits = [...src.matchAll(/(?:sample: \{|sampleLoader\.bar\(\{)\s*id: "([\w-]+)"/g)];
    for (const m of hits) {
      ids.push(m[1]);
      const block = src.slice(m.index, m.index + 1800);
      assert.match(block, /load:/, f + " has no load");
      assert.match(block, /clear:/, f + " has no clear");
      assert.match(block, /tip:/, f + " has no tip");
    }
    if (hits.length) assert.ok(!/"Load (Demo (Data|Matrix)|sample data|example data)"/.test(src), f + " still has its own sample button");
  }
  for (const id of ["stdcurve", "enzyme-kinetics", "qpcr-plate", "gel-densitometry", "roc-auc", "survival-analysis", "stat-test", "doseresponse", "plate-reader-analyzer", "plate-reader-parser", "fcs-viewer", "de-analysis", "heatmap", "pca"]) {
    assert.ok(ids.includes(id), id + " mounts the sample bar");
  }
});
