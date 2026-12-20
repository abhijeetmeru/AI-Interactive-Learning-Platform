import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceCosine } from '../../engine/cosine-trace.js';
import { traceVectorSearch } from '../../engine/search/vector-trace.js';
import { cosineSimilarity } from '../../engine/math/vector.js';
import { loadAcmeEmbeddings } from '../../engine/embeddings/store.js';
import { allPassages } from '../../data/acme/corpus.js';
import { parseVector } from '../../modules/viz/similarity-viz.js';
import { validateTrace, finalStep } from '../../engine/trace.js';

const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test('cosine trace: [3,4] vs [4,3] = 24/25 = 0.96, angle ≈ 16.3°', () => {
  const { steps, result } = traceCosine([3, 4], [4, 3]);
  assert.deepEqual(validateTrace(steps), []);
  assert.equal(result.dot, 24);
  close(result.na, 5);
  close(result.cos, 0.96);
  close(result.angle, 16.26, 0.01);
  assert.equal(finalStep(steps).state.cos, result.cos);
});

test('cosine ignores length; zero vectors and mismatched sizes are rejected with clear messages', () => {
  close(traceCosine([1, 2], [10, 20]).result.cos, 1);
  close(traceCosine([1, 0], [0, 1]).result.cos, 0);
  close(traceCosine([1, 1], [-1, -1]).result.cos, -1);
  assert.throws(() => traceCosine([1, 2], [1, 2, 3]), /same number of values/);
  assert.throws(() => traceCosine([0, 0], [1, 1]), /no direction/);
  assert.throws(() => traceCosine([1], [1]), /2 to 8/);
});

test('dot product is not length-invariant but cosine is', () => {
  assert.equal(traceCosine([1, 0], [10, 0]).result.dot, 10);
  close(traceCosine([1, 0], [10, 0]).result.cos, 1);
});

test('parseVector validates input', () => {
  assert.deepEqual(parseVector('3, 4').vector, [3, 4]);
  assert.deepEqual(parseVector('1 2 3').vector, [1, 2, 3]);
  assert.match(parseVector('a, 2').error, /numbers/);
  assert.match(parseVector('').error, /Enter/);
});

test('vector search trace: filter excludes items, results come from the eligible pool, top-k is sorted', async () => {
  const store = await loadAcmeEmbeddings();
  const meta = new Map(allPassages().map((p) => [p.id, p]));
  const items = store.entries.filter((e) => e.kind === 'passage').map((e) => ({ id: e.id, vector: Array.from(e.vector), metadata: { department: meta.get(e.id).department, type: meta.get(e.id).type } }));
  const q = store.embed('How many leave days do interns get?').vector;
  const all = traceVectorSearch({ items, queryVector: q, k: 3, queryLabel: 'q' });
  assert.deepEqual(validateTrace(all.steps), []);
  assert.equal(all.result.top[0].id, 'handbook-interns');
  assert.equal(all.result.comparisons, 29);
  const hr = traceVectorSearch({ items, queryVector: q, k: 3, filter: { field: 'department', value: 'Support' }, queryLabel: 'q' });
  assert.ok(hr.result.top.every((t) => meta.get(t.id).department === 'Support'));
  assert.ok(hr.result.comparisons < 29);
  assert.ok(!hr.result.top.some((t) => t.id === 'handbook-interns'));
  assert.deepEqual(hr.result.top.map((t) => t.score), hr.result.top.map((t) => t.score).sort((a, b) => b - a));
  assert.equal(finalStep(hr.steps).state.top.length, 3);
  assert.equal(traceVectorSearch({ items, queryVector: q, k: 3, filter: { field: 'department', value: 'Nowhere' }, queryLabel: 'q' }).result.top.length, 0);
  close(all.result.top[0].score, cosineSimilarity(q, items.find((i) => i.id === 'handbook-interns').vector));
});
