// The retrieval toolkit over the Acme passages, assembled from the pieces
// taught in Module 7: vector search, BM25 keyword search, hybrid search
// (Reciprocal Rank Fusion) and the simulated reranker. Lessons, checks and
// the "Ask Acme" project all use it so they agree with each other.

import { createBM25, tokenizeNoStopwords } from './bm25.js';
import { reciprocalRankFusion } from './fusion.js';
import { standInRerank } from './rerank.js';
import { loadAcmeEmbeddings } from '../embeddings/store.js';
import { allPassages } from '../../data/acme/corpus.js';

let cached = null;

export function loadAcmeSearch() {
  cached ??= loadAcmeEmbeddings().then((store) => {
    const passages = allPassages();
    const byId = new Map(passages.map((p) => [p.id, p]));
    const docs = passages.map((p) => ({ id: p.id, text: `${p.heading}. ${p.text}` }));
    const bm25Plain = createBM25(docs);
    const bm25Stop = createBM25(docs, { tokenize: tokenizeNoStopwords });
    const items = store.entries.filter((e) => e.kind === 'passage').map((e) => ({ id: e.id, vector: Array.from(e.vector) }));

    /** Vector search over all passages: [{ id, score }] best first. */
    const vector = (query, k = 5, { filter } = {}) =>
      store.nearest(store.embed(query).vector, { k, filter: filter ? (e) => filter(byId.get(e.id)) : undefined }).map((r) => ({ id: r.id, score: r.score }));
    /** BM25 keyword search (common words ignored by default). */
    const keyword = (query, k = 5, { stopwords = true } = {}) => (stopwords ? bm25Stop : bm25Plain).search(query, k);
    /** Hybrid: BM25 + vector merged with RRF. `pool` = how many each retriever contributes. */
    const hybrid = (query, k = 5, { pool = 10 } = {}) =>
      reciprocalRankFusion([{ name: 'keyword', ids: keyword(query, pool).map((r) => r.id) }, { name: 'vector', ids: vector(query, pool).map((r) => r.id) }]).slice(0, k);
    /** Rerank the given ids with the SIMULATED stand-in reranker. */
    const rerank = (query, ids, n = ids.length) =>
      standInRerank(
        query,
        ids.map((id) => ({ id, heading: byId.get(id).heading, text: byId.get(id).text, vector: store.get(id).vector })),
        store.embed(query).vector,
        { idf: (t) => bm25Stop.idf(t) },
      ).slice(0, n);
    return { store, passages, byId, docs, items, bm25Plain, bm25Stop, vector, keyword, hybrid, rerank, label: (id) => byId.get(id)?.heading ?? id };
  });
  return cached;
}
