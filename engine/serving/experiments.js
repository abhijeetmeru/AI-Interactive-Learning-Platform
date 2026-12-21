// The Module 18 experiments: every number the serving lessons quote comes
// from a function here, memoized so lessons, tests and visualizations that
// ask for the same run share one result. Also the traces for the
// throughput, time-to-first-token, batching, paging, prefix-caching and vLLM
// visualizations.

import { simulate } from './simulator.js';
import { stepTime, decodeSpeed, kvCapacity, ridgeBatch, MODEL, GPUS } from './hardware.js';
import { acmeTraffic, SMALL_BATCH, SYSTEM_TOKENS } from '../../data/serving/workload.js';
import { makeStep } from '../trace.js';
import { createRng, hashString } from '../random.js';

const memo = new Map();
const once = (key, fn) => {
  if (!memo.has(key)) memo.set(key, fn());
  return memo.get(key);
};

/** Acme traffic (memoized). */
export const traffic = (o = {}) => once(`traffic|${JSON.stringify(o)}`, () => acmeTraffic(o));

/** One simulation of Acme traffic (memoized). trafficOptions → acmeTraffic, options → simulate. */
export function run(trafficOptions = {}, options = {}) {
  return once(`run|${JSON.stringify(trafficOptions)}|${JSON.stringify(options)}`, () => simulate(traffic(trafficOptions), options));
}

/** The standard load: 600 requests at 30 per second. */
export const STANDARD = Object.freeze({ n: 600, ratePerSec: 30 });

// ---------- throughput vs latency ----------

export const BATCHES = Object.freeze([1, 2, 4, 8, 16, 32, 64, 128, 256]);

/** Decode speed at each batch size (closed form from the performance model). */
export function batchCurve({ gpu = 'gpu-24', context = 1000 } = {}) {
  return BATCHES.map((batch) => decodeSpeed({ batch, context, gpu }));
}

export const RATES = Object.freeze([10, 20, 30, 40, 60]);

/** Throughput and latency at several arrival rates. */
export function loadSweep({ rates = RATES, n = 600, options = {} } = {}) {
  return rates.map((ratePerSec) => {
    const s = run({ n, ratePerSec }, options).summary;
    return { ratePerSec, throughput: s.throughput, requestsPerSecond: s.requestsPerSecond, ttftP50: s.ttft.p50, ttftP95: s.ttft.p95, itlP95: s.itl.p95, tpotMean: s.tpot.mean, e2eP50: s.e2e.p50, e2eP95: s.e2e.p95, avgBatch: s.avgDecodeBatch, peakRunning: s.peakRunning };
  });
}

/** Little's law check: average requests in the system = arrival rate × average time in the system. */
export function littlesLaw({ ratePerSec = 20, n = 600 } = {}) {
  const r = run({ n, ratePerSec });
  const done = r.requests.filter((q) => q.status === 'done');
  const start = done[0].arrival;
  const end = Math.max(...done.map((q) => q.finishedAt));
  // time-average of requests in the system, from each request's [arrival, finish] interval
  const inSystem = done.reduce((s, q) => s + (q.finishedAt - q.arrival), 0) / (end - start);
  const meanE2e = done.reduce((s, q) => s + q.e2eMs, 0) / done.length / 1000;
  const lambda = done.length / ((end - start) / 1000);
  return { ratePerSec, measuredRate: lambda, meanSeconds: meanE2e, average: inSystem, predicted: lambda * meanE2e };
}

/** Effect of the per-step token budget (max_num_batched_tokens) at the standard load. */
export function budgetSweep({ budgets = [512, 2048, 8192], traffic: t = STANDARD } = {}) {
  return budgets.map((maxBatchedTokens) => {
    const s = run(t, { maxBatchedTokens }).summary;
    return { maxBatchedTokens, ttftP50: s.ttft.p50, ttftP95: s.ttft.p95, itlP95: s.itl.p95, itlMax: s.itl.max, throughput: s.throughput };
  });
}

/** Offline batch job (everything arrives at once) with different caps on running requests. */
export function offlineSweep({ caps = [1, 8, 32, 128, 256], n = 300 } = {}) {
  return caps.map((maxNumSeqs) => {
    const s = run({ n, burst: true, seed: 'acme-batch' }, { maxNumSeqs }).summary;
    return { maxNumSeqs, throughput: s.throughput, tpotMean: s.tpot.mean, durationS: s.durationMs / 1000, avgBatch: s.avgDecodeBatch };
  });
}

/** Highest tested arrival rate that meets a latency target ("goodput"). */
export function maxRateWithin({ ttftP95Ms = 500, itlP95Ms = 50, rates = [10, 15, 20, 25, 30, 35, 40, 45, 50] } = {}) {
  const rows = loadSweep({ rates });
  const ok = rows.filter((r) => r.ttftP95 <= ttftP95Ms && r.itlP95 <= itlP95Ms);
  return { rows, best: ok.length ? ok.at(-1).ratePerSec : 0 };
}

