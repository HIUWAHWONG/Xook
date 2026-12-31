/* Xook virtual concatenation, seeded stratified downsampling and k-NN projection for FCS data.
 * Pure functions plus one cooperative job. Nothing here copies a Float32Array event buffer: a virtual view only holds
 * references to each sample's columns. Research Use Only. */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  /** Small seeded generator (mulberry32). Same seed, same sequence, on every machine. */
  function prng(seed) {
    let a = (Number(seed) >>> 0) || 1;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { u, int: (n) => Math.floor(u() * n) };
  }

  /**
   * Choose at most `cap` events from each sample without replacement (partial Fisher-Yates), seeded per sample so one
   * sample's draw does not change when another sample is added. `pools` is an array of event-index arrays (or counts).
   * Returns one ascending Int32Array of chosen event indices per sample. A sample with fewer events than the cap keeps all
   * of them; it is never upsampled here (use project() to carry labels back to every event).
   */
  function stratifiedSample(pools, cap, seed) {
    const lim = Math.max(1, Math.floor(cap) || 1);
    return pools.map((p, si) => {
      const n = typeof p === "number" ? p : p.length, at = (i) => (typeof p === "number" ? i : p[i]);
      if (n <= lim) { const all = new Int32Array(n); for (let i = 0; i < n; i++) all[i] = at(i); return all; }
      const R = prng((Number(seed) >>> 0) + (si + 1) * 7919), idx = new Uint32Array(n);
      for (let i = 0; i < n; i++) idx[i] = i;
      for (let i = 0; i < lim; i++) { const j = i + R.int(n - i), q = idx[i]; idx[i] = idx[j]; idx[j] = q; }
      const out = new Int32Array(lim);
      for (let i = 0; i < lim; i++) out[i] = at(idx[i]);
      out.sort();
      return out;
    });
  }

  /**
   * A virtual concatenation: ordered members [{name, ds, tags}] viewed as one population. Holds references only.
   * `locate(i)` maps a global row to {s, e} (member, event); `column(name)` returns a getter by global row.
   */
  function virtualView(members) {
    const offsets = [0];
    members.forEach((m) => offsets.push(offsets[offsets.length - 1] + m.ds.count));
    const count = offsets[offsets.length - 1];
    function locate(i) {
      let lo = 0, hi = members.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (offsets[mid] <= i) lo = mid; else hi = mid - 1; }
      return { s: lo, e: i - offsets[lo] };
    }
    function column(name) {
      const cols = members.map((m) => { const j = m.ds.channels.findIndex((c) => c.name === name); return j < 0 ? null : m.ds.columns[j]; });
      return (i) => { const l = locate(i), c = cols[l.s]; return c ? c[l.e] : NaN; };
    }
    return { members, offsets, count, locate, column };
  }

  /** Tag keys used by any member, in first-seen order (for the metadata table). */
  function tagKeys(members) {
    const out = [];
    members.forEach((m) => Object.keys(m.tags || {}).forEach((k) => { if (!out.includes(k)) out.push(k); }));
    return out;
  }

  // ---------------------------------------------------------------- k-d tree and k-NN jobs
  /** Median-split k-d tree over the rows of ref {m, n, d}; leaves hold at most 12 rows. */
  function kdTree(ref) {
    const d = ref.d, order = new Int32Array(ref.n); for (let i = 0; i < ref.n; i++) order[i] = i;
    const LEAF = 12, nodes = [];
    (function build(lo, hi) {
      const id = nodes.length; nodes.push(null);
      if (hi - lo <= LEAF) { nodes[id] = { lo, hi }; return id; }
      let bd = 0, bs = -1;
      for (let j = 0; j < d; j++) { let mn = Infinity, mx = -Infinity; for (let i = lo; i < hi; i++) { const v = ref.m[order[i] * d + j]; if (v < mn) mn = v; if (v > mx) mx = v; } if (mx - mn > bs) { bs = mx - mn; bd = j; } }
      const sub = Array.from(order.subarray(lo, hi)).sort((a, b) => ref.m[a * d + bd] - ref.m[b * d + bd]);
      for (let i = 0; i < sub.length; i++) order[lo + i] = sub[i];
      const mid = (lo + hi) >> 1, split = ref.m[order[mid] * d + bd];
      const l = build(lo, mid), r = build(mid, hi);
      nodes[id] = { dim: bd, split, l, r };
      return id;
    })(0, ref.n);
    return { order, nodes };
  }
  /** Nearest-k searcher: set x (Float64Array d), call run(); results in bi (row ids, nearest first, -1 when fewer than k) and bd2 (squared distances). */
  function searcher(ref, tree, k) {
    const d = ref.d, { order, nodes } = tree, bd2 = new Float64Array(k), bi = new Int32Array(k), x = new Float64Array(d);
    function search(id) {
      const nd = nodes[id];
      if (nd.lo !== undefined) {
        for (let p = nd.lo; p < nd.hi; p++) {
          const r = order[p]; let s = 0;
          for (let j = 0; j < d; j++) { const t = ref.m[r * d + j] - x[j]; s += t * t; if (s >= bd2[k - 1]) break; }
          if (s < bd2[k - 1]) { let q = k - 1; while (q > 0 && bd2[q - 1] > s) { bd2[q] = bd2[q - 1]; bi[q] = bi[q - 1]; q--; } bd2[q] = s; bi[q] = r; }
        }
        return;
      }
      const diff = x[nd.dim] - nd.split, near = diff < 0 ? nd.l : nd.r, far = diff < 0 ? nd.r : nd.l;
      search(near);
      if (diff * diff < bd2[k - 1]) search(far);
    }
    return { x, bd2, bi, run() { bd2.fill(Infinity); bi.fill(-1); search(0); } };
  }

  /**
   * Project labels and embedding coordinates from a reference matrix (the downsampled subset) onto query events.
   * ref: {m, n, d} row-major Float32Array; cluster: Int32Array(n); embedding: Float32Array(2n).
   * query: {m, n, d}, same column order and transform. k neighbours (default 5): the cluster is the majority label, ties
   * broken by the nearest neighbour; the coordinates are the inverse-distance weighted mean of the neighbours' coordinates.
   * Cooperative job (step(budgetMs), result()), compatible with XK.fcsCluster.run.
   */
  function projectJob(ref, cluster, embedding, query, opts) {
    const o = opts || {}, k = Math.max(1, Math.min(o.k || 5, ref.n)), d = ref.d, nq = query.n, S = searcher(ref, kdTree(ref), k);
    const outCl = new Int32Array(nq), outEmb = new Float32Array(nq * 2), outConf = new Float32Array(nq);
    let done = 0;
    const nCl = cluster.length ? Math.max.apply(null, Array.from(cluster)) + 1 : 1;
    return {
      cancelled: false,
      step(budgetMs) {
        const t0 = Date.now();
        while (done < nq && Date.now() - t0 < budgetMs) {
          for (let j = 0; j < d; j++) S.x[j] = query.m[done * d + j];
          S.run();
          const votes = new Map(); let wx = 0, wy = 0, ws = 0;
          for (let q = 0; q < k; q++) {
            const r = S.bi[q]; if (r < 0) continue;
            const c = cluster[r]; votes.set(c, (votes.get(c) || 0) + 1);
            const w = 1 / (Math.sqrt(S.bd2[q]) + 1e-6); wx += w * embedding[2 * r]; wy += w * embedding[2 * r + 1]; ws += w;
          }
          let best = cluster[S.bi[0]], bv = votes.get(best) || 0;
          votes.forEach((v, c) => { if (v > bv) { bv = v; best = c; } });
          outCl[done] = best; outConf[done] = bv / k;
          outEmb[2 * done] = wx / ws; outEmb[2 * done + 1] = wy / ws;
          done++;
        }
        return { done: done >= nq, progress: nq ? done / nq : 1, label: "Projecting events" };
      },
      result() { return { cluster: outCl, embedding: outEmb, confidence: outConf, k, nClusters: nCl }; },
    };
  }

  /** k nearest neighbours of every row of mat among the other rows (Euclidean). Result: {knnIdx: Int32Array(n*k), n, k}. */
  function knnJob(mat, kk) {
    const k = Math.max(1, Math.min(kk || 30, mat.n - 1)), d = mat.d, n = mat.n, S = searcher(mat, kdTree(mat), k + 1), knnIdx = new Int32Array(n * k);
    let done = 0;
    return {
      cancelled: false,
      step(budgetMs) {
        const t0 = Date.now();
        while (done < n && Date.now() - t0 < budgetMs) {
          for (let j = 0; j < d; j++) S.x[j] = mat.m[done * d + j];
          S.run();
          let w = 0;
          for (let q = 0; q <= k && w < k; q++) if (S.bi[q] !== done && S.bi[q] >= 0) knnIdx[done * k + w++] = S.bi[q];
          while (w < k) knnIdx[done * k + w++] = done;
          done++;
        }
        return { done: done >= n, progress: n ? done / n : 1, label: "Finding neighbours" };
      },
      result() { return { knnIdx, n, k }; },
    };
  }

  /** Reference implementation by exhaustive search; used by tests and for tiny inputs. */
  function projectBrute(ref, cluster, embedding, query, k) {
    const out = new Int32Array(query.n), d = ref.d;
    for (let i = 0; i < query.n; i++) {
      const dist = [];
      for (let r = 0; r < ref.n; r++) { let s = 0; for (let j = 0; j < d; j++) { const t = ref.m[r * d + j] - query.m[i * d + j]; s += t * t; } dist.push([s, r]); }
      dist.sort((a, b) => a[0] - b[0]);
      const votes = new Map(); dist.slice(0, k).forEach(([, r]) => votes.set(cluster[r], (votes.get(cluster[r]) || 0) + 1));
      let best = cluster[dist[0][1]], bv = votes.get(best);
      votes.forEach((v, c) => { if (v > bv) { bv = v; best = c; } });
      out[i] = best;
    }
    return out;
  }

  XK.fcsVirtual = { prng, stratifiedSample, virtualView, tagKeys, projectJob, knnJob, projectBrute };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.fcsVirtual;
})(typeof window !== "undefined" ? window : globalThis);
