// Retrieval metrics. `results` is a ranked list of ids (best first);
// `relevant` is the set of ids that are actually relevant.

/** Recall@k: what fraction of all relevant items appear in the top k. 3 relevant, 2 in top 5 → 2/3. */
export function recallAtK(results, relevant, k) {
  const rel = new Set(relevant);
  if (rel.size === 0) throw new RangeError('recallAtK needs at least one relevant item');
  const hits = results.slice(0, k).filter((id) => rel.has(id)).length;
  return hits / rel.size;
}

/** Precision@k: what fraction of the top k are relevant. */
export function precisionAtK(results, relevant, k) {
  if (k < 1) throw new RangeError('k must be ≥ 1');
  const rel = new Set(relevant);
  return results.slice(0, k).filter((id) => rel.has(id)).length / k;
}

/** Reciprocal rank: 1 / position of the first relevant result (0 if none). First relevant at position 2 → 1/2. */
export function reciprocalRank(results, relevant) {
  const rel = new Set(relevant);
  const i = results.findIndex((id) => rel.has(id));
  return i === -1 ? 0 : 1 / (i + 1);
}

/** Mean Reciprocal Rank over many queries: [{ results, relevant }]. */
export function meanReciprocalRank(queries) {
  if (queries.length === 0) throw new RangeError('MRR needs at least one query');
  return queries.reduce((s, q) => s + reciprocalRank(q.results, q.relevant), 0) / queries.length;
}

/**
 * nDCG@k with graded relevance. DCG = Σ (2^rel − 1) / log2(position + 1);
 * nDCG = DCG / DCG of the ideal ordering. 1 = perfect order.
 * @param {string[]} results
 * @param {Record<string, number>} grades id → relevance grade (0 = not relevant)
 * @param {number} k
 */
export function ndcgAtK(results, grades, k) {
  const gain = (g) => 2 ** g - 1;
  const dcg = results.slice(0, k).reduce((s, id, i) => s + gain(grades[id] ?? 0) / Math.log2(i + 2), 0);
  const ideal = Object.values(grades)
    .filter((g) => g > 0)
    .sort((a, b) => b - a)
    .slice(0, k)
    .reduce((s, g, i) => s + gain(g) / Math.log2(i + 2), 0);
  return ideal === 0 ? 0 : dcg / ideal;
}
