// Step-by-step trace of "find the passages closest in meaning to a query".

import { makeStep } from '../trace.js';
import { cosineSimilarity } from '../math/vector.js';

/**
 * @param {ReturnType<import('./store.js').createEmbeddingStore>} store
 * @param {string} query
 * @param {{ k?: number }} [opts]
 */
export function traceNearest(store, query, { k = 3 } = {}) {
  if (!Number.isInteger(k) || k < 1) throw new RangeError('k must be a whole number of at least 1');
  const passages = store.entries.filter((e) => e.kind === 'passage');
  const q = store.embed(query); // throws a clear error if no known words
  const scored = passages.map((p) => ({ id: p.id, score: cosineSimilarity(q.vector, p.vector) }));
  const ranked = scored.slice().sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const top = ranked.slice(0, k);
  const base = { query, queryVector: q.vector, source: q.source, usedWords: q.usedWords, unknownWords: q.unknownWords, scores: null, ranked: null, top: null };
  const steps = [];

  steps.push(
    makeStep({
      state: { ...base, queryVector: null },
      operation: 'passages as points',
      codeLine: 1,
      metrics: { passages: passages.length, dimensions: store.dims },
      explanation: `Each of the ${passages.length} Acme passages was turned into a list of ${store.dims} numbers (an embedding). Passages with similar meaning have similar lists, so they sit close together.`,
    }),
  );

  steps.push(
    makeStep({
      state: base,
      operation: 'embed the query',
      codeLine: 2,
      highlights: ['query'],
      metrics: { passages: passages.length, dimensions: store.dims, 'query vector': q.source },
      explanation:
        q.source === 'precomputed'
          ? `The query "${query}" is embedded with the same model, so it lands among the passages it is most similar to.`
          : `This exact query wasn't precomputed, so its vector is approximated by averaging the vectors of its known words (${q.usedWords.join(', ')})${q.unknownWords.length ? `; unknown words ignored: ${q.unknownWords.join(', ')}` : ''}. A real system would run the embedding model on the query.`,
    }),
  );

  steps.push(
    makeStep({
      state: { ...base, scores: scored },
      operation: 'cosine similarity with every passage',
      codeLine: 3,
      highlights: passages.map((p) => p.id),
      metrics: { passages: passages.length, comparisons: passages.length, 'best score': ranked[0].score.toFixed(3) },
      explanation: `Compare the query's direction with every passage: cosine similarity is 1 for the same direction and near 0 for unrelated meaning. That is ${passages.length} comparisons (a real vector database uses an index to skip most of them).`,
    }),
  );

  steps.push(
    makeStep({
      state: { ...base, scores: scored, ranked },
      operation: 'sort by similarity',
      codeLine: 4,
      highlights: ranked.slice(0, 5).map((r) => r.id),
      metrics: { passages: passages.length, 'best score': ranked[0].score.toFixed(3), 'worst score': ranked.at(-1).score.toFixed(3) },
      explanation: 'Sort the passages from most to least similar.',
    }),
  );

  steps.push(
    makeStep({
      state: { ...base, scores: scored, ranked, top },
      operation: `keep the top ${k}`,
      codeLine: 5,
      highlights: top.map((r) => r.id),
      metrics: { k, 'top score': top[0].score.toFixed(3), [`#${k} score`]: top.at(-1).score.toFixed(3) },
      explanation: `The ${k} closest passages are the search results: "${top.map((r) => store.get(r.id).text.split('.')[0]).join('", "')}".`,
    }),
  );

  return { steps, top, ranked, query: q };
}
