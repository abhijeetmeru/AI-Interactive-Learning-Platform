// A seeded, made-up collection of vectors grouped in clusters. It exists so
// index trade-offs (speed vs recall) can be measured on thousands of items,
// which the 29 Acme passages are too few to show. ILLUSTRATIVE data: the
// numbers say how the algorithm behaves on this shape of data, not on yours.

import { createRng } from '../random.js';
import { normalize } from '../math/vector.js';

/** Standard-normal number from two uniform ones (Box–Muller). */
function gaussian(rng) {
  const u = Math.max(rng(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/**
 * @param {{ n: number, dims: number, clusters: number, spread?: number, seed?: number }} o
 * @returns {{ id: string, vector: number[], cluster: number }[]} unit-length vectors
 */
export function clusteredVectors({ n, dims, clusters, spread = 0.35, seed = 1 }) {
  const rng = createRng(seed);
  const centres = Array.from({ length: clusters }, () => normalize(Array.from({ length: dims }, () => gaussian(rng))));
  return Array.from({ length: n }, (_, i) => {
    const c = i % clusters;
    const v = centres[c].map((x) => x + spread * gaussian(rng) / Math.sqrt(dims) * Math.sqrt(dims) * 0.3);
    return { id: `v${i}`, vector: Array.from(normalize(v)), cluster: c };
  });
}

/** Query vectors drawn from the same clusters (so every query has real neighbours). */
export function clusteredQueries({ count, dims, clusters, spread = 0.35, seed = 1 }) {
  return clusteredVectors({ n: count, dims, clusters, spread, seed: seed + 1000 }).map((q, i) => ({ id: `q${i}`, vector: q.vector }));
}
