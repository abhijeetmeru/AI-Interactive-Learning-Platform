// Shared setup for the Module 16 lessons: one Mock LLM with the real
// tokenizer, created once and reused (runs are cached per model instance).

import { createMockLLM } from '../mock-llm/index.js';
import { loadRealTokenizer } from '../tokenizer/real.js';

let ready = null;
/** @returns {Promise<{ llm: object, count: (text: string) => number }>} */
export function opsSetup() {
  ready ??= loadRealTokenizer().then((tk) => ({ llm: createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }), count: tk.count }));
  return ready;
}