export const THROUGHPUT_CODE = ['step time = max(compute, memory) + overhead', 'memory: read all weights once + every sequence\u2019s KV cache', 'compute: 2 × parameters × tokens in the step', 'throughput = batch ÷ step time; each user gets 1 ÷ step time', 'more traffic → bigger batches → more tokens/s but slower per user'];

/** Trace: batch sizes 1 → 256, then arrival rates. */
export function traceThroughput({ gpu = 'gpu-24', context = 1000, view = 'batch' } = {}) {
  const steps = [];
  if (view === 'batch') {
    const curve = batchCurve({ gpu, context });
    curve.forEach((c, i) => {
      steps.push(
        makeStep({
          state: { view, curve: curve.slice(0, i + 1), all: curve, current: c, ridge: ridgeBatch(gpu), gpu: GPUS[gpu].label, context },
          operation: `batch of ${c.batch}`,
          codeLine: c.bound === 'compute' ? 3 : 2,
          highlights: [i],
          metrics: { 'step time (ms)': c.stepMs.toFixed(2), 'tokens/s (all users)': Math.round(c.tokensPerSecond), 'tokens/s per user': Math.round(c.perUserTokensPerSecond), 'limited by': c.bound },
          explanation:
            i === 0
              ? `One sequence alone: each step reads all ${(MODEL.weightBytes / 1e9).toFixed(2)} GB of weights to make one token, ${c.memoryMs.toFixed(2)} ms of memory time against ${c.computeMs.toFixed(3)} ms of arithmetic. The GPU mostly waits for memory.`
              : `${c.batch} sequences share each read of the weights: the step takes ${c.stepMs.toFixed(2)} ms instead of ${curve[0].stepMs.toFixed(2)} ms, so the server makes ${Math.round(c.tokensPerSecond)} tokens/s in total, but each user now gets a token every ${c.stepMs.toFixed(2)} ms.`,
        }),
      );
    });
    return { steps, result: curve };
  }
  const rows = loadSweep();
  rows.forEach((r, i) => {
    steps.push(
      makeStep({
        state: { view, rows: rows.slice(0, i + 1), all: rows, current: r },
        operation: `${r.ratePerSec} requests per second`,
        codeLine: 5,
        highlights: [i],
        metrics: { 'output tokens/s': Math.round(r.throughput), 'p95 time to first token (ms)': Math.round(r.ttftP95), 'p95 gap between tokens (ms)': r.itlP95.toFixed(1), 'average decode batch': r.avgBatch.toFixed(1) },
        explanation:
          r.ttftP95 > 1000
            ? `At ${r.ratePerSec} requests per second the server can no longer keep up: requests queue, and the slowest 5% wait ${(r.ttftP95 / 1000).toFixed(1)} s for their first token, while throughput has stopped growing (${Math.round(r.throughput)} tokens/s).`
            : `At ${r.ratePerSec} requests per second the batch averages ${r.avgBatch.toFixed(1)} sequences and the server makes ${Math.round(r.throughput)} tokens/s; p95 time to first token is ${Math.round(r.ttftP95)} ms.`,
      }),
    );
  });
  return { steps, result: rows };
}

// ---------- time to first token ----------

/** Time to first token for one request, part by part (no other traffic unless queueMs is given). */
export function ttftParts({ promptTokens = 885, cachedTokens = 0, networkMs = 50, queueMs = 0, reasoningTokens = 0, gpu = 'gpu-24', context } = {}) {
  const prefill = stepTime({ prefill: [{ start: cachedTokens, tokens: promptTokens - cachedTokens }] }, { gpu }).ms;
  const decode = stepTime({ decode: [promptTokens] }, { gpu }).ms;
  const reasoning = reasoningTokens * decode;
  const parts = [
    { part: 'network, there and back', ms: networkMs },
    { part: 'waiting in the queue', ms: queueMs },
    { part: `prefill (${promptTokens - cachedTokens} prompt tokens)`, ms: prefill },
    ...(reasoningTokens ? [{ part: `reasoning (${reasoningTokens} hidden tokens)`, ms: reasoning }] : []),
  ];
  return { parts, total: parts.reduce((s, p) => s + p.ms, 0), prefill, decode, context: context ?? promptTokens };
}

export const PROMPT_SIZES = Object.freeze([100, 1000, 4000, 8000]);

/** Prefill time at several prompt lengths. */
export function prefillCurve({ gpu = 'gpu-24', sizes = PROMPT_SIZES } = {}) {
  return sizes.map((promptTokens) => {
    const s = stepTime({ prefill: [{ start: 0, tokens: promptTokens }] }, { gpu });
    return { promptTokens, ms: s.ms, bound: s.bound, perToken: s.ms / promptTokens };
  });
}

