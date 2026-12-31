"use strict";
// Background worker protocol and task queue (main-thread fallback path; no real Worker in Node).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const load = (rel, g) => new Function("globalThis", "self", fs.readFileSync(path.join(ROOT, rel), "utf8"))(g, g);


// Evaluate the worker script against a fake worker scope and drive it through postMessage.
function makeWorker() {
  const scope = {}; scope.self = scope; scope.XK = {};
  const sent = [];
  scope.postMessage = (m, transfer) => sent.push({ m, transfer });
  scope.importScripts = (...files) => files.forEach((f) => {
    const src = fs.readFileSync(path.join(ROOT, "js/workers", f), "utf8");
    vm.runInNewContext(src, scope, { filename: f });
  });
  vm.createContext(scope);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "js/workers/fcs-worker.js"), "utf8"), scope);
  return { scope, sent };
}
function data(n, d, seed) {
  let a = seed;
  const u = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const m = new Float32Array(n * d);
  for (let i = 0; i < n; i++) { const c = i % 3; for (let j = 0; j < d; j++) m[i * d + j] = c * 5 + u(); }
  return { m, n, d };
}

test("worker handles umap, communities and project jobs and transfers typed arrays", () => {
  const w = makeWorker();
  const mat = data(150, 4, 3);
  w.scope.onmessage({ data: { id: 1, type: "umap", payload: { mat, opts: { neighbors: 10, minDist: 0.1, seed: 42, epochs: 30 } } } });
  const done = w.sent.filter((s) => s.m.kind === "done");
  assert.strictEqual(done.length, 1);
  const um = done[0].m.result;
  assert.strictEqual(um.embedding.constructor.name, "Float32Array"); assert.strictEqual(um.embedding.length, 300);
  assert.ok(done[0].transfer.length >= 3, "embedding and kNN arrays are transferred");
  assert.ok(w.sent.some((s) => s.m.kind === "progress" && s.m.id === 1));
  w.scope.onmessage({ data: { id: 2, type: "communities", payload: { knnIdx: um.knnIdx, n: 150, k: um.neighbors, opts: { resolution: 0.5, seed: 7, method: "leiden" } } } });
  const cc = w.sent.filter((s) => s.m.kind === "done" && s.m.id === 2)[0].m.result;
  assert.strictEqual(cc.cluster.constructor.name, "Int32Array"); assert.ok(cc.k >= 2);
  const lab = Int32Array.from({ length: 150 }, (_, i) => i % 3), emb = new Float32Array(300);
  w.scope.onmessage({ data: { id: 3, type: "project", payload: { ref: mat, cluster: lab, embedding: emb, query: mat, opts: { k: 5 } } } });
  const pr = w.sent.filter((s) => s.m.kind === "done" && s.m.id === 3)[0].m.result;
  for (let i = 0; i < 150; i++) assert.strictEqual(pr.cluster[i], i % 3);
});

test("worker reports an unknown job as an error message", () => {
  const w = makeWorker();
  w.scope.onmessage({ data: { id: 9, type: "nope", payload: {} } });
  const e = w.sent.find((s) => s.m.kind === "error");
  assert.ok(e && /Unknown job/.test(e.m.message));
});

test("task queue: runs tasks in order through the main-thread runner, clones payload arrays, cancels", async () => {
  const g = { XK: {} };
  load("js/lib/task-queue.js", g);
  const T = g.XK.tasks, order = [];
  const a = T.submit({ name: "A", main: async () => { order.push("A"); return 1; } });
  const b = T.submit({ name: "B", main: async () => { order.push("B"); return 2; } });
  const c = T.submit({ name: "C", main: async () => { order.push("C"); return 3; } });
  c.cancel();
  assert.deepStrictEqual([await a.promise, await b.promise], [1, 2]);
  await assert.rejects(c.promise, /Cancelled/);
  assert.deepStrictEqual(order, ["A", "B"]);
  assert.strictEqual(T.isBusy(), false);
  // The payload copy leaves the caller's array intact.
  const src = new Float32Array([1, 2, 3]), p = T._prepare({ mat: { m: src, n: 3 }, k: 5 });
  assert.notStrictEqual(p.payload.mat.m.buffer, src.buffer);
  assert.deepStrictEqual(Array.from(src), [1, 2, 3]);
  assert.strictEqual(p.payload.k, 5); assert.strictEqual(p.list.length, 1);
  // A running main-thread task sees the cancel flag.
  let seen = false;
  const d = T.submit({ name: "D", main: (onP, isC) => new Promise((res) => setTimeout(() => { seen = isC(); res(0); }, 20)) });
  d.cancel();
  await assert.rejects(d.promise, /Cancelled/);
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(seen, true);
});
