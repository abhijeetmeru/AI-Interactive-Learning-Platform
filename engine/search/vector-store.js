// A tiny in-memory vector store: add items with vectors and metadata, then
// find the most similar ones by brute force (compare against every item).
// Real vector databases use indexes such as HNSW (Module 7) to avoid
// comparing against everything; the results are the same idea.

import { cosineSimilarity } from '../math/vector.js';

export function createVectorStore() {
  /** @type {{ id: string, vector: number[], metadata: Record<string, any>, text?: string }[]} */
  const items = [];

  return {
    /** @param {{ id: string, vector: ArrayLike<number>, text?: string, metadata?: Record<string, any> }} item */
    add({ id, vector, text, metadata = {} }) {
      if (typeof id !== 'string' || id === '') throw new TypeError('add() needs a string id');
      if (!vector || typeof vector.length !== 'number' || vector.length === 0) throw new TypeError(`add(): "${id}" needs a non-empty vector`);
      if (items.length && vector.length !== items[0].vector.length)
        throw new RangeError(`add(): "${id}" has ${vector.length} dimensions but the store holds ${items[0].vector.length}-dimension vectors`);
      if (items.some((x) => x.id === id)) throw new Error(`add(): id "${id}" already exists`);
      items.push({ id, vector: Array.from(vector), text, metadata });
    },
    /**
     * @param {ArrayLike<number>} vector
     * @param {{ k?: number, filter?: (metadata: Record<string, any>) => boolean }} [opts]
     */
    search(vector, { k = 5, filter } = {}) {
      return items
        .filter((x) => !filter || filter(x.metadata))
        .map((x) => ({ id: x.id, score: cosineSimilarity(vector, x.vector), text: x.text, metadata: x.metadata }))
        .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
        .slice(0, k);
    },
    get size() {
      return items.length;
    },
    clear() {
      items.length = 0;
    },
  };
}