/** Time to first token by request kind at the standard load. */
export function ttftByKind({ traffic: t = STANDARD, options = {} } = {}) {
  const r = run(t, options);
  const kinds = {};
  for (const q of r.requests) if (q.status === 'done') (kinds[q.kind] ??= []).push(q.ttftMs);
  return Object.fromEntries(Object.entries(kinds).map(([k, xs]) => [k, { n: xs.length, p50: [...xs].sort((a, b) => a - b)[Math.ceil(0.5 * xs.length) - 1], p95: [...xs].sort((a, b) => a - b)[Math.ceil(0.95 * xs.length) - 1] }]));
}

export const TTFT_CODE = ['client sends the request (network)', 'server queues it until there is room', 'prefill: process the whole prompt', 'the step that ends prefill samples token 1', 'token 1 travels back: time to first token', 'later tokens: one per decode step'];

/** Trace: one request's journey to its first token. */
export function traceTtft({ promptTokens = 885, cachedTokens = 0, networkMs = 50, ratePerSec = 0, reasoningTokens = 0, gpu = 'gpu-24' } = {}) {
  const queueMs = ratePerSec ? run({ n: 600, ratePerSec }).summary.queue.p95 : 0;
  const t = ttftParts({ promptTokens, cachedTokens, networkMs, queueMs, reasoningTokens, gpu });
  const steps = [];
  let clock = 0;
  const lane = [];
  const add = (label, ms, line, why) => {
    lane.push({ label, from: clock, ms });
    clock += ms;
    steps.push(makeStep({ state: { lane: [...lane], total: t.total, decode: t.decode, promptTokens, cachedTokens }, operation: label, codeLine: line, highlights: [lane.length - 1], metrics: { 'clock (ms)': Math.round(clock), [label]: `${ms.toFixed(1)} ms` }, explanation: why }));
  };
  add('request travels to the server', networkMs / 2, 1, `Half of a ${networkMs} ms round trip (illustrative): the request reaches the server.`);
  add('waiting in the queue', queueMs, 2, queueMs ? `At ${ratePerSec} requests per second the slowest 5% wait ${Math.round(queueMs)} ms before their prompt is scheduled (from the simulator).` : 'Nothing else is running, so the request starts at once.');
  add('prefill', t.prefill, 3, `${promptTokens - cachedTokens} prompt tokens are processed in one pass${cachedTokens ? ` (${cachedTokens} more were already in the prefix cache)` : ''}: ${t.prefill.toFixed(1)} ms. Prefill is limited by arithmetic, so it grows with prompt length.`);
  if (reasoningTokens) add('reasoning', t.parts.find((p) => p.part.startsWith('reasoning')).ms, 4, `A reasoning model writes ${reasoningTokens} hidden tokens first, one decode step each (${t.decode.toFixed(2)} ms): they all come before the first visible token.`);
  add('first token travels back', networkMs / 2, 5, `The first token reaches the user at ${Math.round(clock + networkMs / 2)} ms. Each later token follows ${t.decode.toFixed(2)} ms after the one before (one decode step, with no other traffic).`);
  return { steps, result: t };
}

// ---------- continuous batching ----------

export const BATCH_CODE = ['static: take a batch, prefill all (padded to the longest)', 'static: decode until the LONGEST request ends', 'continuous: every step, running requests decode first', 'continuous: admit waiting requests into free slots', 'chunked prefill: split a long prompt to fit the token budget'];

/** The small batch run step by step. */
export function smallBatchRun({ policy = 'continuous', chunkedPrefill = true, maxNumSeqs = 4, maxBatchedTokens = 64 } = {}) {
  return once(`small|${policy}|${chunkedPrefill}|${maxNumSeqs}|${maxBatchedTokens}`, () => simulate(SMALL_BATCH, { policy, chunkedPrefill, maxNumSeqs, maxBatchedTokens, kvTokens: 4096, memory: policy === 'static' ? 'contiguous' : 'paged', recordSteps: true, maxModelLen: 128 }));
}

/** Static vs continuous batching on Acme traffic. */
export function batchingComparison({ ratePerSec = 8, n = 300, staticSizes = [8, 32] } = {}) {
  const t = { n, ratePerSec };
  const rows = [...staticSizes.map((s) => ({ label: `static, batches of ${s}`, policy: 'static', maxNumSeqs: s })), { label: 'continuous', policy: 'continuous' }].map((c) => {
    const opts = c.policy === 'static' ? { policy: 'static', maxNumSeqs: c.maxNumSeqs, memory: 'contiguous' } : {};
    const s = run(t, opts).summary;
    return { label: c.label, policy: c.policy, throughput: s.throughput, ttftP50: s.ttft.p50, ttftP95: s.ttft.p95, e2eP95: s.e2e.p95, paddingTokens: s.paddingTokens, prefillComputed: s.prefillComputed, avgBatch: s.avgDecodeBatch };
  });
  return rows;
}

