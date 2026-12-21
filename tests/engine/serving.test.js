// Module 18 engine: the GPU step-time model, the serving simulator
// (batching, paged and contiguous KV memory, preemption, prefix caching),
// server-sent events and their parser, speculative decoding on the toy
// n-gram models, and the traces behind the visualizations. Small cases are
// hand-computed; the rest pin the measured results the lessons report.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateTrace, finalStep } from '../../engine/trace.js';
import { GPUS, MODEL, stepTime, decodeSpeed, prefillTime, ridgeBatch, kvCapacity } from '../../engine/serving/hardware.js';
import { simulate } from '../../engine/serving/simulator.js';
import { acmeTraffic, SMALL_BATCH, SYSTEM_TOKENS } from '../../data/serving/workload.js';
import { createSSEParser, parseSSE, naiveParse, accumulate, networkChunks, sseEvents, tokenTimeline, storeRequest, partialJsonParses, traceStreaming, STORE_SYSTEM, ORDER_QUESTION } from '../../engine/serving/streaming.js';
import { servingSetup } from '../../engine/serving/setup.js';
import { speculativeModels, withTemperature, speculativeStep, generate, expectedTokens, improvementFactor, bestGamma, promptLookup, traceSpeculative } from '../../engine/serving/speculative.js';
import { createRng, hashString } from '../../engine/random.js';
import { reusableTokens, blockWaste, traceThroughput, traceTtft, traceBatching, tracePaging, tracePrefix, traceVllm, vllmStartup, metricsText } from '../../engine/serving/experiments.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const enc = (s) => new TextEncoder().encode(s);

test('step time: memory-bound decode, compute-bound prefill, hand-computed', () => {
  const g = GPUS['gpu-24'];
  close(MODEL.weightBytes, 2 * 1235814400);
  assert.equal(MODEL.kvBytesPerToken, 32768);
  const s = stepTime({ decode: [0] });
  // one token with an empty cache: memory = (weights + 1 KV token) / bandwidth
  close(s.memoryMs, ((MODEL.weightBytes + MODEL.kvBytesPerToken) / (g.bandwidthGBs * 1e9)) * 1000);
  assert.equal(s.bound, 'memory');
  close(s.ms, s.memoryMs + g.overheadMs);
  assert.equal(stepTime({}).ms, 0);
  assert.equal(prefillTime({ promptTokens: 1000 }).bound, 'compute');
  // more tokens in one step: same weights read once, so batch 64 costs far less than 64 steps
  const b1 = decodeSpeed({ batch: 1 });
  const b64 = decodeSpeed({ batch: 64 });
  assert.ok(b64.stepMs < 2 * b1.stepMs && b64.tokensPerSecond > 40 * b1.tokensPerSecond);
  assert.equal(Math.round(ridgeBatch()), 150);
  assert.equal(kvCapacity().tokens, 553233);
  assert.equal(kvCapacity({ gpuMemoryUtilization: 0.1 }).tokens, 0, 'below the weights there is no room for KV');
});

test('simulator: one request by hand, then queueing when memory is short', () => {
  const r = simulate([{ id: 'a', arrival: 0, promptTokens: 10, outputTokens: 3 }], { recordSteps: true });
  const q = r.requests[0];
  const p = stepTime({ prefill: [{ start: 0, tokens: 10 }] }).ms;
  close(q.ttftMs, p);
  close(q.e2eMs, p + stepTime({ decode: [10] }).ms + stepTime({ decode: [11] }).ms);
  assert.equal(r.steps.length, 3);
  assert.equal(r.steps[0].allocated, 16, 'paged memory hands out one 16-token block');
  // 48 tokens of memory = 3 blocks: the second 40-token prompt waits for the first to finish
  const two = simulate([{ id: 'a', arrival: 0, promptTokens: 40, outputTokens: 2 }, { id: 'b', arrival: 0, promptTokens: 40, outputTokens: 2 }], { kvTokens: 48, blockSize: 16 });
  assert.equal(two.requests[0].queueMs, 0);
  close(two.requests[1].queueMs, two.requests[0].e2eMs, 1e-6);
});

