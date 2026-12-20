// Lookup and nearest-neighbour search over the precomputed embeddings.
//
// Exact items (passages, preset queries, lesson words) use the vectors the
// real model produced. Free text that was not precomputed gets an
// APPROXIMATE vector: the average of the precomputed vectors of its known
// words. That is a cruder, older technique ("bag of word vectors") — word
// order and context are lost — so results are labelled approximate.

import { dequantizeInt8, decodeBase64 } from './codec.js';
import { cosineSimilarity, mean, normalize } from '../math/vector.js';

/**
 * @param {{ meta: {dims:number, model:string}, items: [string, string, string][], scales: number[], vectorsB64: string }} data
 */
export function createEmbeddingStore({ meta, items, scales, vectorsB64 }) {
  const vectors = dequantizeInt8(decodeBase64(vectorsB64), scales, meta.dims);
  if (vectors.length !== items.length) throw new Error('Embedding data is inconsistent (item and vector counts differ)');
  const entries = items.map(([id, kind, text], i) => ({ id, kind, text, vector: vectors[i] }));
  const byId = new Map(entries.map((e) => [e.id, e]));
  const byText = new Map(entries.filter((e) => e.kind !== 'vocab').map((e) => [e.text.toLowerCase(), e]));
  const vocab = new Map(entries.filter((e) => e.kind === 'vocab').map((e) => [e.text, e]));

  /**
   * Get a vector for any text.
   * @returns {{ vector: number[], source: 'precomputed'|'approximate', usedWords: string[], unknownWords: string[], id?: string }}
   */
  function embed(text) {
    const key = String(text).trim().toLowerCase();
    if (key === '') throw new RangeError('Cannot embed empty text');
    const exact = byText.get(key) ?? vocab.get(key);
    if (exact) return { vector: Array.from(exact.vector), source: 'precomputed', usedWords: [], unknownWords: [], id: exact.id };
    return embedApproximate(key);
  }

  /**
   * Always the APPROXIMATE vector (average of known word vectors), even for
   * text that has a precomputed vector. Use it to compare two texts fairly
   * when one of them is not precomputed (e.g. a rewritten query vs the original).
   * @returns {{ vector: number[], source: 'approximate', usedWords: string[], unknownWords: string[] }}
   */
  function embedApproximate(text) {
    const key = String(text).trim().toLowerCase();
    if (key === '') throw new RangeError('Cannot embed empty text');
    const words = key.match(/[a-z][a-z0-9]*/g) ?? [];
    const used = words.filter((w) => vocab.has(w));
    const unknown = words.filter((w) => !vocab.has(w));
    if (used.length === 0) {
      throw new RangeError(`None of these words are in the precomputed vocabulary: ${words.join(', ') || '(no words)'}`);
    }
    const vector = normalize(mean(used.map((w) => vocab.get(w).vector)));
    return { vector, source: 'approximate', usedWords: used, unknownWords: unknown };
  }

  /**
   * The k entries most similar to `vector` (cosine), optionally filtered.
   * @param {ArrayLike<number>} vector
   * @param {{ k?: number, kinds?: string[], filter?: (e:any) => boolean }} [opts]
   */
  function nearest(vector, { k = 5, kinds = ['passage'], filter } = {}) {
    return entries
      .filter((e) => kinds.includes(e.kind) && (!filter || filter(e)))
      .map((e) => ({ id: e.id, kind: e.kind, text: e.text, score: cosineSimilarity(vector, e.vector) }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      .slice(0, k);
  }

  return {
    meta,
    dims: meta.dims,
    entries,
    get: (id) => byId.get(id) ?? null,
    embed,
    embedApproximate,
    nearest,
    similarity: (a, b) => cosineSimilarity(embed(a).vector, embed(b).vector),
    hasWord: (w) => vocab.has(String(w).toLowerCase()),
  };
}

let defaultStore = null;
/** Load the course's precomputed embeddings (≈ a few hundred KB) once. */
export async function loadAcmeEmbeddings() {
  if (!defaultStore) {
    defaultStore = import('../../data/embeddings/acme-embeddings.js').then((m) =>
      createEmbeddingStore({ meta: m.EMBEDDINGS_META, items: m.EMBEDDING_ITEMS, scales: m.EMBEDDING_SCALES, vectorsB64: m.EMBEDDING_VECTORS_B64 }),
    );
  }
  return defaultStore;
}