/** Chunked prefill on and off at the standard load. */
export function chunkingComparison({ traffic: t = STANDARD } = {}) {
  return [true, false].map((chunkedPrefill) => {
    const s = run(t, { chunkedPrefill }).summary;
    return { chunkedPrefill, itlP95: s.itl.p95, itlMax: s.itl.max, ttftP95: s.ttft.p95, throughput: s.throughput };
  });
}

/** Trace: the small batch, step by step. */
export function traceBatching({ policy = 'continuous', chunkedPrefill = true } = {}) {
  const r = smallBatchRun({ policy, chunkedPrefill });
  const ids = SMALL_BATCH.map((q) => q.id);
  const rows = Object.fromEntries(ids.map((id) => [id, []]));
  const steps = r.steps.map((s, i) => {
    const byId = Object.fromEntries(s.batch.map((b) => [b.id, b]));
    for (const id of ids) {
      const q = SMALL_BATCH.find((x) => x.id === id);
      const b = byId[id];
      const finishedBefore = r.requests.find((x) => x.id === id).finishedAt;
      let cell = 'idle';
      if (b) cell = b.kind; // prefill | decode | padding
      else if (q.arrival > s.t0) cell = 'not yet';
      else if (finishedBefore !== null && finishedBefore <= s.t0) cell = 'done';
      else cell = 'waiting';
      rows[id].push(cell);
    }
    const useful = s.batch.filter((b) => b.kind !== 'padding').length;
    return makeStep({
      state: { rows: Object.fromEntries(ids.map((id) => [id, [...rows[id]]])), step: i, t: s.t, batch: s.batch, waiting: s.waiting, finished: s.finished, policy, ids },
      operation: `step ${i + 1}: ${s.batch.map((b) => `${b.id}${b.kind === 'prefill' ? ` prefill ${b.real}` : b.kind === 'padding' ? ' padding' : ''}`).join(', ')}`,
      codeLine: policy === 'static' ? (s.batch.some((b) => b.kind === 'prefill') ? 1 : 2) : s.batch.some((b) => b.kind === 'prefill' && b.real < SMALL_BATCH.find((q) => q.id === b.id).promptTokens) ? 5 : s.batch.some((b) => b.kind === 'prefill') ? 4 : 3,
      highlights: s.finished,
      metrics: { 'clock (ms)': s.t.toFixed(1), 'rows in the batch': s.batch.length, 'useful rows': useful, waiting: s.waiting.length, finished: r.requests.filter((x) => x.finishedAt !== null && x.finishedAt <= s.t).length },
      explanation:
        (s.finished.length ? `${s.finished.join(', ')} finished. ` : '') +
        (policy === 'static'
          ? s.batch.some((b) => b.kind === 'padding')
            ? `${s.batch.filter((b) => b.kind === 'padding').map((b) => b.id).join(', ')} already finished but still take a row until the longest request ends; ${s.waiting.length ? `${s.waiting.join(', ')} must wait for the whole batch.` : 'nothing else is waiting.'}`
            : s.batch.some((b) => b.kind === 'prefill')
              ? `A new batch starts: every prompt is processed, padded to the longest (${Math.max(...s.batch.map((b) => b.tokens))} tokens each).`
              : 'Every request in the batch makes one token.'
          : s.batch.some((b) => b.kind === 'prefill')
            ? `Running requests make one token each, and ${s.batch.filter((b) => b.kind === 'prefill').map((b) => `${b.id} (${b.real} prompt tokens)`).join(', ')} ${s.batch.filter((b) => b.kind === 'prefill').length > 1 ? 'join' : 'joins'} in the same step${s.batch.some((b) => b.kind === 'prefill' && b.real < SMALL_BATCH.find((q) => q.id === b.id).promptTokens) ? ', with a prompt cut to fit the 64-token budget' : ''}.`
            : 'Every running request makes one token; a freed slot will be filled at the next step.'),
    });
  });
  const s = r.summary;
  return { steps, result: { durationMs: s.durationMs, ttftP50: s.ttft.p50, e2eP95: s.e2e.p95, paddingTokens: s.paddingTokens, steps: s.steps } };
}

// ---------- PagedAttention ----------

/** Contiguous (reserve prompt + max_tokens, or up to max_model_len when unset) vs paged on Acme traffic. */
export function pagingComparison({ gpuMemoryUtilization = 0.4, traffic: t = STANDARD } = {}) {
  const unset = { ...t, maxTokens: null };
  const rows = [
    { label: 'contiguous, max_tokens 1,024 reserved', memory: 'contiguous', t },
    { label: 'contiguous, max_tokens unset (reserve to 8,192)', memory: 'contiguous', t: unset },
    { label: 'paged, blocks of 16', memory: 'paged', t },
  ].map((c) => {
    const reqs = traffic(c.t.maxTokens === null ? { ...t } : c.t).map((r) => (c.t.maxTokens === null ? { ...r, maxTokens: undefined } : r));
    const s = once(`paging|${c.label}|${gpuMemoryUtilization}|${JSON.stringify(t)}`, () => simulate(reqs, { memory: c.memory, gpuMemoryUtilization })).summary;
    return { label: c.label, memory: c.memory, wasteShare: s.wasteShare, peakRunning: s.peakRunning, ttftP50: s.ttft.p50, ttftP95: s.ttft.p95, throughput: s.throughput, e2eP95: s.e2e.p95 };
  });
  return { capacityTokens: kvCapacity({ gpuMemoryUtilization }).tokens, rows };
}

