import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceRequestCost, simulatePromptCache, tracePromptCache, DEFAULT_ARRIVALS } from '../../engine/pricing.js';
import { imageTokens, billTotals, billAsText, SAMPLE_BILL } from '../../engine/multimodal.js';
import { traceImageRequest } from '../../engine/vision-trace.js';
import { scoreModelChoice, traceModelChoice, CRITERIA } from '../../engine/model-choice.js';
import { createMockLLM, MockLLMError, textOf } from '../../engine/mock-llm/index.js';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';

const tk = await loadRealTokenizer();
const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test('request cost trace: 2,000 in + 500 out at $1/$4, 10,000/day', () => {
  const { steps, result } = traceRequestCost({ inputTokens: 2000, outputTokens: 500, inputPricePerMillion: 1, outputPricePerMillion: 4, requestsPerDay: 10000 });
  assert.deepEqual(validateTrace(steps), []);
  close(result.total, 0.004);
  close(result.perDay, 40);
  close(result.perMonth, 1200);
  assert.equal(finalStep(steps).state.perMonth, result.perMonth);
});

test('prompt cache: hits within the lifetime, misses after it expires', () => {
  const requests = [0, 100, 450, 500].map((at) => ({ at, prefixId: 'p', prefixTokens: 1000, otherTokens: 0, outputTokens: 0 }));
  const sim = simulatePromptCache({ requests, ttlSeconds: 300, prices: { input: 1, cachedInput: 0.1, output: 0 } });
  assert.deepEqual(sim.rows.map((r) => r.hit), [false, true, false, true]); // 100−0 ≤ 300 hit; 450−100 > 300 miss; 500−450 hit
  close(sim.total, (1000 * 1 + 1000 * 0.1 + 1000 * 1 + 1000 * 0.1) / 1e6);
  close(sim.totalUncached, 4000 / 1e6);
  assert.ok(sim.rows[1].prefillMs < sim.rows[0].prefillMs);
});

test('prompt cache: a cache-write surcharge makes misses dearer', () => {
  const sim = simulatePromptCache({ requests: [{ at: 0, prefixId: 'p', prefixTokens: 1000, otherTokens: 0, outputTokens: 0 }], ttlSeconds: 300, prices: { input: 1, cachedInput: 0.1, cacheWrite: 1.25, output: 0 } });
  close(sim.total, 1250 / 1e6);
});

test('prompt cache trace on the default stream is valid and ends with the totals', () => {
  const requests = DEFAULT_ARRIVALS.map((at) => ({ at, prefixId: 'm', prefixTokens: 3000, otherTokens: 50, outputTokens: 200 }));
  const { steps, result } = tracePromptCache({ requests, ttlSeconds: 300, prices: { input: 1, cachedInput: 0.1, output: 4 } });
  assert.deepEqual(validateTrace(steps), []);
  assert.deepEqual(result.rows.map((r) => r.hit), [false, true, true, true, true, false, true, true]);
  assert.equal(steps.length, requests.length + 1);
});

test('image tokens (illustrative formula): resize to 2000 max, 500-px tiles, 200 per tile + 50', () => {
  assert.deepEqual(imageTokens({ width: 1200, height: 2200 }), { width: 1091, height: 2000, tilesX: 3, tilesY: 4, tiles: 12, tokens: 2450 });
  assert.equal(imageTokens({ width: 400, height: 300 }).tokens, 250);
  assert.equal(imageTokens({ width: 500, height: 500 }).tiles, 1);
  assert.equal(imageTokens({ width: 501, height: 500 }).tiles, 2);
  assert.throws(() => imageTokens({ width: 0, height: 10 }), RangeError);
});

test('sample bill: 660 + 5% GST (33) = 693', () => {
  assert.deepEqual(billTotals(), { subtotal: 660, tax: 33, total: 693 });
  assert.match(billAsText(), /Total ₹693/);
});

test('Mock LLM: multimodal content, image tokens counted, bill answered', () => {
  const img = { type: 'image', image_id: SAMPLE_BILL.id, width: 1200, height: 2200 };
  const r = llm.chatSync({ messages: [{ role: 'user', content: [img, { type: 'text', text: "What's the total including tax?" }] }] });
  assert.match(r.content, /₹693/);
  assert.ok(r.usage.input_tokens > 2450);
  assert.equal(textOf([img, { type: 'text', text: 'hi' }]), 'hi');
  assert.throws(() => llm.chatSync({ messages: [{ role: 'user', content: [{ type: 'image' }] }] }), MockLLMError);
  assert.throws(() => llm.chatSync({ messages: [{ role: 'system', content: [img] }] }), MockLLMError);
  assert.match(llm.chatSync({ messages: [{ role: 'user', content: [{ ...img, width: 300, height: 400 }, { type: 'text', text: 'Total?' }] }] }).content, /too small/);
});

test('vision trace is valid and the answer matches the bill', () => {
  const { steps, result } = traceImageRequest({ llm, countTokens: tk.count, width: 1200, height: 2200, question: "What's the total including tax?" });
  assert.deepEqual(validateTrace(steps), []);
  assert.match(finalStep(steps).state.response.content, /₹693/);
  assert.equal(result.image.tokens, 2450);
});

test('hallucination scenarios: invents by default, admits when told to', () => {
  assert.match(llm.chatSync({ messages: [{ role: 'user', content: 'Which book should I cite for the history of bicycles in India?' }] }).content, /Spokes of Progress/);
  assert.match(llm.chatSync({ messages: [{ role: 'system', content: 'Never invent titles or authors.' }, { role: 'user', content: 'Which book should I cite for the history of bicycles in India?' }] }).content, /not certain/);
  assert.match(llm.chatSync({ messages: [{ role: 'user', content: 'What is the warranty on the Acme Kids 16?' }] }).content, /3-year/);
  assert.match(llm.chatSync({ messages: [{ role: 'system', content: 'Answer only from the provided information.' }, { role: 'user', content: 'What is the warranty on the Acme Kids 16?' }] }).content, /don.t have information/);
});

test('model choice: transparent tally', () => {
  assert.deepEqual(scoreModelChoice({ privacy: 3, offline: 2, ops: 1 }), { open: 5, closed: 1, leaning: 'open-weight', contributions: CRITERIA.map((c) => ({ id: c.id, weight: { privacy: 3, offline: 2, ops: 1 }[c.id] ?? 0 })) });
  assert.equal(scoreModelChoice({}).leaning, 'either — weigh the details');
  assert.throws(() => scoreModelChoice({ privacy: 5 }), RangeError);
  const { steps, result } = traceModelChoice({ ops: 3, speed: 3, quality: 2, privacy: 1, spiky: 2 });
  assert.deepEqual(validateTrace(steps), []);
  assert.equal(result.leaning, 'closed (API)');
  assert.equal(finalStep(steps).state.closed, result.closed);
});
