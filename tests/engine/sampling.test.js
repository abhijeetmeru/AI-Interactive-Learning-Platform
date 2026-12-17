import { test } from 'node:test';
import assert from 'node:assert/strict';
import { softmax, applyTemperature, topPFilter, sampleIndex, sampleNext, sampleMany, traceSampling } from '../../engine/sampling.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { FRUIT_LOGITS } from '../../engine/mock-llm/scenarios.js';

const closeAll = (a, b, eps = 1e-4) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `[${i}] ${x} ≈ ${b[i]}`));

test('softmax([2,1,0]) = [0.6652, 0.2447, 0.0900]', () => {
  // e² = 7.389, e¹ = 2.718, e⁰ = 1, total 11.107
  closeAll(softmax([2, 1, 0]), [0.66524, 0.24473, 0.09003]);
});

test('softmax is stable for huge logits and sums to 1', () => {
  const p = softmax([1000, 1001, 999]);
  assert.ok(p.every(Number.isFinite));
  assert.ok(Math.abs(p.reduce((a, b) => a + b) - 1) < 1e-12);
});

test('temperature 0.5 sharpens: softmax([4,2,0]) = [0.8668, 0.1173, 0.0159]', () => {
  closeAll(applyTemperature([2, 1, 0], 0.5), [0.86681, 0.11731, 0.01588]);
});

test('temperature 0 is greedy (first max wins ties)', () => {
  assert.deepEqual(applyTemperature([1, 3, 3], 0), [0, 1, 0]);
});

test('high temperature flattens the distribution', () => {
  const t1 = applyTemperature([2, 1, 0], 1);
  const t2 = applyTemperature([2, 1, 0], 2);
  assert.ok(t2[0] < t1[0] && t2[2] > t1[2]);
});

test('top-p keeps the smallest set reaching p, then renormalizes', () => {
  const probs = [0.5, 0.3, 0.15, 0.05];
  const a = topPFilter(probs, 0.8);
  assert.deepEqual(a.kept, [0, 1]);
  closeAll(a.probs, [0.625, 0.375, 0, 0]);
  const b = topPFilter(probs, 0.81);
  assert.deepEqual(b.kept, [0, 1, 2]);
  assert.deepEqual(topPFilter(probs, 1).kept, [0, 1, 2, 3]);
  assert.deepEqual(topPFilter(probs, 0.1).kept, [0]);
  assert.throws(() => topPFilter(probs, 0));
});

test('sampleIndex walks the cumulative sum', () => {
  assert.equal(sampleIndex([0.5, 0.3, 0.2], 0), 0);
  assert.equal(sampleIndex([0.5, 0.3, 0.2], 0.55), 1);
  assert.equal(sampleIndex([0.5, 0.3, 0.2], 0.99), 2);
  assert.equal(sampleIndex([0.5, 0.5, 0], 0.9999999999), 1); // never picks a zero-probability token
});

test('"Name a fruit": temperature 0 always says apple', () => {
  for (let seed = 0; seed < 20; seed++) assert.equal(sampleNext({ ...FRUIT_LOGITS, temperature: 0, seed }).token, 'apple');
});

test('"Name a fruit": top-p 0.5 never picks dragon fruit; high temperature sometimes does', () => {
  const low = sampleMany({ ...FRUIT_LOGITS, temperature: 1, topP: 0.5, n: 500, seed: 1 });
  assert.equal(low.counts['dragon fruit'], 0);
  const high = sampleMany({ ...FRUIT_LOGITS, temperature: 2, topP: 1, n: 500, seed: 1 });
  assert.ok(high.counts['dragon fruit'] > 0);
});

test('sampling is deterministic for a seed', () => {
  assert.deepEqual(sampleMany({ ...FRUIT_LOGITS, n: 30, seed: 9 }), sampleMany({ ...FRUIT_LOGITS, n: 30, seed: 9 }));
});

test('sampling trace is valid and its final step matches the result', () => {
  for (const temperature of [0, 0.5, 1, 1.7]) {
    for (const topP of [0.3, 0.9, 1]) {
      const { steps, result } = traceSampling({ ...FRUIT_LOGITS, temperature, topP, seed: 4 });
      assert.deepEqual(validateTrace(steps), []);
      assert.equal(finalStep(steps).state.chosen, result.index);
      assert.equal(finalStep(steps).metrics.chosen, result.token);
    }
  }
});