/** Memory a request occupies with paging: whole blocks; the waste is the unfilled part of the last block. */
export function blockWaste({ tokens, blockSize }) {
  const blocks = Math.ceil(tokens / blockSize);
  return { blocks, allocated: blocks * blockSize, wasted: blocks * blockSize - tokens };
}

/** Average waste per request for several block sizes on Acme traffic (prompt + output). */
export function blockSizeSweep({ sizes = [1, 16, 64, 128], traffic: t = STANDARD } = {}) {
  const reqs = traffic(t);
  return sizes.map((blockSize) => {
    const w = reqs.map((r) => blockWaste({ tokens: r.promptTokens + r.outputTokens, blockSize }));
    const wasted = w.reduce((s, x) => s + x.wasted, 0);
    const allocated = w.reduce((s, x) => s + x.allocated, 0);
    return { blockSize, meanWasted: wasted / reqs.length, share: wasted / allocated };
  });
}

/** Memory for n parallel samples of one prompt, without and with shared prompt blocks. */
export function parallelSampling({ promptTokens = 885, outputTokens = 150, n = 4, blockSize = 16, bytesPerToken = MODEL.kvBytesPerToken } = {}) {
  const sep = n * blockWaste({ tokens: promptTokens + outputTokens, blockSize }).allocated;
  const fullPromptBlocks = Math.floor(promptTokens / blockSize);
  // shared: the prompt's full blocks once; each sample gets its own copy of the partly filled last prompt block (copy-on-write) and its own output blocks
  const perSample = blockWaste({ tokens: promptTokens + outputTokens - fullPromptBlocks * blockSize, blockSize }).allocated;
  const shared = fullPromptBlocks * blockSize + n * perSample;
  return { separate: sep, shared, saved: 1 - shared / sep, separateMB: (sep * bytesPerToken) / 1e6, sharedMB: (shared * bytesPerToken) / 1e6 };
}

export const PAGING_CODE = ['contiguous: reserve prompt + max_tokens slots up front', 'contiguous: first fit; freed ranges leave holes', 'paged: a block table maps each request to fixed-size blocks', 'paged: take a new block only when the last one is full', 'paged: out of blocks → preempt the newest request, recompute later'];

/** A tiny memory (20 blocks of 16 tokens = 320 slots) for the step-by-step memory map. */
export const SMALL_MEMORY = Object.freeze({ kvTokens: 320, blockSize: 16, maxModelLen: 128 });

/** Trace: the small batch in a tiny memory, contiguous or paged. */
export function tracePaging({ memory = 'paged', maxTokensSet = true } = {}) {
  const reqs = SMALL_BATCH.map((q) => ({ ...q, maxTokens: maxTokensSet ? 16 : undefined }));
  const r = once(`tpaging|${memory}|${maxTokensSet}`, () => simulate(reqs, { ...SMALL_MEMORY, memory, maxNumSeqs: 8, maxBatchedTokens: 64, recordSteps: true }));
  const steps = r.steps.map((s, i) =>
    makeStep({
      state: { memory, capacity: s.capacity, blockSize: SMALL_MEMORY.blockSize, layout: s.memory, holes: s.holes, waiting: s.waiting, running: s.running, used: s.used, allocated: s.allocated, t: s.t },
      operation: `step ${i + 1}: ${s.running.length} running, ${s.waiting.length} waiting`,
      codeLine: memory === 'paged' ? (s.waiting.length && s.allocated + SMALL_MEMORY.blockSize > s.capacity ? 5 : 4) : s.holes?.length > 1 ? 2 : 1,
      highlights: s.running,
      metrics: { 'tokens stored': s.used, 'slots held': s.allocated, 'held but empty': s.allocated - s.used, 'free slots': s.capacity - s.allocated, waiting: s.waiting.length },
      explanation:
        memory === 'paged'
          ? `${s.running.length} requests hold ${s.allocated / SMALL_MEMORY.blockSize} blocks for ${s.used} tokens: only the last block of each is partly empty (${s.allocated - s.used} slots).${s.waiting.length ? ` ${s.waiting.join(', ')} wait${s.waiting.length > 1 ? '' : 's'} for ${s.capacity - s.allocated < SMALL_MEMORY.blockSize ? 'a free block' : 'a free slot in the batch or token budget'}.` : ''}`
          : `${s.running.length} requests reserved ${s.allocated} slots up front (prompt + ${maxTokensSet ? 'max_tokens = 16' : 'up to max_model_len = 128'}) but have filled only ${s.used}.${s.waiting.length ? ` ${s.waiting.join(', ')} cannot start: no free range is large enough${s.capacity - s.allocated > 0 ? ` (${s.capacity - s.allocated} slots are free, in ${s.holes.length} piece${s.holes.length > 1 ? 's' : ''})` : ''}.` : ''}`,
    }),
  );
  const sum = r.summary;
  return { steps, result: { durationMs: sum.durationMs, wasteShare: sum.wasteShare, peakRunning: sum.peakRunning, ttftP95: sum.ttft.p95 } };
}