test('simulator: continuous beats static batching, paged beats contiguous', () => {
  const st = simulate(SMALL_BATCH, { policy: 'static', maxNumSeqs: 4, maxBatchedTokens: 64 }).summary;
  const co = simulate(SMALL_BATCH, { policy: 'continuous', maxNumSeqs: 4, maxBatchedTokens: 64 }).summary;
  assert.ok(co.ttft.mean < st.ttft.mean && co.durationMs <= st.durationMs);
  assert.ok(st.paddingTokens > 0 && co.paddingTokens === 0);
  const reqs = acmeTraffic({ n: 200, ratePerSec: 30 });
  const paged = simulate(reqs, { memory: 'paged', gpuMemoryUtilization: 0.4 }).summary;
  const contig = simulate(reqs, { memory: 'contiguous', gpuMemoryUtilization: 0.4 }).summary;
  assert.ok(paged.wasteShare < 0.01 && contig.wasteShare > 0.2, `${paged.wasteShare} ${contig.wasteShare}`);
  const tight = simulate(reqs, { gpuMemoryUtilization: 0.25, blockSize: 64 }).summary;
  assert.ok(tight.preemptions > 0 && tight.prefillComputed > tight.promptTokens, 'preempted requests are recomputed');
  assert.equal(acmeTraffic({ n: 5 })[0].parts[0][1], SYSTEM_TOKENS);
});

test('prefix cache: full blocks only, chain breaks at the first difference, salts isolate', () => {
  assert.deepEqual(reusableTokens({ prefixTokens: 505 }), { blocks: 31, reusable: 496, recomputed: 9 });
  const base = { arrival: 0, outputTokens: 1 };
  const reqs = [
    { ...base, id: 'a', promptTokens: 100, parts: [['sys', 64], ['u1', 36]] },
    { ...base, id: 'b', arrival: 1000, promptTokens: 100, parts: [['sys', 64], ['u2', 36]] },
    { ...base, id: 'c', arrival: 2000, promptTokens: 100, parts: [['x', 1], ['sys', 63], ['u3', 36]] },
    { ...base, id: 'd', arrival: 3000, promptTokens: 100, parts: [['sys', 64], ['u4', 36]], salt: 's1' },
    { ...base, id: 'e', arrival: 4000, promptTokens: 64, parts: [['sys', 64]] },
  ];
  const r = simulate(reqs, { prefixCaching: true, blockSize: 16 });
  const cached = Object.fromEntries(r.requests.map((q) => [q.id, q.cachedTokens]));
  assert.equal(cached.a, 0);
  assert.equal(cached.b, 64, 'four shared full blocks');
  assert.equal(cached.c, 0, 'a different first token changes every key');
  assert.equal(cached.d, 0, 'a salt changes the first key');
  assert.equal(cached.e, 48, 'the last token is always computed, so only 3 of 4 blocks are used');
  const off = simulate(reqs, { prefixCaching: false, blockSize: 16 });
  assert.ok(off.requests.every((q) => q.cachedTokens === 0));
});

test('block waste and paging arithmetic', () => {
  assert.deepEqual(blockWaste({ tokens: 33, blockSize: 16 }).blocks, 3);
  assert.equal(blockWaste({ tokens: 33, blockSize: 16 }).wasted, 15);
});

test('SSE parser: split lines, CRLF across chunks, comments, multi-line data, BOM, UTF-8 split', () => {
  const p = createSSEParser();
  assert.deepEqual(p.push(enc('\uFEFFdata: {"a"')), []);
  assert.deepEqual(p.push(enc(':1}\r')), []);
  assert.deepEqual(p.push(enc('\n\r\n')), [{ event: 'message', data: '{"a":1}', id: '' }]);
  const ev = parseSSE([enc(': ping\nevent: delta\nid: 7\ndata: one\ndata:two\n\n'), enc('data: tail-without-blank-line')]);
  assert.deepEqual(ev, [{ event: 'delta', data: 'one\ntwo', id: '7' }]);
  // ₹ is three bytes: split after two, the correct parser still decodes it
  const bytes = enc('data: ₹38,500\n\n');
  const at = 8;
  assert.equal(parseSSE([bytes.slice(0, at), bytes.slice(at)])[0].data, '₹38,500');
  const naive = naiveParse([bytes.slice(0, at), bytes.slice(at)]);
  assert.ok(naive.errors > 0 || naive.events.length === 0);
  assert.deepEqual(partialJsonParses(['{"order_id"', ': "AC-1', '0422"}']), { fragments: 3, parsed: 1 });
});

