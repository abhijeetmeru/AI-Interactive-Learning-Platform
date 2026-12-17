// Byte-Pair Encoding (BPE) on a toy corpus, small enough to follow by hand.
//
// Training: start with single characters, then repeatedly find the pair of
// neighbouring symbols that appears most often in the corpus and merge it
// into a new symbol. The list of merges, in order, *is* the tokenizer.
// Encoding a new word: split into characters, then apply the learned merges
// in the order they were learned.
//
// Simplification: real tokenizers (e.g. tiktoken) work on bytes rather than
// characters, first split text into chunks with a regular expression, and
// learn ~100k–200k merges from huge corpora. The idea is the same.

import { makeStep } from '../trace.js';

/** Marks the end of a word, so "able" at the end of a word differs from "able" inside one. */
export const END = '_';

/**
 * @param {string} text
 * @returns {Map<string, number>} word → frequency (lower-cased, letters only)
 */
export function wordFrequencies(text) {
  const freq = new Map();
  for (const w of text.toLowerCase().match(/[a-z]+/g) ?? []) freq.set(w, (freq.get(w) ?? 0) + 1);
  return freq;
}

/** Split a word into characters plus the end marker. */
export function splitWord(word) {
  return [...word, END];
}

/** Count adjacent symbol pairs across all words, weighted by word frequency. */
export function countPairs(segmented) {
  const counts = new Map();
  for (const { symbols, count } of segmented) {
    for (let i = 0; i < symbols.length - 1; i++) {
      const key = symbols[i] + '\u0000' + symbols[i + 1];
      counts.set(key, (counts.get(key) ?? 0) + count);
    }
  }
  return counts;
}

/** Replace every occurrence of the adjacent pair (a, b) with the merged symbol a+b. */
export function mergePair(symbols, a, b) {
  const out = [];
  for (let i = 0; i < symbols.length; i++) {
    if (i < symbols.length - 1 && symbols[i] === a && symbols[i + 1] === b) {
      out.push(a + b);
      i++;
    } else out.push(symbols[i]);
  }
  return out;
}

/** Deterministic ranking: highest count first, then alphabetical pair. */
function rankPairs(counts) {
  return [...counts.entries()]
    .map(([key, count]) => {
      const [a, b] = key.split('\u0000');
      return { a, b, count };
    })
    .sort((x, y) => y.count - x.count || (x.a + ' ' + x.b).localeCompare(y.a + ' ' + y.b));
}

/**
 * Learn `numMerges` merges from a corpus.
 * @param {string} corpus
 * @param {number} numMerges
 * @returns {{ merges: {a:string,b:string,count:number}[], vocab: string[], words: {word:string,count:number,symbols:string[]}[], steps: import('../trace.js').Step[] }}
 */
export function trainBPE(corpus, numMerges) {
  if (!Number.isInteger(numMerges) || numMerges < 0) throw new RangeError('numMerges must be a non-negative integer');
  const freq = wordFrequencies(corpus);
  if (freq.size === 0) throw new RangeError('The corpus has no words (letters a–z) to learn from');
  let words = [...freq.entries()].map(([word, count]) => ({ word, count, symbols: splitWord(word) }));
  const baseVocab = [...new Set(words.flatMap((w) => w.symbols))].sort();
  const merges = [];
  const steps = [];
  const snapshot = () => words.map((w) => ({ word: w.word, count: w.count, symbols: w.symbols.slice() }));
  const totalSymbols = () => words.reduce((s, w) => s + w.symbols.length * w.count, 0);

  steps.push(
    makeStep({
      state: { words: snapshot(), candidates: rankPairs(countPairs(words)).slice(0, 5), merge: null, merges: [], vocab: baseVocab.slice() },
      operation: 'start from characters',
      codeLine: 1,
      metrics: { merges: 0, 'vocabulary size': baseVocab.length, 'tokens in corpus': totalSymbols() },
      explanation: `Every word starts as single characters plus "${END}" marking the end of the word. The starting vocabulary is just the ${baseVocab.length} distinct characters.`,
    }),
  );

  for (let m = 0; m < numMerges; m++) {
    const ranked = rankPairs(countPairs(words));
    if (ranked.length === 0 || ranked[0].count < 2) break; // nothing worth merging
    const best = ranked[0];
    words = words.map((w) => ({ ...w, symbols: mergePair(w.symbols, best.a, best.b) }));
    merges.push(best);
    const vocab = [...baseVocab, ...merges.map((x) => x.a + x.b)];
    steps.push(
      makeStep({
        state: { words: snapshot(), candidates: ranked.slice(0, 5), merge: best, merges: merges.slice(), vocab },
        operation: `merge "${best.a}" + "${best.b}"`,
        codeLine: 3,
        highlights: [best.a + best.b],
        metrics: { merges: merges.length, 'vocabulary size': vocab.length, 'tokens in corpus': totalSymbols() },
        explanation: `"${best.a}" followed by "${best.b}" is the most frequent neighbouring pair (${best.count} times, counting how often each word appears), so it becomes the new token "${best.a + best.b}". The corpus now needs fewer tokens.`,
      }),
    );
  }
  const vocab = [...baseVocab, ...merges.map((x) => x.a + x.b)];
  return { merges, vocab, words, steps };
}

/**
 * Encode one word with learned merges (applied in learned order, which for a
 * single word gives the same result as always merging the lowest-rank pair).
 * Unknown characters stay as single-character tokens.
 * @returns {string[]}
 */
export function encodeWord(word, merges) {
  let symbols = splitWord(word.toLowerCase());
  for (const { a, b } of merges) symbols = mergePair(symbols, a, b);
  return symbols;
}

/** Encode text: each word separately. Returns tokens and their ids in `vocab` (−1 if unknown). */
export function encodeText(text, { merges, vocab }) {
  const tokens = [];
  for (const w of text.toLowerCase().match(/[a-z]+/g) ?? []) tokens.push(...encodeWord(w, merges));
  return { tokens, ids: tokens.map((t) => vocab.indexOf(t)) };
}

/** The toy corpus used in the tokenizer visualization and lesson. */
export const TOY_CORPUS =
  'believe believe believe believable believable unbelievable unbelievable ' +
  'able able able unable unable unable unhappy unhappy happy happy happy ' +
  'lovable lovable love love love unknown unknown known known';
