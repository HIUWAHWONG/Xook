/* Xook background task queue: runs heavy single-cell jobs in one Web Worker, one at a time, with a compact progress
 * pill (task name, percent, elapsed time, Cancel). Where a worker cannot start (very old browser, blocked file URL),
 * the task's own main-thread runner is used instead, so every feature still works. Research Use Only. */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};
  const WORKER_URL = "js/workers/fcs-worker.js";

  let worker = null, workerOk = typeof Worker !== "undefined";
  const queue = [];
  let active = null, tick = 0, pill = null, idle = 0;

  /** Typed arrays one level deep in a payload, cloned so the caller keeps its own copy, then listed for transfer. */
  function prepare(payload) {
    const out = {}, list = [];
    const take = (v) => { if (ArrayBuffer.isView(v)) { const c = v.slice(); list.push(c.buffer); return c; } return v; };
    Object.keys(payload || {}).forEach((k) => {
      const v = payload[k];
      if (v && typeof v === "object" && !ArrayBuffer.isView(v) && !Array.isArray(v)) { const o = {}; Object.keys(v).forEach((q) => { o[q] = take(v[q]); }); out[k] = o; } else out[k] = take(v);
    });
    return { payload: out, list };
  }

  function spawn() {
    if (worker || !workerOk) return worker;
    try {
      worker = new Worker(WORKER_URL + (XK.buildId ? "?v=" + XK.buildId : ""));
      worker.onerror = () => { if (active && !active.gotMessage) { workerOk = false; killWorker(); fallBack(active); } };
    } catch (e) { workerOk = false; worker = null; }
    return worker;
  }
  function killWorker() { if (worker) { worker.terminate(); worker = null; } }

  function finish(t, err, res) {
    if (active !== t) return;
    active = null; clearInterval(tick); tick = 0;
    if (err) t.reject(err); else t.resolve(res);
    render(); next();
    // An idle worker is released after 30 s so a finished analysis does not keep a thread and its arrays alive.
    if (!active && !queue.length) { clearTimeout(idle); idle = setTimeout(() => { if (!active && !queue.length) killWorker(); }, 30000); }
  }

  function fallBack(t) {
    // Main-thread runner: a cooperative job driven in short slices (XK.fcsCluster.run).
    t.mode = "main";
    Promise.resolve().then(() => t.spec.main((p, l) => setProgress(t, p, l), () => t.cancelled)).then((r) => finish(t, null, r), (e) => finish(t, e));
  }

  function setProgress(t, p, label) { t.p = p; if (label) t.label = label; if (t.spec.onProgress) t.spec.onProgress(p, label); render(); }

  function start(t) {
    clearTimeout(idle);
    active = t; t.t0 = Date.now(); t.p = 0; render();
    tick = setInterval(render, 500);
    const w = t.spec.type && spawn();
    if (!w) { fallBack(t); return; }
    t.mode = "worker";
    const prep = prepare(t.spec.payload);
    w.onmessage = (e) => {
      const m = e.data || {};
      if (!active || m.id !== t.id) return;
      t.gotMessage = true;
      if (m.kind === "progress") setProgress(t, m.p, m.label);
      else if (m.kind === "done") finish(t, null, m.result);
      else if (m.kind === "error") finish(t, new Error(m.message));
    };
    try { w.postMessage({ id: t.id, type: t.spec.type, payload: prep.payload }, prep.list); } catch (e) { workerOk = false; killWorker(); fallBack(t); }
  }

  function next() { if (!active && queue.length) start(queue.shift()); }

  let seq = 0;
  /**
   * Queue a task. spec: {name, type, payload, main(onProgress, isCancelled), onProgress?}. `type` and `payload` describe the worker job
   * (typed arrays in payload are copied and the copies transferred); `main` is the equivalent main-thread runner.
   * Returns {promise, cancel()}; a cancelled task rejects with Error("Cancelled.").
   */
  function submit(spec) {
    const t = { id: ++seq, spec, cancelled: false, p: 0, label: "" };
    t.promise = new Promise((resolve, reject) => { t.resolve = resolve; t.reject = reject; });
    t.cancel = () => cancel(t);
    queue.push(t); render(); next();
    return { promise: t.promise, cancel: t.cancel };
  }
  function cancel(t) {
    if (t.cancelled) return;
    t.cancelled = true;
    const i = queue.indexOf(t);
    if (i >= 0) { queue.splice(i, 1); t.reject(new Error("Cancelled.")); render(); return; }
    if (active === t) { if (t.mode === "worker") killWorker(); finish(t, new Error("Cancelled.")); }
  }
  function cancelAll() { queue.slice().forEach(cancel); if (active) cancel(active); }

  // ---- progress pill ----
  const fmt = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  function render() {
    if (!pill) return;
    const t = active;
    pill.el.hidden = !t;
    if (!t) return;
    const pct = Math.max(0, Math.min(100, Math.round((t.p || 0) * 100)));
    pill.name.textContent = t.spec.name + (t.label && t.label !== t.spec.name ? ": " + t.label : "");
    pill.name.title = pill.name.textContent;
    pill.pct.textContent = pct + "%";
    pill.bar.style.width = pct + "%";
    pill.time.textContent = fmt(Date.now() - t.t0);
    pill.more.textContent = queue.length ? "+" + queue.length + " queued" : "";
    pill.more.hidden = !queue.length;
    pill.el.setAttribute("aria-label", t.spec.name + " " + pct + " percent");
  }
  /** Build the pill element once; the caller places it in the workbench header. */
  function pillEl() {
    if (pill) return pill.el;
    const h = (cls, tag) => { const e = document.createElement(tag || "span"); e.className = cls; return e; };
    const el = h("task-pill", "div"); el.hidden = true; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
    const bar = h("task-pill-bar"), fill = h("task-pill-fill"); bar.appendChild(fill);
    const name = h("task-pill-name"), pct = h("task-pill-pct"), time = h("task-pill-time"), more = h("task-pill-more");
    const btn = h("task-pill-cancel", "button"); btn.type = "button"; btn.textContent = "Cancel"; btn.title = "Stop this task now";
    btn.addEventListener("click", () => { if (active) cancel(active); });
    el.append(name, pct, bar, time, more, btn);
    pill = { el, name, pct, bar: fill, time, more };
    return el;
  }

  XK.tasks = { submit, cancelAll, pillEl, isBusy: () => !!active || queue.length > 0, _prepare: prepare };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.tasks;
})(typeof window !== "undefined" ? window : globalThis);
