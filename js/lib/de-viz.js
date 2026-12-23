/* Differential expression figures: pure functions, no DOM.
   - zscoreRows: per-gene Z score across samples, z = (x - mean) / SD (n - 1); a flat gene becomes all zeros.
   - hclust: agglomerative clustering with Euclidean distance and average (UPGMA) or complete linkage; returns the
     leaf order that puts similar genes next to each other, and the merge list.
   - maPoints: the MA plot coordinates, M = log2 fold change, A = mean of the two group means on the log2 scale.
   - topGenes: the genes a heatmap shows (significant ones first, by adjusted P, else the smallest adjusted P overall).
   Scope: clustering orders rows for reading; it is not a test, and the dendrogram is not drawn. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);

  /** Z score of every row across its columns. Non-finite cells count as the row mean (z = 0). */
  function zscoreRows(matrix) {
    return matrix.map((row) => {
      const ok = row.filter((v) => isFinite(v));
      if (ok.length < 2) return row.map(() => 0);
      const m = mean(ok);
      const sd = Math.sqrt(ok.reduce((s, v) => s + (v - m) * (v - m), 0) / (ok.length - 1));
      return row.map((v) => (isFinite(v) && sd > 1e-12 ? (v - m) / sd : 0));
    });
  }

  const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) * (a[i] - b[i]); return Math.sqrt(s); };

  /**
   * rows: array of numeric vectors. Returns {order, merges}: order is the leaf order of the dendrogram and merges lists
   * [leftCluster, rightCluster, height] in the order they were joined. Ties break toward the lower index, so the
   * result is deterministic. Intended for tens to a few hundred rows (O(n^3)).
   */
  function hclust(rows, opts) {
    const linkage = (opts && opts.linkage) || "average";
    const n = rows.length;
    if (n === 0) return { order: [], merges: [] };
    if (n === 1) return { order: [0], merges: [] };
    const D = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : dist(rows[i], rows[j]))));
    let clusters = Array.from({ length: n }, (_, i) => ({ id: i, members: [i], leaves: [i] }));
    const dd = (a, b) => D[a][b];
    const merges = [];
    let nextId = n;
    // Cluster distances are recomputed from the leaf distances, which keeps the code short and exact.
    const link = (A, B) => {
      let s = 0, mx = 0;
      for (const i of A.members) for (const j of B.members) { const d = dd(i, j); s += d; if (d > mx) mx = d; }
      return linkage === "complete" ? mx : s / (A.members.length * B.members.length);
    };
    while (clusters.length > 1) {
      let bi = 0, bj = 1, best = Infinity;
      for (let i = 0; i < clusters.length; i++) for (let j = i + 1; j < clusters.length; j++) {
        const d = link(clusters[i], clusters[j]);
        if (d < best - 1e-12) { best = d; bi = i; bj = j; }
      }
      const A = clusters[bi], B = clusters[bj];
      const merged = { id: nextId++, members: A.members.concat(B.members), leaves: A.leaves.concat(B.leaves) };
      merges.push([A.id, B.id, best]);
      clusters = clusters.filter((_, k) => k !== bi && k !== bj);
      clusters.push(merged);
    }
    return { order: clusters[0].leaves, merges };
  }

  /** One point per gene for the MA plot. a and b are the raw group values; lin says they are linear (log2(x + 1) is applied). */
  function maPoints(results, lin) {
    const tf = (v) => (lin ? Math.log2(Math.max(0, v) + 1) : v);
    return results.map((d) => {
      const m1 = mean(d.a.map(tf)), m2 = mean(d.b.map(tf));
      return { gene: d.gene, A: (m1 + m2) / 2, M: m2 - m1, fdr: d.fdr, st: d.st };
    });
  }

  /** The n genes a heatmap shows: significant genes by ascending adjusted P, topped up by the smallest adjusted P overall. */
  function topGenes(results, n) {
    const sorted = results.slice().sort((x, y) => x.fdr - y.fdr || Math.abs(y.log2FC) - Math.abs(x.log2FC));
    const sig = sorted.filter((d) => d.st && d.st !== "NS");
    const out = sig.slice(0, n);
    if (out.length < n) for (const d of sorted) { if (out.length >= n) break; if (!out.includes(d)) out.push(d); }
    return out;
  }

  /** Blue-white-red colour for a Z score clipped to +-limit. */
  function diverging(z, limit) {
    const t = Math.max(-1, Math.min(1, (isFinite(z) ? z : 0) / (limit || 2)));
    const lo = [49, 104, 168], mid = [247, 247, 247], hi = [196, 60, 54], a = t < 0 ? lo : hi, f = Math.abs(t);
    return "rgb(" + mid.map((m, i) => Math.round(m + (a[i] - m) * f)).join(",") + ")";
  }

  XK.deViz = { zscoreRows, hclust, maPoints, topGenes, diverging };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.deViz;
})(typeof globalThis !== "undefined" ? globalThis : this);
