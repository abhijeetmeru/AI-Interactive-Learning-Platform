// A simple performance model of one GPU running one model, used by every
// Module 18 lesson.
//
// Each engine step runs the model once over a batch of tokens. Its time is
// the larger of two costs (the "roofline" idea):
//   compute = floating-point operations ÷ the GPU's speed
//   memory  = bytes read from GPU memory ÷ memory bandwidth
// plus a small fixed overhead (scheduling, launching kernels).
// Every step reads all the weights once, whatever the batch size, and each
// decoding sequence also reads its whole KV cache. That is why one decoding
// sequence leaves the GPU mostly idle, and why batching helps.
//
// The model is real (Llama 3.2 1B's shape, the same one Module 17 uses). The
// GPUs are illustrative: round numbers, already below spec-sheet peaks, that
// do not describe any product. Real kernels, attention backends and CUDA
// graphs change the constants, not the shape of the curves.

import { LLAMA_3_2_1B, paramCounts } from '../../data/tuning/model-shapes.js';

/** Illustrative GPUs (effective numbers, not any product's spec sheet). */
export const GPUS = Object.freeze({
  'gpu-24': Object.freeze({ id: 'gpu-24', label: '24 GB GPU (illustrative)', memoryGB: 24, bandwidthGBs: 1000, tflops: 150, overheadMs: 1 }),
  'gpu-80': Object.freeze({ id: 'gpu-80', label: '80 GB GPU (illustrative)', memoryGB: 80, bandwidthGBs: 3000, tflops: 600, overheadMs: 1 }),
});

/** Memory kept back for activations and buffers, in GB (vLLM measures this at start-up; we use a fixed, illustrative value). */
export const ACTIVATION_RESERVE_GB = 1;

/** The served model: Llama 3.2 1B in 16-bit (bf16). */
export function servedModel(shape = LLAMA_3_2_1B, bytesPerParam = 2, kvBytesPerValue = 2) {
  const counts = paramCounts(shape);
  return Object.freeze({
    name: shape.name,
    shape,
    params: counts.total,
    linearParams: counts.linear,
    lmHeadParams: shape.vocab * shape.hidden,
    weightBytes: counts.total * bytesPerParam,
    kvBytesPerToken: 2 * shape.layers * shape.kvHeads * shape.headDim * kvBytesPerValue,
    qDim: shape.heads * shape.headDim,
  });
}

export const MODEL = servedModel();

const gpuOf = (gpu) => (typeof gpu === 'string' ? GPUS[gpu] : gpu);

/** Attention operations for `n` new tokens whose positions start after `start` earlier tokens. */
function attentionFlops(model, start, n) {
  // Each new token at position p compares its query with p keys and mixes p values: 2 × 2 × qDim × p per layer.
  const positions = n * start + (n * (n + 1)) / 2;
  return 4 * model.shape.layers * model.qDim * positions;
}

/**
 * Time of one engine step.
 * @param {{ prefill?: { start: number, tokens: number }[], decode?: number[] }} batch
 *   prefill: chunks of prompt (start = tokens already in the cache); decode: context length of each decoding sequence.
 * @returns {{ ms: number, computeMs: number, memoryMs: number, overheadMs: number, bound: 'compute'|'memory', tokens: number, flops: number, bytes: number }}
 */
export function stepTime({ prefill = [], decode = [] }, { gpu = 'gpu-24', model = MODEL } = {}) {
  const g = gpuOf(gpu);
  const prefillTokens = prefill.reduce((s, c) => s + c.tokens, 0);
  const tokens = prefillTokens + decode.length;
  if (tokens === 0) return { ms: 0, computeMs: 0, memoryMs: 0, overheadMs: 0, bound: 'memory', tokens: 0, flops: 0, bytes: 0 };
  const logitRows = prefill.length + decode.length; // one next-token prediction per sequence
  let flops = 2 * model.linearParams * tokens + 2 * model.lmHeadParams * logitRows;
  let kvRead = 0;
  for (const c of prefill) {
    flops += attentionFlops(model, c.start, c.tokens);
    kvRead += c.start + c.tokens;
  }
  for (const ctx of decode) {
    flops += attentionFlops(model, ctx, 1);
    kvRead += ctx + 1;
  }
  const bytes = model.weightBytes + kvRead * model.kvBytesPerToken;
  const computeMs = (flops / (g.tflops * 1e12)) * 1000;
  const memoryMs = (bytes / (g.bandwidthGBs * 1e9)) * 1000;
  return { ms: Math.max(computeMs, memoryMs) + g.overheadMs, computeMs, memoryMs, overheadMs: g.overheadMs, bound: computeMs > memoryMs ? 'compute' : 'memory', tokens, flops, bytes };
}

/** Decode speed when `batch` sequences, each with `context` tokens, generate together. */
export function decodeSpeed({ batch, context = 1000, gpu = 'gpu-24', model = MODEL }) {
  const s = stepTime({ decode: Array(batch).fill(context) }, { gpu, model });
  return { batch, stepMs: s.ms, msPerToken: s.ms, tokensPerSecond: (batch / s.ms) * 1000, perUserTokensPerSecond: 1000 / s.ms, bound: s.bound, computeMs: s.computeMs, memoryMs: s.memoryMs };
}

/** Time to process a whole prompt in one step (no queue, no network). */
export function prefillTime({ promptTokens, cachedTokens = 0, gpu = 'gpu-24', model = MODEL }) {
  return stepTime({ prefill: [{ start: cachedTokens, tokens: promptTokens - cachedTokens }] }, { gpu, model });
}

/** Operations per byte at which compute and memory take equal time (ignoring the KV cache). */
export function ridgeBatch(gpu = 'gpu-24', model = MODEL) {
  const g = gpuOf(gpu);
  const flopsPerToken = 2 * model.linearParams + 2 * model.lmHeadParams;
  return (g.tflops * 1e12 * model.weightBytes) / (g.bandwidthGBs * 1e9 * flopsPerToken);
}

/**
 * How many KV-cache tokens fit: memory × utilization − weights − activation reserve.
 * @returns {{ totalBytes: number, budgetBytes: number, weightBytes: number, reserveBytes: number, kvBytes: number, tokens: number }}
 */
export function kvCapacity({ gpu = 'gpu-24', gpuMemoryUtilization = 0.9, model = MODEL, reserveGB = ACTIVATION_RESERVE_GB } = {}) {
  const g = gpuOf(gpu);
  const totalBytes = g.memoryGB * 1e9;
  const budgetBytes = totalBytes * gpuMemoryUtilization;
  const reserveBytes = reserveGB * 1e9;
  const kvBytes = Math.max(0, budgetBytes - model.weightBytes - reserveBytes);
  return { totalBytes, budgetBytes, weightBytes: model.weightBytes, reserveBytes, kvBytes, tokens: Math.floor(kvBytes / model.kvBytesPerToken) };
}
