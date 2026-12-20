// Trace of a vector-database query: optional metadata filter, similarity to
// every remaining item (brute force), sort, top-k. Works with the Acme
// embedding store. The "comparisons" metric shows what an index (HNSW, later)
// is designed to avoid.

import { makeStep } from '../trace.js';
import { cosineSimilarity } from '../math/vector.js';

/**
 * @param {{ items: { id: string, vector: ArrayLike<number>, metadata: Record<string, any> }[], queryVector: number[], k: number,
 *           filter?: { field: string, value: any } | null, queryLabel: string }} o
 */
export function traceVectorSearch({ items, queryVector, k, filter = null, queryLabel }) {
  if (!Number.isInteger(k) || k < 1) throw new RangeError('k must be a whole number of at least 1');
  const eligible = filter ? items.filter((it) => it.metadata[filter.field] === filter.value) : items;
  const excluded = new Set(items.filter((it) => !eligible.includes(it)).map((it) => it.id));
  const scored = eligible.map((it) => ({ id: it.id, score: cosineSimilarity(queryVector, it.vector) }));
  const ranked = scored.slice().sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const top = ranked.slice(0, k);
  const base = { queryLabel, items: items.map((i) => ({ id: i.id, metadata: i.metadata })), excluded: [], scores: null, ranked: null, top: null, filter, k };
  const steps = [
    makeStep({ state: base, operation: 'the stored items', codeLine: 1, metrics: { items: items.length }, explanation: `The database holds ${items.length} items. Each has a vector (its meaning as numbers) and metadata (plain facts such as its department or type).` }),
  ];
  if (filter) {
    steps.push(
      makeStep({
        state: { ...base, excluded: [...excluded] },
        operation: `filter: ${filter.field} = "${filter.value}"`,
        codeLine: 2,
        highlights: eligible.map((e) => e.id),
        metrics: { items: items.length, 'still eligible': eligible.length },
        explanation: `A metadata filter keeps only items where ${filter.field} is "${filter.value}": ${eligible.length} of ${items.length} remain. Filtered-out items are never compared, so they can never be returned.`,
      }),
    );
  }
  steps.push(
    makeStep({
      state: { ...base, excluded: [...excluded], scores: scored },
      operation: 'compare the query with each item',
      codeLine: 3,
      highlights: eligible.map((e) => e.id),
      metrics: { comparisons: eligible.length, 'best score': ranked[0]?.score.toFixed(3) ?? '–' },
      explanation: `The query "${queryLabel}" is compared with every eligible item by cosine similarity: ${eligible.length} comparisons. (A real database uses an index to skip most of them.)`,
    }),
    makeStep({
      state: { ...base, excluded: [...excluded], scores: scored, ranked },
      operation: 'sort by similarity',
      codeLine: 4,
      highlights: ranked.slice(0, 5).map((r) => r.id),
      metrics: { comparisons: eligible.length },
      explanation: 'Sort from most to least similar.',
    }),
    makeStep({
      state: { ...base, excluded: [...excluded], scores: scored, ranked, top },
      operation: `return the top ${k}`,
      codeLine: 5,
      highlights: top.map((t) => t.id),
      metrics: { returned: top.length, 'top score': top[0]?.score.toFixed(3) ?? '–' },
      explanation: top.length ? `The ${top.length} closest items are returned, with their scores and metadata.` : 'No items match the filter, so nothing is returned.',
    }),
  );
  return { steps, result: { top, ranked, comparisons: eligible.length } };
}
