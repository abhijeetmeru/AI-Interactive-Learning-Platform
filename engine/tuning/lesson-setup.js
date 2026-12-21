// Shared setup for the Module 17 lessons: one Mock LLM with the real
// tokenizer, created once and reused (teacher labels are cached per model).

import { createMockLLM } from '../mock-llm/index.js';
import { loadRealTokenizer } from '../tokenizer/real.js';

let ready = null;
/** @returns {Promise<{ llm: object, count: (text: string) => number }>} */
export function tuningSetup() {
  ready ??= loadRealTokenizer().then((tk) => ({ llm: createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode }), count: tk.count }));
  return ready;
}
