// Three ways to combine a metadata filter with similarity search, so the
// trade-offs can be measured rather than argued about.

import { cosineSimilarity } from '../math/vector.js';

const rank = (items, q) =>
  items.map((it) => ({ id: it.id, score: cosineSimilarity(q, it.vector) })).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

/** Search everything, take the top k, THEN drop items that fail the filter. Can return fewer than k, even none. */
export function postFilterSearch(items, q, k, accept, { overfetch = 1 } = {}) {
  const meta = new Map(items.map((it) => [it.id, it]));
  return { results: rank(items, q).slice(0, k * overfetch).filter((r) => accept(meta.get(r.id))).slice(0, k), comparisons: items.length };
}

/** Drop items that fail the filter FIRST, then rank the rest. Exact, and costs one comparison per matching item. */
export function preFilterSearch(items, q, k, accept) {
  const pool = items.filter(accept);
  return { results: rank(pool, q).slice(0, k), comparisons: pool.length };
}

/** Fraction of items that pass a filter (its selectivity: 0.05 = "5% match"). */
export const selectivity = (items, accept) => (items.length === 0 ? 0 : items.filter(accept).length / items.length);