test('streaming: events reassemble into the Mock LLM reply in both formats, for any chunking', async () => {
  const { llm, pieces } = await servingSetup();
  const tl = tokenTimeline(llm, storeRequest(), pieces);
  const full = tl.tokens.map((t) => t.text).join('');
  assert.equal(full, tl.response.content);
  assert.ok(full.includes('₹38,500'));
  for (const format of ['openai', 'anthropic']) {
    const raw = sseEvents(tl, { format, includeUsage: true });
    const text = raw.map((e) => e.text).join('');
    for (const seed of ['net', 'other']) {
      const events = parseSSE(networkChunks(text, { seed }));
      const acc = accumulate(events, format);
      assert.equal(acc.text, full, `${format} ${seed}`);
      assert.ok(acc.sawDone);
    }
  }
  const tool = tokenTimeline(llm, storeRequest({ question: ORDER_QUESTION, tools: true }), pieces);
  const acc = accumulate(parseSSE(networkChunks(sseEvents(tool, { format: 'openai', pieces }).map((e) => e.text).join(''))), 'openai');
  assert.equal(acc.toolCalls[0].name, 'get_order');
  assert.equal(acc.toolCalls[0].args.order_id, 'AC-10422');
  assert.equal(acc.stop, 'tool_calls');
  assert.ok(STORE_SYSTEM.startsWith('You are Acme Cycles'));
  const tr = traceStreaming({ tl, pieces });
  assert.deepEqual(validateTrace(tr.steps ?? tr), []);
});

test('speculative decoding: temperature, expected tokens, exact greedy match, distribution', () => {
  assert.deepEqual([...withTemperature(new Float64Array([0.2, 0.5, 0.3]), 0)], [0, 1, 0]);
  close(expectedTokens(0.8, 4), (1 - 0.8 ** 5) / 0.2);
  close(expectedTokens(1, 4), 5);
  close(improvementFactor(0.5, 4, 0.05), (1 - 0.5 ** 5) / (0.5 * 1.2));
  assert.equal(bestGamma(0.5, 0.05).gamma, 3);
  // a perfect draft accepts everything: γ + 1 tokens per target pass
  assert.equal(generate({ draft: 'same', gamma: 4, tokens: 50 }).tokensPerTargetCall, 5);
  const g = generate({ draft: 'bigram', tokens: 60, temperature: 0 });
  assert.equal(g.text, generate({ method: 'plain', tokens: 60, temperature: 0 }).text);
  // one step never yields fewer than 1 or more than γ + 1 tokens
  const m = speculativeModels();
  const rng = createRng(hashString('t'));
  const ctx = ['the', 'city'].map((w) => m.target.index.get(w));
  for (let i = 0; i < 200; i++) {
    const s = speculativeStep({ target: m.target, draft: m.drafts.unigram, ctx, gamma: 3, rng });
    assert.ok(s.emitted.length >= 1 && s.emitted.length <= 4);
  }
  // prompt lookup on a copy task: one pass per token at most, fewer when the copy matches
  const src = Array.from({ length: 40 }, (_, i) => i);
  const r = promptLookup({ source: src, output: src.slice(10, 30) });
  assert.equal(r.tokens, 20);
  assert.ok(r.passes < 20);
});

test('every Module 18 trace validates and ends on its result', async () => {
  const { llm, pieces } = await servingSetup();
  const traces = [
    traceThroughput(),
    traceTtft(),
    traceBatching(),
    traceBatching({ policy: 'static' }),
    tracePaging(),
    tracePaging({ memory: 'contiguous' }),
    tracePrefix(),
    tracePrefix({ layout: 'timestamp-first' }),
    traceVllm(),
    traceSpeculative(),
    traceStreaming({ tl: tokenTimeline(llm, storeRequest(), pieces), pieces }),
  ];
  for (const t of traces) {
    const steps = t.steps ?? t;
    assert.deepEqual(validateTrace(steps), []);
    assert.ok(finalStep(steps));
  }
  const pre = tracePrefix();
  assert.equal(finalStep(pre.steps).metrics['reused so far'], pre.result.cachedTokens);
});

test('vLLM start-up numbers and metrics text', () => {
  const s = vllmStartup();
  assert.equal(s.kvTokens, 553216);
  assert.ok(s.logLine.includes('67.53x'));
  const text = metricsText({ running: 3, waiting: 1, usage: 0.5 });
  assert.ok(text.includes('vllm:num_requests_running{model_name="unsloth/Llama-3.2-1B-Instruct",engine="0"} 3'));
  assert.ok(text.includes('# TYPE vllm:kv_cache_usage_perc gauge'));
});
