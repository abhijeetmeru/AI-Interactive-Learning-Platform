// Shared setup for the Module 18 lessons and visualizations: one Mock LLM
// with the real tokenizer, created once, and a function that splits text
// into token pieces the way the Mock LLM streams it.

import { createMockLLM } from '../mock-llm/index.js';
import { loadRealTokenizer } from '../tokenizer/real.js';

let ready = null;
/** @returns {Promise<{ llm: object, count: (text: string) => number, pieces: (text: string) => string[] }>} */
export function servingSetup() {
  ready ??= loadRealTokenizer().then((tk) => ({
    llm: createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }),
    count: tk.count,
    pieces: (text) => tk.encode(text).map((id) => tk.decode([id])),
  }));
  return ready;
}
