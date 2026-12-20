// Project vectors onto their two main directions of variation (PCA via power
// iteration) to draw them on a flat page. Deterministic. The 2-D picture is a
// shadow: distances in the full space are not exactly the distances drawn.

import { dot, norm, mean, subtract } from './vector.js';

function topComponent(rows, start) {
  let v = start.slice();
  for (let iter = 0; iter < 60; iter++) {
    const next = new Array(v.length).fill(0);
    for (const r of rows) {
      const c = dot(r, v);
      for (let i = 0; i < v.length; i++) next[i] += c * r[i];
    }
    const n = norm(next);
    if (n === 0) return v;
    v = next.map((x) => x / n);
  }
  return v;
}

/**
 * @param {number[][]} vectors
 * @returns {{ x: number, y: number }[]} each in [0, 1]
 */
export function project2D(vectors) {
  if (vectors.length === 0) return [];
  const mu = mean(vectors);
  const centred = vectors.map((v) => Array.from(subtract(v, mu)));
  const dims = mu.length;
  const seed1 = Array.from({ length: dims }, (_, i) => Math.sin(i + 1));
  const pc1 = topComponent(centred, seed1);
  const deflated = centred.map((r) => {
    const c = dot(r, pc1);
    return r.map((x, i) => x - c * pc1[i]);
  });
  const pc2 = topComponent(deflated, Array.from({ length: dims }, (_, i) => Math.cos(i + 2)));
  const xs = centred.map((r) => dot(r, pc1));
  const ys = centred.map((r) => dot(r, pc2));
  const scale = (a) => {
    const lo = Math.min(...a);
    const span = Math.max(...a) - lo || 1;
    return a.map((x) => (x - lo) / span);
  };
  const nx = scale(xs);
  const ny = scale(ys);
  return nx.map((x, i) => ({ x, y: ny[i] }));
}
