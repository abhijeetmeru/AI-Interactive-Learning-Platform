import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dot, norm, cosineSimilarity, normalize, mean, euclidean } from '../../engine/math/vector.js';
import { fitPCA } from '../../engine/math/pca.js';
import { createRng, hashString } from '../../engine/random.js';
import { requestCost, formatCost } from '../../engine/cost.js';

const close = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('dot, norm and euclidean on hand-computed examples', () => {
  assert.equal(dot([1, 2], [3, 4]), 11);
  assert.equal(norm([3, 4]), 5);
  assert.equal(euclidean([0, 0], [3, 4]), 5);
  assert.throws(() => dot([1], [1, 2]), RangeError);
});

test('cosine similarity: same direction 1, right angle 0, opposite −1', () => {
  close(cosineSimilarity([1, 2], [2, 4]), 1);
  close(cosineSimilarity([1, 0], [0, 1]), 0);
  close(cosineSimilarity([1, 1], [-1, -1]), -1);
  close(cosineSimilarity([3, 4], [4, 3]), 24 / 25); // (12+12)/(5·5) = 0.96
  assert.throws(() => cosineSimilarity([0, 0], [1, 1]), RangeError);
});

test('normalize and mean', () => {
  assert.deepEqual(normalize([3, 4]), [0.6, 0.8]);
  assert.deepEqual(mean([[1, 2], [3, 4]]), [2, 3]);
});

test('PCA finds the direction of a line of points', () => {
  const pts = [-2, -1, 0, 1, 2].map((x) => [x, 2 * x]);
  const pca = fitPCA(pts, { components: 1 });
  close(Math.abs(pca.components[0][0]), 1 / Math.sqrt(5));
  close(Math.abs(pca.components[0][1]), 2 / Math.sqrt(5));
  close(pca.explained[0], 1);
  close(Math.abs(pca.project([1, 2])[0]), Math.sqrt(5));
});

test('PCA is deterministic', () => {
  const pts = Array.from({ length: 12 }, (_, i) => [Math.sin(i), Math.cos(i * 1.3), i / 10]);
  assert.deepEqual(fitPCA(pts).project([0.1, 0.2, 0.3]), fitPCA(pts).project([0.1, 0.2, 0.3]));
});

test('seeded RNG is reproducible and in [0,1)', () => {
  const a = createRng(42);
  const b = createRng(42);
  for (let i = 0; i < 100; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
  assert.notEqual(createRng(1)(), createRng(2)());
  assert.equal(hashString('abc'), hashString('abc'));
});

test('request cost: 2,000 input + 500 output tokens at $1 / $4 per million = $0.004', () => {
  const c = requestCost({ inputTokens: 2000, outputTokens: 500, inputPricePerMillion: 1, outputPricePerMillion: 4 });
  close(c.inputCost, 0.002, 1e-12);
  close(c.outputCost, 0.002, 1e-12);
  close(c.total, 0.004, 1e-12);
});

test('request cost with cached input tokens', () => {
  const c = requestCost({ inputTokens: 10000, cachedInputTokens: 8000, outputTokens: 0, inputPricePerMillion: 2, cachedInputPricePerMillion: 0.2, outputPricePerMillion: 8 });
  close(c.total, (2000 * 2 + 8000 * 0.2) / 1e6, 1e-12);
  assert.throws(() => requestCost({ inputTokens: 1, cachedInputTokens: 2, outputTokens: 0, inputPricePerMillion: 1, outputPricePerMillion: 1 }));
  assert.throws(() => requestCost({ inputTokens: -1, outputTokens: 0, inputPricePerMillion: 1, outputPricePerMillion: 1 }));
});

test('formatCost keeps small amounts readable', () => {
  assert.equal(formatCost(0.004), '$0.0040');
  assert.equal(formatCost(0), '$0');
  assert.equal(formatCost(12.5), '$12.50');
});