// ---------- prefix caching ----------

/** Token counts of the support agent's v3 prompt pieces (course tokenizer): message overhead + static rules, the customer line, tool definitions. */
export const PROMPT_PIECES = Object.freeze({ staticSystem: 113, customerLine: 12, tools: 380 });

export const LAYOUTS = Object.freeze({
  'customer-in-system': 'Customer line inside the system prompt, before the tools (as v3 sends it)',
  'customer-last': 'Static system prompt and tools first, customer line after them',
  'timestamp-first': 'Current time at the very start, then everything else',
});

const customerOf = (id, customers) => 1 + (hashString(id) % customers);

/** Acme traffic re-laid out with a customer per request. */
export function prefixTraffic({ layout = 'customer-in-system', customers = 30, n = 400, ratePerSec = 20, salted = false } = {}) {
  return once(`ptraffic|${layout}|${customers}|${n}|${ratePerSec}|${salted}`, () =>
    acmeTraffic({ n, ratePerSec, seed: 'acme-prefix' }).map((r) => {
      const c = customerOf(r.id, customers);
      const user = [`user-${r.id}`, r.promptTokens - SYSTEM_TOKENS];
      const { staticSystem: S, customerLine: L, tools: T } = PROMPT_PIECES;
      const parts =
        layout === 'customer-in-system'
          ? [['system-static', S], [`customer-${c}`, L], ['tools', T], user]
          : layout === 'customer-last'
            ? [['system-static', S], ['tools', T], [`customer-${c}`, L], user]
            : [[`time-${r.id}`, 10], ['system-static', S], [`customer-${c}`, L], ['tools', T], user];
      const promptTokens = parts.reduce((s, [, k]) => s + k, 0);
      return { ...r, parts, promptTokens, customer: c, ...(salted ? { salt: `tenant-${c}` } : {}) };
    }),
  );
}

/** Prefix caching on and off for each layout. */
export function prefixComparison({ customers = 30, kvTokens = null, blockSize = 16, salted = false } = {}) {
  return Object.keys(LAYOUTS).map((layout) => {
    const reqs = prefixTraffic({ layout, customers, salted });
    const sim = (prefixCaching) => once(`prefix|${layout}|${customers}|${kvTokens}|${blockSize}|${salted}|${prefixCaching}`, () => simulate(reqs, { prefixCaching, blockSize, ...(kvTokens ? { kvTokens } : {}) })).summary;
    const off = sim(false);
    const on = sim(true);
    return { layout, label: LAYOUTS[layout], hitRate: on.prefixHitRate, cachedTokens: on.cachedTokens, promptTokens: on.promptTokens, prefillOff: off.prefillComputed, prefillOn: on.prefillComputed, ttftP50Off: off.ttft.p50, ttftP50On: on.ttft.p50, ttftP95Off: off.ttft.p95, ttftP95On: on.ttft.p95, evictions: on.evictions };
  });
}

/** Full blocks of a prefix that can be reused, and the tokens left to recompute. */
export function reusableTokens({ prefixTokens, blockSize = 16 }) {
  const blocks = Math.floor(prefixTokens / blockSize);
  return { blocks, reusable: blocks * blockSize, recomputed: prefixTokens - blocks * blockSize };
}

/** A six-turn conversation: each turn's prompt is the previous prompt + the answer + a new question. */
export function conversation({ turns = 6, prefixCaching = true, blockSize = 16 } = {}) {
  return once(`conv|${turns}|${prefixCaching}|${blockSize}`, () => {
    const rng = createRng(hashString('conversation'));
    const reqs = [];
    let parts = [['system-static', PROMPT_PIECES.staticSystem], ['tools', PROMPT_PIECES.tools], ['customer-7', PROMPT_PIECES.customerLine]];
    for (let k = 1; k <= turns; k++) {
      const q = 25 + Math.floor(rng() * 40);
      const a = 90 + Math.floor(rng() * 80);
      const id = `turn${k}`;
      parts = [...parts, [`question-${k}`, q]];
      reqs.push({ id, arrival: (k - 1) * 20000, promptTokens: parts.reduce((s, [, x]) => s + x, 0), outputTokens: a, parts: parts.map((p) => [...p]) });
      parts = [...parts, [`gen:${id}`, a]];
    }
    const r = simulate(reqs, { prefixCaching, blockSize });
    return r.requests.map((q) => ({ id: q.id, promptTokens: q.promptTokens, cachedTokens: q.cachedTokens, ttftMs: q.ttftMs }));
  });
}

