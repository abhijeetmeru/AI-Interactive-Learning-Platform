// A real production tokenizer: OpenAI's o200k_base encoding via the vendored
// js-tiktoken. Other model families use different tokenizers, so the same
// text can have a different token count on another model.

import { Tiktoken } from '../../assets/vendor/js-tiktoken/tiktoken-core.js';

export const REAL_TOKENIZER_NAME = 'o200k_base';
export const REAL_TOKENIZER_SOURCE = 'OpenAI tiktoken encoding, via js-tiktoken 1.0.21';

/**
 * @param {object} ranks the default export of assets/vendor/js-tiktoken/o200k_base.js
 */
export function createRealTokenizer(ranks) {
  const enc = new Tiktoken(ranks);
  return {
    name: REAL_TOKENIZER_NAME,
    /** @param {string} text @returns {number[]} */
    encode: (text) => enc.encode(text),
    /** @param {number[]} ids @returns {string} */
    decode: (ids) => enc.decode(ids),
    /** @param {string} text */
    count: (text) => enc.encode(text).length,
    /**
     * Tokens with their text. A token can hold part of a multi-byte character
     * (e.g. some emoji or Devanagari letters); such pieces show as "�".
     * @returns {{ id: number, text: string }[]}
     */
    tokenize(text) {
      return enc.encode(text).map((id) => ({ id, text: enc.decode([id]) }));
    },
  };
}

let cached = null;
/** Load the o200k ranks (≈2.3 MB) once and build the tokenizer. Works in browsers and Node. */
export async function loadRealTokenizer() {
  if (!cached) {
    cached = import('../../assets/vendor/js-tiktoken/o200k_base.js').then((m) => createRealTokenizer(m.default));
  }
  return cached;
}
