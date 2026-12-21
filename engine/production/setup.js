// Shared setup for the Module 19 lessons and visualizations: the real
// tokenizer and the course's embeddings, each loaded once.

import { loadRealTokenizer } from '../tokenizer/real.js';
import { loadAcmeEmbeddings } from '../embeddings/store.js';

let ready = null;
/** @returns {Promise<{ count: (text: string) => number, store: object }>} */
export function productionSetup() {
  ready ??= Promise.all([loadRealTokenizer(), loadAcmeEmbeddings()]).then(([tk, store]) => ({ count: tk.count, store }));
  return ready;
}
