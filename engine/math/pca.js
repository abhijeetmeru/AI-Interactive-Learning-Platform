// Principal Component Analysis (PCA) to draw high-dimensional embeddings on a
// 2D screen. PCA finds the directions along which the points spread out the
// most and projects onto them. A 2D picture of 384-dimensional vectors
// necessarily loses information: two points can look close in 2D while
// being far apart in the full space, so similarity scores are always
// computed on the full vectors, never on the 2D positions.

import { dot, norm } from './vector.js';

/**
 * @param {ArrayLike<number>[]} vectors
 * @param {{ components?: number, iterations?: number }} [opts]
 * @returns {{ mean: number[], components: number[][], explained: number[], project: (v: ArrayLike<number>) => number[] }}
 */
export function fitPCA(vectors, { components = 2, iterations = 200 } = {}) {
  if (vectors.length < 2) throw new RangeError('PCA needs at least two vectors');
  const dims = vectors[0].length;
  const mean = new Array(dims).fill(0);
  for (const v of vectors) for (let d = 0; d < dims; d++) mean[d] += v[d] / vectors.length;
  const centered = vectors.map((v) => Array.from(v, (x, d) => x - mean[d]));
  const totalVariance = centered.reduce((s, v) => s + dot(v, v), 0);

  const comps = [];
  const explained = [];
  let data = centered;
  for (let c = 0; c < components; c++) {
    // Power iteration on the covariance matrix XᵀX without forming it:
    // w ← Xᵀ(Xw), normalized. Deterministic start vector.
    let w = Array.from({ length: dims }, (_, d) => 1 / Math.sqrt(dims) + (d % 7) * 1e-3);
    for (let it = 0; it < iterations; it++) {
      const xw = data.map((row) => dot(row, w));
      const next = new Array(dims).fill(0);
      data.forEach((row, i) => {
        for (let d = 0; d < dims; d++) next[d] += row[d] * xw[i];
      });
      const n = norm(next);
      if (n === 0) break;
      w = next.map((x) => x / n);
    }
    // Fix the sign so results don't flip between runs: largest |entry| positive.
    let maxIdx = 0;
    for (let d = 1; d < dims; d++) if (Math.abs(w[d]) > Math.abs(w[maxIdx])) maxIdx = d;
    if (w[maxIdx] < 0) w = w.map((x) => -x);
    const variance = data.reduce((s, row) => s + dot(row, w) ** 2, 0);
    comps.push(w);
    explained.push(totalVariance === 0 ? 0 : variance / totalVariance);
    // Deflate: remove this direction before finding the next one.
    data = data.map((row) => {
      const p = dot(row, w);
      return row.map((x, d) => x - p * w[d]);
    });
  }

  return {
    mean,
    components: comps,
    explained,
    project: (v) => comps.map((w) => {
      let s = 0;
      for (let d = 0; d < dims; d++) s += (v[d] - mean[d]) * w[d];
      return s;
    }),
  };
}
