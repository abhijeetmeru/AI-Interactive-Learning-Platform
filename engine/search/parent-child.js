// Parent-child chunking (Module 8): search small, precise "child" chunks,
// but hand the model the bigger "parent" each child came from. Here a child
// is one sentence and its parent is the whole section (Acme passage).

import { parentOf } from './sentence-chunks.js';

/**
 * Map ranked child ids to their parents, keeping the first (best) position of
 * each parent and dropping repeats.
 * @param {{ id: string, score?: number }[]} childHits best first
 * @param {number} [k] how many parents to keep
 * @returns {{ id: string, children: string[], bestRank: number }[]}
 */
export function parentsOf(childHits, k = Infinity) {
  const out = [];
  const byId = new Map();
  childHits.forEach((hit, i) => {
    const pid = parentOf(hit.id);
    if (!byId.has(pid)) {
      const entry = { id: pid, children: [], bestRank: i + 1 };
      byId.set(pid, entry);
      out.push(entry);
    }
    byId.get(pid).children.push(hit.id);
  });
  return out.slice(0, k);
}

/**
 * Does a context (array of texts) contain the needed fact? A simple, strict
 * test: the exact fact string must appear (case-insensitive).
 * @param {string[]} texts
 * @param {string} fact
 */
export function containsFact(texts, fact) {
  const f = fact.toLowerCase();
  return texts.some((t) => t.toLowerCase().includes(f));
}