export const PREFIX_CODE = ['split the prompt into blocks of 16 tokens', 'hash(block) = hash(previous block\u2019s hash, this block\u2019s tokens)', 'look up each hash in order; stop at the first miss', 'reuse the hits, compute the rest (always at least the last token)', 'full blocks are added to the cache; free ones are evicted least recently used first'];

/** Trace: requests from a few customers arriving one after another, with the cache filling up. */
export function tracePrefix({ layout = 'customer-in-system', prefixCaching = true, salted = false } = {}) {
  const reqs = prefixTraffic({ layout, customers: 3, n: 8, ratePerSec: 2, salted });
  const r = simulate(reqs, { prefixCaching, blockSize: 16 });
  const steps = [];
  let saved = 0;
  r.requests.forEach((q, i) => {
    const src = reqs[i];
    saved += q.cachedTokens;
    const shareable = Math.floor((q.promptTokens - 1) / 16);
    steps.push(
      makeStep({
        state: { parts: src.parts, promptTokens: q.promptTokens, cachedTokens: q.cachedTokens, blocks: Math.ceil(q.promptTokens / 16), hitBlocks: q.cachedTokens / 16, customer: src.customer, layout, history: r.requests.slice(0, i + 1).map((x, j) => ({ id: x.id, customer: reqs[j].customer, cached: x.cachedTokens, prompt: x.promptTokens, ttft: x.ttftMs })) },
        operation: `request ${i + 1} (customer ${src.customer}): ${q.cachedTokens} of ${q.promptTokens} prompt tokens from the cache`,
        codeLine: q.cachedTokens ? 4 : 3,
        highlights: [i],
        metrics: { 'tokens reused': q.cachedTokens, 'tokens computed': q.promptTokens - q.cachedTokens, 'time to first token (ms)': q.ttftMs.toFixed(1), 'reused so far': saved },
        explanation: !prefixCaching
          ? `Prefix caching is off: all ${q.promptTokens} tokens are computed again.`
          : q.cachedTokens
            ? `The first ${q.cachedTokens / 16} blocks (${q.cachedTokens} tokens) match blocks already in the cache, so prefill only computes ${q.promptTokens - q.cachedTokens} tokens. The chain stops at the first block whose tokens or earlier text differ${layout === 'customer-in-system' ? ' (here the customer line, which sits before the tools)' : ''}.`
            : i === 0
              ? `The cache is empty, so all ${q.promptTokens} tokens are computed; its ${shareable} full prompt blocks are stored for later requests.`
              : layout === 'timestamp-first'
                ? 'The very first tokens (the time) differ from every earlier request, so the first block misses and nothing after it can be reused, even though the rest is identical.'
                : salted
                  ? `This customer has its own cache salt, so blocks stored for other customers do not match.`
                  : 'No stored block matches the start of this prompt.',
      }),
    );
  });
  const s = r.summary;
  return { steps, result: { hitRate: s.prefixHitRate, cachedTokens: s.cachedTokens, prefillComputed: s.prefillComputed } };
}

// ---------- vLLM ----------

/** vLLM-style start-up arithmetic: memory budget, KV cache tokens and maximum concurrency at max_model_len. */
export function vllmStartup({ gpu = 'gpu-24', gpuMemoryUtilization = 0.9, maxModelLen = 8192, blockSize = 64 } = {}) {
  const c = kvCapacity({ gpu, gpuMemoryUtilization });
  const blocks = Math.floor(c.tokens / blockSize);
  const tokens = blocks * blockSize;
  return { ...c, blocks, kvTokens: tokens, maxConcurrency: tokens / maxModelLen, logLine: `GPU KV cache size: ${tokens.toLocaleString('en-US')} tokens, Maximum concurrency for ${maxModelLen.toLocaleString('en-US')} tokens per request: ${(tokens / maxModelLen).toFixed(2)}x`, fitsOneRequest: tokens >= maxModelLen };
}

/** Simulated vLLM-like server at the standard load for several memory settings. */
export function memorySweep({ utils = [0.25, 0.3, 0.4, 0.9], traffic: t = STANDARD, blockSize = 64 } = {}) {
  return utils.map((gpuMemoryUtilization) => {
    const s = run(t, { gpuMemoryUtilization, blockSize }).summary;
    const st = vllmStartup({ gpuMemoryUtilization, blockSize });
    return { gpuMemoryUtilization, kvTokens: st.kvTokens, preemptions: s.preemptions, prefillComputed: s.prefillComputed, promptTokens: s.promptTokens, ttftP50: s.ttft.p50, ttftP95: s.ttft.p95, throughput: s.throughput, peakUsage: s.peakUsage };
  });
}

export const VLLM_CODE = ['start-up: load weights, measure memory, size the KV cache', 'each step: schedule decodes, then prefills, within max_num_seqs and max_num_batched_tokens', 'allocate KV blocks; out of blocks → preempt and recompute later', 'stream tokens back through the OpenAI-compatible API', 'export metrics at /metrics'];

