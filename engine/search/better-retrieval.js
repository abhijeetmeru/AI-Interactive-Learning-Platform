// The Module 8 toolkit over the Acme data: sentence-sized chunks (plain, with
// their heading, or with a context sentence), keyword and approximate-vector
// search over them, parent lookup, token counts and one evaluation helper.
// Lessons, checks and visualizations all use it so they agree.
//
// Why most Module 8 measurements use keyword search (BM25): every Module 8
// technique creates NEW text (a rewritten query, a pretend answer, a chunk
// with context). The course cannot run an embedding model offline, so new
// text only gets an APPROXIMATE vector (an average of word vectors). Those
// are shown where useful and always labelled, but BM25 is exact, so its
// numbers show what each technique changes without that extra blur.

import { loadAcmeSearch } from './acme-search.js';
import { createBM25, tokenizeNoStopwords } from './bm25.js';
import { sentenceChunks, parentOf } from './sentence-chunks.js';
import { situateChunk, contextualText } from './contextual.js';
import { parentsOf } from './parent-child.js';
import { cosineSimilarity } from '../math/vector.js';
import { loadRealTokenizer } from '../tokenizer/real.js';
import { recallAtK, reciprocalRank, meanReciprocalRank } from '../evals/retrieval-metrics.js';

/**
 * Recall@k, MRR, hits in the top k and per-case reciprocal ranks.
 * @param {{ query: string, relevant: readonly string[] }[]} cases
 * @param {(query: string, c: any) => string[]} run ids, best first
 * @param {number} [k]
 */
export function evaluateRuns(cases, run, k = 3) {
  const rows = cases.map((c) => ({ results: run(c.query, c), relevant: c.relevant }));
  return {
    recall: rows.reduce((a, r) => a + recallAtK(r.results, r.relevant, k), 0) / rows.length,
    mrr: meanReciprocalRank(rows),
    hits: rows.filter((r) => r.results.slice(0, k).some((id) => r.relevant.includes(id))).length,
    rr: rows.map((r) => reciprocalRank(r.results, r.relevant)),
    top: rows.map((r) => r.results[0] ?? null),
  };
}

let cached = null;

export function loadBetterRetrieval() {
  cached ??= Promise.all([loadAcmeSearch(), loadRealTokenizer()]).then(([s, tokenizer]) => {
    const chunks = sentenceChunks(s.passages);
    const chunkById = new Map(chunks.map((c) => [c.id, c]));
    const variants = {
      raw: (c) => c.text,
      heading: (c) => `${c.heading}. ${c.text}`,
      context: (c) => contextualText(c, situateChunk(c)),
    };
    const indexText = (c, index) => variants[index](c);
    const bm25 = Object.fromEntries(Object.keys(variants).map((v) => [v, createBM25(chunks.map((c) => ({ id: c.id, text: variants[v](c) })), { tokenize: tokenizeNoStopwords })]));

    /** Approximate vector for any text, or null if none of its words are known. */
    const approx = (text) => {
      try {
        return s.store.embedApproximate(text).vector;
      } catch {
        return null;
      }
    };
    const chunkVectors = {};
    const vectorsFor = (index) => (chunkVectors[index] ??= chunks.map((c) => ({ id: c.id, vector: approx(variants[index](c)) })));
    const rankVectors = (items, qv, k) =>
      qv
        ? items
            .filter((i) => i.vector)
            .map((i) => ({ id: i.id, score: cosineSimilarity(qv, i.vector) }))
            .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
            .slice(0, k)
        : [];

    /**
     * Search the sentence chunks.
     * @param {string} query
     * @param {{ index?: 'raw'|'heading'|'context', method?: 'keyword'|'vector', k?: number }} [o]
     * @returns {{ id: string, score: number }[]}
     */
    const searchChunks = (query, { index = 'raw', method = 'keyword', k = 5 } = {}) =>
      method === 'keyword' ? bm25[index].search(query, k) : rankVectors(vectorsFor(index), approx(query), k);

    /** Approximate-vector search over whole passages (fair comparison for new text). */
    const passageVectorApprox = (query, k = 10) => rankVectors(s.items, approx(query), k);

    /** Search children, return their parents (unique, best first). */
    const parentSearch = (query, { index = 'raw', parents = 1, pool = 10 } = {}) => parentsOf(bm25[index].search(query, pool), parents);

    const tokens = (texts) => texts.reduce((a, t) => a + tokenizer.count(t), 0);

    return { s, tokenizer, chunks, chunkById, indexText, bm25, approx, searchChunks, passageVectorApprox, parentSearch, parentOf, tokens };
  });
  return cached;
}
