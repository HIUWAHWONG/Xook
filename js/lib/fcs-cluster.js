/* High-dimensional flow cytometry: Self-Organizing Map clustering, hierarchical metaclustering and a UMAP embedding.
 *
 * Everything here is an open, published algorithm written out from the literature:
 *   - Self-Organizing Map (Kohonen, Biol Cybern 1982), trained online with a Gaussian neighbourhood on a rectangular grid,
 *     followed by agglomerative (Ward) metaclustering of the node codebook, as used for cytometry by Van Gassen et al.,
 *     Cytometry Part A 2015, doi:10.1002/cyto.a.22625.
 *   - Uniform Manifold Approximation and Projection (McInnes et al., J Open Source Softw 2018, doi:10.21105/joss.00861):
 *     exact k-nearest neighbours, fuzzy simplicial set with a per-point smoothed kernel, probabilistic union, and
 *     stochastic gradient descent with negative sampling on the low-dimensional cross-entropy. The layout starts from the
 *     first two principal components rather than a spectral embedding.
 *
 * The heavy parts are written as jobs: job.step(budgetMs) does a slice of work and returns {done, progress, label}.
 * run(job, onProgress) drives a job in short slices on the browser's timer, so the page stays responsive.
 * Everything is deterministic for a given seed.
 */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  const now = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { u, int: (n) => Math.floor(u() * n) };
  }

  /** Drive a job in slices of about budgetMs, yielding to the event loop between slices. Resolves with the job's result. */
  function run(job, onProgress, budgetMs) {
    const budget = budgetMs || 14;
    return new Promise((resolve, reject) => {
      const tick = () => {
        if (job.cancelled) { reject(new Error("Cancelled.")); return; }
        let r;
        try { r = job.step(budget); } catch (e) { reject(e); return; }
        if (onProgress) onProgress(r.progress, r.label);
        if (r.done) resolve(job.result()); else setTimeout(tick, 0);
      };
      tick();
    });
  }
  /** Run a job to the end without yielding (tests and small inputs). */
  function runSync(job) { let r; do { r = job.step(1e9); } while (!r.done); return job.result(); }

  /** Evenly spaced deterministic subsample of at most max indices out of n. */
  function subsample(n, max) {
    if (n <= max) return Array.from({ length: n }, (_, i) => i);
    const out = new Array(max);
    for (let i = 0; i < max; i++) out[i] = Math.floor((i + 0.5) * n / max);
    return out;
  }

  /**
   * Build the n x d matrix (row-major Float32Array) of transformed values.
   * columns: per-channel arrays, chans: indices, tf: (channelIndex) => function, rows: event indices.
   */
  function buildMatrix(columns, chans, tf, rows) {
    const n = rows.length, d = chans.length, m = new Float32Array(n * d);
    chans.forEach((c, j) => { const f = tf(c), col = columns[c]; for (let i = 0; i < n; i++) m[i * d + j] = f(col[rows[i]]); });
    return { m, n, d };
  }

  // ---------------------------------------------------------------- SOM
  /**
   * SOM job. opts: {xdim, ydim, rlen (passes over the data), seed, alphaStart, alphaEnd}.
   * The codebook starts from randomly chosen events. The neighbourhood radius falls linearly from half the larger grid
   * side to 0.5 (a single node) and the learning rate from alphaStart (0.05) to alphaEnd (0.01).
   */
  function somJob(mat, opts) {
    const o = opts || {};
    const { m, n, d } = mat, xd = o.xdim || 10, yd = o.ydim || 10, K = xd * yd, R = rng(o.seed || 1);
    const rlen = o.rlen || 10, a0 = o.alphaStart || 0.05, a1 = o.alphaEnd || 0.01;
    const r0 = Math.max(xd, yd) / 2, r1 = 0.5;
    const code = new Float32Array(K * d);
    for (let k = 0; k < K; k++) { const i = R.int(n); for (let j = 0; j < d; j++) code[k * d + j] = m[i * d + j]; }
    const total = rlen * n, order = new Int32Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    let t = 0, pass = -1, pos = 0;
    const shuffle = () => { for (let i = n - 1; i > 0; i--) { const j = R.int(i + 1), q = order[i]; order[i] = order[j]; order[j] = q; } };
    function bmu(base, buf) {
      let best = 0, bd = Infinity;
      for (let k = 0; k < K; k++) {
        let s = 0;
        for (let j = 0; j < d; j++) { const df = buf[base + j] - code[k * d + j]; s += df * df; }
        if (s < bd) { bd = s; best = k; }
      }
      return best;
    }
    return {
      step(budget) {
        const t0 = now();
        while (t < total && now() - t0 < budget) {
          if (pos === 0) { pass++; shuffle(); }
          const stop = Math.min(n, pos + 256);
          for (; pos < stop; pos++, t++) {
            const f = t / total, alpha = a0 + (a1 - a0) * f, rad = r0 + (r1 - r0) * f, two = 2 * rad * rad;
            const i = order[pos], b = bmu(i * d, m), bx = b % xd, by = Math.floor(b / xd);
            const reach = Math.ceil(rad * 2.5);
            for (let y = Math.max(0, by - reach); y <= Math.min(yd - 1, by + reach); y++) {
              for (let x = Math.max(0, bx - reach); x <= Math.min(xd - 1, bx + reach); x++) {
                const g = Math.exp(-((x - bx) * (x - bx) + (y - by) * (y - by)) / two);
                if (g < 0.01) continue;
                const k = y * xd + x, w = alpha * g;
                for (let j = 0; j < d; j++) code[k * d + j] += w * (m[i * d + j] - code[k * d + j]);
              }
            }
          }
          if (pos >= n) pos = 0;
        }
        return { done: t >= total, progress: Math.min(1, t / total), label: "Training the SOM" };
      },
      result() {
        const assign = new Int32Array(n), count = new Int32Array(K);
        for (let i = 0; i < n; i++) { const b = bmu(i * d, m); assign[i] = b; count[b]++; }
        return { code, xdim: xd, ydim: yd, k: K, d, assign, count };
      },
    };
  }

  /**
   * Ward agglomerative clustering of the SOM nodes (Lance-Williams update), cut at k clusters.
   * Empty nodes are left out of the tree and joined to the cluster of their nearest populated node.
   * Returns Int32Array of length K with a 0-based cluster id per node, numbered by decreasing cluster size.
   */
  function metacluster(som, k) {
    const { code, d, count } = som, K = som.k;
    const live = [];
    for (let i = 0; i < K; i++) if (count[i] > 0) live.push(i);
    const kk = Math.max(1, Math.min(k, live.length));
    const sq = (a, b) => { let s = 0; for (let j = 0; j < d; j++) { const df = code[a * d + j] - code[b * d + j]; s += df * df; } return s; };
    // Clusters are tracked by representative slot; D holds Ward distances for the current clusters.
    const m = live.length, size = live.map((i) => count[i]), members = live.map((i) => [i]), alive = new Array(m).fill(true);
    const D = Array.from({ length: m }, () => new Float64Array(m));
    for (let a = 0; a < m; a++) for (let b = a + 1; b < m; b++) { const v = (2 * size[a] * size[b] / (size[a] + size[b])) * sq(live[a], live[b]); D[a][b] = D[b][a] = v; }
    let nAlive = m;
    while (nAlive > kk) {
      let ba = -1, bb = -1, bv = Infinity;
      for (let a = 0; a < m; a++) { if (!alive[a]) continue; for (let b = a + 1; b < m; b++) if (alive[b] && D[a][b] < bv) { bv = D[a][b]; ba = a; bb = b; } }
      for (let c = 0; c < m; c++) {
        if (!alive[c] || c === ba || c === bb) continue;
        const tot = size[ba] + size[bb] + size[c];
        const v = ((size[ba] + size[c]) * D[ba][c] + (size[bb] + size[c]) * D[bb][c] - size[c] * D[ba][bb]) / tot;
        D[ba][c] = D[c][ba] = v;
      }
      size[ba] += size[bb]; members[ba] = members[ba].concat(members[bb]); alive[bb] = false; nAlive--;
    }
    const groups = [];
    for (let a = 0; a < m; a++) if (alive[a]) groups.push({ size: size[a], members: members[a] });
    groups.sort((p, q) => q.size - p.size);
    const map = new Int32Array(K).fill(-1);
    groups.forEach((g, id) => g.members.forEach((nd) => { map[nd] = id; }));
    for (let i = 0; i < K; i++) {
      if (map[i] >= 0) continue;
      let best = -1, bd = Infinity;
      for (const j of live) { const v = sq(i, j); if (v < bd) { bd = v; best = j; } }
      map[i] = best >= 0 ? map[best] : 0;
    }
    return map;
  }

  /**
   * Cluster summary: per-cluster median of every marker (on the transformed values), event counts, and per-sample
   * frequencies. sampleOf: optional Int32Array (sample index per row) and nSamples.
   */
  function summarize(mat, cluster, k, sampleOf, nSamples) {
    const { m, n, d } = mat, groups = Array.from({ length: k }, () => []);
    for (let i = 0; i < n; i++) groups[cluster[i]].push(i);
    const med = groups.map((rows) => {
      const r = [];
      for (let j = 0; j < d; j++) {
        const v = rows.map((i) => m[i * d + j]).sort((a, b) => a - b);
        r.push(v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : NaN);
      }
      return r;
    });
    const counts = groups.map((g) => g.length);
    let freq = null;
    if (sampleOf && nSamples > 0) {
      freq = Array.from({ length: nSamples }, () => new Array(k).fill(0));
      const tot = new Array(nSamples).fill(0);
      for (let i = 0; i < n; i++) { freq[sampleOf[i]][cluster[i]]++; tot[sampleOf[i]]++; }
      freq = freq.map((row, s) => row.map((v) => (tot[s] ? v / tot[s] * 100 : 0)));
    }
    return { medians: med, counts, freq };
  }

  /** Cluster x marker median heatmap values scaled 0..1 per marker (min-max over clusters), for display only. */
  function scaleColumns(medians) {
    const d = medians.length ? medians[0].length : 0, out = medians.map((r) => r.slice());
    for (let j = 0; j < d; j++) {
      let lo = Infinity, hi = -Infinity;
      medians.forEach((r) => { if (isFinite(r[j])) { lo = Math.min(lo, r[j]); hi = Math.max(hi, r[j]); } });
      out.forEach((r, i) => { r[j] = hi > lo && isFinite(medians[i][j]) ? (medians[i][j] - lo) / (hi - lo) : 0; });
    }
    return out;
  }

  // ---------------------------------------------------------------- UMAP
  /**
   * Fit a and b of 1 / (1 + a x^(2b)) to the target curve 1 for x <= minDist, exp(-(x - minDist) / spread) beyond it
   * (least squares, coarse-to-fine grid search; the same curve the reference method fits).
   */
  function fitAB(spread, minDist) {
    const xs = [], ys = [];
    for (let i = 1; i <= 300; i++) { const x = i * 3 * spread / 300; xs.push(x); ys.push(x <= minDist ? 1 : Math.exp(-(x - minDist) / spread)); }
    const sse = (a, b) => { let s = 0; for (let i = 0; i < xs.length; i++) { const f = 1 / (1 + a * Math.pow(xs[i], 2 * b)); s += (f - ys[i]) * (f - ys[i]); } return s; };
    let a = 1.5, b = 0.9, da = 1, db = 0.5, best = sse(a, b);
    for (let it = 0; it < 40; it++) {
      let moved = false;
      for (const [x, y] of [[da, 0], [-da, 0], [0, db], [0, -db], [da, db], [-da, -db], [da, -db], [-da, db]]) {
        const na = a + x, nb = b + y;
        if (na <= 0.01 || nb <= 0.05) continue;
        const v = sse(na, nb);
        if (v < best) { best = v; a = na; b = nb; moved = true; }
      }
      if (!moved) { da *= 0.5; db *= 0.5; }
    }
    return { a, b };
  }

  /** First two principal axes by power iteration with deflation on the d x d covariance (deterministic). */
  function pca2(mat) {
    const { m, n, d } = mat, mean = new Float64Array(d), C = Array.from({ length: d }, () => new Float64Array(d));
    for (let i = 0; i < n; i++) for (let j = 0; j < d; j++) mean[j] += m[i * d + j] / n;
    for (let i = 0; i < n; i++) for (let a = 0; a < d; a++) { const x = m[i * d + a] - mean[a]; for (let b = a; b < d; b++) C[a][b] += x * (m[i * d + b] - mean[b]) / n; }
    for (let a = 0; a < d; a++) for (let b = 0; b < a; b++) C[a][b] = C[b][a];
    const vecs = [];
    for (let c = 0; c < 2; c++) {
      let v = Array.from({ length: d }, (_, j) => 1 + 0.37 * ((j + 1 + c * 3) % 5));
      for (let it = 0; it < 80; it++) {
        const w = new Array(d).fill(0);
        for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) w[a] += C[a][b] * v[b];
        for (const u of vecs) { let dot = 0; for (let j = 0; j < d; j++) dot += w[j] * u[j]; for (let j = 0; j < d; j++) w[j] -= dot * u[j]; }
        const nr = Math.hypot.apply(null, w) || 1;
        v = w.map((x) => x / nr);
      }
      vecs.push(v);
    }
    const out = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) { let s = 0; for (let j = 0; j < d; j++) s += (m[i * d + j] - mean[j]) * vecs[c][j]; out[i * 2 + c] = s; }
    return out;
  }

  /**
   * UMAP job. opts: {neighbors (15), minDist (0.1), spread (1), epochs, seed, negative (5)}.
   * Stages: k-nearest neighbours (exact, brute force), fuzzy graph, layout epochs.
   */
  function umapJob(mat, opts) {
    const o = opts || {};
    const { m, n, d } = mat;
    const k = Math.max(2, Math.min(o.neighbors || 15, n - 1)), minDist = o.minDist == null ? 0.1 : o.minDist, spread = o.spread || 1;
    const epochs = o.epochs || (n <= 10000 ? 300 : 200), negRate = o.negative || 5, R = rng(o.seed || 42);
    const { a, b } = fitAB(spread, minDist);
    const knnIdx = new Int32Array(n * k), knnDist = new Float32Array(n * k);
    let stage = 0, row = 0, ep = 0;
    let head, tail, wts, epsPer, nextSample, emb;

    function knnRow(i) {
      const bd = new Float32Array(k).fill(Infinity), bi = new Int32Array(k).fill(-1);
      let worst = Infinity, worstAt = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        let s = 0;
        for (let q = 0; q < d; q++) { const df = m[i * d + q] - m[j * d + q]; s += df * df; if (s >= worst) break; }
        if (s < worst) {
          bd[worstAt] = s; bi[worstAt] = j;
          worst = -1;
          for (let q = 0; q < k; q++) if (bd[q] > worst) { worst = bd[q]; worstAt = q; }
        }
      }
      const ord = Array.from({ length: k }, (_, q) => q).sort((p, q) => bd[p] - bd[q]);
      ord.forEach((q, r) => { knnIdx[i * k + r] = bi[q]; knnDist[i * k + r] = Math.sqrt(bd[q]); });
    }

    function buildGraph() {
      const target = Math.log2(k), rows = [];
      const sigma = new Float64Array(n), rho = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        let r0 = 0;
        for (let q = 0; q < k; q++) if (knnDist[i * k + q] > 0) { r0 = knnDist[i * k + q]; break; }
        rho[i] = r0;
        let lo = 0, hi = Infinity, mid = 1;
        for (let it = 0; it < 64; it++) {
          let s = 0;
          for (let q = 0; q < k; q++) { const dd = knnDist[i * k + q] - r0; s += dd > 0 ? Math.exp(-dd / mid) : 1; }
          if (Math.abs(s - target) < 1e-5) break;
          if (s > target) { hi = mid; mid = (lo + hi) / 2; } else { lo = mid; mid = hi === Infinity ? mid * 2 : (lo + hi) / 2; }
        }
        sigma[i] = Math.max(mid, 1e-3);
      }
      const edge = new Map();
      for (let i = 0; i < n; i++) {
        for (let q = 0; q < k; q++) {
          const j = knnIdx[i * k + q];
          if (j < 0) continue;
          const dd = knnDist[i * k + q] - rho[i], w = dd > 0 ? Math.exp(-dd / sigma[i]) : 1;
          const key = i < j ? i * n + j : j * n + i, prev = edge.get(key);
          // Probabilistic t-conorm: a + b - a b for edges that are in both neighbour lists.
          edge.set(key, prev === undefined ? w : prev + w - prev * w);
        }
      }
      let maxW = 0;
      edge.forEach((w) => { if (w > maxW) maxW = w; });
      edge.forEach((w, key) => { if (w >= maxW / epochs) rows.push([Math.floor(key / n), key % n, w]); });
      head = new Int32Array(rows.length); tail = new Int32Array(rows.length); wts = new Float32Array(rows.length);
      rows.forEach((r, e) => { head[e] = r[0]; tail[e] = r[1]; wts[e] = r[2]; });
      epsPer = new Float32Array(rows.length); nextSample = new Float32Array(rows.length);
      for (let e = 0; e < rows.length; e++) { epsPer[e] = maxW / wts[e]; nextSample[e] = epsPer[e]; }
      // PCA initial layout, rescaled to a 20 x 20 box with a little deterministic jitter.
      const p = pca2(mat);
      let mx = 0;
      for (let i = 0; i < n * 2; i++) mx = Math.max(mx, Math.abs(p[i]));
      emb = new Float32Array(n * 2);
      for (let i = 0; i < n * 2; i++) emb[i] = (mx > 0 ? p[i] / mx * 10 : 0) + (R.u() - 0.5) * 1e-2;
    }

    const clip = (v) => (v > 4 ? 4 : v < -4 ? -4 : v);
    function epoch(e) {
      const alpha = 1 - e / epochs, E = head.length;
      for (let ed = 0; ed < E; ed++) {
        if (nextSample[ed] > e) continue;
        const i = head[ed], j = tail[ed];
        let dx = emb[i * 2] - emb[j * 2], dy = emb[i * 2 + 1] - emb[j * 2 + 1];
        const d2 = dx * dx + dy * dy;
        if (d2 > 0) {
          const coef = (-2 * a * b * Math.pow(d2, b - 1)) / (a * Math.pow(d2, b) + 1);
          const gx = clip(coef * dx) * alpha, gy = clip(coef * dy) * alpha;
          emb[i * 2] += gx; emb[i * 2 + 1] += gy; emb[j * 2] -= gx; emb[j * 2 + 1] -= gy;
        }
        const nneg = Math.floor((e - (nextSample[ed] - epsPer[ed])) / (epsPer[ed] / negRate));
        for (let q = 0; q < nneg; q++) {
          const r = R.int(n);
          if (r === i) continue;
          dx = emb[i * 2] - emb[r * 2]; dy = emb[i * 2 + 1] - emb[r * 2 + 1];
          const dd = dx * dx + dy * dy;
          const coef = dd > 0 ? (2 * b) / ((0.001 + dd) * (a * Math.pow(dd, b) + 1)) : 0;
          emb[i * 2] += (coef > 0 ? clip(coef * dx) : 4) * alpha; emb[i * 2 + 1] += (coef > 0 ? clip(coef * dy) : 4) * alpha;
        }
        nextSample[ed] += epsPer[ed];
      }
    }

    return {
      ab: { a, b },
      step(budget) {
        const t0 = now();
        if (stage === 0) {
          while (row < n && now() - t0 < budget) knnRow(row++);
          if (row >= n) stage = 1;
          return { done: false, progress: 0.35 * row / n, label: "Finding nearest neighbours" };
        }
        if (stage === 1) { buildGraph(); stage = 2; return { done: false, progress: 0.4, label: "Building the neighbour graph" }; }
        while (ep < epochs && now() - t0 < budget) epoch(ep++);
        return { done: ep >= epochs, progress: 0.4 + 0.6 * ep / epochs, label: "Optimising the layout" };
      },
      result() { return { embedding: emb, n, neighbors: k, minDist, spread, epochs, a, b, edges: head ? head.length : 0 }; },
    };
  }

  /**
   * Standardise a matrix in place: subtract the mean and divide by the SD per column (a simple, documented step so that
   * no channel dominates the distances). Returns the same object.
   */
  function standardize(mat) {
    const { m, n, d } = mat;
    for (let j = 0; j < d; j++) {
      let s = 0, s2 = 0;
      for (let i = 0; i < n; i++) { const v = m[i * d + j]; s += v; s2 += v * v; }
      const mu = s / n, sd = Math.sqrt(Math.max(0, s2 / n - mu * mu)) || 1;
      for (let i = 0; i < n; i++) m[i * d + j] = (m[i * d + j] - mu) / sd;
    }
    return mat;
  }

  XK.fcsCluster = { run, runSync, subsample, buildMatrix, standardize, somJob, metacluster, summarize, scaleColumns, umapJob, fitAB, pca2 };
})(typeof globalThis !== "undefined" ? globalThis : this);
