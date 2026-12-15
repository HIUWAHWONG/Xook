/* XK.sendTo / XK.consumePipe: the sessionStorage hand-over between tools. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

function load() {
  const data = new Map();
  const root = { location: { hash: "" }, sessionStorage: {
    getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) } };
  root.globalThis = root;
  new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/pipe.js"), "utf8"))(root);
  return { XK: root.XK, root, data };
}
const SRC = { id: "dilution", title: "Dilution calculator" };

test("sendTo writes source, title and payload, and navigates to the target", () => {
  const { XK, root, data } = load();
  const p = XK.sendTo("pcr-mix", { conc: 12.5 }, SRC);
  assert.strictEqual(root.location.hash, "#/pcr-mix");
  const stored = JSON.parse(data.get("xk.pipe"));
  assert.deepStrictEqual([stored.target, stored.sourceId, stored.sourceTitle], ["pcr-mix", "dilution", "Dilution calculator"]);
  assert.deepStrictEqual(stored.payload, { conc: 12.5 });
  assert.ok(p.ts > 0);
});

test("the source defaults to XK.pipeSource and a bad target is refused", () => {
  const { XK, data } = load();
  XK.pipeSource = () => SRC;
  XK.sendTo("pcr-mix", 1);
  assert.strictEqual(JSON.parse(data.get("xk.pipe")).sourceTitle, "Dilution calculator");
  assert.strictEqual(XK.sendTo("../evil", 1), null);
  assert.strictEqual(XK.sendTo("", 1), null);
});

test("consumePipe returns the packet once and destroys it", () => {
  const { XK, data } = load();
  XK.sendTo("pcr-mix", { a: 1 }, SRC);
  assert.ok(XK.pipe.hasPipe("pcr-mix"));
  const got = XK.consumePipe("pcr-mix");
  assert.deepStrictEqual(got, { sourceId: "dilution", sourceTitle: "Dilution calculator", payload: { a: 1 } });
  assert.strictEqual(data.has("xk.pipe"), false);
  assert.strictEqual(XK.consumePipe("pcr-mix"), null, "second read finds nothing");
});

test("a packet is isolated to its target and survives another tool's visit", () => {
  const { XK } = load();
  XK.sendTo("pcr-mix", { a: 1 }, SRC);
  assert.strictEqual(XK.consumePipe("qpcr"), null);
  assert.ok(XK.consumePipe("pcr-mix"), "still there for its own tool");
});

test("a new send replaces the old packet", () => {
  const { XK } = load();
  XK.sendTo("pcr-mix", 1, SRC);
  XK.sendTo("qpcr", 2, SRC);
  assert.strictEqual(XK.consumePipe("pcr-mix"), null);
  assert.strictEqual(XK.consumePipe("qpcr").payload, 2);
});

test("a packet older than ten minutes is expired and cleaned up", () => {
  const { XK, data } = load();
  const real = Date.now;
  try {
    XK.sendTo("pcr-mix", 1, SRC);
    const t0 = real();
    Date.now = () => t0 + 10 * 60 * 1000 - 1000;
    assert.ok(XK.pipe.hasPipe("pcr-mix"), "just inside the window");
    Date.now = () => t0 + 10 * 60 * 1000 + 1000;
    assert.strictEqual(XK.pipe.hasPipe("pcr-mix"), false);
    assert.strictEqual(XK.consumePipe("qpcr"), null, "any visit sweeps an expired packet");
    assert.strictEqual(data.has("xk.pipe"), false);
    assert.strictEqual(XK.consumePipe("pcr-mix"), null);
  } finally { Date.now = real; }
});

test("corrupt storage is ignored", () => {
  const { XK, data } = load();
  data.set("xk.pipe", "{not json");
  assert.strictEqual(XK.consumePipe("pcr-mix"), null);
});

test("the status bar is built with XK.ui.h, is closable and sits first in the container", () => {
  const { XK, root } = load();
  const made = [];
  const mk = (tag, attrs, ...kids) => { const el = { tag, attrs: attrs || {}, kids: [], listeners: {},
    appendChild(c) { this.kids.push(c); }, addEventListener(t, f) { this.listeners[t] = f; }, remove() { this.removed = true; } };
    kids.flat().forEach((k) => el.kids.push(k)); made.push(el); return el; };
  root.document = {};
  XK.ui = { h: mk };
  const container = { first: "old", insertBefore(n, ref) { this.inserted = [n, ref]; }, firstChild: "old" };
  XK.sendTo("pcr-mix", 1, SRC);
  XK.consumePipe("pcr-mix", container);
  const bar = container.inserted[0];
  assert.strictEqual(bar.attrs.class, "pipe-bar");
  assert.strictEqual(container.inserted[1], "old");
  assert.ok(bar.kids[0].kids.includes("Loaded data from Dilution calculator"));
  bar.kids.find((k) => k.attrs && k.attrs.class === "pipe-x").listeners.click();
  assert.ok(bar.removed, "the close button removes the bar");
});
