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
 *   - Louvain community detection (Blondel et al., J Stat Mech 2008) and Leiden community detection (Traag, Waltman and
 *     van Eck, Sci Rep 2019;9:5233: queue-based local moving, randomised refinement into well-connected sub-communities,
 *     aggregation) on a shared-neighbour kNN graph. Both keep a final connectivity repair as a safeguard; Leiden is written
 *     here from the paper, with modularity at resolution gamma as the quality function.
 *   - Principal curve (Hastie and Stuetzle, J Am Stat Assoc 1989) for one-dimensional pseudotime on the embedding.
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
      result() { return { embedding: emb, n, neighbors: k, minDist, spread, epochs, a, b, edges: head ? head.length : 0, knnIdx, knnDist }; },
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

  // ---------------------------------------------------------------- kNN community detection
  /**
   * Shared-neighbour graph from a k-nearest-neighbour table. Nodes i and j are joined when one is in the other's list;
   * the weight is the Jaccard overlap of their closed neighbourhoods (the node plus its k neighbours), so a pair of
   * neighbours always has weight > 0. Returns a symmetric CSR graph {n, off, nbr, w, self}.
   */
  function snnGraph(knnIdx, n, k) {
    const edge = new Map(), mark = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      mark[i] = i;
      for (let q = 0; q < k; q++) { const j = knnIdx[i * k + q]; if (j >= 0) mark[j] = i; }
      for (let q = 0; q < k; q++) {
        const j = knnIdx[i * k + q];
        if (j < 0 || j === i) continue;
        const key = i < j ? i * n + j : j * n + i;
        if (edge.has(key)) continue;
        let inter = 1; // j is in both closed sets
        for (let r = 0; r < k; r++) { const u = knnIdx[j * k + r]; if (u >= 0 && u !== j && mark[u] === i) inter++; }
        // |closed(i)| = |closed(j)| = k + 1, so the union is 2 (k + 1) minus the overlap.
        edge.set(key, inter / (2 * (k + 1) - inter));
      }
    }
    const deg = new Int32Array(n);
    edge.forEach((w, key) => { deg[Math.floor(key / n)]++; deg[key % n]++; });
    const off = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) off[i + 1] = off[i] + deg[i];
    const fill = off.slice(0, n), nbr = new Int32Array(off[n]), w = new Float64Array(off[n]);
    edge.forEach((wt, key) => { const a = Math.floor(key / n), b = key % n; nbr[fill[a]] = b; w[fill[a]++] = wt; nbr[fill[b]] = a; w[fill[b]++] = wt; });
    return { n, off, nbr, w, self: new Float64Array(n) };
  }

  /** Louvain modularity optimisation (Blondel et al. 2008: local moving, then aggregation, repeated) with a resolution gamma. */
  function louvainLevels(g0, gamma, R) {
    let g = g0, member = Int32Array.from({ length: g0.n }, (_, i) => i);
    const strengthOf = (g, v) => { let s = g.self[v]; for (let e = g.off[v]; e < g.off[v + 1]; e++) s += g.w[e]; return s; };
    for (let level = 0; level < 20; level++) {
      const n = g.n, comm = Int32Array.from({ length: n }, (_, i) => i), kv = new Float64Array(n), tot = new Float64Array(n);
      let m2 = 0;
      for (let v = 0; v < n; v++) { kv[v] = strengthOf(g, v); tot[v] = kv[v]; m2 += kv[v]; }
      if (!(m2 > 0)) break;
      const order = Array.from({ length: n }, (_, i) => i), wTo = new Float64Array(n), touched = [];
      let moved = true, any = false;
      for (let pass = 0; pass < 50 && moved; pass++) {
        moved = false;
        for (let i = n - 1; i > 0; i--) { const j = R.int(i + 1), q = order[i]; order[i] = order[j]; order[j] = q; }
        for (const v of order) {
          const old = comm[v];
          touched.length = 0;
          for (let e = g.off[v]; e < g.off[v + 1]; e++) { const c = comm[g.nbr[e]]; if (wTo[c] === 0) touched.push(c); wTo[c] += g.w[e]; }
          tot[old] -= kv[v];
          let best = old, bestGain = (wTo[old] || 0) - gamma * kv[v] * tot[old] / m2;
          for (const c of touched) { const gain = wTo[c] - gamma * kv[v] * tot[c] / m2; if (gain > bestGain + 1e-12) { bestGain = gain; best = c; } }
          tot[best] += kv[v];
          if (best !== old) { comm[v] = best; moved = true; any = true; }
          for (const c of touched) wTo[c] = 0;
        }
      }
      if (!any) break;
      const id = new Int32Array(n).fill(-1);
      let nc = 0;
      for (let v = 0; v < n; v++) if (id[comm[v]] < 0) id[comm[v]] = nc++;
      for (let i = 0; i < member.length; i++) member[i] = id[comm[member[i]]];
      // Aggregate: one node per community; internal weight (both directions) becomes a self-loop.
      const maps = Array.from({ length: nc }, () => new Map()), self = new Float64Array(nc);
      for (let v = 0; v < n; v++) {
        const a = id[comm[v]];
        self[a] += g.self[v];
        for (let e = g.off[v]; e < g.off[v + 1]; e++) {
          const b = id[comm[g.nbr[e]]];
          if (a === b) self[a] += g.w[e]; else maps[a].set(b, (maps[a].get(b) || 0) + g.w[e]);
        }
      }
      const off = new Int32Array(nc + 1);
      for (let c = 0; c < nc; c++) off[c + 1] = off[c] + maps[c].size;
      const nbr = new Int32Array(off[nc]), w = new Float64Array(off[nc]);
      for (let c = 0; c < nc; c++) { let p = off[c]; maps[c].forEach((wt, b) => { nbr[p] = b; w[p++] = wt; }); }
      const same = nc === n;
      g = { n: nc, off, nbr, w, self };
      if (same) break;
    }
    return member;
  }

  /**
   * Leiden community detection (Traag, Waltman and van Eck, Sci Rep 2019;9:5233) with the same quality function as the
   * Louvain code above (modularity with resolution gamma). Each level has three phases: (1) fast local moving with a
   * node queue (a node may also move to an empty community), (2) refinement, in which every coarse community is
   * re-partitioned from singletons by merging only well-connected nodes into well-connected sub-communities (randomly,
   * with probability proportional to exp(gain / theta), theta = 0.01), so each refined community is one connected
   * piece, and (3) aggregation of the refined communities into super-nodes that start inside their coarse community.
   * Levels repeat until the partition no longer changes. Returns the community id of every original node.
   */
  function leidenLevels(g0, gamma, R, theta) {
    const TH = theta > 0 ? theta : 0.01;
    let g = g0;
    const member = Int32Array.from({ length: g0.n }, (_, i) => i);
    let comm = Int32Array.from({ length: g0.n }, (_, i) => i);
    const strengthOf = (gr, v) => { let s = gr.self[v]; for (let e = gr.off[v]; e < gr.off[v + 1]; e++) s += gr.w[e]; return s; };
    const result = () => { const out = new Int32Array(g0.n); for (let i = 0; i < g0.n; i++) out[i] = comm[member[i]]; return out; };
    for (let level = 0; level < 30; level++) {
      const n = g.n, kv = new Float64Array(n), tot = new Float64Array(n), size = new Int32Array(n);
      let m2 = 0;
      for (let v = 0; v < n; v++) { kv[v] = strengthOf(g, v); m2 += kv[v]; }
      if (!(m2 > 0)) break;
      for (let v = 0; v < n; v++) { tot[comm[v]] += kv[v]; size[comm[v]]++; }
      const free = [];
      for (let c = n - 1; c >= 0; c--) if (size[c] === 0) free.push(c);
      // Phase 1: fast local moving with a queue.
      const queue = Array.from({ length: n }, (_, i) => i), inQ = new Uint8Array(n).fill(1), wTo = new Float64Array(n), touched = [];
      for (let i = n - 1; i > 0; i--) { const j = R.int(i + 1), q = queue[i]; queue[i] = queue[j]; queue[j] = q; }
      let head = 0, pops = 0;
      while (head < queue.length && pops++ < 60 * n) {
        const v = queue[head++]; inQ[v] = 0;
        if (head > 4096 && head * 2 > queue.length) { queue.splice(0, head); head = 0; }
        const old = comm[v];
        touched.length = 0;
        for (let e = g.off[v]; e < g.off[v + 1]; e++) { const c = comm[g.nbr[e]]; if (wTo[c] === 0) touched.push(c); wTo[c] += g.w[e]; }
        tot[old] -= kv[v]; size[old]--;
        let best = old, bestGain = (wTo[old] || 0) - gamma * kv[v] * tot[old] / m2;
        for (const c of touched) { const gain = wTo[c] - gamma * kv[v] * tot[c] / m2; if (gain > bestGain + 1e-12) { bestGain = gain; best = c; } }
        if (bestGain < -1e-12 && size[old] > 0 && free.length) {
          // Staying costs more than a community of its own (gain 0).
          best = free.pop(); bestGain = 0;
        }
        if (best !== old && size[old] === 0 && best >= 0) free.push(old);
        tot[best] += kv[v]; size[best]++;
        for (const c of touched) wTo[c] = 0;
        if (best !== old) {
          comm[v] = best;
          for (let e = g.off[v]; e < g.off[v + 1]; e++) { const u = g.nbr[e]; if (comm[u] !== best && !inQ[u]) { inQ[u] = 1; queue.push(u); } }
        }
      }
      // Renumber the coarse communities.
      const cid = new Int32Array(n).fill(-1);
      let nc = 0;
      for (let v = 0; v < n; v++) if (cid[comm[v]] < 0) cid[comm[v]] = nc++;
      for (let v = 0; v < n; v++) comm[v] = cid[comm[v]];
      if (nc === n) break; // every node is its own community: converged
      // Phase 2: refinement inside each coarse community.
      const ref = Int32Array.from({ length: n }, (_, i) => i), rTot = Float64Array.from(kv), rSize = new Int32Array(n).fill(1), cTot = new Float64Array(nc);
      for (let v = 0; v < n; v++) cTot[comm[v]] += kv[v];
      // rExt[r]: weight between refined community r and the rest of its coarse community.
      const rExt = new Float64Array(n);
      for (let v = 0; v < n; v++) for (let e = g.off[v]; e < g.off[v + 1]; e++) if (comm[g.nbr[e]] === comm[v]) rExt[v] += g.w[e];
      const order = Array.from({ length: n }, (_, i) => i), wR = new Float64Array(n), cand = [], prob = [];
      for (let i = n - 1; i > 0; i--) { const j = R.int(i + 1), q = order[i]; order[i] = order[j]; order[j] = q; }
      for (const v of order) {
        if (rSize[ref[v]] !== 1) continue;
        const C = comm[v];
        if (!(rExt[v] >= gamma * kv[v] * (cTot[C] - kv[v]) / m2 - 1e-12)) continue;
        touched.length = 0;
        for (let e = g.off[v]; e < g.off[v + 1]; e++) { const u = g.nbr[e]; if (comm[u] !== C) continue; const r = ref[u]; if (r === v) continue; if (wR[r] === 0) touched.push(r); wR[r] += g.w[e]; }
        cand.length = 0; prob.length = 0;
        let maxG = -Infinity;
        for (const r of touched) {
          if (!(rExt[r] >= gamma * rTot[r] * (cTot[C] - rTot[r]) / m2 - 1e-12)) continue;
          const gain = (wR[r] - gamma * kv[v] * rTot[r] / m2) / m2;
          if (gain >= 0) { cand.push(r); prob.push(gain); if (gain > maxG) maxG = gain; }
        }
        let pick = -1;
        if (cand.length) {
          let s = 0;
          for (let i = 0; i < cand.length; i++) { prob[i] = Math.exp((prob[i] - maxG) / TH); s += prob[i]; }
          let x = R.u() * s;
          for (let i = 0; i < cand.length; i++) { x -= prob[i]; if (x <= 0 || i === cand.length - 1) { pick = cand[i]; break; } }
        }
        if (pick >= 0) {
          const wvr = wR[pick];
          rExt[pick] = rExt[pick] + rExt[v] - 2 * wvr;
          rTot[pick] += kv[v]; rSize[pick]++; rSize[v] = 0;
          ref[v] = pick;
        }
        for (const r of touched) wR[r] = 0;
      }
      // Renumber refined communities.
      const rid = new Int32Array(n).fill(-1);
      let nr = 0;
      for (let v = 0; v < n; v++) if (rid[ref[v]] < 0) rid[ref[v]] = nr++;
      for (let v = 0; v < n; v++) ref[v] = rid[ref[v]];
      // Phase 3: aggregate the refined communities; each super-node starts in the coarse community of its members.
      const nextComm = new Int32Array(nr), maps = Array.from({ length: nr }, () => new Map()), self = new Float64Array(nr);
      for (let v = 0; v < n; v++) {
        const a = ref[v];
        nextComm[a] = comm[v];
        self[a] += g.self[v];
        for (let e = g.off[v]; e < g.off[v + 1]; e++) {
          const b = ref[g.nbr[e]];
          if (a === b) self[a] += g.w[e]; else maps[a].set(b, (maps[a].get(b) || 0) + g.w[e]);
        }
      }
      for (let i = 0; i < member.length; i++) member[i] = ref[member[i]];
      if (nr === n) break; // refinement merged nothing: the aggregate graph would be identical
      const off = new Int32Array(nr + 1);
      for (let c = 0; c < nr; c++) off[c + 1] = off[c] + maps[c].size;
      const nbr = new Int32Array(off[nr]), w = new Float64Array(off[nr]);
      for (let c = 0; c < nr; c++) { let p = off[c]; maps[c].forEach((wt, b) => { nbr[p] = b; w[p++] = wt; }); }
      g = { n: nr, off, nbr, w, self };
      comm = nextComm;
    }
    return result();
  }

  /** Modularity of a partition on a CSR graph (with resolution gamma). */
  function modularity(g, member, gamma) {
    let m2 = 0;
    const k = Math.max.apply(null, Array.from(member)) + 1, inW = new Float64Array(k), tot = new Float64Array(k);
    for (let v = 0; v < g.n; v++) {
      for (let e = g.off[v]; e < g.off[v + 1]; e++) { m2 += g.w[e]; tot[member[v]] += g.w[e]; if (member[g.nbr[e]] === member[v]) inW[member[v]] += g.w[e]; }
    }
    let q = 0;
    for (let c = 0; c < k; c++) q += inW[c] / m2 - (gamma || 1) * (tot[c] / m2) * (tot[c] / m2);
    return q;
  }

  /**
   * Community clustering of a kNN graph: shared-neighbour weights, Louvain at resolution gamma, a connectivity repair
   * (a community that is not one connected piece is split), and communities smaller than minSize merged into the
   * neighbouring community they share the most weight with. Returns {cluster (0-based, numbered by decreasing size),
   * k, modularity, resolution}. opts.method is "louvain" (default) or "leiden" (refinement phase, Traag et al. 2019).
   */
  function communityCluster(knnIdx, n, k, opts) {
    const o = opts || {}, gamma = o.resolution > 0 ? o.resolution : 1, R = rng(o.seed || 7);
    const g = snnGraph(knnIdx, n, k);
    let member = o.method === "leiden" ? leidenLevels(g, gamma, R) : louvainLevels(g, gamma, R);
    // Split communities into connected components of the graph.
    const comp = new Int32Array(n).fill(-1);
    let nc = 0;
    const stack = [];
    for (let s = 0; s < n; s++) {
      if (comp[s] >= 0) continue;
      comp[s] = nc; stack.push(s);
      while (stack.length) {
        const v = stack.pop();
        for (let e = g.off[v]; e < g.off[v + 1]; e++) { const u = g.nbr[e]; if (comp[u] < 0 && member[u] === member[s]) { comp[u] = nc; stack.push(u); } }
      }
      nc++;
    }
    member = comp;
    const minSize = o.minSize != null ? o.minSize : Math.max(10, Math.round(n * 0.002));
    for (let guard = 0; guard < 50; guard++) {
      const size = new Int32Array(nc);
      for (let i = 0; i < n; i++) size[member[i]]++;
      let small = -1;
      for (let c = 0; c < nc; c++) if (size[c] > 0 && size[c] < minSize && (small < 0 || size[c] < size[small])) small = c;
      if (small < 0) break;
      const link = new Map();
      for (let v = 0; v < n; v++) if (member[v] === small) for (let e = g.off[v]; e < g.off[v + 1]; e++) { const c = member[g.nbr[e]]; if (c !== small) link.set(c, (link.get(c) || 0) + g.w[e]); }
      let best = -1, bw = 0;
      link.forEach((wt, c) => { if (wt > bw) { bw = wt; best = c; } });
      if (best < 0) break; // isolated: nothing to merge into
      for (let v = 0; v < n; v++) if (member[v] === small) member[v] = best;
    }
    const cnt = new Map();
    for (let i = 0; i < n; i++) cnt.set(member[i], (cnt.get(member[i]) || 0) + 1);
    const ids = Array.from(cnt.keys()).sort((a, b) => cnt.get(b) - cnt.get(a) || a - b), map = new Map(ids.map((c, r) => [c, r]));
    const cluster = new Int32Array(n);
    for (let i = 0; i < n; i++) cluster[i] = map.get(member[i]);
    return { cluster, k: ids.length, modularity: modularity(g, cluster, gamma), resolution: gamma, method: o.method === "leiden" ? "leiden" : "louvain", edges: g.nbr.length / 2 };
  }

  // ---------------------------------------------------------------- automatic marker signatures
  /**
   * Positivity threshold per marker column of a transformed matrix: Otsu's threshold on a 64-bin histogram between the
   * 0.1th and 99.9th percentiles. A column counts as resolved (two populations) only when the smoothed histogram has a
   * valley at the threshold that is at most 70% of the lower of the two peaks and each side holds at least 1% of events;
   * otherwise thr is NaN and the marker is left out of the labels.
   */
  function markerThresholds(mat) {
    const { m, n, d } = mat, out = [];
    for (let j = 0; j < d; j++) {
      const v = new Float64Array(n);
      for (let i = 0; i < n; i++) v[i] = m[i * d + j];
      v.sort();
      const lo = v[Math.floor(n * 0.001)], hi = v[Math.min(n - 1, Math.floor(n * 0.999))], B = 64;
      if (!(hi > lo)) { out.push({ thr: NaN, resolved: false, frac: 0 }); continue; }
      const hist = new Float64Array(B);
      for (let i = 0; i < n; i++) { const x = m[i * d + j]; hist[Math.max(0, Math.min(B - 1, Math.floor((x - lo) / (hi - lo) * B)))]++; }
      let sumAll = 0;
      for (let b = 0; b < B; b++) sumAll += b * hist[b];
      let w0 = 0, s0 = 0, best = -1, bestAt = 0;
      for (let b = 0; b < B - 1; b++) {
        w0 += hist[b]; s0 += b * hist[b];
        const w1 = n - w0;
        if (w0 === 0 || w1 === 0) continue;
        const mu0 = s0 / w0, mu1 = (sumAll - s0) / w1, between = w0 * w1 * (mu0 - mu1) * (mu0 - mu1);
        if (between > best) { best = between; bestAt = b; }
      }
      const sm = new Float64Array(B), kern = [1, 2, 3, 2, 1];
      for (let b = 0; b < B; b++) { let s = 0, ws = 0; for (let q = -2; q <= 2; q++) { const c = b + q; if (c >= 0 && c < B) { s += kern[q + 2] * hist[c]; ws += kern[q + 2]; } } sm[b] = s / ws; }
      let pl = 0, pr = 0;
      for (let b = 0; b <= bestAt; b++) pl = Math.max(pl, sm[b]);
      for (let b = bestAt + 1; b < B; b++) pr = Math.max(pr, sm[b]);
      let valley = Infinity;
      for (let b = Math.max(0, bestAt - 1); b <= Math.min(B - 1, bestAt + 1); b++) valley = Math.min(valley, sm[b]);
      let nPos = 0;
      for (let b = bestAt + 1; b < B; b++) nPos += hist[b];
      const frac = nPos / n, thr = lo + (bestAt + 1) * (hi - lo) / B;
      out.push({ thr, resolved: valley <= 0.7 * Math.min(pl, pr) && frac >= 0.01 && frac <= 0.99, frac });
    }
    return out;
  }

  /**
   * Immunophenotype-style labels from per-cluster medians: "C1: CD45+ CD3+ CD4+ CD8-". A marker is called positive when the
   * cluster median is above its threshold; markers whose threshold is unresolved are left out. names are the display names.
   */
  function phenotypeLabels(medians, thresholds, names) {
    return medians.map((row, i) => {
      const parts = [];
      row.forEach((v, j) => { const t = thresholds[j]; if (t && t.resolved && isFinite(v)) parts.push(names[j] + (v > t.thr ? "+" : "-")); });
      const sig = parts.join(" ");
      return { id: "C" + (i + 1), signature: sig, label: "C" + (i + 1) + (sig ? ": " + sig : "") };
    });
  }

  // ---------------------------------------------------------------- principal curve pseudotime
  /**
   * Principal curve through 2D points (Hastie and Stuetzle, J Am Stat Assoc 1989): start from the first principal axis,
   * then alternate (1) projecting every point to its nearest place on the polyline, which gives an arc-length position,
   * and (2) replacing the curve by a local-linear Gaussian-kernel smooth of x and y against that position, until the mean
   * squared distance stops falling. pts: Float64Array/Float32Array xy pairs, n points; keep: optional Uint8Array mask
   * (points with 0 are ignored and get NaN); root: {x, y} of the start of the lineage, used only to orient the curve.
   * opts: {knots (60), span (0.1 of the curve length), iterations (20)}.
   * Returns {knots (xy), pt (0..1 per point, NaN when ignored), dist (distance to the curve), length, iterations, msd}.
   */
  function principalCurve(pts, n, keep, root, opts) {
    const o = opts || {}, K = o.knots || 60, span = o.span || 0.1, maxIt = o.iterations || 20;
    const idx = [];
    for (let i = 0; i < n; i++) if (!keep || keep[i]) idx.push(i);
    const N = idx.length;
    if (N < 10) return null;
    let mx = 0, my = 0;
    idx.forEach((i) => { mx += pts[i * 2]; my += pts[i * 2 + 1]; });
    mx /= N; my /= N;
    let sxx = 0, sxy = 0, syy = 0;
    idx.forEach((i) => { const dx = pts[i * 2] - mx, dy = pts[i * 2 + 1] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; });
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    let ux = Math.cos(ang), uy = Math.sin(ang);
    if (root && (root.x - mx) * ux + (root.y - my) * uy > 0) { ux = -ux; uy = -uy; }
    let tmin = Infinity, tmax = -Infinity;
    idx.forEach((i) => { const t = (pts[i * 2] - mx) * ux + (pts[i * 2 + 1] - my) * uy; tmin = Math.min(tmin, t); tmax = Math.max(tmax, t); });
    let cx = new Float64Array(K), cy = new Float64Array(K);
    for (let k = 0; k < K; k++) { const t = tmin + (tmax - tmin) * k / (K - 1); cx[k] = mx + ux * t; cy[k] = my + uy * t; }
    const s = new Float64Array(N), cum = new Float64Array(K);
    let prev = Infinity, msd = Infinity, L = 0, it = 0;
    const project = () => {
      cum[0] = 0;
      for (let k = 1; k < K; k++) cum[k] = cum[k - 1] + Math.hypot(cx[k] - cx[k - 1], cy[k] - cy[k - 1]);
      L = cum[K - 1];
      let tot = 0;
      for (let q = 0; q < N; q++) {
        const px = pts[idx[q] * 2], py = pts[idx[q] * 2 + 1];
        let bd = Infinity, bs = 0;
        for (let k = 0; k < K - 1; k++) {
          const ex = cx[k + 1] - cx[k], ey = cy[k + 1] - cy[k], len2 = ex * ex + ey * ey;
          let t = len2 > 0 ? ((px - cx[k]) * ex + (py - cy[k]) * ey) / len2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = px - cx[k] - t * ex, dy = py - cy[k] - t * ey, d2 = dx * dx + dy * dy;
          if (d2 < bd) { bd = d2; bs = cum[k] + t * Math.sqrt(len2); }
        }
        s[q] = bs; tot += bd;
      }
      return tot / N;
    };
    msd = project();
    for (it = 1; it <= maxIt; it++) {
      const h = Math.max(span * L, 1e-9), nx = new Float64Array(K), ny = new Float64Array(K);
      let smin = Infinity, smax = -Infinity;
      for (let q = 0; q < N; q++) { smin = Math.min(smin, s[q]); smax = Math.max(smax, s[q]); }
      for (let k = 0; k < K; k++) {
        const g = smin + (smax - smin) * k / (K - 1);
        let S0 = 0, S1 = 0, S2 = 0, Tx = 0, Ty = 0, Ux = 0, Uy = 0;
        for (let q = 0; q < N; q++) {
          const z = (s[q] - g) / h;
          if (z > 4 || z < -4) continue;
          const w = Math.exp(-0.5 * z * z), dt = s[q] - g, px = pts[idx[q] * 2], py = pts[idx[q] * 2 + 1];
          S0 += w; S1 += w * dt; S2 += w * dt * dt; Tx += w * px; Ty += w * py; Ux += w * dt * px; Uy += w * dt * py;
        }
        const den = S0 * S2 - S1 * S1;
        if (S0 <= 0) { nx[k] = cx[k]; ny[k] = cy[k]; continue; }
        if (Math.abs(den) < 1e-12 * S0 * S0 * h * h) { nx[k] = Tx / S0; ny[k] = Ty / S0; continue; }
        nx[k] = (S2 * Tx - S1 * Ux) / den; ny[k] = (S2 * Ty - S1 * Uy) / den;
      }
      cx = nx; cy = ny;
      msd = project();
      if (Math.abs(prev - msd) <= 1e-3 * msd) break;
      prev = msd;
    }
    const pt = new Float64Array(n).fill(NaN), dist = new Float64Array(n).fill(NaN);
    // Recompute distances at the final curve.
    for (let q = 0; q < N; q++) {
      const px = pts[idx[q] * 2], py = pts[idx[q] * 2 + 1];
      let bd = Infinity;
      for (let k = 0; k < K - 1; k++) {
        const ex = cx[k + 1] - cx[k], ey = cy[k + 1] - cy[k], len2 = ex * ex + ey * ey;
        let t = len2 > 0 ? ((px - cx[k]) * ex + (py - cy[k]) * ey) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = px - cx[k] - t * ex, dy = py - cy[k] - t * ey;
        bd = Math.min(bd, dx * dx + dy * dy);
      }
      pt[idx[q]] = L > 0 ? s[q] / L : 0; dist[idx[q]] = Math.sqrt(bd);
    }
    const knots = new Float64Array(K * 2);
    for (let k = 0; k < K; k++) { knots[k * 2] = cx[k]; knots[k * 2 + 1] = cy[k]; }
    return { knots, pt, dist, length: L, iterations: Math.min(it, maxIt), msd };
  }

  /** Reverse a fitted curve so that pseudotime runs the other way (the start becomes the end). */
  function reverseCurve(fit) {
    const K = fit.knots.length / 2, knots = new Float64Array(K * 2);
    for (let k = 0; k < K; k++) { knots[k * 2] = fit.knots[(K - 1 - k) * 2]; knots[k * 2 + 1] = fit.knots[(K - 1 - k) * 2 + 1]; }
    return Object.assign({}, fit, { knots, pt: fit.pt.map((v) => (isFinite(v) ? 1 - v : v)) });
  }

  /**
   * Smooth trend of a value against pseudotime (0..1): local-linear Gaussian kernel with bandwidth bw on a grid of
   * `points` positions. pt may contain NaN (ignored). Returns {x, y}.
   */
  function pseudotimeTrend(pt, vals, points, bw) {
    const P = points || 50, h = bw || 0.06, x = [], y = [];
    for (let g = 0; g < P; g++) {
      const gx = g / (P - 1);
      let S0 = 0, S1 = 0, S2 = 0, T = 0, U = 0;
      for (let i = 0; i < pt.length; i++) {
        if (!isFinite(pt[i]) || !isFinite(vals[i])) continue;
        const z = (pt[i] - gx) / h;
        if (z > 4 || z < -4) continue;
        const w = Math.exp(-0.5 * z * z), dt = pt[i] - gx;
        S0 += w; S1 += w * dt; S2 += w * dt * dt; T += w * vals[i]; U += w * dt * vals[i];
      }
      const den = S0 * S2 - S1 * S1;
      x.push(gx);
      y.push(S0 <= 0 ? NaN : Math.abs(den) < 1e-12 * S0 * S0 * h * h ? T / S0 : (S2 * T - S1 * U) / den);
    }
    return { x, y };
  }


  // ---------------------------------------------------------------- 6.0: marker heatmap, differential abundance, batch alignment
  /**
   * Z-score the cluster x marker median matrix. mode "col" standardises every marker across clusters (default), "row"
   * standardises every cluster across markers, "none" keeps the medians. Columns or rows without spread become 0.
   * Returns {z, mean, sd} where mean/sd belong to the standardised axis.
   */
  function zscoreMatrix(medians, mode) {
    const k = medians.length, d = k ? medians[0].length : 0, z = medians.map((r) => r.slice());
    if (mode === "none") return { z, mean: [], sd: [] };
    const stat = (vals) => {
      const v = vals.filter(isFinite), n = v.length;
      if (!n) return [0, 0];
      const m = v.reduce((a, b) => a + b, 0) / n;
      return [m, n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - m) * (b - m), 0) / (n - 1)) : 0];
    };
    const mean = [], sd = [];
    if (mode === "row") {
      for (let i = 0; i < k; i++) { const [m, s] = stat(medians[i]); mean.push(m); sd.push(s); for (let j = 0; j < d; j++) z[i][j] = isFinite(medians[i][j]) && s > 0 ? (medians[i][j] - m) / s : 0; }
    } else {
      for (let j = 0; j < d; j++) { const [m, s] = stat(medians.map((r) => r[j])); mean.push(m); sd.push(s); for (let i = 0; i < k; i++) z[i][j] = isFinite(medians[i][j]) && s > 0 ? (medians[i][j] - m) / s : 0; }
    }
    return { z, mean, sd };
  }

  /** Diverging blue-white-red colour for a z score clipped to +-limit, and a viridis-style colour for a 0..1 value. */
  function divergingColour(z, limit) {
    const t = Math.max(-1, Math.min(1, (isFinite(z) ? z : 0) / (limit || 2)));
    const lo = [49, 104, 168], mid = [247, 247, 247], hi = [196, 60, 54], a = t < 0 ? lo : hi, f = Math.abs(t);
    const c = mid.map((m, i) => Math.round(m + (a[i] - m) * f));
    return "rgb(" + c.join(",") + ")";
  }
  const VIRIDIS = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]];
  function viridisColour(v) {
    const t = Math.max(0, Math.min(1, isFinite(v) ? v : 0)) * (VIRIDIS.length - 1), i = Math.min(VIRIDIS.length - 2, Math.floor(t)), f = t - i;
    return "rgb(" + VIRIDIS[i].map((c, q) => Math.round(c + (VIRIDIS[i + 1][q] - c) * f)).join(",") + ")";
  }

  /**
   * Differential cluster abundance. freq[s][c] is the percentage of sample s that falls in cluster c (the unit of
   * replication is the FCS sample, never the event); groupOf[s] its group label. For every cluster: mean and SD of the
   * percentage per group, log2 fold change of each later group over the reference group (the first group unless `ref` is
   * given; a pseudo-count of 0.01 percentage points keeps empty clusters finite), and for two groups the Welch t test and the
   * Mann-Whitney U test, for three or more one-way ANOVA and Kruskal-Wallis (XK.biostats). A test needs at least two
   * samples in every compared group; otherwise p is null. Nothing is corrected for the number of clusters.
   */
  function differentialAbundance(freq, groupOf, bio, ref) {
    const groups = []; groupOf.forEach((g) => { if (groups.indexOf(g) < 0) groups.push(g); });
    const refG = ref && groups.indexOf(ref) >= 0 ? ref : groups[0], PSEUDO = 0.01;
    const k = freq.length ? freq[0].length : 0, rows = [];
    for (let c = 0; c < k; c++) {
      const per = groups.map((g) => { const v = []; freq.forEach((r, s) => { if (groupOf[s] === g && isFinite(r[c])) v.push(r[c]); }); const n = v.length, mean = n ? v.reduce((a, b) => a + b, 0) / n : NaN; return { group: g, n, mean, sd: n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1)) : NaN, values: v }; });
      const rp = per.find((x) => x.group === refG), lfc = per.filter((x) => x.group !== refG).map((x) => ({ group: x.group, log2fc: isFinite(x.mean) && isFinite(rp.mean) ? Math.log2((x.mean + PSEUDO) / (rp.mean + PSEUDO)) : NaN }));
      let param = null, rank = null;
      const ok = per.length >= 2 && per.every((x) => x.n >= 2);
      if (ok && bio) {
        if (per.length === 2) {
          const t = bio.ttest(per[0].values, per[1].values, "welch"), u = bio.mannWhitney(per[0].values, per[1].values);
          param = { test: "Welch's t test", p: t.p }; rank = { test: "Mann-Whitney U test", p: u.p };
        } else {
          const gs = per.map((x) => x.values), a = bio.oneWayAnova(gs), hh = bio.kruskalWallis(gs);
          param = { test: "One-way ANOVA", p: a.p }; rank = { test: "Kruskal-Wallis test", p: hh.p };
        }
      }
      rows.push({ cluster: c, per, log2fc: lfc, param, rank });
    }
    return { groups, ref: refG, rows };
  }
  function differentialCSV(res, names) {
    const q = (v) => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const head = ["Cluster"]; res.groups.forEach((g) => head.push(g + " mean %", g + " SD", g + " n"));
    res.groups.filter((g) => g !== res.ref).forEach((g) => head.push("log2FC " + g + " vs " + res.ref)); head.push("Welch or ANOVA p", "Mann-Whitney or Kruskal-Wallis p");
    const f = (v) => (isFinite(v) ? +v.toPrecision(5) : "");
    const lines = [head.map(q).join(",")];
    res.rows.forEach((r) => {
      const row = [names ? names[r.cluster] : "C" + (r.cluster + 1)];
      r.per.forEach((x) => row.push(f(x.mean), f(x.sd), x.n));
      r.log2fc.forEach((x) => row.push(f(x.log2fc))); row.push(r.param ? f(r.param.p) : "", r.rank ? f(r.rank.p) : "");
      lines.push(row.map(q).join(","));
    });
    return lines.join("\n") + "\n";
  }

  /** Quantile sketch: nq values at p = 0, 1/(nq-1), ..., 1 (type-7 interpolation) of the finite entries of `values`. */
  function quantileSketch(values, nq) {
    const v = []; for (let i = 0; i < values.length; i++) if (isFinite(values[i])) v.push(values[i]);
    v.sort((a, b) => a - b);
    const out = [], n = v.length; if (!n) return out;
    for (let i = 0; i < nq; i++) { const h = (n - 1) * i / (nq - 1), lo = Math.floor(h), hi = Math.min(n - 1, lo + 1); out.push(v[lo] + (h - lo) * (v[hi] - v[lo])); }
    return out;
  }
  /**
   * Monotone map through knots (xs[i] -> ys[i]). method "linear" is piecewise linear; "spline" is a monotone cubic Hermite
   * spline (Fritsch-Carlson), which keeps order and has no overshoot. Equal xs are merged. Beyond the first or last knot the
   * map is a shift (slope 1), so extreme events keep their distance from the end quantile.
   */
  function monotoneMap(xs, ys, method) {
    const X = [], Y = [];
    for (let i = 0; i < xs.length; i++) { if (X.length && xs[i] - X[X.length - 1] < 1e-12) { Y[Y.length - 1] = (Y[Y.length - 1] + ys[i]) / 2; continue; } X.push(xs[i]); Y.push(ys[i]); }
    const n = X.length;
    if (n < 2) { const sh = n ? Y[0] - X[0] : 0; return (x) => x + sh; }
    const dl = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) dl.push((Y[i + 1] - Y[i]) / (X[i + 1] - X[i]));
    if (method === "spline") {
      m[0] = dl[0]; m[n - 1] = dl[n - 2];
      for (let i = 1; i < n - 1; i++) m[i] = dl[i - 1] * dl[i] <= 0 ? 0 : (dl[i - 1] + dl[i]) / 2;
      for (let i = 0; i < n - 1; i++) {
        if (dl[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
        const a = m[i] / dl[i], b = m[i + 1] / dl[i], s = a * a + b * b;
        if (s > 9) { const tau = 3 / Math.sqrt(s); m[i] = tau * a * dl[i]; m[i + 1] = tau * b * dl[i]; }
      }
    }
    return (x) => {
      if (!isFinite(x)) return x;
      if (x <= X[0]) return x + (Y[0] - X[0]);
      if (x >= X[n - 1]) return x + (Y[n - 1] - X[n - 1]);
      let lo = 0, hi = n - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (X[mid] <= x) lo = mid; else hi = mid; }
      const hh = X[hi] - X[lo];
      if (method !== "spline") return Y[lo] + dl[lo] * (x - X[lo]);
      const t = (x - X[lo]) / hh, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * Y[lo] + (t3 - 2 * t2 + t) * hh * m[lo] + (-2 * t3 + 3 * t2) * Y[hi] + (t3 - t2) * hh * m[hi];
    };
  }
  /**
   * Batch alignment model for one channel. refs: {batch: values of the reference sample(s) pooled, transformed (asinh)}.
   * The goal distribution is the mean of the batches' quantile curves; every batch gets a monotone map from its own
   * reference quantiles to that goal (a simplified, per-channel form of the spline alignment of CytoNorm, which also
   * splits the cells into clusters first). Returns {goal, batches: {batch: {q, map}}}.
   */
  function alignmentModel(refs, nq, method) {
    nq = nq || 101;
    const names = Object.keys(refs), qs = {};
    names.forEach((b) => { qs[b] = quantileSketch(refs[b], nq); });
    const use = names.filter((b) => qs[b].length === nq);
    if (!use.length) return { goal: [], batches: {} };
    const goal = Array.from({ length: nq }, (_, i) => use.reduce((a, b) => a + qs[b][i], 0) / use.length);
    const batches = {};
    use.forEach((b) => { batches[b] = { q: qs[b], map: monotoneMap(qs[b], goal, method) }; });
    return { goal, batches };
  }
  /** Apply a map to a column in place of a copy. */
  function alignValues(values, map) { const out = new Float32Array(values.length); for (let i = 0; i < values.length; i++) out[i] = map(values[i]); return out; }

  XK.fcsCluster = { zscoreMatrix, divergingColour, viridisColour, differentialAbundance, differentialCSV, quantileSketch, monotoneMap, alignmentModel, alignValues, run, runSync, subsample, buildMatrix, standardize, somJob, metacluster, summarize, scaleColumns, umapJob, fitAB, pca2, snnGraph, leidenLevels, communityCluster, markerThresholds, phenotypeLabels, principalCurve, reverseCurve, pseudotimeTrend };
})(typeof globalThis !== "undefined" ? globalThis : this);
