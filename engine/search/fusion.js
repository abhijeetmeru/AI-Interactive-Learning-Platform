// Merging ranked lists from different retrievers (for example keyword search
// and vector search). The scores of different retrievers are on different
// scales (BM25 might say 6.9, cosine 0.74), so adding them directly is
// meaningless. Reciprocal Rank Fusion uses only the *positions*.

/** Reciprocal Rank Fusion constant used in the original paper and most systems. */
export const RRF_K = 60;

/**
 * RRF: each list gives an item 1 / (k + rank), rank starting at 1; scores add.
 * @param {{ name: string, ids: string[] }[]} lists ranked best first
 * @returns {{ id: string, score: number, ranks: Record<string, number | null> }[]} best first (ties broken by id)
 */
export function reciprocalRankFusion(lists, { k = RRF_K, weights } = {}) {
  if (!(k > 0)) throw new RangeError('k must be positive');
  const total = new Map();
  for (const [li, list] of lists.entries()) {
    const w = weights?.[li] ?? 1;
    list.ids.forEach((id, i) => total.set(id, (total.get(id) ?? 0) + w / (k + i + 1)));
  }
  return [...total]
    .map(([id, score]) => ({ id, score, ranks: Object.fromEntries(lists.map((l) => [l.name, l.ids.indexOf(id) === -1 ? null : l.ids.indexOf(id) + 1])) }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/** Scale scores to 0–1 within one list (best = 1, worst = 0). A list of equal scores becomes all 1. */
export function minMaxNormalize(scored) {
  if (scored.length === 0) return [];
  const hi = Math.max(...scored.map((s) => s.score));
  const lo = Math.min(...scored.map((s) => s.score));
  return scored.map((s) => ({ id: s.id, score: hi === lo ? 1 : (s.score - lo) / (hi - lo) }));
}

/**
 * Weighted score fusion: normalise each list to 0–1, then add weight × score.
 * More tunable than RRF but sensitive to each score distribution.
 * @param {{ name: string, scored: { id: string, score: number }[], weight?: number }[]} lists
 */
export function weightedFusion(lists) {
  const total = new Map();
  for (const l of lists) for (const s of minMaxNormalize(l.scored)) total.set(s.id, (total.get(s.id) ?? 0) + (l.weight ?? 1) * s.score);
  return [...total].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