/** Trace: a simulated vLLM server — start-up, then its metrics over time. */
export function traceVllm({ gpuMemoryUtilization = 0.9, maxNumSeqs = 256, maxBatchedTokens = 2048, ratePerSec = 30, blockSize = 64 } = {}) {
  const st = vllmStartup({ gpuMemoryUtilization, blockSize });
  const steps = [];
  steps.push(
    makeStep({
      state: { phase: 'startup', startup: st, samples: [], gpuMemoryUtilization },
      operation: 'start-up: size the KV cache',
      codeLine: 1,
      metrics: { 'weights (GB)': (st.weightBytes / 1e9).toFixed(2), 'KV cache (GB)': (st.kvBytes / 1e9).toFixed(2), 'KV cache tokens': st.kvTokens.toLocaleString('en-US'), blocks: st.blocks },
      explanation: `Of ${GPUS['gpu-24'].memoryGB} GB, ${Math.round(gpuMemoryUtilization * 100)}% may be used: ${(st.weightBytes / 1e9).toFixed(2)} GB of weights and ${(st.reserveBytes / 1e9).toFixed(0)} GB for activations leave ${(st.kvBytes / 1e9).toFixed(2)} GB for the KV cache. vLLM would log: "${st.logLine}".`,
    }),
  );
  if (!st.fitsOneRequest || st.kvTokens <= 0) return { steps, result: { startup: st, summary: null } };
  const r = once(`vllm|${gpuMemoryUtilization}|${maxNumSeqs}|${maxBatchedTokens}|${ratePerSec}|${blockSize}`, () => simulate(traffic({ n: 600, ratePerSec }), { gpuMemoryUtilization, maxNumSeqs, maxBatchedTokens, blockSize, recordSteps: 'light' }));
  const all = r.steps;
  const end = all.at(-1).t;
  const samples = [];
  for (let k = 1; k <= 24; k++) {
    const at = (end * k) / 24;
    const s = all.find((x) => x.t >= at) ?? all.at(-1);
    samples.push({ t: s.t, running: s.running, waiting: s.waiting, usage: s.allocated / s.capacity, preemptions: s.preemptions });
  }
  samples.forEach((s, i) => {
    steps.push(
      makeStep({
        state: { phase: 'serving', startup: st, samples: samples.slice(0, i + 1), gpuMemoryUtilization },
        operation: `t = ${(s.t / 1000).toFixed(1)} s`,
        codeLine: s.preemptions > (i ? samples[i - 1].preemptions : 0) ? 3 : 2,
        highlights: [i],
        metrics: { 'vllm:num_requests_running': s.running, 'vllm:num_requests_waiting': s.waiting, 'vllm:kv_cache_usage_perc': s.usage.toFixed(2), 'vllm:num_preemptions (total)': s.preemptions },
        explanation:
          s.preemptions > (i ? samples[i - 1].preemptions : 0)
            ? `The KV cache is full (${Math.round(s.usage * 100)}%), so the scheduler preempted requests and will recompute them later: ${s.preemptions} preemptions so far. Requests waiting: ${s.waiting}.`
            : `${s.running} requests running, ${s.waiting} waiting, KV cache ${Math.round(s.usage * 100)}% full.`,
      }),
    );
  });
  const sm = r.summary;
  return { steps, result: { startup: st, summary: { ttftP95: sm.ttft.p95, itlP95: sm.itl.p95, preemptions: sm.preemptions, throughput: sm.throughput } } };
}

/**
 * Four of vLLM's metrics as the /metrics endpoint shows them (Prometheus
 * text format, names and help texts from vLLM 0.35.0). The values are the
 * caller's; the labels follow vLLM's (model_name, engine).
 */
export function metricsText({ running = 0, waiting = 0, usage = 0, preemptions = 0, model = 'unsloth/Llama-3.2-1B-Instruct' } = {}) {
  const labels = `{model_name="${model}",engine="0"}`;
  const f = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));
  return [
    '# HELP vllm:num_requests_running Number of requests in model execution batches.',
    '# TYPE vllm:num_requests_running gauge',
    `vllm:num_requests_running${labels} ${f(running)}`,
    '# HELP vllm:num_requests_waiting Number of requests waiting to be processed.',
    '# TYPE vllm:num_requests_waiting gauge',
    `vllm:num_requests_waiting${labels} ${f(waiting)}`,
    '# HELP vllm:kv_cache_usage_perc KV-cache usage. 1 means 100 percent usage.',
    '# TYPE vllm:kv_cache_usage_perc gauge',
    `vllm:kv_cache_usage_perc${labels} ${f(usage)}`,
    '# HELP vllm:num_preemptions Cumulative number of preemption from the engine.',
    '# TYPE vllm:num_preemptions counter',
    `vllm:num_preemptions_total${labels} ${f(preemptions)}`,
    '',
  ].join('\n');
}
