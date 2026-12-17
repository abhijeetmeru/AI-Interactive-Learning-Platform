import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trainBPE, encodeWord, encodeText, countPairs, mergePair, TOY_CORPUS, END } from '../../engine/tokenizer/bpe.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { validateTrace, finalStep } from '../../engine/trace.js';

test('mergePair merges every non-overlapping occurrence left to right', () => {
  assert.deepEqual(mergePair(['a', 'a', 'a'], 'a', 'a'), ['aa', 'a']);
  assert.deepEqual(mergePair(['l', 'o', 'w', 'l', 'o'], 'l', 'o'), ['lo', 'w', 'lo']);
});

test('BPE on "low low lower": merges lo, low, low_ (hand-computed)', () => {
  // Pairs: l·o 3, o·w 3, w·_ 2, w·e 1, e·r 1, r·_ 1 → tie between "l o" and "o w" broken alphabetically → "lo".
  const pairs = countPairs([
    { symbols: ['l', 'o', 'w', END], count: 2 },
    { symbols: ['l', 'o', 'w', 'e', 'r', END], count: 1 },
  ]);
  assert.equal(pairs.get('l\u0000o'), 3);
  assert.equal(pairs.get('w\u0000_'), 2);
  const r = trainBPE('low low lower', 3);
  assert.deepEqual(r.merges.map((m) => m.a + '+' + m.b), ['l+o', 'lo+w', 'low+_']);
  assert.deepEqual(encodeWord('lower', r.merges), ['low', 'e', 'r', '_']);
  assert.deepEqual(encodeWord('low', r.merges), ['low_']);
});

test('toy corpus: 17 merges split "unbelievable" into un + believ + able_', () => {
  const r = trainBPE(TOY_CORPUS, 17);
  assert.deepEqual(encodeWord('unbelievable', r.merges), ['un', 'believ', 'able_']);
  assert.deepEqual(encodeWord('unlovable', r.merges), ['un', 'lov', 'able_']);
});

test('BPE stops when no pair appears twice, and rejects bad input', () => {
  const r = trainBPE('ab', 10);
  assert.equal(r.merges.length, 0);
  assert.throws(() => trainBPE('123', 2), RangeError);
  assert.throws(() => trainBPE('abc', -1), RangeError);
});

test('encodeText returns ids from the vocabulary; unknown characters get −1', () => {
  const r = trainBPE(TOY_CORPUS, 17);
  const { tokens, ids } = encodeText('Unable zebra', r);
  assert.equal(tokens.length, ids.length);
  assert.ok(ids.includes(-1)); // "z" never appears in the toy corpus
  ids.filter((i) => i >= 0).forEach((i, k) => assert.equal(r.vocab[i], tokens.filter((_, j) => ids[j] >= 0)[k]));
});

test('BPE trace is valid; final step equals the trained segmentation', () => {
  const r = trainBPE(TOY_CORPUS, 20);
  assert.deepEqual(validateTrace(r.steps), []);
  assert.equal(r.steps.length, r.merges.length + 1);
  assert.deepEqual(finalStep(r.steps).state.words.map((w) => w.symbols), r.words.map((w) => w.symbols));
  assert.deepEqual(finalStep(r.steps).state.vocab, r.vocab);
  // Each merge reduces the total number of tokens in the corpus.
  const totals = r.steps.map((s) => s.metrics['tokens in corpus']);
  totals.slice(1).forEach((t, i) => assert.ok(t < totals[i]));
});

test('real tokenizer (o200k_base) round-trips text and counts tokens', async () => {
  const tk = await loadRealTokenizer();
  const text = 'Acme Cycles ships to Pune in 3–5 days. ₹1,200 per day.';
  assert.equal(tk.decode(tk.encode(text)), text);
  assert.equal(tk.count('Hello world'), 2);
  assert.deepEqual(tk.tokenize('unbelievable').map((t) => t.text), ['un', 'bel', 'ievable']);
});
