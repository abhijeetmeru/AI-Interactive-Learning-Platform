// Reranking: a second, slower, more careful scoring of a short list of
// candidates from a fast first stage.
//
// IMPORTANT: this is a SIMULATED stand-in, not a real cross-encoder. A real
// reranker is a neural model that reads the query and a passage *together*
// and outputs a relevance score; it cannot run offline in this course. The
// stand-in below mimics the *shape* of that step — it looks at both texts
// jointly, with signals the first stage did not use — so the pipeline (retrieve
// many, rerank few) can be explored deterministically. Never read its accuracy
// as a statement about real rerankers.

import { tokenizeNoStopwords } from './bm25.js';
import { cosineSimilarity } from '../math/vector.js';

/** Weights of the stand-in's three signals (they add to 1). */
export const RERANK_WEIGHTS = Object.freeze({ meaning: 0.5, coverage: 0.35, heading: 0.15 });

const stem = (w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);

/**
 * @param {string} query
 * @param {{ id: string, heading: string, text: string, vector: ArrayLike<number> }[]} candidates
 * @param {ArrayLike<number>} queryVector
 * @param {{ idf?: (term: string) => number, weights?: typeof RERANK_WEIGHTS }} [opts]
 * @returns {{ id: string, score: number, parts: { meaning: number, coverage: number, heading: number } }[]} best first
 */
export function standInRerank(query, candidates, queryVector, { idf = () => 1, weights = RERANK_WEIGHTS } = {}) {
  const terms = [...new Set(tokenizeNoStopwords(query).map(stem))];
  const totalIdf = terms.reduce((s, t) => s + idf(t), 0) || 1;
  return candidates
    .map((c) => {
      const body = new Set(tokenizeNoStopwords(`${c.heading} ${c.text}`).map(stem));
      const head = new Set(tokenizeNoStopwords(c.heading).map(stem));
      const coverage = terms.filter((t) => body.has(t)).reduce((s, t) => s + idf(t), 0) / totalIdf;
      const heading = terms.length === 0 ? 0 : terms.filter((t) => head.has(t)).length / terms.length;
      const meaning = Math.max(0, cosineSimilarity(queryVector, c.vector));
      const parts = { meaning, coverage, heading };
      return { id: c.id, parts, score: weights.meaning * meaning + weights.coverage * coverage + weights.heading * heading };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
