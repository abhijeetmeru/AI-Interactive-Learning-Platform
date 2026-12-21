// Module 15: the retrievers whose results the RAG-evaluation lessons
// measure. They search Acme's 14 customer passages (access "all"), the same
// index the "Ask Acme" project builds: BM25 without common words, vector
// search with the precomputed embeddings (questions that were not
// precomputed get the APPROXIMATE word-average vector), hybrid (RRF over
// both, pool 10) and hybrid followed by the SIMULATED stand-in reranker.
//
// Pure: pass in an embedding store (engine/embeddings/store.js).

import { createBM25, tokenizeNoStopwords } from '../search/bm25.js';
import { reciprocalRankFusion } from '../search/fusion.js';
import { standInRerank } from '../search/rerank.js';
import { allPassages } from '../../data/acme/corpus.js';

/** Acme's customer passages: the index every Module 15 retriever searches. */
export const CUSTOMER_INDEX = Object.freeze(allPassages().filter((p) => p.access === 'all').map((p) => Object.freeze({ id: p.id, heading: p.heading, text: p.text, page: p.page })));

/** The four retrievers, in the order the lessons show them. */
export const RETRIEVERS = Object.freeze({
  bm25: 'BM25 keyword search',
  vector: 'Vector search',
  hybrid: 'Hybrid (RRF, pool 10)',
  rerank: 'Hybrid + stand-in reranker',
});

/**
 * @param {{ embed: (t: string) => { vector: number[] }, get: (id: string) => { vector: ArrayLike<number> } }} store
 * @returns {{ search: (name: keyof typeof RETRIEVERS, query: string, k?: number) => { id: string, score: number }[], byId: Map<string, any>, bm25: any }}
 */
export function createRetrievers(store) {
  const byId = new Map(CUSTOMER_INDEX.map((p) => [p.id, p]));
  const bm25 = createBM25(CUSTOMER_INDEX.map((p) => ({ id: p.id, text: `${p.heading}: ${p.text}` })), { tokenize: tokenizeNoStopwords });
  const vectors = new Map(CUSTOMER_INDEX.map((p) => [p.id, store.get(p.id).vector]));
  const cos = (a, b) => {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  };
  const cache = new Map();
  function run(name, query) {
    const key = `${name}\u0000${query}`;
    if (cache.has(key)) return cache.get(key);
    let out;
    if (name === 'bm25') {
      const hits = bm25.search(query, CUSTOMER_INDEX.length).filter((r) => r.score > 0);
      out = hits.map((r) => ({ id: r.id, score: r.score }));
    } else if (name === 'vector') {
      const q = store.embed(query).vector;
      out = CUSTOMER_INDEX.map((p) => ({ id: p.id, score: cos(q, vectors.get(p.id)) })).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    } else if (name === 'hybrid') {
      out = reciprocalRankFusion([
        { name: 'keyword', ids: run('bm25', query).slice(0, 10).map((r) => r.id) },
        { name: 'vector', ids: run('vector', query).slice(0, 10).map((r) => r.id) },
      ]).map((r) => ({ id: r.id, score: r.score }));
    } else if (name === 'rerank') {
      const ids = run('hybrid', query).slice(0, 10).map((r) => r.id);
      const qv = store.embed(query).vector;
      out = standInRerank(query, ids.map((id) => ({ id, heading: byId.get(id).heading, text: byId.get(id).text, vector: vectors.get(id) })), qv, { idf: (t) => bm25.idf(t) }).map((r) => ({ id: r.id, score: r.score }));
    } else throw new RangeError(`Unknown retriever: ${name}`);
    cache.set(key, out);
    return out;
  }
  return { search: (name, query, k = 5) => run(name, query).slice(0, k), byId, bm25 };
}
