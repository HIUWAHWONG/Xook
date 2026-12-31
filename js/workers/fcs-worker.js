/* Xook background worker for single-cell flow cytometry jobs: SOM, UMAP, community detection and k-NN projection.
 * Protocol (main -> worker): {id, type, payload}. Worker -> main: {id, kind: "progress", p, label},
 * {id, kind: "done", result} (typed arrays are transferred) or {id, kind: "error", message}.
 * A running job is stopped by terminating the worker (see js/lib/task-queue.js). Research Use Only. */
"use strict";
importScripts("../lib/fcs-cluster.js", "../lib/fcs-virtual.js");

const CL = self.XK.fcsCluster, V = self.XK.fcsVirtual;

/** Drive a cooperative job (step(budgetMs) / result()) to the end, reporting progress at most every 60 ms. */
function drive(id, job) {
  let last = 0, r;
  do {
    r = job.step(40);
    const now = Date.now();
    if (now - last > 60 || r.done) { last = now; self.postMessage({ id, kind: "progress", p: r.progress, label: r.label }); }
  } while (!r.done);
  return job.result();
}

const JOBS = {
  som: (id, p) => drive(id, CL.somJob(p.mat, p.opts)),
  umap: (id, p) => drive(id, CL.umapJob(p.mat, p.opts)),
  communities: (id, p) => { self.postMessage({ id, kind: "progress", p: 0.1, label: "Finding communities" }); return CL.communityCluster(p.knnIdx, p.n, p.k, p.opts); },
  knn: (id, p) => drive(id, V.knnJob(p.mat, p.k)),
  project: (id, p) => drive(id, V.projectJob(p.ref, p.cluster, p.embedding, p.query, p.opts)),
};

/** Every typed-array buffer found one level deep in a result, so it moves instead of being copied. */
function buffersOf(o, out) {
  if (!o || typeof o !== "object") return out;
  if (ArrayBuffer.isView(o)) { if (!out.includes(o.buffer)) out.push(o.buffer); return out; }
  Object.keys(o).forEach((k) => { const v = o[k]; if (v && typeof v === "object" && (ArrayBuffer.isView(v) || (v.constructor === Object && !Array.isArray(v)))) buffersOf(v, out); });
  return out;
}

self.onmessage = (e) => {
  const { id, type, payload } = e.data || {};
  try {
    if (!JOBS[type]) throw new Error("Unknown job: " + type);
    const result = JOBS[type](id, payload);
    self.postMessage({ id, kind: "done", result }, buffersOf(result, []));
  } catch (err) { self.postMessage({ id, kind: "error", message: String(err && err.message || err) }); }
};
