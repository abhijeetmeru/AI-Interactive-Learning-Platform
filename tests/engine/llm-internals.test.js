import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selfAttention, strongestLink, traceAttention } from '../../engine/attention.js';
import { transformerParams, traceForwardPass, FORWARD_PRESETS } from '../../engine/transformer.js';
import { fitToWindow, traceContextWindow, kvCacheWork, kvCacheMemory, traceKvCache } from '../../engine/context.js';
import { ATTENTION_PRESETS } from '../../data/attention-presets.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';

const close = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('self-attention on a hand-computed 2-token example', () => {
  // q1·k1 = 1, q1·k2 = 0 → scaled by √2; causal: token 1 sees only itself.
  const r = selfAttention({ tokens: ['a', 'b'], Q: [[1, 0], [0, 1]], K: [[1, 0], [0, 1]], V: [[1, 0], [0, 2]], causal: true });
  assert.deepEqual(r.weights[0], [1, 0]);
  // token 2: scores [0, 1/√2] → softmax = [1/(1+e^0.7071), e^0.7071/(1+e^0.7071)] = [0.3302, 0.6698]
  close(r.weights[1][0], 0.3302);
  close(r.weights[1][1], 0.6698);
  close(r.outputs[1][0], 0.3302);
  close(r.outputs[1][1], 2 * 0.6698);
  assert.equal(r.scores[0][1], null); // masked
});

test('every attention row sums to 1; non-causal sees the future', () => {
  const p = ATTENTION_PRESETS[0];
  const r = selfAttention({ ...p, causal: false });
  for (const row of r.weights) close(row.reduce((a, b) => a + b, 0), 1, 1e-9);
  assert.ok(r.weights[0][9] > 0);
});

test('presets: "it" attends most to "dog"; in the "wide" sentence, "wide" attends most to "road"', () => {
  const [tired, wide] = ATTENTION_PRESETS;
  assert.equal(tired.tokens[strongestLink(selfAttention(tired).weights, tired.focus)], 'dog');
  assert.equal(wide.tokens[strongestLink(selfAttention(wide).weights, 9)], 'road');
});

test('attention trace is valid and ends with the full computation', () => {
  const p = ATTENTION_PRESETS[0];
  for (const query of [0, 3, 7, 9]) {
    const { steps, result } = traceAttention({ ...p, query });
    assert.deepEqual(validateTrace(steps), []);
    assert.deepEqual(finalStep(steps).state.output, result.all.outputs[query]);
  }
  assert.throws(() => traceAttention({ ...p, query: 99 }), RangeError);
});

test('parameter count: GPT-2 small shape ≈ 124 million', () => {
  const p = transformerParams({ layers: 12, dModel: 768, vocab: 50257, positions: 1024 });
  assert.equal(p.perLayer, 12 * 768 * 768);
  assert.equal(p.total, 124318464);
});

test('forward pass trace: one vector per token through every stage, deterministic', () => {
  const pre = FORWARD_PRESETS[0];
  const run = () => traceForwardPass({ tokens: pre.prompt.split(' '), layers: 2, candidates: pre.candidates });
  const a = run();
  assert.deepEqual(validateTrace(a.steps), []);
  assert.equal(a.steps.length, 1 + 2 * 2 + 1);
  for (const row of finalStep(a.steps).state.history) assert.equal(row.vectors.length, 5);
  assert.equal(a.prediction[0].token, 'mat');
  assert.deepEqual(a.final, run().final);
});

test('fitToWindow drops the oldest non-system messages first', () => {
  const msgs = [{ role: 'system', tokens: 10 }, { role: 'user', tokens: 30 }, { role: 'assistant', tokens: 30 }, { role: 'user', tokens: 30 }];
  const r = fitToWindow(msgs, { window: 80, reserveForOutput: 0 });
  assert.deepEqual(r.dropped, [1]);
  assert.deepEqual(r.kept, [0, 2, 3]);
  assert.equal(r.used, 70);
  assert.deepEqual(fitToWindow(msgs, { window: 200 }).dropped, []);
  assert.throws(() => fitToWindow(msgs, { window: 10, reserveForOutput: 10 }), RangeError);
});

test('context window trace: the introduction falls off before "what is my name?"', async () => {
  const tk = await loadRealTokenizer();
  const { DEFAULT_CHAT, parseChat } = await import('../../data/demo-chat.js');
  const { messages } = parseChat(DEFAULT_CHAT);
  const { steps } = traceContextWindow({ messages, window: 140, reserveForOutput: 20, countTokens: tk.count });
  assert.deepEqual(validateTrace(steps), []);
  assert.ok(finalStep(steps).state.dropped.includes(1), 'the "My name is Asha" message was dropped');
});

test('KV cache work: 50-token prompt, 100 new tokens', () => {
  // without: Σ_{t=1..100} (50 + t − 1) = 100·49 + 5050 = 9950; with: 50 + 99 = 149
  assert.deepEqual(kvCacheWork({ promptTokens: 50, newTokens: 100 }).withoutCache, 9950);
  assert.deepEqual(kvCacheWork({ promptTokens: 50, newTokens: 100 }).withCache, 149);
});

test('KV cache memory: 32 layers × 32 heads × 128 dims × 2 bytes × 2 = 512 KiB per token', () => {
  const m = kvCacheMemory({ layers: 32, kvHeads: 32, headDim: 128, bytesPerValue: 2, tokens: 4096 });
  assert.equal(m.perToken, 524288);
  assert.equal(m.total, 2 ** 31); // 2 GiB
});

test('KV cache trace totals match kvCacheWork', () => {
  const { steps, totals } = traceKvCache({ prompt: ['a', 'b', 'c'], generated: ['x', 'y', 'z', 'w'] });
  assert.deepEqual(validateTrace(steps), []);
  const w = kvCacheWork({ promptTokens: 3, newTokens: 4 });
  assert.equal(totals.withoutCache, w.withoutCache);
  assert.equal(totals.withCache, w.withCache);
  assert.equal(finalStep(steps).metrics['computed with cache'], w.withCache);
});
