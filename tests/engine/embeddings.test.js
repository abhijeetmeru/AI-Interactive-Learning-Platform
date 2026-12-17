import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quantizeInt8, dequantizeInt8, encodeBase64, decodeBase64 } from '../../engine/embeddings/codec.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { EMBEDDINGS_META, EMBEDDING_ITEMS } from '../../data/embeddings/acme-embeddings.js';
import { embeddingItems, PRESET_QUERIES } from '../../data/embeddings/items.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { traceNearest } from '../../engine/embeddings/trace.js';
import { segmentText } from '../../visualizations/chunking.js';

test('base64 round trip matches Node Buffer', () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 255, 128, 7]);
  for (let n = 0; n <= bytes.length; n++) {
    const b = bytes.slice(0, n);
    assert.equal(encodeBase64(b), Buffer.from(b).toString('base64'));
    assert.deepEqual(decodeBase64(encodeBase64(b)), b);
  }
});

test('int8 quantization error is at most half a step', () => {
  const v = [[0.5, -0.25, 0.1, -0.9]];
  const { bytes, scales } = quantizeInt8(v);
  const [back] = dequantizeInt8(bytes, scales, 4);
  v[0].forEach((x, i) => assert.ok(Math.abs(back[i] - x) <= scales[0] / 2 + 1e-9));
});

test('generated embeddings match the current item list (regenerate if this fails)', () => {
  const current = embeddingItems().map(({ id, kind, text }) => [id, kind, text]);
  assert.deepEqual(EMBEDDING_ITEMS, current, 'data/embeddings/items.js or the corpus changed: run node scripts/generate-embeddings.mjs');
  assert.equal(EMBEDDINGS_META.dims, 384);
  assert.match(EMBEDDINGS_META.model, /all-MiniLM-L6-v2/);
});

test('embedding intuition holds: dog~puppy closer than dog~car', async () => {
  const s = await loadAcmeEmbeddings();
  assert.ok(s.similarity('dog', 'puppy') > s.similarity('dog', 'car'));
  assert.ok(s.similarity('bike', 'bicycle') > s.similarity('bike', 'banana'));
});

test('preset queries retrieve the expected passage first', async () => {
  const s = await loadAcmeEmbeddings();
  const expected = {
    'How many leave days do interns get?': 'handbook-interns',
    'My bike shows error E1042': 'trail-error-codes',
    'How do I get my money back?': 'faq-refunds',
    'Can I work from home?': 'handbook-remote-work',
    'Where should I keep API keys?': 'security-secrets',
    'How long does delivery take?': 'faq-shipping',
    'What do engineers earn?': 'salary-engineering',
    'How far can the City 3 go on one charge?': 'city-range',
  };
  for (const [q, id] of Object.entries(expected)) {
    assert.ok(PRESET_QUERIES.includes(q));
    assert.equal(s.nearest(s.embed(q).vector, { k: 1 })[0].id, id, q);
  }
});

test('free text gets an approximate vector from known words; unknown-only text is rejected', async () => {
  const s = await loadAcmeEmbeddings();
  const r = s.embed('refund helmet xyzzy');
  assert.equal(r.source, 'approximate');
  assert.deepEqual(r.unknownWords, ['xyzzy']);
  assert.equal(s.embed('dog').source, 'precomputed');
  assert.throws(() => s.embed('qwzx vbnm'), RangeError);
  assert.throws(() => s.embed('  '), RangeError);
});

test('embeddings are unit length (normalized by the model)', async () => {
  const s = await loadAcmeEmbeddings();
  for (const e of s.entries.slice(0, 50)) {
    const n = Math.hypot(...e.vector);
    assert.ok(Math.abs(n - 1) < 0.02, `${e.id} norm ${n}`);
  }
});

test('validateTrace rejects malformed traces', () => {
  assert.notDeepEqual(validateTrace([]), []);
  assert.notDeepEqual(validateTrace([{ operation: 'x' }]), []);
  assert.notDeepEqual(validateTrace([{ state: {}, highlights: [], codeLine: 0, operation: 'x', metrics: {}, explanation: 'y' }]), []);
  assert.deepEqual(validateTrace([{ state: {}, highlights: [], codeLine: null, operation: 'x', metrics: {}, explanation: 'y' }]), []);
});

test('nearest-neighbour trace is valid and ends with the same top-k as the store', async () => {
  const s = await loadAcmeEmbeddings();
  for (const q of ['My bike shows error E1042', 'refund helmet']) {
    const { steps, top } = traceNearest(s, q, { k: 3 });
    assert.deepEqual(validateTrace(steps), []);
    assert.deepEqual(finalStep(steps).state.top, top);
    assert.deepEqual(top.map((t) => t.id), s.nearest(s.embed(q).vector, { k: 3 }).map((r) => r.id));
  }
  assert.throws(() => traceNearest(s, 'qqqzzz'), RangeError);
});

test('chunk highlighting splits text at every boundary and marks overlaps', () => {
  const segs = segmentText('abcdefghij', [
    { index: 0, start: 0, end: 6 },
    { index: 1, start: 4, end: 10 },
  ]);
  assert.deepEqual(segs.map((x) => [x.start, x.end, x.covering]), [
    [0, 4, [0]],
    [4, 6, [0, 1]],
    [6, 10, [1]],
  ]);
});
